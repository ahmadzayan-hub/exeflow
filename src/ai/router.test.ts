import { describe, expect, it } from "vitest";
import { Health, parseRoutes, pickJudge, pickOrder } from "./router";
import { ENV_ALL, entries } from "./test-helpers";

const ids = (list: { id: string }[]) => list.map((c) => c.id);
const all = entries({ ...ENV_ALL, GROQ_API_KEY: "g" });

describe("pickOrder", () => {
  it("orders by the task preference", () => {
    expect(ids(pickOrder("report", all, new Health(), 0))).toEqual(["anthropic", "openai", "copilot", "groq"]);
    expect(ids(pickOrder("chat", all, new Health(), 0))).toEqual(["openai", "anthropic", "groq", "copilot"]);
  });
  it("skips unconfigured, disallowed and paused providers", () => {
    const h = new Health();
    h.failure("anthropic", "auth", 0);
    const rows = entries({ ...ENV_ALL, GROQ_API_KEY: "g", EXECFLOW_AI_PROVIDERS: "anthropic,openai,groq" });
    expect(ids(pickOrder("report", rows, h, 1000))).toEqual(["openai", "groq"]);
  });
  it("honours route overrides and still includes providers they omit", () => {
    const got = pickOrder("report", all, new Health(), 0, { report: ["groq", "openai"] });
    expect(ids(got)).toEqual(["groq", "openai", "anthropic", "copilot"]);
  });
  it("returns nothing when nothing is configured", () => {
    expect(pickOrder("report", entries({}), new Health(), 0)).toEqual([]);
  });
});

describe("parseRoutes", () => {
  it("accepts valid JSON and ignores junk", () => {
    expect(parseRoutes('{"report":["openai","anthropic"],"chat":"x"}')).toEqual({ report: ["openai", "anthropic"] });
    expect(parseRoutes("not json")).toEqual({});
    expect(parseRoutes(undefined)).toEqual({});
  });
});

describe("Health", () => {
  it("pauses a bad key for ten minutes", () => {
    const h = new Health();
    h.failure("openai", "auth", 0);
    expect(h.isOpen("openai", 9 * 60_000)).toBe(true);
    expect(h.isOpen("openai", 10 * 60_000 + 1)).toBe(false);
  });
  it("pauses a rate-limited provider for a minute", () => {
    const h = new Health();
    h.failure("groq", "rate", 0);
    expect(h.isOpen("groq", 59_000)).toBe(true);
    expect(h.isOpen("groq", 61_000)).toBe(false);
  });
  it("opens only after three consecutive server failures", () => {
    const h = new Health();
    h.failure("groq", "server", 0);
    h.failure("groq", "timeout", 0);
    expect(h.isOpen("groq", 1)).toBe(false);
    h.failure("groq", "network", 0);
    expect(h.isOpen("groq", 1)).toBe(true);
    expect(h.isOpen("groq", 31_000)).toBe(false);
  });
  it("resets on success and ignores bad requests", () => {
    const h = new Health();
    h.failure("groq", "server", 0);
    h.failure("groq", "server", 0);
    h.success("groq");
    h.failure("groq", "server", 0);
    expect(h.isOpen("groq", 1)).toBe(false);
    h.failure("openai", "bad_request", 0);
    h.failure("openai", "bad_request", 0);
    h.failure("openai", "bad_request", 0);
    expect(h.isOpen("openai", 1)).toBe(false);
    expect(h.snapshot(1).openai).toBeUndefined();
  });
});

describe("pickJudge", () => {
  it("prefers Claude, then ChatGPT, and skips paused providers", () => {
    const h = new Health();
    expect(pickJudge(all, h, 0)?.id).toBe("anthropic");
    h.failure("anthropic", "auth", 0);
    expect(pickJudge(all, h, 1)?.id).toBe("openai");
    expect(pickJudge(entries({}), h, 0)).toBeNull();
  });
});
