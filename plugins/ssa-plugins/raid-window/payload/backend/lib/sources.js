'use strict';

// Raid Window: what the plugin reads. Why a source could not answer, whether the save can be read,
// who is online, a base's flags and name, and the raid feed with the one record kept per base.

module.exports = {
  make(host, deps) {
    const { now0, warnQuietly, notes, raids, NAME_TTL_MS, FLAG_ASSET_LIKE, idList } = deps;

    // The bridge's own names for the two modules, the words on its cards under Plugins → SSA Bridge.
    const MODULE_NAME = { raid: 'Raid detection', protect: 'Raid protection control' };
    /**
     * A source that could not answer, as a CODE the tab translates. `text` is the English fallback
     * for an older tab, and for `refused` it is the bridge's own words, which are shown as they are.
     * `module` is the bridge card's English name and `moduleId` its id, which the tab turns into the
     * panel's own word for the card.
     */
    function noteFailure(key, q, what) {
      const code = (q && q.code) || 'bridge_off';
      const shown = MODULE_NAME[what] || what;
      let text;
      if (code === 'refused') text = (q && q.reason) || null;
      else if (code === 'module_off') text = `the bridge's ${shown} module is switched off. The Bridge box on this tab turns it on`;
      else if (code === 'no_module') text = `this server runs an older SSA Bridge with no ${shown} module. Update the bridge`;
      else text = 'the SSA Bridge did not answer';
      notes[key] = { code, text, module: shown, moduleId: MODULE_NAME[what] ? what : null, at: now0() };
      if (code === 'bridge_off' || !text) return;
      warnQuietly('note:' + key, `${text}. No new raid evidence can arrive while that is true — nothing is being ended on that account.`);
    }
    const clearNote = (key) => { notes[key] = null; };

    const canQuery = () => !!(host.bridge && typeof host.bridge.query === 'function');
    const canCommand = () => !!(host.bridge && typeof host.bridge.command === 'function');
    /**
     * ⚠ **"THE SAVE IS THERE" IS NOT "THE SAVE CAN BE READ".** `host.db.scum.available()` is a file
     * existence test, and the manager lets go of its handle before every stop, restart and zone
     * write while the file stays on disk. In that window every read answers `null`/`[]`, which this
     * plugin used to read as "this base has no flag" and "nobody is online". So readability is
     * PROBED with a query that cannot come back empty from a readable save.
     *
     *   absent     — no save at all yet (the server has never run, or the path is wrong)
     *   unreadable — the save is there and a read did not answer (stopping, starting, restarting)
     *   readable   — a read answered
     */
    function saveState() {
      let there = false;
      try { there = host.db.scum.available() === true; } catch (e) { there = false; }
      if (!there) return 'absent';
      let r = null;
      try { r = host.db.scum.get('SELECT 1 AS one'); } catch (e) { r = null; }
      return (r && Number(r.one) === 1) ? 'readable' : 'unreadable';
    }
    const dbReadable = () => saveState() === 'readable';

    // Who connected through the bridge's own join hook. The online list read from the save lags
    // by the save interval, so without this "starts again as soon as somebody connects" would wait
    // for the next autosave.
    const liveHere = new Set();
    const sidOf = (p) => String((p && (p.steamId || p.steamid || p.SteamID || p.steam_id)) || '');

    /**
     * Is there a reason not to do any work at all right now? `null` when there is none.
     *
     * Only a POSITIVE reading idles: the game database is readable and says nobody is online. An
     * unreadable database, a missing API or a list that could not be produced is "I do not know", and
     * "I do not know" does the work.
     */
    function idleReason() {
      try {
        if (host.server && typeof host.server.isRunning === 'function' && host.server.isRunning() === false) {
          return { code: 'server_stopped', text: 'the server is not running, so nobody can be raiding. The plugin starts looking again once it runs', at: now0() };
        }
      } catch (e) { /* unknown: look */ }
      if (!(host.players && typeof host.players.online === 'function')) return null;
      if (liveHere.size) return null;
      if (!dbReadable()) return null;
      let list;
      try { list = host.players.online(); } catch (e) { return null; }
      if (Array.isArray(list) && list.length === 0) {
        return {
          code: 'nobody_online',
          text: 'nobody is online, so nobody can be raiding. The plugin starts looking again as soon as somebody connects, and nothing the bridge saw before is lost',
          at: now0(),
        };
      }
      return null;
    }

    // ── the save: which flags a base has, and what window each one is holding ────────────────────
    //
    // Two routes, and they were measured against each other on a real save of 28 bases: the
    // protection manager's own rows (`base_raid_protection` joined through `base_element`) named 23
    // flags on 23 bases, and the flag ELEMENTS (`base_element.asset` matching the flag blueprints)
    // named exactly the same 23 — no extras, no gaps, and not one base with two flags. The union is
    // used anyway, because the element route also finds a flag the protection manager has no row for
    // yet, and because the game's type system allows a base to have several.
    function flagsOfBase(baseId) {
      const id = Number(baseId);
      if (!(Number.isFinite(id) && id > 0)) return null;
      // ⚠ ASK WHETHER THE DATABASE IS THERE BEFORE READING AN EMPTY ANSWER AS ONE. `db.scum.all()`
      // answers `[]` for a handle that is missing and for a query that threw, exactly as it does for
      // a base with no flag — and those are opposite facts: one is "leave this base alone", the
      // other is "I could not find out". Without this the screen would tell an owner their base has
      // no flag every time the server was mid-restart. `available()` alone is not that question:
      // it stays true while the manager has let go of the save, so readability is probed.
      if (!dbReadable()) return null;
      let rows;
      try {
        rows = host.db.scum.all(
          'SELECT be.element_id AS flagId FROM base_element be'
          + ' WHERE be.base_id = ? AND be.asset LIKE ?'
          + ' UNION'
          + ' SELECT brp.base_flag_id AS flagId FROM base_raid_protection brp'
          + ' JOIN base_element be2 ON be2.element_id = brp.base_flag_id WHERE be2.base_id = ?',
          id, FLAG_ASSET_LIKE, id);
      } catch (e) { return null; }
      // Past the guard above, an empty result is a base with no flag — a real answer, and a
      // different one from `null`. The caller decides what to do with each.
      if (!Array.isArray(rows)) return null;
      return idList(rows.map((r) => r && r.flagId));
    }

    // Base names are read for the tab, which asks every ten seconds, and for every feed entry. They
    // are kept for ten minutes once READ; an unreadable database is not cached, so it is asked again.
    const names = new Map();
    function baseName(baseId) {
      const key = Number(baseId);
      const hit = names.get(key);
      if (hit && now0() - hit.at < NAME_TTL_MS && now0() >= hit.at) return hit.name;
      if (!dbReadable()) return hit ? hit.name : null;
      let name = null;
      try {
        const r = host.db.scum.get('SELECT name FROM base WHERE id = ?', key);
        name = (r && r.name) ? String(r.name) : null;
      } catch (e) { return hit ? hit.name : null; }
      if (names.size > 500) names.clear();
      names.set(key, { name, at: now0() });
      return name;
    }

    // ── reading the raid feed ───────────────────────────────────────────────────────────────────
    //
    // `all` rather than `raids`: a window that has just gone quiet is still the one this plugin is
    // holding open, and its own `holdSeconds` — not the bridge's `activeSeconds` — decides when it is
    // over.
    async function readRaids() {
      if (!canQuery()) { noteFailure('raid', null, 'raid'); return null; }
      const q = await host.bridge.query('raid', 'all');
      if (!q || !q.ok) { noteFailure('raid', q, 'raid'); return null; }
      clearNote('raid');
      const d = q.data || {};
      return Array.isArray(d.raids) ? d.raids : null;
    }

    /** Does this row carry enough evidence to OPEN a window? */
    function qualifies(row, c) {
      if (row.declared === true && !c.acceptDeclared) return false;
      const destroyed = Number(row.destroyed);
      if (c.destroyedOpens && Number.isFinite(destroyed) && destroyed >= 1) return true;    // a structure came down
      const hits = Number(row.hits);
      return Number.isFinite(hits) && hits >= c.minHits;
    }

    /** When the last hit on this row landed, as an absolute instant, or null. */
    function hitInstant(row, now) {
      const ms = Number(row.lastHitMs);
      if (!(Number.isFinite(ms) && ms >= 0 && ms <= 86400000 * 30)) return null;
      return now - ms;
    }

    const rec = (base) => {
      if (!raids[base]) {
        raids[base] = {
          base: Number(base), openedAt: 0, lastHitAt: 0, hits: 0, destroyed: 0, damage: 0,
          elements: 0, closedAt: 0, pushes: 0, flags: {},
        };
      }
      return raids[base];
    };

    const isOpen = (r) => !!(r && r.openedAt && !r.closedAt);

    /** Take the larger of each counter. Returns whether anything moved. */
    function absorb(r, row) {
      let moved = false;
      for (const [k, v] of [['hits', row.hits], ['destroyed', row.destroyed], ['damage', row.damage], ['elements', row.elements]]) {
        const n = Number(v);
        if (Number.isFinite(n) && n > (r[k] || 0)) { r[k] = n; moved = true; }
      }
      return moved;
    }

    return {
      MODULE_NAME, noteFailure, clearNote, canQuery, canCommand, saveState, dbReadable, liveHere, sidOf,
      idleReason, flagsOfBase, baseName, readRaids, qualifies, hitInstant, rec, isOpen, absorb,
    };
  },
};
