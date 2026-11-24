'use strict';

// Vehicle Rental: time windows, where players and vehicles are, which vehicle a rental spawned, and the activity log.
// State the entry owns is read and set through `shared`, so there is one copy of it:
// _warnedNoTimeApi, _warnedWhereOff, actIns, actSeq, actWrites.

module.exports = {
  make(host, deps, shared) {
    const {
      db, fill, txt,
    } = deps;

    // ── time windows ──
    // One evaluator, `host.time`, shared with every plugin that offers windows, on the server's wall clock.
    // On a manager too old to have it, a configured window is treated as CLOSED (the safe direction) and logged.
    function timeApi() {
      const t = host.time;
      if (t && typeof t.isOpen === 'function') return t;
      if (!shared._warnedNoTimeApi) {
        shared._warnedNoTimeApi = true;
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
    // Where the player is standing, which is where the vehicle goes: the running game first
    // (`host.players.live`), the save (as of the last autosave) only when the game gives no finite position.
    async function playerLoc(steamId) {
      try {
        const p = (host.players && typeof host.players.live === 'function') ? await host.players.live(steamId) : null;
        if (p && p.source === 'live') {
          const x = fin(p.x), y = fin(p.y), z = fin(p.z);
          if (x != null && y != null && z != null && (x || y || z)) return { x: Math.round(x), y: Math.round(y), z: Math.round(z), source: 'live' };
          if (!shared._warnedWhereOff) {
            shared._warnedWhereOff = true;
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
    if (db) { try { shared.actIns = db.prepare('INSERT INTO activity (at,action,result,code,steamId,playerName,rentalId,vehName,via,said,amount,currency,minutes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)'); } catch (e) { shared.actIns = null; } }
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
        if (shared.actIns) {
          const r = shared.actIns.run(row.at, row.action, row.result, row.code, row.steamId, row.playerName, row.rentalId, row.vehName,
            row.via, row.said, row.amount, row.currency, row.minutes);
          row.id = Number(r.lastInsertRowid);
          if (++shared.actWrites % 100 === 0) {
            try { db.prepare('DELETE FROM activity WHERE id <= ?').run(row.id - ACT_KEEP); } catch (x) { /* kept a little longer */ }
          }
          return row;
        }
      } catch (err) { host.logger.debug('activity log write failed: ' + err.message); }
      row.id = ++shared.actSeq;
      actMem.push(row);
      if (actMem.length > 500) actMem.shift();
      return row;
    }
    /** The newest rows, newest first; `after` answers only rows newer than that id. */
    function actRows(limit, after) {
      const n = Math.max(1, Math.min(ACT_KEEP, Number(limit) || 1000));
      const since = Number(after) || 0;
      if (shared.actIns) {
        try { return db.prepare('SELECT * FROM activity WHERE id > ? ORDER BY id DESC LIMIT ?').all(since, n); }
        catch (e) { /* the session copy below */ }
      }
      return actMem.filter((r) => r.id > since).slice(-n).reverse();
    }
    /** Totals since `from`, for the stat header. */
    function actTotals(from) {
      const out = { rented: 0, refused: 0, extended: 0, returned: 0, expired: 0, ended: 0, problems: 0, money: 0, gold: 0 };
      const rows = shared.actIns ? (() => { try { return db.prepare('SELECT action, result, amount, currency FROM activity WHERE at >= ?').all(from); } catch (e) { return []; } })()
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

    return {
      ACT_KEEP, actMem, actRows, actTotals, captureLater, captureVehicleId, ensureVehicleIds, fin, isOnline, liveFor,
      liveVehicles, logAct, normalizeWindows, offered, offeredPlan, offerList, pendingCapture, playerLoc,
      spawnedIdFrom, vars, vehicleIdSet, vehicleOf, vehIdOf, windowError, windowOpen,
    };
  },
};
