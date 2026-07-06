import { useCallback, useEffect, useState } from "react";
import Board from "./components/Board";
import Upload from "./components/Upload";
import MatchSummary from "./components/MatchSummary";
import MoveList, { diffToSeverity, severityArrowColor } from "./components/MoveList";
import { STARTING_POSITION, STARTING_PIP_COUNTS } from "./types/match";
import type { MatchData } from "./types/match";
import type { HistoryEntry } from "./types/history";
import { decodePositionId } from "./lib/positionId";
import { parseMoveNotation } from "./lib/moveNotation";
import { useIsMobile } from "./lib/useIsMobile";
import { analyzeMatch } from "./lib/engine/gnubgEngine";
import {
  clearHistory as clearHistoryDB,
  deleteHistoryEntry,
  getHistoryEntry,
  listHistory,
  saveHistoryEntry,
  updateFlipped as updateFlippedDB,
} from "./lib/historyDB";

function computeFinalScore(data: MatchData): [number, number] {
  if (data.Games.length === 0) return [0, 0];
  const last = data.Games[data.Games.length - 1];
  const [s1, s2] = last.ScoreBefore;
  const raw: [number, number] = last.Winner === data.Player1
    ? [s1 + last.PointsWon, s2]
    : last.Winner === data.Player2
      ? [s1, s2 + last.PointsWon]
      : [s1, s2];
  const cap = data.MatchLength > 0 ? data.MatchLength : Infinity;
  return [Math.min(raw[0], cap), Math.min(raw[1], cap)];
}

type AppState =
  | { phase: "idle" }
  | { phase: "analyzing"; ply: number }
  | { phase: "viewing"; ply?: number }
  | { phase: "error"; message: string }
  | { phase: "archive" };

