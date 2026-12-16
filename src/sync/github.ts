const API = "https://api.github.com";

export type SyncErrorCode = "public_repo" | "auth" | "not_found" | "conflict" | "rate_limited" | "network" | "invalid" | "too_large";

export class SyncError extends Error {
  constructor(public code: SyncErrorCode, message?: string) {
    super(message ?? code);
    this.name = "SyncError";
  }
}

export interface RepoConfig {
  owner: string;
  repo: string;
  branch: string;
  dir: string;
  token: string;
}

/** "owner/repo" or a github.com URL. Returns null for anything else. */
export function parseRepo(input: string): { owner: string; repo: string } | null {
  const m = /^(?:https?:\/\/github\.com\/)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(input.trim());
  return m ? { owner: m[1], repo: m[2] } : null;
}

const MAX_BYTES = 900_000; // the contents API serves files up to 1 MB inline

export function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function fromBase64(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ""));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}

const path = (cfg: RepoConfig, name: string) => [...cfg.dir.split("/").filter(Boolean), name].map(encodeURIComponent).join("/");

async function call(cfg: RepoConfig, url: string, init: RequestInit, f: typeof fetch): Promise<Response> {
  try {
    return await f(`${API}${url}`, {
      ...init,
      headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", Authorization: `Bearer ${cfg.token}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...((init.headers as Record<string, string>) ?? {}) },
    });
  } catch {
    throw new SyncError("network", "GitHub could not be reached");
  }
}

function fail(res: Response): never {
  if (res.status === 401) throw new SyncError("auth", "The token was rejected");
  if (res.status === 403 || res.status === 429) throw new SyncError(res.headers.get("x-ratelimit-remaining") === "0" || res.status === 429 ? "rate_limited" : "auth", "GitHub refused the request");
  if (res.status === 404) throw new SyncError("not_found", "Repository, branch or file not found, or the token cannot see it");
  throw new SyncError("invalid", `GitHub answered ${res.status}`);
}

/**
 * Data is written only to a PRIVATE repository. A public one is refused before anything is read or written:
 * organisational records must never be one wrong click away from the open internet.
 */
export async function checkRepo(cfg: RepoConfig, f: typeof fetch = fetch): Promise<void> {
  const res = await call(cfg, `/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`, { method: "GET" }, f);
  if (!res.ok) fail(res);
  const body = (await res.json().catch(() => null)) as { private?: unknown } | null;
  if (body?.private !== true) throw new SyncError("public_repo", "This repository is public. Sync only writes to a private repository.");
}

export interface RemoteFile {
  text: string;
  sha: string;
}

export async function pullFile(cfg: RepoConfig, name: string, f: typeof fetch = fetch): Promise<RemoteFile | null> {
  const res = await call(cfg, `/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${path(cfg, name)}?ref=${encodeURIComponent(cfg.branch)}`, { method: "GET" }, f);
  if (res.status === 404) return null;
  if (!res.ok) fail(res);
  const body = (await res.json().catch(() => null)) as { content?: unknown; encoding?: unknown; sha?: unknown; size?: unknown } | null;
  if (!body || typeof body.sha !== "string") throw new SyncError("invalid", "Unexpected reply from GitHub");
  if (body.encoding !== "base64" || typeof body.content !== "string") throw new SyncError("too_large", "The file is too large to sync");
  return { text: fromBase64(body.content), sha: body.sha };
}

export async function pushFile(cfg: RepoConfig, name: string, text: string, baseSha: string | null, message: string, f: typeof fetch = fetch): Promise<{ sha: string }> {
  if (new TextEncoder().encode(text).length > MAX_BYTES) throw new SyncError("too_large", "The file is too large to sync");
  const res = await call(cfg, `/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${path(cfg, name)}`, { method: "PUT", body: JSON.stringify({ message, content: toBase64(text), branch: cfg.branch, ...(baseSha ? { sha: baseSha } : {}) }) }, f);
  if (res.status === 409 || res.status === 422) throw new SyncError("conflict", "The file changed on GitHub since it was last read");
  if (!res.ok) fail(res);
  const body = (await res.json().catch(() => null)) as { content?: { sha?: unknown } } | null;
  const sha = body?.content?.sha;
  if (typeof sha !== "string") throw new SyncError("invalid", "Unexpected reply from GitHub");
  return { sha };
}
