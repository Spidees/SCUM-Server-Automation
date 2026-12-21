'use strict';

// Mine Protection — punishes players who ARM a mine/trap OUTSIDE their (or their squad's) flag area.
//
// How it stays reliable:
//   • It reads placed mines/traps from the manager's OWN world scan (host.map.world().traps), which
//     parses the item XML canonically — armed state + who armed it (profile id, incl. a buried mine's
//     placer) — exactly like the live map. Re-parsing the XML by hand here was the old bug: the armed
//     flag lives on a nested element, so a first-tag-only regex missed it and "sometimes didn't punish".
//   • profile id → steamId via user_profile(id → user_id).
//   • "inside the flag" = the shared manager test (host.map.isInOwnerArea) against every base owned by
//     the placer OR any squadmate — a squad member arming inside a teammate's base is never punished.
//   • Outside → escalate: the first N offences per player are a chat warning, then the placer is
//     teleported onto their own armed mine (run THROUGH the placer via the bridge executor, so no
//     fragile name/steamid targeting) and it detonates.
//   • A placer who is offline is retried every scan AND the instant they reconnect (bridge join hook),
//     so an offence is never silently dropped.
//
// State (handled mines, per-player offence counts, recent actions) is persisted in the plugin store,
// so a restart never re-punishes a mine it already handled and keeps the escalation/history intact.
//
// ── what is SAVED here, and what the running game is asked instead ────────────────────────────────
// Everything above comes out of SCUM.db, which is the state as of the last SAVE. For a leaderboard
// that is fine. For this plugin two of those numbers decide whether a real player is teleported onto
// a live explosive, so where the game itself can answer, it is asked — and only at the moment of
// acting, never on a clock of its own:
//
//   • `armed` — the save says what the mine was at the last write. The `items` module reports what it
//     is NOW. Asked once, immediately before a teleport, and a live "not armed" cancels it.
//   • the SQUAD half of "inside their own flag" — `isInOwnerArea` resolves the placer's squadmates
//     out of `squad_member`, which is also saved. A player who joined a squad since the last save is
//     not in it yet, so their mine inside a teammate's base reads as an offence. Before punishing, the
//     placer's LIVE roster is read from the `squads` module and the SAME shared flag test is re-run
//     over it. It can only ever find a mine legal that the saved answer called illegal.
//
// The flag GEOMETRY itself stays on SCUM.db and there is no live alternative: no bridge read carries
// a base's owner. `bases()` reports id, name, position and element counts and no ownership at all,
// and `buildElements()` only knows what the bridge watched being built since it started. Ownership of
// a flag exists live nowhere, so the rectangle is the database's answer or it is nobody's.
//
// The game's own VERDICT per trap is live, though, and this plugin does not read it yet: the codex says
// ownership of a trap is conferred only by arming it inside a flag area, and `items traps` publishes
// that as `ownerProfileId`, absent exactly on a trap armed outside one (on a live server, one player's
// mines inside their own flag all named them, and their mine far from any flag named nobody and fired
// under a motionless body). Which flag confers it (own, squad's, anybody's) was not measured, which is
// why the rule here stays the plugin's own own-or-squad test.

const { performance } = require('perf_hooks');
const messages = require('./lib/messages');
const live = require('./lib/live');
const placerDir = require('./lib/placers');
const routes = require('./lib/routes');
const destroys = require('./lib/destroys');

/** Store version 1: `seen` became `handled` (+ `seeded`), `warned` became `offenses` (one each, already warned). */
function pre14Keys(d) {
  if (d.handled == null && Array.isArray(d.seen)) { d.handled = d.seen.map(String); d.seeded = true; }
  if (d.offenses == null && Array.isArray(d.warned)) { d.offenses = {}; for (const sid of d.warned) d.offenses[String(sid)] = 1; }
}

// ── the mine/trap catalog (mirrors the manager's live-map TRAP_CLASSES, keyed by the stable `type`) ──
// `type` matches host.map.world().traps[].type (the class with the _ES suffix stripped, C4 folded).
// `code` is a representative item code used only to fetch a display name + icon for the picker UI.
const TRAP_CATALOG = [
  { type: 'ImprovisedMine',     code: 'ImprovisedMine_ES',     explosive: true },
  { type: 'Mine_01',            code: 'Mine_01_ES',            explosive: true },
  { type: 'Mine_02',            code: 'Mine_02_ES',            explosive: true },
  { type: 'ImprovisedClaymore', code: 'ImprovisedClaymore_ES', explosive: true },
  { type: 'Claymore',           code: 'Claymore_ES',           explosive: true },
  { type: 'PressureCookerBomb', code: 'PressureCookerBomb_ES', explosive: true },
  { type: 'PipeBomb',           code: 'PipeBomb_ES',           explosive: true },
  { type: 'PromTrap',           code: 'PromTrap_ES',           explosive: true },
  { type: 'CartridgeTrap',      code: 'CartridgeTrap_ES',      explosive: false },
  { type: 'StakePitTrap',       code: 'StakePitTrap_ES',       explosive: false },
  { type: 'BarbedSpikeTrap',    code: 'BarbedSpikeTrap_ES',    explosive: false },
  { type: 'FlareTrap',          code: 'FlareTrap_ES',          explosive: false },
  { type: 'SilentAlarm',        code: 'SilentAlarm_ES',        explosive: false },
  { type: 'C4',                 code: 'C4_Pack_ES',            explosive: true },
];
const KNOWN_TYPES = new Set(TRAP_CATALOG.map((t) => t.type));
// Default watch list: the explosive traps that grief players in the open (C4 is a raiding tool placed
// outside flags by design, so it's NOT watched by default — the admin can add it).
const DEFAULT_TYPES = ['ImprovisedMine', 'Mine_01', 'Mine_02', 'ImprovisedClaymore', 'Claymore', 'PressureCookerBomb', 'PipeBomb', 'PromTrap'];

const DEFAULTS = {
  enabled: true,
  pollSeconds: 6,
  marginMeters: 0,                    // extra tolerance around the real flag rectangle (0 = exact flag area)
  watchedTypes: DEFAULT_TYPES.slice(),
  action: 'teleport_to_mine',         // 'teleport_to_mine' | 'warn'
  warningsBeforeAction: 1,            // chat warnings per player before the action kicks in (0 = act at once)
  requireOnline: true,               // only act while the placer is online (needed to teleport them)
  exemptSteamIds: [],
  channel: 'local',                  // in-game chat channel the warn/penalty message shows in for the offender
  message: 'Arming a mine outside your own or your squad\'s flag area is not allowed. Enjoy your own trap.',
  warnMessage: 'Warning: arm mines only inside your own or your squad\'s flag area. The next one takes you with it.',
  // The same two lines per player language (code -> text). Empty means every player reads the text
  // above, or, while that is still the shipped English, the plugin's own translation of it.
  messageI18n: {},
  warnMessageI18n: {},
  // ── the mines a fallen flag leaves behind ──
  // OFF as shipped, so every config written before this existed behaves exactly as it did.
  fallenFlagCleanup: false,
  fallenFlagDelayMinutes: 10,         // a new flag in the area before this keeps the mines
  fallenFlagGraceMinutes: 120,        // how long removal keeps trying after the delay
  fallenFlagTypes: 'all',             // 'all' | 'watched' (only the watched types above)
  fallenFlagCancelBy: 'owner',        // 'owner' (the same owner or their squad) | 'any' (any new flag)
  fallenFlagWake: true,               // ask the bridge's "Work far from players" to load an empty area
  fallenFlagAlert: true,              // an owner alert (Discord + panel) when mines are removed
  fallenFlagAnnounce: false,          // a line in game chat when mines are removed
  fallenFlagMessage: 'The mines left in a fallen flag\'s area have been removed.',
  fallenFlagMessageI18n: {},
  // ── 1.10.0 ──
  // The punishment on its own switch, so an owner can run only the clean-up. `enabled` stays the
  // master switch for the whole plugin, exactly as before.
  punishEnabled: true,
  // ── mines that sit inside NO standing flag area (whatever the reason: the flag fell before this
  // plugin ever saw it, the base was wiped, the mine was armed outside every flag) ──
  // OFF as shipped, like the fallen-flag switch: it removes things from the world.
  orphanCleanup: false,
  orphanTypes: 'watched',             // 'watched' | 'all'
  orphanGraceMinutes: 60,             // how long a mine must be outside every flag before it goes
  orphanOfflineOnly: true,            // never while its placer is online (an unknown placer is not online)
  orphanAlert: true,
  orphanAnnounce: false,
  orphanMessage: 'Mines left outside every flag area have been removed.',
  orphanMessageI18n: {},
  // How long an orphan or manual removal keeps trying (the area has to be loaded to remove a mine).
  removeTryMinutes: 120,
  // Mines sent to the game per removal step, in every kind of removal (1 = one at a time, as before 1.10.3).
  removeBatch: 5,
  // Mines the owner chose to keep: never removed by the orphan clean-up.
  keepMineIds: [],
};
// Channels a targeted DM can be delivered to for one player.
const CHANNELS = ['local', 'global', 'squad', 'admin', 'server'];

