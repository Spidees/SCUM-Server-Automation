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

// Vehicle Rental: the admin tab's endpoints and posting the rental menu.
// State the entry owns is read and set through `shared`, so there is one copy of it:
// actIns, lastSweepAt, sectorWorks, sweepWaiting.

module.exports = {
  make(host, deps, shared) {
    const {
      ACT_KEEP, actMem, actRows, actTotals, cfg, CMD_DEFAULTS, cmdWord, db, defaultConfig, endRental,
      ensureVehicleIds, extending, fill, fin, I18N, keyedTexts, logAct, normalizeWindows, note, offered, offeredPlan,
      OPEN, overlay, pendingCapture, pic, registerCommands, rentalVars, renting, say, setCfg, txt,
    } = deps;

    // ── admin routes ──
    // The stored texts are merged over the defaults on the way out (`setCfg` is shallow), so a line added
    // after the owner's last save still has a box on the screen and can be translated. A stored key wins.
    host.routes.get('/config', function (req, res) {
      const c = cfg();
      res.json(Object.assign({}, c, { texts: Object.assign({}, defaultConfig().texts, c.texts || {}) }));
    });
    // Does sector detection work right now? It depends on map calibration from scumsa; without it
    // `host.map.sector()` is null and every sector rule stops applying, so the panel says so beside the
    // fields. Probes with a real online player when there is one.
    host.routes.get('/sector-status', async function (req, res) {
      const c = cfg();
      const configured = ((c.allowedSectors || []).filter(Boolean).length + (c.blockedSectors || []).filter(Boolean).length) > 0;
      let works = shared.sectorWorks;
      if (works === null) {
        // Nothing has asked yet. Probe with any player we can see; with nobody online there is
        // nothing honest to say, so say that. The RUNNING game's roster first: the saved world lists
        // whoever was online at the last autosave, who may have left since.
        let p = null;
        try {
          const all = (host.players && typeof host.players.liveAll === 'function') ? await host.players.liveAll() : null;
          p = (Array.isArray(all) ? all : []).find(function (x) { return x && fin(x.x) != null && fin(x.y) != null; }) || null;
        } catch (e) { p = null; }
        if (!p) {
          const w = (function () { try { return host.map.world() || {}; } catch (e) { return {}; } }());
          p = (w.players || [])[0] || null;
        }
        if (p && host.map.sector) {
          try { works = !!(await host.map.sector(p.x, p.y)); } catch (e) { works = false; }
        }
      }
      res.json({ configured, works });
    });
    // The server clock and how the configured windows are read; the panel's window editor draws from this
    // alone. Answers with the server stopped and no bridge; `supported: false` on a manager too old for it.
    host.routes.get('/clock', function (req, res) {
      const t = host.time;
      if (!t || typeof t.now !== 'function') {
        return res.json({ supported: false, why: 'This manager is too old to evaluate time windows. Any window set here is treated as CLOSED until it is updated.' });
      }
      res.json({ supported: true, now: t.now(), zone: t.zone() });
    });
    // What a window being EDITED would do (sentence, open now, errors), from the windows in the request, so
    // the browser never carries a second implementation of the wrap rule, day names and clock caption.
    const readClockPreview = function (req, res) {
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
    host.routes.post('/config', function (req, res) {
      // A window nobody can read must not reach a price. `validate()` is the same rule `isOpen()`
      // applies, asked before the save rather than after, so the panel can refuse with the reason
      // instead of the owner finding out from a player that a kit vanished.
      const t = host.time;
      if (t && typeof t.validate === 'function') {
        const body = req.body || {};
        // Tidy first, judge second: a duplicate or unsorted day is not a reason to refuse a save.
        if (Array.isArray(body.windows)) body.windows = normalizeWindows(body.windows);
        (body.vehicles || []).forEach(function (v) {
          if (v && Array.isArray(v.windows)) v.windows = normalizeWindows(v.windows);
          ((v && v.options) || []).forEach(function (o) { if (o && Array.isArray(o.windows)) o.windows = normalizeWindows(o.windows); });
        });
        // Each problem says where it is as data (`where`), so the panel names the place in the reader's language.
        const problems = [], where = [];
        const collect = (w, place, label) => {
          if (!Array.isArray(w) || !w.length) return;
          const v = t.validate(w);
          if (!v.ok) v.errors.forEach((e) => { problems.push(`${label}: ${e}`); where.push(Object.assign({ error: e }, place)); });
        };
        collect(body.windows, { kind: 'hours' }, 'Rental hours');
        (body.vehicles || []).forEach((v, i) => {
          const name = (v && v.name) || '';
          collect(v && v.windows, { kind: 'vehicle', name, n: i + 1 }, `${name || `Vehicle ${i + 1}`} — availability`);
          ((v && v.options) || []).forEach((o, oi) => collect(o && o.windows, { kind: 'plan', name, n: i + 1, plan: oi + 1 }, `${name || `Vehicle ${i + 1}`} — plan ${oi + 1}`));
        });
        if (problems.length) return res.json({ ok: false, code: 'bad_window', where, error: problems.join('\n') });
      }
      // The four command words, judged together because two of them can be the same: the later
      // registration takes the word and the other command silently stops answering. Only the words
      // this body names are judged against what is stored for the rest.
      {
        const body = req.body || {};
        const stored = Object.assign({}, CMD_DEFAULTS, host.store.get('config', {}) || {});
        const named = Object.keys(CMD_DEFAULTS).filter((k) => Object.prototype.hasOwnProperty.call(body, k));
        if (named.length) {
          const words = {};
          const bad = [];
          Object.keys(CMD_DEFAULTS).forEach((k) => {
            const raw = Object.prototype.hasOwnProperty.call(body, k) ? body[k] : stored[k];
            const w = cmdWord(raw, '');
            if (Object.prototype.hasOwnProperty.call(body, k) && String(raw == null ? '' : raw).trim() && /\s/.test(String(raw).trim())) {
              bad.push(`the command "${String(raw).trim()}" has a space in it; a command is one word`);
            }
            words[k] = w || CMD_DEFAULTS[k];
          });
          const seen = {};
          Object.keys(words).forEach((k) => { (seen[words[k]] = seen[words[k]] || []).push(k); });
          Object.keys(seen).forEach((w) => { if (seen[w].length > 1) bad.push(`two commands are both called "${w}"; give each its own word`); });
          if (bad.length) return res.json({ ok: false, code: 'commandWords', error: bad.join('\n') });
        }
      }
      // Every vehicle gets an id on its way in (one it has is kept), and the ids go back to the panel
      // so its copy and the stored one name each vehicle the same way.
      const ids = (req.body && Array.isArray(req.body.vehicles)) ? ensureVehicleIds(req.body.vehicles) : null;
      // Over what is STORED first, filled from the template second. The other order resets every
      // setting the caller did not name — see `overlay`.
      // An `enabled` sent here (an older tab, a script) goes where the panel's own switch keeps it.
      const body = Object.assign({}, req.body || {});
      if (typeof body.enabled === 'boolean' && host.config) { host.config.set({ enabled: body.enabled }); delete body.enabled; }
      setCfg(overlay(host.store.get('config', {}), body));
      // The chat commands are named in this config, so saving it re-registers them. Without this a
      // rename or an on/off toggle needed a manager restart to take effect, and nothing said so.
      try { registerCommands(); } catch (e) { host.logger.warn('re-registering chat commands failed: ' + e.message); }
      res.json(ids ? { ok: true, ids: ids } : { ok: true });
    });
    host.routes.get('/rentals', function (req, res) { res.json(db ? db.prepare('SELECT * FROM rentals WHERE active=1 ORDER BY expiresAt').all() : []); });
    // The last rentals that have finished, so an admin can see what happened rather than only what
    // is happening. `endedReason` tells an expiry from an early return from an admin's intervention.
    host.routes.get('/history', function (req, res) {
      // `limit` from 1.11, for the Rentals screen's pages; without one the 200 it always answered.
      const q = (req && req.query) || {};
      const n = Math.max(1, Math.min(5000, Number(q.limit) || 200));
      res.json(db ? db.prepare('SELECT * FROM rentals WHERE active=0 ORDER BY id DESC LIMIT ?').all(n) : []);
    });
    // The Rentals screen's list of finished rentals: the newest 2000, paged on the tab.
    host.routes.get('/history/all', function (req, res) {
      res.json(db ? db.prepare('SELECT * FROM rentals WHERE active=0 ORDER BY id DESC LIMIT 2000').all() : []);
    });
    // The live picture for the stat header, Rentals and Activity screens in one request. Answers with the
    // server stopped too (`serverRunning: false`) from the plugin's own database.
    host.routes.get('/status', async function (req, res) {
      const now = Date.now();
      let bridgeUp = null;
      try { const b = await host.server.bridge(); bridgeUp = b ? b.available !== false : null; } catch (e) { bridgeUp = null; }
      const active = db ? db.prepare('SELECT * FROM rentals WHERE active=1 ORDER BY expiresAt').all() : [];
      const c = cfg();
      res.json({
        serverRunning: (host.server && typeof host.server.isRunning === 'function') ? !!host.server.isRunning() : null,
        bridge: bridgeUp,
        storage: !!db,
        now,
        active: active.length,
        running: active.filter((r) => !r.expiresAt || r.expiresAt > now).length,
        // Ran out, and the vehicle is still to be taken away: the sweep waits while the game cannot.
        awaitingRemoval: active.filter((r) => r.expiresAt && r.expiresAt <= now).length,
        notCaptured: active.filter((r) => !r.vehId).length,
        endingSoon: active.filter((r) => r.expiresAt > now && r.expiresAt - now <= 10 * 60000).length,
        day: actTotals(now - 86400000),
        inFlight: { renting: renting.size, extending: extending.size, identifying: pendingCapture.size },
        sweep: { at: shared.lastSweepAt || null, waiting: shared.sweepWaiting },
        fleet: {
          vehicles: (c.vehicles || []).length,
          offered: (c.vehicles || []).filter((v) => offered(v) && (v.options || []).some(offeredPlan)).length,
        },
        enabled: c.enabled !== false,
        rentals: active,
        lastActivity: (actRows(1, 0)[0] || {}).id || 0,
      });
    });
    /** The activity log, newest first. `after=<id>` answers only what is newer, for the live tick. */
    host.routes.get('/activity', function (req, res) {
      const q = (req && req.query) || {};
      res.json({ rows: actRows(q.limit || 1000, q.after || 0), keep: ACT_KEEP, stored: !!shared.actIns });
    });
    // The same with the id in the body: an older page asked this way on its tick.
    host.routes.post('/activity/since', function (req, res) {
      const b = (req && req.body) || {};
      res.json({ rows: actRows(b.limit || 1000, b.after || 0), keep: ACT_KEEP, stored: !!shared.actIns });
    }, { readOnly: true });
    host.routes.post('/activity/clear', function (req, res) {
      try {
        if (shared.actIns) db.exec('DELETE FROM activity');
        actMem.length = 0;
        res.json({ ok: true });
      } catch (e) { res.json({ ok: false, error: e.message }); }
    });
    /**
     * The chat prefix, so the tab's opening sentence names the commands the way a player types them.
     * Its own route for the reason `/discord-state` is: the panel POSTs `/config` back whole, and
     * anything riding along in it would be saved as a setting.
     */
    host.routes.get('/chat-state', function (req, res) {
      let prefix = '/';
      try { prefix = (host.chat.prefix && host.chat.prefix()) || '/'; } catch (e) { prefix = '/'; }
      res.json({ prefix });
    });
    /**
     * The shipped English of every line, so the tab can say which boxes still hold it — those are
     * the lines every player reads in their own language without the owner writing any. A route of
     * its own for the reason `/chat-state` is one.
     */
    host.routes.get('/text-defaults', function (req, res) {
      // `byLang` is the same shipped lines as each language reads them, so the language editor can
      // show a translator what a blank tab sends. Additive: an older tab reads only `texts`.
      const byLang = {};
      if (I18N && typeof host.i18n.languages === 'function') {
        try { (host.i18n.languages() || []).forEach((l) => { if (l && l.code) byLang[l.code] = keyedTexts(String(l.code).toLowerCase()); }); }
        catch (e) { /* the editor falls back to the Default tab */ }
      }
      res.json({ texts: defaultConfig().texts, perPlayer: I18N, byLang });
    });

    // End one, from the panel. A rental whose vehicle id was never captured, or one an admin needs to
    // revoke, otherwise sits in the list until it expires with nothing anyone can do about it.
    host.routes.post('/rentals/end', async function (req, res) {
      try { return await endRoute(req, res); } catch (e) {
        host.logger.warn('ending a rental failed: ' + e.message);
        return res.json({ ok: false, error: e.message });
      }
    });
    async function endRoute(req, res) {
      if (!db) return res.json({ ok: false, code: 'no_db', error: 'no database' });
      const id = Number((req.body || {}).id);
      const r = db.prepare('SELECT * FROM rentals WHERE id=? AND active=1').get(id);
      if (!r) return res.json({ ok: false, code: 'not_active', error: 'that rental is not active' });
      const out = await endByAdmin(r);
      if (out.alreadyClosed) return res.json({ ok: false, code: 'not_active', error: 'that rental is not active' });
      res.json({ ok: true, removed: out.removed, stillThere: out.stillThere });
    }
    // End one rental for an admin: the vehicle, the player's line, the log. A row another caller already
    // closed (`alreadyClosed`) ends it here.
    async function endByAdmin(r) {
      const out = await endRental(r, 'admin');
      if (out.alreadyClosed) return out;
      // Tell the player that an ADMIN ended it, and whether the vehicle actually went.
      await say(r.steamId, (ce) => fill(txt(ce, 'ended'), rentalVars(r, ce))
        + note(ce, 'endedByAdmin')
        + (out.removed ? '' : note(ce, 'endedStuck')));
      host.logger.info('rental #' + r.id + ' ended by an admin (' + (r.playerName || r.steamId) + ')'
        + (out.removed ? '' : ' — the vehicle could NOT be removed')
        + '. No refund was paid: ending a rental from the panel does not refund, unlike a player returning one.');
      logAct({ action: 'end', result: (out.removed || !out.stillThere) ? 'ok' : 'problem', code: (out.removed || !out.stillThere) ? null : 'endedStuck',
        steamId: r.steamId, playerName: r.playerName, rentalId: r.id, vehName: r.vehName, via: 'panel' });
      return out;
    }
    /**
     * End several rentals at once, the ones ticked when the button was pressed. Each is ended exactly
     * as the single End button ends it, one after another, and each answers for itself.
     */
    host.routes.post('/rentals/end-many', async function (req, res) {
      try {
        if (!db) return res.json({ ok: false, code: 'no_db', error: 'no database' });
        const ids = Array.isArray((req.body || {}).ids) ? req.body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
        if (!ids.length) return res.json({ ok: false, code: 'none_ticked', error: 'no rental was ticked' });
        const results = [];
        for (const id of ids.slice(0, 500)) {
          const r = db.prepare('SELECT * FROM rentals WHERE id=? AND active=1').get(id);
          if (!r) { results.push({ id, ok: false, code: 'not_active', error: 'that rental is not active' }); continue; }
          try {
            const out = await endByAdmin(r);
            results.push(out.alreadyClosed ? { id, ok: false, code: 'not_active', error: 'that rental is not active' } : { id, ok: true, removed: out.removed, stillThere: out.stillThere });
          } catch (e) { results.push({ id, ok: false, error: e.message }); }
        }
        res.json({ ok: true, results });
      } catch (e) {
        host.logger.warn('ending rentals failed: ' + e.message);
        res.json({ ok: false, error: e.message });
      }
    });
    // Is there a Discord bot at all? An empty channel list means either no bot or a guild with no text
    // channels. Its own route: anything riding on `/config` would be POSTed back and saved as a setting.
    host.routes.get('/discord-state', function (req, res) {
      let enabled = false;
      try { enabled = !!(host.discord && typeof host.discord.enabled === 'function' && host.discord.enabled()); } catch (e) { enabled = false; }
      res.json({ enabled });
    });
    host.routes.get('/channels', async function (req, res) {
      // A manager with host.discord.guild hands over the list as plain data; an older one gets the client.
      const gl = host.discord.guild;
      if (gl && typeof gl.channels === 'function') {
        try {
          const r = await gl.channels({ types: [0] });
          return res.json((r && r.ok ? r.channels : []).map(function (ch) { return { id: ch.id, name: ch.name }; }).sort(function (a, b) { return a.name.localeCompare(b.name); }));
        } catch (e) { return res.json([]); }
      }
      const c = host.discord.client(); if (!c) return res.json([]);
      try { const g = c.guilds.cache.first(); if (!g) return res.json([]); const all = await g.channels.fetch(); const out = []; all.forEach(function (ch) { if (ch && ch.type === 0) out.push({ id: ch.id, name: ch.name }); }); out.sort(function (a, b) { return a.name.localeCompare(b.name); }); res.json(out); }
      catch (e) { res.json([]); }
    });
    // The host wraps a SYNC throw for you; an async one escapes as an unhandled rejection and the
    // browser never gets a reply at all — the panel sits on "Posting…" for ever. An over-long button
    // label is enough to cause it, because discord.js validates at the setter.
    host.routes.post('/post-menu', async function (req, res) {
      try {
        const done = await postMenu();
        if (done) return res.json({ ok: true });
        return res.json({ ok: false, error: !cfg().channelId ? 'no channel is set' : 'the bot could not post there' });
      } catch (e) {
        host.logger.warn('post-menu failed: ' + e.message);
        return res.json({ ok: false, error: e.message });
      }
    });

    // Post the rental menu with everything the full embed editor allows (content, extra embeds, components).
    // The Rent button goes in first and keeps its place within Discord's five rows.
    async function postMenu() {
      const c = cfg(); if (!c.channelId) return false;
      const ed = host.consume('embed-editor');
      // Trimmed to Discord's limits first: the 6000-character budget is per message, and an over-long post is
      // refused whole. `ed.fit()` is the editor's own implementation, so the limits live in one place.
      const m = (ed && ed.fit) ? ed.fit(JSON.parse(JSON.stringify(c.menuEmbed || {}))) : (c.menuEmbed || {});
      // Without the embed editor, build what we can from the model ourselves rather than posting a
      // bare title. The owner configured a description and a colour before they ever installed the
      // editor — dropping them silently makes the menu look broken and blames nothing.
      let embed;
      if (ed) {
        embed = ed.embed(m);
      } else {
        embed = host.discord.embed();
        try {
          if (m.title) embed.setTitle(String(m.title).slice(0, 256));
          if (m.description) embed.setDescription(String(m.description).slice(0, 4096));
          const col = typeof m.color === 'string' ? parseInt(m.color.replace('#', ''), 16) : m.color;
          if (Number.isFinite(col)) embed.setColor(col);
          if (m.image && m.image.url) embed.setImage(pic(m.image.url));
          if (m.thumbnail && m.thumbnail.url) embed.setThumbnail(pic(m.thumbnail.url));
        } catch (e) { host.logger.warn('menu embed: ' + e.message); }
        if (Array.isArray(m.buttons) && m.buttons.length) {
          host.logger.info('the Discord Embeds plugin is off, so the menu embed keeps its text but loses its extra buttons and menus');
        }
      }
      const B = host.discord.js;
      // 80 characters, and discord.js throws at the setter — an owner with a long label got an error
      // rather than a shortened button.
      const rentRow = host.discord.row(new B.ButtonBuilder().setCustomId(OPEN).setLabel(String(c.buttonLabel || 'Rent a vehicle').slice(0, 80)).setStyle(B.ButtonStyle.Success));

      let mine = [];
      if (ed && ed.components) {
        try { mine = ed.components(m.buttons, m.selects) || []; } catch (e) { host.logger.warn('menu components failed: ' + e.message); }
      }
      const payload = { components: [rentRow].concat(mine).slice(0, 5) };   // Discord's five-row limit

      const embeds = [embed];
      if (ed && Array.isArray(m.extraEmbeds)) {
        m.extraEmbeds.slice(0, 9).forEach(function (x) { if (x) { try { embeds.push(ed.embed(x)); } catch (e) {} } });
      }
      payload.embeds = embeds;
      if (typeof m.content === 'string' && m.content.trim()) payload.content = m.content;
      return host.discord.send(c.channelId, payload);
    }

    return {
    };
  },
};
