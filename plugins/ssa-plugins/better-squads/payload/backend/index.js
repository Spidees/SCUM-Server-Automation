'use strict';

/**
 * Better Squads: a squad layer for in-game chat.
 *
 * NOTIFICATIONS: joins, leaves, deaths, kills, raids and roster changes, each a template whose
 * {distance} and {direction} are rendered per recipient, from where that player stands.
 * COMMANDS: players see the roster, call a rally, message the squad, find their base and mute any
 * part of it for themselves, all from chat.
 *
 * Every line goes through the SSA Bridge to individual recipients, which keeps squad lines squad-only.
 */

const language = require('./lib/language');
const squads = require('./lib/squads');
const alerts = require('./lib/alerts');
const commands = require('./lib/commands');
const routes = require('./lib/routes');

const DEFAULTS = {
  enabled: true,
  channel: 'squad',
  includeSelf: false,
  cooldownSeconds: 3,
  maxIndividualSends: 12,
  maxPerMinute: 300,
  quietHours: { enabled: false, from: 2, to: 8 },
  mutedSteamIds: [],
  rosterPollSeconds: 60,
  // A death inside a game event (a tournament, a ring) is part of that event. Off, the squad hears
  // nothing about it; on, it is told with the same lines as any other death.
  eventDeaths: false,
  // Where a squad line asks the running game rather than the last save. Both on: positions for
  // {distance} and {direction}, and the roster that decides who hears a line. Switched off, that read
  // is never asked and the save answers, as it does whenever the bridge cannot.
  liveReads: { players: true, squads: true },
  events: {
    join:       { enabled: true,  message: '{player} just connected.', messageI18n: {} },
    leave:      { enabled: true,  message: '{player} went offline.', messageI18n: {} },
    death:      { enabled: true,  message: '{player} was killed by {killer}[ in {sector}] — {weapon}[, {shotdistance} m].[ {distance} m {direction} of you.]', messageI18n: {} },
    suicide:    { enabled: true,  message: '{player} died[ in {sector}].', messageI18n: {} },
    // A death nobody killed them in: the cold, a fall, bleeding out, a trap, or nothing recorded.
    // `{cause}` is a word in the reader's language and is empty when the game named no cause, which
    // is why it sits in an optional part.
    causeDeath: { enabled: true,  message: '{player} died[ in {sector}][ — {cause}].[ {distance} m {direction} of you.]', messageI18n: {} },
    kill:      { enabled: false, message: '{player} killed {victim}[ in {sector}] — {weapon}[, {shotdistance} m].', messageI18n: {} },
    raid:       { enabled: true,  message: 'Base under attack — {object}.[ {sector}.][ {distance} m {direction} of you.]', messageI18n: {} },
    squadJoin:  { enabled: true,  message: '{player} joined the squad.', messageI18n: {} },
    squadLeave: { enabled: true,  message: '{player} left the squad.', messageI18n: {} },
  },
  commands: {
    enabled: true,
    root: 'squad',
    subs: {
      help:  { enabled: true, name: 'help' },
      off:   { enabled: true, name: 'off' },
      on:    { enabled: true, name: 'on' },
      mute:  { enabled: true, name: 'mute' },
      here:  { enabled: true, name: 'here' },
      msg:   { enabled: true, name: 'msg' },
      base:  { enabled: true, name: 'base' },
      info:  { enabled: true, name: 'info' },
    },
    texts: {
      rosterHeader: '{squad} — {squadonline}/{squadsize} online',
      rosterLine:   '  {player}[ — {sector}][, {distance} m {direction}]',
      rosterEmpty:  'Nobody else from {squad} is online.',
      notInSquad:   'You are not in a squad.',
      // …and the one that is NOT that. With the game's save unreadable — the server stopped, or
      // restarting — the roster came back empty, which is indistinguishable from being in no squad,
      // and the line above was said as a fact to people who have a squad. "I could not find out" is
      // its own answer and gets its own sentence.
      squadUnknown: 'I can’t read the server’s squad list right now — try again in a minute.',
      help:         'Squad commands: {list}',
      mutedOn:      'Squad alerts are OFF for you. Use {root} {on} to turn them back on.',
      mutedOff:     'Squad alerts are ON for you.',
      muteUsage:    'Use: {root} {mute} <{events}|all|none>. Currently muted: {muted}',
      muteSet:      'Muted: {muted}',
      // ── THE TWO LINES THAT WERE LITERALS, AND WERE THE ONLY ENGLISH LEFT ON THIS COMMAND ───────
      //
      // Every other line a player reads here is a field an owner writes in their own language, which
      // is what makes this plugin translatable at all. These two were string expressions down in the
      // handler, so a Czech or Russian server answered its players in English on exactly the two
      // paths that only ever fire when something went wrong: a word in `{root} mute` that nobody
      // recognises, and a squad line the bridge would not deliver. Both are what a player takes to
      // an admin, and neither could be edited anywhere.
      muteUnknown:  "Didn't recognise: {unknown}. Try {events}, all or none.",
      sendFailed:   'Could not reach your squad just now — try again in a moment.',
      here:         '{player} is[ at {sector}] — rally up.',
      hereOk:       'Told the squad where you are.',
      msgUsage:     'Use: {root} {msg} <your message>',
      msgLine:      '{player}: {text}',
      msgOk:        'Sent to {count} squadmate(s).',
      base:         'Your base is[ in {sector}][, {distance} m {direction} away].',
      baseNone:     'No squad base found on the map.',
      info:         '{squad} — {squadonline}/{squadsize} online, score {score}.',
      infoMotd:     'MOTD: {motd}',
      nobodyOnline: 'Nobody else from the squad is online.',
      // ── WORDS THAT FILL A TOKEN, AND THE ADMIN'S TEST LINE ───────────────────────────────────────
      //
      // These were English literals down in the code, so an owner writing every line in their own
      // language still had "none", "your squad" and "something" land inside them, and the test an
      // admin sends from the panel arrived in English on a Czech server. Owner data like every other
      // line here; the shipped wording reads exactly as the literals did.
      mutedNone:     'none',
      squadNoName:   'your squad',
      unknownObject: 'something',
      testLine:      '[{squad}] Better Squads test — if you can read this, it works.',
    },
  },
};

