#!/bin/sh
# The payment gateway's credentials on the exchange server. Run from the repository, in Git Bash.
#
#   scripts/paynow.sh status   which gateway settings the running engine has: names, never values
#   scripts/paynow.sh set      ask for the integration ID and key, put them on the server,
#                              restart the engine, and say whether payments are now switched on
#
# The exchange collects a sale's invoice through Paynow (notes/47 §3). It needs five settings.
# Three are addresses and a currency and are already in the engine's unit on the server. Two
# are the merchant's own, from the Paynow account that receives the money: the integration ID
# and the integration key. Until both are there, Finance → Sale settles an invoice and cannot
# collect it.
#
# ⚠️ The key signs every message to and from the gateway, so whoever holds it can forge a
# "paid". `set` reads the two values from the keyboard, the key without showing it, and sends
# them to the server on the connection's input: never as an argument, which a process list
# shows, and never through a file here. On the server they go to /etc/olduvai/paynow.env,
# which root alone reads and no deploy touches. Nothing in this repository holds them.
#
# ⚠️ Paynow decides between test and live mode per integration. In test mode only the
# merchant's own login can pay. Whether the gateway accepts the two values is known when the
# first payment is asked for, not here.
set -eu

HOST=${OLDUVAI_HOST:-olduvai}
MODE=${1:-}
case "$MODE" in status | set) ;; *) sed -n '2,6p' "$0"; exit 2 ;; esac

# The server's half. ⚠️ Passed as the command, so that the connection's input is free to
# carry the two values. OLDUVAI_PAYNOW_FILE names another file to try the script on; the
# engine is then left alone.
REMOTE=$(cat <<'EOS'
set -eu
umask 077
REAL=/etc/olduvai/paynow.env
FILE=${OLDUVAI_PAYNOW_FILE:-$REAL}

if [ "$MODE" = set ]; then
  IFS= read -r ID
  IFS= read -r KEY
  mkdir -p "$(dirname "$FILE")"
  TMP=$(mktemp "$(dirname "$FILE")/.paynow.XXXXXX")
  {
    # Whatever else the file holds is kept; an earlier ID or key is replaced, not added to.
    if [ -f "$FILE" ]; then grep -vE '^(PAYNOW_INTEGRATION_ID|PAYNOW_INTEGRATION_KEY)=' "$FILE" || true; fi
    printf 'PAYNOW_INTEGRATION_ID=%s\nPAYNOW_INTEGRATION_KEY=%s\n' "$ID" "$KEY"
  } > "$TMP"
  chmod 600 "$TMP"
  mv "$TMP" "$FILE"
  if [ "$FILE" != "$REAL" ]; then
    echo "written to $FILE, a trial file: the engine was not restarted"
    exit 0
  fi
  systemctl restart olduvai-server
  N=0
  until [ "$(curl -s -o /dev/null -m 5 -w '%{http_code}' http://127.0.0.1:8080/health || true)" = 200 ]; do
    N=$((N + 1))
    [ "$N" -lt 15 ] || { echo "the engine does not answer after the restart: journalctl -u olduvai-server" >&2; exit 1; }
    sleep 2
  done
fi

PID=$(systemctl show olduvai-server -p MainPID --value)
[ "$PID" != 0 ] || { echo "the engine is not running" >&2; exit 1; }
MISSING=0
for NAME in PAYNOW_INTEGRATION_ID PAYNOW_INTEGRATION_KEY PAYNOW_RESULT_URL PAYNOW_RETURN_URL PAYNOW_CURRENCY; do
  # ⚠️ Whether it is set, and nothing of what it is set to.
  if tr '\0' '\n' < "/proc/$PID/environ" | grep -q "^$NAME=."; then
    echo "  $NAME  set"
  else
    echo "  $NAME  missing"
    MISSING=$((MISSING + 1))
  fi
done
if [ "$MISSING" = 0 ]; then
  echo "The engine has every gateway setting. Payments are switched on: Finance → Sale → Collect."
else
  echo "Payments are switched off: $MISSING setting(s) missing. An invoice can be settled and not collected."
fi
EOS
)

if [ "$MODE" = status ]; then
  ssh -o BatchMode=yes "$HOST" "MODE=status; $REMOTE"
  exit 0
fi

if [ -t 0 ]; then
  printf 'Paynow integration ID: ' >&2
  IFS= read -r ID
  printf 'Paynow integration key (not shown as you type or paste): ' >&2
  stty -echo 2>/dev/null || true
  IFS= read -r KEY || true
  stty echo 2>/dev/null || true
  printf '\n' >&2
else
  IFS= read -r ID
  IFS= read -r KEY
fi
ID=$(printf '%s' "$ID" | tr -d ' \r\t')
KEY=$(printf '%s' "$KEY" | tr -d ' \r\t')

# Refused here, before anything is changed on the server. A value with a quote, a space or a
# line break in it would be read by the service manager as something else.
case "$ID" in '' | *[!0-9]*) echo "The integration ID is a number, as Paynow shows it. Nothing was changed." >&2; exit 1 ;; esac
case "$KEY" in *[!A-Za-z0-9-]*) echo "The integration key is letters, digits and hyphens, as Paynow shows it. Nothing was changed." >&2; exit 1 ;; esac
[ "${#KEY}" -ge 16 ] || { echo "The integration key is too short to be one. Nothing was changed." >&2; exit 1; }

printf '%s\n%s\n' "$ID" "$KEY" | ssh -o BatchMode=yes "$HOST" "MODE=set; OLDUVAI_PAYNOW_FILE='${OLDUVAI_PAYNOW_FILE:-}'; [ -n \"\$OLDUVAI_PAYNOW_FILE\" ] || unset OLDUVAI_PAYNOW_FILE; $REMOTE"
