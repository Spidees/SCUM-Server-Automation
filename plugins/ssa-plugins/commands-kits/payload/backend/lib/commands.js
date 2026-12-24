'use strict';

// Commands & Kits: claims, chat commands, replies, and kits given on join.

module.exports = {
  make(host, deps, shared) {
    const {
      affordGate, anyWindowWhy, blockReason, cfg, charge, chatPrefix, clear, cooldownLeftH, cooldownLeftMs, curWord,
      deliver, dmLine, fill, fmtLeft, gameClock, gameClockCached, gameWindowOf, hasVariant, inFlight,
      isPaid, langOf, ledger, msgText, offs, packId, playerLocNow, playerName, recordUse, replyChannelFor, replyLine,
      reportUnpaid, runActions, sendLine, serverLabel, serverLang, shortVars, sidOf, splitLines, substLive, textFor,
      touchRecent, votes, WELCOME_MIN_GAP_MS,
    } = deps;

    /**
     * Claim one pack for one player. THE only way a pack is handed out.
     *
     * In-game chat and the Discord buttons both come through here, so there is no second copy of the
     * rules to drift out of step with this one — every allow/deny list, group lock, claim limit,
     * cooldown, price and per-player in-flight lock applies identically whichever one they used.
     * Writing the Discord path as its own flow would have meant, sooner or later, a kit that Discord
     * hands out twice a day and chat once.
     *
     * Returns `{ ok, reason, message }` and sends nothing itself: chat answers in the game, Discord
     * answers in the interaction, and only the caller knows which.
     */
    async function claimPack(steamId, playerName, pack, i, cmdName, ctx) {
      const id = packId(pack, i);
      // One claim per player per pack (or per GROUP, since a group is a pick-one). Two clicks, or a
      // click and a typed command at the same moment, must not both land.
      const lockKey = 'p:' + ((pack.group && String(pack.group).trim()) ? 'grp:' + String(pack.group).trim() : id) + ':' + steamId;
      // The answer is in this player's language, whether it goes back through chat or Discord.
      const lang = langOf(steamId);
      if (inFlight.has(lockKey)) return { ok: false, reason: 'inflight', message: msgText('inflight', lang) };
      inFlight.add(lockKey);
      let voteG = null;
      try {
        // A FRESH reading of the game's clock, awaited, because this one decides a delivery. The
        // `/help` path deliberately uses the cached one instead — it draws a status line and must
        // not reach the bridge at all. Asked only when this entry has a game window, so a kit
        // without one costs nothing and works with no bridge whatsoever.
        const clock = gameWindowOf(pack).on ? await gameClock() : null;
        const vars = {
          pack: pack.name || cmdName || id, cmd: cmdName || '',
          h: cooldownLeftH(id, pack.cooldownHours, steamId),
          left: fmtLeft(cooldownLeftMs(id, pack.cooldownHours, steamId), lang),
          cost: pack.cost && pack.cost.amount, currency: curWord(pack.cost && pack.cost.currency, lang),
          window: anyWindowWhy(pack, clock, lang),
        };
        const block = blockReason(pack, id, steamId, false, clock);
        if (block) return { ok: false, reason: block, message: await substLive(fill(msgText(block, lang), vars), playerName, steamId, ctx || null, undefined, lang) };
        // A vote kit: the player's vote on scumsa.com must not be rewarded yet. Last of the checks, so
        // a kit the player could not take anyway costs no site call.
        if (pack.requireVote === true) {
          voteG = await votes.gate(steamId, lang);
          if (!voteG.ok) {
            Object.assign(vars, { cmd: vars.cmd || String(pack.command || '').replace(/^\/+/, '').trim() }, voteG.vars);
            return { ok: false, reason: voteG.reason, message: await substLive(fill(msgText(voteG.reason, lang), vars), playerName, steamId, ctx || null, undefined, lang) };
          }
        }
        const res = await deliver(steamId, playerName, pack, i);
        if (!res.ok) {
          // Fill {have}/{pool} from the figure the refusal was ACTUALLY decided on, rather than
          // letting `subst` read the database again — a second read can disagree with the first,
          // and a player told "you have 900" after being refused at 900 has been lied to once.
          if (res.have != null) Object.assign(vars, shortVars({ have: res.have, source: res.balanceSource }, pack.cost && pack.cost.currency, lang));
          return { ok: false, reason: res.reason, message: await substLive(fill(msgText(res.reason, lang), vars), playerName, steamId, ctx || null, undefined, lang) };
        }
        if (voteG) {
          const v = await votes.claim(steamId, voteG);
          if (v.twice && res.rec) { res.rec.voteTwice = true; touchRecent(); }
        }
        return { ok: true, reason: null, message: null, result: res };
      } finally { inFlight.delete(lockKey); votes.release(voteG); }
    }

    // ── (re)register chat commands + pack commands ────────────────────────────────
    /**
     * A command's answer. `render(lang)` gives the whole text in one language; each line of it is one
     * chat line, as before.
     *
     * A private answer is rendered once, in the sender's language. A BROADCAST is rendered once per
     * language among the players online: the server-language text goes to everybody else (so a player
     * joining that second still gets it), and each other language goes to its own readers. Line by
     * line, because two languages need not have the same number of lines.
     */
    async function sendReply(ctx, render, channel, broadcast) {
      try {
        if (!broadcast) {
          for (const line of splitLines(await render(ctx.lang || langOf(ctx.steamId)))) replyLine(ctx, line, { channel: channel }).catch(() => {});
          return;
        }
        const ch = channel || 'global';
        const srv = serverLang();
        const srvText = await render(srv);
        const groups = new Map();                       // text → steam ids
        if (host.i18n) {
          let online = [];
          try { online = (host.players.online() || []).map(sidOf).filter(Boolean); } catch (e) { online = []; }
          const byLang = new Map();
          for (const sid of online) {
            const l = langOf(sid) || srv;
            if (l === srv) continue;
            if (!byLang.has(l)) byLang.set(l, []);
            byLang.get(l).push(sid);
          }
          for (const [l, ids] of byLang) {
            const text = await render(l);
            if (text === srvText) continue;
            if (!groups.has(text)) groups.set(text, []);
            groups.get(text).push(...ids);
          }
        }
        const others = [].concat(...groups.values());
        for (const line of splitLines(srvText)) sendLine(line, others.length ? { channel: ch, exclude: others } : { channel: ch }).catch(() => {});
        for (const [text, ids] of groups) for (const line of splitLines(text)) sendLine(line, { channel: ch, targets: ids }).catch(() => {});
      } catch (e) { host.logger.debug(`deliver failed: ${e.message}`); }
    }
    function makeCmdHandler(cmd) {
      return async (ctx) => {
        const name = String(cmd.name || '').toLowerCase().replace(/^\/+/, '').trim();
        const ch = replyChannelFor(cmd);
        // Grouped commands SHARE one cooldown: using any command in the group starts the timer for all of
        // them (e.g. /shopb4, /shopc1 in group "shops" — a player can't hop between shops). Ungrouped
        // commands keep a per-command cooldown keyed by their own name.
        const cdKey = (cmd.group && String(cmd.group).trim()) ? ('grp:' + String(cmd.group).trim()) : name;
        const lockKey = 'c:' + cdKey + ':' + ctx.steamId;
        // A claim of this command/group is already processing for this player — and it says so,
        // because a lock that answers nothing is indistinguishable from a plugin that is broken.
        const lang = ctx.lang || langOf(ctx.steamId);
        if (inFlight.has(lockKey)) return replyLine(ctx, msgText('inflight', lang), { channel: ch }).catch(() => {});
        inFlight.add(lockKey);
        try {
          // As in `claimPack`: fresh and awaited, and only when this command really has a game
          // window on it. A command without one never touches the bridge for this.
          const clock = gameWindowOf(cmd).on ? await gameClock() : null;
          // The command's own facts, in one reader's language: the sender's for a refusal, and each
          // language among the players online for a broadcast answer.
          const varsFor = (l) => ({ pack: cmd.name || name, cmd: name, h: cooldownLeftH(cdKey, cmd.cooldownHours, ctx.steamId), left: fmtLeft(cooldownLeftMs(cdKey, cmd.cooldownHours, ctx.steamId), l), cost: cmd.cost && cmd.cost.amount, currency: curWord(cmd.cost && cmd.cost.currency, l), window: anyWindowWhy(cmd, clock, l) });
          const vars = varsFor(lang);
          // gate: allow/deny + cooldown (shared per group when set, else per command name)
          const block = blockReason(cmd, cdKey, ctx.steamId, true, clock);
          if (block) return replyLine(ctx, await substLive(fill(msgText(block, lang), vars), ctx.name, ctx.steamId, ctx, undefined, lang), { channel: ch }).catch(() => {});
          // Check the cost up front so we can refuse cleanly, but only DEBIT after the effect (below).
          // Same gate as a pack claim: the running game first, the save only when it cannot answer.
          if (isPaid(cmd.cost)) {
            const short = await affordGate(ctx.steamId, cmd.cost);
            if (short) {
              if (short.cut) host.logger.warn(`"${cmd.name || cdKey}" was refused for ${ctx.name || ctx.steamId}: their balance could not be checked live.`);
              Object.assign(vars, shortVars(short, cmd.cost.currency, lang));
              return replyLine(ctx, await substLive(fill(msgText(short.cut ? 'listCut' : 'insufficient', lang), vars), ctx.name, ctx.steamId, ctx, undefined, lang), { channel: ch }).catch(() => {});
            }
          }
          // freeze position now so a teleport action can send the player back to it. From the running
          // game where it can answer, the last save where it cannot, and null when neither has one.
          const frozen = await playerLocNow(ctx.steamId);
          // Optionally REMEMBER this spot for later — a separate /back command can teleport here on demand
          // via {saved_x} {saved_y} {saved_z} (so the player isn't stuck waiting for the timed return).
          // Only a real position is remembered: an unknown one must not overwrite the last good spot.
          if (cmd.savePosition && frozen) ledger.set({ ['pos:' + ctx.steamId]: frozen });
          const ran = await runActions(cmd.actions, ctx.name, ctx.steamId, ctx, frozen, cmd.notify);
          const hadActions = (Array.isArray(cmd.actions) ? cmd.actions : []).some((a) => String((a && (a.cmd || a.command)) || (typeof a === 'string' ? a : '')).trim());
          // `vars` carries this command's own price and name — see the same change in `deliver()`.
          // A command that charges can now say what it charged, which it could not before.
          //
          // ⚠ …and it is only sent once the effect is KNOWN to have happened. It used to go out
          // before the fuse below was read, so a `/home` whose teleport the bridge refused still
          // answered "Teleporting you to spawn!" — the player watched themselves not move while the
          // server told them it had worked. `spawnFailed` is the owner's own sentence for exactly
          // this and it already says the true half: nothing was taken.
          const worked = !hadActions || ran > 0;
          if (!worked) {
            await sendReply(ctx, (l) => substLive(fill(msgText('spawnFailed', l), varsFor(l)), ctx.name, ctx.steamId, ctx, undefined, l), ch, false);
          } else if (cmd.response || hasVariant(cmd.responseI18n)) {
            await sendReply(ctx, (l) => substLive(fill(textFor(cmd.response, cmd.responseI18n, l), varsFor(l)), ctx.name, ctx.steamId, ctx, { loc: frozen }, l),
              ch, cmd.broadcast);
          }
          // Fuse: charge AFTER the effect — if the command had actions and none of them ran, take nothing.
          // And say so when the charge itself does not land: the effect has already happened, so the
          // player got it for nothing, which is invisible unless somebody writes it down.
          if (isPaid(cmd.cost) && (!hadActions || ran > 0)) {
            const took = await charge(ctx.steamId, cmd.cost);
            if (!took.ok) reportUnpaid(ctx.steamId, ctx.name, cmd.cost, cmd.name || cdKey, took.why);
          }
          // ⚠ **A COOLDOWN SPENT ON SOMETHING THAT DID NOT HAPPEN.** The money fuse above is right and
          // has been for a long time; `recordUse` had no fuse at all, so a `/home` with a six-hour
          // cooldown run during a bridge blip refused every action, charged nothing — and took the
          // six hours anyway. The player is out an evening for a command that teleported nobody, and
          // nothing anywhere says so. The pack path already refuses BEFORE `recordUse` for exactly
          // this case (`deliver()`'s actions fuse); this is the sibling that was never brought into
          // line. Same condition as the charge, because they are the same question.
          if (!worked) {
            host.logger.warn(`"${cmd.name || cdKey}": the bridge refused every action. ${ctx.name || ctx.steamId} was not charged; no cooldown started.`);
          } else if (Math.max(0, Number(cmd.cooldownHours) || 0) > 0 || isPaid(cmd.cost)) {
            recordUse(cdKey, ctx.steamId, ctx.name, null);
          }
        } finally { inFlight.delete(lockKey); }
      };
    }
    // Where one player stands with one pack or command, for `/help`, so they need not spend a claim
    // to find out. It reuses `blockReason` and touches only memory, never the game DB or the bridge.
    // A refusal without words is left unanswered, which reads "could not be checked".
    function statusFor(entry, id, isCommand) {
      return ({ steamId }) => {
        const sid = String(steamId || '');
        // ⚠ **THE CACHED CLOCK, NEVER A FRESH ONE.** This function is synchronous by contract and
        // one `/help` runs every provider on the server, so reaching the bridge from here would put
        // a round trip per plugin behind a line somebody typed in chat. At twenty seconds the
        // reading is 0.04 of a game hour out at the default day speed, against a window written in
        // whole hours — and the claim itself re-reads, so nothing is ever decided on this figure.
        //
        // A clock that has never been read answers `null`, which means a game window is NOT APPLIED
        // rather than closed. That is the honest answer and not a hedge: the claim would go through.
        // What must not happen is the opposite — promising a player a window that is not in force —
        // and that is what the panel's own "not being applied" note is for.
        const clock = gameClockCached();
        const block = blockReason(entry, id, sid, isCommand, clock);
        if (!block && !isCommand && entry.requireVote === true) {
          // A vote kit from the last site answer only; without one the player is told how to vote.
          const v = votes.cached(sid);
          if (v && v.status === 1) return { ready: true };
          if (v && v.status === 2 && v.nextVoteSeconds > 0) return { ready: false, until: v.at + v.nextVoteSeconds * 1000 };
          const vlang = langOf(sid);
          const vv = Object.assign({ cmd: String(entry.command || '').replace(/^\/+/, '').trim(), server: serverLabel(), prefix: chatPrefix() }, votes.tokenVars());
          return { ready: false, why: fill(msgText('voteNeeded', vlang), vv) };
        }
        if (!block) return { ready: true };
        const lang = langOf(sid);
        const leftMs = cooldownLeftMs(id, entry.cooldownHours, sid);
        if (block === 'cooldown' && leftMs > 0) return { ready: false, until: Date.now() + leftMs };
        const vars = {
          pack: entry.name || id, cmd: entry.command || entry.name || id,
          h: cooldownLeftH(id, entry.cooldownHours, sid), left: fmtLeft(leftMs, lang),
          cost: entry.cost && entry.cost.amount, currency: curWord(entry.cost && entry.cost.currency, lang),
          window: anyWindowWhy(entry, clock, lang),
        };
        // The owner's own sentence for this refusal, so it is in their language like every other
        // line this plugin says. `subst` is deliberately NOT called: it reads the database for the
        // rich tokens, and none of these six messages carries one.
        return { ready: false, why: fill(msgText(block, lang), vars) };
      };
    }

    let saidCommands = null;   // the set last logged: a save that leaves it alone writes no line
    function reload() {
      clear();
      const c = cfg();
      // Switched off: nothing is registered, so no command is answered until it is on again.
      if (c.enabled === false) { host.logger.info('switched off: no chat command is answered'); return; }
      // The plugin owns the in-game prefix (overrides the bridge config file) so it's set in one place.
      if (typeof host.chat.setPrefix === 'function') host.chat.setPrefix(c.commandPrefix || '/');
      const seen = {};
      for (const cmd of (Array.isArray(c.commands) ? c.commands : [])) {
        const name = String((cmd && cmd.name) || '').toLowerCase().replace(/^\/+/, '').trim();
        if (!name || seen[name] || cmd.enabled === false) continue;
        // A command's cooldown key is its GROUP when it has one, exactly as the handler computes it.
        const cdKey = (cmd.group && String(cmd.group).trim()) ? ('grp:' + String(cmd.group).trim()) : name;
        seen[name] = true;
        offs.push(host.chat.onCommand(name, makeCmdHandler(cmd), { status: statusFor(cmd, cdKey, true) }));
      }
      (Array.isArray(c.packs) ? c.packs : []).forEach((pack, i) => {
        if (pack.enabled === false || pack.trigger !== 'command') return;
        const name = String(pack.command || '').toLowerCase().replace(/^\/+/, '').trim();
        if (!name || seen[name]) return;
        seen[name] = true;
        const id = packId(pack, i);
        offs.push(host.chat.onCommand(name, async (ctx) => {
          const out = await claimPack(ctx.steamId, ctx.name, pack, i, name, ctx);
          if (out.message) replyLine(ctx, out.message, { channel: replyChannelFor(pack) }).catch(() => {});
        }, { status: statusFor(pack, id, false) }));
      });
      // ── KEEPING THE GAME CLOCK WARM, AND ONLY WHEN SOMEBODY IS USING IT ───────────────────────
      //
      // `/help` reads the cached reading and cannot ask for one, so without this a game window would
      // read as NOT APPLIED for ever on a server where nobody has claimed anything yet — the status
      // line would be right about the outcome and silent about the window. One read a minute keeps
      // it answerable.
      //
      // ⚠ **AND IT IS ARMED ONLY IF A GAME WINDOW IS REALLY SET.** Every bridge call costs an owner
      // something, and the overwhelming majority of configurations have no game window at all: a
      // timer that polls regardless would put a request a minute on every server for ever to keep a
      // value nothing reads. `reload()` runs on every config change, so switching one on arms it and
      // clearing the last one disarms it, with no separate bookkeeping.
      const wantsGameClock = [].concat(Array.isArray(c.commands) ? c.commands : [], Array.isArray(c.packs) ? c.packs : [])
        .some((e) => e && e.enabled !== false && gameWindowOf(e).on);
      // With nobody online nobody can type `/help`, and a claim reads a fresh clock itself, so the
      // minute's read waits for a player.
      const somebodyOnline = () => { try { return (host.players.online() || []).length > 0; } catch (e) { return true; } };
      if (wantsGameClock) {
        // A stopped server has no bridge to ask: the reading waits for the game.
        const stopped = () => !!(host.server && typeof host.server.isRunning === 'function' && host.server.isRunning() === false);
        if (!stopped() && somebodyOnline()) gameClock().catch(() => {});
        offs.push(host.schedule.every(60000, () => { if (stopped() || !somebodyOnline()) return; gameClock().catch(() => {}); }));
      }
      const p = (typeof host.chat.prefix === 'function' && host.chat.prefix()) || c.commandPrefix || '/';
      const said = Object.keys(seen).sort().map((n) => p + n).join(' ') || 'none';
      if (said !== saidCommands) { saidCommands = said; host.logger.info('in-game commands: ' + said); }
    }
    reload();
    host.config.onChange(() => reload());

    // ── welcome message + welcome packs on join ───────────────────────────────────
    function onPlayerJoin(e) {
      const steamId = String((e && e.steamId) || ''); if (!steamId) return;
      const name = (e && e.playerName) || 'player';
      const c = cfg();
      if (c.enabled === false) return;
      const delayMs = Math.max(0, Number(c.joinDelaySeconds != null ? c.joinDelaySeconds : 0)) * 1000;
      const w = c.welcome || {};
      // Guard against a repeated greeting: the live join can re-fire on a respawn or a quick reconnect,
      // and we don't want to spam the same player. Once per WELCOME_MIN_GAP per SteamID.
      const lastW = Number(ledger.get('wmsg:' + steamId, 0)) || 0;
      if (w.enabled && (w.message || hasVariant(w.messageI18n)) && (Date.now() - lastW) >= WELCOME_MIN_GAP_MS) {
        ledger.set({ ['wmsg:' + steamId]: Date.now() }, { lazy: true });
        host.schedule.after(delayMs, () => {
          const ch = replyChannelFor(w);
          // The live tokens ({ping}, {sector} …) are read now, when the line is sent, not at join.
          // …and in the language this player reads, asked at send time as well: a `/lang` typed in the
          // seconds before still counts.
          const lang = langOf(steamId);
          substLive(textFor(w.message, w.messageI18n, lang), name, steamId, { channel: ch, joined: true }, undefined, lang).then((text) => {
            for (const line of splitLines(text)) dmLine(steamId, line, { channel: ch }).catch(() => {});
          }).catch(() => {});
        });
      }
      (Array.isArray(c.packs) ? c.packs : []).forEach((pack, i) => {
        // A vote kit is only ever claimed by its command.
        if (pack.enabled === false || pack.trigger !== 'welcome' || pack.requireVote === true) return;
        const id = packId(pack, i);
        // Same in-flight guard as the command path: a fast reconnect / respawn re-fires join, and without
        // this a welcome pack could be delivered twice before the first claim is recorded.
        //
        // ⚠ **THE LOCK IS TAKEN BEFORE THE FIRST `await`, NOT AFTER IT.** A game window makes this
        // path asynchronous, and a guard that reads a set on one side of a yield and writes it on
        // the other is not a guard at all — it is the read-modify-write across a yield that let a
        // login lockout compare a hundred passwords in one burst. Taking it first and releasing it
        // on every exit keeps the promise the synchronous version made.
        const lockKey = 'p:' + ((pack.group && String(pack.group).trim()) ? 'grp:' + String(pack.group).trim() : id) + ':' + steamId;
        if (inFlight.has(lockKey)) return;
        inFlight.add(lockKey);
        (async () => {
          const clock = gameWindowOf(pack).on ? await gameClock() : null;
          if (blockReason(pack, id, steamId, false, clock)) { inFlight.delete(lockKey); return; }
          host.schedule.after(delayMs, () => { deliver(steamId, name, pack, i).catch(() => {}).then(() => inFlight.delete(lockKey)); });
        })().catch(() => { inFlight.delete(lockKey); });
      });
    }
    // Prefer the bridge's LIVE join — it fires the instant the player is spawned in (no log-tail lag), so
    // the welcome lands immediately like a native server greeting. Fall back to the log-based event on an
    // older manager that doesn't expose it. (Both are auto-cleaned on unload.)
    if (typeof host.players.onJoin === 'function') host.players.onJoin(onPlayerJoin);
    else host.events.on('player:join', onPlayerJoin);

    return {
      claimPack, reload,
    };
  },
};