// Accept older stored configs: `classes` (class-name prefixes) → `watchedTypes`; `warnFirst` bool →
// `warningsBeforeAction`. Always returns a clean, validated config.
function normalizeConfig(raw) {
  const c = Object.assign({}, DEFAULTS, raw || {});
  const r = (raw && typeof raw === 'object') ? raw : {};
  // ⚠ WHICH LIST THE OWNER WROTE IS A QUESTION ABOUT `raw`, NEVER ABOUT `c`. The merge above has
  // already put the shipped eight under `c.watchedTypes`, so asking `c` cannot tell a config that
  // named NO types from one that named none at all — and it cost two things at once.
  //
  // The types picker ships a "Clear" button, so `[]` is an owner who chose to watch NOTHING. Handed
  // the eight back, the plugin went on teleporting players onto their own mines for every type
  // while that owner's own screen read "Watched 0": a punishment they switched off, running on a
  // live server, with the panel and the plugin giving two different answers and nothing reporting
  // it. Key presence, never truthiness — the same rule as every other list here.
  //
  // And it made the `classes` migration DEAD CODE for exactly the configs it exists for: DEFAULTS
  // always supplies an array, so `!Array.isArray(c.watchedTypes)` was false whenever `watchedTypes`
  // was absent, which is what an old `classes`-only config looks like. Upgrading silently replaced
  // the owner's chosen subset with all eight.
  if (Array.isArray(r.watchedTypes)) {
    c.watchedTypes = r.watchedTypes;
  } else if (Array.isArray(r.classes)) {
    const picked = new Set();
    for (const pref of r.classes) {
      const p = String(pref || '');
      for (const t of TRAP_CATALOG) if (t.type === p || t.type.indexOf(p) === 0 || t.code.indexOf(p) === 0) picked.add(t.type);
    }
    c.watchedTypes = picked.size ? [...picked] : DEFAULT_TYPES.slice();
  } else {
    c.watchedTypes = DEFAULT_TYPES.slice();
  }
  if (raw && raw.warnFirst != null && raw.warningsBeforeAction == null) c.warningsBeforeAction = raw.warnFirst ? 1 : 0;
  // A list that NAMED types and lost all of them to the filter is a config this build cannot read —
  // a type renamed under an owner — which is not the same as an empty one and is the only case the
  // old fallback was really for. An empty list stays empty.
  const named = c.watchedTypes.length;
  c.watchedTypes = c.watchedTypes.map(String).filter((t) => KNOWN_TYPES.has(t));
  if (named && !c.watchedTypes.length) c.watchedTypes = DEFAULT_TYPES.slice();
  // `Number(x) || 6` turns a deliberate 0 into 6, because 0 is falsy — so an owner asking for the
  // fastest scan silently got the slowest default instead of the 2s floor this line already means
  // to give them. Validate explicitly, the same way the joinDelaySeconds bug elsewhere was fixed.
  c.pollSeconds = Math.max(2, Math.min(120, Number.isFinite(Number(c.pollSeconds)) ? Number(c.pollSeconds) : 6));
  c.marginMeters = Math.max(0, Number(c.marginMeters) || 0);
  // An unreadable value falls back to the DEFAULT, never to 0: `parseInt('x') || 0` read garbage as
  // "act at once", which is the harshest setting there is.
  const warnN = parseInt(c.warningsBeforeAction, 10);
  c.warningsBeforeAction = Math.max(0, Math.min(10, Number.isFinite(warnN) ? warnN : DEFAULTS.warningsBeforeAction));
  c.action = c.action === 'warn' ? 'warn' : 'teleport_to_mine';
  c.enabled = c.enabled !== false;
  c.requireOnline = c.requireOnline !== false;
  c.exemptSteamIds = (Array.isArray(c.exemptSteamIds) ? c.exemptSteamIds : []).map((s) => String(s).trim()).filter(Boolean);
  c.channel = CHANNELS.indexOf(c.channel) >= 0 ? c.channel : 'local';
  c.message = String(c.message || DEFAULTS.message);
  c.warnMessage = String(c.warnMessage || DEFAULTS.warnMessage);
  c.messageI18n = cleanI18n(r.messageI18n);
  c.warnMessageI18n = cleanI18n(r.warnMessageI18n);
  // Fallen flags. Only an explicit `true` switches removal on: it is irreversible, and a config that
  // never named the key is an owner who never chose it. Numbers are validated, never `|| default`,
  // and an unreadable one falls back to the DEFAULT rather than to a bound.
  c.fallenFlagCleanup = r.fallenFlagCleanup === true;
  c.fallenFlagDelayMinutes = boundedNumber(r.fallenFlagDelayMinutes, 1, 1440, DEFAULTS.fallenFlagDelayMinutes);
  c.fallenFlagGraceMinutes = boundedNumber(r.fallenFlagGraceMinutes, 5, 10080, DEFAULTS.fallenFlagGraceMinutes);
  c.fallenFlagTypes = c.fallenFlagTypes === 'watched' ? 'watched' : 'all';
  c.fallenFlagCancelBy = c.fallenFlagCancelBy === 'any' ? 'any' : 'owner';
  c.fallenFlagWake = c.fallenFlagWake !== false;
  c.fallenFlagAlert = c.fallenFlagAlert !== false;
  c.fallenFlagAnnounce = c.fallenFlagAnnounce === true;
  c.fallenFlagMessage = String(c.fallenFlagMessage || DEFAULTS.fallenFlagMessage);
  c.fallenFlagMessageI18n = cleanI18n(r.fallenFlagMessageI18n);
  c.punishEnabled = c.punishEnabled !== false;
  // Orphans. The same rule as the fallen flags: only an explicit `true` removes anything.
  c.orphanCleanup = r.orphanCleanup === true;
  c.orphanTypes = c.orphanTypes === 'all' ? 'all' : 'watched';
  c.orphanGraceMinutes = boundedNumber(r.orphanGraceMinutes, 1, 10080, DEFAULTS.orphanGraceMinutes);
  c.orphanOfflineOnly = c.orphanOfflineOnly !== false;
  c.orphanAlert = c.orphanAlert !== false;
  c.orphanAnnounce = c.orphanAnnounce === true;
  c.orphanMessage = String(c.orphanMessage || DEFAULTS.orphanMessage);
  c.orphanMessageI18n = cleanI18n(r.orphanMessageI18n);
  c.removeTryMinutes = boundedNumber(r.removeTryMinutes, 5, 10080, DEFAULTS.removeTryMinutes);
  c.removeBatch = Math.floor(boundedNumber(r.removeBatch, 1, 20, DEFAULTS.removeBatch));
  c.keepMineIds = [...new Set((Array.isArray(r.keepMineIds) ? r.keepMineIds : [])
    .map((s) => String(s).trim()).filter((s) => /^[\w-]{1,40}$/.test(s)))].slice(0, 5000);
  return c;
}

/** A number inside [min, max], or `dflt` when the value is not a number at all. */
function boundedNumber(v, min, max, dflt) {
  const n = (v === null || v === undefined || v === '') ? NaN : Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : dflt;
}

/** A per-language map as it is stored: a language code to a text that is not blank. */
function cleanI18n(m) {
  const out = {};
  if (!m || typeof m !== 'object' || Array.isArray(m)) return out;
  for (const k of Object.keys(m)) {
    const code = String(k).toLowerCase();
    if (/^[a-z]{2}(?:-[a-z]{2})?$/.test(code) && typeof m[k] === 'string' && m[k].trim()) out[code] = m[k];
  }
  return out;
}

/**
 * A caller's body laid over what is already STORED, one level deep.
 *
 * ⚠ **A SETTING NOBODY SENT IS NOT A SETTING TO RESET.** `normalizeConfig` builds from DEFAULTS,
 * which is what makes reading an older version's config safe — and it means a body naming ONE key
 * replaces every other setting with the shipped default. An owner's exemption list, their watched
 * types, their warning text and their scan interval, gone on a partial save that answers `ok`. The
 * panel POSTs the whole object so nothing has done it yet; a script or a future screen would.
 *
 * By KEY PRESENCE, never truthiness: `"exemptSteamIds": []` is an owner who cleared the list and
 * must stay cleared; an absent key has never been sent. An ARRAY replaces rather than merging.
 */
function overlayConfig(stored, body) {
  const out = Object.assign({}, (stored && typeof stored === 'object') ? stored : {});
  if (!body || typeof body !== 'object') return out;
  for (const k of Object.keys(body)) {
    const b = body[k]; const cur = out[k];
    // A per-language map is sent WHOLE and replaces what is stored: merged, a language the owner
    // cleared would come back from the stored copy.
    if (/I18n$/.test(k)) out[k] = b;
    else if (b && typeof b === 'object' && !Array.isArray(b)
        && cur && typeof cur === 'object' && !Array.isArray(cur)) out[k] = Object.assign({}, cur, b);
    else out[k] = b;
  }
  return out;
}

