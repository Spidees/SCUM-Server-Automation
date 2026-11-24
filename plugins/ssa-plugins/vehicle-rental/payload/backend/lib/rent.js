'use strict';

// Vehicle Rental: renting and ending a rental, the in-game lines, and the sector rule.
// State the entry owns is read and set through `shared`, so there is one copy of it:
// lastSectorWarn, sectorWorks.

module.exports = {
  make(host, deps, shared) {
    const {
      affordCode, affordError, captureLater, captureVehicleId, cfg, charge, db, durWords, fill, fmtDur, fmtLeft,
      forLang, isOnline, limitsWhy, liveVehicles, logAct, money, offered, offeredPlan, planMinutes, playerLang,
      playerLoc, ran, spawnedIdFrom, spawnSaid, spawnVerdict, txt, vars, vehicleIdSet, vehIdOf, vehWord, windowError,
    } = deps;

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

    // Sector rule. Async because map calibration is remote; null sector = unknown = allow.
    // Whether the map could name a sector the last time we asked. `null` = never asked yet, which
    // the panel reports as "unknown" rather than guessing either way.
    async function sectorAllowed(loc) {
      const c = cfg();
      const allow = (c.allowedSectors || []).filter(Boolean).map(String);
      const block = (c.blockedSectors || []).filter(Boolean).map(String);
      if (!allow.length && !block.length) return { ok: true, sector: null };
      let sec = null;
      try { sec = host.map.sector ? await host.map.sector(loc.x, loc.y) : null; } catch (e) { sec = null; }
      if (!sec) {
        // No calibration: do not block on what we cannot see, but warn once an hour so the outage is findable.
        if (Date.now() - shared.lastSectorWarn > 3600000) {
          shared.lastSectorWarn = Date.now();
          host.logger.warn('sector restrictions are configured but the map could not say which sector the player is in, so they are NOT being applied. Map calibration comes from scumsa — check the manager can reach it.');
        }
        shared.sectorWorks = false;
        return { ok: true, sector: null };
      }
      shared.sectorWorks = true;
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

    return {
      endRental, planOf, rent, rentalVars, renting, say, vehicleExists,
    };
  },
};
