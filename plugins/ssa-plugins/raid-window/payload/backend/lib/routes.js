'use strict';
// A read answers GET, so opening a tab writes no admin-activity row; its body rides as JSON in ?b=.
function viaQuery(fn) {
  return (req, res) => {
    let b = {};
    try { b = JSON.parse(String((req.query && req.query.b) || '{}')) || {}; } catch (_) { b = {}; }
    req.body = b;
    return fn(req, res);
  };
}

// Raid Window: the admin tab's endpoints. `shared` is the entry's live state (the feed, the last
// pass, the protection mode), read and set through it so there is one copy of each.

module.exports = {
  make(host, deps, shared) {
    const {
      now0, cfg, rawConfig, writeConfig, normalizeConfig, overlayConfig, invalidDetails, DEFAULTS, HISTORY_KEEP,
      idList, notes, raids, MODULE_NAME, saveState, dbReadable, baseName, liveWindow, offlineReading,
      savedDuration, pushDue, readMode, remember, persistRaids, persistHistory,
    } = deps;

    // ── admin-panel endpoints ───────────────────────────────────────────────────────────────────
    //
    // Every one of these answers with the game stopped and the bridge absent. The configuration is
    // the whole of what an owner edits and none of it needs a running server; the live half is an
    // extra column, never a gate.
    host.routes.get('/config', (req, res) => res.json(cfg()));
    host.routes.post('/config', (req, res) => {
      try {
        const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) ? req.body : {};
        const wrong = invalidDetails(body);
        if (wrong.length) {
          // `invalid` is what the tab words in the reader's language; `reason` is the English fallback.
          return res.json({ ok: false, invalid: wrong.map((d) => { const o = Object.assign({}, d); delete o.text; return o; }),
            reason: `nothing was saved: ${wrong.map((d) => d.text).join('; ')}` });
        }
        // A key this build does not know is NAMED rather than dropped in silence.
        const ignored = Object.keys(body).filter((k) => !Object.prototype.hasOwnProperty.call(DEFAULTS, k));
        const known = {};
        for (const k of Object.keys(body)) if (ignored.indexOf(k) < 0) known[k] = body[k];
        const next = normalizeConfig(overlayConfig(rawConfig(), known));
        const where = writeConfig(next);
        shared.lastRun = 0;
        res.json({ ok: true, config: cfg(), savedTo: where, ignored });
      } catch (e) { res.status(500).json({ error: e.message }); }
    });

    /**
     * What the feed holds for the last day, counted from the feed itself. `full` says the feed is at
     * its cap AND its oldest line is inside the day, so the true count may be higher: the tab then
     * says "n+" rather than a number it cannot stand behind.
     */
    function lastDay(now) {
      const since = now - 86400000;
      const out = { pushes: 0, refusals: 0, opened: 0, ended: 0, full: false };
      for (const e of shared.history) {
        if (!e || !(e.at >= since)) continue;
        if (e.state === 'moved') out.pushes++;
        else if (e.state === 'refused' || e.state === 'no_duration' || e.state === 'blocked') out.refusals++;
        else if (e.state === 'opened') out.opened++;
        else if (e.state === 'closed') out.ended++;
      }
      const oldest = shared.history.length ? shared.history[shared.history.length - 1] : null;
      out.full = shared.history.length >= HISTORY_KEEP && !!oldest && oldest.at >= since;
      return out;
    }

    host.routes.get('/status', (req, res) => {
      const c = cfg();
      const now = now0();
      const save = saveState();
      const open = [], recent = [];
      const kind = shared.modeInfo ? shared.modeInfo.kind : null;
      const pushable = kind === 'offline' || kind === 'flagSpecific';
      for (const key of Object.keys(raids)) {
        const r = raids[key];
        const exempt = c.exemptBaseIds.indexOf(r.base) >= 0;
        const flagsOf = (r.flags && typeof r.flags === 'object') ? r.flags : {};
        const row = {
          base: r.base, name: baseName(r.base),
          hits: r.hits, destroyed: r.destroyed, damage: r.damage, elements: r.elements,
          openedAt: r.openedAt, lastHitAt: r.lastHitAt, closedAt: r.closedAt || null,
          pushes: r.pushes || 0,
          capped: r.capped === true,
          // A base the owner exempted AFTER its raid opened is still listed until it goes quiet, and
          // it must not read "Pushing": the pass skips it.
          exempt,
          closedByAdmin: r.closedByAdmin === true,
          flags: Object.keys(flagsOf).map((f) => ({
            flag: Number(f),
            pushes: flagsOf[f].pushes || 0,
            lastPushAt: flagsOf[f].lastPushAt || null,
            lastVerdict: flagsOf[f].lastVerdict || null,
            before: flagsOf[f].before || null,
            exempt: c.exemptFlagIds.indexOf(Number(f)) >= 0,
          })),
          knownFlags: Array.isArray(r.knownFlags) ? r.knownFlags : null,
          // Present only when it is knowable. `null` is "this raid has no evidenced hit yet", which
          // is a different fact from "the countdown is at zero".
          endsInSeconds: r.closedAt ? null : (r.lastHitAt > 0 ? Math.max(0, Math.round((r.lastHitAt + c.holdSeconds * 1000 - now) / 1000)) : null),
          endsAt: r.closedAt ? null : (r.lastHitAt > 0 ? r.lastHitAt + c.holdSeconds * 1000 : null),
        };
        if (r.closedAt) {
          // An admin's stop can be taken back while the raid is still live: the pass would otherwise
          // only open it again after a whole quiet hold.
          row.resumable = r.closedByAdmin === true && r.lastHitAt > 0 && now - r.lastHitAt < c.holdSeconds * 1000 && now >= r.lastHitAt;
        } else {
          // What is due next on this base, by the very rule the pass pushes by (`pushDue`). Nothing is
          // due while the mode is not one that can be pushed, the raid is at its limit, or it is exempt.
          row.due = [];
          const blockedBy = !c.enabled ? 'off' : (exempt ? 'exempt' : (row.capped ? 'capped' : (kind && !pushable ? 'mode' : null)));
          row.dueBlocked = blockedBy;
          if (!blockedBy && Array.isArray(r.knownFlags)) {
            for (const fid of r.knownFlags) {
              if (c.exemptFlagIds.indexOf(fid) >= 0) { row.due.push({ flag: fid, at: null, exempt: true }); continue; }
              const d = pushDue(r, fid, c, kind, now);
              row.due.push({ flag: fid, at: d.at, ending: d.ending === true });
            }
          }
        }
        (r.closedAt ? recent : open).push(row);
      }
      open.sort((a, b) => b.lastHitAt - a.lastHitAt);
      recent.sort((a, b) => b.closedAt - a.closedAt);
      res.json({
        // The server's own clock, so the tab measures "ago" and "in" from the instant these numbers
        // were taken rather than from a browser clock that may be minutes off.
        now,
        enabled: c.enabled,
        // When the plugin last looked and when it looks next. `null` before the first look and while
        // the plugin is off.
        lastPassAt: shared.lastPassAt || null,
        nextPassAt: c.enabled ? (shared.lastRun ? shared.lastRun + c.pollSeconds * 1000 : now) : null,
        pollSeconds: c.pollSeconds,
        day: lastDay(now),
        historyTotal: shared.history.length,
        open, recent: recent.slice(0, 20), history: shared.history.slice(0, 60),
        snapshot: shared.snapshotTaken,
        // Why nothing may be happening. An owner looking at an idle plugin has to be able to tell
        // "nothing is being raided" from "the evidence cannot reach me" from "there is nobody on".
        notes,
        idle: shared.idle,
        // Which raid protection the server runs, as the last pass that had something to push read it.
        // `null` until then: the mode is asked only when there is a raid, not on every tab refresh.
        mode: shared.modeInfo ? { kind: shared.modeInfo.kind, code: shared.modeInfo.code || null, cause: shared.modeInfo.cause || null, managerClass: shared.modeInfo.managerClass, at: shared.modeInfo.at, text: shared.modeInfo.text } : null,
        // ONE key for one fact, and it is named the way every sibling plugin names it.
        // `serverRunning` here means "the game database is readable right now", which is the
        // meaningful signal for this plugin and is not the same as a process check: a server
        // mid-restart is up and its save is not there to read.
        serverRunning: save === 'readable',
        // Whether the game runs, as the manager's own status says it (null on a manager that cannot tell).
        isRunning: (host.server && typeof host.server.isRunning === 'function') ? !!host.server.isRunning() : null,
        // absent | unreadable | readable — so the tab can tell "no save yet" from "the save is
        // there and cannot be read right now", which is every stop, start and restart.
        save,
      });
    });

    // What the save and the running game say about one flag right now — so an owner setting a fixed
    // Duration can see the numbers rather than invent one.
    // A read, so the tab asks with GET (`?b=` carries the id); the POST stays for an older page.
    const readFlag = async (req, res) => {
      const flagId = Number((req.body || {}).id);
      if (!(Number.isFinite(flagId) && flagId > 0)) return res.status(400).json({ error: 'a positive flag id is required' });
      const cache = { flags: new Map() };
      const live = await liveWindow(flagId, cache);
      // The offline reading answers only on an offline server with a new enough bridge; null otherwise.
      const offline = await offlineReading(flagId);
      res.json({
        flag: flagId,
        savedDurationSeconds: savedDuration(flagId),
        live,
        offline,
        note: 'the saved figure is the game’s own whole-second record; the live one is decoded out of a 15-bit packed word and is accurate to a couple of minutes in a day, never to the second',
      });
    };
    host.routes.get('/flag', viaQuery(readFlag));
    // `readOnly`: the manager keeps a served read out of the admin trail (older hosts ignore it).
    host.routes.post('/flag', readFlag, { readOnly: true });

    // Stop pushing one base by hand. It writes nothing into the game: the window the last push wrote
    // simply runs out, which is what the owner asked for when the raid is over.
    host.routes.post('/close', (req, res) => {
      const base = Number((req.body || {}).base);
      const r = raids[base];
      if (!r || r.closedAt) return res.json({ ok: false, code: 'not_open', reason: 'that base has no open raid window here' });
      r.closedAt = now0();
      r.closedByAdmin = true;
      persistRaids();
      remember({ base: r.base, baseName: baseName(r.base), flag: null, state: 'closed', code: 'admin', params: {}, text: 'stopped by an admin. Nothing was written to the game' });
      persistHistory();
      res.json({ ok: true });
    });

    /**
     * Take an admin's "Stop pushing" back while the raid is still live. Writes nothing into the game;
     * the next pass pushes again on the same evidence, and the pushes made so far still count
     * towards "Most pushes for one raid".
     */
    host.routes.post('/resume', (req, res) => {
      const c = cfg();
      const now = now0();
      const base = Number((req.body || {}).base);
      const r = raids[base];
      const live = !!(r && r.closedAt && r.closedByAdmin === true && r.lastHitAt > 0
        && now - r.lastHitAt < c.holdSeconds * 1000 && now >= r.lastHitAt);
      if (!live) return res.json({ ok: false, code: 'not_resumable', reason: 'that base has no raid stopped by an admin that is still going on' });
      r.closedAt = 0;
      r.closedByAdmin = false;
      persistRaids();
      remember({ base: r.base, baseName: baseName(r.base), flag: null, state: 'resumed', code: 'admin_resumed', params: {}, text: 'pushing started again by an admin' });
      persistHistory();
      shared.lastRun = 0;
      res.json({ ok: true });
    });

    /**
     * The whole feed, newest first, for the Activity screen. A GET, so opening the tab writes no
     * admin-activity row; the POST stays for an older page.
     */
    const readActivity = (req, res) => {
      res.json({ now: now0(), total: shared.history.length, keep: HISTORY_KEEP, history: shared.history.slice(0, HISTORY_KEEP) });
    };
    host.routes.get('/activity', viaQuery(readActivity));
    host.routes.post('/activity', readActivity, { readOnly: true });

    /**
     * Names for ids an owner typed, so the never-touch lists read "Bravo (base 12)" rather than a
     * bare number. `readable: false` is "the save could not be read", which is not "no such base":
     * the names are then null and the tab says why.
     */
    const readNames = (req, res) => {
      const body = req.body || {};
      const baseIds = idList(body.bases).slice(0, 500);
      const flagIds = idList(body.flags).slice(0, 500);
      const readable = dbReadable();
      const bases = {}, flags = {};
      for (const id of baseIds) bases[id] = readable ? baseName(id) : null;
      for (const id of flagIds) {
        let row = null;
        if (readable) {
          try { row = host.db.scum.get('SELECT base_id AS baseId FROM base_element WHERE element_id = ?', id); } catch (e) { row = null; }
        }
        const b = row ? Number(row.baseId) : NaN;
        flags[id] = (Number.isFinite(b) && b > 0) ? { base: b, name: baseName(b) } : null;
      }
      res.json({ readable, bases, flags });
    };
    host.routes.get('/names', viaQuery(readNames));
    host.routes.post('/names', readNames, { readOnly: true });

    host.routes.post('/clear-history', (req, res) => { shared.history = []; persistHistory(); res.json({ ok: true }); });

    /**
     * Which bridge switches THIS configuration uses, and whether each one is on.
     *
     * Derived from what is set: the cooldown reset is only asked about by an owner who turned it on.
     * Each entry says what it is FOR in the owner's words. The tab turns the off ones on with one
     * confirmed click through the manager's own route; this route only reads, and it answers with
     * the server stopped (the manager resolves against the shipped module list then).
     */
    host.routes.get('/bridge-check', async (req, res) => {
      const c = cfg();
      // Which write this server needs depends on its protection mode. While that is not known (the
      // server is stopped, or no raid has asked yet) both are listed, because either may be the one.
      let kind = shared.modeInfo ? shared.modeInfo.kind : 'unknown';
      if (kind === 'unknown' || kind === 'none') {
        try { kind = (await readMode()).kind; } catch (e) { kind = 'unknown'; }
      }
      const want = [
        ['raid.enabled', 'Seeing raid damage'],
        ['protect.enabled', 'Pushing protection back'],
      ];
      if (kind !== 'flagSpecific') want.push(['protect.postpone', 'Pushing offline protection back']);
      if (kind !== 'offline') want.push(['protect.set', 'Pushing protection back']);
      if (c.resetCooldownFirst && kind !== 'offline') want.push(['protect.reset', 'Clearing the cooldown first']);
      let r = null;
      if (host.bridge && typeof host.bridge.needs === 'function') {
        try { r = await host.bridge.needs(); } catch (e) { r = null; }
      }
      const found = new Map();
      for (const g of ((r && Array.isArray(r.groups)) ? r.groups : [])) {
        for (const sw of (Array.isArray(g.switches) ? g.switches : [])) found.set(`${g.module}.${sw.key}`, { g, sw });
      }
      // The cooldown reset is deliberately NOT in the manifest's declaration: the module can be declared
      // once, and declaring the reset beside the push would have the plugin card offer a paid skip to
      // every owner. So it is read off the running bridge when there is one, and never offered to the
      // button: the owner turns it on by name on the module's own card.
      let live = null;
      if (c.resetCooldownFirst && host.bridge && typeof host.bridge.modules === 'function') {
        try { live = await host.bridge.modules(); } catch (e) { live = null; }
      }
      const liveSwitch = (module, key) => {
        const m = Array.isArray(live) ? live.find((x) => x && String(x.id) === module) : null;
        if (!m) return null;
        const v = m.config ? m.config[key] : undefined;
        return (v === true || v === 'true') ? 'on' : 'off';
      };
      const RESET_LABEL = 'Reset a flag\'s change cooldown';
      const items = want.map(([k, forWhat]) => {
        const [module, key] = k.split('.');
        const hit = found.get(k);
        if (!hit && k === 'protect.reset') {
          return { module, key, forWhat, label: RESET_LABEL, moduleName: MODULE_NAME.protect, state: liveSwitch(module, key) || 'unknown', ownerMay: false, byHand: true, noUndo: true };
        }
        if (!hit) return { module, key, forWhat, label: key, moduleName: MODULE_NAME[module] || module, state: 'unknown', ownerMay: false };
        const sw = hit.sw;
        return {
          module, key, forWhat,
          label: sw.label || key,
          moduleName: hit.g.moduleName || MODULE_NAME[module] || module,
          state: sw.state || 'unknown',
          // An older manager has no owner's click; its plain apply still turns on a `needs` switch.
          ownerMay: (typeof sw.ownerMay === 'boolean') ? sw.ownerMay : (hit.g.kind === 'needs' && sw.state === 'off' && !sw.block),
          noUndo: sw.tierFamily === 'danger',
        };
      });
      res.json({ known: !!(r && r.declared), online: r ? r.online !== false : null, mode: kind, items });
    });
  },
};
