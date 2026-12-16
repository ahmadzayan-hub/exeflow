import { describe, expect, it } from "vitest";
import { makeNumberGuard } from "./guard";
import { orchestrate, rulesScores, type OrchestrateInput } from "./orchestrator";
import { Health } from "./router";
import { anthropicOk, ENV_ALL, entries, makeFetch, openaiOk, status, type Call } from "./test-helpers";

const REQUIRED = ["# Summary", "## Facts"];
const GOOD = (who: string) => `# Summary\nFrom ${who}. Overdue 10 of 20.\n## Facts\nTen of twenty.`;
const guard = makeNumberGuard(["10 of 20 overdue"]);
const base = (over: Partial<OrchestrateInput> & Pick<OrchestrateInput, "fetchImpl">): OrchestrateInput => ({
  task: "report",
  messages: [{ role: "user", content: "write" }],
  mode: "auto",
  entries: entries(ENV_ALL),
  health: new Health(),
  validate: guard,
  required: REQUIRED,
  facts: "10 of 20 overdue",
  ...over,
});

/** Judge calls are the ones whose system prompt names the orchestrator. Pick the candidate containing `wanted`. */
function judgeReply(wanted: string | null) {
  return (c: Call) => {
    const system = String(c.body.system ?? "");
    const isJudge = system.includes("orchestrator of ExecFlow");
    if (!isJudge) return anthropicOk(GOOD("ANTHROPIC"));
    if (wanted === null) return anthropicOk("I like them all");
    const user = JSON.parse(String((c.body.messages as { content: string }[])[0].content)) as { candidates: { label: string; answer: string }[] };
    const hit = user.candidates.find((x) => x.answer.includes(wanted))!;
    return anthropicOk(`{"winner":"${hit.label}","reason":"best grounded"}`);
  };
}
const writers = (j: ReturnType<typeof judgeReply>) => ({
  "api.anthropic.com": j,
  "api.openai.com": openaiOk(GOOD("OPENAI")),
  "models.github.ai": openaiOk(GOOD("COPILOT")),
});

describe("single mode", () => {
  it("fails over to the next provider on a server error", async () => {
    const f = makeFetch({ "api.anthropic.com": status(500), "api.openai.com": openaiOk(GOOD("OPENAI")) });
    const o = await orchestrate(base({ fetchImpl: f.fetch, mode: "single" }));
    expect(o.ok && o.decision.chosen).toBe("openai");
    expect(o.decision.decidedBy).toBe("failover");
    expect(o.decision.failedOver).toBe(true);
    expect(o.decision.candidates.map((c) => c.status)).toEqual(["error", "ok"]);
  });

  it("moves on when an answer fails the number check", async () => {
    const f = makeFetch({ "api.anthropic.com": anthropicOk("# Summary\n99 overdue\n## Facts"), "api.openai.com": openaiOk(GOOD("OPENAI")) });
    const o = await orchestrate(base({ fetchImpl: f.fetch, mode: "single" }));
    expect(o.ok && o.decision.chosen).toBe("openai");
    expect(o.decision.candidates[0]).toMatchObject({ status: "rejected", reason: "number 99 is not in the facts" });
  });

  it("answers from the first provider when nothing goes wrong", async () => {
    const f = makeFetch({ "api.anthropic.com": anthropicOk(GOOD("ANTHROPIC")) });
    const o = await orchestrate(base({ fetchImpl: f.fetch, mode: "single" }));
    expect(o.ok && o.decision.decidedBy).toBe("only-candidate");
    expect(f.calls).toHaveLength(1);
  });

  it("reports all_failed, or rejected when answers existed but failed the checks", async () => {
    const dead = makeFetch({ "api.anthropic.com": status(500), "api.openai.com": "network", "models.github.ai": status(429) });
    const a = await orchestrate(base({ fetchImpl: dead.fetch, mode: "single" }));
    expect(!a.ok && a.error).toBe("all_failed");
    const bad = makeFetch({ "api.anthropic.com": anthropicOk("# Summary 77\n## Facts"), "api.openai.com": status(500), "models.github.ai": status(500) });
    const b = await orchestrate(base({ fetchImpl: bad.fetch, mode: "single" }));
    expect(!b.ok && b.error).toBe("rejected");
  });

  it("returns no_providers when nothing is configured", async () => {
    const o = await orchestrate(base({ fetchImpl: makeFetch({}).fetch, entries: entries({}) }));
    expect(!o.ok && o.error).toBe("no_providers");
  });

  it("forces one provider with no failover when `only` is set", async () => {
    const f = makeFetch({ "api.openai.com": status(500), "api.anthropic.com": anthropicOk(GOOD("A")) });
    const o = await orchestrate(base({ fetchImpl: f.fetch, only: "openai" }));
    expect(!o.ok && o.error).toBe("all_failed");
    expect(f.calls.map((c) => c.url)).toEqual(["https://api.openai.com/v1/chat/completions"]);
    const none = await orchestrate(base({ fetchImpl: f.fetch, only: "groq" }));
    expect(!none.ok && none.error).toBe("no_providers");
  });
});

