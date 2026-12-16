import { loadProviders } from "./providers";

export interface Call {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}
type Reply = Response | "network" | "hang" | ((c: Call) => Response | "network" | "hang");

export const anthropicOk = (text: string) => new Response(JSON.stringify({ content: [{ type: "text", text }] }), { status: 200 });
export const openaiOk = (text: string) => new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), { status: 200 });
export const status = (code: number, body = "{}") => new Response(body, { status: code });

/** A fetch fake keyed by a substring of the URL. Records every call. `hang` waits for the abort signal. */
export function makeFetch(routes: Record<string, Reply | Reply[]>) {
  const calls: Call[] = [];
  const counters = new Map<string, number>();
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const call: Call = { url: u, headers, body: JSON.parse(String(init?.body ?? "{}")) };
    calls.push(call);
    const key = Object.keys(routes).find((k) => u.includes(k));
    if (!key) throw new Error(`unexpected url ${u}`);
    let r = routes[key];
    if (Array.isArray(r)) {
      const n = counters.get(key) ?? 0;
      counters.set(key, n + 1);
      r = r[Math.min(n, r.length - 1)];
    }
    if (typeof r === "function") r = r(call);
    if (r === "network") throw new TypeError("fetch failed");
    if (r === "hang") {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    }
    return r.clone();
  }) as unknown as typeof fetch;
  return { fetch: fn, calls };
}

export const ENV_ALL = {
  ANTHROPIC_API_KEY: "sk-ant-SECRET",
  OPENAI_API_KEY: "sk-openai-SECRET",
  GITHUB_MODELS_TOKEN: "ghp_SECRET",
};

export const entries = (env: Record<string, string | undefined>) => loadProviders(env);
