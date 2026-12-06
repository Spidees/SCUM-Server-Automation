#!/usr/bin/env node
// Field Console API example for Node 18 or newer. No dependencies: the built-in fetch only.
//
//   FC_URL=https://your-manager.example FC_KEY=fcapi_your_key node example.js
//
// It reads the server status, pages through the players online and asks for the status again with
// the ETag it got, which the server answers with 304 while nothing changed. The API is read-only.
'use strict';

const BASE = (process.env.FC_URL || 'https://your-manager.example').replace(/\/+$/, '') + '/api/v1';
const KEY = process.env.FC_KEY || 'fcapi_your_key';

async function call(path, headers = {}) {
  const res = await fetch(BASE + path, { headers: { 'X-API-Key': KEY, Accept: 'application/json', ...headers } });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return { status: res.status, json, headers: res.headers };
}

function show(label, r) {
  const err = r.json && r.json.error ? ` ${r.json.error}: ${r.json.reason || ''}` : '';
  console.log(`${label} -> ${r.status}${err}`);
}

async function main() {
  // 1. The server status.
  const status = await call('/status');
  show('GET /status', status);
  if (status.status === 200) console.log('  ', JSON.stringify(status.json.data));

  // 2. Paging: the players online, 100 a page. `page.next` is the next offset, null on the last page.
  let offset = 0;
  let rows = 0;
  for (let pages = 0; pages < 1000 && offset != null; pages++) {
    const r = await call(`/players?limit=100&offset=${offset}`);
    if (r.status !== 200) { show('GET /players', r); break; }
    rows += r.json.data.players.length;
    offset = r.json.page.next;
  }
  console.log(`players online read: ${rows}`);

  // 3. A conditional read: send the ETag back and an unchanged answer is a 304 with no body.
  const etag = status.headers.get('etag');
  if (etag) show('GET /status with If-None-Match', await call('/status', { 'If-None-Match': etag }));
}

main().catch((e) => { console.error(e.message); process.exit(1); });
