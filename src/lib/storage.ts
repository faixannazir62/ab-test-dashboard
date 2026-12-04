/**
 * Remembers the visitor's data in this browser so a reload keeps it.
 *
 * - Up to 5 MB of CSV text: localStorage. It is quick and small data loads at once.
 * - Over 5 MB (uploads go up to 25 MB): IndexedDB, which has room for much more.
 *   localStorage then keeps only a small pointer to it.
 * - If localStorage is full (e.g. other data already uses it), IndexedDB is used instead.
 *
 * Only raw CSV text is kept, and it is checked again on every load.
 */

export type UploadMode = "replace" | "append";

export interface Stored {
  base: "none" | "sample";
  uploads: Array<{ name: string; mode: UploadMode; text: string }>;
}

/** Where the data ended up, or null if the browser refused to save it. */
export type SavedIn = "localStorage" | "indexedDB" | null;

export const LOCAL_LIMIT_BYTES = 5 * 1024 * 1024;

const KEY = "ab-dashboard:data:v1";
const DB_NAME = "ab-dashboard";
const DB_STORE = "data";
/** What localStorage holds when the data itself is in IndexedDB. */
interface Pointer {
  savedIn: "indexedDB";
}

export function storedSize(v: Stored): number {
  return v.uploads.reduce((n, u) => n + u.text.length, 0);
}

/** Shape check only: the CSV text itself goes through full validation again. */
export function isStored(v: unknown): v is Stored {
  const s = v as Stored;
  if (!s || (s.base !== "none" && s.base !== "sample") || !Array.isArray(s.uploads)) return false;
  return s.uploads.every((u) => typeof u?.name === "string" && typeof u?.text === "string" && (u.mode === "replace" || u.mode === "append"));
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB is not available"));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB is blocked"));
  });
}

async function idb<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(DB_STORE, mode);
      const req = run(tx.objectStore(DB_STORE));
      // Resolve once the transaction is committed, so a reload right after sees the data.
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write was aborted"));
    });
  } finally {
    db.close();
  }
}

const idbGet = () => idb<unknown>("readonly", (s) => s.get(KEY));
const idbPut = (v: Stored) => idb<IDBValidKey>("readwrite", (s) => s.put(v, KEY));
const idbDelete = () => idb<undefined>("readwrite", (s) => s.delete(KEY)).catch(() => undefined);

/** The saved data, or null when there is none (or it can't be read). */
export async function readStored(): Promise<Stored | null> {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Stored | Pointer;
    if ((v as Pointer).savedIn === "indexedDB") {
      const big = await idbGet();
      return isStored(big) ? big : null;
    }
    return isStored(v) ? v : null;
  } catch {
    return null;
  }
}

/** Saves the data where it fits. Returns where it went, or null if the browser refused. */
export async function writeStored(v: Stored): Promise<SavedIn> {
  if (storedSize(v) <= LOCAL_LIMIT_BYTES) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(v));
      void idbDelete(); // drop any older, bigger copy
      return "localStorage";
    } catch {
      // Full or blocked: try IndexedDB below.
    }
  }
  try {
    await idbPut(v);
    const pointer: Pointer = { savedIn: "indexedDB" };
    window.localStorage.setItem(KEY, JSON.stringify(pointer));
    return "indexedDB";
  } catch {
    try {
      window.localStorage.removeItem(KEY);
    } catch {
      /* storage unavailable */
    }
    void idbDelete();
    return null;
  }
}
