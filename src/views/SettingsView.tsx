import { useCallback, useEffect, useState } from "react";
import { askAi, fetchAiStatus, type AiStatus, type ProviderStatus } from "../ai/client";
import { getAccessKey, getMode, getShareTitles, setAccessKey, setMode, setShareTitles } from "../ai/prefs";
import type { Mode } from "../ai/types";
import { SyncPanel } from "../components/SyncPanel";
import type { Lang } from "../i18n";
import type { Portfolio } from "../types";
import { useOnline } from "../ui/hooks";
import { tr } from "../ui/tr";

type Test = { state: "busy" } | { state: "ok"; ms: number } | { state: "fail"; reason: string };

interface Props {
  lang: Lang;
  portfolio: Portfolio;
  onApplyPortfolio: (p: Portfolio) => void;
  canInstall: boolean;
  onInstall: () => void;
}

const ENV_HELP: { id: string; env: string }[] = [
  { id: "Claude", env: "ANTHROPIC_API_KEY" },
  { id: "ChatGPT", env: "OPENAI_API_KEY" },
  { id: "Copilot (GitHub Models)", env: "GITHUB_MODELS_TOKEN" },
  { id: "Groq", env: "GROQ_API_KEY" },
  { id: "OpenRouter", env: "OPENROUTER_API_KEY" },
  { id: "Ollama (local)", env: "OLLAMA_MODEL" },
];

