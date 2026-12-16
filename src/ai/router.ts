import type { ErrorKind, ProviderConfig, ProviderId, TaskKind } from "./types";

/**
 * Default preference per task, first is tried first. These are starting points, not benchmarks:
 * long-form and Arabic writing lean on Claude and ChatGPT, quick chat on ChatGPT and Groq.
 * Override with EXECFLOW_AI_ROUTES, e.g. {"report":["openai","anthropic"]}.
 */
export const TASK_PREFERENCE: Record<TaskKind, ProviderId[]> = {
  report: ["anthropic", "openai", "copilot", "openrouter", "groq", "ollama"],
  chat: ["openai", "anthropic", "groq", "copilot", "openrouter", "ollama"],
  test: ["anthropic", "openai", "copilot", "groq", "openrouter", "ollama"],
};

/** The orchestrator's judge is chosen from the best available writer, in this order. */
export const JUDGE_PREFERENCE: ProviderId[] = ["anthropic", "openai", "copilot", "openrouter", "groq", "ollama"];

export function parseRoutes(raw: string | undefined): Partial<Record<TaskKind, ProviderId[]>> {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    const out: Partial<Record<TaskKind, ProviderId[]>> = {};
    for (const task of ["report", "chat", "test"] as TaskKind[]) {
      const v = o[task];
      if (Array.isArray(v)) out[task] = v.filter((x): x is ProviderId => typeof x === "string") as ProviderId[];
    }
    return out;
  } catch {
    return {};
  }
}

interface State {
  fails: number;
  openUntil: number;
  last?: ErrorKind;
}

/**
 * Circuit breaker. A bad key (auth) pauses a provider for ten minutes, a rate limit for one minute,
 * and three consecutive server, network or timeout failures for thirty seconds. State is per instance:
 * on serverless it is a courtesy that avoids hammering a broken provider, not a guarantee.
 */
export class Health {
  private s = new Map<ProviderId, State>();

  isOpen(id: ProviderId, now: number): boolean {
    return (this.s.get(id)?.openUntil ?? 0) > now;
  }

  failure(id: ProviderId, kind: ErrorKind, now: number): void {
    if (kind === "bad_request") return; // the request was wrong, not the provider
    const cur = this.s.get(id) ?? { fails: 0, openUntil: 0 };
    cur.fails += 1;
    cur.last = kind;
    if (kind === "auth") cur.openUntil = now + 10 * 60_000;
    else if (kind === "rate") cur.openUntil = now + 60_000;
    else if (cur.fails >= 3) cur.openUntil = now + 30_000;
    this.s.set(id, cur);
  }

  success(id: ProviderId): void {
    this.s.delete(id);
  }

  snapshot(now: number): Record<string, { open: boolean; last?: ErrorKind }> {
    const out: Record<string, { open: boolean; last?: ErrorKind }> = {};
    for (const [id, st] of this.s) out[id] = { open: st.openUntil > now, last: st.last };
    return out;
  }
}

export const defaultHealth = new Health();

export interface ProviderEntry {
  config: ProviderConfig;
  configured: boolean;
  allowed: boolean;
}

/** Providers that may be called now, best first for the task. */
export function pickOrder(task: TaskKind, entries: ProviderEntry[], health: Health, now: number, routes: Partial<Record<TaskKind, ProviderId[]>> = {}): ProviderConfig[] {
  const pref = routes[task] ?? TASK_PREFERENCE[task];
  const rank = (id: ProviderId) => {
    const i = pref.indexOf(id);
    return i === -1 ? pref.length + 1 : i;
  };
  return entries
    .filter((e) => e.configured && e.allowed && !health.isOpen(e.config.id, now))
    .map((e) => e.config)
    .sort((a, b) => rank(a.id) - rank(b.id));
}

/** Best available judge; may be one of the writers (the judge sees candidates unlabelled and shuffled). */
export function pickJudge(entries: ProviderEntry[], health: Health, now: number): ProviderConfig | null {
  const usable = entries.filter((e) => e.configured && e.allowed && !health.isOpen(e.config.id, now)).map((e) => e.config);
  for (const id of JUDGE_PREFERENCE) {
    const hit = usable.find((c) => c.id === id);
    if (hit) return hit;
  }
  return usable[0] ?? null;
}
