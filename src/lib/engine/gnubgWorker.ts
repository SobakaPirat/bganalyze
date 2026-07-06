/// <reference lib="webworker" />
// Runs the gnubg WASM engine, as an ES module worker (`new Worker(url,
// {type: "module"})`). Emscripten's gnubg.js glue is a classic (non-ESM)
// script, not importable via `import()` and not loadable via
// `importScripts()` either -- that's classic-worker-only, and Vite's dev
// server always serves worker scripts as ES modules regardless of the
// `worker.format` build setting (only `vite build`'s output actually
// respects it), so a module worker is the only shape that behaves
// consistently between `npm run dev` and the production build.
//
// Instead, gnubg.js is fetched as text and run via indirect eval, which
// (per spec) always executes in the realm's global scope -- so `var Module
// = typeof Module !== "undefined" ? Module : {}` at the top of the glue
// script sees and reuses the `self.Module` object set below, the same way
// it would via `importScripts` in a classic worker. (This also sidesteps
// the Node `require()` pitfall found during development: `require()` wraps
// each file in its own function scope, which shadows a pre-set
// `global.Module` instead of reusing it -- indirect eval has no such
// wrapper.)
import { buildAnalysisCommands, inputPath, outputPath } from "./commands";

interface GnubgModule {
  ccall: (name: string, returnType: string | null, argTypes: string[], args: unknown[]) => unknown;
  FS: {
    writeFile: (path: string, data: Uint8Array) => void;
    readFile: (path: string, opts: { encoding: "utf8" }) => string;
    readdir: (path: string) => string[];
    unlink: (path: string) => void;
    mkdir: (path: string) => void;
    analyzePath: (path: string) => { exists: boolean };
  };
  print?: (text: string) => void;
  printErr?: (text: string) => void;
  onRuntimeInitialized?: () => void;
  noInitialRun?: boolean;
  locateFile?: (path: string) => string;
}

declare const Module: GnubgModule;
(self as unknown as { Module: Partial<GnubgModule> }).Module = {
  // Emscripten's default locateFile derives a base directory from this
  // worker script's own URL (wherever Vite happens to serve it from), not
  // from where the static gnubg assets actually live -- point it at
  // frontend/public/gnubg/ explicitly, served at /gnubg/ in both dev and
  // production builds.
  locateFile: (path: string) => `/gnubg/${path}`,
};

type WorkerRequest = {
  id: number;
  fileBytes: Uint8Array;
  filename: string;
  ply: number;
};

type WorkerResponse =
  | { id: number; type: "progress"; message: string }
  | { id: number; type: "done"; texts: string[] }
  | { id: number; type: "error"; message: string };

let runtimeReady: Promise<void>;
let resolveRuntimeReady: () => void;
runtimeReady = new Promise((resolve) => {
  resolveRuntimeReady = resolve;
});

Module.noInitialRun = true;
Module.print = (text: string) => {
  postProgress(currentRequestId, text);
};
Module.printErr = (text: string) => {
  postProgress(currentRequestId, text);
};
Module.onRuntimeInitialized = () => {
  Module.ccall("start", null, [], []);
  resolveRuntimeReady();
};

let currentRequestId = -1;

function postProgress(id: number, message: string) {
  if (id < 0) return;
  const response: WorkerResponse = { id, type: "progress", message };
  self.postMessage(response);
}

// Serialize requests: gnubg's engine state is not reentrant.
let queue: Promise<void> = Promise.resolve();

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  queue = queue.then(() => handleRequest(request));
};

async function handleRequest(request: WorkerRequest): Promise<void> {
  currentRequestId = request.id;
  try {
    await runtimeReady;
    const texts = analyze(request.fileBytes, request.filename, request.ply);
    const response: WorkerResponse = { id: request.id, type: "done", texts };
    self.postMessage(response);
  } catch (e) {
    const response: WorkerResponse = {
      id: request.id,
      type: "error",
      message: e instanceof Error ? e.message : String(e),
    };
    self.postMessage(response);
  } finally {
    currentRequestId = -1;
  }
}

function analyze(fileBytes: Uint8Array, filename: string, ply: number): string[] {
  const ext = filename.slice(filename.lastIndexOf(".")).toLowerCase();
  const inPath = inputPath(ext);

  ensureDir("/input");
  ensureDir("/output");
  Module.FS.writeFile(inPath, fileBytes);

  for (const command of buildAnalysisCommands(ext, ply)) {
    Module.ccall("run_command", null, ["string"], [command]);
  }

  const texts = readOutputFiles();
  cleanupDir("/input");
  cleanupDir("/output");
  return texts;
}

function ensureDir(path: string): void {
  if (!Module.FS.analyzePath(path).exists) {
    Module.FS.mkdir(path);
  }
}

function cleanupDir(path: string): void {
  for (const name of Module.FS.readdir(path)) {
    if (name === "." || name === "..") continue;
    Module.FS.unlink(`${path}/${name}`);
  }
}

/**
 * export match text writes analysis.txt for game 1, then
 * analysis_002.txt, analysis_003.txt, ... for subsequent games, mirroring
 * native gnubg's behavior (see testdata/heroes-analysis/*.txt fixtures).
 */
function readOutputFiles(): string[] {
  const base = outputPath();
  const dir = base.slice(0, base.lastIndexOf("/"));
  const entries = Module.FS.readdir(dir)
    .filter((name) => name !== "." && name !== "..")
    .sort();
  return entries.map((name) => Module.FS.readFile(`${dir}/${name}`, { encoding: "utf8" }));
}

async function loadGnubg(): Promise<void> {
  const source = await fetch("/gnubg/gnubg.js").then((r) => r.text());
  // Indirect eval: runs in global scope (not this module's local scope),
  // so gnubg.js's own top-level `var Module = ...` reuses self.Module.
  (0, eval)(source);
}

loadGnubg();
