#!/bin/sh
# Put the committed tree on the exchange server. Run from the repository, in Git Bash.
#
#   scripts/deploy.sh stage    ship HEAD, build it on the server, run it on the staging ports
#   scripts/deploy.sh live     swap the staged build into the live services
#   scripts/deploy.sh stop     stop the staging copy
#
# What is deployed is HEAD, never the working tree, so the server holds something a commit
# names. `stage` leaves a copy running on 127.0.0.1:3010 of the server; reach it with
#   ssh -N -L 3010:127.0.0.1:3010 olduvai
# and open http://127.0.0.1:3010. `live` is refused unless the staged build is HEAD.
#
# The server's address and key come from the `olduvai` entry of ~/.ssh/config
# (notes/36-server-deployment.md §2.2). Nothing here holds a secret. See notes/52 §3.
set -eu

HOST=${OLDUVAI_HOST:-olduvai}
MODE=${1:-}
case "$MODE" in stage | live | stop) ;; *) sed -n '2,13p' "$0"; exit 2 ;; esac

cd "$(git rev-parse --show-toplevel)"
REV=$(git rev-parse --short=12 HEAD)
REMOTE=scripts/deploy-remote.sh

if [ "$MODE" = stage ]; then
  if ! git diff --quiet HEAD; then
    echo "There are uncommitted changes. The server gets HEAD ($REV): commit first." >&2
    exit 1
  fi
  ARCHIVE=$(mktemp)
  trap 'rm -f "$ARCHIVE"' EXIT
  git archive --format=tar.gz -o "$ARCHIVE" HEAD
  scp -q -o BatchMode=yes "$ARCHIVE" "$HOST:/tmp/olduvai-$REV.tgz"
fi

ssh -o BatchMode=yes "$HOST" sh -s -- "$MODE" "$REV" < "$REMOTE"
