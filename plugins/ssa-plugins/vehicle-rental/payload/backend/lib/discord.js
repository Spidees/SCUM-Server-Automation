'use strict';

// Vehicle Rental: the Discord menus, extending a rental, and the confirmation embed.

module.exports = {
  make(host, deps, shared) {
    const {
      affordCode, affordError, cfg, charge, db, discordLang, durWords, EPHEMERAL, fill, fmtDur, forLang, isOnline,
      logAct, money, offered, offeredPlan, offerList, OPT, planMinutes, planOf, rent, rentalVars, say, txt, vars, VEH,
      vehicleExists, vehicleOf, vehIdOf, vehWord, windowError,
    } = deps;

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

    return {
      doExtend, extending, extendRental, openDurationMenu, openVehicleMenu, pic, processRental,
    };
  },
};
