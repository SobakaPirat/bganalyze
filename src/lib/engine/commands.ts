// Builds the gnubg command sequence for analyzing a match, mirroring
// backend/internal/pkg/gnubg/gnubg.go's Analyze(). Runs against the
// in-worker gnubg WASM engine instead of a native subprocess, so there is
// no "quit" (which would tear down the WASM runtime) and no real filesystem
// paths -- everything is virtual FS paths fixed per call.

export const INPUT_DIR = "/input";
export const OUTPUT_DIR = "/output";

/** SGF files use "load match"; all others use "import auto". */
function loadCommand(inputPath: string, ext: string): string {
  if (ext.toLowerCase() === ".sgf") {
    return `load match "${inputPath}"`;
  }
  return `import auto "${inputPath}"`;
}

export function inputPath(ext: string): string {
  return `${INPUT_DIR}/match${ext}`;
}

export function outputPath(): string {
  return `${OUTPUT_DIR}/analysis.txt`;
}

/**
 * Command sequence to import, analyze, and export a match at the given ply.
 * Sent one line at a time via the WASM engine's run_command.
 */
export function buildAnalysisCommands(ext: string, ply: number): string[] {
  return [
    "set confirm new off",
    "set confirm save off",
    loadCommand(inputPath(ext), ext),
    "set output matchpc off",
    `set analysis chequerplay evaluation plies ${ply}`,
    `set analysis cubedecision evaluation plies ${ply}`,
    "analyse match",
    `export match text "${outputPath()}"`,
  ];
}
