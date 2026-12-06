'use strict';

// Commands & Kits: who may use what and when: allow lists, cooldowns, time windows, the game clock and variants.
// State the entry owns is read and set through `shared`, so there is one copy of it:
// _warnedNoTimeApi, gameClockAt, gameClockWas.

module.exports = {
  make(host, deps, shared) {
    const {
      atOf, fill, hasVariant, K, ledger, msgText, pad2, wordsFor,
    } = deps;

    // allow/deny entries come from the UI as {steamId,name} objects (or bare strings) → normalise to IDs.
    const asIds = (arr) => (Array.isArray(arr) ? arr.map((e) => (e && typeof e === 'object') ? String(e.steamId || e.steamid || e.SteamID || '').trim() : String(e).trim()).filter(Boolean) : []);
    /**
     * Is this character registered to a Discord account?
     *
     * `bySteamId` is SYNCHRONOUS (`safe(() => …)` in host.js) — no promise to forget to await, which
     * matters because a promise is truthy and would answer "linked" for everybody.
     *
     * ⚠ The test is `prof.steamId`, not `prof`, and that is the guard the SDK page spells out: this
     * call handed back a raw database row for as long as it existed, so the named field was
     * `undefined` for every linked player there has ever been — and THIS PLUGIN's kit claim was one
     * of the two that told correctly-linked people to go and link. Fixed in the host; written the
     * documented way here so it cannot come back.
     */
    function isLinked(sid) {
      if (!sid) return false;
      const prof = host.players.bySteamId(String(sid));
      return !!(prof && prof.steamId);
    }
    function allowed(obj, sid) {
      const deny = asIds(obj && obj.deny); if (deny.includes(String(sid))) return false;
      const allow = asIds(obj && obj.allow); if (allow.length) return allow.includes(String(sid));
      return true;
    }
    /** Milliseconds until this player may use it again — 0 when they may now. */
    function cooldownLeftMs(id, cdHours, sid) {
      const cd = Math.max(0, Number(cdHours) || 0); if (cd <= 0) return 0;
      const last = atOf(ledger.get(K.claim(id, sid), 0));
      return Math.max(0, cd * 3600e3 - (Date.now() - last));
    }
    function cooldownLeftH(id, cdHours, sid) { return Math.ceil(cooldownLeftMs(id, cdHours, sid) / 3600e3); }
    /**
     * The same wait, in words, and the reason `{h}` was not simply fixed.
     *
     * `{h}` is documented as HOURS and rounds up, so one minute left of a day-long cooldown reads
     * "~1h" and a player waits an hour for something that was ready in sixty seconds. But the token
     * is in every message an owner has already written, and a token that silently starts saying
     * "25m" inside "~{h}h" would print "~25mh" on their server. So `{h}` keeps its meaning exactly
     * and `{left}` is the new one the shipped message uses — additive, which is the rule here.
     */
    function fmtLeft(ms, lang) {
      const w = wordsFor(lang);
      const s = Math.max(0, Math.ceil(Number(ms) / 1000));
      if (s >= 3600) { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return m ? fill(w.hm, { h, m }) : fill(w.h, { h }); }
      if (s >= 60) return fill(w.m, { m: Math.ceil(s / 60) });
      return fill(w.s, { s });
    }
    // ── time windows ─────────────────────────────────────────────────────────────
    // When a command or pack is available, on the server's wall clock, through the manager's own
    // evaluator (`host.time`, shared with Vehicle Rental). `windows: [ { days, from, to, tz } ]` is
    // not in the shipped defaults: absent is an empty list, always open. A manager too old to
    // evaluate one treats a configured window as closed, not ignored.
    function timeApi() {
      const t = host.time;
      if (t && typeof t.isOpen === 'function') return t;
      if (!shared._warnedNoTimeApi) {
        shared._warnedNoTimeApi = true;
        // host.time is missing, so every command or pack with a time window is treated as closed.
        host.logger.warn('host.time is missing: this manager is too old for time windows, so those entries stay closed. Update it.');
      }
      return null;
    }
    const hasWindows = (e) => !!(e && Array.isArray(e.windows) && e.windows.length);
    // Tidy a window list before it is stored (days out of order or twice, "3", whitespace), for a
    // config edited by hand or by an older panel. All seven days is stored as none: both mean every day.
    function normalizeWindows(list) {
      if (!Array.isArray(list)) return [];
      return list.map((w) => {
        if (!w || typeof w !== 'object') return w;
        const days = [];
        (Array.isArray(w.days) ? w.days : []).forEach((d) => {
          const n = Number(d);
          // Positive form: `n < 1 || n > 7` would let a NaN through.
          if (Number.isInteger(n) && n >= 1 && n <= 7 && days.indexOf(n) < 0) days.push(n);
        });
        days.sort((a, b) => a - b);
        return { days: days.length === 7 ? [] : days, from: String(w.from == null ? '' : w.from).trim(), to: String(w.to == null ? '' : w.to).trim(), tz: w.tz || null };
      });
    }
    /** Why this entry is out of hours, in words a player can act on — or `''` when it is open. */
    function windowWhy(entry, lang) {
      if (!hasWindows(entry)) return '';
      const t = timeApi();
      if (!t) return msgText('windowNeedsUpdate', lang);
      const r = t.isOpen(entry.windows);
      if (r.open) return '';
      // The manager's own sentence is English; a manager that knows the reader's language gets the
      // same facts in it, built out of the window itself.
      return host.i18n ? windowSentence(t, entry.windows, r, lang) : r.why;
    }
    const hhmmOf = (v) => { const m = /^\s*(\d{1,2})\s*:\s*(\d{2})\s*$/.exec(String(v == null ? '' : v)); return m ? { min: Number(m[1]) * 60 + Number(m[2]), text: `${pad2(Number(m[1]))}:${m[2]}` } : null; };
    /** A wait in words, for "which is in 3h 10m". */
    function waitWords(mins, lang) {
      const w = wordsFor(lang);
      const m = Math.max(1, Math.round(Number(mins) || 0));
      if (m < 60) return fill(w.m, { m });
      const h = Math.floor(m / 60), r = m % 60;
      if (h < 24) return r ? fill(w.hm, { h, m: r }) : fill(w.h, { h });
      const d = Math.floor(h / 24);
      return h % 24 ? fill(w.dh, { d, h: h % 24 }) : fill(w.d, { d });
    }
    /** "it is available Mon–Fri 20:00–22:00 on the server's real clock (Europe/Prague, GMT+02:00), not in-game time". */
    function windowSentence(t, list, r, lang) {
      const w = wordsFor(lang);
      const good = (Array.isArray(list) ? list : []).filter((x) => {
        try { return typeof t.validate === 'function' ? !!t.validate([x]).ok : true; } catch { return false; }
      });
      if (!good.length) return w.windowUnreadable;
      const daysOf = (days) => {
        const ds = [...new Set((Array.isArray(days) ? days : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))].sort((a, b) => a - b);
        if (!ds.length || ds.length === 7) return w.everyDay;
        let run = true;
        for (let i = 1; i < ds.length; i++) if (ds[i] !== ds[i - 1] + 1) { run = false; break; }
        if (run && ds.length > 2) return `${w.days[ds[0] - 1]}–${w.days[ds[ds.length - 1] - 1]}`;
        return ds.map((n) => w.days[n - 1]).join(', ');
      };
      const when = good.map((x) => {
        const a = hhmmOf(x.from), b = hhmmOf(x.to);
        if (!a || !b) return '';
        return `${daysOf(x.days)} ${a.text}–${b.text}${b.min < a.min ? ` ${w.pastMidnight}` : ''}`;
      }).filter(Boolean).join(' · ');
      let zone = '';
      try {
        const tz = good.map((x) => x && x.tz).find(Boolean) || null;
        const z = typeof t.zone === 'function' ? t.zone(tz) : null;
        zone = z && z.label && z.label !== 'server time' ? String(z.label) : '';
      } catch { zone = ''; }
      const wait = r && r.opensInMinutes != null ? waitWords(r.opensInMinutes, lang) : '';
      return fill(wait ? w.windowServerIn : w.windowServer, { when, zone: zone || w.zoneLocal, wait });
    }

    // ── the other clock: the game's own time of day ──────────────────────────────
    // `gameTime` is the hour in the game ("only at night"), ANDed with `windows`. An unreadable game
    // clock (the bridge module ships off) means the window is not applied, said on the panel, in the
    // log and through `/status`, never read as closed: hence three states, not a boolean.
    const nzNum = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
    // The clock comes from the bridge's Live player data module; both switches below are reads.
    const NO_GAME_CLOCK = 'the game clock is unreadable. Turn on "Read live player data" and '
      + '"Time of day and day length" in the SSA Bridge.';
    // Twenty seconds is 0.044 of a game hour at the default speed: one read per burst, not per claim.
    const GAME_CLOCK_MS = 20000;
    // `{ hour, unit, speed, speedUnit }` or `{ unknown, why }`; never throws. A missing `timeOfDay`
    // is unknown, never 0 (midnight).
    async function gameClock() {
      if (shared.gameClockWas && Date.now() - shared.gameClockAt < GAME_CLOCK_MS) return shared.gameClockWas;
      let w = null;
      try {
        const f = host.bridge && host.bridge.world;
        if (typeof f === 'function') w = await Promise.resolve(f.call(host.bridge)).catch(() => null);
      } catch (e) { w = null; }
      const hour = w ? nzNum(w.timeOfDay, NaN) : NaN;
      // Positive form, so a NaN hour cannot pass.
      const v = (Number.isFinite(hour) && hour >= 0 && hour < 24.0001)
        ? { hour, unit: 'game-hours', speed: nzNum(w.timeSpeed, null), speedUnit: 'game-hours-per-real-hour' }
        // The module's own sentence when it gave one: it names the switch that is off.
        : { unknown: true, why: (w && typeof w.note === 'string' && w.note.trim()) ? w.note.trim() : NO_GAME_CLOCK };
      shared.gameClockWas = v;
      shared.gameClockAt = Date.now();
      return v;
    }
    /** Whatever the last reading was, without asking. `null` before the first one has ever landed. */
    const gameClockCached = () => shared.gameClockWas;

    // Tidy a game window before it is stored: `enabled` only when `=== true`, whole hours in 0..24.
    function normalizeGameTime(g) {
      if (!g || typeof g !== 'object') return g;
      const h = (v, d) => Math.max(0, Math.min(24, Math.round(nzNum(v, d))));
      return { enabled: g.enabled === true, fromHour: h(g.fromHour, 0), toHour: h(g.toHour, 24) };
    }
    // Tidy a variant list before it is stored. The weight is read by `readWeight` (an unwritten or
    // empty weight is 1, a typed 0 is kept; `Number('')` is 0, so emptiness is tested first).
    function normalizeVariants(list) {
      if (!Array.isArray(list)) return [];
      return list.map((v, i) => {
        if (!v || typeof v !== 'object') return v;
        // The one reading, not a second copy of it.
        const weight = readWeight(v);
        return Object.assign({}, v, {
          id: String(v.id || ('v' + (i + 1))),
          name: String(v.name == null ? '' : v.name),
          enabled: v.enabled !== false,
          weight,
          items: Array.isArray(v.items) ? v.items : [],
          vehicles: Array.isArray(v.vehicles) ? v.vehicles : [],
          inventories: Array.isArray(v.inventories) ? v.inventories : [],
          actions: Array.isArray(v.actions) ? v.actions : [],
          message: String(v.message == null ? '' : v.message),
        });
      });
    }

    /** `{ on, from, to }` off whatever an owner set. `on: false` is every config written before this. */
    function gameWindowOf(entry) {
      const g = entry && entry.gameTime;
      if (!g || typeof g !== 'object' || g.enabled !== true) return { on: false };
      // Whole game hours, as a window is written.
      const h = (v, d) => Math.max(0, Math.min(24, Math.round(nzNum(v, d))));
      return { on: true, from: h(g.fromHour, 0), to: h(g.toHour, 24) };
    }
    /** `21:00` out of a whole game hour, for a sentence somebody reads. */
    const gameHHMM = (h) => `${String(Math.max(0, Math.min(24, Math.round(nzNum(h, 0)))) % 24).padStart(2, '0')}:00`;
    // Three states: open, closed, and blind (set but not applied: no game clock). `clock` is passed
    // in because `blockReason` runs synchronously from `/help`, which hands it the cache.
    function gameWindowState(entry, clock) {
      const win = gameWindowOf(entry);
      if (!win.on) return { applied: false, open: true, set: false };
      // 0–24 and from == to are both "all day", never "never".
      if (win.from === win.to || (win.from === 0 && win.to === 24)) return { applied: false, open: true, set: true, whole: true, win };
      if (!clock || clock.unknown) {
        return { applied: false, open: true, set: true, blind: true, win, why: (clock && clock.why) || NO_GAME_CLOCK };
      }
      const h = clock.hour;
      const open = win.from < win.to ? (h >= win.from && h < win.to) : (h >= win.from || h < win.to);
      return { applied: true, open, set: true, win, hour: h, speed: clock.speed };
    }
    /** Why this entry is out of GAME hours, in words a player can act on — or `''` when it is not. */
    function gameWindowWhy(entry, clock, lang) {
      const st = gameWindowState(entry, clock);
      if (st.open) return '';
      // The game hour now and the day speed belong in the sentence: the game clock runs at the
      // server's multiplier. Both halves are the owner's words (`windowGame`, `windowGameSpeed`).
      const speed = Number(st.speed) > 0 ? fill(msgText('windowGameSpeed', lang), { speed: st.speed }) : '';
      return fill(msgText('windowGame', lang), { from: gameHHMM(st.win.from), to: gameHHMM(st.win.to), now: gameHHMM(st.hour), speed });
    }
    /** The one sentence either clock gives for a refusal, whichever of the two is doing it. */
    const anyWindowWhy = (entry, clock, lang) => windowWhy(entry, lang) || gameWindowWhy(entry, clock, lang);

    // ── kit variants ─────────────────────────────────────────────────────────────
    // One list, two modes: `random` shares by weight (the panel shows the percentage), `rotate` goes
    // down the list in turn, per player. A variant is added to the kit's own contents, never a
    // replacement, so a kit gaining its first variant keeps giving what it gave. Weights summing to
    // zero fall back to the kit's own contents, never to "the first".
    const VARIANT_MODES = ['random', 'rotate'];
    const variantMode = (pack) => (VARIANT_MODES.indexOf(String(pack && pack.variantMode)) >= 0 ? String(pack.variantMode) : 'random');
    // The one reading of a weight (the save, the roll and, through its twin `varWeight()`, the
    // panel). Unwritten, empty or not a number is 1; a typed 0 is kept and means never; a negative
    // is a typo and reads 1. The two copies are driven against the same inputs by a check.
    function readWeight(v) {
      if (!v || typeof v !== 'object') return 1;
      const said = Object.prototype.hasOwnProperty.call(v, 'weight')
        && v.weight !== null && v.weight !== undefined
        && !(typeof v.weight === 'string' && String(v.weight).trim() === '');
      if (!said) return 1;
      const n = Number(v.weight);
      // Positive form: a NaN answers 1.
      return (Number.isFinite(n) && n >= 0) ? Math.min(Math.round(n), 1e6) : 1;
    }
    /** The share this variant takes of the pool. 0 is a real answer and means it never comes up. */
    const variantWeight = (v) => readWeight(v);
    /** The variants that can come up at all: present, an object, and not switched off. */
    function variantsOf(pack) {
      const raw = (pack && Array.isArray(pack.variants)) ? pack.variants : [];
      return raw.filter((v) => v && typeof v === 'object' && v.enabled !== false);
    }
    const VAR_CURSOR = (id, sid) => `var:${id}:${sid}`;
    // Which variant this claim gets, decided before delivery: `{ variant, index, mode, total, share }`
    // or `null` (no variant to add). It does not advance the rotation: `advanceVariant()` does, where
    // `recordUse` runs, after a delivery that happened.
    function pickVariant(pack, id, sid) {
      const list = variantsOf(pack);
      if (!list.length) return null;
      const mode = variantMode(pack);
      if (mode === 'rotate') {
        // The cursor is a count of claims, so an edited list shifts the turn by one, never resets it.
        const seen = Math.max(0, Number(ledger.get(VAR_CURSOR(id, sid), 0)) || 0);
        const index = seen % list.length;
        return { variant: list[index], index, mode, total: list.length, share: null };
      }
      const total = list.reduce((a, v) => a + variantWeight(v), 0);
      if (!(total > 0)) return null;          // positive form; nothing can come up, so nothing does
      // A zero weight is skipped outright and the roll compared before subtracting, so a roll of
      // exactly 0 cannot hand a switched-off first variant out.
      let roll = Math.random() * total;
      let last = null;
      for (let i = 0; i < list.length; i++) {
        const w = variantWeight(list[i]);
        if (!(w > 0)) continue;               // cannot come up, whatever the roll is
        last = { variant: list[i], index: i, mode, total: list.length, share: w / total };
        if (roll < w) return last;
        roll -= w;
      }
      // Rounding can leave a hair of `roll`: the last entry that could come up (never null here).
      return last;
    }
    // One step of a player's turn order, after a delivery that happened. Keyed by the pack id like
    // `recordUse`, so resetting claims resets the rotation too.
    function advanceVariant(pack, id, sid) {
      if (variantMode(pack) !== 'rotate') return;
      if (!variantsOf(pack).length) return;
      const k = VAR_CURSOR(id, sid);
      ledger.set({ [k]: (Number(ledger.get(k, 0)) || 0) + 1 });
    }
    /**
     * The kit as it will actually be delivered: its own contents with the chosen variant's added.
     *
     * A shallow object over the pack, so every other field — cost, cooldown, group, channel, the
     * allow and deny lists — is the pack's own and there is no second copy of any of them to drift.
     * Only the four reward lists and the message are combined, and the variant's message REPLACES
     * the kit's when it has one (two messages about one delivery is two lines in the player's chat
     * saying the same thing).
     */
    function resolvePack(pack, chosen) {
      if (!chosen || !chosen.variant) return pack;
      const v = chosen.variant;
      const ownsMessage = !!((v.message && String(v.message).trim()) || hasVariant(v.messageI18n));
      const join = (a, b) => (Array.isArray(a) ? a : []).concat(Array.isArray(b) ? b : []);
      return Object.assign({}, pack, {
        items: join(pack.items, v.items),
        vehicles: join(pack.vehicles, v.vehicles),
        inventories: join(pack.inventories, v.inventories),
        actions: join(pack.actions, v.actions),
        // The variant's message comes WITH its languages, or the kit's does: half of one and half of
        // the other would greet a German reader with the kit's line and everybody else with the
        // variant's.
        message: ownsMessage ? v.message : pack.message,
        messageI18n: ownsMessage ? v.messageI18n : pack.messageI18n,
      });
    }

    // Why a pack/command can't be used right now — or null if it can. `cmd` treats cooldown only.
    //
    // `clock` is the game's time of day, passed in rather than read: this runs on the `/help` path
    // too, which has no `await` and must never reach the bridge. `undefined` there is the same as
    // an unreadable clock, which means a game window is NOT APPLIED — see `gameWindowState`.
    function blockReason(entry, id, sid, isCommand, clock) {
      if (!allowed(entry, sid)) return 'notAllowed';
      // Straight after the deny list and before every other reason, and the ORDER is the point.
      // After `allowed()`: somebody on the deny list is refused whatever they do, so sending them
      // off to link an account would be a lie. Before the window and the cooldown, for the reason
      // the comment below gives about `closed` — a player who can never use this must not be told
      // to come back at eight.
      if (entry && entry.requireLinked && !isLinked(sid)) return 'notLinked';
      // After allow/deny and before everything else. A player who is denied outright must not be
      // told to come back at eight; a player who is merely early should hear that before they hear
      // about a cooldown that is not what is stopping them.
      if (windowWhy(entry)) return 'closed';
      // The game's clock, second, and it is its own refusal rather than a second `closed`. The order
      // between the two is the owner's real one: the wall clock decides whether the thing is on
      // offer this evening at all, the game clock decides whether this is the right time of day
      // inside it, and a player told the second while the first also refuses would come back in
      // game-night to a kit that is not running today.
      if (gameWindowWhy(entry, clock)) return 'closedGame';
      if (!isCommand && entry.group) { const chosen = ledger.get(K.group(entry.group, sid), ''); if (chosen && chosen !== id) return 'groupLocked'; }
      if (!isCommand) { const max = Math.max(0, Number(entry.maxClaims) || 0); if (max > 0 && (Number(ledger.get(K.count(id, sid), 0)) || 0) >= max) return 'maxClaims'; }
      const cd = Math.max(0, Number(entry.cooldownHours) || 0);
      const last = atOf(ledger.get(K.claim(id, sid), 0));
      if (cd > 0) { if ((Date.now() - last) < cd * 3600e3) return 'cooldown'; }
      else if (!isCommand && entry.trigger === 'welcome') { if (last !== 0) return 'alreadyClaimed'; }
      return null;
    }
    function recordUse(id, sid, name, group) {
      // One save for all of it, and before the caller reports anything — see the ledger above.
      const entries = {};
      entries[K.claim(id, sid)] = { at: Date.now(), name: name || '' };
      entries[K.count(id, sid)] = (Number(ledger.get(K.count(id, sid), 0)) || 0) + 1;
      if (group) entries[K.group(group, sid)] = id;
      ledger.set(entries);
    }

    return {
      advanceVariant, anyWindowWhy, blockReason, cooldownLeftH, cooldownLeftMs, fmtLeft, GAME_CLOCK_MS, gameClock,
      gameClockCached, gameHHMM, gameWindowOf, gameWindowWhy, NO_GAME_CLOCK, normalizeGameTime, normalizeVariants,
      normalizeWindows, pickVariant, recordUse, resolvePack, VAR_CURSOR, VARIANT_MODES, variantMode, windowWhy,
    };
  },
};
