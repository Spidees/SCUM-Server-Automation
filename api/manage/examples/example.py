#!/usr/bin/env python3
"""Management API example for Python 3.8 or newer, standard library only.

    MANAGE_URL=https://your-manager.example MANAGE_KEY=mgapi_your_key python3 example.py

It reads the server status, pages through every player, writes one player note (a change that
can be undone) and asks to delete one chat message (a change that cannot be undone). The delete
stops at its dry run unless you set CONFIRM=yes.
"""
import json
import os
import urllib.error
import urllib.parse
import urllib.request
import uuid

BASE = os.environ.get("MANAGE_URL", "https://your-manager.example").rstrip("/") + "/api/manage/v1"
KEY = os.environ.get("MANAGE_KEY", "mgapi_your_key")
STEAM_ID = os.environ.get("STEAM_ID", "76561198000000000")


def call(method, path, body=None, headers=None):
    h = {"X-API-Key": KEY, "Accept": "application/json"}
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        h["Content-Type"] = "application/json"
    h.update(headers or {})
    req = urllib.request.Request(BASE + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            status, raw, head = res.status, res.read(), res.headers
    except urllib.error.HTTPError as e:
        status, raw, head = e.code, e.read(), e.headers
    try:
        payload = json.loads(raw) if raw else None
    except ValueError:
        payload = None
    return status, payload, head


def show(label, status, payload):
    err = ""
    if isinstance(payload, dict) and payload.get("error"):
        err = " %s: %s" % (payload["error"], payload.get("reason") or "")
    print("%s -> %d%s" % (label, status, err))


def main():
    # 1. A read: the server status. Scope dashboard:read.
    status, payload, _ = call("GET", "/status")
    show("GET /status", status, payload)

    # 2. Paging: every player, 200 a page. Scope players:read. page.next is None on the last page.
    after, rows = None, 0
    for _ in range(1000):
        q = "?limit=200" + ("" if after is None else "&after=" + urllib.parse.quote(str(after)))
        status, payload, _ = call("GET", "/players/roster" + q)
        if status != 200:
            show("GET /players/roster", status, payload)
            break
        rows += len(payload["data"]["rows"])
        after = payload["page"]["next"]
        if after is None:
            break
    print("players read: %d" % rows)

    # 3. A change that can be undone: a player's note. Scope players:write and an Idempotency-Key.
    #    Sending the same key, path and body again returns the first answer without running twice.
    path = "/players/%s/intel-note" % STEAM_ID
    note = {"note": "Checked by a script"}
    idem = {"Idempotency-Key": str(uuid.uuid4())}
    status, payload, _ = call("POST", path, note, idem)
    show("POST " + path, status, payload)
    status, payload, head = call("POST", path, note, idem)
    print("  sent again -> %d, Idempotent-Replayed: %s" % (status, head.get("Idempotent-Replayed")))

    # 4. A change that cannot be undone: delete one stored chat message. Scopes chat:write and destructive.
    #    The first call changes nothing and answers what would change, with a token for two minutes.
    status, payload, _ = call("GET", "/chat-history?limit=1")
    found = payload["data"]["rows"] if status == 200 else []
    if not found:
        show("GET /chat-history", status, payload)
        print("  no stored chat message to delete")
        return
    path = "/chat-history/%s" % urllib.parse.quote(str(found[0]["id"]))
    status, dry, _ = call("DELETE", path)
    show("DELETE %s (dry run)" % path, status, dry)
    if status != 200 or not dry["data"].get("dryRun"):
        return
    print("  would change: %s" % dry["data"]["wouldChange"]["summary"])
    if os.environ.get("CONFIRM") != "yes":
        print("  set CONFIRM=yes to run it")
        return
    confirm = {"X-Confirm-Token": dry["data"]["confirm"]["token"], "Idempotency-Key": str(uuid.uuid4())}
    status, payload, _ = call("DELETE", path, None, confirm)
    show("DELETE %s (confirmed)" % path, status, payload)


if __name__ == "__main__":
    main()
