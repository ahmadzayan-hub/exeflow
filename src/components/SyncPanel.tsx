import { useState } from "react";
import { isRegister, saveRegister, STORAGE_KEY } from "../commitments/register";
import type { Lang } from "../i18n";
import { checkRepo, parseRepo, pullFile, SyncError, type RepoConfig } from "../sync/github";
import { DEFAULT_SETTINGS, getToken, loadSettings, loadState, saveSettings, saveState, setToken, stateKey, type SyncSettings } from "../sync/store";
import { hashText, keepMine, syncFile, takeRemote, type FileSpec, type SyncResult } from "../sync/sync";
import { isPortfolio } from "../storage";
import type { Portfolio } from "../types";
import { tr } from "../ui/tr";

interface Binding {
  name: string;
  label: { en: string; ar: string };
  read: () => string | null;
  accept: (text: string) => boolean;
  write: (text: string) => void;
}

const parses = (text: string) => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
};

interface Row {
  name: string;
  label: { en: string; ar: string };
  result: SyncResult | { kind: "error"; message: string };
}

/**
 * Keeps this device and a PRIVATE GitHub repository in step. Nothing is written to a public repository,
 * and a conflict is never resolved without a choice.
 */
export function SyncPanel({ lang, portfolio, onApplyPortfolio }: { lang: Lang; portfolio: Portfolio; onApplyPortfolio: (p: Portfolio) => void }) {
  const x = tr(lang);
  const [s, setS] = useState<SyncSettings>(loadSettings);
  const [token, setTok] = useState(getToken);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const [rows, setRows] = useState<Row[]>([]);

  const parsed = parseRepo(s.repo);
  const cfg = (): RepoConfig | null => (parsed && token ? { ...parsed, branch: s.branch.trim() || "main", dir: s.dir.trim().replace(/^\/+|\/+$/g, ""), token } : null);
  const ownPortfolio = portfolio.dataset === "working" || portfolio.dataset === "imported";
  // Always compared in one canonical form so a pull does not look like a local edit.
  const canonical = () => JSON.stringify({ ...portfolio, dataset: "imported" }, null, 2);

  const bindings = (): Binding[] => [
    {
      name: "commitments.json",
      label: { en: "Commitments register", ar: "سجل الالتزامات" },
      read: () => {
        try {
          return localStorage.getItem(STORAGE_KEY);
        } catch {
          return null;
        }
      },
      accept: (t) => isRegister(parses(t)),
      write: (t) => saveRegister(JSON.parse(t)),
    },
    {
      name: "portfolio.json",
      label: { en: "Portfolio", ar: "المحفظة" },
      read: () => (ownPortfolio ? canonical() : null),
      accept: (t) => isPortfolio(parses(t)),
      write: (t) => onApplyPortfolio({ ...(JSON.parse(t) as Portfolio), dataset: "imported" }),
    },
  ];

  const errorText = (e: unknown): string => {
    const code = e instanceof SyncError ? e.code : "network";
    return {
      public_repo: x("This repository is public. Sync only writes to a private repository. Make it private or choose another.", "هذا المستودع عام. تكتب المزامنة إلى مستودع خاص فقط. اجعله خاصاً أو اختر غيره."),
      auth: x("GitHub rejected the token. Check that it has Contents read and write on this repository.", "رفض GitHub الرمز. تأكد أن له صلاحية قراءة وكتابة المحتوى على هذا المستودع."),
      not_found: x("Repository or branch not found, or the token cannot see it.", "المستودع أو الفرع غير موجود أو أن الرمز لا يراه."),
      rate_limited: x("GitHub is limiting requests. Try again in a few minutes.", "يقيّد GitHub الطلبات. حاول بعد دقائق."),
      network: x("GitHub could not be reached.", "تعذر الوصول إلى GitHub."),
      too_large: x("A file is too large to sync (limit about 900 KB).", "ملف أكبر من المسموح للمزامنة (الحد نحو 900 كيلوبايت)."),
      conflict: x("The file changed on GitHub while syncing. Run it again.", "تغيّر الملف على GitHub أثناء المزامنة. أعد التشغيل."),
      invalid: x("GitHub returned something unexpected.", "أعاد GitHub ما لم يكن متوقعاً."),
    }[code];
  };

  async function connect() {
    const c = cfg();
    if (!c) return setMsg({ tone: "warn", text: x("Enter the repository as owner/name and a token.", "أدخل المستودع بصيغة المالك/الاسم والرمز.") });
    saveSettings(s);
    setToken(token, s.remember);
    setBusy(true);
    try {
      await checkRepo(c);
      setMsg({ tone: "ok", text: x("Connected. The repository is private.", "تم الاتصال. المستودع خاص.") });
    } catch (e) {
      setMsg({ tone: "warn", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  async function run() {
    const c = cfg();
    if (!c) return setMsg({ tone: "warn", text: x("Enter the repository as owner/name and a token.", "أدخل المستودع بصيغة المالك/الاسم والرمز.") });
    saveSettings(s);
    setToken(token, s.remember);
    setBusy(true);
    setMsg(null);
    const out: Row[] = [];
    try {
      await checkRepo(c); // refuses a public repository before any read or write
      const state = loadState();
      for (const b of bindings()) {
        const key = stateKey(parsed!.owner + "/" + parsed!.repo, c.branch, c.dir, b.name);
        const spec: FileSpec = { name: b.name, local: b.read(), accept: b.accept };
        try {
          const r = await syncFile(c, spec, state[key]);
          if (r.kind === "pulled") {
            b.write(r.text);
            state[key] = { sha: r.next.sha, hash: hashText(b.read() ?? r.text) };
          } else if ("next" in r) {
            state[key] = r.next;
          }
          out.push({ name: b.name, label: b.label, result: r });
        } catch (e) {
          out.push({ name: b.name, label: b.label, result: { kind: "error", message: errorText(e) } });
        }
      }
      saveState(state);
      setRows(out);
      const conflicts = out.filter((r) => r.result.kind === "conflict").length;
      setMsg(conflicts ? { tone: "warn", text: x(`${conflicts} file(s) changed on both sides. Choose which copy to keep below.`, `${conflicts} ملف تغيّر في الجهتين. اختر النسخة التي تُبقيها أدناه.`) } : { tone: "ok", text: x("Synced.", "تمت المزامنة.") });
    } catch (e) {
      setRows(out);
      setMsg({ tone: "warn", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  async function resolve(row: Row, choice: "mine" | "theirs") {
    const c = cfg();
    const b = bindings().find((v) => v.name === row.name);
    if (!c || !b || row.result.kind !== "conflict") return;
    setBusy(true);
    try {
      const state = loadState();
      const key = stateKey(parsed!.owner + "/" + parsed!.repo, c.branch, c.dir, b.name);
      if (choice === "mine") {
        const local = b.read();
        if (local === null) throw new SyncError("invalid");
        // Re-read the remote sha so a newer remote change is not silently overwritten.
        const fresh = await pullFile(c, b.name);
        state[key] = await keepMine(c, b.name, local, fresh?.sha ?? row.result.remote.sha);
      } else {
        if (!b.accept(row.result.remote.text)) throw new SyncError("invalid");
        b.write(row.result.remote.text);
        state[key] = { ...takeRemote(row.result.remote), hash: hashText(b.read() ?? row.result.remote.text) };
      }
      saveState(state);
      setRows((rs) => rs.map((r) => (r.name === row.name ? { ...r, result: { kind: "up-to-date", next: state[key] } } : r)));
      setMsg({ tone: "ok", text: x("Conflict resolved.", "تم حل التعارض.") });
    } catch (e) {
      setMsg({ tone: "warn", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  const describe = (r: Row["result"]) => {
    switch (r.kind) {
      case "created": return x("Uploaded for the first time.", "رُفع لأول مرة.");
      case "pushed": return x("Your changes were uploaded.", "رُفعت تغييراتك.");
      case "pulled": return x("Newer copy from GitHub applied here.", "طُبقت هنا نسخة أحدث من GitHub.");
      case "up-to-date": return x("Already in step.", "متطابق.");
      case "skipped": return x("Nothing to sync yet.", "لا شيء للمزامنة بعد.");
      case "invalid-remote": return x("The file on GitHub is not a valid ExecFlow file, so it was left alone.", "الملف على GitHub ليس ملف ExecFlow صالحاً فتُرك كما هو.");
      case "conflict": return r.reason === "first-sync" ? x("This device and GitHub already hold different copies.", "الجهاز و GitHub يحملان نسختين مختلفتين.") : x("Changed here and on GitHub.", "تغيّر هنا وعلى GitHub.");
      default: return r.message;
    }
  };

  return (
    <section className="settings-card" aria-labelledby="sync-title">
      <h2 id="sync-title">{x("GitHub sync", "مزامنة GitHub")}</h2>
      <p className="muted">
        {x(
          "Keeps the register and your portfolio in step between this device, your phone and any other browser, through a private GitHub repository you own. A public repository is refused.",
          "تُبقي السجل والمحفظة متطابقين بين هذا الجهاز وهاتفك وأي متصفح آخر، عبر مستودع GitHub خاص تملكه. يُرفض المستودع العام.",
        )}
      </p>
      <div className="form-grid">
        <label>
          {x("Private repository (owner/name)", "المستودع الخاص (المالك/الاسم)")}
          <input type="text" inputMode="url" autoComplete="off" spellCheck={false} value={s.repo} placeholder="your-name/exeflow-data" onChange={(e) => setS({ ...s, repo: e.target.value })} />
        </label>
        <label>
          {x("Branch", "الفرع")}
          <input type="text" autoComplete="off" spellCheck={false} value={s.branch} onChange={(e) => setS({ ...s, branch: e.target.value })} />
        </label>
        <label>
          {x("Folder", "المجلد")}
          <input type="text" autoComplete="off" spellCheck={false} value={s.dir} onChange={(e) => setS({ ...s, dir: e.target.value })} />
        </label>
        <label>
          {x("GitHub token (fine-grained, this repository only, Contents read and write)", "رمز GitHub (دقيق الصلاحيات لهذا المستودع فقط، قراءة وكتابة المحتوى)")}
          <input type="password" autoComplete="off" value={token} onChange={(e) => setTok(e.target.value)} />
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={s.remember} onChange={(e) => setS({ ...s, remember: e.target.checked })} />
        <span>{x("Remember the token on this device (stored in this browser, readable by anyone using it)", "تذكّر الرمز على هذا الجهاز (يُخزن في هذا المتصفح ويقرأه أي مستخدم له)")}</span>
      </label>
      {!ownPortfolio && <p className="muted">{x("The portfolio on screen is the fictional showcase, so only the commitments register is synced. Import or capture your own data to sync the portfolio too.", "المحفظة المعروضة هي النموذج التوضيحي الوهمي، لذلك يُزامن سجل الالتزامات فقط. استورد بياناتك أو سجّلها لمزامنة المحفظة أيضاً.")}</p>}
      <div className="row-actions">
        <button type="button" className="btn" onClick={() => void connect()} disabled={busy}>
          {x("Check connection", "فحص الاتصال")}
        </button>
        <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={busy}>
          {busy ? x("Working…", "جارٍ العمل…") : x("Sync now", "زامن الآن")}
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => {
            setToken("", false);
            setTok("");
            saveSettings({ ...DEFAULT_SETTINGS, ...s, remember: false });
            setS({ ...s, remember: false });
            setMsg({ tone: "ok", text: x("Token removed from this device.", "أُزيل الرمز من هذا الجهاز.") });
          }}
        >
          {x("Forget token", "نسيان الرمز")}
        </button>
      </div>
      <div aria-live="polite">{msg && <p className={`banner ${msg.tone === "ok" ? "banner-ok" : "banner-demo"}`}>{msg.text}</p>}</div>
      {rows.length > 0 && (
        <ul className="sync-rows">
          {rows.map((r) => (
            <li key={r.name}>
              <strong>{r.label[lang]}</strong>
              <span className="muted"> · {describe(r.result)}</span>
              {r.result.kind === "conflict" && (
                <span className="row-actions">
                  <button type="button" className="mini" disabled={busy} onClick={() => void resolve(r, "mine")}>
                    {x("Keep this device's copy", "إبقاء نسخة هذا الجهاز")}
                  </button>
                  <button type="button" className="mini" disabled={busy} onClick={() => void resolve(r, "theirs")}>
                    {x("Take GitHub's copy", "أخذ نسخة GitHub")}
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">{x("Tip: use a repository separate from the code, created as private. Only your data files go there.", "نصيحة: استخدم مستودعاً منفصلاً عن الكود وأنشئه خاصاً. ملفات بياناتك فقط تذهب إليه.")}</p>
    </section>
  );
}

