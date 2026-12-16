import { loadBuffer } from "./parse";

/** Parses one file off the main thread. The page stays responsive while a large workbook or CSV is read. */
interface Job {
  id: number;
  name: string;
  buffer: ArrayBuffer;
}

const scope = self as unknown as { onmessage: ((e: MessageEvent<Job>) => void) | null; postMessage: (m: unknown) => void };

scope.onmessage = async (e) => {
  const { id, name, buffer } = e.data;
  try {
    scope.postMessage({ id, ok: true, dataset: await loadBuffer(name, buffer) });
  } catch (err) {
    scope.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
