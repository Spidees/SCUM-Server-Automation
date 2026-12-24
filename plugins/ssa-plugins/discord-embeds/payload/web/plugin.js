/* Discord Embeds: admin UI + a reusable component other plugins mount via
   SSA.consume('embed-editor').mount(container, opts). Talks to its own backend at a fixed base so it
   works no matter which plugin embeds it.

   UI shape, and why:
   • Standalone gets TABS (Editor / Templates / Sent messages). One endless page mixed three
     unrelated jobs — writing a message, managing saved layouts, and fixing something already
     posted — and made all three harder to find.
   • Formatting, emoji, data tokens and the game-DB picker live UNDER THE FIELD they apply to, not in
     one bar at the top. A global toolbar has to ask "which box did you mean?", which is exactly the
     question the user should never have to answer.
   • Embedded in another plugin (no `standalone`), it stays a compact editor: no tabs, no send, no
     history — that host has its own save button and its own page. */
(function () {
  // The manager's own client, not a hand-rolled fetch wrapper. The wrapper this replaced swallowed a
  // failure TWICE — `r.json().catch(() => ({}))` ate a body that was not JSON, and there was no
  // `.catch` on the fetch at all, so a dropped connection REJECTED with nothing to handle it — and
  // it only read `r.ok` for the STYLER half below; this half handed back the parsed body regardless
  // of status. A 401, a 500 and a genuinely empty list all arrived here as ordinary data, which is
  // how a session expiring came out the same as "there are no channels yet".
  //
  // `SSA.apiClient()` is captured HERE, at the top of the script, because `SSA.api` resolves the
  // calling plugin at CALL TIME and the SDK only knows who is asking inside a synchronous stretch it
  // started itself — a render, not a poll tick, a click or a `.then`, which is every real call in
  // this file. Both IIFEs in this file capture their own copy; they still resolve to the same
  // plugin id, since both live in the same script.
  var api = SSA.apiClient();
  // Every word an admin reads on this screen goes through the panel's translator, with the English
  // written beside the key: a language nobody has translated yet renders exactly what it renders
  // today. Each of the two IIFEs in this file binds its own `T` — they share no scope.
  var T = SSA.t;
  // One sentence for a failure, the route's own words first. Used by every catch in this file.
  function why(err) { return window.eeRefusal(err); }
  // A route's refusal in the reader's language. The backend sends a CODE — `code` on a 200 answer,
  // `error` on a refused request, which the SDK hands over as `err.code` — and keeps its English
  // only for a code this screen does not know yet. Shared by both halves of this file.
  window.eeRefusal = function (x) {
    if (!x) return T('pl.discord-embeds.noReason', 'the manager did not say why');
    var body = (x.body && typeof x.body === 'object') ? x.body : x;
    var code = String(body.code || (x instanceof Error ? x.code : body.error) || '');
    switch (code) {
      case 'no_channel': return T('pl.discord-embeds.err.noChannel', 'no channel was picked');
      case 'send_failed': return T('pl.discord-embeds.err.sendFailed', 'Discord did not accept the message');
      case 'no_message': return T('pl.discord-embeds.err.noMessage', 'no message was given');
      case 'channel_not_found': return T('pl.discord-embeds.err.channelNotFound', 'the bot cannot see that channel');
      case 'message_gone': return T('pl.discord-embeds.err.messageGone', 'that message is gone, it may have been deleted in Discord');
      case 'message_not_found': return T('pl.discord-embeds.err.messageNotFound', 'that message is not in that channel');
      case 'not_ours': return T('pl.discord-embeds.err.notOurs', 'that message was not posted by this bot, so it cannot be edited');
      case 'no_time': return T('pl.discord-embeds.err.noTime', 'no time was given');
      case 'time_past': return T('pl.discord-embeds.err.timePast', 'that time is in the past');
      case 'schedule_full': return T('pl.discord-embeds.err.scheduleFull', 'the schedule is full ({max} messages), delete one first', { max: body.max != null ? body.max : 200 });
      case 'no_name': return T('pl.discord-embeds.err.noName', 'the template has no name');
      case 'stale': return T('pl.discord-embeds.err.stale', 'Someone else saved this first. Your changes were not saved; reload and try again.');
      case 'embed_not_found': return T('pl.discord-embeds.err.embedNotFound', 'that embed no longer exists');
      case 'embed_empty': return T('pl.discord-embeds.err.embedEmpty', 'that embed has nothing in it yet');
      case 'embed_off': return T('pl.discord-embeds.err.embedOff', 'this embed is switched off');
      case 'no_editor': return T('pl.discord-embeds.err.noEditor', 'the editor half of the plugin is not loaded');
      case 'not_built': return T('pl.discord-embeds.err.notBuilt', 'the embed could not be built from what is in it');
      case 'post_failed': return body.detail
        ? T('pl.discord-embeds.err.postFailedWhy', 'Discord refused it: {why}', { why: body.detail })
        : T('pl.discord-embeds.err.postFailed', 'it could not be posted');
      case 'bot_offline': return T('pl.discord-embeds.err.botOffline', 'the Discord bot is not connected');
      case 'live_off': return T('pl.discord-embeds.err.liveOff', 'custom live embeds are switched off in {where}', { where: eeNav().settings });
      case 'too_late': return T('pl.discord-embeds.err.tooLate', 'it was later than the limit set in {where}', { where: eeNav().settings });
      case 'bad_name': return T('pl.discord-embeds.err.badName', 'that name cannot be used for a template');
    }
    if (x instanceof Error || x.status != null) return SSA.apiError(x);
    return String(body.reason || body.error || T('pl.discord-embeds.noReason', 'the manager did not say why'));
  };
  var refusal = window.eeRefusal;
  // Shared by all three tabs (they live in two separate IIFEs), so the module identifies itself the
  // same way wherever you land. Before, one tab had an <h2> and the other two had a bare paragraph,
  // which made the module look like it started and stopped depending on where you clicked.
  window.eeHead = function (tab, sub) {
    return '<div class="ee-head"><div class="ee-head-t"><span class="ee-head-m">'
      + T('pl.discord-embeds.name', 'Discord Embeds') + '</span>'
      + '<span class="ee-head-sep">/</span><span class="ee-head-s">' + tab + '</span></div>'
      + (sub ? '<p class="ee-head-p">' + sub + '</p>' : '') + '</div>';
  };
  function h(tag, props, kids) {
    var e = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === 'class') e.className = props[k];
      else if (k === 'html') e.innerHTML = props[k];
      else if (k === 'text') e.textContent = props[k];
      else if (k.slice(0, 2) === 'on' && typeof props[k] === 'function') e.addEventListener(k.slice(2), props[k]);
      else if (props[k] != null && props[k] !== false) e.setAttribute(k, props[k] === true ? '' : props[k]);
    });
    (Array.isArray(kids) ? kids : (kids != null ? [kids] : [])).forEach(function (c) { if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    // An icon button is named by aria-label; its title is the localised name, so it is that too.
    if (tag === 'button' && e.title && !e.hasAttribute('aria-label') && !e.textContent.trim()) e.setAttribute('aria-label', e.title);
    return e;
  }

  /* THE FIVE SCREEN NAMES, IN ONE PLACE.
   *
   * The pill buttons above every screen, the first-run note and every sentence that sends an owner
   * to another screen ("switched off in Settings") read these. A screen name written out a second
   * time is free to be wrong, and translated it becomes twenty wrong sentences. A FUNCTION, not a
   * table: the plugin's locale data arrives before its script runs, and a table built here would
   * still freeze whatever the reader's dictionary held at that moment. */
  window.eeNav = function () {
    return {
      editor: T('pl.discord-embeds.tab.editor', 'Embeds'),
      builtin: T('pl.discord-embeds.tab.builtin', 'Built-in Embeds'),
      custom: T('pl.discord-embeds.tab.custom', 'Custom Live Embeds'),
      activity: T('pl.discord-embeds.tab.activity', 'Activity'),
      settings: T('pl.discord-embeds.tab.settings', 'Settings'),
    };
  };
  var eeNav = window.eeNav;
  // A channel name as the history, the schedule and the activity log keep it. Older entries were
  // stored as the dropdown drew them ("#rules"), which the lists then drew as "##rules".
  window.eeChan = function (n) { var s = String(n || '').replace(/^#+/, ''); return s ? '#' + s : ''; };
  // "3 min ago" from an epoch in ms, for the status and activity lines.
  window.eeAgo = function (ms) {
    if (!ms) return '';
    var s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (s < 60) return T('pl.discord-embeds.ago.now', 'just now');
    var m = Math.floor(s / 60); if (m < 60) return T('pl.discord-embeds.ago.minutes', '{n} min ago', { n: m });
    var hr = Math.floor(m / 60); if (hr < 48) return T('pl.discord-embeds.ago.hours', '{n} h ago', { n: hr });
    return T('pl.discord-embeds.ago.days', '{n} days ago', { n: Math.floor(hr / 24) });
  };

  /* ── THE HEADER EVERY SCREEN DRAWS ──────────────────────────────────────────────────────────
   *
   * One `/status` request answers all five screens, polled every ten seconds while one of them is on
   * screen and skipped while the browser tab is hidden. The header is drawn once per screen and only
   * its words change on a poll, so a screen left open keeps the nodes it drew.
   *
   * It says the two things this plugin depends on in plain words: whether the Discord bot is there
   * (sending, live embeds and click actions wait for it) and whether the game is running (live data
   * in a message shows its last known value without it). Everything on every screen can be set up
   * with both of them down, and the header says that too. */
  var eeStat = { data: null, err: null, at: 0, req: null, fns: [], timer: null };
  function eeStatusLoad() {
    if (eeStat.req) return eeStat.req;
    eeStat.req = api('/status').then(function (s) { eeStat.data = s || {}; eeStat.err = null; eeStat.at = Date.now(); })
      .catch(function (err) { eeStat.err = why(err); })
      .then(function () { eeStat.req = null; eeStat.fns = eeStat.fns.filter(function (f) { return f.el.isConnected; }); eeStat.fns.forEach(function (f) { try { f.paint(); } catch (e) { /* one header must not stop the rest */ } }); });
    return eeStat.req;
  }
  function eeStatusTick() {
    eeStat.fns = eeStat.fns.filter(function (f) { return f.el.isConnected; });
    if (!eeStat.fns.length) { clearInterval(eeStat.timer); eeStat.timer = null; return; }
    if (document.hidden) return;
    if (!eeStat.fns.some(function (f) { return f.el.getClientRects().length; })) return;
    eeStatusLoad();
  }
  window.eeStatus = function () { return eeStat.data; };
  window.eeStatusRefresh = eeStatusLoad;
  window.eeOnStatus = function (el, paint) {
    eeStat.fns.push({ el: el, paint: paint });
    if (!eeStat.timer) eeStat.timer = setInterval(eeStatusTick, 10000);
    if (eeStat.data) paint();
  };
  /* ── THE PANEL'S PAGE, WHERE THE MANAGER HAS ONE ────────────────────────────────────────────
   *
   * The five screens are then one page: one tab strip, one status line, one notice slot and one save
   * bar with Discard. A screen with unsaved changes names itself in `eeDirty(tab, { run, discard })`
   * and the bar's Save runs every named screen's save in turn. An older manager keeps five tabs. */
  var eeKit = typeof SSA.page === 'function';
  window.eeKit = eeKit;
  var eePg = null, eeDirtyMap = {}, eeKitBlocks = false;
  window.eeDirty = function (tab, fns) {
    if (fns) eeDirtyMap[tab] = fns; else delete eeDirtyMap[tab];
    if (eePg) eePg.dirty(Object.keys(eeDirtyMap).length > 0);
  };
  function eeSaveDirty() {
    var failed = null;
    var chain = Promise.resolve(true);
    Object.keys(eeDirtyMap).forEach(function (id) {
      chain = chain.then(function (ok) {
        var f = eeDirtyMap[id];
        if (!ok || !f) return ok;
        return Promise.resolve(f.run()).then(function (r) {
          if (r === false || (r && r.ok === false)) { failed = (r && r.error) || T('pl.discord-embeds.save.failed', 'Save failed'); return false; }
          delete eeDirtyMap[id];
          return true;
        });
      });
    });
    return chain.then(function (ok) {
      return ok ? true : { ok: false, error: { reason: typeof failed === 'string' ? failed : SSA.apiError(failed) } };
    });
  }
  function eeDiscardDirty() {
    var fs = Object.keys(eeDirtyMap).map(function (id) { return eeDirtyMap[id]; });
    eeDirtyMap = {};
    fs.forEach(function (f) { try { f.discard(); } catch (e) { console.error(e); } });
  }
  // The status line and the notices of the page, from the same `/status` poll the old header read.
  function eeKitPaint() {
    var pg = eePg;
    if (!pg) return;
    var s = eeStat.data || {}, bot = s.bot || {}, c = s.counts || {}, sw = s.switches || {}, L = eeNav();
    var items = [];
    // Only a working bot and a running game are pills: when either is down, its status block says so once.
    if (bot.ready) items.push({ tone: 'ok', title: bot.tag || '', label: bot.guild && bot.guild.name
      ? T('pl.discord-embeds.stat.botOnIn', 'Bot online in {guild}', { guild: bot.guild.name }) : T('pl.discord-embeds.stat.botOn', 'Bot online') });
    if (s.serverRunning === true) items.push({ tone: 'ok', label: T('pl.discord-embeds.stat.gameOn', 'Game running') });
    if (eeStat.data) {
      items.push({ value: (c.customActive || 0) + ' / ' + (c.custom || 0), label: T('pl.discord-embeds.stat.live', 'Live embeds on'), tone: (c.customFailing || 0) > 0 ? 'bad' : null });
      items.push({ value: c.styled || 0, label: T('pl.discord-embeds.stat.styled', 'Restyled embeds') });
      items.push({ value: c.scheduled || 0, label: T('pl.discord-embeds.stat.scheduled', 'Scheduled'), tone: s.scheduler && s.scheduler.waitingForBot ? 'warn' : null });
      items.push({ value: c.failedToday || 0, label: T('pl.discord-embeds.stat.failedToday', 'Failed today'), tone: (c.failedToday || 0) > 0 ? 'bad' : null });
    }
    pg.status(items);
    pg.notice('err', 'err', eeStat.err || null, { title: T('pl.discord-embeds.stat.errTitle', 'The status above has stopped updating.'), rank: 0 });
    if (!eeKitBlocks) {
      pg.notice('bot', 'warn', eeStat.data && !bot.ready ? T('pl.discord-embeds.stat.botOffText', 'Set everything up now. Sending, live embeds and click actions wait for the bot.') : null,
        { title: T('pl.discord-embeds.stat.botOffTitle', 'The Discord bot is not connected.'), rank: 1 });
      pg.notice('game', 'info', eeStat.data && s.serverRunning === false ? T('pl.discord-embeds.stat.gameOffText', 'Live data in a message shows its last known value until it starts.') : null,
        { title: T('pl.discord-embeds.stat.gameOffTitle', 'The game server is not running.'), rank: 1 });
    }
    pg.notice('sched', 'warn', s.scheduler && s.scheduler.waitingForBot ? T('pl.discord-embeds.stat.schedWaitText', 'They go out as soon as the bot is back.') : null,
      { title: T('pl.discord-embeds.stat.schedWaitTitle', 'Scheduled messages are waiting.'), rank: 2 });
    pg.notice('liveFail', 'err', (c.customFailing || 0) > 0 ? T('pl.discord-embeds.stat.liveFailText', 'The {where} screen says which one and why.', { where: L.activity }) : null,
      { title: T('pl.discord-embeds.stat.liveFailTitle', 'A live embed is failing.'), rank: 2 });
    var paused = [];
    if (sw.styling === false) paused.push(L.builtin);
    if (sw.liveEmbeds === false) paused.push(L.custom);
    if (sw.clickActions === false) paused.push(T('pl.discord-embeds.act.heading', 'Click actions'));
    if (sw.scheduler === false) paused.push(T('pl.discord-embeds.set.scheduler', 'Scheduled messages'));
    pg.notice('paused', 'info', paused.length ? paused.join(', ') : null, { title: T('pl.discord-embeds.stat.pausedTitle', 'Switched off in {where}:', { where: L.settings }), rank: 3 });
    var fresh = !!eeStat.data && !(c.history || c.scheduled || c.templates || c.custom || c.styled);
    pg.notice('first', 'info', fresh ? [
      T('pl.discord-embeds.first.editor', 'On {screen}, write a message and send it.', { screen: L.editor }), ' ',
      T('pl.discord-embeds.first.custom', 'On {screen}, add an embed that keeps itself updated.', { screen: L.custom }), ' ',
      T('pl.discord-embeds.first.builtin', 'On {screen}, restyle the manager’s own embeds.', { screen: L.builtin }),
    ].join('') : null, { title: T('pl.discord-embeds.first.title', 'New here? Three screens to start with.'), rank: 4 });
  }
  // The one registered tab on a manager with the page: the five screens are its tabs, each drawn
  // the first time it is opened and kept, so a screen's unsaved edits survive a visit to another.
  var EE_TABS = [['embed-editor', 'pen', true], ['embed-styler', 'layers-dot'], ['embed-custom', 'refresh'], ['embed-activity', 'pulse', true], ['embed-settings', 'sliders']];
  window.eeKitRender = function (el) {
    if (!eeKit) return;
    el.innerHTML = '';
    window.eeSettingsLoad();
    var L = eeNav();
    var names = { 'embed-editor': L.editor, 'embed-styler': L.builtin, 'embed-custom': L.custom, 'embed-activity': L.activity, 'embed-settings': L.settings };
    var at = /^#plugins\/p\/discord-embeds\/([a-z-]+)/.exec(location.hash || '');
    var active = at && names[at[1]] ? at[1] : 'embed-editor';
    var panes = {};
    eeDirtyMap = {};
    var pg = SSA.page(el, {
      route: true,
      intro: T('pl.discord-embeds.intro', 'Write and send Discord messages, restyle the manager’s own embeds and keep live embeds updated.'),
      tabs: EE_TABS.map(function (t) { return { id: t[0], label: names[t[0]], icon: t[1], readOnly: !!t[2] }; }),
      active: active,
      onTab: function (id) { show(id); },
      save: { run: eeSaveDirty, discard: eeDiscardDirty },
    });
    eePg = pg;
    // The bot and the game, each said once by the panel's own status block.
    var statusFn = (SSA.ui && typeof SSA.ui.status === 'function') ? SSA.ui.status
      : (typeof SSA.statusBlock === 'function' ? SSA.statusBlock : null);
    eeKitBlocks = typeof statusFn === 'function';
    if (eeKitBlocks) {
      pg.body.appendChild(statusFn({ needs: ['discord'], text: { discord: T('pl.discord-embeds.stat.botOffText', 'Set everything up now. Sending, live embeds and click actions wait for the bot.') } }).el);
      pg.body.appendChild(statusFn({ needs: ['server'], text: { server: T('pl.discord-embeds.stat.gameOffText', 'Live data in a message shows its last known value until it starts.') } }).el);
    }
    function show(id) {
      if (!names[id]) id = 'embed-editor';
      Object.keys(panes).forEach(function (k) { panes[k].hidden = k !== id; });
      if (panes[id]) return;
      var p = h('div', { class: 'ee-pane' });
      panes[id] = p;
      pg.body.appendChild(p);
      // The editor draws its own three views; the page's intro already says what it is for.
      if (id === 'embed-editor') buildEditor(p, { standalone: true });
      else drawScreen(id, p, 0);
    }
    // The other four screens are the styler half's, further down this same file: a page drawn while
    // this file is still loading waits the moment it takes to get there.
    function drawScreen(id, p, n) {
      var S = window.eeScreens;
      if (S && S[id]) S[id](p);
      else if (n < 100) setTimeout(function () { drawScreen(id, p, n + 1); }, 20);
    }
    show(active);
    window.eeOnStatus(pg.el, eeKitPaint);
    eeStatusLoad();
  };
  window.eeTop = function (tabTitle, sub) {
    // Inside the page the frame says the plugin and the tab; a screen keeps only its own lead.
    if (eeKit && eePg) return sub ? h('p', { class: 'ee-head-p ee-kitlead', html: sub }) : h('div', { hidden: '' });
    var wrap = h('div', { class: 'ee-top' });
    wrap.innerHTML = eeHead(tabTitle, sub);
    var bar = h('div', { class: 'ee-statbar', role: 'status' });
    var notes = h('div', { class: 'ee-topnotes' });
    var first = h('div', { class: 'ee-firstrun' });
    wrap.appendChild(bar); wrap.appendChild(notes); wrap.appendChild(first);
    // The pieces are made once and only their text and classes move.
    var pill = function () { var p = h('span', { class: 'ee-pill' }, [h('span', { class: 'ee-dot' }), h('span', { class: 'ee-pill-t' })]); bar.appendChild(p); return p; };
    var badge = function () { var b = h('span', { class: 'ee-stat' }, [h('b', {}), h('span', {})]); bar.appendChild(b); return b; };
    var botP = pill(), gameP = pill(), liveB = badge(), styledB = badge(), schedB = badge(), failB = badge();
    function setPill(p, ok, text, title) {
      p.className = 'ee-pill ' + (ok ? 'ok' : 'off');
      var t = p.querySelector('.ee-pill-t'); if (t.textContent !== text) t.textContent = text;
      if (title) p.title = title; else p.removeAttribute('title');
    }
    function setBadge(b, v, label, warn) {
      b.className = 'ee-stat' + (warn ? ' warn' : '');
      var vb = b.firstChild, lb = b.lastChild;
      if (vb.textContent !== String(v)) vb.textContent = String(v);
      if (lb.textContent !== label) lb.textContent = label;
    }
    function note(cls, title, text) { return h('div', { class: cls }, [h('b', {}, title), ' ', text]); }
    var lastNotes = null, lastFirst = null;
    function paint() {
      var s = eeStat.data || {};
      var bot = s.bot || {};
      var c = s.counts || {};
      var sw = s.switches || {};
      var L = eeNav();
      setPill(botP, !!bot.ready, bot.ready
        ? (bot.guild && bot.guild.name ? T('pl.discord-embeds.stat.botOnIn', 'Bot online in {guild}', { guild: bot.guild.name }) : T('pl.discord-embeds.stat.botOn', 'Bot online'))
        : T('pl.discord-embeds.stat.botOff', 'Bot offline'), bot.tag || '');
      setPill(gameP, s.serverRunning === true, s.serverRunning === true ? T('pl.discord-embeds.stat.gameOn', 'Game running')
        : (s.serverRunning === false ? T('pl.discord-embeds.stat.gameOff', 'Game stopped') : T('pl.discord-embeds.stat.gameUnknown', 'Game state unknown')));
      setBadge(liveB, (c.customActive || 0) + ' / ' + (c.custom || 0), T('pl.discord-embeds.stat.live', 'Live embeds on'), (c.customFailing || 0) > 0);
      setBadge(styledB, c.styled || 0, T('pl.discord-embeds.stat.styled', 'Restyled embeds'));
      setBadge(schedB, c.scheduled || 0, T('pl.discord-embeds.stat.scheduled', 'Scheduled'), !!(s.scheduler && s.scheduler.waitingForBot));
      setBadge(failB, c.failedToday || 0, T('pl.discord-embeds.stat.failedToday', 'Failed today'), (c.failedToday || 0) > 0);
      // The notes are rebuilt only when what they say changes.
      var paused = [];
      if (sw.styling === false) paused.push(L.builtin);
      if (sw.liveEmbeds === false) paused.push(L.custom);
      if (sw.clickActions === false) paused.push(T('pl.discord-embeds.act.heading', 'Click actions'));
      if (sw.scheduler === false) paused.push(T('pl.discord-embeds.set.scheduler', 'Scheduled messages'));
      var key = JSON.stringify([eeStat.err, !!eeStat.data, bot.ready, s.serverRunning, paused, !!(s.scheduler && s.scheduler.waitingForBot), c.customFailing || 0]);
      if (key !== lastNotes) {
        lastNotes = key;
        notes.innerHTML = '';
        if (eeStat.err) notes.appendChild(note('ee-note-err', T('pl.discord-embeds.stat.errTitle', 'The status above has stopped updating.'), eeStat.err));
        if (eeStat.data && !bot.ready) notes.appendChild(note('ee-note-off', T('pl.discord-embeds.stat.botOffTitle', 'The Discord bot is not connected.'),
          T('pl.discord-embeds.stat.botOffText', 'Set everything up now. Sending, live embeds and click actions wait for the bot.')));
        if (eeStat.data && s.serverRunning === false) notes.appendChild(note('ee-note-off', T('pl.discord-embeds.stat.gameOffTitle', 'The game server is not running.'),
          T('pl.discord-embeds.stat.gameOffText', 'Live data in a message shows its last known value until it starts.')));
        if (s.scheduler && s.scheduler.waitingForBot) notes.appendChild(note('ee-note-off', T('pl.discord-embeds.stat.schedWaitTitle', 'Scheduled messages are waiting.'),
          T('pl.discord-embeds.stat.schedWaitText', 'They go out as soon as the bot is back.')));
        if ((c.customFailing || 0) > 0) notes.appendChild(note('ee-note-err', T('pl.discord-embeds.stat.liveFailTitle', 'A live embed is failing.'),
          T('pl.discord-embeds.stat.liveFailText', 'The {where} screen says which one and why.', { where: L.activity })));
        if (paused.length) notes.appendChild(note('ee-note-off', T('pl.discord-embeds.stat.pausedTitle', 'Switched off in {where}:', { where: L.settings }), paused.join(', ')));
      }
      // First run: nothing sent, booked, saved, styled or live yet. Names the screens worth a visit.
      var fresh = !!eeStat.data && !(c.history || c.scheduled || c.templates || c.custom || c.styled);
      if (fresh !== lastFirst) {
        lastFirst = fresh;
        first.innerHTML = '';
        if (fresh) {
          first.appendChild(h('div', { class: 'ee-note-off' }, [
            h('b', {}, T('pl.discord-embeds.first.title', 'New here? Three screens to start with.')), ' ',
            T('pl.discord-embeds.first.editor', 'On {screen}, write a message and send it.', { screen: L.editor }), ' ',
            T('pl.discord-embeds.first.custom', 'On {screen}, add an embed that keeps itself updated.', { screen: L.custom }), ' ',
            T('pl.discord-embeds.first.builtin', 'On {screen}, restyle the manager’s own embeds.', { screen: L.builtin }),
          ]));
        }
      }
    }
    window.eeOnStatus(wrap, paint);
    eeStatusLoad();
    return wrap;
  };

  // The plugin's settings, asked once and shared by every screen (the editor's default channel,
  // the Settings screen itself). A failed read answers null and is asked again next time.
  var eeSet = { data: null, req: null };
  window.eeSettingsLoad = function (force) {
    if (eeSet.data && !force) return Promise.resolve(eeSet.data);
    if (!eeSet.req) {
      eeSet.req = api('/settings').then(function (r) { eeSet.req = null; eeSet.data = (r && r.settings) || null; return eeSet.data; })
        .catch(function () { eeSet.req = null; return null; });
    }
    return eeSet.req;
  };
  window.eeSettingsSet = function (st) { eeSet.data = st || null; };

  /* ── TICKS AND BULK ACTIONS, ONE WAY FOR EVERY LIST ──────────────────────────────────────────
   *
   * A list that can run to a hundred entries gets a tick column, "Tick all shown" (what the search
   * and the filters leave), and buttons that act on the ticks. ⚠ A BULK ACTION ACTS ON THE TICKS AT
   * THE PRESS: the ids are copied the moment the button is pressed, before any confirmation, so a
   * poll that redraws the list while the question is open cannot change what the answer applies to.
   * Ticks for rows that are gone are dropped on the next redraw. */
  window.eeBulk = function (o) {
    var ticks = {};
    var count = h('span', { class: 'ee-bulk-n' });
    var btns = [];
    var allBtn = h('button', { type: 'button', class: 'ee-btn xs' }, T('pl.discord-embeds.bulk.tickAll', 'Tick all shown'));
    var noneBtn = h('button', { type: 'button', class: 'ee-btn xs' }, T('pl.discord-embeds.bulk.clear', 'Clear ticks'));
    var bar = h('div', { class: 'ee-bulk' }, [count, allBtn, noneBtn]);
    function list() { return Object.keys(ticks).filter(function (k) { return ticks[k]; }); }
    function paint() {
      var n = list().length;
      var txt = T('pl.discord-embeds.bulk.count', '{n} ticked', { n: n });
      if (count.textContent !== txt) count.textContent = txt;
      btns.forEach(function (b) { b.disabled = !n; });
      noneBtn.disabled = !n;
      bar.classList.toggle('has', n > 0);
    }
    (o.actions || []).forEach(function (a) {
      var b = h('button', { type: 'button', class: 'ee-btn xs' + (a.danger ? ' danger' : '') }, a.label);
      b.addEventListener('click', function () {
        var ids = list();                      // copied NOW, before any question is asked
        if (!ids.length) return;
        Promise.resolve(a.run(ids.slice())).then(function (done) {
          if (done === false) return;          // cancelled: the ticks stay
          ids.forEach(function (id) { delete ticks[id]; });
          paint();
          if (o.onChange) o.onChange();
        });
      });
      btns.push(b); bar.appendChild(b);
    });
    allBtn.addEventListener('click', function () { (o.shown() || []).forEach(function (r) { ticks[String(o.idOf(r))] = true; }); paint(); if (o.onChange) o.onChange(); });
    noneBtn.addEventListener('click', function () { ticks = {}; paint(); if (o.onChange) o.onChange(); });
    paint();
    return {
      bar: bar,
      ticked: list,
      has: function (id) { return !!ticks[String(id)]; },
      prune: function (rows) { var keep = {}; (rows || []).forEach(function (r) { keep[String(o.idOf(r))] = 1; }); Object.keys(ticks).forEach(function (k) { if (!keep[k]) delete ticks[k]; }); paint(); },
      column: function () {
        return { key: '_tick', label: '', thClass: 'ee-tickcol', tdClass: 'ee-tickcol', render: function (r) {
          var id = String(o.idOf(r));
          var c = h('input', { type: 'checkbox', 'aria-label': T('pl.discord-embeds.bulk.tick', 'Tick'), checked: ticks[id] ? true : null });
          c.addEventListener('change', function () { if (c.checked) ticks[id] = true; else delete ticks[id]; paint(); });
          // The label is the hit area, so a finger does not have to find a 13px box.
          return h('label', { class: 'ee-tick' }, [c]);
        } };
      },
    };
  };
  /** The rows a table's own search box leaves, for "Tick all shown". */
  window.eeShown = function (rows, table, text) {
    var q = table && table.search ? String(table.search.value || '').trim().toLowerCase() : '';
    return q ? rows.filter(function (r) { return String(text(r) || '').toLowerCase().indexOf(q) >= 0; }) : rows;
  };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function defaultModel() {
    return { title: '', url: '', description: '', color: '#ff6a1a',
      author: { name: '', url: '', icon_url: '' }, thumbnail: { url: '' }, image: { url: '' },
      footer: { text: '', icon_url: '' }, timestamp: false, fields: [], buttons: [],
      content: '',            // plain text above the embed (pings live here)
      extraEmbeds: [],        // embeds 2..10 (Discord allows ten per message)
      selects: [] };          // select menus, each taking a whole component row
  }

  // A FUNCTION rather than a table, like every label list in this file: it is read when the control
  // is drawn, so the dictionary the panel has loaded by then is the one that answers. A table built
  // at script load freezes whatever was known before the panel booted, which is English.
  function styles() {
    return [['1', T('pl.discord-embeds.style.primary', 'Primary (blurple)')],
      ['2', T('pl.discord-embeds.style.secondary', 'Secondary (grey)')],
      ['3', T('pl.discord-embeds.style.success', 'Success (green)')],
      ['4', T('pl.discord-embeds.style.danger', 'Danger (red)')],
      ['5', T('pl.discord-embeds.style.link', 'Link (URL)')]];
  }
  // Everything the game DB can be searched by. The picker used to query only `items`, so vehicles,
  // animals and the rest were simply unreachable from the editor. The ids are the wire; the word
  // beside each one is spelled out separately so no translation key is ever computed.
  var DOMAINS = ['items', 'tradeables', 'vehicles', 'animals', 'zombies', 'npcs', 'building'];
  function domainLabel(d) {
    if (d === 'items') return T('pl.discord-embeds.domain.items', 'Items');
    if (d === 'tradeables') return T('pl.discord-embeds.domain.tradeables', 'Tradeables');
    if (d === 'vehicles') return T('pl.discord-embeds.domain.vehicles', 'Vehicles');
    if (d === 'animals') return T('pl.discord-embeds.domain.animals', 'Animals');
    if (d === 'zombies') return T('pl.discord-embeds.domain.zombies', 'Zombies');
    if (d === 'npcs') return T('pl.discord-embeds.domain.npcs', 'NPCs');
    if (d === 'building') return T('pl.discord-embeds.domain.building', 'Building');
    return d;
  }

  // ── Discord-flavoured markdown, for the preview ──────────────────────────────
  // A small subset renderer rather than a markdown library: it only has to show what Discord itself
  // shows. Everything is escaped FIRST, so a pasted embed can never inject HTML into the panel.
  function mdToHtml(src) {
    var NL = String.fromCharCode(10);
    var t = esc(String(src == null ? '' : src));
    // Fenced code first — nothing inside it may be formatted, so each block is parked behind a
    // placeholder no later rule can match, and restored at the very end.
    var blocks = [];
    var park = function (html) { blocks.push(html); return '␟b' + (blocks.length - 1) + '␟'; };
    t = t.replace(/```(\w+)?\r?\n?([\s\S]*?)```/g, function (_m, lang, code) {
      return park('<pre class="ee-code">' + code.replace(/\s+$/, '') + '</pre>');
    });
    t = t.replace(/`([^`\r\n]+)`/g, function (_m, code) { return park('<code class="ee-inline">' + code + '</code>'); });
    // Discord timestamps render as a real local time — that is the point of using them.
    t = t.replace(/&lt;t:(\d+)(?::([tTdDfFR]))?&gt;/g, function (_m, unix) {
      var d = new Date(Number(unix) * 1000);
      return '<span class="ee-ts">' + (isNaN(d.getTime()) ? '?' : d.toLocaleString(SSA.lang())) + '</span>';
    });
    t = t.replace(/&lt;a?:(\w+):(\d+)&gt;/g, '<span class="ee-emojitok" title=":$1:">:$1:</span>');
    t = t.replace(/&lt;@&amp;(\d+)&gt;/g, '<span class="ee-mention">@role</span>');
    t = t.replace(/&lt;@!?(\d+)&gt;/g, '<span class="ee-mention">@user</span>');
    t = t.replace(/&lt;#(\d+)&gt;/g, '<span class="ee-mention">#channel</span>');
    t = t.replace(/(^|\s)(@everyone|@here)\b/g, '$1<span class="ee-mention">$2</span>');
    t = t.replace(/^###\s+(.*)$/gm, '<div class="ee-h3">$1</div>')
         .replace(/^##\s+(.*)$/gm, '<div class="ee-h2">$1</div>')
         .replace(/^#\s+(.*)$/gm, '<div class="ee-h1">$1</div>');
    t = t.replace(/^&gt;\s?(.*)$/gm, '<div class="ee-quote">$1</div>');
    t = t.replace(/^[-*]\s+(.*)$/gm, '<div class="ee-li">• $1</div>');
      // Tappable, not hover-only. A touch screen has no hover, so a spoiler in the preview could
      // never be read on a phone at all — the preview claimed to show what Discord shows and then
      // permanently hid part of it. The reveal class is toggled by the delegated handler below.
    t = t.replace(/\|\|([\s\S]+?)\|\|/g, '<span class="ee-spoiler" role="button" tabindex="0">$1</span>');
    t = t.replace(/\*\*\*([\s\S]+?)\*\*\*/g, '<b><i>$1</i></b>')
         .replace(/\*\*([\s\S]+?)\*\*/g, '<b>$1</b>')
         .replace(/(^|[^*])\*([^*\r\n]+)\*/g, '$1<i>$2</i>')
         .replace(/__([\s\S]+?)__/g, '<u>$1</u>')
         .replace(/_([^_\r\n]+)_/g, '<i>$1</i>')
         .replace(/~~([\s\S]+?)~~/g, '<s>$1</s>');
    t = t.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a class="ee-link" href="$2" target="_blank" rel="noopener">$1</a>');
    t = t.replace(/␟b(\d+)␟/g, function (_m, i) { return blocks[Number(i)]; });
    return t.split(NL).join('<br>');
  }

  // Discord's own size limits. Nothing warned about these before, so an over-long embed was simply
  // rejected at send time with no clue which part was to blame.
  // Discord's own limits. `total` is per MESSAGE — every embed in it added together — and `rows`
  // is the five component rows a message gets, where a select menu costs a whole row and
  // buttons pack five to a row.
  var LIMITS = { title: 256, description: 4096, fieldName: 256, fieldValue: 1024, footer: 2048, author: 256,
    content: 2000, total: 6000, fields: 25, embeds: 10, rows: 5, buttonLabel: 80,
    selectPlaceholder: 150, optionLabel: 100, optionDescription: 100, options: 25 };

  // What the bot stamps on EVERY embed it sends. Module state, not per-editor: the Built-in Embeds
  // tab rebuilds its editor on every kind you click, and a per-instance copy meant one HTTP request
  // per click and a preview that was briefly wrong each time.
  var brandFooter = { text: '', icon_url: '' };
  var brandingReq = null;
  function withBranding(then) {
    if (brandFooter.text) { then(); return; }
    if (!brandingReq) brandingReq = api('/branding');
    brandingReq.then(function (b) {
      if (b && b.text) brandFooter = { text: b.text, icon_url: b.icon_url || '' };
      then();
    }).catch(function () {
      // Decorative only — the preview simply shows no footer until this succeeds. Forget the
      // request rather than cache the rejection, so the NEXT editor mount tries again instead of
      // failing silently for the rest of the session over one dropped request.
      brandingReq = null;
      then();
    });
  }

  // ── one token refresh for every editor on the page ──────────────────────────
  // Each editor re-fetches /tokens so its preview carries the server's current numbers. That used to
  // be a timer per editor, de-duplicated on the container — but opening a tab builds a NEW container
  // every time, so every visit added a timer that outlived the tab and kept asking the server for
  // the whole token catalogue for as long as the panel stayed open. Now there is ONE timer: it
  // refreshes the editors still on the page, forgets the ones that are not, stops when none are
  // left, and skips a round while the browser tab is hidden. Keyed by container, because setValue
  // rebuilds an editor into the same one.
  var eeTokenWatch = [];
  var eeTokTimer = null;
  function eeTokenRound() {
    eeTokenWatch = eeTokenWatch.filter(function (w) { return w.container.isConnected; });
    if (!eeTokenWatch.length) { clearInterval(eeTokTimer); eeTokTimer = null; return; }
    if (document.hidden) return;
    // An editor on a tab the panel has switched away from is still in the document, only not drawn:
    // it has no box, and it is asked again once it is on screen.
    eeTokenWatch.forEach(function (w) { if (w.container.getClientRects().length) w.load(); });
  }
  function eeWatchTokens(container, load) {
    eeTokenWatch = eeTokenWatch.filter(function (w) { return w.container !== container; });
    eeTokenWatch.push({ container: container, load: load });
    if (!eeTokTimer) eeTokTimer = setInterval(eeTokenRound, 20000);
  }

  function buildEditor(container, opts) {
    opts = opts || {};
    var model = opts.value ? Object.assign(defaultModel(), clone(opts.value)) : defaultModel();
    container.innerHTML = '';
    container.classList.add('ee-root');
    // Delegated once on the root: the preview is rebuilt on every keystroke, so a listener
    // attached to a spoiler span would be thrown away with it.
    container.addEventListener('click', function (ev) {
      var sp = ev.target && ev.target.closest && ev.target.closest('.ee-spoiler');
      if (sp) sp.classList.toggle('revealed');
    });

    // Live data. Two sources, merged: whatever the HOST plugin knows about its own events (a
    // kill's weapon, a rental's price — only it can know those), plus the server-wide catalog the
    // EDITOR fetches for everyone. A plugin that mounts this gets live tokens for free instead of
    // wiring its own picker, and the editor resolves them itself when it sends.
    var tokens = Array.isArray(opts.tokens) ? opts.tokens.slice() : [];
    var sampleMap = {};
    function indexTokens() {
      sampleMap = {};
      tokens.forEach(function (tk) { if (tk && tk.t) sampleMap[tk.t] = tk.sample != null ? String(tk.sample) : ''; });
    }
    indexTokens();
    var tokensReady = false, tokensLoadErr = null;
    // Re-fetched, not fetched once: the samples carry the server's CURRENT numbers, so a preview
    // left open would otherwise keep showing the online count from when the tab was opened.
    //
    // A failure here is deliberately NOT surfaced as a blocking error: `tokens` keeps whatever it
    // already had (a host's own tokens, or an earlier successful fetch), so the editor stays fully
    // usable — this only means the {token} picker's live samples stop refreshing. `tokensLoadErr`
    // is what lets the picker itself say so, rather than reading a stale or empty list as "that's
    // everything there is".
    function loadTokens() {
      return api('/tokens').then(function (list) {
        tokensReady = true; tokensLoadErr = null;
        if (!Array.isArray(list) || !list.length) return;
        var byName = {};
        tokens.forEach(function (t) { if (t && t.t) byName[t.t] = t; });
        list.forEach(function (t) {
          if (!t || !t.t) return;
          // A host token of the same name wins on LABEL (it is the more specific one), but a live
          // value still refreshes the sample — otherwise the preview shows an invented number.
          if (byName[t.t]) { if (t.live) { byName[t.t].sample = t.sample; byName[t.t].live = true; } return; }
          tokens.push(t);
        });
        indexTokens();
        renderPreview();
      }).catch(function (err) { tokensReady = true; tokensLoadErr = why(err); });
    }
    loadTokens();
    eeWatchTokens(container, loadTokens);

    // ── live-preview resolver ───────────────────────────────────────────────────
    // {token} → sample value, plus the item helpers {img:CODE} / {itemName:CODE}, looked up from the
    // game DB async and cached so the preview shows the real image/name instead of literal text.
    var _itemCache = {};
    function _itemLookup(code, key) {
      code = String(code).trim(); var ck = key + ':' + code;
      if (_itemCache[ck] !== undefined) return _itemCache[ck];
      _itemCache[ck] = '';
      var ask = typeof SSA.searchItems === 'function' ? SSA.searchItems(code, { domain: 'all' }) // the reader's language
        : fetch('/api/public/items?domain=all&q=' + encodeURIComponent(code), { credentials: 'same-origin' })
          .then(function (r) { return r.json(); }).then(function (d) { return (d && d.items) || []; });
      ask.then(function (items) { items = items || []; var hit = null;
          for (var i = 0; i < items.length; i++) { if ((items[i].code || items[i].id || items[i].name) === code) { hit = items[i]; break; } }
          if (!hit) hit = items[0];
          _itemCache[ck] = hit ? (key === 'img' ? (hit.image || '') : (hit.name || code)) : (key === 'img' ? '' : code);
          renderPreview();
        }).catch(function () {});
      return '';
    }
    function rs(s) {
      return String(s == null ? '' : s)
        .replace(/\{img:([^}]+)\}/g, function (_m, code) { return _itemLookup(code, 'img'); })
        .replace(/\{itemName:([^}]+)\}/g, function (_m, code) { return _itemLookup(code, 'name') || String(code).trim(); })
        // `[\w.]` and not `\w`: dotted tokens like {location.x} are offered by the picker, so the
        // preview has to recognise them too — otherwise the box says "{location.x}" and the message
        // says "148230", and the preview is lying about the one thing it exists to show.
        .replace(/\{([\w.]+)\}/g, function (mm, k) { return (k in sampleMap) ? sampleMap[k] : mm; });
    }

    function changed() {
      renderPreview(); renderLimits(); pushUndo();
      if (typeof opts.onChange === 'function') { try { opts.onChange(clone(model)); } catch (e) {} }
    }

    // ── one shared popover ──────────────────────────────────────────────────────
    // Emoji, tokens and the game-DB picker all borrow it, anchored to the button that opened it and
    // remembering which input to write into. One popover instead of three permanent panels keeps the
    // form short, and insertion is never ambiguous.
    var pop = h('div', { class: 'ee-pop', hidden: true });
    var popBody = h('div', { class: 'ee-pop-body' });
    pop.appendChild(h('button', { class: 'ee-pop-x', type: 'button', title: T('pl.discord-embeds.tip.close', 'Close'), onclick: function () { closePop(); } }, '×'));
    pop.appendChild(popBody);
    container.appendChild(pop);
    var popFor = null, popKind = null;
    function closePop() { pop.hidden = true; popFor = null; popKind = null; }
    document.addEventListener('mousedown', function (e) {
      if (pop.hidden) return;
      if (pop.contains(e.target) || (e.target.closest && e.target.closest('.ee-tool'))) return;
      closePop();
    });
    function openPop(kind, anchor, input, build) {
      if (!pop.hidden && popKind === kind && popFor === input) return closePop();   // the same button closes it
      popKind = kind; popFor = input;
      popBody.innerHTML = '';
      popBody.appendChild(build(input));
      pop.hidden = false;
      // Positioned in container coordinates and clamped, so it can't hang off the panel edge.
      var cr = container.getBoundingClientRect(), ar = anchor.getBoundingClientRect();
      pop.style.left = Math.max(4, Math.min(ar.left - cr.left, container.clientWidth - pop.offsetWidth - 4)) + 'px';
      pop.style.top = (ar.bottom - cr.top + 6) + 'px';
    }

    // Insert text into a SPECIFIC input at its caret.
    function insertInto(x, text) {
      if (!x) return;
      var v = x.value || '';
      var s = x.selectionStart != null ? x.selectionStart : v.length;
      var e = x.selectionEnd != null ? x.selectionEnd : s;
      x.value = v.slice(0, s) + text + v.slice(e);
      x.focus(); try { x.setSelectionRange(s + text.length, s + text.length); } catch (_) {}
      x.dispatchEvent(new Event('input', { bubbles: true }));
    }
    // Wrap the selection, or drop the markers in with the caret between them. `line` prefixes each
    // touched line instead (quotes, lists, headings).
    function wrapIn(x, before, after, line) {
      if (!x) return;
      var NL = String.fromCharCode(10);
      var v = x.value || '';
      var s0 = x.selectionStart != null ? x.selectionStart : v.length;
      var e0 = x.selectionEnd != null ? x.selectionEnd : s0;
      var sel = v.slice(s0, e0), out, caret;
      if (line) {
        var from = v.lastIndexOf(NL, s0 - 1) + 1;
        var body = v.slice(from, e0) || sel;
        var pre = body.split(NL).map(function (l) { return before + l; }).join(NL);
        out = v.slice(0, from) + pre + v.slice(e0);
        caret = from + pre.length;
      } else {
        out = v.slice(0, s0) + before + sel + after + v.slice(e0);
        caret = sel ? s0 + before.length + sel.length + after.length : s0 + before.length;
      }
      x.value = out;
      x.focus(); try { x.setSelectionRange(caret, caret); } catch (_) {}
      x.dispatchEvent(new Event('input', { bubbles: true }));
    }

    // ── emoji ───────────────────────────────────────────────────────────────────
    // The standard set is GENERATED from Unicode ranges rather than hand-listed: a curated handful
    // is not "all the emoji", and a hand-list goes stale. Codepoints are filtered through
    // Emoji_Presentation, which drops the unassigned holes inside those blocks.
    var EMOJI_RANGES = {
      Smileys: [[0x1F600, 0x1F64F], [0x1F910, 0x1F93A], [0x1F970, 0x1F97A]],
      People: [[0x1F466, 0x1F487], [0x1F9D0, 0x1F9DF], [0x1F44A, 0x1F450]],
      Animals: [[0x1F400, 0x1F43F], [0x1F980, 0x1F9AE], [0x1F330, 0x1F344]],
      Food: [[0x1F345, 0x1F37F], [0x1F950, 0x1F96F]],
      Travel: [[0x1F680, 0x1F6C5], [0x1F30D, 0x1F32C]],
      Activity: [[0x1F3A0, 0x1F3F0], [0x1F93B, 0x1F94F]],
      Objects: [[0x1F4A0, 0x1F4FF], [0x1F526, 0x1F53D], [0x1F6E0, 0x1F6F9]],
      Symbols: [[0x2600, 0x27BF], [0x1F500, 0x1F525], [0x2B00, 0x2BFF]],
    };
    var _std = null;
    function standardEmoji() {
      if (_std) return _std;
      _std = {};
      var canTest = true;
      try { new RegExp('\\p{Emoji_Presentation}', 'u'); } catch (e) { canTest = false; }
      var re = canTest ? new RegExp('\\p{Emoji_Presentation}', 'u') : null;
      Object.keys(EMOJI_RANGES).forEach(function (cat) {
        var out = [];
        EMOJI_RANGES[cat].forEach(function (r) {
          for (var c = r[0]; c <= r[1]; c++) {
            var ch = String.fromCodePoint(c);
            // Without Unicode property escapes (very old browsers) take the range as-is rather than
            // show nothing at all.
            if (!re || re.test(ch)) out.push(ch);
          }
        });
        _std[cat] = out;
      });
      return _std;
    }
    // The category keys above are the identifiers the grid is built from; this is the word beside
    // them. Spelled out one by one so no key is computed — a computed key is invisible to the
    // checker, and every translation of it is then reported as a key nothing asks for.
    function emojiCat(c) {
      if (c === 'Smileys') return T('pl.discord-embeds.emoji.smileys', 'Smileys');
      if (c === 'People') return T('pl.discord-embeds.emoji.people', 'People');
      if (c === 'Animals') return T('pl.discord-embeds.emoji.animals', 'Animals');
      if (c === 'Food') return T('pl.discord-embeds.emoji.food', 'Food');
      if (c === 'Travel') return T('pl.discord-embeds.emoji.travel', 'Travel');
      if (c === 'Activity') return T('pl.discord-embeds.emoji.activity', 'Activity');
      if (c === 'Objects') return T('pl.discord-embeds.emoji.objects', 'Objects');
      if (c === 'Symbols') return T('pl.discord-embeds.emoji.symbols', 'Symbols');
      return c;
    }

    var _custom = null, _customErr = null;
    function emojiPop(input) {
      var wrap = h('div', {});
      var tabs = h('div', { class: 'ee-chips' });
      var body = h('div', {});
      var mode = 'std';
      var cat = 'Smileys';
      var search = h('input', { type: 'text', placeholder: T('pl.discord-embeds.ph.search', 'Search…'), class: 'ee-popsearch' });

      function drawStd() {
        body.innerHTML = '';
        var std = standardEmoji();
        var cats = h('div', { class: 'ee-chips' });
        Object.keys(std).forEach(function (c) {
          cats.appendChild(h('button', { class: 'ee-chip' + (c === cat ? ' active' : ''), type: 'button',
            onclick: function () { cat = c; drawStd(); } }, emojiCat(c)));
        });
        body.appendChild(cats);
        var grid = h('div', { class: 'ee-emogrid' });
        std[cat].forEach(function (e) {
          grid.appendChild(h('button', { class: 'ee-emo', type: 'button', onclick: function () { insertInto(input, e); } }, e));
        });
        body.appendChild(grid);
        body.appendChild(h('div', { class: 'ee-empty' },
          T('pl.discord-embeds.emoji.count', '{n} in {cat}', { n: std[cat].length, cat: emojiCat(cat) })));
      }

      function drawCustom() {
        body.innerHTML = '';
        body.appendChild(search);
        var grid = h('div', { class: 'ee-emogrid' });
        var q = search.value.trim().toLowerCase();
        var list = (_custom || []).filter(function (c) { return !q || c.name.toLowerCase().indexOf(q) >= 0; });
        list.forEach(function (c) {
          var b = h('button', { class: 'ee-emo', type: 'button', title: ':' + c.name + ':', onclick: function () { insertInto(input, c.text); } });
          if (c.url) b.appendChild(h('img', { src: c.url, alt: c.name })); else b.textContent = ':' + c.name + ':';
          grid.appendChild(b);
        });
        body.appendChild(grid);
        // A load that failed must not read as "this Discord server simply has none" — that is a
        // fact about the SERVER, and the truth here is about the REQUEST.
        if (!list.length) {
          body.appendChild(h('div', { class: 'ee-empty' }, _custom === null ? T('pl.discord-embeds.loading', 'Loading…')
            : _customErr ? T('pl.discord-embeds.emoji.loadFailed', 'Could not load custom emoji — {why}', { why: _customErr })
              : (q ? T('pl.discord-embeds.noMatch', 'Nothing matches.')
                : T('pl.discord-embeds.emoji.none', 'This Discord server has no custom emoji.'))));
        }
      }

      function draw() {
        tabs.innerHTML = '';
        [['std', T('pl.discord-embeds.emoji.discord', 'Discord')],
          ['srv', T('pl.discord-embeds.emoji.server', 'Server emoji')]].forEach(function (t) {
          tabs.appendChild(h('button', { class: 'ee-chip' + (mode === t[0] ? ' active' : ''), type: 'button',
            onclick: function () { mode = t[0]; draw(); } }, t[1]));
        });
        if (mode === 'std') drawStd(); else drawCustom();
      }
      search.addEventListener('input', function () { if (mode === 'srv') drawCustom(); });
      if (_custom === null) {
        api('/emojis').then(function (l) {
          _custom = Array.isArray(l) ? l : []; _customErr = null;
          if (mode === 'srv') drawCustom();
        }).catch(function (err) {
          // Land on an empty (rather than still-null) list so the grid stops saying "Loading…"
          // forever, and keep the reason so drawCustom() can say what actually happened.
          _custom = []; _customErr = why(err);
          if (mode === 'srv') drawCustom();
        });
      }
      draw();
      wrap.appendChild(tabs);
      wrap.appendChild(body);
      return wrap;
    }

    // ── live data ───────────────────────────────────────────────────────────────
    // Wide two-column list with its own search and group chips: the catalog runs to dozens of
    // entries, and a small box made finding one of them a scrolling exercise.
    // Per-player figures that are read out of the game database — i.e. the last SAVE, not the running
    // game. They are the ones most likely to be wrong at the exact moment an embed is sent, because
    // an embed about a player is usually sent while that player is online and doing something.
    //
    // Marked rather than replaced, and that is not laziness: every one of these is resolved inside a
    // SYNCHRONOUS embed transform (the manager hands a plugin an embed and takes one straight back),
    // and every live read is asynchronous. There is no live value to put here without polling the
    // game on a timer, which costs more than the staleness it fixes for text on a screen. What an
    // owner needs instead is to know which numbers they are writing into their message.
    // The in-game time and the temperatures belong here too: the manager reads them out of the save's
    // `weather_parameters` row, so on a fast day cycle the clock moves in steps of one save interval.
    var SAVED_TOKENS = ['money', 'fame', 'gold', 'cash', 'bank', 'accountNumber',
      'squad', 'squadSize', 'playerKills', 'playerDeaths',
      'gameTime', 'timeOfDay', 'temperature', 'airTemp', 'waterTemp'];
    function isSaved(t) {
      var k = String(t || '');
      return SAVED_TOKENS.indexOf(k) >= 0 || k.indexOf('stat_') === 0;
    }

    function tokenPop(input) {
      var grid = h('div', { class: 'ee-tokgrid' });
      var tokPager = h('div', { class: 'ee-pagerbox' });
      var search = h('input', { type: 'text', placeholder: T('pl.discord-embeds.tok.search', 'Search live data…'), class: 'ee-popsearch' });
      var curGroup = '';
      var chips = h('div', { class: 'ee-chips' });
      function draw() {
        var q = search.value.trim().toLowerCase();
        chips.innerHTML = '';
        var groups = [];
        tokens.forEach(function (tk) { if (tk.group && groups.indexOf(tk.group) < 0) groups.push(tk.group); });
        if (groups.length > 1) {
          var mk = function (label, g) {
            return h('button', { class: 'ee-chip' + (g === curGroup ? ' active' : ''), type: 'button',
              onclick: function () { curGroup = g; draw(); } }, label);
          };
          chips.appendChild(mk(T('pl.discord-embeds.tok.all', 'All'), ''));
          // `@embed` is this embed's own tokens; the backend sends the id and the words live here.
          // Every other group is the manager's own.
          groups.forEach(function (g) { chips.appendChild(mk(g === '@embed' ? T('pl.discord-embeds.group.embed', 'This embed') : g, g)); });
        }
        grid.innerHTML = '';
        tokPager.innerHTML = '';
        var matches = tokens.filter(function (tk) {
          if (curGroup && tk.group !== curGroup) return false;
          return !q || ((tk.label || '') + ' ' + tk.t).toLowerCase().indexOf(q) >= 0;
        });
        tokPager.appendChild(paginate(grid, matches, function (tk) {
          var full = tk.sample != null ? String(tk.sample) : '';
          var saved = isSaved(tk.t);
          var note = saved ? ' — ' + T('pl.discord-embeds.tok.savedMark', 'the last game save') : '';
          return h('button', { class: 'ee-tok' + (tk.live ? ' live' : ''), type: 'button',
            // The value can be a whole rendered list, so the chip shows a clipped version and the
            // tooltip carries the token plus what it currently resolves to.
            title: '{' + tk.t + '}' + (full ? '\n' + full : '')
              + (saved ? '\n\n' + T('pl.discord-embeds.tok.savedTip', 'From the last save, so it can lag minutes behind an online player.') : ''),
            onclick: function () { insertInto(input, '{' + tk.t + '}'); } },
          [h('b', {}, tk.label || tk.t),
            (full || note) ? h('span', {}, (full.length > 40 ? full.slice(0, 40) + '…' : full) + note) : null]);
        }, { perPage: 60, empty: !tokensReady ? T('pl.discord-embeds.tok.loading', 'Loading live data…')
          : tokensLoadErr && !matches.length ? T('pl.discord-embeds.tok.loadFailed', 'Could not load live data — {why}', { why: tokensLoadErr })
            : T('pl.discord-embeds.noMatch', 'Nothing matches.') }));
      }
      search.addEventListener('input', draw);
      draw();
      loadTokens().then(draw);   // opening the picker is a good moment to be current
      return h('div', { class: 'ee-tokpanel' }, [
        h('div', { class: 'ee-tokhint' }, T('pl.discord-embeds.tok.hint',
          'Greyed values exist only during their event; “{marker}” ones are saved and may lag.',
          { marker: T('pl.discord-embeds.tok.savedMark', 'the last game save') })),
        search, chips, grid, tokPager]);
    }

    /**
     * Render one page of `list` into `grid` with a pager underneath.
     *
     * Long result sets were previously cut to the first 60 rows with nothing said about it, which
     * reads as "that is everything" when it is not — the item database alone runs to thousands.
     * `drawRow(item)` returns the element for a row.
     */
    function paginate(grid, list, drawRow, opts) {
      var perPage = (opts && opts.perPage) || 50;
      var page = 0;
      var pages = Math.max(1, Math.ceil(list.length / perPage));
      var pager = h('div', { class: 'ee-pager' });
      function draw() {
        grid.innerHTML = '';
        if (!list.length) { grid.appendChild(h('span', { class: 'ee-empty' }, (opts && opts.empty) || T('pl.discord-embeds.nothingFound', 'Nothing found.'))); return; }
        var from = page * perPage;
        list.slice(from, from + perPage).forEach(function (it, i) {
          var el = drawRow(it, from + i);
          if (el) grid.appendChild(el);
        });
        pager.innerHTML = '';
        if (pages > 1) {
          var info = h('span', { class: 'ee-pageinfo' },
            T('pl.discord-embeds.pager.range', '{from}–{to} of {total}',
              { from: from + 1, to: Math.min(from + perPage, list.length), total: list.length }));
          var prev = h('button', { class: 'ee-btn xs', type: 'button', disabled: page === 0 ? '' : null,
            onclick: function () { if (page > 0) { page--; draw(); } } }, T('pl.discord-embeds.pager.prev', '‹ Prev'));
          var next = h('button', { class: 'ee-btn xs', type: 'button', disabled: page >= pages - 1 ? '' : null,
            onclick: function () { if (page < pages - 1) { page++; draw(); } } }, T('pl.discord-embeds.pager.next', 'Next ›'));
          pager.appendChild(prev);
          pager.appendChild(info);
          pager.appendChild(next);
        } else {
          pager.appendChild(h('span', { class: 'ee-pageinfo' }, list.length === 1
            ? T('pl.discord-embeds.pager.one', '{n} result', { n: list.length })
            : T('pl.discord-embeds.pager.many', '{n} results', { n: list.length })));
        }
      }
      draw();
      return pager;
    }

    // ── game database ───────────────────────────────────────────────────────────
    // Domains are CHIPS, not a <select>. A native dropdown renders its list outside the DOM, so
    // clicking an option counted as a click outside the popover and closed the whole thing before
    // the choice could take effect.
    function dbPop(input) {
      var domain = 'items';
      var search = h('input', { type: 'text', placeholder: T('pl.discord-embeds.ph.search', 'Search…'), class: 'ee-popsearch' });
      var chips = h('div', { class: 'ee-chips' });
      var grid = h('div', { class: 'ee-dbgrid' });
      var pagerBox = h('div', { class: 'ee-pagerbox' });
      var tmr = null;
      function run() {
        grid.innerHTML = '<span class="ee-empty">' + esc(T('pl.discord-embeds.db.searching', 'Searching…')) + '</span>';
        // A refused search reads "could not be asked", never "nothing found" (`reject: true`, which came
        // with `SSA.bridgeNeeds`; an older manager is asked by hand with the same status check).
        var q = search.value.trim(), ask = SSA.bridgeNeeds ? SSA.searchItems(q, { domain: domain, reject: true })
          : fetch('/api/public/items?domain=' + encodeURIComponent(domain) + '&q=' + encodeURIComponent(q), { credentials: 'same-origin' })
            .then(function (r) { if (!r.ok) throw new Error('http_' + r.status); return r.json(); }).then(function (d) { return (d && d.items) || []; });
        ask.then(function (list) {
            list = list || [];
            grid.innerHTML = '';
            if (pagerBox) pagerBox.innerHTML = '';
            var pager = paginate(grid, list, function (it) {
              var nm = it.name || it.code || '?', code = it.code || it.id || '', img = it.image || '';
              return h('div', { class: 'ee-dbrow' }, [
                img ? h('img', { src: img, alt: '', onerror: function () { this.style.display = 'none'; } }) : h('span', { class: 'ee-dbnoimg' }, '□'),
                h('span', { class: 'ee-dbname', title: code }, nm),
                h('button', { class: 'ee-btn xs', type: 'button', title: T('pl.discord-embeds.db.insertName', 'Insert the name'), onclick: function () { insertInto(input, nm); } }, T('pl.discord-embeds.db.name', 'Name')),
                img ? h('button', { class: 'ee-btn xs', type: 'button', title: T('pl.discord-embeds.db.insertImage', 'Insert the image URL'), onclick: function () { insertInto(input, img); } }, T('pl.discord-embeds.db.image', 'Image')) : null,
                code ? h('button', { class: 'ee-btn xs', type: 'button', title: T('pl.discord-embeds.db.insertToken', 'Insert {img:CODE} — resolved when the embed is sent'), onclick: function () { insertInto(input, '{img:' + code + '}'); } }, '{img}') : null,
              ]);
            }, { empty: T('pl.discord-embeds.nothingFound', 'Nothing found.') });
            if (pagerBox) pagerBox.appendChild(pager);
          }).catch(function () { grid.innerHTML = '<span class="ee-empty">' + esc(T('pl.discord-embeds.db.failed', 'Search failed — try again.')) + '</span>'; });
      }
      DOMAINS.forEach(function (d) {
        chips.appendChild(h('button', { class: 'ee-chip' + (d === domain ? ' active' : ''), type: 'button',
          onclick: function () {
            domain = d;
            chips.querySelectorAll('.ee-chip').forEach(function (x, i) { x.classList.toggle('active', DOMAINS[i] === domain); });
            run();
          } }, domainLabel(d)));
      });
      search.addEventListener('input', function () { clearTimeout(tmr); tmr = setTimeout(run, 250); });
      run();
      return h('div', {}, [chips, search, grid, pagerBox]);
    }

    // ── one labelled field, with its own tools underneath ───────────────────────
    var MD = [
      ['B', T('pl.discord-embeds.md.bold', 'Bold'), '**', '**', false],
      ['I', T('pl.discord-embeds.md.italic', 'Italic'), '*', '*', false],
      ['U', T('pl.discord-embeds.md.underline', 'Underline'), '__', '__', false],
      ['S', T('pl.discord-embeds.md.strikethrough', 'Strikethrough'), '~~', '~~', false],
      ['&lt;/&gt;', T('pl.discord-embeds.md.inlineCode', 'Inline code'), '`', '`', false],
      ['▤', T('pl.discord-embeds.md.codeBlock', 'Code block'), '```\n', '\n```', false],
      ['❝', T('pl.discord-embeds.md.quote', 'Quote'), '> ', '', true],
      ['•', T('pl.discord-embeds.md.list', 'List'), '- ', '', true],
      ['H', T('pl.discord-embeds.md.heading', 'Heading'), '## ', '', true],
      ['◼', T('pl.discord-embeds.md.spoiler', 'Spoiler'), '||', '||', false],
      ['🔗', T('pl.discord-embeds.md.link', 'Link'), '[', '](https://)', false],
    ];
    function field(label, get, set, o) {
      o = o || {};
      var ctl;
      // `textline` is prose Discord shows on ONE line (a title, a field name): it wraps and grows
      // like any text box so the whole of it is visible while it is written, and a line break —
      // which Discord would drop or refuse there — is kept out of it.
      var oneLine = o.type === 'textline';
      if (o.type === 'textarea' || oneLine) {
        ctl = h('textarea', { rows: oneLine ? 1 : (o.rows || 4), placeholder: o.ph || '', oninput: function () {
          if (oneLine && /[\r\n]/.test(ctl.value)) ctl.value = ctl.value.replace(/[\r\n]+/g, ' ');
          set(ctl.value);
        } });
        if (oneLine) {
          ctl.classList.add('ee-line');
          ctl.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') ev.preventDefault(); });
        }
        // Embed text is prose: the box grows with what is in it instead of scrolling inside four
        // lines. Measured only while it is on screen, because a hidden box reports no height at all.
        var grow = function () { if (!ctl.offsetParent) return; ctl.style.height = 'auto'; ctl.style.height = (ctl.scrollHeight + 2) + 'px'; };
        ctl.addEventListener('input', grow);
        ctl.addEventListener('focus', grow);
        setTimeout(grow, 0);
      }
      else if (o.type === 'select') ctl = h('select', { onchange: function () { set(ctl.value); } }, (o.options || []).map(function (op) { return h('option', { value: op[0] }, op[1]); }));
      else ctl = h('input', { type: o.type || 'text', placeholder: o.ph || '', oninput: function () { set(ctl.value); } });
      ctl.value = o.type === 'select' ? String(get()) : (get() == null ? '' : get());

      var kids = [h('span', {}, label), ctl];
      // A picture address: the manager's own control adds an Upload button and a preview beside the
      // box (the backend attaches an uploaded picture to the message, so Discord can show it). An
      // older manager has no `SSA.imageField` and keeps the plain box.
      if (o.image && window.SSA && typeof SSA.imageField === 'function') kids.push(SSA.imageField({ input: ctl, label: label }).el);
      if (o.md) {
        // Ctrl/Cmd+B, I, U, K — what anyone typing into a rich text box already expects. The
        // toolbar stays: shortcuts are for people who know them, buttons are for everyone else.
        ctl.addEventListener('keydown', function (ev) {
          if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
          var k = String(ev.key || '').toLowerCase();
          var map = { b: ['**', '**'], i: ['*', '*'], u: ['__', '__'], k: ['[', '](https://)'] };
          if (!map[k]) return;
          ev.preventDefault();
          wrapIn(ctl, map[k][0], map[k][1], false);
        });
      }
      if (o.md || o.insert) {
        var tools = h('div', { class: 'ee-tools' });
        if (o.md) {
          MD.forEach(function (m) {
            tools.appendChild(h('button', { class: 'ee-tool', type: 'button', title: m[1], html: m[0],
              onclick: function () { wrapIn(ctl, m[2], m[3], m[4]); } }));
          });
          tools.appendChild(h('button', { class: 'ee-tool', type: 'button', title: T('pl.discord-embeds.tip.timestamp', 'Timestamp — shown in each viewer’s own local time'),
            onclick: function () {
              var when = prompt(T('pl.discord-embeds.prompt.timestamp', 'Timestamp — minutes from now (negative = past):'), '60');
              if (when === null) return;
              insertInto(ctl, '<t:' + Math.floor((Date.now() + (Number(when) || 0) * 60000) / 1000) + ':R>');
            } }, '⏱'));
          tools.appendChild(h('button', { class: 'ee-tool', type: 'button', title: T('pl.discord-embeds.tip.mention', 'Mention a user, role, @everyone or @here'),
            onclick: function () {
              var id = prompt(T('pl.discord-embeds.prompt.mention', 'Mention — paste a user/role ID, or type everyone / here:'), '');
              if (!id) return;
              id = String(id).trim();
              if (/^@?everyone$/i.test(id)) return insertInto(ctl, '@everyone');
              if (/^@?here$/i.test(id)) return insertInto(ctl, '@here');
              if (!/^\d+$/.test(id)) return;
              insertInto(ctl, confirm(T('pl.discord-embeds.prompt.mentionKind', 'OK = role mention, Cancel = user mention')) ? '<@&' + id + '>' : '<@' + id + '>');
            } }, '@'));
        }
        var eb = h('button', { class: 'ee-tool', type: 'button', title: T('pl.discord-embeds.tip.emoji', 'Emoji') }, '😀');
        eb.addEventListener('click', function () { openPop('emoji', eb, ctl, emojiPop); });
        tools.appendChild(eb);
        var tb = h('button', { class: 'ee-tool', type: 'button', title: T('pl.discord-embeds.tip.liveData', 'Insert live data') }, '{ }');
        tb.addEventListener('click', function () { openPop('tok', tb, ctl, tokenPop); });
        tools.appendChild(tb);
        var dbb = h('button', { class: 'ee-tool', type: 'button', title: T('pl.discord-embeds.tip.gameDb', 'Items, vehicles, animals…') }, '📦');
        dbb.addEventListener('click', function () { openPop('db', dbb, ctl, dbPop); });
        tools.appendChild(dbb);
        kids.push(tools);
      }
      if (o.max) {
        var counter = h('span', { class: 'ee-count' });
        var upd = function () {
          var n = (ctl.value || '').length;
          counter.textContent = n + ' / ' + o.max;
          counter.classList.toggle('over', n > o.max);
        };
        ctl.addEventListener('input', upd); upd();
        kids.push(counter);
      }
      return h('label', { class: 'ee-f' }, kids);
    }

    // ── limits ──────────────────────────────────────────────────────────────────
    function limitProblems() {
      var out = [], len = function (x) { return String(x || '').length; };
      if (len(model.title) > LIMITS.title) out.push(T('pl.discord-embeds.lim.title', 'Title is {n}/{max}', { n: len(model.title), max: LIMITS.title }));
      if (len(model.description) > LIMITS.description) out.push(T('pl.discord-embeds.lim.description', 'Description is {n}/{max}', { n: len(model.description), max: LIMITS.description }));
      if (len(model.content) > LIMITS.content) out.push(T('pl.discord-embeds.lim.content', 'Message text is {n}/{max}', { n: len(model.content), max: LIMITS.content }));
      if (len(model.footer.text) > LIMITS.footer) out.push(T('pl.discord-embeds.lim.footer', 'Footer is {n}/{max}', { n: len(model.footer.text), max: LIMITS.footer }));
      if (len(model.author.name) > LIMITS.author) out.push(T('pl.discord-embeds.lim.author', 'Author is {n}/{max}', { n: len(model.author.name), max: LIMITS.author }));
      if (model.fields.length > LIMITS.fields) out.push(T('pl.discord-embeds.lim.fields', '{n} fields (max {max})', { n: model.fields.length, max: LIMITS.fields }));
      model.fields.forEach(function (f, i) {
        if (len(f.name) > LIMITS.fieldName) out.push(T('pl.discord-embeds.lim.fieldName', 'Field {i} name is {n}/{max}', { i: i + 1, n: len(f.name), max: LIMITS.fieldName }));
        if (len(f.value) > LIMITS.fieldValue) out.push(T('pl.discord-embeds.lim.fieldValue', 'Field {i} value is {n}/{max}', { i: i + 1, n: len(f.value), max: LIMITS.fieldValue }));
      });
      // Discord counts the 6000 across EVERY embed in the message, not per embed. Counting only the
      // first one meant a message with extra embeds passed here and was refused by Discord, with
      // nothing on screen having warned about it.
      function embedChars(e) {
        if (!e) return 0;
        return len(e.title) + len(e.description) + len((e.footer || {}).text) + len((e.author || {}).name)
          + (Array.isArray(e.fields) ? e.fields.reduce(function (a, f) { return a + len(f.name) + len(f.value); }, 0) : 0);
      }
      var total = embedChars(model) + (model.extraEmbeds || []).reduce(function (a, e) { return a + embedChars(e); }, 0);
      if (total > LIMITS.total) {
        out.push(T('pl.discord-embeds.lim.total', 'All embeds total {n}/{max} characters', { n: total, max: LIMITS.total }));
      }
      if (1 + (model.extraEmbeds || []).length > LIMITS.embeds) {
        out.push(T('pl.discord-embeds.lim.embeds', '{n} embeds (max {max} per message)', { n: 1 + model.extraEmbeds.length, max: LIMITS.embeds }));
      }

      // Components. The backend silently drops whatever will not fit, which is the right thing for a
      // send that must not fail — but the editor is where it can still be fixed, so it says so.
      var btns = model.buttons || [];
      var sels = model.selects || [];
      var rows = sels.length + Math.ceil(btns.length / 5);
      if (rows > LIMITS.rows) {
        out.push(T('pl.discord-embeds.lim.rows', '{n} component rows (max {max}); a menu takes a row, five buttons fit one.', { n: rows, max: LIMITS.rows }));
      }
      btns.forEach(function (b, i) {
        if (len(b.label) > LIMITS.buttonLabel) out.push(T('pl.discord-embeds.lim.buttonLabel', 'Button {i} label is {n}/{max}', { i: i + 1, n: len(b.label), max: LIMITS.buttonLabel }));
      });
      sels.forEach(function (sl, i) {
        if (len(sl.placeholder) > LIMITS.selectPlaceholder) out.push(T('pl.discord-embeds.lim.selectPlaceholder', 'Select {i} placeholder is {n}/{max}', { i: i + 1, n: len(sl.placeholder), max: LIMITS.selectPlaceholder }));
        var opts = sl.options || [];
        if (opts.length > LIMITS.options) out.push(T('pl.discord-embeds.lim.selectOptions', 'Select {i} has {n} options (max {max})', { i: i + 1, n: opts.length, max: LIMITS.options }));
        if (!opts.length) out.push(T('pl.discord-embeds.lim.selectEmpty', 'Select {i} has no options — Discord refuses an empty menu', { i: i + 1 }));
        opts.forEach(function (o, j) {
          if (len(o.label) > LIMITS.optionLabel) out.push(T('pl.discord-embeds.lim.optionLabel', 'Select {i} option {j} label is {n}/{max}', { i: i + 1, j: j + 1, n: len(o.label), max: LIMITS.optionLabel }));
          if (len(o.description) > LIMITS.optionDescription) out.push(T('pl.discord-embeds.lim.optionDescription', 'Select {i} option {j} description is {n}/{max}', { i: i + 1, j: j + 1, n: len(o.description), max: LIMITS.optionDescription }));
        });
      });
      return out;
    }
    /**
     * What the limits look like once the TOKENS ARE FILLED IN.
     *
     * Everything above measures the template as typed, where `{onlineList}` is thirteen characters.
     * On a full server it is around two thousand, so an embed that is comfortably legal while you
     * write it is over the limit the moment it goes out — the one thing about these fields that
     * cannot be seen by looking at them.
     *
     * These are NOTICES, not problems: they never block a save. The backend trims rather than fails,
     * so the embed still posts; this is what tells you it is going to be cut, while you can still
     * decide to shorten it yourself. The numbers come from the same live samples the preview draws
     * with, so they are this server's real values, not invented ones.
     */
    function limitNotices() {
      var out = [];
      var grew = function (raw) { var a = String(raw || ''); var b = rs(a); return b.length !== a.length ? b.length : 0; };
      var check = function (raw, cap, what) {
        var n = grew(raw);
        if (n > cap) out.push(T('pl.discord-embeds.lim.grew', '{what} fits now, but live data makes it {n}/{max}; it will be trimmed.', { what: what, n: n, max: cap }));
      };
      check(model.title, LIMITS.title, T('pl.discord-embeds.part.title', 'Title'));
      check(model.description, LIMITS.description, T('pl.discord-embeds.part.description', 'Description'));
      check(model.content, LIMITS.content, T('pl.discord-embeds.part.content', 'Message text'));
      (model.fields || []).forEach(function (f, i) {
        check(f.name, LIMITS.fieldName, T('pl.discord-embeds.part.fieldName', 'Field {i} name', { i: i + 1 }));
        check(f.value, LIMITS.fieldValue, T('pl.discord-embeds.part.fieldValue', 'Field {i} value', { i: i + 1 }));
      });
      (model.buttons || []).forEach(function (b, i) { check(b.label, LIMITS.buttonLabel, T('pl.discord-embeds.part.buttonLabel', 'Button {i} label', { i: i + 1 })); });
      // And the 6000 across the whole message, which is the one that bites without any single field
      // looking wrong.
      var chars = function (e) {
        if (!e) return 0;
        var l = function (x) { return rs(String(x || '')).length; };
        return l(e.title) + l(e.description) + l((e.footer || {}).text) + l((e.author || {}).name)
          + (Array.isArray(e.fields) ? e.fields.reduce(function (a, f) { return a + l(f.name) + l(f.value); }, 0) : 0);
      };
      var total = chars(model) + (model.extraEmbeds || []).reduce(function (a, e) { return a + chars(e); }, 0);
      if (total > LIMITS.total) out.push(T('pl.discord-embeds.lim.grewTotal', 'With live data, all embeds total {n}/{max} characters; the message will be trimmed.', { n: total, max: LIMITS.total }));
      return out;
    }

    var limitBox = h('div', { class: 'ee-limits' });
    function renderLimits() {
      var probs = limitProblems();
      var notes = [];
      // A notice is worked out from live sample values, so it must never take the editor down with
      // it if one of them is missing.
      try { notes = limitNotices(); } catch (e) { notes = []; }
      limitBox.innerHTML = '';
      limitBox.className = 'ee-limits' + (probs.length ? ' bad' : (notes.length ? ' warn' : ''));
      probs.forEach(function (p) { limitBox.appendChild(h('div', {}, '⚠ ' + p)); });
      notes.forEach(function (p) { limitBox.appendChild(h('div', { class: 'ee-lim-note' }, '✂ ' + p)); });
    }

    // ── the editor form ─────────────────────────────────────────────────────────
    var preview = h('div', { class: 'ee-embed' });
    var pvContent = h('div', { class: 'ee-pv-content' });
    var pvExtra = h('div', { class: 'ee-pv-extra' });
    var pvBtns = h('div', { class: 'ee-pv-btns' });
    var form = h('div', { class: 'ee-col' });
    function sec(title, body, open) { return h('details', { class: 'ee-sec', open: open ? true : false }, [h('summary', {}, title), h('div', { class: 'ee-body' }, body)]); }

    form.appendChild(limitBox);
    form.appendChild(sec(T('pl.discord-embeds.sec.messageText', 'Message text (above the embed)'), [
      field(T('pl.discord-embeds.f.text', 'Text'), function () { return model.content; }, function (v) { model.content = v; changed(); },
        { type: 'textarea', rows: 2, md: true, max: LIMITS.content, ph: T('pl.discord-embeds.ph.content', 'Optional — only mentions HERE actually ping.') }),
    ]));
    form.appendChild(sec(T('pl.discord-embeds.sec.content', 'Content'), [
      field(T('pl.discord-embeds.f.title', 'Title'), function () { return model.title; }, function (v) { model.title = v; changed(); }, { type: 'textline', md: true, max: LIMITS.title, ph: T('pl.discord-embeds.ph.title', 'Embed title') }),
      field(T('pl.discord-embeds.f.titleUrl', 'Title URL'), function () { return model.url; }, function (v) { model.url = v; changed(); }, { insert: true, ph: 'https://…' }),
      field(T('pl.discord-embeds.f.description', 'Description'), function () { return model.description; }, function (v) { model.description = v; changed(); }, { type: 'textarea', md: true, max: LIMITS.description, ph: T('pl.discord-embeds.ph.description', 'Supports **markdown**') }),
      h('label', { class: 'ee-f' }, [h('span', {}, T('pl.discord-embeds.f.colour', 'Colour')), h('input', { type: 'color', value: model.color, oninput: function (e) { model.color = e.target.value; changed(); } })]),
    ], true));
    form.appendChild(sec(T('pl.discord-embeds.sec.author', 'Author'), [
      field(T('pl.discord-embeds.f.name', 'Name'), function () { return model.author.name; }, function (v) { model.author.name = v; changed(); }, { type: 'textline', insert: true, max: LIMITS.author }),
      field(T('pl.discord-embeds.f.url', 'URL'), function () { return model.author.url; }, function (v) { model.author.url = v; changed(); }, { insert: true }),
      field(T('pl.discord-embeds.f.iconUrl', 'Icon URL'), function () { return model.author.icon_url; }, function (v) { model.author.icon_url = v; changed(); }, { insert: true, image: true }),
    ]));
    form.appendChild(sec(T('pl.discord-embeds.sec.images', 'Images'), [
      field(T('pl.discord-embeds.f.thumbnailUrl', 'Thumbnail URL'), function () { return model.thumbnail.url; }, function (v) { model.thumbnail.url = v; changed(); }, { insert: true, image: true }),
      field(T('pl.discord-embeds.f.imageUrl', 'Image URL'), function () { return model.image.url; }, function (v) { model.image.url = v; changed(); }, { insert: true, image: true }),
    ]));
    // The footer is not editable, on ANY embed, and saying so is the whole point of this section.
    //
    // The manager stamps its branded footer and a timestamp on every embed as it goes out — its own
    // and every one a plugin sends. A footer typed here was overwritten a moment later: the field
    // looked like it worked, the preview even showed it, and Discord never did. It used to be worse
    // than that — the same field DID survive on embeds this plugin sent, so whether it worked
    // depended on which screen you were on, with nothing telling you which. Branding applies
    // everywhere now, and the field is gone everywhere with it.
    //
    // The preview still draws the footer, because that IS what Discord will show.
    form.appendChild(sec(T('pl.discord-embeds.sec.footer', 'Footer'), [
      h('p', { class: 'ee-note' },
        T('pl.discord-embeds.footer.note',
          'Footer and timestamp come from your bot’s branding, on every embed. Change them in {where} (Premium).',
          { where: T('nav.settings', 'Settings') + ' → ' + T('setthing.discord-bot', 'Discord bot') + ' → ' + T('cfg.Discord.Branding.Name', 'Footer name') })),
    ]));

    var fieldsBox = h('div', {});
    function renderFields() {
      fieldsBox.innerHTML = '';
      model.fields.forEach(function (f, i) {
        fieldsBox.appendChild(h('div', { class: 'ee-item' }, [
          h('div', { class: 'ee-itemhead' }, [
            h('b', {}, T('pl.discord-embeds.item.field', 'Field {i}', { i: i + 1 })),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.moveUp', 'Move up'), onclick: function () { if (i > 0) { model.fields.splice(i - 1, 0, model.fields.splice(i, 1)[0]); renderFields(); changed(); } } }, '↑'),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.moveDown', 'Move down'), onclick: function () { if (i < model.fields.length - 1) { model.fields.splice(i + 1, 0, model.fields.splice(i, 1)[0]); renderFields(); changed(); } } }, '↓'),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.duplicate', 'Duplicate'), onclick: function () { model.fields.splice(i + 1, 0, clone(f)); renderFields(); changed(); } }, '⧉'),
            h('button', { class: 'ee-mini danger', type: 'button', title: T('pl.discord-embeds.tip.remove', 'Remove'), onclick: function () { model.fields.splice(i, 1); renderFields(); changed(); } }, '✕'),
          ]),
          field(T('pl.discord-embeds.f.name', 'Name'), function () { return f.name; }, function (v) { f.name = v; changed(); }, { type: 'textline', md: true, max: LIMITS.fieldName }),
          field(T('pl.discord-embeds.f.value', 'Value'), function () { return f.value; }, function (v) { f.value = v; changed(); }, { type: 'textarea', rows: 2, md: true, max: LIMITS.fieldValue }),
          h('label', { class: 'ee-chk' }, [(function () { var c = h('input', { type: 'checkbox', onchange: function (e) { f.inline = e.target.checked; changed(); } }); c.checked = !!f.inline; return c; })(), T('pl.discord-embeds.f.inline', 'Inline')]),
        ]));
      });
      if (!model.fields.length) fieldsBox.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.empty.fields', 'No fields yet.')));
    }
    renderFields();
    form.appendChild(sec(T('pl.discord-embeds.sec.fields', 'Fields'), [fieldsBox, h('button', { class: 'ee-btn add', type: 'button', onclick: function () { if (model.fields.length < LIMITS.fields) { model.fields.push({ name: '', value: '', inline: false }); renderFields(); changed(); } } }, T('pl.discord-embeds.btn.addField', '+ Add field'))]));

    var btnBox = h('div', {});
    function renderBtns() {
      btnBox.innerHTML = '';
      model.buttons.forEach(function (b, i) {
        btnBox.appendChild(h('div', { class: 'ee-item' }, [
          h('div', { class: 'ee-itemhead' }, [
            h('b', {}, T('pl.discord-embeds.item.button', 'Button {i}', { i: i + 1 })),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.moveLeft', 'Move left'), onclick: function () { if (i > 0) { model.buttons.splice(i - 1, 0, model.buttons.splice(i, 1)[0]); renderBtns(); changed(); } } }, '←'),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.moveRight', 'Move right'), onclick: function () { if (i < model.buttons.length - 1) { model.buttons.splice(i + 1, 0, model.buttons.splice(i, 1)[0]); renderBtns(); changed(); } } }, '→'),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.duplicate', 'Duplicate'), onclick: function () { model.buttons.splice(i + 1, 0, clone(b)); renderBtns(); changed(); } }, '⧉'),
            h('button', { class: 'ee-mini danger', type: 'button', title: T('pl.discord-embeds.tip.remove', 'Remove'), onclick: function () { model.buttons.splice(i, 1); renderBtns(); changed(); } }, '✕'),
          ]),
          field(T('pl.discord-embeds.f.label', 'Label'), function () { return b.label; }, function (v) { b.label = v; changed(); }, { insert: true, max: LIMITS.buttonLabel }),
          field(T('pl.discord-embeds.f.style', 'Style'), function () { return b.style || '1'; }, function (v) { b.style = v; renderBtns(); changed(); }, { type: 'select', options: styles() }),
          field(String(b.style) === '5' ? T('pl.discord-embeds.f.url', 'URL') : T('pl.discord-embeds.f.customId', 'Custom id'),
            function () { return String(b.style) === '5' ? b.url : b.custom_id; },
            function (v) { if (String(b.style) === '5') b.url = v; else b.custom_id = v; changed(); }),
          field(T('pl.discord-embeds.f.emoji', 'Emoji'), function () { return b.emoji; }, function (v) { b.emoji = v; changed(); }, { insert: true }),
        ]));
      });
      if (!model.buttons.length) btnBox.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.empty.buttons', 'No buttons yet.')));
    }
    renderBtns();
    form.appendChild(sec(T('pl.discord-embeds.sec.buttons', 'Buttons'), [btnBox, h('button', { class: 'ee-btn add', type: 'button', onclick: function () { if (model.buttons.length < 25) { model.buttons.push({ label: 'Button', style: '1', custom_id: '', url: '', emoji: '' }); renderBtns(); changed(); } } }, T('pl.discord-embeds.btn.addButton', '+ Add button'))]));

    // ── undo / redo ─────────────────────────────────────────────────────────────
    // Snapshots of the model, not of the DOM: setValue already rebuilds the whole editor, so
    // restoring one is just handing it back. Coalesced — one keystroke per undo step would make
    // Ctrl+Z useless in a textarea.
    // Carried across a rebuild (see the handle below); a fresh editor starts with its first state on
    // the stack, so the very first edit can be undone too. It could not: the stack held only states
    // AFTER an edit, and the one the editor opened with was never restorable.
    var carried = opts._carry || null;
    var undoStack = (carried && Array.isArray(carried.undo)) ? carried.undo : [JSON.stringify(model)];
    var redoStack = (carried && Array.isArray(carried.redo)) ? carried.redo : [];
    var undoTimer = null, undoBusy = false;
    var UNDO_MAX = 60;
    function pushUndo() {
      if (undoBusy) return;                       // don't record the change an undo itself made
      clearTimeout(undoTimer);
      undoTimer = setTimeout(function () {
        var snap = JSON.stringify(model);
        if (undoStack.length && undoStack[undoStack.length - 1] === snap) return;
        undoStack.push(snap);
        if (undoStack.length > UNDO_MAX) undoStack.shift();
        redoStack.length = 0;                     // a new edit forks the timeline
        syncUndoBtns();
      }, 400);
    }
    function applySnapshot(snap) {
      undoBusy = true;
      try { editor.setValue(JSON.parse(snap)); } finally { undoBusy = false; }
    }
    function doUndo() {
      if (undoStack.length < 2) return;           // the top entry is the current state
      redoStack.push(undoStack.pop());
      applySnapshot(undoStack[undoStack.length - 1]);
    }
    function doRedo() {
      if (!redoStack.length) return;
      var snap = redoStack.pop();
      undoStack.push(snap);
      applySnapshot(snap);
    }
    function syncUndoBtns() {
      if (undoBtn) undoBtn.disabled = undoStack.length < 2;
      if (redoBtn) redoBtn.disabled = !redoStack.length;
    }
    var undoBtn = null, redoBtn = null;

    // ── extra embeds ────────────────────────────────────────────────────────────
    // Discord allows ten embeds in one message. They are kept OUTSIDE the main model shape
    // (`extraEmbeds`), so a plugin that mounts this editor for a single embed is unaffected.
    function renderExtras(box) {
      box.innerHTML = '';
      var list = model.extraEmbeds || (model.extraEmbeds = []);
      list.forEach(function (ex, i) {
        box.appendChild(h('div', { class: 'ee-item' }, [
          h('div', { class: 'ee-itemhead' }, [
            h('b', {}, T('pl.discord-embeds.item.embed', 'Embed {i}', { i: i + 2 })),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.moveUp', 'Move up'), onclick: function () { if (i > 0) { list.splice(i - 1, 0, list.splice(i, 1)[0]); renderExtras(box); changed(); } } }, '↑'),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.moveDown', 'Move down'), onclick: function () { if (i < list.length - 1) { list.splice(i + 1, 0, list.splice(i, 1)[0]); renderExtras(box); changed(); } } }, '↓'),
            h('button', { class: 'ee-mini danger', type: 'button', title: T('pl.discord-embeds.tip.remove', 'Remove'), onclick: function () { list.splice(i, 1); renderExtras(box); changed(); } }, '✕'),
          ]),
          field(T('pl.discord-embeds.f.title', 'Title'), function () { return ex.title; }, function (v) { ex.title = v; changed(); }, { type: 'textline', md: true, max: LIMITS.title }),
          field(T('pl.discord-embeds.f.description', 'Description'), function () { return ex.description; }, function (v) { ex.description = v; changed(); }, { type: 'textarea', rows: 3, md: true, max: LIMITS.description }),
          field(T('pl.discord-embeds.f.imageUrl', 'Image URL'), function () { return (ex.image || (ex.image = {})).url; }, function (v) { ex.image.url = v; changed(); }, { insert: true, image: true }),
          h('label', { class: 'ee-f' }, [h('span', {}, T('pl.discord-embeds.f.colour', 'Colour')), h('input', { type: 'color', value: ex.color || '#ff6a1a', oninput: function (e) { ex.color = e.target.value; changed(); } })]),
        ]));
      });
      if (!list.length) box.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.empty.extras', 'Just the one embed. Discord allows up to 10 in a message.')));
    }

    // ── select menus ────────────────────────────────────────────────────────────
    function renderSelects(box) {
      box.innerHTML = '';
      var list = model.selects || (model.selects = []);
      list.forEach(function (sel, i) {
        var optBox = h('div', {});
        function renderOpts() {
          optBox.innerHTML = '';
          (sel.options || (sel.options = [])).forEach(function (o, oi) {
            optBox.appendChild(h('div', { class: 'ee-optrow' }, [
              field(T('pl.discord-embeds.f.label', 'Label'), function () { return o.label; }, function (v) { o.label = v; changed(); }, { insert: true, max: LIMITS.optionLabel }),
              field(T('pl.discord-embeds.f.optionValue', 'Value (id)'), function () { return o.value; }, function (v) { o.value = v; changed(); }),
              field(T('pl.discord-embeds.f.description', 'Description'), function () { return o.description; }, function (v) { o.description = v; changed(); }, { type: 'textline', insert: true, max: LIMITS.optionDescription }),
              h('button', { class: 'ee-mini danger', type: 'button', title: T('pl.discord-embeds.tip.removeOption', 'Remove option'), onclick: function () { sel.options.splice(oi, 1); renderOpts(); changed(); } }, '✕'),
            ]));
          });
          if (!sel.options.length) optBox.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.empty.options', 'A menu needs at least one option, or Discord refuses the message.')));
        }
        renderOpts();
        box.appendChild(h('div', { class: 'ee-item' }, [
          h('div', { class: 'ee-itemhead' }, [
            h('b', {}, T('pl.discord-embeds.item.menu', 'Menu {i}', { i: i + 1 })),
            h('button', { class: 'ee-mini danger', type: 'button', title: T('pl.discord-embeds.tip.remove', 'Remove'), onclick: function () { list.splice(i, 1); renderSelects(box); changed(); } }, '✕'),
          ]),
          field(T('pl.discord-embeds.f.placeholder', 'Placeholder'), function () { return sel.placeholder; }, function (v) { sel.placeholder = v; changed(); }, { insert: true, max: LIMITS.selectPlaceholder, ph: T('pl.discord-embeds.ph.choose', 'Choose…') }),
          field(T('pl.discord-embeds.f.customId', 'Custom id'), function () { return sel.custom_id; }, function (v) { sel.custom_id = v; changed(); }, { ph: T('pl.discord-embeds.ph.customId', 'another plugin handles this id') }),
          optBox,
          h('button', { class: 'ee-btn add', type: 'button', onclick: function () { if (sel.options.length < 25) { sel.options.push({ label: 'Option', value: '' }); renderOpts(); changed(); } } }, T('pl.discord-embeds.btn.addOption', '+ Add option')),
        ]));
      });
      if (!list.length) box.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.empty.menus', 'No menus. Each takes a whole row; a message has five rows.')));
    }

    var selBox = h('div', {});
    renderSelects(selBox);
    form.appendChild(sec(T('pl.discord-embeds.sec.selects', 'Select menus'), [selBox,
      h('button', { class: 'ee-btn add', type: 'button', onclick: function () {
        if ((model.selects || []).length < 5) { model.selects.push({ placeholder: '', custom_id: '', options: [{ label: 'Option', value: '' }] }); renderSelects(selBox); changed(); }
      } }, T('pl.discord-embeds.btn.addMenu', '+ Add menu'))]));

    var extraBox = h('div', {});
    renderExtras(extraBox);
    form.appendChild(sec(T('pl.discord-embeds.sec.moreEmbeds', 'More embeds'), [extraBox,
      h('button', { class: 'ee-btn add', type: 'button', onclick: function () {
        if ((model.extraEmbeds || []).length < 9) { model.extraEmbeds.push({ title: '', description: '', color: '#ff6a1a', image: { url: '' } }); renderExtras(extraBox); changed(); }
      } }, T('pl.discord-embeds.btn.addEmbed', '+ Add another embed'))]));

    // ── preview ─────────────────────────────────────────────────────────────────
    // Discord groups CONSECUTIVE inline fields into rows of up to three, and a row shares its width
    // between however many it holds — two inline fields are two half-width columns, not two thirds
    // of a row with a gap where the third would be. A non-inline field breaks the run and takes a
    // row to itself.
    //
    // One function, because the main embed and the extra embeds must lay out identically: two copies
    // of this rule would disagree the first time one of them was corrected.
    function fieldGrid(fields) {
      var grid = h('div', { class: 'ee-fields' });
      var rows = [];
      var run = null;
      (fields || []).forEach(function (f) {
        if (!f.inline) { rows.push([f]); run = null; return; }
        if (!run || run.length >= 3) { run = []; rows.push(run); }
        run.push(f);
      });
      rows.forEach(function (r) {
        var rowEl = h('div', { class: 'ee-frow' });
        rowEl.style.gridTemplateColumns = 'repeat(' + r.length + ', 1fr)';
        r.forEach(function (f) {
          rowEl.appendChild(h('div', { class: 'ee-field' }, [
            h('b', { html: mdToHtml(rs(f.name)) || '​' }),
            h('span', { html: mdToHtml(rs(f.value)) || '​' }),
          ]));
        });
        grid.appendChild(rowEl);
      });
      return grid;
    }

    function renderPreview() {
      pvContent.innerHTML = model.content ? mdToHtml(rs(model.content)) : '';
      pvContent.style.display = model.content ? '' : 'none';
      preview.style.borderLeftColor = model.color || '#ff6a1a';
      var main = h('div', { class: 'ee-main' });
      if (model.author.name) main.appendChild(h('div', { class: 'ee-author' }, [model.author.icon_url ? h('img', { src: model.author.icon_url, onerror: function () { this.style.display = 'none'; } }) : null, rs(model.author.name)]));
      if (model.title) main.appendChild(h('div', { class: 'ee-title' + (model.url ? '' : ' plain'), html: mdToHtml(rs(model.title)) }));
      if (model.description) main.appendChild(h('div', { class: 'ee-desc', html: mdToHtml(rs(model.description)) }));
      if (model.fields.length) main.appendChild(fieldGrid(model.fields));
      if (model.image.url) main.appendChild(h('div', { class: 'ee-img' }, h('img', { src: model.image.url, onerror: function () { this.style.display = 'none'; } })));
      // Discord stamps the branded footer and a timestamp on EVERY embed as it goes out, so the
      // preview shows them unconditionally. It used to draw them only when the model happened to
      // carry a footer, which is why the same built-in embed showed one here and not there — the
      // preview was describing the model instead of describing the message.
      var pvFoot = (model.footer.text || brandFooter.text || '');
      var pvIcon = (model.footer.icon_url || brandFooter.icon_url || '');
      // The time is one value: on a phone the footer wraps BETWEEN footer text and time, never
      // inside "10:12:55 AM" (the render rig's line-break rule).
      main.appendChild(h('div', { class: 'ee-footer' }, [
        pvIcon ? h('img', { src: pvIcon, onerror: function () { this.style.display = 'none'; } }) : null,
        pvFoot ? h('span', { class: 'ee-foot-text' }, rs(pvFoot) + ' •') : null,
        h('span', { class: 'ee-foot-time' }, new Date().toLocaleString(SSA.lang())),
      ]));
      preview.innerHTML = '';
      preview.appendChild(main);
      if (model.thumbnail.url) preview.appendChild(h('div', { class: 'ee-thumb' }, h('img', { src: model.thumbnail.url, onerror: function () { this.style.display = 'none'; } })));
      // Extra embeds render as smaller cards under the first — enough to see their order and
      // colours, which is what goes wrong once there is more than one.
      pvExtra.innerHTML = '';
      // An extra embed can carry MORE than the four things its editor offers: adopting an existing
      // multi-embed message with /fetch brings its author and fields along, and they are sent. The
      // preview draws them for the same reason it draws the footer — it is supposed to show the
      // message, not the subset of the message this editor happens to have inputs for.
      (model.extraEmbeds || []).forEach(function (ex) {
        var card = h('div', { class: 'ee-embed ee-embed-x' });
        card.style.borderLeftColor = ex.color || '#ff6a1a';
        var inner = h('div', { class: 'ee-main' });
        if (ex.author && ex.author.name) {
          inner.appendChild(h('div', { class: 'ee-author' }, [
            ex.author.icon_url ? h('img', { src: ex.author.icon_url, onerror: function () { this.style.display = 'none'; } }) : null,
            rs(ex.author.name),
          ]));
        }
        if (ex.title) inner.appendChild(h('div', { class: 'ee-title' + (ex.url ? '' : ' plain'), html: mdToHtml(rs(ex.title)) }));
        if (ex.description) inner.appendChild(h('div', { class: 'ee-desc', html: mdToHtml(rs(ex.description)) }));
        if (Array.isArray(ex.fields) && ex.fields.length) inner.appendChild(fieldGrid(ex.fields));
        if (ex.image && ex.image.url) inner.appendChild(h('div', { class: 'ee-img' }, h('img', { src: ex.image.url, onerror: function () { this.style.display = 'none'; } })));
        card.appendChild(inner);
        if (ex.thumbnail && ex.thumbnail.url) card.appendChild(h('div', { class: 'ee-thumb' }, h('img', { src: ex.thumbnail.url, onerror: function () { this.style.display = 'none'; } })));
        pvExtra.appendChild(card);
      });
      pvBtns.innerHTML = '';
      (model.selects || []).forEach(function (sl) {
        pvBtns.appendChild(h('div', { class: 'ee-pv-sel' }, (sl.placeholder || T('pl.discord-embeds.pv.selectPlaceholder', 'Select an option')) + '  ▾'));
      });
      model.buttons.forEach(function (b) { pvBtns.appendChild(h('button', { class: 'ee-pv-btn s' + (b.style || '1'), type: 'button' }, (b.emoji ? b.emoji + ' ' : '') + (b.label || T('pl.discord-embeds.pv.buttonLabel', 'Button')))); });
    }

    var editorPane = h('div', { class: 'ee-wrap' }, [form, h('div', { class: 'ee-col ee-pv' }, [h('div', { class: 'ee-pvlabel' }, T('pl.discord-embeds.pv.label', 'Preview')), pvContent, preview, pvExtra, pvBtns])]);

    /* ⚠ ONE HANDLE FOR THE LIFE OF THE EDITOR, AND WHAT THE REBUILD MUST CARRY.
     *
     * `setValue` rebuilds the editor from scratch, which is right for the form and was wrong for
     * three things the old closure held and the new one started without:
     *   • WHICH POSTED MESSAGE IS BEING EDITED. "Edit" on a sent message set it and then called
     *     setValue, so the rebuilt editor said "Send to channel" and posted a SECOND copy instead of
     *     updating the first. Loading a message by its link did the same.
     *   • THE UNDO HISTORY. Undo itself goes through setValue, so the first Ctrl+Z emptied both
     *     stacks: Redo never worked and a second Undo did nothing.
     *   • THE HANDLE. Another screen keeps what `mount()` returned; after a rebuild its `problems()`
     *     and `getValue()` answered about the OLD model, so a save checked the limits of a version
     *     that was no longer on the screen.
     * The handle is now kept and re-pointed at each rebuild, and the rest travels in `_carry`. */
    var editor = opts._handle || {};
    editor.getValue = function () { return clone(model); };
    // What Discord would refuse about this message right now. Send and Schedule already checked
    // it; SAVING did not, so an over-long title stored cleanly and the damage only surfaced the
    // next time that embed fired, with nothing connecting it to the edit that caused it.
    editor.problems = function () { return limitProblems(); };
    editor.setValue = function (v) {
      model = Object.assign(defaultModel(), clone(v || {}));
      // A value loaded from outside (a template, a sent message) is a new state on the undo stack;
      // the one Undo itself restores is not.
      if (!undoBusy) {
        var snapV = JSON.stringify(model);
        if (undoStack[undoStack.length - 1] !== snapV) { undoStack.push(snapV); if (undoStack.length > UNDO_MAX) undoStack.shift(); }
        redoStack.length = 0;
      }
      var carry = { editing: (typeof editing !== 'undefined') ? editing : null, undo: undoStack, redo: redoStack,
        channel: (typeof chanSel !== 'undefined' && chanSel) ? chanSel.value : '' };
      container.innerHTML = '';
      buildEditor(container, Object.assign({}, opts, { value: model, _handle: editor, _carry: carry }));
    };
    editor.destroy = function () { container.innerHTML = ''; };

    // Embedded in another plugin: just the editor. Its host owns saving and its own layout.
    //
    // The branding load has to happen HERE too, not only on the standalone path further down. This
    // return used to come first, so Built-in Embeds and Custom Live Embeds — the two tabs that mount
    // the editor this way — never learned the bot's footer and drew one containing nothing but a
    // date. Which is exactly the "sometimes there is a footer, sometimes not" the preview was
    // reported for: the ones that showed it were the kinds whose own sample happened to carry one.
    if (!opts.standalone) {
      container.appendChild(editorPane);
      renderPreview(); renderLimits();
      withBranding(renderPreview);
      return editor;
    }

    // ── standalone: three pages ─────────────────────────────────────────────────
    var chanSel = h('select', {}, [h('option', { value: '' }, T('pl.discord-embeds.send.loadingChannels', 'Loading channels…'))]);
    api('/channels').then(function (list) {
      chanSel.innerHTML = '';
      chanSel.appendChild(h('option', { value: '' }, list && list.length
        ? T('pl.discord-embeds.send.pickChannel', '— pick a channel —')
        : T('pl.discord-embeds.send.noChannels', 'No channels (bot offline?)')));
      (list || []).forEach(function (c) { chanSel.appendChild(h('option', { value: c.id }, '#' + c.name)); });
      // The channel this editor was on before a rebuild, else the one being edited, else the
      // default from Settings. A value the list does not hold is simply not selected.
      var want = (editing && editing.channelId) || (carried && carried.channel) || '';
      if (want) chanSel.value = want;
      else window.eeSettingsLoad().then(function (st) { if (!chanSel.value && st && st.defaultChannelId) chanSel.value = st.defaultChannelId; });
    }).catch(function (err) {
      // An empty dropdown that failed to load must not read as "there are no channels" — that is a
      // sentence about the DISCORD SERVER, and the truth here is that this could not be asked at
      // all. Without this the box was left on "Loading channels…" forever, on a rejected promise
      // nothing here ever caught.
      chanSel.innerHTML = '';
      chanSel.appendChild(h('option', { value: '' }, T('pl.discord-embeds.send.channelsFailed', 'Could not load channels — {why}', { why: why(err) })));
    });

    var sendStatus = h('span', { class: 'ee-empty' });
    var editing = null;
    var sendBtn = h('button', { class: 'ee-btn primary', type: 'button' }, T('pl.discord-embeds.send.button', 'Send to channel'));
    var newBtn = h('button', { class: 'ee-btn', type: 'button', style: 'display:none' }, T('pl.discord-embeds.send.new', 'New message'));
    var editNote = h('div', { class: 'ee-empty' });
    function setEditing(entry) {
      editing = entry;
      sendBtn.textContent = entry ? T('pl.discord-embeds.send.update', 'Update message') : T('pl.discord-embeds.send.button', 'Send to channel');
      newBtn.style.display = entry ? '' : 'none';
      // Two whole sentences rather than one with an optional tail: a translator needs the channel in
      // the place their own grammar puts it, which is not always the end.
      editNote.textContent = !entry ? ''
        : (entry.channelName
          ? T('pl.discord-embeds.send.editingIn', 'Editing the message posted {when} in #{channel}', { when: new Date(entry.sentAt).toLocaleString(SSA.lang()), channel: entry.channelName })
          : T('pl.discord-embeds.send.editing', 'Editing the message posted {when}', { when: new Date(entry.sentAt).toLocaleString(SSA.lang()) }));
      if (entry && entry.channelId) chanSel.value = entry.channelId;
    }
    newBtn.addEventListener('click', function () { setEditing(null); });
    if (carried && carried.editing) setEditing(carried.editing);
    sendBtn.addEventListener('click', function () {
      var probs = limitProblems();
      if (probs.length) { sendStatus.textContent = T('pl.discord-embeds.send.tooLong', 'Too long: {what}', { what: probs[0] }); return; }   // Discord would reject it anyway
      if (!chanSel.value && !editing) { sendStatus.textContent = T('pl.discord-embeds.send.needChannel', 'Pick a channel first.'); return; }
      // Mentions in the message TEXT really do ping everyone — unlike the same text inside the
      // embed, which never does. One confirm is cheap next to notifying a whole server by accident.
      var ping = /(^|\s)@(everyone|here)\b/.exec(model.content || '');
      if (ping && !confirm(T('pl.discord-embeds.send.pingConfirm', 'This will ping @{who} — everyone in the channel gets a notification. Send it?', { who: ping[2] }))) {
        sendStatus.textContent = T('pl.discord-embeds.send.cancelled', 'Cancelled.');
        return;
      }
      var body = {
        channelId: editing ? editing.channelId : chanSel.value,
        channelName: (chanSel.options[chanSel.selectedIndex] || {}).text || '',
        embed: clone(model), buttons: model.buttons, selects: model.selects || [],
        extraEmbeds: model.extraEmbeds || [], content: model.content || '',
      };
      if (editing) body.messageId = editing.messageId;
      sendStatus.textContent = editing ? T('pl.discord-embeds.send.updating', 'Updating…') : T('pl.discord-embeds.send.sending', 'Sending…');
      api(editing ? '/edit' : '/send', { method: 'POST', body: body }).then(function (r) {
        sendStatus.textContent = (r && r.ok)
          ? (editing ? T('pl.discord-embeds.send.updated', 'Updated ✓') : T('pl.discord-embeds.send.sent', 'Sent ✓'))
          : (r ? T('pl.discord-embeds.failedWhy', 'Failed: {why}', { why: refusal(r) }) : T('pl.discord-embeds.failed', 'Failed'));
      }).catch(function (err) {
        // A rejected request is not the 200-with-refusal `Failed:` above — it never reached Discord
        // at all, and the sentence has to lead with what did NOT happen: nothing was sent or
        // updated, whatever this screen showed a moment ago is still what Discord has.
        sendStatus.textContent = editing
          ? T('pl.discord-embeds.send.notUpdated', 'NOT updated — {why}', { why: why(err) })
          : T('pl.discord-embeds.send.notSent', 'NOT sent — {why}', { why: why(err) });
      });
    });
    // Adopt a message this editor never sent — paste its link (or its id). Right-click a message
    // in Discord → Copy Message Link. Without this, anything posted before this plugin existed, or
    // by another feature, could never be corrected here.
    var loadInp = h('input', { type: 'text', placeholder: T('pl.discord-embeds.ph.messageLink', 'https://discord.com/channels/…  or a message id'), class: 'ee-loadinp' });
    var loadStatus = h('span', { class: 'ee-empty' });
    var loadBtn = h('button', { class: 'ee-btn', type: 'button' }, T('pl.discord-embeds.load.button', 'Load message'));
    loadBtn.addEventListener('click', function () {
      var v = loadInp.value.trim();
      if (!v) { loadStatus.textContent = T('pl.discord-embeds.load.needInput', 'Paste a message link or id.'); return; }
      // A link carries the channel; a bare id needs the channel picked above.
      var m = /channels\/\d+\/(\d+)\/(\d+)/.exec(v);
      var chId = m ? m[1] : chanSel.value;
      var msgId = m ? m[2] : (/^\d+$/.test(v) ? v : '');
      if (!chId || !msgId) {
        loadStatus.textContent = m ? T('pl.discord-embeds.load.badLink', 'Could not read that link.')
          : T('pl.discord-embeds.load.needChannel', 'Pick the channel first, or paste the full link.');
        return;
      }
      loadStatus.textContent = T('pl.discord-embeds.loading', 'Loading…');
      api('/fetch', { method: 'POST', body: { channelId: chId, messageId: msgId } }).then(function (r) {
        if (!r || !r.ok) { loadStatus.textContent = r ? T('pl.discord-embeds.load.failedWhy', 'Could not load it — {why}', { why: refusal(r) }) : T('pl.discord-embeds.load.failed', 'Could not load it.'); return; }
        loadStatus.textContent = T('pl.discord-embeds.load.loaded', 'Loaded — editing it now.');
        setEditing({ messageId: r.messageId, channelId: r.channelId, channelName: '', sentAt: r.sentAt, title: r.embed.title || '' });
        var v2 = r.embed; v2.content = r.content || '';
        editor.setValue(v2);
      }).catch(function (err) { loadStatus.textContent = T('pl.discord-embeds.load.failedWhy', 'Could not load it — {why}', { why: why(err) }); });
    });

    undoBtn = h('button', { class: 'ee-btn', type: 'button', title: T('pl.discord-embeds.tip.undo', 'Undo (Ctrl+Z)'), onclick: doUndo }, '↶ ' + T('pl.discord-embeds.btn.undo', 'Undo'));
    redoBtn = h('button', { class: 'ee-btn', type: 'button', title: T('pl.discord-embeds.tip.redo', 'Redo (Ctrl+Shift+Z)'), onclick: doRedo }, '↷ ' + T('pl.discord-embeds.btn.redo', 'Redo'));
    syncUndoBtns();
    // Ctrl+Z inside a textarea is the browser's own undo, which only knows about that one box —
    // ours restores the whole embed, so it takes over.
    container.addEventListener('keydown', function (e) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      var k = String(e.key || '').toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); doRedo(); }
    });

    // Scheduling. Kept next to Send because it is the same decision — now, or later.
    var whenInp = h('input', { type: 'datetime-local', class: 'ee-loadinp' });
    var schedStatus = h('span', { class: 'ee-empty' });
    var schedBtn = h('button', { class: 'ee-btn', type: 'button' }, T('pl.discord-embeds.sched.button', 'Schedule'));
    schedBtn.addEventListener('click', function () {
      var probs = limitProblems();
      if (probs.length) { schedStatus.textContent = T('pl.discord-embeds.send.tooLong', 'Too long: {what}', { what: probs[0] }); return; }
      if (!chanSel.value) { schedStatus.textContent = T('pl.discord-embeds.send.needChannel', 'Pick a channel first.'); return; }
      if (!whenInp.value) { schedStatus.textContent = T('pl.discord-embeds.sched.needTime', 'Pick a date and time.'); return; }
      var at = new Date(whenInp.value).getTime();
      if (!at || isNaN(at)) { schedStatus.textContent = T('pl.discord-embeds.sched.badTime', 'That time is not valid.'); return; }
      // The same question Send asks: a booked @everyone pings the whole channel just the same.
      var ping = /(^|\s)@(everyone|here)\b/.exec(model.content || '');
      if (ping && !confirm(T('pl.discord-embeds.send.pingConfirm', 'This will ping @{who} — everyone in the channel gets a notification. Send it?', { who: ping[2] }))) {
        schedStatus.textContent = T('pl.discord-embeds.send.cancelled', 'Cancelled.');
        return;
      }
      schedStatus.textContent = T('pl.discord-embeds.sched.scheduling', 'Scheduling…');
      api('/scheduled', { method: 'POST', body: {
        channelId: chanSel.value, channelName: (chanSel.options[chanSel.selectedIndex] || {}).text || '',
        at: at, embed: clone(model), extraEmbeds: model.extraEmbeds || [],
        buttons: model.buttons, selects: model.selects || [], content: model.content || '',
      } }).then(function (r) {
        schedStatus.textContent = (r && r.ok) ? T('pl.discord-embeds.sched.done', 'Scheduled ✓')
          : (r ? T('pl.discord-embeds.failedWhy', 'Failed: {why}', { why: refusal(r) }) : T('pl.discord-embeds.failed', 'Failed'));
        if (r && r.ok) loadScheduled();
      }).catch(function (err) { schedStatus.textContent = T('pl.discord-embeds.sched.notScheduled', 'NOT scheduled — {why}', { why: why(err) }); });
    });

    form.appendChild(sec(T('pl.discord-embeds.sec.send', 'Send'), [
      h('label', { class: 'ee-f' }, [h('span', {}, T('pl.discord-embeds.f.channel', 'Channel')), chanSel]),
      h('div', { class: 'ee-actions' }, [sendBtn, newBtn, sendStatus]),
      editNote,
      h('div', { class: 'ee-loadrow' }, [whenInp, schedBtn, schedStatus]),
      h('div', { class: 'ee-loadrow' }, [loadInp, loadBtn, loadStatus]),
      h('div', { class: 'ee-actions' }, [undoBtn, redoBtn]),
    ], true));

    // Templates — its own page. A searchable, paged table with ticks: templates accumulate the way
    // saved files do, and are found by a name somebody half remembers.
    var tplPane = h('div', { class: 'ee-page' });
    var tplData = {};
    var tplTable = null, tplBulk = null;
    // Where a failed load of this page's own list goes. Without this the pane sat on whatever it
    // last showed — nothing, on the first visit — with no way back short of reloading the whole
    // panel, because a rejected `api('/templates')` had nothing downstream of it to catch it.
    function tplLoadFailed(err) {
      tplPane.innerHTML = '';
      var retry = h('button', { type: 'button', class: 'ee-btn', onclick: loadTpls }, T('pl.discord-embeds.tryAgain', 'Try again'));
      tplPane.appendChild(h('div', { class: 'ee-empty' }, [
        document.createTextNode(T('pl.discord-embeds.listFailed', 'This list could not load — {why} ', { why: why(err) })),
        retry,
      ]));
    }
    function tplRows() { return Object.keys(tplData).sort(function (a, b) { return a.localeCompare(b); }).map(function (n) { return { name: n, data: tplData[n] || {} }; }); }
    function tplText(r) { return r.name + ' ' + ((r.data && r.data.title) || ''); }
    function drawTpls() {
      tplPane.innerHTML = '';
      tplBulk = window.eeBulk({
        idOf: function (r) { return r.name; },
        shown: function () { return window.eeShown(tplRows(), tplTable, tplText); },
        onChange: function () { if (tplTable) tplTable.refresh(); },
        actions: [{ label: T('pl.discord-embeds.bulk.delete', 'Delete ticked'), danger: true, run: function (names) {
          if (!confirm(T('pl.discord-embeds.tpl.deleteManyConfirm', 'Delete {n} templates?', { n: names.length }))) return false;
          return api('/templates/delete', { method: 'POST', body: { names: names } }).then(loadTpls)
            .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.notDeleted', 'NOT deleted — {why}', { why: why(err) }), 'error'); } catch (e) {} return false; });
        } }],
      });
      var saveBtn = h('button', { class: 'ee-btn primary', type: 'button', onclick: function () {
        var n = prompt(T('pl.discord-embeds.tpl.savePrompt', 'Save the current embed as:'));
        if (!n) return;
        api('/templates', { method: 'POST', body: { name: n, data: clone(model) } }).then(loadTpls)
          .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.notSaved', 'NOT saved — {why}', { why: why(err) }), 'error'); } catch (e) {} });
      } }, T('pl.discord-embeds.tpl.saveCurrent', 'Save current embed'));
      tplTable = SSA.table({
        columns: [
          tplBulk.column(),
          { key: 'name', label: T('pl.discord-embeds.f.name', 'Name'), sort: true, sortVal: function (r) { return r.name.toLowerCase(); }, render: function (r) { return h('b', {}, r.name); } },
          { key: 'title', label: T('pl.discord-embeds.f.title', 'Title'), render: function (r) { return h('span', { class: 'ee-hmeta' }, (r.data && r.data.title) || T('pl.discord-embeds.noTitle', '(no title)')); } },
          { key: 'act', label: '', tdClass: 'ee-rowacts', render: function (r) {
            return h('span', { class: 'ee-rowbtns' }, [
              h('button', { class: 'ee-btn xs', type: 'button', onclick: function () { editor.setValue(r.data); } }, T('pl.discord-embeds.tpl.load', 'Load')),
              h('button', { class: 'ee-btn xs danger', type: 'button', title: T('pl.discord-embeds.tip.remove', 'Remove'), onclick: function () {
                // The quotes are ESCAPED rather than typed: a bare `"` inside the fallback is a string
                // the locale reader cannot see whole, and its value rules then go quiet on this key.
                if (!confirm(T('pl.discord-embeds.tpl.deleteConfirm', 'Delete \"{name}\"?', { name: r.name }))) return;
                api('/templates/delete', { method: 'POST', body: { name: r.name } }).then(loadTpls)
                  .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.notDeleted', 'NOT deleted — {why}', { why: why(err) }), 'error'); } catch (e) {} });
              } }, '✕'),
            ]);
          } },
        ],
        rows: tplRows,
        search: tplText,
        searchPlaceholder: T('pl.discord-embeds.tpl.search', 'Search templates…'),
        pageSize: 25,
        sort: { key: 'name', dir: 'asc' },
        // The page this sends somebody to is one of this editor's own three, named from the same key
        // the tab strip draws itself from — so it cannot drift from what is on the button.
        empty: T('pl.discord-embeds.tpl.none', 'No templates yet. Build an embed on the {tab} tab, then save it here.', { tab: T('pl.discord-embeds.page.editor', 'Editor') }),
        toolbar: [saveBtn],
      });
      tplPane.appendChild(tplTable.el);
      tplPane.appendChild(tplBulk.bar);
      // Moving a layout between servers or into another plugin. The editor model is the format.
      tplPane.appendChild(h('details', { class: 'ee-sec' }, [h('summary', {}, T('pl.discord-embeds.tpl.json', 'JSON (import / export)')), h('div', { class: 'ee-body' }, (function () {
        var ta = h('textarea', { rows: 8, style: 'width:100%' });
        return [ta, h('div', { class: 'ee-actions' }, [
          h('button', { class: 'ee-btn', type: 'button', onclick: function () { ta.value = JSON.stringify(clone(model), null, 2); } }, T('pl.discord-embeds.tpl.export', 'Export current')),
          // `SSA.toast`, not `alert()`: the parser's own message names the character it stopped at.
          h('button', { class: 'ee-btn', type: 'button', onclick: function () { try { editor.setValue(JSON.parse(ta.value)); SSA.toast(T('pl.discord-embeds.tpl.imported', 'Imported')); } catch (e) { try { SSA.toast(T('pl.discord-embeds.tpl.badJson', 'That is not valid JSON — {why}', { why: (e && e.message ? e.message : T('pl.discord-embeds.tpl.unreadable', 'it could not be read')) }), 'error'); } catch (x) { /* nothing left to try */ } } } }, T('pl.discord-embeds.tpl.import', 'Import')),
        ])];
      })())]));
    }
    function loadTpls() {
      if (!tplTable) { tplPane.innerHTML = ''; tplPane.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.loading', 'Loading…'))); }
      return api('/templates').then(function (t) {
        tplData = (t && typeof t === 'object') ? t : {};
        if (!tplTable || !tplTable.el.isConnected) drawTpls();
        tplBulk.prune(tplRows());
        tplTable.refresh();
      }).catch(function (err) { tplTable = null; tplLoadFailed(err); });
    }

    // Sent messages — its own page: what is booked, then what went out. Both lists are tables with
    // search, pages and ticks, because both only grow.
    var histPane = h('div', { class: 'ee-page' });
    var schedBox = h('div', {});
    var schedData = [];
    var schedTable = null, schedBulk = null;
    function schedText(r) { return (r.title || '') + ' ' + (r.channelName || ''); }
    function drawSched() {
      schedBox.innerHTML = '';
      schedBulk = window.eeBulk({
        idOf: function (r) { return r.id; },
        shown: function () { return window.eeShown(schedData, schedTable, schedText); },
        onChange: function () { if (schedTable) schedTable.refresh(); },
        actions: [{ label: T('pl.discord-embeds.bulk.cancel', 'Cancel ticked'), danger: true, run: function (ids) {
          if (!confirm(T('pl.discord-embeds.sched.cancelManyConfirm', 'Cancel {n} scheduled messages?', { n: ids.length }))) return false;
          return api('/scheduled/delete', { method: 'POST', body: { ids: ids } }).then(loadScheduled)
            .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.sched.notCancelled', 'NOT cancelled — {why}', { why: why(err) }), 'error'); } catch (e) {} return false; });
        } }],
      });
      schedTable = SSA.table({
        columns: [
          schedBulk.column(),
          { key: 'at', label: T('pl.discord-embeds.col.when', 'When'), sort: true, sortVal: function (r) { return r.at; }, render: function (r) {
            return h('span', { class: 'ee-when' + (r.at <= Date.now() ? ' due' : '') }, new Date(r.at).toLocaleString(SSA.lang()));
          } },
          { key: 'title', label: T('pl.discord-embeds.f.title', 'Title'), render: function (r) { return h('b', {}, r.title || T('pl.discord-embeds.noTitle', '(no title)')); } },
          { key: 'ch', label: T('pl.discord-embeds.f.channel', 'Channel'), render: function (r) { return h('span', { class: 'ee-hmeta' }, window.eeChan(r.channelName) || r.channelId || ''); } },
          { key: 'act', label: '', tdClass: 'ee-rowacts', render: function (r) {
            return h('span', { class: 'ee-rowbtns' }, [
              h('button', { class: 'ee-btn xs', type: 'button', title: T('pl.discord-embeds.tip.copyIntoEditor', 'Load a copy into the editor'),
                onclick: function () { setEditing(null); editor.setValue((r.data && r.data.embed) || {}); } }, T('pl.discord-embeds.btn.copy', 'Copy')),
              h('button', { class: 'ee-btn xs danger', type: 'button', title: T('pl.discord-embeds.tip.cancelIt', 'Cancel it'),
                onclick: function () {
                  api('/scheduled/delete', { method: 'POST', body: { id: r.id } }).then(loadScheduled)
                    .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.sched.notCancelled', 'NOT cancelled — {why}', { why: why(err) }), 'error'); } catch (e) {} });
                } }, '✕'),
            ]);
          } },
        ],
        rows: function () { return schedData; },
        search: schedText,
        searchPlaceholder: T('pl.discord-embeds.sched.search', 'Search scheduled messages…'),
        pageSize: 10,
        sort: { key: 'at', dir: 'asc' },
        empty: T('pl.discord-embeds.sched.none', 'Nothing is scheduled. Use {button} on the {tab} tab.', { button: T('pl.discord-embeds.sched.button', 'Schedule'), tab: T('pl.discord-embeds.page.editor', 'Editor') }),
      });
      schedBox.appendChild(h('div', { class: 'ee-pvlabel' }, T('pl.discord-embeds.sched.waiting', 'Waiting to be sent')));
      schedBox.appendChild(schedTable.el);
      schedBox.appendChild(schedBulk.bar);
    }
    function loadScheduled() {
      return api('/scheduled').then(function (list) {
        schedData = Array.isArray(list) ? list : [];
        if (!schedTable || !schedTable.el.isConnected) drawSched();
        schedBulk.prune(schedData);
        schedTable.refresh();
      }).catch(function (err) {
        // This box sits above the sent list — a failure here must say so on its own rather than
        // leaving whatever it last showed looking like "there is nothing scheduled".
        schedTable = null;
        schedBox.innerHTML = '';
        schedBox.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.sched.loadFailed', 'Could not load scheduled messages — {why}.', { why: why(err) })));
      });
    }
    var histBox = h('div', {});
    var histData = [];
    var histTable = null, histBulk = null;
    function histText(r) { return (r.title || '') + ' ' + (r.channelName || ''); }
    /** Delete each ticked message in Discord, one after another, and say how many went. */
    function deleteMany(entries) {
      var done = 0, failed = [];
      var step = function (i) {
        if (i >= entries.length) return Promise.resolve();
        var e = entries[i];
        return api('/delete', { method: 'POST', body: { channelId: e.channelId, messageId: e.messageId } })
          .then(function (r) { if (r && r.ok === false) failed.push(refusal(r)); else done++; })
          .catch(function (err) { failed.push(why(err)); })
          .then(function () { return step(i + 1); });
      };
      return step(0).then(function () {
        if (editing && entries.some(function (x) { return x.messageId === editing.messageId; })) setEditing(null);
        try {
          SSA.toast(failed.length
            ? T('pl.discord-embeds.hist.deletedSome', 'Deleted {n}; {m} were not: {why}', { n: done, m: failed.length, why: failed[0] })
            : T('pl.discord-embeds.hist.deletedAll', 'Deleted {n} in Discord.', { n: done }), failed.length ? 'error' : undefined);
        } catch (x) { /* toast optional */ }
        return loadHistory();
      });
    }
    function drawHist() {
      histBox.innerHTML = '';
      histBulk = window.eeBulk({
        idOf: function (r) { return r.messageId; },
        shown: function () { return window.eeShown(histData, histTable, histText); },
        onChange: function () { if (histTable) histTable.refresh(); },
        actions: [
          { label: T('pl.discord-embeds.bulk.forget', 'Remove ticked from the list'), run: function (ids) {
            return api('/history/forget', { method: 'POST', body: { messageIds: ids } }).then(loadHistory)
              .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.hist.notCleared', 'NOT cleared — {why}', { why: why(err) }), 'error'); } catch (e) {} return false; });
          } },
          { label: T('pl.discord-embeds.bulk.deleteDiscord', 'Delete ticked in Discord'), danger: true, run: function (ids) {
            if (!confirm(T('pl.discord-embeds.hist.deleteManyConfirm', 'Delete {n} messages in Discord?', { n: ids.length }))) return false;
            var pick = {}; ids.forEach(function (id) { pick[id] = 1; });
            return deleteMany(histData.filter(function (x) { return pick[x.messageId]; }));
          } },
        ],
      });
      var clearBtn = h('button', { class: 'ee-btn', type: 'button', onclick: function () {
        if (!confirm(T('pl.discord-embeds.hist.clearConfirm', 'Clear the list? Messages in Discord are not touched.'))) return;
        api('/history/clear', { method: 'POST', body: {} }).then(loadHistory)
          .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.hist.notCleared', 'NOT cleared — {why}', { why: why(err) }), 'error'); } catch (e) {} });
      } }, T('pl.discord-embeds.hist.clear', 'Clear list'));
      histTable = SSA.table({
        columns: [
          histBulk.column(),
          { key: 'at', label: T('pl.discord-embeds.col.when', 'When'), sort: true, sortVal: function (r) { return r.editedAt || r.sentAt || 0; }, render: function (r) {
            return h('span', {}, new Date(r.editedAt || r.sentAt).toLocaleString(SSA.lang()) + (r.editedAt ? ' · ' + T('pl.discord-embeds.hist.edited', 'edited') : ''));
          } },
          { key: 'title', label: T('pl.discord-embeds.f.title', 'Title'), render: function (r) { return h('b', {}, r.title || T('pl.discord-embeds.noTitle', '(no title)')); } },
          { key: 'ch', label: T('pl.discord-embeds.f.channel', 'Channel'), render: function (r) { return h('span', { class: 'ee-hmeta' }, window.eeChan(r.channelName) || r.channelId || ''); } },
          { key: 'act', label: '', tdClass: 'ee-rowacts', render: function (r) {
            return h('span', { class: 'ee-rowbtns' }, [
              h('button', { class: 'ee-btn xs', type: 'button', title: T('pl.discord-embeds.tip.editOriginal', 'Load it and update the original in place'),
                onclick: function () { setEditing(r); editor.setValue((r.data && r.data.embed) || {}); } }, T('pl.discord-embeds.btn.edit', 'Edit')),
              h('button', { class: 'ee-btn xs', type: 'button', title: T('pl.discord-embeds.tip.copyLeaving', 'Load a copy, leaving the original alone'),
                onclick: function () { setEditing(null); editor.setValue((r.data && r.data.embed) || {}); } }, T('pl.discord-embeds.btn.copy', 'Copy')),
              h('button', { class: 'ee-btn xs danger', type: 'button', title: T('pl.discord-embeds.tip.deleteInDiscord', 'Delete it in Discord'),
                onclick: function () {
                  if (!confirm(T('pl.discord-embeds.hist.deleteConfirm', 'Delete that message in Discord?'))) return;
                  api('/delete', { method: 'POST', body: { channelId: r.channelId, messageId: r.messageId } })
                    .then(function (res) {
                      // A 200 that itself refuses (`{ok:false}`) is not a deletion: Discord still has
                      // the message, so `editing` stays and the list is not reloaded as if it were gone.
                      if (res && res.ok === false) { try { SSA.toast(T('pl.discord-embeds.notDeleted', 'NOT deleted — {why}', { why: refusal(res) }), 'error'); } catch (e) {} return; }
                      if (editing && editing.messageId === r.messageId) setEditing(null);
                      loadHistory();
                    })
                    .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.notDeleted', 'NOT deleted — {why}', { why: why(err) }), 'error'); } catch (e) {} });
                } }, '✕'),
            ]);
          } },
        ],
        rows: function () { return histData; },
        search: histText,
        searchPlaceholder: T('pl.discord-embeds.hist.search', 'Search sent messages…'),
        pageSize: 25,
        sort: { key: 'at', dir: 'desc' },
        empty: T('pl.discord-embeds.hist.none', 'Nothing sent yet.'),
        toolbar: [clearBtn],
      });
      histBox.appendChild(h('div', { class: 'ee-pvlabel' }, T('pl.discord-embeds.page.sent', 'Sent messages')));
      histBox.appendChild(histTable.el);
      histBox.appendChild(histBulk.bar);
    }
    function loadHistory() {
      if (!histTable) { histBox.innerHTML = ''; histBox.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.loading', 'Loading…'))); }
      return api('/history').then(function (list) {
        histData = Array.isArray(list) ? list : [];
        if (!histTable || !histTable.el.isConnected) drawHist();
        histBulk.prune(histData);
        histTable.refresh();
      }).catch(function (err) {
        histTable = null;
        histBox.innerHTML = '';
        var retry = h('button', { type: 'button', class: 'ee-btn', onclick: loadHistory }, T('pl.discord-embeds.tryAgain', 'Try again'));
        histBox.appendChild(h('div', { class: 'ee-empty' }, [
          document.createTextNode(T('pl.discord-embeds.listFailed', 'This list could not load — {why} ', { why: why(err) })),
          retry,
        ]));
      });
    }

    var PAGES = [['edit', T('pl.discord-embeds.page.editor', 'Editor'), editorPane],
      ['tpl', T('pl.discord-embeds.page.templates', 'Templates'), tplPane],
      ['hist', T('pl.discord-embeds.page.sent', 'Sent messages'), histPane]];
    var nav = h('div', { class: 'ee-tabs' });
    // The panel's segmented control where the manager has it: three views of one screen, not three tabs.
    var seg = (SSA.ui && typeof SSA.ui.segmented === 'function')
      ? SSA.ui.segmented({ label: T('pl.discord-embeds.page.label', 'View'), value: 'edit',
        options: PAGES.map(function (p) { return { value: p[0], label: p[1] }; }), onChange: function (v) { go(v); } })
      : null;
    function go(id) {
      closePop();
      PAGES.forEach(function (p) { p[2].style.display = p[0] === id ? '' : 'none'; });
      if (seg) { if (seg.get() !== id) seg.set(id); }
      else nav.querySelectorAll('.ee-tab').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-p') === id); });
      if (id === 'tpl') loadTpls();
      if (id === 'hist') { loadScheduled(); loadHistory(); }
    }
    if (seg) nav = h('div', { class: 'ee-seg' }, [seg.el]);
    else PAGES.forEach(function (p) {
      nav.appendChild(h('button', { class: 'ee-tab', 'data-p': p[0], type: 'button', onclick: function () { go(p[0]); } }, p[1]));
    });
    container.appendChild(nav);
    histPane.appendChild(schedBox);
    histPane.appendChild(histBox);
    PAGES.forEach(function (p) { container.appendChild(p[2]); });
    go('edit');

    // The bot's footer, for the PREVIEW only. It is no longer written into the model: the manager
    // stamps it at send time on every embed, so storing a copy in the template would just be a stale
    // duplicate that goes wrong the moment the branding changes.
    withBranding(renderPreview);

    renderPreview(); renderLimits();
    return editor;
  }

  // reusable component for OTHER plugins
  SSA.provide('embed-editor', { mount: buildEditor, defaultModel: defaultModel });

  // standalone editor tab
  SSA.ready(function () {
    if (eeKit) {
      SSA.registerTab({ id: 'embed-editor', label: T('pl.discord-embeds.name', 'Discord Embeds'), icon: '📝', premium: true, render: window.eeKitRender });
      return;
    }
    SSA.registerTab({
      id: 'embed-editor', label: T('pl.discord-embeds.tab.editor', 'Embeds'), icon: '📝', premium: true,
      render: function (el) {
        el.innerHTML = '';
        // Asked now, with the header's own status, rather than after the channel list arrives.
        window.eeSettingsLoad();
        el.appendChild(window.eeTop(T('pl.discord-embeds.head.editor', 'Write &amp; send'),
          T('pl.discord-embeds.head.editorSub', 'Write, preview as Discord shows it, send, or fix a posted message.')));
        var host = h('div', { style: 'padding:0 16px 16px' });
        el.appendChild(host);
        buildEditor(host, { standalone: true });
      },
    });
  });
}());

