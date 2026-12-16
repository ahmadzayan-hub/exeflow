import type { Mode } from "./types";

// Same key the earlier narration feature used, so a saved access key keeps working.
const KEY_STORE = "exeflow.narrate.key";
const MODE_STORE = "exeflow.ai.mode";
const TITLES_STORE = "exeflow.ai.titles";

const read = (s: Storage | undefined, k: string): string | null => {
  try {
    return s?.getItem(k) ?? null;
  } catch {
    return null;
  }
};
const write = (s: Storage | undefined, k: string, v: string | null) => {
  try {
    if (v === null) s?.removeItem(k);
    else s?.setItem(k, v);
  } catch {
    /* storage unavailable: the choice lasts for this page only */
  }
};
const session = () => (typeof sessionStorage === "undefined" ? undefined : sessionStorage);
const local = () => (typeof localStorage === "undefined" ? undefined : localStorage);

export const getAccessKey = () => read(session(), KEY_STORE) ?? "";
export const setAccessKey = (v: string) => write(session(), KEY_STORE, v || null);

export function getMode(): Mode {
  const v = read(local(), MODE_STORE);
  return v === "single" || v === "council" ? v : "auto";
}
export const setMode = (m: Mode) => write(local(), MODE_STORE, m === "auto" ? null : m);

/** Item titles and owners can be sensitive. They leave the device only when this is on, and it is off by default. */
export const getShareTitles = () => read(local(), TITLES_STORE) === "1";
export const setShareTitles = (on: boolean) => write(local(), TITLES_STORE, on ? "1" : null);
