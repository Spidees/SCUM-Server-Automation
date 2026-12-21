'use strict';

// Vehicle Rental: the in-game chat commands.
// State the entry owns is read and set through `shared`, so there is one copy of it:
// cmdOffs.

module.exports = {
  make(host, deps, shared) {
    const {
      cfg, charge, cmdWord, db, durWords, endRental, extendRental, fill, fitLines, fmtDur, fmtLeft, forLang,
      limitsError, liveFor, logAct, money, note, offerList, planMinutes, planOf, playerLang, rent, rentalVars, reply,
      txt, vars, vehTitle, vehWord, windowError, windowOpen,
    } = deps;

    function unregisterCommands() {
      shared.cmdOffs.forEach(function (off) { try { if (typeof off === 'function') off(); } catch (e) {} });
      shared.cmdOffs = [];
    }
    // The set last logged: a config save that leaves the commands alone writes no line.
    let saidCommands = null;
    function sayCommands(text) { if (text !== saidCommands) { saidCommands = text; host.logger.info('in-game commands: ' + text); } }
    function registerCommands() {
      unregisterCommands();
      const c0 = cfg();
      if (c0.inGameCommands === false) { sayCommands('off'); return; }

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

      shared.cmdOffs.push(host.chat.onCommand(cmdWord(c0.cmdRent, 'rent'), async function (ctx) {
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

      shared.cmdOffs.push(host.chat.onCommand(cmdWord(c0.cmdMine, 'myrent'), async function (ctx) {
        const c = forLang(ctx.lang);
        const rows = liveFor(ctx.steamId);
        if (!rows.length) return reply(ctx, fill(txt(c, 'noRentals'), vars(c)));
        const now = Date.now();
        const lines = rows.map(function (r) { return fill(txt(c, 'mineLine'), rentalVars(r, c, { left: fmtLeft(r.expiresAt - now, durWords(c)) })); });
        return reply(ctx, fitLines(lines, txt(c, 'moreElsewhere')));
      }, { status: haveRentalStatus }));

      shared.cmdOffs.push(host.chat.onCommand(cmdWord(c0.cmdExtend, 'extend'), async function (ctx) {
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

      shared.cmdOffs.push(host.chat.onCommand(cmdWord(c0.cmdReturn, 'return'), async function (ctx) {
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

      sayCommands([cmdWord(c0.cmdRent, 'rent'), cmdWord(c0.cmdMine, 'myrent'), cmdWord(c0.cmdExtend, 'extend'), cmdWord(c0.cmdReturn, 'return')].map(function (n) { return (host.chat.prefix ? host.chat.prefix() : '/') + n; }).join(' '));
    }

    return {
      registerCommands,
    };
  },
};
