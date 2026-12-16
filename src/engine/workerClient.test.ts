import { describe, expect, it } from "vitest";
import { parseFile, type WorkerLike } from "./workerClient";

const file = (name: string, text: string) => new File([text], name, { type: "text/csv" });

/** A worker that answers like parse.worker.ts, or never answers. */
function fakeWorker(mode: "ok" | "error" | "hang") {
  const w: WorkerLike & { terminated: boolean } = {
    terminated: false,
    onmessage: null,
    onerror: null,
    terminate() {
      this.terminated = true;
    },
    postMessage(m) {
      const { id, name } = m as { id: number; name: string };
      if (mode === "hang") return;
      queueMicrotask(() => w.onmessage?.({ data: mode === "ok" ? { id, ok: true, dataset: { filename: name, tables: [], marker: "from-worker" } } : { id, ok: false, error: "bad file" } } as MessageEvent));
    },
  };
  return w;
}

describe("parseFile", () => {
  it("parses on the calling thread when no worker is available", async () => {
    const ds = await parseFile(file("a.csv", "x,y\n1,2\n3,4"), async () => null).promise;
    expect(ds.filename).toBe("a.csv");
    expect(ds.tables[0].rows).toHaveLength(2);
  });

  it("uses the worker when there is one and terminates it afterwards", async () => {
    const w = fakeWorker("ok");
    const ds = (await parseFile(file("a.csv", "x\n1"), async () => w).promise) as unknown as { marker: string };
    expect(ds.marker).toBe("from-worker");
    expect(w.terminated).toBe(true);
  });

  it("passes the worker's error message through", async () => {
    await expect(parseFile(file("a.csv", "x"), async () => fakeWorker("error")).promise).rejects.toThrow("bad file");
  });

  it("cancels a running job and stops the worker", async () => {
    const w = fakeWorker("hang");
    const job = parseFile(file("big.csv", "x\n1"), async () => w);
    await new Promise((r) => setTimeout(r, 20));
    job.cancel();
    await expect(job.promise).rejects.toMatchObject({ name: "AbortError" });
    expect(w.terminated).toBe(true);
  });

  it("falls back when the factory throws", async () => {
    const ds = await parseFile(file("a.csv", "x\n1"), async () => {
      throw new Error("blocked");
    }).promise.catch((e) => e);
    expect(ds).toBeInstanceOf(Error); // surfaces as an error rather than hanging
  });
});
