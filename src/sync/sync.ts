import { pullFile, pushFile, SyncError, type RepoConfig } from "./github";

export interface FileState {
  /** Blob sha of the remote file at the last successful sync. */
  sha: string;
  /** Hash of the local text at the last successful sync. */
  hash: string;
}

export type SyncState = Record<string, FileState>;

export function hashText(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export type SyncResult =
  | { kind: "up-to-date"; next: FileState }
  | { kind: "created" | "pushed"; next: FileState }
  | { kind: "pulled"; next: FileState; text: string }
  | { kind: "conflict"; remote: { text: string; sha: string }; reason: "both-changed" | "first-sync" }
  | { kind: "invalid-remote"; reason: string }
  | { kind: "skipped"; reason: string };

export interface FileSpec {
  /** File name inside the sync folder. */
  name: string;
  /** Current local text, or null when there is nothing to sync yet. */
  local: string | null;
  /** True when the remote text is acceptable to apply locally (schema check). */
  accept: (remoteText: string) => boolean;
}

/**
 * Decides and performs one file's sync. Never overwrites either side when both changed:
 * it returns a conflict and waits for the person to choose. State is passed in and returned, never hidden.
 */
export async function syncFile(cfg: RepoConfig, spec: FileSpec, state: FileState | undefined, f: typeof fetch = fetch): Promise<SyncResult> {
  const remote = await pullFile(cfg, spec.name, f);
  const message = `ExecFlow sync: ${spec.name}`;

  if (!remote) {
    if (spec.local === null) return { kind: "skipped", reason: "nothing to sync yet" };
    const { sha } = await pushFile(cfg, spec.name, spec.local, null, message, f);
    return { kind: "created", next: { sha, hash: hashText(spec.local) } };
  }

  if (spec.local === null) {
    if (!spec.accept(remote.text)) return { kind: "invalid-remote", reason: "the file on GitHub is not a valid ExecFlow file" };
    return { kind: "pulled", text: remote.text, next: { sha: remote.sha, hash: hashText(remote.text) } };
  }

  const localHash = hashText(spec.local);
  if (!state) {
    if (hashText(remote.text) === localHash) return { kind: "up-to-date", next: { sha: remote.sha, hash: localHash } };
    return { kind: "conflict", remote, reason: "first-sync" };
  }

  const remoteChanged = remote.sha !== state.sha;
  const localChanged = localHash !== state.hash;
  if (!remoteChanged && !localChanged) return { kind: "up-to-date", next: state };
  if (!remoteChanged && localChanged) {
    const { sha } = await pushFile(cfg, spec.name, spec.local, remote.sha, message, f);
    return { kind: "pushed", next: { sha, hash: localHash } };
  }
  if (remoteChanged && !localChanged) {
    if (!spec.accept(remote.text)) return { kind: "invalid-remote", reason: "the file on GitHub is not a valid ExecFlow file" };
    return { kind: "pulled", text: remote.text, next: { sha: remote.sha, hash: hashText(remote.text) } };
  }
  if (hashText(remote.text) === localHash) return { kind: "up-to-date", next: { sha: remote.sha, hash: localHash } };
  return { kind: "conflict", remote, reason: "both-changed" };
}

/** Resolve a conflict by keeping the local copy: overwrite the remote file at its current sha. */
export async function keepMine(cfg: RepoConfig, name: string, local: string, remoteSha: string, f: typeof fetch = fetch): Promise<FileState> {
  const { sha } = await pushFile(cfg, name, local, remoteSha, `ExecFlow sync: ${name} (kept local copy)`, f);
  return { sha, hash: hashText(local) };
}

/** Resolve a conflict by taking the remote copy. The caller applies the text locally. */
export function takeRemote(remote: { text: string; sha: string }): FileState {
  return { sha: remote.sha, hash: hashText(remote.text) };
}

export { SyncError };
