#!/bin/sh
# Field Console API from the shell: curl and a POSIX shell, nothing else.
#
#   FC_URL=https://your-manager.example FC_KEY=fcapi_your_key sh curl.sh
#
# It reads the server status, reads the first page of players online and asks for the status again
# with the ETag it got, which the server answers with 304 while nothing changed. The API is read-only.
set -eu
BASE="${FC_URL:-https://your-manager.example}/api/v1"
KEY="${FC_KEY:-fcapi_your_key}"

echo '1. The server status'
curl -sS -H "X-API-Key: $KEY" -w '\n-> %{http_code}\n' "$BASE/status"

echo '2. The first page of players online (page.next is the next offset)'
curl -sS -H "X-API-Key: $KEY" -w '\n-> %{http_code}\n' "$BASE/players?limit=100&offset=0"

echo '3. A conditional read: an unchanged answer is a 304 with no body'
etag=$(curl -sS -o /dev/null -D - -H "X-API-Key: $KEY" "$BASE/status" | sed -n 's/^[Ee][Tt][Aa][Gg]: *\(.*\)\r*$/\1/p' | tr -d '\r')
curl -sS -o /dev/null -H "X-API-Key: $KEY" -H "If-None-Match: $etag" -w 'with If-None-Match -> %{http_code}\n' "$BASE/status"
