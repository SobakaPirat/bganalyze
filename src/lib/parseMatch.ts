// Faithful TypeScript port of backend/internal/pkg/gnubg/parse.go, which
// this client-side WASM migration replaces the Go binary's job of running.
// gnubg's "export match text" output format is unchanged between the native
// subprocess and the WASM engine, so this port preserves the same
// regex/state-machine behavior line-for-line -- see parseMatch.test.ts
// (ported from parse_test.go) for the conformance suite.
import type {
  Alternative,
  CubeAnalysis,
  Game,
  MatchData,
  Move,
  MoveAnalysis,
  StatBlock,
} from "../types/match";

const reScore =
  /^The score \(after \d+ games?\) is: (.+?) (\d+), (.+?) (\d+) \(match to (\d+)/;
const reMoveHeader = /^Move number (\d+):\s+(.+?) to play (\d)(\d)/;
const reCubeDecQ = /^Move number (\d+):\s+(.+?) on roll, cube decision\?/;
const reDoubleTo = /^Move number (\d+):\s+(.+?) doubles to (\d+)/;
const reActionMove = /^\* (.+?) moves (.+)/;
const reActionNoMv = /^\* (.+?) cannot move/;
const reActionDbl = /^\* (.+?) doubles/;
const reActionRej = /^\* (.+?) rejects/;
const reActionTake = /^\* (.+?) accepts/;
const reAlert = /^Alert: (.+)/;
const rePositionID = /Position ID: (\S+)/;
const reMatchID = /Match ID\s*: (\S+)/;
const rePipCounts = /^Pip counts: O (\d+), X (\d+)/;
const reRolled = /^Rolled (\d)(\d) \(([+-]\d+\.\d+)\):/;
const reCannotMove = /^\*\s+Cannot move/;
// Diff parenthetical and the cubeless-equity line below tolerate an extra
// space (`\s*`/`\s+` where the Go original had a literal single space) --
// gnubg-web's bundled engine (~1.05.000) emits "( -0.130)" and "equity  -0.1"
// with an extra space that the native 1.08.003 subprocess's "(-0.130)" and
// "equity -0.1" didn't have. Confirmed via a real ply-2 parity run against
// the Go backend's captured output (see parity-check notes) -- without
// this, every non-chosen alternative's Diff and every CubeAnalysis's
// CubelessEquity silently parsed as 0.
const reAltChosen =
  /^\*\s+(\d+)\.\s+Cubeful\s+(\S+-ply)\s+(.+?)\s{2,}Eq\.:\s+([+-]\d+\.\d+)(?:\s+\(\s*([+-]\d+\.\d+)\))?/;
const reAltOther =
  /^\s+(\d+)\.\s+Cubeful\s+(\S+-ply)\s+(.+?)\s{2,}Eq\.:\s+([+-]\d+\.\d+)(?:\s+\(\s*([+-]\d+\.\d+)\))?/;
const reProbs =
  /^\s+(\d+\.\d+)\s+(\d+\.\d+)\s+(\d+\.\d+)\s+-\s+(\d+\.\d+)\s+(\d+\.\d+)\s+(\d+\.\d+)/;
const reCubeAnalHdr = /^Cube analysis/;
const reCubeless = /^(\d)-ply cubeless equity\s+([+-]\d+\.\d+)/;
const reNoDouble = /^(\d+)\.\s+No double\s+([+-]\d+\.\d+)/;
const reDoublPass = /^(\d+)\.\s+Double, pass\s+([+-]\d+\.\d+)/;
const reDoublTake = /^(\d+)\.\s+Double, take\s+([+-]\d+\.\d+)/;
const reProperCube = /^Proper cube action: (.+)/;
const reGameResult = /^(.+?) wins (\d+) points?/;
const reGameStats = /^Game statistics for game/;
const reMatchStats = /^Match statistics/;
const reMWCPercent = /\(\s*([+-]?\d+\.\d+)%\)/;

function toFloat(s: string): number {
  const v = parseFloat(s.trim());
  return Number.isNaN(v) ? 0 : v;
}

function toInt(s: string): number {
  const v = parseInt(s.trim(), 10);
  return Number.isNaN(v) ? 0 : v;
}

/**
 * Parses the per-game text exports (game 1 first, in file order) into the
 * same MatchData shape the Go backend produced. Mirrors ParseMatchFiles,
 * minus the filesystem discovery step -- callers already have the ordered
 * texts (from the WASM engine's virtual FS, one per exported game file).
 */
export function parseMatchTexts(texts: string[]): MatchData {
  if (texts.length === 0) {
    throw new Error("no analysis files found");
  }

  const md: MatchData = {
    Player1: "",
    Player2: "",
    MatchLength: 0,
    Games: [],
    MatchStats: null,
  };

  texts.forEach((text, i) => {
    const lines = text.split("\n");
    const { game, gameStats, matchStats } = parseFile(lines, i + 1);

    if (i === 0) {
      const scoreLine = parseScoreLine(lines);
      md.Player1 = scoreLine.player1;
      md.Player2 = scoreLine.player2;
      md.MatchLength = scoreLine.matchLength;
    }

    game.Stats = gameStats;
    md.Games.push(game);

    if (matchStats) {
      md.MatchStats = matchStats;
    }
  });

  return md;
}

function parseScoreLine(lines: string[]): {
  player1: string;
  player2: string;
  matchLength: number;
} {
  for (const line of lines) {
    const m = reScore.exec(line);
    if (m) {
      return { player1: m[1], player2: m[3], matchLength: toInt(m[5]) };
    }
  }
  throw new Error("score line not found");
}

function parseFile(
  lines: string[],
  gameNumber: number,
): { game: Game; gameStats: StatBlock | null; matchStats: StatBlock | null } {
  const game: Game = {
    GameNumber: gameNumber,
    ScoreBefore: [0, 0],
    Moves: [],
    Winner: "",
    PointsWon: 0,
    Stats: null,
  };

  for (const line of lines) {
    const m = reScore.exec(line);
    if (m) {
      game.ScoreBefore = [toInt(m[2]), toInt(m[4])];
      break;
    }
  }

  let currentMove: Move | null = null;
  let inCubeAnal = false;
  let cubeAnal: CubeAnalysis | null = null;
  let inMoveAnal = false;
  let moveAnal: MoveAnalysis | null = null;
  let lastAlt: Alternative | null = null;
  let gameStats: StatBlock | null = null;
  let matchStats: StatBlock | null = null;
  let inGameStats = false;
  let inMatchStats = false;
  let statsLines: string[] | null = null;

  const flushMove = () => {
    if (currentMove === null) return;
    if (cubeAnal !== null) {
      currentMove.CubeAnalysis = cubeAnal;
      cubeAnal = null;
    }
    if (moveAnal !== null) {
      for (const alt of moveAnal.Alternatives) {
        if (alt.IsChosen) {
          moveAnal.ChosenRank = alt.Rank;
          break;
        }
      }
      currentMove.MoveAnalysis = moveAnal;
      moveAnal = null;
    }
    inCubeAnal = false;
    inMoveAnal = false;
    lastAlt = null;
    game.Moves.push(currentMove);
    currentMove = null;
  };

  for (const line of lines) {
    // Stats sections
    if (reGameStats.test(line)) {
      flushMove();
      inGameStats = true;
      inMatchStats = false;
      statsLines = null;
      continue;
    }
    if (reMatchStats.test(line)) {
      if (inGameStats && statsLines !== null) {
        gameStats = parseStatBlock(statsLines);
      }
      inGameStats = false;
      inMatchStats = true;
      statsLines = null;
      continue;
    }
    if (inGameStats || inMatchStats) {
      (statsLines ??= []).push(line);
      continue;
    }

    // Game result
    {
      const m = reGameResult.exec(line);
      if (m) {
        flushMove();
        game.Winner = m[1];
        game.PointsWon = toInt(m[2]);
        continue;
      }
    }

    // Move headers
    {
      const m = reMoveHeader.exec(line);
      if (m) {
        flushMove();
        currentMove = {
          Number: toInt(m[1]),
          Player: m[2],
          Type: "checker",
          Dice: [toInt(m[3]), toInt(m[4])],
          PositionID: "",
          MatchID: "",
          Action: "",
          PipCounts: [0, 0],
          Alerts: null,
          CubeAnalysis: null,
          MoveAnalysis: null,
        };
        continue;
      }
    }
    {
      const m = reCubeDecQ.exec(line);
      if (m) {
        flushMove();
        currentMove = {
          Number: toInt(m[1]),
          Player: m[2],
          Type: "cube_decision",
          Dice: [0, 0],
          PositionID: "",
          MatchID: "",
          Action: "",
          PipCounts: [0, 0],
          Alerts: null,
          CubeAnalysis: null,
          MoveAnalysis: null,
        };
        continue;
      }
    }
    {
      const m = reDoubleTo.exec(line);
      if (m) {
        if (currentMove !== null && currentMove.Type === "cube_decision") {
          currentMove.Number = toInt(m[1]);
          currentMove.Player = m[2];
          currentMove.Type = "double";
          currentMove.Action = `doubles to ${m[3]}`;
        } else {
          flushMove();
          currentMove = {
            Number: toInt(m[1]),
            Player: m[2],
            Type: "double",
            Dice: [0, 0],
            PositionID: "",
            MatchID: "",
            Action: `doubles to ${m[3]}`,
            PipCounts: [0, 0],
            Alerts: null,
            CubeAnalysis: null,
            MoveAnalysis: null,
          };
        }
        continue;
      }
    }

    if (currentMove === null) {
      continue;
    }

    // Position/Match IDs
    {
      const m = rePositionID.exec(line);
      if (m) {
        currentMove.PositionID = m[1];
        continue;
      }
    }
    {
      const m = reMatchID.exec(line);
      if (m) {
        currentMove.MatchID = m[1];
        continue;
      }
    }

    // Pip counts
    {
      const m = rePipCounts.exec(line);
      if (m) {
        currentMove.PipCounts = [toInt(m[1]), toInt(m[2])];
        continue;
      }
    }

    // Actions
    {
      const m = reActionMove.exec(line);
      if (m) {
        currentMove.Action = m[2];
        if (currentMove.Type === "") {
          currentMove.Type = "checker";
        }
        continue;
      }
    }
    if (reActionNoMv.test(line)) {
      currentMove.Type = "cannot_move";
      currentMove.Action = "cannot move";
      continue;
    }
    if (reActionDbl.test(line)) {
      if (currentMove.Type === "cube_decision") {
        currentMove.Action = "doubles";
      }
      continue;
    }
    {
      const m = reActionRej.exec(line);
      if (m) {
        // Reject is a response to a double -- flush the double first, then
        // create a new move carrying forward its identity/position.
        if (currentMove.Type === "double") {
          const prevNum: number = currentMove.Number;
          const prevPosID: string = currentMove.PositionID;
          const prevMatchID: string = currentMove.MatchID;
          const prevPips: [number, number] = currentMove.PipCounts;
          flushMove();
          currentMove = {
            Number: prevNum,
            Player: m[1],
            Type: "reject",
            Dice: [0, 0],
            PositionID: prevPosID,
            MatchID: prevMatchID,
            Action: "rejects",
            PipCounts: prevPips,
            Alerts: null,
            CubeAnalysis: null,
            MoveAnalysis: null,
          };
        } else {
          currentMove.Type = "reject";
          currentMove.Action = "rejects";
        }
        continue;
      }
    }
    {
      const m = reActionTake.exec(line);
      if (m) {
        if (currentMove.Type === "double") {
          const prevNum: number = currentMove.Number;
          const prevPosID: string = currentMove.PositionID;
          const prevMatchID: string = currentMove.MatchID;
          const prevPips: [number, number] = currentMove.PipCounts;
          flushMove();
          currentMove = {
            Number: prevNum,
            Player: m[1],
            Type: "take",
            Dice: [0, 0],
            PositionID: prevPosID,
            MatchID: prevMatchID,
            Action: "accepts",
            PipCounts: prevPips,
            Alerts: null,
            CubeAnalysis: null,
            MoveAnalysis: null,
          };
        } else {
          currentMove.Type = "take";
          currentMove.Action = "accepts";
        }
        continue;
      }
    }

    // Alerts
    {
      const m = reAlert.exec(line);
      if (m) {
        (currentMove.Alerts ??= []).push(m[1]);
        continue;
      }
    }

    // Cube analysis block
    if (reCubeAnalHdr.test(line)) {
      inCubeAnal = true;
      cubeAnal = {
        CubelessEquity: 0,
        NoDouble: 0,
        DoublePass: 0,
        DoubleTake: 0,
        ProperAction: "",
      };
      continue;
    }
    if (inCubeAnal && cubeAnal !== null) {
      {
        const m = reCubeless.exec(line);
        if (m) {
          cubeAnal.CubelessEquity = toFloat(m[2]);
          continue;
        }
      }
      {
        const m = reNoDouble.exec(line);
        if (m) {
          cubeAnal.NoDouble = toFloat(m[2]);
          continue;
        }
      }
      {
        const m = reDoublPass.exec(line);
        if (m) {
          cubeAnal.DoublePass = toFloat(m[2]);
          continue;
        }
      }
      {
        const m = reDoublTake.exec(line);
        if (m) {
          cubeAnal.DoubleTake = toFloat(m[2]);
          continue;
        }
      }
      {
        const m = reProperCube.exec(line);
        if (m) {
          cubeAnal.ProperAction = m[1];
          inCubeAnal = false;
          continue;
        }
      }
    }

    // Move analysis (Rolled line)
    {
      const m = reRolled.exec(line);
      if (m) {
        inMoveAnal = true;
        moveAnal = {
          Dice: [toInt(m[1]), toInt(m[2])],
          EquityChange: toFloat(m[3]),
          Alternatives: [],
          ChosenRank: 0,
        };
        lastAlt = null;
        continue;
      }
    }

    // Cannot move (in move analysis) -- no alternatives follow
    if (inMoveAnal && reCannotMove.test(line)) {
      continue;
    }

    // Alternative lines (chosen = starred)
    if (inMoveAnal && moveAnal !== null) {
      {
        const m = reAltChosen.exec(line);
        if (m) {
          const alt: Alternative = {
            Rank: toInt(m[1]),
            Ply: m[2],
            Move: m[3].trim(),
            Equity: toFloat(m[4]),
            Diff: m[5] !== undefined ? toFloat(m[5]) : 0,
            IsChosen: true,
            Win: 0,
            WinG: 0,
            WinBG: 0,
            Lose: 0,
            LoseG: 0,
            LoseBG: 0,
          };
          moveAnal.Alternatives.push(alt);
          lastAlt = alt;
          continue;
        }
      }
      {
        const m = reAltOther.exec(line);
        if (m) {
          const alt: Alternative = {
            Rank: toInt(m[1]),
            Ply: m[2],
            Move: m[3].trim(),
            Equity: toFloat(m[4]),
            Diff: m[5] !== undefined ? toFloat(m[5]) : 0,
            IsChosen: false,
            Win: 0,
            WinG: 0,
            WinBG: 0,
            Lose: 0,
            LoseG: 0,
            LoseBG: 0,
          };
          moveAnal.Alternatives.push(alt);
          lastAlt = alt;
          continue;
        }
      }
      // Probability line (follows an alternative)
      if (lastAlt !== null) {
        const m = reProbs.exec(line);
        if (m) {
          lastAlt.Win = toFloat(m[1]);
          lastAlt.WinG = toFloat(m[2]);
          lastAlt.WinBG = toFloat(m[3]);
          lastAlt.Lose = toFloat(m[4]);
          lastAlt.LoseG = toFloat(m[5]);
          lastAlt.LoseBG = toFloat(m[6]);
          lastAlt = null;
          continue;
        }
      }
    }
  }

  flushMove();

  if (inGameStats && statsLines !== null) {
    gameStats = parseStatBlock(statsLines);
  }
  if (inMatchStats && statsLines !== null) {
    matchStats = parseStatBlock(statsLines);
  }

  return { game, gameStats, matchStats };
}

function parseStatBlock(lines: string[]): StatBlock {
  const get = (label: string): [string, string] => {
    for (const line of lines) {
      if (line.startsWith(label)) {
        return parseTwoColumns(line.slice(label.length));
      }
    }
    return ["", ""];
  };

  const getInt = (label: string): [number, number] => {
    const [a, b] = get(label);
    return [toInt(a), toInt(b)];
  };

  const getMWC = (label: string): [number, number] => {
    for (const line of lines) {
      if (line.startsWith(label)) {
        return extractMWCPair(line.slice(label.length));
      }
    }
    return [0, 0];
  };

  const getRating = (label: string): [string, string] => {
    const [a, b] = get(label);
    return [a.trim(), b.trim()];
  };

  const sb: StatBlock = {
    Checkerplay: [emptyCheckerplay(), emptyCheckerplay()],
    Luck: [emptyLuck(), emptyLuck()],
    Cube: [emptyCube(), emptyCube()],
    Overall: [emptyOverall(), emptyOverall()],
  };

  // Checkerplay
  [sb.Checkerplay[0].TotalMoves, sb.Checkerplay[1].TotalMoves] = getInt("Total moves");
  [sb.Checkerplay[0].UnforcedMoves, sb.Checkerplay[1].UnforcedMoves] =
    getInt("Unforced moves");
  [sb.Checkerplay[0].MovesDoubtful, sb.Checkerplay[1].MovesDoubtful] = getInt(
    "Moves marked doubtful",
  );
  [sb.Checkerplay[0].MovesBad, sb.Checkerplay[1].MovesBad] = getInt("Moves marked bad");
  [sb.Checkerplay[0].MovesVeryBad, sb.Checkerplay[1].MovesVeryBad] = getInt(
    "Moves marked very bad",
  );
  [sb.Checkerplay[0].ErrorRateMWC, sb.Checkerplay[1].ErrorRateMWC] = getMWC(
    "Error rate mEMG (MWC)",
  );
  [sb.Checkerplay[0].Rating, sb.Checkerplay[1].Rating] = getRating("Chequerplay rating");

  // Luck
  [sb.Luck[0].VeryLucky, sb.Luck[1].VeryLucky] = getInt("Rolls marked very lucky");
  [sb.Luck[0].Lucky, sb.Luck[1].Lucky] = getInt("Rolls marked lucky");
  [sb.Luck[0].Unlucky, sb.Luck[1].Unlucky] = getInt("Rolls marked unlucky");
  [sb.Luck[0].VeryUnlucky, sb.Luck[1].VeryUnlucky] = getInt("Rolls marked very unlucky");
  [sb.Luck[0].TotalMWC, sb.Luck[1].TotalMWC] = getMWC("Luck total EMG (MWC)");
  [sb.Luck[0].Rating, sb.Luck[1].Rating] = getRating("Luck rating");

  // Cube (basic counts -- error rate/rating need section-aware parsing below)
  [sb.Cube[0].TotalDecisions, sb.Cube[1].TotalDecisions] = getInt("Total cube decisions");
  [sb.Cube[0].CloseOrActual, sb.Cube[1].CloseOrActual] = getInt(
    "Close or actual cube decisions",
  );
  [sb.Cube[0].Doubles, sb.Cube[1].Doubles] = getInt("Doubles");
  [sb.Cube[0].Takes, sb.Cube[1].Takes] = getInt("Takes");
  [sb.Cube[0].Passes, sb.Cube[1].Passes] = getInt("Passes");

  parseCubeSection(lines, sb);
  parseOverallSection(lines, sb);

  return sb;
}

function parseCubeSection(lines: string[], sb: StatBlock): void {
  let inCube = false;
  for (const line of lines) {
    if (line.startsWith("Cube statistics")) {
      inCube = true;
      continue;
    }
    if (line.startsWith("Overall statistics")) {
      break;
    }
    if (!inCube) continue;

    if (line.startsWith("Error rate mEMG (MWC)")) {
      [sb.Cube[0].ErrorRateMWC, sb.Cube[1].ErrorRateMWC] = extractMWCPair(
        line.slice("Error rate mEMG (MWC)".length),
      );
    }
    if (line.startsWith("Cube decision rating")) {
      const [a, b] = parseTwoColumns(line.slice("Cube decision rating".length));
      sb.Cube[0].Rating = a.trim();
      sb.Cube[1].Rating = b.trim();
    }
  }
}

function parseOverallSection(lines: string[], sb: StatBlock): void {
  let inOverall = false;
  for (const line of lines) {
    if (line.startsWith("Overall statistics")) {
      inOverall = true;
      continue;
    }
    if (!inOverall) continue;

    if (line.startsWith("Error rate mEMG (MWC)")) {
      [sb.Overall[0].ErrorRateMWC, sb.Overall[1].ErrorRateMWC] = extractMWCPair(
        line.slice("Error rate mEMG (MWC)".length),
      );
    }
    if (line.startsWith("Snowie error rate")) {
      // Format: "...  -8.6   ( +0.000%)      -12.1   ( +0.000%)"
      // Strip parenthesized values first, then extract the two primary floats.
      const rest = line.slice("Snowie error rate".length);
      const cleaned = rest.replace(/\([^)]*\)/g, "");
      const floats = cleaned.match(/[+-]?\d+\.\d+/g) ?? [];
      if (floats[0] !== undefined) sb.Overall[0].SnowieErrorRate = toFloat(floats[0]);
      if (floats[1] !== undefined) sb.Overall[1].SnowieErrorRate = toFloat(floats[1]);
    }
    if (line.startsWith("Overall rating")) {
      const [a, b] = parseTwoColumns(line.slice("Overall rating".length));
      sb.Overall[0].Rating = a.trim();
      sb.Overall[1].Rating = b.trim();
    }
    if (line.startsWith("Actual result")) {
      const [a, b] = parseTwoColumns(line.slice("Actual result".length));
      sb.Overall[0].ActualResult = a.trim();
      sb.Overall[1].ActualResult = b.trim();
    }
    if (line.startsWith("Luck adjusted result")) {
      const [a, b] = parseTwoColumns(line.slice("Luck adjusted result".length));
      sb.Overall[0].LuckAdjustedResult = a.trim();
      sb.Overall[1].LuckAdjustedResult = b.trim();
    }
    if (line.startsWith("Error based abs. FIBS rating")) {
      const [a, b] = parseTwoColumns(line.slice("Error based abs. FIBS rating".length));
      sb.Overall[0].FIBSRating = extractFirstFloat(a);
      sb.Overall[1].FIBSRating = extractFirstFloat(b);
    }
  }
}

