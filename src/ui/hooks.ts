import { useCallback, useEffect, useRef, useState } from "react";
import type { Lang } from "../i18n";
import { parseDeepLink, type DeepLink } from "../platform/deepLink";
import { loadTheme, saveTheme, type ThemeChoice } from "../storage";

export function useTheme(): [ThemeChoice, () => void] {
  const [theme, setTheme] = useState<ThemeChoice>(() => loadTheme());
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme);
    saveTheme(theme);
  }, [theme]);
  const cycle = useCallback(() => setTheme((t) => (t === "system" ? "light" : t === "light" ? "dark" : "system")), []);
  return [theme, cycle];
}

export type View = "portfolio" | "timeline" | "brief" | "commitments" | "reporting" | "settings";
const VIEWS: View[] = ["portfolio", "timeline", "brief", "commitments", "reporting", "settings"];

export function viewFromHash(hash: string): View {
  // "#commitments&pair=..." carries a one-time pairing code after the view name.
  const h = hash.replace(/^#\/?/, "").split(/[&?]/)[0];
  return (VIEWS as string[]).includes(h) ? (h as View) : "portfolio";
}

export function useView(): [View, (v: View) => void] {
  const [view, setView] = useState<View>(() => viewFromHash(location.hash));
  useEffect(() => {
    const on = () => setView(viewFromHash(location.hash));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const go = useCallback((v: View) => {
    location.hash = v === "portfolio" ? "" : `#/${v}`;
    setView(v);
  }, []);
  return [view, go];
}

/** The RailMind deep link carried in the hash, re-read when the hash changes. */
export function useDeepLink(): DeepLink {
  const [link, setLink] = useState<DeepLink>(() => parseDeepLink(location.hash));
  useEffect(() => {
    const on = () => setLink(parseDeepLink(location.hash));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return link;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  start(): void;
  stop(): void;
}
type SpeechCtor = new () => SpeechRecognitionLike;

function speechCtor(): SpeechCtor | null {
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Browser dictation. Supported in Chromium based browsers and Safari; nothing is sent by this app itself. */
export function useSpeech(lang: Lang, onText: (text: string, final: boolean) => void) {
  const supported = typeof window !== "undefined" && speechCtor() !== null;
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<SpeechRecognitionLike | null>(null);
  const cb = useRef(onText);
  cb.current = onText;

  const stop = useCallback(() => ref.current?.stop(), []);
  const start = useCallback(() => {
    const Ctor = speechCtor();
    if (!Ctor) return;
    setError(null);
    const rec = new Ctor();
    rec.lang = lang === "ar" ? "ar-AE" : "en-GB";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e) => {
      let text = "";
      let final = false;
      for (let i = 0; i < e.results.length; i++) {
        text += e.results[i][0].transcript;
        if (e.results[i].isFinal) final = true;
      }
      cb.current(text, final);
    };
    rec.onerror = (e) => setError(e.error ?? "error");
    rec.onend = () => setListening(false);
    ref.current = rec;
    setListening(true);
    rec.start();
  }, [lang]);

  useEffect(() => () => ref.current?.stop(), []);
  return { supported, listening, start, stop, error };
}

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
}

/** Captures the browser's install offer so Settings can show an Install button. Absent on browsers that do not offer one. */
export function useInstallPrompt(): { canInstall: boolean; install: () => Promise<void> } {
  const [evt, setEvt] = useState<InstallEvent | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      e.preventDefault();
      setEvt(e as InstallEvent);
    };
    const done = () => setEvt(null);
    window.addEventListener("beforeinstallprompt", on);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener("beforeinstallprompt", on);
      window.removeEventListener("appinstalled", done);
    };
  }, []);
  const install = useCallback(async () => {
    if (!evt) return;
    await evt.prompt();
    setEvt(null);
  }, [evt]);
  return { canInstall: evt !== null, install };
}

export function useOnline(): boolean {
  const [on, setOn] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const up = () => setOn(true);
    const down = () => setOn(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return on;
}
