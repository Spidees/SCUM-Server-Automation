'use strict';

// Vehicle Rental System: players rent vehicles from Discord or from in-game chat, all admin-configurable.
// Spawn and remove are command templates ({code} {x} {y} {z} {steamid} {vehId}); currency moves with
// #ChangeCurrencyBalance. The rental itself lives in one place (`rent()` / `endRental()`), used by both flows.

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
    dcPlanCount:    host.i18n.t('pl.vehicle-rental.default.dcPlanCount', '{n} plan(s)'),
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
    const cfg = () => Object.assign(defaultConfig(), host.store.get('config', {}));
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

    // ── time windows ──
    // One evaluator, `host.time`, shared with every plugin that offers windows, on the server's wall clock.
    // On a manager too old to have it, a configured window is treated as CLOSED (the safe direction) and logged.
    let _warnedNoTimeApi = false;
    function timeApi() {
      const t = host.time;
      if (t && typeof t.isOpen === 'function') return t;
      if (!_warnedNoTimeApi) {
        _warnedNoTimeApi = true;
        host.logger.warn('this manager is too old to evaluate time windows (host.time is missing), so every vehicle or plan that has one is treated as CLOSED. Update the manager, or clear the time windows in the plugin\'s admin tab.');
      }
      return null;
    }
    const hasWindows = (w) => Array.isArray(w) && w.length > 0;

    // Is this vehicle/plan rentable now? `null` to allow, or the line the player sees. Checked outermost
    // first (server hours, vehicle, plan) so the message names the rule that actually stopped them.
    function windowError(c, v, o) {
      const vname = (v && v.name) || txt(c, 'winVehicle');
      const levels = [
        [c.windows, txt(c, 'winRentals')],
        [v && v.windows, vname],
        [o && o.windows, fill(txt(c, 'winPlan'), { vehicle: vname })],
      ];
      for (const [w, what] of levels) {
        if (!hasWindows(w)) continue;
        const t = timeApi();
        if (!t) return fill(txt(c, 'closedNow'), vars(c, { vehicle: what, window: txt(c, 'windowsNeedManager') }));
        const r = t.isOpen(w);
        if (!r.open) return fill(txt(c, 'closedNow'), vars(c, { vehicle: what, window: r.why }));
      }
      return null;
    }

    /** The same question with no message attached — for listing what a player can rent right now. */
    function windowOpen(c, v, o) { return windowError(c, v, o) === null; }

    /**
     * The vehicles ON OFFER, each a copy with only its plans on offer and `at` — its real position
     * in the configuration — on the vehicle and on every plan; `src` is the configured vehicle. A
     * vehicle switched off, or with every plan switched off, is not offered. Read by the chat list,
     * the Discord menus and `/help`, so all three show the same fleet.
     */
    function offerList(c) {
      const out = [];
      (c.vehicles || []).forEach(function (v, vi) {
        if (!v || typeof v !== 'object' || !offered(v)) return;
        const plans = [];
        (Array.isArray(v.options) ? v.options : []).forEach(function (o, oi) {
          if (o && typeof o === 'object' && offeredPlan(o)) plans.push(Object.assign({}, o, { at: oi }));
        });
        // A vehicle with no plans at all stays listed (as "no plans"), exactly as before; one whose
        // plans are all switched off is switched off in effect.
        if (!plans.length && Array.isArray(v.options) && v.options.length) return;
        out.push(Object.assign({}, v, { options: plans, at: vi, src: v }));
      });
      return out;
    }

    // Tidy a window list on the way in: sorted unique days, numbers, trimmed times. `host.time.validate()`
    // refuses what cannot be read; this fixes what is merely untidy. All seven days is stored as none.
    function normalizeWindows(list) {
      if (!Array.isArray(list)) return [];
      return list.map(function (w) {
        if (!w || typeof w !== 'object') return w;
        const days = [];
        (Array.isArray(w.days) ? w.days : []).forEach(function (d) {
          const n = Number(d);
          // Positive form: every comparison against NaN is false, so `n < 1 || n > 7` would let one
          // straight through. That shape has cost this project six separate bugs elsewhere.
          if (Number.isInteger(n) && n >= 1 && n <= 7 && days.indexOf(n) < 0) days.push(n);
        });
        days.sort(function (a, b) { return a - b; });
        return {
          days: days.length === 7 ? [] : days,
          from: String(w.from == null ? '' : w.from).trim(),
          to: String(w.to == null ? '' : w.to).trim(),
          tz: w.tz || null,
        };
      });
    }

    const fin = (v) => { const n = Number(v); return (v != null && v !== '' && Number.isFinite(n)) ? n : null; };
    // The bridge answered about a player but carried no position: its `where` switch is off. Once
    // per boot, because every rental until it is switched on spawns at the SAVED position.
    let _warnedWhereOff = false;
    // Where the player is standing, which is where the vehicle goes: the running game first
    // (`host.players.live`), the save (as of the last autosave) only when the game gives no finite position.
    async function playerLoc(steamId) {
      try {
        const p = (host.players && typeof host.players.live === 'function') ? await host.players.live(steamId) : null;
        if (p && p.source === 'live') {
          const x = fin(p.x), y = fin(p.y), z = fin(p.z);
          if (x != null && y != null && z != null && (x || y || z)) return { x: Math.round(x), y: Math.round(y), z: Math.round(z), source: 'live' };
          if (!_warnedWhereOff) {
            _warnedWhereOff = true;
            host.logger.warn('the SSA Bridge answered about this player but not about where they are, so the vehicle is placed at their position from the LAST SAVE. On the Plugins page, turn on "Position, facing and speed" in the "Live player data" module of the SSA Bridge card.');
          }
        }
      } catch (e) { /* the save answers below */ }
      try {
        const w = host.map.world() || {};
        const list = w.players || w.player || [];
        const p = (Array.isArray(list) ? list : []).find(function (pl) { return String(pl.steamId || pl.steamid || pl.SteamID) === String(steamId); });
        if (p) return { x: Math.round(p.x || 0), y: Math.round(p.y || 0), z: Math.round(p.z || 0), source: 'db' };
      } catch (e) {}
      return { x: 0, y: 0, z: 0 };
    }
    // true / false / null(unknown) — best-effort online check
    function isOnline(steamId) {
      try {
        const list = host.players.online();
        if (!Array.isArray(list) || !list.length) return null;
        return list.some(function (p) { return String(p.steamId || p.steamid || p.SteamID || p.steam_id) === String(steamId); });
      } catch (e) { return null; }
    }
    // The vehicles the running game holds, as `{ id, x, y }`, or null when the bridge cannot answer.
    // `eLo` is the entity id, the same one SCUM.db and the `SpawnVehicle` reply use. Not memoised.
    async function liveVehicles() {
      try {
        if (!host.bridge || typeof host.bridge.vehicles !== 'function') return null;
        const list = await host.bridge.vehicles();
        if (!Array.isArray(list)) return null;
        const out = [];
        list.forEach(function (v) { if (v && v.eLo != null) out.push({ id: String(v.eLo), x: fin(v.x), y: fin(v.y) }); });
        return out;
      } catch (e) { return null; }
    }
    /** The vehicles in the last SAVE, as `{ id, x, y }`, or null when the map cannot say. */
    function savedVehicles() {
      try {
        const w = host.map.world() || {};
        if (!Array.isArray(w.vehicles)) return null;
        const out = [];
        w.vehicles.forEach(function (v) { if (v && v.id != null) out.push({ id: String(v.id), x: fin(v.x), y: fin(v.y) }); });
        return out;
      } catch (e) { return null; }
    }
    /**
     * Every vehicle id in the world right now, and which source said so: `{ src, ids }`, or null
     * when neither can say. The live list first — the save only knows what was there at the last
     * autosave, so a vehicle parked since then is invisible to it and would look "new" after a spawn.
     */
    async function vehicleIdSet() {
      const live = await liveVehicles();
      if (live) return { src: 'live', ids: new Set(live.map(function (v) { return v.id; })) };
      const saved = savedVehicles();
      if (saved) return { src: 'db', ids: new Set(saved.map(function (v) { return v.id; })) };
      return null;
    }

    // The vehicle id the game named in its spawn reply (`... with ID 5510205`), or '' when it named none.
    // Read strictly and only when exactly one id is named: a wrong id is a vehicle destroyed at expiry.
    // Another spawn command may answer differently, so the before/after diff below stays as the fallback.
    function spawnedIdFrom(res) {
      const lines = (res && Array.isArray(res.output)) ? res.output : [];
      const ids = new Set();
      lines.forEach(function (l) {
        const m = /with ID (\d{1,18})\s*\.?\s*$/.exec(String(l == null ? '' : l));
        if (m) ids.add(m[1]);
      });
      return ids.size === 1 ? Array.from(ids)[0] : '';
    }

    // Which vehicle did we just spawn? Only ids that were not in the world a moment ago, the nearest of
    // those, never just "the nearest" (that is usually the player's own car). If the map cannot say what was
    // there before, return nothing and skip auto-removal.
    async function captureVehicleId(loc, before) {
      if (!before || !before.ids) return '';
      try {
        // The after list comes from the same source as the before list, or the diff is meaningless. Live asks
        // the bridge each time; saved is memoised until the next autosave, so it often finds nothing and the
        // rental stays "not captured" rather than guessing.
        const live = before.src === 'live';
        const POLL_MS = live ? 2000 : 8200;
        const LOOKS = live ? 5 : 2;
        for (let look = 0; look < LOOKS; look++) {
          await new Promise(function (r) { setTimeout(r, POLL_MS); });
          const list = live ? await liveVehicles() : savedVehicles();
          if (!list) continue;
          // Ids some OTHER active rental already owns. `before` was taken a moment before our spawn,
          // so a vehicle another player rented in that window looks new to us — and adopting it would
          // destroy their vehicle when our rental expires. Two guards are not one too many here.
          const taken = new Set();
          if (db) { try { db.prepare('SELECT vehId FROM rentals WHERE active=1 AND vehId IS NOT NULL').all().forEach(function (r) { if (r.vehId) taken.add(String(r.vehId)); }); } catch (e) {} }
          let best = null, bestD = 1e9;
          list.forEach(function (v) {
            if (before.ids.has(v.id) || taken.has(v.id)) return;      // already there, or already someone's
            if (v.x == null || v.y == null) return;                   // no position: cannot be judged near
            const d = Math.hypot(v.x - loc.x, v.y - loc.y);
            if (d < bestD) { bestD = d; best = v; }
          });
          if (best && bestD < 3000) return best.id;
        }
        return '';
      } catch (e) { return ''; }
    }

    // Wire a rental to its vehicle once the world catches up, behind the confirmation (it can take 10-16 s).
    // Identifications in flight, so a rental ended early waits for its own instead of finding no vehicle.
    const pendingCapture = new Map();

    function captureLater(rentalId, loc, before, knownId) {
      if (!db || !rentalId) return;
      // The game named the vehicle in its reply: record it now, so a manager restart in the next few
      // seconds cannot lose it.
      if (knownId) {
        try { db.prepare('UPDATE rentals SET vehId=? WHERE id=? AND active=1').run(String(knownId), rentalId); return; }
        catch (e) { host.logger.warn('rental #' + rentalId + ': could not record the vehicle id the game named, looking it up instead: ' + e.message); }
      }
      const p = captureVehicleId(loc, before).then(function (vehId) {
        if (!vehId) {
          // Either the map could not tell us or nothing spawned (a stale code after a game update). We cannot
          // tell them apart, so the admin is told once per rental and the panel shows "not captured".
          host.logger.warn('rental #' + rentalId + ': the spawned vehicle could not be identified — it will NOT be removed automatically, and it may not have spawned at all (a stale spawn code after a game update looks exactly like this)');
          try {
            const row = db.prepare('SELECT steamId, playerName, vehName FROM rentals WHERE id=?').get(rentalId) || {};
            logAct({ action: 'rent', result: 'problem', code: 'notCaptured', steamId: row.steamId, playerName: row.playerName, rentalId, vehName: row.vehName, via: 'game' });
          } catch (e) { /* the warning above stands */ }
          try {
            host.notify('admin.alert', {
              message: 'Vehicle rental #' + rentalId + ': the spawned vehicle could not be found. Check the spawn code is still valid — a game update moves blueprint ids, and the player is charged either way.',
              severity: 'warning',
            });
          } catch (e) { /* notifications are optional */ }
          return '';
        }
        try { db.prepare('UPDATE rentals SET vehId=? WHERE id=? AND active=1').run(vehId, rentalId); } catch (e) { host.logger.warn('rental #' + rentalId + ': could not record the vehicle id: ' + e.message); }
        return vehId;
      }).catch(function () { return ''; });
      pendingCapture.set(rentalId, p);
      p.then(function () { pendingCapture.delete(rentalId); });
    }

    /** The rental's vehicle id, waiting for an identification that has not finished yet. */
    async function vehIdOf(r) {
      if (r.vehId) return r.vehId;
      const p = pendingCapture.get(r.id);
      if (!p) return '';
      try { return (await p) || ''; } catch (e) { return ''; }
    }

    // A player's rentals: every open row, and the ones really still running. At register scope,
    // beside the commands and the readiness check that answer from them.
    const activeFor = (steamId) => (db ? db.prepare('SELECT * FROM rentals WHERE active=1 AND steamId=? ORDER BY expiresAt').all(String(steamId)) : []);
    // `active=1` is not "still running": the sweep runs once a minute. The commands work on the rentals
    // that are really running; rows that are all expired answer the same as none.
    const liveFor = (steamId) => activeFor(steamId).filter((r) => !r.expiresAt || r.expiresAt > Date.now());

    // ── the fleet: which vehicles and plans are on offer ──────────────────────────────────────────
    //
    // Each vehicle and each plan has its own switch (`enabled`, absent = on, so every config written
    // before 1.11 offers everything it always offered). An offer that is off is not listed in chat or
    // in Discord and cannot be rented or extended; rentals already running are left alone.
    const offered = (v) => !!v && v.enabled !== false;
    const offeredPlan = (o) => !!o && o.enabled !== false;
    /** The vehicle a rental row belongs to, or null: by its id when the row has one, else by position. */
    function vehicleOf(r, c) {
      const list = (c && Array.isArray(c.vehicles)) ? c.vehicles : [];
      if (r && r.vehKey) return list.find((v) => v && String(v.id || '') === String(r.vehKey)) || null;
      return list[Number(r && r.vehIdx)] || null;
    }
    /** …and the plan it was sold on, by the same rule. `null` when either has gone. */
    function planRowOf(r, c) {
      const v = vehicleOf(r, c);
      return (v && (v.options || [])[Number(r && r.optIdx)]) || null;
    }
    /** A short id for a vehicle or a plan. Random, because a counter restarts with the process. */
    function newId(prefix, taken) {
      for (let i = 0; i < 50; i++) {
        const id = prefix + Math.random().toString(36).slice(2, 8);
        if (!taken.has(id)) { taken.add(id); return id; }
      }
      return prefix + Date.now().toString(36);
    }
    /** Give every vehicle that has no id one, keeping the ones it has. Answers the ids in order. */
    function ensureVehicleIds(vehicles) {
      if (!Array.isArray(vehicles)) return [];
      const taken = new Set();
      vehicles.forEach((v) => { if (v && typeof v.id === 'string' && v.id && !taken.has(v.id)) taken.add(v.id); else if (v && v.id) delete v.id; });
      return vehicles.map((v) => {
        if (!v || typeof v !== 'object') return null;
        if (!(typeof v.id === 'string' && v.id)) v.id = newId('v', taken);
        return v.id;
      });
    }

    // ── the activity log ──────────────────────────────────────────────────────────────────────────
    //
    // One row per thing the plugin did or refused, written beside the rental itself and never in its
    // way: a log that cannot be written never stops a rental. Kept to the newest ACT_KEEP rows.
    const ACT_KEEP = 5000;
    const actMem = [];
    let actSeq = 0;
    let actWrites = 0;
    let actIns = null;
    if (db) { try { actIns = db.prepare('INSERT INTO activity (at,action,result,code,steamId,playerName,rentalId,vehName,via,said,amount,currency,minutes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)'); } catch (e) { actIns = null; } }
    function logAct(e) {
      const num = (x) => (x == null || x === '' || !Number.isFinite(Number(x)) ? null : Math.round(Number(x)));
      const row = {
        at: Date.now(), action: String(e.action || ''), result: String(e.result || 'ok'), code: e.code ? String(e.code) : null,
        steamId: e.steamId ? String(e.steamId) : '', playerName: e.playerName ? String(e.playerName) : '',
        rentalId: num(e.rentalId), vehName: e.vehName ? String(e.vehName) : '', via: e.via ? String(e.via) : '',
        said: e.said ? String(e.said).slice(0, 600) : '', amount: num(e.amount),
        currency: e.currency === 'gold' ? 'gold' : (e.currency ? 'money' : null), minutes: num(e.minutes),
      };
      try {
        if (actIns) {
          const r = actIns.run(row.at, row.action, row.result, row.code, row.steamId, row.playerName, row.rentalId, row.vehName,
            row.via, row.said, row.amount, row.currency, row.minutes);
          row.id = Number(r.lastInsertRowid);
          if (++actWrites % 100 === 0) {
            try { db.prepare('DELETE FROM activity WHERE id <= ?').run(row.id - ACT_KEEP); } catch (x) { /* kept a little longer */ }
          }
          return row;
        }
      } catch (err) { host.logger.debug('activity log write failed: ' + err.message); }
      row.id = ++actSeq;
      actMem.push(row);
      if (actMem.length > 500) actMem.shift();
      return row;
    }
    /** The newest rows, newest first; `after` answers only rows newer than that id. */
    function actRows(limit, after) {
      const n = Math.max(1, Math.min(ACT_KEEP, Number(limit) || 1000));
      const since = Number(after) || 0;
      if (actIns) {
        try { return db.prepare('SELECT * FROM activity WHERE id > ? ORDER BY id DESC LIMIT ?').all(since, n); }
        catch (e) { /* the session copy below */ }
      }
      return actMem.filter((r) => r.id > since).slice(-n).reverse();
    }
    /** Totals since `from`, for the stat header. */
    function actTotals(from) {
      const out = { rented: 0, refused: 0, extended: 0, returned: 0, expired: 0, ended: 0, problems: 0, money: 0, gold: 0 };
      const rows = actIns ? (() => { try { return db.prepare('SELECT action, result, amount, currency FROM activity WHERE at >= ?').all(from); } catch (e) { return []; } })()
        : actMem.filter((r) => r.at >= from);
      rows.forEach((r) => {
        if (r.result === 'refused') out.refused++;
        else if (r.result === 'problem') out.problems++;
        if (r.result !== 'refused') {
          if (r.action === 'rent' && r.result === 'ok') out.rented++;
          if (r.action === 'extend' && r.result === 'ok') out.extended++;
          if (r.action === 'return') out.returned++;
          if (r.action === 'expire') out.expired++;
          if (r.action === 'end') out.ended++;
        }
        // Money that moved: a charge is positive, a refund negative, and only a confirmed one is here.
        if (r.amount && (r.result === 'ok' || r.result === 'problem')) {
          if (r.currency === 'gold') out.gold += r.amount; else if (r.currency === 'money') out.money += r.amount;
        }
      });
      return out;
    }

    // ── admin routes ──
    // The stored texts are merged over the defaults on the way out (`setCfg` is shallow), so a line added
    // after the owner's last save still has a box on the screen and can be translated. A stored key wins.
    host.routes.get('/config', function (req, res) {
      const c = cfg();
      res.json(Object.assign({}, c, { texts: Object.assign({}, defaultConfig().texts, c.texts || {}) }));
    });
    // Does sector detection work right now? It depends on map calibration from scumsa; without it
    // `host.map.sector()` is null and every sector rule stops applying, so the panel says so beside the
    // fields. Probes with a real online player when there is one.
    host.routes.get('/sector-status', async function (req, res) {
      const c = cfg();
      const configured = ((c.allowedSectors || []).filter(Boolean).length + (c.blockedSectors || []).filter(Boolean).length) > 0;
      let works = sectorWorks;
      if (works === null) {
        // Nothing has asked yet. Probe with any player we can see; with nobody online there is
        // nothing honest to say, so say that. The RUNNING game's roster first: the saved world lists
        // whoever was online at the last autosave, who may have left since.
        let p = null;
        try {
          const all = (host.players && typeof host.players.liveAll === 'function') ? await host.players.liveAll() : null;
          p = (Array.isArray(all) ? all : []).find(function (x) { return x && fin(x.x) != null && fin(x.y) != null; }) || null;
        } catch (e) { p = null; }
        if (!p) {
          const w = (function () { try { return host.map.world() || {}; } catch (e) { return {}; } }());
          p = (w.players || [])[0] || null;
        }
        if (p && host.map.sector) {
          try { works = !!(await host.map.sector(p.x, p.y)); } catch (e) { works = false; }
        }
      }
      res.json({ configured, works });
    });
    // The server clock and how the configured windows are read; the panel's window editor draws from this
    // alone. Answers with the server stopped and no bridge; `supported: false` on a manager too old for it.
    host.routes.get('/clock', function (req, res) {
      const t = host.time;
      if (!t || typeof t.now !== 'function') {
        return res.json({ supported: false, why: 'This manager is too old to evaluate time windows. Any window set here is treated as CLOSED until it is updated.' });
      }
      res.json({ supported: true, now: t.now(), zone: t.zone() });
    });
    // What a window being EDITED would do (sentence, open now, errors), from the windows in the request, so
    // the browser never carries a second implementation of the wrap rule, day names and clock caption.
    host.routes.post('/clock/preview', function (req, res) {
      const t = host.time;
      if (!t || typeof t.describe !== 'function') return res.json({ supported: false, text: '', errors: [] });
      const w = (req.body && Array.isArray(req.body.windows)) ? req.body.windows : [];
      const v = t.validate(w);
      const state = t.isOpen(w);
      res.json({ supported: true, text: t.describe(w), open: !!state.open, why: state.why, errors: v.errors });
    });
    host.routes.post('/config', function (req, res) {
      // A window nobody can read must not reach a price. `validate()` is the same rule `isOpen()`
      // applies, asked before the save rather than after, so the panel can refuse with the reason
      // instead of the owner finding out from a player that a kit vanished.
      const t = host.time;
      if (t && typeof t.validate === 'function') {
        const body = req.body || {};
        // Tidy first, judge second: a duplicate or unsorted day is not a reason to refuse a save.
        if (Array.isArray(body.windows)) body.windows = normalizeWindows(body.windows);
        (body.vehicles || []).forEach(function (v) {
          if (v && Array.isArray(v.windows)) v.windows = normalizeWindows(v.windows);
          ((v && v.options) || []).forEach(function (o) { if (o && Array.isArray(o.windows)) o.windows = normalizeWindows(o.windows); });
        });
        const problems = [];
        const collect = (w, where) => {
          if (!Array.isArray(w) || !w.length) return;
          const v = t.validate(w);
          if (!v.ok) v.errors.forEach((e) => problems.push(`${where}: ${e}`));
        };
        collect(body.windows, 'Rental hours');
        (body.vehicles || []).forEach((v, i) => {
          collect(v && v.windows, `${(v && v.name) || `Vehicle ${i + 1}`} — availability`);
          ((v && v.options) || []).forEach((o, oi) => collect(o && o.windows, `${(v && v.name) || `Vehicle ${i + 1}`} — plan ${oi + 1}`));
        });
        if (problems.length) return res.json({ ok: false, error: problems.join('\n') });
      }
      // The four command words, judged together because two of them can be the same: the later
      // registration takes the word and the other command silently stops answering. Only the words
      // this body names are judged against what is stored for the rest.
      {
        const body = req.body || {};
        const stored = Object.assign({}, CMD_DEFAULTS, host.store.get('config', {}) || {});
        const named = Object.keys(CMD_DEFAULTS).filter((k) => Object.prototype.hasOwnProperty.call(body, k));
        if (named.length) {
          const words = {};
          const bad = [];
          Object.keys(CMD_DEFAULTS).forEach((k) => {
            const raw = Object.prototype.hasOwnProperty.call(body, k) ? body[k] : stored[k];
            const w = cmdWord(raw, '');
            if (Object.prototype.hasOwnProperty.call(body, k) && String(raw == null ? '' : raw).trim() && /\s/.test(String(raw).trim())) {
              bad.push(`the command "${String(raw).trim()}" has a space in it; a command is one word`);
            }
            words[k] = w || CMD_DEFAULTS[k];
          });
          const seen = {};
          Object.keys(words).forEach((k) => { (seen[words[k]] = seen[words[k]] || []).push(k); });
          Object.keys(seen).forEach((w) => { if (seen[w].length > 1) bad.push(`two commands are both called "${w}"; give each its own word`); });
          if (bad.length) return res.json({ ok: false, code: 'commandWords', error: bad.join('\n') });
        }
      }
      // Every vehicle gets an id on its way in (one it has is kept), and the ids go back to the panel
      // so its copy and the stored one name each vehicle the same way.
      const ids = (req.body && Array.isArray(req.body.vehicles)) ? ensureVehicleIds(req.body.vehicles) : null;
      // Over what is STORED first, filled from the template second. The other order resets every
      // setting the caller did not name — see `overlay`.
      setCfg(overlay(host.store.get('config', {}), req.body || {}));
      // The chat commands are named in this config, so saving it re-registers them. Without this a
      // rename or an on/off toggle needed a manager restart to take effect, and nothing said so.
      try { registerCommands(); } catch (e) { host.logger.warn('re-registering chat commands failed: ' + e.message); }
      res.json(ids ? { ok: true, ids: ids } : { ok: true });
    });
    host.routes.get('/rentals', function (req, res) { res.json(db ? db.prepare('SELECT * FROM rentals WHERE active=1 ORDER BY expiresAt').all() : []); });
    // The last rentals that have finished, so an admin can see what happened rather than only what
    // is happening. `endedReason` tells an expiry from an early return from an admin's intervention.
    host.routes.get('/history', function (req, res) {
      // `limit` from 1.11, for the Rentals screen's pages; without one the 200 it always answered.
      const q = (req && req.query) || {};
      const n = Math.max(1, Math.min(5000, Number(q.limit) || 200));
      res.json(db ? db.prepare('SELECT * FROM rentals WHERE active=0 ORDER BY id DESC LIMIT ?').all(n) : []);
    });
    // The Rentals screen's list of finished rentals: the newest 2000, paged on the tab.
    host.routes.get('/history/all', function (req, res) {
      res.json(db ? db.prepare('SELECT * FROM rentals WHERE active=0 ORDER BY id DESC LIMIT 2000').all() : []);
    });
    // The live picture for the stat header, Rentals and Activity screens in one request. Answers with the
    // server stopped too (`serverRunning: false`) from the plugin's own database.
    host.routes.get('/status', async function (req, res) {
      const now = Date.now();
      let bridgeUp = null;
      try { const b = await host.server.bridge(); bridgeUp = b ? b.available !== false : null; } catch (e) { bridgeUp = null; }
      const active = db ? db.prepare('SELECT * FROM rentals WHERE active=1 ORDER BY expiresAt').all() : [];
      const c = cfg();
      res.json({
        serverRunning: (host.server && typeof host.server.isRunning === 'function') ? !!host.server.isRunning() : null,
        bridge: bridgeUp,
        storage: !!db,
        now,
        active: active.length,
        running: active.filter((r) => !r.expiresAt || r.expiresAt > now).length,
        // Ran out, and the vehicle is still to be taken away: the sweep waits while the game cannot.
        awaitingRemoval: active.filter((r) => r.expiresAt && r.expiresAt <= now).length,
        notCaptured: active.filter((r) => !r.vehId).length,
        endingSoon: active.filter((r) => r.expiresAt > now && r.expiresAt - now <= 10 * 60000).length,
        day: actTotals(now - 86400000),
        inFlight: { renting: renting.size, extending: extending.size, identifying: pendingCapture.size },
        sweep: { at: lastSweepAt || null, waiting: sweepWaiting },
        fleet: {
          vehicles: (c.vehicles || []).length,
          offered: (c.vehicles || []).filter((v) => offered(v) && (v.options || []).some(offeredPlan)).length,
        },
        enabled: c.enabled !== false,
        rentals: active,
        lastActivity: (actRows(1, 0)[0] || {}).id || 0,
      });
    });
    /** The activity log, newest first. `after=<id>` answers only what is newer, for the live tick. */
    host.routes.get('/activity', function (req, res) {
      const q = (req && req.query) || {};
      res.json({ rows: actRows(q.limit || 1000, q.after || 0), keep: ACT_KEEP, stored: !!actIns });
    });
    // The same with the id in the body, which is how the tab asks on its tick.
    host.routes.post('/activity/since', function (req, res) {
      const b = (req && req.body) || {};
      res.json({ rows: actRows(b.limit || 1000, b.after || 0), keep: ACT_KEEP, stored: !!actIns });
    });
    host.routes.post('/activity/clear', function (req, res) {
      try {
        if (actIns) db.exec('DELETE FROM activity');
        actMem.length = 0;
        res.json({ ok: true });
      } catch (e) { res.json({ ok: false, error: e.message }); }
    });
    /**
     * The chat prefix, so the tab's opening sentence names the commands the way a player types them.
     * Its own route for the reason `/discord-state` is: the panel POSTs `/config` back whole, and
     * anything riding along in it would be saved as a setting.
     */
    host.routes.get('/chat-state', function (req, res) {
      let prefix = '/';
      try { prefix = (host.chat.prefix && host.chat.prefix()) || '/'; } catch (e) { prefix = '/'; }
      res.json({ prefix });
    });
    /**
     * The shipped English of every line, so the tab can say which boxes still hold it — those are
     * the lines every player reads in their own language without the owner writing any. A route of
     * its own for the reason `/chat-state` is one.
     */
    host.routes.get('/text-defaults', function (req, res) {
      // `byLang` is the same shipped lines as each language reads them, so the language editor can
      // show a translator what a blank tab sends. Additive: an older tab reads only `texts`.
      const byLang = {};
      if (I18N && typeof host.i18n.languages === 'function') {
        try { (host.i18n.languages() || []).forEach((l) => { if (l && l.code) byLang[l.code] = keyedTexts(String(l.code).toLowerCase()); }); }
        catch (e) { /* the editor falls back to the Default tab */ }
      }
      res.json({ texts: defaultConfig().texts, perPlayer: I18N, byLang });
    });

    // End one, from the panel. A rental whose vehicle id was never captured, or one an admin needs to
    // revoke, otherwise sits in the list until it expires with nothing anyone can do about it.
    host.routes.post('/rentals/end', async function (req, res) {
      try { return await endRoute(req, res); } catch (e) {
        host.logger.warn('ending a rental failed: ' + e.message);
        return res.json({ ok: false, error: e.message });
      }
    });
    async function endRoute(req, res) {
      if (!db) return res.json({ ok: false, error: 'no database' });
      const id = Number((req.body || {}).id);
      const r = db.prepare('SELECT * FROM rentals WHERE id=? AND active=1').get(id);
      if (!r) return res.json({ ok: false, error: 'that rental is not active' });
      const out = await endByAdmin(r);
      if (out.alreadyClosed) return res.json({ ok: false, error: 'that rental is not active' });
      res.json({ ok: true, removed: out.removed, stillThere: out.stillThere });
    }
    // End one rental for an admin: the vehicle, the player's line, the log. A row another caller already
    // closed (`alreadyClosed`) ends it here.
    async function endByAdmin(r) {
      const out = await endRental(r, 'admin');
      if (out.alreadyClosed) return out;
      // Tell the player that an ADMIN ended it, and whether the vehicle actually went.
      await say(r.steamId, (ce) => fill(txt(ce, 'ended'), rentalVars(r, ce))
        + note(ce, 'endedByAdmin')
        + (out.removed ? '' : note(ce, 'endedStuck')));
      host.logger.info('rental #' + r.id + ' ended by an admin (' + (r.playerName || r.steamId) + ')'
        + (out.removed ? '' : ' — the vehicle could NOT be removed')
        + '. No refund was paid: ending a rental from the panel does not refund, unlike a player returning one.');
      logAct({ action: 'end', result: (out.removed || !out.stillThere) ? 'ok' : 'problem', code: (out.removed || !out.stillThere) ? null : 'endedStuck',
        steamId: r.steamId, playerName: r.playerName, rentalId: r.id, vehName: r.vehName, via: 'panel' });
      return out;
    }
    /**
     * End several rentals at once, the ones ticked when the button was pressed. Each is ended exactly
     * as the single End button ends it, one after another, and each answers for itself.
     */
    host.routes.post('/rentals/end-many', async function (req, res) {
      try {
        if (!db) return res.json({ ok: false, error: 'no database' });
        const ids = Array.isArray((req.body || {}).ids) ? req.body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
        if (!ids.length) return res.json({ ok: false, error: 'no rental was ticked' });
        const results = [];
        for (const id of ids.slice(0, 500)) {
          const r = db.prepare('SELECT * FROM rentals WHERE id=? AND active=1').get(id);
          if (!r) { results.push({ id, ok: false, error: 'that rental is not active' }); continue; }
          try {
            const out = await endByAdmin(r);
            results.push(out.alreadyClosed ? { id, ok: false, error: 'that rental is not active' } : { id, ok: true, removed: out.removed, stillThere: out.stillThere });
          } catch (e) { results.push({ id, ok: false, error: e.message }); }
        }
        res.json({ ok: true, results });
      } catch (e) {
        host.logger.warn('ending rentals failed: ' + e.message);
        res.json({ ok: false, error: e.message });
      }
    });
    // Is there a Discord bot at all? An empty channel list means either no bot or a guild with no text
    // channels. Its own route: anything riding on `/config` would be POSTed back and saved as a setting.
    host.routes.get('/discord-state', function (req, res) {
      let enabled = false;
      try { enabled = !!(host.discord && typeof host.discord.enabled === 'function' && host.discord.enabled()); } catch (e) { enabled = false; }
      res.json({ enabled });
    });
    host.routes.get('/channels', async function (req, res) {
      const c = host.discord.client(); if (!c) return res.json([]);
      try { const g = c.guilds.cache.first(); if (!g) return res.json([]); const all = await g.channels.fetch(); const out = []; all.forEach(function (ch) { if (ch && ch.type === 0) out.push({ id: ch.id, name: ch.name }); }); out.sort(function (a, b) { return a.name.localeCompare(b.name); }); res.json(out); }
      catch (e) { res.json([]); }
    });
    // The host wraps a SYNC throw for you; an async one escapes as an unhandled rejection and the
    // browser never gets a reply at all — the panel sits on "Posting…" for ever. An over-long button
    // label is enough to cause it, because discord.js validates at the setter.
    host.routes.post('/post-menu', async function (req, res) {
      try {
        const done = await postMenu();
        if (done) return res.json({ ok: true });
        return res.json({ ok: false, error: !cfg().channelId ? 'no channel is set' : 'the bot could not post there' });
      } catch (e) {
        host.logger.warn('post-menu failed: ' + e.message);
        return res.json({ ok: false, error: e.message });
      }
    });

    // Post the rental menu with everything the full embed editor allows (content, extra embeds, components).
    // The Rent button goes in first and keeps its place within Discord's five rows.
    async function postMenu() {
      const c = cfg(); if (!c.channelId) return false;
      const ed = host.consume('embed-editor');
      // Trimmed to Discord's limits first: the 6000-character budget is per message, and an over-long post is
      // refused whole. `ed.fit()` is the editor's own implementation, so the limits live in one place.
      const m = (ed && ed.fit) ? ed.fit(JSON.parse(JSON.stringify(c.menuEmbed || {}))) : (c.menuEmbed || {});
      // Without the embed editor, build what we can from the model ourselves rather than posting a
      // bare title. The owner configured a description and a colour before they ever installed the
      // editor — dropping them silently makes the menu look broken and blames nothing.
      let embed;
      if (ed) {
        embed = ed.embed(m);
      } else {
        embed = host.discord.embed();
        try {
          if (m.title) embed.setTitle(String(m.title).slice(0, 256));
          if (m.description) embed.setDescription(String(m.description).slice(0, 4096));
          const col = typeof m.color === 'string' ? parseInt(m.color.replace('#', ''), 16) : m.color;
          if (Number.isFinite(col)) embed.setColor(col);
          if (m.image && m.image.url) embed.setImage(pic(m.image.url));
          if (m.thumbnail && m.thumbnail.url) embed.setThumbnail(pic(m.thumbnail.url));
        } catch (e) { host.logger.warn('menu embed: ' + e.message); }
        if (Array.isArray(m.buttons) && m.buttons.length) {
          host.logger.info('the Discord Embeds plugin is off, so the menu embed keeps its text but loses its extra buttons and menus');
        }
      }
      const B = host.discord.js;
      // 80 characters, and discord.js throws at the setter — an owner with a long label got an error
      // rather than a shortened button.
      const rentRow = host.discord.row(new B.ButtonBuilder().setCustomId(OPEN).setLabel(String(c.buttonLabel || 'Rent a vehicle').slice(0, 80)).setStyle(B.ButtonStyle.Success));

      let mine = [];
      if (ed && ed.components) {
        try { mine = ed.components(m.buttons, m.selects) || []; } catch (e) { host.logger.warn('menu components failed: ' + e.message); }
      }
      const payload = { components: [rentRow].concat(mine).slice(0, 5) };   // Discord's five-row limit

      const embeds = [embed];
      if (ed && Array.isArray(m.extraEmbeds)) {
        m.extraEmbeds.slice(0, 9).forEach(function (x) { if (x) { try { embeds.push(ed.embed(x)); } catch (e) {} } });
      }
      payload.embeds = embeds;
      if (typeof m.content === 'string' && m.content.trim()) payload.content = m.content;
      return host.discord.send(c.channelId, payload);
    }

    // ── the rental core, shared by Discord and chat ──
    // Every reason a rental may be refused, in one place: an error string or null. Keyed on Steam id (one
    // player across Discord and chat). A per-vehicle limit narrows the server-wide one; the stricter wins.
    function limitsError(steamId, vehIdx, v, c) {
      const why = limitsWhy(steamId, vehIdx, v, c);
      return why ? why.error : null;
    }
    /** The same rule with the reason's name beside its sentence: `{ code, error }` or null. */
    function limitsWhy(steamId, vehIdx, v, c) {
      if (!db) return null;
      const vi = String(vehIdx);
      const pv = (field) => {
        const raw = v[field];
        if (raw == null || raw === '') return null;
        const n = Number(raw);
        return Number.isFinite(n) ? n : null;      // "abc" typed into the box is not a limit of NaN
      };
      // This vehicle's rows: by its id where the vehicle has one, and — for rows written before it
      // had one — by the position it holds now, which is what every row was counted by before.
      const key = (typeof v.id === 'string' && v.id) ? v.id : null;
      const mine = key ? '(vehKey=? OR (vehKey IS NULL AND vehIdx=?))' : '(vehKey IS NULL AND vehIdx=?)';
      const mineArgs = key ? [key, vi] : [vi];
      const nAll = () => db.prepare('SELECT COUNT(*) n FROM rentals WHERE active=1 AND steamId=?').get(steamId).n;
      const nVeh = () => db.prepare('SELECT COUNT(*) n FROM rentals WHERE active=1 AND steamId=? AND ' + mine).get(steamId, ...mineArgs).n;
      const says = (code, extra) => ({ code, error: fill(txt(c, code), vars(c, extra)) });

      const gMax = Number(c.maxPerPlayer) || 0;
      if (gMax > 0 && nAll() >= gMax) return says('limitActive', { max: gMax });
      const mMax = pv('maxPerPlayer');
      if (mMax != null && mMax > 0 && nVeh() >= mMax) return says('limitActiveVehicle', { max: mMax });

      const tooSoon = (minutes, last) => (minutes && last && (Date.now() - last) < minutes * 60000)
        ? says('tooOften', { left: fmtLeft(last + minutes * 60000 - Date.now(), durWords(c)) })
        : null;
      const gCd = Number(c.cooldownMinutes) || 0;
      if (gCd) {
        const e = tooSoon(gCd, db.prepare('SELECT MAX(startedAt) m FROM rentals WHERE steamId=?').get(steamId).m);
        if (e) return e;
      }
      const mCd = pv('cooldownMinutes');
      if (mCd) {
        const e = tooSoon(mCd, db.prepare('SELECT MAX(startedAt) m FROM rentals WHERE steamId=? AND ' + mine).get(steamId, ...mineArgs).m);
        if (e) return e;
      }

      const gDl = Number(c.dailyLimit) || 0;
      if (gDl && db.prepare('SELECT COUNT(*) n FROM rentals WHERE steamId=? AND startedAt >= ?').get(steamId, Date.now() - 86400000).n >= gDl) {
        return says('limitDaily', { max: gDl });
      }
      const mDl = pv('dailyLimit');
      if (mDl && db.prepare('SELECT COUNT(*) n FROM rentals WHERE steamId=? AND ' + mine + ' AND startedAt >= ?').get(steamId, ...mineArgs, Date.now() - 86400000).n >= mDl) {
        return says('limitDailyVehicle', { max: mDl });
      }
      return null;
    }
    /** Which of the two refusals `affordError` gave, by the sentence it gave. */
    function affordCode(said, c) {
      return said === fill(txt(c, 'balanceListCut'), vars(c)) ? 'balanceListCut' : 'notEnough';
    }

    // Did an in-game command actually happen? With `allowNoExecutor` on and nobody online the bridge
    // dispatches with `confirmed: false` and `ok` still true. Every command here moves money, so an
    // unconfirmed dispatch counts as not done. `confirmed` is absent on the executor path.
    function ran(res) { return !!res && res.ok !== false && res.confirmed !== false; }

    // What the player is TOLD, kept apart from `ran()` (what the plugin DOES):
    //   'ok'           the game confirmed it
    //   'refused'      the bridge refused, or is not there; it did not run
    //   'unconfirmed'  dispatched with no executor; nobody on this side can say
    function outcome(res) { return (!res || res.ok === false) ? 'refused' : (res.confirmed === false ? 'unconfirmed' : 'ok'); }

    // What the game said about a spawn: the bridge hands `status: "refused"` (with the game's words in
    // `output`) when a code is not spawnable, e.g. moved by a game update. Only `SpawnItem` and
    // `SpawnVehicle` carry it; any other template gets `null` and is judged by nothing.
    function spawnVerdict(res) { return (res && typeof res.status === 'string') ? res.status : null; }

    /** The game's own words about a spawn, for a log line an admin can act on. */
    function spawnSaid(res) {
      const out = (res && Array.isArray(res.output)) ? res.output.filter(Boolean) : [];
      return out.length ? out.join(' | ') : '(the game said nothing)';
    }

    /**
     * Take or give back money. `{ ok, why }` — `why` is 'refused' or 'unconfirmed' when it did not.
     *
     * It used to answer a BOOLEAN, and a boolean has no room for the third outcome: every caller read
     * `false` as "definitely nothing moved" and said so to the player.
     */
    async function charge(steamId, o, factor) {
      const refund = factor != null && factor < 0;
      const DONE = { ok: true, why: null };
      // Free mode stops CHARGING. It must not stop a refund: someone who paid 500 yesterday and is
      // owed 250 today is owed it whether or not new rentals are free now. Skipping it silently
      // closed the rental, told the player "Thanks!" and paid nothing.
      if (cfg().free && !refund) return DONE;
      const base = Math.max(0, parseInt(o.amount, 10) || 0);
      const raw = base * (factor == null ? 1 : Math.abs(factor));
      const amount = Math.round(raw);
      const cur = o.currency === 'gold' ? 'Gold' : 'Normal';
      // ⚠ **"NOTHING WAS OWED" AND "THE ROUNDING ATE IT" ARE OPPOSITES AND BOTH ARRIVE AS ZERO.**
      // The rule below exists for the second — `Math.round(-0.4)` is `-0`, so a 40% refund on a
      // 1-gold rental reported success and moved no gold — and it was deciding the first as well.
      // A plan priced 0 (a free plan among paid ones) therefore made EVERY `/return` of it end
      // "(the refund could not be paid out — tell an admin)" when nothing was owed and nothing had
      // gone wrong. A price of zero is answered before the rounding is consulted.
      if (!base) return DONE;
      // The rounding ate it. That is a DEFINITE nothing — no command was sent — so it is 'refused'
      // rather than the unknown, and only a refund cares.
      if (!amount) return refund ? { ok: false, why: 'refused' } : DONE;
      // The sign is the whole difference between charging and refunding. Both are DELTAS, which is
      // what keeps a stale balance out of the amount: the game applies ±N to whatever the balance
      // really is at that instant, so a refund is never computed from a figure read minutes ago.
      const res = await host.server.command('#ChangeCurrencyBalance ' + cur + ' ' + (refund ? '' : '-') + Math.abs(amount) + ' ' + steamId);
      const why = outcome(res);
      if (why === 'unconfirmed') {
        host.logger.warn(`the bridge dispatched #ChangeCurrencyBalance for ${steamId} with no executor, so the game never confirmed it — the ${refund ? 'refund' : 'charge'} of ${amount} ${o.currency === 'gold' ? 'gold' : 'money'} (their ${poolWord(o.currency)}) MAY OR MAY NOT have been made. The rental is not handed out on it, and the player is told the outcome is unknown rather than that nothing moved — check their balance before reversing anything.`);
      }
      // Which pool the money moved in, so an owner reconciling by hand knows which balance to look
      // at — "500 money" does not say whether that is the bank account or gold.
      if (why === 'ok') host.logger.debug(`${refund ? 'refunded' : 'took'} ${amount} ${refund ? 'to' : 'from'} ${steamId}'s ${poolWord(o.currency)}`);
      return why === 'ok' ? DONE : { ok: false, why: why };
    }

    // Which pool a rental is paid from, said once so the log and the message agree. The game keeps one
    // balance per `ECurrencyType` (Normal=1 money, Gold=2), and the save keys them the same way, so
    // #ChangeCurrencyBalance Normal, live `money` and `finances().bank` are one pool: the bank account.
    const poolWord = (cur) => (cur === 'gold' ? 'gold balance' : 'bank account');
    const finite = (v) => ((typeof v === 'number' && Number.isFinite(v)) ? v : null);

    // The bridge's live `money` group ships OFF, so "the game answered but said nothing about money"
    // is the commonest reason this falls back to the save. Once per boot, not once per rental.
    let _warnedLiveOff = false;
    function warnLiveOff() {
      if (_warnedLiveOff) return;
      _warnedLiveOff = true;
      host.logger.warn('the SSA Bridge answered about this player but not about their money. On the Plugins page, turn on "Money, gold and account number" in the "Live player data" module of the SSA Bridge card (it ships OFF). Until then a rental is priced against the LAST SAVE, which is as old as your save interval.');
    }

    // What they have and where the figure came from: `{ have, source }`, source 'live', 'db' or null.
    // The running game first; the save lags by the save interval. A live answer without the money key (the
    // bridge's `money` group is off by default) is absent, not zero, so it falls through to the save as 'db'.
    async function balanceOf(steamId, currency) {
      let p = null;
      try { p = await host.players.live(steamId); } catch (e) { p = null; }
      // A truncated live list (`liveTruncated`) is the wrong answer, not a short one: a player past the ceiling
      // would read as offline and be priced from the stale save. It is carried, not swallowed.
      const cut = !!(p && p.liveTruncated);
      if (p && p.source === 'live') {
        const v = currency === 'gold' ? finite(p.gold) : finite(p.money);
        if (v != null) return { have: v, source: 'live', cash: null, cut: false };
        warnLiveOff();
      } else if (p && p.source === 'db') {
        const v = currency === 'gold' ? finite(p.gold) : finite(p.bank);
        return { have: v, source: v == null ? null : 'db', cash: finite(p.cash), cut: cut };
      }
      const fin = host.players.finances(steamId) || {};
      const v = currency === 'gold' ? finite(fin.gold) : finite(fin.bank);
      return { have: v, source: v == null ? null : 'db', cash: finite(fin.cash), cut: cut };
    }

    // Can they pay? `null` lets the rental through; a string is the refusal. Checked against the pool
    // `poolWord` names. `have === null` (nothing could answer) lets the charge decide. A short SAVED figure
    // still refuses and names the figure: the charge is a delta, so staleness can only misjudge the gate.
    async function affordError(steamId, o, c, extending) {
      if (c.free) return null;
      const need = Math.max(0, parseInt(o.amount, 10) || 0);
      const unit = unitOf(c, o.currency);
      const bal = await balanceOf(steamId, o.currency);
      // BEFORE the figure is looked at, because the figure is what is in doubt. A cut roster means
      // this player may be standing in the world while the payload says they are not, so the saved
      // balance beside it is not a reading of anything current. Refusing costs a retry; charging on
      // it is the stale-balance failure with nothing anywhere saying so.
      if (bal.cut) {
        host.logger.warn(`the running game answered with a CUT list of connected players, so ${steamId} could not be looked up live and the saved balance is not safe to price against. The rental was refused. This is the bridge's own ceiling being reached — tell its authors.`);
        return fill(txt(c, 'balanceListCut'), vars(c));
      }
      if (bal.have == null) return null;
      if (bal.have >= need) return null;
      let msg = fill(txt(c, extending ? 'notEnoughExtend' : 'notEnough'), vars(c, {
        unit: unit, need: need, have: bal.have, pool: txt(c, o.currency === 'gold' ? 'poolGold' : 'poolBank'),
      }));
      if (bal.source === 'db') msg += note(c, 'savedBalance');
      // The one piece of advice that actually fixes it, and only when it would. `cash` is
      // `user_profile.money_balance`, which this build of the game leaves NULL for every profile —
      // so in practice this never fires. It is kept rather than deleted because it costs nothing and
      // is correct the day the column starts carrying a figure again.
      const cash = bal.cash || 0;
      if (o.currency !== 'gold' && cash > 0 && (bal.have + cash) >= need) msg += ' ' + fill(txt(c, 'depositCash'), vars(c, { cash: cash }));
      return msg;
    }

    // Rent one vehicle. `who` = { steamId, discordId, playerName }; returns { ok, error, exp, vehId, v, o }.
    // One rental at a time per player, so a double click cannot pass the limits twice.
    const renting = new Set();

    async function rent(who, vehIdx, optIdx) {
      const out = await rentOnce(who, vehIdx, optIdx);
      noteRent(who, vehIdx, optIdx, out);
      return out;
    }
    async function rentOnce(who, vehIdx, optIdx) {
      const key = String(who.steamId || '');
      if (renting.has(key)) { const cb = forLang(who.lang); return { ok: false, code: 'busy', error: fill(txt(cb, 'busy'), vars(cb)) }; }
      renting.add(key);
      try { return await rentInner(who, vehIdx, optIdx); } finally { renting.delete(key); }
    }
    // How the last refused charge for a player went, handed from `rentInner` to `noteRent`.
    const lastPayFail = new Map();
    /** One line in the activity log for a rental asked for: what it was, and how it went. */
    function noteRent(who, vehIdx, optIdx, out) {
      try {
        const c = cfg();
        const v = (out && out.v) || c.vehicles[Number(vehIdx)] || null;
        const o = (out && out.o) || (v && (v.options || [])[Number(optIdx)]) || null;
        const sid = String(who.steamId || '');
        // A "still being processed" answer is the second of two calls; the first owns the entry.
        const pf = (out.ok || out.code === 'busy') ? null : (lastPayFail.get(sid) || null);
        if (out.code !== 'busy') lastPayFail.delete(sid);
        // The one refusal with no code of its own is the time window: its two lines are kept as
        // they always were, because the window rule is tested on them.
        const code = out.ok ? null : ((pf && pf.code) || out.code || 'closedNow');
        const price = (out.ok && !c.free && o) ? Math.max(0, parseInt(o.amount, 10) || 0) : 0;
        logAct({
          action: 'rent', result: out.ok ? 'ok' : (pf && pf.stray ? 'problem' : 'refused'), code,
          steamId: sid, playerName: who.playerName, rentalId: out.rentalId, vehName: (v && v.name) || '', via: who.via || '',
          said: out.ok ? '' : out.error,
          amount: price || null, currency: price ? (o.currency === 'gold' ? 'gold' : 'money') : null,
          minutes: o ? planMinutes(o) : null,
        });
      } catch (e) { host.logger.debug('activity: ' + e.message); }
    }

    async function rentInner(who, vehIdx, optIdx) {
      // The refusals below are said to whoever asked: a chat command passes the player's language,
      // Discord passes none.
      const c = forLang(who.lang);
      // Without the database there are no limits, no expiry and no removal — every rental would be
      // permanent and uncapped, while still charging. Refusing is the only honest answer; the log
      // says why so an owner can fix it rather than wonder where the vehicles came from.
      if (!db) {
        host.logger.error('rental refused: the plugin has no database, so limits and expiry cannot work');
        return { ok: false, code: 'noStorage', error: fill(txt(c, 'noStorage'), vars(c)) };
      }
      const v = c.vehicles[Number(vehIdx)];
      const o = v && (v.options || [])[Number(optIdx)];
      if (c.enabled === false) return { ok: false, code: 'disabled', error: fill(txt(c, 'disabled'), vars(c)) };
      if (!v || !o) return { ok: false, code: 'badChoice', error: fill(txt(c, 'badChoice'), vars(c)) };
      // Switched off on the Fleet screen. Not listed anywhere, so only an old number or an open
      // Discord menu reaches it — and it must not rent all the same.
      if (!offered(v) || !offeredPlan(o)) return { ok: false, code: 'offerOff', error: fill(txt(c, 'offerOff'), vars(c, { vehicle: v.name || vehWord(c) })) };
      if (!v.code) return { ok: false, code: 'noSpawnCode', error: fill(txt(c, 'noSpawnCode'), vars(c, { vehicle: v.name || '' })) };
      // A negative duration would expire at once after charging, so it is refused. Zero, blank and nonsense
      // stay an hour (`|| 60`) as they always have; the panel warns about them.
      if (parseInt(o.minutes, 10) < 0) {
        host.logger.warn(`rental refused: plan ${optIdx} on "${v.name || 'vehicle'}" has a NEGATIVE duration (${JSON.stringify(o.minutes)}), which would expire the moment it is paid for`);
        return { ok: false, code: 'badDuration', error: fill(txt(c, 'badDuration'), vars(c, { vehicle: v.name || '' })) };
      }

      // Before the limits, because "you already have one" is the wrong complaint to hand somebody
      // whose real problem is that the shop is shut.
      const winErr = windowError(c, v, o);
      if (winErr) return { ok: false, error: winErr };

      const lim = limitsWhy(who.steamId, vehIdx, v, c);
      if (lim) return { ok: false, code: lim.code, error: lim.error };
      if (c.requireOnline && isOnline(who.steamId) === false) return { ok: false, code: 'mustBeOnline', error: fill(txt(c, 'mustBeOnline'), vars(c)) };

      // need a valid in-game position — never spawn a phantom vehicle at 0,0,0
      const loc = await playerLoc(who.steamId);
      if (!loc || (!loc.x && !loc.y && !loc.z)) return { ok: false, code: 'notFound', error: fill(txt(c, 'notFound'), vars(c)) };
      const sec = await sectorAllowed(loc);
      if (!sec.ok) return { ok: false, code: 'notAllowedHere', error: fill(txt(c, 'notAllowedHere'), vars(c, { sector: sec.sector })) };

      // Asks the RUNNING GAME for the balance, not the last save (see `affordError`). This used to
      // read `SCUM.db` only, so for as long as the save interval a player who had just been paid was
      // refused and one who had just spent it all was let through.
      const affErr = await affordError(who.steamId, o, c);
      if (affErr) return { ok: false, code: affordCode(affErr, c), error: affErr };

      // What was already parked here, so the vehicle we are about to spawn can be told apart from
      // the player's own. Taken BEFORE the spawn — after it, the two are indistinguishable.
      const before = await vehicleIdSet();

      // spawn FIRST and verify it worked; only charge on success, so an offline/failed bridge never bills the player
      // offset ~3m to the side so the vehicle doesn't spawn on the renter's head (crushing them)
      const spawnRes = await host.server.command(fill(c.spawnCmd, { code: v.code || '', x: loc.x + 300, y: loc.y, z: loc.z, steamid: who.steamId }));
      if (!ran(spawnRes)) {
        // Three failures, one message: refused, missing, or dispatched with no executor (`confirmed: false`).
        // The spawn is verified before money moves.
        const unconfirmed = !!(spawnRes && spawnRes.ok !== false && spawnRes.confirmed === false);
        if (unconfirmed) {
          host.logger.warn(`rental refused: the bridge dispatched the spawn with no executor (nobody in the world), so the game could not confirm the ${v.name || 'vehicle'} exists. Nobody was charged.`);
        }
        const key = unconfirmed ? 'rentFailedUnconfirmed'
          : (spawnRes && /unavailable|offline|refused/i.test(String(spawnRes.error || ''))) ? 'rentFailedNoBridge'
            : 'rentFailedSpawn';
        return { ok: false, code: key, error: fill(txt(c, key), vars(c, { vehicle: v.name || vehWord(c) })) };
      }
      // ⚠ **A SPAWN CAN BE DISPATCHED, CONFIRMED, AND STILL HAVE SPAWNED NOTHING.** That is what a
      // stale code is: the command is perfect, the game answers *"'X' is not allowed to be spawned."*,
      // and `ran()` above is entirely right that it ran. Charging on "it ran" is what put 500 on the
      // bill for a vehicle that never existed after a game update moved the blueprint ids. The bridge
      // has carried the game's own verdict all along; nothing here had ever read it. `null` — an
      // owner's own spawn template, an older bridge — is judged by nothing.
      if (spawnVerdict(spawnRes) === 'refused') {
        host.logger.warn(`rental refused: the game declined to spawn "${v.code}" — ${spawnSaid(spawnRes)}. Nobody was charged. A spawn code that stops working like this is almost always one a game update has moved; check it against the item database.`);
        try {
          host.notify('admin.alert', {
            message: `Vehicle rental: the game refused to spawn "${v.code}" (${v.name || 'vehicle'}) — ${spawnSaid(spawnRes)}. Nobody was charged. Check the spawn code.`,
            severity: 'warning',
          });
        } catch (e) { /* notifications are optional */ }
        return { ok: false, code: 'spawnRefused', error: fill(txt(c, 'spawnRefused'), vars(c, { vehicle: v.name || vehWord(c) })) };
      }
      // A charge that silently fails hands out a free vehicle, so take the vehicle back rather than
      // leave the player with something they didn't pay for.
      const paid = await charge(who.steamId, o, 1);
      if (!paid.ok) {
        // Whether the vehicle could be taken back, for the log (see `noteRent`).
        let stray = false;
        // The payment failed, so take the vehicle back rather than leave the player with one they did
        // not pay for. This one CANNOT be deferred — it has to find the vehicle now to remove it.
        const orphan = spawnedIdFrom(spawnRes) || await captureVehicleId({ x: loc.x + 300, y: loc.y, z: loc.z }, before);
        if (orphan && c.removeCmd) {
          // The removal can fail too, and it fails by RETURNING — so an empty catch here covered a
          // case that never happens while missing the one that does. Either way the player is left
          // with a vehicle they did not pay for, which is worth saying out loud: it is the one
          // outcome of this branch that needs a human.
          let removed = false;
          try {
            const r = await host.server.command(fill(c.removeCmd, { vehId: orphan, steamid: who.steamId }));
            removed = ran(r);
          } catch (e) { removed = false; }
          if (!removed) { stray = true; host.logger.warn(`rental: payment failed and the vehicle (${orphan}) could NOT be removed — ${who.playerName || who.steamId} has a ${v.name || 'vehicle'} they did not pay for`); }
        } else if (!orphan) { stray = true; host.logger.warn('rental: payment failed and the spawned vehicle could not be found to remove — check for a stray ' + (v.name || 'vehicle')); }
        lastPayFail.set(String(who.steamId || ''), { code: paid.why === 'unconfirmed' ? 'chargeUnknown' : 'chargeFailed', stray: stray });
        // Which of the two it was decides the SENTENCE and nothing else: the rental is cancelled
        // either way, because handing out a vehicle on a payment nobody confirmed is the mistake in
        // the other direction. What must not happen is telling somebody whose money may be gone that
        // it certainly is not.
        return { ok: false, error: fill(txt(c, paid.why === 'unconfirmed' ? 'chargeUnknown' : 'chargeFailed'), vars(c, { vehicle: v.name || vehWord(c), price: money(o, c) })) };
      }

      const now = Date.now(), exp = now + planMinutes(o) * 60000;
      let rentalId = null;
      if (db) {
        const ins = db.prepare('INSERT INTO rentals (discordId,steamId,playerName,vehIdx,vehName,vehId,optIdx,startedAt,expiresAt,paidAmount,paidCurrency,paidMinutes,vehCode,vehKey) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(who.discordId || '', who.steamId, who.playerName || '', String(vehIdx), v.name || '', '', Number(optIdx), now, exp,
            c.free ? 0 : Math.max(0, parseInt(o.amount, 10) || 0), o.currency === 'gold' ? 'gold' : 'money', planMinutes(o), v.code || '',
            (typeof v.id === 'string' && v.id) ? v.id : null);
        rentalId = ins.lastInsertRowid;
      }
      // Filled in behind the confirmation — see captureLater.
      captureLater(rentalId, { x: loc.x + 300, y: loc.y, z: loc.z }, before, spawnedIdFrom(spawnRes));

      const told = await say(who.steamId, (cc) => fill(txt(cc, 'confirmed'), vars(cc, { player: who.playerName || '', vehicle: v.name || vehWord(cc), duration: fmtDur(planMinutes(o), durWords(cc)), price: cc.free ? txt(cc, 'free') : money(o, cc) })));
      host.notify('admin.alert', { message: 'Vehicle rented: ' + (v.name || '?') + ' by ' + (who.playerName || who.steamId), severity: 'info' });
      return { ok: true, exp: exp, rentalId: rentalId, v: v, o: o, told: told };
    }
    // Is that vehicle still in the world? Unknown (no id, no map data) means true, so a missing answer never
    // blocks the lifecycle. The running game is asked first and only its hit is believed; a live miss falls
    // through to the save.
    async function vehicleExists(vehId) {
      if (!vehId) return true;
      const live = await liveVehicles();
      if (live && live.some(function (v) { return v.id === String(vehId); })) return true;
      try {
        const w = host.map.world() || {};
        const vs = w.vehicles || [];
        if (!Array.isArray(vs) || !vs.length) return true;
        return vs.some(function (v) { return String(v.id) === String(vehId); });
      } catch (e) { return true; }
    }

    // ── in-game messaging ──
    // A chat failure never breaks a rental, but `say` answers whether it really said anything, so a command
    // handler can reply itself after a charge. The channel is checked against the set the bridge accepts.
    const CHAN_OK = { local: 1, global: 1, squad: 1, admin: 1, server: 1 };
    function safeChannel(ch) { const s = String(ch || '').toLowerCase(); return CHAN_OK[s] ? s : 'local'; }
    // `make` is a line, or a function building one from a config in the RECIPIENT's language — so a
    // reminder, an expiry and an admin's ending all reach each player in the language they chose.
    async function say(steamId, make) {
      const c = cfg();
      if (c.inGameNotify === false || !make || !steamId) return false;
      const text = typeof make === 'function' ? make(forLang(playerLang(steamId), cfg())) : make;
      if (!text) return false;
      try { await host.chat.dm(String(steamId), host.i18n ? { text: String(text) } : String(text), { channel: safeChannel(c.inGameChannel || 'local') }); return true; }
      catch (e) { host.logger.debug('in-game message failed: ' + e.message); return false; }
    }
    // The panel advertises {player} {vehicle} {duration} {price} {left} {sector} {cmd} {list} on
    // EVERY line, and `fill` replaces an unsupplied token with an empty string. So a line written
    // as "{player} returned {vehicle} — you get {price} back" arrived as " returned Rager — you
    // get  back": the promise was longer than the delivery. Every line now starts from the whole
    // set, and a caller overrides the parts it actually knows.
    const vars = (c, extra) => Object.assign({
      cmd: host.chat.prefix ? host.chat.prefix() : '/',
      player: '', vehicle: '', duration: '', price: '', left: '', sector: '', list: '', window: '', max: '',
      n: '', need: '', have: '', unit: '', pool: '', cash: '', expires: '',
    }, extra || {});

    // Sector rule. Async because map calibration is remote; null sector = unknown = allow.
    // Whether the map could name a sector the last time we asked. `null` = never asked yet, which
    // the panel reports as "unknown" rather than guessing either way.
    let sectorWorks = null;
    let lastSectorWarn = 0;
    async function sectorAllowed(loc) {
      const c = cfg();
      const allow = (c.allowedSectors || []).filter(Boolean).map(String);
      const block = (c.blockedSectors || []).filter(Boolean).map(String);
      if (!allow.length && !block.length) return { ok: true, sector: null };
      let sec = null;
      try { sec = host.map.sector ? await host.map.sector(loc.x, loc.y) : null; } catch (e) { sec = null; }
      if (!sec) {
        // No calibration: do not block on what we cannot see, but warn once an hour so the outage is findable.
        if (Date.now() - lastSectorWarn > 3600000) {
          lastSectorWarn = Date.now();
          host.logger.warn('sector restrictions are configured but the map could not say which sector the player is in, so they are NOT being applied. Map calibration comes from scumsa — check the manager can reach it.');
        }
        sectorWorks = false;
        return { ok: true, sector: null };
      }
      sectorWorks = true;
      const up = String(sec).toUpperCase();
      if (block.some(function (s) { return s.toUpperCase() === up; })) return { ok: false, sector: sec };
      if (allow.length && !allow.some(function (s) { return s.toUpperCase() === up; })) return { ok: false, sector: sec };
      return { ok: true, sector: sec };
    }


    /**
     * The plan this rental was actually sold on, from the row itself.
     *
     * Falls back to the configured plan for rows written before the price was recorded — those are
     * the only ones that can still be wrong, and only if the list has been reordered since.
     */
    function planOf(r, c) {
      if (r.paidAmount != null && r.paidCurrency) {
        return { amount: r.paidAmount, currency: r.paidCurrency, minutes: r.paidMinutes || 60, fromRow: true };
      }
      const v = (c.vehicles || [])[Number(r.vehIdx)];
      const o = v && (v.options || [])[Number(r.optIdx)];
      return o ? Object.assign({}, o, { fromRow: false }) : null;
    }

    // Everything a message about a rental can say, from the rental itself: every line gets the full set of
    // tokens the panel advertises.
    function rentalVars(r, c, extra) {
      const o = planOf(r, c);
      return vars(c, Object.assign({
        player: r.playerName || '',
        vehicle: r.vehName || vehWord(c),
        duration: o ? fmtDur(planMinutes(o), durWords(c)) : '',
        price: (c.free || !o) ? txt(c, 'free') : money(o, c),
        left: r.expiresAt ? fmtLeft(r.expiresAt - Date.now(), durWords(c)) : '',
      }, extra || {}));
    }

    /** Close a rental: remove the vehicle if it is still there, mark the row, tell the player. */
    async function endRental(r, reason) {
      const c = cfg();
      // Claim the row before doing anything: `WHERE active=1` makes the close atomic, so exactly one caller
      // (two `/return`s, the sweep, an Extend) gets `changes === 1` and owns the vehicle, refund and message.
      if (db) {
        const claim = db.prepare('UPDATE rentals SET active=0, endedReason=? WHERE id=? AND active=1').run(reason || 'expired', r.id);
        if (!claim || claim.changes !== 1) return { removed: false, stillThere: true, alreadyClosed: true };
      }
      // A rental can end while its vehicle is still being identified — a player who rents and
      // immediately returns, or an admin ending one straight away. Wait for that answer instead of
      // treating "not known yet" as "there is nothing to remove".
      const vehId = await vehIdOf(r);
      const stillThere = c.verifyVehicle === false ? true : await vehicleExists(vehId);
      let removed = false;
      if (vehId && c.removeCmd && stillThere) {
        try { const res = await host.server.command(fill(c.removeCmd, { vehId: vehId, steamid: r.steamId })); removed = ran(res); }
        catch (e) { removed = false; }
      }
      return { removed: removed, stillThere: stillThere };
    }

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

    // A menu option carries what it meant, not just where it sat: a fingerprint of the fields the player
    // agreed to (what it spawns, its name, duration, price). An edit to any of them invalidates an open
    // menu instead of re-pointing it; reordering alone still works.
    function sigOf(s) {
      let h = 5381; const str = String(s);
      for (let k = 0; k < str.length; k++) h = ((h * 33) ^ str.charCodeAt(k)) >>> 0;
      return h.toString(36);
    }
    const vehSig = (v) => sigOf((v && v.code) + '|' + (v && v.name));
    // `amount`, not `price` — there is no `price` field anywhere in this plugin, so this read
    // `undefined` every time and the signature collapsed to `minutes|undefined|currency`. The
    // comment above promises the fingerprint covers "how long and how much"; it covered how long.
    // An owner re-pricing a plan while a player had the menu open charged them the NEW price for the
    // plan they agreed to at the OLD one, with no stale warning — the exact thing this exists to
    // prevent, silently not doing it.
    const optSig = (o) => sigOf((o && o.minutes) + '|' + (o && o.amount) + '|' + (o && o.currency));
    const STALE = (i) => { const ce = forLang(discordLang(i), cfg()); return fill(txt(ce, 'dcStale'), vars(ce)); };
    // "3.1f9x" → { idx: 3, sig: '1f9x' }
    function splitRef(raw) {
      const s = String(raw == null ? '' : raw);
      const dot = s.indexOf('.');
      return dot < 0 ? { idx: s, sig: '' } : { idx: s.slice(0, dot), sig: s.slice(dot + 1) };
    }

    async function openVehicleMenu(i) {
      const c = forLang(discordLang(i), cfg());
      if (c.enabled === false) return i.reply({ content: fill(txt(c, 'disabled'), vars(c)), ...EPHEMERAL });
      // What is on offer, and nothing else: a vehicle switched off is not in the menu. Each option
      // still carries the vehicle's REAL position, so the menu and a rental agree on which it is.
      const shown = offerList(c);
      if (!shown.length) return i.reply({ content: fill(txt(c, 'noVehicles'), vars(c)), ...EPHEMERAL });
      const B = host.discord.js;
      const menu = new B.StringSelectMenuBuilder().setCustomId(VEH).setPlaceholder(txt(c, 'dcChooseVehicle').slice(0, 150))
        // Out-of-hours vehicles stay in the menu with the reason in their description, for the same
        // reason the chat listing keeps them: a menu that changes shape through the evening teaches
        // players that things vanish, and the one question they have — when? — goes unanswered.
        .addOptions(shown.slice(0, 25).map(function (v) {
          const shut = windowError(c, v, null);
          return {
            label: (v.name || ('#' + (v.at + 1))).slice(0, 100),
            value: (v.at + '.' + vehSig(v)).slice(0, 100),
            description: (shut || fill(txt(c, 'dcPlanCount'), vars(c, { n: v.options.length }))).slice(0, 100),
          };
        }));
      return i.reply({ content: fill(txt(c, 'dcPickVehicle'), vars(c)), components: [host.discord.row(menu)], ...EPHEMERAL });
    }
    async function openDurationMenu(i, vehRef) {
      const c = forLang(discordLang(i), cfg()); const ref = splitRef(vehRef); const v = c.vehicles[Number(ref.idx)];
      if (!v || (ref.sig && vehSig(v) !== ref.sig)) return i.update({ content: STALE(i), components: [] });
      if (!offered(v)) return i.update({ content: fill(txt(c, 'offerOff'), vars(c, { vehicle: v.name || vehWord(c) })), components: [] });
      // The plans on offer, each keeping its real position for the value it sends back.
      const plans = (v.options || []).map(function (o, oi) { return { o: o, oi: oi }; }).filter(function (x) { return offeredPlan(x.o); });
      if (!plans.length) return i.update({ content: fill(txt(c, (v.options || []).length ? 'offerOff' : 'dcNoPlans'), vars(c, { vehicle: v.name || '' })), components: [] });
      const B = host.discord.js;
      const menu = new B.StringSelectMenuBuilder().setCustomId((OPT + ':' + ref.idx + '.' + vehSig(v)).slice(0, 100)).setPlaceholder(txt(c, 'dcChoosePlan').slice(0, 150))
        .addOptions(plans.slice(0, 25).map(function (x) {
          const o = x.o, oi = x.oi;
          const shut = windowError(c, v, o);
          const opt = {
            label: (fmtDur(planMinutes(o), durWords(c)) + ' — ' + (c.free ? txt(c, 'free') : money(o, c))).slice(0, 100),
            value: (oi + '.' + optSig(o)).slice(0, 100),
          };
          // The key is OMITTED rather than set to `undefined`. discord.js validates option objects at
          // the setter, and an explicitly-present key holding `undefined` is not the same input as an
          // absent one — the difference is a thrown error on the whole menu, for the plans that are
          // perfectly fine.
          if (shut) opt.description = shut.slice(0, 100);
          return opt;
        }));
      const shutNow = windowError(c, v, null);
      return i.update({ content: fill(txt(c, 'dcRenting'), vars(c, { vehicle: v.name || '' })) + (shutNow ? '\n' + shutNow : ''), components: [host.discord.row(menu)] });
    }

    async function processRental(i, vehRef, optRef) {
      const prof = host.players.linked(i.user.id);
      const lang = discordLang(i);
      if (!prof || !prof.steamId) { const ce = forLang(lang, cfg()); return i.update({ content: fill(txt(ce, 'dcLinkFirst'), vars(ce)), components: [] }); }
      // Check BEFORE the "Processing…" edit and before any money moves: a stale menu is not a
      // failed rental, it is a rental that must not start.
      const c0 = forLang(lang, cfg()); const vr = splitRef(vehRef); const or = splitRef(optRef);
      const v0 = c0.vehicles[Number(vr.idx)];
      const o0 = v0 && (v0.options || [])[Number(or.idx)];
      if (!v0 || !o0 || (vr.sig && vehSig(v0) !== vr.sig) || (or.sig && optSig(o0) !== or.sig)) {
        return i.update({ content: STALE(i), components: [] });
      }
      await i.update({ content: fill(txt(c0, 'dcProcessing'), vars(c0)), components: [] });
      const res = await rent({ steamId: prof.steamId, discordId: i.user.id, playerName: prof.name || prof.discordUsername || '', lang: lang || undefined, via: 'discord' }, vr.idx, or.idx);
      if (!res.ok) { try { await i.editReply({ content: res.error, embeds: [] }); } catch (e) {} return; }
      const embed = confirmEmbed(res.v, res.o, res.exp, forLang(lang, cfg()));
      try { await i.editReply(withUploads({ content: '', embeds: [embed] })); } catch (e) {}
      try { await host.discord.dm(i.user.id, { embeds: [embed] }); } catch (e) {}
    }

    async function doExtend(i, rentalId) {
      // Returning without replying leaves Discord showing the player "This interaction failed" and
      // no reason at all. Every path out of here answers.
      const lang = discordLang(i);
      const cd = forLang(lang, cfg());
      if (!db) return i.reply({ content: fill(txt(cd, 'dcNoStorage'), vars(cd)), ...EPHEMERAL });
      const r = db.prepare('SELECT * FROM rentals WHERE id=? AND active=1').get(Number(rentalId));
      if (!r) return i.reply({ content: fill(txt(cd, 'dcNotActive'), vars(cd)), ...EPHEMERAL });

      // Acknowledge first: Discord drops an interaction after three seconds and extending can take longer
      // (identification, charge, in-game line). Deferring buys 15 minutes.
      try { await i.deferReply(EPHEMERAL); } catch (e) { /* already acknowledged */ }
      const out = await extendRental(r, lang || undefined, 'discord');
      const said = out.ok ? fill(txt(cd, 'dcExtended'), rentalVars(r, cd, { expires: '<t:' + Math.floor(out.exp / 1000) + ':R>' })) : out.error;
      try { return await i.editReply({ content: said }); }
      catch (e) {
        // The edit window is gone (or the defer never landed). The player is in game, which is where
        // the vehicle is — tell them there instead of silently swallowing the outcome of a payment.
        try {
          await say(r.steamId, out.ok
            ? (cg) => fill(txt(cg, 'extendOk'), rentalVars(r, cg, { duration: out.o ? fmtDur(planMinutes(out.o), durWords(cg)) : '' }))
            : said);
        } catch (x) { /* nothing left to try */ }
        return null;
      }
    }

    /**
     * Extend one rental. Shared by the Discord button and the chat command.
     *
     * Guarded per rental for the same reason renting is: the Extend button on a reminder DM is easy
     * to hit twice, and both calls would charge before either had written the new expiry.
     */
    const extending = new Set();
    async function extendRental(r, lang, via) {
      const key = 'r' + r.id;
      let out;
      if (extending.has(key)) { const ce = forLang(lang); out = { ok: false, code: 'extendBusy', error: fill(txt(ce, 'extendBusy'), vars(ce)) }; }
      else {
        extending.add(key);
        try { out = await extendInner(r, lang); } finally { extending.delete(key); }
      }
      try {
        const c = cfg();
        const price = (out.ok && out.o && !c.free) ? Math.max(0, parseInt(out.o.amount, 10) || 0) : 0;
        logAct({
          action: 'extend', result: out.ok ? 'ok' : (out.code === 'extendRaceFailed' || out.code === 'extendRaceUnknown' ? 'problem' : 'refused'),
          code: out.ok ? null : (out.code || 'closedNow'), steamId: r.steamId, playerName: r.playerName, rentalId: r.id,
          vehName: r.vehName, via: via || '', said: out.ok ? '' : out.error,
          amount: price || null, currency: price ? (out.o.currency === 'gold' ? 'gold' : 'money') : null,
          minutes: out.o ? planMinutes(out.o) : null,
        });
      } catch (e) { host.logger.debug('activity: ' + e.message); }
      return out;
    }

    // `lang` is the language of whoever asked (a chat command); Discord passes none.
    async function extendInner(r, lang) {
      const c = forLang(lang);
      // ⚠ **"RENTALS ENABLED" OFF STILL SOLD EXTENSIONS.** The master switch was read by renting
      // alone, so an owner who shut rentals for the evening went on taking money for more time on
      // every rental already out, and the Extend button on each reminder kept working. An extension
      // is a purchase; returning is not, and stays open.
      if (c.enabled === false) return { ok: false, code: 'disabled', error: fill(txt(c, 'disabled'), vars(c)) };
      if (c.allowExtend === false) return { ok: false, code: 'extendOff', error: fill(txt(c, 'extendOff'), vars(c)) };
      // The rental's OWN vehicle, by its id (see `vehicleOf`), not whatever sits at its old position.
      const v = vehicleOf(r, c);
      const o = planOf(r, c);
      const effMaxExt = (v && v.maxExtensions != null && v.maxExtensions !== '') ? Number(v.maxExtensions) : c.maxExtensions;
      if (effMaxExt && (r.extensions || 0) >= effMaxExt) return { ok: false, code: 'extendMaxed', error: fill(txt(c, 'extendMaxed'), rentalVars(r, c, { max: effMaxExt })) };
      if (!o) return { ok: false, code: 'extendNoPrice', error: fill(txt(c, 'extendNoPrice'), rentalVars(r, c)) };
      // More time on a vehicle or a plan that is no longer for sale is not for sale either. A
      // rental row from 1.11 on knows its vehicle; one that does not (its vehicle was deleted) is
      // not offered any more by definition.
      {
        const plan = v ? (v.options || [])[Number(r.optIdx)] : null;
        const gone = !!r.vehKey && !v;                       // its vehicle was deleted from the fleet
        const off = !!v && (!offered(v) || (plan && !offeredPlan(plan)));
        if (gone || off) return { ok: false, code: 'offerOff', error: fill(txt(c, 'offerOff'), rentalVars(r, c)) };
      }
      // An extension is a fresh purchase at the same price, so it obeys the same window; the running rental
      // is not cut short. The window comes from the configured plan, the amount from the row.
      const extWinErr = windowError(c, v, v && (v.options || [])[Number(r.optIdx)]);
      if (extWinErr) return { ok: false, error: extWinErr };
      // Extending is the same transaction as renting, so "must be in-game" covers it. Returning does not:
      // handing a vehicle back is how a player stops paying.
      if (c.requireOnline && isOnline(r.steamId) === false) return { ok: false, code: 'extendMustBeOnline', error: fill(txt(c, 'extendMustBeOnline'), rentalVars(r, c)) };
      // `endRental` checks this before claiming to have removed something; extending has to check it
      // before taking money for more time on it. Someone else blowing the car up at minute 50 should
      // not cost the renter another full price at minute 55.
      const liveId = await vehIdOf(r);
      if (c.verifyVehicle !== false && liveId && !(await vehicleExists(liveId))) {
        return { ok: false, code: 'extendGone', error: fill(txt(c, 'extendGone'), rentalVars(r, c)) };
      }
      const affErr = await affordError(r.steamId, o, c, true);
      if (affErr) return { ok: false, code: affordCode(affErr, c) === 'notEnough' ? 'notEnoughExtend' : 'balanceListCut', error: affErr };
      // Same rule as renting: if the charge doesn't land, don't hand out the time.
      const paid = await charge(r.steamId, o, 1);
      if (!paid.ok) return { ok: false, code: paid.why === 'unconfirmed' ? 'extendUnknown' : 'extendFailed', error: fill(txt(c, paid.why === 'unconfirmed' ? 'extendUnknown' : 'extendFailed'), rentalVars(r, c)) };
      const exp = Math.max(Date.now(), r.expiresAt) + planMinutes(o) * 60000;
      // `AND active=1`, and check it landed. Without it a player could click Extend on the reminder
      // DM at the exact moment the sweep expired the rental: they were charged, the row was already
      // closed, and the vehicle had just been destroyed. The charge has already happened by this
      // point, so a lost race is refunded rather than pocketed.
      const upd = db.prepare('UPDATE rentals SET expiresAt=?, reminded=0, extensions=extensions+1 WHERE id=? AND active=1').run(exp, r.id);
      if (!upd || upd.changes !== 1) {
        // The charge HAS happened by here, so this sentence is only true if the refund also lands.
        // It used to be said unconditionally — including when the refund threw, and including when
        // the refund came back unconfirmed, which is the case where the player is most likely to be
        // out of pocket and was told most firmly that they were not.
        let back = { ok: false, why: 'refused' };
        try { back = await charge(r.steamId, o, -1); }
        catch (e) { back = { ok: false, why: 'refused' }; }
        if (!back.ok) host.logger.warn(`rental #${r.id}: extension lost the race and the refund ${back.why === 'unconfirmed' ? 'could NOT BE CONFIRMED (it may or may not have been paid)' : 'FAILED'} — check ${r.playerName || r.steamId}`);
        const raceKey = back.ok ? 'extendRace' : (back.why === 'unconfirmed' ? 'extendRaceUnknown' : 'extendRaceFailed');
        return { ok: false, code: raceKey, error: fill(txt(c, raceKey), rentalVars(r, c)) };
      }
      const told = await say(r.steamId, (cc) => fill(txt(cc, 'extendOk'), rentalVars(r, cc, { duration: fmtDur(planMinutes(o), durWords(cc)) })));
      return { ok: true, exp: exp, v: v, o: o, told: told };
    }

    // A picture the owner UPLOADED (`/uploads/…`) cannot be fetched by Discord, so the manager
    // attaches the file to the message: `pic` names it the way an embed must, `withUploads` adds the
    // file to a reply this plugin sends itself (`host.discord.send` and `.dm` do it on their own).
    // An older manager has neither helper and has no uploads to attach.
    function pic(u) { return (u && host.discord && typeof host.discord.imageUrl === 'function') ? (host.discord.imageUrl(u) || u) : u; }
    function withUploads(p) { return (host.discord && typeof host.discord.attachUploads === 'function') ? host.discord.attachUploads(p) : p; }

    function confirmEmbed(v, o, exp, cIn) {
      // The image the admin picked. The panel offers the field, fills it in automatically from the
      // item database when a vehicle is chosen, and saves it — and nothing ever read it back, so it
      // appeared nowhere a player could see.
      // `cIn` carries the reader's language (`forLang`); without one it is the bot's, as before.
      const c = cIn || cfg();
      const e = host.discord.embed().setTitle(txt(c, 'embConfirmed').slice(0, 256)).setColor(0x54c98a);
      if (v && v.image) { try { e.setThumbnail(pic(v.image)); } catch (err) { /* bad URL */ } }
      return e
        .addFields(
          { name: txt(c, 'embVehicle').slice(0, 256), value: v.name || '—', inline: true },
          { name: txt(c, 'embDuration').slice(0, 256), value: fmtDur(planMinutes(o), durWords(c)), inline: true },
          { name: txt(c, 'embPrice').slice(0, 256), value: c.free ? txt(c, 'free') : money(o, c), inline: true },
          { name: txt(c, 'embExpires').slice(0, 256), value: '<t:' + Math.floor(exp / 1000) + ':R>' },
        );
    }

    // ── in-game commands ──
    // Registered only while enabled, and again from the current config on every save, so a rename or the
    // on/off switch takes effect without a restart.
    let cmdOffs = [];
    function unregisterCommands() {
      cmdOffs.forEach(function (off) { try { if (typeof off === 'function') off(); } catch (e) {} });
      cmdOffs = [];
    }
    function registerCommands() {
      unregisterCommands();
      const c0 = cfg();
      if (c0.inGameCommands === false) { host.logger.info('in-game commands: off'); return; }

      // Where this player stands, for the built-in `/help`: active cap, rent cooldown (as a time) and daily
      // count, read from the plugin's own SQLite only. `limitsError`'s sentences are still English literals.
      const rentStatus = ({ steamId }) => {
        const c = forLang(playerLang(steamId));
        if (c.enabled === false) return { ready: false, why: fill(txt(c, 'disabled'), vars(c)) };
        const sid = String(steamId || '');
        // The global rent cooldown, as a moment rather than as a complaint.
        const gCd = Number(c.cooldownMinutes) || 0;
        if (gCd && db) {
          const last = db.prepare('SELECT MAX(startedAt) m FROM rentals WHERE steamId=?').get(sid).m;
          if (last && (Date.now() - last) < gCd * 60000) return { ready: false, until: last + gCd * 60000 };
        }
        const list = offerList(c);
        if (!list.length) return { ready: false, why: fill(txt(c, 'noVehicles'), vars(c)) };
        // Ready when ANY vehicle can be rented: a per-vehicle cap on one of six is not "you cannot
        // rent". The first vehicle's refusal is the one quoted, because a list of six is not a chat
        // line — and a server-wide cap refuses every vehicle identically anyway.
        let first = null;
        for (let i = 0; i < list.length; i++) {
          const why = limitsError(sid, list[i].at, list[i].src, c);
          if (!why) return { ready: true };
          if (first === null) first = why;
        }
        return first ? { ready: false, why: first } : { ready: true };
      };
      /** `/extend`, `/return` and `/myrent` are all about a rental you are holding right now. */
      const haveRentalStatus = ({ steamId }) => {
        const c = forLang(playerLang(steamId));
        return liveFor(String(steamId || '')).length ? { ready: true } : { ready: false, why: fill(txt(c, 'noRentals'), vars(c)) };
      };

      cmdOffs.push(host.chat.onCommand(cmdWord(c0.cmdRent, 'rent'), async function (ctx) {
        const c = forLang(ctx.lang);
        // The two refusals answered before any vehicle is chosen, logged like every other one.
        const refuse = (code) => {
          const line = fill(txt(c, code), vars(c));
          logAct({ action: 'rent', result: 'refused', code, steamId: ctx.steamId, playerName: ctx.name || '', via: 'chat', said: line });
          return reply(ctx, line);
        };
        if (c.enabled === false) return refuse('disabled');
        // What is ON OFFER, numbered the way it is shown: a vehicle or a plan switched off on the
        // Fleet screen is not listed, and the numbers a player types are the ones they were shown.
        // `vi` / `pi` are the real positions in the configuration, which is what a rental records.
        const list = offerList(c);
        if (!list.length) return refuse('noVehicles');
        const n = parseInt(ctx.args[0], 10);
        const p = parseInt(ctx.args[1], 10);
        // No arguments (or nonsense) → show what can be rented, numbered, so the next command is obvious.
        if (!Number.isFinite(n) || n < 1 || n > list.length) {
          // A plan that is out of hours is LISTED and marked, not hidden. Hiding it makes a menu that
          // changes shape through the evening, and a player who was told about a cheap night plan
          // yesterday cannot find it or learn when it comes back.
          const lines = list.map(function (v, idx) {
            const plans = v.options.map(function (o, oi) {
              return (oi + 1) + ') ' + fmtDur(planMinutes(o), durWords(c)) + (c.free ? '' : ' ' + money(o, c)) + (windowOpen(c, v, o) ? '' : ' ⏳');
            }).join('  ');
            return (idx + 1) + '. ' + (v.name || vehTitle(c)) + ' — ' + (plans || txt(c, 'noPlans')) + (windowOpen(c, v, null) ? '' : ' ⏳');
          });
          const anyShut = list.some(function (v) { return !windowOpen(c, v, null) || v.options.some(function (o) { return !windowOpen(c, v, o); }); });
          return reply(ctx, fill(txt(c, 'rentUsage'), vars(c, { list: fitLines(lines, txt(c, 'moreElsewhere')) + (anyShut ? '\n' + txt(c, 'closedMark') : '') })));
        }
        const v = list[n - 1];
        const opts = v.options;
        if (!Number.isFinite(p) || p < 1 || p > opts.length) {
          const plans = opts.map(function (o, oi) { return (oi + 1) + ') ' + fmtDur(planMinutes(o), durWords(c)) + (c.free ? '' : ' ' + money(o, c)) + (windowOpen(c, v, o) ? '' : ' ⏳'); }).join('  ');
          // Asking about one vehicle is specific enough to be told the actual times rather than a
          // symbol — this is the reply that answers "well, when then?".
          const shut = windowError(c, v, null);
          return reply(ctx, fill(txt(c, 'pickPlan'), vars(c, { vehicle: v.name || vehTitle(c), list: plans || txt(c, 'noPlansPick') })) + (shut ? '\n' + shut : ''));
        }
        const at = { vi: v.at, pi: opts[p - 1].at };
        const prof = host.players.bySteamId(ctx.steamId);
        const res = await rent({ lang: ctx.lang, via: 'chat', steamId: ctx.steamId, discordId: (prof && prof.discord_user_id) || (prof && prof.discordUserId) || '', playerName: ctx.name || (prof && prof.player_name) || '' }, String(at.vi), String(at.pi));
        if (!res.ok) return reply(ctx, res.error);
        // A command always answers: when `say()` did not fire (`inGameNotify` off) or failed (`res.told ===
        // false`), reply through `ctx.reply`, which is a different door.
        if (c.inGameNotify === false || res.told === false) {
          return reply(ctx, fill(txt(c, 'confirmed'), vars(c, { player: ctx.name || '', vehicle: (res.v && res.v.name) || vehWord(c), duration: res.o ? fmtDur(planMinutes(res.o), durWords(c)) : '', price: (c.free || !res.o) ? txt(c, 'free') : money(res.o, c) })));
        }
      }, { status: rentStatus }));

      cmdOffs.push(host.chat.onCommand(cmdWord(c0.cmdMine, 'myrent'), async function (ctx) {
        const c = forLang(ctx.lang);
        const rows = liveFor(ctx.steamId);
        if (!rows.length) return reply(ctx, fill(txt(c, 'noRentals'), vars(c)));
        const now = Date.now();
        const lines = rows.map(function (r) { return fill(txt(c, 'mineLine'), rentalVars(r, c, { left: fmtLeft(r.expiresAt - now, durWords(c)) })); });
        return reply(ctx, fitLines(lines, txt(c, 'moreElsewhere')));
      }, { status: haveRentalStatus }));

      cmdOffs.push(host.chat.onCommand(cmdWord(c0.cmdExtend, 'extend'), async function (ctx) {
        const c = forLang(ctx.lang);
        const rows = liveFor(ctx.steamId);
        if (!rows.length) {
          const line = fill(txt(c, 'noRentals'), vars(c));
          logAct({ action: 'extend', result: 'refused', code: 'noRentals', steamId: ctx.steamId, playerName: ctx.name || '', via: 'chat', said: line });
          return reply(ctx, line);
        }
        // The one running out first is the one they mean.
        const row = rows[0];
        const out = await extendRental(row, ctx.lang, 'chat');
        if (!out.ok) return reply(ctx, out.error);
        // Same as /rent: with in-game messages off — or with the line refused, which looks identical
        // to the player — extendRental's say() is silent, and this is the only thing that can tell
        // them their money bought more time. An extension is the one that costs twice when it does
        // not answer, because `maxExtensions` is unlimited by default.
        if (c.inGameNotify === false || out.told === false) {
          return reply(ctx, fill(txt(c, 'extendOk'), rentalVars(row, c, { duration: out.o ? fmtDur(planMinutes(out.o), durWords(c)) : '' })));
        }
      }, { status: haveRentalStatus }));

      cmdOffs.push(host.chat.onCommand(cmdWord(c0.cmdReturn, 'return'), async function (ctx) {
        const c = forLang(ctx.lang);
        // A refusal answers the player and goes in the log with its reason, in one step.
        const refuse = (code, line, r) => {
          logAct({ action: 'return', result: 'refused', code, steamId: ctx.steamId, playerName: ctx.name || (r && r.playerName) || '',
            rentalId: r ? r.id : null, vehName: r ? r.vehName : '', via: 'chat', said: line });
          return reply(ctx, line);
        };
        if (c.allowReturn === false) return refuse('returnOff', fill(txt(c, 'returnOff'), vars(c)));
        // `liveFor`, like /extend and /myrent. `activeFor()[0]` is the row expiring FIRST, which can
        // be one that ran out a moment ago and the minute sweep has not closed yet — so a player
        // holding that and a live rental was told "nothing to return" about the live one.
        const rows = liveFor(ctx.steamId);
        if (!rows.length) return refuse('noRentals', fill(txt(c, 'noRentals'), vars(c)));
        const r = rows[0];
        // An expired rental is not returnable. The sweep runs once a minute, so between expiry and
        // the next tick a player could hand back a rental that had already run out and collect the
        // full early-return refund — every single time, and for the whole backlog after a restart.
        if (r.expiresAt && r.expiresAt <= Date.now()) {
          return refuse('nothingToReturn', fill(txt(c, 'nothingToReturn'), vars(c)), r);
        }
        // Only a definite NO stops it — `available` absent or the health call failing is "I could
        // not find out", and refusing a return on that would strand a player whose bridge is fine.
        let health = null;
        try { health = await host.server.bridge(); } catch (e) { health = null; }
        if (health && health.available === false) return refuse('returnNoBridge', fill(txt(c, 'returnNoBridge'), vars(c)), r);
        const out = await endRental(r, 'returned');
        if (out.alreadyClosed) return refuse('nothingToReturn', fill(txt(c, 'nothingToReturn'), vars(c)), r);
        // What the log says happened to the money and the vehicle, filled in below.
        let back = null, backCode = null;
        // Refund only what was actually given back: no vehicle to reclaim, no refund.
        const pct = Math.max(0, Math.min(100, Number(c.refundPercent) || 0));
        let refundNote = '';
        // `out.removed` is not the test: the rental is closed by now, so the refund is owed even when the bridge
        // could not collect the vehicle. The note is about the VEHICLE, said only when nothing else is explained.
        const gone = !!(pct && !out.stillThere);
        if (pct) {
          const o = planOf(r, c);
          if (!o) { refundNote = note(c, 'refundNoPrice'); backCode = 'refundNoPrice'; }
          else {
            // A refund that fails must not be reported as a refund that happened. This used to be a
            // bare `catch {}` around a return value nobody read, so a bridge refusal reached the
            // player as "Thanks!" and nothing in their bank.
            let paid = { ok: false, why: 'refused' };
            try { paid = await charge(r.steamId, o, -(pct / 100)); } catch (e) { paid = { ok: false, why: 'refused' }; }
            // A refund is owed in free mode too (see `charge`), so it is logged whenever it was paid.
            if (paid.ok) back = { amount: -Math.round(Math.max(0, parseInt(o.amount, 10) || 0) * pct / 100), currency: o.currency };
            if (!paid.ok) {
              backCode = paid.why === 'unconfirmed' ? 'refundUnknown' : 'refundFailed';
              // "The refund could not be paid out" is a claim about the money, and on the
              // unconfirmed path it is a claim nobody can make: the delta went to the game's static
              // dispatch, which answers nothing at all. Saying it failed sends the player to an
              // admin to be paid twice.
              refundNote = note(c, paid.why === 'unconfirmed' ? 'refundUnknown' : 'refundFailed');
              host.logger.warn('rental #' + r.id + ': refund of ' + pct + '% '
                + (paid.why === 'unconfirmed'
                  ? 'could NOT BE CONFIRMED for ' + (r.playerName || r.steamId) + ' — it may or may not have been paid; check their balance before paying it by hand'
                  : 'FAILED for ' + (r.playerName || r.steamId)));
            } else if (gone) refundNote = note(c, 'refundGone');
          }
        } else if (gone) refundNote = note(c, 'refundGone');
        if (!out.removed && out.stillThere) {
          refundNote += note(c, 'returnStuck');
          backCode = backCode || 'returnStuck';
          host.logger.warn(`rental #${r.id}: returned but the vehicle could not be removed — it is still in the world untracked`);
        }
        const line = fill(txt(c, 'returned'), rentalVars(r, c)) + refundNote;
        logAct({ action: 'return', result: backCode && backCode !== 'refundNoPrice' ? 'problem' : 'ok', code: backCode,
          steamId: ctx.steamId, playerName: ctx.name || r.playerName, rentalId: r.id, vehName: r.vehName, via: 'chat',
          said: backCode ? line : '', amount: back && back.amount ? back.amount : null, currency: back && back.amount ? back.currency : null });
        return reply(ctx, line);
      }, { status: haveRentalStatus }));

      host.logger.info('in-game commands: ' + [cmdWord(c0.cmdRent, 'rent'), cmdWord(c0.cmdMine, 'myrent'), cmdWord(c0.cmdExtend, 'extend'), cmdWord(c0.cmdReturn, 'return')].map(function (n) { return (host.chat.prefix ? host.chat.prefix() : '/') + n; }).join(' '));
    }
    registerCommands();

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
          try {
            host.notify('admin.alert', {
              message: `Vehicle rental: ${orphans.length} active rental(s) have no identified vehicle and will not be cleaned up automatically. See the manager log for which.`,
              severity: 'warning',
            });
          } catch (e) { /* notifications are optional */ }
        }
      } catch (e) { host.logger.warn('could not check for rentals with no identified vehicle: ' + e.message); }
    }

    host.logger.info('Vehicle Rental System ready');
  },
};
