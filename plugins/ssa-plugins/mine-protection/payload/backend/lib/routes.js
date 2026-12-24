'use strict';

// Mine Protection: the admin tab's endpoints and the Mines screen's filter. `shared` is the entry's
// live state (the scan timers, the removal jobs, the history), read and set through it so there is
// one copy of each.

const { performance } = require('perf_hooks');

/**
 * Does one row of the Mines screen match its filters?
 *
 * ⚠ THE SCREEN HAS A COPY OF THIS, and the two must agree: "Remove all matching" names a count that
 * the screen worked out, and the backend works the match out again at the press. A difference
 * between the two is a refusal ("the list changed"), never a different removal from the one the
 * admin confirmed. Every unknown matches nothing: a mine whose flag could not be told is neither
 * inside nor outside one, and a mine with no recorded age is not "older than" anything.
 */
function mineMatches(r, f, now) {
  f = f || {};
  if (f.type === '*watched') { if (!r.watched) return false; }
  else if (f.type && r.type !== f.type) return false;
  if (f.placer === '*unknown') { if (r.placerSteamId) return false; }
  else if (f.placer && r.placerSteamId !== f.placer) return false;
  if (f.flag === 'inside' && r.insideFlag !== true) return false;
  if (f.flag === 'outside' && r.insideFlag !== false) return false;
  if (f.flag === 'unknown' && r.insideFlag !== null && r.insideFlag !== undefined) return false;
  if (f.armed === 'armed' && r.armed !== true) return false;
  if (f.armed === 'disarmed' && r.armed !== false) return false;
  if (f.armed === 'unknown' && r.armed !== null && r.armed !== undefined) return false;
  if (f.sector && r.sector !== f.sector) return false;
  const days = Number(f.age) || 0;
  if (days > 0 && !(Number.isFinite(r.lastTouched) && now - r.lastTouched >= days * 86400000)) return false;
  const q = String(f.q || '').trim().toLowerCase();
  if (q && mineSearchText(r).toLowerCase().indexOf(q) < 0) return false;
  return true;
}
function mineSearchText(r) { return [r.id, r.name, r.type, r.placerName, r.placerSteamId, r.sector].join(' '); }

