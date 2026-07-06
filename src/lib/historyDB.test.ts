import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearHistory,
  deleteHistoryEntry,
  getHistoryEntry,
  listHistory,
  saveHistoryEntry,
  updateFlipped,
} from "./historyDB";
import type { HistoryEntry } from "../types/history";
import type { MatchData } from "../types/match";

const emptyMatchData: MatchData = {
  Player1: "p1",
  Player2: "p2",
  MatchLength: 5,
  Games: [],
  MatchStats: null,
};

function makeEntry(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    id: "id-1",
    player1: "p1",
    player2: "p2",
    matchLength: 5,
    finalScore: [3, 1],
    date: "2026-01-01T00:00:00.000Z",
    data: emptyMatchData,
    matchFile: new Uint8Array([1, 2, 3]),
    matchFileExt: ".mat",
    ...overrides,
  };
}

// Each IndexedDB database is a distinct database instance, so reset the
// module-level connection by re-importing indexedDB.deleteDatabase directly.
beforeEach(async () => {
  await clearHistory();
});

describe("historyDB", () => {
  it("saves and lists entries sorted by date descending", async () => {
    await saveHistoryEntry(makeEntry({ id: "a", date: "2026-01-01T00:00:00.000Z" }));
    await saveHistoryEntry(makeEntry({ id: "b", date: "2026-02-01T00:00:00.000Z" }));

    const entries = await listHistory();
    expect(entries.map((e) => e.id)).toEqual(["b", "a"]);
  });

  it("strips matchFile bytes from the list view", async () => {
    await saveHistoryEntry(makeEntry({ id: "a" }));
    const entries = await listHistory();
    expect(entries[0].matchFile).toBeUndefined();
  });

  it("getHistoryEntry returns full entry including matchFile", async () => {
    await saveHistoryEntry(makeEntry({ id: "a" }));
    const entry = await getHistoryEntry("a");
    expect(Array.from(entry?.matchFile ?? [])).toEqual([1, 2, 3]);
    expect(entry?.matchFileExt).toBe(".mat");
  });

  it("deletes a single entry", async () => {
    await saveHistoryEntry(makeEntry({ id: "a" }));
    await saveHistoryEntry(makeEntry({ id: "b" }));
    await deleteHistoryEntry("a");
    const entries = await listHistory();
    expect(entries.map((e) => e.id)).toEqual(["b"]);
  });

  it("clears all entries", async () => {
    await saveHistoryEntry(makeEntry({ id: "a" }));
    await saveHistoryEntry(makeEntry({ id: "b" }));
    await clearHistory();
    expect(await listHistory()).toEqual([]);
  });

  it("updates only the flipped field", async () => {
    await saveHistoryEntry(makeEntry({ id: "a", flipped: false }));
    await updateFlipped("a", true);
    const entry = await getHistoryEntry("a");
    expect(entry?.flipped).toBe(true);
    expect(entry?.player1).toBe("p1");
  });
});
