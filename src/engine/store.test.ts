import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { clearDatasets, listDatasets, loadStored, MAX_KEPT, removeDataset, saveDataset } from "./store";
import { loadBuffer } from "./parse";

const ds = (name: string, rows = 3) => loadBuffer(name, new TextEncoder().encode(["a,b", ...Array.from({ length: rows }, (_, i) => `${i},${i * 2}`)].join("\n")));

describe("dataset store", () => {
  it("saves, lists newest first, reloads and removes", async () => {
    const f = new IDBFactory();
    let t = 1000;
    const a = await saveDataset(await ds("a.csv"), f, () => t++);
    const b = await saveDataset(await ds("b.csv", 5), f, () => t++);
    const list = await listDatasets(f);
    expect(list.map((m) => m.name)).toEqual(["b.csv", "a.csv"]);
    expect(list[0]).toMatchObject({ tables: 1, rows: 5 });
    const back = await loadStored(a.id, f);
    expect(back?.filename).toBe("a.csv");
    expect(back?.tables[0].rows).toHaveLength(3);
    await removeDataset(b.id, f);
    expect((await listDatasets(f)).map((m) => m.name)).toEqual(["a.csv"]);
    expect(await loadStored(b.id, f)).toBeNull();
  });

  it("keeps only the newest files", async () => {
    const f = new IDBFactory();
    let t = 1;
    for (let i = 0; i < MAX_KEPT + 3; i++) await saveDataset(await ds(`f${i}.csv`, 1), f, () => t++);
    const list = await listDatasets(f);
    expect(list).toHaveLength(MAX_KEPT);
    expect(list[0].name).toBe(`f${MAX_KEPT + 2}.csv`);
    expect(list.at(-1)!.name).toBe("f3.csv");
  });

  it("clears everything", async () => {
    const f = new IDBFactory();
    await saveDataset(await ds("a.csv"), f);
    await clearDatasets(f);
    expect(await listDatasets(f)).toEqual([]);
  });

  it("degrades quietly where IndexedDB does not exist", async () => {
    expect(await listDatasets(undefined)).toEqual([]);
    expect(await loadStored("x", undefined)).toBeNull();
  });
});
