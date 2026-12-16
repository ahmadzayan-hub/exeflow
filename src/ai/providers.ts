import { ProviderError, type CallOptions, type Completion, type ErrorKind, type Msg, type ProviderConfig, type ProviderId } from "./types";

type Env = Record<string, string | undefined>;

const ALL: ProviderId[] = ["anthropic", "openai", "copilot", "groq", "openrouter", "ollama"];

/**
 * Provider table built from environment variables. A provider is `configured` when its key (or, for
 * local Ollama, its model) is present, and `allowed` unless EXECFLOW_AI_PROVIDERS names a list that omits it.
 * Model defaults are starting points: every model can be overridden, and OpenAI's default is the one most likely to age.
 */
export function loadProviders(env: Env): { config: ProviderConfig; configured: boolean; allowed: boolean }[] {
  const allow = (env.EXECFLOW_AI_PROVIDERS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const key = (name: string) => (env[name] && env[name]!.trim() ? env[name]!.trim() : null);
  const base = (name: string, fallback: string) => (env[name]?.trim() || fallback).replace(/\/+$/, "");

  const table: ProviderConfig[] = [
    {
      id: "anthropic",
      label: "Claude (Anthropic)",
      protocol: "anthropic",
      baseUrl: base("ANTHROPIC_BASE_URL", "https://api.anthropic.com/v1"),
      model: env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5-5",
      apiKey: key("ANTHROPIC_API_KEY"),
      local: false,
      tokenField: "max_tokens",
    },
    {
      id: "openai",
      label: "ChatGPT (OpenAI)",
      protocol: "openai",
      baseUrl: base("OPENAI_BASE_URL", "https://api.openai.com/v1"),
      model: env.OPENAI_MODEL?.trim() || "gpt-4.1",
      apiKey: key("OPENAI_API_KEY"),
      local: false,
      tokenField: "max_completion_tokens",
    },
    {
      // GitHub Copilot and Microsoft 365 Copilot have no general inference API. GitHub Models does,
      // with a GitHub token and an OpenAI-compatible endpoint, so that is what this adapter uses.
      id: "copilot",
      label: "Copilot (GitHub Models)",
      protocol: "openai",
      baseUrl: base("GITHUB_MODELS_BASE_URL", "https://models.github.ai/inference"),
      model: env.GITHUB_MODELS_MODEL?.trim() || "openai/gpt-4.1",
      apiKey: key("GITHUB_MODELS_TOKEN"),
      local: false,
      tokenField: "max_tokens",
      extraHeaders: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    },
    {
      id: "groq",
      label: "Groq (open-weight)",
      protocol: "openai",
      baseUrl: base("GROQ_BASE_URL", "https://api.groq.com/openai/v1"),
      model: env.GROQ_MODEL?.trim() || "openai/gpt-oss-120b",
      apiKey: key("GROQ_API_KEY"),
      local: false,
      tokenField: "max_tokens",
    },
    {
      id: "openrouter",
      label: "OpenRouter",
      protocol: "openai",
      baseUrl: base("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1"),
      model: env.OPENROUTER_MODEL?.trim() || "openrouter/auto",
      apiKey: key("OPENROUTER_API_KEY"),
      local: false,
      tokenField: "max_tokens",
    },
    {
      id: "ollama",
      label: "Ollama (local)",
      protocol: "openai",
      baseUrl: base("OLLAMA_BASE_URL", "http://127.0.0.1:11434/v1"),
      model: env.OLLAMA_MODEL?.trim() || "",
      apiKey: null,
      local: true,
      tokenField: "max_tokens",
    },
  ];

  return table.map((config) => ({
    config,
    configured: config.id === "ollama" ? config.model !== "" : config.apiKey !== null,
    allowed: allow.length === 0 || allow.includes(config.id),
  }));
}

export const PROVIDER_IDS = ALL;

function kindOfStatus(status: number): ErrorKind {
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate";
  if (status === 408) return "timeout";
  if (status === 400 || status === 404 || status === 413 || status === 422) return "bad_request";
  return "server"; // 5xx and Anthropic's 529 "overloaded"
}

async function post(
  cfg: ProviderConfig,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  opts: CallOptions,
  fetchImpl: typeof fetch,
): Promise<{ status: number; json: unknown; text: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs);
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener("abort", onAbort);
  try {
    const res = await fetchImpl(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: ctrl.signal });
    const text = await res.text().catch(() => "");
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json, text };
  } catch (e) {
    const aborted = ctrl.signal.aborted || (e as { name?: string })?.name === "AbortError";
    throw new ProviderError(cfg.id, aborted ? "timeout" : "network", undefined, aborted ? `${cfg.id}: timed out after ${opts.timeoutMs} ms` : `${cfg.id}: network error`);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}

