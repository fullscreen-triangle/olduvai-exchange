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
set -eu

MODE=$1
REV=${2:-}
STAGE=/srv/olduvai-staging
LIVE=/srv/olduvai
PREV=/srv/olduvai.prev
ENGINE_PORT=8081
WEB_PORT=3010
export PATH="$HOME/.cargo/bin:$PATH"

listening() { ss -ltnp 2>/dev/null | grep "127.0.0.1:$1 " | sed -E 's/.*pid=([0-9]+).*/\1/' | head -1; }
stop_port() {
  PID=$(listening "$1")
  if [ -n "$PID" ]; then
    kill "$PID"
    sleep 1
  fi
}

stop_staging() {
  stop_port "$WEB_PORT"
  stop_port "$ENGINE_PORT"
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

  cd "$STAGE"
  OLDUVAI_SERVER_BIND=127.0.0.1:$ENGINE_PORT \
    OLDUVAI_STATE_DIR=$STAGE/state \
    OLDUVAI_PUBLIC_ORIGIN=http://127.0.0.1:$WEB_PORT \
    OLDUVAI_REPO_DIR=$STAGE \
    OLDUVAI_SEARCH_DIR=$STAGE/state/search-corpus \
    OLDUVAI_LITERATURE_DIR=$STAGE/state/literature \
    OLDUVAI_FINANCE_CMD=/opt/dcat-ap-plus-finance/bin/dcat-ap-plus-finance \
    OLDUVAI_FINANCE_DIR=$STAGE/crates/olduvai-server/data/finance \
    setsid nohup ./target/release/olduvai-server > /tmp/olduvai-stage-engine.log 2>&1 < /dev/null &
  cd "$STAGE/web"
  OLDUVAI_SERVER_URL=http://127.0.0.1:$ENGINE_PORT NODE_ENV=production \
    setsid nohup npx next start -p "$WEB_PORT" -H 127.0.0.1 > /tmp/olduvai-stage-web.log 2>&1 < /dev/null &
  sleep 6
  echo "staged $REV: engine $(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$ENGINE_PORT/health"), web $(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$WEB_PORT/")"
  exit 0
fi

if [ "$MODE" = live ]; then
  STAGED=$(cat "$STAGE/.deployed-rev" 2>/dev/null || true)
  [ "$STAGED" = "$REV" ] || { echo "staged is '$STAGED', HEAD is '$REV': run 'deploy.sh stage' first" >&2; exit 1; }
  [ -x "$STAGE/target/release/olduvai-server" ] && [ -f "$STAGE/web/.next/BUILD_ID" ] || { echo "the staged build is incomplete" >&2; exit 1; }

  systemctl stop olduvai-web olduvai-server

  # The copy to go back to: the live directory as it was, without the build cache.
  rsync -a --delete --exclude 'target/' --exclude 'web/.next/cache/' "$LIVE/" "$PREV/"
  mkdir -p "$PREV/target/release"
  cp -p "$LIVE/target/release/olduvai-server" "$PREV/target/release/olduvai-server" 2>/dev/null || true

  rsync -a --delete --exclude 'target/' --exclude 'state/' --exclude 'web/.next/cache/' --exclude 'web/.lock-stamp' "$STAGE/" "$LIVE/"
  mkdir -p "$LIVE/target/release"
  install -m 755 "$STAGE/target/release/olduvai-server" "$LIVE/target/release/olduvai-server"

  systemctl start olduvai-server
  sleep 3
  systemctl start olduvai-web
  sleep 6
  echo "live $REV: engine $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/health), web $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/)"
  systemctl is-active olduvai-server olduvai-web | tr '\n' ' '
  echo
  # ⚠️ Counted, never printed: the line holds a link that makes an operator.
  if [ "$(journalctl -u olduvai-server --since '-1min' --no-pager 2>/dev/null | grep -c 'join#')" -gt 0 ]; then
    echo "No operator account exists. The engine printed a first-run link; read it with:"
    echo "  ssh olduvai \"journalctl -u olduvai-server --since '-5min' --no-pager | grep 'join#' | tail -1\""
  fi
  exit 0
fi

echo "unknown mode: $MODE" >&2
exit 2
