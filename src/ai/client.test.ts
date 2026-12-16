import { describe, expect, it } from "vitest";
import { askAi, fetchAiStatus } from "./client";
import { buildPortfolioContext } from "./context";
import { buildShowcase } from "../data/showcase";
import { acceptCandidates, emptyRegister, extractMinutes } from "../commitments/register";

const res = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("fetchAiStatus", () => {
  it("reads a status and sends the key header", async () => {
    let seen: Headers | undefined;
    const f = (async (_u: string, init?: RequestInit) => {
      seen = new Headers(init?.headers);
      return res({ enabled: true, requiresKey: true, providers: [{ id: "openai" }], councilMax: 3 });
    }) as unknown as typeof fetch;
    const s = await fetchAiStatus({ key: "k1", fetchImpl: f });
    expect(s).toMatchObject({ enabled: true, requiresKey: true, councilMax: 3 });
    expect(seen?.get("x-execflow-key")).toBe("k1");
  });
  it("is disabled on any failure", async () => {
    expect(await fetchAiStatus({ fetchImpl: (async () => res({}, 500)) as unknown as typeof fetch })).toEqual({ enabled: false, requiresKey: false });
    expect(await fetchAiStatus({ fetchImpl: (async () => Promise.reject(new Error("x"))) as unknown as typeof fetch })).toEqual({ enabled: false, requiresKey: false });
  });
});

describe("askAi", () => {
  it("returns the text and the decision", async () => {
    const f = (async () => res({ ok: true, text: "hi", decision: { chosen: "openai" } })) as unknown as typeof fetch;
    expect(await askAi({ task: "chat" }, { fetchImpl: f })).toMatchObject({ ok: true, text: "hi" });
  });
  it("turns every failure into a result, never a throw", async () => {
    const rejected = (async () => res({ ok: false, error: "rejected", reason: "number 99 is not in the facts", decision: { candidates: [] } }, 422)) as unknown as typeof fetch;
    expect(await askAi({ task: "chat" }, { fetchImpl: rejected })).toMatchObject({ ok: false, error: "rejected", reason: "number 99 is not in the facts" });
    const down = (async () => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
    expect(await askAi({ task: "chat" }, { fetchImpl: down })).toMatchObject({ ok: false, error: "unreachable" });
    const html = (async () => new Response("<html>", { status: 502 })) as unknown as typeof fetch;
    expect(await askAi({ task: "chat" }, { fetchImpl: html })).toMatchObject({ ok: false, error: "http_502" });
  });
});

describe("buildPortfolioContext", () => {
  const now = new Date("2026-12-16T09:00:00Z");
  const portfolio = buildShowcase(now);
  it("contains counts only by default", () => {
    const c = buildPortfolioContext(portfolio, now, { lang: "en", shareTitles: false });
    expect(c).toContain("Needs the director's decision:");
    expect(c).toContain("Schedule health:");
    expect(c).not.toContain("Overdue items:");
    for (const p of portfolio.projects) expect(c).not.toContain(p.name.en);
  });
  it("adds item titles and owners only when asked", () => {
    const c = buildPortfolioContext(portfolio, now, { lang: "en", shareTitles: true });
    expect(c).toContain("Overdue items:");
    expect(c).toMatch(/owner /);
  });
  it("summarises the commitments register, with titles only on request", () => {
    const { candidates } = extractMinutes("Action: Review the offer | Owner: Ali | Due: 2026-11-01", "Minutes", "2026-10-20");
    const reg = acceptCandidates(emptyRegister(), candidates, "2026-10-20");
    const plain = buildPortfolioContext(portfolio, now, { lang: "en", shareTitles: false, commitments: reg });
    expect(plain).toContain("Commitments register:");
    expect(plain).toContain("escalated to the director 1");
    expect(plain).not.toContain("Review the offer");
    const full = buildPortfolioContext(portfolio, now, { lang: "en", shareTitles: true, commitments: reg });
    expect(full).toContain("Review the offer");
  });
});
