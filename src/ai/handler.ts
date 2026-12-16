import { checkNarration } from "../engine/narrate";
import { allOf, hasHeadings, makeNumberGuard } from "./guard";
import { orchestrate } from "./orchestrator";
import { MAX_CONTEXT, validateChat, validateReport } from "./payload";
import { chatMessages, REPORT_HEADINGS, reportMessages, TEST_MESSAGES } from "./prompts";
import { loadProviders, PROVIDER_IDS } from "./providers";
import { defaultHealth, Health, parseRoutes } from "./router";
import type { Mode, Outcome, ProviderId, TaskKind } from "./types";

type Env = Record<string, string | undefined>;

export interface Deps {
  fetchImpl?: typeof fetch;
  health?: Health;
  now?: () => number;
  /** Content-free log line: task, mode, provider, status, milliseconds. Never prompts or answers. */
  log?: (line: Record<string, unknown>) => void;
  hits?: Map<string, number[]>;
}

const MAX_BODY = 30_000;
const WINDOW_MS = 10 * 60_000;
const sharedHits = new Map<string, number[]>();

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra },
  });

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function limited(hits: Map<string, number[]>, ip: string, now: number, max: number): boolean {
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 500) for (const [k, v] of hits) if (v.every((t) => now - t >= WINDOW_MS)) hits.delete(k);
  return recent.length > max;
}

const intEnv = (v: string | undefined, fallback: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v !== "" ? Math.min(max, Math.max(min, Math.floor(n))) : fallback;
};

/**
 * The AI endpoint, shared by the Vercel function, the Vite dev and preview servers and the tests.
 * GET reports status; POST runs a task. Provider keys come only from `env` and are never returned.
 *
 * The server builds every prompt. A request supplies facts and a task name, not a free prompt, so the
 * endpoint cannot be used as an open proxy to a paid model.
 */
export async function handleAi(request: Request, env: Env, deps: Deps = {}): Promise<Response> {
  const now = deps.now ?? Date.now;
  const health = deps.health ?? defaultHealth;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const hits = deps.hits ?? sharedHits;
  const entries = loadProviders(env);
  const usable = entries.filter((e) => e.configured && e.allowed);
  const disabled = env.EXECFLOW_AI_DISABLE === "1";
  const accessKey = env.EXECFLOW_ACCESS_KEY?.trim() || "";
  const presented = request.headers.get("x-execflow-key") ?? "";
  const authorised = !accessKey || safeEqual(presented, accessKey);

  if (request.method === "GET") {
    const base = { enabled: !disabled && usable.length > 0, requiresKey: Boolean(accessKey) };
    if (!authorised) return json(base);
    const t = now();
    const snap = health.snapshot(t);
    return json({
      ...base,
      providers: entries.map((e) => ({
        id: e.config.id,
        label: e.config.label,
        model: e.config.model || null,
        configured: e.configured,
        allowed: e.allowed,
        local: e.config.local,
        paused: Boolean(snap[e.config.id]?.open),
        lastError: snap[e.config.id]?.last ?? null,
      })),
      modes: ["auto", "single", "council"],
      defaultMode: "auto",
      councilMax: intEnv(env.EXECFLOW_AI_COUNCIL_MAX, 3, 2, 4),
      aggregatesOnly: true,
    });
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, { allow: "GET, POST" });

  if (disabled) return json({ error: "disabled" }, 503);
  if (usable.length === 0) return json({ error: "not_configured" }, 501);
  if (!authorised) return json({ error: "unauthorised" }, 401);

  const ip = (request.headers.get("x-forwarded-for") ?? request.headers.get("x-real-ip") ?? "unknown").split(",")[0].trim();
  if (limited(hits, ip, now(), intEnv(env.EXECFLOW_AI_RATE, 12, 1, 600))) return json({ error: "rate_limited" }, 429, { "retry-after": "600" });

  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: "payload_too_large" }, 413);
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_payload" }, 400);
  }

  const task = body.task;
  if (task !== "report" && task !== "chat" && task !== "test") return json({ error: "invalid_task" }, 400);
  const mode: Mode = body.mode === "single" || body.mode === "council" ? body.mode : "auto";
  const only = typeof body.provider === "string" && (PROVIDER_IDS as string[]).includes(body.provider) ? (body.provider as ProviderId) : undefined;
  if (body.provider !== undefined && !only) return json({ error: "invalid_provider" }, 400);

  let run: Parameters<typeof orchestrate>[0] | null = null;
  const common = {
    entries,
    health,
    fetchImpl,
    now,
    routes: parseRoutes(env.EXECFLOW_AI_ROUTES),
    councilMax: intEnv(env.EXECFLOW_AI_COUNCIL_MAX, 3, 2, 4),
    timeoutMs: intEnv(env.EXECFLOW_AI_TIMEOUT_MS, 20_000, 2_000, 55_000),
    onEvent: (e: { provider: string; status: string; ms: number; reason?: string }) => deps.log?.({ task, ...e }),
  };

  if (task === "report") {
    const payload = validateReport(body);
    if (!payload) return json({ error: "invalid_payload" }, 400);
    const messages = reportMessages(payload);
    const required = REPORT_HEADINGS[payload.lang];
    run = { ...common, task, mode, only, messages, required, facts: messages[1].content, maxTokens: 1800, temperature: 0.2, validate: allOf((t) => checkNarration(t, payload), hasHeadings(required)) };
  } else if (task === "chat") {
    const payload = validateChat(body);
    if (!payload) return json({ error: "invalid_payload" }, 400);
    run = { ...common, task, mode, only, messages: chatMessages(payload), required: [], facts: payload.context.slice(0, MAX_CONTEXT), maxTokens: 500, temperature: 0.2, validate: makeNumberGuard([payload.question, payload.context]) };
  } else {
    run = { ...common, task: "test" as TaskKind, mode: "single", only, messages: TEST_MESSAGES, maxTokens: 20 };
  }

  const out: Outcome = await orchestrate(run);
  deps.log?.({ task, decision: out.decision.decidedBy, chosen: out.decision.chosen, mode: out.decision.mode, attempts: out.decision.candidates.length });
  if (out.ok) return json({ ok: true, text: out.text, ...(task === "report" ? { report_md: out.text, model: out.decision.model } : {}), decision: out.decision });
  const status = out.error === "rejected" ? 422 : out.error === "no_providers" ? 501 : 502;
  return json({ ok: false, error: out.error, reason: out.reason, decision: out.decision }, status);
}
