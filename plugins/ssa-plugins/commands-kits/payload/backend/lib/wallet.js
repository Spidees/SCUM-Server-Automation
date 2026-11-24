'use strict';

// Commands & Kits: prices, the player's balance, charging, and the ledger of claims.

module.exports = {
  make(host, deps, shared) {
    const {
      msgText,
    } = deps;

    // ── currency ────────────────────────────────────────────────────────────────
    // One money pool (ECurrencyType Normal, the bank account) and one gold pool per player: the live
    // `money`, `#ChangeCurrencyBalance Normal` and `finances().bank` are the same pool.
    // `finances().cash` is a legacy column and never decides anything.
    // The owner's word for the pool in a player's line; admin log lines keep the English (`poolEn`).
    const poolWord = (cur, lang) => msgText(cur === 'gold' ? 'poolGold' : cur === 'fame' ? 'poolFame' : 'poolMoney', lang);
    const poolEn = (cur) => (cur === 'gold' ? 'gold balance' : cur === 'fame' ? 'fame' : 'bank account');
    /** The owner's word for a currency, for `{currency}`. An unknown one is shown as it was set. */
    const curWord = (cur, lang) => {
      const k = { money: 'curMoney', gold: 'curGold', fame: 'curFame', free: 'curFree' }[String(cur || '')];
      return k ? msgText(k, lang) : (cur == null ? '' : String(cur));
    };
    const finite = (v) => ((typeof v === 'number' && Number.isFinite(v)) ? v : null);

    // The bridge's live `money` and `fame` groups ship off; said once per group per boot.
    const _warnedLiveOff = {};
    function warnLiveOff(currency) {
      const grp = currency === 'fame' ? 'fame' : 'money';
      if (_warnedLiveOff[grp]) return;
      _warnedLiveOff[grp] = true;
      host.logger.warn(`the SSA Bridge sent no ${grp} for this player. Turn on "${grp === 'fame' ? 'Fame points and level' : 'Money, gold and account number'}" on the Live player data card in Plugins → SSA Bridge.`);
    }

    // What the player has and where the figure came from: `{ have, source }`, source 'live', 'db' or
    // null. The running game first, the save only as a fallback (it lags by the save interval).
    // A live answer without the money key falls through to the save: absent is not zero.
    // `have: null` is "cannot say", which lets the charge decide rather than refusing.
    async function balanceOf(steamId, currency) {
      if (currency !== 'money' && currency !== 'gold' && currency !== 'fame') return { have: null, source: null };
      let p = null;
      try { p = await host.players.live(steamId); } catch (e) { p = null; }
      // A cut live list (`liveTruncated`) answers 'db' for a player who may be in the world, so the
      // saved figure is not current: flagged here and refused in `affordGate`.
      const cut = !!(p && p.liveTruncated);
      if (p && p.source === 'live') {
        // Live keys: `money` (ECurrencyType Normal), `gold` (Gold), `fame`.
        const v = currency === 'money' ? finite(p.money) : currency === 'gold' ? finite(p.gold) : finite(p.fame);
        if (v != null) return { have: v, source: 'live', cut: false };
        warnLiveOff(currency);
      } else if (p && p.source === 'db') {
        // The same values under the save's names; `bank` is the pool the live `money` names.
        const v = currency === 'money' ? finite(p.bank) : currency === 'gold' ? finite(p.gold) : finite(p.FamePoints);
        return { have: v, source: v == null ? null : 'db', cut: cut };
      }
      // No money group or no answer at all: ask the save directly.
      const v = currency === 'fame'
        ? finite((host.players.stats(steamId) || {}).FamePoints)
        : finite((host.players.finances(steamId) || {})[currency === 'gold' ? 'gold' : 'bank']);
      return { have: v, source: v == null ? null : 'db', cut: cut };
    }

    // The affordability gate for both call sites: `null` lets the claim through, `{ have, source }`
    // refuses. The charge is a delta, so a stale figure cannot take the wrong amount, but the game
    // allows a negative balance, so a saved figure that is short still refuses, out loud.
    async function affordGate(steamId, cost) {
      const bal = await balanceOf(steamId, cost.currency);
      // A cut roster refuses before the figure is looked at: the figure is what is in doubt.
      if (bal.cut) return { cut: true, have: bal.have, source: bal.source };
      if (bal.have == null) return null;                       // cannot say — the charge decides
      if (bal.have >= Number(cost.amount)) return null;
      return bal;
    }
    /** The three tokens an `insufficient` line needs, so both call sites fill them identically. */
    const shortVars = (short, currency, lang) => ({
      have: short.have,
      pool: poolWord(currency, lang),
      asof: short.source === 'db' ? msgText('asofSave', lang) : '',
    });
    // Did that bridge call reach the game? `{ ok: false }` did not run; `confirmed: false` went to the
    // game's static entry point on an empty server and returned nothing, so it is not a success.
    // `confirmed` absent (any call with an executor, or an older manager) is a real confirmation.
    const cmdOutcome = (r) => (!r || r.ok === false) ? 'refused' : (r.confirmed === false ? 'unconfirmed' : 'ok');

    // Take the price: `{ ok, why }`, `why` 'refused' or 'unconfirmed'. A failed charge returns rather
    // than throws, and the kit is already delivered, so the caller logs, alerts and marks it unpaid.
    async function charge(steamId, cost) {
      const amt = Math.abs(Number(cost.amount) || 0); if (amt <= 0) return { ok: true, why: null };
      let cmd = null;
      // A delta, never an absolute set, so a stale reading never decides the amount.
      if (cost.currency === 'gold') cmd = `#ChangeCurrencyBalance Gold -${amt} ${steamId}`;
      else if (cost.currency === 'fame') cmd = `#ChangeFamePoints -${amt} ${steamId}`;
      else if (cost.currency === 'money') cmd = `#ChangeCurrencyBalance Normal -${amt} ${steamId}`;
      if (!cmd) return { ok: true, why: null };    // free / unknown currency — nothing to take
      try {
        const out = cmdOutcome(await host.server.command(cmd));
        if (out === 'ok') host.logger.debug(`took ${amt} from ${steamId}'s ${poolEn(cost.currency)}`);
        return out === 'ok' ? { ok: true, why: null } : { ok: false, why: out };
      } catch (e) {
        host.logger.warn(`charge command threw for ${steamId}: ${e.message}`);
        return { ok: false, why: 'refused' };
      }
    }
    // "They were not charged", said the same way from both call sites: a refused charge did not
    // happen, an unconfirmed one may have, so the admin is told to check before reversing anything.
    function reportUnpaid(steamId, name, cost, what, why) {
      // The pool is named so whoever reconciles it knows which balance to look at.
      const price = `${Math.abs(Number(cost.amount) || 0)} ${cost.currency} (${poolEn(cost.currency)})`;
      if (why === 'unconfirmed') {
        host.logger.warn(`${name || steamId} received "${what}"; the ${price} charge could NOT BE CONFIRMED. Check their balance before reversing anything.`);
      } else {
        host.logger.warn(`${name || steamId} received "${what}" but the ${price} charge failed. Reconcile by hand if needed.`);
      }
      try {
        host.notify('admin.alert', {
          message: why === 'unconfirmed'
            ? `Commands & Kits: ${name || steamId} got "${what}"; the ${price} charge is unconfirmed. Check their balance.`
            : `Commands & Kits: ${name || steamId} got "${what}" without paying (${price}) — the charge failed. Check the bridge.`,
          severity: 'warning',
        });
      } catch (e) { /* notifications are optional */ }
    }
    const isPaid = (cost) => !!(cost && cost.currency && cost.currency !== 'free' && Number(cost.amount) > 0);

    // ── claim store (per-player usage) ────────────────────────────────────────────
    // claim:<id>:<sid>  → { at, name }   last use (cooldown / once)
    // count:<id>:<sid>  → number         total uses (maxClaims)
    // group:<grp>:<sid> → <id>           which pack was chosen from a mutex group
    const K = {
      claim: (id, sid) => `claim:${id}:${sid}`,
      count: (id, sid) => `count:${id}:${sid}`,
      group: (g, sid) => `group:${g}:${sid}`,
    };
    const atOf = (rec) => (rec && typeof rec === 'object') ? Number(rec.at || 0) : Number(rec || 0);
    const nameOf = (rec) => (rec && typeof rec === 'object') ? (rec.name || '') : '';

    // ── the per-player ledger: claims, counts, group picks, saved positions, welcome times ──
    // One store key held in memory and written once per operation, before it reports anything (one
    // key each used to rewrite the store file up to five times per kit). Old per-player keys are
    // carried in once. An unreadable store also reads `{}`, so until the ledger is confirmed on disk
    // every read merges the store again; the merge errs towards "already claimed".
    const LEDGER_KEY = 'ledger';
    // An allow-list: `mergeFrom` drops any other prefix on the next restart. `var:` is the place in
    // a kit's variant rotation.
    const LEDGER_ENTRY = /^(claim|count|group|pos|wmsg|var):/;
    const WELCOME_MIN_GAP_MS = 5 * 60 * 1000;
    const ledger = (() => {
      const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
      const isObj = (v) => !!(v && typeof v === 'object' && !Array.isArray(v));
      const data = {};
      let onDisk = false;
      const dropped = new Set();     // deleted this session: a late merge must not bring them back
      let lazyPending = false;
      function mergeFrom(all) {
        const src = isObj(all[LEDGER_KEY]) ? all[LEDGER_KEY] : all;
        const now = Date.now();
        for (const k of Object.keys(src)) {
          if (!LEDGER_ENTRY.test(k) || dropped.has(k)) continue;
          const v = src[k];
          // A welcome time only matters for five minutes; an old one is not worth carrying.
          if (k.startsWith('wmsg:') && !(now - (Number(v) || 0) < WELCOME_MIN_GAP_MS)) continue;
          if (!own(data, k)) { data[k] = v; continue; }
          if (k.startsWith('count:')) data[k] = Math.max(Number(data[k]) || 0, Number(v) || 0);
          else if (k.startsWith('claim:') && atOf(v) > atOf(data[k])) data[k] = v;
        }
      }
      function catchUp() {
        if (onDisk) return;
        let all = null;
        try { all = host.store.all(); } catch (e) { all = null; }
        if (!isObj(all)) return;
        mergeFrom(all);
        if (isObj(all[LEDGER_KEY])) onDisk = true;
      }
      function save() {
        lazyPending = false;
        catchUp();
        const now = Date.now();
        for (const k of Object.keys(data)) if (k.startsWith('wmsg:') && !(now - (Number(data[k]) || 0) < WELCOME_MIN_GAP_MS)) delete data[k];
        try { host.store.set(LEDGER_KEY, data); } catch (e) { host.logger.error(`could not save the claim ledger: ${e.message}`); }
        if (!onDisk) { try { onDisk = isObj(host.store.get(LEDGER_KEY, null)); } catch (e) { onDisk = false; } }
      }
      catchUp();
      save();                          // the one-time carry-over, and the read-back that confirms it
      return {
        get(k, dflt) { catchUp(); return own(data, k) ? data[k] : dflt; },
        /** Write several entries in one save. `lazy` batches a welcome time into a later save. */
        set(entries, opts) {
          for (const k of Object.keys(entries)) { data[k] = entries[k]; dropped.delete(k); }
          if (opts && opts.lazy) {
            if (!lazyPending) { lazyPending = true; host.schedule.after(10000, () => { if (lazyPending) save(); }); }
            return;
          }
          save();
        },
        /** Delete every entry `pred(key, value)` picks, in one save. */
        drop(pred) {
          catchUp();
          let n = 0;
          for (const k of Object.keys(data)) if (pred(k, data[k])) { delete data[k]; dropped.add(k); n++; }
          save();
          return n;
        },
        entries() { catchUp(); return Object.assign({}, data); },
        flush() { if (lazyPending) save(); },
      };
    })();
    if (typeof host.onUnload === 'function') host.onUnload(() => { try { ledger.flush(); } catch (e) { /* unloading */ } });

    return {
      affordGate, atOf, charge, cmdOutcome, curWord, isPaid, K, ledger, nameOf, poolEn, reportUnpaid, shortVars,
      WELCOME_MIN_GAP_MS,
    };
  },
};