module.exports = {
  async register(host) {
    // ── what the offender reads, in their own language (lib/messages.js) ──────────────────────
    const { playerText, textDefaults } = messages.make(host, { DEFAULTS, cleanI18n });
    // The removal alert is a notification kind of this plugin's own (with a timeline row) where the manager has kinds.
    let minesKind = null;
    try {
      if (typeof host.notify.kind === 'function' && host.timeline && typeof host.timeline.add === 'function') {
        const k = host.notify.kind({ id: 'mines-removed', title: 'Mines removed', describe: 'Mines removed outside every flag or left at a fallen flag.' });
        if (k && k.ok) minesKind = k;
      }
    } catch (e) { /* an older manager: admin.alert */ }

    // The config is held in memory. The heartbeat below runs every second, and reading it from the
    // store there parsed the plugin's whole store file once a second, enabled or not. It is re-read
    // after every save and once a minute, so a store that could not be read at boot (and answered
    // the defaults) still recovers on its own, exactly as the per-second read did.
    //
    // ⚠ A config this plugin has read before and now cannot is NOT "no config". The host answers
    // nothing for a store file that exists and could not be read (an antivirus hold, a half-written
    // file), and read as the defaults that switched both clean-ups off for a minute: the fallen-flag
    // timers were dropped and their flags learned again, so a flag that fell in that minute was
    // never seen to fall. The last config read stays in force until the store answers again.
    const CONFIG_REREAD_MS = 60000;
    let configStored = host.store.get('config', undefined);
    let configNow = normalizeConfig(configStored || {});
    let configReadAt = Date.now();
    let configLostSaid = false;
    const reloadConfig = () => {
      const raw = host.store.get('config', undefined);
      configReadAt = Date.now();
      if (raw === undefined && configStored !== undefined) {
        if (!configLostSaid) { configLostSaid = true; host.logger.warn('the stored settings could not be read; the ones read before stay in force'); }
        return configNow;
      }
      configLostSaid = false;
      configStored = raw;
      configNow = normalizeConfig(raw || {});
      return configNow;
    };
    const cfg = () => (Date.now() - configReadAt >= CONFIG_REREAD_MS ? reloadConfig() : configNow);

    // The plugin leans on two shared manager facilities; without them it ENFORCES nothing rather than
    // guess (and risk punishing legal mines): the flag-area test and the canonical world scan.
    //
    // ⚠ Only the scan stands down. This used to `return` here, before a single route was mounted, so
    // on such a manager the whole tab 404'd and the owner's screen said "sign in again" instead of
    // why nothing happens. The routes are mounted regardless and `/status` says `idle`.
    const mapOk = !!(host.map && typeof host.map.isInOwnerArea === 'function' && typeof host.map.world === 'function');
    if (!mapOk) host.logger.error('Mine Protection needs a newer manager (host.map.world + isInOwnerArea) — it enforces nothing until then.');

    // The pre-1.4 store keys, moved once by the manager's own migration where it has one (a copy, stamped,
    // verified); the block after the reads below is the same move on an older manager.
    if (typeof host.store.migrate === 'function') {
      try { host.store.migrate(1, [pre14Keys]); } catch (e) { host.logger.warn(`store migration skipped: ${e && e.message}`); }
    }

    // ── persisted state ──
    const handled = new Set((host.store.get('handled', []) || []).map(String));  // mine ids already acted on / cleared
    const offenses = Object.assign({}, host.store.get('offenses', {}) || {});     // steamId → offence count (escalation)
    let recent = (host.store.get('recent', []) || []).slice(0, 100);             // recent actions (newest first) for the UI
    let seeded = host.store.get('seeded', false) === true;
    const absent = new Map();          // handled mine id → consecutive scans missing (debounced pruning)
    const PRUNE_AFTER = 20;            // forget a handled mine only after this many CONSECUTIVE absent scans
                                       // (~2 min at the default interval) — a still-armed mine that blips out
                                       // of one scan is never forgotten, so it can't be re-punished.

    // One-time migration from the pre-1.4 store keys, so UPDATING from an older version keeps the
    // baseline (never mass-punishes existing mines) and who was already warned — instead of re-seeding.
    if (host.store.get('handled', null) === null && Array.isArray(host.store.get('seen', null))) {
      (host.store.get('seen', []) || []).forEach((id) => handled.add(String(id)));
      seeded = true;
      try { host.store.set('handled', [...handled]); host.store.set('seeded', true); } catch (e) { /* ignore */ }
    }
    if (host.store.get('offenses', null) === null && Array.isArray(host.store.get('warned', null))) {
      (host.store.get('warned', []) || []).forEach((sid) => { offenses[String(sid)] = 1; });   // already had their warning
      try { host.store.set('offenses', offenses); } catch (e) { /* ignore */ }
    }

    let handledSig = [...handled].sort().join(',');
    const persistHandled = () => { const sig = [...handled].sort().join(','); if (sig !== handledSig) { handledSig = sig; try { host.store.set('handled', [...handled]); } catch (e) { /* ignore */ } } };
    const persistOffenses = () => { try { host.store.set('offenses', offenses); } catch (e) { /* ignore */ } };
    const persistRecent = () => { try { host.store.set('recent', recent.slice(0, 100)); } catch (e) { /* ignore */ } };

    // ── helpers ──
    // Placers are read once per profile and remembered (lib/placers.js): the scan below only peeks.
    const placers = placerDir.make(host);
    const destroyer = destroys.make(host, (r) => ffWhy('items', r));
    const resolvePlacer = (profileId) => placers.resolve(profileId);
    // Who the bridge has seen join and not yet leave. The saved online list trails a real join by up
    // to a save, so "the save lists nobody" alone is not "nobody is here" — a player the bridge
    // announced a moment ago is HERE. A leave that never arrives only keeps them counted until the
    // save says otherwise, and a warning or teleport to somebody who is not there is not delivered,
    // so the mine simply stays unhandled.
    const liveHere = new Set();
    const sidOf = (p) => String((p && (p.steamId || p.steamid || p.SteamID || p.steam_id)) || '');
    // Online = the saved list PLUS the bridge's join announcements. Reading only the save was why a
    // returning offender — "dealt with the moment they reconnect" — waited for the next save instead.
    const onlineSet = () => {
      let out;
      try { out = new Set((host.players.online() || []).map(sidOf).filter(Boolean)); }
      catch (e) { out = new Set(); }
      for (const s of liveHere) out.add(s);
      return out;
    };
    const typeMeta = (type) => TRAP_CATALOG.find((t) => t.type === type) || null;
    // The catalogue's item code for a placed trap: the one name/icon lookup that resolves (C4 folds
    // several classes into `C4`, and `C4_ES` is not an item — `C4_Pack_ES` is).
    const codeOf = (t) => (t && typeMeta(t.type) ? typeMeta(t.type).code : (t && t.code) || null);
    const displayName = (t) => t.name || host.items.name(codeOf(t) || String(t.type || 'mine'));

    // The manager's canonical world scan is the single source of truth for "is the game DB readable
    // right now". getMapData() returns null ONLY when the SCUM.db handle is unavailable (server
    // stopped / mid-restart / file missing) — NOT tied to a possibly-stale process check. So we gate on
    // this directly instead of host.server.isRunning() (which was wrongly reporting "offline").
    function worldTraps() {
      if (!mapOk) return null;
      const world = host.map.world();
      return (world && Array.isArray(world.traps)) ? world.traps : null;   // null = DB not readable now
    }
    // All currently-placed mines/traps of a watched type (armed OR not) — for the overview table.
    function watchedTraps(c, all) {
      const traps = all === undefined ? worldTraps() : all;
      if (traps === null) return null;
      const watch = new Set(c.watchedTypes);
      return traps.filter((t) => watch.has(t.type));
    }
    // Just the ARMED, placer-known ones — the actual enforcement candidates.
    function armedWatchedMines(c, all) {
      const traps = watchedTraps(c, all);
      if (traps === null) return null;
      return traps.filter((t) => t.armed === true && t.ownerId);
    }

    // ── asking the running game, when the save is not good enough (lib/live.js) ─────────────────
    const { liveNote, canQuery, TRAP_MATCH_CM, liveSaysDisarmed, liveSquadAllows } = live.make(host);

    function pushRecent(rec) {
      recent.unshift(rec);
      if (recent.length > 100) recent = recent.slice(0, 100);
      persistRecent();
      try { host.realtime.toAdmins('mine-protection:event', rec); } catch (e) { /* realtime optional */ }
    }

    // Warn or punish one offender. Only reports success when the in-game action actually went through,
    // so a transient bridge failure leaves the mine UNHANDLED to be retried (never a silent miss).
    async function act(mine, placer, c, cache) {
      const steamId = String(placer.steamId);
      const count = offenses[steamId] || 0;
      const warnOnly = c.action === 'warn' || count < c.warningsBeforeAction;
      const name = displayName(mine);
      let ok = false;
      // The penalty is "stand on your own armed mine". `armed` here came out of the last SAVE, and a
      // mine defused or set off since then is no longer that. Only the teleport asks — a warning is
      // just a sentence, and delaying it on a bridge round-trip would buy nothing.
      if (!warnOnly && await liveSaysDisarmed(mine, cache)) {
        host.logger.debug(`skipped ${placer.name || steamId}'s ${name}: the running game says it is no longer armed`);
        return false;                                   // unhandled → re-checked next scan
      }
      try {
        if (warnOnly) {
          // A warning only counts if it ARRIVED.
          //
          // This used to set ok = true regardless, on the reasoning that the placer must be online
          // to get here. That is only true while `requireOnline` is on, and it is a setting — with
          // it off, the warning went to a player who was not there, the mine was marked handled and
          // the offence was counted. They never saw it, and their next mine got the real punishment
          // for a warning that was never delivered. The whole point of warning first is that nobody
          // is punished without notice.
          //
          // The bridge reports how many players it reached; anything other than a positive number is
          // treated as not delivered, so the mine stays unhandled and is warned about again when
          // they are actually there.
          const r = await host.chat.dm(steamId, host.i18n ? playerText(c, 'warnMessage') : (c.warnMessage || DEFAULTS.warnMessage), { channel: c.channel });
          ok = !!(r && Number(r.delivered) > 0);
          if (!ok) host.logger.debug(`warning for ${placer.name || steamId} was not delivered (offline?) — will warn again`);
        } else {
          // Run "#Teleport X Y Z" THROUGH the placer (executor) so, with no target arg, the game
          // teleports the placer themselves onto the armed mine — reliable, no name/steamid targeting.
          const r = await host.server.command(`#Teleport ${Math.round(mine.x)} ${Math.round(mine.y)} ${Math.round(mine.z)}`, { executor: steamId });
          // `confirmed !== false`, not `ok` alone. The bridge answers `ok: true, dispatched: true,
          // confirmed: false` when it handed the command over and the game never said anything back.
          // Treating that as success marked the mine handled, counted an offence and told the player
          // they had been moved — while they were still standing on an armed mine. The currency here
          // is not money, which is why this instance survived the sweep that found the other three.
          // `confirmed` is absent on the ordinary executor path, so this changes nothing there.
          ok = !!(r && r.ok !== false && r.confirmed !== false);
          if (ok) { try { await host.chat.dm(steamId, host.i18n ? playerText(c, 'message') : (c.message || DEFAULTS.message), { channel: c.channel }); } catch (e) { /* message optional */ } }
        }
      } catch (e) { host.logger.warn('penalty failed: ' + e.message); ok = false; }
      if (!ok) return false;

      offenses[steamId] = count + 1; persistOffenses();
      const action = warnOnly ? 'warn' : 'teleport';
      pushRecent({ at: Date.now(), player: placer.name || null, steamId, mine: name, type: mine.type, code: codeOf(mine), action, loc: { x: Math.round(mine.x), y: Math.round(mine.y), z: Math.round(mine.z) } });
      host.logger.info(`${action === 'warn' ? 'warned' : 'punished'} ${placer.name || steamId} (${steamId}) for arming a ${name} outside their flag`);
      return true;
    }

    /**
     * The manager could not tell us whether a mine is inside its placer's flag.
     *
     * Skipping is right — punishing on a guess is how you kill someone for a legal mine — but a
     * plugin whose whole job is enforcement, silently enforcing nothing, is its own problem. If the
     * database stays unreadable this never punishes anyone again and the panel looks perfectly
     * normal. So it is said once an hour rather than once per mine per scan, which at a 1s heartbeat
     * would be thousands of identical lines.
     */
    let lastUnknownWarn = 0;
    function noteUnknownArea(placer, mine) {
      if (Date.now() - lastUnknownWarn < 3600000) return;
      lastUnknownWarn = Date.now();
      // Nothing is done while the database cannot answer; every scan re-checks, so it recovers alone.
      host.logger.warn(`could not check whether ${placer.name || placer.steamId}'s ${displayName(mine)} is inside their flag: game database unreadable. Skipped until it answers.`);
    }

    // ── pacing ──
    // The flag test is a query on the manager's own thread, and its cost grows with the save: 3.5 ms
    // a call on a save of 47 bases, 84 ms on one of 376 bases and 80,000 base elements. A scan that
    // met a few hundred new mines in a row held the whole manager for seconds. So a scan hands the
    // thread back every `SLICE_MS`, stops after `SCAN_BUDGET_MS`, and the next scan carries on where
    // it stopped. A mine not reached yet is simply still unhandled: nothing is decided without the test.
    const SLICE_MS = 40;
    const SCAN_BUDGET_MS = 2500;
    const handBack = () => new Promise((r) => setImmediate(r));
    function pacer() {
      const start = performance.now();
      let since = start;
      return {
        over: () => performance.now() - start >= SCAN_BUDGET_MS,
        // A promise to wait on when this slice is used up, else null (no await, so no cost per mine).
        due: () => (performance.now() - since >= SLICE_MS ? handBack().then(() => { since = performance.now(); }) : null),
      };
    }
    let pollCursor = 0;

    async function poll() {
      const c = cfg();
      if (!c.enabled || !c.punishEnabled) return;

      const all = worldTraps();
      const mines = all === null ? null : armedWatchedMines(c, all);
      if (mines === null) return;                  // world not readable right now → skip, keep memory
      placers.prune(all);                          // a placer with no mine left is forgotten

      const marginCm = Math.max(0, Number(c.marginMeters) || 0) * 100;
      const exempt = new Set(c.exemptSteamIds.map(String));
      const current = new Set(mines.map((m) => String(m.id)));
      const online = c.requireOnline ? onlineSet() : null;
      // Lives exactly as long as this pass. One live trap read and one live squad read per placer,
      // per scan, at most — and only if a scan actually finds something to act on.
      const pace = pacer();
      const cache = { traps: undefined, squads: new Map(), pace: pace.due };

      if (!seeded) {                               // first successful scan: learn existing mines, punish none
        handled.clear(); for (const id of current) handled.add(id);
        seeded = true; try { host.store.set('seeded', true); } catch (e) { /* ignore */ }
        persistHandled(); return;
      }

      // From where the last scan stopped, round the list, so a long backlog is worked through in turn.
      const n = mines.length;
      const from = n ? pollCursor % n : 0;
      pollCursor = 0;
      // The placers this scan needs and has not met: read here, a bounded few, once each. The loop
      // below only looks them up, so a mine skipped on this scan costs the save nothing on the next.
      placers.prime(mines.filter((m) => !handled.has(String(m.id))).map((m) => m.ownerId));
      for (let k = 0; k < n; k++) {
        const m = mines[(from + k) % n];
        const id = String(m.id);
        if (handled.has(id)) continue;             // already dealt with
        const placer = placers.peek(m.ownerId);
        if (!placer) continue;                      // can't resolve the placer yet → retry next scan
        if (exempt.has(placer.steamId)) { handled.add(id); continue; }
        // Offline → retry when they return. Asked BEFORE anything else is: a placer who is not here
        // can be neither warned nor moved, so neither the flag test nor the live squad read below
        // buys anything for them — and both were paid again on every scan, per offline placer, for
        // as long as they stayed away.
        if (c.requireOnline && online && !online.has(placer.steamId)) continue;
        if (pace.over()) { pollCursor = (from + k) % n; break; }   // the rest on the next scan
        const due = pace.due();
        if (due) await due;
        // THREE answers, not two. `null` means the manager could not say — the game database was
        // unreadable, or that player is not resolvable in it yet — and it must never be read as
        // "outside their flag", because the next line teleports them onto an armed mine.
        //
        // The mine comes from the memoized world scan and this answer from a separate SCUM.db query,
        // so one being available says nothing about the other. Treated as false, a database hiccup killed a player
        // for a mine legally placed inside their own base, and nothing anywhere recorded why.
        //
        // Skip and retry, exactly as for a placer we cannot resolve: the mine stays unhandled, and if
        // it really is illegal it will still be there on the next scan.
        const inArea = host.map.isInOwnerArea(placer.steamId, m.x, m.y, marginCm);
        if (inArea === null || inArea === undefined) { noteUnknownArea(placer, m); continue; }
        if (inArea) { handled.add(id); continue; }                                                    // legal (own/squad flag)
        // "Outside their flag" — computed from SAVED squad membership. Before acting on it, ask the
        // game who is in their squad NOW and re-run the same shared test over that roster. `null` is
        // an incomplete answer and is skipped for the same reason the line above skips one.
        const liveArea = await liveSquadAllows(m, marginCm, m.ownerId, cache);
        if (liveArea === true) { handled.add(id); continue; }                                        // legal by a squad the save has not caught up with
        if (liveArea === null) { noteUnknownArea(placer, m); continue; }
        if (await act(m, placer, c, cache)) handled.add(id);   // only mark handled once the action succeeded
      }

      // Debounced memory upkeep: keep every mine still present; forget a handled mine only after it has
      // been absent for several consecutive scans (a real detonation/pickup, not a one-off bad read).
      for (const id of current) absent.delete(id);
      for (const id of [...handled]) {
        if (current.has(id)) continue;
        const n = (absent.get(id) || 0) + 1;
        if (n >= PRUNE_AFTER) { handled.delete(id); absent.delete(id); } else absent.set(id, n);
      }
      persistHandled();
    }

    // ── the mines a FALLEN FLAG leaves behind ───────────────────────────────────────────────────────
    //
    // A player can arm mines inside their own flag area, lose the flag (destroyed by a raid, taken
    // down, decayed) and the mines stay: armed, ownerless, firing for anybody. When the owner switches
    // `fallenFlagCleanup` on, a flag that disappears starts a timer; if no new flag stands in the
    // ORIGINAL area when it runs out, every placed mine inside that area is removed.
    //
    // ── how each half is known ──────────────────────────────────────────────────────────────────
    //
    //   • A FLAG FALLING is a flag the world scan listed and no longer lists. `host.map.world().bases`
    //     is the save's base layer, which drops a base whose flag element is gone (the `base` row
    //     itself outlives its flag: `check-base-flag`), and before the next autosave it also drops one
    //     the game has logged `[Flag] Destroyed` for. No bridge read reports whether a base still has
    //     a flag, so this is the only reading there is. The flags last seen are kept in the store, so a
    //     flag that falls while the manager is down is seen at the first scan after it comes back.
    //   • THE AREA is the square the flag stood for: its element's position and the scan's own
    //     offsets (a fixed 100 x 100 m, `FLAG_HALF_CM` in the manager), copied when the flag was last
    //     seen and kept with the timer, because the flag is exactly what is gone.
    //   • A NEW FLAG IN THE AREA is any flag in the scan whose position is inside that square. By
    //     default only the same owner or a member of their squad keeps the mines: a raider who builds
    //     their own flag on the ruins is the case this exists for, and letting their flag cancel the
    //     removal would leave the old owner's mines live inside the raider's base. `fallenFlagCancelBy:
    //     'any'` makes every new flag keep them. The same flag id coming back (a save rolled back)
    //     always keeps them.
    //
    // ── removing, and why nothing is claimed that was not seen ──────────────────────────────────
    //
    // The targets are the placed mines the SAVE holds inside the square (armed or not, of every type
    // or only the watched ones). Each one is removed with the bridge's `items destroy:eid:<id>`, the
    // one verb that names a placed trap by its entity id, and only once the running game has it
    // loaded: a trap far from every player is not an actor at all (`items traps` says so in its own
    // scope note). With nobody near, the bridge's "Work far from players" visitor can load the area,
    // when the owner has that module on.
    //
    // A destroy of a deployable is confirmed on a LATER frame (2.4-3.3 s measured), so the call's
    // answer is never the verdict. A mine counts as removed on positive evidence only: the module's
    // own confirmed-destroy counter moving past what it read before the call, the live row reporting
    // `destroyed`, or a later save no longer holding the entity. A mine with contents is sent in the
    // confirmed form the module asks for; any other refusal is logged once in the module's own words
    // and the mine is held back for a growing while (lib/destroys.js), until the delay plus the grace
    // runs out; whatever is still standing then is reported as left, never as removed.
    const FF_HALF_CM = 5000;               // the flag square's half side, the manager's FLAG_HALF_CM
    const FF_TICK_MS = 15000;              // how often flags are compared while nothing is in flight
    const FF_RETRY_MS = 30000;             // a pass that could not act looks again after this
    const FF_CONFIRM_MS = 4000;            // the bridge confirms a deployable's destroy within ~3.3 s
    const FF_PENDING_MAX_MS = 20000;       // ...and gives up its own re-check well before this
    const FF_RESEND_MS = 30000;            // a mine still standing this long after a destroy is tried again
    const FF_SAVE_SETTLE_MS = 15 * 60000;  // a mine that vanished from the live list waits this long for a save
    const FF_WAKE_SETTLE_MS = 20000;       // a placed visitor nudges and loads its reach in about 15 s
    const FF_MAX_TRIES = 5;                // destroy calls per mine before it is reported as failed
    const FF_KEEP_DONE = 30;               // finished areas kept for the panel
    const FF_SAY_EVERY_MS = 10 * 60000;    // the same reason is logged again at most this often
    // Mines nobody is near and no visitor can load are not a failure: the game removes nothing it has
    // not loaded, so the job is parked until a player (or a visitor) brings the area in, never given up.
    const FF_PARK_RETRY_MS = 5 * 60000;    // a parked job asks for a visitor again this often
    const FF_PARK_LOOK_MS = 10000;         // with somebody online, parked mines are looked for this often
    // Several mines per step (`removeBatch`): sent one after another, one confirmation wait for the
    // lot, each mine then judged on its own row or the save. The bridge re-checks only its LAST
    // destroy, so its counter can credit a mine only when one is in flight (`removeBatch: 1`).
    const RM_MAX_INFLIGHT = 20;            // destroys in flight at once across every area and job
    const FF_WAKE_BUSY = 'the visitor is loading another place first';
    const FF_LIVE_STATES = new Set(['waiting', 'removing']);
    // The labels the bridge panel shows for the switches a refusal can point at.
    const FF_SWITCH = { items: 'Read live inventories', wake: 'Work far from players' };

    let ffSeeded = host.store.get('ffSeeded', false) === true;
    let ffFlags = (() => { const f = host.store.get('ffFlags', {}); return (f && typeof f === 'object' && !Array.isArray(f)) ? f : {}; })();
    let ffAreas = (() => { const a = host.store.get('ffAreas', []); return Array.isArray(a) ? a.filter((x) => x && typeof x === 'object') : []; })();
    let ffFlagsSig = Object.keys(ffFlags).sort().join(',');
    let ffDirty = false;
    let ffBusy = false, ffNextRun = 0, ffParkLookAt = 0, ffLastSent = null;

    // ── 1.10.0: one removal engine, three kinds of job ──────────────────────────────────────────
    //
    // A fallen flag's area is one kind of removal job. Two more run through the SAME passes below,
    // so a mine is listed, destroyed, confirmed and logged one way whoever asked for it:
    //
    //   • `orphan`: mines that sit inside NO standing flag area, found by `orScan()`. That is the case
    //     the fallen-flag timer can never reach, because it only knows flags it saw standing: a flag
    //     that fell before this plugin first looked, a base wiped with its owner, a mine armed outside
    //     every flag. Measured on the dev save: 26 armed mines of one deleted profile (23 improvised
    //     mines and 3 cartridge traps) where no base stands any more, already there in every backup
    //     taken before the fallen-flag switch first ran.
    //   • `manual`: mines an admin picked on the Mines screen, or a "Remove now" press.
    //
    // A job covers one square the size of a flag's (`RM_CELL_CM`), so the bridge's visitor reaches it
    // the same way it reaches a flag. Only ONE job holds the visitor at a time (`wakeHolder`): the
    // bridge keeps a small pool of them, and ten clusters asking at once would each get half a nudge.
    const RM_CELL_CM = 2 * FF_HALF_CM;
    const RM_KEEP_DONE = 30;               // finished jobs kept for the panel
    const RM_LOG_MAX = 300;                // one row per removed mine, newest first
    const OR_SCAN_MS = 60000;              // how often the world is searched for mines outside every flag
    const OR_MAX_LIVE = 4;                 // orphan jobs running at once (parked ones aside); the rest wait
    const OR_RETRY_MS = 30 * 60000;        // a mine a job gave up on is queued again after this, not at once
    let rmJobs = (() => { const a = host.store.get('rmJobs', []); return Array.isArray(a) ? a.filter((x) => x && typeof x === 'object' && x.mines) : []; })();
    let removals = (() => { const a = host.store.get('removals', []); return Array.isArray(a) ? a.filter((x) => x && typeof x === 'object').slice(0, RM_LOG_MAX) : []; })();
    let orphans = (() => { const o = host.store.get('orphans', {}); return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {}; })();
    let rmDirty = false, logDirty = false, orDirty = false;
    let rmSeq = 0, orNextScan = 0, wakeHolder = null;

    function ffPersist() {
      const sig = Object.keys(ffFlags).sort().join(',');
      try {
        if (sig !== ffFlagsSig) { ffFlagsSig = sig; host.store.set('ffFlags', ffFlags); }
        if (ffDirty) {
          ffDirty = false;
          const live = ffAreas.filter((a) => FF_LIVE_STATES.has(a.state));
          const done = ffAreas.filter((a) => !FF_LIVE_STATES.has(a.state)).slice(0, FF_KEEP_DONE);
          ffAreas = live.concat(done);
          host.store.set('ffAreas', ffAreas);
          rmDirty = true;                  // a job's mine moved too: the same flag covers both lists
        }
        if (rmDirty) {
          rmDirty = false;
          const live = rmJobs.filter((a) => FF_LIVE_STATES.has(a.state));
          const done = rmJobs.filter((a) => !FF_LIVE_STATES.has(a.state)).slice(0, RM_KEEP_DONE);
          rmJobs = live.concat(done);
          if (rmJobs.length || host.store.get('rmJobs', null) !== null) host.store.set('rmJobs', rmJobs);
        }
        if (logDirty) { logDirty = false; removals = removals.slice(0, RM_LOG_MAX); host.store.set('removals', removals); }
        if (orDirty) { orDirty = false; host.store.set('orphans', orphans); }
      } catch (e) { /* the store logs its own refusal */ }
    }

    /**
     * Every flag the world scan lists now, or null when that cannot be told.
     *
     * Each layer of the scan is caught on its own, so a base query that failed arrives as an EMPTY
     * list rather than as an error. Read as "every flag fell", that would start a timer on every base
     * on the server. So an empty list is believed only when the save itself says it holds no flag.
     */
    function ffScan() {
      if (!mapOk) return null;
      let w;
      try { w = host.map.world(); } catch (e) { return null; }
      if (!w || !Array.isArray(w.bases)) return null;
      if (!w.bases.length) {
        let r = null;
        try { r = host.db.scum.get("SELECT COUNT(*) AS n FROM base_element WHERE asset LIKE '%BP_Base_Flag%'"); } catch (e) { r = null; }
        if (!r || Number(r.n) !== 0) return null;
      }
      const flags = {};
      for (const b of w.bases) {
        const x = Number(b && b.x), y = Number(b && b.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const key = (b.flagId !== null && b.flagId !== undefined) ? `f${b.flagId}` : `b${b.id}`;
        const off = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
        flags[key] = {
          flagId: (b.flagId !== null && b.flagId !== undefined) ? Number(b.flagId) : null,
          baseId: (b.id !== null && b.id !== undefined) ? Number(b.id) : null,
          name: b.name || null, x: Math.round(x), y: Math.round(y), z: Math.round(off(b.z, 0)),
          minX: off(b.minX, -FF_HALF_CM), maxX: off(b.maxX, FF_HALF_CM), minY: off(b.minY, -FF_HALF_CM), maxY: off(b.maxY, FF_HALF_CM),
          ownerId: Number(b.ownerId) > 0 ? Number(b.ownerId) : null, owner: b.owner || null,
          squadId: (b.squadId !== null && b.squadId !== undefined) ? b.squadId : null,
        };
      }
      return { flags, traps: Array.isArray(w.traps) ? w.traps : null };
    }

    const ffIn = (a, x, y) => Number.isFinite(x) && Number.isFinite(y)
      && x >= a.x + a.minX && x <= a.x + a.maxX && y >= a.y + a.minY && y <= a.y + a.maxY;
    const ffLabel = (a) => `${a.flagId !== null && a.flagId !== undefined ? `#${a.flagId}` : `of base ${a.baseId}`}`
      + `${a.owner ? ` (${a.owner})` : ''}${a.sector ? ` in ${a.sector}` : ''}`;
    const ffCount = (a, st) => Object.values(a.mines || {}).filter((m) => m.state === st).length;
    // What a job is called in the log and the alert. A fallen-flag area keeps its 1.9 wording.
    const jobLabel = (a) => (a.kind === 'orphan'
      ? `mines outside every flag${a.sector ? ` in ${a.sector}` : ` near ${Math.round(a.x)}, ${Math.round(a.y)}`}`
      : a.kind === 'manual'
        ? `removal asked for by an admin${a.label ? ` (${a.label})` : ''}${a.sector ? ` in ${a.sector}` : ''}`
        : `fallen flag ${ffLabel(a)}`);
    const isJob = (a) => a && (a.kind === 'orphan' || a.kind === 'manual');
    const liveWork = () => ffAreas.filter((a) => FF_LIVE_STATES.has(a.state)).concat(rmJobs.filter((a) => FF_LIVE_STATES.has(a.state)));
    /** Every mine a live job or area is working on, so nothing is queued twice. */
    function idsInLiveWork() {
      const out = new Set();
      for (const a of liveWork()) for (const id of Object.keys(a.mines || {})) {
        const st = a.mines[id] && a.mines[id].state;
        if (st === 'pending' || st === 'sent') out.add(String(id));
      }
      return out;
    }
    /** Destroys sent and not yet judged, over every live area and job: what `RM_MAX_INFLIGHT` caps. */
    const rmInFlight = () => liveWork().reduce((n, a) => n + (a.inflight ? 1 : 0)
      + (a.batch && Array.isArray(a.batch.ids) ? a.batch.ids.filter((id) => a.mines && a.mines[id] && a.mines[id].state === 'sent').length : 0), 0);

    /**
     * One mine the game confirmed gone: counted, logged on its own line, and kept for Activity.
     * `by` says which evidence answered: the bridge's own confirmation, or a later save without it.
     */
    function markRemoved(a, id, m, by) {
      if (!m || m.state === 'removed') return;
      m.state = 'removed'; m.by = by; ffDirty = true;
      const code = m.code || (m.type && typeMeta(m.type) ? typeMeta(m.type).code : null);
      let name = m.type || 'mine';
      try { name = host.items.name(code || String(m.type || 'mine')) || name; } catch (e) { /* the type stands in */ }
      removals.unshift({ at: Date.now(), id: String(id), type: m.type || null, code, name,
        x: m.x, y: m.y, z: m.z, kind: a.kind || 'fallen', job: a.id, label: jobLabel(a), by,
        ownerId: m.ownerId || null });
      if (removals.length > RM_LOG_MAX) removals.length = RM_LOG_MAX;
      logDirty = true;
      host.logger.info(`removed ${name} #${id} at ${Math.round(m.x)}, ${Math.round(m.y)} (${jobLabel(a)}): confirmed by the ${by === 'save' ? 'save' : 'game'}`);
      try { host.realtime.toAdmins('mine-protection:event', { at: Date.now(), action: 'removedOne', id: String(id) }); } catch (e) { /* realtime optional */ }
    }
    // Same owner, or a member of the squad that owned the fallen flag. An owner the save could not
    // name is nobody's, so it keeps the mines only under 'any'.
    const ffSameSide = (f, a) => (f.ownerId !== null && f.ownerId === a.ownerId)
      || (f.squadId !== null && f.squadId !== undefined && a.squadId !== null && a.squadId !== undefined && String(f.squadId) === String(a.squadId));

    /** Say why a pass could not act, once per reason, and keep it for the panel. */
    function ffNote(a, text) {
      const now = Date.now();
      if (a.note !== text) ffDirty = true;
      a.note = text;
      if (a.said === text && now - (a.saidAt || 0) < FF_SAY_EVERY_MS) return;
      a.said = text; a.saidAt = now;
      host.logger.warn(`${jobLabel(a)}: ${text}. Trying again.`);
    }

    /**
     * The two bridge switches every removal stands on, read off the module cards, or null.
     *
     * ⚠ "Destroy an item" ships OFF, and on 1.9.0 every destroy it refused was counted as one of the
     * mine's five tries: about two and a half minutes after the delay ran out the mine was marked
     * failed for good, and switching it on afterwards removed nothing. A switch that is off is not
     * the mine's fault, so it is read FIRST, nothing is sent while it is off, and no try is spent.
     * `null` (no bridge, an older bridge with no module list) leaves the destroy to say it itself.
     */
    let swCache = null, swAt = 0;
    async function bridgeSwitches(now) {
      if (swAt && now - swAt < 30000) return swCache;
      if (!host.bridge || typeof host.bridge.modules !== 'function') return null;
      let list = null;
      try { list = await host.bridge.modules(); } catch (e) { list = null; }
      swAt = now;
      if (!Array.isArray(list) || !list.length) { swCache = null; return null; }
      const card = (id) => list.find((x) => x && String(x.id) === id) || null;
      const flag = (m, key) => {
        if (!m) return null;
        const v = (m.config && m.config[key] !== undefined) ? m.config[key] : (m.status && m.status[key] !== undefined ? m.status[key] : undefined);
        if (v === undefined || v === null) return null;
        return v === true || v === 'true';
      };
      const items = card('items'), wake = card('wake');
      swCache = {
        items: items ? !!items.enabled : null,
        destroy: items ? flag(items, 'destroy') : null,
        wake: wake ? !!wake.enabled : null,
      };
      return swCache;
    }

    /** A bridge failure in the module's own words, or the switch an owner has to find. */
    function ffWhy(mod, q) {
      const code = (q && q.code) || 'bridge_off';
      if (code === 'refused') return (q && q.reason) || `the bridge's ${mod} module refused without a reason`;
      if (code === 'module_off') {
        const off = q && q.switchTo && Array.isArray(q.switchTo.off) && q.switchTo.off[0];
        return `turn on '${(off && off.label) || FF_SWITCH[mod] || mod}' in the SSA Bridge`;
      }
      if (code === 'no_module') return `this server's SSA Bridge has no '${mod}' module`;
      return 'the SSA Bridge did not answer';
    }

    function ffTypeOk(c) {
      if (c.fallenFlagTypes !== 'watched') return () => true;
      const watch = new Set(c.watchedTypes);
      return (t) => watch.has(t && t.type);
    }

    /** Does the save still hold this entity as a placed item? `null` when the save cannot answer. */
    function ffStillPlaced(id) {
      let r = null;
      try { r = host.db.scum.get('SELECT COUNT(*) AS n FROM entity WHERE id = ? AND owning_entity_id IS NULL', Number(id)); } catch (e) { r = null; }
      if (!r || !Number.isFinite(Number(r.n))) return null;
      return Number(r.n) > 0;
    }

    /** The live row for one saved mine: by entity id, else the nearest within 1.5 m. */
    function ffLiveRow(live, id, m) {
      let best = null, bestD = Infinity;
      for (const t of live) {
        if (t && t.entityLo !== undefined && t.entityLo !== null) { if (String(t.entityLo) === String(id)) return t; continue; }
        const d = Math.hypot(Number(t && t.x) - m.x, Number(t && t.y) - m.y);
        if (Number.isFinite(d) && d < bestD) { bestD = d; best = t; }
      }
      return (best && bestD <= TRAP_MATCH_CM) ? best : null;
    }

    /** The module's count of confirmed destroys, or null when it could not be read. */
    async function ffDestroyedCount() {
      const q = await host.bridge.query('items', 'last');
      const n = q && q.ok && q.data ? Number(q.data.destroyed) : NaN;
      return Number.isFinite(n) ? { n, data: q.data } : null;
    }

    /** Hand the bridge's visitor back (it parks; its lease ends it anyway). Best effort. */
    async function ffReleaseWake(a) {
      if (wakeHolder === a.id) wakeHolder = null;
      if (!a.wake) return;
      const w = a.wake; a.wake = null; ffDirty = true;
      try {
        const v = await host.bridge.query('wake', 'visitors');
        const list = v && v.ok && v.data && Array.isArray(v.data.visitors) ? v.data.visitors : [];
        const mine = list.find((x) => x && x.parked !== true && Math.abs(Number(x.x) - w.x) < 1000 && Math.abs(Number(x.y) - w.y) < 1000);
        if (mine && mine.id !== undefined) await host.bridge.command('wake', `remove:${mine.id}`);
      } catch (e) { /* the lease removes it */ }
    }

    /** Ask the bridge to load an area nobody is near. True when a visitor is (now) there. */
    async function ffWake(a, c, now) {
      if (!c.fallenFlagWake) return false;
      if (a.wake && a.wake.until > now) return true;
      if (!canQuery()) { a.wakeWhy = 'the SSA Bridge did not answer'; return false; }
      // One place at a time. Another job is using the visitor; this one waits its turn.
      if (wakeHolder && wakeHolder !== a.id && liveWork().some((x) => x.id === wakeHolder && x.wake)) {
        a.wakeWhy = FF_WAKE_BUSY;
        return false;
      }
      const v = await host.bridge.query('wake', 'visitors');
      if (!v || !v.ok) { a.wakeWhy = ffWhy('wake', v); return false; }
      const reach = Math.max(100, Math.min(7500, Number(v.data && v.data.maxBoundsCm) || 5000));
      const secs = Math.max(30, Math.min(300, Number(v.data && v.data.maxSeconds) || 300));
      const x = Math.round(a.x), y = Math.round(a.y), z = Math.round(a.z + 200);
      const r = await host.bridge.command('wake', `place:${x}:${y}:${z}:${reach}:${secs}`);
      if (!r || !r.ok) { a.wakeWhy = ffWhy('wake', r); return false; }
      a.wake = { x, y, placedAt: now, until: now + secs * 1000 };
      a.wakeWhy = null;
      wakeHolder = a.id;
      ffDirty = true;
      host.logger.info(`${jobLabel(a)}: nobody is near, so a bridge visitor is loading its area`);
      return true;
    }

    /**
     * Park a job whose mines are not loaded and that no visitor can load now. The game destroys only
     * what it has loaded, so this is a wait, not a failure: one info line when it starts (and when the
     * reason changes, at most every `FF_SAY_EVERY_MS`), no give-up while it lasts, and a quiet retry.
     */
    function ffPark(a, c, now, n) {
      const why = !c.fallenFlagWake ? 'loading far areas with a bridge visitor is off' : (a.wakeWhy || null);
      const busy = why === FF_WAKE_BUSY;
      const p = a.parked;
      if (!p || (p.why !== why && now - (p.saidAt || 0) >= FF_SAY_EVERY_MS)) {
        a.parked = { since: p ? p.since : now, n, why, saidAt: now };
        host.logger.info(`${jobLabel(a)}: ${n} mine(s) are not loaded because nobody is near; they are removed once the game loads their area${why ? ` (${why})` : ''}`);
      } else { p.n = n; p.why = why; }
      a.note = null; ffDirty = true;
      a.nextAt = now + (busy ? FF_RETRY_MS : FF_PARK_RETRY_MS);
    }
    /** The area is loaded (or a visitor is loading it): the job works again, with a fresh window. */
    function ffUnpark(a, c, now, loaded) {
      if (!a.parked) return;
      a.parked = null; ffDirty = true;
      a.giveUpAt = Math.max(Number(a.giveUpAt) || 0, now + (isJob(a) ? c.removeTryMinutes : c.fallenFlagGraceMinutes) * 60000);
      if (loaded) host.logger.info(`${jobLabel(a)}: the game has loaded the area now, removing its mines`);
    }

    async function ffFinish(a, c, state, now) {
      const removed = ffCount(a, 'removed'), gone = ffCount(a, 'gone'), failed = ffCount(a, 'failed');
      const left = ffCount(a, 'pending') + ffCount(a, 'sent'), skipped = ffCount(a, 'skipped');
      a.state = state; a.endedAt = now; a.removed = removed; a.gone = gone; a.failed = failed; a.left = left; a.skipped = skipped;
      a.total = Object.keys(a.mines || {}).length;
      a.parked = null; ffDirty = true;
      await ffReleaseWake(a);
      // A mine an orphan job could not remove is queued again later, not on the next scan.
      if (a.kind === 'orphan') {
        for (const id of Object.keys(a.mines || {})) {
          const st = a.mines[id].state;
          if ((st === 'pending' || st === 'sent' || st === 'failed') && orphans[id]) { orphans[id].retryAt = now + OR_RETRY_MS; orDirty = true; }
        }
      }
      const counts = `removed ${removed} of ${a.total} mine(s), ${gone} already gone, ${failed + left} not removed${skipped ? `, ${skipped} left alone` : ''}`;
      const label = jobLabel(a);
      if (state === 'gaveup') host.logger.warn(`${label}: gave up after the grace period; ${counts}${a.note ? ` (last reason: ${a.note})` : ''}`);
      else if (failed) host.logger.warn(`${label}: ${counts}${a.note ? ` (last reason: ${a.note})` : ''}`);
      else host.logger.info(`${label}: ${counts}`);
      if (!removed) return;
      const kind = a.kind || 'fallen';
      pushRecent({ at: now, player: a.owner || null, steamId: null, mine: String(removed), type: null, code: null,
        action: kind === 'orphan' ? 'orphans' : kind === 'manual' ? 'removed' : 'cleared',
        loc: { x: a.x, y: a.y, z: a.z } });
      // Who asked decides who is told. An admin's own removal is on their screen already.
      const alert = kind === 'orphan' ? c.orphanAlert : kind === 'manual' ? false : c.fallenFlagAlert;
      const announce = kind === 'orphan' ? c.orphanAnnounce : kind === 'manual' ? false : c.fallenFlagAnnounce;
      const field = kind === 'orphan' ? 'orphanMessage' : 'fallenFlagMessage';
      if (alert) {
        const what = kind === 'orphan' ? `outside every flag${a.sector ? ` in ${a.sector}` : ''}` : `left at fallen flag ${ffLabel(a)}`;
        const message = `Mine Protection: removed ${removed} mine(s) ${what}.`;
        if (!minesKind) { try { host.notify('admin.alert', { message, severity: 'info' }); } catch (e) { /* optional */ } }
        else {
          try { minesKind.send({ description: message }); } catch (e) { /* the bus is down */ }
          try { if (host.timeline && typeof host.timeline.add === 'function') host.timeline.add({ severity: 'info', message }); } catch (e) { /* optional */ }
        }
      }
      if (announce) {
        const vars = { count: removed };
        try {
          if (host.i18n) await host.chat.broadcast(playerText(c, field), { channel: 'global', vars });
          else await host.chat.broadcast(String(c[field] || DEFAULTS[field]).replace(/\{count\}/gi, String(removed)), { channel: 'global' });
        } catch (e) { host.logger.debug('the removal announcement was not sent: ' + e.message); }
      }
    }
    async function ffCancel(a, now, why) {
      const removed = ffCount(a, 'removed');
      a.state = 'kept'; a.endedAt = now; a.keptBy = why; a.removed = removed; a.total = Object.keys(a.mines || {}).length;
      a.parked = null; ffDirty = true;
      await ffReleaseWake(a);
      host.logger.info(`fallen flag ${ffLabel(a)}: ${why}; its mines stay${removed ? ` (${removed} were already removed)` : ''}`);
    }

    /** Compare the flags now against the flags last seen: start timers, cancel them. */
    async function ffCompare(scan, c, now) {
      const flags = scan.flags;
      if (!ffSeeded) {
        // The first readable scan with the feature on only LEARNS the flags: a flag that fell before
        // the owner switched this on is not a flag this plugin watched fall.
        ffFlags = flags; ffSeeded = true;
        try { host.store.set('ffSeeded', true); } catch (e) { /* ignore */ }
        host.logger.info(`fallen-flag removal is on: watching ${Object.keys(flags).length} flag(s)`);
        return;
      }
      const delayMs = c.fallenFlagDelayMinutes * 60000;
      for (const key of Object.keys(ffFlags)) {
        if (flags[key]) continue;
        const f = ffFlags[key];
        if (ffAreas.some((a) => FF_LIVE_STATES.has(a.state) && a.key === key)) continue;
        const a = Object.assign({ id: `${key}-${now}`, key }, f, {
          fellAt: now, deadline: now + delayMs, giveUpAt: now + delayMs + c.fallenFlagGraceMinutes * 60000,
          state: 'waiting', mines: {}, sector: null,
        });
        if (typeof host.map.sector === 'function') {
          try { a.sector = (await host.map.sector(a.x, a.y)) || null; } catch (e) { a.sector = null; }
        }
        ffAreas.unshift(a); ffDirty = true;
        host.logger.info(`fallen flag ${ffLabel(a)}: its mines are removed in ${c.fallenFlagDelayMinutes} min unless a new flag is built there`);
      }
      for (const a of ffAreas) {
        if (!FF_LIVE_STATES.has(a.state)) continue;
        if (flags[a.key]) { await ffCancel(a, now, 'the flag is back'); continue; }
        for (const k of Object.keys(flags)) {
          const f = flags[k];
          if (!ffIn(a, f.x, f.y)) continue;
          if (c.fallenFlagCancelBy === 'any' || ffSameSide(f, a)) {
            await ffCancel(a, now, `a new flag${f.flagId !== null ? ` #${f.flagId}` : ''}${f.owner ? ` by ${f.owner}` : ''} stands in its area`);
            break;
          }
        }
      }
      ffFlags = flags;
    }

    /**
     * Step 1 of a pass for an orphan or manual job: its mines are named by id, so this only asks
     * what has happened to each one since the last pass.
     *
     * An orphan job asks one question more, and it is the one that may never be skipped: is the mine
     * STILL outside every flag. A flag built over it since it was queued keeps it, and a placer who
     * came online keeps it under the offline-only rule; the orphan scan queues it again later if it is
     * still an orphan then. False when the save could not say: nothing is destroyed on a guess.
     */
    function rmListed(a, scan, c) {
      if (!scan || !Array.isArray(scan.traps)) return false;
      const mines = a.mines;
      const byId = new Map();
      for (const t of scan.traps) if (t && t.id !== undefined && t.id !== null) byId.set(String(t.id), t);
      const flags = a.kind === 'orphan' ? Object.values(scan.flags || {}) : null;
      const marginCm = Math.max(0, Number(c.marginMeters) || 0) * 100;
      const online = (a.kind === 'orphan' && c.orphanOfflineOnly) ? onlineSet() : null;
      for (const id of Object.keys(mines)) {
        const m = mines[id];
        if (m.state !== 'pending' && m.state !== 'sent') continue;
        const t = byId.get(String(id));
        if (t) {
          const tx = Number(t.x), ty = Number(t.y);
          if (flags && (!Number.isFinite(tx) || !Number.isFinite(ty) || insideAnyFlag(flags, tx, ty, marginCm))) {
            if (m.state === 'pending') { m.state = 'skipped'; m.why = 'a flag stands here now'; ffDirty = true; }
            continue;
          }
          if (online && m.state === 'pending' && m.ownerId) {
            const pl = resolvePlacer(m.ownerId);
            if (pl && online.has(pl.steamId)) { m.state = 'skipped'; m.why = 'its placer is online'; ffDirty = true; }
          }
          continue;
        }
        if (ffStillPlaced(id) !== false) continue;
        if (m.state === 'sent') markRemoved(a, id, m, 'save');
        else { m.state = 'gone'; ffDirty = true; }
      }
      return true;
    }

    /** One removal pass for one area or job. */
    async function ffWork(a, c, now, scan) {
      if (a.state === 'waiting') {
        if (now < a.deadline) return;
        a.state = 'removing'; a.startedAt = now; ffDirty = true;
        host.logger.info(`fallen flag ${ffLabel(a)}: no new flag in time, removing the mines in its area`);
      }
      if (a.state !== 'removing') return;
      if (now >= a.giveUpAt && !a.parked) { await ffFinish(a, c, 'gaveup', now); return; }
      if (a.nextAt && now < a.nextAt) return;
      a.nextAt = now + FF_RETRY_MS;
      const mines = a.mines || (a.mines = {});

      if (isJob(a)) {
        // An orphan or manual job decides on THIS pass's reading of the save, never on an older one:
        // "is it still outside every flag" is a question about now.
        if (!rmListed(a, scan, c)) { ffNote(a, 'the game database cannot be read yet'); return; }
      } else {
      // 1. What the SAVE holds inside the square. An empty trap layer is not "no mines": each layer
      //    is caught on its own, so only a mine the save positively no longer holds changes state.
      if (scan && Array.isArray(scan.traps)) {
        const want = ffTypeOk(c);
        const inside = new Set();
        for (const t of scan.traps) {
          const tx = Number(t && t.x), ty = Number(t && t.y);
          if (!want(t) || !ffIn(a, tx, ty)) continue;
          const id = String(t.id);
          inside.add(id);
          if (!mines[id]) { mines[id] = { type: t.type || null, x: Math.round(tx), y: Math.round(ty), z: Math.round(Number(t.z) || 0), state: 'pending', tries: 0, ownerId: Number(t.ownerId) > 0 ? Number(t.ownerId) : null }; ffDirty = true; }
        }
        for (const id of Object.keys(mines)) {
          const m = mines[id];
          if (inside.has(id) || (m.state !== 'pending' && m.state !== 'sent')) continue;
          if (ffStillPlaced(id) !== false) continue;
          if (m.state === 'sent') markRemoved(a, id, m, 'save');        // ours once we had destroyed it
          else m.state = 'gone';
          ffDirty = true;
        }
        a.listed = true;
      }
      if (!a.listed) { ffNote(a, 'the game database cannot be read yet'); return; }
      }
      const open = Object.keys(mines).filter((id) => mines[id].state === 'pending' || mines[id].state === 'sent');
      if (!open.length) { await ffFinish(a, c, ffCount(a, 'failed') ? 'partial' : 'cleared', now); return; }

      // 2a. The bridge's own switches, before anything is sent (see `bridgeSwitches`).
      const sw = await bridgeSwitches(now);
      if (sw && sw.items === false) { ffNote(a, `turn on '${FF_SWITCH.items}' in the SSA Bridge`); return; }
      if (sw && sw.destroy === false) { ffNote(a, "turn on 'Destroy an item' in the SSA Bridge"); return; }

      // 2. What the RUNNING GAME has loaded. Nothing is destroyed or believed without this answer.
      if (!canQuery()) { ffNote(a, 'the SSA Bridge did not answer'); return; }
      const q = await host.bridge.query('items', 'traps');
      if (!q || !q.ok) { ffNote(a, ffWhy('items', q)); return; }
      const live = (q.data && Array.isArray(q.data.traps)) ? q.data.traps : [];
      if (a.parked && open.some((id) => mines[id].state === 'pending' && ffLiveRow(live, id, mines[id]))) ffUnpark(a, c, now, true);

      // 3. The destroy in flight: confirmed, still pending, or still standing.
      for (const id of open) {
        const m = mines[id];
        if (m.state !== 'sent') continue;
        const row = ffLiveRow(live, id, m);
        if (row && row.destroyed === true) { markRemoved(a, id, m, 'bridge'); if (a.inflight === id) a.inflight = null; continue; }
        if (a.inflight === id) {
          if (now - m.sentAt < FF_CONFIRM_MS) { a.nextAt = m.sentAt + FF_CONFIRM_MS; return; }
          const after = await ffDestroyedCount();
          // The counter answers for the bridge's last destroy only, so it credits this mine only
          // when no other destroy (another area's, another job's) was sent after it.
          if (after && Number.isFinite(m.before) && after.n > m.before && after.data.confirmed === true && ffLastSent === `${a.id}:${id}`) {
            markRemoved(a, id, m, 'bridge'); a.inflight = null; continue;
          }
          if (after && after.data.destroyPending === true && now - m.sentAt < FF_PENDING_MAX_MS) { a.nextAt = now + 2000; return; }
          a.inflight = null; ffDirty = true;
        }
        if (row && now - m.sentAt >= FF_RESEND_MS) { m.state = 'pending'; ffDirty = true; }        // still standing: again
        else if (!row && now - m.sentAt >= FF_SAVE_SETTLE_MS) { m.state = 'pending'; ffDirty = true; } // no save settled it
      }
      // 3b. A batch is judged once, after one wait. The loop above credited every row that reads
      //     destroyed; a row gone waits for the save, a row still standing is sent again later.
      if (a.batch) {
        const b = a.batch;
        if (now - b.sentAt < FF_CONFIRM_MS) { a.nextAt = b.sentAt + FF_CONFIRM_MS; return; }
        const after = await ffDestroyedCount();
        const standing = b.ids.filter((id) => mines[id] && mines[id].state === 'sent' && ffLiveRow(live, id, mines[id]));
        if (standing.length && after && after.data.destroyPending === true && now - b.sentAt < FF_PENDING_MAX_MS) { a.nextAt = now + 2000; return; }
        // The counter checks the batch as a whole and credits one mine only: the newest destroy, the
        // one the bridge re-checks, and only while no other destroy has been sent since.
        const moved = after && Number.isFinite(b.before) ? after.n - b.before : null;
        const last = b.ids[b.ids.length - 1], lm = mines[last];
        if (moved > 0 && after.data.confirmed === true && lm && lm.state === 'sent' && ffLastSent === `${a.id}:${last}`) markRemoved(a, last, lm, 'bridge');
        if (moved !== null && moved < b.ids.length && typeof host.logger.debug === 'function') {
          host.logger.debug(`${jobLabel(a)}: the bridge confirmed ${moved} of ${b.ids.length} destroys itself; the rest are judged by their rows and the save`);
        }
        a.batch = null; ffDirty = true;
      }

      // 4. The next loaded mines: one destroy (`removeBatch: 1`, confirmed by the bridge's counter) or
      //    a batch, never more in flight than `RM_MAX_INFLIGHT` over every job.
      const room = Math.min(c.removeBatch || 1, RM_MAX_INFLIGHT - rmInFlight());
      const ids = [];
      let unloaded = 0, held = 0, heldUntil = 0;
      for (const id of Object.keys(mines)) {
        const m = mines[id];
        if (m.state !== 'pending') continue;
        const row = ffLiveRow(live, id, m);
        if (row && row.destroyed === true) { markRemoved(a, id, m, 'bridge'); continue; }
        // A mine the bridge refused waits out its hold (lib/destroys.js) and wakes nothing meanwhile.
        if (destroyer.held(id, now)) { held++; const u = destroyer.heldUntil(id); heldUntil = heldUntil ? Math.min(heldUntil, u) : u; continue; }
        if (!row) { unloaded++; continue; }
        if (ids.length < room) ids.push(id);
      }
      if (ids.length || (room < 1 && ffCount(a, 'pending') > unloaded + held)) {
        if (!ids.length) { a.nextAt = now + 2000; return; }       // every slot is taken: wait for one
        const one = (c.removeBatch || 1) === 1;
        const before = await ffDestroyedCount();
        const sent = [];
        for (const id of ids) {
          const m = mines[id];
          const r = await destroyer.send(id, m, now, jobLabel(a));
          m.tries = (m.tries || 0) + 1; ffDirty = true;
          if (r && r.ok) {
            m.state = 'sent'; m.sentAt = now; m.before = before ? before.n : null;
            ffLastSent = `${a.id}:${id}`; sent.push(id);
            continue;
          }
          const why = ffWhy('items', r);
          m.why = why;
          // A mine the destroyer now holds back was logged there, once; it is asked once more in this
          // job, after its first hold, and then left to a later job once its hold runs out.
          const heldNow = destroyer.held(id, now);
          if (heldNow) m.held = (m.held || 0) + 1;
          if (m.tries >= FF_MAX_TRIES || m.held >= 2) m.state = 'failed';
          if (heldNow) { if (a.note !== `a mine could not be removed: ${why}`) { a.note = `a mine could not be removed: ${why}`; ffDirty = true; } }
          else ffNote(a, `a mine could not be removed: ${why}`);
          if (!r || r.code !== 'refused') break;                 // a switch or the bridge itself: stop here
        }
        if (!sent.length) return;
        if (one) a.inflight = sent[0];
        else a.batch = { ids: sent, sentAt: now, before: before ? before.n : null };
        a.nextAt = now + FF_CONFIRM_MS;
        return;
      }
      if (ffCount(a, 'pending') + ffCount(a, 'sent') === 0) { await ffFinish(a, c, ffCount(a, 'failed') ? 'partial' : 'cleared', now); return; }
      if (held && !unloaded && !ffCount(a, 'sent')) { a.nextAt = Math.max(a.nextAt || 0, Math.min(heldUntil, a.giveUpAt || heldUntil)); return; }

      // 5. What is left is not loaded: nobody is near. The bridge's visitor can load it; when it
      //    cannot, the job is parked until the game loads the area (`ffPark`).
      if (unloaded) {
        const placed = await ffWake(a, c, now);
        if (placed) {
          ffUnpark(a, c, now, false);
          if (a.wake && now - a.wake.placedAt < FF_WAKE_SETTLE_MS) a.nextAt = a.wake.placedAt + FF_WAKE_SETTLE_MS;
          return;
        }
        // Nothing is loaded and nothing is in flight, so the visitor this job held is free for the next.
        if (wakeHolder === a.id && !a.wake) wakeHolder = null;
        ffPark(a, c, now, unloaded);
      }
    }

    /** Switched off: drop every timer, so switching on again starts from the flags of that moment. */
    async function ffStandDown(now) {
      const live = ffAreas.filter((a) => FF_LIVE_STATES.has(a.state));
      if (!ffSeeded && !live.length && !Object.keys(ffFlags).length) return;
      for (const a of live) { a.state = 'off'; a.endedAt = now; await ffReleaseWake(a); }
      if (live.length) host.logger.info(`fallen-flag removal is off: ${live.length} waiting area(s) dropped, their mines stay`);
      ffSeeded = false; ffFlags = {}; ffDirty = true;
      try { host.store.set('ffSeeded', false); } catch (e) { /* ignore */ }
    }

    // ── mines outside every flag ────────────────────────────────────────────────────────────────

    /** Inside the square of any flag standing now, widened by `marginCm`. */
    function insideAnyFlag(flags, x, y, marginCm) {
      for (const f of flags) {
        if (x >= f.x + f.minX - marginCm && x <= f.x + f.maxX + marginCm
          && y >= f.y + f.minY - marginCm && y <= f.y + f.maxY + marginCm) return true;
      }
      return false;
    }
    const cellKey = (x, y) => `${Math.floor(x / RM_CELL_CM)}:${Math.floor(y / RM_CELL_CM)}`;
    function orTypeOk(c) {
      if (c.orphanTypes === 'all') return () => true;
      const watch = new Set(c.watchedTypes);
      return (t) => watch.has(t && t.type);
    }
    // A fallen flag still on its timer owns the mines in its square: the owner may yet rebuild there.
    const inLiveFallenArea = (x, y) => ffAreas.some((a) => FF_LIVE_STATES.has(a.state) && ffIn(a, x, y));

    /** A new job for named mines, one square of the map. */
    async function rmCreate(kind, entries, c, now, extra) {
      const mines = {};
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (const [id, t] of entries) {
        const x = Number(t && t.x), y = Number(t && t.y), z = Number(t && t.z) || 0;
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        mines[String(id)] = { type: (t && t.type) || null, x: Math.round(x), y: Math.round(y), z: Math.round(z), state: 'pending', tries: 0,
          ownerId: Number(t && t.ownerId) > 0 ? Number(t.ownerId) : null };
        sx += x; sy += y; sz += z; n++;
      }
      if (!n) return null;
      const a = Object.assign({
        id: `${kind === 'orphan' ? 'o' : 'r'}${now}-${++rmSeq}`, kind, state: 'removing', startedAt: now, fellAt: now,
        x: Math.round(sx / n), y: Math.round(sy / n), z: Math.round(sz / n),
        minX: -FF_HALF_CM, maxX: FF_HALF_CM, minY: -FF_HALF_CM, maxY: FF_HALF_CM,
        giveUpAt: now + c.removeTryMinutes * 60000, mines, sector: null,
      }, extra || {});
      if (typeof host.map.sector === 'function') {
        try { a.sector = (await host.map.sector(a.x, a.y)) || null; } catch (e) { a.sector = null; }
      }
      rmJobs.unshift(a); rmDirty = true; ffNextRun = 0;
      host.logger.info(`${jobLabel(a)}: removing ${n} mine(s)`);
      return a;
    }

    /**
     * Find the mines outside every standing flag, start their grace, and queue the due ones.
     *
     * Three-valued like everything here. With the base layer unreadable `ffScan()` answers null and
     * this is never reached; a mine whose position is not a number is left alone. A mine counts as
     * outside only against a flag list that was READ this pass.
     */
    async function orScan(scan, c, now) {
      if (now < orNextScan) return;
      orNextScan = now + OR_SCAN_MS;
      if (!Array.isArray(scan.traps)) return;
      const flags = Object.values(scan.flags || {});
      const marginCm = Math.max(0, Number(c.marginMeters) || 0) * 100;
      const want = orTypeOk(c);
      const keep = new Set(c.keepMineIds.map(String));
      const seen = new Set();
      for (const t of scan.traps) {
        if (!t || !want(t)) continue;
        const x = Number(t.x), y = Number(t.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const id = String(t.id);
        if (keep.has(id) || insideAnyFlag(flags, x, y, marginCm) || inLiveFallenArea(x, y)) continue;
        seen.add(id);
        const ownerId = Number(t.ownerId) > 0 ? Number(t.ownerId) : null;
        const o = orphans[id];
        if (!o) { orphans[id] = { firstAt: now, type: t.type || null, x: Math.round(x), y: Math.round(y), z: Math.round(Number(t.z) || 0), ownerId }; orDirty = true; }
        else if (o.ownerId !== ownerId || o.type !== (t.type || null)) { o.ownerId = ownerId; o.type = t.type || null; orDirty = true; }
      }
      for (const id of Object.keys(orphans)) if (!seen.has(id)) { delete orphans[id]; orDirty = true; }

      const grace = c.orphanGraceMinutes * 60000;
      const busy = idsInLiveWork();
      const online = c.orphanOfflineOnly ? onlineSet() : null;
      const exempt = new Set(c.exemptSteamIds.map(String));
      const cells = new Map();
      for (const id of Object.keys(orphans)) {
        const o = orphans[id];
        let wait = null;
        if (busy.has(id)) wait = 'queued';
        else if (o.retryAt && now < o.retryAt) wait = 'retry';
        else if (destroyer.held(id, now)) { wait = 'retry'; o.retryAt = destroyer.heldUntil(id); orDirty = true; }
        else if (now - o.firstAt < grace) wait = 'grace';
        else {
          const pl = o.ownerId ? resolvePlacer(o.ownerId) : null;
          if (pl && exempt.has(pl.steamId)) wait = 'exempt';
          else if (online && pl && online.has(pl.steamId)) wait = 'online';
        }
        if ((o.wait || null) !== wait) { o.wait = wait; orDirty = true; }
        if (wait) continue;
        const k = cellKey(o.x, o.y);
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push([id, o]);
      }
      for (const entries of cells.values()) {
        // A job parked for want of a visitor's turn still counts; one parked until a player comes does not.
        if (rmJobs.filter((j) => j.kind === 'orphan' && FF_LIVE_STATES.has(j.state) && !(j.parked && j.parked.why !== FF_WAKE_BUSY)).length >= OR_MAX_LIVE) break;
        await rmCreate('orphan', entries, c, now, null);
      }
    }

    /** Orphan removal switched off: its grace timers and its unfinished jobs are dropped. */
    async function orStandDown(now) {
      const live = rmJobs.filter((a) => a.kind === 'orphan' && FF_LIVE_STATES.has(a.state));
      if (!live.length && !Object.keys(orphans).length) return;
      for (const a of live) { a.state = 'off'; a.endedAt = now; await ffReleaseWake(a); }
      if (live.length) host.logger.info(`removing mines outside every flag is off: ${live.length} unfinished job(s) dropped, their mines stay`);
      orphans = {}; orDirty = true; rmDirty = true; orNextScan = 0;
    }

    /** The whole plugin switched off: an admin's removal waiting in the queue does not run either. */
    async function rmStandDown(now) {
      const live = rmJobs.filter((a) => FF_LIVE_STATES.has(a.state));
      for (const a of live) { a.state = 'off'; a.endedAt = now; await ffReleaseWake(a); rmDirty = true; }
    }

    async function ffTick(now) {
      const c = cfg();
      ffNextRun = now + FF_TICK_MS;
      if (!c.enabled || !c.fallenFlagCleanup) await ffStandDown(now);
      if (!c.enabled || !c.orphanCleanup) await orStandDown(now);
      if (!c.enabled) { await rmStandDown(now); ffPersist(); return; }
      // Nothing switched on and nothing queued: the world is not read at all.
      if (!c.fallenFlagCleanup && !c.orphanCleanup && !rmJobs.some((a) => FF_LIVE_STATES.has(a.state))) { ffPersist(); return; }
      const scan = ffScan();
      await ffParkLook(now);
      if (c.fallenFlagCleanup) {
        if (scan) await ffCompare(scan, c, now);
        for (const a of ffAreas.slice()) {
          if (!FF_LIVE_STATES.has(a.state)) continue;
          await ffWork(a, c, now, scan);
          if (a.state === 'removing' && a.nextAt) ffNextRun = Math.min(ffNextRun, a.nextAt);
          else if (a.state === 'waiting') ffNextRun = Math.min(ffNextRun, Math.max(now + 1000, a.deadline));
        }
      }
      if (c.orphanCleanup && scan) await orScan(scan, c, now);
      for (const a of rmJobs.slice()) {
        if (!FF_LIVE_STATES.has(a.state)) continue;
        await ffWork(a, c, now, scan);
        if (a.state === 'removing' && a.nextAt) ffNextRun = Math.min(ffNextRun, a.nextAt);
      }
      if (c.orphanCleanup) ffNextRun = Math.min(ffNextRun, Math.max(now + 1000, orNextScan));
      if (liveWork().some((a) => a.parked)) ffNextRun = Math.min(ffNextRun, Math.max(now + 1000, ffParkLookAt));
      ffPersist();
    }
    /**
     * Parked mines load the moment a player comes near. One shared live read, only while somebody is
     * online, wakes every parked job whose mine the game has loaded instead of waiting out its retry.
     */
    async function ffParkLook(now) {
      if (now < ffParkLookAt) return;
      const parked = liveWork().filter((a) => a.state === 'removing' && a.parked);
      if (!parked.length || !anybodyHere() || !canQuery()) return;
      ffParkLookAt = now + FF_PARK_LOOK_MS;
      const q = await host.bridge.query('items', 'traps');
      const live = (q && q.ok && q.data && Array.isArray(q.data.traps)) ? q.data.traps : null;
      if (!live) return;
      for (const a of parked) {
        const ms = a.mines || {};
        if (Object.keys(ms).some((id) => ms[id].state === 'pending' && ffLiveRow(live, id, ms[id]))) a.nextAt = 0;
      }
    }
    async function ffHeartbeat() {
      if (ffBusy) return;
      const now = Date.now();
      if (now < ffNextRun) return;
      ffBusy = true;
      try { await ffTick(now); } catch (e) { host.logger.warn('fallen-flag pass error: ' + e.message); } finally { ffBusy = false; }
    }
    const ffSummary = (a) => ({
      id: a.id, flagId: a.flagId, baseId: a.baseId, name: a.name || null, owner: a.owner || null, sector: a.sector || null,
      x: a.x, y: a.y, z: a.z, fellAt: a.fellAt, deadline: a.deadline, giveUpAt: a.giveUpAt, state: a.state,
      total: Object.keys(a.mines || {}).length, removed: ffCount(a, 'removed'), gone: ffCount(a, 'gone'),
      failed: ffCount(a, 'failed'), left: ffCount(a, 'pending') + ffCount(a, 'sent'),
      note: FF_LIVE_STATES.has(a.state) ? (a.note || null) : null, keptBy: a.keptBy || null, endedAt: a.endedAt || null,
      kind: a.kind || 'fallen', label: jobLabel(a), skipped: ffCount(a, 'skipped'), startedAt: a.startedAt || null,
      parked: (FF_LIVE_STATES.has(a.state) && a.parked) ? (ffCount(a, 'pending') || a.parked.n || 0) : 0,
      parkedSince: (FF_LIVE_STATES.has(a.state) && a.parked) ? a.parked.since : null,
    });

    // ── scheduling: a light 1 s heartbeat runs the scan when it's due, so a changed interval takes
    //    effect live (no manager restart) and a fresh join can force an immediate re-scan. ──
    let lastRun = 0, busy = false;
    // `liveHere` (declared with the helpers above) keeps the scan running for a player the bridge
    // announced a moment ago, before the save lists them.
    // Nobody in the world means nobody can be warned (a warning counts only once delivered) or moved
    // (the teleport runs through the placer), so a scan then walks the whole world to change
    // nothing. Skipped — except before the first scan, which only learns what is already placed.
    function anybodyHere() {
      if (liveHere.size) return true;
      try { return (host.players.online() || []).length > 0; } catch (e) { return true; }
    }
    async function tick() {
      if (busy) return;
      const c = cfg();
      if (!c.enabled) return;
      // The punishment switched off on its own. Its memory of which mines were already placed is
      // forgotten, so switching it on again learns the world of that moment and punishes nothing
      // that was armed while it was off, the same as a first start.
      if (!c.punishEnabled) {
        if (seeded) { seeded = false; try { host.store.set('seeded', false); } catch (e) { /* ignore */ } }
        return;
      }
      if (Date.now() - lastRun < c.pollSeconds * 1000) return;
      lastRun = Date.now();
      if (seeded && !anybodyHere()) return;        // the join hook below forces a scan the moment somebody arrives
      busy = true;
      try { await poll(); } catch (e) { host.logger.warn('poll error: ' + e.message); } finally { busy = false; }
    }
    if (mapOk) host.schedule.every(1000, () => { tick(); ffHeartbeat(); });

    // Punish the moment an offender reconnects (offline mines waiting on `requireOnline`) — the bridge
    // join hook fires with no log-tail lag; nudge the next heartbeat to scan right away.
    try { host.players.onJoin((p) => { const s = sidOf(p); if (s) liveHere.add(s); lastRun = 0; }); } catch (e) { /* join hook optional */ }
    try { if (typeof host.players.onLeave === 'function') host.players.onLeave((p) => { const s = sidOf(p); if (s) liveHere.delete(s); }); } catch (e) { /* leave hook optional */ }

    // ── the admin tab's endpoints (lib/routes.js) ─────────────────────────────────────────────────
    // The state the routes read and set, kept here and reached through accessors: one copy of each.
    const shared = {
      get lastRun() { return lastRun; }, set lastRun(v) { lastRun = v; },
      get recent() { return recent; }, set recent(v) { recent = v; },
      get removals() { return removals; }, set removals(v) { removals = v; },
      get ffAreas() { return ffAreas; },
      get rmJobs() { return rmJobs; },
      get orphans() { return orphans; },
      get ffDirty() { return ffDirty; }, set ffDirty(v) { ffDirty = v; },
      get ffNextRun() { return ffNextRun; }, set ffNextRun(v) { ffNextRun = v; },
      get logDirty() { return logDirty; }, set logDirty(v) { logDirty = v; },
      get orDirty() { return orDirty; }, set orDirty(v) { orDirty = v; },
      get orNextScan() { return orNextScan; }, set orNextScan(v) { orNextScan = v; },
    };
    routes.make(host, {
      cfg, reloadConfig, textDefaults, normalizeConfig, overlayConfig, TRAP_CATALOG, DEFAULT_TYPES, mapOk,
      handled, offenses, persistOffenses, persistRecent, resolvePlacer, codeOf, displayName, worldTraps, liveNote,
      FF_LIVE_STATES, ffPersist, ffScan, ffIn, ffLabel, liveWork, idsInLiveWork, bridgeSwitches, ffTypeOk, ffFinish,
      ffCancel, insideAnyFlag, cellKey, orTypeOk, inLiveFallenArea, rmCreate, ffSummary,
    }, shared);

    host.logger.info(`Mine Protection active — watching ${cfg().watchedTypes.length} type(s)`);
  },

  async unregister(host) { host.logger.info('Mine Protection stopped'); },
};
