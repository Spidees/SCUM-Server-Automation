'use strict';

// Vehicle Rental System: players rent vehicles from Discord or from in-game chat, all admin-configurable.
// Spawn and remove are command templates ({code} {x} {y} {z} {steamid} {vehId}); currency moves with
// #ChangeCurrencyBalance. The rental itself lives in one place (`rent()` / `endRental()`), used by both flows.

const world = require('./lib/world');
const payment = require('./lib/money');
const rentals = require('./lib/rent');
const discord = require('./lib/discord');
const commands = require('./lib/commands');
const routes = require('./lib/routes');

const OPEN = 'vr:open', VEH = 'vr:veh', OPT = 'vr:opt', EXT = 'vr:ext';

function fill(tpl, vars) { return String(tpl || '').replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : ''; }); }
// `w` is the three templates a duration is written with, in the reader's language (`durWords`
// inside `register`); without it, the English this has always written.
const DUR_EN = { min: '{n} min', h: '{h}h', hm: '{h}h {m}m' };
function fmtDur(min, w) {
  w = w || DUR_EN;
  min = Math.max(1, parseInt(min, 10) || 0);
  if (min < 60) return fill(w.min, { n: min });
  const h = Math.floor(min / 60), m = min % 60;
  return m ? fill(w.hm, { h: h, m: m }) : fill(w.h, { h: h });
}
// How long a plan runs: `parseInt(o.minutes, 10) || 60`, so a plan left at 0 means an hour, as it always has.
// Displays use the same rule, so what a player is told matches what the clock runs.
function planMinutes(o) { return parseInt(o && o.minutes, 10) || 60; }
// A price a player reads is `money(o, c)` inside `register`: its unit words are the owner's `texts`.
// Minutes left, as something a player reads at a glance in chat.
function fmtLeft(ms, w) { const m = Math.max(0, Math.round(ms / 60000)); return fmtDur(m || 1, w); }

// SCUM's chat cuts a long line off, and it cuts it off silently — a server with 25 vehicles sent a
// list that ended mid-word and the player had no way to know there was more. Fit what fits, then say
// how much did not. The budget is deliberately conservative; being a little short is harmless,
// being a little long loses the end of the message.
const CHAT_BUDGET = 420;
function fitLines(lines, more) {
  const out = [];
  let used = 0;
  for (const line of lines) {
    if (out.length && used + line.length + 1 > CHAT_BUDGET) break;
    out.push(line);
    used += line.length + 1;
  }
  const left = lines.length - out.length;
  // A template with `{n}` is the whole line, written by the owner; one without it is an older wording and
  // keeps the count in front as a number and sign, since the tail is read in the player's language.
  if (left > 0) {
    const tpl = String(more || '');
    out.push(/\{n\}/.test(tpl) ? tpl.replace(/\{n\}/g, String(left)) : ('… +' + left + (tpl ? ' — ' + tpl : '')));
  }
  return out.join('\n');
}