describe("council", () => {
  it("asks every provider and lets the judge choose", async () => {
    // The fake judge picks whichever candidate mentions OPENAI, wherever it sits in the shuffled list.
    const f2 = makeFetch(writers(judgeReply("OPENAI")));
    const o = await orchestrate(base({ fetchImpl: f2.fetch, seed: 7 }));
    expect(o.ok).toBe(true);
    expect(o.decision.mode).toBe("council");
    expect(o.decision.decidedBy).toBe("judge");
    expect(o.decision.chosen).toBe("openai");
    expect(o.decision.judge).toBe("anthropic");
    expect(o.decision.reason).toContain("best grounded");
    expect(o.decision.candidates).toHaveLength(3);
    // three writers plus one judge call
    expect(f2.calls).toHaveLength(4);
  });

  it("shows the judge candidates in a different order than the provider ranking", async () => {
    const seen: string[] = [];
    const f = makeFetch({
      "api.anthropic.com": (c) => {
        if (String(c.body.system ?? "").includes("orchestrator")) {
          const u = JSON.parse(String((c.body.messages as { content: string }[])[0].content)) as { candidates: { answer: string }[] };
          u.candidates.forEach((x) => seen.push(/From (\w+)/.exec(x.answer)![1]));
          return anthropicOk('{"winner":"A","reason":"x"}');
        }
        return anthropicOk(GOOD("ANTHROPIC"));
      },
      "api.openai.com": openaiOk(GOOD("OPENAI")),
      "models.github.ai": openaiOk(GOOD("COPILOT")),
    });
    const outcomes = await Promise.all([1, 2, 3, 4, 5, 6].map((seed) => orchestrate(base({ fetchImpl: f.fetch, seed, health: new Health() }))));
    expect(outcomes.every((o) => o.ok)).toBe(true);
    expect(new Set(seen.filter((_, i) => i % 3 === 0)).size).toBeGreaterThan(1); // first slot varies with the seed
  });

  it("falls back to the rules score when the judge returns nonsense", async () => {
    const f = makeFetch({
      "api.anthropic.com": judgeReply(null),
      "api.openai.com": openaiOk("# Summary\nFrom OPENAI. 10 of 20."), // missing "## Facts"
      "models.github.ai": openaiOk(GOOD("COPILOT")),
    });
    const o = await orchestrate(base({ fetchImpl: f.fetch }));
    expect(o.ok && o.decision.decidedBy).toBe("rules");
    expect(o.decision.chosen).not.toBe("openai"); // the incomplete answer loses
    expect(o.decision.reason).toContain("rules score");
  });

  it("falls back to the rules score when the judge's winner label does not exist", async () => {
    const f = makeFetch({
      "api.anthropic.com": (c) => (String(c.body.system ?? "").includes("orchestrator") ? anthropicOk('{"winner":"Z","reason":"x"}') : anthropicOk(GOOD("ANTHROPIC"))),
      "api.openai.com": openaiOk(GOOD("OPENAI")),
      "models.github.ai": openaiOk(GOOD("COPILOT")),
    });
    const o = await orchestrate(base({ fetchImpl: f.fetch }));
    expect(o.ok && o.decision.decidedBy).toBe("rules");
  });

  it("still decides when the judge provider is down", async () => {
    const h = new Health();
    const f = makeFetch({
      "api.anthropic.com": (c) => (String(c.body.system ?? "").includes("orchestrator") ? status(500) : anthropicOk(GOOD("ANTHROPIC"))),
      "api.openai.com": openaiOk(GOOD("OPENAI")),
      "models.github.ai": openaiOk(GOOD("COPILOT")),
    });
    const o = await orchestrate(base({ fetchImpl: f.fetch, health: h }));
    expect(o.ok && o.decision.decidedBy).toBe("rules");
  });

  it("rejects a candidate that states an unsupported number, whatever the judge thinks", async () => {
    const f = makeFetch({
      "api.anthropic.com": judgeReply("INVENTED"),
      "api.openai.com": openaiOk("# Summary\nFrom INVENTED. 55 overdue.\n## Facts"),
      "models.github.ai": openaiOk(GOOD("COPILOT")),
    });
    const o = await orchestrate(base({ fetchImpl: f.fetch }));
    expect(o.decision.candidates.find((c) => c.provider === "openai")).toMatchObject({ status: "rejected" });
    expect(o.ok && o.decision.chosen).not.toBe("openai");
  });

  it("uses the lone survivor without calling a judge", async () => {
    const f = makeFetch({
      "api.anthropic.com": status(500),
      "api.openai.com": "network",
      "models.github.ai": openaiOk(GOOD("COPILOT")),
    });
    const o = await orchestrate(base({ fetchImpl: f.fetch }));
    expect(o.ok && o.decision.chosen).toBe("copilot");
    expect(o.decision.decidedBy).toBe("only-candidate");
    expect(f.calls).toHaveLength(3);
  });

  it("reports rejected when every candidate failed the checks", async () => {
    const f = makeFetch({
      "api.anthropic.com": anthropicOk("# Summary 11\n## Facts"),
      "api.openai.com": openaiOk("# Summary 12\n## Facts"),
      "models.github.ai": openaiOk("# Summary 13\n## Facts"),
    });
    const o = await orchestrate(base({ fetchImpl: f.fetch }));
    expect(!o.ok && o.error).toBe("rejected");
    expect(o.decision.candidates).toHaveLength(3);
  });

  it("extends beyond the council when every member fails", async () => {
    const f = makeFetch({
      "api.anthropic.com": status(500),
      "api.openai.com": status(500),
      "models.github.ai": openaiOk(GOOD("COPILOT")),
    });
    const o = await orchestrate(base({ fetchImpl: f.fetch, councilMax: 2, mode: "council" }));
    expect(o.ok && o.decision.chosen).toBe("copilot");
    expect(o.decision.candidates).toHaveLength(3);
  });

  it("works without a judge when judging is turned off", async () => {
    const f = makeFetch(writers(judgeReply("OPENAI")));
    const o = await orchestrate(base({ fetchImpl: f.fetch, judge: false }));
    expect(o.ok && o.decision.decidedBy).toBe("rules");
    expect(f.calls).toHaveLength(3);
  });
});

