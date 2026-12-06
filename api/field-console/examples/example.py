#!/usr/bin/env python3
"""Field Console API example for Python 3.8 or newer, standard library only.

    FC_URL=https://your-manager.example FC_KEY=fcapi_your_key python3 example.py

It reads the server status, pages through the players online and asks for the status again with
the ETag it got, which the server answers with 304 while nothing changed. The API is read-only.
"""
import json
import os
import urllib.error
import urllib.request

BASE = os.environ.get("FC_URL", "https://your-manager.example").rstrip("/") + "/api/v1"
KEY = os.environ.get("FC_KEY", "fcapi_your_key")


def call(path, headers=None):
    h = {"X-API-Key": KEY, "Accept": "application/json"}
    h.update(headers or {})
    req = urllib.request.Request(BASE + path, headers=h)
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
    # 1. The server status.
    status, payload, head = call("/status")
    show("GET /status", status, payload)
    if status == 200:
        print("  ", json.dumps(payload["data"]))

    # 2. Paging: the players online, 100 a page. page.next is the next offset, None on the last page.
    offset, rows = 0, 0
    for _ in range(1000):
        if offset is None:
            break
        st, page, _ = call("/players?limit=100&offset=%d" % offset)
        if st != 200:
            show("GET /players", st, page)
            break
        rows += len(page["data"]["players"])
        offset = page["page"]["next"]
    print("players online read: %d" % rows)

    # 3. A conditional read: send the ETag back and an unchanged answer is a 304 with no body.
    etag = head.get("ETag")
    if etag:
        st, again, _ = call("/status", {"If-None-Match": etag})
        show("GET /status with If-None-Match", st, again)


if __name__ == "__main__":
    main()
