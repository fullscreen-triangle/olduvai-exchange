#!/bin/sh
# The server's half of scripts/deploy.sh. It is sent over SSH and run there; do not run it on
# a development machine.
#
#   stage <rev>   unpack /tmp/olduvai-<rev>.tgz into the staging directory, build it, and run
#                 it on 127.0.0.1:8081 (engine) and 127.0.0.1:3010 (web) with its own state
#   live  <rev>   copy the staged build over the live directory and restart the two services
#   stop          stop the staging copy
#
# ⚠️ The staging copy has its own accounts (state/ in the staging directory). It never reads or
# writes the live state directory, and `stage` never touches the live services.
#
# ⚠️ The staging copy runs as two transient systemd units, so stopping one stops every process
# it started. The first live deploy went out broken because it did not: a staging web server
# had been stopped by killing the process that held its port, its worker processes lived on,
# and one of them rewrote the finished build's page list. Every page of the live site answered
# 404 for eight minutes (notes/52 §3.4). `live` now also checks the build against the stamp
# taken when it was built, and puts the previous copy back if the new one does not answer.
set -eu

MODE=$1
REV=${2:-}
STAGE=/srv/olduvai-staging
LIVE=/srv/olduvai
PREV=/srv/olduvai.prev
ENGINE_PORT=8081
WEB_PORT=3010
export PATH="$HOME/.cargo/bin:$PATH"

ENGINE_UNIT=olduvai-staging-engine
WEB_UNIT=olduvai-staging-web

listening() { ss -ltnp 2>/dev/null | grep "127.0.0.1:$1 " | sed -E 's/.*pid=([0-9]+).*/\1/' | head -1; }

stop_staging() {
  systemctl stop "$WEB_UNIT" "$ENGINE_UNIT" 2>/dev/null || true
  systemctl reset-failed "$WEB_UNIT" "$ENGINE_UNIT" 2>/dev/null || true
  for PORT in "$WEB_PORT" "$ENGINE_PORT"; do
    PID=$(listening "$PORT")
    if [ -n "$PID" ]; then
      echo "port $PORT is still held by process $PID, which this script did not start. Stop it and run again." >&2
      exit 1
    fi
  done
}

# What a finished web build is, as one line. Taken when it is built and compared before it
# goes live, so a build that changed on disk in between is refused.
build_stamp() {
  (cd "$1" && cat BUILD_ID server/pages-manifest.json build-manifest.json routes-manifest.json | sha256sum | cut -d' ' -f1)
}

code() { curl -s -o /dev/null -m 10 -w '%{http_code}' "$1" || true; }

# Wait for an address to answer 200, for up to about 30 seconds.
answers() {
  N=0
  while [ "$N" -lt 15 ]; do
    [ "$(code "$1")" = 200 ] && return 0
    N=$((N + 1))
    sleep 2
  done
  return 1
}

if [ "$MODE" = stop ]; then
  stop_staging
  echo "staging stopped"
  exit 0
fi

if [ "$MODE" = stage ]; then
  ARCHIVE=/tmp/olduvai-$REV.tgz
  [ -f "$ARCHIVE" ] || { echo "no archive for $REV on the server" >&2; exit 1; }
  stop_staging
  mkdir -p "$STAGE/web" "$STAGE/state"
  chmod 700 "$STAGE/state"

  # Everything from the last revision goes, except what is expensive to rebuild and the
  # staging copy's own accounts. A file a commit deleted must not survive on the server.
  find "$STAGE" -mindepth 1 -maxdepth 1 ! -name target ! -name web ! -name state -exec rm -rf {} +
  find "$STAGE/web" -mindepth 1 -maxdepth 1 ! -name node_modules ! -name .next ! -name .env.production.local ! -name .lock-stamp -exec rm -rf {} +
  tar xzf "$ARCHIVE" -C "$STAGE"
  rm -f "$ARCHIVE"
  echo "$REV" > "$STAGE/.deployed-rev"

  # The web app's keys are the live deployment's. They are copied, never printed.
  if [ -f "$LIVE/web/.env.production.local" ]; then
    cp "$LIVE/web/.env.production.local" "$STAGE/web/.env.production.local"
    chmod 600 "$STAGE/web/.env.production.local"
  fi

  cd "$STAGE"
  echo "== engine"
  cargo build --release -p olduvai-server 2>&1 | tail -2

  cd "$STAGE/web"
  STAMP=$(sha256sum package-lock.json | cut -d' ' -f1)
  if [ ! -d node_modules ] || [ "$(cat .lock-stamp 2>/dev/null)" != "$STAMP" ]; then
    echo "== web dependencies"
    npm ci 2>&1 | tail -2
    echo "$STAMP" > .lock-stamp
  fi
  echo "== web"
  npx next lint 2>&1 | tail -3
  rm -rf .next
  npx next build > /tmp/olduvai-stage-build.log 2>&1 || { tail -25 /tmp/olduvai-stage-build.log; exit 1; }
  grep -E "Compiled" /tmp/olduvai-stage-build.log | head -1
  build_stamp "$STAGE/web/.next" > "$STAGE/.web-build-stamp"

  systemd-run --quiet --collect --unit="$ENGINE_UNIT" --working-directory="$STAGE" \
    --setenv=OLDUVAI_SERVER_BIND="127.0.0.1:$ENGINE_PORT" \
    --setenv=OLDUVAI_STATE_DIR="$STAGE/state" \
    --setenv=OLDUVAI_PUBLIC_ORIGIN="http://127.0.0.1:$WEB_PORT" \
    --setenv=OLDUVAI_REPO_DIR="$STAGE" \
    --setenv=OLDUVAI_SEARCH_DIR="$STAGE/state/search-corpus" \
    --setenv=OLDUVAI_LITERATURE_DIR="$STAGE/state/literature" \
    --setenv=OLDUVAI_FOLLY_CMD=/usr/local/bin/folly \
    --setenv=OLDUVAI_FINANCE_CMD=/opt/dcat-ap-plus-finance/bin/dcat-ap-plus-finance \
    --setenv=OLDUVAI_FINANCE_DIR="$STAGE/crates/olduvai-server/data/finance" \
    "$STAGE/target/release/olduvai-server"
  systemd-run --quiet --collect --unit="$WEB_UNIT" --working-directory="$STAGE/web" \
    --setenv=OLDUVAI_SERVER_URL="http://127.0.0.1:$ENGINE_PORT" \
    --setenv=NODE_ENV=production \
    /usr/bin/npx next start -p "$WEB_PORT" -H 127.0.0.1

  answers "http://127.0.0.1:$ENGINE_PORT/health" || { echo "the staged engine does not answer: journalctl -u $ENGINE_UNIT" >&2; exit 1; }
  answers "http://127.0.0.1:$WEB_PORT/terms" || { echo "the staged web app does not answer: journalctl -u $WEB_UNIT" >&2; exit 1; }
  echo "staged $REV: engine $(code "http://127.0.0.1:$ENGINE_PORT/health"), web $(code "http://127.0.0.1:$WEB_PORT/terms")"
  exit 0
