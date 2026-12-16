import type { NarratePayload } from "../engine/narrate";

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.length <= max ? v : null);

export function validateReport(input: unknown): NarratePayload | null {
  if (!input || typeof input !== "object") return null;
  const o = input as Record<string, unknown>;
  const lang = o.lang === "ar" ? "ar" : o.lang === "en" ? "en" : null;
  const question = o.question == null ? null : str(o.question, 400);
  const ds = (o.dataset ?? {}) as Record<string, unknown>;
  const dsName = str(ds.name, 160);
  if (!lang || dsName == null || (o.question != null && question == null)) return null;
  if (!Array.isArray(ds.tables) || ds.tables.length > 12) return null;
  const tables = ds.tables.map((t) => {
    const r = (t ?? {}) as Record<string, unknown>;
    const name = str(r.name, 80);
    return name && typeof r.row_count === "number" && Number.isFinite(r.row_count) ? { name, row_count: r.row_count } : null;
  });
  if (tables.includes(null)) return null;
  if (!Array.isArray(o.findings) || o.findings.length === 0 || o.findings.length > 12) return null;
  if (!Array.isArray(o.kpis) || o.kpis.length > 8) return null;
  if (!Array.isArray(o.gaps) || o.gaps.length > 10) return null;
  const findings = o.findings.map((f) => {
    const r = (f ?? {}) as Record<string, unknown>;
    const title = str(r.title, 300);
    const detail = str(r.detail, 700);
    const severity = str(r.severity, 12);
    const recommendation = str(r.recommendation ?? "", 400);
    return title && detail && severity && recommendation != null ? { title, detail, severity, recommendation } : null;
  });
  const kpis = o.kpis.map((k) => {
    const r = (k ?? {}) as Record<string, unknown>;
    const label = str(r.label, 120);
    const unit = str(r.unit ?? "", 24);
    const value = typeof r.value === "number" && Number.isFinite(r.value) ? r.value : str(r.value, 120);
    return label && unit != null && value != null ? { label, value, unit } : null;
  });
  const gaps = o.gaps.map((g) => str(g, 300));
  if (findings.includes(null) || kpis.includes(null) || gaps.includes(null)) return null;
  return {
    lang,
    question,
    dataset: { name: dsName, tables: tables as { name: string; row_count: number }[] },
    findings: findings as NarratePayload["findings"],
    kpis: kpis as NarratePayload["kpis"],
    gaps: gaps as string[],
  };
}

export interface ChatPayload {
  lang: "en" | "ar";
  question: string;
  context: string;
}

export const MAX_CONTEXT = 12_000;

export function validateChat(input: unknown): ChatPayload | null {
  if (!input || typeof input !== "object") return null;
  const o = input as Record<string, unknown>;
  const lang = o.lang === "ar" ? "ar" : o.lang === "en" ? "en" : null;
  const question = str(o.question, 400);
  const context = str(o.context, MAX_CONTEXT);
  if (!lang || !question || !question.trim() || context == null || !context.trim()) return null;
  return { lang, question, context };
}
