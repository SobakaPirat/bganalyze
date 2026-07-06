import { render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import App from "./App";

vi.mock("./lib/historyDB", () => ({
  listHistory: vi.fn().mockResolvedValue([]),
  saveHistoryEntry: vi.fn().mockResolvedValue(undefined),
  deleteHistoryEntry: vi.fn().mockResolvedValue(undefined),
  clearHistory: vi.fn().mockResolvedValue(undefined),
  updateFlipped: vi.fn().mockResolvedValue(undefined),
  getHistoryEntry: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("./lib/engine/gnubgEngine", () => ({
  analyzeMatch: vi.fn(),
}));

test("renders upload drop zone in idle state", async () => {
  render(<App />);
  await waitFor(() => {
    expect(screen.getByTestId("drop-zone")).not.toBeNull();
  });
  expect(screen.getByText(/drop a match file/i)).not.toBeNull();
});

test("renders BGAnalyze heading in idle state", async () => {
  render(<App />);
  await waitFor(() => {
    expect(screen.getAllByText("BGAnalyze").length).toBeGreaterThanOrEqual(1);
  });
});