describe("auto mode", () => {
  it("uses a council for reports and a single provider for chat", async () => {
    const f1 = makeFetch(writers(judgeReply("OPENAI")));
    const r = await orchestrate(base({ fetchImpl: f1.fetch }));
    expect(r.decision.mode).toBe("council");
    const f2 = makeFetch({ "api.openai.com": openaiOk("Ten of twenty."), "api.anthropic.com": anthropicOk("x") });
    const c = await orchestrate(base({ fetchImpl: f2.fetch, task: "chat", required: [], validate: undefined }));
    expect(c.decision.mode).toBe("single");
    expect(f2.calls).toHaveLength(1);
    expect(c.ok && c.decision.chosen).toBe("openai"); // chat prefers ChatGPT first
  });

  it("falls back to single when only one provider exists", async () => {
    const f = makeFetch({ "api.openai.com": openaiOk(GOOD("OPENAI")) });
    const o = await orchestrate(base({ fetchImpl: f.fetch, entries: entries({ OPENAI_API_KEY: "k" }) }));
    expect(o.decision.mode).toBe("single");
  });
});

describe("rulesScores", () => {
  it("prefers complete structure and numbers the others agree on", () => {
    const scores = rulesScores(["# Summary 10 20\n## Facts", "# Summary 10 20\n## Facts", "# Summary 99"], REQUIRED);
    expect(scores[0]).toBeGreaterThan(scores[2]);
    expect(scores[0]).toBeCloseTo(scores[1]);
  });
  it("scores a lone candidate on structure alone", () => {
    expect(rulesScores(["# Summary\n## Facts"], REQUIRED)[0]).toBeCloseTo(1);
  });
});

describe("secrets", () => {
  it("never appear in the outcome", async () => {
    const f = makeFetch(writers(judgeReply("OPENAI")));
    const o = await orchestrate(base({ fetchImpl: f.fetch }));
    expect(JSON.stringify(o)).not.toMatch(/SECRET/);
  });
});
