import type { Decision, Mode, ProviderId } from "./types";

export const AI_ENDPOINT = "/api/ai";

export interface ProviderStatus {
  id: ProviderId;
  label: string;
  model: string | null;
  configured: boolean;
  allowed: boolean;
  local: boolean;
  paused: boolean;
  lastError: string | null;
}

export interface AiStatus {
  enabled: boolean;
  requiresKey: boolean;
  providers?: ProviderStatus[];
  councilMax?: number;
}

export type AiAnswer = { ok: true; text: string; decision: Decision } | { ok: false; error: string; reason: string; decision?: Decision };

export interface ClientOptions {
  key?: string;
  fetchImpl?: typeof fetch;
}

const headers = (key?: string): Record<string, string> => ({ "Content-Type": "application/json", Accept: "application/json", ...(key ? { "x-execflow-key": key } : {}) });

export async function fetchAiStatus(opts: ClientOptions = {}): Promise<AiStatus> {
  const f = opts.fetchImpl ?? (typeof fetch === "function" ? fetch : undefined);
  if (!f) return { enabled: false, requiresKey: false };
  try {
    const res = await f(AI_ENDPOINT, { method: "GET", headers: headers(opts.key) });
    if (!res.ok) return { enabled: false, requiresKey: false };
    const b = (await res.json()) as Partial<AiStatus>;
    return { enabled: b.enabled === true, requiresKey: b.requiresKey === true, providers: Array.isArray(b.providers) ? b.providers : undefined, councilMax: b.councilMax };
  } catch {
    return { enabled: false, requiresKey: false };
  }
}

export interface AskBody {
  task: "report" | "chat" | "test";
  mode?: Mode;
  provider?: ProviderId;
  [field: string]: unknown;
}

/** Sends facts and a task name. Never throws on an HTTP error: the reason comes back in the result. */
export async function askAi(body: AskBody, opts: ClientOptions = {}): Promise<AiAnswer> {
  const f = opts.fetchImpl ?? (typeof fetch === "function" ? fetch : undefined);
  if (!f) return { ok: false, error: "no_fetch", reason: "fetch is not available" };
  let res: Response;
  try {
    res = await f(AI_ENDPOINT, { method: "POST", headers: headers(opts.key), body: JSON.stringify(body) });
  } catch {
    return { ok: false, error: "unreachable", reason: "the AI endpoint could not be reached" };
  }
  let b: Record<string, unknown> = {};
  try {
    b = (await res.json()) as Record<string, unknown>;
  } catch {
    /* keep the status */
  }
  if (res.ok && b.ok === true && typeof b.text === "string") return { ok: true, text: b.text, decision: b.decision as Decision };
  return { ok: false, error: String(b.error ?? `http_${res.status}`), reason: String(b.reason ?? b.error ?? res.statusText), decision: b.decision as Decision | undefined };
}
