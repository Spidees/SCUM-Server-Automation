'use strict';

/**
 * A stand-in for the manager's plugin `host`, so a plugin's backend can be tested with plain Node:
 * no manager, no game server, no SSA Bridge and no Discord. It needs Node 20 or newer and no packages.
 *
 *   const { loadPlugin } = require('./mock-host');
 *   const mock = await loadPlugin('path/to/my-plugin', { online: [{ steamId: '7656…', name: 'Ann' }] });
 *   const { replies } = await mock.say('/online', { steamId: '7656…', name: 'Ann' });
 *
 * What it promises is the published typings next to it (`ssa-plugin-sdk.d.ts`), read when a mock is
 * made, and nothing beyond them:
 *
 *  • A name the typings do not have is not on the real host either. Reading one THROWS a
 *    `MockHostError` with the code `not_in_host`, and is recorded in `mock.refusals` in case the plugin
 *    caught it. `'name' in host.x` answers false and records nothing, so feature detection stays quiet.
 *  • A documented name this mock does not act out throws `not_modelled` when called. Give it a
 *    stand-in for your test with `extend: { 'map.sector': () => 'B2' }`.
 *  • The bridge and the game answer only what your test says they answer: `host.server.command()` and
 *    every `host.bridge.*` call throw `no_answer` until you pass one (`commands`, `bridge`). A test that
 *    forgot to say what the game replies is a test that proves nothing.
 *  • `without: ['time', 'routes.player']` takes documented names away, the way an older manager
 *    lacks them, so you can test your feature detection.
 *
 * Passing here means your plugin uses the host the way the typings describe. It does not mean the
 * game does what you asked, so try the plugin on your own server too.
 *
 * MIT licence, like every example in this folder. Copy it into your own plugin's tests.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_TYPINGS = path.join(__dirname, 'ssa-plugin-sdk.d.ts');

class MockHostError extends Error {
  constructor(code, member, message) {
    super(message);
    this.name = 'MockHostError';
    this.code = code;
    this.member = member;
  }
}

// ── The typings reader ──────────────────────────────────────────────────────────────────────────

/** The source with comments removed and string contents emptied, so braces inside them do not count. */
function stripNoise(src) {
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 1;
      out += ' ';
    } else if (c === '/' && d === '/') {
      const end = src.indexOf('\n', i);
      i = end < 0 ? src.length : end - 1;
    } else if (c === '\'' || c === '"' || c === '`') {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === '\\' ? 2 : 1;
      out += c + c;
      i = j;
    } else out += c;
  }
  return out;
}

/** The index of the bracket that closes the one at `open`. */
function closing(src, open) {
  const pair = { '{': '}', '(': ')', '[': ']' };
  const want = pair[src[open]];
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === src[open]) depth++;
    else if (src[i] === want && --depth === 0) return i;
  }
  return -1;
}

/** Split a type body into its members, at `;`, `,` and line ends that sit outside every bracket. */
function splitTop(body, seps) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '{' || c === '(' || c === '[' || c === '<') depth++;
    else if (c === '}' || c === ')' || c === ']') depth--;
    else if (c === '>' && body[i - 1] !== '=') depth--;
    if (depth === 0 && seps.includes(c)) { parts.push(cur); cur = ''; continue; }
    cur += c;
  }
  parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

