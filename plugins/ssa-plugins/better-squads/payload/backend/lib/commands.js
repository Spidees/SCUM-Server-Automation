'use strict';

// Better Squads: the squad roster watch and the chat commands players run.
// State the entry owns is read and set through `shared`, so there is one copy of it:
// rosterLast, rosterTimer, rosters, stats.

module.exports = {
  make(host, deps, shared) {
    const {
      announce, bearing, cfg, cmdPrefix, deliveredOf, direction, displayName, EVENT_KEYS, every, joined, langOf,
      linesFor, metres, note, offs, onlineIndex, persist, positions, prefFor, rateOk, safeChannel, say, sectorOf,
      sqName, squadCache, squadFor, squadOf, squadsOf, SUB_KEYS, worldSnapshot,
    } = deps;

    // ── squad roster changes ─────────────────────────────────────────────────
    // The fallback for a manager with no squad events: diff the membership of squads that have
    // someone online. Only those: polling every squad on a big server would be pointless work.

    const ROSTER_TTL_MS = 15 * 60 * 1000;

    // Everyone online is read in one query (squadsOf); the walk below then takes each player's squad
    // from that answer, and caches it exactly where a per-player read would have.
    function readOnline(online) {
      const batch = squadsOf([...online.keys()]);
      if (batch === undefined) return null;   // save not readable: nothing to compare this cycle
      return (sid) => {
        const squad = batch.get(sid) || null;
        squadCache.set(sid, { at: Date.now(), squad });
        return squad;
      };
    }

    function pollRosters() {
      shared.rosterLast = Date.now();
      try {
        const online = onlineIndex();
        const seen = new Set();
        const handled = new Set();
        const stamp = Date.now();
        const take = readOnline(online);              // fresh: a cached read would lag a whole cycle
        for (const sid of take ? online.keys() : []) {
          if (handled.has(sid)) continue;             // already covered by a squad we just read
          const sq = take(sid);
          if (!sq) { handled.add(sid); continue; }
          // The answer holds the WHOLE squad, so mark every member handled: it is diffed once.
          sq.members.forEach((m) => handled.add(m.steamId));
          if (seen.has(sq.id)) continue;
          seen.add(sq.id);
          const members = new Map(sq.members.map((m) => [m.steamId, m.name || m.steamId]));
          const prev = shared.rosters.get(sq.id);
          shared.rosters.set(sq.id, { name: sq.name, at: stamp, members });

          // No baseline, or the name behind this id changed: a squad id can come back after a disband
          // (`squad.id` is a plain INTEGER PRIMARY KEY, so the highest one is free again once deleted),
          // and a rename means the snapshot describes a different group. Diffing either against the
          // old membership would announce a flood of joins and leaves that never happened — so the
          // new snapshot simply becomes the baseline and we compare from the next cycle.
          if (!prev || prev.name !== sq.name) continue;

          const joined = sq.members.filter((m) => !prev.members.has(m.steamId));
          const left = [...prev.members].filter(([id]) => !members.has(id));

          // Invalidate BEFORE announcing, not after. announce() resolves the squad through the
          // cache, and someone who just joined is cached as "no squad" from an earlier sweep — so
          // announcing first silently dropped their own join for up to the cache TTL. The leaver is
          // invalidated for the opposite reason: they'd keep receiving this squad's messages.
          if (joined.length || left.length) {
            joined.forEach((m) => squadCache.delete(m.steamId));
            left.forEach(([id]) => squadCache.delete(id));
            sq.members.forEach((m) => squadCache.delete(m.steamId));
          }

          joined.forEach((m) => announce('squadJoin', m.steamId, { player: displayName(m.steamId, m.name) }));
          for (const [id, oldName] of left) {
            // They're gone from this squad, so squadOf(them) no longer resolves here — route the
            // line through someone still in it. The snapshot keeps their name so the message reads
            // "Petr left" rather than a bare 17-digit ID.
            const anchor = sq.members[0];
            if (anchor) announce('squadLeave', anchor.steamId, { player: displayName(id, oldName) }, null, id);
          }
        }
        // Drop snapshots we haven't confirmed in a while — a disbanded squad, or one whose members
        // stopped playing. Without this the map grows for the life of the process, and a reused
        // squad id would be diffed against a dead roster.
        for (const [id, snap] of shared.rosters) if (stamp - snap.at > ROSTER_TTL_MS) shared.rosters.delete(id);
      } catch (e) { host.logger.debug(`roster poll: ${e && e.message}`); }
    }
    // ── the manager's squad events, which replace the poll above where the manager has them ──
    // The manager diffs the whole save on its own cadence and raises `squad:joined` / `squad:left`.
    // An older manager has no `host.squads.events`, and there the poll stays.
    const EVENTS_MS = 30 * 1000;   // the manager's cadence, shown as the status line's interval
    // An online member still in `squadId`, other than `skip`: the line about a leaver goes through them.
    function anchorIn(squadId, skip) {
      const handled = new Set([String(skip)]);
      const online = onlineIndex();
      const take = readOnline(online);
      if (!take) return null;
      for (const sid of online.keys()) {
        if (handled.has(sid)) continue;
        const sq = take(sid);
        if (!sq) { handled.add(sid); continue; }
        sq.members.forEach((m) => handled.add(m.steamId));
        if (Number(sq.id) === Number(squadId)) return { sq, sid };
      }
      return null;
    }
    function onJoined(ev) {
      if (!ev || !ev.steamId) return;
      shared.rosterLast = Date.now();
      const sid = String(ev.steamId);
      squadCache.delete(sid);
      const sq = squadOf(sid, true);
      if (sq) sq.members.forEach((m) => squadCache.delete(m.steamId));
      announce('squadJoin', sid, { player: displayName(sid) });
    }
    function onLeft(ev) {
      if (!ev || !ev.steamId) return;
      shared.rosterLast = Date.now();
      const sid = String(ev.steamId);
      squadCache.delete(sid);
      const hit = anchorIn(ev.squadId, sid);
      if (!hit) return;   // nobody of that squad is online to read it
      hit.sq.members.forEach((m) => squadCache.delete(m.steamId));
      announce('squadLeave', hit.sid, { player: displayName(sid) }, null, sid);
    }

    // `rosterTimer` holds the STOP function of the running poll or subscription. `wire()` clears `offs`
    // before it calls this, which stops the old one; stopping it here as well covers any other caller.
    function startRosterPoll() {
      if (shared.rosterTimer) { shared.rosterTimer(); shared.rosterTimer = null; }
      const c = cfg();
      const secs = Math.max(5, Number(c.rosterPollSeconds) || 60);
      const anyOn = c.events.squadJoin.enabled || c.events.squadLeave.enabled;
      // The master switch too: with the plugin off, every sweep read the save for nothing, because
      // each line it found was then dropped by `announce`. A change of config re-wires this.
      if (!anyOn || !c.enabled) return;
      let stop;
      const names = (host.squads && host.squads.events) || [];
      const hasEvents = Array.isArray(names) && names.includes('squad:joined') && names.includes('squad:left');
      if (hasEvents) {
        const subs = [host.events.on('squad:joined', onJoined), host.events.on('squad:left', onLeft)];
        stop = () => subs.forEach((off) => { if (typeof off === 'function') off(); });
        shared.rosterVia = 'events';
        shared.rosterEveryMs = EVENTS_MS;
      } else {
        stop = every(secs * 1000, pollRosters);
        shared.rosterVia = 'poll';
        shared.rosterEveryMs = secs * 1000;
      }
      shared.rosterTimer = stop;
      offs.push(() => { stop(); if (shared.rosterTimer === stop) shared.rosterTimer = null; });
    }

    // ── player commands ──────────────────────────────────────────────────────
    function subName(c, key) { return String((c.commands.subs[key] || {}).name || key).toLowerCase(); }
    function subOn(c, key) { return !!(c.commands.subs[key] || {}).enabled; }

    // The roster as lines in the reader's language `lang`, each a `{ text, i18n }`.
    async function rosterLines(c, me, squad, online, pos, lang) {
      const mine = pos.get(me);
      const mates = [];
      for (const m of squad.members) {
        if (m.steamId === me || !online.has(m.steamId)) continue;
        const p = pos.get(m.steamId);
        mates.push({
          name: displayName(m.steamId, m.name) || online.get(m.steamId) || '',
          distance: metres(mine, p),
          sector: p ? await sectorOf(p.x, p.y) : '',
          direction: (mine && p) ? direction(await bearing(mine, p)) : '',
        });
      }
      mates.sort((a, b) => (a.distance == null ? 1e9 : a.distance) - (b.distance == null ? 1e9 : b.distance));
      const base = {
        squad: sqName(c, squad), squadsize: squad.members.length,
        squadonline: squad.members.filter((m) => online.has(m.steamId)).length,
      };
      if (!mates.length) return [linesFor(c, 'texts.rosterEmpty', base, [lang])];
      return [linesFor(c, 'texts.rosterHeader', base, [lang])].concat(mates.map((m) => linesFor(c, 'texts.rosterLine', Object.assign({
        player: m.name, distance: m.distance == null ? '' : m.distance, sector: m.sector, direction: m.direction,
      }, base), [lang])));
    }

    /**
     * A command, and the Activity row that says how it ended. The row is written here, once, whatever
     * branch answered: every refusal a player met ("not in a squad", "nobody online", a usage line)
     * used to leave nothing behind, so "the command does nothing" had no trace an owner could read.
     */
    async function handleCommand(ctx) {
      const out = { ran: false, sub: 'roster', result: 'done', why: undefined, text: '', n: null, who: '', sid: '' };
      try { await runCommand(ctx, out); }
      catch (e) { out.result = 'failed'; out.why = 'error'; throw e; }
      finally {
        if (out.ran) note(out.sub, out.who || out.sid, out.text, out.n == null ? 0 : out.n, { group: 'command', sid: out.sid, result: out.result, why: out.why });
      }
    }

    async function runCommand(ctx, out) {
      const c = cfg();
      if (!c.enabled) return;
      shared.stats.commands++; persist();
      const me = String(ctx.steamId || '');
      out.ran = true; out.sid = me; out.who = displayName(me, ctx.name) || '';
      // The language this player reads: the manager hands it over as `ctx.lang`.
      const L = ctx.lang || langOf(me);
      // One of the owner's texts, filled for this player: `{ text, i18n }`.
      const line = (name, vars) => linesFor(c, `texts.${name}`, vars || {}, [L]);
      const sub = String((ctx.args && ctx.args[0]) || '').toLowerCase();
      let rest = (ctx.argString || '').split(/\s+/).slice(1).join(' ').trim();
      // What a player TYPES, prefix included: every reply that tells them what to type uses this,
      // because "Use squad on" is a command nobody can run.
      const root = cmdPrefix() + c.commands.root;
      out.sub = SUB_KEYS.filter((k) => sub && subOn(c, k) && sub === subName(c, k))[0] || 'roster';
      // How this one ended, for the Activity row. A refusal is the player's answer, not a fault.
      const refuse = (why) => { out.result = 'refused'; out.why = why; };

      // A LocText carrying this player's language. `ctx.lang` arrived with LocText replies, so a
      // context without it takes the line already rendered for this player as a plain string.
      const reply = (set) => {
        if (!(set && (set.text || set.i18n[L]))) return Promise.resolve();
        if (!out.text) out.text = set.text;
        return ctx.reply(host.i18n && ctx.lang ? { text: set.text, i18n: set.i18n } : (set.i18n[L] || set.text), { channel: safeChannel(c.channel) });
      };
      const mutedList = (p) => (lang) => Object.keys(p.muted).join(', ') || say(c, 'texts.mutedNone', {}, lang) || '';

      // Self-service switches work even without a squad — a player can pre-silence things.
      if (sub && subOn(c, 'off') && sub === subName(c, 'off')) { prefFor(me).off = true; persist(); return reply(line('mutedOn', { root, on: subName(c, 'on') })); }
      if (sub && subOn(c, 'on') && sub === subName(c, 'on')) { prefFor(me).off = false; persist(); return reply(line('mutedOff')); }
      if (sub && subOn(c, 'mute') && sub === subName(c, 'mute')) {
        const p = prefFor(me);
        const arg = rest.toLowerCase();
        if (!arg) refuse('usage');
        if (!arg) return reply(line('muteUsage', { root, mute: subName(c, 'mute'), events: EVENT_KEYS.join('|'), muted: mutedList(p) }));
        const unknown = [];
        if (arg === 'none') p.muted = {};
        else if (arg === 'all') EVENT_KEYS.forEach((k) => { p.muted[k] = true; });
        else {
          // A list toggles exactly what was named and leaves the rest alone.
          arg.split(/[,\s]+/).filter(Boolean).forEach((k) => {
            const key = EVENT_KEYS.filter((e) => e.toLowerCase() === k)[0];
            // A name we do not recognise used to be dropped in silence, so a typo — `mute kils` —
            // did nothing at all and the confirmation below still listed the unchanged state, which
            // reads exactly like it worked. The player then wonders why they are still being
            // pinged. Say which words were not understood.
            if (key) { if (p.muted[key]) delete p.muted[key]; else p.muted[key] = true; }
            else unknown.push(k);
          });
        }
        persist();
        const done = line('muteSet', { muted: mutedList(p) });
        return reply(unknown.length
          ? joined(done, line('muteUnknown', { unknown: unknown.join(', '), events: EVENT_KEYS.join('|') }))
          : done);
      }
      if (sub && subOn(c, 'help') && sub === subName(c, 'help')) {
        const list = SUB_KEYS.filter((k) => subOn(c, k)).map((k) => `${root} ${subName(c, k)}`).join(', ');
        return reply(line('help', { root, list }));
      }

      // Read only now: the self-service switches above answer without it, so a slow or refusing
      // bridge can no longer stand between a player and `off`.
      const squad = await squadFor(me);

      // `undefined` is "the save could not be read"; `null` is "this player is in no squad". Only the
      // second is something we may state.
      if (squad === undefined) { refuse('squad_unknown'); return reply(line('squadUnknown')); }
      if (!squad) { refuse('not_in_squad'); return reply(line('notInSquad')); }

      const online = onlineIndex();
      const world = worldSnapshot();
      // "Where is everyone" is the whole point of the roster and of /squad here — live where the
      // game can say, saved where it cannot. `world` is still the source for BASES below, which do
      // not move and have no live equivalent that carries an owner.
      const pos = await positions([me].concat(squad.members.map((m) => m.steamId).filter((sid) => sid !== me && online.has(sid))), world);
      const mine = pos.get(me);
      const mates = squad.members.filter((m) => m.steamId !== me && online.has(m.steamId));
      const chan = safeChannel(c.channel);

      // Admin mute is a moderation decision, so it applies to player-initiated traffic as well.
      // A player's own /squad off does NOT: they silenced automated alerts, not their squad talking.
      const adminMuted = new Set((c.mutedSteamIds || []).map(String));
      const reachable = mates.filter((m) => !adminMuted.has(m.steamId));

      // Sending to the squad can fail (`host.chat.send` throws), and both player commands answer either
      // way. Not throwing is not being heard: `delivered <= 0` is answered as not delivered, as in
      // `announceInner`. A reply with no numeric `delivered` is an older bridge, not a failure.
      // `name`/`vars` is the text sent; each recipient reads it in their own language.
      const sendToSquad = async (name, vars, targets, kind, who) => {
        // ⚠ **THE ONE PATH A PERSON DRIVES WAS THE ONE WITH NO CEILING.** `rateOk` exists so that a
        // "pathological burst … can never turn into a chat flood on a live server", and it was
        // consulted only inside `announceInner` — where the SERVER chooses both the content and the
        // volume. Here a PLAYER chooses both, and the dispatcher's own de-duplication only drops
        // identical text, which varying one character defeats. Same ceiling, same counter, so a
        // squad spammer and a runaway loop are bounded by the same number the owner set.
        if (!rateOk(targets.length, Number(c.maxPerMinute) || 0)) {
          host.logger.warn(`"${root} ${kind}" from ${who} was dropped — the outbound ceiling (${c.maxPerMinute}/min) is already reached.`);
          out.result = 'held'; out.why = 'rate';
          return 0;
        }
        try {
          const set = linesFor(c, `texts.${name}`, vars, targets.map(langOf));
          const res = await host.chat.send(host.i18n ? { text: set.text, i18n: set.i18n } : set.text, { channel: chan, targets });
          const said = deliveredOf(res);
          const n = said == null ? targets.length : said;
          // The Activity row shows what the SQUAD read, not the confirmation the sender got.
          out.text = set.text;
          if (n <= 0) {
            host.logger.warn(`"${root} ${kind}" from ${who} reached none of its ${targets.length} recipient(s).`);
            out.result = 'failed'; out.why = 'reached_nobody';
            return 0;
          }
          out.n = n;
          if (n < targets.length) out.result = 'partial';
          return n;
        } catch (e) {
          host.logger.warn(`"${root} ${kind}" from ${who} could not be delivered: ${e && e.message}`);
          out.result = 'failed'; out.why = 'send_error';
          return 0;
        }
      };

      if (sub && subOn(c, 'here') && sub === subName(c, 'here')) {
        if (!reachable.length) { refuse('nobody_online'); return reply(line('nobodyOnline')); }
        const who = displayName(me, ctx.name);
        const vars = { player: who, sector: mine ? await sectorOf(mine.x, mine.y) : '', squad: sqName(c, squad) };
        const sent = await sendToSquad('here', vars, reachable.map((m) => m.steamId), 'here', who);
        return reply(sent > 0 ? line('hereOk') : line('sendFailed'));
      }

      if (sub && subOn(c, 'msg') && sub === subName(c, 'msg')) {
        if (!rest) { refuse('usage'); return reply(line('msgUsage', { root, msg: subName(c, 'msg') })); }
        // Free text from one player shown to others: keep it to one readable line. Braces are
        // stripped so a message can't smuggle a token into the template it gets rendered into.
        rest = rest.replace(/[\u0000-\u001f{}]/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 200);
        if (!rest) { refuse('usage'); return reply(line('msgUsage', { root, msg: subName(c, 'msg') })); }
        if (!reachable.length) { refuse('nobody_online'); return reply(line('nobodyOnline')); }
        const who = displayName(me, ctx.name);
        const vars = { player: who, text: rest, squad: sqName(c, squad) };
        // …and the count the player is told is the number the BRIDGE delivered to, never the number
        // we aimed at. "Sent to 3 squadmate(s)" when one was mid-reconnect is the same defect in
        // miniature.
        const sent = await sendToSquad('msgLine', vars, reachable.map((m) => m.steamId), 'msg', who);
        return reply(sent > 0 ? line('msgOk', { count: sent }) : line('sendFailed'));
      }

      if (sub && subOn(c, 'base') && sub === subName(c, 'base')) {
        const names = new Set(squad.members.map((m) => (m.name || '').toLowerCase()));
        const bases = (world.bases || []).filter((b) => (
          (b.squad && squad.name && String(b.squad).toLowerCase() === String(squad.name).toLowerCase())
          || (b.owner && names.has(String(b.owner).toLowerCase()))
        ));
        if (!bases.length) { refuse('no_base'); return reply(line('baseNone')); }
        // Nearest one: a squad often has several, and "your base" means the one you'd walk to.
        let best = bases[0], bestD = mine ? metres(mine, bases[0]) : null;
        for (const b of bases) { const d = mine ? metres(mine, b) : null; if (d != null && (bestD == null || d < bestD)) { best = b; bestD = d; } }
        const bSector = await sectorOf(best.x, best.y);
        // Knowing a base exists but nothing about WHERE would render "Your base is." — say we
        // couldn't locate it instead of sending a sentence with no content in it.
        if (!bSector && bestD == null) { refuse('no_base'); return reply(line('baseNone')); }
        return reply(line('base', {
          sector: bSector,
          distance: bestD == null ? '' : bestD,
          direction: mine ? direction(await bearing(mine, best)) : '',
          name: best.name || '',
        }));
      }

      if (sub && subOn(c, 'info') && sub === subName(c, 'info')) {
        let extra = null;
        try { extra = host.players.squad(me); } catch { /* ignore */ }
        const base = {
          squad: sqName(c, squad), squadsize: squad.members.length,
          squadonline: squad.members.filter((m) => online.has(m.steamId)).length,
          // squad.score is a float in the database; nobody wants "score 1234.5678".
          score: (extra && extra.score) != null ? Math.round(Number(extra.score)) : '',
        };
        await reply(line('info', base));
        if (extra && extra.message) await reply(line('infoMotd', Object.assign({ motd: extra.message }, base)));
        return undefined;
      }

      // No subcommand (or an unknown one) → the roster, which is what /squad should do by default.
      const lines = await rosterLines(c, me, squad, online, pos, L);
      for (const set of lines) await reply(set);
      return undefined;
    }

    function registerCommand() {
      const c = cfg();
      // With the plugin switched off the word is not claimed at all: it used to be registered and
      // then answer nothing, so a player typing it met silence instead of the manager's own
      // "unknown command".
      if (!c.enabled || !c.commands.enabled || !c.commands.root) return;
      offs.push(host.chat.onCommand(c.commands.root, (ctx) => handleCommand(ctx).catch((e) => host.logger.debug(`command: ${e && e.message}`))));
    }

    return { registerCommand, startRosterPoll };
  },
};
