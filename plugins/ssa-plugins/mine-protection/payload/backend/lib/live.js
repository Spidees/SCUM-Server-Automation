'use strict';

// Mine Protection: asking the running game through the SSA Bridge when the last save is not good enough.

module.exports = {
  make(host) {
    // ── asking the running game, when the save is not good enough ────────────────────────────────
    //
    // Both readers below share three rules, and all three exist because the alternative kills people:
    //   1. A refusal is reported with the MODULE'S OWN sentence where there is one, and by naming the
    //      switch an owner has to find where there is not. "It failed" is not something anyone can act
    //      on, and this plugin already had one silent-enforcement bug of exactly that shape.
    //   2. An ABSENT value is never read as a "no". The bridge omits what it could not read, on
    //      purpose, so that "unknown" and "no" stay apart — the same rule this plugin already follows
    //      for the three-valued `armed` and `inArea`.
    //   3. Nothing here has a timer. Both are called from inside a scan that is already running, at
    //      most once per scan, and only when there is actually an offender to judge.
    const liveNote = { traps: null, squads: null };     // last live-read verdict, for the admin panel
    const liveSaid = { traps: 0, squads: 0 };
    // What an owner has to do about each way a live read can come back empty. `refused` is the
    // module's own sentence and is used verbatim; the rest have no sentence on the wire, so the
    // switch is named here — by the label the panel actually shows, not by the config key. The label
    // travels as its own field and the panel builds the route in front of it out of its own nav keys.
    const SWITCH = {
      traps: "Read live inventories",
      squads: "Read live squads, and allow the changes below",
    };
    function noteLive(key, q) {
      const code = (q && q.code) || 'bridge_off';
      let text;
      if (code === 'refused') text = (q && q.reason) || null;
      else if (code === 'module_off') text = `the in-game module is switched off — turn on '${SWITCH[key]}'`;
      else if (code === 'no_module') text = 'this server runs an older SSA Bridge that does not have this module';
      else text = 'the SSA Bridge did not answer';
      liveNote[key] = { code, text, at: Date.now(), switch: code === 'module_off' ? SWITCH[key] : undefined };
      // `bridge_off` is the ordinary state on a server without the bridge running and deserves
      // silence; the other three are one switch or one update away and deserve saying — once an
      // hour, because this sits inside a scan that runs every few seconds.
      if (code === 'bridge_off' || !text) return;
      if (Date.now() - liveSaid[key] < 3600000) return;
      liveSaid[key] = Date.now();
      host.logger.warn(`the live ${key === 'traps' ? 'armed-state' : 'squad'} check could not run: ${text}. Mine Protection uses the last save meanwhile.`);
    }
    const clearLive = (key) => { liveNote[key] = null; };
    const canQuery = () => !!(host.bridge && typeof host.bridge.query === 'function');

    /**
     * Every trap the RUNNING GAME has, or null when it could not say.
     *
     * One read per scan at most — the cache is created by poll() and dies with it, so this never
     * becomes a poll of its own.
     */
    async function liveTraps(cache) {
      if (cache.traps !== undefined) return cache.traps;
      cache.traps = null;
      if (!canQuery()) return null;
      const q = await host.bridge.query('items', 'traps');
      if (!q || !q.ok) { noteLive('traps', q); return null; }
      clearLive('traps');
      cache.traps = (q.data && Array.isArray(q.data.traps)) ? q.data.traps : null;
      return cache.traps;
    }

    // How close a live trap actor has to be to a saved trap row to be the same trap. The live read
    // carries no entity id — game actors are not database rows — so a position is the only thing the
    // two views share, and 1.5 m is far tighter than any two mines a player can place apart.
    const TRAP_MATCH_CM = 150;

    /**
     * Does the running game say this trap is NOT armed?
     *
     * TRUE only on an explicit live `armed: false`. Everything else — no live answer, the trap not in
     * the live list, the key absent because the game could not read it — is UNKNOWN and answers
     * false, i.e. "carry on with the saved value". A mine sitting in a level that is not streamed in
     * has no actor to find, and "I did not see it" is not "it is safe".
     */
    async function liveSaysDisarmed(mine, cache) {
      const list = await liveTraps(cache);
      if (!list) return false;
      let best = null, bestD = Infinity;
      for (const t of list) {
        const tx = Number(t && t.x), ty = Number(t && t.y);
        if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
        const d = Math.hypot(tx - Number(mine.x), ty - Number(mine.y));
        if (d < bestD) { bestD = d; best = t; }
      }
      if (!best || bestD > TRAP_MATCH_CM) return false;
      return best.armed === false;
    }

    // profile id → Steam ID. A profile id never changes hands, so unlike membership this is identity
    // rather than state and the database is the right place for it.
    const sidByProfile = new Map();
    function steamIdOfProfile(profileId) {
      const key = Number(profileId);
      if (!Number.isFinite(key) || key <= 0) return null;
      if (sidByProfile.has(key)) return sidByProfile.get(key);
      let sid = null;
      try { const r = host.db.scum.get('SELECT user_id AS steamId FROM user_profile WHERE id = ?', key); sid = (r && r.steamId) ? String(r.steamId) : null; }
      catch (e) { return null; }                        // a failed lookup is not a cacheable answer
      sidByProfile.set(key, sid);
      return sid;
    }

    /**
     * The saved answer said "outside their flag". Ask the game whether the placer's squad, as it
     * holds it right now, makes the same mine legal.
     *
     * `true`  — a squadmate the save did not know about owns that ground. Legal, do not punish.
     * `null`  — the live roster named somebody this manager cannot resolve, so the answer is
     *           incomplete. Skip and retry, exactly as for an unresolvable placer.
     * `false` — nothing live changes the verdict, INCLUDING every case where the game could not be
     *           asked at all. That is deliberately the old behaviour: this check may only ever
     *           rescue a mine, never create an offence.
     */
    async function liveSquadAllows(mine, marginCm, profileId, cache) {
      const pid = Number(profileId);
      if (!Number.isFinite(pid) || pid <= 0 || !canQuery()) return false;
      if (!cache.squads.has(pid)) cache.squads.set(pid, await host.bridge.query('squads', `member:${pid}`));
      const q = cache.squads.get(pid);
      // A solo placer is the common case and the module says so by name ("profile N is not in any
      // loaded squad"). That is a real answer, not a fault, so it is not worth a panel note.
      if (!q || !q.ok) {
        if (!(q && q.code === 'refused' && /not in any/i.test(String(q.reason || '')))) noteLive('squads', q);
        return false;
      }
      clearLive('squads');
      const members = (q.data && Array.isArray(q.data.members)) ? q.data.members : null;
      // The roster rides on the module's own "Include the member list" switch. Counts without names
      // cannot answer this, and guessing from a count is how somebody gets teleported onto a mine.
      if (!members) { noteLive('squads', { code: 'module_off' }); return false; }
      let unknown = false;
      for (const mem of members) {
        const mpid = Number(mem && mem.profileId);
        if (!Number.isFinite(mpid) || mpid === pid) continue;
        const sid = steamIdOfProfile(mpid);
        if (!sid) { unknown = true; continue; }         // in their squad, and we cannot test them
        // One flag test per member, each a query on the manager's thread: the scan's pacing applies.
        const due = cache.pace ? cache.pace() : null;
        if (due) await due;
        const v = host.map.isInOwnerArea(sid, mine.x, mine.y, marginCm);
        if (v === true) return true;
        if (v !== false) unknown = true;                // null = the database could not say
      }
      return unknown ? null : false;
    }

    return { liveNote, canQuery, TRAP_MATCH_CM, liveSaysDisarmed, liveSquadAllows };
  },
};