fi

if [ "$MODE" = live ]; then
  STAGED=$(cat "$STAGE/.deployed-rev" 2>/dev/null || true)
  [ "$STAGED" = "$REV" ] || { echo "staged is '$STAGED', HEAD is '$REV': run 'deploy.sh stage' first" >&2; exit 1; }
  [ -x "$STAGE/target/release/olduvai-server" ] && [ -f "$STAGE/web/.next/BUILD_ID" ] || { echo "the staged build is incomplete" >&2; exit 1; }
  [ "$(build_stamp "$STAGE/web/.next")" = "$(cat "$STAGE/.web-build-stamp" 2>/dev/null)" ] || {
    echo "the staged web build is not the one that was built: something wrote to it since. Run 'deploy.sh stage' again." >&2
    exit 1
  }
  answers "http://127.0.0.1:$WEB_PORT/terms" || { echo "the staged copy is not answering, so it was not tested: run 'deploy.sh stage' again" >&2; exit 1; }

  # Copy one tree over another, leaving the engine's build directory, the staging copy's
  # accounts and the web build cache where they are. ⚠️ The patterns start at the root of
  # the tree: an unanchored `target/` would also skip a directory of that name in a package.
  copy_tree() {
    rsync -a --delete --exclude '/target/' --exclude '/state/' --exclude '/web/.next/cache/' --exclude '/web/.lock-stamp' --exclude '/.web-build-stamp' "$1/" "$2/"
    mkdir -p "$2/target/release"
    [ -f "$1/target/release/olduvai-server" ] && install -m 755 "$1/target/release/olduvai-server" "$2/target/release/olduvai-server"
    return 0
  }
  healthy() {
    answers http://127.0.0.1:8080/health && answers http://127.0.0.1:3000/terms && answers http://127.0.0.1:3000/api/health
  }

  systemctl stop olduvai-web olduvai-server
  copy_tree "$LIVE" "$PREV" # the copy to go back to
  copy_tree "$STAGE" "$LIVE"
  systemctl start olduvai-server
  sleep 2
  systemctl start olduvai-web

  if ! healthy; then
    echo "live $REV does not answer: engine $(code http://127.0.0.1:8080/health), web $(code http://127.0.0.1:3000/terms). Putting the previous copy back." >&2
    journalctl -u olduvai-web --since '-1min' --no-pager | grep -iE 'error|cannot' | grep -v 'join#' | tail -3 >&2 || true
    systemctl stop olduvai-web olduvai-server
    copy_tree "$PREV" "$LIVE"
    systemctl start olduvai-server
    sleep 2
    systemctl start olduvai-web
    if healthy; then
      echo "the previous copy ($(cat "$LIVE/.deployed-rev" 2>/dev/null || echo 'unnamed')) is live again" >&2
    else
      echo "the previous copy does not answer either. The site is down: look at 'journalctl -u olduvai-web -u olduvai-server'." >&2
    fi
    exit 1
  fi

  echo "live $REV: engine $(code http://127.0.0.1:8080/health), web $(code http://127.0.0.1:3000/terms), through the proxy $(code https://exchange.groupbench.com/terms)"
  # ⚠️ Counted, never printed: the line holds a link that makes an operator.
  if [ "$(journalctl -u olduvai-server --since '-2min' --no-pager 2>/dev/null | grep -c 'join#')" -gt 0 ]; then
    echo "No operator account exists yet. The engine printed a first-run link; see notes/52 §3.5 for how to open it."
  fi
  exit 0
fi

echo "unknown mode: $MODE" >&2
exit 2
