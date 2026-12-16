import type { SyncState } from "./sync";

const CFG = "exeflow.sync.config.v1";
const STATE = "exeflow.sync.state.v1";
const TOKEN = "exeflow.sync.token";

export interface SyncSettings {
  repo: string;
  branch: string;
  dir: string;
  remember: boolean;
}

export const DEFAULT_SETTINGS: SyncSettings = { repo: "", branch: "main", dir: "exeflow-data", remember: false };

let memoryToken = "";

const ls = () => (typeof localStorage === "undefined" ? undefined : localStorage);
const get = (k: string) => {
  try {
    return ls()?.getItem(k) ?? null;
  } catch {
    return null;
  }
};
const set = (k: string, v: string | null) => {
  try {
    if (v === null) ls()?.removeItem(k);
    else ls()?.setItem(k, v);
  } catch {
    /* storage unavailable: settings last for this page only */
  }
};

export function loadSettings(): SyncSettings {
  try {
    const o = JSON.parse(get(CFG) ?? "{}") as Partial<SyncSettings>;
    return {
      repo: typeof o.repo === "string" ? o.repo : "",
      branch: typeof o.branch === "string" && o.branch ? o.branch : "main",
      dir: typeof o.dir === "string" ? o.dir : "exeflow-data",
      remember: o.remember === true,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: SyncSettings): void {
  set(CFG, JSON.stringify(s));
  if (!s.remember) set(TOKEN, null);
}

/** The token lives in memory unless the person chooses to remember it on this device. */
export function getToken(): string {
  return memoryToken || get(TOKEN) || "";
}

export function setToken(token: string, remember: boolean): void {
  memoryToken = token;
  set(TOKEN, remember && token ? token : null);
}

export function loadState(): SyncState {
  try {
    const o = JSON.parse(get(STATE) ?? "{}") as SyncState;
    return o && typeof o === "object" ? o : {};
  } catch {
    return {};
  }
}

export const saveState = (s: SyncState) => set(STATE, JSON.stringify(s));
export const stateKey = (repo: string, branch: string, dir: string, name: string) => `${repo}@${branch}:${dir}/${name}`;
