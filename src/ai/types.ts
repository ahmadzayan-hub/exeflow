export type ProviderId = "anthropic" | "openai" | "copilot" | "groq" | "openrouter" | "ollama";
export type TaskKind = "report" | "chat" | "test";
export type Mode = "auto" | "single" | "council";

export interface Msg {
  role: "system" | "user" | "assistant";
  content: string;
}

/** `anthropic` speaks the Messages API; `openai` speaks the OpenAI-compatible chat completions API. */
export interface ProviderConfig {
  id: ProviderId;
  label: string;
  protocol: "anthropic" | "openai";
  baseUrl: string;
  model: string;
  apiKey: string | null;
  local: boolean;
  /** Which token-limit field the endpoint expects first. */
  tokenField: "max_tokens" | "max_completion_tokens";
  extraHeaders?: Record<string, string>;
}

export interface CallOptions {
  maxTokens: number;
  temperature?: number;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface Completion {
  provider: ProviderId;
  model: string;
  text: string;
  ms: number;
}

export type ErrorKind = "auth" | "rate" | "server" | "timeout" | "network" | "empty" | "bad_request";

export class ProviderError extends Error {
  constructor(
    public provider: ProviderId,
    public kind: ErrorKind,
    public status?: number,
    message?: string,
  ) {
    super(message ?? `${provider}: ${kind}${status ? ` (${status})` : ""}`);
    this.name = "ProviderError";
  }
}

export type Verdict = { ok: true } | { ok: false; reason: string };

export interface Candidate {
  provider: ProviderId;
  model: string;
  ms: number;
  status: "ok" | "rejected" | "error";
  reason?: string;
  chars?: number;
}

export interface Decision {
  mode: "single" | "council";
  chosen: ProviderId | null;
  model: string | null;
  decidedBy: "only-candidate" | "judge" | "rules" | "failover" | "none";
  judge?: ProviderId;
  reason: string;
  candidates: Candidate[];
  failedOver: boolean;
}

export type Outcome =
  | { ok: true; text: string; decision: Decision }
  | { ok: false; error: "rejected" | "all_failed" | "no_providers"; reason: string; decision: Decision };
