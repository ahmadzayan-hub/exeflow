import { describe, expect, it } from "vitest";
import { callProvider, loadProviders } from "./providers";
import { ProviderError, type Msg, type ProviderConfig } from "./types";
import { anthropicOk, ENV_ALL, makeFetch, openaiOk, status } from "./test-helpers";

const cfg = (id: string, env: Record<string, string | undefined> = ENV_ALL): ProviderConfig => loadProviders(env).find((p) => p.config.id === id)!.config;
const msgs: Msg[] = [
  { role: "system", content: "be brief" },
  { role: "user", content: "hello" },
];
const opts = { maxTokens: 100, timeoutMs: 2000 };

describe("loadProviders", () => {
  it("marks nothing configured on an empty environment", () => {
    expect(loadProviders({}).filter((p) => p.configured)).toEqual([]);
  });
  it("configures a provider when its key is present and Ollama when its model is", () => {
    const got = loadProviders({ ...ENV_ALL, OLLAMA_MODEL: "hermes3" }).filter((p) => p.configured).map((p) => p.config.id);
    expect(got).toEqual(["anthropic", "openai", "copilot", "ollama"]);
  });
  it("honours the allow-list without un-configuring anything", () => {
    const rows = loadProviders({ ...ENV_ALL, EXECFLOW_AI_PROVIDERS: "anthropic, copilot" });
    expect(rows.filter((p) => p.allowed).map((p) => p.config.id)).toEqual(["anthropic", "copilot"]);
    expect(rows.find((p) => p.config.id === "openai")!.configured).toBe(true);
  });
  it("trims trailing slashes and lets models be overridden", () => {
    const c = cfg("openai", { OPENAI_API_KEY: "k", OPENAI_BASE_URL: "https://proxy.example/v1///", OPENAI_MODEL: "my-model" });
    expect(c.baseUrl).toBe("https://proxy.example/v1");
    expect(c.model).toBe("my-model");
  });
  it("treats a blank key as not configured", () => {
    expect(loadProviders({ ANTHROPIC_API_KEY: "   " }).find((p) => p.config.id === "anthropic")!.configured).toBe(false);
  });
});

describe("request shapes", () => {
  it("speaks the Anthropic Messages API", async () => {
    const f = makeFetch({ "api.anthropic.com": anthropicOk("Hi there") });
    const r = await callProvider(cfg("anthropic"), msgs, { ...opts, temperature: 0.2 }, f.fetch);
    expect(r.text).toBe("Hi there");
    const c = f.calls[0];
    expect(c.url).toBe("https://api.anthropic.com/v1/messages");
    expect(c.headers["x-api-key"]).toBe("sk-ant-SECRET");
    expect(c.headers["anthropic-version"]).toBe("2023-06-01");
    expect(c.body).toMatchObject({ model: "claude-sonnet-5-5", max_tokens: 100, system: "be brief", temperature: 0.2 });
    expect(c.body.messages).toEqual([{ role: "user", content: "hello" }]);
  });

  it("speaks OpenAI chat completions with max_completion_tokens and no temperature unless asked", async () => {
    const f = makeFetch({ "api.openai.com": openaiOk("ok") });
    await callProvider(cfg("openai"), msgs, opts, f.fetch);
    const c = f.calls[0];
    expect(c.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(c.headers.authorization).toBe("Bearer sk-openai-SECRET");
    expect(c.body.max_completion_tokens).toBe(100);
    expect("temperature" in c.body).toBe(false);
    expect(c.body.messages).toEqual(msgs);
  });

  it("reaches Copilot through GitHub Models with its headers", async () => {
    const f = makeFetch({ "models.github.ai": openaiOk("ok") });
    await callProvider(cfg("copilot"), msgs, opts, f.fetch);
    const c = f.calls[0];
    expect(c.url).toBe("https://models.github.ai/inference/chat/completions");
    expect(c.headers.authorization).toBe("Bearer ghp_SECRET");
    expect(c.headers["x-github-api-version"]).toBe("2022-11-28");
    expect(c.body.max_tokens).toBe(100);
  });

  it("calls local Ollama without any credential", async () => {
    const f = makeFetch({ "127.0.0.1:11434": openaiOk("ok") });
    await callProvider(cfg("ollama", { OLLAMA_MODEL: "hermes3" }), msgs, opts, f.fetch);
    expect(f.calls[0].headers.authorization).toBeUndefined();
  });

  it("joins array content parts", async () => {
    const f = makeFetch({ "api.groq.com": new Response(JSON.stringify({ choices: [{ message: { content: [{ text: "a" }, { text: "b" }] } }] })) });
    const r = await callProvider(cfg("groq", { GROQ_API_KEY: "k" }), msgs, opts, f.fetch);
    expect(r.text).toBe("ab");
  });
});

describe("corrective retry", () => {
  it("drops temperature once when the model rejects it", async () => {
    const f = makeFetch({ "api.openai.com": [status(400, '{"error":"Unsupported value: temperature"}'), openaiOk("fine")] });
    const r = await callProvider(cfg("openai"), msgs, { ...opts, temperature: 0.2 }, f.fetch);
    expect(r.text).toBe("fine");
    expect("temperature" in f.calls[1].body).toBe(false);
  });
  it("swaps the token field once when the model rejects it", async () => {
    const f = makeFetch({ "models.github.ai": [status(400, "use max_completion_tokens instead"), openaiOk("fine")] });
    await callProvider(cfg("copilot"), msgs, opts, f.fetch);
    expect(f.calls[1].body.max_completion_tokens).toBe(100);
    expect("max_tokens" in f.calls[1].body).toBe(false);
  });
  it("gives up after one correction", async () => {
    const f = makeFetch({ "api.openai.com": status(400, "max_tokens is wrong") });
    await expect(callProvider(cfg("openai"), msgs, opts, f.fetch)).rejects.toMatchObject({ kind: "bad_request" });
    expect(f.calls).toHaveLength(2);
  });
});

describe("errors", () => {
  const kind = async (res: Parameters<typeof makeFetch>[0][string]) => {
    const f = makeFetch({ "api.openai.com": res });
    try {
      await callProvider(cfg("openai"), msgs, { ...opts, timeoutMs: 50 }, f.fetch);
    } catch (e) {
      expect(e).toBeInstanceOf(ProviderError);
      return (e as ProviderError).kind;
    }
    return "none";
  };
  it("classifies by status", async () => {
    expect(await kind(status(401))).toBe("auth");
    expect(await kind(status(403))).toBe("auth");
    expect(await kind(status(429))).toBe("rate");
    expect(await kind(status(500))).toBe("server");
    expect(await kind(status(529))).toBe("server");
    expect(await kind(status(404))).toBe("bad_request");
  });
  it("classifies network failures and timeouts", async () => {
    expect(await kind("network")).toBe("network");
    expect(await kind("hang")).toBe("timeout");
  });
  it("treats an empty answer as an error", async () => {
    expect(await kind(openaiOk("   "))).toBe("empty");
  });
  it("never puts the key in an error message", async () => {
    const f = makeFetch({ "api.anthropic.com": status(401, '{"error":"bad key sk-ant-SECRET"}') });
    try {
      await callProvider(cfg("anthropic"), msgs, opts, f.fetch);
    } catch (e) {
      expect(String((e as Error).message)).not.toContain("SECRET");
    }
  });
});
