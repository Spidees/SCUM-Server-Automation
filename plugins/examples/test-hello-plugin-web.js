'use strict';

/**
 * Tests for hello-plugin's web scripts, written on the SDK mock. Copy it next to your own plugin and
 * change what the screens are expected to show. It needs Node 20 or newer and no packages.
 *
 *   node plugins/examples/test-hello-plugin-web.js [path/to/hello-plugin]
 *
 * It prints one line per check and ends with "N passed, M failed". The exit code is 0 only when
 * nothing failed.
 */

const fs = require('fs');
const path = require('path');
const { createMockSDK, reply } = require('./mock-sdk');

const DIR = path.resolve(process.argv[2] || path.join(__dirname, 'hello-plugin'));
const WEB = path.join(DIR, 'payload', 'web', 'plugin.js');
const FC = path.join(DIR, 'payload', 'fc', 'plugin.js');
const cs = JSON.parse(fs.readFileSync(path.join(DIR, 'payload', 'web', 'i18n', 'cs.json'), 'utf8'));
const PLAYERS = [{ name: 'Ann', steamId: '76561198000000001' }, { name: 'Bob', steamId: '76561198000000002' }];

let passed = 0;
let failed = 0;
function check(name, cond, got) {
  if (cond) { passed++; console.log(`  ok    ${name}`); return; }
  failed++;
  console.log(`  FAIL  ${name}`);
  if (got !== undefined) console.log(`        got: ${typeof got === 'string' ? got : JSON.stringify(got)}`);
}

// A fresh panel with the plugin loaded and booted. `opts` goes to createMockSDK.
function panel(opts) {
  const m = createMockSDK(Object.assign({
    premium: true,
    routes: { 'GET /players': { players: PLAYERS }, 'GET /config': { greeting: 'Hi' }, 'POST /config': { ok: true } },
  }, opts));
  m.load(WEB);
  m.boot('SSA');
  return m;
}
const clean = (m) => !m.errors.length && !m.thrown.length && !m.unanswered.length;

async function main() {
  console.log('hello-plugin, web');
  let m = panel();
  const R = m.registered.SSA;
  check('the script registers one tab, "hello"', R.tabs.map((t) => t.id).join() === 'hello', R.tabs.map((t) => t.id));
  check('it adds one card to the dashboard', m.runMounts('dashboard').length === 1);
  check('it offers one action on a player and one on a vehicle', m.actionsFor('player', PLAYERS[0]).length === 1
    && m.actionsFor('vehicle', { id: 7, code: 'Kinglet' }).length === 1);
  check('it provides the "hello" service', !!R.services.hello);

  const tab = m.renderTab('hello');
  await m.settle();
  check('the tab draws', !!tab && !!m.document.querySelector('.ssa-hello'));
  check('the table has a row per player', m.document.querySelectorAll('.ssa-hello table tbody tr').length === PLAYERS.length,
    m.document.querySelectorAll('.ssa-hello table tbody tr').length);
  check('it read its players and its config from its own backend', m.fetchLog.some((r) => r.url.endsWith('/api/plugin-host/hello-plugin/players'))
    && m.fetchLog.some((r) => r.url.endsWith('/api/plugin-host/hello-plugin/config')), m.fetchLog.map((r) => r.url));
  m.socketEmit('hello:tick', { online: 3 });
  const live = m.document.querySelector('.hello-live');
  check('a live tick updates the label', !!live && live.textContent === 'Online now: 3', live && live.textContent);
  m.actionsFor('player', PLAYERS[0])[0].run();
  check('Greet shows a toast naming the player', R.toasts.some((t) => t.msg.includes('Ann')), R.toasts);
  check('nothing threw, failed or went unanswered', clean(m), { errors: m.errors, thrown: m.thrown.map(String), unanswered: m.unanswered });

  m = panel({ admin: null });
  check('signed out, the tab does not open', m.renderTab('hello') === null);
  m = panel({ premium: false });
  check('without premium, the tab does not open', m.renderTab('hello') === null);

  m = panel({ locale: 'cs' });
  check('Czech: the tab label comes from i18n/cs.json', m.registered.SSA.tabs[0].label === cs['pl.hello-plugin.tab'], m.registered.SSA.tabs[0].label);

  m = panel({ routes: { 'GET /players': reply(500, { ok: false, reason: 'the database is locked' }), 'GET /config': {} } });
  m.renderTab('hello');
  await m.settle();
  check('a failed read is said on the screen, not shown as an empty list',
    m.document.querySelector('.ssa-hello').textContent.includes('The database is locked'), m.document.querySelector('.ssa-hello').textContent);

  if (fs.existsSync(FC)) {
    console.log('hello-plugin, field console');
    m = createMockSDK();
    check('the field console script loads', m.load(FC));
    m.boot('FC');
    check('it registers its tab and its card', m.registered.FC.tabs.length === 1 && m.registered.FC.mounts.length === 1,
      { tabs: m.registered.FC.tabs.length, mounts: m.registered.FC.mounts.length });
    check('nothing threw', !m.errors.length && !m.thrown.length, m.errors);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  return failed ? 1 : 0;
}

main().then((code) => { process.exitCode = code; }, (err) => { console.log(err && err.stack); process.exitCode = 1; });