module.exports = {
  make(host, deps, shared) {
    const {
      cfg, reloadConfig, textDefaults, normalizeConfig, overlayConfig, TRAP_CATALOG, DEFAULT_TYPES, mapOk,
      handled, offenses, persistOffenses, persistRecent, resolvePlacer, codeOf, displayName, worldTraps, liveNote,
      FF_LIVE_STATES, ffPersist, ffScan, ffIn, ffLabel, liveWork, idsInLiveWork, bridgeSwitches, ffTypeOk, ffFinish,
      ffCancel, insideAnyFlag, cellKey, orTypeOk, inLiveFallenArea, rmCreate, ffSummary,
    } = deps;

    // ── admin-panel endpoints ──
    host.routes.get('/config', (req, res) => res.json(cfg()));
    host.routes.get('/text-defaults', (req, res) => {
      try { res.json(textDefaults()); } catch (e) { res.json({ english: {}, byLang: {} }); }
    });
    host.routes.post('/config', (req, res) => {
      try {
        // Over what is STORED first, filled from DEFAULTS second — see `overlayConfig`.
        const next = normalizeConfig(overlayConfig(host.store.get('config', {}), req.body || {}));
        host.store.set('config', next);
        reloadConfig();                            // what the store really holds now, not what was sent
        shared.lastRun = 0;                               // apply immediately (interval/type changes take effect now)
        shared.ffNextRun = 0;                             // and the fallen-flag switch too
        shared.orNextScan = 0;                            // and the search for mines outside every flag
        res.json({ ok: true, config: next });
      } catch (e) { res.status(500).json({ error: e.message }); }
    });

    // Rich picker data: every known mine/trap type with a display name, icon and how many are placed /
    // armed on THIS server right now — so the admin picks from real, illustrated options.
    host.routes.get('/catalog', (req, res) => {
      const counts = {};
      try {
        const traps = worldTraps();
        if (traps) for (const t of traps) {
          const k = t.type; if (!counts[k]) counts[k] = { placed: 0, armed: 0 };
          counts[k].placed++; if (t.armed === true) counts[k].armed++;
        }
      } catch (e) { /* counts optional */ }
      const items = TRAP_CATALOG.map((t) => ({
        type: t.type,
        name: host.items.name(t.code),
        code: t.code,
        image: host.items.image(t.code) || null,
        explosive: t.explosive,
        placed: (counts[t.type] && counts[t.type].placed) || 0,
        armed: (counts[t.type] && counts[t.type].armed) || 0,
      }));
      res.json({ items, defaults: DEFAULT_TYPES });
    });

    // ── the Mines screen: every placed mine and trap, with what each filter is decided on ─────────
    //
    // Every type, not only the watched ones: the screen is also where an owner removes mines by
    // conditions, and a mine of a type nobody watches is still a mine. Per row:
    //   • `insideFlag` — inside the square of ANY flag standing now (`null` when the base layer could
    //     not be read, and then no filter matches it as outside);
    //   • `inArea` — the punishment's own question (the placer's or their squad's flag), asked only for
    //     the watched types, exactly as before;
    //   • `lastTouched` — `_lastAccessTime` out of the trap's own XML in the save, in seconds: when the
    //     game last saw anybody handle it. 729 of the dev save's 729 placed traps carry it.
    //   • `sector` — the panel's own grid, `null` without a map calibration.
    const RM_MAX_REQUEST = 2000;
    const allTraps = () => worldTraps();
    // `host.db.scum` and the flag test run on the manager's own thread, so the Mines screen reads in
    // pages and hands the thread back between them: one pass over a large save held the manager up
    // for over a second.
    // A turn also ends on time: the flag test costs 84 ms a row on a save of 80,000 base elements, and
    // a hundred rows per turn held the manager for over eight seconds there.
    const PAGE_ROWS = 2000;
    const ROWS_PER_TURN = 100;
    const TURN_MS = 40;
    let turnAt = 0;
    const nextTurn = () => new Promise((r) => setImmediate(r)).then(() => { turnAt = performance.now(); });
    let touched = { at: 0, map: null };
    let touchedRead = null;
    async function readTouched(now) {
      const map = new Map();
      try {
        const codes = TRAP_CATALOG.map((t) => t.code).concat(['C4_Detonator_ES', 'C4_Keypad_ES', 'PracticeTrap_ES']);
        const sql = `SELECT e.id AS id, ie.xml AS xml FROM entity e JOIN item_entity ie ON ie.entity_id = e.id
          WHERE e.owning_entity_id IS NULL AND e.class IN (${codes.map(() => '?').join(',')})`;
        let after = null;
        for (;;) {
          const rows = host.db.scum.all(`${sql}${after === null ? '' : ' AND e.id > ?'} ORDER BY e.id LIMIT ${PAGE_ROWS}`,
            ...codes, ...(after === null ? [] : [after])) || [];
          for (const r of rows) {
            const m = /_lastAccessTime="(\d+)"/.exec(String((r && r.xml) || ''));
            if (m && Number(m[1]) > 0) map.set(String(r.id), Number(m[1]) * 1000);
          }
          if (rows.length < PAGE_ROWS) break;
          after = rows[rows.length - 1].id;
          if (!Number.isSafeInteger(after)) break;     // a key that cannot be bound back exactly ends the read
          await nextTurn();
        }
      } catch (e) { /* the rest of the ages are then unknown, never zero */ }
      touched = { at: now, map };
      return map;
    }
    async function touchedMap(now) {
      if (touched.map && now - touched.at < 60000) return touched.map;
      if (!touchedRead) touchedRead = readTouched(now).finally(() => { touchedRead = null; });
      return touchedRead;
    }
    const sectorOf = new Map();
    async function fillSectors(traps) {
      if (typeof host.map.sector !== 'function') return;
      const missing = traps.filter((t) => !sectorOf.has(String(t.id)) && Number.isFinite(Number(t.x)) && Number.isFinite(Number(t.y))).slice(0, 1500);
      await Promise.all(missing.map(async (t) => {
        let s = null;
        try { s = (await host.map.sector(Number(t.x), Number(t.y))) || null; } catch (e) { s = null; }
        sectorOf.set(String(t.id), s);
      }));
      if (sectorOf.size > 20000) sectorOf.clear();
    }
    /** Which live job or area holds each mine: `{ state: 'pending'|'sent', kind, job, parked }`. */
    function workById() {
      const out = new Map();
      for (const a of liveWork()) for (const id of Object.keys(a.mines || {})) {
        const st = a.mines[id] && a.mines[id].state;
        if (st === 'pending' || st === 'sent') out.set(String(id), { state: st, kind: a.kind || 'fallen', job: a.id, parked: !!a.parked && st === 'pending' });
      }
      return out;
    }

    async function mineRows(c, now) {
      const traps = allTraps();
      if (traps === null) return null;
      const scan = ffScan();
      const flags = scan ? Object.values(scan.flags || {}) : null;
      const marginCm = Math.max(0, Number(c.marginMeters) || 0) * 100;
      const watch = new Set(c.watchedTypes);
      const exempt = new Set(c.exemptSteamIds.map(String));
      const keep = new Set(c.keepMineIds.map(String));
      const work = workById();
      const tm = await touchedMap(now);
      const placers = new Map();
      await fillSectors(traps);
      const out = [];
      turnAt = performance.now();
      for (let i = 0; i < traps.length; i++) {
        if (i > 0 && i % ROWS_PER_TURN === 0) await nextTurn();
        if (performance.now() - turnAt >= TURN_MS) await nextTurn();
        const m = traps[i];
        const id = String(m.id);
        let placer = null;
        if (m.ownerId) { if (!placers.has(m.ownerId)) placers.set(m.ownerId, resolvePlacer(m.ownerId)); placer = placers.get(m.ownerId); }
        const sid = placer && placer.steamId;
        const watched = watch.has(m.type);
        const x = Number(m.x), y = Number(m.y);
        // THREE-VALUED, exactly like the enforcement path — and for the same reason. `!!` on the
        // manager's answer collapsed "the game database could not answer" into "outside their flag",
        // and the table then described a mine as an offence the plugin was declining to judge.
        const inArea = !watched ? null : (sid ? host.map.isInOwnerArea(sid, m.x, m.y, marginCm) : false);
        // Same rule for `armed`: the world scan OMITS the key when it could not read the trap's XML.
        const armed = (m.armed === true || m.armed === false) ? m.armed : null;
        const w = work.get(id) || null;
        out.push({
          id: m.id, type: m.type, code: codeOf(m), name: displayName(m), armed, watched,
          x: Math.round(x), y: Math.round(y), z: Math.round(Number(m.z) || 0),
          placerName: placer ? placer.name : null, placerSteamId: sid || null,
          inArea: (inArea === true || inArea === false) ? inArea : null,
          insideFlag: (flags && Number.isFinite(x) && Number.isFinite(y)) ? insideAnyFlag(flags, x, y, marginCm) : null,
          exempt: sid ? exempt.has(sid) : false, kept: keep.has(id),
          handled: handled.has(id), offences: sid ? (offenses[sid] || 0) : 0,
          sector: sectorOf.has(id) ? sectorOf.get(id) : null,
          lastTouched: tm.has(id) ? tm.get(id) : null,
          orphanSince: shared.orphans[id] ? shared.orphans[id].firstAt : null, orphanWait: shared.orphans[id] ? (shared.orphans[id].wait || null) : null,
          work: w ? w.state : null, workKind: w ? w.kind : null, workParked: w ? w.parked : false,
        });
      }
      out.flagsKnown = !!flags;
      return out;
    }

    // Overview of the old screen kept its order: armed & outside-flag & not-yet-handled first.
    host.routes.get('/mines', async (req, res) => {
      try {
        const c = cfg();
        const traps = allTraps();
      if (traps === null) return res.json({ mines: [], serverRunning: false });
        const now = Date.now();
        const out = await mineRows(c, now);
        const flagsKnown = out.flagsKnown;
        out.sort((a, b) => (Number(a.watched ? 0 : 1) - Number(b.watched ? 0 : 1)) || (Number(a.armed === true ? 0 : 1) - Number(b.armed === true ? 0 : 1)) || (Number(a.inArea === true) - Number(b.inArea === true)) || (Number(a.handled) - Number(b.handled)) || (b.offences - a.offences));
        res.json({ mines: out, serverRunning: true, flagsKnown, at: now });
      } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
    });

    // `GET /online` used to live here, for the exemption picker. The picker uses the panel's own
    // SSA.pickPlayer now — which is the point of having an SDK — so nothing called it.

    /**
     * The mines outside every flag, in squares of the map, for the Flags screen.
     *
     * Computed from THIS reading whether the clean-up is on or not: an owner deciding whether to
     * switch it on is asking exactly what it would remove. With it on, each group also carries how
     * long its mines have been waiting and why one is held (`grace`, `online`, `exempt`, `queued`,
     * `retry`), and how many wait for the game to load their area (`parked`).
     */
    function orphanGroups(c, now) {
      const scan = ffScan();
      if (!scan || !Array.isArray(scan.traps)) return null;
      const flags = Object.values(scan.flags || {});
      const marginCm = Math.max(0, Number(c.marginMeters) || 0) * 100;
      const want = orTypeOk(c);
      const keep = new Set(c.keepMineIds.map(String));
      const cells = new Map();
      for (const t of scan.traps) {
        if (!t || !want(t)) continue;
        const x = Number(t.x), y = Number(t.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        if (insideAnyFlag(flags, x, y, marginCm) || inLiveFallenArea(x, y)) continue;
        const id = String(t.id);
        const k = cellKey(x, y);
        let g = cells.get(k);
        if (!g) { g = { key: k, n: 0, kept: 0, armed: 0, sx: 0, sy: 0, sz: 0, types: {}, owners: {}, since: null, waits: {}, ids: [] }; cells.set(k, g); }
        if (keep.has(id)) { g.kept++; continue; }
        g.n++; g.ids.push(id); g.sx += x; g.sy += y; g.sz += Number(t.z) || 0;
        if (t.armed === true) g.armed++;
        g.types[t.type] = (g.types[t.type] || 0) + 1;
        const own = Number(t.ownerId) > 0 ? Number(t.ownerId) : 0;
        g.owners[own] = (g.owners[own] || 0) + 1;
        const o = c.orphanCleanup ? shared.orphans[id] : null;
        if (o) { g.since = g.since === null ? o.firstAt : Math.min(g.since, o.firstAt); const wt = o.wait || 'due'; g.waits[wt] = (g.waits[wt] || 0) + 1; }
        if (o && o.wait === 'retry' && o.retryAt) g.retryAt = g.retryAt ? Math.min(g.retryAt, o.retryAt) : o.retryAt;
      }
      const work = workById();
      const out = [];
      for (const g of cells.values()) {
        if (!g.n) { if (g.kept) out.push({ key: g.key, n: 0, kept: g.kept, x: null, y: null, z: null, types: {}, placers: [], armed: 0, since: null, dueAt: null, waits: {}, removing: 0 }); continue; }
        const placers = Object.keys(g.owners).map((pid) => {
          const p = Number(pid) > 0 ? resolvePlacer(Number(pid)) : null;
          return { name: p ? p.name : null, steamId: p ? p.steamId : null, n: g.owners[pid] };
        }).sort((a, b) => b.n - a.n);
        out.push({
          key: g.key, n: g.n, kept: g.kept, armed: g.armed, types: g.types, placers,
          x: Math.round(g.sx / g.n), y: Math.round(g.sy / g.n), z: Math.round(g.sz / g.n),
          since: g.since, dueAt: g.since === null ? null : g.since + c.orphanGraceMinutes * 60000, waits: g.waits,
          removing: g.ids.filter((id) => work.has(id)).length,
          parked: g.ids.filter((id) => work.has(id) && work.get(id).parked).length, retryAt: g.retryAt || null,
        });
      }
      out.sort((a, b) => b.n - a.n);
      return out.slice(0, 200);
    }

    // Live status for the UI header + recent-actions feed. "serverRunning" here means "the game DB is
    // readable right now" (worldTraps() !== null), which it is with the server stopped too; `isRunning` is
    // whether the game runs, as the manager's own status says it (null on a manager that cannot tell).
    host.routes.get('/status', async (req, res) => {
      try {
        const c = cfg();
        const now = Date.now();
        const traps = worldTraps();
        const readable = traps !== null;
        // Counters for the header: what is placed, and how much of it sits outside every flag.
        let counts = null;
        let groups = null;
        if (readable) {
          const watch = new Set(c.watchedTypes);
          groups = orphanGroups(c, now);
          // Per type, for the Overview: placed, armed, and outside every flag (whatever the type, so
          // an owner sees what choosing "every mine and trap" would add). Null when flags are unknown.
          const scan = ffScan();
          const flags = scan ? Object.values(scan.flags || {}) : null;
          const marginCm = Math.max(0, Number(c.marginMeters) || 0) * 100;
          const byType = {};
          for (const t of traps) {
            const k = String(t.type || '');
            const b = byType[k] || (byType[k] = { placed: 0, armed: 0, outside: flags ? 0 : null });
            b.placed++;
            if (t.armed === true) b.armed++;
            const x = Number(t.x), y = Number(t.y);
            if (flags && Number.isFinite(x) && Number.isFinite(y) && !insideAnyFlag(flags, x, y, marginCm)) b.outside++;
          }
          counts = {
            placed: traps.length,
            watched: traps.filter((t) => watch.has(t.type)).length,
            armed: traps.filter((t) => t.armed === true).length,
            outside: groups ? groups.reduce((s, g) => s + g.n, 0) : null,
            byType,
          };
        }
        const day = now - 86400000;
        res.json({
          enabled: c.enabled, action: c.action, watchedTypes: c.watchedTypes, warningsBeforeAction: c.warningsBeforeAction,
          requireOnline: c.requireOnline, marginMeters: c.marginMeters, pollSeconds: c.pollSeconds, punishEnabled: c.punishEnabled,
          serverRunning: readable, isRunning: (host.server && typeof host.server.isRunning === 'function') ? !!host.server.isRunning() : null, knownMines: handled.size, warnedPlayers: Object.keys(offenses).length, recent: shared.recent,
          // What the two live cross-checks are doing. `null` for a check means the last time it ran it
          // answered — an owner should see "the game is being asked" or the reason it is not, and never
          // a plugin that quietly fell back to the save without saying.
          live: { traps: liveNote.traps, squads: liveNote.squads },
          // The fallen-flag timers: what is waiting, being removed, and what happened to the last ones.
          fallen: { on: c.fallenFlagCleanup === true, areas: shared.ffAreas.map(ffSummary) },
          // Mines outside every flag, by square, and the clean-up's own queue.
          orphans: { on: c.orphanCleanup === true, graceMinutes: c.orphanGraceMinutes, groups: groups || [], known: groups !== null },
          jobs: shared.rmJobs.map(ffSummary),
          counts,
          removed24h: shared.removals.filter((r) => r && r.at > day).length,
          removals: shared.removals.slice(0, 50),
          // The switches every removal needs, read off the bridge's module cards (null: not readable).
          bridge: await bridgeSwitches(now),
          // Why nothing is being enforced, when that is the case for a reason the owner cannot fix in
          // this tab: `manager_too_old` = the manager lacks the world scan / flag test. null otherwise.
          idle: mapOk ? null : 'manager_too_old',
        });
      } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
    });

    // Every removed mine this plugin kept a line for, newest first.
    host.routes.get('/removals', (req, res) => res.json({ removals: shared.removals }));

    /** Store a change to the settings the same way the Save button does: over what is stored. */
    function saveConfigPatch(patch) {
      const merged = normalizeConfig(overlayConfig(host.store.get('config', {}), patch));
      host.store.set('config', merged);
      reloadConfig();
      shared.ffNextRun = 0; shared.orNextScan = 0;
      return merged;
    }
    /** Queue named mines (rows of `mineRows`, or `[id, trap]` pairs) as manual jobs, one per square. */
    async function queueManual(entries, c, now, label) {
      const busy = idsInLiveWork();
      const cells = new Map();
      let fresh = 0;
      for (const [id, t] of entries) {
        if (busy.has(String(id))) continue;
        const x = Number(t && t.x), y = Number(t && t.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const k = cellKey(x, y);
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push([id, t]);
        fresh++;
      }
      let jobs = 0;
      for (const list of cells.values()) if (await rmCreate('manual', list, c, now, { label: label || null })) jobs++;
      if (fresh) host.logger.info(`an admin asked to remove ${fresh} mine(s)${label ? ` (${label})` : ''}: ${jobs} job(s) queued`);
      return { queued: fresh, already: entries.length - fresh, jobs };
    }
    function refusal(res, code, error, reason, extra) { return res.status(code).json(Object.assign({ ok: false, error, reason }, extra || {})); }

    /**
     * Remove mines by the admin's choice: `{ ids }` (the ticked rows) or `{ filter, expect }` (every
     * row the filter matches). The filter is evaluated HERE, at the press, with the same function the
     * screen used; `expect` is the count the confirmation named, and a world that moved since then is
     * a refusal rather than a different removal than the one confirmed.
     */
    host.routes.post('/remove', async (req, res) => {
      try {
        const c = cfg();
        if (!c.enabled) return refusal(res, 409, 'plugin_off', 'Mine Protection is switched off. Switch it on in Settings first.');
        const now = Date.now();
        const rows = await mineRows(c, now);
        if (rows === null) return refusal(res, 503, 'world_unreadable', 'The game database cannot be read now, so nothing was queued.');
        const b = req.body || {};
        let picked;
        if (Array.isArray(b.ids)) {
          const want = new Set(b.ids.map(String));
          picked = rows.filter((r) => want.has(String(r.id)));
        } else if (b.filter && typeof b.filter === 'object') {
          const at = Number(b.filter.at);
          const t = Number.isFinite(at) && Math.abs(at - now) < 600000 ? at : now;
          picked = rows.filter((r) => mineMatches(r, b.filter, t));
        } else return refusal(res, 400, 'nothing_named', 'Name the mines to remove, or a filter.');
        const expect = b.expect === undefined || b.expect === null || b.expect === '' ? null : Number(b.expect);
        if (expect !== null && expect !== picked.length) {
          return refusal(res, 409, 'changed', `The list changed: ${picked.length} mine(s) match now, not ${expect}. Nothing was queued.`, { count: picked.length });
        }
        if (!picked.length) return refusal(res, 404, 'none', 'No placed mine matches that any more. Nothing was queued.');
        if (picked.length > RM_MAX_REQUEST) return refusal(res, 413, 'too_many', `That is ${picked.length} mines. Remove at most ${RM_MAX_REQUEST} at once.`);
        const r = await queueManual(picked.map((p) => [String(p.id), p]), c, now, null);
        ffPersist();
        res.json(Object.assign({ ok: true }, r));
      } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
    });

    // "Remove now" on a fallen flag's row: a flag still on its timer skips the rest of the wait; one
    // that finished, gave up or was kept gets its square's mines queued as an admin's removal.
    host.routes.post('/fallen-now', async (req, res) => {
      try {
        const c = cfg();
        if (!c.enabled) return refusal(res, 409, 'plugin_off', 'Mine Protection is switched off. Switch it on in Settings first.');
        const id = String((req.body || {}).id || '');
        const a = shared.ffAreas.find((x) => x.id === id);
        if (!a) return refusal(res, 404, 'not_found', 'That fallen flag is not in the list any more.');
        const now = Date.now();
        if (c.fallenFlagCleanup && a.state === 'waiting') { a.deadline = now; shared.ffDirty = true; shared.ffNextRun = 0; ffPersist(); return res.json({ ok: true, state: a.state, now: true }); }
        if (c.fallenFlagCleanup && a.state === 'removing') { a.nextAt = 0; shared.ffNextRun = 0; return res.json({ ok: true, state: a.state, now: true }); }
        const scan = ffScan();
        if (!scan || !Array.isArray(scan.traps)) return refusal(res, 503, 'world_unreadable', 'The game database cannot be read now, so nothing was queued.');
        const want = ffTypeOk(c);
        const entries = scan.traps.filter((t) => want(t) && ffIn(a, Number(t.x), Number(t.y))).map((t) => [String(t.id), t]);
        if (!entries.length) return refusal(res, 404, 'none', 'No placed mine is left in that flag\'s area.');
        const r = await queueManual(entries, c, now, `fallen flag ${ffLabel(a)}`);
        ffPersist();
        res.json(Object.assign({ ok: true }, r));
      } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
    });

    // The orphan groups' two buttons. Both name a square by its key, read again here.
    function orphanEntries(c, key) {
      const scan = ffScan();
      if (!scan || !Array.isArray(scan.traps)) return null;
      const flags = Object.values(scan.flags || {});
      const marginCm = Math.max(0, Number(c.marginMeters) || 0) * 100;
      const want = orTypeOk(c);
      return scan.traps.filter((t) => {
        if (!t || !want(t)) return false;
        const x = Number(t.x), y = Number(t.y);
        return Number.isFinite(x) && Number.isFinite(y) && cellKey(x, y) === key
          && !insideAnyFlag(flags, x, y, marginCm) && !inLiveFallenArea(x, y);
      }).map((t) => [String(t.id), t]);
    }
    host.routes.post('/orphans-now', async (req, res) => {
      try {
        const c = cfg();
        if (!c.enabled) return refusal(res, 409, 'plugin_off', 'Mine Protection is switched off. Switch it on in Settings first.');
        const entries = orphanEntries(c, String((req.body || {}).key || ''));
        if (entries === null) return refusal(res, 503, 'world_unreadable', 'The game database cannot be read now, so nothing was queued.');
        const keep = new Set(c.keepMineIds.map(String));
        const list = entries.filter(([id]) => !keep.has(id));
        if (!list.length) return refusal(res, 404, 'none', 'No mine outside a flag is left there.');
        const r = await queueManual(list, c, Date.now(), 'outside every flag');
        ffPersist();
        res.json(Object.assign({ ok: true }, r));
      } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
    });
    host.routes.post('/orphans-keep', (req, res) => {
      try {
        const c = cfg();
        const entries = orphanEntries(c, String((req.body || {}).key || ''));
        if (entries === null) return refusal(res, 503, 'world_unreadable', 'The game database cannot be read now, so nothing was kept.');
        if (!entries.length) return refusal(res, 404, 'none', 'No mine outside a flag is left there.');
        const ids = entries.map(([id]) => id);
        const merged = saveConfigPatch({ keepMineIds: c.keepMineIds.concat(ids) });
        for (const id of ids) if (shared.orphans[id]) { delete shared.orphans[id]; shared.orDirty = true; }
        ffPersist();
        host.logger.info(`an admin kept ${ids.length} mine(s) outside every flag; the clean-up leaves them alone`);
        res.json({ ok: true, kept: ids.length, total: merged.keepMineIds.length });
      } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
    });
    host.routes.post('/keep-forget', (req, res) => {
      try {
        const n = cfg().keepMineIds.length;
        saveConfigPatch({ keepMineIds: [] });
        res.json({ ok: true, forgotten: n });
      } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
    });
    host.routes.post('/removals-clear', (req, res) => { shared.removals = []; shared.logDirty = true; ffPersist(); res.json({ ok: true }); });
    // An admin's queued removal, called off before it is done. The mines not yet removed stay.
    host.routes.post('/job-stop', async (req, res) => {
      const id = String((req.body || {}).id || '');
      const a = shared.rmJobs.find((x) => x.id === id);
      if (!a) return refusal(res, 404, 'not_found', 'That removal is not in the list any more.');
      if (!FF_LIVE_STATES.has(a.state)) return res.json({ ok: true, state: a.state });
      try { await ffFinish(a, cfg(), 'stopped', Date.now()); ffPersist(); res.json({ ok: true, state: a.state }); }
      catch (e) { res.status(500).json({ ok: false, error: e.message }); }
    });

    // Reset the escalation memory (offence counts) — e.g. after a wipe, so everyone starts on a warning again.
    /**
     * Forget offences — for one player, or for everyone.
     *
     * The count only ever grew, and the reset was all-or-nothing. So forgiving one player meant
     * wiping the record of every other offender, and an admin who did not want to do that had no
     * option at all: the player stayed one mine away from the real punishment for ever, over
     * something from months ago.
     *
     * A body with no `steamId` still clears everything, which is what the existing "Reset warnings"
     * button sends — that keeps working untouched.
     */
    host.routes.post('/reset-offenses', (req, res) => {
      const sid = String((req.body || {}).steamId || '').trim();
      if (sid) {
        delete offenses[sid];
        persistOffenses();
        return res.json({ ok: true, cleared: 1 });
      }
      const n = Object.keys(offenses).length;
      for (const k of Object.keys(offenses)) delete offenses[k];
      persistOffenses(); res.json({ ok: true, cleared: n });
    });
    // Clear the recent-actions history shown in the panel.
    host.routes.post('/clear-history', (req, res) => { shared.recent = []; persistRecent(); res.json({ ok: true }); });
    // Keep the mines of one fallen flag: the owner's own call, from the panel, before or during removal.
    // From 1.10.0 the mines in its square are also kept from the orphan clean-up, which would
    // otherwise remove them once the timer that was called off no longer covers them.
    host.routes.post('/fallen-keep', async (req, res) => {
      const id = String((req.body || {}).id || '');
      const a = shared.ffAreas.find((x) => x.id === id);
      if (!a) return res.status(404).json({ ok: false, error: 'not_found', reason: 'That fallen flag is not in the list any more.' });
      if (!FF_LIVE_STATES.has(a.state)) return res.json({ ok: true, state: a.state });
      try {
        await ffCancel(a, Date.now(), 'kept by an admin from the panel');
        const ids = new Set(Object.keys(a.mines || {}).filter((k) => a.mines[k].state === 'pending' || a.mines[k].state === 'sent'));
        const scan = ffScan();
        if (scan && Array.isArray(scan.traps)) for (const t of scan.traps) if (ffIn(a, Number(t.x), Number(t.y))) ids.add(String(t.id));
        if (ids.size) saveConfigPatch({ keepMineIds: cfg().keepMineIds.concat([...ids]) });
        ffPersist(); res.json({ ok: true, state: a.state, kept: ids.size });
      } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
    });
  },
};
