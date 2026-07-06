import type { MatchData } from "./match";

/**
 * A single analyzed match stored in history. Mirrors
 * backend/internal/app/server/history.go's HistoryEntry, minus the JSON
 * wire-format concerns (this is stored directly as an IndexedDB record, not
 * serialized to/from a network request).
 */
export interface HistoryEntry {
  id: string;
  player1: string;
  player2: string;
  matchLength: number;
  finalScore: [number, number];
  date: string;
  ply?: number;
  data: MatchData;
  flipped?: boolean;
  /** Original uploaded file bytes, kept for reanalyze at a different ply. */
  matchFile?: Uint8Array;
  matchFileExt?: string;
}
