import { describe, expect, it } from "vitest";
import { checkRepo, fromBase64, parseRepo, pullFile, pushFile, SyncError, toBase64, type RepoConfig } from "./github";
import { hashText, keepMine, syncFile, takeRemote, type FileSpec } from "./sync";

/** A tiny in-memory GitHub: one private or public repo with a contents API. */
function fakeGitHub(opts: { private?: boolean; files?: Record<string, string> } = {}) {
  const files = new Map<string, { text: string; sha: string }>();
  let n = 0;
  const put = (p: string, text: string) => files.set(p, { text, sha: `sha${++n}` });
  Object.entries(opts.files ?? {}).forEach(([p, t]) => put(p, t));
  const calls: { method: string; url: string; auth?: string; body?: any }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const h = new Headers(init?.headers);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, auth: h.get("authorization") ?? undefined, body });
    const u = new URL(url);
    if (u.pathname === "/repos/o/r") return new Response(JSON.stringify({ private: opts.private ?? true }), { status: opts.private === undefined || opts.private ? 200 : 200 });
    const m = /^\/repos\/o\/r\/contents\/(.+)$/.exec(u.pathname);
    if (!m) return new Response("{}", { status: 404 });
    const p = decodeURIComponent(m[1]);
    if (method === "GET") {
      const hit = files.get(p);
      return hit ? new Response(JSON.stringify({ content: toBase64(hit.text), encoding: "base64", sha: hit.sha }), { status: 200 }) : new Response("{}", { status: 404 });
    }
    const cur = files.get(p);
    if ((cur && body.sha !== cur.sha) || (!cur && body.sha)) return new Response(JSON.stringify({ message: "sha does not match" }), { status: 409 });
    put(p, fromBase64(body.content));
    return new Response(JSON.stringify({ content: { sha: files.get(p)!.sha } }), { status: cur ? 200 : 201 });
  }) as unknown as typeof fetch;
  return { f, files, calls, put };
}

const cfg: RepoConfig = { owner: "o", repo: "r", branch: "main", dir: "exeflow-data", token: "ghp_TOKEN" };
const spec = (local: string | null, accept = (t: string) => t.startsWith("{")): FileSpec => ({ name: "commitments.json", local, accept });
const P = "exeflow-data/commitments.json";

describe("helpers", () => {
  it("parses owner/repo and URLs", () => {
    expect(parseRepo("o/r")).toEqual({ owner: "o", repo: "r" });
    expect(parseRepo("https://github.com/ahmad/exeflow-data.git")).toEqual({ owner: "ahmad", repo: "exeflow-data" });
    expect(parseRepo("not a repo")).toBeNull();
    expect(parseRepo("a/b/c")).toBeNull();
  });
  it("round-trips Arabic text through base64", () => {
    const t = '{"owner":"علي","note":"متابعة العقد ✓"}';
    expect(fromBase64(toBase64(t))).toBe(t);
  });
});

describe("checkRepo", () => {
  it("accepts a private repository", async () => {
    await expect(checkRepo(cfg, fakeGitHub({ private: true }).f)).resolves.toBeUndefined();
  });
  it("refuses a public repository before anything else", async () => {
    const gh = fakeGitHub({ private: false });
    await expect(checkRepo(cfg, gh.f)).rejects.toMatchObject({ code: "public_repo" });
  });
  it("maps auth, missing and network failures", async () => {
    const mk = (status: number) => (async () => new Response("{}", { status })) as unknown as typeof fetch;
    await expect(checkRepo(cfg, mk(401))).rejects.toMatchObject({ code: "auth" });
    await expect(checkRepo(cfg, mk(404))).rejects.toMatchObject({ code: "not_found" });
    await expect(checkRepo(cfg, (async () => Promise.reject(new Error("x"))) as unknown as typeof fetch)).rejects.toMatchObject({ code: "network" });
  });
});

describe("pull and push", () => {
  it("returns null for a missing file and the text and sha for a present one", async () => {
    const gh = fakeGitHub({ files: { [P]: '{"a":1}' } });
    expect(await pullFile(cfg, "missing.json", gh.f)).toBeNull();
    expect(await pullFile(cfg, "commitments.json", gh.f)).toMatchObject({ text: '{"a":1}', sha: "sha1" });
    expect(gh.calls[1].auth).toBe("Bearer ghp_TOKEN");
  });
  it("creates, updates and detects a stale sha", async () => {
    const gh = fakeGitHub();
    const a = await pushFile(cfg, "commitments.json", "{}", null, "m", gh.f);
    const b = await pushFile(cfg, "commitments.json", '{"x":1}', a.sha, "m", gh.f);
    expect(b.sha).not.toBe(a.sha);
    await expect(pushFile(cfg, "commitments.json", "{}", a.sha, "m", gh.f)).rejects.toBeInstanceOf(SyncError);
    await expect(pushFile(cfg, "commitments.json", "{}", a.sha, "m", gh.f)).rejects.toMatchObject({ code: "conflict" });
  });
  it("refuses a file that is too large", async () => {
    await expect(pushFile(cfg, "big.json", "x".repeat(1_000_000), null, "m", fakeGitHub().f)).rejects.toMatchObject({ code: "too_large" });
  });
});

