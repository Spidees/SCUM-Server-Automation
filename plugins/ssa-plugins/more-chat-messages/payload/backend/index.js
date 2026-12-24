'use strict';

// More Chat Messages: announce what happens on the server in the game's own chat.
//
// Six announcements, each switched on separately with its own channel and wording; all ship OFF.
// Kills, joins and leaves, and raids arrive as manager events (`kill`, `player:join`,
// `player:leave`, `raid:alert`). Bunkers are the manager's own reading of the game's log, two
// lists for two things (`host.map.bunkers()` abandoned, `host.map.secretBunkers()` secret). Cargo
// and game events come from the SSA Bridge's `worldevents` module, because the game logs neither.
//
// A poll that fails is not a world that emptied: a refusal leaves the last known state alone and
// announces nothing. The defaults live here and are merged by key presence, so an owner's `false`
// survives a merge, and every route answers with the server stopped.

const feeds = require('./lib/feeds');
const gameEvents = require('./lib/game-events');
const cargo = require('./lib/cargo');

const DEFAULTS = {
  // The master switch, ON by default: a "say nothing for now" that keeps every choice below it,
  // and a config written before this key existed keeps announcing what it had switched on.
  enabled: true,
  // Every announcement is off. A plugin that starts talking the moment it is installed is a plugin
  // an owner turns off rather than configures.
  kills: {
    enabled: false,
    channel: 'global',
    history: false,
    message: '{killer} killed {victim} ({weapon}) at {distance} m',
    messageI18n: {},
    // A kill whose killer name is EMPTY. A placeholder such as "Unknown" is a name and takes
    // `message`; see the handler below.
    messageNoKiller: '{victim} died',
    messageNoKillerI18n: {},
    // Its own switch, like every other line here. ON, which is what the section did before the key
    // existed: the line is the fallback the kill and cause lines take when nothing is named.
    announceNoKiller: true,
    selfMessage: '{victim} killed themselves',
    selfMessageI18n: {},
    minDistance: 0,
    // One switch per kind of death, in the manager's kill-feed kinds: `kill` (pvp), `npc_death`,
    // `death` (with a `cause` when one is known) and `suicide`; a death inside a game event is its
    // own kind. The four ordinary kinds ship ON; an event death ships OFF, as the manager keeps
    // event kills out of its ordinary feed.
    announcePvp: true,
    announceNpc: true,
    npcMessage: '{victim} was killed by {killer}',
    npcMessageI18n: {},
    announceCause: true,
    causeMessage: '{victim} died: {cause}',
    causeMessageI18n: {},
    announceSuicide: true,
    announceEvent: false,
    eventMessage: '{killer} killed {victim} in a game event ({weapon})',
    eventMessageI18n: {},
  },
  joins: {
    enabled: false,
    channel: 'global',
    history: false,
    message: '{name} joined the server ({sector})',
    messageI18n: {},
  },
  leaves: {
    enabled: false,
    channel: 'global',
    history: false,
    message: '{name} left the server ({sector})',
    messageI18n: {},
  },
  cargo: {
    enabled: false,
    channel: 'global',
    history: false,
    // Three states, three lines, because they are three different pieces of news to a player: one
    // is a race starting, one is a place to go, and one is the race being over.
    incomingMessage: 'A cargo drop is on its way to {sector}',
    incomingMessageI18n: {},
    landedMessage: 'The cargo drop has landed in {sector}',
    landedMessageI18n: {},
    goneMessage: 'The cargo drop in {sector} is gone',
    goneMessageI18n: {},
    announceIncoming: true,
    announceLanded: true,
    announceGone: false,
  },
  events: {
    enabled: false,
    channel: 'global',
    history: false,
    // Registration is open and there is somebody in it. This is the "come and play" line.
    announceOpen: true,
    openMessage: 'The {event} at {location} is open: {registered} signed up. Join in!',
    openMessageI18n: {},
    // One line per person who signs up. OFF by default and it needs a second switch in the bridge:
    // names come from `players`, which is a real ProcessEvent per participant per poll.
    announceJoin: false,
    joinMessage: '{player} joined the {event} — {registered} signed up',
    joinMessageI18n: {},
    // The running total, every time it moves. Off by default: on a filling event this is one line
    // per person anyway, which is what announceJoin is for.
    announceCount: false,
    countMessage: '{registered} players are signed up for the {event} at {location}',
    countMessageI18n: {},
    announceStart: true,
    startMessage: 'The {event} at {location} has started with {participants} players',
    startMessageI18n: {},
    announceEnd: false,
    endMessage: 'The {event} at {location} has finished',
    endMessageI18n: {},
  },
  bunkersSecret: {
    enabled: false,
    channel: 'global',
    history: false,
    openMessage: 'A secret bunker has opened in {sector}',
    openMessageI18n: {},
    closeMessage: 'The secret bunker in {sector} has closed',
    closeMessageI18n: {},
    // The opening line's own switch. ON: before it existed the section's switch was this line's.
    announceOpen: true,
    announceClose: false,
  },
  bunkersAbandoned: {
    enabled: false,
    channel: 'global',
    history: false,
    openMessage: 'The abandoned bunker in {sector} is now active',
    openMessageI18n: {},
    closeMessage: 'The abandoned bunker in {sector} has locked',
    closeMessageI18n: {},
    announceOpen: true,
    announceClose: true,
  },
  raids: {
    enabled: false,
    channel: 'global',
    history: false,
    message: 'A base is under attack in {sector}',
    messageI18n: {},
    // ⚠ OFF, AND THE HINT SAYS WHY. A raid announcement naming the owner tells the whole server
    // whose base is being hit and where — which on a PVP server is a raid advertisement, not news.
    // An owner can turn it on; it must not be the default.
    includeOwner: false,
    ownerMessage: "{owner}'s base is under attack in {sector}",
    ownerMessageI18n: {},
  },
};

