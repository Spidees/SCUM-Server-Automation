#!/usr/bin/env node
// Management API example for Node 18 or newer. No dependencies: the built-in fetch only.
//
//   MANAGE_URL=https://your-manager.example MANAGE_KEY=mgapi_your_key node example.js
//
// It reads the server status, pages through every player, writes one player note (a change that
// can be undone) and asks to delete one chat message (a change that cannot be undone). The delete
// stops at its dry run unless you set CONFIRM=yes.
'use strict';
const crypto = require('crypto');

const BASE = (process.env.MANAGE_URL || 'https://your-manager.example').replace(/\/+$/, '') + '/api/manage/v1';
const KEY = process.env.MANAGE_KEY || 'mgapi_your_key';
const STEAM_ID = process.env.STEAM_ID || '76561198000000000';

async function call(method, path, { body, headers = {} } = {}) {
  const h = { 'X-API-Key': KEY, Accept: 'application/json', ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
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
  // 1. A read: the server status. Scope dashboard:read.
  const status = await call('GET', '/status');
  show('GET /status', status);

  // 2. Paging: every player, 200 a page. Scope players:read. `page.next` is null on the last page.
  let after = null;
  let rows = 0;
  for (let pages = 0; pages < 1000; pages++) {
    const q = `?limit=200${after == null ? '' : `&after=${encodeURIComponent(after)}`}`;
    const r = await call('GET', `/players/roster${q}`);
    if (r.status !== 200) { show('GET /players/roster', r); break; }
    rows += r.json.data.rows.length;
    after = r.json.page.next;
    if (after == null) break;
  }
  console.log(`players read: ${rows}`);

  // 3. A change that can be undone: a player's note. Scope players:write and an Idempotency-Key.
  //    Sending the same key, path and body again returns the first answer without running twice.
  const idem = crypto.randomUUID();
  const note = { body: { note: 'Checked by a script' }, headers: { 'Idempotency-Key': idem } };
  show(`POST /players/${STEAM_ID}/intel-note`, await call('POST', `/players/${STEAM_ID}/intel-note`, note));
  const again = await call('POST', `/players/${STEAM_ID}/intel-note`, note);
  console.log(`  sent again -> ${again.status}, Idempotent-Replayed: ${again.headers.get('idempotent-replayed')}`);

  // 4. A change that cannot be undone: delete one stored chat message. Scopes chat:write and destructive.
  //    The first call changes nothing and answers what would change, with a token for two minutes.
  const chat = await call('GET', '/chat-history?limit=1');
  const msg = chat.status === 200 && chat.json.data.rows[0];
  if (!msg) { show('GET /chat-history', chat); console.log('  no stored chat message to delete'); return; }
  const path = `/chat-history/${encodeURIComponent(msg.id)}`;
  const dry = await call('DELETE', path);
  show(`DELETE ${path} (dry run)`, dry);
  if (dry.status !== 200 || !dry.json.data.dryRun) return;
  console.log(`  would change: ${dry.json.data.wouldChange.summary}`);
  if (process.env.CONFIRM !== 'yes') { console.log('  set CONFIRM=yes to run it'); return; }
  const done = await call('DELETE', path, { headers: { 'X-Confirm-Token': dry.json.data.confirm.token, 'Idempotency-Key': crypto.randomUUID() } });
  show(`DELETE ${path} (confirmed)`, done);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