// Every text a player reads has a per-language sibling (`help` + `helpI18n`): language code -> text.
// Empty means every player reads the text itself, or while that is still the shipped English, the
// plugin's own translation of it. Added here rather than written out 26 times above.
for (const k of Object.keys(DEFAULTS.commands.texts)) DEFAULTS.commands.texts[`${k}I18n`] = {};

// The four channels this plugin offers; anything else falls back to squad. The bridge delivers a
// targeted line and a broadcast through the same per-player RPC, and it refuses CommandsOnly outright.
// `server` (ServerMessage) is accepted by the bridge too — the old "server does not display" report
// was the bridge's own feedback suppression eating the line, fixed there — it is simply not offered.
const TARGET_OK = { local: 1, global: 1, squad: 1, admin: 1 };
const EVENT_KEYS = Object.keys(DEFAULTS.events);
const SUB_KEYS = Object.keys(DEFAULTS.commands.subs);
// Tokens whose value depends on WHO is reading the line — their presence forces per-recipient
// rendering (and therefore one send per player instead of one send for the whole squad).
const RELATIVE_TOKENS = /\{(distance|direction)\}/i;
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
// How many Activity rows are kept. The panel pages them, so this is a memory bound, not a screen one.
const LOG_MAX = 300;

module.exports = {
  async register(host) {
    const offs = [];
    const clear = () => { while (offs.length) { try { offs.pop()(); } catch { /* ignore */ } } };

    function cfg() {
      const c = host.config.get() || {};
      const events = {};
      for (const k of EVENT_KEYS) events[k] = Object.assign({}, DEFAULTS.events[k], (c.events || {})[k]);
      const cc = c.commands || {};
      const subs = {};
      for (const k of SUB_KEYS) subs[k] = Object.assign({}, DEFAULTS.commands.subs[k], (cc.subs || {})[k]);
      return Object.assign({}, DEFAULTS, c, {
        events,
        quietHours: Object.assign({}, DEFAULTS.quietHours, c.quietHours),
        liveReads: Object.assign({}, DEFAULTS.liveReads, c.liveReads),
        // A list that is not a list (a hand-edited file) would throw inside every announcement,
        // where the throw is swallowed: the squad would simply stop hearing anything.
        mutedSteamIds: Array.isArray(c.mutedSteamIds) ? c.mutedSteamIds : [],
        commands: Object.assign({}, DEFAULTS.commands, cc, {
          subs,
          texts: Object.assign({}, DEFAULTS.commands.texts, cc.texts),
        }),
      });
    }

    const sidOf = (pl) => String((pl && (pl.SteamID || pl.steamId || pl.steamid || pl.steam_id || pl.user_id)) || '');
    const nmOf = (pl) => (pl && (pl.PlayerName || pl.name || pl.playerName)) || '';
    const safeChannel = (ch) => (ch && TARGET_OK[ch] ? ch : 'squad');

    const { causeWord, cleanI18n, compassWord, joined, langOf, linesFor, say, shippedText, templates } = language.make(host, {
      COMPASS, DEFAULTS,
    });

    // The squad's name as a line prints it: the game's own, or the owner's word for a squad that has
    // none — in the reader's language.
    const sqName = (c, squad) => (lang) => (squad && squad.name) || say(c, 'texts.squadNoName', {}, lang) || '';
    /**
     * How many players a send really reached: a number, or `null` when the reply does not say.
     *
     * ⚠ `Number(null)` IS 0, so `Number.isFinite(Number(res.delivered))` reads an absent count as
     * "reached nobody". A reply carrying no `delivered` at all is an older manager or bridge, not a
     * failure, and only a real number is believed.
     */
    const deliveredOf = (res) => {
      const v = res && res.delivered;
      if (v == null || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    /**
     * The in-game command prefix, as players type it. Every reply that tells a player what to type
     * carries it: "Use squad on" is not a command anybody can run. An older manager without
     * `host.chat.prefix()` answers the manager's own default.
     */
    const cmdPrefix = () => {
      try {
        if (host.chat && typeof host.chat.prefix === 'function') {
          const p = host.chat.prefix();
          if (p != null && String(p) !== '') return String(p);
        }
      } catch { /* fall through to the default */ }
      return '/';
    };
    // Every timer through the host's scheduler, which clears it on unload and isolates a throw. An
    // older host without one gets a plain interval that does not hold the process open.
    const every = (ms, fn) => {
      if (host.schedule && typeof host.schedule.every === 'function') return host.schedule.every(ms, fn);
      const t = setInterval(fn, ms);
      if (t.unref) t.unref();
      return () => clearInterval(t);
    };

    // ── persisted state ──────────────────────────────────────────────────────
    // `failed` counts alerts that reached NOBODY. It is listed here rather than only being created
    // on the first failure, so the panel can show a real 0 instead of a blank.
    let stats = Object.assign({ sent: 0, suppressed: 0, commands: 0, failed: 0 }, host.store.get('stats') || {});
    let recent = host.store.get('recent') || [];
    // Per-player preferences set BY THE PLAYER in game: { steamId: { off, muted: {event:true} } }.
    // Kept separate from the admin's mute list so neither side silently overwrites the other.
    let prefs = host.store.get('prefs') || {};
    // Debounced: a busy fight fires many messages a second and each one used to write the store.
    // Coalesce into at most one write per second; flushNow() covers unload so nothing is lost.
    let persistTimer = null;
    const flushNow = () => {
      if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; }
      try { host.store.set('stats', stats); host.store.set('recent', recent.slice(0, LOG_MAX)); host.store.set('prefs', prefs); } catch { /* ignore */ }
    };
    const persist = () => { if (!persistTimer) persistTimer = setTimeout(flushNow, 1000); };
    /**
     * One line of the Activity log: what the plugin did, for whom, and how it ended.
     *
     * It used to hold only the alerts that ARRIVED, so a line that reached nobody, one held back by
     * quiet hours or a cooldown, every command a player ran and every admin action left no trace an
     * owner could read: "my squad heard nothing" had no answer on the screen. `extra` carries
     * `group` (alert, command, admin), `sid`, `result` (sent, partial, failed, held, refused, done),
     * `why` (a code the panel words) and `targets` (who it was aimed at). A row an older version
     * wrote has none of them and reads as an alert that was sent, which is all it ever recorded.
     */
    function note(kind, actor, text, recipients, extra) {
      const x = extra || {};
      recent.unshift({
        at: Date.now(), kind, actor, text, recipients,
        group: x.group || (EVENT_KEYS.includes(kind) ? 'alert' : 'command'),
        sid: x.sid ? String(x.sid) : undefined,
        result: x.result || 'sent',
        why: x.why || undefined,
        targets: x.targets != null ? x.targets : undefined,
      });
      if (recent.length > LOG_MAX) recent.length = LOG_MAX;
      persist();
    }
    // Read without creating: this is called for every candidate recipient of every message, and an
    // auto-vivifying getter would quietly persist an empty record for every player who ever played.
    const EMPTY_PREF = Object.freeze({ off: false, muted: Object.freeze({}) });
    const prefOf = (sid) => prefs[String(sid)] || EMPTY_PREF;
    const prefFor = (sid) => prefs[String(sid)] || (prefs[String(sid)] = { off: false, muted: {} });

    // The state more than one part reads or sets, kept here once and reached through `shared`.
    let calib = null, calibAt = 0;
    let rateWindow = 0, rateCount = 0;
    let rosters = new Map();   // squadId -> { name, at, members: Map(steamId -> name) }
    let rosterTimer = null;
    let rosterLast = 0;            // when the last sweep ran, for the Activity screen
    const shared = {
      get stats() { return stats; }, set stats(v) { stats = v; },
      get recent() { return recent; }, set recent(v) { recent = v; },
      get calib() { return calib; }, set calib(v) { calib = v; },
      get calibAt() { return calibAt; }, set calibAt(v) { calibAt = v; },
      get rateWindow() { return rateWindow; }, set rateWindow(v) { rateWindow = v; },
      get rateCount() { return rateCount; }, set rateCount(v) { rateCount = v; },
      get rosters() { return rosters; }, set rosters(v) { rosters = v; },
      get rosterTimer() { return rosterTimer; }, set rosterTimer(v) { rosterTimer = v; },
      get rosterLast() { return rosterLast; }, set rosterLast(v) { rosterLast = v; },
      rosterVia: null,       // 'events' (the manager's squad events) or 'poll', set by startRosterPoll
      rosterEveryMs: 0,
    };

    const {
      actorDisplayName, bearing, direction, displayName, liveNote, metres, nameCache, onlineIndex, positions,
      profileIdCache, profileRowCache, sectorOf, squadCache, squadFor, squadOf, squadsOf, worldSnapshot,
    } = squads.make(host, { cfg, compassWord, nmOf, sidOf }, shared);

    const { announce, inQuietHours, rateOk, stopMaint } = alerts.make(host, {
      actorDisplayName, bearing, causeWord, cfg, deliveredOf, direction, displayName, every, langOf, linesFor, metres,
      nameCache, note, onlineIndex, positions, prefOf, profileIdCache, profileRowCache, RELATIVE_TOKENS, safeChannel,
      say, sectorOf, sqName, squadCache, squadFor, squadOf, templates,
    }, shared);

    const { registerCommand, startRosterPoll } = commands.make(host, {
      announce, bearing, cfg, cmdPrefix, deliveredOf, direction, displayName, EVENT_KEYS, every, joined, langOf,
      linesFor, metres, note, offs, onlineIndex, persist, positions, prefFor, rateOk, safeChannel, say, sectorOf,
      sqName, squadCache, squadFor, squadOf, squadsOf, SUB_KEYS, worldSnapshot,
    }, shared);

    function wire() { clear(); registerCommand(); startRosterPoll(); }
    wire();
    host.config.onChange(() => { squadCache.clear(); calib = null; wire(); });

    routes.make(host, {
      cfg, cleanI18n, cmdPrefix, DEFAULTS, deliveredOf, displayName, EVENT_KEYS, inQuietHours, langOf, linesFor,
      liveNote, LOG_MAX, note, onlineIndex, persist, prefOf, prefs, safeChannel, shippedText, sqName, squadFor,
      squadOf, SUB_KEYS,
    }, shared);

    host.onUnload(() => { clear(); stopMaint(); flushNow(); });
    host.logger.info('Better Squads ready');
  },
};
