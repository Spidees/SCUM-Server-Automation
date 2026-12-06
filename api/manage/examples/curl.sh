#!/bin/sh
# Management API from the shell: curl and a POSIX shell, nothing else.
#
#   MANAGE_URL=https://your-manager.example MANAGE_KEY=mgapi_your_key sh curl.sh
#
# It reads the server status, reads two pages of players, writes one player note (a change that
# can be undone) and asks to delete one chat message (a change that cannot be undone). The delete
# stops at its dry run unless you set CONFIRM=yes.
set -eu
BASE="${MANAGE_URL:-https://your-manager.example}/api/manage/v1"
KEY="${MANAGE_KEY:-mgapi_your_key}"
STEAM_ID="${STEAM_ID:-76561198000000000}"

echo '1. A read: the server status (dashboard:read)'
curl -sS -H "X-API-Key: $KEY" -w '\n-> %{http_code}\n' "$BASE/status"

echo '2. Paging: two pages of players (players:read)'
page=$(curl -sS -H "X-API-Key: $KEY" "$BASE/players/roster?limit=200")
next=$(printf '%s' "$page" | sed -n 's/.*"next":\([0-9][0-9]*\).*/\1/p')
echo "first page read; page.next is ${next:-null}"
if [ -n "$next" ]; then
  curl -sS -o /dev/null -H "X-API-Key: $KEY" -w 'second page -> %{http_code}\n' "$BASE/players/roster?limit=200&after=$next"
fi

echo '3. A change that can be undone: a player note (players:write)'
idem="note-$(date +%s)-$$"
note='{"note":"Checked by a script"}'
curl -sS -X POST -H "X-API-Key: $KEY" -H "Idempotency-Key: $idem" -H 'Content-Type: application/json' \
  -d "$note" -w '\n-> %{http_code}\n' "$BASE/players/$STEAM_ID/intel-note"
echo 'the same call again is answered from the first one:'
curl -sS -o /dev/null -D - -X POST -H "X-API-Key: $KEY" -H "Idempotency-Key: $idem" -H 'Content-Type: application/json' \
  -d "$note" "$BASE/players/$STEAM_ID/intel-note" | grep -i '^idempotent-replayed' || true

echo '4. A change that cannot be undone: delete one chat message (chat:write + destructive)'
id=$(curl -sS -H "X-API-Key: $KEY" "$BASE/chat-history?limit=1" | sed -n 's/.*"rows":\[{"id":\([0-9][0-9]*\).*/\1/p')
if [ -z "$id" ]; then echo 'no stored chat message to delete'; exit 0; fi
dry=$(curl -sS -X DELETE -H "X-API-Key: $KEY" "$BASE/chat-history/$id")
echo "$dry"
token=$(printf '%s' "$dry" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
if [ "${CONFIRM:-}" != "yes" ]; then echo 'dry run only; set CONFIRM=yes to run it'; exit 0; fi
curl -sS -X DELETE -H "X-API-Key: $KEY" -H "X-Confirm-Token: $token" -H "Idempotency-Key: chat-$id-$(date +%s)" \
  -w '\n-> %{http_code}\n' "$BASE/chat-history/$id"
