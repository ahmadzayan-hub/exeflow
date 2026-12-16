import { useEffect, useState } from "react";
import { askAi, fetchAiStatus, type AiStatus } from "../ai/client";
import { buildPortfolioContext } from "../ai/context";
import { getAccessKey, getMode, getShareTitles } from "../ai/prefs";
import type { Decision } from "../ai/types";
import { readRegister } from "../commitments/register";
import type { Lang } from "../i18n";
import type { Portfolio } from "../types";
import { tr } from "../ui/tr";
import { AiProvenance } from "./AiProvenance";

const SUGGESTIONS = [
  { en: "What needs my decision this week?", ar: "ما الذي يحتاج قراري هذا الأسبوع؟" },
  { en: "What is overdue and who should I chase?", ar: "ما المتأخر ومن يجب أن أتابعه؟" },
  { en: "Summarise the position in three sentences.", ar: "لخّص الوضع في ثلاث جمل." },
];

/** Ask a question about the portfolio. Only counts are sent unless item titles are switched on in Settings. */
export function AskPanel({ portfolio, today, lang, onSettings }: { portfolio: Portfolio; today: Date; lang: Lang; onSettings: () => void }) {
  const x = tr(lang);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ text: string; decision: Decision } | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void fetchAiStatus({ key: getAccessKey() || undefined }).then((s) => live && setStatus(s));
    return () => {
      live = false;
    };
  }, []);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    setBusy(true);
    setNote(null);
    setAnswer(null);
    const context = buildPortfolioContext(portfolio, today, { lang, shareTitles: getShareTitles(), commitments: readRegister().register });
    const r = await askAi({ task: "chat", mode: getMode(), lang, question: text, context }, { key: getAccessKey() || undefined });
    setBusy(false);
    if (r.ok) setAnswer({ text: r.text, decision: r.decision });
    else if (r.error === "rejected") setNote(x("The AI answer was discarded because it stated a number that is not in your data. Nothing was shown.", "تم تجاهل إجابة الذكاء الاصطناعي لأنها ذكرت رقماً غير موجود في بياناتك. لم يُعرض شيء."));
    else if (r.error === "unauthorised") setNote(x("The access key is missing or wrong. Add it in Settings.", "مفتاح الوصول ناقص أو خاطئ. أضفه في الإعدادات."));
    else if (r.error === "rate_limited") setNote(x("Too many questions for now. Try again in a few minutes.", "أسئلة كثيرة الآن. حاول بعد دقائق."));
    else setNote(x(`No AI provider could answer (${r.reason}).`, `تعذر على مزوّدي الذكاء الاصطناعي الإجابة (${r.reason}).`));
  }

  if (status && !status.enabled) {
    return (
      <section className="ask ask-off" aria-label={x("Ask ExecFlow", "اسأل ExecFlow")}>
        <p className="muted">{x("AI answers are off. Add a provider key to the deployment or to .env.local, then check Settings.", "إجابات الذكاء الاصطناعي متوقفة. أضف مفتاح مزوّد إلى النشر أو إلى ‎.env.local ثم راجع الإعدادات.")}</p>
        <button type="button" className="mini" onClick={onSettings}>
          {x("Open Settings", "فتح الإعدادات")}
        </button>
      </section>
    );
  }

  return (
    <section className="ask" aria-label={x("Ask ExecFlow", "اسأل ExecFlow")}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(q);
        }}
      >
        <label htmlFor="ask-q" className="ask-label">
          {x("Ask ExecFlow", "اسأل ExecFlow")}
        </label>
        <div className="ask-row">
          <input id="ask-q" type="text" value={q} maxLength={400} onChange={(e) => setQ(e.target.value)} placeholder={x("e.g. What is overdue and who should I chase?", "مثال: ما المتأخر ومن يجب أن أتابعه؟")} />
          <button type="submit" className="btn btn-primary" disabled={busy || !q.trim() || !status}>
            {busy ? x("Thinking…", "جارٍ التفكير…") : x("Ask", "اسأل")}
          </button>
        </div>
      </form>
      <div className="ask-chips">
        {SUGGESTIONS.map((s) => (
          <button
            key={s.en}
            type="button"
            className="chip"
            disabled={busy || !status}
            onClick={() => {
              const t = lang === "ar" ? s.ar : s.en;
              setQ(t);
              void ask(t);
            }}
          >
            {lang === "ar" ? s.ar : s.en}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {answer && (
          <div className="ask-answer">
            <p className="ask-text" dir="auto">{answer.text}</p>
            <AiProvenance decision={answer.decision} lang={lang} />
            <p className="muted ask-foot">{x("Every number above was checked against your data. Counts only were sent.", "تم التحقق من كل رقم أعلاه مقابل بياناتك. أُرسلت الأعداد فقط.")}</p>
          </div>
        )}
        {note && <p className="banner banner-demo">{note}</p>}
      </div>
    </section>
  );
}