/* ── styler half — built-in embed restyling + custom live embeds ───────────────────
   Its own IIFE, so nothing here shares a name with the editor above. It must come SECOND:
   it mounts the editor through SSA.consume('embed-editor'), which the editor registers on
   load. */
/* Styler half — admin UI. Pick any built-in manager embed, toggle customization on,
   and design the style overrides with the editor above (same plugin). Saves all
   kinds at once; changes apply to the next embed the manager sends. */
(function () {
  // Same client, same reasoning as the editor half's own copy above: `SSA.apiClient()` captured
  // here at the top of this IIFE, because this half resolves to the same plugin id but is a
  // separate scope with its own set of call sites. The fetch wrapper this replaced had the
  // identical pair of holes — a body that was not JSON swallowed by `r.json().catch(() => ({}))`,
  // and no `.catch` on the fetch itself, so a dropped connection rejected with nothing downstream
  // to catch it. It DID read `r.ok`, which is why the old comment below could tell the 401 story —
  // but a network failure still went unhandled, and the `_httpError` sentinel it used is gone now
  // that a failure REJECTS instead of resolving to a tagged object.
  var api = SSA.apiClient();
  // This IIFE shares no scope with the editor's, so it binds the panel's translator again. Same
  // dictionary, same keys — a key written on one side is the one the other side reads.
  var T = SSA.t;
  // One sentence for a failure, the route's own words first. Used by every catch in this IIFE.
  function why(err) { return window.eeRefusal(err); }
  var refusal = window.eeRefusal;
  /* THE SWITCH THIS TAB'S PROSE SENDS AN OWNER TO, NAMED ONCE.
   *
   * Two sentences on the Built-in Embeds tab tell an owner to turn on "Replace fields", and it is a
   * checkbox on that same card. Writing the words into the sentence and into the label separately is
   * how one of them survives a rename — and in eighteen locale files it is how one rename becomes
   * eighteen wrong sentences. Both read this. */
  function replaceFieldsLabel() { return T('pl.discord-embeds.builtin.replaceFields', 'Replace fields'); }
  // What to put next to the Save button. A refused save must not read like a saved one — and the one
  // refusal that costs work (another tab saved first) says what to do about it in a toast as well,
  // because the small grey status line beside the button is easy to miss.
  function saveResult(r, okText) {
    if (r && r.ok) return okText;
    if (r && r.stale) {
      try { SSA.toast(refusal(r), 'error'); } catch (e) { /* toast optional */ }
      return T('pl.discord-embeds.save.stale', 'NOT saved — another tab saved first. Reload the page.');
    }
    var reason = (r && (r.error || r.code)) ? refusal(r) : '';
    return reason ? T('pl.discord-embeds.save.failedWhy', 'Save failed — {why}', { why: reason })
      : T('pl.discord-embeds.save.failed', 'Save failed');
  }

  // Saving runs the same limit check Send does — and always answers with a promise, so a caller can
  // chain `.then()` whether or not the save was allowed. Returning `null` on refusal (the first
  // attempt at this) made the refusal itself throw.
  //
  // `mountedEditor` is the editor INSTANCE, not the service: `problems()` lives on what `mount()`
  // returns, and the service only has `mount` and `defaultModel`.
  //
  // THESE THREE LIVE HERE, in the same IIFE as the Save buttons. They were first written in the
  // editor-component IIFE above, which shares nothing with this one: `saveGuard` was simply not
  // defined at the call site, so both Save buttons threw and sat on "Saving…" for ever, and
  // `mountedEditor = …` quietly created a global that the real `mountedEditor` never saw — so the
  // limit check silently passed everything too. One file, two scopes, no error until it ran.
  /**
   * The "what happens when someone clicks this" panel.
   *
   * `owner` is whatever holds the buttons: a custom live embed, or one of the manager's own embeds
   * in the Built-in tab. Both keep their actions in the same shape (`owner.actions[key]`) and the
   * backend looks them up in both places, so one panel serves both. It used to live inside the
   * Custom tab, which is why a button on a built-in embed could be drawn, saved and delivered and
   * never wired to anything: the best it could ever answer was "nothing is set up for that button
   * yet", with no way anywhere to set anything up.
   */
  /**
   * Custom ids that two embeds share.
   *
   * The backend looks an action up by custom id across EVERY embed and takes the first hit, so a
   * duplicate means one embed's button silently runs another's command. New ids are scoped per
   * embed now, but an id already in a config cannot be renamed here: it is baked into the messages
   * already posted in Discord, and changing it would kill every live button on them. So the panel
   * reports it and the owner decides \u2014 repost the message, or leave it and accept the collision.
   */
  function collidingIds(all, me) {
    const seen = {};
    const dup = [];
    (all || []).forEach(function (o) {
      // Reaches a screen inside the clash warning below, so it is a word rather than a placeholder.
      const label = (o && (o.name || o.id)) || T('pl.discord-embeds.act.anEmbed', 'an embed');
      const m = (o && o.model) || {};
      [].concat(m.buttons || [], m.selects || []).forEach(function (b) {
        const cid = b && (b.custom_id || b.customId);
        if (!cid) return;
        if (seen[cid] && seen[cid] !== label) dup.push({ cid: cid, a: seen[cid], b: label });
        else seen[cid] = label;
      });
    });
    const mine = (me && (me.name || me.id)) || null;
    return dup.filter(function (d) { return !mine || d.a === mine || d.b === mine; });
  }

  function renderActionsInto(actionsBox, owner, roles, redraw, siblings, channels) {
    actionsBox.innerHTML = '';
    if (!owner) return;
    owner.actions = owner.actions || {};
    actionsBox.appendChild(h('div', { class: 'ce-acts-h' }, '\u26a1 ' + T('pl.discord-embeds.act.heading', 'Click actions')));
    // The master switch on the Settings screen pauses every one of these; say so where they are set.
    var st0 = window.eeStatus && window.eeStatus();
    if (st0 && st0.switches && st0.switches.clickActions === false) {
      actionsBox.appendChild(h('p', { class: 'ce-act-note' }, '\u26a0 ' + T('pl.discord-embeds.act.pausedAll',
        'Click actions are switched off in {where}. A click answers that the button is off.', { where: window.eeNav().settings })));
    }
    // `roles.loadError` is set by the /roles catch below when the dropdown could not be read at
    // all \u2014 an empty "Who" list that just falls back to "Anyone can use it" must say so, or a
    // failed request reads identically to a Discord server that genuinely has no roles.
    if (roles && roles.loadError) {
      actionsBox.appendChild(h('p', { class: 'ce-act-note' },
        '\u26a0 ' + T('pl.discord-embeds.act.rolesFailed',
          'Server roles did not load — {why} Only “{option}” is offered; reopen the tab.',
          { why: roles.loadError, option: T('pl.discord-embeds.act.anyone', 'Anyone can use it') })));
    }
    collidingIds(siblings, owner).forEach(function (d) {
      actionsBox.appendChild(h('p', { class: 'ce-act-note' },
        '\u26a0 ' + T('pl.discord-embeds.act.idClash',
          '“{a}” and “{b}” share ID “{id}”; one runs the other’s action. Change one, repost.',
          { id: d.cid, a: d.a, b: d.b })));
    });
    actionsBox.appendChild(h('p', { class: 'muted', style: 'font-size:.8rem;margin:0 0 10px' },
      T('pl.discord-embeds.act.steps', 'Add buttons or a select menu above, then choose here what each one does.')));

    // One action row, wherever it came from. `key` is what the backend looks the action up by:
    // a button's Custom ID, or MENU_ID::OPTION_VALUE for one choice in a menu.
    function actRow(key, label, hint) {
      var act = owner.actions[key] = owner.actions[key] || { type: '', value: '' };
      var typeSel = h('select', {}, [['', T('pl.discord-embeds.act.none', '— no action —')],
        ['command', T('pl.discord-embeds.act.command', 'Run in-game command')],
        ['message', T('pl.discord-embeds.act.message', 'Reply with a message')],
        ['announce', T('pl.discord-embeds.act.announce', 'Post message to this channel')]].map(function (o) { return h('option', { value: o[0] }, o[1]); }));
      typeSel.value = act.type || ''; typeSel.addEventListener('change', function () { act.type = typeSel.value; redraw(); });
      // What the action says or runs. A COMMAND is a game command and stays one line. A REPLY is
      // prose sent privately to whoever clicked, so it gets the language editor: each clicker reads
      // the tab for their own language. An ANNOUNCEMENT is posted to the channel for everybody, so
      // it stays one text — in a box that grows with it. Both prose editors take the whole row.
      var phText = hint || T('pl.discord-embeds.act.phText', 'Text (supports {tokens})');
      var valInp = null;
      var wide = null;
      if (act.type === 'command') {
        valInp = h('input', { type: 'text', value: act.value || '', placeholder: T('pl.discord-embeds.act.phCommand', '#SpawnItem BP_... 1  (supports {tokens})') });
        valInp.addEventListener('input', function () { act.value = valInp.value; });
      } else if (act.type === 'message' && typeof SSA.locText === 'function') {
        var ed = SSA.locText({
          value: act.value || '',
          i18n: (act.valueI18n && typeof act.valueI18n === 'object') ? act.valueI18n : {},
          rows: 2,
          placeholder: phText,
          help: T('pl.discord-embeds.act.replyLangs', 'Only the clicker sees this, in their own language. An empty tab sends the Default text.'),
          onChange: function (value, map) { act.value = value; act.valueI18n = map || {}; },
        });
        wide = h('div', { class: 'ce-act-text' }, [ed.el]);
      } else if (act.type) {
        var ta = h('textarea', { class: 'ce-act-area', rows: 2, placeholder: phText });
        ta.value = act.value || '';
        var growTa = function () { if (!ta.offsetParent) return; ta.style.height = 'auto'; ta.style.height = (ta.scrollHeight + 2) + 'px'; };
        ta.addEventListener('input', function () { act.value = ta.value; growTa(); });
        ta.addEventListener('focus', growTa);
        setTimeout(growTa, 0);
        wide = h('div', { class: 'ce-act-text' }, [ta]);
      }
      actionsBox.appendChild(h('div', { class: 'ce-act' }, [h('span', { class: 'ce-act-id' }, label), typeSel, valInp, wide]));

      // Who may press it, and how often. Only for the two actions that DO something outside the
      // clicker's own screen \u2014 a "reply with a message" is private to whoever clicked and needs
      // no guard. Both are off by default: owners already run these buttons, and quietly locking
      // them would break what they built. The line below says what "off" means, because "anyone in
      // the channel can run this in-game command" is not what an owner pictures when they type a
      // spawn command into a text box.
      if (act.type !== 'command' && act.type !== 'announce') return;

      var roleSel = h('select', {}, [h('option', { value: '' }, T('pl.discord-embeds.act.anyone', 'Anyone can use it'))]);
      (roles || []).forEach(function (r) { roleSel.appendChild(h('option', { value: r.id }, T('pl.discord-embeds.act.roleOnly', '@{role} only', { role: r.name }))); });
      // A role that no longer exists must still be visible, or saving this row would silently drop
      // the restriction the owner set.
      if (act.roleId && !(roles || []).some(function (r) { return r.id === act.roleId; })) {
        roleSel.appendChild(h('option', { value: act.roleId }, T('pl.discord-embeds.act.roleGone', 'role {id} (not found)', { id: act.roleId })));
      }
      roleSel.value = act.roleId || '';
      roleSel.addEventListener('change', function () { act.roleId = roleSel.value; redraw(); });

      var cdInp = h('input', { type: 'number', min: '0', step: '1', value: act.cooldownSec || 0, style: 'width:6.5rem' });
      cdInp.addEventListener('input', function () { act.cooldownSec = Math.max(0, parseInt(cdInp.value, 10) || 0); });

      // Where an announcement goes. The backend has always taken a channel for it and fell back to
      // the channel the button is in; nothing on this screen let an owner choose one.
      var postTo = null;
      if (act.type === 'announce') {
        postTo = h('select', {}, [h('option', { value: '' }, T('pl.discord-embeds.act.postHere', 'The channel the button is in'))]);
        (channels || []).forEach(function (c) { postTo.appendChild(h('option', { value: c.id }, '#' + c.name)); });
        if (act.channelId && !(channels || []).some(function (c) { return c.id === act.channelId; })) {
          postTo.appendChild(h('option', { value: act.channelId }, T('pl.discord-embeds.act.channelGone', 'channel {id} (not found)', { id: act.channelId })));
        }
        postTo.value = act.channelId || '';
        postTo.addEventListener('change', function () { act.channelId = postTo.value; });
      }
      actionsBox.appendChild(h('div', { class: 'ce-act ce-act-guard' }, [
        h('span', { class: 'ce-act-id' }, ''),
        h('label', { class: 'ce-act-g' }, [h('span', {}, T('pl.discord-embeds.act.who', 'Who')), roleSel]),
        h('label', { class: 'ce-act-g' }, [h('span', {}, T('pl.discord-embeds.act.cooldown', 'Cooldown (s, 0 = none)')), cdInp]),
        postTo ? h('label', { class: 'ce-act-g' }, [h('span', {}, T('pl.discord-embeds.act.postTo', 'Post to')), postTo]) : null,
      ]));
      if (!act.roleId) {
        actionsBox.appendChild(h('p', { class: 'ce-act-note' }, '\u26a0 ' + (act.type === 'command'
          ? T('pl.discord-embeds.act.openCommand', 'Anyone seeing this message can run that command. Limit it with a role or cooldown.')
          : T('pl.discord-embeds.act.openAnnounce', 'Anyone seeing this can make the bot post it. Limit with a role or cooldown.'))));
      }
    }

    // every non-Link button gets an action row; auto-assign a Custom ID if the user left it blank
    var model = owner.model || {};
    var allBtns = (model.buttons || []).filter(function (b) { return String(b.style) !== '5'; });
    // Scoped to the embed. Numbering from 1 inside each embed meant two embeds both minted `btn1`,
    // and the backend looks an action up across ALL embeds — so the second embed's button ran the
    // first one's command. Already-assigned ids are never touched: they are baked into messages
    // already posted in Discord, and renaming one kills that live button.
    var idScope = String(owner.id || owner.__kind || 'e').replace(/[^\w-]/g, '').slice(0, 24);
    allBtns.forEach(function (b, i) { if (!(b.custom_id || b.customId)) b.custom_id = idScope + '_btn' + (i + 1); });
    allBtns.forEach(function (b) {
      var cid = b.custom_id || b.customId;
      actRow(cid, (b.label || cid) + ' \u00b7 ' + cid);
    });

    // Select menus. The editor has always offered them here; until an option could be given an
    // action, picking one answered a player with Discord's own "This interaction failed".
    var sels = model.selects || [];
    sels.forEach(function (sl, si) {
      if (!(sl.custom_id || sl.customId)) sl.custom_id = idScope + '_menu' + (si + 1);
      var scid = sl.custom_id || sl.customId;
      var opts = (sl.options || []).filter(function (o) { return o && o.label; });
      actionsBox.appendChild(h('div', { class: 'ce-acts-sub' }, '\u25be ' + T('pl.discord-embeds.act.menu', 'Menu · {id}', { id: scid })
        + (sl.placeholder ? ' \u2014 \u201c' + sl.placeholder + '\u201d' : '')));
      if (!opts.length) {
        actionsBox.appendChild(h('p', { class: 'muted', style: 'font-size:.8rem;margin:0 0 8px' },
          T('pl.discord-embeds.act.menuEmpty', 'This menu has no options yet — add some in the editor’s “{section}” section.',
            { section: T('pl.discord-embeds.sec.selects', 'Select menus') })));
        return;
      }
      opts.forEach(function (o, oi) {
        var val = o.value || ('opt_' + oi);
        actRow(scid + '::' + val, o.label + ' \u00b7 ' + val);
      });
      // The catch-all, so a long menu does not need an entry per option.
      actRow(scid, T('pl.discord-embeds.act.otherChoice', 'Any other choice · {id}', { id: scid }),
        T('pl.discord-embeds.act.phPicked', 'Text — {picked} is the chosen option'));
    });

    if (!allBtns.length && !sels.length) {
      actionsBox.appendChild(h('p', { class: 'muted', style: 'font-size:.82rem;margin:0' },
        T('pl.discord-embeds.act.nothingClickable', 'Nothing clickable yet — add a non-“Link” button or a select menu above.')));
    }
  }
  var mountedEditor = null;
  function saveGuard(doSave) {
    var bad = [];
    try { bad = (mountedEditor && mountedEditor.problems) ? mountedEditor.problems() : []; } catch (e) { bad = []; }
    if (bad.length) {
      try { SSA.toast(T('pl.discord-embeds.save.notSavedWhy', 'Not saved — {why}', { why: bad[0] }), 'error'); } catch (e) { /* toast optional */ }
      return Promise.resolve({ ok: false, error: bad[0] });
    }
    return Promise.resolve(doSave());
  }

  function h(tag, props, kids) {
    var e = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === 'class') e.className = props[k]; else if (k === 'html') e.innerHTML = props[k]; else if (k === 'text') e.textContent = props[k];
      else if (k.slice(0, 2) === 'on' && typeof props[k] === 'function') e.addEventListener(k.slice(2), props[k]);
      else if (props[k] != null && props[k] !== false) e.setAttribute(k, props[k] === true ? '' : props[k]);
    });
    (Array.isArray(kids) ? kids : (kids != null ? [kids] : [])).forEach(function (c) { if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    // An icon button is named by aria-label; its title is the localised name, so it is that too.
    if (tag === 'button' && e.title && !e.hasAttribute('aria-label') && !e.textContent.trim()) e.setAttribute('aria-label', e.title);
    return e;
  }

  // A switch, the panel's own: a checkbox drawn as a switch, so keyboard and labels work as ever.
  function sw(input, text) {
    return h('label', { class: 'switch ee-sw' }, [input, h('span', {}, text)]);
  }
  // A table filter: a labelled dropdown that sits in the table's own toolbar.
  function filterSel(label, options, onchange) {
    var s = h('select', { class: 'ee-filter', 'aria-label': label }, options.map(function (o) { return h('option', { value: o[0] }, o[1]); }));
    s.addEventListener('change', function () { onchange(s.value); });
    return s;
  }

  // ── Built-in Embeds ─────────────────────────────────────────────────────────────────────────
  function editor(el) {
    el.innerHTML = '';
    el.appendChild(window.eeTop(T('pl.discord-embeds.head.builtin', 'Built-in embeds'), ''));
    var lead = h('div', { class: 'es-head' });
    lead.innerHTML = '<p class="muted" style="font-size:.86rem;margin:0">'
      + T('pl.discord-embeds.builtin.lead',
        'Pick an embed. Turn on <b>{switch}</b> to change fields; <code>{token}</code> inserts live values, e.g. <code>{squad}</code>.',
        { switch: replaceFieldsLabel() })
      + '</p>';
    el.appendChild(lead);
    var body = h('div', { id: 'es-body', class: 'muted' }, T('pl.discord-embeds.loading', 'Loading…'));
    el.appendChild(body);
    var edSvc = SSA.consume('embed-editor');

    // Where a failed load of this tab's OWN config goes. Without this a thrown request left the
    // tab reading "Loading…" for ever — a rejection with nothing downstream to catch it — which
    // reads as slow rather than as broken.
    function loadFailed(err) {
      body.innerHTML = '';
      var retry = h('button', { type: 'button', class: 'es-btn', onclick: load }, T('pl.discord-embeds.tryAgain', 'Try again'));
      var w = h('div', { class: 'es-warn' });
      w.appendChild(document.createTextNode(T('pl.discord-embeds.tabFailed', 'This tab could not load — {why} ', { why: why(err) })));
      w.appendChild(retry);
      body.appendChild(w);
    }
    function load() {
      body.innerHTML = '<div class="muted">' + T('pl.discord-embeds.loading', 'Loading…') + '</div>';
      Promise.all([
        api('/config'),
        // Channels only feed the "Post to" box of an announce action; a failure leaves it at "the
        // channel the button is in" rather than taking the tab down.
        api('/channels').then(function (l) { return Array.isArray(l) ? l : []; }).catch(function () { return []; }),
      ]).then(function (r) {
        if (!edSvc) { body.innerHTML = '<div class="es-warn">' + T('pl.discord-embeds.editorMissing', 'Embed editor did not load. Reload the page; if it persists, check the manager log.') + '</div>'; return; }
        render(r[0] || {}, r[1] || []);
      }).catch(loadFailed);
    }
    load();

    function render(cfg, channels) {
      var kinds = (cfg.kinds || []).map(function (k) { return k.labelKey ? Object.assign({}, k, { label: T(k.labelKey, k.label, k.labelVars || undefined) }) : k; });
      var styles = cfg.styles || {};
      var liveImages = cfg.liveImages || {};
      var configuredImages = cfg.configuredImages || {};
      // The revision this page loaded. Sent back on save so a second tab cannot silently overwrite
      // what this one is looking at — see `staleSave` in the backend.
      var rev = (typeof cfg.rev === 'number') ? cfg.rev : null;
      function imgFor(key) { return configuredImages[key] || liveImages[key] || null; }   // manager-set first, else captured
      body.className = ''; body.innerHTML = '';
      // A real HTTP failure is caught above now and never reaches here — `cfg` is a genuine 200.
      // An empty `kinds` on a real response means the styler backend itself has not finished
      // enabling, which is the one case this message is actually about.
      if (!kinds.length) { (function () {
        body.innerHTML = '';
        var w = h('div', { class: 'es-warn' });
        w.textContent = T('pl.discord-embeds.builtin.backendMissing', 'Styler not loaded yet. Restart the manager or toggle this plugin, then reopen this tab.');
        body.appendChild(w);
      }()); return; }
      var byKey = {}; kinds.forEach(function (k) { byKey[k.key] = k; });

      var sel = h('select', { class: 'es-sel' });
      // Groups come from the manager, not a list here — it now sends notifications, player DM
      // alerts and intel cards as well, and a hardcoded pair would silently hide them.
      var GROUP_ORDER = ['feeds', 'live', 'notifications', 'dm', 'intel'];
      // The backend sends the group's id only; its name is a word for this screen to translate.
      var GROUP_NAMES = {
        feeds: T('pl.discord-embeds.group.feeds', 'Feeds'),
        live: T('pl.discord-embeds.group.live', 'Live embeds'),
        notifications: T('pl.discord-embeds.group.notifications', 'Notifications'),
        dm: T('pl.discord-embeds.group.dm', 'Player DM alerts'),
        intel: T('pl.discord-embeds.group.intel', 'Player Intel'),
      };
      var groupLabels = {};
      kinds.forEach(function (k) { if (!groupLabels[k.group]) groupLabels[k.group] = GROUP_NAMES[k.group] || k.groupLabel || k.group; });
      var groupKeys = Object.keys(groupLabels).sort(function (a, b) {
        var ia = GROUP_ORDER.indexOf(a), ib = GROUP_ORDER.indexOf(b);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });

      var status = h('span', { class: 'muted', style: 'font-size:.85rem' });
      var dirty = false;
      function markDirty() {
        dirty = true;
        if (window.eeKit) { window.eeDirty('embed-styler', { run: saveKit, discard: function () { editor(el); } }); return; }
        status.textContent = T('pl.discord-embeds.unsaved', 'Unsaved changes. Press {button}.', { button: T('pl.discord-embeds.builtin.save', 'Save styles') });
      }

      // ── the list: every manager embed on one table, with its two switches ──
      var fGroup = '', fState = '';
      function counts(key) { var s = window.eeStatus && window.eeStatus(); return (s && s.styling && s.styling.kinds && s.styling.kinds[key]) || null; }
      function listRows() {
        var out = [];
        groupKeys.forEach(function (g) {
          kinds.forEach(function (k) {
            if (k.group !== g) return;
            if (fGroup && k.group !== fGroup) return;
            var e = styles[k.key];
            var on = !!(e && e.enabled);
            if (fState === 'on' && !on) return;
            if (fState === 'off' && on) return;
            if (fState === 'failing') { var c = counts(k.key); if (!c || !c.failed) return; }
            out.push(k);
          });
        });
        return out;
      }
      function rowText(k) { return (k.label || '') + ' ' + (k.key || '') + ' ' + (groupLabels[k.group] || ''); }
      var table = null;
      var bulk = window.eeBulk({
        idOf: function (k) { return k.key; },
        shown: function () { return window.eeShown(listRows(), table, rowText); },
        onChange: function () { if (table) table.refresh(); },
        actions: [
          { label: T('pl.discord-embeds.builtin.bulkOn', 'Customize ticked'), run: function (keys) { keys.forEach(function (k) { entryFor(k).enabled = true; }); markDirty(); syncOpen(); } },
          { label: T('pl.discord-embeds.builtin.bulkOff', 'Stop customizing ticked'), run: function (keys) { keys.forEach(function (k) { entryFor(k).enabled = false; }); markDirty(); syncOpen(); } },
        ],
      });
      table = SSA.table({
        columns: [
          bulk.column(),
          { key: 'label', label: T('pl.discord-embeds.f.embed', 'Embed'), sort: true, sortVal: function (k) { return String(k.label || '').toLowerCase(); }, render: function (k) {
            return h('button', { type: 'button', class: 'ee-linkbtn', onclick: function () { sel.value = k.key; showKind(k.key); edCard.scrollIntoView({ block: 'start', behavior: 'smooth' }); } }, k.label || k.key);
          } },
          { key: 'group', label: T('pl.discord-embeds.col.group', 'Group'), render: function (k) { return h('span', { class: 'ee-hmeta' }, groupLabels[k.group] || k.group || ''); } },
          { key: 'on', label: T('pl.discord-embeds.builtin.customize', 'Customize this embed'), render: function (k) {
            var c = h('input', { type: 'checkbox', checked: (styles[k.key] && styles[k.key].enabled) ? true : null, 'aria-label': T('pl.discord-embeds.builtin.customize', 'Customize this embed') });
            c.addEventListener('change', function () { entryFor(k.key).enabled = c.checked; markDirty(); syncOpen(); });
            return h('label', { class: 'switch ee-sw' }, [c]);
          } },
          { key: 'fields', label: replaceFieldsLabel(), render: function (k) {
            if (k.styleOnly) return h('span', { class: 'ee-hmeta' }, '—');
            var c = h('input', { type: 'checkbox', checked: (styles[k.key] && styles[k.key].fields) ? true : null, 'aria-label': replaceFieldsLabel() });
            c.addEventListener('change', function () { entryFor(k.key).fields = c.checked; markDirty(); syncOpen(); });
            return h('label', { class: 'switch ee-sw' }, [c]);
          } },
          { key: 'used', label: T('pl.discord-embeds.col.applied', 'Applied since start'), render: function (k) {
            var c = counts(k.key);
            if (!c || !c.applied) return h('span', { class: 'ee-hmeta' }, (styles[k.key] && styles[k.key].enabled) ? T('pl.discord-embeds.builtin.notYet', 'not sent yet') : '');
            return h('span', { class: c.failed ? 'ee-bad' : '' }, T('pl.discord-embeds.builtin.appliedN', '{n} × · {ago}', { n: c.applied, ago: window.eeAgo(c.lastAt) })
              + (c.failed ? ' · ' + T('pl.discord-embeds.builtin.partFailed', 'a part failed') : ''));
          } },
        ],
        rows: listRows,
        search: rowText,
        searchPlaceholder: T('pl.discord-embeds.searchEmbeds', 'Search embeds…'),
        pageSize: 15,
        empty: T('pl.discord-embeds.noMatch', 'Nothing matches.'),
        toolbar: [
          filterSel(T('pl.discord-embeds.col.group', 'Group'), [['', T('pl.discord-embeds.filter.allGroups', 'All groups')]].concat(groupKeys.map(function (g) { return [g, groupLabels[g]]; })),
            function (v) { fGroup = v; table.refresh(); }),
          filterSel(T('pl.discord-embeds.col.state', 'State'), [['', T('pl.discord-embeds.filter.all', 'All')], ['on', T('pl.discord-embeds.filter.customized', 'Customized')],
            ['off', T('pl.discord-embeds.filter.notCustomized', 'Not customized')], ['failing', T('pl.discord-embeds.filter.failing', 'A part failed')]],
            function (v) { fState = v; table.refresh(); }),
        ],
      });
      window.eeOnStatus(table.el, function () { table.refresh(); });

      // With every manager embed editable the list runs to dozens, so it needs filtering to stay
      // usable. A native <select> keeps keyboard behaviour and cannot clash with a popover.
      var search = h('input', { class: 'es-search', type: 'search', placeholder: T('pl.discord-embeds.searchEmbeds', 'Search embeds…') });
      function fillSelect(q) {
        var needle = (q || '').trim().toLowerCase();
        var keep = sel.value;
        sel.innerHTML = '';
        var shown = 0;
        groupKeys.forEach(function (g) {
          var list = kinds.filter(function (k) {
            if (k.group !== g) return false;
            if (!needle) return true;
            return (k.label || '').toLowerCase().indexOf(needle) >= 0 || (k.key || '').toLowerCase().indexOf(needle) >= 0;
          });
          if (!list.length) return;
          var og = h('optgroup', { label: groupLabels[g] + ' (' + list.length + ')' });
          list.forEach(function (k) {
            // For most kinds the manager can describe the embed without ever having sent one; what
            // is left is the property alerts and intel cards, whose text only exists once a real
            // event supplies it. Say that, not "not seen".
            var note = '';
            if (!k.live && !k.sample) note = ' — ' + ((k.group === 'dm' || k.group === 'intel')
              ? T('pl.discord-embeds.builtin.shapeLater', 'shape after the first alert')
              : T('pl.discord-embeds.builtin.notCaptured', 'not captured yet'));
            og.appendChild(h('option', { value: k.key }, k.label + note));
            shown++;
          });
          sel.appendChild(og);
        });
        if (!shown) sel.appendChild(h('option', { value: '' }, T('pl.discord-embeds.noEmbedMatch', 'No embed matches “{q}”', { q: q || '' })));
        if (keep && sel.querySelector('option[value="' + keep.replace(/"/g, '\\"') + '"]')) sel.value = keep;
        return shown;
      }
      fillSelect('');
      search.addEventListener('input', function () {
        if (fillSelect(search.value) && sel.value) showKind(sel.value);
      });

      var enableChk = h('input', { type: 'checkbox' });
      var fieldsChk = h('input', { type: 'checkbox' });
      var fieldsLabel = sw(fieldsChk, replaceFieldsLabel());
      var edBox = h('div', { class: 'es-editor' });
      var noteEl = h('p', { class: 'es-note' });
      // The click-actions panel for buttons added to a MANAGER embed. Same panel, same storage shape
      // and same backend lookup as the custom embeds' one.
      var actionsBox = h('div', {});
      var roles = [];
      api('/roles').then(function (l) { roles = Array.isArray(l) ? l : []; drawActions(); }).catch(function (err) {
        // A genuinely guild-less bot resolves this route to an empty array on a 200 — it never
        // reaches this catch. Landing here means the request itself failed, so `roles` staying []
        // must say why, not just fall back to "Anyone" as if nothing had gone wrong.
        roles = []; roles.loadError = why(err); drawActions();
      });
      // This text has to match what applyStyle() really does.
      var NOTE_NORMAL = T('pl.discord-embeds.builtin.noteNormal',
        'Blank keeps defaults. Turn on “{switch}” to edit fields. Footer and timestamp follow branding.',
        { switch: replaceFieldsLabel() });
      var NOTE_STYLE = T('pl.discord-embeds.builtin.noteStyle',
        'Fields are generated; everything around them is editable. Your manager image stays unless set here.');
      var NOTE_PLAYER = T('pl.discord-embeds.builtin.notePlayer',
        '{stat_…} tokens use this embed’s player. Elsewhere use {pstat:PlayerName:Field} for one player’s stat.');

      // Seed the editor from the kind's TEMPLATE — the captured embed with its live values turned
      // back into {tokens}. Seeding from the raw sample is what made the editor open full of the
      // numbers the manager happened to send last.
      function seedModel(kd) {
        var m = edSvc.defaultModel();
        var t = (kd && kd.template) || null;
        var title = t ? t.title : (kd && kd.title);
        var desc = t ? t.description : (kd && kd.description);
        var fields = (t && t.fields) || (kd && kd.defaults) || [];
        if (title) m.title = title;
        if (desc) m.description = desc;
        if (t && t.url) m.url = t.url;
        if (t && t.color) m.color = t.color;
        if (t && t.author && t.author.name) m.author = { name: t.author.name, url: t.author.url || '', icon_url: t.author.icon_url || '' };
        if (t && t.thumbnail && t.thumbnail.url) m.thumbnail = { url: t.thumbnail.url };
        if (t && t.image && t.image.url) m.image = { url: t.image.url };
        if (kd && kd.key && liveImages[kd.key]) m.image = { url: liveImages[kd.key] };   // the manager's own live-embed image wins
        if (fields.length) {
          m.fields = fields.map(function (f) { return { name: f.name || '', value: f.value || '', inline: !!f.inline }; });
        }
        return m;
      }
      function entryFor(key) {
        var e = styles[key];
        if (!e) e = styles[key] = { enabled: false, fields: false, model: null };
        if (!e.model) e.model = seedModel(byKey[key]);
        return e;
      }
      // The open embed's two switches follow the list's, and the other way round.
      function syncOpen() {
        var e = styles[sel.value];
        if (e) { enableChk.checked = !!e.enabled; fieldsChk.checked = !!e.fields; edBox.classList.toggle('off', !e.enabled); }
        table.refresh();
      }
      function showKind(key) {
        var kd = byKey[key];
        var entry = entryFor(key);
        enableChk.checked = !!entry.enabled;
        fieldsChk.checked = !!entry.fields;
        fieldsLabel.style.display = (kd && kd.styleOnly) ? 'none' : '';
        var hasPlayer = !!(kd && kd.tokens && kd.tokens.some(function (t) { return t && /^stat_/.test(String(t.t || '')); }));
        var origin = !kd ? ''
          : ' ' + (kd.live ? T('pl.discord-embeds.builtin.originLive', 'This is the layout the manager last actually sent, with its real values.')
            : (kd.sample ? T('pl.discord-embeds.builtin.originBuilder', 'Built by the manager’s builder; the real layout replaces it once this embed is sent.')
              : T('pl.discord-embeds.builtin.originNone', 'Not sent since the manager started, so no captured layout yet. You can write one.')));
        noteEl.textContent = (kd && kd.styleOnly ? NOTE_STYLE : NOTE_NORMAL) + (hasPlayer ? ' ' + NOTE_PLAYER : '') + origin;
        edBox.classList.toggle('off', !entry.enabled);
        // Prefill the image you set in the manager for this embed (so the preview matches Discord).
        var kimg = imgFor(key);
        if (entry.model && (!entry.model.image || !entry.model.image.url) && kimg) entry.model.image = { url: kimg };
        edBox.innerHTML = '';
        mountedEditor = edSvc.mount(edBox, {
          value: entry.model, tokens: (kd && kd.tokens) || [],
          onChange: function (m) { entry.model = m; markDirty(); drawActions(); },
        });
        drawActions();
      }
      // The styles keyed by embed kind are siblings in the same custom-id space as each other.
      function drawActions() {
        var sibs = Object.keys(styles).map(function (k) { return Object.assign({ name: k }, styles[k]); });
        renderActionsInto(actionsBox, entryFor(sel.value), roles, drawActions, sibs, channels);
      }

      sel.addEventListener('change', function () { showKind(sel.value); });
      enableChk.addEventListener('change', function () {
        var e = entryFor(sel.value); e.enabled = enableChk.checked; edBox.classList.toggle('off', !e.enabled); markDirty(); table.refresh();
      });
      fieldsChk.addEventListener('change', function () { entryFor(sel.value).fields = fieldsChk.checked; markDirty(); table.refresh(); });

      function save() {
        status.textContent = T('pl.discord-embeds.saving', 'Saving…');
        saveGuard(function () { return api('/config', { method: 'POST', body: { styles: styles, rev: rev } }); })
          .then(function (r) {
            status.textContent = saveResult(r, T('pl.discord-embeds.builtin.saved', 'Saved ✓ — applies to the next embed'));
            if (r && typeof r.rev === 'number' && !r.stale) rev = r.rev;
            if (r && r.ok) { dirty = false; window.eeStatusRefresh(); }
          })
          .catch(function (err) {
            // The sentence STAYS beside the button until the next attempt — a save that never
            // reached the manager is not a transient notice.
            status.textContent = T('pl.discord-embeds.notSaved', 'NOT saved — {why}', { why: why(err) });
            try { SSA.toast(T('pl.discord-embeds.notSaved', 'NOT saved — {why}', { why: why(err) }), 'error'); } catch (e) {}
          });
      }
      // The page's save bar on a manager with the page: the same request, its answer in the bar.
      function saveKit() {
        return saveGuard(function () { return api('/config', { method: 'POST', body: { styles: styles, rev: rev } }); })
          .then(function (r) {
            if (r && typeof r.rev === 'number' && !r.stale) rev = r.rev;
            if (r && r.ok) { dirty = false; window.eeStatusRefresh(); return true; }
            return { ok: false, error: { reason: r && r.stale ? T('pl.discord-embeds.save.stale', 'NOT saved — another tab saved first. Reload the page.') : ((r && (r.error || r.code)) ? refusal(r) : T('pl.discord-embeds.save.failed', 'Save failed')) } };
          });
      }
      var saveTop = window.eeKit ? null : h('button', { class: 'es-btn primary', type: 'button', onclick: save }, T('pl.discord-embeds.builtin.save', 'Save styles'));
      body.appendChild(h('div', { class: 'card es-card' }, [
        h('div', { class: 'ee-cardh' }, [h('b', {}, T('pl.discord-embeds.builtin.listTitle', 'Every embed the manager sends')), saveTop ? h('span', { class: 'ee-cardh-r' }, [saveTop]) : null]),
        table.el, bulk.bar,
      ]));
      var edCard = h('div', { class: 'card es-card' }, [
        h('div', { class: 'es-bar' }, [
          h('label', { class: 'es-f es-f-grow' }, [h('span', {}, T('pl.discord-embeds.f.embed', 'Embed')), sel]),
          h('label', { class: 'es-f' }, [h('span', {}, T('pl.discord-embeds.f.find', 'Find')), search]),
          sw(enableChk, T('pl.discord-embeds.builtin.customize', 'Customize this embed')),
          fieldsLabel,
        ]),
        noteEl,
      ]);
      body.appendChild(edCard);
      body.appendChild(h('div', { class: 'card es-card' }, [
        edBox,
        h('div', { class: 'ce-acts' }, [actionsBox]),
        window.eeKit ? null : h('div', { class: 'es-actions' }, [
          h('button', { class: 'es-btn primary', onclick: save }, T('pl.discord-embeds.builtin.save', 'Save styles')),
          status,
        ]),
      ]));

      sel.value = kinds[0].key;
      showKind(sel.value);
      dirty = false; status.textContent = '';
      if (window.eeKit) window.eeDirty('embed-styler', null);
    }
  }

  // ── Custom Live Embeds — design your own auto-updating embeds ────────────────
  function customEditor(el) {
    el.innerHTML = '';
    el.appendChild(window.eeTop(T('pl.discord-embeds.head.custom', 'Custom live embeds'), ''));
    var lead = h('div', { class: 'es-head' }, h('p', { class: 'muted', style: 'font-size:.86rem;margin:0' },
      T('pl.discord-embeds.custom.lead', 'Your own live embeds in a channel. Pick channel and interval; add {tokens} for live data.')));
    el.appendChild(lead);
    var body = h('div', { id: 'ce-body', class: 'muted' }, T('pl.discord-embeds.loading', 'Loading…'));
    el.appendChild(body);
    var edSvc = SSA.consume('embed-editor');
    var channels = [];
    var roles = [];
    // `/custom` and `/channels` are load-bearing (there is nothing to show, and nowhere to send it,
    // without them), so either one rejecting takes the whole tab to its error state.
    function loadFailed(err) {
      body.innerHTML = '';
      var retry = h('button', { type: 'button', class: 'es-btn', onclick: load }, T('pl.discord-embeds.tryAgain', 'Try again'));
      var w = h('div', { class: 'es-warn' });
      w.appendChild(document.createTextNode(T('pl.discord-embeds.tabFailed', 'This tab could not load — {why} ', { why: why(err) })));
      w.appendChild(retry);
      body.appendChild(w);
    }
    function load() {
      body.innerHTML = '<div class="muted">' + T('pl.discord-embeds.loading', 'Loading…') + '</div>';
      Promise.all([
        api('/custom').then(function (c) { return c || {}; }),
        // `api('/channels')`, not a hand-written URL: routes mount under the MANIFEST id.
        api('/channels').then(function (l) { return Array.isArray(l) ? l : []; }),
        // Roles are a LESSER feature of this tab, so a roles failure degrades to "Anyone can use it".
        api('/roles').then(function (l) { return Array.isArray(l) ? l : []; }).catch(function (err) {
          var arr = []; arr.loadError = why(err); return arr;
        }),
        window.eeSettingsLoad(),
      ]).then(function (res) {
        if (!edSvc) { body.innerHTML = '<div class="es-warn">' + T('pl.discord-embeds.editorMissing', 'Embed editor did not load. Reload the page; if it persists, check the manager log.') + '</div>'; return; }
        channels = res[1] || [];
        roles = res[2] || [];
        render(res[0], res[3] || null);
      }).catch(loadFailed);
    }
    load();

    function starterModel() {
      var m = edSvc.defaultModel();
      m.title = '🛰️ {serverName}'; m.color = '#f0820c';
      m.fields = [
        { name: '🌎 Status', value: '{state}', inline: true },
        { name: '👥 Online', value: '{onlineMax}', inline: true },
        { name: '🎮 FPS', value: '{fps}', inline: true },
        { name: '🕗 Time', value: '{gameTime}', inline: true },
        { name: '🌡️ Temp', value: '{airTemp} / {waterTemp}', inline: true },
        { name: '🔄 Next restart', value: '{nextRestart}', inline: true },
        { name: '🏆 Top player', value: '{topPlayer} — {topPlayerScore}', inline: false },
        { name: '📡 Connect', value: '`{serverAddress}`', inline: false },
      ];
      return m;
    }
    function chanName(id) { var c = channels.filter(function (x) { return x.id === id; })[0]; return c ? '#' + c.name : (id ? T('pl.discord-embeds.custom.chanUnknown', 'channel {id}', { id: id }) : ''); }
    function render(cfg, settings) {
      var items = cfg.items || [];
      var tokens = cfg.tokens || [];
      var defaultEvery = (settings && settings.liveEmbeds && settings.liveEmbeds.defaultIntervalSec) || 60;
      // See `staleSave` in the backend — the revision this page loaded, sent back on every save.
      var rev = (typeof cfg.rev === 'number') ? cfg.rev : null;
      body.className = ''; body.innerHTML = '';
      var cur = 0;

      var sel = h('select', { class: 'es-sel' });
      var nameInp = h('input', { type: 'text', placeholder: T('pl.discord-embeds.custom.phName', 'My live status') });
      var chanSel = h('select', {});
      var iv = h('input', { type: 'number', min: '15' });
      var active = h('input', { type: 'checkbox' });
      var edBox = h('div', {});
      var actionsBox = h('div', { class: 'ce-acts' });
      var st = h('span', { class: 'muted', style: 'font-size:.82rem' });
      var listStatus = h('span', { class: 'muted', style: 'font-size:.82rem' });
      // Clicking through a dropdown is fine for three embeds and hopeless for thirty.
      var search = h('input', { class: 'es-search', type: 'search', placeholder: T('pl.discord-embeds.searchEmbeds', 'Search embeds…') });
      function markDirty() {
        if (window.eeKit) {
          window.eeDirty('embed-custom', { discard: function () { customEditor(el); }, run: function () {
            return saveAll().then(function (r) { return (r && r.ok === false) ? { ok: false, error: { reason: typeof r.error === 'string' ? r.error : saveResult(r, '') } } : true; });
          } });
          return;
        }
        listStatus.textContent = T('pl.discord-embeds.unsaved', 'Unsaved changes. Press {button}.', { button: T('pl.discord-embeds.custom.saveAll', 'Save all') });
      }

      // Wire each embed button (Custom ID, not a Link) to an action fired when a player clicks it.
      function renderActions() { renderActionsInto(actionsBox, items[cur], roles, renderActions, items, channels); }

      function optLabel(ce, i) {
        return (ce.name || T('pl.discord-embeds.item.embed', 'Embed {i}', { i: i + 1 }))
          + (ce.enabled === false ? ' · ' + T('pl.discord-embeds.custom.off', 'off') : '');
      }
      // Find the option belonging to an item by its VALUE, never by position.
      function optFor(i) { return sel.querySelector('option[value="' + i + '"]'); }
      function refreshSel() {
        var q = (search.value || '').trim().toLowerCase();
        sel.innerHTML = '';
        var shown = 0;
        items.forEach(function (ce, i) {
          var label = optLabel(ce, i);
          if (q && label.toLowerCase().indexOf(q) < 0) return;
          sel.appendChild(h('option', { value: String(i) }, label));
          shown++;
        });
        if (!items.length) sel.appendChild(h('option', { value: '' }, T('pl.discord-embeds.custom.noEmbeds', '— no embeds —')));
        else if (!shown) sel.appendChild(h('option', { value: '' }, T('pl.discord-embeds.noEmbedMatch', 'No embed matches “{q}”', { q: search.value })));
        // Keep showing whatever is open even when the filter hides it.
        if (shown && !optFor(cur) && items[cur]) sel.appendChild(h('option', { value: String(cur) }, optLabel(items[cur], cur) + ' · ' + T('pl.discord-embeds.custom.editing', 'editing')));
        sel.value = String(cur);
      }
      function showOne() {
        var ce = items[cur];
        edBox.innerHTML = ''; actionsBox.innerHTML = '';
        if (!ce) { nameInp.value = ''; chanSel.value = ''; iv.value = defaultEvery; active.checked = true; return; }
        if (!ce.id) ce.id = 'ce_' + Date.now() + '_' + cur;
        if (!ce.model) ce.model = edSvc.defaultModel();
        nameInp.value = ce.name || ''; chanSel.value = ce.channelId || ''; iv.value = ce.intervalSec || defaultEvery; active.checked = ce.enabled !== false;
        mountedEditor = edSvc.mount(edBox, { value: ce.model, tokens: tokens, onChange: function (m) { ce.model = m; markDirty(); renderActions(); } });
        renderActions();
      }
      function saveAll(cb) {
        return saveGuard(function () { return api('/custom', { method: 'POST', body: { items: items, rev: rev } }); })
          .then(function (r) {
            if (r && typeof r.rev === 'number' && !r.stale) rev = r.rev;
            // A refused save must not run the "…and now post it" continuation.
            if (r && r.ok === false) { try { SSA.toast(saveResult(r, ''), 'error'); } catch (e) {} return r; }
            listStatus.textContent = '';
            // Every save sends the whole list, so whatever was unsaved on this screen is saved now.
            if (window.eeKit) window.eeDirty('embed-custom', null);
            window.eeStatusRefresh();
            if (cb) cb(r);
            return r;
          })
          .catch(function (err) {
            // `saveAll` always resolves, never rejects, so every caller's own `.then` still runs,
            // and `cb` must NOT run for a save the manager never saw.
            var msg = T('pl.discord-embeds.notSaved', 'NOT saved — {why}', { why: why(err) });
            try { SSA.toast(msg, 'error'); } catch (e) {}
            return { ok: false, error: msg };
          });
      }

      // ── the list: every live embed, its channel, interval, switch and how it is doing ──
      var fState = '';
      function live(id) { var s = window.eeStatus && window.eeStatus(); return ((s && s.live) || []).filter(function (x) { return x.id === id; })[0] || null; }
      function rows() {
        return items.map(function (ce, i) { return { ce: ce, i: i }; }).filter(function (r) {
          var on = r.ce.enabled !== false;
          if (fState === 'on') return on;
          if (fState === 'off') return !on;
          if (fState === 'failing') { var l = live(r.ce.id); return !!(on && l && l.ok === false); }
          return true;
        });
      }
      function rowText(r) { return (r.ce.name || '') + ' ' + chanName(r.ce.channelId); }
      var table = null;
      var bulk = window.eeBulk({
        idOf: function (r) { return r.ce.id || ('i' + r.i); },
        shown: function () { return window.eeShown(rows(), table, rowText); },
        onChange: function () { if (table) table.refresh(); },
        actions: [
          { label: T('pl.discord-embeds.custom.bulkOn', 'Switch on ticked'), run: function (ids) { setMany(ids, true); } },
          { label: T('pl.discord-embeds.custom.bulkOff', 'Switch off ticked'), run: function (ids) { setMany(ids, false); } },
          { label: T('pl.discord-embeds.custom.bulkRemove', 'Remove ticked'), danger: true, run: function (ids) {
            if (!confirm(T('pl.discord-embeds.custom.removeManyConfirm', 'Remove {n} live embeds? Their messages stay in Discord.', { n: ids.length }))) return false;
            var drop = {}; ids.forEach(function (id) { drop[id] = 1; });
            var before = items.slice();
            items = items.filter(function (ce, i) { return !drop[ce.id || ('i' + i)]; });
            cur = 0; refreshSel(); showOne();
            return saveAll().then(function (r) {
              if (r && r.ok === false) { items = before; refreshSel(); showOne(); table.refresh(); return false; }
              table.refresh();
            });
          } },
        ],
      });
      function setMany(ids, on) {
        var pick = {}; ids.forEach(function (id) { pick[id] = 1; });
        items.forEach(function (ce, i) { if (pick[ce.id || ('i' + i)]) ce.enabled = on; });
        refreshSel(); if (items[cur]) active.checked = items[cur].enabled !== false;
        markDirty(); table.refresh();
      }
      table = SSA.table({
        columns: [
          bulk.column(),
          { key: 'name', label: T('pl.discord-embeds.f.name', 'Name'), sort: true, sortVal: function (r) { return String(r.ce.name || '').toLowerCase(); }, render: function (r) {
            return h('button', { type: 'button', class: 'ee-linkbtn', onclick: function () { cur = r.i; search.value = ''; refreshSel(); showOne(); edHead.scrollIntoView({ block: 'start', behavior: 'smooth' }); } },
              r.ce.name || T('pl.discord-embeds.item.embed', 'Embed {i}', { i: r.i + 1 }));
          } },
          { key: 'ch', label: T('pl.discord-embeds.f.channel', 'Channel'), render: function (r) { return h('span', { class: r.ce.channelId ? 'ee-hmeta' : 'ee-bad' }, chanName(r.ce.channelId) || T('pl.discord-embeds.custom.noChannel', 'no channel yet')); } },
          { key: 'every', label: T('pl.discord-embeds.custom.refresh', 'Refresh (sec)'), sort: true, sortVal: function (r) { return Number(r.ce.intervalSec) || defaultEvery; }, render: function (r) { return h('span', {}, String(Math.max(15, Number(r.ce.intervalSec) || defaultEvery))); } },
          { key: 'on', label: T('pl.discord-embeds.custom.active', 'Active'), render: function (r) {
            var c = h('input', { type: 'checkbox', checked: r.ce.enabled !== false ? true : null, 'aria-label': T('pl.discord-embeds.custom.active', 'Active') });
            c.addEventListener('change', function () { r.ce.enabled = c.checked; if (r.i === cur) active.checked = c.checked; refreshSel(); markDirty(); });
            return h('label', { class: 'switch ee-sw' }, [c]);
          } },
          { key: 'last', label: T('pl.discord-embeds.col.lastUpdate', 'Last update'), render: function (r) {
            var l = live(r.ce.id);
            if (!l || !l.lastAt) return h('span', { class: 'ee-hmeta' }, r.ce.enabled === false ? '' : T('pl.discord-embeds.custom.notPostedYet', 'not posted yet'));
            if (l.ok === false) return h('span', { class: 'ee-bad', title: l.why || '' }, '⚠ ' + refusal({ code: l.code, detail: l.why, reason: l.why }));
            return h('span', {}, '✓ ' + window.eeAgo(l.lastOkAt || l.lastAt));
          } },
        ],
        rows: rows,
        search: rowText,
        searchPlaceholder: T('pl.discord-embeds.searchEmbeds', 'Search embeds…'),
        pageSize: 15,
        empty: T('pl.discord-embeds.custom.none', 'No live embeds yet. Press {button} to make one.', { button: T('pl.discord-embeds.custom.add', '+ Add') }),
        toolbar: [filterSel(T('pl.discord-embeds.col.state', 'State'), [['', T('pl.discord-embeds.filter.all', 'All')], ['on', T('pl.discord-embeds.filter.on', 'On')],
          ['off', T('pl.discord-embeds.filter.off', 'Off')], ['failing', T('pl.discord-embeds.filter.failingLive', 'Failing')]], function (v) { fState = v; table.refresh(); })],
      });
      window.eeOnStatus(table.el, function () { table.refresh(); });

      chanSel.appendChild(h('option', { value: '' }, T('pl.discord-embeds.send.pickChannel', '— pick a channel —')));
      channels.forEach(function (c) { chanSel.appendChild(h('option', { value: c.id }, '#' + c.name)); });

      sel.addEventListener('change', function () { if (sel.value === '') return; cur = +sel.value || 0; showOne(); });
      search.addEventListener('input', refreshSel);
      nameInp.addEventListener('input', function () { if (items[cur]) { items[cur].name = nameInp.value; var o = optFor(cur); if (o) o.textContent = optLabel(items[cur], cur); markDirty(); table.refresh(); } });
      chanSel.addEventListener('change', function () { if (items[cur]) { items[cur].channelId = chanSel.value; markDirty(); table.refresh(); } });
      iv.addEventListener('input', function () { if (items[cur]) { items[cur].intervalSec = Number(iv.value) || defaultEvery; markDirty(); table.refresh(); } });
      active.addEventListener('change', function () { if (items[cur]) { items[cur].enabled = active.checked; var o = optFor(cur); if (o) o.textContent = optLabel(items[cur], cur); markDirty(); table.refresh(); } });

      var addBtn = h('button', { class: 'es-btn', type: 'button', onclick: function () {
        // The starting NAME of a new embed is in the owner's own language: it only labels the
        // entry in this list, and the owner renames it.
        items.push({ id: 'ce_' + Date.now(), name: T('pl.discord-embeds.custom.newName', 'Live status'), channelId: (settings && settings.defaultChannelId) || '', intervalSec: defaultEvery, enabled: true, model: starterModel() });
        cur = items.length - 1; search.value = ''; refreshSel(); showOne(); markDirty(); table.refresh();
      } }, T('pl.discord-embeds.custom.add', '+ Add'));
      var saveAllBtn = window.eeKit ? null : h('button', { class: 'es-btn primary', type: 'button', onclick: function () { saveAll(function () { SSA.toast(T('pl.discord-embeds.custom.savedToast', 'Saved')); table.refresh(); }); } }, T('pl.discord-embeds.custom.saveAll', 'Save all'));
      body.appendChild(h('div', { class: 'card es-card' }, [
        h('div', { class: 'ee-cardh' }, [h('b', {}, T('pl.discord-embeds.custom.listTitle', 'Your live embeds')), h('span', { class: 'ee-cardh-r' }, [listStatus, addBtn, saveAllBtn])]),
        table.el, bulk.bar,
      ]));
      var edHead = h('div', { class: 'ce-head' }, [
        h('div', { class: 'ce-head-f grow' }, h('label', { class: 'es-f' }, [h('span', {}, T('pl.discord-embeds.f.name', 'Name')), nameInp])),
        h('div', { class: 'ce-head-f' }, h('label', { class: 'es-f' }, [h('span', {}, T('pl.discord-embeds.f.channel', 'Channel')), chanSel])),
        h('div', { class: 'ce-head-f' }, h('label', { class: 'es-f' }, [h('span', {}, T('pl.discord-embeds.custom.refresh', 'Refresh (sec)')), iv])),
        sw(active, T('pl.discord-embeds.custom.active', 'Active')),
      ]);
      body.appendChild(h('div', { class: 'card es-card' }, [
        h('div', { class: 'es-bar' }, [
          h('label', { class: 'es-f', style: 'flex:1 1 180px' }, [h('span', {}, T('pl.discord-embeds.f.embed', 'Embed')), sel]),
          h('label', { class: 'es-f', style: 'flex:1 1 150px' }, [h('span', {}, T('pl.discord-embeds.f.find', 'Find')), search]),
          h('button', { class: 'es-btn', onclick: function () {
            if (!items[cur]) return;
            // Removed locally right away, and put back if the save that makes it stick never lands.
            var removed = items[cur], removedAt = cur;
            items.splice(cur, 1); cur = Math.max(0, cur - 1);
            refreshSel(); showOne(); table.refresh();
            saveAll().then(function (r) {
              if (r && r.ok === false) {
                items.splice(removedAt, 0, removed); cur = removedAt;
                refreshSel(); showOne(); table.refresh();
              }
            });
          } }, T('pl.discord-embeds.custom.remove', 'Remove')),
        ]),
        edHead,
      ]));
      body.appendChild(h('div', { class: 'card es-card' }, [
        edBox,
        actionsBox,
        h('div', { class: 'es-actions' }, [
          h('button', { class: 'es-btn primary', onclick: function () {
            if (!items[cur]) { st.textContent = T('pl.discord-embeds.custom.addFirst', 'Add an embed first.'); return; }
            st.textContent = T('pl.discord-embeds.saving', 'Saving…');
            saveAll(function () {
              st.textContent = T('pl.discord-embeds.custom.posting', 'Posting…');
              api('/custom/post', { method: 'POST', body: { id: items[cur].id } }).then(function (r) {
                // Say WHICH thing went wrong — the backend tells us.
                st.textContent = (r && r.ok) ? T('pl.discord-embeds.custom.posted', 'Posted ✓ — keeps updating')
                  : ('⚠ ' + (r ? refusal(r) : T('pl.discord-embeds.custom.postFailed', 'could not post')));
                window.eeStatusRefresh();
              }).catch(function (err) {
                st.textContent = '⚠ ' + T('pl.discord-embeds.custom.notPosted', 'NOT posted — {why}', { why: why(err) });
              });
            }).then(function (r) {
              if (r && r.ok === false) st.textContent = T('pl.discord-embeds.notSaved', 'NOT saved — {why}', { why: refusal(r) });
            });
          } }, T('pl.discord-embeds.custom.savePost', 'Save & post now')),
          st,
        ]),
      ]));

      refreshSel(); showOne();
    }
  }

  // ── Activity ────────────────────────────────────────────────────────────────────────────────
  // The words for what happened. The backend sends a kind and a code; nothing here is computed into
  // a key, so every word is a literal the locale files can be held to.
  function actKind(k) {
    if (k === 'send') return T('pl.discord-embeds.akind.send', 'Sent');
    if (k === 'edit') return T('pl.discord-embeds.akind.edit', 'Edited');
    if (k === 'delete') return T('pl.discord-embeds.akind.delete', 'Deleted');
    if (k === 'scheduled') return T('pl.discord-embeds.akind.scheduled', 'Scheduled post');
    if (k === 'live') return T('pl.discord-embeds.akind.live', 'Live embed');
    if (k === 'click') return T('pl.discord-embeds.akind.click', 'Click');
    if (k === 'style') return T('pl.discord-embeds.akind.style', 'Restyle');
    return k || '';
  }
  function actResult(a) {
    var c = a.code || '';
    if (a.ok) {
      if (c === 'posted') return T('pl.discord-embeds.ares.posted', 'Posted');
      if (c === 'reposted') return T('pl.discord-embeds.ares.reposted', 'Posted again, the old message was gone');
      if (c === 'updated') return T('pl.discord-embeds.ares.updated', 'Updating again');
      if (c === 'already_gone') return T('pl.discord-embeds.ares.alreadyGone', 'Was already gone in Discord');
      if (c === 'done') return T('pl.discord-embeds.ares.done', 'Command done');
      if (c === 'sent') return T('pl.discord-embeds.ares.sent', 'Posted to the channel');
      if (c === 'replied') return T('pl.discord-embeds.ares.replied', 'Replied privately');
      return T('pl.discord-embeds.ares.ok', 'Done');
    }
    if (c === 'noRole') return T('pl.discord-embeds.ares.noRole', 'Refused: missing the role');
    if (c === 'cooldown') return T('pl.discord-embeds.ares.cooldown', 'Refused: on cooldown');
    if (c === 'busy') return T('pl.discord-embeds.ares.busy', 'Refused: already running');
    if (c === 'actionsOff') return T('pl.discord-embeds.ares.actionsOff', 'Click actions are switched off');
    if (c === 'noAction') return T('pl.discord-embeds.ares.noAction', 'Nothing is set up for it');
    if (c === 'failed') return T('pl.discord-embeds.ares.failed', 'The command failed');
    if (c === 'unconfirmed') return T('pl.discord-embeds.ares.unconfirmed', 'Sent, nobody online to confirm it');
    if (c === 'notSent') return T('pl.discord-embeds.ares.notSent', 'Could not post to the channel');
    if (c === 'unanswered') return T('pl.discord-embeds.ares.unanswered', 'Discord did not take the answer');
    if (c === 'style_part') return T('pl.discord-embeds.ares.stylePart', 'A part was not applied: {why}', { why: a.why || '' });
    return refusal({ code: c, detail: a.why, reason: a.why });
  }
  function activityTab(el) {
    el.innerHTML = '';
    el.appendChild(window.eeTop(T('pl.discord-embeds.head.activity', 'Activity'),
      T('pl.discord-embeds.activity.lead', 'What this plugin posted, edited and answered, where and when. Failures say why.')));
    var body = h('div', { class: 'ee-act' });
    el.appendChild(body);
    // Declared before any table: a table draws itself the moment it is made.
    var chanNames = {};
    var items = [], loadErr = null;
    var fKind = '', fRes = '';

    // ── Discord now ──
    var nowBox = h('div', { class: 'ee-kv' });
    var liveTable = SSA.table({
      columns: [
        { key: 'name', label: T('pl.discord-embeds.f.name', 'Name'), render: function (l) { return h('b', {}, l.name || l.id); } },
        { key: 'ch', label: T('pl.discord-embeds.f.channel', 'Channel'), render: function (l) { return h('span', { class: 'ee-hmeta' }, l.channelId ? (chanNames[l.channelId] ? '#' + chanNames[l.channelId] : l.channelId) : T('pl.discord-embeds.custom.noChannel', 'no channel yet')); } },
        { key: 'every', label: T('pl.discord-embeds.custom.refresh', 'Refresh (sec)'), render: function (l) { return h('span', {}, String(l.intervalSec || '')); } },
        { key: 'state', label: T('pl.discord-embeds.col.state', 'State'), render: function (l) {
          if (!l.enabled) return h('span', { class: 'ee-hmeta' }, T('pl.discord-embeds.filter.off', 'Off'));
          if (!l.lastAt) return h('span', { class: 'ee-hmeta' }, T('pl.discord-embeds.custom.notPostedYet', 'not posted yet'));
          if (l.ok === false) return h('span', { class: 'ee-bad' }, '⚠ ' + refusal({ code: l.code, detail: l.why, reason: l.why }) + ' · ' + window.eeAgo(l.lastAt));
          return h('span', {}, '✓ ' + window.eeAgo(l.lastOkAt || l.lastAt));
        } },
      ],
      rows: function () { var s = window.eeStatus(); return (s && s.live) || []; },
      search: function (l) { return (l.name || '') + ' ' + (chanNames[l.channelId] || ''); },
      pageSize: 10,
      empty: T('pl.discord-embeds.custom.none', 'No live embeds yet. Press {button} to make one.', { button: T('pl.discord-embeds.custom.add', '+ Add') }),
    });
    var styleTable = SSA.table({
      columns: [
        { key: 'k', label: T('pl.discord-embeds.f.embed', 'Embed'), render: function (r) { return h('b', {}, r.label); } },
        { key: 'n', label: T('pl.discord-embeds.col.applied', 'Applied since start'), sort: true, sortVal: function (r) { return r.applied; }, render: function (r) { return h('span', {}, String(r.applied)); } },
        { key: 'at', label: T('pl.discord-embeds.col.last', 'Last'), render: function (r) { return h('span', {}, window.eeAgo(r.lastAt)); } },
        { key: 'f', label: T('pl.discord-embeds.col.problem', 'Problem'), render: function (r) { return r.failed ? h('span', { class: 'ee-bad' }, '⚠ ' + r.lastFailure) : h('span', { class: 'ee-hmeta' }, ''); } },
      ],
      rows: function () {
        var s = window.eeStatus(); var st = (s && s.styling) || {}; var k = st.kinds || {}; var lb = st.labels || {}; var lk = st.labelKeys || {};
        return Object.keys(k).map(function (key) { return Object.assign({ key: key, label: lk[key] ? T(lk[key].key, lb[key] || key, lk[key].vars || undefined) : (lb[key] || key) }, k[key]); });
      },
      search: function (r) { return r.label + ' ' + r.key; },
      pageSize: 10,
      sort: { key: 'n', dir: 'desc' },
      empty: T('pl.discord-embeds.activity.noStyled', 'No restyled embed has been sent since the manager started.'),
    });
    function paintNow() {
      var s = window.eeStatus() || {};
      var bot = s.bot || {};
      var sch = s.scheduler || {};
      nowBox.innerHTML = '';
      var row = function (k, v, bad) { nowBox.appendChild(h('div', { class: 'ee-kv-r' }, [h('span', { class: 'ee-kv-k' }, k), h('span', { class: 'ee-kv-v' + (bad ? ' ee-bad' : '') }, v)])); };
      // Inside the panel page a bot or a game that is down is the status block's to say, once.
      var kit = !!window.eeKit;
      if (!kit || bot.ready) row(T('pl.discord-embeds.now.bot', 'Discord bot'), bot.ready ? (T('pl.discord-embeds.stat.botOn', 'Bot online') + (bot.tag ? ' · ' + bot.tag : '')) : T('pl.discord-embeds.stat.botOff', 'Bot offline'), !bot.ready);
      if (!kit || bot.guild) row(T('pl.discord-embeds.now.server', 'Discord server'), bot.guild ? (bot.guild.name + (bot.channels != null ? ' · ' + T('pl.discord-embeds.now.channels', '{n} text channels', { n: bot.channels }) : '')) : '—');
      if (!kit || s.serverRunning === true) row(T('pl.discord-embeds.now.game', 'Game server'), s.serverRunning === true ? T('pl.discord-embeds.stat.gameOn', 'Game running') : (s.serverRunning === false ? T('pl.discord-embeds.stat.gameOff', 'Game stopped') : T('pl.discord-embeds.stat.gameUnknown', 'Game state unknown')));
      row(T('pl.discord-embeds.set.scheduler', 'Scheduled messages'),
        sch.paused ? T('pl.discord-embeds.now.schedPaused', 'switched off in {where}; due messages wait', { where: window.eeNav().settings })
          : (sch.waitingForBot ? T('pl.discord-embeds.now.schedWaiting', 'waiting for the bot')
            : (sch.next ? T('pl.discord-embeds.now.schedNext', 'next at {when}', { when: new Date(sch.next).toLocaleString(SSA.lang()) }) : T('pl.discord-embeds.now.schedNone', 'nothing booked'))),
        !!(sch.waitingForBot));
      liveTable.refresh(); styleTable.refresh();
    }
    api('/channels').then(function (l) { (Array.isArray(l) ? l : []).forEach(function (c) { chanNames[c.id] = c.name; }); liveTable.refresh(); logTable.refresh(); }).catch(function () { /* ids are shown instead */ });
    window.eeOnStatus(nowBox, paintNow);

    // ── the log ──
    function logRows() {
      return items.filter(function (a) {
        if (fKind && a.kind !== fKind) return false;
        if (fRes === 'failed' && a.ok) return false;
        if (fRes === 'ok' && !a.ok) return false;
        return true;
      });
    }
    function where(a) {
      if (a.channelName) return window.eeChan(a.channelName);
      if (a.channelId && chanNames[a.channelId]) return '#' + chanNames[a.channelId];
      return a.channelId || '';
    }
    var logTable = SSA.table({
      columns: [
        { key: 'at', label: T('pl.discord-embeds.col.when', 'When'), sort: true, sortVal: function (a) { return a.at; }, render: function (a) { return h('span', { class: 'ee-when', title: new Date(a.at).toLocaleString(SSA.lang()) }, new Date(a.at).toLocaleString(SSA.lang())); } },
        { key: 'kind', label: T('pl.discord-embeds.col.what', 'What'), render: function (a) { return h('span', {}, actKind(a.kind)); } },
        { key: 'title', label: T('pl.discord-embeds.col.subject', 'Message or button'), render: function (a) {
          var bits = [h('b', {}, a.title || T('pl.discord-embeds.noTitle', '(no title)'))];
          if (a.who) bits.push(h('span', { class: 'ee-hmeta' }, ' · ' + T('pl.discord-embeds.activity.by', 'by {who}', { who: a.who })));
          return h('span', {}, bits);
        } },
        { key: 'where', label: T('pl.discord-embeds.f.channel', 'Channel'), render: function (a) { return h('span', { class: 'ee-hmeta' }, where(a)); } },
        { key: 'res', label: T('pl.discord-embeds.col.result', 'Result'), render: function (a) { return h('span', { class: a.ok ? 'ee-good' : 'ee-bad' }, (a.ok ? '✓ ' : '⚠ ') + actResult(a)); } },
      ],
      rows: logRows,
      search: function (a) { return [a.title, a.who, where(a), actKind(a.kind), actResult(a)].join(' '); },
      searchPlaceholder: T('pl.discord-embeds.activity.search', 'Search the log…'),
      pageSize: 25,
      sort: { key: 'at', dir: 'desc' },
      empty: function () { return loadErr ? T('pl.discord-embeds.listFailed', 'This list could not load — {why} ', { why: loadErr }) : T('pl.discord-embeds.activity.none', 'Nothing has happened yet. Sends, live embeds and clicks appear here.'); },
      toolbar: [
        filterSel(T('pl.discord-embeds.col.what', 'What'), [['', T('pl.discord-embeds.filter.allKinds', 'Everything')], ['send', actKind('send')], ['edit', actKind('edit')], ['delete', actKind('delete')],
          ['scheduled', actKind('scheduled')], ['live', actKind('live')], ['click', actKind('click')], ['style', actKind('style')]], function (v) { fKind = v; logTable.refresh(); }),
        filterSel(T('pl.discord-embeds.col.result', 'Result'), [['', T('pl.discord-embeds.filter.all', 'All')], ['failed', T('pl.discord-embeds.filter.failed', 'Failed')], ['ok', T('pl.discord-embeds.filter.ok', 'Worked')]],
          function (v) { fRes = v; logTable.refresh(); }),
        h('button', { type: 'button', class: 'ee-btn xs', onclick: function () {
          if (!confirm(T('pl.discord-embeds.activity.clearConfirm', 'Clear the activity log? Nothing in Discord changes.'))) return;
          api('/activity/clear', { method: 'POST', body: {} }).then(loadLog)
            .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.hist.notCleared', 'NOT cleared — {why}', { why: why(err) }), 'error'); } catch (e) {} });
        } }, T('pl.discord-embeds.activity.clear', 'Clear log')),
      ],
    });
    function loadLog() {
      return api('/activity').then(function (r) { items = (r && Array.isArray(r.items)) ? r.items : []; loadErr = null; logTable.refresh(); })
        .catch(function (err) { loadErr = why(err); logTable.refresh(); });
    }
    loadLog();
    // The log moves with the status poll, while this screen is on screen.
    window.eeOnStatus(logTable.el, function () { loadLog(); });

    body.appendChild(h('div', { class: 'card es-card' }, [h('div', { class: 'ee-cardh' }, [h('b', {}, T('pl.discord-embeds.activity.now', 'Discord right now'))]), nowBox,
      h('div', { class: 'ee-subh' }, T('pl.discord-embeds.custom.listTitle', 'Your live embeds')), liveTable.el]));
    body.appendChild(h('div', { class: 'card es-card' }, [h('div', { class: 'ee-cardh' }, [h('b', {}, T('pl.discord-embeds.activity.log', 'Log'))]), logTable.el]));
    body.appendChild(h('div', { class: 'card es-card' }, [h('div', { class: 'ee-cardh' }, [h('b', {}, T('pl.discord-embeds.activity.styled', 'Restyled embeds since the manager started'))]), styleTable.el]));
  }

  // ── Settings ────────────────────────────────────────────────────────────────────────────────
  // What each private reply is, in the words an owner looks for. The keys are the backend's.
  function replyLabel(k) {
    if (k === 'noRole') return T('pl.discord-embeds.rlabel.noRole', 'The clicker lacks the role');
    if (k === 'busy') return T('pl.discord-embeds.rlabel.busy', 'The action is already running');
    if (k === 'cooldown') return T('pl.discord-embeds.rlabel.cooldown', 'On cooldown');
    if (k === 'running') return T('pl.discord-embeds.rlabel.running', 'A command is running');
    if (k === 'failed') return T('pl.discord-embeds.rlabel.failed', 'The command failed');
    if (k === 'done') return T('pl.discord-embeds.rlabel.done', 'The command ran');
    if (k === 'unconfirmed') return T('pl.discord-embeds.rlabel.unconfirmed', 'Sent, but nobody online confirms it');
    if (k === 'sent') return T('pl.discord-embeds.rlabel.sent', 'The post went to the channel');
    if (k === 'notSent') return T('pl.discord-embeds.rlabel.notSent', 'The post could not go out');
    if (k === 'noButton') return T('pl.discord-embeds.rlabel.noButton', 'A button with no action');
    if (k === 'noChoice') return T('pl.discord-embeds.rlabel.noChoice', 'A menu choice with no action');
    if (k === 'error') return T('pl.discord-embeds.rlabel.error', 'Something else went wrong');
    if (k === 'actionsOff') return T('pl.discord-embeds.rlabel.actionsOff', 'Click actions are switched off');
    return k;
  }
  function settingsTab(el) {
    el.innerHTML = '';
    el.appendChild(window.eeTop(T('pl.discord-embeds.head.settings', 'Settings'),
      T('pl.discord-embeds.settings.lead', 'Switch each part on or off, set the timing, and word the replies people get.')));
    var body = h('div', { class: 'muted' }, T('pl.discord-embeds.loading', 'Loading…'));
    el.appendChild(body);
    function loadFailed(err) {
      body.innerHTML = '';
      var retry = h('button', { type: 'button', class: 'es-btn', onclick: load }, T('pl.discord-embeds.tryAgain', 'Try again'));
      body.appendChild(h('div', { class: 'es-warn' }, [document.createTextNode(T('pl.discord-embeds.tabFailed', 'This tab could not load — {why} ', { why: why(err) })), retry]));
    }
    function load() {
      Promise.all([
        api('/settings'),
        api('/text-defaults').catch(function () { return null; }),
        api('/channels').then(function (l) { return Array.isArray(l) ? l : []; }).catch(function () { return []; }),
      ]).then(function (r) { render((r[0] && r[0].settings) || {}, (r[0] && r[0].ranges) || {}, r[1], r[2] || []); }).catch(loadFailed);
    }
    load();
    function render(cfg, ranges, texts, channels) {
      body.className = ''; body.innerHTML = '';
      var st = JSON.parse(JSON.stringify(cfg));
      var status = h('span', { class: 'muted', style: 'font-size:.85rem' });
      var saveBtn = h('button', { class: 'es-btn primary', type: 'button' }, T('pl.discord-embeds.set.save', 'Save settings'));
      function saveKit() {
        return api('/settings', { method: 'POST', body: { settings: st } }).then(function (r) {
          if (!r || r.ok !== true) return { ok: false, error: { reason: refusal(r) } };
          window.eeSettingsSet(r.settings);
          window.eeStatusRefresh();
          render(r.settings, ranges, texts, channels);
          return true;
        });
      }
      function markDirty() {
        if (window.eeKit) { window.eeDirty('embed-settings', { run: saveKit, discard: function () { settingsTab(el); } }); return; }
        status.textContent = T('pl.discord-embeds.set.unsaved', 'Unsaved changes.');
      }
      function card(title, sub, kids) {
        return h('div', { class: 'card es-card ee-setcard' }, [h('div', { class: 'ee-cardh' }, [h('b', {}, title)]), sub ? h('p', { class: 'es-note', style: 'margin:0 0 10px' }, sub) : null].concat(kids));
      }
      function master(section, title, text) {
        var c = h('input', { type: 'checkbox', checked: (st[section] && st[section].enabled !== false) ? true : null });
        c.addEventListener('change', function () { st[section] = Object.assign({}, st[section], { enabled: c.checked }); markDirty(); });
        return h('div', { class: 'ee-setrow' }, [sw(c, title), h('p', { class: 'ee-sethint' }, text)]);
      }
      function number(section, key, label, hint) {
        var range = ranges[section + '.' + key] || [0, 999999];
        var inp = h('input', { type: 'number', min: String(range[0]), max: String(range[1]), step: '1', class: 'ee-num' });
        inp.value = st[section] && st[section][key] != null ? st[section][key] : '';
        inp.addEventListener('input', function () { st[section] = Object.assign({}, st[section]); st[section][key] = inp.value === '' ? '' : Number(inp.value); markDirty(); });
        return h('label', { class: 'ee-setrow es-f' }, [h('span', {}, label), inp, h('p', { class: 'ee-sethint' }, hint + ' ' + T('pl.discord-embeds.set.range', 'From {min} to {max}.', { min: range[0], max: range[1] }))]);
      }
      body.appendChild(card(T('pl.discord-embeds.set.masters', 'What runs'), T('pl.discord-embeds.set.mastersSub', 'Off pauses that part. Nothing you set up is lost.'), [
        master('styling', T('pl.discord-embeds.set.styling', 'Restyle the manager’s embeds'), T('pl.discord-embeds.set.stylingHint', 'Off: the kill feed, status and the rest go out as the manager builds them.')),
        master('liveEmbeds', T('pl.discord-embeds.set.live', 'Custom live embeds'), T('pl.discord-embeds.set.liveHint', 'Off: no live embed is posted or updated. Their messages stay as they are.')),
        master('clickActions', T('pl.discord-embeds.act.heading', 'Click actions'), T('pl.discord-embeds.set.actionsHint', 'Off: a button or menu with an action answers that it is switched off.')),
        master('scheduler', T('pl.discord-embeds.set.scheduler', 'Scheduled messages'), T('pl.discord-embeds.set.schedulerHint', 'Off: due messages wait in the queue and go out once it is on again.')),
      ]));
      body.appendChild(card(T('pl.discord-embeds.set.timing', 'Timing'), '', [
        number('liveEmbeds', 'defaultIntervalSec', T('pl.discord-embeds.set.defaultInterval', 'Refresh for a new live embed (seconds)'), T('pl.discord-embeds.set.defaultIntervalHint', 'What a new live embed starts with. Each embed can change its own.')),
        number('liveEmbeds', 'reverifyMinutes', T('pl.discord-embeds.set.reverify', 'Re-check an unchanged live message (minutes)'), T('pl.discord-embeds.set.reverifyHint', 'A message deleted while the bot was away comes back this soon.')),
        number('scheduler', 'lateLimitMinutes', T('pl.discord-embeds.set.lateLimit', 'Skip a scheduled message this late (minutes)'), T('pl.discord-embeds.set.lateLimitHint', '0 always sends, however late. The {where} log names a skipped one.', { where: window.eeNav().activity })),
      ]));
      body.appendChild(card(T('pl.discord-embeds.set.lists', 'Lists'), '', [
        number('history', 'max', T('pl.discord-embeds.set.historyMax', 'Sent messages to keep'), T('pl.discord-embeds.set.historyMaxHint', 'Older ones leave the list. Discord is not touched.')),
        number('activity', 'max', T('pl.discord-embeds.set.activityMax', 'Activity entries to keep'), T('pl.discord-embeds.set.activityMaxHint', 'The newest are kept.')),
      ]));
      var chSel = h('select', { class: 'ee-chsel' }, [h('option', { value: '' }, T('pl.discord-embeds.set.noDefault', 'No default, pick each time'))]);
      channels.forEach(function (c) { chSel.appendChild(h('option', { value: c.id }, '#' + c.name)); });
      if (st.defaultChannelId && !channels.some(function (c) { return c.id === st.defaultChannelId; })) {
        chSel.appendChild(h('option', { value: st.defaultChannelId }, T('pl.discord-embeds.act.channelGone', 'channel {id} (not found)', { id: st.defaultChannelId })));
      }
      chSel.value = st.defaultChannelId || '';
      chSel.addEventListener('change', function () { st.defaultChannelId = chSel.value; markDirty(); });
      body.appendChild(card(T('pl.discord-embeds.set.channels', 'Channel'), '', [
        h('label', { class: 'ee-setrow es-f' }, [h('span', {}, T('pl.discord-embeds.set.defaultChannel', 'Default channel for a new message or live embed')), chSel,
          h('p', { class: 'ee-sethint' }, channels.length ? T('pl.discord-embeds.set.defaultChannelHint', 'The {screen} screen and a new live embed start on it.', { screen: window.eeNav().editor })
            : T('pl.discord-embeds.set.noChannels', 'No channels to choose from: the bot is offline or in no server.'))]),
      ]));
      // Every private reply a click action gives, one language editor each.
      var keys = (texts && Array.isArray(texts.keys)) ? texts.keys : ['noRole', 'busy', 'cooldown', 'running', 'failed', 'done', 'unconfirmed', 'sent', 'notSent', 'noButton', 'noChoice', 'error', 'actionsOff'];
      st.replies = st.replies || {}; st.repliesI18n = st.repliesI18n || {};
      var msgKids = [];
      keys.forEach(function (k) {
        var defs = {};
        if (texts && texts.byLang) Object.keys(texts.byLang).forEach(function (l) { var v = texts.byLang[l] && texts.byLang[l][k]; if (typeof v === 'string' && v) defs[l] = v; });
        var en = texts && texts.english ? texts.english[k] : '';
        if (en && !defs.en) defs.en = en;
        if (typeof SSA.locText === 'function') {
          var ed = SSA.locText({
            label: replyLabel(k), value: st.replies[k] || '', i18n: st.repliesI18n[k] || {}, rows: 1,
            defaults: Object.keys(defs).length ? defs : undefined,
            tokens: k === 'cooldown' ? [{ token: '{left}', label: T('pl.discord-embeds.set.tokLeft', 'Seconds left') }] : undefined,
            onChange: function (value, map) {
              if (String(value || '').trim()) st.replies[k] = value; else delete st.replies[k];
              if (map && Object.keys(map).length) st.repliesI18n[k] = map; else delete st.repliesI18n[k];
              markDirty();
            },
          });
          msgKids.push(ed.el);
        } else {
          // An older manager without the language editor: one plain box per reply.
          var inp = h('input', { type: 'text', value: st.replies[k] || '', placeholder: en || '' });
          inp.addEventListener('input', function () { if (inp.value.trim()) st.replies[k] = inp.value; else delete st.replies[k]; markDirty(); });
          msgKids.push(h('label', { class: 'ee-setrow es-f' }, [h('span', {}, replyLabel(k)), inp]));
        }
      });
      body.appendChild(card(T('pl.discord-embeds.set.messages', 'Replies people get'), T('pl.discord-embeds.set.messagesSub',
        'Only the clicker sees these, in their language. An empty language tab uses the built-in text.'), msgKids));
      saveBtn.addEventListener('click', function () {
        status.textContent = T('pl.discord-embeds.saving', 'Saving…');
        api('/settings', { method: 'POST', body: { settings: st } }).then(function (r) {
          if (!r || r.ok !== true) { status.textContent = T('pl.discord-embeds.save.failedWhy', 'Save failed — {why}', { why: refusal(r) }); return; }
          window.eeSettingsSet(r.settings);
          status.textContent = T('pl.discord-embeds.set.saved', 'Saved ✓. Applies now.');
          window.eeStatusRefresh();
          render(r.settings, ranges, texts, channels);
          body.querySelector('.ee-savebar .muted').textContent = T('pl.discord-embeds.set.saved', 'Saved ✓. Applies now.');
        }).catch(function (err) {
          status.textContent = T('pl.discord-embeds.notSaved', 'NOT saved — {why}', { why: why(err) });
          try { SSA.toast(T('pl.discord-embeds.notSaved', 'NOT saved — {why}', { why: why(err) }), 'error'); } catch (e) {}
        });
      });
      if (!window.eeKit) body.insertBefore(h('div', { class: 'ee-savebar' }, [saveBtn, status]), body.firstChild);
    }
  }

  // On a manager with the page these are tabs of the one page the editor's half registers. Named at
  // load, not in `ready`: the page may draw a tab the moment its single tab is registered.
  window.eeScreens = { 'embed-styler': editor, 'embed-custom': customEditor, 'embed-activity': activityTab, 'embed-settings': settingsTab };
  SSA.ready(function () {
    if (window.eeKit) return;
    var L = window.eeNav();
    SSA.registerTab({ id: 'embed-styler', label: L.builtin, icon: '🎨', premium: true, render: editor });
    SSA.registerTab({ id: 'embed-custom', label: L.custom, icon: '📡', premium: true, render: customEditor });
    SSA.registerTab({ id: 'embed-activity', label: L.activity, icon: '📈', premium: true, render: activityTab });
    SSA.registerTab({ id: 'embed-settings', label: L.settings, icon: '⚙️', premium: true, render: settingsTab });
  });
}());
