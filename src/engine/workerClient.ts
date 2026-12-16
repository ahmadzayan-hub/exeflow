import { loadBuffer, readBytes } from "./parse";
import type { LocalDataset } from "./table";

export interface WorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
}

export interface ParseJob {
  promise: Promise<LocalDataset>;
  /** Stops the work. The promise rejects with name "AbortError". */
  cancel: () => void;
}

export type WorkerFactory = () => Promise<WorkerLike | null>;

/** Builds the real worker lazily. Returns null where workers are unavailable (tests, very old browsers). */
export const defaultFactory: WorkerFactory = async () => {
  if (typeof Worker === "undefined") return null;
  try {
    const mod = await import("./parse.worker?worker&inline");
    return new mod.default() as unknown as WorkerLike;
  } catch {
    return null;
  }
};

let seq = 0;
const abort = () => Object.assign(new Error("Cancelled"), { name: "AbortError" });

/**
 * Parses a file in a worker when one is available, otherwise on the calling thread.
 * One worker per file: cancelling terminates it, so a huge file never keeps running after Cancel.
 */
export function parseFile(file: File, factory: WorkerFactory = defaultFactory): ParseJob {
  let cancelled = false;
  let worker: WorkerLike | null = null;
  let rejectJob: ((e: Error) => void) | null = null;

  const promise = new Promise<LocalDataset>((resolve, reject) => {
    rejectJob = reject;
    void (async () => {
      try {
        const buffer = await readBytes(file);
        if (cancelled) return reject(abort());
        worker = await factory();
        if (cancelled) {
          worker?.terminate();
          return reject(abort());
        }
        if (!worker) return resolve(await loadBuffer(file.name, buffer));
        const id = ++seq;
        const w = worker;
        w.onmessage = (e) => {
          const m = e.data as { id: number; ok: boolean; dataset?: LocalDataset; error?: string };
          if (m.id !== id) return;
          w.terminate();
          if (m.ok && m.dataset) resolve(m.dataset);
          else reject(new Error(m.error ?? "The file could not be read."));
        };
        w.onerror = () => {
          w.terminate();
          reject(new Error("The file could not be read."));
        };
        w.postMessage({ id, name: file.name, buffer }, [buffer]);
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    })();
  });

  return {
    promise,
    cancel: () => {
      cancelled = true;
      worker?.terminate();
      rejectJob?.(abort());
    },
  };
}
