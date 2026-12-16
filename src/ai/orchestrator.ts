import { numbersIn } from "../engine/gate";
import { judgeMessages } from "./prompts";
import { callProvider } from "./providers";
import { pickJudge, pickOrder, type Health, type ProviderEntry } from "./router";
import { ProviderError, type Candidate, type Decision, type Mode, type Msg, type Outcome, type ProviderConfig, type ProviderId, type TaskKind, type Verdict } from "./types";

export interface OrchestrateInput {
  task: TaskKind;
  messages: Msg[];
  mode: Mode;
  entries: ProviderEntry[];
  health: Health;
  fetchImpl: typeof fetch;
  now?: () => number;
  /** Hard checks run on every candidate. A failing candidate is rejected, whatever the judge would say. */
  validate?: (text: string) => Verdict;
  /** Headings or markers a complete answer contains. Used by the rules score and shown to the judge. */
  required?: string[];
  /** The facts the answer must stay inside; shown to the judge. */
  facts?: string;
  councilMax?: number;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  /** Force one provider and do not fail over (used by the connection test). */
  only?: ProviderId;
  routes?: Parameters<typeof pickOrder>[4];
  judge?: boolean;
  seed?: number;
  /** Content-free progress events for logs. */
  onEvent?: (e: { provider: ProviderId; status: Candidate["status"]; ms: number; reason?: string }) => void;
}

const COUNCIL_TASKS = new Set<TaskKind>(["report"]);
const round2 = (n: number) => Math.round(n * 100) / 100;