/** Splits a fixed-width two-column line on a run of 2+ spaces. */
function parseTwoColumns(rest: string): [string, string] {
  rest = rest.replace(/^ +/, "");
  if (rest === "") return ["", ""];
  const parts = rest.split(/\s{2,}/);
  if (parts.length >= 2) {
    return [parts[0].trim(), parts[1].trim()];
  }
  return [rest.trim(), ""];
}

/** Extracts two MWC percentages from a line like "  -41.3 ( -0.320%)  -31.3 ( -0.242%)". */
function extractMWCPair(s: string): [number, number] {
  const matches = [...s.matchAll(new RegExp(reMWCPercent, "g"))];
  const v1 = matches.length >= 1 ? toFloat(matches[0][1]) : 0;
  const v2 = matches.length >= 2 ? toFloat(matches[1][1]) : 0;
  return [v1, v2];
}

function extractFirstFloat(s: string): number {
  const m = s.trim().match(/[+-]?\d+\.\d+/);
  return m ? toFloat(m[0]) : 0;
}

function emptyCheckerplay() {
  return {
    TotalMoves: 0,
    UnforcedMoves: 0,
    MovesDoubtful: 0,
    MovesBad: 0,
    MovesVeryBad: 0,
    ErrorRateMWC: 0,
    Rating: "",
  };
}

function emptyLuck() {
  return {
    VeryLucky: 0,
    Lucky: 0,
    Unlucky: 0,
    VeryUnlucky: 0,
    TotalMWC: 0,
    Rating: "",
  };
}

function emptyCube() {
  return {
    TotalDecisions: 0,
    CloseOrActual: 0,
    Doubles: 0,
    Takes: 0,
    Passes: 0,
    ErrorRateMWC: 0,
    Rating: "",
  };
}

function emptyOverall() {
  return {
    ErrorRateMWC: 0,
    SnowieErrorRate: 0,
    Rating: "",
    ActualResult: "",
    LuckAdjustedResult: "",
    FIBSRating: 0,
  };
}
