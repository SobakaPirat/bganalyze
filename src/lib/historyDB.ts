// Client-side replacement for backend/internal/app/server/history.go +
// store.go (bbolt). A single IndexedDB database with one object store,
// keyed by entry id, mirroring the same CRUD surface the server used to
// expose over /api/history*.
import { openDB, type IDBPDatabase } from "idb";
import type { HistoryEntry } from "../types/history";

const DB_NAME = "bganalyze";
const DB_VERSION = 1;
const STORE_NAME = "history";

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDB(): Promise<IDBPDatabase> {
  dbPromise ??= openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      db.createObjectStore(STORE_NAME, { keyPath: "id" });
    },
  });
  return dbPromise;
}

/**
 * Lists all history entries, sorted by date descending (newest first).
 * Strips the stored match file bytes -- the list/archive view never needs
 * them, only reanalyze does (via getHistoryEntry), and holding many
 * entries' full file bytes in one array is wasteful.
 */
export async function listHistory(): Promise<HistoryEntry[]> {
  const db = await getDB();
  const entries = await db.getAll(STORE_NAME);
  entries.sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));
  return entries.map((entry) => ({ ...entry, matchFile: undefined }));
}

/** Retrieves a single entry by id, including its stored match file bytes. */
export async function getHistoryEntry(id: string): Promise<HistoryEntry | undefined> {
  const db = await getDB();
  return db.get(STORE_NAME, id);
}

/** Upserts a history entry. */
export async function saveHistoryEntry(entry: HistoryEntry): Promise<void> {
  const db = await getDB();
  await db.put(STORE_NAME, entry);
}

/** Deletes a single entry by id. */
export async function deleteHistoryEntry(id: string): Promise<void> {
  const db = await getDB();
  await db.delete(STORE_NAME, id);
}

/** Deletes all entries. */
export async function clearHistory(): Promise<void> {
  const db = await getDB();
  await db.clear(STORE_NAME);
}

/** Updates only the flipped field of an entry. */
export async function updateFlipped(id: string, flipped: boolean): Promise<void> {
  const db = await getDB();
  const entry = await db.get(STORE_NAME, id);
  if (!entry) return;
  entry.flipped = flipped;
  await db.put(STORE_NAME, entry);
}
