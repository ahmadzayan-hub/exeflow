import { numbersIn } from "../engine/gate";
import type { Verdict } from "./types";

const round2 = (n: number) => Math.round(n * 100) / 100;
/** Markdown list markers (1. 2.) are layout, not claims. */
const stripMarkers = (md: string) => md.replace(/^\s*\d+[.)]\s+/gm, "");

/** Rejects any text that states a number that is not in the facts it was given. Same rule as the report check. */
export function makeNumberGuard(sources: string[], extraSmallInts = 0): (text: string) => Verdict {
  const allowed = new Set<number>();
  for (const s of sources) for (const n of numbersIn(s)) allowed.add(Math.abs(round2(n)));
  for (let i = 0; i <= extraSmallInts; i++) allowed.add(i);
  return (text) => {
    for (const n of numbersIn(stripMarkers(text))) {
      if (!allowed.has(Math.abs(round2(n)))) return { ok: false, reason: `number ${n} is not in the facts` };
    }
    return { ok: true };
  };
}

export function hasHeadings(required: string[]): (text: string) => Verdict {
  return (text) => {
    const missing = required.filter((h) => !text.includes(h));
    return missing.length ? { ok: false, reason: `missing heading ${missing[0]}` } : { ok: true };
  };
}

export const allOf = (...checks: ((t: string) => Verdict)[]) => (text: string): Verdict => {
  for (const c of checks) {
    const v = c(text);
    if (!v.ok) return v;
  }
  return { ok: true };
};