const MEMBER = /^(?:readonly\s+)?([A-Za-z_$][\w$]*)\s*(\?)?\s*(<[^(]*?>)?\s*([:(])/;

/**
 * Read the `Host` interface of the published typings: every name two deep, and three deep where a
 * member's member is itself an object (`db.scum.all`, `routes.public.get`).
 * Answers `{ has(name), isCallable(name), names(prefix), all() }`; `names('')` is the top level.
 */
function readTypings(file = DEFAULT_TYPINGS) {
  // The main file and every companion it names on a `/// <reference path="..." />` line; a companion adds
  // members to the main file's interfaces, so each interface's bodies are merged.
  const raw = fs.readFileSync(file, 'utf8');
  const refs = [...raw.matchAll(/^\/\/\/[ \t]*<reference[ \t]+path="([^"]+)"[ \t]*\/>/gm)].map((m) => path.resolve(path.dirname(file), m[1]));
  const src = stripNoise([raw, ...refs.map((f) => fs.readFileSync(f, 'utf8'))].join('\n\n'));
  const interfaces = new Map();
  const re = /\binterface\s+([A-Za-z_$][\w$]*)\s*(?:<[^{]*?>)?\s*(?:extends\s+[^{]+)?\{/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const open = m.index + m[0].length - 1;
    const end = closing(src, open);
    if (end > open) interfaces.set(m[1], (interfaces.has(m[1]) ? `${interfaces.get(m[1])};\n` : '') + src.slice(open + 1, end));
  }
  // An interface with a call signature (`(type: string): void`) is a function that also has members.
  const callableIface = (name) => interfaces.has(name) && splitTop(interfaces.get(name), ';,\n').some((s) => s.startsWith('('));
  if (!interfaces.has('Host')) throw new Error(`${file} has no interface Host`);
  const table = new Map();
  const walk = (body, prefix, level) => {
    for (const seg of splitTop(body, ';,\n')) {
      const m = MEMBER.exec(seg);
      if (!m) continue;
      const name = prefix ? `${prefix}.${m[1]}` : m[1];
      const method = m[4] === '(';
      const type = method ? '' : seg.slice(m[0].length).trim();
      const parts = method ? [] : splitTop(type, '&|');
      const arrow = method || parts.some((p) => /^\(+/.test(p) && p.includes('=>'));
      const callable = arrow || parts.some((p) => callableIface((/^([A-Za-z_$][\w$]*)/.exec(p) || [])[1]));
      table.set(name, { callable, optional: !!m[2] });
      if (level >= 3) continue;
      // A callable property can carry members too: `((name?: string) => any) & { migrate(…) }`.
      for (const p of parts) {
        if (p.startsWith('{')) walk(p.slice(1, closing(p, 0)), name, level + 1);
        else {
          const ref = /^([A-Za-z_$][\w$]*)/.exec(p);
          if (ref && interfaces.has(ref[1])) walk(interfaces.get(ref[1]), name, level + 1);
        }
      }
    }
  };
  walk(interfaces.get('Host'), '', 1);
  return {
    has: (name) => table.has(name),
    isCallable: (name) => !!(table.get(name) || {}).callable,
    names: (prefix) => [...table.keys()]
      .filter((k) => (prefix ? k.startsWith(`${prefix}.`) && !k.slice(prefix.length + 1).includes('.') : !k.includes('.')))
      .map((k) => (prefix ? k.slice(prefix.length + 1) : k))
      .sort(),
    all: () => [...table.keys()].sort(),
  };
}

// ── Texts in a player's language, as the manager renders them ──────────────────────────────────

const isLoc = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && typeof v.text === 'string';
const ESC = { '[': '\uE000', ']': '\uE001', '{': '\uE002', '}': '\uE003' };
const UNESC = { '\uE000': '[', '\uE001': ']', '\uE002': '{', '\uE003': '}' };

/** `{name}` placeholders (case-insensitive), `[ optional segments ]`, `\[` for a literal bracket. */
function fill(text, vars) {
  const v = vars && typeof vars === 'object' ? vars : {};
  const val = (k) => {
    let x = Object.prototype.hasOwnProperty.call(v, k) ? v[k] : undefined;
    if (x === undefined) {
      const hit = Object.keys(v).find((n) => n.toLowerCase() === String(k).toLowerCase());
      x = hit !== undefined ? v[hit] : undefined;
    }
    return x == null ? '' : String(x);
  };
  let s = String(text == null ? '' : text).replace(/\\([[\]{}])/g, (m, c) => ESC[c]);
  let dropped = false;
  s = s.replace(/\[([^[\]]*)\]/g, (m, inner) => {
    const toks = inner.match(/\{(\w+)\}/g) || [];
    if (toks.some((t) => val(t.slice(1, -1)) === '')) { dropped = true; return ''; }
    return inner;
  });
  let emptied = false;
  s = s.replace(/\{(\w+)\}/g, (m, k) => { const out = val(k); if (out === '') emptied = true; return out; });
  if (dropped || emptied) {
    s = s.replace(/[ \t]{2,}/g, ' ')
      .replace(/\s+([,.!?;:])/g, '$1')
      .replace(/^[\s,;:\u2014\u2013]+/, '')
      .replace(/[\s,;:\u2014\u2013-]+$/, '')
      .trim();
  }
  return s.replace(/[\uE000-\uE003]/g, (c) => UNESC[c]);
}

function pick(loc, lang, serverLang) {
  if (!isLoc(loc)) return typeof loc === 'string' ? loc : (loc == null ? '' : String(loc));
  const code = String(lang || '').toLowerCase();
  if (!code || code === serverLang) return loc.text;
  const v = loc.i18n && typeof loc.i18n === 'object' ? loc.i18n[code] : null;
  return typeof v === 'string' && v.trim() ? v : loc.text;
}

// ── The mock ────────────────────────────────────────────────────────────────────────────────────

const QUIET = new Set(['then', 'toJSON', 'inspect', 'constructor', 'asymmetricMatch', 'nodeType', '$$typeof']);
const PLAYER_ROUTE_REFUSAL = { error: 'login_required', reason: 'sign in on the Field Console to use this' };

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

// A service version as three numbers, or null. The manager also reads a fourth number and a
// pre-release; the mock keeps to the shape a plugin normally writes.
function versionNums(v) {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(String(v).trim());
  return m ? { n: [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)], given: [m[1], m[2], m[3]].filter((x) => x != null).length } : null;
}
const cmpNums = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return 0; };

/** Does `version` fall in `range` (`*`, `^1.2`, `~1.2`, `>=1 <2`, `1.2.3`)? */
function inRange(version, range) {
  const v = versionNums(version);
  if (!v || typeof range !== 'string') return false;
  for (const part of range.trim().split(/\s+/).filter(Boolean)) {
    if (part === '*' || part === 'x') continue;
    const m = /^(\^|~|>=|<=|>|<|=)?(.+)$/.exec(part);
    const p = versionNums(m[2]);
    if (!p) return false;
    const c = cmpNums(v.n, p.n);
    const op = m[1] || '=';
    const top = (i) => p.n.map((x, k) => (k < i ? x : k === i ? x + 1 : 0));
    const below = (i) => cmpNums(v.n, top(i)) < 0;
    let ok;
    if (op === '^') ok = c >= 0 && below(p.n[0] > 0 || p.given === 1 ? 0 : p.n[1] > 0 || p.given === 2 ? 1 : 2);
    else if (op === '~') ok = c >= 0 && below(p.given >= 2 ? 1 : 0);
    else if (op === '=') ok = p.given < 3 ? c >= 0 && below(p.given - 1) : c === 0;
    else ok = op === '>=' ? c >= 0 : op === '>' ? c > 0 : op === '<=' ? c <= 0 : c < 0;
    if (!ok) return false;
  }
  return true;
}

/**
 * Make a mock host. Every option is optional:
 *   plugin       the plugin folder (holds plugin.json); gives `info`, the shipped config and the locales
 *   config       the owner's config (default: the plugin's payload/config.json, else `{}`)
 *   configSaveFails  `config.set()` throws, as it does when the manager cannot save
 *   store        the key/value store's starting content
 *   storeVersion the version `store.migrate()` finds the store at (default 0, never migrated)
 *   online       the players online: `[{ steamId, name }]`
 *   players      profiles for `players.bySteamId()`: `{ [steamId]: profile }`
 *   serverLang   default 'en'; `playerLangs` `{ [steamId]: 'cs' }` is each player's own choice
 *   items        game names for `items.name()`: `{ Weapon_M1911: 'M1911' }`
 *   serverRunning  what `server.isRunning()` answers (default false)
 *   admins       what `server.admins()` answers: `[{ steamId, flags: [] }]` (default none), or `null` for an unreadable file
 *   serverSettings  `server.settings` values: `{ 'scum.MaxAllowedNPCs': 60 }` or `{ 'World||scum.X': 1 }`; `null` = no file yet
 *   lootFolders  the loot override folders already there: `{ MY_PLUGIN_A: { 'a.json': '{...}' } }` (kept in `mock.loot`)
 *   commands     what the game answers to `server.command()`: a function `(cmd, opts) => answer`, or
 *                `{ SpawnItem: answer }` by the command's first word, where an answer may be a function
 *   bridge       the bridge's answers `{ livePlayers: [...], command: (moduleId, what) => ... }`; `bridgeOnline` = `bridge.available()` (default true)
 *   enforceCapabilities  refuse `server.command()` for a verb plugin.json `capabilities` does not cover
 *   chatDelivers default true; false makes `chat.send/dm/broadcast` reject, as with the bridge down
 *   premium      what `premium.active()` answers (default false)
 *   services     other plugins' services for `consume()`: `{ name: api }`; `serviceVersions` `{ name: '1.2.0' }` (default 1.0.0)
 *   without      documented names to take away, as an older manager lacks them
 *   extend       stand-ins for documented names: `{ 'db.scum.available': () => true }`
 *   typings      another copy of ssa-plugin-sdk.d.ts; `verbose` prints the plugin's log lines as they happen
 */

// A feed payload's `buttons` checked as the manager does (5 a row, 5 rows, labels up to 80), flattened.
function feedButtons(pid, payload) {
  const no = (code, reason) => ({ ok: false, code, reason });
  if (!payload || typeof payload !== 'object' || payload.buttons == null) return { ok: true, buttons: [] };
  const list = payload.buttons;
  if (!Array.isArray(list)) return no('bad_buttons', 'buttons is a list');
  const nested = list.length > 0 && list.every(Array.isArray);
  if (!nested && list.some(Array.isArray)) return no('bad_buttons', 'buttons is a list of buttons or a list of rows, not both');
  if (nested && list.length > 5) return no('too_many_rows', 'at most 5 rows of buttons');
  if (nested && list.some((r) => r.length > 5)) return no('row_too_long', 'at most 5 buttons in a row');
  if (!nested && list.length > 25) return no('too_many_buttons', 'at most 25 buttons');
  const rows = nested ? list : Array.from({ length: Math.ceil(list.length / 5) }, (_, k) => list.slice(k * 5, k * 5 + 5));
  const out = [];
  const seen = new Set();
  for (let r = 0; r < rows.length; r++) {
    for (const b of rows[r]) {
      if (!b || typeof b !== 'object') return no('bad_button', 'a button is an object with an id and a label');
      if (!/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(String(b.id == null ? '' : b.id))) return no('bad_button_id', 'a button id is 1-40 letters, digits, _ or -');
      const state = b.state == null ? '' : String(b.state);
      if (!/^[A-Za-z0-9_.-]{0,40}$/.test(state)) return no('bad_state', 'a state is up to 40 letters, digits, _ . or -');
      const customId = `${pid}:${b.id}${state ? `:${state}` : ''}`;
      if (customId.length > 100) return no('custom_id_too_long', 'plugin id, button id and state come to more than 100 characters');
      if (seen.has(customId)) return no('duplicate_button', 'two buttons on one message carry the same id and state');
      seen.add(customId);
      const label = b.label == null ? '' : String(b.label).trim();
      if (label.length > 80) return no('label_too_long', 'a button label is at most 80 characters');
      if (!label && !b.emoji) return no('bad_label', 'a button needs a label or an emoji');
      const style = b.style == null ? 'primary' : String(b.style).toLowerCase();
      if (!['primary', 'secondary', 'success', 'danger'].includes(style)) return no('bad_style', 'a style is primary, secondary, success or danger');
      out.push({ customId, id: String(b.id), label, style, state: state || null, row: r, disabled: b.disabled === true });
    }
  }
  return { ok: true, buttons: out };
}

// A feed payload's `selects` checked as the manager does: a row each within the 5 shared with buttons, 25 options.
function feedSelects(pid, payload, buttons) {
  const no = (code, reason) => ({ ok: false, code, reason });
  if (!payload || typeof payload !== 'object' || payload.selects == null) return { ok: true, selects: [] };
  const list = payload.selects;
  if (!Array.isArray(list)) return no('bad_selects', 'selects is a list');
  const buttonRows = buttons.length ? Math.max(...buttons.map((b) => b.row)) + 1 : 0;
  if (buttonRows + list.length > 5) return no('too_many_rows', 'buttons and selects share at most 5 rows, a select takes one');
  const seen = new Set(buttons.map((b) => b.customId));
  const out = [];
  for (const s of list) {
    if (!s || typeof s !== 'object') return no('bad_select', 'a select is an object with an id and options');
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(String(s.id == null ? '' : s.id))) return no('bad_select_id', 'a select id is 1-40 letters, digits, _ or -');
    const state = s.state == null ? '' : String(s.state);
    if (!/^[A-Za-z0-9_.-]{0,40}$/.test(state)) return no('bad_state', 'a state is up to 40 letters, digits, _ . or -');
    const customId = `${pid}:${s.id}${state ? `:${state}` : ''}`;
    if (customId.length > 100) return no('custom_id_too_long', 'plugin id, select id and state come to more than 100 characters');
    if (seen.has(customId)) return no('duplicate_select', 'two components on one message carry the same id and state');
    seen.add(customId);
    const opts = Array.isArray(s.options) ? s.options : [];
    if (!opts.length) return no('no_options', 'a select needs 1 or more options');
    if (opts.length > 25) return no('too_many_options', 'a select holds at most 25 options');
    const values = new Set();
    for (const o of opts) {
      const value = o && o.value != null ? String(o.value) : '';
      const label = o && o.label != null ? String(o.label).trim() : '';
      if (!value || !label) return no('bad_option', 'an option needs a value and a label');
      if ([value, label, o.description == null ? '' : String(o.description)].some((t) => t.length > 100)) return no('option_too_long', 'an option value, label and description are at most 100 characters');
      if (values.has(value)) return no('duplicate_option', 'two options carry the same value');
      values.add(value);
    }
    if (s.placeholder != null && String(s.placeholder).trim().length > 150) return no('placeholder_too_long', 'a placeholder is at most 150 characters');
    const min = s.min == null ? 1 : s.min;
    const max = s.max == null ? 1 : s.max;
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < 1 || min > max || max > opts.length) return no('bad_min_max', 'min is not above max, and max is 1 up to the option count');
    out.push({ customId, id: String(s.id), state: state || null, values: [...values], min, max, disabled: s.disabled === true });
  }
  return { ok: true, selects: out };
}

// Buttons and selects of one payload, checked together; a raw `components` beside either is refused.
function feedComponents(pid, payload) {
  const b = feedButtons(pid, payload);
  if (!b.ok) return b;
  const s = feedSelects(pid, payload, b.buttons);
  if (!s.ok) return s;
  if (payload && typeof payload === 'object' && payload.components != null && (payload.buttons != null || payload.selects != null)) {
    return { ok: false, code: 'bad_payload', reason: 'buttons or selects, or a raw components list, not both' };
  }
  return { ok: true, buttons: b.buttons, selects: s.selects };
}

function createMockHost(opts = {}) {
  const typings = readTypings(opts.typings || DEFAULT_TYPINGS);
  const without = new Set(opts.without || []);
  const extend = opts.extend || {};
  for (const name of Object.keys(extend)) {
    if (!typings.has(name)) throw new MockHostError('not_in_host', name, `extend names host.${name}, which the manager does not have`);
  }
  const answers = opts.bridge || {};
  for (const name of Object.keys(answers)) {
    if (!typings.has(`bridge.${name}`)) throw new MockHostError('not_in_host', `bridge.${name}`, `bridge names host.bridge.${name}, which the manager does not have`);
  }

  const pluginDir = opts.plugin ? path.resolve(opts.plugin) : null;
  const manifest = pluginDir ? readJson(path.join(pluginDir, 'plugin.json')) : null;
  if (pluginDir && !manifest) throw new Error(`no readable plugin.json in ${pluginDir}`);
  const id = (manifest && manifest.id) || 'mock-plugin';
  const payload = pluginDir ? path.join(pluginDir, 'payload') : null;
  const shipped = payload && manifest && manifest.config ? readJson(path.join(payload, manifest.config)) : null;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ssa-mock-host-'));
  const dataDir = path.join(root, 'plugins', id, 'state');
  fs.mkdirSync(dataDir, { recursive: true });

  const st = {
    config: { ...(opts.config || shipped || {}) },
    store: new Map(Object.entries(opts.store || {})),
    credentials: new Map(Object.entries(opts.credentials || {}).filter(([, v]) => typeof v === 'string' && v !== '')),
    storeVersion: Number(opts.storeVersion) || 0,
    online: (opts.online || []).map((p) => ({ steamId: String(p.steamId), name: String(p.name || '') })),
    playerLangs: { ...(opts.playerLangs || {}) },
    listeners: [],
    commands: new Map(),
    relayHooks: [],
    routes: [],
    unloadFns: [],
    providedServices: new Map(),
  };
  const serverLang = String(opts.serverLang || 'en').toLowerCase();
  const mock = {
    host: null,
    logs: [],
    chat: [],
    commandsSent: [],
    bridgeCalls: [],
    refusals: [],
    emitted: [],
    notifications: [],
    audits: [],
    realtime: [],
    timers: [],
    beforeHooks: [],
    discord: { buttons: [], slash: [], messages: [], embeds: [], feeds: [], feedButtons: [], feedSelects: [], watched: [], ready: !!opts.discordReady },
    population: null,
    loot: {},
    errors: [],
  };
  // Loot override folders in memory, `{ FOLDER: { 'name.json': text } }`, seeded from `opts.lootFolders`.
  for (const [f, files] of Object.entries(opts.lootFolders || {})) mock.loot[f] = { ...files };
  const lootPrefix = `${String(id).toUpperCase().replace(/[^A-Z0-9]/g, '_')}_`;
  const lootDir = 'SCUM/Saved/Config/WindowsServer/Loot/Spawners/Presets/Override';
  const lootNo = (code, reason) => ({ ok: false, code, reason });
  const lootFolder = (f) => {
    if (typeof f !== 'string' || !f || f.length > 160 || !/^[A-Za-z0-9._-]+$/.test(f) || /\.$/.test(f)) return lootNo('bad_folder', 'Name a folder of letters, digits, ".", "_" or "-".');
    if (!f.startsWith(lootPrefix) || f === lootPrefix) return lootNo('not_owned', `A plugin writes only folders that start with ${lootPrefix}.`);
    return null;
  };
  const lootFiles = (files) => {
    const list = Array.isArray(files) ? files.map((x) => [x && x.name, x && x.content])
      : (files && typeof files === 'object' ? Object.entries(files) : []);
    if (!list.length || list.length > 500) return list.length ? lootNo('too_large', 'At most 500 files.') : lootNo('bad_file', 'Give at least one file.');
    const out = {}; const seen = new Set(); let total = 0;
    for (const [name, c] of list) {
      if (typeof name !== 'string' || !/^[^\\/:*?"<>|]+\.json$/i.test(name) || name.startsWith('.') || seen.has(name.toLowerCase())) return lootNo('bad_file', `"${name}" is not a file name for this folder.`);
      seen.add(name.toLowerCase());
      const text = Buffer.isBuffer(c) ? c.toString('utf8') : (c && typeof c === 'object' ? JSON.stringify(c, null, 2) : c);
      let parsed = null;
      try { parsed = typeof text === 'string' ? JSON.parse(text.replace(/^\uFEFF/, '')) : null; } catch { parsed = null; }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return lootNo('bad_json', `${name} is not a JSON object.`);
      const bytes = Buffer.byteLength(text);
      total += bytes;
      if (bytes > 4 * 1024 * 1024 || total > 32 * 1024 * 1024) return lootNo('too_large', 'A file is at most 4 MB and a folder 32 MB.');
      out[name] = text;
    }
    return { out, total };
  };
  const lootChanged = (action, folder, files) => {
    mock.audits.push({ admin: `plugin:${id}`, action: `loot.override.${action}`, target: folder, details: { files } });
    fire('server:lootOverrideChanged', { plugin: id, folder, action, files, at: Date.now() });
  };

  const refuse = (code, member, message) => {
    const e = new MockHostError(code, member, message);
    mock.refusals.push({ code, member, message });
    return e;
  };
  const notModelled = (name) => () => {
    throw refuse('not_modelled', name, `host.${name} is in the typings but this mock does not act it out; give your test a stand-in: extend: { '${name}': ... }`);
  };
  const log = (level) => (m) => {
    const message = String(m);
    mock.logs.push({ level, message });
    if (opts.verbose) console.log(`[${id}] ${level}: ${message}`);
  };

  // i18n, as the manager renders it.
  const dicts = new Map();
  const dict = (code) => {
    if (dicts.has(code)) return dicts.get(code);
    const rel = manifest && manifest.web && typeof manifest.web.i18n === 'string' ? manifest.web.i18n : null;
    const d = rel && /^[a-z]{2}(?:-[a-z]{2})?$/.test(code) ? readJson(path.join(payload, rel, `${code}.json`)) : null;
    dicts.set(code, d);
    return d;
  };
  const langOf = (steamId) => String(st.playerLangs[String(steamId)] || serverLang).toLowerCase();
  const render = (loc, lang, vars) => { const t = pick(loc, lang, serverLang); return vars ? fill(t, vars) : t; };
  const deliver = (kind, text, o, to) => {
    const lang = to ? langOf(to) : serverLang;
    const line = { kind, to: to || null, text: render(text, lang, o && o.vars), opts: o || {} };
    mock.chat.push(line);
    if (opts.chatDelivers === false) return Promise.reject(new Error('the SSA Bridge is not answering, so nothing was sent'));
    return Promise.resolve({ channel: (o && o.channel) || 'global', delivered: to ? 1 : st.online.length });
  };

  const unsubscribe = (list, entry) => () => { const i = list.indexOf(entry); if (i >= 0) list.splice(i, 1); };
  const on = (evt, fn, once) => {
    const entry = { evt: String(evt), fn, once: !!once };
    st.listeners.push(entry);
    return unsubscribe(st.listeners, entry);
  };
  const fire = (evt, payloadArg) => {
    for (const l of st.listeners.slice()) {
      if (l.evt !== evt) continue;
      if (l.once) unsubscribe(st.listeners, l)();
      try { l.fn(payloadArg); } catch (e) { mock.errors.push({ where: `event ${evt}`, error: e }); }
    }
  };
  const route = (scope, method) => (p, handler) => { st.routes.push({ scope, method, path: String(p), handler }); };
  const routeApi = (scope) => ({ get: route(scope, 'GET'), post: route(scope, 'POST'), put: route(scope, 'PUT'), delete: route(scope, 'DELETE') });
  const timer = (kind) => (ms, fn) => {
    if (typeof ms !== 'number' || typeof fn !== 'function') return () => {};
    const entry = { kind, ms, fn };
    mock.timers.push(entry);
    return unsubscribe(mock.timers, entry);
  };
  const health = () => (opts.bridgeOnline === false
    ? { available: false, licensed: false, players: 0, error: 'bridge_off' }
    : { available: true, licensed: true, players: st.online.length, version: 'mock' });
  // The settings file as the manager reads it: bare keys, their sections, passwords withheld by name.
  let settingsFile = opts.serverSettings === undefined ? {} : opts.serverSettings;
  let settingsTime = Date.now();
  const readSettings = () => {
    if (!settingsFile) return { ok: false, code: 'no_file', reason: 'ServerSettings.ini does not exist yet. Start the server once.' };
    const settings = {}; const sections = {}; const withheld = [];
    for (const [k, v] of Object.entries(settingsFile)) {
      const bare = k.split('||').pop();
      if (/password/i.test(bare)) { withheld.push(bare); continue; }
      settings[bare] = v;
      sections[bare] = k.includes('||') ? k.split('||')[0] : 'General';
    }
    return { ok: true, settings, sections, withheld, modifiedAt: settingsTime, readAt: Date.now() };
  };

  const permitted = (cmd) => {
    if (!opts.enforceCapabilities) return true;
    const caps = (manifest && Array.isArray(manifest.capabilities)) ? manifest.capabilities : null;
    if (!caps) return true;
    const verb = String(cmd).trim().split(/\s+/)[0].toLowerCase();
    return caps.some((c) => c === 'cmd' || String(c).toLowerCase() === `cmd:${verb}`);
  };
  const gameAnswer = (cmd, o) => {
    const c = opts.commands;
    const verb = String(cmd).trim().split(/\s+/)[0];
    let a;
    if (typeof c === 'function') a = c(cmd, o);
    else if (c && typeof c === 'object') {
      const key = Object.keys(c).find((k) => k.toLowerCase() === verb.toLowerCase());
      a = key === undefined ? undefined : (typeof c[key] === 'function' ? c[key](cmd, o) : c[key]);
    }
    if (a === undefined && opts.bridgeOnline === false) a = { ok: false, error: 'bridge_off' };
    if (a === undefined) throw refuse('no_answer', 'server.command', `the test did not say what the game answers to "${cmd}"; pass commands: { ${verb}: { ok: true, executor: 'mock', output: [] } }`);
    return a;
  };

  // Player and squad signals as the manager keeps them: one value per subject and family, refusals as values, never thrown.
  const signals = (rows, ok, bad) => {
    const fams = new Map();
    const no = (code, reason) => ({ ok: false, code, reason });
    const key = (sid, sig) => `${sid}|${sig}`;
    return {
      define: (d) => {
        if (!d || !/^[a-z][a-z0-9_-]{0,31}$/.test(String(d.id)) || !d.label || !['flag', 'number', 'text'].includes(d.kind)) return no('bad_definition', 'a definition is { id, label, kind }');
        if (!fams.has(d.id) && fams.size >= 20) return no('too_many_families', 'at most 20 families');
        fams.set(d.id, { ...d }); return { ok: true, id: d.id };
      },
      set: (sid, sig, payload) => {
        const f = fams.get(String(sig));
        if (!f) return no('unknown_signal', `define() "${sig}" first`);
        if (!ok.test(String(sid))) return no(bad, `"${sid}" is not a ${bad === 'bad_squad_id' ? 'squad id' : 'Steam ID'}`);
        const p = payload !== null && typeof payload === 'object' ? payload : { value: payload };
        const t = { flag: 'boolean', number: 'number', text: 'string' }[f.kind];
        if (typeof p.value !== t) return no('bad_value', `"${sig}" is a ${f.kind}`);
        if (f.enum && !f.enum.some((e) => e.value === p.value)) return no('not_in_enum', `"${p.value}" is not in the enum`);
        if (p.value === false) { rows.delete(key(sid, sig)); return { ok: true, cleared: true }; }
        rows.set(key(sid, sig), { id: f.id, ...p, severity: p.severity || f.severity || 'info', subject: String(sid), updatedAt: Date.now() });
        return { ok: true };
      },
      clear: (sid, sig) => ({ ok: true, removed: rows.delete(key(sid, sig)) ? 1 : 0 }),
      clearAll: (sig) => { let n = 0; for (const [k, v] of rows) if (v.id === sig && rows.delete(k)) n++; return { ok: true, removed: n }; },
      get: (sid) => [...rows.values()].filter((v) => v.subject === String(sid)).map(({ subject, ...v }) => v),
      defined: () => [...fams.values()].map((d) => ({ ...d })),
      limits: () => ({ families: 20, enumValues: 24, label: 48, text: 160, details: 8, writes: 600, windowMs: 10000 }),
    };
  };
  mock.signals = new Map();
  mock.squadSignals = new Map();

  // What this mock acts out, by the name the typings give it.
  const model = {
    'info.id': id,
    'info.dir': pluginDir || root,
    'info.libDir': path.join(root, 'plugins', id),
    'info.dataDir': dataDir,
    'info.version': (manifest && manifest.version) || '0.0.0',
    'info.apiVersion': (manifest && manifest.apiVersion) || 1,
    'paths.root': root,
    'paths.serverDir': path.join(root, 'server'),
    'paths.appRoot': root,

    'logger.info': log('info'), 'logger.warn': log('warn'), 'logger.error': log('error'), 'logger.debug': log('debug'),

    'events.on': (evt, fn) => on(evt, fn, false),
    'events.once': (evt, fn) => on(evt, fn, true),
    'events.emit': (evt, p) => {
      const name = String(evt).includes(':') ? String(evt) : `${id}:${evt}`;
      mock.emitted.push({ event: name, payload: p });
      fire(name, p);
    },

    'config.get': () => JSON.parse(JSON.stringify(st.config)),
    'config.text': () => JSON.stringify(st.config, null, 2),
    'config.set': (patch) => {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return JSON.parse(JSON.stringify(st.config));
      if (opts.configSaveFails || (manifest && !manifest.config)) throw new Error('the config file could not be written');
      st.config = { ...st.config, ...JSON.parse(JSON.stringify(patch)) };
      const next = JSON.parse(JSON.stringify(st.config));
      fire(`${id}:config`, next);
      return next;
    },
    'config.onChange': (fn) => on(`${id}:config`, fn, false),

    // What the owner typed into a `credential` field: never in config.json, read back only by this plugin.
    'credentials.get': (name) => (st.credentials.has(String(name)) ? st.credentials.get(String(name)) : null),
    'credentials.has': (name) => st.credentials.has(String(name)),

    'store.get': (k, dflt) => (st.store.has(String(k)) ? st.store.get(String(k)) : (dflt === undefined ? null : dflt)),
    'store.set': (k, v) => { st.store.set(String(k), v); return v; },
    'store.delete': (k) => { st.store.delete(String(k)); },
    'store.all': () => Object.fromEntries(st.store),
    'store.clear': () => { st.store.clear(); },
    // As the manager does it: the steps after the stamp run once each, in order, on a copy; a throw keeps the store as it was.
    'store.migrate': (version, steps) => {
      const to = Number(version);
      if (!Number.isInteger(to) || to < 0) throw new Error(`store.migrate: the version must be a whole number, not ${JSON.stringify(version)}`);
      const from = st.storeVersion;
      if (from > to) throw new Error(`store.migrate: the data is at version ${from}, newer than this plugin's ${to}; refusing to start on it`);
      const step = (v) => (Array.isArray(steps) ? steps[v - 1] : (steps && steps[v]));
      const ran = [];
      for (let v = from + 1; v <= to; v++) {
        if (typeof step(v) !== 'function') throw new Error(`store.migrate: no step for version ${v}`);
        ran.push(v);
      }
      let data = structuredClone(Object.fromEntries(st.store));
      for (const v of ran) {
        const r = step(v)(data);
        if (r && typeof r.then === 'function') throw new Error(`store.migrate step ${v} returned a promise; a step is synchronous`);
        if (r && typeof r === 'object' && !Array.isArray(r)) data = r;
      }
      if (ran.length) { st.store = new Map(Object.entries(data)); st.storeVersion = to; }
      return { from, to, ran };
    },

    sqlite: () => null,
    // The mock opens no database (`sqlite()` answers null), so this refuses as the manager does when it cannot open one.
    'sqlite.migrate': () => { throw new Error('sqlite.migrate: the database could not be opened'); },

    'db.scum.available': () => false,
    'db.scum.all': () => [],
    'db.scum.get': () => null,
    'db.scum.excludeDeleted': (sql) => sql,
    'db.manager.kills': () => [],
    'db.manager.trades': () => [],

    'players.bySteamId': (sid) => ((opts.players || {})[String(sid)] || null),
    'players.onJoin': (fn) => on('player:join', fn, false),
    'players.onLeave': (fn) => on('player:leave', fn, false),
    'players.signals': signals(mock.signals, /^\d{5,20}$/, 'bad_steam_id'),
    'squads.signals': signals(mock.squadSignals, /^[1-9]\d{0,11}$/, 'bad_squad_id'),
    'squads.events': Object.freeze(['squad:joined', 'squad:left', 'squad:created', 'squad:disbanded']),

    'items.name': (code) => ((opts.items || {})[code] || String(code)),
    'items.image': () => null,
    'items.imageUrl': () => null,
    'items.actorName': (n) => String(n == null ? '' : n),

    'map.world': () => opts.world || null,
    'stats.onlineCount': () => st.online.length,

    'server.isRunning': () => !!opts.serverRunning,
    'server.admins': () => (opts.admins === null ? null : (opts.admins || []).map((a) => ({ steamId: String(a.steamId), flags: (a.flags || []).slice() }))),
    // ServerSettings.ini, read-only: `opts.serverSettings`, changed by `mock.setServerSettings()`.
    'server.settings.get': (key) => {
      const r = readSettings();
      if (!r.ok) return { ok: false, code: r.code, reason: r.reason, value: null };
      if (typeof key !== 'string' || !key.trim()) return { ok: false, code: 'bad_key', reason: 'Name a setting.', value: null };
      const want = key.split('||').pop();
      const hit = [want, `scum.${want}`].find((k) => Object.prototype.hasOwnProperty.call(r.settings, k) || r.withheld.includes(k));
      if (!hit) return { ok: false, code: 'unknown_key', reason: `ServerSettings.ini has no ${want}.`, value: null, modifiedAt: r.modifiedAt, readAt: r.readAt };
      if (r.withheld.includes(hit)) return { ok: false, code: 'secret_withheld', reason: 'A password is never handed to a plugin.', value: null };
      return { ok: true, key: hit, section: r.sections[hit], value: r.settings[hit], modifiedAt: r.modifiedAt, readAt: r.readAt };
    },
    'server.settings.all': () => {
      const r = readSettings();
      if (!r.ok) return { ok: false, code: r.code, reason: r.reason, settings: {}, sections: {}, withheld: [] };
      return { ok: true, settings: { ...r.settings }, sections: { ...r.sections }, withheld: r.withheld.slice(), modifiedAt: r.modifiedAt, readAt: r.readAt };
    },
    // Loot override folders, in memory (`mock.loot`); the plugin's own prefix only, as the manager allows.
    'server.loot.dir': () => ({ ok: true, dir: lootDir, prefix: lootPrefix, serverRunning: !!opts.serverRunning }),
    'server.loot.list': () => ({ ok: true, dir: lootDir, prefix: lootPrefix,
      folders: Object.keys(mock.loot).filter((f) => f.startsWith(lootPrefix)).sort()
        .map((f) => ({ folder: f, files: Object.keys(mock.loot[f]).length, modifiedAt: Date.now() })) }),
    'server.loot.write': (folder, files) => {
      const bad = lootFolder(folder);
      if (bad) return bad;
      const r = lootFiles(files);
      if (!r.out) return r;
      const replaced = Object.prototype.hasOwnProperty.call(mock.loot, folder);
      mock.loot[folder] = r.out;
      const n = Object.keys(r.out).length;
      lootChanged('write', folder, n);
      return { ok: true, folder, files: n, bytes: r.total, replaced, serverRunning: !!opts.serverRunning, at: Date.now() };
    },
    'server.loot.remove': (folder) => {
      const bad = lootFolder(folder);
      if (bad) return bad;
      if (!Object.prototype.hasOwnProperty.call(mock.loot, folder)) return { ok: true, folder, removed: false };
      delete mock.loot[folder];
      lootChanged('remove', folder, 0);
      return { ok: true, folder, removed: true };
    },
    'server.bridge': async () => health(),
    'server.before': (kind, fn) => {
      if (!['stop', 'restart', 'update'].includes(kind) || typeof fn !== 'function') return () => {};
      const e = { kind, fn };
      mock.beforeHooks.push(e);
      return unsubscribe(mock.beforeHooks, e);
    },
    'server.beforeStop': (fn) => model['server.before']('stop', fn),
    'server.beforeRestart': (fn) => model['server.before']('restart', fn),
    'server.beforeUpdate': (fn) => model['server.before']('update', fn),
    'server.command': async (cmd, o) => {
      mock.commandsSent.push({ cmd: String(cmd), opts: o || {} });
      if (!permitted(cmd)) {
        return { ok: false, code: 'not_permitted', error: 'capability_refused', reason: `plugin.json capabilities do not cover "${String(cmd).split(/\s+/)[0]}"` };
      }
      return gameAnswer(cmd, o);
    },

    'discord.enabled': () => false,
    // Whether the bot is connected: `opts.discordReady`, then `mock.setDiscordReady()`.
    'discord.ready': () => !!mock.discord.ready,
    'discord.client': () => null,
    // The bot's identity while it is connected: `opts.discordBot`, then `mock.setDiscordBot()`; never a token.
    'discord.bot': () => {
      const b = mock.discord.bot || opts.discordBot || { id: '1', name: 'Mock Bot' };
      if (!mock.discord.ready) return { ok: false, code: 'bot_offline', reason: 'The Discord bot is not running.', bot: null };
      return { ok: true, bot: { id: String(b.id || '1'), name: String(b.name || ''), avatarUrl: b.avatarUrl || null } };
    },
    'discord.send': async () => false,
    'discord.onButton': (customId, fn) => { const e = { customId, fn }; mock.discord.buttons.push(e); return unsubscribe(mock.discord.buttons, e); },
    'discord.registerSlash': async (data, fn) => { mock.discord.slash.push({ data, fn }); return false; },
    'discord.onMessage': (fn) => { const e = { fn }; mock.discord.messages.push(e); return unsubscribe(mock.discord.messages, e); },
    'discord.onEmbed': (kind, fn) => { const e = { kind, fn }; mock.discord.embeds.push(e); return unsubscribe(mock.discord.embeds, e); },
    // The Discord server's lists: `opts.discordGuild = { id, name, channels, roles }`, or the bot is offline.
    'discord.guild.channels': async (o) => {
      const g = opts.discordGuild;
      if (!g) return { ok: false, code: 'bot_offline', reason: 'The Discord bot is not running.', guild: null, channels: [] };
      const types = o && Array.isArray(o.types) && o.types.length ? o.types.map(Number) : null;
      const rows = (g.channels || []).filter((c) => !types || types.includes(c.type)).map((c) => ({ ...c }));
      return { ok: true, guild: { id: String(g.id || '1'), name: String(g.name || '') }, channels: rows };
    },
    'discord.guild.roles': async () => {
      const g = opts.discordGuild;
      if (!g) return { ok: false, code: 'bot_offline', reason: 'The Discord bot is not running.', guild: null, roles: [] };
      return { ok: true, guild: { id: String(g.id || '1'), name: String(g.name || '') }, roles: (g.roles || []).map((r) => ({ ...r })) };
    },
    // `opts.discordGuild.emojis`, or `mock.setDiscordEmojis()`: `{ id, name, animated?, available? }`, sorted by name here.
    'discord.guild.emojis': async () => {
      const g = opts.discordGuild;
      if (!g) return { ok: false, code: 'bot_offline', reason: 'The Discord bot is not running.', guild: null, emojis: [] };
      const rows = (mock.discord.emojis || g.emojis || []).filter((e) => e && e.id && e.name)
        .map((e) => ({ id: String(e.id), name: String(e.name), animated: !!e.animated, available: e.available !== false, text: `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` }))
        .sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
      return { ok: true, guild: { id: String(g.id || '1'), name: String(g.name || '') }, emojis: rows };
    },
    // A watch on the bot's own messages: a feed post, or one in `opts.discordMessages` (`{ channelId, messageId, bot }`).
    'discord.watch.message': async (o) => {
      const x = o || {};
      const id = String(x.messageId || ''); const ch = String(x.channelId || '');
      if (!/^\d{15,25}$/.test(id) || !/^\d{15,25}$/.test(ch)) return { ok: false, code: 'bad_id', reason: 'channelId and messageId must be Discord ids.' };
      const tag = x.tag == null ? null : String(x.tag);
      if (tag !== null && !/^[A-Za-z0-9_.:-]{1,64}$/.test(tag)) return { ok: false, code: 'bad_tag', reason: 'A tag is 1-64 letters, digits or _.:-' };
      const had = mock.discord.watched.find((w) => w.messageId === id);
      if (had) { had.tag = tag; return { ok: true, channelId: had.channelId, messageId: id, tag, count: mock.discord.watched.length, already: true }; }
      if (mock.discord.watched.length >= 100) return { ok: false, code: 'too_many', reason: 'A plugin watches at most 100 messages.' };
      if (!mock.discord.ready) return { ok: false, code: 'bot_offline', reason: 'The Discord bot is not running.' };
      const feed = mock.discord.feeds.find((m) => m.id === id && !m.removed);
      const other = (opts.discordMessages || []).find((m) => String(m.messageId) === id);
      if (!feed && !other) return { ok: false, code: 'no_message', reason: 'No such message in that channel.' };
      if (other && other.bot === false) return { ok: false, code: 'not_bot', reason: 'Only messages the bot sent can be watched.' };
      mock.discord.watched.push({ channelId: ch, messageId: id, tag, since: Date.now(), state: 'watching', code: '' });
      return { ok: true, channelId: ch, messageId: id, tag, count: mock.discord.watched.length };
    },
    'discord.watch.unwatch': (x) => {
      const id = String(x && typeof x === 'object' ? x.messageId : x);
      const i = mock.discord.watched.findIndex((w) => w.messageId === id);
      if (i >= 0) mock.discord.watched.splice(i, 1);
      return { ok: true, removed: i >= 0 };
    },
    'discord.watch.list': () => ({ ok: true, watched: mock.discord.watched.map((w) => ({ ...w })), max: 100 }),
    // A feed of your own: off until `opts.feedChannels[<feed id>]` names a channel; its posts land in
    // `mock.discord.feeds` with their `buttons` and `selects` (custom ids as the manager writes them);
    // `mock.pressButton()` presses one, `mock.chooseSelect()` picks from a menu.
    'discord.feed': (spec) => {
      const fid = spec && typeof spec.id === 'string' ? spec.id : '';
      if (!/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(fid)) return { ok: false, code: 'bad_id', reason: 'a feed id is 1-40 of letters, digits, _ -, starting with a letter or digit' };
      if (!spec.label || typeof spec.label !== 'string') return { ok: false, code: 'bad_label', reason: 'a feed needs a label' };
      const channel = () => ((opts.feedChannels || {})[fid] || null);
      const off = () => (channel() ? null : { ok: false, code: 'off', reason: 'no channel is picked for this feed yet' });
      const own = (mid) => mock.discord.feeds.find((m) => m.id === String(mid) && !m.removed) || null;
      return {
        ok: true, id: fid, channel,
        send: async (payload) => {
          const b = feedComponents(id, payload);
          if (!b.ok) return b;
          if (off()) return off();
          const msg = { id: String(mock.discord.feeds.length + 1), feed: fid, channel: channel(), payload, buttons: b.buttons, selects: b.selects, removed: false };
          mock.discord.feeds.push(msg);
          return { ok: true, id: msg.id };
        },
        edit: async (messageId, payload) => {
          const b = feedComponents(id, payload);
          if (!b.ok) return b;
          if (off()) return off();
          const m = own(messageId);
          if (!m) return { ok: false, code: 'not_mine', reason: 'this plugin did not send that message' };
          m.payload = payload;
          // naming buttons or selects replaces every component, as the manager does
          if (payload && typeof payload === 'object' && ('buttons' in payload || 'selects' in payload)) { m.buttons = b.buttons; m.selects = b.selects; }
          return { ok: true, id: m.id };
        },
        remove: async (messageId) => {
          if (off()) return off();
          const m = own(messageId);
          if (!m) return { ok: false, code: 'not_mine', reason: 'this plugin did not send that message' };
          m.removed = true;
          return { ok: true, id: m.id };
        },
        // A message this plugin sent is there or not; a removed or deleted one answers exists: false.
        exists: async (messageId) => {
          const mid = String(messageId == null ? '' : messageId).trim();
          if (!/^\d{1,25}$/.test(mid)) return { ok: false, code: 'bad_message', reason: 'a message id is the id send() answered' };
          if (off()) return off();
          const m = mock.discord.feeds.find((x) => x.id === mid && x.feed === fid);
          if (!m) return { ok: false, code: 'not_mine', reason: 'this plugin did not send that message' };
          return { ok: true, id: mid, exists: !m.removed };
        },
        onButton: (buttonId, fn) => {
          if (typeof fn !== 'function' || !/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(String(buttonId))) return { ok: false, code: 'bad_button_id', reason: 'onButton takes a button id and a function' };
          const e = { buttonId: String(buttonId), fn };
          mock.discord.feedButtons.push(e);
          return unsubscribe(mock.discord.feedButtons, e);
        },
        onSelect: (selectId, fn) => {
          if (typeof fn !== 'function' || !/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(String(selectId))) return { ok: false, code: 'bad_select_id', reason: 'onSelect takes a select id and a function' };
          const e = { selectId: String(selectId), fn };
          mock.discord.feedSelects.push(e);
          return unsubscribe(mock.discord.feedSelects, e);
        },
      };
    },

    'schedule.every': timer('every'),
    'schedule.after': timer('after'),
    // A clock-time job: kept like `every`, so `runTimers()` runs it once per call. A duplicate id is refused.
    'schedule.at': (when, fn, o) => {
      const id = String(o && o.id != null ? o.id : JSON.stringify(when));
      if (typeof fn !== 'function' || when == null || mock.timers.some((t) => t.kind === 'at' && t.id === id)) return () => {};
      const entry = { kind: 'at', when, id, opts: o || {}, fn };
      mock.timers.push(entry);
      return unsubscribe(mock.timers, entry);
    },

    'chat.onCommand': (name, handler, o) => {
      const key = String(name).toLowerCase();
      st.commands.set(key, { handler, opts: o || {} });
      return () => { st.commands.delete(key); };
    },
    'chat.prefix': () => '/',
    // Drive it with `mock.relay(line)`: what the Discord relay would post, or null when a hook held it back.
    'chat.onBeforeRelay': (fn) => {
      if (typeof fn !== 'function') return { ok: false, error: 'bad_args', reason: 'onBeforeRelay(fn) takes a function.' };
      const e = { fn };
      st.relayHooks.push(e);
      return unsubscribe(st.relayHooks, e);
    },
    'chat.send': (text, o) => deliver('send', text, o, o && Array.isArray(o.targets) && o.targets.length === 1 ? o.targets[0] : null),
    'chat.dm': (steamId, text, o) => deliver('dm', text, o, String(steamId)),
    'chat.broadcast': (text, o) => deliver('broadcast', text, o, null),

    'i18n.languages': () => {
      const out = [{ code: 'en', name: 'English' }];
      const rel = manifest && manifest.web && manifest.web.i18n;
      try {
        for (const f of fs.readdirSync(path.join(payload, rel)).sort()) if (f.endsWith('.json')) out.push({ code: f.slice(0, -5), name: f.slice(0, -5) });
      } catch { /* no locales */ }
      return out;
    },
    'i18n.serverLang': () => serverLang,
    'i18n.playerLang': (sid) => langOf(sid),
    'i18n.setPlayerLang': (sid, lang) => { st.playerLangs[String(sid)] = lang || null; return { ok: true, lang: lang || serverLang }; },
    'i18n.pick': (loc, lang) => pick(loc, lang, serverLang),
    'i18n.fill': (text, vars) => fill(text, vars),
    'i18n.render': (loc, lang, vars) => render(loc, lang, vars),
    'i18n.t': (key, fallback, lang, vars) => {
      const d = dict(String(lang || serverLang).toLowerCase());
      const v = d && typeof d[key] === 'string' && d[key] !== '' ? d[key] : (fallback == null ? String(key == null ? '' : key) : String(fallback));
      return vars ? fill(v, vars) : v;
    },

    // An empty schedule is always open; a real one is the manager's clock, so give your test a stand-in.
    'time.isOpen': (schedule) => {
      if (schedule == null || (Array.isArray(schedule) && !schedule.length)) {
        return { open: true, why: 'no time window is set, so this is always available', opensInMinutes: null, closesInMinutes: null, invalid: [] };
      }
      return notModelled('time.isOpen')();
    },
    'time.describe': (schedule) => {
      if (schedule == null || (Array.isArray(schedule) && !schedule.length)) return 'Always available \u2014 no time window is set.';
      return notModelled('time.describe')();
    },

    'routes.get': route('admin', 'GET'), 'routes.post': route('admin', 'POST'),
    'routes.put': route('admin', 'PUT'), 'routes.delete': route('admin', 'DELETE'),
    'realtime.toAdmins': (event, p) => { mock.realtime.push({ event, payload: p }); },
    'premium.active': () => !!opts.premium,
    // As the manager: stamped with the plugin's id, an admin.alert tagged event 'plugin', and a manager type (other than admin.alert) refused.
    notify: (type, data) => {
      const t = String(type || '');
      const ns = t.split('.')[0];
      if (t !== 'admin.alert' && ['server', 'service', 'manager', 'admin', 'update', 'backup', 'performance', 'player', 'crash'].includes(ns)) return { ok: false, code: 'core_type' };
      const d = { ...(data || {}), plugin: id };
      if (t === 'admin.alert') d.event = 'plugin';
      mock.notifications.push({ type: t, data: d });
      return { ok: true };
    },
    // A kind of your own: its sends land in `mock.notifications` under `plugin.<id>.<kind>`.
    'notify.kind': (spec) => {
      const kid = spec && typeof spec.id === 'string' ? spec.id : '';
      if (!/^[a-z0-9][a-z0-9_.-]{0,39}$/i.test(kid)) return { ok: false, code: 'bad_id', reason: 'a kind id is 1-40 of letters, digits, _ . -, starting with a letter or digit' };
      if (!spec.title || typeof spec.title !== 'string') return { ok: false, code: 'bad_title', reason: 'a kind needs a title' };
      if (spec.defaultRoute != null && !['admin', 'players', 'both', 'off'].includes(spec.defaultRoute)) return { ok: false, code: 'bad_route', reason: 'defaultRoute is admin, players, both or off' };
      const type = `plugin.${id}.${kid}`;
      return { ok: true, type, send: (data) => { mock.notifications.push({ type, data }); return { ok: true }; } };
    },
    // Your adjustment lands in `mock.population`. There is no owner switch, as in the manager.
    'population.adjust': (spec) => {
      const s = spec && typeof spec === 'object' ? spec : {};
      const online = s.online == null ? (Array.isArray(s.players) ? s.players.length : 0) : s.online;
      if (!Number.isInteger(online) || Math.abs(online) > 1000) return { ok: false, code: 'bad_online', reason: 'online is a whole number from -1000 to 1000' };
      const ttl = s.ttlMs == null ? 600000 : Number(s.ttlMs);
      if (!(ttl >= 60000 && ttl <= 86400000)) return { ok: false, code: 'bad_ttl', reason: 'ttlMs is from 60000 to 86400000' };
      mock.population = Object.assign({}, s, { online, until: Date.now() + ttl });
      return { ok: true, until: mock.population.until };
    },
    'population.clear': () => { const had = !!mock.population; mock.population = null; return { ok: true, cleared: had }; },
    'population.current': () => (mock.population ? JSON.parse(JSON.stringify(mock.population)) : null),
    // As the manager: an entry stamped plugin:<id>, a bad action refused. The mock keeps no quota.
    audit: (action, target, details) => {
      const a = typeof action === 'string' ? action.trim() : '';
      if (!a || a.length > 80 || /[\u0000-\u001f\u007f]/.test(a)) return { ok: false, code: 'bad_action' };
      mock.audits.push({ admin: `plugin:${id}`, action: a, target: target == null ? null : String(target).slice(0, 120), details: details == null ? null : details });
      return { ok: true };
    },
    // As the manager: a bad name, api or version refused; consume() answers null outside the range.
    provide: (name, api, o) => {
      if (typeof name !== 'string' || !/^[A-Za-z0-9._:-]{1,64}$/.test(name)) return { ok: false, code: 'bad_name' };
      if (!api || (typeof api !== 'object' && typeof api !== 'function')) return { ok: false, code: 'bad_api' };
      const version = o && o.version != null ? String(o.version) : '1.0.0';
      if (!versionNums(version)) return { ok: false, code: 'bad_version' };
      st.providedServices.set(name, api);
      return { ok: true, name, version };
    },
    consume: (name, o) => {
      const api = (opts.services || {})[name];
      if (!api) return null;
      const version = (opts.serviceVersions || {})[name] || '1.0.0';
      return inRange(version, o && o.range != null ? o.range : '*') ? api : null;
    },
    withdraw: (name) => st.providedServices.delete(String(name)),
    onUnload: (fn) => { if (typeof fn === 'function') st.unloadFns.push(fn); },
  };
  for (const scope of ['public', 'player']) {
    for (const [m, fn] of Object.entries(routeApi(scope))) model[`routes.${scope}.${m}`] = fn;
  }
  model['bridge.available'] = async () => health().available;

  /** A namespace that throws on a name the typings do not have. */
  const guard = (target, prefix) => new Proxy(target, {
    get(t, k) {
      if (typeof k === 'symbol' || QUIET.has(k) || k in Object.prototype || Object.prototype.hasOwnProperty.call(t, k)
        || (typeof t === 'function' && k in Function.prototype)) return Reflect.get(t, k);
      const name = prefix ? `${prefix}.${k}` : k;
      if (without.has(name)) return undefined;
      throw refuse('not_in_host', name, `host.${name} does not exist: the manager has no such name, so a plugin that reads it breaks on every server`);
    },
  });
  /** A documented value this mock does not act out (`discord.js`): every read of it throws. */
  const opaque = (name) => new Proxy({}, {
    get(t, k) {
      if (typeof k === 'symbol' || QUIET.has(k)) return undefined;
      throw refuse('not_modelled', `${name}.${String(k)}`, `host.${name} is in the typings but this mock does not act it out; give your test a stand-in: extend: { '${name}': ... }`);
    },
  });
  const bridgeCall = (member) => (...args) => {
    mock.bridgeCalls.push({ name: member, args });
    if (Object.prototype.hasOwnProperty.call(answers, member)) {
      const a = answers[member];
      return Promise.resolve(typeof a === 'function' ? a(...args) : a);
    }
    if (model[`bridge.${member}`]) return model[`bridge.${member}`](...args);
    throw refuse('no_answer', `bridge.${member}`, `the test did not say what the bridge answers to host.bridge.${member}(); pass bridge: { ${member}: ... }`);
  };
  const build = (prefix) => {
    const ns = {};
    for (const k of typings.names(prefix)) {
      const name = prefix ? `${prefix}.${k}` : k;
      if (without.has(name)) continue;
      if (Object.prototype.hasOwnProperty.call(extend, name)) ns[k] = extend[name];
      else if (prefix === 'bridge') ns[k] = bridgeCall(k);
      else if (Object.prototype.hasOwnProperty.call(model, name)) ns[k] = model[name];
      else if (typings.isCallable(name)) ns[k] = notModelled(name);
      else if (typings.names(name).length) ns[k] = build(name);
      else ns[k] = opaque(name);
      // A callable that also has members (`host.notify.kind(...)`, `host.sqlite.migrate(...)`) gets them as
      // properties; a member taken away with `without` stays away.
      if (typeof ns[k] === 'function' && typings.names(name).length && !Object.prototype.hasOwnProperty.call(extend, name)) {
        const sub = build(name);
        const fn = ns[k];
        for (const s of Object.keys(sub)) if (!without.has(`${name}.${s}`)) fn[s] = sub[s];
        ns[k] = guard(fn, name);
      }
    }
    return guard(ns, prefix);
  };
  mock.host = build('');

  /** Load the plugin's backend and call its `register(host)`. Answers the plugin module. */
  mock.load = async () => {
    if (!pluginDir) throw new Error('createMockHost({ plugin }) names no plugin folder to load');
    const main = path.join(payload, manifest.main || 'backend/index.js');
    for (const k of Object.keys(require.cache)) if (k.startsWith(pluginDir)) delete require.cache[k];
    mock.plugin = require(main);
    await mock.plugin.register(mock.host);
    return mock.plugin;
  };
  /** Call `unregister(host)` and every `onUnload` function, then remove the mock's temporary folder. Once. */
  let unloaded = false;
  mock.unload = async () => {
    if (unloaded) return;
    unloaded = true;
    try {
      if (mock.plugin && typeof mock.plugin.unregister === 'function') await mock.plugin.unregister(mock.host);
      for (const fn of st.unloadFns.splice(0)) fn();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  };
  /**
   * Run one of the plugin's lifecycle hooks (`onInstall`, `onUpdate`, `onEnable`, `onDisable`, `onUninstall`) the way
   * the manager does: with `{ host, ...ctx }`. Answers false when the plugin has no such hook; a throw is the hook's.
   */
  mock.hook = async (name, ctx = {}) => {
    if (!mock.plugin) throw new Error('mock.hook() runs after mock.load()');
    if (typeof mock.plugin[name] !== 'function') return false;
    await mock.plugin[name]({ ...ctx, host: mock.host });
    return true;
  };
  /**
   * A player types a line in game. Answers `{ replies, error }`: what the command said back to that
   * player, and what it threw (the manager logs a throw and the player gets no answer).
   */
  mock.say = async (line, from = {}) => {
    const raw = String(line);
    if (!raw.startsWith('/')) return { replies: [], error: null, handled: false };
    const body = raw.slice(1);
    const sp = body.search(/\s/);
    const name = (sp < 0 ? body : body.slice(0, sp)).toLowerCase();
    const argString = sp < 0 ? '' : body.slice(sp + 1).trim();
    const entry = st.commands.get(name);
    if (!entry) return { replies: [], error: null, handled: false };
    const sid = String(from.steamId || '');
    const lang = sid ? langOf(sid) : serverLang;
    const replies = [];
    const ctx = {
      steamId: sid,
      name: String(from.name || ''),
      channel: from.channel || 'global',
      command: name,
      argString,
      args: argString ? argString.split(/\s+/) : [],
      lang,
      reply: (text, a, b) => {
        const isOpts = !!a && typeof a === 'object' && Object.keys(a).length > 0 && Object.keys(a).every((k) => k === 'channel' || k === 'vars');
        const o = isOpts ? a : (b || {});
        const vars = isOpts ? a.vars : ((a && typeof a === 'object') ? a : (o && o.vars));
        replies.push((text && typeof text === 'object') || vars ? render(text, lang, vars) : String(text));
        return Promise.resolve();
      },
    };
    let error = null;
    try { await entry.handler(ctx); } catch (e) { error = e; mock.errors.push({ where: `/${name}`, error: e }); }
    return { replies, error, handled: true };
  };
  /** What a command's `status` option tells the built-in /help for one player. */
  mock.commandStatus = async (name, steamId) => {
    const entry = st.commands.get(String(name).toLowerCase());
    if (!entry || typeof entry.opts.status !== 'function') return null;
    return entry.opts.status({ steamId: String(steamId || '') });
  };
  mock.commandNames = () => [...st.commands.keys()].sort();
  /** A game chat line reaches the Discord relay: the text it would post, or null when a hook held it back. */
  mock.relay = (line) => {
    let text = String((line && line.message) || '');
    for (const { fn } of st.relayHooks.slice()) {
      const view = Object.freeze({ type: 'global', steamId: '', nickname: '', timestamp: '', ...line, message: text });
      let v;
      try { v = fn(view); } catch (e) { mock.errors.push({ where: 'chat.onBeforeRelay', error: e }); continue; }
      if (v && typeof v.then === 'function') { mock.errors.push({ where: 'chat.onBeforeRelay', error: new Error('a relay hook must not return a promise') }); continue; }
      if (v === false || (v && v.drop === true)) return null;
      const next = typeof v === 'string' ? v : (v && typeof v.text === 'string' ? v.text : null);
      if (next !== null) text = next.slice(0, 500);
    }
    return text;
  };
  /** A player joins or leaves; `onJoin` and `player:join` listeners hear it. */
  mock.join = (player) => { st.online.push({ steamId: String(player.steamId), name: String(player.playerName || player.name || '') }); fire('player:join', player); };
  mock.leave = (player) => { st.online = st.online.filter((p) => p.steamId !== String(player.steamId)); fire('player:leave', player); };
  /** The manager raises an event on the plugin bus (`kill`, `server:online`, …). */
  mock.emit = (evt, p) => fire(String(evt), p);
  /** The bot connects (`true`) or drops (`false`): `discord.ready()` follows and `discord:ready` or `discord:gone` fires once per change. */
  mock.setDiscordReady = (up, reason) => {
    const next = !!up;
    if (next === !!mock.discord.ready) return false;
    mock.discord.ready = next;
    fire(next ? 'discord:ready' : 'discord:gone', { reason: reason || (next ? 'connected' : 'disconnected'), at: Date.now() });
    return true;
  };
  /** The owner adds or removes server emojis: the list `discord.guild.emojis()` answers from now on (`null` goes back to `opts`). */
  mock.setDiscordEmojis = (list) => { mock.discord.emojis = Array.isArray(list) ? list.map((e) => ({ ...e })) : null; };
  /** The bot's identity `{ id, name, avatarUrl? }` that `discord.bot()` answers while it is ready (`null` goes back to `opts`). */
  mock.setDiscordBot = (b) => { mock.discord.bot = b && typeof b === 'object' ? { ...b } : null; };
  /**
   * Somebody deletes a message in Discord. Only a message this plugin sent or watches is heard, once, as
   * `discord:messageDeleted` `{ channelId, messageId, feedId }`, with `watched: true` and its `tag` for a
   * watched one; `{ missed: true }` plays the sweep after a restart. Answers whether it fired.
   */
  mock.deleteMessage = (messageId, how) => {
    const id = String(messageId);
    const m = mock.discord.feeds.find((x) => x.id === id && !x.removed);
    const wi = mock.discord.watched.findIndex((w) => w.messageId === id);
    if (!m && wi < 0) return false;
    if (m) m.removed = true;
    const e = m ? { channelId: m.channel, messageId: m.id, feedId: m.feed } : { channelId: mock.discord.watched[wi].channelId, messageId: id };
    if (wi >= 0) {
      Object.assign(e, { tag: mock.discord.watched[wi].tag, watched: true }, how && how.missed ? { missed: true } : {});
      mock.discord.watched.splice(wi, 1);
    }
    fire('discord:messageDeleted', e);
    return true;
  };
  /**
   * The owner saves the Server settings screen: `values` (keys as in `opts.serverSettings`) are merged in, or
   * `null` takes the file away. `server:settingsChanged` `{ keys, at }` fires when a value changed; answers the keys.
   */
  mock.setServerSettings = (values) => {
    const before = readSettings();
    settingsFile = values === null ? null : { ...(settingsFile || {}), ...(values || {}) };
    settingsTime = Date.now();
    const after = readSettings();
    if (!before.ok || !after.ok) return [];
    const keys = Object.keys(after.settings).filter((k) => before.settings[k] !== after.settings[k]);
    if (keys.length) fire('server:settingsChanged', { keys, at: settingsTime });
    return keys;
  };
  /**
   * A squad change the manager saw in the save: `kind` is 'joined', 'left', 'created' or 'disbanded', and
   * `squad:<kind>` fires with `payload` plus `at`. Pass `without: ['squads.events']` to play an older manager.
   */
  mock.squadChange = (kind, payload) => {
    if (!['joined', 'left', 'created', 'disbanded'].includes(kind)) throw new Error(`squadChange: no squad event '${kind}'`);
    const e = { squadName: null, at: Date.now(), ...(payload || {}) };
    fire(`squad:${kind}`, e);
    return e;
  };
  /** Run every scheduled function once; an `after` timer is spent by it. */
  mock.runTimers = async () => {
    for (const t of mock.timers.slice()) {
      if (t.kind === 'after') unsubscribe(mock.timers, t)();
      await t.fn();
    }
  };
  /**
   * The manager is about to stop, restart or update the server (`kind` 'stop', 'restart' or 'update'):
   * run the `server.before()` work for it, all at once, the way the manager awaits it. Answers the count
   * that ran; a throw lands in `mock.errors` and does not stop the others.
   */
  mock.runBefore = async (kind, reason = null) => {
    const due = mock.beforeHooks.filter((e) => e.kind === kind);
    await Promise.all(due.map(async (e) => {
      try { await e.fn({ kind, reason }); } catch (error) { mock.errors.push({ where: `server.before(${kind})`, error }); }
    }));
    return due.length;
  };
  /**
   * Somebody pressing a feed button: `customId` (as `mock.discord.feeds[n].buttons[k].customId` holds it), or
   * `{ messageId, buttonId }`. Runs the `feed.onButton()` handler the way the manager routes it, with no memory
   * of the message needed. Answers `{ handled, interaction, result }`; `interaction.replies` holds what it answered.
   */
  mock.pressButton = async (target, { userId = '100000000000000001' } = {}) => {
    let customId = typeof target === 'string' ? target : null;
    let messageId = null;
    if (!customId && target && typeof target === 'object') {
      const m = mock.discord.feeds.find((x) => x.id === String(target.messageId) && !x.removed);
      const b = m && m.buttons.find((x) => x.id === String(target.buttonId));
      if (!b) return { handled: false, interaction: null, result: undefined };
      customId = b.customId; messageId = m.id;
    }
    const parts = String(customId).split(':');
    const replies = [];
    const answer = (kind) => async (p) => { replies.push({ kind, payload: p }); interaction.replied = true; };
    const interaction = {
      customId, user: { id: userId }, message: { id: messageId }, replied: false, replies,
      isButton: () => true, reply: answer('reply'), update: answer('update'), deferUpdate: answer('deferUpdate'), deferReply: answer('deferReply'),
    };
    if (parts[0] !== id || parts.length < 2 || parts.length > 3) return { handled: false, interaction, result: undefined };
    const due = mock.discord.feedButtons.filter((e) => e.buttonId === parts[1]);
    let result;
    for (const e of due) {
      try { result = await e.fn(interaction, { buttonId: parts[1], state: parts[2] || null, messageId }); } catch (error) { mock.errors.push({ where: `feed.onButton(${parts[1]})`, error }); }
    }
    return { handled: due.length > 0, interaction, result };
  };
  /**
   * Somebody picking from a select menu: `customId` (a feed select's, or `<plugin id>:<select id>` on a menu the
   * plugin built itself) or `{ messageId, selectId }`, and the `values` chosen. Runs the `feed.onSelect()` handlers
   * the way the manager routes them. Answers `{ handled, interaction, result }`.
   */
  mock.chooseSelect = async (target, values, { userId = '100000000000000001', messageId: mid = null } = {}) => {
    let customId = typeof target === 'string' ? target : null;
    let messageId = mid;
    if (!customId && target && typeof target === 'object') {
      const m = mock.discord.feeds.find((x) => x.id === String(target.messageId) && !x.removed);
      const s = m && (m.selects || []).find((x) => x.id === String(target.selectId));
      if (!s) return { handled: false, interaction: null, result: undefined };
      customId = s.customId; messageId = m.id;
    }
    const parts = String(customId).split(':');
    const replies = [];
    const answer = (kind) => async (p) => { replies.push({ kind, payload: p }); interaction.replied = true; };
    const interaction = {
      customId, values: (Array.isArray(values) ? values : [values]).map(String), user: { id: userId }, message: { id: messageId }, replied: false, replies,
      isButton: () => false, isStringSelectMenu: () => true, reply: answer('reply'), update: answer('update'), deferUpdate: answer('deferUpdate'), deferReply: answer('deferReply'),
    };
    if (parts[0] !== id || parts.length < 2 || parts.length > 3) return { handled: false, interaction, result: undefined };
    const due = mock.discord.feedSelects.filter((e) => e.selectId === parts[1]);
    let result;
    for (const e of due) {
      try { result = await e.fn(interaction, { selectId: parts[1], state: parts[2] || null, values: interaction.values, messageId }); } catch (error) { mock.errors.push({ where: `feed.onSelect(${parts[1]})`, error }); }
    }
    return { handled: due.length > 0, interaction, result };
  };
  /** A service this plugin provided with `host.provide()`. */
  mock.service = (name) => st.providedServices.get(String(name)) || null;
  mock.config = () => JSON.parse(JSON.stringify(st.config));
  mock.store = () => Object.fromEntries(st.store);
  // The owner pressing Replace (a string) or Clear (null) on a credential field.
  mock.setCredential = (name, value) => {
    if (typeof value === 'string' && value !== '') st.credentials.set(String(name), value);
    else st.credentials.delete(String(name));
  };
  /**
   * Call one of the plugin's HTTP routes. `scope` is 'admin' (default, `routes.*`), 'public' or
   * 'player'. Answers `{ status, body }`.
   */
  mock.request = async (method, url, { scope = 'admin', body, query, visitor = null } = {}) => {
    const want = String(url).split('?')[0];
    for (const r of st.routes) {
      if (r.scope !== scope || r.method !== String(method).toUpperCase()) continue;
      const names = [];
      const re = new RegExp(`^${r.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:(\w+)/g, (m, n) => { names.push(n); return '([^/]+)'; })}$`);
      const m = re.exec(want);
      if (!m) continue;
      if (scope === 'player' && !visitor) return { status: 401, body: { ...PLAYER_ROUTE_REFUSAL } };
      const params = {};
      names.forEach((n, i) => { params[n] = decodeURIComponent(m[i + 1]); });
      const out = { status: 200, body: undefined, headers: {} };
      const res = {
        status(n) { out.status = n; return res; },
        json(b) { out.body = b; return res; },
        send(b) { out.body = b; return res; },
        end() { return res; },
        set(k, v) { out.headers[String(k).toLowerCase()] = v; return res; },
        type(t) { out.headers['content-type'] = t; return res; },
      };
      res.header = res.set;
      const req = { method: r.method, path: want, params, query: query || {}, body: body === undefined ? {} : body, visitor };
      try { await r.handler(req, res); } catch (e) {
        mock.errors.push({ where: `${r.method} ${r.path}`, error: e });
        return { status: 500, body: { error: 'handler_threw', reason: e.message } };
      }
      return out;
    }
    return { status: 404, body: { error: 'no_route' } };
  };
  return mock;
}

/** `createMockHost({ ...opts, plugin: dir })`, then `load()`. */
async function loadPlugin(dir, opts = {}) {
  const mock = createMockHost({ ...opts, plugin: dir });
  await mock.load();
  return mock;
}

module.exports = { createMockHost, loadPlugin, readTypings, MockHostError, fill };
