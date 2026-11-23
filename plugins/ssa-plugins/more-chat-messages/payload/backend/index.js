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

  // ── the three that arrive as events ───────────────────────────────────────────────────────────

  /**
   * A world ACTOR's name, through the manager's one resolver: the kill event carries a player's
   * name or a raw spawn class, and `host.items.actorName()` turns a class into a name.
   */
  const actorName = (n) => {
    if (!n) return '';
    try {
      const v = (host.items && typeof host.items.actorName === 'function') ? host.items.actorName(n) : n;
      return v ? String(v) : String(n);
    } catch { return String(n); }
  };

  /** An item CODE's display name, in the bot's language. `items.js` is the only resolver. */
  const itemName = (code) => {
    if (!code) return '';
    try {
      const v = (host.items && typeof host.items.name === 'function') ? host.items.name(code) : code;
      return v ? String(v) : String(code);
    } catch { return String(code); }
  };

  /**
   * Which of the manager's kill-feed KINDS one event is, read off the payload, never off the log.
   * A death inside a game event is its own kind; `npc_kill` (a sentry destroyed) is not announced.
   */
  function killKind(e) {
    if (!e || typeof e !== 'object') return null;
    if (e.isGameEvent === true || e.inGameEvent === true) return 'event';
    if (e.type === 'suicide') return 'suicide';
    if (e.type === 'npc_death') return 'npc';
    if (e.type === 'death') return 'cause';
    if (e.type === 'kill') return 'pvp';
    if (e.type === 'npc_kill') return null;
    // A shape this build has not met: a killer name makes it a kill, as it always was here.
    return e.killerName || e.victimName ? 'pvp' : null;
  }
  const KIND_SWITCH = { pvp: 'announcePvp', npc: 'announceNpc', cause: 'announceCause', suicide: 'announceSuicide', event: 'announceEvent' };
  // The message each kind says, so a refusal in the activity log names the line it did not send.
  const KIND_FIELD = { pvp: 'message', npc: 'npcMessage', cause: 'causeMessage', suicide: 'selfMessage', event: 'eventMessage' };

  /**
   * A cause of death in one language, or '' for a token this build has no word for: a raw token
   * is a worse line than the no-killer one an empty cause falls back to.
   */
  // A host with no `host.i18n` reads every word in English; named `host` so each call below is the
  // literal `host.i18n.t('pl.…', 'English')` the locale check reads.
  const wordHost = host.i18n ? host : { i18n: { t: (k, en) => en } };
  function causeWord(token, lang) { return causeWordIn(wordHost, token, lang || undefined); }
  function causeWordIn(host, token, lang) {
    if (!token || !host.i18n) return '';
    switch (String(token)) {
      case 'bleeding': return host.i18n.t('pl.more-chat-messages.cause.bleeding', 'blood loss', lang);
      case 'hypothermia': return host.i18n.t('pl.more-chat-messages.cause.hypothermia', 'the cold', lang);
      case 'hyperthermia': return host.i18n.t('pl.more-chat-messages.cause.hyperthermia', 'the heat', lang);
      case 'dehydration': return host.i18n.t('pl.more-chat-messages.cause.dehydration', 'thirst', lang);
      case 'starvation': return host.i18n.t('pl.more-chat-messages.cause.starvation', 'hunger', lang);
      case 'radiation': return host.i18n.t('pl.more-chat-messages.cause.radiation', 'radiation', lang);
      case 'suffocation': return host.i18n.t('pl.more-chat-messages.cause.suffocation', 'suffocation', lang);
      case 'poisoning': return host.i18n.t('pl.more-chat-messages.cause.poisoning', 'poisoning', lang);
      case 'burns': return host.i18n.t('pl.more-chat-messages.cause.burns', 'burns', lang);
      case 'infection': return host.i18n.t('pl.more-chat-messages.cause.infection', 'infection', lang);
      case 'fall': return host.i18n.t('pl.more-chat-messages.cause.fall', 'a fall', lang);
      case 'drowning': return host.i18n.t('pl.more-chat-messages.cause.drowning', 'drowning', lang);
      case 'explosion': return host.i18n.t('pl.more-chat-messages.cause.explosion', 'an explosion', lang);
      case 'environment': return host.i18n.t('pl.more-chat-messages.cause.environment', 'the environment', lang);
      case 'weapon': return host.i18n.t('pl.more-chat-messages.cause.weapon', 'a weapon', lang);
      case 'condition': return host.i18n.t('pl.more-chat-messages.cause.condition', 'an illness', lang);
      case 'mine': return host.i18n.t('pl.more-chat-messages.cause.mine', 'a mine', lang);
      case 'trap': return host.i18n.t('pl.more-chat-messages.cause.trap', 'a trap', lang);
      default: return '';
    }
  }

  /** What kind of thing killed somebody, in one language: the manager's `killerKind`. */
  function killerKindWord(kind, lang) { return killerKindIn(wordHost, kind, lang || undefined); }
  function killerKindIn(host, kind, lang) {
    if (!host.i18n) return '';
    switch (String(kind || '')) {
      case 'puppet': return host.i18n.t('pl.more-chat-messages.killer.puppet', 'a puppet', lang);
      case 'animal': return host.i18n.t('pl.more-chat-messages.killer.animal', 'an animal', lang);
      case 'npc': return host.i18n.t('pl.more-chat-messages.killer.npc', 'an armed NPC', lang);
      case 'sentry': return host.i18n.t('pl.more-chat-messages.killer.sentry', 'a sentry', lang);
      case 'drone': return host.i18n.t('pl.more-chat-messages.killer.drone', 'a drone', lang);
      default: return '';
    }
  }

  async function onKill(e) {
    const s = cfg.kills;
    if (!s.enabled || !e || !live()) return;
    const kind = killKind(e);
    if (!kind) return;
    // By KEY PRESENCE through merge(): `false` is an owner's choice, absent takes the default.
    if (s[KIND_SWITCH[kind]] !== true) { skip('kill', s, KIND_FIELD[kind], 'off'); return; }

    // A suicide is its own event shape: no `victimName` or `killerName`, but a `location`.
    if (kind === 'suicide') {
      const sector = await sectorAt(e.location);
      say('kill', s, 'selfMessage', { killer: '', victim: actorName(e.playerName || e.victimName), weapon: '', distance: '', sector });
      return;
    }

    // A death nobody caused names a cause, said as a word in the reader's language, never a token.
    if (kind === 'cause') {
      const sector = await sectorAt(e.location);
      const victim = actorName(e.victimName);
      // The manager names the victim from the save before it emits; a death it could not name is a
      // line that says "died" about nobody, so it stays quiet.
      if (!victim) { skip('kill', s, 'causeMessage', 'noname'); return; }
      if (!causeWord(e.cause, null)) {
        if (s.announceNoKiller !== true) { skip('kill', s, 'messageNoKiller', 'off'); return; }
        say('kill', s, 'messageNoKiller', { killer: '', victim, weapon: itemName(e.weaponName), distance: '', sector });
        return;
      }
      say('kill', s, 'causeMessage', (lang) => ({ victim, cause: causeWord(e.cause, lang), sector }));
      return;
    }

    const dist = Number(e.distance);
    if (Number.isFinite(dist) && Number(s.minDistance) > 0 && dist < Number(s.minDistance)) {
      // The distance rides along so the activity log can say how short it was.
      skip('kill', s, 'message', 'short', Math.round(dist));
      return;
    }
    const base = {
      killer: actorName(e.killerName),
      victim: actorName(e.victimName || e.playerName),
      // `weaponName` is the weapon's item code; `weaponType` is only the damage class.
      weapon: itemName(e.weaponName),
      // `undefined` from the manager means no distance (a killer not in the world): blank, never 0.
      distance: coord(e.distance),
      // The kill event carries no position this plugin can use (only a formatted sentence), so a
      // kill line has no {sector}.
      sector: '',
    };

    if (kind === 'event') {
      // An event suicide names the same person twice; the line still says who died.
      if (!base.killer) base.killer = base.victim;
      say('kill', s, 'eventMessage', base);
      return;
    }

    if (kind === 'npc') {
      // The guard's class, through the one resolver ("Guard (Lvl 2)"); the kind of thing it was in
      // the reader's language. A record that named a kind and no class still names something.
      say('kill', s, 'npcMessage', (lang) => {
        const kk = killerKindWord(e.killerKind, lang);
        return Object.assign({}, base, { killer: base.killer || kk, killerKind: kk });
      });
      return;
    }

    // `killer === victim` is not a suicide test: the game's fallbacks ("Unknown", "NPC") match each
    // other, and the manager emits `type: 'suicide'` itself. `messageNoKiller` fires only on a
    // truly empty killer name; a literal "Unknown" is a name here.
    if (!base.killer && s.announceNoKiller !== true) skip('kill', s, 'messageNoKiller', 'off');
    else if (!base.killer) say('kill', s, 'messageNoKiller', base);
    else say('kill', s, 'message', base);
  }
  // The listener stays synchronous: `host.events.on` wraps a throw, and an async listener that
  // rejects is not a throw it can catch.
  host.events.on('kill', (e) => { onKill(e).catch(() => {}); });

  /**
   * The squad a player is in, as a name, or `''` (solo, or the save could not say): an empty
   * placeholder disappears from the sentence, and an owner who wants words writes them in.
   */
  const squadOf = (steamId) => {
    if (!steamId) return '';
    const s = host.players.squad(String(steamId));
    return (s && (s.Name || s.name)) ? String(s.Name || s.name) : '';
  };

  /**
   * The sector of a position, through the host's map calibration, or `''` on a server that has
   * none: a sector guessed from a built-in map would be worse than no sector.
   */
  const sectorAt = async (loc) => {
    if (!loc || !Number.isFinite(Number(loc.x)) || !Number.isFinite(Number(loc.y))) return '';
    try { return (await host.map.sector(Number(loc.x), Number(loc.y))) || ''; }
    catch { return ''; }
  };

  const onLoginLine = async (kind, section, e) => {
    if (!section.enabled || !e || !live()) return;
    const steamId = (e && e.steamId) || '';
    const name = (e && (e.playerName || e.name)) || '';
    // A login with no name is not a line: a sentence with a hole where its subject belongs is
    // refused, with the reason.
    if (!String(name).trim()) { skip(kind, section, 'message', 'noname'); return; }
    say(kind, section, 'message', {
      name,
      steamId,
      squad: squadOf(steamId),
      sector: await sectorAt(e && e.location),
    });
  };

  // The listener itself stays synchronous -- `host.events.on` wraps a throw, and an async listener
  // that rejects is not a throw it can catch. The promise is handled here instead.
  host.events.on('player:join', (e) => { onLoginLine('join', cfg.joins, e).catch(() => {}); });
  host.events.on('player:leave', (e) => { onLoginLine('leave', cfg.leaves, e).catch(() => {}); });

  /**
   * What a raid alert was ABOUT, as a name: the owner's own label first (it says WHICH of theirs
   * was hit), then the resolved name, then the class through the one resolver.
   */
  const raidObject = (o) => {
    if (!o || typeof o !== 'object') return '';
    if (o.customName) return String(o.customName);
    if (o.name) return String(o.name);
    return o.class ? itemName(o.class) : '';
  };

  // `raid:alert` is every owner alert, and only one of them is a base under attack: `subType:
  // 'attack'` says so. An older manager sends no `subType`; there the attack is the `raid` alert
  // that names an `object`. The sector comes from `location`, the thing hit from `object`.
  const isAttack = (e) => {
    if (!e || typeof e !== 'object') return false;
    if (Object.prototype.hasOwnProperty.call(e, 'subType')) return e.subType === 'attack';
    return e.type === 'raid' && !!e.object;
  };
  const onRaid = async (e) => {
    const s = cfg.raids;
    if (!s.enabled || !isAttack(e)) return;
    if (!live()) return;
    const vars = {
      owner: e.ownerName || e.owner || '',
      sector: await sectorAt(e.location),
      element: raidObject(e.object),
      // The owner's squad, so "{squad}'s base is under attack" reads the way a server talks about a
      // raid. Empty for a solo owner and empty when the save cannot be read -- see `squadOf`.
      squad: squadOf(e.ownerSteamId || e.steamId || ''),
    };
    say('raid', s, s.includeOwner && vars.owner ? 'ownerMessage' : 'message', vars);
  };
  host.events.on('raid:alert', (e) => { onRaid(e).catch(() => {}); });

  // ── the three that have to be asked for, and diffed ───────────────────────────────────────────

  // `null` means "never successfully read", which is NOT the same as "read and empty". Until the
  // first good answer nothing is compared and nothing is announced — otherwise the first poll after
  // a restart would announce every crate and every open bunker as new.
  let lastCargo = null;
  let lastBunkers = null;
  let lastSecret = null;
  let lastEvents = null;
  let eventPlayersSeen = false;

  /**
   * Who signed up, from the bridge's event ledger (`host.bridge.eventLedger()`): each event's
   * `players` is filled from the ledger's open run for it, in the shape `worldEvents()` used.
   * Only while the ledger is watching; without one the list is left as it came.
   */
  async function namesFromLedger(events) {
    if (!host.bridge || typeof host.bridge.eventLedger !== 'function') return;
    let led = null;
    try { led = await host.bridge.eventLedger(); } catch { led = null; }
    if (!led || !Array.isArray(led.runs) || !led.coverSince) return;
    const open = new Map();
    for (const r of led.runs) if (r && r.id && r.phase !== 'ended') open.set(String(r.id), r);
    for (const e of events) {
      if (!e || !e.id) continue;   // a bridge older than 2.41.0 names no event: leave it as it came
      const r = open.get(String(e.id));
      e.players = r && Array.isArray(r.participants)
        ? r.participants.filter((p) => p && !p.removed).map((p) => {
          const o = {};
          if (p.steamId) o.id = String(p.steamId);
          if (p.name) o.name = String(p.name);
          if (typeof p.team === 'number') o.team = p.team;
          if (p.state) o.state = String(p.state);
          return o;
        })
        : [];
    }
  }
  // Which events have already reported a participant the game had not named yet — once per run,
  // because the poll repeats every few seconds.
  const namelessSaid = new Set();
  // Per event, the participants who signed up before the game had a name for them, by id -- so the
  // poll where the name arrives still announces them. See `eventPass`.
  const namelessWaiting = new Map();

  // Which events have already had their "sign-ups are open" line this cycle. Cleared for an
  // event the moment it is seen RUNNING, which is the only unambiguous end of a sign-up phase.
  const openSaid = new Set();
  // `lastPollError` is a code (`no_answer`, `no_cargo_list`) the screen translates; `lastPollDetail`
  // is the bridge's own refusal, when it gave one.
  let lastPollError = '';
  let lastPollDetail = '';
  let lastCargoUnplaceable = 0;

  /** A crate's sector and position for a sentence. */
  const cargoVars = async (c, said) => {
    // The first position the row published: a sentence wants a place, not a provenance.
    const p = pointsOf(c)[0] || [];
    const sector = await sectorAt({ x: p[0], y: p[1] });
    // Kept on the crate, so the Activity screen can say where a drop it is following is.
    if (said && sector) said.sector = sector;
    return {
      sector,
      x: coord(p[0]),
      y: coord(p[1]),
    };
  };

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

  // ── one crate is one crate, and the payload carries no id to say so ──────────────────────────
  //
  // Identity is PROXIMITY, not a string: a row belongs to a crate already followed when the two
  // share a published position within `MATCH_CM` (25 m), paired one-to-one and nearest-first, and
  // a crate remembers up to `MAX_POINTS` positions, so a reading that flips between its two
  // sources still matches. Two drops within 25 m with one missing from a reply can cost one missed
  // line, never a repeated one. An admin re-aiming a falling crate costs one "gone" and one "landed".
  const MATCH_CM = 2500;
  const MATCH_CM2 = MATCH_CM * MATCH_CM;
  /** How many distinct positions one crate is remembered by. Two sources plus room to move. */
  const MAX_POINTS = 4;

  /** Smallest squared distance between any point of `a` and any of `b`, or `null` if either is empty. */
  const closeness = (a, b) => {
    let best = null;
    for (const p of a) {
      for (const q of b) {
        const dx = p[0] - q[0];
        const dy = p[1] - q[1];
        const d = dx * dx + dy * dy;
        if (best === null || d < best) best = d;
      }
    }
    return best;
  };

  /** The points a crate is remembered by: this reading's, then the older ones it does not repeat. */
  const rememberPoints = (fresh, old) => {
    const out = fresh.slice();
    for (const p of (old || [])) {
      if (out.length >= MAX_POINTS) break;
      if (out.some((q) => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 <= MATCH_CM2)) continue;
      out.push(p);
    }
    return out;
  };

  /**
   * Pair this poll's rows against the crates already followed: greedy, closest first, one-to-one.
   * `tOf[i]` is the row bound to tracked crate `i` and `rOf[j]` the crate bound to row `j` (or -1).
   */
  const pairUp = (tracked, rows) => {
    const tOf = new Array(tracked.length).fill(-1);
    const rOf = new Array(rows.length).fill(-1);
    const cand = [];
    for (let i = 0; i < tracked.length; i++) {
      for (let j = 0; j < rows.length; j++) {
        // A class is the one thing about a crate that cannot drift, so it is a hard gate rather
        // than part of the distance: a `BP_Cargo_C` is never the `BP_DropZoneCargo_C` beside it,
        // however close they land.
        if (tracked[i].cls !== rows[j].cls) continue;
        const d = closeness(tracked[i].points, rows[j].points);
        if (d === null || d > MATCH_CM2) continue;
        cand.push([d, i, j]);
      }
    }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, i, j] of cand) {
      if (tOf[i] >= 0 || rOf[j] >= 0) continue;
      tOf[i] = j;
      rOf[j] = i;
    }
    return { tOf, rOf };
  };

  // ── a crate has a life, and it only goes forward ─────────────────────────────────────────────
  //
  // `air` until it lands, `down` from the first `landed:true`, then gone; each line at most once
  // per crate. "Gone" needs `GONE_POLLS` complete readings in a row without the crate (about
  // twenty seconds): one reply that missed it says nothing.
  const GONE_POLLS = 4;

  /**
   * A crate that has blown up stays in the list for minutes: landed, flare out and no live position
   * for `END_READINGS` readings in a row is the explosion. One reading alone is not.
   */
  const END_READINGS = 2;
  const blownUp = (row) => !!row && row.landed === true && row.flare === false
    && !Number.isFinite(Number(row.actorX)) && row.positionKnown !== false;

  /** `air`, `down`, or the previous phase when this reading does not say. Never back from `down`. */
  const phaseOf = (row, prev) => {
    if (prev === 'down') return 'down';
    if (row && row.landed === true) return 'down';
    if (row && row.landed === false) return 'air';
    return prev || null;
  };

  /**
   * A crate still in the air that matched nothing, and a row of its class that matched nothing,
   * are the same crate: an admin can re-aim a falling crate anywhere. A crate already down never
   * moves, so a new drop beside a landed one is still news.
   */
  const adoptMoved = (tracked, rows, tOf, rOf) => {
    const cand = [];
    for (let i = 0; i < tracked.length; i++) {
      if (tOf[i] >= 0 || tracked[i].phase === 'down') continue;
      for (let j = 0; j < rows.length; j++) {
        if (rOf[j] >= 0 || tracked[i].cls !== rows[j].cls) continue;
        cand.push([closeness(tracked[i].points, rows[j].points), i, j]);
      }
    }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, i, j] of cand) {
      if (tOf[i] >= 0 || rOf[j] >= 0) continue;
      tOf[i] = j;
      rOf[j] = i;
    }
  };

  /**
   * Which location each row of the event list is, as `[key, row]` pairs. `class` is a KIND of event
   * shared by every location of that kind, so a location is its class plus `locationName`, and a
   * pair at one place (one above the other) is remembered in `twins` and keyed by height as well.
   * A row with no `locationName` is left out; `eventPass` carries its last state.
   */
  const twins = new Set();
  function eventRows(list) {
    const place = (e) => `${e.class}|${e.locationName}`;
    const counts = new Map();
    for (const e of list) {
      if (e && e.class && e.locationName) counts.set(place(e), (counts.get(place(e)) || 0) + 1);
    }
    for (const [k, n] of counts) if (n > 1) twins.add(k);
    const out = [];
    const seen = new Set();
    for (const e of list) {
      if (!e || !e.class || !e.locationName) continue;
      let key = place(e);
      if (twins.has(key)) {
        if (typeof e.z !== 'number' || !Number.isFinite(e.z)) continue;
        key += `|${Math.round(e.z / 100)}`;
      }
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([key, e]);
    }
    return out;
  }

  /**
   * One reading of the bridge's competitive-event list, diffed against the previous poll.
   *
   * `state` is never the trigger: it reads "announced" on every idle location. `running` is the
   * decidable fact. An event whose `name` has not resolved is skipped, never announced by class.
   */
  async function eventPass(list, last, quiet) {
    const s = cfg.events;
    if (!s.enabled || !Array.isArray(list)) return last;
    // Nobody online: the reading was made only to take a baseline, so one that exists is kept as it
    // is -- a sign-up nobody could hear about is still news to the first player who logs in.
    if (quiet && last) return last;
    const now = new Map(eventRows(list));
    if (!last) return now;                        // baseline: never announce the first reading

    const varsOf = async (e, extra) => Object.assign({
      event: e.name || '',
      location: e.locationName || '',
      sector: await sectorAt(e),
      registered: Number.isFinite(Number(e.registered)) ? Number(e.registered) : '',
      participants: Number.isFinite(Number(e.participants)) ? Number(e.participants) : '',
      teams: Number.isFinite(Number(e.teams)) ? Number(e.teams) : '',
      x: coord(e.x),
      y: coord(e.y),
    }, extra || {});

    for (const [id, e] of now) {
      const was = last.get(id);
      // No name yet: say nothing this poll and keep the last NAMED reading as the state, so a start
      // during that poll is not compared away before there are words to say it with.
      if (!e.name) { if (was) now.set(id, was); continue; }
      // Absent is not false: the bridge omits `running` when it could not read it, and an omitted
      // count is not zero people.
      const runKnown = typeof e.running === 'boolean';
      // `typeof`, not `Number()`: `Number(null)` is 0, and a null would then read as nobody signed
      // up rather than as a count that did not arrive.
      const regKnown = typeof e.registered === 'number' && Number.isFinite(e.registered);
      const reg = regKnown ? Number(e.registered) : 0;
      const run = e.running === true;

      // Whether the bridge answers the participant question at all, whatever the owner's switch.
      if (Array.isArray(e.players)) eventPlayersSeen = true;

      if (!was) {
        // A location first met mid-session is not news: it may have been filling for minutes.
        if (reg > 0 || run) openSaid.add(id);
        continue;
      }

      // The previous reading has a known-ness too: a gap remembered from it is not "nobody", and a
      // comparison against it is skipped below.
      const wasRegKnown = typeof was.registered === 'number' && Number.isFinite(was.registered);
      const wasRunKnown = typeof was.running === 'boolean';
      const wasReg = wasRegKnown ? Number(was.registered) : 0;
      const wasRun = was.running === true;

      // Sign-ups open on an INCREASE, once per cycle: whether the game clears the list between rounds
      // is not known, and an increase is right either way; `openSaid` stops the repeat. One line per
      // person, read out of `players` and nothing else (absent means the question was not asked).
      // The previous `players` is compared only when it really was a list, so a failed read does
      // not announce everybody in the event again.
      const wasPlayers = Array.isArray(was.players) ? was.players : null;
      if (s.announceJoin && Array.isArray(e.players) && wasPlayers) {
        const before = new Set(wasPlayers
          .map((p) => String((p && (p.id || p.name)) || '')));
        // A name that arrives a poll late is still that person's join: a nameless participant waits
        // by id in `namelessWaiting`.
        const pend = namelessWaiting.get(id) || new Set();
        const present = new Set();
        for (const p of e.players) {
          const key = String((p && (p.id || p.name)) || '');
          if (key) present.add(key);
          const waiting = pend.has(key);
          if (!key || (before.has(key) && !waiting)) continue;
          // A participant with no name cannot be read out in chat, but the owner is told once per
          // event per run, at warn, so a silent feed is not mistaken for a broken one.
          if (!p.name) {
            pend.add(key);
            if (!namelessSaid.has(id)) {
              namelessSaid.add(id);
              // The sign-up count still moves, so "how many are signed up" works; the player is
              // announced as soon as the game names them. Nothing is wrong with the switches.
              log.warn(`[more-chat-messages] a sign-up for "${e.name || id}" has no player name yet; `
                + 'it is announced once it has one.');
            }
            continue;
          }
          pend.delete(key);
          say('event', s, 'joinMessage', await varsOf(e, { player: p.name }));
        }
        // Somebody who left before the game named them is nobody to announce later.
        for (const k of [...pend]) if (!present.has(k)) pend.delete(k);
        if (pend.size) namelessWaiting.set(id, pend); else namelessWaiting.delete(id);
      }

      // Carry every unknown field forward (`players`, `running`, `registered`): a gap remembered AS
      // a state makes the next complete reading a comparison against nothing.
      if (!Array.isArray(e.players) && wasPlayers) {
        now.set(id, Object.assign({}, e, { players: wasPlayers }));
      }
      if (!runKnown || !regKnown) {
        now.set(id, Object.assign({}, now.get(id), {
          running: runKnown ? e.running : was.running,
          registered: regKnown ? e.registered : was.registered,
        }));
        continue;
      }

      // ...and a complete reading compared against one with a gap is not a comparison: it is the
      // baseline instead.
      if (!wasRunKnown || !wasRegKnown) {
        if (reg > 0 || run) openSaid.add(id);
        continue;
      }

      const ended = !run && wasRun;
      if (ended) openSaid.delete(id);
      if (s.announceOpen && !run && !ended && reg > wasReg && !openSaid.has(id)) {
        openSaid.add(id);
        say('event', s, 'openMessage', await varsOf(e));
      } else if (s.announceCount && reg !== wasReg && reg > 0 && !run) {
        say('event', s, 'countMessage', await varsOf(e));
      }

      if (s.announceStart && run && !wasRun) say('event', s, 'startMessage', await varsOf(e));
      else if (s.announceEnd && !run && wasRun) say('event', s, 'endMessage', await varsOf(e));
      else if (run && !wasRun) skip('event', s, 'startMessage', 'off', e.name);
      else if (!run && wasRun) skip('event', s, 'endMessage', 'off', e.name);
    }
    // A location this reply did not name has not gone away (the locations are placed in the
    // level), so its last state is kept.
    for (const [id, was] of last) if (!now.has(id)) now.set(id, was);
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
