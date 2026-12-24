'use strict';

// Commands & Kits: the spawn queue, the activity log, and delivering a kit or a command's actions.
// State the entry owns is read and set through `shared`, so there is one copy of it:
// currentJob, recent, recentDirty, spawnBusy, spawnQueue, stats, statsDirty.

module.exports = {
  make(host, deps, shared) {
    const {
      adminAlert, advanceVariant, affordGate, cfg, charge, cmdOutcome, curWord, DEFAULT_ITEM_CMD, DEFAULT_VEH_CMD, dmLine, fill,
      invCmd, isPaid, langOf, ledger, msgText, packId, pickVariant, playerLoc, playerLocNow, poolEn, prettyCode,
      qWait, recordUse, replyChannelFor, reportUnpaid, resolvePack, RETRY_BACKOFF_MS, spawnGap, spawnTries,
      splitLines, substLive, textFor, USES_POS,
    } = deps;

    function persistStats(now) {
      if (!now) {
        if (!shared.statsDirty) { shared.statsDirty = true; host.schedule.after(30000, () => { if (shared.statsDirty) persistStats(true); }); }
        return;
      }
      shared.statsDirty = false;
      try { host.store.set('ckstats', shared.stats); } catch { /* ignore */ }
    }
    if (typeof host.onUnload === 'function') host.onUnload(() => { if (shared.statsDirty) persistStats(true); });
    // The activity log is written back at most every two seconds and on unload, not once per row: the
    // store rewrites its whole file on every `set`, and a kit for a full server was a rewrite per
    // player. What a player PAID for is the ledger, which is still written at once; this is the
    // panel's history of it, and the admin alert for an unpaid delivery goes out immediately anyway.
    function persistRecent() {
      shared.recentDirty = false;
      try { host.store.set('recent', shared.recent.slice(0, 150)); } catch { /* ignore */ }
    }
    if (typeof host.onUnload === 'function') host.onUnload(() => { if (shared.recentDirty) persistRecent(); });
    function pushRecent(rec) {
      shared.recent.unshift(rec);
      if (shared.recent.length > 150) shared.recent = shared.recent.slice(0, 150);
      if (!shared.recentDirty) { shared.recentDirty = true; host.schedule.after(2000, () => { if (shared.recentDirty) persistRecent(); }); }
      try { host.realtime.toAdmins('commands-kits:event', { rec: rec, stats: shared.stats, queue: shared.spawnQueue.length }); } catch { /* realtime optional */ }
    }
    function statusSnapshot() {
      return {
        queue: shared.spawnQueue.length, running: shared.spawnBusy, stats: shared.stats, recent: shared.recent,
        // Live queue for the panel: the item being dispatched now + what's waiting (labels only).
        current: shared.currentJob ? (shared.currentJob.view || shared.currentJob.label) : null,
        queueItems: shared.spawnQueue.slice(0, 50).map((j) => j.view || j.label),
        // Deliveries, failures and the queue are all necessarily 0 before the server has ever run, and
        // a row of zeroes with nothing said about them reads as a broken plugin rather than an idle
        // one. `running` above is the SPAWN QUEUE's own flag and answers a different question, which is
        // why this is its own key. Feature-detected: an older manager has no `isRunning`.
        serverRunning: (host.server && typeof host.server.isRunning === 'function') ? !!host.server.isRunning() : null,
        // The main switch, so the page never reads as live while it is off.
        enabled: cfg().enabled !== false,
      };
    }

    const MAX_QUEUE = 4000;   // hard ceiling so a spam/misconfig can't grow the queue (and memory) without bound
    // Enqueue one spawn command; resolves true once it actually landed (after retries), false if it
    // couldn't be delivered at all. opts (e.g. { executor }) is passed straight through to the bridge.
    //
    // `report` is the caller's own object rather than a shared one on purpose: two claims can be in
    // the queue at once, and "the game refused one of MY items" has to stay attached to the delivery
    // it belongs to. The queue writes the refused labels into it; a caller that passes nothing gets
    // exactly the old behaviour.
    function enqueueSpawn(cmd, opts, label, report, view) {
      return new Promise((resolve) => {
        if (shared.spawnQueue.length >= MAX_QUEUE) { host.logger.warn(`[spawn-queue] full (${MAX_QUEUE}) — dropping "${label}"`); return resolve(false); }
        shared.spawnQueue.push({ cmd: cmd, opts: opts, label: label, view: view || null, resolve: resolve, report: report });
        if (shared.spawnQueue.length > 1) host.logger.debug(`[spawn-queue] queued "${label}" (depth ${shared.spawnQueue.length})`);
        pumpQueue();
      });
    }
    async function pumpQueue() {
      if (shared.spawnBusy) return;
      shared.spawnBusy = true;
      try {
        while (shared.spawnQueue.length) {
          const job = shared.spawnQueue.shift();
          shared.currentJob = job;
          const tries = spawnTries();
          let ok = false;
          for (let attempt = 1; attempt <= tries && !ok; attempt++) {
            // `cmdOutcome` and not `r.ok !== false`: an UNCONFIRMED dispatch is not a landed spawn.
            // It only happens when nobody is ready in game — which for a kit means the claimant is
            // not there either — so retrying is the right response, and if every try comes back
            // unconfirmed the delivery fuse must fire rather than charge for items nobody received.
            try {
              const r = await host.server.command(job.cmd, job.opts || undefined);
              const out = cmdOutcome(r);
              // ⚠ **A SPAWN CAN BE DISPATCHED, CONFIRMED, AND HAVE SPAWNED NOTHING**, and retrying it
              // is pointless. That is what a stale code is: the command is perfect, the game answers
              // *"'BP_Gone_C' is not allowed to be spawned."*, and `cmdOutcome` is entirely right
              // that it ran. The bridge has carried the game's own verdict as `status` since 2.1 and
              // nothing here read it, so an item a game update had moved counted as delivered and
              // the player paid for it. `status` rides on `SpawnItem`/`SpawnVehicle` only, so an
              // owner's own template — or an older bridge — is judged by nothing, the same shape as
              // `confirmed !== false`.
              const refused = !!(r && r.status === 'refused');
              ok = out === 'ok' && !refused;
              if (refused) {
                // Not retried and not counted as delivered; a game update has usually moved the spawn code.
                host.logger.warn(`[spawn-queue] the GAME refused "${job.label}" — ${(Array.isArray(r.output) && r.output.filter(Boolean).join(' | ')) || '(it said nothing)'}. Check the spawn code.`);
                if (job.report && Array.isArray(job.report.gameRefused)) job.report.gameRefused.push(job.label);
                break;
              }
              if (out === 'unconfirmed') host.logger.debug(`[spawn-queue] "${job.label}" try ${attempt}/${tries}: dispatched with nobody online, so the game could not confirm it`);
            }
            catch (e) { host.logger.debug(`[spawn-queue] "${job.label}" try ${attempt}/${tries} error: ${e.message}`); }
            if (!ok && attempt < tries) await qWait(RETRY_BACKOFF_MS);
          }
          if (!ok) host.logger.warn(`[spawn-queue] gave up on "${job.label}" after ${tries} tries`);
          shared.currentJob = null;
          job.resolve(ok);
          if (shared.spawnQueue.length) await qWait(spawnGap());
        }
      } finally { shared.spawnBusy = false; shared.currentJob = null; }
    }

    // ── run a list of admin actions (teleport / give / spawn / …) ─────────────────
    // Each action: { cmd, delaySeconds }. Tokens (incl. the FROZEN {x}{y}{z} from invocation time so
    // "teleport there and back" can return the player to where they started) are substituted per action.
    async function runActions(actions, name, steamId, ctx, frozenLoc, notify) {
      let ran = 0;
      const hide = !notify;   // notify=true → let the game show its own feedback for these admin commands
      // When notifying, run the actions THROUGH the invoking player so the game's feedback reaches THEM
      // (and Location-less commands land on them) instead of a random online player the bridge would pick.
      const opts = notify ? { hide, executor: steamId } : { hide };
      for (const a of (Array.isArray(actions) ? actions : [])) {
        const raw = (a && (a.cmd || a.command)) ? String(a.cmd || a.command) : (typeof a === 'string' ? a : '');
        if (!raw.trim()) continue;
        // An action that names the player's position, when no position is known, would put the
        // player's frozen `{x} {y} {z}` on the wire as 0 0 0 — the island's origin. Skipped and said,
        // and it does not count toward the charging fuse.
        if (!frozenLoc && USES_POS.test(raw)) {
          host.logger.warn(`action "${raw}" was skipped: no position is known for ${steamId}`);
          continue;
        }
        // The same for {saved_x} {saved_y} {saved_z} before any command has remembered a position.
        if (/\{saved_[xyz]\}/i.test(raw) && !ledger.get('pos:' + steamId, null)) {
          host.logger.warn(`action "${raw}" was skipped: no remembered position for ${steamId}`);
          continue;
        }
        const cmd = await substLive(raw, name, steamId, ctx, { loc: frozenLoc, x: frozenLoc && frozenLoc.x, y: frozenLoc && frozenLoc.y, z: frozenLoc && frozenLoc.z });
        const delay = Math.max(0, Number(a && a.delaySeconds) || 0) * 1000;
        // `ran` is the FUSE for charging: the caller only takes the money when an action actually
        // happened. But `host.server.command` reports a refusal by RETURNING `{ ok: false }` rather
        // than throwing, so counting every call that did not throw meant a command whose actions the
        // bridge refused outright still counted as run — and the player paid for it. The catch here
        // was covering a failure mode that never occurs.
        if (delay > 0) {
          host.schedule.after(delay, () => {
            // A delayed action cannot count toward the fuse — the charge has already been decided by
            // the time it fires — but it must not fail silently either.
            Promise.resolve(host.server.command(cmd, opts))
              .then((r) => {
                const out = cmdOutcome(r);
                if (out === 'refused') host.logger.warn(`delayed action "${cmd}" was refused by the bridge`);
                else if (out === 'unconfirmed') host.logger.warn(`delayed action "${cmd}" was dispatched with nobody online — the game could not confirm it ran`);
              })
              .catch((e) => host.logger.debug(`action failed: ${e.message}`));
          });
        } else {
          try {
            // `ran` is the CHARGING fuse, so an unconfirmed dispatch must not increment it: the
            // static entry point returns void, and charging on the strength of "handed over" is
            // exactly what the fuse exists to prevent.
            const out = cmdOutcome(await host.server.command(cmd, opts));
            if (out === 'refused') host.logger.warn(`action "${cmd}" was refused by the bridge`);
            else if (out === 'unconfirmed') host.logger.warn(`action "${cmd}" is unconfirmed (nobody online), so it does not count toward charging`);
            else ran++;
          } catch (e) { host.logger.debug(`action failed: ${e.message}`); }
        }
      }
      return ran;
    }

    // ── deliver a pack (spawn items/vehicles + charge + record + message) ──────────
    async function deliver(steamId, name, pack, i) {
      const id = packId(pack, i);
      // The language this player reads, for every line below.
      const lang = langOf(steamId);
      // The variant first: every fuse below judges what will really be handed over. The turn order
      // advances beside `recordUse`, after a delivery that happened, never here.
      const chosen = pickVariant(pack, id, steamId);
      const given = resolvePack(pack, chosen);
      if (chosen) {
        host.logger.debug(`"${pack.name || id}" for ${name || steamId}: variant "${(chosen.variant && chosen.variant.name) || ('#' + (chosen.index + 1))}" `
          + `(${chosen.mode === 'rotate' ? `turn ${chosen.index + 1} of ${chosen.total}` : `${Math.round((chosen.share || 0) * 100)}% chance`})`);
      } else if (Array.isArray(pack.variants) && pack.variants.length) {
        // No variant can come up: the kit falls back to its own contents, and it is said out loud.
        // Every variant is switched off or has a chance of 0, so only the kit's own contents were given.
        host.logger.warn(`"${pack.name || id}" has ${pack.variants.length} variant(s) and none of them can be picked. Switch one on or raise its chance.`);
      }
      // An empty kit is refused before anything else: the fuses below need something attempted, so it
      // would otherwise spend the claim and cooldown on nothing. It judges `given` (with the variant),
      // not `pack`, so a kit whose variants carry the items is not empty.
      const packText = (a) => String((a && (a.cmd || a.command)) || (typeof a === 'string' ? a : '')).trim();
      const hasSomething = (given.items || []).some((it) => it && it.item)
        || (given.vehicles || []).some((v) => v && v.code)
        || (given.inventories || []).some((iv) => iv && iv.container && iv.fill)
        || (Array.isArray(given.actions) ? given.actions : []).some((a) => packText(a));
      if (!hasSomething) {
        host.logger.warn(`"${pack.name || id}" is empty, so ${name || steamId} got nothing and paid nothing. Add something on Kits & Packs.`);
        return { ok: false, reason: 'emptyKit' };
      }
      // From here down "the pack" IS the resolved one. Everything below spawns, charges, records and
      // announces, and every one of those has to be about what the player is really getting — while
      // the cost, the cooldown, the group and the allow lists are the kit's own and come across
      // unchanged, because `resolvePack` is a shallow copy over it rather than a new object.
      pack = given;
      // Spawn targets the player by SteamID, so the player just needs to be connected — which they are
      // (they typed the command, or just joined). We do NOT gate on live map coordinates: getMapData()
      // can lag or be empty right after connect, and blocking on it made packs "give nothing".
      // The position is asked for only when something in this kit names it: the shipped spawn templates
      // target the player by Steam ID and need none, and a kit should not wait on the game for nothing.
      // A custom spawn template naming {x} {y} {z} with no position known keeps the token unfilled, and
      // the game refuses it, rather than spawning at the island's origin.
      const cfgNow = cfg();
      const actText = (a) => String((a && (a.cmd || a.command)) || (typeof a === 'string' ? a : ''));
      const needsPos = [cfgNow.itemSpawnCmd, cfgNow.vehicleSpawnCmd, cfgNow.invSpawnCmd].some((t) => t && USES_POS.test(String(t)))
        || (Array.isArray(pack.actions) ? pack.actions : []).some((a) => USES_POS.test(actText(a)));
      const loc = needsPos ? await playerLocNow(steamId) : playerLoc(steamId);
      const lp = loc || {};
      const cost = pack.cost || {};
      const paid = isPaid(cost);
      // When `notify` is on, let the GAME show its own "item spawned" messages to the player as the kit
      // lands (hide:false). Default is silent (hide:true) — same default as the admin console — so a big
      // kit doesn't spam the player's feed. This is separate from the pack's own chat `message`.
      const hide = !pack.notify;
      // The game notifies whoever EXECUTES the command, not the Location target. So when notifying, run
      // the spawn THROUGH the recipient (executor = their SteamID) — otherwise the bridge's 'auto' picks
      // some other online player and THEY get the "item spawned" message. Silent spawns keep 'auto'.
      const notifyExec = pack.notify ? steamId : null;
      const spawnOpts = notifyExec ? { executor: notifyExec, hide } : { hide };
      // The gate asks the RUNNING GAME first (see `affordGate`). It used to read `SCUM.db` only, so
      // a player who had just been paid was told they were broke and one who had just spent it all
      // was let through — for as long as the save interval, every time.
      if (paid) {
        const short = await affordGate(steamId, cost);
        if (short) {
          // The online list came back cut, so the live balance is unknown and the saved one is unsafe.
          if (short.cut) host.logger.warn(`"${pack.name || id}" was refused for ${name || steamId}: their balance could not be checked live.`);
          return { ok: false, reason: short.cut ? 'listCut' : 'insufficient', have: short.have, balanceSource: short.source };
        }
        host.logger.debug(`${name || steamId} may claim "${pack.name || id}" (${cost.amount} ${cost.currency} from their ${poolEn(cost.currency)})`);
      }
      const c = cfg();
      // Spawn FIRST. Fuse: if nothing lands, don't charge and don't spend the claim.
      let spawned = 0, total = 0, failed = 0;
      const failedItems = [];   // human-readable names of what didn't land, for the activity log
      // Which of this delivery's spawns the GAME itself refused (a stale code), as opposed to ones
      // the bridge could not deliver. The player's advice differs: "try again" is right for the
      // second and is a lie about the first, which will never work until an admin changes the code.
      const spawnReport = { gameRefused: [] };
      // Clamp any spawn count to a sane ceiling so a config typo (or a shop arg) can't ask the game for
      // millions of items and take the server down.
      const clampCount = (n) => Math.max(1, Math.min(1000, Math.floor(Number(n) || 1)));
      // All spawns go through the throttled+retried queue so a burst never faults items away.
      // ── TWO LABELS PER SPAWN, AND THEY ARE FOR DIFFERENT READERS ────────────────────────────────
      //
      // `label` keeps the CODE: it goes into the manager's log and the admin alert, where whoever
      // reconciles a delivery needs the exact spawn code. `view` is what the panel draws — the
      // game's own name through the resolver, the count, and for a container the item it is filled
      // with as a separate field, so no English "of" is glued in here and the panel words it in the
      // reader's language. The failed-item chip keeps `code` for its preview link.
      for (const it of (pack.items || [])) {
        if (!it.item) continue; total++;
        const n = clampCount(it.count);
        const label = `${it.item}${n > 1 ? ` ×${n}` : ''}`;
        const view = { code: it.item, name: prettyCode(it.item), count: n, player: name || '' };
        const cmd = fill(c.itemSpawnCmd || DEFAULT_ITEM_CMD, { item: it.item, count: n, x: lp.x, y: lp.y, z: lp.z, steamid: steamId });
        (await enqueueSpawn(cmd, spawnOpts, `${label} → ${name}`, spawnReport, view)) ? spawned++ : (failed++, failedItems.push({ code: it.item, label: `${view.name}${n > 1 ? ` ×${n}` : ''}`, name: view.name, count: n, codeLabel: label }));
      }
      for (const v of (pack.vehicles || [])) {
        if (!v.code) continue; total++;
        const n = clampCount(v.count);
        const label = `${v.code}${n > 1 ? ` ×${n}` : ''}`;
        const view = { code: v.code, name: prettyCode(v.code), count: n, player: name || '' };
        const cmd = fill(c.vehicleSpawnCmd || DEFAULT_VEH_CMD, { code: v.code, count: n, x: lp.x, y: lp.y, z: lp.z, steamid: steamId });
        (await enqueueSpawn(cmd, spawnOpts, `${label} → ${name}`, spawnReport, view)) ? spawned++ : (failed++, failedItems.push({ code: v.code, label: `${view.name}${n > 1 ? ` ×${n}` : ''}`, name: view.name, count: n, codeLabel: label }));
      }
      // filled containers (backpack/vest/crate full of an item) — #SpawnInventoryFullOf has no Location,
      // so it's run THROUGH the target player (executor) and appears on them.
      for (const inv of (pack.inventories || [])) {
        if (!inv.container || !inv.fill) continue; total++;
        // The game's count of sets: 0 (and a row with none) fills the container to the top.
        const sets = Math.max(0, Math.min(1000, Math.floor(Number(inv.sets) || 0)));
        const label = `${inv.container} + ${inv.fill}`;
        const view = { code: inv.container, name: prettyCode(inv.container), fill: inv.fill, fillName: prettyCode(inv.fill), player: name || '' };
        const cmd = fill(invCmd(c.invSpawnCmd), { container: inv.container, sets: sets, fill: inv.fill, x: lp.x, y: lp.y, z: lp.z, steamid: steamId });
        (await enqueueSpawn(cmd, { executor: steamId, hide }, `${label} → ${name}`, spawnReport, view)) ? spawned++ : (failed++, failedItems.push({ code: inv.container, label: `${view.name} + ${view.fillName}`, name: view.name, fill: inv.fill, fillName: view.fillName, codeLabel: label }));
      }
      // `variant` is on the row because it is the only way an owner can check that the chances are
      // doing what they set: a weighted roll is invisible from anywhere else, and "it always gives
      // me the same one" is a report nobody can answer without a list of what really went out.
      const rec = { at: Date.now(), player: name || null, steamId: steamId, reward: pack.name || id, kind: 'kit', spawned: spawned, total: total, failed: failed, failedItems: failedItems,
        variant: chosen ? ((chosen.variant && chosen.variant.name) || `#${chosen.index + 1}`) : null };
      if (pack.requireVote === true) rec.vote = true;
      shared.stats.deliveries++; shared.stats.ok += spawned; shared.stats.failed += failed; persistStats();
      if (total > 0 && spawned === 0) {
        pushRecent(rec);
        // "Try again" is the right advice for a bridge that was busy and the wrong advice for a code
        // the game will refuse every time until somebody edits it. Nothing was taken either way — the
        // charge is below this fuse — so both sentences are honest about the money and only one is
        // honest about what to do next.
        if (spawnReport.gameRefused.length) {
          host.logger.warn(`"${pack.name || id}" delivered nothing to ${name || steamId}: the game refused ${spawnReport.gameRefused.join(', ')}. Nothing was charged; check those spawn codes.`);
          adminAlert('spawn-refused', `Commands & Kits: the game refused every spawn in "${pack.name || id}" (${spawnReport.gameRefused.join(', ')}). Nobody was charged; check the spawn codes.`);
          return { ok: false, reason: 'spawnRefused' };
        }
        return { ok: false, reason: 'spawnFailed' };
      }
      // run any extra actions the pack defines (e.g. a buff, a teleport)
      //
      // `ran` is how many the bridge actually ACCEPTED. The command path has always used it as its
      // charging fuse; the pack path threw it away. A pack made only of actions has `total === 0`,
      // so the spawn fuse above cannot fire either — every action could be refused and the player
      // was still charged, and the claim still spent, for nothing whatsoever happening.
      const ran = await runActions(pack.actions, name, steamId, null, loc, pack.notify);
      const hadActions = (Array.isArray(pack.actions) ? pack.actions : [])
        .some((a) => String((a && (a.cmd || a.command)) || (typeof a === 'string' ? a : '')).trim());
      if (total === 0 && hadActions && !ran) {
        host.logger.warn(`"${pack.name || id}": the bridge refused every action. ${name || steamId} was not charged; the claim is unspent.`);
        pushRecent(Object.assign(rec, { failed: 1, actionsRefused: true }));
        return { ok: false, reason: 'spawnFailed' };
      }
      // The charge can fail AFTER the kit has landed, so the record is written once the answer is
      // known. It used to be pushed (and persisted) before charging, which meant an unpaid delivery
      // could only ever be marked in memory — the flag was gone on the next restart, and the log an
      // owner reads afterwards showed it as an ordinary paid one.
      const took = paid ? await charge(steamId, cost) : { ok: true, why: null };
      if (!took.ok) {
        reportUnpaid(steamId, name, cost, pack.name || id, took.why);
        rec.unpaid = true;
        rec.unpaidWhy = took.why;
        rec.price = `${Math.abs(Number(cost.amount) || 0)} ${cost.currency}`;
        // The same price as structure, so the panel can name the currency in the reader's language
        // rather than printing the config key.
        rec.priceAmount = Math.abs(Number(cost.amount) || 0);
        rec.priceCurrency = cost.currency || null;
      }
      // A PARTIAL delivery is charged in full — the kit has one price, its items are not priced
      // individually, so there is nothing to pro-rate and changing that is the owner's decision, not
      // this code's. What is not acceptable is saying nothing: the player pays for five things and
      // gets one, and the only trace was a count buried in the activity log.
      //
      // So the player is told what did not arrive, and the row is marked so an owner can find it and
      // put it right — the same shape as `unpaid` above.
      if (failed > 0) {
        rec.partial = true;
        const missing = failedItems.map((f) => (f && (f.codeLabel || f.label)) || (f && f.code) || '?').join(', ');
        host.logger.warn(`"${pack.name || id}" reached ${name || steamId} with ${failed} of ${total} item(s) MISSING (${missing}) — they were charged the full price.`);
        try {
          // The PLAYER's copy names the things the way the game names them; the log line above keeps
          // the codes, because an admin reconciling this needs the code and a player cannot use one.
          const missingForPlayer = failedItems.map((f) => prettyCode((f && f.code) || '') || (f && f.label) || '?').join(', ');
          // Which of the three the charge really was decides the sentence. `partial` claims "you were
          // charged in full", which was said even when the charge had been refused outright and even
          // when nobody could say — see the two siblings beside it in DEFAULT_MSG.
          const partKey = !paid || took.ok ? 'partial' : (took.why === 'unconfirmed' ? 'partialUnknown' : 'partialUnpaid');
          await dmLine(steamId, await substLive(fill(msgText(partKey, lang), { pack: pack.name || id, missing: missingForPlayer }), name, steamId, null, undefined, lang),
            { channel: replyChannelFor(pack) });
        } catch (e) { /* the in-game line is best effort; the log and the panel still have it */ }
      }
      pushRecent(rec);
      recordUse(id, steamId, name, pack.group);
      // The same moment and the same condition as the cooldown, for the same reason — see the note
      // where the variant was chosen. Everything above this line can still refuse; nothing below it
      // can.
      advanceVariant(pack, id, steamId);
      const packMsg = textFor(pack.message, pack.messageI18n, lang);
      if (packMsg) {
        const ch = replyChannelFor(pack);
        // ── THE PLAYER LEARNS THE PRICE, AND IT USED TO BE UNSAYABLE ───────────────────────────
        //
        // A paid kit took the money and said "Enjoy your starter pack": the only line that ever
        // named a price was the refusal for somebody who could not afford it, so the player who
        // COULD had no way to find out what they had just spent — and an owner could not tell them
        // either, because `{cost}` and `{currency}` were filled for the refusals and for nothing
        // else. `fill` first with the pack's own facts, `subst` after for everything else: `fill`
        // leaves a token it does not know exactly as it found it, which is what lets the two run in
        // series over one template.
        const paidVars = { pack: pack.name || id, cost: cost.amount, currency: curWord(cost.currency, lang) };
        for (const line of splitLines(await substLive(fill(packMsg, paidVars), name, steamId, null, undefined, lang))) dmLine(steamId, line, { channel: ch }).catch(() => {});
      }
      host.logger.info(`delivered "${pack.name || id}" to ${name} (${spawned}/${total} spawned${failed ? `, ${failed} failed` : ''})${paid ? `, ${took.ok ? 'charged' : 'NOT charged'} ${Math.abs(Number(cost.amount) || 0)} ${cost.currency} from their ${poolEn(cost.currency)}` : ''}`);
      return { ok: true, spawned, total, failed, rec };
    }
    /** A row already in the log was marked afterwards: save the log now. */
    function touchRecent() { persistRecent(); }

    return {
      deliver, persistStats, runActions, statusSnapshot, touchRecent,
    };
  },
};
