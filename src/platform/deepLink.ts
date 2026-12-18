import type { Lang } from "../i18n";

/**
 * Deep links from RailMind (ADR-004 Phase D in RailMind Agent OS).
 *
 * RailMind opens ExecFlow with parameters inside the hash, after the view name:
 *   #/commitments?focus=<record id>&rm_entity=<platform id>&rm_ref=<evidence key>&rm_lang=ar
 * `focus` is ExecFlow's own record id. `rm_*` come from the Platform Contract.
 * A deep link opens a page and highlights a record. It never changes data.
 */
export interface DeepLink {
  /** ExecFlow commitment id to highlight. */
  focus: string | null;
  /** RailMind platform id (for example dec_...), shown for traceability only. */
  platformEntity: string | null;
  /** Evidence reference key (sourceSystem:entityType:entityId). */
  platformRef: string | null;
  lang: Lang | null;
  fromRailMind: boolean;
}

const SAFE_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const safe = (value: string | null): string | null => (value && SAFE_ID.test(value) ? value : null);

export const NO_LINK: DeepLink = { focus: null, platformEntity: null, platformRef: null, lang: null, fromRailMind: false };

export function parseDeepLink(hash: string): DeepLink {
  const at = hash.indexOf("?");
  if (at < 0) return NO_LINK;
  const params = new URLSearchParams(hash.slice(at + 1));
  const raw = params.get("rm_lang");
  const lang = raw === "ar" || raw === "en" ? raw : null;
  const platformEntity = safe(params.get("rm_entity"));
  const platformRef = safe(params.get("rm_ref"));
  return {
    focus: safe(params.get("focus")),
    platformEntity,
    platformRef,
    lang,
    fromRailMind: Boolean(platformEntity || platformRef || lang),
  };
}

/**
 * The RailMind address for the "Back to RailMind" link, from VITE_RAILMIND_URL.
 * https only, or http on a loopback host. Anything else gives no link.
 */
export function railMindUrl(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(raw.trim());
    const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (!(url.protocol === "https:" || (url.protocol === "http:" && loopback))) return null;
    if (url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** The hash RailMind should use to open one commitment. */
export function commitmentHash(recordId: string): string | null {
  return SAFE_ID.test(recordId) ? `#/commitments?focus=${encodeURIComponent(recordId)}` : null;
}