/**
 * Keys an earlier version declared and this one does not, by section (`''` for the top level).
 * The poll intervals are gone: one bridge read is cheap enough that everything polled is checked
 * every `TICK_SECONDS`. A stored value is not an error; `merge()` leaves it out and the next save
 * drops it from the file.
 */
const RETIRED = { '': ['pollSeconds'], cargo: ['everySeconds'], events: ['everySeconds'],
  bunkersSecret: ['everySeconds'], bunkersAbandoned: ['everySeconds'] };
const retired = (section, key) => (RETIRED[section] || []).includes(key);

const CHANNELS = ['local', 'global', 'squad', 'admin', 'server'];

/**
 * The owner's config over the defaults, by KEY PRESENCE.
 *
 * One level deep on purpose: every section here is a flat object of scalars, and a deep merge would
 * have to decide what an absent key means inside a list — which this config has none of, and which
 * is exactly where a generic merge starts guessing.
 */
function merge(stored) {
  const out = {};
  for (const k of Object.keys(DEFAULTS)) {
    const d = DEFAULTS[k];
    if (d && typeof d === 'object' && !Array.isArray(d)) {
      const s = (stored && typeof stored[k] === 'object' && stored[k] && !Array.isArray(stored[k])) ? stored[k] : {};
      const sec = { ...d };
      for (const kk of Object.keys(d)) {
        if (Object.prototype.hasOwnProperty.call(s, kk)) sec[kk] = s[kk];
        // A message's per-language map: only real language codes and text that is not blank.
        if (/I18n$/.test(kk)) sec[kk] = cleanI18n(sec[kk]);
      }
      out[k] = sec;
    } else {
      out[k] = (stored && Object.prototype.hasOwnProperty.call(stored, k)) ? stored[k] : d;
    }
  }
  return out;
}

/**
 * A caller's body laid over what is already STORED, one section deep. A section nobody sent is
 * not a section to reset: `merge()` fills every missing section from DEFAULTS, so a body naming
 * one section would otherwise blank every other one.
 */
function overlay(stored, body) {
  const out = Object.assign({}, stored && typeof stored === 'object' ? stored : {});
  if (!body || typeof body !== 'object') return out;
  for (const k of Object.keys(body)) {
    const b = body[k];
    const cur = out[k];
    if (b && typeof b === 'object' && !Array.isArray(b)
        && cur && typeof cur === 'object' && !Array.isArray(cur)) {
      out[k] = Object.assign({}, cur, b);          // by key presence, so `false` and `0` survive
    } else {
      out[k] = b;
    }
  }
  return out;
}

/**
 * The keys a caller sent that THIS BUILD does not declare, as `section.key` strings. `merge()`
 * drops them, which is right, but the save says so: a panel can be a version ahead of the backend
 * answering it.
 */
