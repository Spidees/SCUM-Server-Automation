'use strict';

/**
 * Chat Commands & Kits: custom chat commands (a reply and/or admin actions, with {tokens}, cost,
 * cooldown and allow/deny), a welcome line, and kits of items and vehicles, free or paid, on join or
 * by command. Nothing is charged and no claim is spent when nothing could be delivered. Every line a
 * player reads is editable, in any language. Runs through the SSA Bridge.
 */

const tokens = require('./lib/tokens');
const wallet = require('./lib/wallet');
const gates = require('./lib/gates');
const delivery = require('./lib/delivery');
const commands = require('./lib/commands');
const discord = require('./lib/discord');
const routes = require('./lib/routes');
const vote = require('./lib/vote');
const votePanel = require('./lib/vote-panel');

const DEFAULT_ITEM_CMD = '#SpawnItem {item} {count} Location {steamid}';
const DEFAULT_VEH_CMD  = '#SpawnVehicle {code} {count} Location {steamid}';
// A container filled with {fill}. No Location arg: it spawns on whoever runs it, so it runs through
// the target player. {sets} is the game's count of sets, and 0 fills the container to the top.
const DEFAULT_INV_CMD  = '#SpawnInventoryFullOf {container} {sets} {fill}';
// A template with no count (the default of earlier versions) gets {sets} after the container when
// read: the game now makes nothing without it. Anything else in an owner's template stays.
const NO_COUNT_INV_CMD = /^(\s*#?\s*SpawnInventoryFullOf\s+\{container\})(\s+\{fill\})/i;
const invCmd = (t) => (!t ? DEFAULT_INV_CMD : String(t).replace(NO_COUNT_INV_CMD, '$1 {sets}$2'));
const DEFAULT_CHANNEL  = 'local';   // channels that reliably show to ONE targeted player

// The system messages, editable in config. Tokens: {player} {pack} {cmd} {h} {left} {cost} {currency}
// and every rich token; `insufficient` adds {have} (the balance decided on), {pool} (which balance)
// and {asof} (set when only the last save answered).
// Each key is also in the plugin's locale files, so an unchanged message reaches each player in their
// language. `DEFAULT_MSG` is this table read through `ENGLISH`, which answers every key in English.
function messageTable(host, lang) {
  if (!host.i18n) return null;
  return {
    // `{left}` is the wait in words; `{h}` (whole hours, rounded up) still works in older messages.
    cooldown: host.i18n.t('pl.commands-kits.default.messages.cooldown', 'You already used {pack}. Try again in {left}.', lang),
    alreadyClaimed: host.i18n.t('pl.commands-kits.default.messages.alreadyClaimed', 'You already claimed {pack}.', lang),
    groupLocked: host.i18n.t('pl.commands-kits.default.messages.groupLocked', 'You already picked from this set — {pack} is locked.', lang),
    maxClaims: host.i18n.t('pl.commands-kits.default.messages.maxClaims', 'You have reached the limit for {pack}.', lang),
    notAllowed: host.i18n.t('pl.commands-kits.default.messages.notAllowed', "You can't use {pack}.", lang),
    // The one refusal a player can act on, so it says what to do.
    notLinked: host.i18n.t('pl.commands-kits.default.messages.notLinked', '{pack} is for linked players — link your SCUM character to Discord on the Field Console, then try again.', lang),
    insufficient: host.i18n.t('pl.commands-kits.default.messages.insufficient', "You can't afford {pack} ({cost} {currency}) — your {pool} has {have}{asof}.", lang),
    notInGame: host.i18n.t('pl.commands-kits.default.messages.notInGame', 'Get fully spawned in first, then try again.', lang),
    // The in-flight lock answers instead of staying silent, so a player does not think it broke.
    inflight: host.i18n.t('pl.commands-kits.default.messages.inflight', 'That one is already on its way to you — give it a moment.', lang),
    spawnFailed: host.i18n.t('pl.commands-kits.default.messages.spawnFailed', "Couldn't deliver {pack} right now — nothing was taken. Try again.", lang),
    // An empty kit: said so, and neither claim nor cooldown is spent.
    emptyKit: host.i18n.t('pl.commands-kits.default.messages.emptyKit', '{pack} is not ready yet — an admin still has to put something in it. Nothing was taken.', lang),
    // A partial delivery is charged in full (a kit has one price). {missing} names what did not arrive
    // through the item resolver, never as a raw code.
    partial: host.i18n.t('pl.commands-kits.default.messages.partial', '⚠ Part of {pack} could not be delivered ({missing}). Tell an admin — you were charged in full.', lang),
    // The charge comes after delivery: a refused one did not happen, an unconfirmed one may have.
    partialUnpaid: host.i18n.t('pl.commands-kits.default.messages.partialUnpaid', '⚠ Part of {pack} could not be delivered ({missing}), and the payment did not go through either — nothing was taken. Tell an admin.', lang),
    partialUnknown: host.i18n.t('pl.commands-kits.default.messages.partialUnknown', '⚠ Part of {pack} could not be delivered ({missing}), and the server could not confirm your payment. Check your balance and show an admin this message.', lang),
    // The game refused the spawn (usually a code a game update moved); nothing is charged.
    spawnRefused: host.i18n.t('pl.commands-kits.default.messages.spawnRefused', "The server refused to create {pack} — its spawn code looks out of date. Nothing was taken; please tell an admin.", lang),
    // The live player list was cut, so the balance could not be checked: refused, not charged.
    listCut: host.i18n.t('pl.commands-kits.default.messages.listCut', '⏳ The server could not give a complete list of who is online, so your balance could not be checked. Nothing was taken — try again in a moment.', lang),
    // {window} always names which clock the window is on, the server's or the game's.
    closed: host.i18n.t('pl.commands-kits.default.messages.closed', '⏳ {pack} is not available right now — {window}', lang),
    // A game-clock window is its own line: the game clock runs at the server's speed, so its
    // {window} also says what time it is in game now.
    closedGame: host.i18n.t('pl.commands-kits.default.messages.closedGame', '⏳ {pack} is not available at this time of day in game — {window}', lang),

    // The words inside those sentences ({pool}, {asof}, {currency}, {window}), editable like them.
    poolMoney: host.i18n.t('pl.commands-kits.default.messages.poolMoney', 'bank account', lang),
    poolGold: host.i18n.t('pl.commands-kits.default.messages.poolGold', 'gold balance', lang),
    poolFame: host.i18n.t('pl.commands-kits.default.messages.poolFame', 'fame', lang),
    // Starts with a space on purpose: it is glued onto `{have}` and is empty when the game answered.
    asofSave: host.i18n.t('pl.commands-kits.default.messages.asofSave', ' — that is your balance as of the last server save, so try again shortly', lang),
    curMoney: host.i18n.t('pl.commands-kits.default.messages.curMoney', 'money', lang),
    curGold: host.i18n.t('pl.commands-kits.default.messages.curGold', 'gold', lang),
    curFame: host.i18n.t('pl.commands-kits.default.messages.curFame', 'fame', lang),
    curFree: host.i18n.t('pl.commands-kits.default.messages.curFree', 'free', lang),
    // `{window}` for `closedGame`; `{speed}` is empty when the game day's speed is unknown.
    windowGame: host.i18n.t('pl.commands-kits.default.messages.windowGame', 'it is available {from}–{to} in GAME time; it is {now} in game now{speed}', lang),
    windowGameSpeed: host.i18n.t('pl.commands-kits.default.messages.windowGameSpeed', ' ({speed} game hours per real hour)', lang),
    // `{window}` for `closed` on a manager too old to evaluate a wall-clock window at all.
    windowNeedsUpdate: host.i18n.t('pl.commands-kits.default.messages.windowNeedsUpdate', 'time windows need a newer manager, so this is switched off until an admin updates it', lang),

    // The Discord claim panel, read privately by the player who pressed the button, in their language.
    discordLink: host.i18n.t('pl.commands-kits.default.messages.discordLink', '⚠️ Link your SCUM character to Discord first (on the Field Console), then try again.', lang),
    discordNone: host.i18n.t('pl.commands-kits.default.messages.discordNone', 'No kits are available from Discord right now.', lang),
    discordPick: host.i18n.t('pl.commands-kits.default.messages.discordPick', 'Pick a kit:', lang),
    discordChoose: host.i18n.t('pl.commands-kits.default.messages.discordChoose', 'Choose a kit', lang),
    discordFree: host.i18n.t('pl.commands-kits.default.messages.discordFree', 'Free', lang),
    discordStale: host.i18n.t('pl.commands-kits.default.messages.discordStale', '🔄 The kit list changed, so nothing was claimed. Open the menu again.', lang),
    discordOffline: host.i18n.t('pl.commands-kits.default.messages.discordOffline', '🔌 You need to be online in game to receive a kit.', lang),
    discordDelivering: host.i18n.t('pl.commands-kits.default.messages.discordDelivering', '⏳ Delivering…', lang),
    discordDone: host.i18n.t('pl.commands-kits.default.messages.discordDone', '✅ **{pack}** is on its way — check your inventory.', lang),
    discordFailed: host.i18n.t('pl.commands-kits.default.messages.discordFailed', 'That could not be claimed right now.', lang),
    discordError: host.i18n.t('pl.commands-kits.default.messages.discordError', 'Something went wrong.', lang),
    // The short reason under a kit in the menu (a dropdown row is a hundred characters).
    discordNotAllowed: host.i18n.t('pl.commands-kits.default.messages.discordNotAllowed', 'not available to you', lang),
    discordGroupLocked: host.i18n.t('pl.commands-kits.default.messages.discordGroupLocked', 'you already picked another from this group', lang),
    discordMaxClaims: host.i18n.t('pl.commands-kits.default.messages.discordMaxClaims', 'claim limit reached', lang),
    discordCooldown: host.i18n.t('pl.commands-kits.default.messages.discordCooldown', 'on cooldown — {left} left', lang),
    discordAlreadyClaimed: host.i18n.t('pl.commands-kits.default.messages.discordAlreadyClaimed', 'already claimed', lang),
    discordNotLinked: host.i18n.t('pl.commands-kits.default.messages.discordNotLinked', 'for linked players only', lang),
    discordInflight: host.i18n.t('pl.commands-kits.default.messages.discordInflight', 'already on its way to you', lang),
    discordClosed: host.i18n.t('pl.commands-kits.default.messages.discordClosed', 'not available right now — {window}', lang),
    discordClosedGame: host.i18n.t('pl.commands-kits.default.messages.discordClosedGame', 'not at this time of day in game — {window}', lang),
    discordUnavailable: host.i18n.t('pl.commands-kits.default.messages.discordUnavailable', 'not available right now', lang),
    voteNeeded: host.i18n.t('pl.commands-kits.default.messages.voteNeeded', 'Vote for {server} first: {votelink}, then type {prefix}{cmd} again.', lang),
    voteTaken: host.i18n.t('pl.commands-kits.default.messages.voteTaken', 'You already took the reward for your last vote. You can vote again in {left}: {votelink}', lang),
    voteUnreachable: host.i18n.t('pl.commands-kits.default.messages.voteUnreachable', 'scumsa.com could not check your vote right now. Nothing was taken, try again in a minute.', lang),
    voteOff: host.i18n.t('pl.commands-kits.default.messages.voteOff', 'Vote rewards are not set up on this server yet. Tell an admin.', lang),
  };
}

// The host every table here is read through when no language is involved: each key answers its English.
const ENGLISH = { i18n: { t: (key, english) => english } };
const DEFAULT_MSG = Object.assign({}, messageTable(ENGLISH));
// Which screen section each message belongs on. The panel draws the sections in this order and
// anything not named here lands in the first one, so a key added later still gets a field.
const MSG_GROUPS = {
  words: ['poolMoney', 'poolGold', 'poolFame', 'asofSave', 'curMoney', 'curGold', 'curFame', 'curFree',
    'windowGame', 'windowGameSpeed', 'windowNeedsUpdate'],
  discord: Object.keys(DEFAULT_MSG).filter((k) => /^discord[A-Z]/.test(k)),
  vote: ['voteNeeded', 'voteTaken', 'voteUnreachable', 'voteOff'],
};

// The shipped welcome line, command replies and example kit messages. Saved in the config in English;
// while a field still holds it, each player reads it in their language. The first edit makes it the
// owner's own.
function shippedTable(host, lang) {
  if (!host.i18n) return null;
  return {
    welcome: host.i18n.t('pl.commands-kits.default.welcome.message', 'Welcome to {server}, {player}!\nThere are {online}/{maxplayers} players online. Type /info for details.', lang),
    cmdInfo: host.i18n.t('pl.commands-kits.default.commands.info', 'Welcome, {player}!\nPlayers online: {online}/{maxplayers}\nType /rules to read the server rules.', lang),
    cmdDiscord: host.i18n.t('pl.commands-kits.default.commands.discord', 'Join our Discord: discord.gg/yourserver', lang),
    cmdRules: host.i18n.t('pl.commands-kits.default.commands.rules', 'Server rules:\n1) No cheating\n2) Be respectful\n3) Have fun!', lang),
    cmdPing: host.i18n.t('pl.commands-kits.default.commands.ping', 'Your ping: {ping} ms', lang),
    packWelcome: host.i18n.t('pl.commands-kits.default.packs.welcome', 'Welcome to {server}, {player}! Enjoy your starter pack.', lang),
    packDaily: host.i18n.t('pl.commands-kits.default.packs.daily', "Here's your daily kit, {player}! Come back in 24h.", lang),
    cmdVote: host.i18n.t('pl.commands-kits.default.commands.vote', 'Vote for {server}: {votelink}\nThen type {prefix}{rewardcmd} to get your reward.', lang),
    packVote: host.i18n.t('pl.commands-kits.default.packs.vote', 'Thanks for voting, {player}! Here is your reward.', lang),
  };
}
const SHIPPED = shippedTable(ENGLISH);

// The words a wait, a play time and a window sentence are built from, in the reader's language
// (the manager's own window sentence is English). `{zone}` is the time zone's own name.
function gameWords(host, lang) {
  if (!host.i18n) return null;
  return {
    dh: host.i18n.t('pl.commands-kits.game.dur.dh', '{d}d {h}h', lang),
    d: host.i18n.t('pl.commands-kits.game.dur.d', '{d}d', lang),
    hm: host.i18n.t('pl.commands-kits.game.dur.hm', '{h}h {m}m', lang),
    h: host.i18n.t('pl.commands-kits.game.dur.h', '{h}h', lang),
    m: host.i18n.t('pl.commands-kits.game.dur.m', '{m}m', lang),
    s: host.i18n.t('pl.commands-kits.game.dur.s', '{s}s', lang),
    days: [
      host.i18n.t('pl.commands-kits.day.mon', 'Mon', lang),
      host.i18n.t('pl.commands-kits.day.tue', 'Tue', lang),
      host.i18n.t('pl.commands-kits.day.wed', 'Wed', lang),
      host.i18n.t('pl.commands-kits.day.thu', 'Thu', lang),
      host.i18n.t('pl.commands-kits.day.fri', 'Fri', lang),
      host.i18n.t('pl.commands-kits.day.sat', 'Sat', lang),
      host.i18n.t('pl.commands-kits.day.sun', 'Sun', lang),
    ],
    everyDay: host.i18n.t('pl.commands-kits.game.everyDay', 'every day', lang),
    pastMidnight: host.i18n.t('pl.commands-kits.game.pastMidnight', '(past midnight)', lang),
    windowServer: host.i18n.t('pl.commands-kits.game.windowServer', "it is available {when} on the server's real clock ({zone}), not in-game time", lang),
    windowServerIn: host.i18n.t('pl.commands-kits.game.windowServerIn', "it is available {when} on the server's real clock ({zone}), not in-game time; that is in {wait}", lang),
    windowUnreadable: host.i18n.t('pl.commands-kits.game.windowUnreadable', 'its time window cannot be read, so it is closed until an admin fixes it', lang),
    zoneLocal: host.i18n.t('pl.commands-kits.game.zoneLocal', 'local time', lang),
  };
}
const GAME_EN = gameWords(ENGLISH);

// The shipped configuration, kept here as the floor: a config file that could not be read comes back
// `{}` and must still draw a complete admin tab. `payload/config.json` must stay equal to it.
// Merged by key presence, never truthiness: `"commands": []` is an owner who deleted every command.
const DEFAULTS = {
  // The main switch (the frame's master row). A config without the key is on.
  enabled: true,
  joinDelaySeconds: 0,
  commandPrefix: '/',
  replyChannel: DEFAULT_CHANNEL,
  // false in a config saved before the per-item "Default" existed: its stored 'local' is then the old seed and
  // follows replyChannel. The panel saves true, after which an item's own 'local' is the owner's choice.
  ownChannels: false,
  itemSpawnCmd: DEFAULT_ITEM_CMD,
  vehicleSpawnCmd: DEFAULT_VEH_CMD,
  invSpawnCmd: DEFAULT_INV_CMD,
  spawnGapMs: 180,
  spawnTries: 3,
  messages: {},
  welcome: {
    enabled: true,
    channel: '',
    message: SHIPPED.welcome,
    messageI18n: {},
  },
  // What ships on must be true at once: `/discord` (a placeholder link) and the two empty example kits
  // ship off; `/info` and `/rules` ship on.
  commands: [
    { name: 'info', enabled: true, channel: '', broadcast: false, cooldownHours: 0, requireLinked: false, cost: { currency: 'free', amount: 0 }, allow: [], deny: [], actions: [],
      response: SHIPPED.cmdInfo, responseI18n: {} },
    { name: 'discord', enabled: false, channel: '', broadcast: false, cooldownHours: 0, requireLinked: false, cost: { currency: 'free', amount: 0 }, allow: [], deny: [], actions: [],
      response: SHIPPED.cmdDiscord, responseI18n: {} },
    { name: 'rules', enabled: true, channel: '', broadcast: false, cooldownHours: 0, requireLinked: false, cost: { currency: 'free', amount: 0 }, allow: [], deny: [], actions: [],
      response: SHIPPED.cmdRules, responseI18n: {} },
    // An example of a live token; a config that has its own `commands` list never gets it.
    { name: 'ping', enabled: true, channel: '', broadcast: false, cooldownHours: 0, requireLinked: false, cost: { currency: 'free', amount: 0 }, allow: [], deny: [], actions: [],
      response: SHIPPED.cmdPing, responseI18n: {} },
    { name: 'vote', enabled: false, channel: '', broadcast: false, cooldownHours: 0, requireLinked: false, cost: { currency: 'free', amount: 0 }, allow: [], deny: [], actions: [],
      response: SHIPPED.cmdVote, responseI18n: {} },
  ],
  packs: [
    { id: 'welcome', name: 'Welcome Pack', enabled: false, trigger: 'welcome', command: '', cooldownHours: 0, requireLinked: false, maxClaims: 0, group: '',
      cost: { currency: 'free', amount: 0 }, allow: [], deny: [], items: [], vehicles: [], actions: [], replyChannel: '',
      message: SHIPPED.packWelcome, messageI18n: {} },
    { id: 'daily', name: 'Daily Kit', enabled: false, trigger: 'command', command: 'daily', cooldownHours: 24, requireLinked: false, maxClaims: 0, group: '',
      cost: { currency: 'free', amount: 0 }, allow: [], deny: [], items: [], vehicles: [], actions: [], replyChannel: '',
      message: SHIPPED.packDaily, messageI18n: {} },
    { id: 'vote', name: 'Vote Reward', enabled: false, trigger: 'command', command: 'reward', requireVote: true, cooldownHours: 0, requireLinked: false, maxClaims: 0, group: '',
      cost: { currency: 'free', amount: 0 }, allow: [], deny: [], items: [], vehicles: [], actions: [], replyChannel: '',
      message: SHIPPED.packVote, messageI18n: {} },
  ],
  // The look keys are blank in an owner's older config, which draws the panel as it always looked.
  discord: { channelId: '', buttonLabel: '', title: '', description: '', color: '', image: '', thumbnail: '' },
  // `link` is the owner's own address for {votelink}; blank uses the one scumsa.com gives.
  vote: {
    link: '', site: 'https://scumsa.com',
    panel: { channelId: '', title: '', description: '', voteLabel: '', claimLabel: '', claimButton: true, showCount: true, color: '', image: '', thumbnail: '' },
  },
};
const cloneDefault = (k) => JSON.parse(JSON.stringify(DEFAULTS[k]));
function withDefaults(raw) {
  const c = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const out = {};
  for (const k of Object.keys(DEFAULTS)) out[k] = Object.prototype.hasOwnProperty.call(c, k) ? c[k] : cloneDefault(k);
  for (const k of Object.keys(c)) if (!(k in out)) out[k] = c[k];
  return out;
}

module.exports = {
  async register(host) {
    const offs = [];
    const clear = () => { while (offs.length) { try { offs.pop()(); } catch { /* ignore */ } } };
    // SECURITY: one claim per resource per player in flight at a time. `recordUse` lands only after
    // delivery, so without this a repeat mid-delivery could double-claim or skip a cooldown.
    const inFlight = new Set();
    // Never the raw file: the shipped floor is merged in (see DEFAULTS).
    const cfg = () => withDefaults(host.config.get());
    const packId = (p, i) => String((p && (p.id || p.command || p.name)) || ('pack' + i));
    // A refused pack and a failed charge are warnings of this plugin's own kinds (the owner routes or mutes them on
    // Settings -> Notifications, with a timeline row) on a manager that has kinds, and admin.alert on an older one.
    const kinds = {};
    try {
      if (typeof host.notify.kind === 'function' && host.timeline && typeof host.timeline.add === 'function') {
        for (const s of [
          { id: 'spawn-refused', title: 'Pack delivered nothing', describe: 'The game refused every spawn in a pack; nobody was charged.' },
          { id: 'charge-failed', title: 'Charge failed', describe: 'A player got a pack or command whose charge failed or was not confirmed.' },
          { id: 'vote-key', title: 'Vote API key rejected', describe: 'scumsa.com refused the vote API key, so vote kits are not given until it is replaced.' },
        ]) { const k = host.notify.kind(s); if (k && k.ok) kinds[s.id] = k; }
      }
    } catch (e) { /* an older manager: admin.alert below */ }
    const adminAlert = (id, message) => {
      if (!kinds[id]) { try { host.notify('admin.alert', { message, severity: 'warning' }); } catch (e) { /* optional */ } return; }
      try { kinds[id].send({ description: message }); } catch (e) { /* the bus is down */ }
      try { if (host.timeline && typeof host.timeline.add === 'function') host.timeline.add({ severity: 'warn', message }); } catch (e) { /* optional */ }
    };

    // ── channels ──────────────────────────────────────────────────────────────
    // The five channels the bridge accepts for a chat line; anything else falls back to the default.
    const TARGET_OK = { local: 1, global: 1, squad: 1, admin: 1, server: 1 };
    const safeChannel = (ch) => (ch && TARGET_OK[ch]) ? ch : DEFAULT_CHANNEL;
    // An item's own channel, or null when it has none and follows the default reply channel. A stored
    // 'local' in a config the panel has not saved since "Default" existed is the old seed, not a choice.
    const ownChannel = (obj, c) => {
      const v = obj && (obj.channel || obj.replyChannel);
      if (!v || !TARGET_OK[v]) return null;
      return (v === DEFAULT_CHANNEL && c.ownChannels !== true) ? null : v;
    };
    const replyChannelFor = (obj) => { const c = cfg(); return ownChannel(obj, c) || safeChannel(c.replyChannel); };
    // ── player languages ──────────────────────────────────────────────────────
    // A text is a config pair: the owner's field and its `…I18n` sibling. One reader gets their
    // language's variant, else the built-in translation while the field is still the shipped English,
    // else the field as written. Without `host.i18n` the field goes out as before.
    const serverLang = () => (host.i18n ? host.i18n.serverLang() : null);
    const langOf = (sid) => (host.i18n && sid ? host.i18n.playerLang(String(sid)) : null);
    const tablesByLang = new Map();
    function tablesFor(lang) {
      const code = lang || serverLang();
      if (!code) return null;
      if (!tablesByLang.has(code)) {
        tablesByLang.set(code, { messages: messageTable(host, code), shipped: shippedTable(host, code), words: gameWords(host, code) });
      }
      return tablesByLang.get(code);
    }
    // Shipped English → where its translations live. Matched on the WHOLE text: one changed character
    // makes it the owner's own.
    const SHIPPED_AT = new Map();
    Object.keys(SHIPPED).forEach((k) => SHIPPED_AT.set(SHIPPED[k], ['shipped', k]));
    const nonBlank = (v) => typeof v === 'string' && v.trim() !== '';
    // The text one reader gets out of a config pair. `at` names the built-in text when two keys share
    // one English word ("fame" is a pool and a currency).
    function textFor(value, i18n, lang, at) {
      const base = value == null ? '' : String(value);
      if (!host.i18n) return base;
      const srv = serverLang();
      const code = lang || srv;
      if (code !== srv && i18n && typeof i18n === 'object' && nonBlank(i18n[code])) return i18n[code];
      if (at === undefined) at = SHIPPED_AT.get(base);
      if (at) {
        const t = tablesFor(code);
        const v = t && t[at[0]] ? t[at[0]][at[1]] : null;
        if (nonBlank(v)) return v;
      }
      return base;
    }
    const hasVariant = (i18n) => !!(i18n && typeof i18n === 'object' && Object.keys(i18n).some((k) => nonBlank(i18n[k])));
    /** A system message, for one reader. Blank in the config means the built-in one. */
    const msgText = (key, lang) => {
      const m = cfg().messages || {};
      const own = m[key];
      const builtIn = (!own || own === DEFAULT_MSG[key]) ? ['messages', key] : null;
      return textFor(own || DEFAULT_MSG[key] || '', m[key + 'I18n'], lang, builtIn);
    };
    /** The words a sentence is built out of, in one language. */
    const wordsFor = (lang) => { const t = host.i18n ? tablesFor(lang) : null; return (t && t.words) || GAME_EN; };
    // A line already rendered in its reader's language. On a manager that delivers per language it goes
    // out as a LocText; an older one gets the plain string it always got.
    const dmLine = (sid, line, opts) => host.chat.dm(sid, host.i18n ? { text: line } : line, opts);
    const sendLine = (line, opts) => host.chat.send(host.i18n ? { text: line } : line, opts);
    // `ctx.lang` is how a command context says it can take one.
    const replyLine = (ctx, line, opts) => ctx.reply(host.i18n && ctx.lang ? { text: line } : line, opts);
    const splitLines = (text) => String(text || '').split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.length > 0);
    // The prefix players type, exactly as this plugin sets it on the bridge in `reload()`.
    const chatPrefix = () => { const p = cfg().commandPrefix; return (typeof p === 'string' && p.trim()) ? p.trim() : '/'; };
    // `host.server.status()` is async: {online} comes from the player list, {maxplayers} from a cache.
    let _maxPlayers = null;
    function refreshMax() { try { const p = host.server.status(); if (p && typeof p.then === 'function') p.then((s) => { if (s && s.MaxPlayers != null) _maxPlayers = s.MaxPlayers; }).catch(() => {}); else if (p && p.MaxPlayers != null) _maxPlayers = p.MaxPlayers; } catch { /* ignore */ } }
    function onlineCount() { try { const a = host.players.online(); return Array.isArray(a) ? a.length : null; } catch { return null; } }
    refreshMax();   // populate the cache before the first player message
    const fill = (tpl, vars) => String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
    const pad2 = (n) => String(n).padStart(2, '0');

    // The state more than one part reads or sets, kept here once and reached through `shared`.
    // The world payload, for the temperature. Twenty seconds, the game clock's own cache length.
    let worldAt = 0;
    let worldWas = null;
    let _warnedNoTimeApi = false;
    let gameClockAt = 0;
    let gameClockWas = null;
    let recentDirty = false;
    const shared = {
      get _maxPlayers() { return _maxPlayers; }, set _maxPlayers(v) { _maxPlayers = v; },
      get worldAt() { return worldAt; }, set worldAt(v) { worldAt = v; },
      get worldWas() { return worldWas; }, set worldWas(v) { worldWas = v; },
      get _warnedNoTimeApi() { return _warnedNoTimeApi; }, set _warnedNoTimeApi(v) { _warnedNoTimeApi = v; },
      get gameClockAt() { return gameClockAt; }, set gameClockAt(v) { gameClockAt = v; },
      get gameClockWas() { return gameClockWas; }, set gameClockWas(v) { gameClockWas = v; },
      get spawnQueue() { return spawnQueue; }, set spawnQueue(v) { spawnQueue = v; },
      get spawnBusy() { return spawnBusy; }, set spawnBusy(v) { spawnBusy = v; },
      get currentJob() { return currentJob; }, set currentJob(v) { currentJob = v; },
      get stats() { return stats; }, set stats(v) { stats = v; },
      get recent() { return recent; }, set recent(v) { recent = v; },
      get statsDirty() { return statsDirty; }, set statsDirty(v) { statsDirty = v; },
      get recentDirty() { return recentDirty; }, set recentDirty(v) { recentDirty = v; },
    };

    const {
      affordGate, atOf, charge, cmdOutcome, curWord, isPaid, K, ledger, nameOf, poolEn, reportUnpaid, shortVars,
      WELCOME_MIN_GAP_MS,
    } = wallet.make(host, {
      adminAlert, msgText,
    }, shared);

    const {
      advanceVariant, anyWindowWhy, blockReason, cooldownLeftH, cooldownLeftMs, fmtLeft, GAME_CLOCK_MS, gameClock,
      gameClockCached, gameHHMM, gameWindowOf, gameWindowWhy, NO_GAME_CLOCK, normalizeGameTime, normalizeVariants,
      normalizeWindows, pickVariant, recordUse, resolvePack, VAR_CURSOR, VARIANT_MODES, variantMode, windowWhy,
    } = gates.make(host, {
      atOf, fill, hasVariant, K, ledger, msgText, pad2, wordsFor,
    }, shared);

    const votes = vote.make(host, {
      adminAlert, cfg, chatPrefix, fmtLeft, inFlight, ledger,
    }, shared);

    const {
      nmOf, playerLoc, playerLocNow, playerName, prettyCode, serverLabel, sidOf, substLive, USES_POS,
    } = tokens.make(host, {
      chatPrefix, fill, GAME_CLOCK_MS, GAME_EN, gameClock, ledger, onlineCount, pad2, refreshMax, voteVars: votes.tokenVars, wordsFor,
    }, shared);

    // ── serialized spawn queue ───────────────────────────────────────────────────
    // A burst of claims (many players at once, or a big kit) firing spawns back-to-back overwhelmed the
    // bridge — the game occasionally faulted mid-dispatch ("dispatch faulted") and that item was silently
    // lost. So every spawn now goes through ONE global queue: dispatched one at a time with a small gap,
    // and each command is retried a few times before giving up. Result: no burst, and a transient fault
    // no longer drops an item — the player reliably gets the whole kit.
    const RETRY_BACKOFF_MS = 600;  // wait before a retry
    const clampN = (v, lo, hi, dflt) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt; };
    const spawnGap = () => clampN(cfg().spawnGapMs, 0, 3000, 180);   // throttle between spawns (config-tunable)
    const spawnTries = () => clampN(cfg().spawnTries, 1, 6, 3);      // attempts per spawn (config-tunable)
    function qWait(ms) { return new Promise((res) => host.schedule.after(ms, res)); }
    let spawnQueue = [];
    let spawnBusy = false;
    let currentJob = null;   // the spawn currently being dispatched (for the live queue view)

    // ── activity log + counters (shown live in the panel, styled like the mine-protection log) ──
    let stats = Object.assign({ deliveries: 0, ok: 0, failed: 0 }, host.store.get('ckstats', {}) || {});
    let recent = (host.store.get('recent', []) || []).slice(0, 150);
    // The delivery counters are a tally for the panel, not a record of anything a player paid for
    // (that is the activity log and the ledger, both saved at once). So they are written at most every
    // 30 s and on unload instead of costing a store rewrite per delivery; a crash can lose the last
    // few seconds of the tally and nothing else. `persistStats(true)` writes at once (the reset button).
    let statsDirty = false;

    const {
      deliver, persistStats, runActions, statusSnapshot, touchRecent,
    } = delivery.make(host, {
      adminAlert, advanceVariant, affordGate, cfg, charge, cmdOutcome, curWord, DEFAULT_ITEM_CMD, DEFAULT_VEH_CMD, dmLine, fill,
      invCmd, isPaid, langOf, ledger, msgText, packId, pickVariant, playerLoc, playerLocNow, poolEn, prettyCode,
      qWait, recordUse, replyChannelFor, reportUnpaid, resolvePack, RETRY_BACKOFF_MS, spawnGap, spawnTries,
      splitLines, substLive, textFor, USES_POS,
    }, shared);

    const {
      claimPack, reload,
    } = commands.make(host, {
      affordGate, anyWindowWhy, blockReason, cfg, charge, chatPrefix, clear, cooldownLeftH, cooldownLeftMs, curWord,
      deliver, dmLine, fill, fmtLeft, gameClock, gameClockCached, gameWindowOf, hasVariant, inFlight,
      isPaid, langOf, ledger, msgText, offs, packId, playerLocNow, playerName, recordUse, replyChannelFor, replyLine,
      reportUnpaid, runActions, sendLine, serverLabel, serverLang, shortVars, sidOf, splitLines, substLive, textFor,
      touchRecent, votes, WELCOME_MIN_GAP_MS,
    }, shared);

    const {
      claimDefault, CLAIM_TEXT, D_VOTE, editKept, keep, keptOf, look,
    } = discord.make(host, {
      blockReason, cfg, claimPack, cooldownLeftH, cooldownLeftMs, curWord, dmLine, fill, fmtLeft, gameClock,
      gameWindowOf, gameWindowWhy, isPaid, langOf, msgText, packId, playerName, replyChannelFor, serverLang, sidOf,
      votes, windowWhy,
    }, shared);

    votePanel.make(host, {
      cfg, chatPrefix, claimDefault, CLAIM_TEXT, D_VOTE, editKept, fill, keep, keptOf, look, serverLabel, votes,
    }, shared);

    routes.make(host, {
      atOf, cfg, chatPrefix, claimDefault, clampN, DEFAULT_CHANNEL, DEFAULT_INV_CMD, DEFAULT_ITEM_CMD, DEFAULT_MSG,
      DEFAULT_VEH_CMD, gameClock, gameHHMM, K, ledger, MSG_GROUPS, nameOf, nmOf, NO_GAME_CLOCK, nonBlank,
      normalizeGameTime, normalizeVariants, normalizeWindows, packId, persistStats, playerName, reload, sidOf,
      statusSnapshot, tablesFor, TARGET_OK, VAR_CURSOR, VARIANT_MODES, variantMode, votes,
      // The shipped /vote command and vote kit, for the tab's "Add" buttons on an older config.
      voteTemplates: () => ({
        command: cloneDefault('commands').find((c) => c.name === 'vote') || null,
        pack: cloneDefault('packs').find((p) => p.id === 'vote') || null,
      }),
    }, shared);
  },

  async unregister() { /* auto-cleaned via host unload tracking */ },
};
