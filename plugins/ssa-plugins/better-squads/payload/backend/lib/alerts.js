'use strict';

// Better Squads: the squad alerts, from joins, leaves, deaths, kills and raids to the squad's chat.
// State the entry owns is read and set through `shared`, so there is one copy of it:
// rateCount, rateWindow, stats.

module.exports = {
  make(host, deps, shared) {
    const {
      actorDisplayName, bearing, causeWord, cfg, deliveredOf, direction, displayName, every, langOf, linesFor, metres,
      nameCache, note, onlineIndex, positions, prefOf, profileIdCache, profileRowCache, RELATIVE_TOKENS, safeChannel,
      say, sectorOf, sqName, squadCache, squadFor, squadOf, templates,
    } = deps;

    // ── suppression ──────────────────────────────────────────────────────────
    const lastSent = new Map();
    function onCooldown(key, seconds) {
      if (!seconds) return false;
      const now = Date.now();
      if (now - (lastSent.get(key) || 0) < seconds * 1000) return true;
      lastSent.set(key, now);
      return false;
    }
    // squadCache and lastSent both key on Steam ID, so on a long-running server they would grow with
    // every player who has ever been seen. Neither is worth keeping once it's stale.
    function pruneMaps() {
      const now = Date.now();
      for (const [k, v] of squadCache) if (now - v.at > 300000) squadCache.delete(k);
      for (const [k, at] of lastSent) if (now - at > 900000) lastSent.delete(k);
      for (const [k, v] of nameCache) if (now - v.at > 900000) nameCache.delete(k);
      // The two identity maps hold one entry per player ever seen and their answers never change, so
      // there is nothing to expire — only a ceiling, so a server with years of players cannot grow
      // them without limit. Dropped whole rather than aged: rebuilding one is a single indexed read.
      if (profileIdCache.size > 5000) profileIdCache.clear();
      if (profileRowCache.size > 5000) profileRowCache.clear();
    }
    const stopMaint = every(300000, pruneMaps);

    // A hard ceiling on outbound messages. Nothing normal comes close to it; it exists so a
    // pathological burst (a mass event, a runaway loop in a future edit) can never turn into a chat
    // flood on a live server. Over the limit we drop and count it, rather than queue for ever.

    function rateOk(n, perMinute) {
      if (!perMinute) return true;
      const now = Date.now();
      if (now - shared.rateWindow > 60000) { shared.rateWindow = now; shared.rateCount = 0; }
      if (shared.rateCount + n > perMinute) return false;
      shared.rateCount += n;
      return true;
    }

    function inQuietHours(c) {
      if (!c.quietHours || !c.quietHours.enabled) return false;
      const h = new Date().getHours(), { from, to } = c.quietHours;
      // A window that wraps past midnight (22 → 6) is the normal case, so handle both orders.
      return from <= to ? (h >= from && h < to) : (h >= from || h < to);
    }

    // ── delivery ─────────────────────────────────────────────────────────────
    // `at` is where the event happened (used for the reader-relative tokens); omit it and those
    // tokens simply render empty.
    // `actorSteamId` picks the squad AND is normally the person the line is about. They differ for
    // "left the squad": the leaver is no longer a member, so the message has to be routed through
    // someone still in it — pass `subjectSteamId` so that router isn't mistaken for the subject and
    // filtered out of its own announcement by `includeSelf`.
    async function announce(kind, actorSteamId, vars, at, subjectSteamId) {
      try { await announceInner(kind, actorSteamId, vars, at, subjectSteamId); }
      catch (e) { host.logger.debug(`announce(${kind}) failed: ${e && e.message}`); }
    }

    async function announceInner(kind, actorSteamId, vars, at, subjectSteamId) {
      const subject = String(subjectSteamId != null ? subjectSteamId : actorSteamId);
      const c = cfg();
      if (!c.enabled) return;
      const evc = c.events[kind];
      if (!evc || !evc.enabled || !evc.message) return;
      const key = `events.${kind}`;
      // ⚠ **HELD BACK IS COUNTED ONLY WHEN SOMEBODY WOULD HAVE HEARD IT.** Quiet hours and the
      // cooldown used to be asked first, so every solo player's join at night and every event of a
      // squad with nobody else online went into "Suppressed": the counter measured the server's
      // traffic, not what this plugin kept from a squad. Both are asked below, once there is an
      // audience, and each one held back is a row in the Activity log saying why.
      const held = (why, n) => {
        shared.stats.suppressed++;
        note(kind, vars.player || actorSteamId, '', 0, { group: 'alert', sid: subject, result: 'held', why, targets: n });
      };

      // If the line names someone and we could not work out who, say nothing. A message reading
      // "76561198... was killed" is worse to a squad than no message at all. Asked before the squad
      // read below, because it depends on nothing that read returns.
      if (templates(c, key).some((t) => /\{player\}/i.test(t)) && !vars.player) {
        host.logger.debug('no name for ' + actorSteamId + ' - "' + kind + '" not sent');
        return;
      }

      // Who COULD hear this, before asking the game who is in the squad. A recipient has to be online,
      // not admin-muted and not self-muted, whichever roster answers — so when nobody online passes
      // those tests the roster cannot produce a single target, and the per-event `squads` read the
      // bridge answers would be paid for a line that goes nowhere. An online list that could not be
      // read is empty here and empties `targets` below just the same, so this skips nothing that
      // would have been sent.
      const online = onlineIndex();
      const adminMuted = new Set((c.mutedSteamIds || []).map(String));
      const canHear = (sid) => (
        online.has(sid)
        && !adminMuted.has(sid)
        && !prefOf(sid).off
        && !prefOf(sid).muted[kind]
        && (c.includeSelf || sid !== subject)
      );
      if (![...online.keys()].some(canHear)) return;
      // Inside quiet hours nothing goes out, so the running game is not asked who is in the squad:
      // the save says whether anybody would have heard it, which is all the log needs.
      if (inQuietHours(c)) {
        const saved = squadOf(actorSteamId);
        const n = saved ? saved.members.map((m) => m.steamId).filter(canHear).length : 0;
        if (n) held('quiet', n);
        return;
      }

      // Live where the game will say who is in this squad, saved where it will not. This is the
      // decision the whole plugin turns on: it is who hears a line nobody else is meant to.
      const squad = await squadFor(actorSteamId);
      if (!squad) return;                                   // solo player — nobody to tell

      const targets = squad.members.map((m) => m.steamId).filter(canHear);
      if (!targets.length) return;
      if (onCooldown(`${kind}:${subject}`, c.cooldownSeconds)) { held('cooldown', targets.length); return; }

      // Where it happened is read only NOW, once a line is really going to somebody. The handlers
      // used to fetch it first, and asking the running game where everybody is walks its player
      // controllers — paid on every join, leave and death on the server, while most of them were
      // solo players, switched-off events or squads with nobody else online, and went no further.
      if (typeof at === 'function') at = await at();

      const base = Object.assign({
        squad: sqName(c, squad),
        squadsize: squad.members.length,
        squadonline: squad.members.filter((m) => online.has(m.steamId)).length,
        // The manager's own sector for the event when no position could be read here.
        sector: (at ? await sectorOf(at.x, at.y) : '') || (vars && vars.eventsector) || '',
        x: at ? Math.round(at.x) : '', y: at ? Math.round(at.y) : '',
      }, vars);

      const channel = safeChannel(c.channel);
      // A reader-relative message costs ONE bridge call per recipient. That is fine for a normal
      // squad and wasteful for a huge one, so past a threshold we send a single shared copy instead
      // — the relative tokens then resolve empty and their optional segments drop out cleanly.
      const maxIndiv = Number(c.maxIndividualSends) || 0;
      const relative = templates(c, key).some((t) => RELATIVE_TOKENS.test(t)) && (!maxIndiv || targets.length <= maxIndiv);
      // Where each READER is, and only when a line is going to be measured from them. A shared copy
      // carries no reader-relative token, so it needs nobody's position.
      const pos = relative ? await positions(targets) : new Map();
      const cost = relative ? targets.length : 1;
      if (!rateOk(cost, Number(c.maxPerMinute) || 0)) {
        held('rate', targets.length);
        host.logger.warn(`rate limit hit — dropped a "${kind}" message for ${targets.length} player(s)`);
        return;
      }
      const who = vars.player || actorSteamId;
      const failed = (why) => {
        shared.stats.failed = (shared.stats.failed || 0) + 1;
        note(kind, who, '', 0, { group: 'alert', sid: subject, result: 'failed', why, targets: targets.length });
      };
      try {
        if (!relative) {
          // One line per language among the recipients; a manager without `host.i18n` gets one.
          const set = linesFor(c, key, base, targets.map(langOf));
          const text = set.text;
          if (!text) return;
          const res = await host.chat.send(host.i18n ? { text: set.text, i18n: set.i18n } : text, { channel, targets });
          // The bridge reports how many players it actually reached. A call can succeed and deliver
          // to nobody — everyone logged off in the same instant, or the channel refused them — and
          // counting that as sent is how the panel ends up disagreeing with what the squad saw.
          const said = deliveredOf(res);
          const delivered = said == null ? targets.length : said;
          if (delivered <= 0) {
            host.logger.warn(`"${kind}" reached none of its ${targets.length} recipient(s).`);
            failed('reached_nobody');
            return;
          }
          shared.stats.sent++;
          note(kind, who, text, delivered, { group: 'alert', sid: subject, result: delivered < targets.length ? 'partial' : 'sent', targets: targets.length });
        } else {
          // One send per reader: {distance}/{direction} mean "from where YOU are".
          let first = '';
          let reached = 0;
          const failedFor = [];
          for (const sid of targets) {
            const me = pos.get(sid);
            const lang = langOf(sid);
            const set = linesFor(c, key, Object.assign({}, base, {
              distance: at && me ? metres(me, at) : '',
              direction: at && me ? direction(await bearing(me, at)) : '',
            }), [lang]);
            const text = set.i18n[lang] || set.text;
            if (!text) continue;
            // Per recipient, so a failure to reach ONE player must not abort the loop and silence
            // everyone after them.
            //
            // ⚠ **A SEND THAT DID NOT THROW HAS NOT NECESSARILY ARRIVED.** The bridge answers how many
            // players it really reached, and a line to somebody who logged off that instant comes
            // back `delivered: 0`. That used to count as reached, so a line nobody read went into
            // the feed and the "Reached nobody" counter stayed at 0. An answer with no count at all
            // is an older manager and is believed, as before.
            try {
              const res = await host.chat.send(host.i18n ? { text: set.text, i18n: set.i18n } : text, { channel, targets: [sid] });
              const n = deliveredOf(res);
              if (n == null || n > 0) { reached++; if (!first) first = set.text; }
              else failedFor.push(sid);
            } catch (e) { failedFor.push(sid); host.logger.debug(`chat send failed (${kind} → ${sid}): ${e && e.message}`); }
          }
          // `stats.sent++` used to run whatever happened, so a message that reached NOBODY was
          // counted as sent and written into the activity feed with empty text. The squad got
          // nothing, the panel said otherwise, and the only trace was a debug line nobody reads.
          if (!reached) {
            host.logger.warn(`"${kind}" reached none of its ${targets.length} recipient(s) — every individual send failed.`);
            failed('reached_nobody');
            return;
          }
          if (failedFor.length) host.logger.warn(`"${kind}" reached ${reached} of ${targets.length} — ${failedFor.length} player(s) did not get it.`);
          shared.stats.sent++;
          note(kind, who, first, reached, { group: 'alert', sid: subject, result: failedFor.length ? 'partial' : 'sent', targets: targets.length });
        }
      } catch (e) {
        // A shared send that THREW used to end here as a debug line: no "Reached nobody", no row,
        // so the panel said nothing at all about a squad that heard nothing.
        host.logger.warn(`"${kind}" could not be sent: ${e && e.message}`);
        failed('send_error');
      }
    }

    // ── events ───────────────────────────────────────────────────────────────
    // WHERE the event happened. Live for anyone the game can answer for — a player is killed where
    // they were standing, not where they were at the last save — and never allowed to reject: this
    // sits directly on an event handler.
    async function posOf(steamId) {
      try {
        const p = (await positions([String(steamId)])).get(String(steamId));
        return p && Number.isFinite(p.x) ? p : null;
      } catch { return null; }
    }

    function onJoin(p) {
      const sid = String((p && (p.steamId || p.SteamID)) || '');
      if (sid) announce('join', sid, { player: displayName(sid, p && (p.playerName || p.name)) }, () => posOf(sid));
    }
    function onLeave(p) {
      const sid = String((p && (p.steamId || p.SteamID)) || '');
      if (sid) announce('leave', sid, { player: displayName(sid, p && (p.playerName || p.name)) }, () => posOf(sid));
    }
    // Prefer the bridge's live join/leave: it fires the moment the player is actually in-game,
    // where the log-derived event can be many seconds late (SCUM writes its log in batches).
    if (typeof host.players.onJoin === 'function') { host.players.onJoin(onJoin); host.players.onLeave(onLeave); }
    else { host.events.on('player:join', onJoin); host.events.on('player:leave', onLeave); }

    // ── deaths ───────────────────────────────────────────────────────────────
    //
    // The kill event carries every death, each marked with `kind` (`host.events.killKinds()`):
    //   player    the death line (and the kill line to the killer's squad)
    //   npc       the death line, the killer being the guard, puppet or animal by its game name
    //   cause     the cause line, `{cause}` a word in the reader's language
    //   nokiller  the cause line with no cause, which reads "Petr died in B3."
    //   suicide   the suicide line
    //   event     nothing, unless the owner switched `eventDeaths` on; then by what the death was
    // An older manager sends no `kind`, only kills and suicides, and `killKindOf` reads it off `type`.
    const KILL_KINDS = { player: 1, npc: 1, cause: 1, nokiller: 1, suicide: 1, event: 1 };
    /** What the death WAS, whether or not it happened inside a game event. */
    function baseKindOf(e) {
      if (e.type === 'suicide') return 'suicide';
      if (e.type === 'npc_death') return 'npc';
      if (e.type === 'death') return e.cause ? 'cause' : 'nokiller';
      // A kill, or an event kill's own shapes (ranged, melee, explosion): a killer makes it a kill.
      return String(e.killerName || '').trim() || e.killerSteamId ? 'player' : (e.cause ? 'cause' : 'nokiller');
    }
    function killKindOf(e) {
      if (e.kind && KILL_KINDS[e.kind]) return e.kind;
      if (e.inEvent === true || e.inGameEvent === true || e.isGameEvent === true) return 'event';
      return baseKindOf(e);
    }

    /** A death nobody killed them in: `{cause}` is a word, or empty when the game named none. */
    function announceCause(e) {
      const sid = String(e.victimSteamId || e.steamId || '');
      // A token this build has no word for is never printed; the line then says only "died".
      const token = causeWord(e.cause, null) ? e.cause : '';
      announce('causeDeath', sid, {
        player: displayName(sid, e.victimName || e.playerName),
        cause: token ? (lang) => causeWord(token, lang) : '',
        eventsector: e.sector || '',
      }, () => posOf(sid));
    }

    function onKillEvent(e) {
      if (!e || typeof e !== 'object') return;
      let kind = killKindOf(e);
      if (kind === 'event') {
        // Part of the event unless the owner asked for it; then told as what it was.
        if (cfg().eventDeaths !== true) return;
        kind = baseKindOf(e);
      }
      if (kind === 'suicide') {
        const sid = String(e.steamId || e.victimSteamId || '');
        announce('suicide', sid, { player: displayName(sid, e.playerName || e.victimName), eventsector: e.sector || '' }, () => posOf(sid));
        return;
      }
      if (kind === 'cause' || kind === 'nokiller') { announceCause(e); return; }

      // The kill event carries the weapon as its raw game code ("Mine_01_C"), which is what the
      // message printed. host.items.name() is the manager's one item resolver — it already knows
      // every shape a code arrives in — so this reads "Anti-personnel mine". The raw code stays as
      // the fallback for anything the item database has never heard of.
      //
      // shotdistance is EMPTY, not 0, when there is no shot: a mine, a fall or an explosion has no
      // distance, and 0 is a value the optional-segment syntax cannot drop (it only drops empty
      // ones), so "— Anti-personnel mine, 0 m." could not be avoided from a template. With this,
      // writing it as `[, {shotdistance} m]` makes the whole clause disappear for those deaths.
      const dist = Number(e.distance);
      let weapon = '';
      if (e.weaponName) {
        try { weapon = (host.items && typeof host.items.name === 'function' && host.items.name(e.weaponName)) || e.weaponName; }
        catch { weapon = e.weaponName; }
      }
      const shared = { weapon, shotdistance: Number.isFinite(dist) && dist > 0 ? dist : '', eventsector: e.sector || '' };

      if (kind === 'npc') {
        // The guard, the puppet or the bear by the game's own name ("Guard (Lvl 2)") — the class
        // the event names goes through the one actor resolver. A record that named nobody is a
        // death with no killer, and "was killed by ." is not a line anybody should read.
        const killer = actorDisplayName(e.killerSteamId, e.killerName || e.causeBy);
        if (!killer) { announceCause(Object.assign({}, e, { cause: null })); return; }
        announce('death', String(e.victimSteamId || ''), Object.assign({
          player: actorDisplayName(e.victimSteamId, e.victimName), victim: actorDisplayName(e.victimSteamId, e.victimName),
          killer,
        }, shared), () => posOf(e.victimSteamId));
        return;
      }

      // A player kill. One whose killer has no name left is told as a death, not as "killed by ".
      const killer = actorDisplayName(e.killerSteamId, e.killerName);
      if (!killer) { announceCause(Object.assign({}, e, { cause: null })); return; }
      const vSquad = squadOf(e.victimSteamId), kSquad = squadOf(e.killerSteamId);
      const sameSquad = vSquad && kSquad && vSquad.id === kSquad.id;

      announce('death', String(e.victimSteamId || ''), Object.assign({
        player: actorDisplayName(e.victimSteamId, e.victimName), victim: actorDisplayName(e.victimSteamId, e.victimName),
        killer,
      }, shared), () => posOf(e.victimSteamId));

      // On friendly fire both templates describe the same event to the same people — the death
      // line already names the killer, so the kill line would be it told twice.
      if (!sameSquad) {
        announce('kill', String(e.killerSteamId || ''), Object.assign({
          player: killer, killer,
          victim: actorDisplayName(e.victimSteamId, e.victimName),
        }, shared), () => posOf(e.killerSteamId));
      }
    }
    host.events.on('kill', (e) => { try { onKillEvent(e); } catch (err) { host.logger.debug(`kill handler failed: ${err && err.message}`); } });

    host.events.on('raid:alert', (e) => {
      if (!e || !e.ownerSteamId) return;
      const obj = e.object || {};
      // raid:alert carries location as an OBJECT {x,y,z} — not the "X=… Y=…" string the log feeds
      // use. Accept both so the sector/distance tokens work either way.
      let at = null;
      const loc = e.location;
      if (loc && typeof loc === 'object' && Number.isFinite(Number(loc.x)) && Number.isFinite(Number(loc.y))) at = { x: Number(loc.x), y: Number(loc.y) };
      else if (typeof loc === 'string') {
        const m = /X=(-?[\d.]+)\s*Y=(-?[\d.]+)/i.exec(loc);
        if (m) at = { x: Number(m[1]), y: Number(m[2]) };
      }
      announce('raid', String(e.ownerSteamId), {
        player: displayName(e.ownerSteamId, e.ownerName),
        // The owner's word for an object the alert does not name, in their own language.
        object: obj.customName || obj.name || ((lang) => say(cfg(), 'texts.unknownObject', {}, lang)),
        type: e.type || '',
      }, at);
    });

    return { announce, inQuietHours, rateOk, stopMaint };
  },
};
