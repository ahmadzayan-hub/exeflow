import type { LocalDataset } from "./table";

/** Parsed files kept on this device so they survive a reload. IndexedDB, same origin, never uploaded. */
export interface DatasetMeta {
  id: string;
  name: string;
  savedAt: number;
  tables: number;
  rows: number;
}

export const MAX_KEPT = 12;
const DB = "exeflow-datasets";
const META = "meta";
const DATA = "data";

const available = (f?: IDBFactory) => f ?? (typeof indexedDB === "undefined" ? undefined : indexedDB);

function open(f: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = f.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore(META, { keyPath: "id" });
      r.result.createObjectStore(DATA);
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error("IndexedDB failed"));
  });
}

const req = <T,>(r: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error("IndexedDB failed"));
  });

const done = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB aborted"));
  });

export async function listDatasets(f?: IDBFactory): Promise<DatasetMeta[]> {
  const factory = available(f);
  if (!factory) return [];
  try {
    const db = await open(factory);
    const rows = await req(db.transaction(META, "readonly").objectStore(META).getAll() as IDBRequest<DatasetMeta[]>);
    db.close();
    return rows.sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

/** Keeps the newest MAX_KEPT files. Throws on quota errors so the caller can say the file was not kept. */
export async function saveDataset(ds: LocalDataset, f?: IDBFactory, now: () => number = Date.now): Promise<DatasetMeta> {
  const factory = available(f);
  if (!factory) throw new Error("This browser cannot keep files between visits.");
  const savedAt = now();
  const meta: DatasetMeta = { id: `${savedAt}-${Math.random().toString(36).slice(2, 8)}`, name: ds.filename, savedAt, tables: ds.tables.length, rows: ds.tables.reduce((a, t) => a + t.rows.length, 0) };
  const db = await open(factory);
  try {
    const tx = db.transaction([META, DATA], "readwrite");
    tx.objectStore(DATA).put(ds, meta.id);
    tx.objectStore(META).put(meta);
    await done(tx);
    const all = (await req(db.transaction(META, "readonly").objectStore(META).getAll() as IDBRequest<DatasetMeta[]>)).sort((a, b) => b.savedAt - a.savedAt);
    const drop = all.slice(MAX_KEPT);
    if (drop.length) {
      const tx2 = db.transaction([META, DATA], "readwrite");
      for (const d of drop) {
        tx2.objectStore(META).delete(d.id);
        tx2.objectStore(DATA).delete(d.id);
      }
      await done(tx2);
    }
    return meta;
  } finally {
    db.close();
  }
}

export async function loadStored(id: string, f?: IDBFactory): Promise<LocalDataset | null> {
  const factory = available(f);
  if (!factory) return null;
  try {
    const db = await open(factory);
    const ds = (await req(db.transaction(DATA, "readonly").objectStore(DATA).get(id))) as LocalDataset | undefined;
    db.close();
    return ds ?? null;
  } catch {
    return null;
  }
}

export async function removeDataset(id: string, f?: IDBFactory): Promise<void> {
  const factory = available(f);
  if (!factory) return;
  const db = await open(factory);
  try {
    const tx = db.transaction([META, DATA], "readwrite");
    tx.objectStore(META).delete(id);
    tx.objectStore(DATA).delete(id);
    await done(tx);
  } finally {
    db.close();
  }
}

export async function clearDatasets(f?: IDBFactory): Promise<void> {
  const factory = available(f);
  if (!factory) return;
  const db = await open(factory);
  try {
    const tx = db.transaction([META, DATA], "readwrite");
    tx.objectStore(META).clear();
    tx.objectStore(DATA).clear();
    await done(tx);
  } finally {
    db.close();
  }
}
