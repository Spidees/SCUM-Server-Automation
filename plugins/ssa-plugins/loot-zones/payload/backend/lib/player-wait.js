'use strict';

// Loot Zones: when the game's zone list may be asked for.
//
// The refresh travels through a player's connection, so with nobody online it is not sent: the bridge
// would only refuse it (`needs_player`) on every tick. It waits while the host lists nobody, or after
// that refusal until the host's list of players changes or somebody joins. The host's list comes from
// the save and can lag a join, so a join seen live is trusted over it for a while.

const JOIN_TRUST_MS = 10 * 60000;

const nobodyRefusal = (r) => !!r && r.ok === false
  && (r.reasonCode === 'needs_player' || /nobody is online/i.test(String(r.reason || '')));

module.exports = {
  JOIN_TRUST_MS,
  nobodyRefusal,
  /** `notKnown`, given to each call, is the sentence the plugin shows while the zone list is not read. */
  make(host, log) {
    let hold = null, joinedAt = 0;   // hold { why, who }: the bridge said nobody, with the host's list then

    function onlineNow() {
      let list = null;
      try { list = (host.players && typeof host.players.online === 'function') ? host.players.online() : null; } catch { list = null; }
      if (!Array.isArray(list)) return null;
      // Only rows with a Steam ID are players; a row added to adjust a shown count has none.
      const ids = list.map((p) => String((p && (p.steamId || p.SteamID || p.steam_id || p.steamid || p.user_id)) || ''))
        .filter(Boolean).sort();
      return { n: ids.length, who: ids.join(',') };
    }

    if (host.players && typeof host.players.onJoin === 'function') {
      host.players.onJoin(() => { hold = null; joinedAt = Date.now(); });
    }

    return {
      /** Why the refresh waits, or null when it may be sent. */
      reason(notKnown) {
        const on = onlineNow();
        if (hold && on && on.who !== hold.who) hold = null;
        if (hold) return hold.why;
        return (on && on.n === 0 && Date.now() - joinedAt > JOIN_TRUST_MS) ? notKnown : null;
      },
      /**
       * Sends the refresh through `send` unless it waits; a wait answers as a refusal in its own words,
       * and a "nobody is online" refusal holds the next one.
       */
      async ask(send, notKnown) {
        const wait = this.reason(notKnown);
        if (wait) return { ok: false, code: 'waiting', reason: wait };
        const asked = await send();
        if (nobodyRefusal(asked)) {
          const on = onlineNow();
          hold = { why: asked.reason || notKnown, who: on ? on.who : null };
          log.info('the game\'s zone list is asked for once a player is online');
        }
        return asked;
      },
    };
  },
};