function App() {
  const [state, setState] = useState<AppState>({ phase: "idle" });
  const [matchData, setMatchData] = useState<MatchData | null>(null);
  const [selectedGame, setSelectedGame] = useState(-1); // -1 = summary view
  const [selectedMove, setSelectedMove] = useState(0);
  const [selectedAlt, setSelectedAlt] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [viewingMatchId, setViewingMatchId] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [reanalyzePly, setReanalyzePly] = useState(2);

  // Update document title during analysis
  useEffect(() => {
    if (state.phase !== "analyzing") {
      document.title = "BGAnalyze";
      return;
    }
    const frames = ["◐", "◓", "◑", "◒"];
    let i = 0;
    document.title = `${frames[0]} Analyzing...`;
    const id = setInterval(() => {
      i = (i + 1) % frames.length;
      document.title = `${frames[i]} Analyzing...`;
    }, 200);
    return () => {
      clearInterval(id);
      document.title = "BGAnalyze";
    };
  }, [state.phase]);

  // Load history from IndexedDB on mount
  useEffect(() => {
    listHistory().then((entries) => {
      setHistory(entries);
      setHistoryLoading(false);
    });
  }, []);

  // Finalizes an analysis run (fresh upload or reanalyze): updates viewer
  // state, saves the entry to history, and transitions to "viewing".
  const finishAnalysis = useCallback(
    async (
      matchID: string,
      data: MatchData,
      ply: number,
      fileBytes: Uint8Array,
      fileExt: string,
      preservedFlipped: boolean,
    ) => {
      setMatchData(data);
      setSelectedGame(-1);
      setSelectedMove(0);
      setSelectedAlt(0);
      setFlipped(preservedFlipped);
      setViewingMatchId(matchID);
      setReanalyzePly(Math.min(ply + 1, 4));

      const entry: HistoryEntry = {
        id: matchID,
        player1: data.Player1,
        player2: data.Player2,
        matchLength: data.MatchLength,
        finalScore: computeFinalScore(data),
        date: new Date().toISOString(),
        ply,
        data,
        flipped: preservedFlipped,
        matchFile: fileBytes,
        matchFileExt: fileExt,
      };
      setHistory((prev) => [entry, ...prev.filter((e) => e.id !== entry.id)]);
      await saveHistoryEntry(entry);

      setState({ phase: "viewing", ply });
    },
    [],
  );

  const onFileSelected = useCallback(
    async (file: File, ply: number) => {
      setState({ phase: "analyzing", ply });
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const ext = file.name.toLowerCase().slice(file.name.lastIndexOf("."));
        const matchID = crypto.randomUUID();
        const data = await analyzeMatch(bytes, file.name, ply);
        await finishAnalysis(matchID, data, ply, bytes, ext, false);
      } catch (e) {
        setState({
          phase: "error",
          message: e instanceof Error ? e.message : "Analysis failed",
        });
      }
    },
    [finishAnalysis],
  );

  const goHome = useCallback(() => {
    setMatchData(null);
    setSelectedGame(-1);
    setSelectedMove(0);
    setSelectedAlt(0);
    setFlipped(false);
    setViewingMatchId(null);
    setState({ phase: "idle" });
  }, []);

  const viewMatch = useCallback((entry: HistoryEntry) => {
    setMatchData(entry.data);
    setSelectedGame(-1);
    setSelectedMove(0);
    setSelectedAlt(0);
    setFlipped(entry.flipped ?? false);
    setViewingMatchId(entry.id);
    setReanalyzePly(Math.min((entry.ply ?? 2) + 1, 4));
    setState({ phase: "viewing", ply: entry.ply });
  }, []);

  const deleteEntry = useCallback((id: string) => {
    setHistory((prev) => prev.filter((e) => e.id !== id));
    deleteHistoryEntry(id);
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    clearHistoryDB();
  }, []);

  function chosenAltIndex(data: MatchData, gameIdx: number, moveIdx: number): number {
    const move = data.Games[gameIdx]?.Moves[moveIdx];
    if (move?.MoveAnalysis?.Alternatives) {
      const idx = move.MoveAnalysis.Alternatives.findIndex((a) => a.IsChosen);
      if (idx >= 0) return idx;
    }
    return 0;
  }

  // When game changes, reset move selection
  const handleGameChange = useCallback((gameIdx: number) => {
    setSelectedGame(gameIdx);
    setSelectedMove(0);
    if (gameIdx >= 0 && matchData) {
      setSelectedAlt(chosenAltIndex(matchData, gameIdx, 0));
    } else {
      setSelectedAlt(0);
    }
  }, [matchData]);

  // When move changes, default alt to the chosen one
  const handleMoveSelect = useCallback(
    (moveIdx: number) => {
      setSelectedMove(moveIdx);
      if (matchData) {
        const game = matchData.Games[selectedGame];
        const move = game?.Moves[moveIdx];
        if (move?.MoveAnalysis?.Alternatives) {
          const chosenIdx = move.MoveAnalysis.Alternatives.findIndex((a) => a.IsChosen);
          setSelectedAlt(chosenIdx >= 0 ? chosenIdx : 0);
        } else {
          setSelectedAlt(0);
        }
      }
    },
    [matchData, selectedGame],
  );

  const handleAltSelect = useCallback((_moveIdx: number, altIdx: number) => {
    setSelectedAlt(altIdx);
  }, []);

  const isMobile = useIsMobile();

  // Plain setState calls with computed values (not functional updaters) --
  // React StrictMode double-invokes functional updater arguments in
  // development to catch impurity, and these updaters used to call other
  // setState functions as a side effect, which isn't idempotent under
  // double-invocation (the nested calls run twice, genuinely advancing
  // state twice per keypress/click). Reading selectedGame/selectedMove
  // directly from the closure avoids the functional-updater form entirely.
  const goNextMove = useCallback(() => {
    if (!matchData) return;
    if (selectedGame === -1) {
      setSelectedGame(0);
      setSelectedMove(0);
      setSelectedAlt(chosenAltIndex(matchData, 0, 0));
      return;
    }
    const game = matchData.Games[selectedGame];
    if (!game) return;
    const nextMove = selectedMove + 1;
    if (nextMove < game.Moves.length) {
      setSelectedMove(nextMove);
      setSelectedAlt(chosenAltIndex(matchData, selectedGame, nextMove));
      return;
    }
    const nextGame = selectedGame + 1;
    if (nextGame < matchData.Games.length) {
      setSelectedGame(nextGame);
      setSelectedMove(0);
      setSelectedAlt(chosenAltIndex(matchData, nextGame, 0));
    }
  }, [matchData, selectedGame, selectedMove]);

  const goPrevMove = useCallback(() => {
    if (!matchData) return;
    if (selectedGame === -1) return;
    if (selectedMove > 0) {
      const newMove = selectedMove - 1;
      setSelectedMove(newMove);
      setSelectedAlt(chosenAltIndex(matchData, selectedGame, newMove));
      return;
    }
    const prevGameIdx = selectedGame - 1;
    if (prevGameIdx >= 0) {
      const prevGameData = matchData.Games[prevGameIdx];
      const lastMove = prevGameData.Moves.length - 1;
      setSelectedGame(prevGameIdx);
      setSelectedMove(lastMove);
      setSelectedAlt(chosenAltIndex(matchData, prevGameIdx, lastMove));
      return;
    }
    setSelectedGame(-1);
    setSelectedMove(0);
    setSelectedAlt(0);
  }, [matchData, selectedGame, selectedMove]);

  // Keyboard navigation
  useEffect(() => {
    if (state.phase !== "viewing" || !matchData) return;

    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowHelp(false);
        return;
      }
      if (e.key === "?") {
        setShowHelp((v) => !v);
        return;
      }
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        if (e.key === "ArrowRight") goNextMove();
        else goPrevMove();
      }

      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (selectedGame < 0) return;
        const game = matchData.Games[selectedGame];
        const move = game?.Moves[selectedMove];
        const alts = move?.MoveAnalysis?.Alternatives;
        if (!alts || alts.length === 0) return;
        if (e.key === "ArrowDown") {
          setSelectedAlt((prevAlt) => (prevAlt < alts.length - 1 ? prevAlt + 1 : prevAlt));
        } else {
          setSelectedAlt((prevAlt) => (prevAlt > 0 ? prevAlt - 1 : prevAlt));
        }
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [state.phase, matchData, selectedGame, selectedMove, goNextMove, goPrevMove]);

  // --- Home screen ---
  if (state.phase === "idle") {
    return (
      <div style={{ maxWidth: 960, margin: isMobile ? "24px auto" : "60px auto", padding: isMobile ? "0 16px" : "0 32px" }}>
        <h1>BGAnalyze</h1>
        <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", gap: isMobile ? 24 : 48, alignItems: "flex-start" }}>
          {/* History (left on desktop, top on mobile) */}
          <div style={{ flex: 1, minWidth: 0, order: isMobile ? 1 : undefined, width: isMobile ? "100%" : undefined }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 16, color: "#666" }}>Recently Analyzed</h3>
            {historyLoading ? (
              <p style={{ fontSize: 15, color: "#999" }}>Loading...</p>
            ) : history.length === 0 ? (
              <p style={{ fontSize: 15, color: "#999" }}>No matches analyzed yet.</p>
            ) : (
              <>
                <div style={{ border: "1px solid #e5e7eb", borderRadius: 6, overflow: "hidden" }}>
                  {history.slice(0, 5).map((entry) => (
                    <div
                      key={entry.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        padding: "10px 14px",
                        borderBottom: "1px solid #f3f4f6",
                        cursor: "pointer",
                        fontSize: 15,
                      }}
                      onClick={() => viewMatch(entry)}
                    >
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: "bold" }}>
                          {entry.flipped ? entry.player2 : entry.player1} vs {entry.flipped ? entry.player1 : entry.player2}
                        </div>
                        <div style={{ fontSize: 13, color: "#888", marginTop: 2 }}>
                          {entry.finalScore ? (() => {
                            const cap = entry.matchLength > 0 ? entry.matchLength : Infinity;
                            const [s0, s1] = entry.flipped ? [entry.finalScore[1], entry.finalScore[0]] : entry.finalScore;
                            return `${Math.min(s0, cap)}–${Math.min(s1, cap)}`;
                          })() : ""}
                          {" · "}{entry.matchLength > 0 ? `${entry.matchLength} point` : "Unlimited"}
                          {entry.ply != null && <> · {entry.ply}-ply</>}
                          {" · "}
                          {new Date(entry.date).toLocaleDateString()}
                        </div>
                      </div>
                      <button
                        onClick={(e) => { e.stopPropagation(); deleteEntry(entry.id); }}
                        title="Delete"
                        style={{ background: "none", border: "none", cursor: "pointer", fontSize: 18, color: "#999", padding: "4px 8px" }}
                      >
                        x
                      </button>
                    </div>
                  ))}
                </div>
                {history.length > 5 && (
                  <button
                    onClick={() => setState({ phase: "archive" })}
                    style={{ marginTop: 10, fontSize: 14, padding: "6px 14px", cursor: "pointer" }}
                  >
                    View Archive
                  </button>
                )}
              </>
            )}
          </div>

          {/* Upload (right on desktop, below history on mobile) */}
          <div style={{ width: isMobile ? "100%" : 360, flexShrink: 0, order: isMobile ? 2 : undefined }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 16, color: "#666" }}>New Analysis</h3>

            <Upload onFileSelected={onFileSelected} />
          </div>
        </div>
      </div>
    );
  }

  if (state.phase === "archive") {
    return (
      <div style={{ maxWidth: 960, margin: "60px auto", padding: "0 32px" }}>
        <h1 style={{ marginBottom: 16 }}>Archive</h1>
        {history.length === 0 ? (
          <p style={{ fontSize: 15, color: "#999" }}>No matches analyzed yet.</p>
        ) : (
          <>
            <div style={{ border: "1px solid #e5e7eb", borderRadius: 6, overflow: "hidden" }}>
              {history.map((entry) => (
                <div
                  key={entry.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    padding: "10px 14px",
                    borderBottom: "1px solid #f3f4f6",
                    cursor: "pointer",
                    fontSize: 15,
                  }}
                  onClick={() => viewMatch(entry)}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: "bold" }}>
                      {entry.flipped ? entry.player2 : entry.player1} vs {entry.flipped ? entry.player1 : entry.player2}
                    </div>
                    <div style={{ fontSize: 13, color: "#888", marginTop: 2 }}>
                      {entry.finalScore ? (() => {
                        const cap = entry.matchLength > 0 ? entry.matchLength : Infinity;
                        const [s0, s1] = entry.flipped ? [entry.finalScore[1], entry.finalScore[0]] : entry.finalScore;
                        return `${Math.min(s0, cap)}–${Math.min(s1, cap)}`;
                      })() : ""}
                      {" · "}{entry.matchLength > 0 ? `${entry.matchLength} point` : "Unlimited"}
                      {entry.ply != null && <> · {entry.ply}-ply</>}
                      {" · "}
                      {new Date(entry.date).toLocaleDateString()}
                    </div>
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); deleteEntry(entry.id); }}
                    title="Delete"
                    style={{ background: "none", border: "none", cursor: "pointer", fontSize: 18, color: "#999", padding: "4px 8px" }}
                  >
                    x
                  </button>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button
                onClick={goHome}
                style={{ fontSize: 14, padding: "6px 14px", cursor: "pointer" }}
              >
                Back Home
              </button>
              <button
                onClick={() => { if (window.confirm("Clear all history? This cannot be undone.")) clearHistory(); }}
                style={{ fontSize: 14, padding: "6px 14px", cursor: "pointer" }}
              >
                Clear All
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  if (state.phase === "analyzing") {
    return (
      <div style={{ maxWidth: 480, margin: "80px auto", padding: "0 16px", textAlign: "center" }}>
        <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
        <div style={{
          width: 32, height: 32, margin: "0 auto 16px",
          border: "3px solid #e5e7eb", borderTopColor: "#3b82f6",
          borderRadius: "50%", animation: "spin 0.8s linear infinite",
        }} />
        <p data-testid="analyzing-message">
          Analyzing with {state.ply} ply evaluation
        </p>
      </div>
    );
  }

  if (state.phase === "error") {
    return (
      <div style={{ maxWidth: 480, margin: "80px auto", padding: "0 16px", textAlign: "center" }}>
        <h1>BGAnalyze</h1>
        <p data-testid="error-message" style={{ color: "red" }}>{state.message}</p>
        <button onClick={goHome}>Try again</button>
      </div>
    );
  }

  // phase === "viewing" (or "complete" while fetching)
  const game = matchData?.Games[selectedGame];
  const currentMove = game?.Moves[selectedMove];

  const playerOnRoll: 1 | 2 = currentMove?.Player === matchData?.Player1 ? 1 : 2;

  // For reject/take moves, the position ID was copied from the preceding double,
  // so it's encoded from the doubler's perspective, not the responder's.
  const positionPlayer: 1 | 2 =
    currentMove?.Type === "reject" || currentMove?.Type === "take"
      ? playerOnRoll === 1 ? 2 : 1
      : playerOnRoll;

  let position = STARTING_POSITION;
  if (currentMove?.PositionID) {
    try {
      position = decodePositionId(currentMove.PositionID, positionPlayer);
    } catch {
      // fall back to starting position
    }
  }

  const pipCounts = currentMove?.PipCounts[0]
    ? (currentMove.PipCounts as [number, number])
    : STARTING_PIP_COUNTS;

  let cubeValue = 1;
  let cubeOwner: 0 | 1 | 2 = 0;
  if (game) {
    for (let i = 0; i <= selectedMove; i++) {
      const m = game.Moves[i];
      if (!m) break;
      if (m.Type === "double") {
        const next = game.Moves[i + 1];
        if (next && (next.Type === "take" || next.Action === "accepts")) {
          cubeValue *= 2;
          cubeOwner = m.Player === matchData?.Player1 ? 2 : 1;
        }
      }
    }
  }

  let crawfordLabel: string | undefined;
  if (matchData && matchData.MatchLength > 0 && game) {
    const [s1, s2] = game.ScoreBefore;
    const ml = matchData.MatchLength;
    const p1away = ml - s1;
    const p2away = ml - s2;
    if (p1away === 1 || p2away === 1) {
      let crawfordAlreadyPlayed = false;
      for (let g = 0; g < selectedGame; g++) {
        const prev = matchData.Games[g];
        const prev1away = ml - prev.ScoreBefore[0];
        const prev2away = ml - prev.ScoreBefore[1];
        if (prev1away === 1 || prev2away === 1) {
          crawfordAlreadyPlayed = true;
          break;
        }
      }
      crawfordLabel = crawfordAlreadyPlayed ? "Post-Crawford" : "Crawford";
    }
  }

  let arrowColor: string | undefined;
  const selectedAltData = currentMove?.MoveAnalysis?.Alternatives?.[selectedAlt];
  if (selectedAltData) {
    arrowColor = severityArrowColor(diffToSeverity(selectedAltData.Diff));
  }

  let arrows = undefined;
  if (currentMove?.MoveAnalysis?.Alternatives) {
    const alt = currentMove.MoveAnalysis.Alternatives[selectedAlt];
    if (alt?.Move) {
      let steps = parseMoveNotation(alt.Move);
      if (playerOnRoll === 2) {
        steps = steps.map((s) => ({
          from: s.from >= 1 && s.from <= 24 ? 25 - s.from : s.from,
          to: s.to >= 1 && s.to <= 24 ? 25 - s.to : s.to,
        }));
      }
      arrows = steps;
    }
  }

  const isSummary = selectedGame === -1;

  return (
    <div style={{ height: "100dvh", maxHeight: "100vh", display: "flex", flexDirection: isMobile ? "column" : "row", overflow: "hidden", position: "fixed", inset: 0 }}>
      {/* Left panel / bottom panel on mobile: game selector + move list or summary */}
      <div style={{
        ...(isMobile
          ? { order: 2, flex: 1, minHeight: 0, borderTop: "1px solid #e5e7eb" }
          : { width: 420, borderRight: "1px solid #e5e7eb", minHeight: 0 }),
        display: "flex", flexDirection: "column", overflow: "hidden",
      }}>
        {matchData && (
          <div style={{ padding: "6px 8px", borderBottom: "1px solid #e5e7eb", display: "flex", gap: 6, alignItems: "center" }}>
            <button
              onClick={goHome}
              style={{ fontSize: 12, padding: "3px 8px", cursor: "pointer", flexShrink: 0 }}
            >
              Home
            </button>
            <select
              data-testid="game-selector"
              value={selectedGame}
              onChange={(e) => handleGameChange(Number(e.target.value))}
              style={{ flex: 1, fontSize: 13, padding: "4px" }}
            >
              <option value={-1}>Match Summary</option>
              {matchData.Games.map((g, i) => (
                <option key={i} value={i}>
                  Game {g.GameNumber} — {g.ScoreBefore[0]}-{g.ScoreBefore[1]}
                  {g.Winner ? ` (${g.Winner} wins ${g.PointsWon})` : ""}
                </option>
              ))}
            </select>
          </div>
        )}

        <div style={{ flex: 1, overflow: "auto", minHeight: 0, overscrollBehavior: "contain" }}>
          {isSummary && matchData ? (
            <div style={{ padding: "12px 16px" }}>
              <MatchSummary match={matchData} ply={state.phase === "viewing" ? state.ply : undefined} flipped={flipped} />
            </div>
          ) : game && (
            <MoveList
              game={game}
              selectedMoveIndex={selectedMove}
              selectedAltIndex={selectedAlt}
              onSelectMove={handleMoveSelect}
              onSelectAlt={handleAltSelect}
            />
          )}
        </div>
      </div>

      {/* Right panel / top panel on mobile: board */}
      <div style={{
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
        padding: isMobile ? 8 : 16, minHeight: 0, overflow: "hidden",
        ...(isMobile ? { order: 1, maxHeight: "45vh", flexShrink: 0 } : { flex: 1 }),
      }}>
        <div style={{ alignSelf: "flex-end", marginBottom: 4, display: "flex", gap: 4, alignItems: "center" }}>
          {!isMobile && (
            <button
              onClick={() => setShowHelp(true)}
              style={{ fontSize: 12, padding: "2px 8px", cursor: "pointer" }}
              title="Keyboard shortcuts"
            >
              ?
            </button>
          )}
          <button
            onClick={() => setFlipped((f) => {
              const next = !f;
              if (viewingMatchId) {
                setHistory((prev) => prev.map((e) => e.id === viewingMatchId ? { ...e, flipped: next } : e));
                updateFlippedDB(viewingMatchId, next);
              }
              return next;
            })}
            style={{ fontSize: 12, padding: "2px 8px", cursor: "pointer" }}
            title="Flip board"
          >
            {isMobile ? "Flip" : "Flip Board"}
          </button>
          {state.phase === "viewing" && viewingMatchId && (
            <>
              <select
                data-testid="reanalyze-ply"
                value={reanalyzePly}
                onChange={(e) => setReanalyzePly(Number(e.target.value))}
                style={{ fontSize: 12, padding: "2px" }}
              >
                {[0, 1, 2, 3, 4].map((p) => (
                  <option key={p} value={p}>{p}-ply</option>
                ))}
              </select>
              <button
                data-testid="reanalyze-btn"
                onClick={async () => {
                  const preservedFlipped = flipped;
                  try {
                    const entry = await getHistoryEntry(viewingMatchId);
                    if (!entry?.matchFile) {
                      setState({
                        phase: "error",
                        message: "Original match file not available for re-analysis",
                      });
                      return;
                    }
                    setState({ phase: "analyzing", ply: reanalyzePly });
                    const data = await analyzeMatch(
                      entry.matchFile,
                      `match${entry.matchFileExt ?? ""}`,
                      reanalyzePly,
                    );
                    await finishAnalysis(
                      viewingMatchId,
                      data,
                      reanalyzePly,
                      entry.matchFile,
                      entry.matchFileExt ?? "",
                      preservedFlipped,
                    );
                  } catch (e) {
                    setState({
                      phase: "error",
                      message: e instanceof Error ? e.message : "Re-analysis failed",
                    });
                  }
                }}
                style={{ fontSize: 12, padding: "3px 3px", cursor: "pointer" }}
              >
                Re-analyze
              </button>
            </>
          )}
        </div>
        {isMobile && matchData && (() => {
          const topPlayer = flipped ? matchData.Player1 : matchData.Player2;
          const bottomPlayer = flipped ? matchData.Player2 : matchData.Player1;
          const topScore = game ? game.ScoreBefore[flipped ? 0 : 1] : 0;
          const bottomScore = game ? game.ScoreBefore[flipped ? 1 : 0] : 0;
          const stats = matchData.MatchStats?.Overall;
          const [si, sj] = flipped ? [1, 0] as const : [0, 1] as const;
          const topPR = stats ? Math.abs(stats[sj].SnowieErrorRate) : undefined;
          const bottomPR = stats ? Math.abs(stats[si].SnowieErrorRate) : undefined;
          return (
            <div style={{
              display: "flex", alignItems: "center", justifyContent: "center",
              gap: 6, fontSize: 13, padding: "4px 0", width: "100%", flexWrap: "wrap",
            }}>
              <span style={{ color: "#888", fontSize: 11 }}>&#9650;</span>
              <span style={{ fontWeight: "bold" }}>{topPlayer}</span>
              {topPR != null && <span style={{ fontSize: 11, color: "#888" }}>{topPR.toFixed(1)}</span>}
              <span style={{ fontWeight: "bold" }}>{topScore} – {bottomScore}</span>
              {bottomPR != null && <span style={{ fontSize: 11, color: "#888" }}>{bottomPR.toFixed(1)}</span>}
              <span style={{ fontWeight: "bold" }}>{bottomPlayer}</span>
              <span style={{ color: "#888", fontSize: 11 }}>&#9660;</span>
              {crawfordLabel && <span style={{ color: "#c00", fontWeight: "bold", fontSize: 11 }}>{crawfordLabel}</span>}
            </div>
          );
        })()}
        {isMobile ? (
          <div
            style={{ position: "relative", width: "100%", flex: 1, minHeight: 0, overflow: "hidden" }}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const x = e.clientX - rect.left;
              if (x < rect.width / 2) goPrevMove();
              else goNextMove();
            }}
          >
            <Board
              position={position}
              players={matchData ? { player1: matchData.Player1, player2: matchData.Player2 } : undefined}
              pipCounts={pipCounts}
              cubeValue={cubeValue}
              cubeOwner={cubeOwner}
              score={isSummary ? undefined : game?.ScoreBefore}
              matchLength={matchData?.MatchLength}
              crawfordLabel={isSummary ? undefined : crawfordLabel}
              arrows={isSummary ? undefined : arrows}
              arrowPlayerOnRoll={playerOnRoll}
              arrowColor={arrowColor}
              dice={isSummary ? undefined : currentMove?.Dice}
              dicePlayer={playerOnRoll}
              flipped={flipped}
              hidePlayerInfo
            />
          </div>
        ) : (
          <Board
            position={position}
            players={matchData ? { player1: matchData.Player1, player2: matchData.Player2 } : undefined}
            pipCounts={pipCounts}
            cubeValue={cubeValue}
            cubeOwner={cubeOwner}
            score={isSummary ? undefined : game?.ScoreBefore}
            matchLength={matchData?.MatchLength}
            crawfordLabel={isSummary ? undefined : crawfordLabel}
            arrows={isSummary ? undefined : arrows}
            arrowPlayerOnRoll={playerOnRoll}
            arrowColor={arrowColor}
            dice={isSummary ? undefined : currentMove?.Dice}
            dicePlayer={playerOnRoll}
            flipped={flipped}
            matchInfo={matchData ? (() => {
              const fs = computeFinalScore(matchData);
              const stats = matchData.MatchStats?.Overall;
              const [i, j] = flipped ? [1, 0] as const : [0, 1] as const;
              return {
                player1: flipped ? matchData.Player2 : matchData.Player1,
                player2: flipped ? matchData.Player1 : matchData.Player2,
                score: [fs[i], fs[j]] as [number, number],
                player1PR: stats ? Math.abs(stats[i].SnowieErrorRate) : undefined,
                player2PR: stats ? Math.abs(stats[j].SnowieErrorRate) : undefined,
              };
            })() : undefined}
          />
        )}
      </div>

      {showHelp && (
        <div
          onClick={() => setShowHelp(false)}
          style={{
            position: "fixed", inset: 0,
            background: "rgba(0,0,0,0.4)",
            display: "flex", alignItems: "center", justifyContent: "center",
            zIndex: 100,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#fff", borderRadius: 8, padding: "24px 32px",
              minWidth: 280, boxShadow: "0 4px 24px rgba(0,0,0,0.2)",
            }}
          >
            <h3 style={{ margin: "0 0 16px" }}>Keyboard Shortcuts</h3>
            <table style={{ fontSize: 13, borderCollapse: "collapse" }}>
              <tbody>
                {[
                  ["→", "Next move"],
                  ["←", "Previous move"],
                  ["↓", "Next alternative"],
                  ["↑", "Previous alternative"],
                  ["?", "Toggle this help"],
                  ["Esc", "Close"],
                ].map(([key, desc]) => (
                  <tr key={key}>
                    <td style={{ padding: "4px 16px 4px 0", fontWeight: "bold", fontFamily: "monospace" }}>{key}</td>
                    <td style={{ padding: "4px 0" }}>{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h3 style={{ margin: "20px 0 12px" }}>Move List Icons</h3>
            <table style={{ fontSize: 13, borderCollapse: "collapse" }}>
              <tbody>
                <tr>
                  <td style={{ padding: "4px 16px 4px 0" }}>
                    <svg width="10" height="10" viewBox="0 0 8 8"><circle cx="4" cy="4" r="3.5" fill="none" stroke="#888" strokeWidth="1" /></svg>
                  </td>
                  <td style={{ padding: "4px 0" }}>Move error</td>
                </tr>
                <tr>
                  <td style={{ padding: "4px 16px 4px 0" }}>
                    <svg width="10" height="10" viewBox="0 0 8 8"><rect x="0.5" y="0.5" width="7" height="7" fill="none" stroke="#888" strokeWidth="1" /></svg>
                  </td>
                  <td style={{ padding: "4px 0" }}>Cube error</td>
                </tr>
              </tbody>
            </table>
            <div style={{ marginTop: 16, textAlign: "right" }}>
              <button onClick={() => setShowHelp(false)} style={{ fontSize: 12, padding: "4px 12px", cursor: "pointer" }}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
