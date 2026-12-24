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

// Commands & Kits: the admin tab's endpoints.
// State the entry owns is read and set through `shared`, so there is one copy of it:
// recent, stats.

module.exports = {
  make(host, deps, shared) {
    const {
      atOf, cfg, chatPrefix, claimDefault, clampN, DEFAULT_CHANNEL, DEFAULT_INV_CMD, DEFAULT_ITEM_CMD, DEFAULT_MSG,
      DEFAULT_VEH_CMD, gameClock, gameHHMM, K, ledger, MSG_GROUPS, nameOf, nmOf, NO_GAME_CLOCK, nonBlank,
      normalizeGameTime, normalizeVariants, normalizeWindows, packId, persistStats, playerName, reload, sidOf,
      statusSnapshot, tablesFor, TARGET_OK, VAR_CURSOR, VARIANT_MODES, variantMode, votes, voteTemplates,
    } = deps;

    host.routes.get('/config', (req, res) => res.json(cfg()));
    /**
     * The server's clock, and how this manager reads the windows that are set.
     *
     * The panel's window editor draws from this and composes no time text of its own, which is what
     * keeps the sentence identical here and on the Vehicle Rental tab. It answers with the server
     * stopped, with no bridge and with no Discord — a wall-clock window is not live data, and a
     * setting an owner cannot see the effect of before their first start is a setting they cannot
     * configure.
     */
    host.routes.get('/clock', (req, res) => {
      const t = host.time;
      if (!t || typeof t.now !== 'function') {
        // A CODE, which the panel words in the reader's language; `why` stays for anything older.
        return res.json({ supported: false, code: 'managerTooOld', why: 'This manager is too old for time windows. Entries with one stay closed until you update.' });
      }
      res.json({ supported: true, now: t.now(), zone: t.zone() });
    });
    /**
     * …and the OTHER clock, for the editor beside it.
     *
     * It answers with a bridge that is not there, which is the whole point: the ordinary state of a
     * server that has not switched the live module's time group on is exactly the state an owner has
     * to be able to see and act on, and a route that 500s or hangs there teaches them nothing.
     *
     * `applied` is the field the screen turns into a sentence, and it is NOT `open`. A game window
     * that cannot be evaluated is not closed — it is not in force, and the kit is being handed out
     * exactly as it was before the window was set. Those two must never render as the same line.
     */
    host.routes.get('/game-clock', async (req, res) => {
      const clock = await gameClock().catch(() => null);
      if (!clock || clock.unknown) {
        // `code` is what the panel turns into a sentence, with the route to the switches built out of
        // the panel's own words. `why` is the English kept for anything that reads it.
        return res.json({ supported: true, known: false, code: 'noGameClock', why: (clock && clock.why) || NO_GAME_CLOCK });
      }
      res.json({
        supported: true, known: true, hour: clock.hour, unit: 'game-hours',
        hhmm: gameHHMM(clock.hour), speed: clock.speed, speedUnit: 'game-hours-per-real-hour',
      });
    });
    /**
     * What the window an owner is EDITING right now would do — the sentence, whether it is open, and
     * anything wrong with it. Identical to Vehicle Rental's route of the same name, on purpose.
     *
     * It reads the windows out of the REQUEST rather than the saved config, because the question is
     * about the edit in progress. The panel could compose "Mon–Fri 20:00–22:00" itself in six lines,
     * and then the wrap rule, the day names and the clock caption would exist twice — with the copy
     * in the browser being the one that quietly drifted.
     */
    const readClockPreview = (req, res) => {
      const t = host.time;
      if (!t || typeof t.describe !== 'function') return res.json({ supported: false, text: '', errors: [] });
      const w = (req.body && Array.isArray(req.body.windows)) ? req.body.windows : [];
      const v = t.validate(w);
      const state = t.isOpen(w);
      res.json({ supported: true, text: t.describe(w), open: !!state.open, why: state.why, errors: v.errors });
    };
    host.routes.get('/clock/preview', viaQuery(readClockPreview));
    // `readOnly`: the manager keeps a served read out of the admin trail (older hosts ignore it).
    host.routes.post('/clock/preview', readClockPreview, { readOnly: true });
    // A body laid over what is stored, one level deep, so a body naming one key does not reset every
    // other section. By key presence, never truthiness; an array replaces rather than merging.
    function overlay(stored, body) {
      const out = Object.assign({}, (stored && typeof stored === 'object') ? stored : {});
      if (!body || typeof body !== 'object') return out;
      for (const k of Object.keys(body)) {
        const v = body[k]; const cur = out[k];
        if (v && typeof v === 'object' && !Array.isArray(v)
            && cur && typeof cur === 'object' && !Array.isArray(cur)) out[k] = Object.assign({}, cur, v);
        else out[k] = v;
      }
      return out;
    }

    host.routes.post('/config', (req, res) => {
      const b = overlay(host.config.get() || {}, req.body || {});
      // Refuse a window nobody can read BEFORE it is saved. `validate()` is the same rule `isOpen()`
      // applies at claim time, so the panel can name the problem instead of the owner discovering it
      // as a kit that silently stopped existing. An entry with no windows is never inspected, which
      // is why every config that predates this feature saves exactly as it did.
      // Tidy the two additive keys on the way in, always — they are not `host.time`'s business and
      // must be normalised even on a manager too old to evaluate a wall-clock window.
      //
      // ⚠ **NOTHING HERE REFUSES A SAVE.** A kit whose variants all have a chance of 0 is a kit
      // mid-edit as often as it is a mistake, and refusing the save would strand an owner halfway
      // through building one with no way to put the work down. It is a warning on the row, a warning
      // in the log when it is claimed, and a fall back to the kit's own contents — three places that
      // say so, none of which loses anybody's work.
      [].concat(Array.isArray(b.commands) ? b.commands : [], Array.isArray(b.packs) ? b.packs : [])
        .forEach((e) => {
          if (!e || typeof e !== 'object') return;
          if (e.gameTime) e.gameTime = normalizeGameTime(e.gameTime);
          if (Array.isArray(e.variants)) e.variants = normalizeVariants(e.variants);
          if (e.variantMode != null) e.variantMode = variantMode(e);
        });
      const t = host.time;
      if (t && typeof t.validate === 'function') {
        // Tidy first, judge second: a duplicate or unsorted day is not a reason to refuse a save.
        [].concat(Array.isArray(b.commands) ? b.commands : [], Array.isArray(b.packs) ? b.packs : [])
          .forEach((e) => { if (e && Array.isArray(e.windows)) e.windows = normalizeWindows(e.windows); });
        const problems = [];
        const check = (e, where) => {
          if (!e || !Array.isArray(e.windows) || !e.windows.length) return;
          const v = t.validate(e.windows);
          if (!v.ok) v.errors.forEach((err) => problems.push(`${where}: ${err}`));
        };
        (Array.isArray(b.commands) ? b.commands : []).forEach((e, i) => check(e, `Command ${(e && e.name) ? `/${e.name}` : i + 1}`));
        (Array.isArray(b.packs) ? b.packs : []).forEach((e, i) => check(e, `Pack ${(e && e.name) || i + 1}`));
        if (problems.length) return res.json({ ok: false, error: problems.join('\n') });
      }
      host.config.set({
        commands: Array.isArray(b.commands) ? b.commands : [],
        welcome: (b.welcome && typeof b.welcome === 'object') ? b.welcome : {},
        packs: Array.isArray(b.packs) ? b.packs : [],
        messages: (b.messages && typeof b.messages === 'object') ? b.messages : {},
        replyChannel: TARGET_OK[b.replyChannel] ? b.replyChannel : DEFAULT_CHANNEL,
        // The panel always sends true: from then on an item's own 'local' is a choice, not the old seed.
        ownChannels: b.ownChannels === true || (b.ownChannels === undefined && cfg().ownChannels === true),
        commandPrefix: (typeof b.commandPrefix === 'string' && b.commandPrefix.trim()) ? b.commandPrefix.trim() : '/',
        itemSpawnCmd: b.itemSpawnCmd || DEFAULT_ITEM_CMD,
        vehicleSpawnCmd: b.vehicleSpawnCmd || DEFAULT_VEH_CMD,
        invSpawnCmd: b.invSpawnCmd || DEFAULT_INV_CMD,
        // 0 = greet instantly (safe: the live bridge join fires only once the player is spawned in).
        // `|| 15` would have turned 0 back into 15 — so validate explicitly.
        joinDelaySeconds: (Number.isFinite(Number(b.joinDelaySeconds)) && Number(b.joinDelaySeconds) >= 0) ? Number(b.joinDelaySeconds) : 0,
        // Spawn queue tuning (delivery reliability): gap between spawns + attempts per spawn.
        spawnGapMs: clampN(b.spawnGapMs, 0, 3000, 180),
        spawnTries: clampN(b.spawnTries, 1, 6, 3),
        // The Discord claim panel. Absent in every config written before this existed, which is why
        // it is read with defaults everywhere rather than assumed present.
        discord: (b.discord && typeof b.discord === 'object') ? b.discord : {},
        // Vote rewards: the owner's link, the site, and the vote panel's look.
        vote: (b.vote && typeof b.vote === 'object' && !Array.isArray(b.vote)) ? b.vote : {},
      });
      reload();
      res.json({ ok: true });
    });
    // Live status for the panel header + the activity log feed.
    host.routes.get('/status', (req, res) => res.json(statusSnapshot()));
    // Vote rewards: what the tab shows (never the key itself), and one test call with the saved key.
    host.routes.get('/vote/state', (req, res) => res.json(votes.state()));
    host.routes.post('/vote/test', async (req, res) => {
      let r;
      try { r = await votes.info(); } catch (e) { r = { ok: false, error: 'net' }; }
      // Whether the key's server is this one: the address the site holds against this manager's public IP.
      let ip = null; try { ip = (host.server.info() || {}).publicIP || null; } catch { ip = null; }
      const theirs = r.ok && r.server && r.server.addr ? String(r.server.addr).replace(/:\d+$/, '') : null;
      res.json(Object.assign({}, r, { sameServer: (ip && theirs) ? theirs === String(ip) : null }, votes.state()));
    });
    // Clear the activity log (keeps the running counters).
    host.routes.post('/clear-history', (req, res) => { shared.recent = []; try { host.store.set('recent', []); } catch { /* ignore */ } res.json({ ok: true }); });
    // Reset the running counters too.
    host.routes.post('/reset-stats', (req, res) => { shared.stats = { deliveries: 0, ok: 0, failed: 0 }; persistStats(true); res.json({ ok: true }); });
    host.routes.get('/meta', (req, res) => res.json({
      // What the claim panel says when its title or button is left blank, in the server's language.
      claimDefault: claimDefault(),
      channels: ['local', 'global', 'squad', 'admin', 'server'],
      currencies: ['free', 'money', 'gold', 'fame'],
      triggers: ['welcome', 'command'],
      // Data rather than a second list in the browser: the panel draws whatever is here, so a mode
      // added later reaches the dropdown without anybody remembering to edit two files.
      variantModes: VARIANT_MODES,
      messageKeys: Object.keys(DEFAULT_MSG),
      defaultMessages: DEFAULT_MSG,
      // The same messages as a player reading the server's language gets them while a field is blank.
      // English on a manager that predates player languages.
      defaultMessagesServer: (() => {
        const t = host.i18n ? tablesFor(null) : null;
        return Object.assign({}, DEFAULT_MSG, (t && t.messages) || {});
      })(),
      // …and in every language a player may read, `{ <key>: { <lang>: text } }`, so the language
      // editor can show what a blank tab sends and put it back. Empty on a manager with no languages.
      defaultMessagesI18n: (() => {
        const out = {};
        if (!host.i18n) return out;
        let codes = [];
        try { codes = (host.i18n.languages() || []).map((l) => String(l.code)); } catch { codes = []; }
        codes.forEach((code) => {
          const t = tablesFor(code);
          const m = (t && t.messages) || {};
          Object.keys(m).forEach((k) => { if (nonBlank(m[k])) (out[k] = out[k] || {})[code] = m[k]; });
        });
        return out;
      })(),
      // Which section of the Messages screen each key is drawn in. The token list that used to be
      // here was read by nothing and had drifted from what `subst` fills; the panel's palette is the
      // one list, with a sentence beside every token.
      messageGroups: MSG_GROUPS,
      // The shipped /vote command and vote kit, which the Settings card adds when a config lacks them.
      voteTemplates: voteTemplates(),
    }));

    // `GET /players` (online only) used to live here. Both jobs its comment claimed are done
    // elsewhere now: the picker uses /players/all, which lists everyone and marks who is connected,
    // and the claims view resolves its own names in the backend. Nothing called it.
    //
    // ALL known players (offline included) for the allow/deny picker — straight from the game DB so an
    // admin can pre-authorise someone who isn't online. Marks who's currently connected. Returns [] while
    // the server is stopped (DB unavailable) — the picker still offers the online list + SteamID paste.
    host.routes.get('/players/all', (req, res) => {
      const out = []; const onlineIds = new Set();
      try { (host.players.online() || []).forEach((p) => { const sid = sidOf(p); if (sid) onlineIds.add(sid); }); } catch { /* offline */ }
      try {
        if (host.db && host.db.scum && host.db.scum.available && host.db.scum.available()) {
          const rows = host.db.scum.all(host.db.scum.excludeDeleted('SELECT name AS name, user_id AS steamId FROM user_profile ORDER BY name COLLATE NOCASE')) || [];
          for (const r of rows) { const sid = String(r.steamId || ''); if (!sid) continue; out.push({ steamId: sid, name: r.name || '', online: onlineIds.has(sid) }); }
        }
      } catch (e) { host.logger.debug(`[players/all] ${e.message}`); }
      // If the DB gave nothing (server down), fall back to the live online roster so the picker still works.
      if (!out.length && onlineIds.size) { try { (host.players.online() || []).forEach((p) => { const sid = sidOf(p); if (sid) out.push({ steamId: sid, name: nmOf(p), online: true }); }); } catch { /* ignore */ } }
      res.json({ players: out });
    });

    // who has claimed what — one row per (pack, player). Reset lets a player use a one-time reward again.
    /**
     * What a claim key is FOR, for a screen. The ledger keys a claim by the kit's id (`pack3`, `daily`),
     * by a command's own word, or by `grp:<name>` for commands sharing one cooldown — all internal.
     * Kits are looked up first, because a kit's id and a command's word can be the same string and the
     * kit is the one with a claim limit. `kind: null` is an entry that no longer exists in the config.
     */
    function claimSubject(pid) {
      const c = cfg();
      const p = String(pid || '');
      if (p.startsWith('grp:')) return { kind: 'group', name: p.slice(4) };
      const packs = Array.isArray(c.packs) ? c.packs : [];
      for (let i = 0; i < packs.length; i++) {
        if (packs[i] && packId(packs[i], i) === p) return { kind: 'kit', name: String(packs[i].name || packs[i].command || p) };
      }
      for (const cmd of (Array.isArray(c.commands) ? c.commands : [])) {
        const n = String((cmd && cmd.name) || '').toLowerCase().replace(/^\/+/, '').trim();
        if (n && n === p) return { kind: 'command', name: chatPrefix() + n };
      }
      return { kind: null, name: p };
    }
    host.routes.get('/claims', (req, res) => {
      const all = ledger.entries();
      const rows = [];
      for (const [k, v] of Object.entries(all)) {
        if (!k.startsWith('claim:')) continue;
        const rest = k.slice(6); const cut = rest.lastIndexOf(':'); if (cut < 0) continue;
        const pid = rest.slice(0, cut), sid = rest.slice(cut + 1);
        const what = claimSubject(pid);
        rows.push({ key: k, packId: pid, steamId: sid, name: nameOf(v) || playerName(sid, ''), at: atOf(v), count: Number(all[`count:${pid}:${sid}`] || 0) || 0,
          reward: what.name, rewardKind: what.kind });
      }
      rows.sort((a, b) => b.at - a.at);
      res.json({ claims: rows });
    });
    function resetOne(pid, sid) {
      const ck = K.claim(pid, sid), nk = K.count(pid, sid);
      // The place in the variant rotation goes with the claim. An owner resetting somebody so they
      // can have a kit again means "as if they had never had it" — leaving the cursor where it is
      // would hand them the SECOND variant on their fresh first claim, which is the kind of thing
      // nobody reports because nobody can see it.
      const vk = VAR_CURSOR(pid, sid);
      ledger.drop((k, v) => k === ck || k === nk || k === vk || (k.startsWith('group:') && k.endsWith(':' + sid) && v === pid));
    }
    host.routes.post('/claims/reset', (req, res) => {
      const b = req.body || {};
      let pid = b.packId, sid = b.steamId;
      if (b.key && (!pid || !sid)) { const rest = String(b.key).replace(/^claim:/, ''); const cut = rest.lastIndexOf(':'); if (cut >= 0) { pid = rest.slice(0, cut); sid = rest.slice(cut + 1); } }
      if (!pid || !sid) return res.json({ ok: false, error: 'need key or packId+steamId' });
      resetOne(pid, sid); res.json({ ok: true });
    });
    host.routes.post('/claims/clear', (req, res) => {
      const b = req.body || {};
      // One save for the whole list; this used to rewrite the store once per key it removed.
      // `var:` goes with them, for the reason `resetOne` gives: a reset means "as if they had never
      // had it", and a rotation cursor left behind is the one part of "had it" that would survive.
      ledger.drop((k, v) => (b.packId
        ? (k.startsWith(`claim:${b.packId}:`) || k.startsWith(`count:${b.packId}:`) || k.startsWith(`var:${b.packId}:`) || (k.startsWith('group:') && v === b.packId))
        : (k.startsWith('claim:') || k.startsWith('count:') || k.startsWith('var:') || k.startsWith('group:'))));
      res.json({ ok: true });
    });

    return {
    };
  },
};