// Every line a player can be sent, as shipped. `host` is anything with `i18n.t(key, english)`: `EN_TEXTS`
// gives the English that is stored; the real host gives the plugin's own translation per player.
// The `dc*` / `emb*` lines go to Discord in the bot's language and are not keyed.
function textDefaults(host) {
  if (!host.i18n) return textDefaults(EN_TEXTS);
  return {
    confirmed: host.i18n.t('pl.vehicle-rental.default.confirmed', '🚗 {vehicle} is yours for {duration}. Type {cmd}myrent to check the time left.'),
    endingSoon: host.i18n.t('pl.vehicle-rental.default.endingSoon', '⏳ Your {vehicle} rental ends in {left}. Type {cmd}extend to keep it.'),
    ended: host.i18n.t('pl.vehicle-rental.default.ended', '⚠️ Your {vehicle} rental has ended and the vehicle was removed.'),
    returned: host.i18n.t('pl.vehicle-rental.default.returned', '✅ {vehicle} returned. Thanks!'),
    rentUsage: host.i18n.t('pl.vehicle-rental.default.rentUsage', 'Usage: {cmd}rent <number> <plan> — available now:\n{list}'),
    noRentals: host.i18n.t('pl.vehicle-rental.default.noRentals', 'You have no active rentals.'),
    mineLine: host.i18n.t('pl.vehicle-rental.default.mineLine', '{vehicle} — {left} left'),
    extendOk: host.i18n.t('pl.vehicle-rental.default.extendOk', '🔄 Extended. Your {vehicle} now runs for another {duration}.'),
    notAllowedHere: host.i18n.t('pl.vehicle-rental.default.notAllowedHere', '🚫 Renting is not allowed in sector {sector}.'),
    disabled: host.i18n.t('pl.vehicle-rental.default.disabled', '🚧 Vehicle rentals are currently disabled.'),
    // A vehicle or one of its plans an owner switched off on the Fleet screen. It is not listed any
    // more; this is what a player hears who typed its old number, or held an open Discord menu.
    offerOff: host.i18n.t('pl.vehicle-rental.default.offerOff', '🚫 {vehicle} is not offered for rent right now.'),
    // {window} is filled with the manager's own sentence for the window that refused, which
    // always names the clock — a player reading "from 20:00" has no way to know otherwise
    // whether that is the server's evening or the game's.
    closedNow: host.i18n.t('pl.vehicle-rental.default.closedNow', '⏳ {vehicle} is not available right now — {window}'),
    // The ordinary refusals a player meets most (no vehicles, plan asked, return refused), in their language.
    noVehicles: host.i18n.t('pl.vehicle-rental.default.noVehicles', 'No vehicles are available to rent right now.'),
    pickPlan: host.i18n.t('pl.vehicle-rental.default.pickPlan', '{vehicle} — pick a plan: {list}'),
    returnOff: host.i18n.t('pl.vehicle-rental.default.returnOff', 'Returning a vehicle early is turned off on this server.'),
    nothingToReturn: host.i18n.t('pl.vehicle-rental.default.nothingToReturn', '⌛ That rental has already ended, so there is nothing to return.'),
    // A return that cannot be carried out must not be started: with the bridge unreachable, `endRental` would
    // close the row and then fail to remove the vehicle and pay the refund. Refuse before the claim instead.
    returnNoBridge: host.i18n.t('pl.vehicle-rental.default.returnNoBridge', '⚠️ The server can’t take the vehicle back right now. Nothing has changed — try again in a minute.'),
    extendOff: host.i18n.t('pl.vehicle-rental.default.extendOff', 'Extending a rental is turned off on this server.'),
    // A cap a player has reached. It was an English literal, and it is one of the commonest
    // refusals on the plugin's most-used command.
    extendMaxed: host.i18n.t('pl.vehicle-rental.default.extendMaxed', 'This rental has reached the maximum number of extensions ({max}).'),
    // Fragments concatenated onto a reply are read by the player, so they are translated too.
    // refundGone is a note about the VEHICLE: the refund is paid either way.
    refundGone:     host.i18n.t('pl.vehicle-rental.default.refundGone', 'the vehicle was already gone when you handed it back — you were still refunded'),
    refundNoPrice:  host.i18n.t('pl.vehicle-rental.default.refundNoPrice', 'no refund — this rental has no recorded price; tell an admin'),
    refundFailed:   host.i18n.t('pl.vehicle-rental.default.refundFailed', 'the refund could not be paid out — tell an admin'),
    returnStuck:    host.i18n.t('pl.vehicle-rental.default.returnStuck', 'heads up: the vehicle could not be removed — tell an admin'),
    // A command has three outcomes: done, refused, and dispatched with no executor (`confirmed: false`).
    // A refused charge really did not happen; these lines are what an UNCONFIRMED one says instead, each
    // naming what the player can do about it, rather than a flat "you were not charged".
    chargeUnknown:  host.i18n.t('pl.vehicle-rental.default.chargeUnknown', '⚠️ The server could not confirm your payment, so the rental was not started. Check your balance before trying again — if money is missing, show an admin this message.'),
    extendUnknown:  host.i18n.t('pl.vehicle-rental.default.extendUnknown', '⚠️ The server could not confirm your payment, so your rental was NOT extended. Check your balance before trying again — if money is missing, show an admin this message.'),
    extendRace:     host.i18n.t('pl.vehicle-rental.default.extendRace', '⌛ That rental ended while you were extending it. You have not been charged.'),
    extendRaceUnknown: host.i18n.t('pl.vehicle-rental.default.extendRaceUnknown', '⌛ That rental ended while you were extending it. Your money was sent back but the server could not confirm it — check your balance and tell an admin if it is short.'),
    extendRaceFailed: host.i18n.t('pl.vehicle-rental.default.extendRaceFailed', '⌛ That rental ended while you were extending it, and the refund did NOT go through — you have been charged for time you did not get. Show an admin this message.'),
    refundUnknown:  host.i18n.t('pl.vehicle-rental.default.refundUnknown', 'the refund was sent but the server could not confirm it — check your balance and tell an admin if it is missing'),
    // ── THE ORDINARY RENT FAILURES, WHICH WERE ENGLISH LITERALS ───────────────────────────
    //
    // All three happen BEFORE any money moves, so "you were not charged" is a fact here and
    // stays. What was not a fact is that a Czech server said it in English.
    rentFailedUnconfirmed: host.i18n.t('pl.vehicle-rental.default.rentFailedUnconfirmed', '⚠️ Rental failed — the server could not confirm the vehicle was spawned (is anyone online?). You were not charged.'),
    rentFailedNoBridge:    host.i18n.t('pl.vehicle-rental.default.rentFailedNoBridge', '⚠️ Rental failed — the in-game bridge is offline. You were not charged.'),
    rentFailedSpawn:       host.i18n.t('pl.vehicle-rental.default.rentFailedSpawn', '⚠️ Rental failed — the vehicle couldn’t be spawned. You were not charged.'),
    // The game itself said no to the spawn — see `spawnVerdict`. Almost always an out-of-date
    // spawn code, which is what a game update leaves behind.
    spawnRefused:   host.i18n.t('pl.vehicle-rental.default.spawnRefused', '🚫 The server refused to spawn {vehicle}, so nothing was rented and you were not charged. The spawn code is probably out of date — please tell an admin.'),
    chargeFailed:   host.i18n.t('pl.vehicle-rental.default.chargeFailed', '⚠️ Payment failed, so the rental was cancelled. You were not charged.'),
    extendFailed:   host.i18n.t('pl.vehicle-rental.default.extendFailed', '⚠️ Payment failed — the rental was not extended. You were not charged.'),
    // The running game answered with a CUT list of who is online, so "this player is not in it"
    // does not mean they are offline and the saved balance beside it may be minutes old.
    balanceListCut: host.i18n.t('pl.vehicle-rental.default.balanceListCut', '⏳ The server could not give a complete list of who is online, so your balance could not be checked. Nothing was charged — try again in a moment.'),
    // The three words a menu is built out of. Short is not the same as harmless: "no plans"
    // against a vehicle an owner has not finished setting up is the whole of what a player is
    // told about it.
    free:           host.i18n.t('pl.vehicle-rental.default.free', 'Free'),
    noPlans:        host.i18n.t('pl.vehicle-rental.default.noPlans', 'no plans'),
    noPlansPick:    host.i18n.t('pl.vehicle-rental.default.noPlansPick', 'none configured'),
    closedMark:     host.i18n.t('pl.vehicle-rental.default.closedMark', '⏳ = not available right now; ask again for the times.'),
    // The tail on a list too long for one chat window. `{n}` is how many were left out, and
    // the default names no other surface: not every server running this has a Discord.
    moreElsewhere:  host.i18n.t('pl.vehicle-rental.default.moreElsewhere', '… and {n} more'),
    // {window} on an older manager that cannot evaluate one. It reaches the player inside
    // `closedNow`, so it has to be a sentence in their language like everything around it.
    windowsNeedManager: host.i18n.t('pl.vehicle-rental.default.windowsNeedManager', 'time windows need a newer manager, so this is switched off until an admin updates it'),
    // Every other sentence a player reads (limits, refusals, balance, extensions, ended notes, the Discord
    // flow and embeds), owner-editable with the English as the shipped default.
    // The words a price is built out of. {price} is "<amount> <unit>".
    unitMoney:      host.i18n.t('pl.vehicle-rental.default.unitMoney', 'money'),
    unitGold:       host.i18n.t('pl.vehicle-rental.default.unitGold', 'gold'),
    poolBank:       host.i18n.t('pl.vehicle-rental.default.poolBank', 'bank account'),
    poolGold:       host.i18n.t('pl.vehicle-rental.default.poolGold', 'gold balance'),
    // The three levels a time window can sit on, as {vehicle} in `closedNow`.
    winRentals:     host.i18n.t('pl.vehicle-rental.default.winRentals', 'Rentals'),
    winVehicle:     host.i18n.t('pl.vehicle-rental.default.winVehicle', 'This vehicle'),
    winPlan:        host.i18n.t('pl.vehicle-rental.default.winPlan', '{vehicle} at this plan'),
    // Limits. {max} is the limit, {left} the time until the next rental.
    limitActive:    host.i18n.t('pl.vehicle-rental.default.limitActive', 'You already have the maximum active rentals ({max}).'),
    limitActiveVehicle: host.i18n.t('pl.vehicle-rental.default.limitActiveVehicle', 'You already have the maximum active rentals ({max}) for this vehicle.'),
    tooOften:       host.i18n.t('pl.vehicle-rental.default.tooOften', '⏳ You are renting too often — you can rent again in {left}.'),
    limitDaily:     host.i18n.t('pl.vehicle-rental.default.limitDaily', '📵 You reached the rental limit ({max}/day).'),
    limitDailyVehicle: host.i18n.t('pl.vehicle-rental.default.limitDailyVehicle', '📵 You reached the rental limit ({max}/day for this vehicle).'),
    // Ordinary refusals of a rental.
    busy:           host.i18n.t('pl.vehicle-rental.default.busy', '⏳ Your rental is still being processed — give it a moment.'),
    noStorage:      host.i18n.t('pl.vehicle-rental.default.noStorage', '🛠️ Rentals are temporarily unavailable (storage problem). Please tell an admin.'),
    badChoice:      host.i18n.t('pl.vehicle-rental.default.badChoice', 'Invalid selection.'),
    noSpawnCode:    host.i18n.t('pl.vehicle-rental.default.noSpawnCode', '🛠️ This vehicle isn’t fully set up yet (missing spawn code). Please tell an admin.'),
    badDuration:    host.i18n.t('pl.vehicle-rental.default.badDuration', '🛠️ That rental plan isn’t set up correctly (its duration is negative). Please tell an admin.'),
    mustBeOnline:   host.i18n.t('pl.vehicle-rental.default.mustBeOnline', '🔌 You must be online in-game to rent a vehicle.'),
    notFound:       host.i18n.t('pl.vehicle-rental.default.notFound', '📍 I couldn’t find you in-game. Get online and fully spawned in, then try again.'),
    // The balance check. {need} {have} {unit} {pool} {cash}
    notEnough:      host.i18n.t('pl.vehicle-rental.default.notEnough', '💸 Not enough {unit} — this rental costs {need} {unit}, your {pool} has {have}.'),
    notEnoughExtend: host.i18n.t('pl.vehicle-rental.default.notEnoughExtend', '💸 Not enough {unit} — extending costs {need} {unit}, your {pool} has {have}.'),
    savedBalance:   host.i18n.t('pl.vehicle-rental.default.savedBalance', 'That is your balance as of the last server save — if you have just been paid, try again shortly.'),
    depositCash:    host.i18n.t('pl.vehicle-rental.default.depositCash', 'You are carrying {cash} — deposit it at a bank and try again.'),
    // Extending.
    extendBusy:     host.i18n.t('pl.vehicle-rental.default.extendBusy', '⏳ That extension is still being processed.'),
    extendNoPrice:  host.i18n.t('pl.vehicle-rental.default.extendNoPrice', 'This rental has no recorded price, so it cannot be extended. Ask an admin to end it and rent again.'),
    extendMustBeOnline: host.i18n.t('pl.vehicle-rental.default.extendMustBeOnline', '🔌 You must be online in-game to extend a rental.'),
    extendGone:     host.i18n.t('pl.vehicle-rental.default.extendGone', '💥 That vehicle is gone, so there is nothing to extend. Use the return command to close the rental.'),
    // Notes after an ended rental, in brackets after the `ended` line.
    endedByAdmin:   host.i18n.t('pl.vehicle-rental.default.endedByAdmin', 'ended by an admin'),
    endedStuck:     host.i18n.t('pl.vehicle-rental.default.endedStuck', 'it could not be removed, so it may still be there'),
    expiredStuck:   host.i18n.t('pl.vehicle-rental.default.expiredStuck', 'it could not be removed — tell an admin if it is still there'),
    // The Discord flow. {expires} is a Discord timestamp that every reader sees in their own
    // language and time zone. Every one of these is read by ONE person (a private reply or a DM),
    // so each goes out in that person's language like the in-game lines (`discordLang`).
    dcError:        host.i18n.t('pl.vehicle-rental.default.dcError', 'Something went wrong.'),
    dcPickVehicle:  host.i18n.t('pl.vehicle-rental.default.dcPickVehicle', 'Pick a vehicle to rent:'),
    dcChooseVehicle: host.i18n.t('pl.vehicle-rental.default.dcChooseVehicle', 'Choose a vehicle'),
    dcPlanCount:    host.i18n.t('pl.vehicle-rental.default.dcPlanCount', 'Plans: {n}'),
    dcNoPlans:      host.i18n.t('pl.vehicle-rental.default.dcNoPlans', 'That vehicle has no rental plans.'),
    dcChoosePlan:   host.i18n.t('pl.vehicle-rental.default.dcChoosePlan', 'Choose a plan'),
    dcRenting:      host.i18n.t('pl.vehicle-rental.default.dcRenting', 'Renting **{vehicle}** — choose a plan:'),
    dcStale:        host.i18n.t('pl.vehicle-rental.default.dcStale', '🔄 The vehicle list changed while that menu was open, so nothing was rented and you were not charged. Open the rental menu again.'),
    dcLinkFirst:    host.i18n.t('pl.vehicle-rental.default.dcLinkFirst', '⚠️ Link your SCUM character to Discord first (on the Field Console), then try again.'),
    dcProcessing:   host.i18n.t('pl.vehicle-rental.default.dcProcessing', '⏳ Processing your rental…'),
    dcNoStorage:    host.i18n.t('pl.vehicle-rental.default.dcNoStorage', 'Rentals are not available right now (no database).'),
    dcNotActive:    host.i18n.t('pl.vehicle-rental.default.dcNotActive', 'That rental is no longer active.'),
    dcExtended:     host.i18n.t('pl.vehicle-rental.default.dcExtended', '🔄 Rental extended! New expiry: {expires}'),
    dcExtendButton: host.i18n.t('pl.vehicle-rental.default.dcExtendButton', 'Extend'),
    embConfirmed:   host.i18n.t('pl.vehicle-rental.default.embConfirmed', '✅ Rental confirmed'),
    embVehicle:     host.i18n.t('pl.vehicle-rental.default.embVehicle', 'Vehicle'),
    embDuration:    host.i18n.t('pl.vehicle-rental.default.embDuration', 'Duration'),
    embPrice:       host.i18n.t('pl.vehicle-rental.default.embPrice', 'Price'),
    embExpires:     host.i18n.t('pl.vehicle-rental.default.embExpires', 'Expires'),
    embSoonTitle:   host.i18n.t('pl.vehicle-rental.default.embSoonTitle', '⏳ Rental ending soon'),
    embSoon:        host.i18n.t('pl.vehicle-rental.default.embSoon', 'Your **{vehicle}** rental expires {expires}.'),
    embSoonExtend:  host.i18n.t('pl.vehicle-rental.default.embSoonExtend', 'Your **{vehicle}** rental expires {expires}. Extend it to keep the vehicle.'),
    embEndedTitle:  host.i18n.t('pl.vehicle-rental.default.embEndedTitle', '⚠️ Rental ended'),
    embEnded:       host.i18n.t('pl.vehicle-rental.default.embEnded', 'Your **{vehicle}** rental has expired.'),
    embEndedRemoved: host.i18n.t('pl.vehicle-rental.default.embEndedRemoved', 'Your **{vehicle}** rental has expired and the vehicle has been removed.'),
  };
}
const EN_TEXTS = { i18n: { t: function (key, english) { return english; } } };

