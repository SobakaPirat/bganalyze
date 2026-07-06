.PHONY: build run dev preview test clean deps-update

node_modules: package-lock.json
	npm install
	@touch node_modules

# Regenerated automatically whenever missing or the build script/patch
# changed -- gitignored since gnubg.data alone is ~8MB (see
# scripts/build-gnubg-wasm.sh and third_party/gnubg-web/PROVENANCE.md).
# Requires Emscripten (emcc) on PATH.
public/gnubg/gnubg.wasm: scripts/build-gnubg-wasm.sh third_party/patches/gnubg-web-modern-emscripten.patch
	./scripts/build-gnubg-wasm.sh

build: node_modules public/gnubg/gnubg.wasm
	npm run build

run dev: node_modules public/gnubg/gnubg.wasm
	npm run dev

preview: build
	npm run preview

test: node_modules
	npm test

clean:
	rm -rf node_modules dist public/gnubg

deps-update:
	npm update