function unknownKeys(sent) {
  const out = [];
  if (!sent || typeof sent !== 'object') return out;
  for (const k of Object.keys(sent)) {
    const d = DEFAULTS[k];
    if (d === undefined) { if (!retired('', k)) out.push(k); continue; }
    const v = sent[k];
    if (!d || typeof d !== 'object' || Array.isArray(d)) continue;
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    for (const kk of Object.keys(v)) {
      if (!Object.prototype.hasOwnProperty.call(d, kk) && !retired(k, kk)) out.push(k + '.' + kk);
    }
  }
  return out;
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

/** A channel the bridge really has. Anything else falls back rather than being sent nowhere. */
function channelOf(v) { return CHANNELS.includes(String(v)) ? String(v) : 'global'; }

/** `{name}` substitution. A placeholder with no value becomes an empty string, never `undefined`. */
function fill(tpl, vars) {
  const empty = (k) => vars[k] === undefined || vars[k] === null || String(vars[k]) === '';
  // A placeholder alone in brackets that fills with nothing takes its brackets with it, so an
  // unknown sector leaves no "()" behind; an owner's own words inside the brackets stay.
  return String(tpl == null ? '' : tpl).replace(/\s*\(\s*\{(\w+)\}\s*\)/g, (m, k) => (empty(k) ? '' : m)).replace(/\{(\w+)\}/g, (_, k) => {
    const v = vars[k];
    return v === undefined || v === null ? '' : String(v);
  });
}

/**
 * ONE rule for a coordinate going into a sentence: 0 is a place (the island spans both signs),
 * and a value that could not be read is not 0. Finite renders rounded; anything else is an empty
 * placeholder, which disappears from the sentence rather than lying in it.
 */
function coord(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : '';
}

/**
 * Every position ONE cargo row publishes, as `[x, y]` pairs in centimetres.
 *
 * `x`/`y` is where the crate is going when the bridge knows (`targetSet`), else where it is;
 * `actorX`/`actorY` is always where it is. One crate can switch between them mid-flight, so a row
 * carries every position it has, and two readings are the same crate when they share one.
 */
function pointsOf(o) {
  const out = [];
  // The bridge's own explicit "I could not place this row".
  if (!o || o.positionKnown === false) return out;
  const add = (px, py) => {
    const a = Number(px);
    const b = Number(py);
    if (Number.isFinite(a) && Number.isFinite(b)) out.push([a, b]);
  };
  add(o.x, o.y);
  add(o.actorX, o.actorY);
  return out;
}

async function register(host) {
  const log = host.logger;
  // Which section a section OBJECT is, for the activity log. A pass captures `cfg.cargo` before an
  // await and says its line after it, by when a save may have replaced `cfg` -- so identity against
  // the current config is not enough, and every merged config's sections are remembered here.
  const SEC_KEY = new WeakMap();
  const load = () => {
    const c = merge(host.config.get());
    for (const k of Object.keys(DEFAULTS)) if (c[k] && typeof c[k] === 'object') SEC_KEY.set(c[k], k);
    return c;
  };
  let cfg = load();
  host.config.onChange(() => { cfg = load(); });
  const keyOf = (section) => SEC_KEY.get(section) || '';
  /** The master switch. Absent is ON -- see DEFAULTS. */
  const live = () => cfg.enabled !== false;

  // What was said and what was not, with the reason, so a screen can tell "switched off" from
  // "nothing has happened yet". A capped ring buffer in memory, not a log.
  const RING = 200;
  const recent = [];
  const stats = { sent: 0, failed: 0, skipped: 0 };
  const record = (o) => {
    recent.unshift(Object.assign({ at: Date.now() }, o));
    if (recent.length > RING) recent.length = RING;
  };
  // `why` is a CODE the screen translates and `detail` the raw failure. `result` is what a filter
  // reads: `sent`, `nobody` (sent to an empty server), `failed` or `skipped`.
  const note = (kind, text, ok, why, detail, extra) => {
    record(Object.assign({ kind, text, ok: !!ok, why: why || '', detail: detail || '',
      result: ok ? (why === 'nobody' ? 'nobody' : 'sent') : 'failed' }, extra || {}));
    if (ok) stats.sent += 1; else stats.failed += 1;
  };
  /** A line the plugin chose not to say, and the code for why. `field` names the message. */
  const skip = (kind, section, field, why, detail) => {
    stats.skipped += 1;
    record({ kind, sec: keyOf(section), field: field || '', text: '', ok: false, why, detail: detail == null ? '' : String(detail),
      result: 'skipped', channel: channelOf(section && section.channel) });
  };

  /**
   * The plugin's own translation of a shipped message, or null. A message still as shipped goes
   * out in each player's language; once an owner edits it, their words are what is sent.
   */
  function shippedText(sec, field, lang) {
    if (!host.i18n) return null;
    switch (`${sec}.${field}`) {
      case 'kills.message': return host.i18n.t('pl.more-chat-messages.default.kills.message', '{killer} killed {victim} ({weapon}) at {distance} m', lang);
      case 'kills.messageNoKiller': return host.i18n.t('pl.more-chat-messages.default.kills.messageNoKiller', '{victim} died', lang);
      case 'kills.selfMessage': return host.i18n.t('pl.more-chat-messages.default.kills.selfMessage', '{victim} killed themselves', lang);
      case 'kills.npcMessage': return host.i18n.t('pl.more-chat-messages.default.kills.npcMessage', '{victim} was killed by {killer}', lang);
      case 'kills.causeMessage': return host.i18n.t('pl.more-chat-messages.default.kills.causeMessage', '{victim} died: {cause}', lang);
      case 'kills.eventMessage': return host.i18n.t('pl.more-chat-messages.default.kills.eventMessage', '{killer} killed {victim} in a game event ({weapon})', lang);
      case 'joins.message': return host.i18n.t('pl.more-chat-messages.default.joins.message', '{name} joined the server ({sector})', lang);
      case 'leaves.message': return host.i18n.t('pl.more-chat-messages.default.leaves.message', '{name} left the server ({sector})', lang);
      case 'cargo.incomingMessage': return host.i18n.t('pl.more-chat-messages.default.cargo.incomingMessage', 'A cargo drop is on its way to {sector}', lang);
      case 'cargo.landedMessage': return host.i18n.t('pl.more-chat-messages.default.cargo.landedMessage', 'The cargo drop has landed in {sector}', lang);
      case 'cargo.goneMessage': return host.i18n.t('pl.more-chat-messages.default.cargo.goneMessage', 'The cargo drop in {sector} is gone', lang);
      case 'events.openMessage': return host.i18n.t('pl.more-chat-messages.default.events.openMessage', 'The {event} at {location} is open: {registered} signed up. Join in!', lang);
      case 'events.joinMessage': return host.i18n.t('pl.more-chat-messages.default.events.joinMessage', '{player} joined the {event} — {registered} signed up', lang);
      case 'events.countMessage': return host.i18n.t('pl.more-chat-messages.default.events.countMessage', '{registered} players are signed up for the {event} at {location}', lang);
      case 'events.startMessage': return host.i18n.t('pl.more-chat-messages.default.events.startMessage', 'The {event} at {location} has started with {participants} players', lang);
      case 'events.endMessage': return host.i18n.t('pl.more-chat-messages.default.events.endMessage', 'The {event} at {location} has finished', lang);
      case 'bunkersSecret.openMessage': return host.i18n.t('pl.more-chat-messages.default.bunkersSecret.openMessage', 'A secret bunker has opened in {sector}', lang);
      case 'bunkersSecret.closeMessage': return host.i18n.t('pl.more-chat-messages.default.bunkersSecret.closeMessage', 'The secret bunker in {sector} has closed', lang);
      case 'bunkersAbandoned.openMessage': return host.i18n.t('pl.more-chat-messages.default.bunkersAbandoned.openMessage', 'The abandoned bunker in {sector} is now active', lang);
      case 'bunkersAbandoned.closeMessage': return host.i18n.t('pl.more-chat-messages.default.bunkersAbandoned.closeMessage', 'The abandoned bunker in {sector} has locked', lang);
      case 'raids.message': return host.i18n.t('pl.more-chat-messages.default.raids.message', 'A base is under attack in {sector}', lang);
      case 'raids.ownerMessage': return host.i18n.t('pl.more-chat-messages.default.raids.ownerMessage', '{owner}\'s base is under attack in {sector}', lang);
      default: return null;
    }
  }

  /**
   * One message, filled for every language a player may read: `{ text, i18n }`, where `text` is the
   * server's language. A manager without `host.i18n` gets the owner's text filled, as before.
   */
  function linesFor(section, field, varsIn) {
    // `vars` may be a function of the language: a word INSIDE the line (a cause of death, the kind
    // of killer) has to be in the reader's language as well, not only the sentence around it.
    const varsOf = (lang) => (typeof varsIn === 'function' ? varsIn(lang) : varsIn);
    const value = String(section[field] == null ? '' : section[field]);
    const map = cleanI18n(section[`${field}I18n`]);
    if (!host.i18n) return { text: fill(value, varsOf(null)).trim(), i18n: {} };
    // Which section shipped this exact text. Every shipped message is different, so the text itself
    // names it, which also holds for a section object captured before a config change.
    const sec = Object.keys(DEFAULTS).find((k) => DEFAULTS[k] && DEFAULTS[k][field] === value) || null;
    const srv = host.i18n.serverLang();
    // Per language: the owner's own line, else this plugin's translation while the text is still
    // the shipped one, else the owner's text. A language left empty keeps its built-in line even
    // when another language has one, which is what the language editor shows for that tab.
    const textIn = (lang) => {
      if (lang !== srv && map[lang]) return map[lang];
      if (sec) return shippedText(sec, field, lang) || value;
      return value;
    };
    const out = { text: fill(textIn(srv), varsOf(srv)).trim(), i18n: {} };
    for (const l of host.i18n.languages()) {
      if (!l || l.code === srv) continue;
      out.i18n[l.code] = fill(textIn(l.code), varsOf(l.code)).trim() || out.text;
    }
    return out;
  }

  /**
   * Send one announcement, or record why it was not sent. Only a throw is a failure: `delivered`
   * of zero is an empty server, not an error.
   */
  async function say(kind, section, field, vars) {
    if (!section.enabled || !live()) return;
    // One line per language: each player reads the variant written for their language (/lang in
    // game, the Field Console or Discord), else the server's. `loc.text` is the server's line, and it
    // is what the history and this screen's feed record.
    const loc = linesFor(section, field, vars);
    const text = loc.text;
    if (!text) { skip(kind, section, field, 'blank'); return; }
    const where = { sec: keyOf(section), field, channel: channelOf(section.channel),
      history: section.history === true && typeof host.chat.record === 'function' };
    /**
     * The chat history (admin chat view, Field Console, Discord): the game does not log a line the
     * bridge injects, so the manager records it. `send(…, { history: true })` writes it before the
     * bridge is asked, so the line survives a bridge that is down; an older manager has no `record`.
     */
    const wantHistory = section.history === true;
    const canHistory = typeof host.chat.record === 'function';
    if (wantHistory && !canHistory) {
      // Feature-detected: this runs on whatever manager is installed, and an older one has no
      // such door. Said in words rather than failing quietly.
      log.warn('[more-chat-messages] this manager cannot write chat history; the announcement still goes to the game.');
    }
    try {
      const opts = { channel: channelOf(section.channel) };
      if (wantHistory && canHistory) opts.history = true;
      // A manager without `host.i18n` takes the one line, exactly as before.
      const r = await host.chat.send(host.i18n ? loc : text, opts);
      if (r && r.history && r.history.ok === false) {
        log.warn(`[more-chat-messages] the chat history was not written: ${r.history.reason}`);
      }
      // `delivered` is how many players the line reached: the "to whom" of the activity log. A
      // manager that does not report it leaves the cell empty rather than claiming a number.
      const delivered = r && typeof r.delivered === 'number' ? r.delivered : null;
      note(kind, text, true, r && r.delivered === 0 ? 'nobody' : '', '', Object.assign({ delivered }, where));
    } catch (e) {
      note(kind, text, false, 'failed', e && e.message ? e.message : '', Object.assign({ delivered: null }, where));
    }
  }
  // The entry's own state that the modules read or set, reached through one accessor so there is one copy.
  const shared = {
    get cfg() { return cfg; },
    get eventPlayersSeen() { return eventPlayersSeen; }, set eventPlayersSeen(v) { eventPlayersSeen = v; },
  };
  const { sectorAt } = feeds.make(host, { live, skip, say, coord }, shared);

  // ── the three that have to be asked for, and diffed ───────────────────────────────────────────

  // `null` means "never successfully read", which is NOT the same as "read and empty". Until the
  // first good answer nothing is compared and nothing is announced — otherwise the first poll after
  // a restart would announce every crate and every open bunker as new.
  let lastCargo = null;
  let lastBunkers = null;
  let lastSecret = null;
  let lastEvents = null;
  let eventPlayersSeen = false;
  const { namesFromLedger, namelessSaid, namelessWaiting, openSaid, eventPass } =
    gameEvents.make(host, { log, say, skip, coord, sectorAt }, shared);
  // `lastPollError` is a code (`no_answer`, `no_cargo_list`) the screen translates; `lastPollDetail`
  // is the bridge's own refusal, when it gave one.
  let lastPollError = '';
  let lastPollDetail = '';
  let lastCargoUnplaceable = 0;
  const { cargoVars, rememberPoints, pairUp, GONE_POLLS, END_READINGS, blownUp, phaseOf, adoptMoved } =
    cargo.make(host, { coord, fill, pointsOf, sectorAt }, shared);

  /**
   * One bunker list, or `null` for "could not read", a manager without the call included. Never
   * an empty array for that: the caller announces a close on the difference.
   */
  const readList = (fn) => {
    if (typeof fn !== 'function') return null;
    let list = null;
    try { list = fn.call(host.map); } catch { list = null; }
    return Array.isArray(list) ? list : null;
  };

  /**
   * Diff one bunker list against the previous poll and announce what moved. The first good
   * reading is a baseline. The host answers `[]` when a read fails, so empty is judged per list:
   * the abandoned list only grows, so empty there is never a reading; the secret list is empty
   * while none is open, so it is compared, but a bunker that vanished from an EMPTY reading before
   * its own window ran out is held rather than announced as closed.
   */
  function bunkerPass(section, list, last) {
    if (!section.enabled || list === null) return last;
    const abandoned = section === cfg.bunkersAbandoned;
    if (abandoned && list.length === 0) return last;
    const now = new Map(list.map((b) => [String(b.sector), b]));
    if (!last) return now;                       // baseline
    // 0 is a place, not a blank; a missing coordinate (every secret bunker) renders empty.
    const varsOf = (sector, b) => ({
      sector,
      x: coord(b && b.location && b.location.x),
      y: coord(b && b.location && b.location.y),
    });
    for (const [sector, b] of now) {
      const was = last.get(sector);
      const open = b.state === 'active';
      const wasOpen = !!(was && was.state === 'active');
      if (open && !wasOpen && section.announceOpen !== true) skip('bunker', section, 'openMessage', 'off', sector);
      else if (open && !wasOpen) say('bunker', section, 'openMessage', varsOf(sector, b));
      else if (wasOpen && !open && section.announceClose) say('bunker', section, 'closeMessage', varsOf(sector, b));
      else if (wasOpen && !open) skip('bunker', section, 'closeMessage', 'off', sector);
    }
    // Leaving the list IS closing: both lists drop a bunker whose window has elapsed.
    const nowSec = Math.floor(Date.now() / 1000);
    for (const [sector, was] of last) {
      if (now.has(sector)) continue;
      // An empty reading proves nothing about a bunker whose own window is still open. See above.
      const until = Number(was && was.activeUntilUnix);
      const elapsed = Number.isFinite(until) && until > 0 && until <= nowSec;
      if (list.length === 0 && was.state === 'active' && !elapsed) { now.set(sector, was); continue; }
      if (section.announceClose && was.state === 'active') {
        say('bunker', section, 'closeMessage', varsOf(sector, was));
      } else if (was.state === 'active') skip('bunker', section, 'closeMessage', 'off', sector);
    }
    return now;
  }

  // ── how often it asks ─────────────────────────────────────────────────────────────────────────
  //
  // ONE cadence for everything polled, and no setting for it: the bunker lists cost the game
  // nothing and the bridge read is cheap, so an announcement follows the game within about
  // `TICK_SECONDS`. The read stays SERIAL: a tick whose read has not come back does not start
  // another.
  const TICK_SECONDS = 5;
  let reading = false;
  // When the last tick ran, for the Activity screen's "next check in" line. 0 until the first one.
  let lastPollAt = 0;

  /**
   * Is the server KNOWN to have nobody on it? `host.stats.counts()` tells "nobody" (`online: 0`)
   * from "could not read" (`null`); `host.players.online()` cannot. Only the first stays quiet.
   */
  const nobodyOnline = () => {
    try {
      if (!host.stats || typeof host.stats.counts !== 'function') return false;
      const c = host.stats.counts();
      return !!(c && typeof c === 'object' && typeof c.online === 'number' && c.online === 0);
    } catch { return false; }
  };
  // Whether the last bridge poll was skipped because nobody was online. For the screen.
  let waitingForPlayers = false;

  /**
   * One tick. Takes `now` so a test can drive its own clock -- `host.schedule.every` calls this
   * with no arguments, which is the production path.
   */
  async function poll(nowMs) {
    void nowMs;
    const on = live();
    const doAbandoned = on && !!cfg.bunkersAbandoned.enabled;
    const doSecret = on && !!cfg.bunkersSecret.enabled;
    const doCargo = on && !!cfg.cargo.enabled;
    const doEvents = on && !!cfg.events.enabled;
    lastPollAt = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();

    // A section switched off forgets what it saw: the first reading after it comes back on is a
    // baseline, as after a manager start. The master switch does the same to all four.
    if (!doAbandoned) lastBunkers = null;
    if (!doSecret) lastSecret = null;
    if (!doCargo) { lastCargo = null; lastCargoUnplaceable = 0; }
    if (!doEvents && lastEvents !== null) {
      lastEvents = null;
      openSaid.clear();
      namelessWaiting.clear();
      namelessSaid.clear();
    }

    // ── bunkers: the manager's own reading of the game's log, no bridge needed ─────────────────
    if (doAbandoned) lastBunkers = bunkerPass(cfg.bunkersAbandoned, readList(host.map.bunkers), lastBunkers);
    if (doSecret) lastSecret = bunkerPass(cfg.bunkersSecret, readList(host.map.secretBunkers), lastSecret);

    // Nothing that needs the bridge is on, so it is not asked.
    if (!doCargo && !doEvents) return;
    if (reading) return;

    // ── nobody online: the game is asked only for a baseline ───────────────────────────────────
    //
    // A line sent to an empty server is heard by nobody, so no comparison read is made unless a
    // section keeps chat history. A section with no baseline yet is still read, so an event that
    // opened as the first players arrived is not folded into the baseline. Once a baseline exists,
    // a skipped poll is not a reading: the next one compares against the world as last SEEN.
    const keepsHistory = (doCargo && cfg.cargo.history === true) || (doEvents && cfg.events.history === true);
    const quiet = !keepsHistory && nobodyOnline();
    const needBaseline = (doCargo && lastCargo === null) || (doEvents && lastEvents === null);
    if (quiet && !needBaseline) {
      waitingForPlayers = true;
      return;
    }
    waitingForPlayers = quiet;
    // A stopped server has no bridge to ask. Not a fault: the tab already says the server is not running.
    if (host.server && typeof host.server.isRunning === 'function' && host.server.isRunning() === false) { lastPollError = ''; lastPollDetail = ''; return; }

    let payload = null;
    reading = true;
    try { payload = await host.bridge.worldEvents(); } catch { payload = null; } finally { reading = false; }
    // A refusal is not an empty world: the last known state is left exactly as it is.
    if (!payload || payload.ok === false) {
      // A CODE for the screen to translate, and the bridge's own words beside it when it gave any.
      lastPollError = 'no_answer';
      lastPollDetail = String((payload && (payload.reason || payload.error)) || '');
      return;
    }

    // An empty event list is not an island with no events (a walk during start-up finds none),
    // so it is left uncompared.
    if (doEvents && Array.isArray(payload.events) && payload.events.length) {
      await namesFromLedger(payload.events);
      lastEvents = await eventPass(payload.events, lastEvents, quiet);
    }

    lastPollDetail = '';
    if (!doCargo) { lastPollError = ''; return; }
    if (!Array.isArray(payload.cargo)) {
      lastPollError = 'no_cargo_list';
      return;
    }
    lastPollError = '';

    // This poll's rows, reduced to what identity is decided on. A row the pass cannot place is not
    // a crate that vanished — it is a crate it cannot SEE this time round. Counted, because the
    // gone pass below is only safe on a COMPLETE reading.
    const rows = [];
    let unplaceable = 0;
    // Which classes had a row this pass could not place. A crate of that class that matched nothing
    // may be that row, so its absence this poll is not counted.
    const blind = new Set();
    for (const c of payload.cargo) {
      const points = pointsOf(c);
      const cls = String((c && c.class) || '');
      if (!points.length) { unplaceable += 1; blind.add(cls); continue; }
      rows.push({ cls, points, row: c });
    }

    // The first good reading is the baseline: nothing is compared and nothing is announced, or a
    // manager restart would tell the server about every crate already on the island. What is
    // already there is remembered as already said, so its next change is still news.
    if (quiet && lastCargo !== null) return;
    if (lastCargo === null) {
      lastCargo = rows.map((r) => {
        const ph = phaseOf(r.row, null);
        const said = { incoming: true, landed: ph === 'down', gone: ph === 'down' && blownUp(r.row) };
        return { cls: r.cls, points: r.points, phase: ph, said, missing: 0, row: r.row };
      });
      lastCargoUnplaceable = unplaceable;
      return;
    }

    const s = cfg.cargo;
    const { tOf, rOf } = pairUp(lastCargo, rows);
    adoptMoved(lastCargo, rows, tOf, rOf);
    const next = [];

    for (let j = 0; j < rows.length; j++) {
      const c = rows[j].row;
      const before = rOf[j] >= 0 ? lastCargo[rOf[j]] : null;
      const points = rememberPoints(rows[j].points, before && before.points);
      const phase = phaseOf(c, before ? before.phase : null);
      const said = before ? before.said : { incoming: false, landed: false, gone: false };
      // A crate whose state nobody could read yet is followed and not announced: telling the
      // server a drop is on its way when the bridge could not say whether it had already landed is
      // a guess. `phase` stays unknown, so the first reading that knows decides.
      if (phase === 'air' && !said.incoming && !said.landed) {
        said.incoming = true;
        if (s.announceIncoming) say('cargo', s, 'incomingMessage', await cargoVars(c, said));
        else skip('cargo', s, 'incomingMessage', 'off');
      } else if (phase === 'down' && !said.landed) {
        said.landed = true;
        // Also marks the incoming line as spent: a crate first seen on the ground was never news
        // on its way down, and must not become it if a later reading says otherwise.
        said.incoming = true;
        if (s.announceLanded) say('cargo', s, 'landedMessage', await cargoVars(c, said));
        else skip('cargo', s, 'landedMessage', 'off');
      }
      // The crate has blown up and the row has not left yet. See `blownUp`.
      const ends = phase === 'down' && blownUp(c) ? ((before && before.ends) || 0) + 1 : 0;
      if (ends >= END_READINGS && !said.gone) {
        said.gone = true;
        if (s.announceGone) say('cargo', s, 'goneMessage', await cargoVars(c, said));
        else skip('cargo', s, 'goneMessage', 'off');
      }
      next.push({ cls: rows[j].cls, points, phase, said, ends, missing: 0, row: c });
    }

    // ⚠ **A CRATE MISSING FROM ONE REPLY IS NOT GONE.** It is gone after `GONE_POLLS` complete
    // readings in a row without it. A crate this reply might be hiding as a row with no position
    // is held as it is, neither counted nor dropped.
    for (let i = 0; i < lastCargo.length; i++) {
      if (tOf[i] >= 0) continue;
      const t = lastCargo[i];
      if (blind.has(t.cls)) { next.push(t); continue; }
      const missing = (t.missing || 0) + 1;
      if (missing < GONE_POLLS) { next.push(Object.assign({}, t, { missing })); continue; }
      // A crate already said gone when it blew up is still followed until it has really left, and
      // only then dropped in silence, so the wreck never returns as a new crate.
      if (s.announceGone && !t.said.gone) say('cargo', s, 'goneMessage', await cargoVars(t.row, t.said));
      else if (!t.said.gone) skip('cargo', s, 'goneMessage', 'off');
    }

    lastCargo = next;
    lastCargoUnplaceable = unplaceable;
  }

  // The clock argument is passed through, so a driver holding this callback can run its own;
  // production gets none and uses `Date.now()`.
  host.schedule.every(TICK_SECONDS * 1000, (nowMs) => { poll(nowMs).catch(() => {}); });

  // ── the screen's own reads, mounted unconditionally so the tab works with nothing running ─────

  /**
   * What the polled passes are following right now, for the Activity screen, read off their own
   * state. `null` for a section with no reading yet, which is not an empty list.
   */
  function watchNow() {
    const cargo = lastCargo === null ? null : lastCargo
      .filter((t) => t && !(t.said && t.said.gone))
      .slice(0, 25)
      .map((t) => ({ phase: t.phase || '', sector: (t.said && t.said.sector) || '',
        landedSaid: !!(t.said && t.said.landed) }));
    let events = null;
    if (lastEvents !== null) {
      events = [];
      for (const e of lastEvents.values()) {
        if (!e || !e.name) continue;
        const reg = typeof e.registered === 'number' && Number.isFinite(e.registered) ? e.registered : null;
        if (e.running === true || (reg !== null && reg > 0)) {
          events.push({ name: String(e.name), location: String(e.locationName || ''), registered: reg, running: e.running === true });
        }
        if (events.length >= 25) break;
      }
    }
    const open = (m) => (m === null ? null
      : [...m.values()].filter((b) => b && b.state === 'active').map((b) => String(b.sector)).slice(0, 50));
    return { cargo, events, bunkersAbandoned: open(lastBunkers), bunkersSecret: open(lastSecret) };
  }

  host.routes.get('/config', (req, res) => res.json({ ok: true, config: cfg, defaults: DEFAULTS, channels: CHANNELS }));

  // The shipped line of every message in every player language, keyed `section.field`, for the
  // language editor: each tab shows what its readers get while nobody has written one, and "Reset
  // to default" brings it back.
  host.routes.get('/text-defaults', (req, res) => {
    const english = {};
    const byLang = {};
    for (const sec of Object.keys(DEFAULTS)) {
      const d = DEFAULTS[sec];
      if (!d || typeof d !== 'object') continue;
      for (const f of Object.keys(d)) if (typeof d[f] === 'string' && Object.prototype.hasOwnProperty.call(d, `${f}I18n`)) english[`${sec}.${f}`] = d[f];
    }
    try {
      for (const l of (host.i18n && typeof host.i18n.languages === 'function' ? host.i18n.languages() : [])) {
        if (!l || !l.code) continue;
        byLang[l.code] = {};
        for (const k of Object.keys(english)) {
          const [sec, f] = k.split('.');
          const t = shippedText(sec, f, l.code);
          if (t) byLang[l.code][k] = t;
        }
      }
    } catch { /* the editor works without them */ }
    res.json({ ok: true, english, byLang });
  });

  host.routes.post('/config', (req, res) => {
    const body = (req.body && typeof req.body === 'object') ? req.body : {};
    // Worked out BEFORE the write, against what the caller sent, so a screen can tell "saved"
    // from "saved without that".
    const dropped = unknownKeys(body);
    // A dropped key is said in the log too: the toast that names it is gone in seconds.
    if (dropped.length) {
      // The running backend is older than the screen that sent these keys.
      log.warn(`[more-chat-messages] ${dropped.length} setting(s) not saved: ${dropped.join(', ')}. `
        + 'Restart the manager and set them again.');
    }
    // Over what is STORED first, filled from DEFAULTS second; see `overlay`.
    host.config.set(merge(overlay(host.config.get(), body)));
    cfg = merge(host.config.get());
    // The stored config is echoed so the caller can read its own write back.
    res.json({ ok: true, config: cfg, dropped });
  });

  host.routes.get('/status', (req, res) => {
    res.json({
      ok: true,
      stats,
      recent,
      // How often cargo, game events and bunkers are checked. Fixed; see TICK_SECONDS.
      checkSeconds: TICK_SECONDS,
      // How many lines the activity log keeps, so the screen can say so rather than guess.
      ring: RING,
      // The master switch, said apart from "nothing is on": the eight choices under it are kept.
      paused: !live(),
      // When the last check ran and when the next one is due, on the manager's clock.
      lastCheckAt: lastPollAt || null,
      nextCheckAt: lastPollAt ? lastPollAt + TICK_SECONDS * 1000 : null,
      // What the polled announcements are following right now: the "what is due next" of the
      // Activity screen. Built from the passes' own state, never from a second reading.
      watch: watchNow(),
      // "Nothing has happened yet" and "the server is not running" look alike as zeroes; this
      // tells them apart.
      serverRunning: (host.server && typeof host.server.isRunning === 'function') ? !!host.server.isRunning() : null,
      // Said out loud rather than left as three zeroes: an owner reading "0 sent" needs to know
      // whether that is a quiet night or a bridge that is not answering.
      pollError: lastPollError,
      pollErrorDetail: lastPollDetail,
      // Cargo and events are not asked for while the server is known to be empty -- see `poll`.
      waitingForPlayers,
      watching: {
        cargo: cfg.cargo.enabled,
        bunkers: cfg.bunkersSecret.enabled || cfg.bunkersAbandoned.enabled,
        seededCargo: lastCargo !== null,
        seededBunkers: lastBunkers !== null,
        seededSecretBunkers: lastSecret !== null,
        // Whether this manager can answer about secret bunkers at all (a separate call, 5.14.8).
        secretBunkersSupported: typeof host.map.secretBunkers === 'function',
        events: cfg.events.enabled,
        seededEvents: lastEvents !== null,
        // Whether the bridge has ever handed over a participant LIST. `announceJoin` cannot fire
        // without it, and a switch that is on and silent needs a reason on the screen.
        eventPlayersAvailable: eventPlayersSeen,
      },
    });
  });

  log.info('more-chat-messages ready — '
    + Object.keys(DEFAULTS).filter((k) => cfg[k] && cfg[k].enabled).length + ' announcement(s) on');
}

module.exports = { register, _DEFAULTS: DEFAULTS, _merge: merge, _fill: fill, _channelOf: channelOf };
