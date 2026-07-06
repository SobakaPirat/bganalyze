// Main-thread facade over the gnubg WASM engine, which runs in a Web Worker
// (frontend/src/lib/engine/gnubgWorker.ts) since the WASM build is
// single-threaded and a full-match analysis can take real wall-clock time.
import { parseMatchTexts } from "../parseMatch";
import type { MatchData } from "../../types/match";

export interface AnalyzeOptions {
  onProgress?: (message: string) => void;
}

type WorkerResponse =
  | { id: number; type: "progress"; message: string }
  | { id: number; type: "done"; texts: string[] }
  | { id: number; type: "error"; message: string };

interface PendingRequest {
  resolve: (texts: string[]) => void;
  reject: (error: Error) => void;
  onProgress?: (message: string) => void;
}

let worker: Worker | null = null;
let nextRequestId = 1;
const pending = new Map<number, PendingRequest>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./gnubgWorker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const response = event.data;
    const request = pending.get(response.id);
    if (!request) return;

    if (response.type === "progress") {
      request.onProgress?.(response.message);
      return;
    }

    pending.delete(response.id);
    if (response.type === "done") {
      request.resolve(response.texts);
    } else {
      request.reject(new Error(response.message));
    }
  };
  worker.onerror = (event: ErrorEvent) => {
    for (const [id, request] of pending) {
      request.reject(new Error(event.message || "gnubg worker error"));
      pending.delete(id);
    }
  };
  return worker;
}

/**
 * Analyzes a match file entirely client-side: writes the file into the
 * gnubg WASM engine's virtual filesystem, runs the same import/analyse/export
 * command sequence the previous Go backend used, and parses the resulting
 * text export into the same MatchData shape the rest of the app expects.
 *
 * Requests are queued and resolved in the order the worker completes them --
 * the worker itself serializes execution against the single gnubg engine
 * instance, since gnubg's internal state is not reentrant.
 */
export async function analyzeMatch(
  fileBytes: Uint8Array,
  filename: string,
  ply: number,
  opts?: AnalyzeOptions,
): Promise<MatchData> {
  const id = nextRequestId++;
  const texts = await new Promise<string[]>((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress: opts?.onProgress });
    // Not transferred -- structured clone copies fileBytes instead of
    // detaching the caller's buffer, since callers (App.tsx) keep their own
    // copy afterward to store in history for reanalyze. Match files are
    // small (plain text/binary game records), so the copy cost is trivial.
    getWorker().postMessage({ id, fileBytes, filename, ply });
  });
  return parseMatchTexts(texts);
}
