'use strict';

// Better Squads: the admin tab's endpoints.
// State the entry owns is read and set through `shared`, so there is one copy of it:
// rateCount, rateWindow, recent, rosterLast, rosterTimer, rosters, stats.

module.exports = {
  make(host, deps, shared) {
    const {
      cfg, cleanI18n, cmdPrefix, DEFAULTS, deliveredOf, displayName, EVENT_KEYS, inQuietHours, langOf, linesFor,
      liveNote, LOG_MAX, note, onlineIndex, persist, prefOf, prefs, safeChannel, shippedText, sqName, squadFor,
      squadOf, SUB_KEYS,
    } = deps;

    // ── admin API ────────────────────────────────────────────────────────────
    host.routes.get('/config', (req, res) => res.json(cfg()));
    // The shipped line of every text in every player language, keyed like `slot()`, for the
    // language editor: each tab shows what its readers get while nobody has written one, and
    // "Reset to default" brings it back.
    host.routes.get('/text-defaults', (req, res) => {
      const english = {};
      for (const k of Object.keys(DEFAULTS.events)) english[`events.${k}`] = DEFAULTS.events[k].message;
      for (const k of Object.keys(DEFAULTS.commands.texts)) {
        if (!/I18n$/.test(k) && typeof DEFAULTS.commands.texts[k] === 'string') english[`texts.${k}`] = DEFAULTS.commands.texts[k];
      }
      const byLang = {};
      try {
        for (const l of (host.i18n && typeof host.i18n.languages === 'function' ? host.i18n.languages() : [])) {
          if (!l || !l.code) continue;
          byLang[l.code] = {};
          for (const k of Object.keys(english)) { const t = shippedText(k, l.code); if (t) byLang[l.code][k] = t; }
        }
      } catch { /* the editor works without them */ }
      res.json({ english, byLang });
    });
    /**
     * A caller's body laid over what is already stored, at every depth.
     *
     * By key presence, never truthiness: a body naming one key leaves every other setting as stored,
     * and `"mutedSteamIds": []` is an owner who cleared the list. An array replaces rather than merges.
     * A language map (`messageI18n`, `helpI18n`) is replaced whole: the editor sends one whole, and a
     * language cleared there stays cleared.
     */
    function overlay(stored, body) {
      const out = Object.assign({}, (stored && typeof stored === 'object') ? stored : {});
      if (!body || typeof body !== 'object') return out;
      for (const k of Object.keys(body)) {
        const v = body[k]; const cur = out[k];
        if (v && typeof v === 'object' && !Array.isArray(v) && !/I18n$/.test(k)
            && cur && typeof cur === 'object' && !Array.isArray(cur)) out[k] = overlay(cur, v);
        else out[k] = v;
      }
      return out;
    }

    /**
     * ⚠ **A KEY NEITHER THE BODY NOR THE FILE CARRIES IS THE DEFAULT, NEVER 0 OR OFF.** The overlay
     * below lays a body over what is stored, which is right, and then every field was rebuilt with
     * `!!x` and `Number(x) || 0`. So a stored file that came back `{}` (missing, half-written,
     * an older version's) plus a body naming one key switched the plugin, its commands and every
     * subcommand OFF, and set the cooldown to 0 and the per-minute ceiling to 0, which means
     * UNLIMITED. The panel's own one-key saves (a mute, the master switch) are such bodies.
     * A cleared number box (`''`) reads as the default too: an owner who empties the ceiling has not
     * asked for no ceiling, and 0 is the explicit way to say that.
     */
    const flag = (v, d) => (v == null ? !!d : !!v);
    const num = (v, d, lo, hi) => {
      const n = (v == null || v === '' || !Number.isFinite(Number(v))) ? d : Number(v);
      return Math.max(lo, Math.min(hi, Math.round(n)));
    };
    host.routes.post('/config', (req, res) => {
      const before = (cfg().mutedSteamIds || []).map(String);
      const b = overlay(host.config.get() || {}, req.body || {});
      const events = {};
      for (const k of EVENT_KEYS) {
        const src = (b.events || {})[k] || {};
        events[k] = {
          // By key presence: an event this body does not mention (one added by a newer version)
          // keeps its default rather than being switched off by a save that never saw it.
          enabled: src.enabled == null ? DEFAULTS.events[k].enabled : !!src.enabled,
          message: String(src.message == null ? DEFAULTS.events[k].message : src.message),
          // Sent whole and stored whole: a language cleared in the panel stays cleared.
          messageI18n: cleanI18n(src.messageI18n),
        };
      }
      const subs = {};
      for (const k of SUB_KEYS) {
        const src = ((b.commands || {}).subs || {})[k] || {};
        subs[k] = {
          enabled: flag(src.enabled, DEFAULTS.commands.subs[k].enabled),
          name: String(src.name || k).toLowerCase().replace(/[^\w-]/g, '').slice(0, 16) || k,
        };
      }
      const texts = {};
      for (const k of Object.keys(DEFAULTS.commands.texts)) {
        const v = ((b.commands || {}).texts || {})[k];
        texts[k] = /I18n$/.test(k) ? cleanI18n(v) : String(v == null ? DEFAULTS.commands.texts[k] : v);
      }
      const qh = (b.quietHours && typeof b.quietHours === 'object') ? b.quietHours : {};
      const lr = (b.liveReads && typeof b.liveReads === 'object') ? b.liveReads : {};
      // De-duplicated: a list holding one player twice drew two chips and took two clicks to undo.
      const muted = Array.isArray(b.mutedSteamIds)
        ? [...new Set(b.mutedSteamIds.map((x) => String(x).trim()).filter(Boolean))].slice(0, 500)
        : before.slice(0, 500);
      host.config.set({
        enabled: flag(b.enabled, DEFAULTS.enabled),
        channel: safeChannel(b.channel),
        includeSelf: flag(b.includeSelf, DEFAULTS.includeSelf),
        cooldownSeconds: num(b.cooldownSeconds, DEFAULTS.cooldownSeconds, 0, 600),
        maxIndividualSends: num(b.maxIndividualSends, DEFAULTS.maxIndividualSends, 0, 100),
        maxPerMinute: num(b.maxPerMinute, DEFAULTS.maxPerMinute, 0, 5000),
        rosterPollSeconds: num(b.rosterPollSeconds, DEFAULTS.rosterPollSeconds, 5, 3600),
        eventDeaths: b.eventDeaths === true,
        liveReads: {
          players: flag(lr.players, DEFAULTS.liveReads.players),
          squads: flag(lr.squads, DEFAULTS.liveReads.squads),
        },
        quietHours: {
          enabled: flag(qh.enabled, DEFAULTS.quietHours.enabled),
          from: num(qh.from, DEFAULTS.quietHours.from, 0, 23),
          to: num(qh.to, DEFAULTS.quietHours.to, 0, 23),
        },
        mutedSteamIds: muted,
        events,
        commands: {
          enabled: flag(b.commands && b.commands.enabled, DEFAULTS.commands.enabled),
          root: String((b.commands && b.commands.root) || 'squad').toLowerCase().replace(/[^\w-]/g, '').slice(0, 16) || 'squad',
          subs, texts,
        },
      });
      // Who an admin muted or let back in is an action on a person, so it is a row of its own.
      const now = new Set(muted);
      const was = new Set(before);
      for (const sid of muted) if (!was.has(sid)) note('mute', displayName(sid, '') || sid, '', 0, { group: 'admin', sid, result: 'done' });
      for (const sid of before) if (!now.has(sid)) note('unmute', displayName(sid, '') || sid, '', 0, { group: 'admin', sid, result: 'done' });
      res.json({ ok: true });
    });

    host.routes.get('/status', (req, res) => {
      const online = onlineIndex();
      // How many squads currently have 2+ members online — i.e. how many would actually receive
      // anything. A server full of solo players will legitimately see nothing.
      const seen = new Set();
      let activeSquads = 0;
      for (const sid of online.keys()) {
        const sq = squadOf(sid);
        if (!sq || seen.has(sq.id)) continue;
        seen.add(sq.id);
        if (sq.members.filter((m) => online.has(m.steamId)).length > 1) activeSquads++;
      }
      const c = cfg();
      const now = Date.now();
      const inWindow = now - shared.rateWindow <= 60000;
      res.json({
        stats: shared.stats, recent: shared.recent.slice(0, LOG_MAX), online: online.size, activeSquads,
        // What is running right now, for the Activity screen: the plugin's own switches as they
        // stand, the ceiling's use this minute, whether quiet hours hold, and the roster sweep.
        now: {
          enabled: !!c.enabled,
          alertsOn: EVENT_KEYS.filter((k) => c.events[k] && c.events[k].enabled).length,
          alertsTotal: EVENT_KEYS.length,
          commandsOn: !!(c.enabled && c.commands.enabled),
          quiet: inQuietHours(c),
          quietHours: c.quietHours,
          rate: { used: inWindow ? shared.rateCount : 0, limit: Number(c.maxPerMinute) || 0,
            resetsIn: inWindow ? Math.max(0, Math.round((60000 - (now - shared.rateWindow)) / 1000)) : 0 },
          // `via`: the manager's squad events, or this plugin's own poll on an older manager. The events
          // cover every squad; the count is the squads someone online can hear a line in.
          roster: shared.rosterVia === 'events'
            ? { running: !!shared.rosterTimer, via: 'events', last: shared.rosterLast || null, every: Math.round((shared.rosterEveryMs || 30000) / 1000), watched: seen.size }
            : { running: !!shared.rosterTimer, via: 'poll', last: shared.rosterLast || null, every: Math.max(5, Number(c.rosterPollSeconds) || 60),
              watched: shared.rosters.size },
          liveReads: c.liveReads,
          muted: (c.mutedSteamIds || []).length,
          silenced: Object.keys(prefs).filter((k) => prefs[k] && (prefs[k].off || Object.keys(prefs[k].muted || {}).length)).length,
        },
        geography: !!(host.map && typeof host.map.sector === 'function'),
        // Every number above is a photograph of a running world, so with the server stopped they are
        // all a truthful 0 — and a screenful of zeroes with no caption reads as "this plugin is not
        // working", which is the one thing it does not mean. The panel says so instead of leaving the
        // owner to guess. An older manager has no `isRunning`, so this is a feature-detect, not a call.
        serverRunning: (host.server && typeof host.server.isRunning === 'function') ? !!host.server.isRunning() : null,
        // Which of the two live reads could not run, and why in the module's own words. `null` for a
        // read means it answered last time it was asked. An owner has to be able to tell "live" from
        // "quietly back on the last save"; without this they cannot.
        live: { players: liveNote.players, squads: liveNote.squads },
        // The in-game command prefix, so the panel's "Players type" preview shows what they really type.
        prefix: cmdPrefix(),
      });
    });

    host.routes.get('/players', (req, res) => {
      const online = onlineIndex();
      const out = [];
      const seen = new Set();
      online.forEach((name, steamId) => {
        seen.add(String(steamId));
        const sq = squadOf(steamId);
        const p = prefs[steamId] || {};
        out.push({ steamId, name, squad: sq ? sq.name : null, off: !!p.off, muted: Object.keys(p.muted || {}), online: true });
      });
      // …and anyone OFFLINE who has silenced something.
      //
      // A preference is set in game and then persists. Listing only who is online meant a player who
      // muted their alerts and logged off vanished from the panel while their setting kept working —
      // so "reset it if someone asks" was impossible for exactly the person most likely to ask,
      // since they are asking on Discord rather than standing in game. The `/prefs` route was
      // written for this and the panel never called it; folding it in here means one list instead of
      // two, and the reset button already works on any steamId.
      for (const steamId of Object.keys(prefs)) {
        if (seen.has(String(steamId))) continue;
        const p = prefs[steamId] || {};
        const muted = Object.keys(p.muted || {});
        if (!p.off && !muted.length) continue;              // nothing silenced — nothing to show
        const sq = squadOf(steamId);
        // `displayName` already knows the rule for this: whoever is online, else the game database,
        // never a raw Steam ID. An offline player is exactly the case it was written for.
        out.push({ steamId, name: displayName(steamId, '') || steamId, squad: sq ? sq.name : null, off: !!p.off, muted, online: false });
      }
      out.sort((a, b) => String(a.name).localeCompare(String(b.name)));
      res.json(out);
    });
    /**
     * Every squad the save holds, with who is in it and who is on, for the Squads screen.
     *
     * The score is the manager's own (`host.players.squad()`), which is the one an owner chose under
     * the manager's Leaderboards settings: the game's, or one counted from kills and the rest. It is
     * asked once per squad and kept for half a minute, because a large server has hundreds of them
     * and the screen polls. With the save unreadable the answer says so instead of listing nothing.
     */
    const ALL_SQUADS_SQL = host.db.scum.excludeDeleted(`
      SELECT u.user_id AS steamId, u.name AS name, sm.rank AS rank, s.name AS squadName, s.id AS squadId
      FROM user_profile u
      JOIN squad_member sm ON sm.user_profile_id = u.id
      JOIN squad s ON s.id = sm.squad_id`);
    let squadsMemo = null, squadsMemoAt = 0;
    function allSquads() {
      if (squadsMemo && Date.now() - squadsMemoAt < 30000) return squadsMemo;
      if (typeof host.db.scum.available === 'function' && !host.db.scum.available()) return null;
      const rows = host.db.scum.all(ALL_SQUADS_SQL) || [];
      const by = new Map();
      for (const r of rows) {
        const id = r.squadId;
        if (!by.has(id)) by.set(id, { id, name: r.squadName || '', members: [] });
        by.get(id).members.push({ steamId: String(r.steamId), name: r.name || '', rank: Number(r.rank) || 0 });
      }
      const list = [...by.values()];
      for (const sq of list) {
        let score = null;
        try {
          const info = sq.members.length && host.players && typeof host.players.squad === 'function' ? host.players.squad(sq.members[0].steamId) : null;
          score = info && info.score != null && Number.isFinite(Number(info.score)) ? Math.round(Number(info.score)) : null;
        } catch { score = null; }
        sq.score = score;
      }
      squadsMemo = list; squadsMemoAt = Date.now();
      return list;
    }
    host.routes.get('/squads', (req, res) => {
      const list = allSquads();
      const serverRunning = (host.server && typeof host.server.isRunning === 'function') ? !!host.server.isRunning() : null;
      if (!list) { res.json({ ok: true, readable: false, serverRunning, squads: [] }); return; }
      const online = onlineIndex();
      const adminMuted = new Set((cfg().mutedSteamIds || []).map(String));
      res.json({
        ok: true, readable: true, serverRunning,
        squads: list.map((sq) => ({
          id: sq.id, name: sq.name, score: sq.score, size: sq.members.length,
          online: sq.members.filter((m) => online.has(m.steamId)).length,
          members: sq.members.map((m) => ({
            steamId: m.steamId, name: m.name || online.get(m.steamId) || '', rank: m.rank,
            online: online.has(m.steamId), muted: adminMuted.has(m.steamId),
            off: !!prefOf(m.steamId).off, silenced: Object.keys(prefOf(m.steamId).muted || {}),
          })),
        })),
      });
    });
    /**
     * Undo what players silenced for themselves: one player, a ticked list, or everyone.
     *
     * ⚠ A body with no player used to mean EVERYONE, so a request that lost its Steam ID on the way
     * wiped every player's own choice and answered `ok`. Everyone now has to be asked for by name.
     */
    host.routes.post('/prefs/reset', (req, res) => {
      const b = req.body || {};
      const ids = (Array.isArray(b.steamIds) ? b.steamIds : (b.steamId ? [b.steamId] : [])).map(String).filter(Boolean);
      if (!ids.length && b.all !== true) { res.status(400).json({ ok: false, error: 'no_player', reason: 'no player was named' }); return; }
      const which = b.all === true ? Object.keys(prefs) : ids;
      let n = 0;
      for (const sid of which) {
        if (!prefs[sid]) continue;
        delete prefs[sid]; n++;
        note('reset', displayName(sid, '') || sid, '', 0, { group: 'admin', sid, result: 'done' });
      }
      persist();
      res.json({ ok: true, reset: n });
    });

    host.routes.post('/clear-log', (req, res) => { shared.recent = []; persist(); res.json({ ok: true }); });
    // The header counters, apart from the log: an owner who wants a fresh count keeps the history.
    host.routes.post('/stats/reset', (req, res) => {
      shared.stats = { sent: 0, suppressed: 0, commands: 0, failed: 0 };
      persist();
      res.json({ ok: true, stats: shared.stats });
    });

    // Fire a real message at one player's squad so an admin can confirm the whole chain works
    // (bridge → squad channel → the right recipients) without waiting for someone to die.
    host.routes.post('/test', async (req, raw) => {
      // Every answer this route gives is also an Activity row, whichever line gave it.
      const res = {
        status: (code) => { raw.status(code); return res; },
        json: (body) => {
          const b = body || {};
          const who = String((req.body || {}).steamId || '');
          note('test', (who && displayName(who, '')) || who, b.text || '', b.ok ? b.delivered : 0,
            { group: 'admin', sid: who || undefined, result: b.ok ? (b.delivered < b.targets ? 'partial' : 'sent') : 'failed', why: b.ok ? undefined : b.error, targets: b.targets });
          return raw.json(body);
        },
      };
      const sid = String((req.body || {}).steamId || '');
      if (!sid) { res.status(400).json({ ok: false, error: 'steamId required' }); return; }
      const c = cfg();
      // The SAME roster an alert would use — live where the game says, saved where it cannot — so the
      // test proves the path a real alert takes. `undefined` is "could not read", never "no squad":
      // with the save unreadable the old read answered `not_in_squad` about a player who has one.
      const squad = await squadFor(sid, true);
      if (squad === undefined) { res.json({ ok: false, error: 'squad_unknown' }); return; }
      if (!squad) { res.json({ ok: false, error: 'not_in_squad' }); return; }
      const online = onlineIndex();
      const inGame = squad.members.map((m) => m.steamId).filter((s) => online.has(s));
      if (!inGame.length) { res.json({ ok: false, error: 'nobody_online' }); return; }
      // An admin mute holds for the test too: the panel promises a muted player gets none of these.
      const adminMuted = new Set((c.mutedSteamIds || []).map(String));
      const targets = inGame.filter((s) => !adminMuted.has(s));
      if (!targets.length) { res.json({ ok: false, error: 'all_muted' }); return; }
      try {
        // Each recipient reads the test in their own language, the way every alert reaches them.
        const set = linesFor(c, 'texts.testLine', { squad: sqName(c, squad) }, targets.map(langOf));
        const out = await host.chat.send(host.i18n ? { text: set.text, i18n: set.i18n } : set.text,
          { channel: safeChannel(c.channel), targets });
        // What the bridge says it reached, never the number we aimed at. A reply with no count is
        // an older manager and the aim is all there is to report.
        const n = deliveredOf(out);
        if (n != null && n <= 0) { res.json({ ok: false, error: 'reached_nobody', targets: targets.length }); return; }
        res.json({ ok: true, delivered: n == null ? targets.length : n, targets: targets.length });
      } catch (e) {
        // A code the panel can word, and the bridge's own sentence beside it.
        res.json({ ok: false, error: 'send_failed', reason: (e && e.message) || null });
      }
    });
  },
};
