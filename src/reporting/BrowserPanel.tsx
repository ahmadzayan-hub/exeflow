import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { askAi, fetchAiStatus } from "../ai/client";
import { getAccessKey, getMode, setAccessKey } from "../ai/prefs";
import type { Decision } from "../ai/types";
import { AiProvenance } from "../components/AiProvenance";
import { analyse, buildNarratePayload, loadBuffer, narrate, profileDataset, type LocalDataset } from "../engine";
import { clearDatasets, listDatasets, loadStored, removeDataset, saveDataset, type DatasetMeta } from "../engine/store";
import { parseFile, type ParseJob } from "../engine/workerClient";
import { checkNarration } from "../engine/narrate";
import type { Lang } from "../i18n";
import { tr } from "../ui/tr";
import type { RunResult } from "./api";
import { RunView } from "./RunView";
import { SAMPLE_NAME, sampleCsv } from "./sample";

interface NarrationStatus {
  enabled: boolean;
  requiresKey: boolean;
  /** `router` is /api/ai (several models, orchestrator). `legacy` is the single-model /api/narrate. */
  via: "router" | "legacy" | "none";
}

async function readNarrationStatus(): Promise<NarrationStatus> {
  const router = await fetchAiStatus({ key: getAccessKey() || undefined });
  if (router.enabled) return { enabled: true, requiresKey: router.requiresKey, via: "router" };
  try {
    const res = await fetch("/api/narrate", { headers: { Accept: "application/json" } });
    if (!res.ok) return { enabled: router.requiresKey, requiresKey: router.requiresKey, via: router.requiresKey ? "router" : "none" };
    const body = (await res.json()) as Partial<NarrationStatus>;
    return { enabled: body.enabled === true, requiresKey: body.requiresKey === true, via: body.enabled === true ? "legacy" : "none" };
  } catch {
    return { enabled: router.requiresKey, requiresKey: router.requiresKey, via: router.requiresKey ? "router" : "none" };
  }
}

const sessionKey = getAccessKey;
const persistKey = setAccessKey;