function contentText(c: unknown): string {
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((p) => (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : "")).join("");
  return "";
}

async function callOpenAi(cfg: ProviderConfig, messages: Msg[], opts: CallOptions, fetchImpl: typeof fetch): Promise<string> {
  const headers: Record<string, string> = { ...(cfg.extraHeaders ?? {}) };
  if (cfg.apiKey) headers.authorization = `Bearer ${cfg.apiKey}`;
  let tokenField = cfg.tokenField;
  let withTemperature = opts.temperature !== undefined;
  // Some models reject one token field or a non-default temperature. One corrective retry, no more.
  for (let attempt = 0; attempt < 2; attempt++) {
    const body: Record<string, unknown> = { model: cfg.model, messages, [tokenField]: opts.maxTokens };
    if (withTemperature) body.temperature = opts.temperature;
    const r = await post(cfg, `${cfg.baseUrl}/chat/completions`, headers, body, opts, fetchImpl);
    if (r.status >= 200 && r.status < 300) {
      const data = r.json as { choices?: { message?: { content?: unknown } }[] } | null;
      const text = contentText(data?.choices?.[0]?.message?.content).trim();
      if (!text) throw new ProviderError(cfg.id, "empty", r.status);
      return text;
    }
    const kind = kindOfStatus(r.status);
    if (kind === "bad_request" && attempt === 0) {
      const t = r.text.toLowerCase();
      if (withTemperature && t.includes("temperature")) {
        withTemperature = false;
        continue;
      }
      if (t.includes("max_completion_tokens") || t.includes("max_tokens")) {
        tokenField = tokenField === "max_tokens" ? "max_completion_tokens" : "max_tokens";
        continue;
      }
    }
    throw new ProviderError(cfg.id, kind, r.status);
  }
  throw new ProviderError(cfg.id, "bad_request", 400);
}

async function callAnthropic(cfg: ProviderConfig, messages: Msg[], opts: CallOptions, fetchImpl: typeof fetch): Promise<string> {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const turns = messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role, content: m.content }));
  const body: Record<string, unknown> = { model: cfg.model, max_tokens: opts.maxTokens, messages: turns };
  if (system) body.system = system;
  if (opts.temperature !== undefined) body.temperature = opts.temperature;
  const r = await post(cfg, `${cfg.baseUrl}/messages`, { "x-api-key": cfg.apiKey ?? "", "anthropic-version": "2023-06-01" }, body, opts, fetchImpl);
  if (r.status < 200 || r.status >= 300) throw new ProviderError(cfg.id, kindOfStatus(r.status), r.status);
  const data = r.json as { content?: { type?: string; text?: string }[] } | null;
  const text = (data?.content ?? []).filter((b) => b.type === "text" && typeof b.text === "string").map((b) => b.text).join("").trim();
  if (!text) throw new ProviderError(cfg.id, "empty", r.status);
  return text;
}

/** One provider, one call. Never logs or returns the key; errors carry a kind and an HTTP status, not the upstream body. */
export async function callProvider(cfg: ProviderConfig, messages: Msg[], opts: CallOptions, fetchImpl: typeof fetch = fetch): Promise<Completion> {
  const t0 = Date.now();
  const text = cfg.protocol === "anthropic" ? await callAnthropic(cfg, messages, opts, fetchImpl) : await callOpenAi(cfg, messages, opts, fetchImpl);
  return { provider: cfg.id, model: cfg.model, text, ms: Date.now() - t0 };
}
