#!/usr/bin/env bash
# Builds the gnubg-web WASM engine and copies the resulting artifacts into
# public/gnubg/, where Vite's public/ passthrough copies them into dist/
# unchanged.
#
# public/gnubg/ is gitignored (gnubg.data alone is ~8MB, not worth
# versioning) -- `make build` invokes this script automatically whenever
# public/gnubg/gnubg.wasm is missing or this script/patch changed, so
# routine builds regenerate it on demand. Requires Emscripten (emcc) on
# PATH; there is currently no way to build without it.
#
# Requires: Emscripten (emcc) on PATH. Tested with emscripten 6.0.2.
#
# third_party/gnubg-web is a vendored (not submoduled -- see PROVENANCE.md)
# copy of gnubg-web's C source (~2021, targeting emsdk 2.0.23), which needs
# a handful of patches to build under a modern Emscripten toolchain (a zero-
# length-array/pointer type mismatch, and several NLS/gettext-related
# link/compile errors from Emscripten's sysroot no longer providing a usable
# libintl). Those patches live in third_party/patches/gnubg-web-modern-emscripten.patch
# and are applied before building, then reverted afterward so the vendored
# tree stays clean/matching its tracked, committed state.

set -euo pipefail

# Some Homebrew installs (e.g. the `gettext` formula) leak host include paths
# via CPATH/C_INCLUDE_PATH/CPLUS_INCLUDE_PATH. Emscripten's clang honors
# these too, which shadows its own WASM sysroot headers (e.g. libintl.h)
# with real host headers and breaks the build in confusing ways. Build
# hermetically regardless of the caller's shell environment.
unset CPATH C_INCLUDE_PATH CPLUS_INCLUDE_PATH

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VENDOR_DIR="$REPO_ROOT/third_party/gnubg-web"
PATCH_FILE="$REPO_ROOT/third_party/patches/gnubg-web-modern-emscripten.patch"
OUT_DIR="$REPO_ROOT/public/gnubg"

if ! command -v emcc >/dev/null 2>&1; then
  echo "error: emcc not found on PATH. Install Emscripten (e.g. 'brew install emscripten')." >&2
  exit 1
fi

if [ ! -d "$VENDOR_DIR/gnubg" ]; then
  echo "error: $VENDOR_DIR looks empty -- did a checkout not fetch it? See third_party/gnubg-web/PROVENANCE.md." >&2
  exit 1
fi

cd "$VENDOR_DIR"

cleanup() {
  echo "Reverting patch from vendored gnubg-web working tree..."
  patch -R -p1 -s -f < "$PATCH_FILE" 2>/dev/null || git checkout -- gnubg glib
  rm -f packaged_files/gnubg_ts0.bd
  rm -rf build
}
trap cleanup EXIT

echo "Applying modern-Emscripten compatibility patch..."
# Uses the classic `patch` utility, not `git apply`: git apply resolves a
# patch's paths relative to the *repository root* when run from a
# subdirectory (prepending the cwd-to-root prefix onto the patch's own
# paths), which double-prefixes here and silently no-ops every hunk
# ("Skipped patch ..." with exit 0) now that gnubg-web is a vendored
# subdirectory rather than its own separate submodule repo root. `patch
# -p1` has no such repo-relative behavior -- it just applies against the
# current directory, which is what every path in the patch file assumes.
if ! patch -p1 -s -f --dry-run < "$PATCH_FILE"; then
  echo "error: patch does not apply cleanly to $VENDOR_DIR/{gnubg,glib} -- it may already be applied, or a prior failed build left the tree modified. Run 'git -C third_party/gnubg-web checkout -- gnubg glib' to reset from the index, then retry." >&2
  exit 1
fi
patch -p1 -s -f < "$PATCH_FILE"

echo "Adding two-sided bearoff database to packaged_files (improves bearoff accuracy)..."
cp gnubg/gnubg_ts0.bd packaged_files/gnubg_ts0.bd

echo "Building with emcc ($(emcc --version | head -1))..."
mkdir -p build
emcc gnubg/*.c gnubg/lib/*.c glib/glib-2.62.0/glib/*.c glib/glib-2.62.0/glib/libcharset/*.c \
  -O2 -o build/gnubg.js \
  --preload-file packaged_files@/ \
  -s 'EXPORTED_RUNTIME_METHODS=["ccall","cwrap","stringToUTF8","UTF8ToString","getValue","setValue","FS"]' \
  -s ALLOW_MEMORY_GROWTH=1 \
  -DGLIB_COMPILATION=1 -DWEB=1 \
  -I glib/glib-2.62.0/glib/ \
  -I glib/glib-2.62.0/ \
  -I glib/glib-2.62.0/_build/glib \
  -I gnubg/lib/ \
  -I gnubg/ \
  -I glib/glib-2.62.0/_build/ \
  -I glib/glib-2.62.0/glib/libcharset/

# Hack the getpwuid function since it's currently stubbed out and throws an exception
# https://github.com/emscripten-core/emscripten/issues/13219
sed -e 's/throw"getpwuid: TODO"/return 0/g' < build/gnubg.js > build/gnubg_fixed.js
mv build/gnubg_fixed.js build/gnubg.js

# ALLOW_MEMORY_GROWTH=1 backs the WASM heap with a "resizable" ArrayBuffer.
# UTF8ArrayToString's fast path passes a .subarray() view of it straight to
# TextDecoder.decode(), which current Chrome rejects ("must not be
# resizable"). .slice() copies into a fresh fixed-size buffer instead --
# negligible cost for the short strings (paths, command output) this
# actually decodes.
sed -e 's/heapOrArray\.subarray(idx,endPtr)/heapOrArray.slice(idx,endPtr)/' < build/gnubg.js > build/gnubg_fixed.js
mv build/gnubg_fixed.js build/gnubg.js

echo "Copying artifacts to $OUT_DIR ..."
mkdir -p "$OUT_DIR"
cp build/gnubg.js build/gnubg.wasm build/gnubg.data "$OUT_DIR/"
cp COPYING "$OUT_DIR/LICENSE"
cat > "$OUT_DIR/ATTRIBUTION.md" <<'EOF'
# gnubg WASM engine

`gnubg.js` / `gnubg.wasm` / `gnubg.data` are built from
[gnubg-web](https://github.com/hwatheod/gnubg-web) (an Emscripten port of
[GNU Backgammon](https://www.gnu.org/software/gnubg/)), vendored at
`third_party/gnubg-web` (see PROVENANCE.md there for the exact upstream
commit), with the patches in
`third_party/patches/gnubg-web-modern-emscripten.patch` applied.

GNU Backgammon and gnubg-web are licensed under the GNU General Public
License v3.0 (see LICENSE in this directory). Corresponding source is
available at `third_party/gnubg-web` and the patch file above.

Rebuild with `scripts/build-gnubg-wasm.sh` (requires Emscripten).
EOF

echo "Done. Artifacts:"
ls -la "$OUT_DIR"