module.exports = {
  async register(host) {
    // discord.js deprecated the `ephemeral: true` reply option in favour of the flag; passing the
    // old one still works but logs a warning on every single reply.
    // 64 is the Ephemeral flag's fixed value in Discord's API — the literal is the fallback for a
    // host that cannot hand over the discord.js namespace.
    const EPHEMERAL = (() => {
      try { return { flags: host.discord.js.MessageFlags.Ephemeral }; } catch { return { flags: 64 }; }
    })();
    // A rental and a rental problem (a warning) are notification kinds of this plugin's own, with a timeline row,
    // on a manager that has kinds; an older manager gets them as admin.alert.
    const kinds = {};
    try {
      if (typeof host.notify.kind === 'function' && host.timeline && typeof host.timeline.add === 'function') {
        for (const s of [
          { id: 'rented', title: 'Vehicle rented', describe: 'A player rented a vehicle.' },
          { id: 'problem', title: 'Rental problem', describe: 'A spawn the game refused, or a rented vehicle that could not be identified.' },
        ]) { const k = host.notify.kind(s); if (k && k.ok) kinds[s.id] = k; }
      }
    } catch (e) { /* an older manager: admin.alert below */ }
    const adminAlert = (id, message) => {
      const warn = id === 'problem';
      if (!kinds[id]) { try { host.notify('admin.alert', { message, severity: warn ? 'warning' : 'info' }); } catch (e) { /* optional */ } return; }
      try { kinds[id].send({ description: message }); } catch (e) { /* the bus is down */ }
      try { if (host.timeline && typeof host.timeline.add === 'function') host.timeline.add({ severity: warn ? 'warn' : 'info', message }); } catch (e) { /* optional */ }
    };
    const db = host.sqlite('rentals.db');
    if (db) db.exec('CREATE TABLE IF NOT EXISTS rentals (id INTEGER PRIMARY KEY AUTOINCREMENT, discordId TEXT, steamId TEXT, playerName TEXT, vehIdx TEXT, vehName TEXT, vehId TEXT, optIdx INTEGER, startedAt INTEGER, expiresAt INTEGER, reminded INTEGER DEFAULT 0, extensions INTEGER DEFAULT 0, active INTEGER DEFAULT 1)');
    // best-effort migrations for older DBs
    if (db) { try { db.exec('ALTER TABLE rentals ADD COLUMN extensions INTEGER DEFAULT 0'); } catch (e) {} }
    // How the rental ended, so /myrent history and the admin list can tell an expiry from an early
    // return. Old rows read as null, which the UI shows as "expired" — the only thing that existed.
    if (db) { try { db.exec('ALTER TABLE rentals ADD COLUMN endedReason TEXT'); } catch (e) {} }
    // What this rental actually cost and in which currency: `vehIdx` is a position and positions move, so a
    // rental carries its own price for refunds.
    if (db) { try { db.exec('ALTER TABLE rentals ADD COLUMN paidAmount INTEGER'); } catch (e) {} }
    if (db) { try { db.exec('ALTER TABLE rentals ADD COLUMN paidCurrency TEXT'); } catch (e) {} }
    if (db) { try { db.exec('ALTER TABLE rentals ADD COLUMN paidMinutes INTEGER'); } catch (e) {} }
    if (db) { try { db.exec('ALTER TABLE rentals ADD COLUMN vehCode TEXT'); } catch (e) {} }
    // Which vehicle of the fleet a rental is, by the vehicle's own id (given on first save since 1.11), so
    // per-vehicle limits, caps, windows and reminders follow the vehicle, not its position. Older rows are read by position.
    if (db) { try { db.exec('ALTER TABLE rentals ADD COLUMN vehKey TEXT'); } catch (e) {} }
    // What the plugin did, for the Activity screen: every rental, extension, return, expiry and admin
    // ending, and every REFUSAL with the reason the player was given. A refusal never reached a row
    // anywhere before, so "a player says the rental does not work" had nothing an owner could look at.
    if (db) {
      try {
        db.exec('CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, action TEXT, result TEXT, code TEXT, steamId TEXT, playerName TEXT, rentalId INTEGER, vehName TEXT, via TEXT, said TEXT, amount INTEGER, currency TEXT, minutes INTEGER)');
      } catch (e) { host.logger.warn('the activity log could not be created, so the Activity screen keeps this session only: ' + e.message); }
    }

    function defaultConfig() {
      return {
        enabled: true,
        free: false,            // free rentals — no in-game charge; hides/ignores all prices
        channelId: '', buttonLabel: '🚗 Rent a vehicle',
        menuEmbed: { title: '🚗 Vehicle Rental', description: 'Rent a vehicle directly through the bot — no admin needed.\nClick the button below to choose a vehicle, pick how long you want it, and pay in-game.', color: '#ff6a1a' },
        maxPerPlayer: 1,        // max simultaneously active rentals per player
        cooldownMinutes: 0,     // how often a player may rent (wait after their last rental started; 0 = no limit)
        dailyLimit: 0,          // max rentals per player per 24h (0 = unlimited)
        requireOnline: false,   // must be online in-game to rent or extend (returning is always allowed)
        allowExtend: true,      // show the Extend button on reminders
        maxExtensions: 0,       // cap extensions per rental (0 = unlimited)
        reminderMinutes: 10,
        // Real SCUM admin-command syntax (verified in-game): quantity 1 + a Location arg in the
        // quoted `Location "X=.. Y=.. Z=.."` form. (The bare `Location 1 2 3` form crashes the server.)
        spawnCmd: '#SpawnVehicle {code} 1 Location "X={x} Y={y} Z={z}"',
        removeCmd: '#DestroyVehicle {vehId}',
        vehicles: [],

        // ── in-game side (all additive; every default keeps the old behaviour or is plainly safe) ──
        inGameNotify: true,     // rental confirmed / ending soon / ended, written into the game chat
        inGameChannel: 'local', // local | global | squad | admin | server
        inGameCommands: true,   // register the chat commands below
        cmdRent: 'rent', cmdMine: 'myrent', cmdExtend: 'extend', cmdReturn: 'return',

        // When renting is open at all, server-wide; an empty list means always. Windows also live on each vehicle
        // (`v.windows`) and plan (`o.windows`): a cheaper evening price is a second, windowed plan, not a discount.
        // The clock is the server's wall clock, never the game's day/night cycle.
        windows: [],

        allowReturn: true,      // a player may hand the vehicle back before it expires
        refundPercent: 0,       // % of the price returned on an early return (0 = nothing back)
        verifyVehicle: true,    // don't claim a vehicle was removed when it is already gone
        // Where renting is allowed. Empty = anywhere. Sectors are the map grid ("B2"), and the check
        // is SKIPPED when the manager has no map calibration — refusing on a coordinate we can't
        // place would block rentals for a reason the player cannot see or fix.
        allowedSectors: [],
        blockedSectors: [],

        // Every player-facing in-game line. Tokens: {player} {vehicle} {duration} {price} {left}
        // {sector} {cmd} {list}
        texts: textDefaults(EN_TEXTS),
        // A per-language variant of any in-game line, `{ <key>: { <lang>: text } }`. A language with
        // no variant reads the line above.
        textsI18n: {},
      };
    }
    // `enabled` lives in config.json, where the panel's own switch above the tab writes it; an older build's
    // stored value is moved there once.
    const masterOn = () => { try { const v = host.config && host.config.get().enabled; return typeof v === 'boolean' ? v : null; } catch (e) { return null; } };
    const cfg = () => { const c = Object.assign(defaultConfig(), host.store.get('config', {})); const m = masterOn(); if (m !== null) c.enabled = m; return c; };
    if (host.config && !host.store.get('enabledMoved', false)) {
      try { if ((host.store.get('config', {}) || {}).enabled === false) host.config.set({ enabled: false }); host.store.set('enabledMoved', true); } catch (e) { host.logger.warn('moving the on/off switch to config.json failed: ' + e.message); }
    }
    const setCfg = (c) => host.store.set('config', Object.assign(defaultConfig(), c || {}));
    // A caller's body laid over what is already stored, one level deep, by KEY PRESENCE: a section nobody
    // sent is kept, not reset to the template. `"vehicles": []` stays empty; an array replaces, never merges.
    function overlay(stored, body) {
      const out = Object.assign({}, (stored && typeof stored === 'object') ? stored : {});
      if (!body || typeof body !== 'object') return out;
      for (const k of Object.keys(body)) {
        const b = body[k]; const cur = out[k];
        if (b && typeof b === 'object' && !Array.isArray(b)
            && cur && typeof cur === 'object' && !Array.isArray(cur)) out[k] = Object.assign({}, cur, b);
        else out[k] = b;
      }
      return out;
    }
    // texts merge one level deeper, so an older config still gets each new line's default; a blank or
    // whitespace-only line falls back to the built-in wording.
    // Language: a config can carry the answering player's language (`forLang`), and every word below then
    // comes from the owner's variant (`textsI18n`), else the shipped translation while the line is still the
    // shipped English, else the owner's line. Discord and a manager without `host.i18n` read it as before.
    const I18N = !!(host.i18n && typeof host.i18n.t === 'function');
    const langOf = (c) => (I18N && c && typeof c.__lang === 'string' && c.__lang) ? c.__lang : null;
    function forLang(lang, base) {
      const c = base || cfg();
      if (I18N && lang) Object.defineProperty(c, '__lang', { value: String(lang).toLowerCase(), enumerable: false, configurable: true });
      return c;
    }
    const playerLang = (steamId) => {
      if (!I18N || typeof host.i18n.playerLang !== 'function') return null;
      try { return host.i18n.playerLang(String(steamId)) || null; } catch (e) { return null; }
    };
    /**
     * The language one Discord user reads a private reply in: their linked character's language,
     * else the language their Discord client is set to (when this server offers it), else null —
     * which is the bot's language, exactly as before. Discord's codes are `pt-BR`, `zh-CN`, `sv-SE`;
     * ours are `pt`, `zh`, `sv`, with `zh-tw` kept apart.
     */
    function discordLang(i) {
      if (!I18N) return null;
      try {
        const prof = i && i.user && host.players.linked(i.user.id);
        if (prof && prof.steamId) { const l = playerLang(prof.steamId); if (l) return l; }
      } catch (e) { /* not linked, or no player store */ }
      try {
        const loc = String((i && i.locale) || '').toLowerCase();
        if (!loc || typeof host.i18n.languages !== 'function') return null;
        const codes = (host.i18n.languages() || []).map((l) => String(l && l.code).toLowerCase());
        if (codes.indexOf(loc) >= 0) return loc;
        if (loc === 'zh-cn' && codes.indexOf('zh') >= 0) return 'zh';
        const base = loc.split('-')[0];
        return codes.indexOf(base) >= 0 ? base : null;
      } catch (e) { return null; }
    }
    const serverLang = () => {
      try { return (I18N && typeof host.i18n.serverLang === 'function' && host.i18n.serverLang()) || 'en'; } catch (e) { return 'en'; }
    };
    // The shipped lines in one language, read once per language.
    const keyedCache = new Map();
    function keyedTexts(lang) {
      if (!keyedCache.has(lang)) {
        keyedCache.set(lang, textDefaults(I18N ? { i18n: { t: function (key, english) { return host.i18n.t(key, english, lang); } } } : EN_TEXTS));
      }
      return keyedCache.get(lang);
    }
    // A chat command word as the dispatcher stores it: one word, no prefix, lower case, so what is registered
    // and what the messages name are the same word.
    function cmdWord(name, fallback) {
      const w = String(name == null ? '' : name).trim().replace(/^[/!.#\\]+/, '').split(/\s+/)[0].toLowerCase();
      return w || fallback;
    }
    const CMD_DEFAULTS = { cmdRent: 'rent', cmdMine: 'myrent', cmdExtend: 'extend', cmdReturn: 'return' };
    // The shipped word right after `{cmd}` in a line means "this command, whatever it is called", so a
    // renamed command is named correctly in every language and in an owner's own line alike.
    function cmdWords(c, s) {
      if (typeof s !== 'string' || s.indexOf('{cmd}') < 0) return s;
      const map = {
        rent: cmdWord(c && c.cmdRent, 'rent'), myrent: cmdWord(c && c.cmdMine, 'myrent'),
        extend: cmdWord(c && c.cmdExtend, 'extend'), return: cmdWord(c && c.cmdReturn, 'return'),
      };
      return s.replace(/\{cmd\}(myrent|extend|return|rent)(?![A-Za-z0-9_])/g, function (m, w) { return '{cmd}' + map[w]; });
    }
    const txt = (c, key) => cmdWords(c, txtRaw(c, key));
    const txtRaw = (c, key) => {
      const own = c && c.texts && c.texts[key];
      const d = defaultConfig().texts[key];
      const lang = langOf(c);
      if (lang) {
        // The server's own language is the line itself, exactly as `host.i18n.pick` reads it.
        const map = (lang !== serverLang() && c.textsI18n && typeof c.textsI18n[key] === 'object') ? c.textsI18n[key] : null;
        const mine = map ? map[lang] : null;
        if (typeof mine === 'string' && mine.trim()) return mine;
        const shipped = !(typeof own === 'string' && own.trim()) || own === d;
        if (shipped) {
          const k = keyedTexts(lang)[key];
          if (typeof k === 'string' && k.trim()) return k;
        }
      }
      if (typeof own === 'string' && own.trim()) return own;
      return typeof d === 'string' ? d : '';
    };
    // The words built in code around a line, in the same language.
    function durWords(c) {
      const lang = langOf(c);
      if (!I18N || !lang) return DUR_EN;
      return {
        min: host.i18n.t('pl.vehicle-rental.game.minutes', '{n} min', lang),
        h: host.i18n.t('pl.vehicle-rental.game.hours', '{h}h', lang),
        hm: host.i18n.t('pl.vehicle-rental.game.hoursMinutes', '{h}h {m}m', lang),
      };
    }
    const vehWord = (c) => { const lang = langOf(c); return (I18N && lang) ? host.i18n.t('pl.vehicle-rental.game.vehicle', 'vehicle', lang) : 'vehicle'; };
    const vehTitle = (c) => { const lang = langOf(c); return (I18N && lang) ? host.i18n.t('pl.vehicle-rental.game.vehicleTitle', 'Vehicle', lang) : 'Vehicle'; };
    /**
     * One reply to the player who typed a command. The line is already in their language, so it
     * goes as a LocText with no variants — which a manager with per-language delivery sends as it
     * is, and an older one, which would print an object, is handed the plain string.
     */
    function reply(ctx, line) { return ctx.reply(host.i18n ? { text: String(line) } : String(line)); }
    // The price a player reads, in the owner's own words for the two currencies.
    const unitOf = (c, cur) => txt(c, cur === 'gold' ? 'unitGold' : 'unitMoney');
    const money = (o, c) => (o.amount || 0) + ' ' + unitOf(c || cfg(), o.currency);
    // A parenthesised aside appended to a reply; the brackets and leading space stay here, not in the text.
    const note = (c, key) => { const s = txt(c, key); return s ? ' (' + s + ')' : ''; };

    // The state more than one part reads or sets, kept here once and reached through `shared`.
    let _warnedNoTimeApi = false;
    let _warnedWhereOff = false;
    let actSeq = 0;
    let actWrites = 0;
    let actIns = null;
    let _warnedLiveOff = false;
    let sectorWorks = null;
    let lastSectorWarn = 0;
    const shared = {
      get _warnedNoTimeApi() { return _warnedNoTimeApi; }, set _warnedNoTimeApi(v) { _warnedNoTimeApi = v; },
      get _warnedWhereOff() { return _warnedWhereOff; }, set _warnedWhereOff(v) { _warnedWhereOff = v; },
      get actSeq() { return actSeq; }, set actSeq(v) { actSeq = v; },
      get actWrites() { return actWrites; }, set actWrites(v) { actWrites = v; },
      get actIns() { return actIns; }, set actIns(v) { actIns = v; },
      get _warnedLiveOff() { return _warnedLiveOff; }, set _warnedLiveOff(v) { _warnedLiveOff = v; },
      get sectorWorks() { return sectorWorks; }, set sectorWorks(v) { sectorWorks = v; },
      get lastSectorWarn() { return lastSectorWarn; }, set lastSectorWarn(v) { lastSectorWarn = v; },
      get cmdOffs() { return cmdOffs; }, set cmdOffs(v) { cmdOffs = v; },
      get sweeping() { return sweeping; }, set sweeping(v) { sweeping = v; },
      get lastSweepAt() { return lastSweepAt; }, set lastSweepAt(v) { lastSweepAt = v; },
      get sweepWaiting() { return sweepWaiting; }, set sweepWaiting(v) { sweepWaiting = v; },
      get sweepWaitSaid() { return sweepWaitSaid; }, set sweepWaitSaid(v) { sweepWaitSaid = v; },
    };

    const {
      ACT_KEEP, actMem, actRows, actTotals, captureLater, captureVehicleId, ensureVehicleIds, fin, isOnline, liveFor,
      liveVehicles, logAct, normalizeWindows, offered, offeredPlan, offerList, pendingCapture, playerLoc,
      spawnedIdFrom, vars, vehicleIdSet, vehicleOf, vehIdOf, windowError, windowOpen,
    } = world.make(host, {
      adminAlert, db, fill, txt,
    }, shared);

    const {
      affordCode, affordError, charge, limitsError, limitsWhy, ran, spawnSaid, spawnVerdict,
    } = payment.make(host, {
      cfg, db, durWords, fill, fin, fmtLeft, note, txt, unitOf, vars,
    }, shared);

    const {
      endRental, planOf, rent, rentalVars, renting, say, vehicleExists,
    } = rentals.make(host, {
      adminAlert, affordCode, affordError, captureLater, captureVehicleId, cfg, charge, db, durWords, fill, fmtDur, fmtLeft,
      forLang, isOnline, limitsWhy, liveVehicles, logAct, money, offered, offeredPlan, planMinutes, playerLang,
      playerLoc, ran, spawnedIdFrom, spawnSaid, spawnVerdict, txt, vars, vehicleIdSet, vehIdOf, vehWord, windowError,
    }, shared);

    const {
      doExtend, extending, extendRental, openDurationMenu, openVehicleMenu, pic, processRental,
    } = discord.make(host, {
      affordCode, affordError, cfg, charge, db, discordLang, durWords, EPHEMERAL, fill, fmtDur, forLang, isOnline,
      logAct, money, offered, offeredPlan, offerList, OPT, planMinutes, planOf, rent, rentalVars, say, txt, vars, VEH,
      vehicleExists, vehicleOf, vehIdOf, vehWord, windowError,
    }, shared);

    const {
      registerCommands,
    } = commands.make(host, {
      cfg, charge, cmdWord, db, durWords, endRental, extendRental, fill, fitLines, fmtDur, fmtLeft, forLang,
      limitsError, liveFor, logAct, money, note, offerList, planMinutes, planOf, playerLang, rent, rentalVars, reply,
      txt, vars, vehTitle, vehWord, windowError, windowOpen,
    }, shared);

    routes.make(host, {
      ACT_KEEP, actMem, actRows, actTotals, cfg, CMD_DEFAULTS, cmdWord, db, defaultConfig, endRental,
      ensureVehicleIds, extending, fill, fin, I18N, keyedTexts, logAct, normalizeWindows, note, offered, offeredPlan,
      OPEN, overlay, pendingCapture, pic, registerCommands, rentalVars, renting, say, setCfg, txt,
    }, shared);

    // ── Discord flow ──
    host.discord.onInteraction(async function (i) {
      // `return somePromise()` inside a try does NOT put its rejection through the catch — the
      // function returns before the promise settles, so the rejection escapes as an unhandled one
      // and the catch below was unreachable for every branch. The player then got Discord's own
      // "This interaction failed" instead of the message written here, and the manager log got an
      // unattributed unhandled rejection. `await` is the whole fix.
      try {
        if (i.isButton && i.isButton()) {
          if (i.customId === OPEN) return await openVehicleMenu(i);
          if (i.customId.indexOf(EXT + ':') === 0) return await doExtend(i, i.customId.slice((EXT + ':').length));
        }
        if (i.isStringSelectMenu && i.isStringSelectMenu()) {
          if (i.customId === VEH) return await openDurationMenu(i, i.values[0]);
          if (i.customId.indexOf(OPT + ':') === 0) return await processRental(i, i.customId.slice((OPT + ':').length), i.values[0]);
        }
      } catch (e) { host.logger.error('interaction: ' + e.message); try { if (!i.replied && !i.deferred) { const ce = forLang(discordLang(i), cfg()); await i.reply({ content: fill(txt(ce, 'dcError'), vars(ce)), ...EPHEMERAL }); } } catch (x) {} }
    });

    // ── in-game commands ──
    // Registered only while enabled, and again from the current config on every save, so a rename or the
    // on/off switch takes effect without a restart.
    let cmdOffs = [];
    registerCommands();
    if (host.config && typeof host.config.onChange === 'function') host.config.onChange(() => { try { registerCommands(); } catch (e) { host.logger.warn('re-registering chat commands failed: ' + e.message); } });

    // ── lifecycle: reminders + expiry + auto-removal ──
    // `host.schedule.every` does not await an async callback, and one sweep is a bridge round-trip
    // plus a DM plus a chat line PER expired rental. A sweep still running when the next minute ticks
    // re-selected the same rows — the vehicle was destroyed twice and the player told twice.
    let sweeping = false;
    // When the sweep last ran, and how many rentals it is holding because the game cannot take their
    // vehicle back right now — both read by `/status`.
    let lastSweepAt = 0;
    let sweepWaiting = 0;
    let sweepWaitSaid = 0;
    host.schedule.every(60000, async function () {
      if (!db || sweeping) return;
      sweeping = true;
      // `finally` alone let a throw escape the callback as an unhandled rejection — which on some
      // Node versions takes the whole manager down. The sweep is best-effort by nature.
      try { await sweep(); }
      catch (e) { host.logger.warn('rental sweep failed this tick: ' + e.message); }
      finally { sweeping = false; }
    });
    async function sweep() {
      if (!db) return;
      const c = cfg(), now = Date.now();
      lastSweepAt = now;
      const B = host.discord.js;
      const perVehRems = (c.vehicles || []).map((v) => (v && v.reminderMinutes != null && v.reminderMinutes !== '') ? Number(v.reminderMinutes) : 0).filter((x) => x > 0);
      const maxRem = Math.max.apply(null, [(c.reminderMinutes != null && c.reminderMinutes !== '' ? Number(c.reminderMinutes) : 10)].concat(perVehRems));
      // ⚠ **A REMINDER FOR A RENTAL THAT HAD ALREADY RUN OUT.** This took every unreminded row whose
      // time left was under the reminder window — and a row that ran out is under every window,
      // including zero. So a rental that expired while the manager was down, or any rental at all with
      // the reminder set to 0, was told "your rental ends in 1 min" and, in the same sweep, that it had
      // ended. Only a rental still running is reminded, and 0 now means no reminder.
      const soon = db.prepare('SELECT * FROM rentals WHERE active=1 AND reminded=0 AND expiresAt > ? AND (expiresAt - ?) <= ?').all(now, now, maxRem * 60000);
      for (const r of soon) {
        const rv = vehicleOf(r, c);
        const effRem = (rv && rv.reminderMinutes != null && rv.reminderMinutes !== '') ? Number(rv.reminderMinutes) : (c.reminderMinutes != null && c.reminderMinutes !== '' ? Number(c.reminderMinutes) : 10);
        if ((r.expiresAt - now) > effRem * 60000) continue; // not within this rental's own reminder window yet
        const effMaxExt = (rv && rv.maxExtensions != null && rv.maxExtensions !== '') ? Number(rv.maxExtensions) : c.maxExtensions;
        // The Extend button is offered only where pressing it can work: not with rentals switched
        // off, and not for a vehicle that is no longer on offer.
        const canExtend = c.enabled !== false && c.allowExtend !== false && (!effMaxExt || (r.extensions || 0) < effMaxExt)
          && !(r.vehKey && !rv) && (!rv || offered(rv));
        // The DM is read by the renter alone, so it is in their language; the rules above stay the server's.
        const cr = forLang(playerLang(r.steamId), cfg());
        const em = host.discord.embed().setTitle(txt(cr, 'embSoonTitle').slice(0, 256)).setColor(0xe6b23a)
          .setDescription(fill(txt(cr, canExtend ? 'embSoonExtend' : 'embSoon'), rentalVars(r, cr, { expires: '<t:' + Math.floor(r.expiresAt / 1000) + ':R>' })).slice(0, 4096));
        const msg = { embeds: [em] };
        if (canExtend) msg.components = [host.discord.row(new B.ButtonBuilder().setCustomId(EXT + ':' + r.id).setLabel(txt(cr, 'dcExtendButton').slice(0, 80)).setStyle(B.ButtonStyle.Primary).setEmoji('🔄'))];
        if (r.discordId) { try { await host.discord.dm(r.discordId, msg); } catch (e) {} }
        // …and in the game, where the player actually is.
        await say(r.steamId, (cp) => fill(txt(cp, 'endingSoon'), rentalVars(r, cp, { left: fmtLeft(r.expiresAt - now, durWords(cp)) })));
        db.prepare('UPDATE rentals SET reminded=1 WHERE id=?').run(r.id);
      }
      const expired = db.prepare('SELECT * FROM rentals WHERE active=1 AND expiresAt <= ?').all(now);
      // With the game unreachable the sweep waits instead of closing rentals whose vehicles it cannot remove,
      // and finishes once the game can take them back. Commands already treat them as over (`liveFor`).
      if (expired.length) {
        let health = null;
        try { health = await host.server.bridge(); } catch (e) { health = null; }
        if (health && health.available === false) {
          sweepWaiting = expired.length;
          if (now - sweepWaitSaid > 3600000) {
            sweepWaitSaid = now;
            host.logger.info(`${expired.length} rental(s) have run out and wait for the game: their vehicles are removed when the SSA Bridge answers again.`);
          }
          return;
        }
      }
      sweepWaiting = 0;
      for (const r of expired) {
        const out = await endRental(r, 'expired');
        if (!out.alreadyClosed) {
          logAct({ action: 'expire', result: (out.removed || !out.stillThere) ? 'ok' : 'problem', code: (out.removed || !out.stillThere) ? null : 'expiredStuck',
            steamId: r.steamId, playerName: r.playerName, rentalId: r.id, vehName: r.vehName, via: 'sweep' });
        }
        const cr = forLang(playerLang(r.steamId), cfg());
        const em = host.discord.embed().setTitle(txt(cr, 'embEndedTitle').slice(0, 256)).setColor(0xff5c5c)
          .setDescription(fill(txt(cr, out.removed ? 'embEndedRemoved' : 'embEnded'), rentalVars(r, cr)).slice(0, 4096));
        if (r.discordId) { try { await host.discord.dm(r.discordId, { embeds: [em] }); } catch (e) {} }
        // The Discord embed already says only "expired" when the vehicle could not be removed; the
        // in-game line claimed it was removed either way.
        await say(r.steamId, (cp) => fill(txt(cp, 'ended'), rentalVars(r, cp))
          + (out.removed ? '' : note(cp, 'expiredStuck')));
      }
    }

    // Rentals whose vehicle was never identified (a restart during capture), reported once at startup. The
    // id cannot be recovered and the nearest vehicle is never guessed, so an admin is told where they look.
    if (db) {
      try {
        const orphans = db.prepare("SELECT id, playerName, steamId, vehName FROM rentals WHERE active=1 AND (vehId IS NULL OR vehId='')").all();
        if (orphans.length) {
          const who = orphans.map((r) => '#' + r.id + ' ' + (r.vehName || 'vehicle') + ' (' + (r.playerName || r.steamId) + ')').join(', ');
          host.logger.warn(`${orphans.length} active rental(s) have no identified vehicle, so those vehicles will NOT be removed when they expire: ${who}. This happens when the game's reply did not name the vehicle and the manager restarted in the ~16s after the spawn. End them from the panel and remove the vehicle by hand if it is still there.`);
          adminAlert('problem', `Vehicle rental: ${orphans.length} active rental(s) have no identified vehicle and will not be cleaned up automatically. See the manager log for which.`);
        }
      } catch (e) { host.logger.warn('could not check for rentals with no identified vehicle: ' + e.message); }
    }

    host.logger.info('Vehicle Rental System ready');
  },
};
