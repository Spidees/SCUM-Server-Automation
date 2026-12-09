'use strict';

// Mine Protection: who placed a mine, read from the save once per placer and remembered.
//
// A scan used to ask the save for the placer of every mine it had not dealt with yet, on every scan,
// so a world with hundreds of mines whose placers were away paid hundreds of queries every few
// seconds for as long as they stayed away. A profile's Steam ID never changes, so it is asked once,
// remembered while any mine of that placer is still in the world, and refreshed now and then for
// the name. A profile the save does not know is asked again after a short while, never every scan.

const LOOKUPS_PER_SCAN = 50;          // new placers read in one scan; the rest on the next one
const KNOWN_FOR_MS = 30 * 60000;      // a known placer is read again after this (names change)
const UNKNOWN_FOR_MS = 2 * 60000;     // a profile the save did not know is asked again after this
const MAX_ENTRIES = 5000;             // a ceiling under the pruning below, never reached in practice
const SQL = 'SELECT user_id AS steamId, name FROM user_profile WHERE id = ?';

module.exports = {
  LOOKUPS_PER_SCAN,
  make(host) {
    const known = new Map();          // profile id -> { placer: { steamId, name } | null, at }
    const keyOf = (id) => { const n = Number(id); return Number.isFinite(n) && n > 0 ? n : null; };
    const fresh = (e, now) => !!e && now - e.at < (e.placer ? KNOWN_FOR_MS : UNKNOWN_FOR_MS);

    // One read. `undefined` = the save could not be asked, and nothing is remembered for it.
    function lookup(key) {
      const db = host.db && host.db.scum;
      if (!db || typeof db.get !== 'function') return undefined;
      if (typeof db.available === 'function' && !db.available()) return undefined;
      let p;
      try { p = db.get(SQL, key); } catch (e) { return undefined; }
      const placer = p && p.steamId ? { steamId: String(p.steamId), name: p.name || null } : null;
      if (!known.has(key) && known.size >= MAX_ENTRIES) known.delete(known.keys().next().value);
      known.set(key, { placer, at: Date.now() });
      return placer;
    }

    return {
      // What is remembered, without asking the save. null = not known (yet).
      peek(id) {
        const e = known.get(keyOf(id));
        return e ? e.placer : null;
      },
      // Remembered, or read now. For the routes and the clean-ups, which ask about a few mines.
      resolve(id) {
        const key = keyOf(id);
        if (key === null) return null;
        const e = known.get(key);
        if (fresh(e, Date.now())) return e.placer;
        const p = lookup(key);
        return p === undefined ? (e ? e.placer : null) : p;
      },
      // Read the placers a scan is about to need and does not know, at most LOOKUPS_PER_SCAN of them.
      // Returns how many reads it made.
      prime(ids) {
        const now = Date.now();
        const seen = new Set();
        let asked = 0;
        for (const id of ids) {
          const key = keyOf(id);
          if (key === null || seen.has(key)) continue;
          seen.add(key);
          if (fresh(known.get(key), now)) continue;
          if (asked >= LOOKUPS_PER_SCAN) break;
          asked++;
          if (lookup(key) === undefined) break;     // the save cannot answer: no point asking again now
        }
        return asked;
      },
      // Forget every placer with no mine left in the world.
      prune(traps) {
        if (!Array.isArray(traps)) return;
        const keep = new Set();
        for (const t of traps) { const k = keyOf(t && t.ownerId); if (k !== null) keep.add(k); }
        for (const k of [...known.keys()]) if (!keep.has(k)) known.delete(k);
      },
      size: () => known.size,
    };
  },
};
