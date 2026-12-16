import type { Register } from "../commitments/register";
import { escalations, onTimeRate } from "../commitments/escalation";
import { registerSummary } from "../commitments/Workbench";
import { bi } from "../i18n";
import type { Lang } from "../i18n";
import { summarise } from "../metrics";
import type { Portfolio } from "../types";

const iso = (d: Date) => d.toISOString().slice(0, 10);

export interface ContextOptions {
  lang: Lang;
  /** Include item titles and owners. Off by default: only counts leave the device. */
  shareTitles: boolean;
  commitments?: Register | null;
  commitmentsToday?: string;
}

/**
 * The facts the assistant may use, as plain text. Counts only unless `shareTitles` is on.
 * Everything here is also what the number check treats as allowed, so nothing outside it can be stated.
 */
export function buildPortfolioContext(portfolio: Portfolio, today: Date, o: ContextOptions): string {
  const s = summarise(portfolio, today);
  const lines = [
    `As of ${iso(today)}.`,
    `Projects: ${s.projects}. Contracts: ${s.contracts}.`,
    `Needs the director's decision: ${s.needsDecision}. Waiting for others: ${s.waiting}. Overdue: ${s.overdue}. Closed this period: ${s.closedThisPeriod}.`,
    `Milestones due in 30 days: ${s.dueIn30}. Contracts ending within 90 days: ${s.expiringIn90}.`,
    `Schedule health: on track ${s.rag.green}, at risk ${s.rag.amber}, delayed ${s.rag.red}, not assessed ${s.rag.grey}.`,
  ];
  if (o.shareTitles) {
    const today10 = iso(today);
    const items = [...portfolio.projects.flatMap((p) => p.attention), ...(portfolio.inbox ?? [])].filter((a) => a.status === "open" && a.due && a.due < today10);
    if (items.length) {
      lines.push("Overdue items:");
      for (const a of items.slice(0, 10)) lines.push(`- ${bi(a.title, o.lang)} (owner ${a.owner ?? "not set"}, due ${a.due})`);
    }
  }
  if (o.commitments && o.commitments.records.length) {
    const t = o.commitmentsToday ?? iso(today);
    const c = registerSummary(o.commitments, t);
    const esc = escalations(o.commitments, t).filter((e) => e.level === "director");
    const ot = onTimeRate(o.commitments, t);
    lines.push(
      `Commitments register: needs decision ${c.decision}, waiting ${c.waiting}, overdue ${c.overdue}, escalated to the director ${esc.length}, closure rate ${c.closureRate === null ? "not available" : `${c.closureRate}%`}, closed on time ${ot.rate === null ? "not available" : `${ot.rate}%`}.`,
    );
    if (o.shareTitles && esc.length) {
      lines.push("Escalated to the director:");
      for (const e of esc.slice(0, 8)) lines.push(`- ${e.record.text} (owner ${e.record.owner ?? "not set"}, due ${e.record.due}, ${e.daysLate} days late)`);
    }
  }
  return lines.join("\n");
}
