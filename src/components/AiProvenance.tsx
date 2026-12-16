import type { Lang } from "../i18n";
import type { Decision, ProviderId } from "../ai/types";
import { tr } from "../ui/tr";

export const PROVIDER_NAMES: Record<ProviderId, { en: string; ar: string }> = {
  anthropic: { en: "Claude", ar: "Claude" },
  openai: { en: "ChatGPT", ar: "ChatGPT" },
  copilot: { en: "Copilot", ar: "Copilot" },
  groq: { en: "Groq", ar: "Groq" },
  openrouter: { en: "OpenRouter", ar: "OpenRouter" },
  ollama: { en: "Ollama (local)", ar: "Ollama (محلي)" },
};

const name = (id: ProviderId | null | undefined, lang: Lang) => (id ? PROVIDER_NAMES[id][lang] : "-");

/** Shows who answered and why. The text it sits under was already checked against your data. */
export function AiProvenance({ decision, lang }: { decision: Decision; lang: Lang }) {
  const x = tr(lang);
  const by = {
    judge: x(`chosen by the orchestrator (${name(decision.judge, lang)})`, `اختارها المنسّق (${name(decision.judge, lang)})`),
    rules: x("chosen by the rules score", "اختيرت بدرجة القواعد"),
    failover: x("answered after an earlier provider failed", "أجاب بعد تعذر مزوّد سابق"),
    "only-candidate": decision.mode === "council" ? x("the only answer that passed the checks", "الإجابة الوحيدة التي اجتازت الفحوص") : x("single provider", "مزوّد واحد"),
    none: "",
  }[decision.decidedBy];
  const asked = decision.candidates.length;
  return (
    <details className="ai-prov">
      <summary>
        <span className="chip chip-ai">{decision.mode === "council" ? x(`Council of ${asked}`, `مجلس من ${asked}`) : x("Single", "مزوّد واحد")}</span>
        <strong>{name(decision.chosen, lang)}</strong>
        <span className="muted"> · {by}</span>
      </summary>
      <p className="muted">{decision.reason}</p>
      <ul className="ai-cands">
        {decision.candidates.map((c, i) => (
          <li key={`${c.provider}-${i}`} className={`cand cand-${c.status}`}>
            <span className="cand-name">{name(c.provider, lang)}</span>
            <span className="muted">{c.model}</span>
            <span>
              {c.status === "ok" ? x("answered", "أجاب") : c.status === "rejected" ? x(`rejected: ${c.reason}`, `رُفضت: ${c.reason}`) : x(`failed: ${c.reason}`, `تعذر: ${c.reason}`)}
              {c.ms ? ` · ${(c.ms / 1000).toFixed(1)} s` : ""}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