export function BrowserPanel({ lang }: { lang: Lang }) {
  const x = tr(lang);
  const [dataset, setDataset] = useState<LocalDataset | null>(null);
  const [isSample, setIsSample] = useState(false);
  const [question, setQuestion] = useState("");
  const [reportLang, setReportLang] = useState<Lang>(lang);
  const [result, setResult] = useState<RunResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [showRejected, setShowRejected] = useState(false);
  const [narration, setNarration] = useState<NarrationStatus>({ enabled: false, requiresKey: false, via: "none" });
  const [accessKey, setAccessKey] = useState(sessionKey);
  const [ai, setAi] = useState<{ md: string; model: string; decision?: Decision } | null>(null);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [stored, setStored] = useState<DatasetMeta[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [queue, setQueue] = useState<{ name: string; state: "waiting" | "reading" | "done" | "error"; note?: string }[]>([]);
  const job = useRef<ParseJob | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const run = useCallback((ds: LocalDataset, q: string, l: Lang) => {
    try {
      setResult(analyse(ds, { question: q, lang: l }));
      setAi(null);
      setAiNote(null);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  const useSample = useCallback(async () => {
    setBusy(true);
    try {
      const ds = await loadBuffer(SAMPLE_NAME, new TextEncoder().encode(sampleCsv()));
      setDataset(ds);
      setIsSample(true);
      run(ds, "", reportLang);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [reportLang, run]);

  // Reopen the newest saved file; with none saved, open a working example so the first look shows what the screen does.
  useEffect(() => {
    void (async () => {
      const list = await listDatasets();
      setStored(list);
      if (list.length) {
        const ds = await loadStored(list[0].id);
        if (ds) {
          setDataset(ds);
          setIsSample(false);
          setActiveId(list[0].id);
          run(ds, "", reportLang);
          return;
        }
      }
      await useSample();
    })();
    void readNarrationStatus().then(setNarration);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onFiles(picked: File[]) {
    const list = picked.slice(0, 10);
    if (!list.length) return;
    setBusy(true);
    setError(null);
    setQueue(list.map((f) => ({ name: f.name, state: "waiting" as const })));
    let last: { ds: LocalDataset; id: string | null } | null = null;
    let firstFailure: string | null = null;
    const notKept: string[] = [];
    for (let i = 0; i < list.length; i++) {
      setQueue((q) => q.map((r, k) => (k === i ? { ...r, state: "reading" as const } : r)));
      const j = parseFile(list[i]);
      job.current = j;
      try {
        const ds = await j.promise;
        let id: string | null = null;
        try {
          id = (await saveDataset(ds)).id;
        } catch {
          notKept.push(list[i].name);
        }
        last = { ds, id };
        setQueue((q) => q.map((r, k) => (k === i ? { ...r, state: "done" as const } : r)));
      } catch (e) {
        const cancelled = (e as Error).name === "AbortError";
        const note = cancelled ? x("cancelled", "أُلغي") : (e as Error).message;
        firstFailure = firstFailure ?? (cancelled ? null : note);
        setQueue((q) => q.map((r, k) => (k === i ? { ...r, state: "error" as const, note } : r)));
        if (cancelled) break;
      }
    }
    job.current = null;
    setStored(await listDatasets());
    if (last) {
      setDataset(last.ds);
      setIsSample(false);
      setActiveId(last.id);
      setQuestion("");
      run(last.ds, "", reportLang);
    }
    if (list.length === 1 && firstFailure) setError(firstFailure);
    if (notKept.length) setError(x(`Analysed but not kept on this device (storage is full or blocked): ${notKept.join(", ")}`, `تم التحليل لكن لم يُحفظ على هذا الجهاز (التخزين ممتلئ أو محظور): ${notKept.join("، ")}`));
    setBusy(false);
  }

  async function openStored(meta: DatasetMeta) {
    setBusy(true);
    const ds = await loadStored(meta.id);
    setBusy(false);
    if (!ds) {
      setError(x("That saved file could not be opened.", "تعذر فتح الملف المحفوظ."));
      setStored(await listDatasets());
      return;
    }
    setDataset(ds);
    setIsSample(false);
    setActiveId(meta.id);
    setQuestion("");
    run(ds, "", reportLang);
  }

  async function forget(meta: DatasetMeta) {
    await removeDataset(meta.id);
    setStored(await listDatasets());
    if (activeId === meta.id) setActiveId(null);
  }

  async function polish() {
    if (!result) return;
    setAiBusy(true);
    setAiNote(null);
    try {
      const payload = buildNarratePayload(result);
      if (narration.via === "router") {
        const r = await askAi({ task: "report", mode: getMode(), ...payload }, { key: accessKey || undefined });
        if (r.ok) {
          // The server already checked the numbers; checking again here costs nothing and does not trust the network.
          const again = checkNarration(r.text, payload);
          if (again.ok) {
            setAi({ md: r.text, model: r.decision.model ?? "AI", decision: r.decision });
            return;
          }
          setAiNote(x(`The AI draft was discarded because it contained a number that is not in your data (${again.reason}). The verified report is unchanged.`, `تم تجاهل مسودة الذكاء الاصطناعي لأنها تحتوي على رقم غير موجود في بياناتك (${again.reason}). التقرير الموثق لم يتغير.`));
        } else if (r.error === "rejected") {
          setAiNote(x(`Every AI draft was discarded because it contained a number that is not in your data (${r.reason}). The verified report is unchanged.`, `تم تجاهل كل مسودات الذكاء الاصطناعي لأنها تحتوي أرقاماً غير موجودة في بياناتك (${r.reason}). التقرير الموثق لم يتغير.`));
        } else if (r.error === "unauthorised") {
          setAiNote(x("The access key is missing or wrong.", "مفتاح الوصول ناقص أو خاطئ."));
        } else {
          setAiNote(x(`No AI provider could write the report (${r.reason}). The verified report is unchanged.`, `تعذر على مزوّدي الذكاء الاصطناعي كتابة التقرير (${r.reason}). التقرير الموثق لم يتغير.`));
        }
        return;
      }
      const out = await narrate(payload, { accessKey: accessKey || undefined });
      if (out.ok) {
        setAi({ md: out.report_md, model: out.model });
        setAiNote(null);
      } else {
        setAiNote(x(`The AI draft was discarded because it contained a number that is not in your data (${out.reason}). The verified report is unchanged.`, `تم تجاهل مسودة الذكاء الاصطناعي لأنها تحتوي على رقم غير موجود في بياناتك (${out.reason}). التقرير الموثق لم يتغير.`));
      }
    } catch (e) {
      setAiNote((e as Error).message);
    } finally {
      setAiBusy(false);
    }
  }

  function download() {
    if (!result) return;
    const blob = new Blob([ai?.md ?? result.report_md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `execflow-report-${(dataset?.name ?? "data").replace(/[^\w-]+/g, "_")}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  const profile = useMemo(() => (dataset ? profileDataset(dataset) : null), [dataset]);

  return (
    <div className="browser-panel">
      <div
        className={`dropzone ${dragging ? "drag" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const fs = Array.from(e.dataTransfer.files ?? []);
          if (fs.length) void onFiles(fs);
        }}
      >
        <div>
          <strong>{x("Drop CSV or Excel files here (several at once)", "أفلت ملفات CSV أو Excel هنا (عدة ملفات معاً)")}</strong>
          <p className="muted small">{x("Read on this device in the background, and kept here so they are still there after a reload. Nothing is uploaded.", "تُقرأ على هذا الجهاز في الخلفية وتُحفظ هنا لتبقى بعد إعادة التحميل. لا يُرفع أي شيء.")}</p>
        </div>
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => fileRef.current?.click()} disabled={busy}>
            {x("Choose file", "اختيار ملف")}
          </button>
          <button type="button" className="btn" onClick={() => void useSample()} disabled={busy}>
            {x("Use sample data", "استخدام بيانات عيّنة")}
          </button>
          {busy && queue.length > 0 && (
            <button type="button" className="btn" onClick={() => job.current?.cancel()}>
              {x("Cancel", "إلغاء")}
            </button>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          hidden
          accept=".csv,.tsv,.xlsx,.xlsm"
          multiple
          onChange={(e) => {
            const fs = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (fs.length) void onFiles(fs);
          }}
        />
      </div>

      {queue.length > 0 && (
        <ul className="upload-queue" aria-live="polite">
          {queue.map((q, i) => (
            <li key={`${q.name}-${i}`} className={`uq uq-${q.state}`}>
              <span className="uq-name">{q.name}</span>
              <span className="muted">
                {q.state === "waiting" && x("waiting", "بالانتظار")}
                {q.state === "reading" && x("reading…", "جارٍ القراءة…")}
                {q.state === "done" && x("ready", "جاهز")}
                {q.state === "error" && (q.note ?? x("failed", "فشل"))}
              </span>
            </li>
          ))}
        </ul>
      )}

      {stored.length > 0 && (
        <details className="stored" open={stored.length > 1}>
          <summary>{x(`Your files (${stored.length})`, `ملفاتك (${stored.length})`)}</summary>
          <ul className="stored-list">
            {stored.map((m) => (
              <li key={m.id} className={m.id === activeId ? "active" : ""}>
                <span className="stored-name">{m.name}</span>
                <span className="muted small">
                  {m.rows.toLocaleString("en-US")} {x("rows", "صف")} · {new Date(m.savedAt).toLocaleDateString(lang === "ar" ? "ar-AE" : "en-GB")}
                </span>
                <span className="row-actions">
                  <button type="button" className="mini" disabled={busy || m.id === activeId} onClick={() => void openStored(m)}>
                    {m.id === activeId ? x("Open now", "مفتوح الآن") : x("Open", "فتح")}
                  </button>
                  <button type="button" className="mini" disabled={busy} onClick={() => void forget(m)}>
                    {x("Remove", "حذف")}
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="mini"
            disabled={busy}
            onClick={() =>
              void clearDatasets().then(async () => {
                setStored([]);
                setActiveId(null);
              })
            }
          >
            {x("Remove all saved files", "حذف كل الملفات المحفوظة")}
          </button>
        </details>
      )}

      {error && (
        <div className="banner banner-error" role="alert">
          {error}
        </div>
      )}

      {dataset && (
        <div className="panel">
          <div className="panel-head">
            <h3>
              {dataset.filename}
              {isSample && <span className="tag tag-illustrative">{x("sample", "عيّنة")}</span>}
            </h3>
            <span className="muted small">
              {dataset.tables.length} {x("tables", "جداول")} · {dataset.tables.reduce((a, t) => a + t.rows.length, 0).toLocaleString("en-US")} {x("rows", "صف")}
            </span>
          </div>
          <label className="field">
            <span>{x("Question for the analyst (optional)", "سؤال للمحلل (اختياري)")}</span>
            <textarea rows={2} value={question} dir="auto" onChange={(e) => setQuestion(e.target.value)} placeholder={x("e.g. Which system drives failures, and is it getting worse?", "مثال: أي نظام يقود الأعطال، وهل يتفاقم؟")} />
          </label>
          <div className="ask-row">
            <label className="select">
              <span>{x("Report language", "لغة التقرير")}</span>
              <select
                value={reportLang}
                onChange={(e) => {
                  const l = e.target.value as Lang;
                  setReportLang(l);
                  run(dataset, question, l);
                }}
              >
                <option value="en">English</option>
                <option value="ar">العربية</option>
              </select>
            </label>
            <button type="button" className="btn btn-primary" onClick={() => run(dataset, question, reportLang)}>
              {x("Run analysis", "تشغيل التحليل")}
            </button>
          </div>
          {profile && (
            <details className="runs">
              <summary>{x("Data profile: what the engine saw", "ملف البيانات: ما رآه المحرك")}</summary>
              {profile.tables.map((t) => (
                <div key={t.name} className="scroll-x">
                  <p className="small">
                    <strong>{t.name}</strong> · {t.row_count} {x("rows", "صف")}
                  </p>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{x("Column", "العمود")}</th>
                        <th>{x("Kind", "النوع")}</th>
                        <th>{x("Missing", "الناقص")}</th>
                        <th>{x("Distinct", "المتميز")}</th>
                        <th>{x("Range or top values", "النطاق أو أعلى القيم")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {t.columns.map((c) => (
                        <tr key={c.name}>
                          <td dir="auto">{c.name}</td>
                          <td>{c.kind}</td>
                          <td>{c.null_pct}%</td>
                          <td>{c.distinct}</td>
                          <td className="small" dir="auto">
                            {c.top ? c.top.map((v) => `${v.value} (${v.count})`).join(", ") : c.min != null ? `${c.min} to ${c.max}` : ""}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </details>
          )}
        </div>
      )}

      {result && (
        <RunView
          result={result}
          lang={lang}
          showRejected={showRejected}
          onToggleRejected={() => setShowRejected((v) => !v)}
          onDownload={download}
          reportMd={ai?.md}
          reportBadge={
            <>
              {ai?.decision && <AiProvenance decision={ai.decision} lang={lang} />}
            <p className={`provenance ${ai ? "ai" : ""}`}>
              {ai
                ? x(`AI wording by ${ai.model}. Every number was checked against your data before it replaced the verified text.`, `صياغة بواسطة ${ai.model}. تم التحقق من كل رقم مقابل بياناتك قبل أن تحل محل النص الموثق.`)
                : x("Verified report: every number is computed from your data and traceable to an evidence id.", "تقرير موثق: كل رقم محسوب من بياناتك وقابل للتتبع إلى معرّف دليل.")}
            </p>
            </>
          }
          reportActions={
            narration.enabled ? (
              <>
                {narration.requiresKey && !ai && (
                  <input
                    className="key-input"
                    type="password"
                    value={accessKey}
                    placeholder={x("Access key", "مفتاح الوصول")}
                    aria-label={x("Access key", "مفتاح الوصول")}
                    onChange={(e) => {
                      setAccessKey(e.target.value);
                      persistKey(e.target.value);
                    }}
                  />
                )}
                {ai ? (
                  <button type="button" className="btn" onClick={() => setAi(null)}>
                    {x("Back to verified text", "العودة إلى النص الموثق")}
                  </button>
                ) : (
                  <button type="button" className="btn" onClick={() => void polish()} disabled={aiBusy}>
                    {aiBusy ? x("Writing…", "جارٍ الكتابة…") : x("Polish with AI", "تحسين الصياغة بالذكاء الاصطناعي")}
                  </button>
                )}
              </>
            ) : null
          }
        />
      )}
      {aiNote && (
        <div className="banner banner-demo" role="status">
          {aiNote}
        </div>
      )}
    </div>
  );
}
