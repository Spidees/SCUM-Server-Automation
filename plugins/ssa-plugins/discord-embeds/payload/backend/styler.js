'use strict';

// The styler half of this plugin: restyling the manager's OWN embeds, and the custom live embeds
// that keep themselves updated in a channel.
//
// This was a separate plugin (embed-styler) until the two were merged. They were already mutually
// dependent — it mounted the editor's UI, and the editor takes its live-data catalog from the
// `server-data` service registered here — which is a strong sign they were one thing all along.
// Kept as its own file rather than folded into index.js; its token catalogue, the custom live embeds
// and the click actions are in lib/.

function clean(v) { return (typeof v === 'string' && v.trim() !== '') ? v : undefined; }

module.exports = {
  /**
   * `shared` is handed over by `index.js`: the plugin's settings, the activity log and the bot test.
   * It is optional, so this half still registers on its own (a check, an older caller) and then
   * behaves exactly as it did before there were settings: every switch on, the built-in replies,
   * nothing recorded.
   */
  async register(host, shared) {
    const SH = (shared && typeof shared === 'object') ? shared : {};
    const FALLBACK = {
      styling: { enabled: true }, liveEmbeds: { enabled: true, defaultIntervalSec: 60, reverifyMinutes: 10 },
      clickActions: { enabled: true }, replies: {}, repliesI18n: {},
    };
    const S = () => {
      try { return (typeof SH.settings === 'function' && SH.settings()) || FALLBACK; } catch (e) { return FALLBACK; }
    };
    const record = (entry) => { try { if (typeof SH.record === 'function') SH.record(entry); } catch (e) { /* bookkeeping only */ } };
    const botUp = () => {
      try {
        if (typeof SH.botUp === 'function') return !!SH.botUp();   // the editor half's, with its fallback
        return !!(host.discord && typeof host.discord.ready === 'function' && host.discord.ready());
      } catch (e) { return false; }
    };
    // discord.js deprecated the `ephemeral: true` reply option in favour of the flag; the old one
    // still works but warns on every reply. 64 is the flag's fixed value in Discord's API.
    const EPHEMERAL = (() => {
      try { return { flags: host.discord.js.MessageFlags.Ephemeral }; } catch { return { flags: 64 }; }
    })();
    const editor = host.consume('embed-editor');

    // ── WHICH LANGUAGE THE ONE PERSON WHO CLICKED READS ─────────────────────────────────────────
    //
    // A click action's reply is private to the clicker, so it is said in THEIR language: the one
    // they chose for the server once their character is linked, else the language their Discord
    // client runs in, else the server's. A manager without `host.i18n` has none of this and every
    // reply is the English it always was.
    const I18N = !!(host.i18n && typeof host.i18n.t === 'function');
    function discordLang(i) {
      if (!I18N) return null;
      try {
        const prof = host.players && typeof host.players.linked === 'function' ? host.players.linked(String((i && i.user && i.user.id) || '')) : null;
        if (prof && prof.steamId && typeof host.i18n.playerLang === 'function') {
          const l = host.i18n.playerLang(String(prof.steamId));
          if (l) return String(l).toLowerCase();
        }
      } catch { /* not linked, or no player store */ }
      try {
        const loc = String((i && i.locale) || '').toLowerCase();
        if (loc) {
          const codes = (typeof host.i18n.languages === 'function' ? host.i18n.languages() : []).map((x) => String(x.code).toLowerCase());
          if (codes.includes(loc)) return loc;
          if (loc === 'zh-cn' && codes.includes('zh')) return 'zh';
          const head = loc.split('-')[0];
          if (codes.includes(head)) return head;
        }
      } catch { /* no language list */ }
      try { return typeof host.i18n.serverLang === 'function' ? host.i18n.serverLang() : null; } catch { return null; }
    }
    // Every reply below, keyed. Each key appears ONCE as a literal so the locale files can be held
    // to it; the sentences are exactly what these replies said before they were keyed.
    const REPLY = {
      noRole: (l) => (I18N && l ? host.i18n.t('pl.discord-embeds.reply.noRole', '🚫 You do not have the role needed to use this.', l) : '🚫 You do not have the role needed to use this.'),
      busy: (l) => (I18N && l ? host.i18n.t('pl.discord-embeds.reply.busy', '⏳ That is already running — give it a moment.', l) : '⏳ That is already running — give it a moment.'),
      cooldown: (l) => (I18N && l ? host.i18n.t('pl.discord-embeds.reply.cooldown', '⏳ You can use this again in {left}s.', l) : '⏳ You can use this again in {left}s.'),
      running: (l) => (I18N && l ? host.i18n.t('pl.discord-embeds.reply.running', '⏳ Running…', l) : '⏳ Running…'),
      failed: (l) => (I18N && l ? host.i18n.t('pl.discord-embeds.reply.failed', '❌ Command failed (server / bridge?).', l) : '❌ Command failed (server / bridge?).'),
      done: (l) => (I18N && l ? host.i18n.t('pl.discord-embeds.reply.done', '✅ Done.', l) : '✅ Done.'),
      unconfirmed: (l) => (I18N && l ? host.i18n.t('pl.discord-embeds.reply.unconfirmed', '📨 Sent, but nobody is online to confirm it ran. Check in game.', l) : '📨 Sent, but nobody is online to confirm it ran. Check in game.'),
      sent: (l) => (I18N && l ? host.i18n.t('pl.discord-embeds.reply.sent', '✅ Sent.', l) : '✅ Sent.'),
      notSent: (l) => (I18N && l ? host.i18n.t('pl.discord-embeds.reply.notSent', '❌ Could not post that message. Tell an admin.', l) : '❌ Could not post that message. Tell an admin.'),
      noButton: (l) => (I18N && l ? host.i18n.t('pl.discord-embeds.reply.noButton', 'Nothing is set up for that button yet.', l) : 'Nothing is set up for that button yet.'),
      noChoice: (l) => (I18N && l ? host.i18n.t('pl.discord-embeds.reply.noChoice', 'Nothing is set up for that choice yet.', l) : 'Nothing is set up for that choice yet.'),
      error: (l) => (I18N && l ? host.i18n.t('pl.discord-embeds.reply.error', 'Action error.', l) : 'Action error.'),
      actionsOff: (l) => (I18N && l ? host.i18n.t('pl.discord-embeds.reply.actionsOff', '⏸ This button is switched off for now.', l) : '⏸ This button is switched off for now.'),
    };
    const REPLY_KEYS = Object.keys(REPLY);
    const serverLang = () => { try { return I18N && typeof host.i18n.serverLang === 'function' ? host.i18n.serverLang() : null; } catch { return null; } };
    /**
     * The owner's own wording first, the plugin's translation second.
     *
     * Settings → Messages stores only what the owner changed: their text in the server's language
     * (`replies`) and one per other language (`repliesI18n`). A language with no text of its own gets
     * the owner's server-language text when there is one, which is what the language editor shows for
     * that tab; with neither, the built-in line in that language.
     */
    const reply = (lang, key, vars) => {
      const st = S();
      const own = st.replies && typeof st.replies[key] === 'string' && st.replies[key].trim() ? st.replies[key] : '';
      const map = st.repliesI18n && st.repliesI18n[key] && typeof st.repliesI18n[key] === 'object' ? st.repliesI18n[key] : {};
      const srv = serverLang();
      let s = '';
      if (lang && lang !== srv && typeof map[lang] === 'string' && map[lang].trim()) s = map[lang];
      else if (own) s = own;
      else {
        s = REPLY[key](lang);
        if (typeof s !== 'string' || !s) s = REPLY[key](null);
      }
      if (vars) for (const k of Object.keys(vars)) s = s.split('{' + k + '}').join(String(vars[k]));
      return s;
    };
    // The shipped line of every reply in every language, for the language editor's "built-in text".
    host.routes.get('/text-defaults', (req, res) => {
      const english = {};
      for (const k of REPLY_KEYS) english[k] = REPLY[k](null);
      const byLang = {};
      try {
        if (I18N && typeof host.i18n.languages === 'function') {
          for (const l of host.i18n.languages()) {
            if (!l || !l.code) continue;
            const code = String(l.code).toLowerCase();
            byLang[code] = {};
            for (const k of REPLY_KEYS) byLang[code][k] = REPLY[k](code);
          }
        }
      } catch (e) { /* the editor works without them */ }
      res.json({ ok: true, keys: REPLY_KEYS, english, byLang, serverLang: serverLang() });
    });
    // The owner's private reply: their variant for the clicker's language, else the text as written.
    function replyText(act, lang) {
      const base = act && act.value != null ? String(act.value) : '';
      const map = act && act.valueI18n && typeof act.valueI18n === 'object' ? act.valueI18n : null;
      if (!I18N || !lang || !map) return base;
      const srv = (() => { try { return host.i18n.serverLang(); } catch { return null; } })();
      const mine = lang !== srv ? map[lang] : null;
      return (typeof mine === 'string' && mine.trim()) ? mine : base;
    }

    // ── token helpers, catalogs and embed kinds: lib/catalog.js ──────────────────────────────
    const {
      CATALOG, KIND_META, T, base, globalMapCached, globalTokenCatalog, kindsForConfig, realKinds,
    } = require('./lib/catalog').make(host);

    // ── resolution + apply ──────────────────────────────────────────────────────
    // The saved collections, held in memory. `applyStyle` runs for every embed the manager sends and
    // the custom-embed check runs every 15 s; each used to parse the plugin's whole store file to
    // read one key. A save through this plugin's own routes refreshes the copy at once, and it is
    // re-read once a minute anyway, so a store that could not be read at boot still recovers.
    const STORE_REREAD_MS = 60000;
    const _held = new Map();   // key → { v, at }
    function held(key, dflt) {
      const c = _held.get(key);
      if (c && (Date.now() - c.at) < STORE_REREAD_MS) return c.v;
      const v = host.store.get(key, dflt);
      _held.set(key, { v, at: Date.now() });
      return v;
    }
    const forget = (key) => { _held.delete(key); };
    const loadStyles = () => held('styles', {});

    // Only the tokens a template USES. Resolving an embed used to build the manager's whole token
    // catalogue first — every value of every token, several hundred getters — to fill in the handful
    // the template names. `host.data.value()` reads one token through the same getter the catalogue
    // runs, so the answer is identical. A token with a `:` in it is parametric ({img:…},
    // {contents:…}) and was never in the catalogue map either; those still resolve on demand below.
    // A manager without `host.data.value` keeps the old whole-catalogue path.
    const TOKEN_IN_TEXT = /\{([\w.:\- ]+)\}/g;
    const _tokVal = new Map();   // token → { v, at }, the same 5 s the catalogue map was held for
    function tokenKeysIn(x, out, depth) {
      if (depth > 12 || x == null) return;
      if (typeof x === 'string') {
        if (x.indexOf('{') < 0) return;
        TOKEN_IN_TEXT.lastIndex = 0;
        let mm;
        while ((mm = TOKEN_IN_TEXT.exec(x))) { const k = String(mm[1]).trim(); if (k && k.indexOf(':') < 0) out.add(k); }
        return;
      }
      if (Array.isArray(x)) { for (const v of x) tokenKeysIn(v, out, depth + 1); return; }
      if (typeof x === 'object') { for (const k of Object.keys(x)) tokenKeysIn(x[k], out, depth + 1); }
    }
    function tokenMapForTemplate(tpl) {
      if (!host.data || typeof host.data.value !== 'function') return globalMapCached();
      const keys = new Set();
      tokenKeysIn(tpl, keys, 0);
      const m = {};
      const now = Date.now();
      if (_tokVal.size > 4000) _tokVal.clear();
      for (const k of keys) {
        const c = _tokVal.get(k);
        if (c && (now - c.at) < 5000) { if (c.v != null) m[k] = c.v; continue; }
        let v = null;
        try { v = host.data.value(k, {}); } catch (e) { v = null; }
        _tokVal.set(k, { v, at: now });
        if (v != null) m[k] = v;
      }
      return m;
    }

    function tokenMapFor(kind, ctx, tpl) {
      try {
        const c = CATALOG[kind];
        const evt = (c && c.resolve) ? (c.resolve(ctx || {}) || {}) : base(ctx || {});
        const global = tpl === undefined ? globalMapCached() : tokenMapForTemplate(tpl);
        return Object.assign(global, evt);   // every embed can use the global data too; event data wins on overlap
      } catch (e) { host.logger.warn(`resolve(${kind}) failed: ${e.message}`); return {}; }
    }
    function resolveTpl(tpl, m) {
      return String(tpl == null ? '' : tpl)
        // item helpers with a parameter: {img:<itemId>} → image URL, {itemName:<itemId>} → display name
        .replace(/\{img:([^}]+)\}/g, (_, code) => { try { return host.items.image(code.trim()) || ''; } catch { return ''; } })
        .replace(/\{itemName:([^}]+)\}/g, (_, code) => { try { return host.items.name(code.trim()) || code.trim(); } catch { return code.trim(); } })
        // any player's stat: {pstat:<name>:<field>} e.g. {pstat:Survivor:Kills}
        .replace(/\{pstat:([^:}]+):([^}]+)\}/g, (_, name, field) => {
          try { const s = host.players.statsByName(name.trim()); if (!s) return ''; const f = field.trim().toLowerCase(); const key = Object.keys(s).find((k) => k.toLowerCase() === f); return (key != null && s[key] != null) ? String(s[key]) : ''; } catch { return ''; }
        })
        // `[\w.]` and not `\w`: the manager offers dotted tokens ({location.x}) and the picker
        // inserts them, so this has to recognise them or they go out as literal text.
        // Event data first — a kill's weapon is only known to the event. Anything left is handed to
        // the MANAGER'S OWN registry, which knows every token it publishes including the parametric
        // ones. The picker offers 363 tokens; this used to handle three parametric forms by name and
        // silently DELETED everything else, so `{contents:844213}` and `{vehicleParts:77213}` — both
        // offered in the picker — were erased from the message along with any token typed wrong.
        //
        // An unknown token is now LEFT AS IT IS. Erasing it hid the mistake: a title that read
        // "Welcome {playerNam}" arrived as "Welcome " and nobody could tell why.
        .replace(/\{([\w.:\- ]+)\}/g, (whole, k) => {
          const key = String(k).trim();
          if (m[key] != null) return m[key];
          try {
            const viaRegistry = host.data && typeof host.data.render === 'function' ? host.data.render(whole, m) : whole;
            if (viaRegistry !== whole) return viaRegistry;
          } catch (e) { /* registry optional */ }
          return whole;
        });
    }
    /**
     * Trim a resolved model to Discord's limits. The limits live in the editor half (`index.js`), reached
     * through the service; `apiEmbed` trims the embed's own fields, this covers the text above the
     * message, the controls and the 6000-per-MESSAGE budget shared across extra embeds.
     */
    const fitLimits = (r) => ((editor && editor.fit) ? editor.fit(r) : r);

    /** Resolve {tokens} everywhere the owner can type them: title, fields, content, buttons, menus, image URLs. */
    function resolveModel(model, m) {
      const r = JSON.parse(JSON.stringify(model || {}));
      const T = (v) => (typeof v === 'string' && v ? resolveTpl(v, m) : v);

      r.title = T(r.title);
      r.description = T(r.description);
      r.url = T(r.url);
      // The text above the embed — where people put pings and the live numbers next to them.
      r.content = T(r.content);
      if (r.author) { r.author.name = T(r.author.name); r.author.url = T(r.author.url); r.author.icon_url = T(r.author.icon_url); }
      // URLs too: {img:<itemId>} resolving to a picture is the whole point of that helper.
      if (r.thumbnail) r.thumbnail.url = T(r.thumbnail.url);
      if (r.image) r.image.url = T(r.image.url);
      if (r.footer) r.footer.text = T(r.footer.text);
      if (Array.isArray(r.fields)) r.fields = r.fields.map((f) => ({ name: resolveTpl(f && f.name, m), value: resolveTpl(f && f.value, m), inline: !!(f && f.inline) }));
      if (Array.isArray(r.buttons)) r.buttons = r.buttons.map((b) => (b ? Object.assign({}, b, { label: T(b.label), url: T(b.url) }) : b));
      if (Array.isArray(r.selects)) {
        r.selects = r.selects.map((sl) => (sl ? Object.assign({}, sl, {
          placeholder: T(sl.placeholder),
          options: Array.isArray(sl.options)
            ? sl.options.map((o) => (o ? Object.assign({}, o, { label: T(o.label), description: T(o.description) }) : o))
            : sl.options,
        }) : sl));
      }
      // Extra embeds are embeds; they get the same treatment rather than a shallower one.
      if (Array.isArray(r.extraEmbeds)) r.extraEmbeds = r.extraEmbeds.map((x) => resolveModel(x, m));
      return r;
    }

    // What the restyling has done since the manager started, per embed kind, for the Activity screen:
    // counters rather than log lines, because a kill feed restyles every kill.
    const styleCounts = {};
    const styleFailNoted = {};      // kind → the failure text last written to the activity log, and when
    function noteStyle(kind, failed) {
      const c = styleCounts[kind] || (styleCounts[kind] = { applied: 0, lastAt: 0, failed: 0, lastFailure: '' });
      c.applied++; c.lastAt = Date.now();
      if (!failed) return;
      c.failed++; c.lastFailure = failed;
      // The same failure is written once per ten minutes, so a broken style on a busy feed is one
      // line rather than a page of them.
      const last = styleFailNoted[kind];
      if (last && last.text === failed && Date.now() - last.at < 600000) return;
      styleFailNoted[kind] = { text: failed, at: Date.now() };
      record({ kind: 'style', ok: false, code: 'style_part', why: failed, title: kind, embedKind: kind });
    }
    SH.styleStats = () => {
      const st = loadStyles();
      const enabledKinds = Object.keys(st).filter((k) => st[k] && st[k].enabled && st[k].model).length;
      return { enabledKinds, kinds: JSON.parse(JSON.stringify(styleCounts)), labels: Object.assign({}, kindLabels), labelKeys: Object.assign({}, kindKeys), on: S().styling.enabled };
    };

    /**
     * Apply a saved style to one of the manager's embeds. Returns `{ embed, content }`: a Discord message is
     * the embed AND the line of text above it. The FOOTER is not applied: the manager stamps its branding
     * footer on every embed as it sends, and the editor says so rather than offering a field that cannot work.
     */
    function applyStyle(embed, kind, ctx) {
      // The master switch: every saved style stays as it is and the manager's own embeds go out
      // untouched until it is on again.
      if (S().enabled === false) return embed;
      if (!S().styling.enabled) return embed;
      const entry = loadStyles()[kind];
      if (!entry || !entry.enabled || !entry.model || !editor) return embed;
      const m = tokenMapFor(kind, ctx, entry.model);
      const model = fitLimits(resolveModel(entry.model, m));
      const e = editor.apiEmbed(model);
      if (!e) return embed;
      // '' is a real answer — it clears text a previous refresh put there. Only an absent field
      // means "leave the message alone".
      const content = (model && typeof model.content === 'string') ? model.content : undefined;
      let components; let extraEmbeds;

      // ONE PART AT A TIME.
      //
      // discord.js setters validate eagerly and THROW — a 257-character title, a 1025-character
      // field. With every setter in one `try`, a single over-long value skipped the description, the
      // author, the image, the fields, the buttons AND the extra embeds, while the message text above
      // the embed (computed before the try) still went out. The owner saw their text appear and the
      // embed never change, which reads as the plugin half-working rather than as one field being
      // too long. Each part now fails on its own and says which one.
      const failed = [];
      const part = (what, fn) => {
        try { fn(); } catch (err) { failed.push(`${what}: ${err.message}`); }
      };

      part('color', () => { if (typeof e.color === 'number') embed.setColor(e.color); });
      part('title', () => { if (clean(e.title)) embed.setTitle(e.title); });
      part('title link', () => { if (clean(e.url)) embed.setURL(e.url); });
      part('description', () => { if (clean(e.description)) embed.setDescription(e.description); });
      // A picture the owner UPLOADED is `/uploads/…`, which discord.js refuses as a URL and Discord
      // could not fetch anyway: `host.discord.imageUrl` turns it into the attachment the manager
      // sends with the message (an older manager has no such helper and keeps the address as it was).
      const pic = (u) => (u && typeof host.discord.imageUrl === 'function' ? (host.discord.imageUrl(u) || u) : u);
      part('author', () => { if (e.author && clean(e.author.name)) embed.setAuthor({ name: e.author.name, url: clean(e.author.url), iconURL: pic(clean(e.author.icon_url)) }); });
      part('thumbnail', () => { if (e.thumbnail && clean(e.thumbnail.url)) embed.setThumbnail(pic(e.thumbnail.url)); });
      part('image', () => { if (e.image && clean(e.image.url)) embed.setImage(pic(e.image.url)); });
      part('fields', () => {
        if (!entry.fields) return;
        embed.setFields((Array.isArray(e.fields) ? e.fields : []).filter((f) => clean(f.value)).slice(0, 25));
      });
      // Buttons, select menus and extra embeds. The editor has always offered these on a manager
      // embed, saved them and drawn them in its preview, and Discord never saw one of them —
      // there was no way to hand them back. An EMPTY array is deliberate ("remove what is there");
      // leaving the key out changes nothing, which is why they are only set when the owner has
      // actually configured some.
      part('buttons/menus', () => {
        const btns = Array.isArray(model.buttons) ? model.buttons : [];
        const sels = Array.isArray(model.selects) ? model.selects : [];
        if (btns.length || sels.length) components = editor.components(btns, sels);
      });
      part('extra embeds', () => {
        const extras = Array.isArray(model.extraEmbeds) ? model.extraEmbeds : [];
        if (extras.length) extraEmbeds = extras.map((x) => editor.apiEmbed(x)).filter(Boolean);
      });

      if (failed.length) {
        host.logger.warn(`applyStyle(${kind}): ${failed.length} style part(s) not applied: ${failed.join('; ')}. Check the Built-in Embeds tab.`);
      }
      noteStyle(kind, failed.length ? failed.join('; ') : '');
      if (content === undefined && components === undefined && extraEmbeds === undefined) return embed;
      return { embed, content, components, extraEmbeds };
    }

    // Live embeds carry the image you configured in the manager. Remember it (per kind) so the
    // editor preview can show it — the manager sets it on the embed, we just read it back.
    // Every live kind the manager offers. `economy` was missing, so its configured image was
    // never remembered and its preview showed none.
    const LIVE = ['status', 'leaderboard', 'players', 'bunker', 'economy'];
    function captureImage(kind, embed) {
      if (LIVE.indexOf(kind) < 0) return;
      try {
        const url = embed && embed.data && embed.data.image && embed.data.image.url;
        if (!url) return;
        const im = held('liveImages', {});
        if (im[kind] !== url) { im[kind] = url; host.store.set('liveImages', im); forget('liveImages'); }
      } catch { /* best-effort */ }
    }

    // Register a transform for EVERY kind the manager reports, not a list kept here. The two used
    // to be the same 18 entries; the moment the manager gained notification, DM-alert and intel
    // kinds, a style saved against one of those would have been listed in the UI, saved to the
    // store, and then silently never applied — the failure would look like "the plugin ignores me".
    // The name of each kind as the manager gives it, kept from this one call: the Activity screen
    // shows it beside the counters, and asking `embedKinds()` again on every status poll would run
    // every builder each time.
    const kindLabels = {}, kindKeys = {};
    const styleable = (() => {
      const real = realKinds();
      if (real) { real.forEach((k) => { kindLabels[k.key] = k.label || k.key; if (k.labelKey) kindKeys[k.key] = { key: k.labelKey, vars: k.labelVars || null }; }); return real.map((k) => k.key); }
      KIND_META.forEach((k) => { kindLabels[k.key] = k.label; });
      return KIND_META.map((k) => k.key);
    })();
    styleable.forEach((key) => host.discord.onEmbed(key, (embed, ctx) => { captureImage(key, embed); return applyStyle(embed, key, ctx); }));
    host.logger.info(`embed styling active for ${styleable.length} embed kind(s)`);

    /**
     * A revision per saved collection, so two panels cannot silently overwrite each other.
     *
     * Both save routes take the WHOLE collection and replace it. Two admins with the panel open —
     * or one admin with two tabs, which is the common case — each loaded the same styles, edited a
     * different embed, and whoever saved second wiped the other's work with no error, no warning and
     * nothing to restore from. It is one of the few failures here with no trace at all afterwards.
     *
     * The panel sends back the revision it loaded. A mismatch is refused and says so. A request with
     * no revision is accepted unchanged, so an older panel keeps working exactly as before.
     */
    const revOf = (what) => Number(host.store.get('rev_' + what, 0)) || 0;
    const bumpRev = (what) => { host.store.set('rev_' + what, revOf(what) + 1); };
    function staleSave(what, body) {
      const sent = Number(body.rev);
      if (!Number.isFinite(sent)) return null;           // an older panel — behave as we always did
      const now = revOf(what);
      if (sent === now) return null;
      return {
        ok: false, stale: true, rev: now, code: 'stale',
        error: 'Someone else saved this first. Your changes were not saved; reload and try again.',
      };
    }

    host.routes.get('/config', (req, res) => {
      let configured = {}; try { configured = host.discord.liveEmbedImages() || {}; } catch { /* optional */ }
      res.json({
        kinds: kindsForConfig(), styles: loadStyles(), liveImages: host.store.get('liveImages', {}),
        configuredImages: configured, rev: revOf('styles'),
      });
    });
    host.routes.post('/config', (req, res) => {
      const body = req.body || {};
      const stale = staleSave('styles', body);
      if (stale) return res.json(stale);
      if (body.styles && typeof body.styles === 'object') { host.store.set('styles', body.styles); forget('styles'); bumpRev('styles'); }
      res.json({ ok: true, rev: revOf('styles') });
    });

    // ── custom live embeds: lib/live.js ──────────────────────────────────────────────────────
    const { lastSent, loadCustom, refreshCustom } = require('./lib/live').make(host, {
      S, SH, botUp, editor, fitLimits, forget, held, record, resolveModel, tokenMapForTemplate,
    });

    // ── component actions on custom embeds: lib/actions.js ───────────────────────────────────
    require('./lib/actions').make(host, {
      EPHEMERAL, S, clean, discordLang, loadCustom, loadStyles, record, reply, replyText, resolveTpl, tokenMapForTemplate,
    });

    host.routes.get('/custom', (req, res) => res.json({ items: loadCustom(), tokens: globalTokenCatalog(), rev: revOf('custom') }));
    host.routes.post('/custom', (req, res) => {
      const b = req.body || {};
      const stale = staleSave('custom', b);
      if (stale) return res.json(stale);
      if (Array.isArray(b.items)) {
        // drop message-ids for removed embeds so they can be re-created cleanly
        const keep = {}; b.items.forEach((x) => { keep[x.id] = 1; });
        const ids = host.store.get('customMsg', {}); for (const k of Object.keys(ids)) if (!keep[k]) delete ids[k];
        host.store.set('customMsg', ids);
        host.store.set('custom', b.items);
        forget('customMsg'); forget('custom');
        // A saved embed is sent on its next check whatever it compares equal to: the owner just
        // pressed Save, and "nothing changed in Discord" is not what they expect to see.
        for (const k of Object.keys(lastSent)) delete lastSent[k];
        bumpRev('custom');
      }
      res.json({ ok: true, rev: revOf('custom') });
    });
    host.routes.post('/custom/post', async (req, res) => {
      const id = (req.body || {}).id;
      const ce = loadCustom().find((x) => x.id === id);
      if (!ce) return res.status(404).json({ error: 'embed_not_found', reason: 'that embed no longer exists' });
      // Report what actually happened. `{ok:true}` regardless meant the panel said
      // "Posted ✓ — keeps updating" for an embed with no channel, one that is switched off, or one
      // the bot cannot post to — and the owner went looking in Discord for a message that was never
      // sent and never would be.
      if (!ce.channelId) return res.json({ ok: false, code: 'no_channel', error: 'no channel is set for this embed' });
      if (ce.enabled === false) return res.json({ ok: false, code: 'embed_off', error: 'this embed is switched off' });
      // Posting one by hand while the loop is switched off would put up a message that then never
      // updates, which is the one thing a live embed promises not to do.
      if (S().enabled === false) return res.json({ ok: false, code: 'plugin_off', error: 'Discord Embeds is switched off' });
      if (!S().liveEmbeds.enabled) return res.json({ ok: false, code: 'live_off', error: 'custom live embeds are switched off in Settings' });
      const out = await refreshCustom(ce, true);
      // Anything but a plain success is a failure, `undefined` included.
      if (!out || out.ok !== true) {
        return res.json({ ok: false, code: (out && out.code) || 'post_failed', detail: (out && out.detail) || '', error: (out && out.why) || 'it could not be posted' });
      }
      res.json({ ok: true });
    });

    // Expose the live server-data resolver so ANY other plugin can reuse it (host.consume('server-data')):
    //   const sd = host.consume('server-data');
    //   sd.data();                 → { token: value } snapshot (online, gameTime, topPlayer, lb_*, …)
    //   sd.resolve('Online: {online}/{max} · {gameTime}')   → filled string
    //   sd.catalog();              → [{ t, label, sample, group }] for building a token picker
    host.provide('server-data', {
      data: () => globalMapCached(),
      resolve: (tpl) => resolveTpl(tpl, tokenMapForTemplate(tpl)),
      catalog: () => globalTokenCatalog(),
    });

    host.logger.info(`styling half ready (${KIND_META.length} embed kinds + custom live embeds + server-data service)`);
  },
};
