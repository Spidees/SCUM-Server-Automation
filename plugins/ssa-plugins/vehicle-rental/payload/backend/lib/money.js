'use strict';

// Vehicle Rental: rental limits, what a game command really did, charging, and whether a player can pay.
// State the entry owns is read and set through `shared`, so there is one copy of it:
// _warnedLiveOff.

module.exports = {
  make(host, deps, shared) {
    const {
      cfg, db, durWords, fill, fin, fmtLeft, note, txt, unitOf, vars,
    } = deps;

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
    function warnLiveOff() {
      if (shared._warnedLiveOff) return;
      shared._warnedLiveOff = true;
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

    return {
      affordCode, affordError, charge, limitsError, limitsWhy, ran, spawnSaid, spawnVerdict,
    };
  },
};