describe("syncFile", () => {
  it("creates the remote file the first time", async () => {
    const gh = fakeGitHub();
    const r = await syncFile(cfg, spec('{"v":1}'), undefined, gh.f);
    expect(r.kind).toBe("created");
    expect(gh.files.get(P)!.text).toBe('{"v":1}');
  });
  it("skips when there is nothing local and nothing remote", async () => {
    expect((await syncFile(cfg, spec(null), undefined, fakeGitHub().f)).kind).toBe("skipped");
  });
  it("pulls a remote file when there is no local data", async () => {
    const r = await syncFile(cfg, spec(null), undefined, fakeGitHub({ files: { [P]: '{"r":1}' } }).f);
    expect(r).toMatchObject({ kind: "pulled", text: '{"r":1}' });
  });
  it("does nothing when neither side changed", async () => {
    const gh = fakeGitHub({ files: { [P]: '{"v":1}' } });
    const state = { sha: "sha1", hash: hashText('{"v":1}') };
    const r = await syncFile(cfg, spec('{"v":1}'), state, gh.f);
    expect(r.kind).toBe("up-to-date");
    expect(gh.calls.filter((c) => c.method === "PUT")).toHaveLength(0);
  });
  it("pushes a local change", async () => {
    const gh = fakeGitHub({ files: { [P]: '{"v":1}' } });
    const state = { sha: "sha1", hash: hashText('{"v":1}') };
    const r = await syncFile(cfg, spec('{"v":2}'), state, gh.f);
    expect(r.kind).toBe("pushed");
    expect(gh.files.get(P)!.text).toBe('{"v":2}');
  });
  it("pulls a remote change when local is untouched", async () => {
    const gh = fakeGitHub({ files: { [P]: '{"v":1}' } });
    const state = { sha: "sha1", hash: hashText('{"v":1}') };
    gh.put(P, '{"v":9}'); // someone else (the phone) updated it
    const r = await syncFile(cfg, spec('{"v":1}'), state, gh.f);
    expect(r).toMatchObject({ kind: "pulled", text: '{"v":9}' });
  });
  it("reports a conflict when both changed and touches nothing", async () => {
    const gh = fakeGitHub({ files: { [P]: '{"v":1}' } });
    const state = { sha: "sha1", hash: hashText('{"v":1}') };
    gh.put(P, '{"v":9}');
    const r = await syncFile(cfg, spec('{"v":2}'), state, gh.f);
    expect(r).toMatchObject({ kind: "conflict", reason: "both-changed" });
    expect(gh.files.get(P)!.text).toBe('{"v":9}');
    expect(gh.calls.filter((c) => c.method === "PUT")).toHaveLength(0);
  });
  it("does not guess on a first sync when both sides differ", async () => {
    const gh = fakeGitHub({ files: { [P]: '{"v":9}' } });
    expect(await syncFile(cfg, spec('{"v":2}'), undefined, gh.f)).toMatchObject({ kind: "conflict", reason: "first-sync" });
    expect((await syncFile(cfg, spec('{"v":9}'), undefined, gh.f)).kind).toBe("up-to-date");
  });
  it("never applies a remote file that fails the schema check", async () => {
    const gh = fakeGitHub({ files: { [P]: "garbage" } });
    expect(await syncFile(cfg, spec(null), undefined, gh.f)).toMatchObject({ kind: "invalid-remote" });
    const state = { sha: "old", hash: hashText('{"v":1}') };
    expect(await syncFile(cfg, spec('{"v":1}'), state, gh.f)).toMatchObject({ kind: "invalid-remote" });
  });
});

describe("resolving a conflict", () => {
  it("keeps mine by overwriting at the remote's current sha", async () => {
    const gh = fakeGitHub({ files: { [P]: '{"v":9}' } });
    const remote = (await pullFile(cfg, "commitments.json", gh.f))!;
    const next = await keepMine(cfg, "commitments.json", '{"v":2}', remote.sha, gh.f);
    expect(gh.files.get(P)!.text).toBe('{"v":2}');
    expect(next.hash).toBe(hashText('{"v":2}'));
  });
  it("takes the remote by recording its sha and hash", () => {
    expect(takeRemote({ text: '{"v":9}', sha: "abc" })).toEqual({ sha: "abc", hash: hashText('{"v":9}') });
  });
});
