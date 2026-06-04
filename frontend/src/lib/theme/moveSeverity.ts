import type { DarkModePalette } from "./palette";

export type Severity = "very_bad" | "bad" | "doubtful" | null;

export function diffToSeverity(diff: number): Severity {
  if (diff <= -0.120) return "very_bad";
  if (diff <= -0.080) return "bad";
  if (diff <= -0.020) return "doubtful";
  return null;
}

export function severityColor(severity: Severity, darkMode: boolean = false): string | undefined {
  if (darkMode) {
    switch (severity) {
      case "very_bad":
        return "#7f1d1d";
      case "bad":
        return "#7c2d12";
      case "doubtful":
        return "#713f12";
      default:
        return undefined;
    }
  }

  switch (severity) {
    case "very_bad":
      return "#fee2e2";
    case "bad":
      return "#ffedd5";
    case "doubtful":
      return "#fef9c3";
    default:
      return undefined;
  }
}

export function severityColorForPalette(severity: Severity, palette: { bg: string }): string | undefined {
  // Use dark palette by matching the known dark background token.
  const isDark = palette.bg === "#1e1e1e";
  return severityColor(severity, isDark);
}

export function severityArrowColor(severity: Severity): string | undefined {
  switch (severity) {
    case "very_bad":
      return "rgba(220,38,38,0.7)";
    case "bad":
      return "rgba(234,88,12,0.7)";
    case "doubtful":
      return "rgba(202,138,4,0.7)";
    default:
      return undefined;
  }
}

// Helpers used by MoveList
export function alertSeverity(alerts: string[] | null): "very_bad" | "bad" | "doubtful" | null {
  if (!alerts) return null;
  for (const a of alerts) {
    if (a.includes("very bad")) return "very_bad";
  }
  for (const a of alerts) {
    if (a.includes("bad") || a.includes("wrong")) return "bad";
  }
  for (const a of alerts) {
    if (a.includes("doubtful")) return "doubtful";
  }
  return null;
}

export function alertErrorTypes(alerts: string[] | null): { move: boolean; cube: boolean } {
  if (!alerts) return { move: false, cube: false };
  let move = false;
  let cube = false;
  for (const a of alerts) {
    const l = a.toLowerCase();
    if (l.includes("move")) move = true;
    if (l.includes("double") || l.includes("pass") || l.includes("take")) cube = true;
  }
  return { move, cube };
}

export function selectedOutlineColor(_p: DarkModePalette): string {
  // Keep original accent (hardcoded) for consistent focus.
  void _p;
  return "#3b82f6";
}