export function SettingsView({ lang, portfolio, onApplyPortfolio, canInstall, onInstall }: Props) {
  const x = tr(lang);
  const online = useOnline();
  const [key, setKey] = useState(getAccessKey);
  const [mode, setModeState] = useState<Mode>(getMode);
  const [titles, setTitles] = useState(getShareTitles);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [tests, setTests] = useState<Record<string, Test>>({});
  const [persisted, setPersisted] = useState<boolean | null>(null);

  const refresh = useCallback(async () => setStatus(await fetchAiStatus({ key: key || undefined })), [key]);
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted).catch(() => setPersisted(null));
  }, []);

  async function test(p: ProviderStatus) {
    setTests((t) => ({ ...t, [p.id]: { state: "busy" } }));
    const r = await askAi({ task: "test", provider: p.id }, { key: key || undefined });
    const ms = r.ok ? r.decision.candidates[0]?.ms ?? 0 : 0;
    setTests((t) => ({ ...t, [p.id]: r.ok ? { state: "ok", ms } : { state: "fail", reason: r.decision?.candidates[0]?.reason ?? r.reason } }));
    void refresh();
  }

  const stateOf = (p: ProviderStatus): { text: string; tone: "ok" | "warn" | "off" } =>
    !p.configured ? { text: x("Not configured", "غير مُعدّ"), tone: "off" } : !p.allowed ? { text: x("Blocked by the allow-list", "محظور بقائمة السماح"), tone: "off" } : p.paused ? { text: x(`Paused (${p.lastError ?? "error"})`, `متوقف مؤقتاً (${p.lastError ?? "خطأ"})`), tone: "warn" } : { text: x("Ready", "جاهز"), tone: "ok" };

  const ready = status?.providers?.filter((p) => p.configured && p.allowed && !p.paused).length ?? 0;

  return (
    <div className="settings">
      <h1 className="visually-hidden">{x("Settings", "الإعدادات")}</h1>

      <section className="settings-card" aria-labelledby="ai-title">
        <h2 id="ai-title">{x("AI models", "نماذج الذكاء الاصطناعي")}</h2>
        <p className="muted">
          {x(
            "ExecFlow can use Claude, ChatGPT, Copilot and others. A router picks the model for each task and moves to the next if one fails. For reports, several models can answer and an orchestrator decides. Keys stay on the server; this page never sees them.",
            "يستطيع ExecFlow استخدام Claude وChatGPT وCopilot وغيرها. يختار الموجّه النموذج لكل مهمة وينتقل إلى التالي إذا فشل أحدها. وفي التقارير يمكن لعدة نماذج أن تجيب ويقرر المنسّق. تبقى المفاتيح على الخادم ولا تراها هذه الصفحة.",
          )}
        </p>

        {status && !status.enabled && (
          <div className="banner banner-demo">
            <strong>{x("AI is not set up on this deployment.", "الذكاء الاصطناعي غير مُعدّ في هذا النشر.")}</strong>
            <p>{x("Add at least one key as an environment variable (Vercel: Project, Settings, Environment Variables; local: .env.local), then redeploy or restart:", "أضف مفتاحاً واحداً على الأقل كمتغير بيئة (في Vercel: المشروع ثم Settings ثم Environment Variables؛ محلياً: ‎.env.local) ثم أعد النشر أو التشغيل:")}</p>
            <ul className="env-list">
              {ENV_HELP.map((e) => (
                <li key={e.env}>
                  {e.id}: <code>{e.env}</code>
                </li>
              ))}
            </ul>
          </div>
        )}

        {status?.requiresKey && (
          <label className="field">
            {x("Access key for this deployment", "مفتاح الوصول لهذا النشر")}
            <input
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => {
                setKey(e.target.value);
                setAccessKey(e.target.value);
              }}
              onBlur={() => void refresh()}
            />
          </label>
        )}

        {status?.providers && (
          <ul className="providers">
            {status.providers.map((p) => {
              const st = stateOf(p);
              const t = tests[p.id];
              return (
                <li key={p.id} className={`prov prov-${st.tone}`}>
                  <div>
                    <strong>{p.label}</strong>
                    <span className="muted"> {p.model ? `· ${p.model}` : ""}</span>
                  </div>
                  <span className={`chip chip-${st.tone}`}>{st.text}</span>
                  {p.configured && p.allowed ? (
                    <button type="button" className="mini" disabled={t?.state === "busy"} onClick={() => void test(p)}>
                      {t?.state === "busy" ? x("Testing…", "جارٍ الاختبار…") : x("Test", "اختبار")}
                    </button>
                  ) : (
                    <span />
                  )}
                  {t && t.state !== "busy" && (
                    <span className={t.state === "ok" ? "ok-text" : "warn-text"} role="status">
                      {t.state === "ok" ? x(`Works (${(t.ms / 1000).toFixed(1)} s)`, `يعمل (${(t.ms / 1000).toFixed(1)} ث)`) : x(`Failed: ${t.reason}`, `فشل: ${t.reason}`)}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="form-grid">
          <label>
            {x("How to answer", "طريقة الإجابة")}
            <select
              value={mode}
              onChange={(e) => {
                const m = e.target.value as Mode;
                setModeState(m);
                setMode(m);
              }}
            >
              <option value="auto">{x("Automatic (council for reports when two or more are ready)", "تلقائي (مجلس للتقارير عند جاهزية نموذجين أو أكثر)")}</option>
              <option value="single">{x("One model, fail over if it errors", "نموذج واحد مع التبديل عند الخطأ")}</option>
              <option value="council">{x(`Council: up to ${status?.councilMax ?? 3} models, the orchestrator decides`, `مجلس: حتى ${status?.councilMax ?? 3} نماذج ويقرر المنسّق`)}</option>
            </select>
          </label>
        </div>
        {mode !== "single" && ready < 2 && status?.enabled && <p className="muted">{x("A council needs two ready models. With one, the router answers from that model.", "يحتاج المجلس نموذجين جاهزين. مع نموذج واحد يجيب الموجّه منه.")}</p>}

        <label className="check">
          <input
            type="checkbox"
            checked={titles}
            onChange={(e) => {
              setTitles(e.target.checked);
              setShareTitles(e.target.checked);
            }}
          />
          <span>{x("Let the assistant see item titles and owners (otherwise only counts are sent)", "السماح للمساعد برؤية عناوين البنود وأسماء المسؤولين (وإلا تُرسل الأعداد فقط)")}</span>
        </label>
        <p className="muted small">
          {x(
            "What leaves the device: findings, KPI values and counts you chose to analyse, never file rows. Every answer is checked: a number that is not in your data is rejected before you see it.",
            "ما يغادر الجهاز: النتائج وقيم المؤشرات والأعداد التي اخترت تحليلها، وليس صفوف الملفات أبداً. تُفحص كل إجابة: أي رقم غير موجود في بياناتك يُرفض قبل أن تراه.",
          )}
        </p>
        <button type="button" className="mini" onClick={() => void refresh()}>
          {x("Refresh status", "تحديث الحالة")}
        </button>
      </section>

      <SyncPanel lang={lang} portfolio={portfolio} onApplyPortfolio={onApplyPortfolio} />

      <section className="settings-card" aria-labelledby="dev-title">
        <h2 id="dev-title">{x("This device", "هذا الجهاز")}</h2>
        <p>
          <span className={`chip chip-${online ? "ok" : "warn"}`}>{online ? x("Online", "متصل") : x("Offline", "غير متصل")}</span>{" "}
          <span className="muted">{x("The app opens offline once it has loaded once; AI and sync need a connection.", "يفتح التطبيق دون اتصال بعد تحميله مرة؛ أما الذكاء الاصطناعي والمزامنة فتحتاجان اتصالاً.")}</span>
        </p>
        <div className="row-actions">
          {canInstall && (
            <button type="button" className="btn btn-primary" onClick={onInstall}>
              {x("Install the app", "تثبيت التطبيق")}
            </button>
          )}
          {persisted === false && typeof navigator.storage?.persist === "function" && (
            <button type="button" className="btn" onClick={() => void navigator.storage.persist().then(setPersisted)}>
              {x("Protect saved data from automatic cleanup", "حماية البيانات المحفوظة من التنظيف التلقائي")}
            </button>
          )}
        </div>
        {persisted === true && <p className="muted small">{x("Saved data is protected from automatic cleanup on this device.", "البيانات المحفوظة محمية من التنظيف التلقائي على هذا الجهاز.")}</p>}
      </section>
    </div>
  );
}
