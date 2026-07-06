# BGAnalyze

[![CI](https://github.com/drewolson/bganalyze/actions/workflows/ci.yml/badge.svg)](https://github.com/drewolson/bganalyze/actions/workflows/ci.yml)

<img src="images/screenshot.png" alt="BGAnalyze screenshot" width="700">

BGAnalyze is a web-based frontend for GNU Backgammon analysis, delivered as a
set of static files with no server or backend requirement. Upload a match file
and get move-by-move analysis with an interactive board, move arrows, and match
statistics -- entirely in your browser, via a WebAssembly build of the GNU
Backgammon engine ([gnubg-web](https://github.com/hwatheod/gnubg-web)). History
is stored locally in the browser (IndexedDB); nothing leaves your browser.

Supported file formats: `.mat`, `.sgf`, `.gam`, `.sgg`, `.tmg`, `.txt`

## Installation

* Download the latest static build from the [latest
  release](https://github.com/drewolson/bganalyze/releases/latest) and unzip
  it.
* Serve the unzipped files with any static file server, e.g.:

  ```sh
  npx serve bganalyze-vX.Y.Z/
  # or
  python3 -m http.server 8000 --directory bganalyze-vX.Y.Z
  ```
* Open the printed URL in your browser.

Opening `index.html` directly from disk (`file://`) will not work -- the
in-browser analysis engine loads via `fetch()`, which browsers block for
local files. Any HTTP server, local or otherwise, is sufficient.

## Development

### Prerequisites

- [Node.js](https://nodejs.org/) 18+
- [Emscripten](https://emscripten.org/) (`emcc`) -- only needed to build the
  gnubg WASM engine; see below

### Build

```sh
make build
```

This regenerates the gnubg WASM engine (if `public/gnubg/gnubg.wasm` is
missing or the build script/patch changed) and then builds the static site
into `dist/`. The gnubg engine is built from the vendored source in
`third_party/gnubg-web` (see `third_party/gnubg-web/PROVENANCE.md`) via
`scripts/build-gnubg-wasm.sh`; the resulting `public/gnubg/*` artifacts are
gitignored (`gnubg.data` alone is ~8MB) and regenerated on demand rather than
committed.

### Run

```sh
make dev      # Vite dev server with hot reload
make preview  # build, then serve dist/ as a production-like static site
```

### Test

```sh
make test
```

Runs the frontend test suite (Vitest). Does not require Emscripten -- the
WASM engine itself isn't exercised by the unit tests.

## License

BGAnalyze's own code is licensed under the [MIT License](LICENSE).

It bundles a WebAssembly build of [gnubg-web](https://github.com/hwatheod/gnubg-web)
(an Emscripten port of [GNU Backgammon](https://www.gnu.org/software/gnubg/)),
which is licensed separately under the GNU General Public License v3.0.
Corresponding source for that component is vendored at
`third_party/gnubg-web`; see `public/gnubg/ATTRIBUTION.md` for details.