function fnv(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic shuffle so the judge cannot learn that the first label is always the preferred provider. */
function shuffle<T>(items: T[], seed: number): T[] {
  const a = [...items];
  let s = seed || 1;
  for (let i = a.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function jaccard(a: Set<number>, b: Set<number>): number {
  if (a.size === 0 && b.size === 0) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Structure 50%, agreement with the other candidates on the numbers they state 30%, length near the median 20%. */
export function rulesScores(texts: string[], required: string[]): number[] {
  const sets = texts.map((t) => new Set(numbersIn(t).map((n) => round2(Math.abs(n)))));
  const lens = [...texts.map((t) => t.length)].sort((a, b) => a - b);
  const median = lens[Math.floor(lens.length / 2)] || 0;
  return texts.map((t, i) => {
    const structure = required.length ? required.filter((h) => t.includes(h)).length / required.length : 1;
    let agree = 1;
    if (texts.length > 1) {
      let sum = 0;
      for (let j = 0; j < texts.length; j++) if (j !== i) sum += jaccard(sets[i], sets[j]);
      agree = sum / (texts.length - 1);
    }
    const lenFit = median > 0 ? Math.max(0, 1 - Math.abs(t.length - median) / median) : 1;
    return 0.5 * structure + 0.3 * agree + 0.2 * lenFit;
  });
}

function parseJudge(text: string, labels: string[]): { winner: string; reason: string } | null {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]) as { winner?: unknown; reason?: unknown };
    const winner = typeof o.winner === "string" ? o.winner.trim().toUpperCase() : "";
    if (!labels.includes(winner)) return null;
    const reason = typeof o.reason === "string" ? o.reason.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    return { winner, reason };
  } catch {
    return null;
  }
}

export async function orchestrate(input: OrchestrateInput): Promise<Outcome> {
  const now = input.now ?? Date.now;
  const required = input.required ?? [];
  const timeoutMs = input.timeoutMs ?? 25_000;
  const maxTokens = input.maxTokens ?? 1800;
  const councilMax = Math.max(2, Math.min(input.councilMax ?? 3, 4));
  const callOpts = { maxTokens, temperature: input.temperature, timeoutMs };

  let order = pickOrder(input.task, input.entries, input.health, now(), input.routes);
  if (input.only) order = order.filter((c) => c.id === input.only);

  const candidates: Candidate[] = [];
  const empty = (error: "no_providers" | "all_failed" | "rejected", reason: string, mode: Decision["mode"]): Outcome => ({
    ok: false,
    error,
    reason,
    decision: { mode, chosen: null, model: null, decidedBy: "none", reason, candidates, failedOver: false },
  });
  if (order.length === 0) return empty("no_providers", input.only ? `${input.only} is not configured or is paused` : "no provider is configured and available", "single");

  const mode: Decision["mode"] = input.only
    ? "single"
    : input.mode === "council"
      ? order.length >= 2
        ? "council"
        : "single"
      : input.mode === "single"
        ? "single"
        : COUNCIL_TASKS.has(input.task) && order.length >= 2
          ? "council"
          : "single";

  async function attempt(cfg: ProviderConfig): Promise<{ cand: Candidate; text: string | null }> {
    const t0 = now();
    try {
      const c = await callProvider(cfg, input.messages, callOpts, input.fetchImpl);
      input.health.success(cfg.id);
      const v = input.validate ? input.validate(c.text) : ({ ok: true } as Verdict);
      if (!v.ok) {
        const cand: Candidate = { provider: cfg.id, model: cfg.model, ms: c.ms, status: "rejected", reason: v.reason, chars: c.text.length };
        input.onEvent?.({ provider: cfg.id, status: "rejected", ms: c.ms, reason: v.reason });
        return { cand, text: null };
      }
      input.onEvent?.({ provider: cfg.id, status: "ok", ms: c.ms });
      return { cand: { provider: cfg.id, model: cfg.model, ms: c.ms, status: "ok", chars: c.text.length }, text: c.text };
    } catch (e) {
      const kind = e instanceof ProviderError ? e.kind : "network";
      const status = e instanceof ProviderError && e.status ? ` ${e.status}` : "";
      input.health.failure(cfg.id, kind, now());
      const ms = now() - t0;
      input.onEvent?.({ provider: cfg.id, status: "error", ms, reason: kind });
      return { cand: { provider: cfg.id, model: cfg.model, ms, status: "error", reason: `${kind}${status}` }, text: null };
    }
  }

  const finish = (cfg: ProviderConfig, text: string, decidedBy: Decision["decidedBy"], reason: string, judge?: ProviderId): Outcome => ({
    ok: true,
    text,
    decision: {
      mode,
      chosen: cfg.id,
      model: cfg.model,
      decidedBy,
      judge,
      reason,
      candidates,
      failedOver: candidates.some((c) => c.status !== "ok"),
    },
  });

  async function sequential(list: ProviderConfig[]): Promise<Outcome | null> {
    for (const cfg of list) {
      const r = await attempt(cfg);
      candidates.push(r.cand);
      if (r.text !== null) {
        const skipped = candidates.length > 1;
        return finish(cfg, r.text, skipped ? "failover" : "only-candidate", skipped ? `${cfg.label} answered after ${candidates.length - 1} earlier attempt(s) failed or were rejected` : `${cfg.label} answered`);
      }
    }
    return null;
  }

  const failure = (): Outcome =>
    candidates.some((c) => c.status === "rejected")
      ? empty("rejected", `every answer was rejected: ${candidates.find((c) => c.status === "rejected")?.reason ?? "failed validation"}`, mode)
      : empty("all_failed", "every provider failed", mode);

  if (mode === "single") return (await sequential(order)) ?? failure();

  // Council: the first councilMax providers answer in parallel.
  const members = order.slice(0, councilMax);
  const results = await Promise.all(members.map((m) => attempt(m)));
  results.forEach((r) => candidates.push(r.cand));
  const survivors = results.map((r, i) => ({ cfg: members[i], text: r.text })).filter((s): s is { cfg: ProviderConfig; text: string } => s.text !== null);

  if (survivors.length === 0) {
    const more = await sequential(order.slice(councilMax));
    return more ?? failure();
  }
  if (survivors.length === 1) {
    const s = survivors[0];
    return finish(s.cfg, s.text, "only-candidate", `${s.cfg.label} was the only provider with an answer that passed the checks`);
  }

  const scores = rulesScores(survivors.map((s) => s.text), required);
  let best = 0;
  scores.forEach((sc, i) => {
    if (sc > scores[best]) best = i;
  });
  const rulesReason = `Highest rules score (${scores[best].toFixed(2)}) of ${survivors.length}: structure, agreement on the numbers, length`;

  if (input.judge !== false && input.facts) {
    const judgeCfg = pickJudge(input.entries, input.health, now());
    if (judgeCfg) {
      const seed = input.seed ?? fnv(survivors.map((s) => s.text).join("\u0000"));
      const shuffled = shuffle(survivors, seed);
      const labels = shuffled.map((_, i) => String.fromCharCode(65 + i));
      try {
        const j = await callProvider(judgeCfg, judgeMessages(input.facts, shuffled.map((s, i) => ({ label: labels[i], text: s.text })), required), { maxTokens: 300, temperature: 0, timeoutMs }, input.fetchImpl);
        input.health.success(judgeCfg.id);
        const parsed = parseJudge(j.text, labels);
        if (parsed) {
          const win = shuffled[labels.indexOf(parsed.winner)];
          return finish(win.cfg, win.text, "judge", parsed.reason ? `${judgeCfg.label} judged: ${parsed.reason}` : `${judgeCfg.label} judged ${win.cfg.label} the best`, judgeCfg.id);
        }
      } catch (e) {
        input.health.failure(judgeCfg.id, e instanceof ProviderError ? e.kind : "network", now());
      }
    }
  }
  return finish(survivors[best].cfg, survivors[best].text, "rules", rulesReason);
}
