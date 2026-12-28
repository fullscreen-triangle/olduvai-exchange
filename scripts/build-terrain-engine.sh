#!/bin/sh
# Build the terrain extension's command `gdt` on the exchange server and install it there.
#
#   sh scripts/build-terrain-engine.sh [path-to-terrain-checkout] [ssh-host]
#
# The exchange starts `gdt` as a program (web/src/lib/api/gdt.js): the terrain extension reads
# a file of heights and answers with a terrain record, and nothing of it is rewritten here.
# The committed tree of the terrain checkout is sent to the server (ssh host `olduvai` by
# default), built there with the compiler that repository pins, and removed again. What stays
# is /usr/local/bin/gdt.
#
# The web interface of the extension is not built into this binary: the exchange draws the
# record itself (web/src/lib/gdt/scene.js), and `gdt serve` is never started here.
#
# Afterwards, write the commit and the digest it prints into ENGINE_BUILD of
# web/src/lib/api/gdt.js.
set -eu
SRC="${1:-$HOME/Documents/physics/sighthound/geodcat-ap-plus-terrain}"
HOST="${2:-olduvai}"
COMMIT="$(git -C "$SRC" rev-parse HEAD)"
if [ -n "$(git -C "$SRC" status --porcelain -- crates Cargo.toml Cargo.lock rust-toolchain.toml)" ]; then
  echo "the terrain checkout has uncommitted changes in crates/: commit them first" >&2
  exit 1
fi
BUILD="/root/build/gdt-$$"
ssh "$HOST" "mkdir -p $BUILD"
git -C "$SRC" archive "$COMMIT" crates Cargo.toml Cargo.lock rust-toolchain.toml LICENSE | ssh "$HOST" "tar -x -C $BUILD"
ssh "$HOST" "
  set -eu
  export PATH=\"\$HOME/.cargo/bin:\$PATH\"
  cd $BUILD
  cargo build --release --locked -p gdt-cli 2>&1 | tail -2
  install -m 0755 target/release/gdt /usr/local/bin/gdt
  rustc --version
  /usr/local/bin/gdt --version
  sha256sum /usr/local/bin/gdt
"
ssh "$HOST" "rm -rf $BUILD"
echo "terrain commit: $COMMIT"
