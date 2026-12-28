#!/bin/sh
# Build the decisions tool for the browser and put the package in web/public/dcs/.
#
#   sh scripts/build-decisions-wasm.sh [path-to-decisions-checkout] [ssh-host]
#
# The build runs on the server (ssh host `olduvai` by default), which has the compiler the
# decisions repository pins. The committed tree of the decisions checkout is sent there, built
# with tools/decisions-wasm, and removed again; only the two built files come back.
# Afterwards, write the commit and the two digests it prints into web/src/lib/dcs/engine.js.
set -eu
SRC="${1:-$HOME/Documents/physics/stella-lorraine/decisions}"
HOST="${2:-olduvai}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$HERE/web/public/dcs"
COMMIT="$(git -C "$SRC" rev-parse HEAD)"
if [ -n "$(git -C "$SRC" status --porcelain -- src tool Cargo.toml Cargo.lock)" ]; then
  echo "the decisions checkout has uncommitted changes in src/ or tool/: commit them first" >&2
  exit 1
fi
BUILD="/root/build/dcs-wasm-$$"
ssh "$HOST" "mkdir -p $BUILD/decisions $BUILD/dcs-wasm"
git -C "$SRC" archive "$COMMIT" src tool Cargo.toml Cargo.lock LICENSE README.md | ssh "$HOST" "tar -x -C $BUILD/decisions"
tar -c -C "$HERE/tools/decisions-wasm" Cargo.toml src $( [ -f "$HERE/tools/decisions-wasm/Cargo.lock" ] && echo Cargo.lock ) | ssh "$HOST" "tar -x -C $BUILD/dcs-wasm"
ssh "$HOST" "
  set -eu
  export PATH=\"\$HOME/.cargo/bin:\$PATH\"
  rustup target add wasm32-unknown-unknown >/dev/null 2>&1
  command -v wasm-bindgen >/dev/null 2>&1 && wasm-bindgen --version | grep -q 0.2.130 || cargo install wasm-bindgen-cli --version 0.2.130 --locked 2>&1 | tail -1
  cd $BUILD/dcs-wasm
  cargo build --release --target wasm32-unknown-unknown 2>&1 | tail -2
  wasm-bindgen --target web --out-dir pkg --out-name dcs_wasm target/wasm32-unknown-unknown/release/dcs_wasm.wasm
  rustc --version
"
mkdir -p "$OUT"
ssh "$HOST" "tar -c -C $BUILD/dcs-wasm/pkg dcs_wasm.js dcs_wasm_bg.wasm" | tar -x -C "$OUT"
ssh "$HOST" "cat $BUILD/dcs-wasm/Cargo.lock" > "$HERE/tools/decisions-wasm/Cargo.lock"
ssh "$HOST" "rm -rf $BUILD"
echo "decisions commit: $COMMIT"
( cd "$OUT" && sha256sum dcs_wasm.js dcs_wasm_bg.wasm )
