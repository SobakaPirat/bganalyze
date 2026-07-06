Vendored from https://github.com/hwatheod/gnubg-web at commit
`1dd3c63b6feb57e63e3a3c03ff2f8c140001f891` (2021-05-31), the last commit on
that repository as of this writing. Vendored directly as regular files
rather than a git submodule because jj's submodule support is incomplete
(see https://github.com/jj-vcs/jj/issues/494) -- plain files work
identically in jj and git.

Local build-time patches (needed for a modern Emscripten toolchain) live in
`third_party/patches/gnubg-web-modern-emscripten.patch` and are applied and
reverted automatically by `scripts/build-gnubg-wasm.sh`.

To pick up upstream changes, re-download the repository at the desired
commit, replace this directory's contents (keeping this file and the
patches directory), and update the commit SHA above.
