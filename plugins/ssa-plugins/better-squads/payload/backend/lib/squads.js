'use strict';

// Better Squads: who is in a squad and where they stand, from the running game or the last save.
// State the entry owns is read and set through `shared`, so there is one copy of it:
// calib, calibAt.

module.exports = {
  make(host, deps, shared) {
    const { cfg, compassWord, nmOf, sidOf } = deps;

    // ── squad lookup ─────────────────────────────────────────────────────────
    // host.players.squad() deliberately withholds Steam IDs (it's a player-facing view), but
    // targeting chat needs them — so read membership straight from the game DB.
    //
    // Both halves start FROM user_profile on purpose: excludeDeleted() rewrites exactly that, so
    // written this way the "dead character" filter actually applies. Behind a JOIN it would be a
    // silent no-op and squads would keep listing deleted profiles.
    const SQUAD_SQL = host.db.scum.excludeDeleted(`
      SELECT u.user_id AS steamId, u.name AS name, sm.rank AS rank, s.name AS squadName, s.id AS squadId
      FROM user_profile u
      JOIN squad_member sm ON sm.user_profile_id = u.id
      JOIN squad s ON s.id = sm.squad_id
      WHERE sm.squad_id = (
        SELECT sm2.squad_id
        FROM user_profile u2
        JOIN squad_member sm2 ON sm2.user_profile_id = u2.id
        WHERE u2.user_id = ? LIMIT 1
      )`);

    // The bridge cannot name a player who has already disconnected — its leave event carries an
    // EMPTY name, because the controller it would read is gone. Falling back to the Steam ID put a
    // 17-digit number in front of the whole squad, so names are resolved against the database
    // instead, which still knows them long after they log off.
    const NAME_SQL = host.db.scum.excludeDeleted('SELECT name AS name FROM user_profile WHERE user_id = ? LIMIT 1');
    const nameCache = new Map();   // steamId -> { at, name }
    const looksLikeSteamId = (v) => /^\d{15,20}$/.test(String(v || '').trim());
    function nameFromDb(steamId) {
      const key = String(steamId || '');
      if (!key) return '';
      const hit = nameCache.get(key);
      if (hit && Date.now() - hit.at < 300000) return hit.name;
      const row = host.db.scum.get(NAME_SQL, key);
      const name = (row && row.name) || '';
      nameCache.set(key, { at: Date.now(), name });
      return name;
    }
    // given -> still online -> database. Never a raw Steam ID.
    function displayName(steamId, given) {
      const g = String(given || '').trim();
      if (g && !looksLikeSteamId(g)) return g;
      const on = onlineIndex().get(String(steamId));
      if (on && !looksLikeSteamId(on)) return on;
      return nameFromDb(steamId);
    }
    /**
     * The same, for a name that might not belong to a player: a kill's killer or victim can be a spawn
     * class with an instance number (`BP_Guard_Lvl_5_C_2146943462`), which `items.actorName()` turns
     * into the game's own words ("Guard (Lvl 5)"). Kept apart from `displayName`, because a player may
     * pick a name that looks like a class. A resolver that is missing or throws leaves the name as given.
     */
    function actorDisplayName(steamId, given) {
      const g = String(given || '').trim();
      if (g && !looksLikeSteamId(g)) {
        try {
          if (host.items && typeof host.items.actorName === 'function') return host.items.actorName(g) || g;
        } catch (e) { /* a resolver that threw must not lose the name */ }
        return g;
      }
      return displayName(steamId, given);
    }

    const squadCache = new Map();   // steamId -> { at, squad }
    function squadOf(steamId, fresh) {
      const key = String(steamId || '');
      if (!key) return null;
      const hit = squadCache.get(key);
      if (!fresh && hit && Date.now() - hit.at < 20000) return hit.squad;
      // ⚠ **`[]` IS NOT "NO SQUAD" WHEN THE SAVE COULD NOT BE OPENED AT ALL.** `host.db.scum.all`
      // answers `[]` and never throws, so a stopped or restarting server produced an empty roster
      // that read exactly like a player who has joined nobody — and the command then told them so,
      // in a sentence, as a fact. That is the distinction `squadLive()` below takes such care over,
      // lost one layer down. `undefined` means "could not say" and nothing is cached, so the next
      // attempt asks again rather than remembering a gap as an answer.
      if (typeof host.db.scum.available === 'function' && !host.db.scum.available()) return undefined;
      const rows = host.db.scum.all(SQUAD_SQL, key) || [];
      const squad = rows.length
        // A squad with no name keeps an EMPTY one here; the owner's word for it (`squadNoName`) is
        // filled in where a line is written, so it is in their language rather than in ours.
        ? { id: rows[0].squadId, name: rows[0].squadName || '', members: rows.map((r) => ({ steamId: String(r.steamId), name: r.name })) }
        : null;
      squadCache.set(key, { at: Date.now(), squad });
      return squad;
    }

    // The squads of many players in one read: the roster watch asks for everyone online at once rather
    // than one query per squad and per player in none. Same rows as SQUAD_SQL, so a squad comes back
    // exactly as squadOf() builds it. A Map of steamId -> squad or null; undefined when the save cannot
    // be opened, as squadOf() answers.
    const BATCH = 200;
    const batchSql = new Map();   // ids in the chunk -> query
    function squadsSql(n) {
      if (!batchSql.has(n)) {
        batchSql.set(n, host.db.scum.excludeDeleted(`
          SELECT u.user_id AS steamId, u.name AS name, sm.rank AS rank, s.name AS squadName, s.id AS squadId
          FROM user_profile u
          JOIN squad_member sm ON sm.user_profile_id = u.id
          JOIN squad s ON s.id = sm.squad_id
          WHERE sm.squad_id IN (
            SELECT sm2.squad_id
            FROM user_profile u2
            JOIN squad_member sm2 ON sm2.user_profile_id = u2.id
            WHERE u2.user_id IN (${new Array(n).fill('?').join(',')})
          )`));
      }
      return batchSql.get(n);
    }
    function squadsOf(steamIds) {
      const ids = [...new Set((steamIds || []).map(String).filter(Boolean))];
      if (typeof host.db.scum.available === 'function' && !host.db.scum.available()) return undefined;
      const squads = new Map();   // squadId -> squad
      const of = new Map();
      for (let i = 0; i < ids.length; i += BATCH) {
        const chunk = ids.slice(i, i + BATCH);
        const read = new Map();
        for (const r of host.db.scum.all(squadsSql(chunk.length), ...chunk) || []) {
          let sq = read.get(r.squadId);
          if (!sq) { sq = { id: r.squadId, name: r.squadName || '', members: [] }; read.set(r.squadId, sq); }
          sq.members.push({ steamId: String(r.steamId), name: r.name });
        }
        // A squad with members in two chunks is read twice, identically: keep the first copy.
        for (const [id, sq] of read) if (!squads.has(id)) squads.set(id, sq);
      }
      for (const sq of squads.values()) for (const m of sq.members) if (!of.has(m.steamId)) of.set(m.steamId, sq);
      const out = new Map();
      for (const id of ids) out.set(id, of.get(id) || null);
      return out;
    }

    function onlineIndex() {
      const byId = new Map();
      try { (host.players.online() || []).forEach((p) => { const s = sidOf(p); if (s) byId.set(s, nmOf(p)); }); } catch { /* server offline */ }
      return byId;
    }

    // ── the running game, where the last save is not good enough ─────────────
    //
    // SCUM.db is the state as of the last save. Two things are asked of the running game instead, per
    // event: WHERE a squadmate is ({distance}, {direction}, the roster's order) and WHO is in the squad
    // (who receives a squad-only line). Each falls back to the database when the game cannot answer,
    // naming the switch an owner has to find. A live read is memoised for two seconds, so one event
    // costs one read however many recipients it has. Identity stays in the database: no bridge reply
    // carries a Steam ID, and a profile id never changes hands.
    const liveNote = { players: null, squads: null };
    const liveSaid = { players: 0, squads: 0 };
    // The bridge schema's own captions, each one separately: the module card, its master switch and
    // the one setting this plugin needs. The panel builds the sentence and the route in front of them
    // out of its own keys, so it is right in every language and survives a renamed tab.
    const LIVE_LABELS = {
      players: { module: 'Live player data', enable: 'Read live player data', switch: 'Position, facing and speed' },
      squads: { module: 'Live squads', enable: 'Read live squads, and allow the changes below', switch: 'Include the member list' },
    };
    // `code` is what the panel translates. `text` is English for the log and for a panel that does
    // not know the code; `reason` is the module's own refusal, passed through as it said it.
    function noteLive(key, q) {
      const code = (q && q.code) || 'bridge_off';
      const L = LIVE_LABELS[key];
      let text;
      if (code === 'refused') text = (q && q.reason) || null;
      else if (code === 'module_off') text = `the in-game module is switched off — turn on '${L.enable}' and '${L.switch}'`;
      else if (code === 'no_module') text = 'this server runs an older SSA Bridge that does not have this module';
      else text = 'the SSA Bridge did not answer';
      liveNote[key] = {
        code, text, at: Date.now(),
        reason: code === 'refused' ? ((q && q.reason) || null) : undefined,
        module: code === 'module_off' ? L.module : undefined,
        enable: code === 'module_off' ? L.enable : undefined,
        switch: code === 'module_off' ? L.switch : undefined,
      };
      // `bridge_off` is the ordinary state and deserves silence; the rest are one switch or one
      // update away. Said once an hour, because this sits on the path of every squad message.
      if (code === 'bridge_off' || !text) return;
      if (Date.now() - liveSaid[key] < 3600000) return;
      liveSaid[key] = Date.now();
      host.logger.warn(`the live ${key === 'players' ? 'position' : 'squad'} read could not run: ${text}. Better Squads uses the last save meanwhile.`);
    }
    const canQuery = () => !!(host.bridge && typeof host.bridge.query === 'function');

    // The PROMISE is what is shared, not the answer. One kill asks for two positions at once, and
    // with the answer shared the second caller arrived while the first read was still out, found
    // the memo already stamped and empty, and fell back to the save for no reason.
    let liveMemoP = null, liveMemoAt = 0;
    /** Every online player as the game has them this instant: `{ pos, names }`, or null. */
    function liveSnapshot() {
      if (liveMemoP && Date.now() - liveMemoAt < 2000) return liveMemoP;
      liveMemoAt = Date.now();
      liveMemoP = readLive().catch(() => null);
      return liveMemoP;
    }
    async function readLive() {
      if (!canQuery()) return null;
      // The owner's own switch: the save answers, and no note is left saying the game would not.
      if (cfg().liveReads.players === false) { liveNote.players = null; return null; }
      const q = await host.bridge.query('live', 'players');
      if (!q || !q.ok) { noteLive('players', q); return null; }
      // ⚠ BOTH SHAPES. `mod_live` answers with a BARE ARRAY, and this read only `data.players` — so
      // the list was never found, every position and name fell back to the save, and each event
      // still paid for a walk of the game's player controllers to fetch the answer it threw away.
      // `host.bridge.livePlayers()` in the manager accepts both for the same reason.
      const list = Array.isArray(q.data) ? q.data
        : ((q.data && Array.isArray(q.data.players)) ? q.data.players : null);
      if (!list) return null;
      liveNote.players = null;
      const pos = new Map(); const names = new Map();
      for (const p of list) {
        // The live payload spells it `steamid`, all lower case — that is the game's own wire key, not
        // the manager's `steamId`. Both are read so this keeps working whichever a bridge sends.
        const sid = String((p && (p.steamid || p.steamId)) || '');
        if (!sid) continue;
        if (p.name) names.set(sid, String(p.name));
        // Position rides on its own owner switch. ABSENT means the game did not send it — never
        // 0,0,0, which is a real place on this map, in the sea.
        if (Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y))) pos.set(sid, { x: Number(p.x), y: Number(p.y), z: Number(p.z) });
      }
      return { pos, names };
    }

    /**
     * Positions, live where the game could answer and saved where it could not — merged PER PLAYER,
     * not all-or-nothing. Somebody the game has no pawn for (a loading screen) keeps their saved
     * position rather than losing the distance token altogether.
     *
     * `wanted` is the Steam IDs the caller is actually going to look up. When the live read covers
     * every one of them the saved world is not read at all: `host.map.world()` is a scan of the whole
     * save (players, bases, vehicles, chests), and it used to be paid on every join, leave, death and
     * raid only to be overwritten by the live positions a line later. Without `wanted` — or with
     * anybody in it the game did not place — it merges exactly as before. `world` is a snapshot the
     * caller already holds, so the roster command does not scan twice.
     */
    async function positions(wanted, world) {
      const live = await liveSnapshot();
      const livePos = live && live.pos.size ? live.pos : null;
      if (livePos && Array.isArray(wanted) && wanted.every((sid) => livePos.has(String(sid)))) return livePos;
      const saved = positionIndex(world);
      if (!livePos) return saved;
      const out = new Map(saved);
      for (const [sid, p] of livePos) out.set(sid, p);
      return out;
    }

    const PROFILE_ID_SQL = host.db.scum.excludeDeleted('SELECT id AS profileId FROM user_profile WHERE user_id = ? LIMIT 1');
    const PROFILE_ROW_SQL = host.db.scum.excludeDeleted('SELECT user_id AS steamId, name AS name FROM user_profile WHERE id = ? LIMIT 1');
    const profileIdCache = new Map();   // steamId -> profile id | null
    const profileRowCache = new Map();  // profile id -> { steamId, name } | null
    function profileIdOf(steamId) {
      const key = String(steamId || '');
      if (!key) return null;
      if (profileIdCache.has(key)) return profileIdCache.get(key);
      let id = null;
      try { const r = host.db.scum.get(PROFILE_ID_SQL, key); id = (r && r.profileId != null) ? Number(r.profileId) : null; }
      catch { return null; }             // a query that failed is not an answer worth caching
      profileIdCache.set(key, id);
      return id;
    }
    function profileRow(profileId) {
      const key = Number(profileId);
      if (!Number.isFinite(key) || key <= 0) return null;
      if (profileRowCache.has(key)) return profileRowCache.get(key);
      let row = null;
      try { const r = host.db.scum.get(PROFILE_ROW_SQL, key); row = (r && r.steamId) ? { steamId: String(r.steamId), name: r.name || '' } : null; }
      catch { return null; }
      profileRowCache.set(key, row);
      return row;
    }

    /**
     * The squad as the game holds it, or `undefined` when it could not say.
     *
     * Only a positive roster is trusted: "not in any loaded squad" may be an unloaded squad, and acting
     * on it would silence a real one. A roster whose profile ids only partly resolved is `undefined`
     * too, so no recipient is dropped without a word.
     */
    async function squadLive(steamId) {
      if (!canQuery()) return undefined;
      if (cfg().liveReads.squads === false) { liveNote.squads = null; return undefined; }
      const pid = profileIdOf(steamId);
      if (!pid) return undefined;
      const q = await host.bridge.query('squads', `member:${pid}`);
      if (!q || !q.ok) {
        // A solo player is a real answer and not a fault, so it is not worth a note on the panel.
        if (!(q && q.code === 'refused' && /not in any/i.test(String(q.reason || '')))) noteLive('squads', q);
        return undefined;
      }
      // The roster rides on the module's own "Include the member list" switch, which is what carries
      // the profile ids. Counts alone cannot name a recipient.
      const members = (q.data && Array.isArray(q.data.members)) ? q.data.members : null;
      if (!members || !members.length) { noteLive('squads', { code: 'module_off' }); return undefined; }
      liveNote.squads = null;
      const out = [];
      for (const m of members) {
        const row = profileRow(Number(m && m.profileId));
        if (!row) return undefined;      // incomplete → the database has all of them, use that
        out.push({ steamId: row.steamId, name: row.name });
      }
      return { id: q.data.id != null ? q.data.id : null, name: q.data.name || '', members: out, source: 'live' };
    }

    /** Live membership where the game will say, the database where it will not. */
    async function squadFor(steamId, fresh) {
      const live = await squadLive(steamId);
      return live !== undefined ? live : squadOf(steamId, fresh);
    }

    function worldSnapshot() {
      try { return host.map.world() || {}; } catch { return {}; }
    }
    // One kill event asks for positions three times (victim, killer, then again inside announce).
    // host.map.world() is memoised upstream, but rebuilding the index each time is pure waste.
    let posCache = null, posCacheAt = 0;
    function positionIndex(world) {
      if (posCache && Date.now() - posCacheAt < 2000) return posCache;
      // Read HERE, after the cache has had its say — reading it first scanned the save on every call
      // and then threw the scan away whenever the index was still fresh.
      const w = world || worldSnapshot();
      const byId = new Map();
      ((w || {}).players || []).forEach((p) => {
        const s = String(p.steamId || '');
        if (s) byId.set(s, { x: Number(p.x), y: Number(p.y), z: Number(p.z) });
      });
      posCache = byId; posCacheAt = Date.now();
      return byId;
    }

    // ── geography ────────────────────────────────────────────────────────────
    // Calibration comes from the host (maps.json → map_meta) and is what the panel's live map uses.
    // We cache it here because it is asked for on every message; when the host has none we return
    // null and the geography tokens render empty rather than pointing somewhere invented.

    async function calibration() {
      if (shared.calib && Date.now() - shared.calibAt < 300000) return shared.calib;
      if (!host.map || typeof host.map.calibration !== 'function') return null;   // older manager
      try {
        const meta = await host.map.calibration();
        shared.calib = (meta && meta.world && typeof meta.world.minX === 'number') ? meta.world : null;
        shared.calibAt = Date.now();
      } catch { shared.calib = null; }
      return shared.calib;
    }
    async function sectorOf(x, y) {
      if (!Number.isFinite(Number(x)) || !Number.isFinite(Number(y))) return '';
      if (host.map && typeof host.map.sector === 'function') {
        try { return (await host.map.sector(x, y)) || ''; } catch { return ''; }
      }
      return '';
    }
    // Bearing as the player READS IT ON THE MAP: up = the top of the map, not a guess about which
    // world axis is north. Computed in map-percent space so it always matches what they're looking at.
    // The answer is a compass INDEX (0 = N, clockwise), and `direction()` turns it into the word in
    // each reader's language; -1 when there is no answer.
    async function bearing(from, to) {
      const w = await calibration();
      if (!w || !from || !to) return -1;
      if (![from.x, from.y, to.x, to.y].every(Number.isFinite)) return -1;
      const pctX = (v) => ((v - w.minX) / (w.maxX - w.minX));
      const pctY = (v) => ((v - w.minY) / (w.maxY - w.minY));
      const dx = pctX(to.x) - pctX(from.x);
      const dy = pctY(to.y) - pctY(from.y);
      if (!dx && !dy) return -1;
      const deg = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
      return Math.round(deg / 45) % 8;
    }
    /** `{direction}` as a token value: the compass word in whichever language the line is for. */
    const direction = (i) => (i >= 0 ? (lang) => compassWord(i, lang) : '');
    const metres = (a, b) => {
      if (!a || !b) return null;
      // A map row can carry a null/undefined coordinate, and Number(undefined) is NaN — which would
      // render as the literal "NaN" in a player's chat. Refuse rather than print nonsense.
      if (![a.x, a.y, b.x, b.y].every(Number.isFinite)) return null;
      return Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 100);
    };

    return {
      actorDisplayName, bearing, direction, displayName, liveNote, metres, nameCache, onlineIndex, positions,
      profileIdCache, profileRowCache, sectorOf, squadCache, squadFor, squadOf, squadsOf, worldSnapshot,
    };
  },
};
