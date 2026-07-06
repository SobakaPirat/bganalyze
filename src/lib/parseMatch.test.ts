// Ported from the old Go backend's parse_test.go (since removed) -- same
// fixtures (root testdata/), same assertions. Confirms the TypeScript port
// of the original parser behaves identically.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseMatchTexts } from "./parseMatch";
import type { Move } from "../types/match";

const fixtureDir = join(__dirname, "../../testdata/heroes-analysis");

function approx(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.002;
}

function loadFixtureTexts(): string[] {
  const entries = readdirSync(fixtureDir)
    .filter((name) => name === "analysis.txt" || /^analysis_\d+\.txt$/.test(name))
    .sort();
  return entries.map((name) => readFileSync(join(fixtureDir, name), "utf8"));
}

describe("parseMatchTexts", () => {
  it("parses match metadata and game count", () => {
    const md = parseMatchTexts(loadFixtureTexts());
    expect(md.Player1).toBe("rchoice");
    expect(md.Player2).toBe("A192K");
    expect(md.MatchLength).toBe(5);
    expect(md.Games).toHaveLength(5);
    expect(md.Games[0].GameNumber).toBe(1);
    expect(md.Games[4].GameNumber).toBe(5);
  });

  it("parses ScoreBefore per game", () => {
    const md = parseMatchTexts(loadFixtureTexts());
    expect(md.Games[0].ScoreBefore).toEqual([0, 0]);
    expect(md.Games[1].ScoreBefore).toEqual([1, 0]);
  });

  it("parses game 1 moves", () => {
    const md = parseMatchTexts(loadFixtureTexts());
    const g1 = md.Games[0];

    // Game 1 has 14 move entries (moves 1-12 + cube decision move 13 + double move 14)
    expect(g1.Moves.length).toBeGreaterThanOrEqual(12);

    const m1 = g1.Moves[0];
    expect(m1.Number).toBe(1);
    expect(m1.Player).toBe("rchoice");
    expect(m1.Dice).toEqual([4, 2]);
    expect(m1.Action).toBe("8/4 6/4");
    expect(m1.PositionID).toBe("4HPwATDgc/ABMA");
    expect(m1.PipCounts).toEqual([167, 167]);

    // Move 5 (bar/17*): rchoice, has alerts
    const m5 = g1.Moves[4];
    expect(m5.Action).toBe("bar/17*");
    expect(m5.Alerts?.length).toBeGreaterThan(0);

    expect(g1.Winner).toBe("rchoice");
    expect(g1.PointsWon).toBe(1);
  });

  it("parses move alternatives and chosen rank", () => {
    const md = parseMatchTexts(loadFixtureTexts());

    const m1 = md.Games[0].Moves[0];
    expect(m1.MoveAnalysis).not.toBeNull();
    expect(m1.MoveAnalysis?.ChosenRank).toBe(1);
    expect(m1.MoveAnalysis?.Alternatives).toHaveLength(5);
    expect(m1.MoveAnalysis?.Alternatives[0].IsChosen).toBe(true);
    expect(approx(m1.MoveAnalysis?.Alternatives[0].Equity ?? NaN, 0.16)).toBe(true);

    const alt0 = m1.MoveAnalysis?.Alternatives[0];
    expect(approx(alt0?.Win ?? NaN, 0.536)).toBe(true);

    // Move 8, game 1: A192K plays 22, chosen rank is 8
    const m8 = md.Games[0].Moves[7];
    expect(m8.MoveAnalysis).not.toBeNull();
    expect(m8.MoveAnalysis?.ChosenRank).toBe(8);
    expect(m8.MoveAnalysis?.Alternatives.length).toBeGreaterThanOrEqual(5);
  });

  it("parses cube analysis", () => {
    const md = parseMatchTexts(loadFixtureTexts());
    const m2 = md.Games[0].Moves[1];
    expect(m2.CubeAnalysis).not.toBeNull();
    const ca = m2.CubeAnalysis;
    expect(approx(ca?.CubelessEquity ?? NaN, -0.113)).toBe(true);
    expect(approx(ca?.NoDouble ?? NaN, -0.161)).toBe(true);
    expect(approx(ca?.DoublePass ?? NaN, 1.0)).toBe(true);
    expect(approx(ca?.DoubleTake ?? NaN, -0.623)).toBe(true);
    expect(ca?.ProperAction).toBe("No double, take (28.5%)");
  });

  it("parses cannot-move entries", () => {
    const md = parseMatchTexts(loadFixtureTexts());
    const m6 = md.Games[0].Moves[5];
    expect(m6.Type).toBe("cannot_move");
    expect(m6.Action).toBe("cannot move");
    expect(m6.Player).toBe("A192K");
  });

  it("merges cube_decision into double and carries forward reject state", () => {
    const md = parseMatchTexts(loadFixtureTexts());
    const g1 = md.Games[0];

    let doubleMove: Move | undefined;
    let rejectMove: Move | undefined;
    for (const m of g1.Moves) {
      expect(!(m.Number === 13 && m.Type === "cube_decision")).toBe(true);
      if (m.Type === "double" && m.Number === 14) doubleMove = m;
      if (m.Type === "reject" && m.Number === 14) rejectMove = m;
    }

    expect(doubleMove).toBeDefined();
    expect(doubleMove?.CubeAnalysis).not.toBeNull();

    expect(rejectMove).toBeDefined();
    expect(rejectMove?.Action).toBe("rejects");
    expect(rejectMove?.PositionID).not.toBe("");
  });

  it("parses per-game stats", () => {
    const md = parseMatchTexts(loadFixtureTexts());
    const stats = md.Games[0].Stats;
    expect(stats).not.toBeNull();

    expect(stats?.Checkerplay[0].TotalMoves).toBe(6);
    expect(stats?.Checkerplay[1].TotalMoves).toBe(6);
    expect(stats?.Checkerplay[0].UnforcedMoves).toBe(6);
    expect(stats?.Checkerplay[0].MovesVeryBad).toBe(1);
    expect(stats?.Checkerplay[0].Rating).toBe("Awful!");

    expect(stats?.Luck[0].Lucky).toBe(2);

    expect(stats?.Cube[0].TotalDecisions).toBe(6);
    expect(stats?.Cube[0].CloseOrActual).toBe(3);
    expect(stats?.Cube[1].CloseOrActual).toBe(1);
    expect(stats?.Cube[0].Doubles).toBe(1);

    expect(stats?.Overall[0].Rating).toBe("Awful!");
    expect(approx(stats?.Overall[0].FIBSRating ?? NaN, 1436.0)).toBe(true);
    expect(approx(stats?.Overall[1].FIBSRating ?? NaN, 1153.9)).toBe(true);
  });

  it("parses match stats", () => {
    const md = parseMatchTexts(loadFixtureTexts());
    expect(md.MatchStats).not.toBeNull();
    const ms = md.MatchStats;

    expect(ms?.Checkerplay[0].TotalMoves).toBe(94);
    expect(ms?.Checkerplay[1].TotalMoves).toBe(95);
    expect(ms?.Checkerplay[0].Rating).toBe("Intermediate");

    expect(ms?.Overall[0].Rating).toBe("Casual player");
    expect(approx(ms?.Overall[0].FIBSRating ?? NaN, 1794.2)).toBe(true);
    expect(approx(ms?.Overall[1].FIBSRating ?? NaN, 1663.3)).toBe(true);

    expect(approx(ms?.Overall[0].SnowieErrorRate ?? NaN, -9.3)).toBe(true);
    expect(approx(ms?.Overall[1].SnowieErrorRate ?? NaN, -12.7)).toBe(true);
  });

  it("parses game 5 winner", () => {
    const md = parseMatchTexts(loadFixtureTexts());
    const g5 = md.Games[4];
    expect(g5.Winner).toBe("A192K");
    expect(g5.PointsWon).toBe(4);
  });
});
