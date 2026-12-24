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
  // this file. The other screens (screens.js) are a script of their own, loaded after this one with
  // no SDK context, so they take this same client from `window.eeApi`.
  var api = SSA.apiClient();

  // The editor and the other four screens live in the files beside this one. A tab is drawn once
  // both have loaded or failed; linkParts() below joins the editor to this file.
  var partsLeft = 0, partsWaiting = [];
  function whenParts(fn) { if (partsLeft <= 0) fn(); else partsWaiting.push(fn); }
  (function () {
    var src = (document.currentScript && document.currentScript.src) || '';
    var m = /^(.*\/)[^/?#]*(\?[^#]*)?/.exec(src);
    if (!m) return;
    ['editor.js', 'screens.js'].forEach(function (f) {
      var el = document.createElement('script'); el.src = m[1] + f + (m[2] || ''); el.async = false;
      partsLeft++;
      el.onload = el.onerror = function () {
        if (--partsLeft > 0) return;
        var list = partsWaiting; partsWaiting = [];
        list.forEach(function (fn) { fn(); });
      };
      document.head.appendChild(el);
    });
  })();
  // Defined in the other files of this tab; set by linkParts() before the first draw.
  var buildEditor;
  window.eeApi = api;
  // Every word an admin reads on this screen goes through the panel's translator, with the English
  // written beside the key: a language nobody has translated yet renders exactly what it renders
  // today. Each of the two IIFEs in this file binds its own `T` — they share no scope.
  var T = SSA.t;
  // One sentence for a failure, the route's own words first. Used by every catch in this file.
  function why(err) { return window.eeRefusal(err); }
  function ask(text, okLabel) { return Promise.resolve(SSA.confirm(text, okLabel ? { okLabel: okLabel } : {})); }   // the panel's own dialog; okLabel names the act
  function askText(text, value) { return new Promise(function (done) { var inp = h('input', { type: 'text', class: 'ee-loadinp', value: value || '' }); var ok = function () { done(inp.value); }; var m = SSA.modal({ title: T('dlg.confirmTitle', 'Confirm'), body: h('div', {}, [h('p', {}, text), inp]), onClose: function () { done(null); }, actions: [{ label: T('dlg.cancel', 'Cancel'), run: function () { done(null); } }, { label: T('dlg.ok', 'OK'), primary: true, run: ok }] }); inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); ok(); m.close(); } }); setTimeout(function () { inp.focus(); inp.select(); }, 0); }); }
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
      case 'plugin_off': return T('pl.discord-embeds.err.pluginOff', 'Discord Embeds is switched off: turn it on at the top of the page first');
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
  // A button whose precondition is known before the press: disabled with the reason beside it. The
  // panel's own gate where the manager has it, the same words in a span of our own before.
  window.eeGate = function (ctrl, why) {
    if (!ctrl) return;
    if (SSA.ui && typeof SSA.ui.gate === 'function') { SSA.ui.gate(ctrl, why || ''); return; }
    ctrl.disabled = !!why; ctrl.title = why || '';
    var w = ctrl.nextElementSibling && ctrl.nextElementSibling.classList.contains('ee-gate-why') ? ctrl.nextElementSibling : null;
    if (!why) { if (w) w.remove(); return; }
    if (!w) { w = document.createElement('span'); w.className = 'ee-gate-why'; ctrl.insertAdjacentElement('afterend', w); }
    w.textContent = why;
  };
  // Why nothing can go out now, or '': the plugin's own switch first, then the bot.
  window.eeSendBlock = function () {
    var s = eeStat.data;
    if (!s) return '';
    if (s.enabled === false) return T('pl.discord-embeds.gate.off', 'Discord Embeds is switched off at the top of the page.');
    if (s.bot && s.bot.ready === false) return T('pl.discord-embeds.stat.botOffTitle', 'The Discord bot is not connected.');
    return '';
  };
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
    var items = [], off = !!eeStat.data && s.enabled === false;
    // Switched off, nothing reads as live: one pill says so and the counts lose their colour.
    if (off) items.push({ tone: 'off', label: T('pl.discord-embeds.stat.off', 'Switched off') });
    // Only a working bot and a running game are pills: when either is down, its status block says so once.
    if (bot.ready && !off) items.push({ tone: 'ok', title: bot.tag || '', label: bot.guild && bot.guild.name
      ? T('pl.discord-embeds.stat.botOnIn', 'Bot online in {guild}', { guild: bot.guild.name }) : T('pl.discord-embeds.stat.botOn', 'Bot online') });
    if (s.serverRunning === true) items.push({ tone: 'ok', label: T('pl.discord-embeds.stat.gameOn', 'Game running') });
    if (eeStat.data) {
      items.push(off ? { value: c.custom || 0, label: T('pl.discord-embeds.stat.liveAll', 'Live embeds'), tone: 'off' }
        : { value: (c.customActive || 0) + ' / ' + (c.custom || 0), label: T('pl.discord-embeds.stat.live', 'Live embeds on'), tone: (c.customFailing || 0) > 0 ? 'bad' : null });
      items.push({ value: c.styled || 0, label: T('pl.discord-embeds.stat.styled', 'Restyled embeds') });
      items.push({ value: c.scheduled || 0, label: T('pl.discord-embeds.stat.scheduled', 'Scheduled'), tone: s.scheduler && s.scheduler.waitingForBot ? 'warn' : null });
      items.push({ value: c.failedToday || 0, label: T('pl.discord-embeds.stat.failedToday', 'Failed today'), tone: (c.failedToday || 0) > 0 ? 'bad' : null });
    }
    pg.status(items);
    pg.notice('err', 'err', eeStat.err || null, { title: T('pl.discord-embeds.stat.errTitle', 'The status above has stopped updating.'), rank: 0 });
    // The frame's main switch says the same sentence right above: the notice is for a manager without one.
    pg.notice('off', 'warn', off && typeof SSA.onMaster !== 'function' ? T('pl.discord-embeds.stat.offText', 'Nothing is sent, booked messages and live embeds wait, and the manager’s embeds go out unstyled. Your messages and settings are kept.') : null,
      { title: T('pl.discord-embeds.stat.offTitle', 'Discord Embeds is switched off.'), rank: 0 });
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
    pg.notice('paused', 'info', paused.length && !off ? paused.join(', ') : null, { title: T('pl.discord-embeds.stat.pausedTitle', 'Switched off in {where}:', { where: L.settings }), rank: 3 });
    // The first-run hint yields to any state notice above, as the header without the page does.
    var stateShown = !!eeStat.err || off || (!eeKitBlocks && !!eeStat.data && (!bot.ready || s.serverRunning === false))
      || !!(s.scheduler && s.scheduler.waitingForBot) || (c.customFailing || 0) > 0 || paused.length > 0;
    var fresh = !!eeStat.data && !stateShown && !(c.history || c.scheduled || c.templates || c.custom || c.styled);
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
    // The frame's main switch: read the status again at once, so the page and its buttons follow it.
    if (typeof SSA.onMaster === 'function') SSA.onMaster(el, function () { eeStatusLoad(); });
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
    // The other four screens are the styler half's, in screens.js beside this file: the tab is drawn
    // once it has loaded, and this wait covers only a manager that draws before.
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
    function note(cls, title, text) { var box = notes.querySelector(':scope > .' + cls) || h('div', { class: cls }); box.appendChild(h('span', {}, [h('b', {}, title), ' ', text, ' '])); return box.parentNode ? document.createDocumentFragment() : box; }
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
      // A state a note below says is not said again by its pill; the notes share one box per kind.
      botP.style.display = eeStat.data && !bot.ready ? 'none' : ''; gameP.style.display = eeStat.data && s.serverRunning === false ? 'none' : '';
      setBadge(liveB, (c.customActive || 0) + ' / ' + (c.custom || 0), T('pl.discord-embeds.stat.live', 'Live embeds on'), (c.customFailing || 0) > 0);
      setBadge(styledB, c.styled || 0, T('pl.discord-embeds.stat.styled', 'Restyled embeds'));
      setBadge(schedB, c.scheduled || 0, T('pl.discord-embeds.stat.scheduled', 'Scheduled'), !!(s.scheduler && s.scheduler.waitingForBot));
      setBadge(failB, c.failedToday || 0, T('pl.discord-embeds.stat.failedToday', 'Failed today'), (c.failedToday || 0) > 0);
      var paused = []; // the notes are rebuilt only when what they say changes
      if (sw.styling === false) paused.push(L.builtin);
      if (sw.liveEmbeds === false) paused.push(L.custom);
      if (sw.clickActions === false) paused.push(T('pl.discord-embeds.act.heading', 'Click actions'));
      if (sw.scheduler === false) paused.push(T('pl.discord-embeds.set.scheduler', 'Scheduled messages'));
      var key = JSON.stringify([eeStat.err, !!eeStat.data, s.enabled === false, bot.ready, s.serverRunning, paused, !!(s.scheduler && s.scheduler.waitingForBot), c.customFailing || 0]);
      if (key !== lastNotes) {
        lastNotes = key;
        notes.innerHTML = '';
        if (eeStat.err) notes.appendChild(note('ee-note-err', T('pl.discord-embeds.stat.errTitle', 'The status above has stopped updating.'), eeStat.err));
        if (eeStat.data && s.enabled === false) notes.appendChild(note('ee-note-err', T('pl.discord-embeds.stat.offTitle', 'Discord Embeds is switched off.'),
          T('pl.discord-embeds.stat.offText', 'Nothing is sent, booked messages and live embeds wait, and the manager’s embeds go out unstyled. Your messages and settings are kept.')));
        if (eeStat.data && !bot.ready) notes.appendChild(note('ee-note-off', T('pl.discord-embeds.stat.botOffTitle', 'The Discord bot is not connected.'),
          T('pl.discord-embeds.stat.botOffText', 'Set everything up now. Sending, live embeds and click actions wait for the bot.')));
        if (eeStat.data && s.serverRunning === false) notes.appendChild(note('ee-note-off', T('pl.discord-embeds.stat.gameOffTitle', 'The game server is not running.'),
          T('pl.discord-embeds.stat.gameOffText', 'Live data in a message shows its last known value until it starts.')));
        if (s.scheduler && s.scheduler.waitingForBot) notes.appendChild(note('ee-note-off', T('pl.discord-embeds.stat.schedWaitTitle', 'Scheduled messages are waiting.'), T('pl.discord-embeds.stat.schedWaitText', 'They go out as soon as the bot is back.')));
        if ((c.customFailing || 0) > 0) notes.appendChild(note('ee-note-err', T('pl.discord-embeds.stat.liveFailTitle', 'A live embed is failing.'),
          T('pl.discord-embeds.stat.liveFailText', 'The {where} screen says which one and why.', { where: L.activity })));
        if (paused.length) notes.appendChild(note('ee-note-off', T('pl.discord-embeds.stat.pausedTitle', 'Switched off in {where}:', { where: L.settings }), paused.join(', ')));
      }
      // First run: nothing sent, booked, saved, styled or live yet; it yields to a real state notice.
      var fresh = !!eeStat.data && !notes.firstChild && !(c.history || c.scheduled || c.templates || c.custom || c.styled);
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
        return { key: '_tick', label: '', thClass: 'ee-tickcol', tdClass: 'ee-tickcol ssa-tsel-c', render: function (r) {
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

  // The reusable component for OTHER plugins. Registered now, while the SDK knows this plugin is the
  // one loading; the editor itself is in editor.js, which loads before any later plugin's script.
  function mountEditor(container, opts) {
    if (!linkParts()) { container.textContent = T('pl.discord-embeds.partsMissing', 'Part of this screen did not load. Reload the page to try again.'); return null; }
    return buildEditor(container, opts);
  }
  SSA.provide('embed-editor', { mount: mountEditor, defaultModel: defaultModel });

  // A tab drawn once the files beside this one are in: the editor linked, the other screens named.
  function whenDrawn(draw) {
    return function (el) {
      whenParts(function () {
        if (linkParts() && window.eeScreens) draw(el);
        else el.textContent = T('pl.discord-embeds.partsMissing', 'Part of this screen did not load. Reload the page to try again.');
      });
    };
  }
  function screenTab(id) { return whenDrawn(function (el) { window.eeScreens[id](el); }); }
  /** The other files of this tab, linked once: every name they share, and the variables they change. */
  var linked = false;
  function linkParts() {
    if (linked) return true;
    var parts = window.EEParts || {}, names = ['editor'];
    if (names.some(function (n) { return !parts[n]; })) return false;
    var env = {};
    env.DOMAINS = DOMAINS; env.LIMITS = LIMITS; env.api = api; env.ask = ask; env.askText = askText; env.clone = clone;
    env.defaultModel = defaultModel; env.domainLabel = domainLabel; env.eeWatchTokens = eeWatchTokens; env.esc = esc;
    env.h = h; env.mdToHtml = mdToHtml; env.refusal = refusal; env.styles = styles; env.why = why;
    env.withBranding = withBranding;
    function live(name, get, set) { Object.defineProperty(env, name, { get: get, set: set }); }
    live('brandFooter', function () { return brandFooter; }, function (v) { brandFooter = v; });
    names.forEach(function (n) { parts[n].give(env); });
    names.forEach(function (n) { parts[n].take(env); });
    buildEditor = env.buildEditor;
    linked = true;
    return true;
  }

  // standalone editor tab
  SSA.ready(function () {
    if (eeKit) {
      SSA.registerTab({ id: 'embed-editor', label: T('pl.discord-embeds.name', 'Discord Embeds'), icon: '#i-discord', premium: true, render: whenDrawn(window.eeKitRender) });
      return;
    }
    SSA.registerTab({
      id: 'embed-editor', label: T('pl.discord-embeds.tab.editor', 'Embeds'), icon: '#i-discord', premium: true,
      render: whenDrawn(function (el) {
        el.innerHTML = '';
        // Asked now, with the header's own status, rather than after the channel list arrives.
        window.eeSettingsLoad();
        el.appendChild(window.eeTop(T('pl.discord-embeds.head.editor', 'Write &amp; send'),
          T('pl.discord-embeds.head.editorSub', 'Write, preview as Discord shows it, send, or fix a posted message.')));
        var host = h('div', { style: 'padding:0 16px 16px' });
        el.appendChild(host);
        buildEditor(host, { standalone: true });
      }),
    });
    // The other four screens, from screens.js. On a manager with the page they are tabs of the one
    // page registered above instead.
    var L = eeNav();
    SSA.registerTab({ id: 'embed-styler', label: L.builtin, icon: '#i-sliders', premium: true, render: screenTab('embed-styler') });
    SSA.registerTab({ id: 'embed-custom', label: L.custom, icon: '#i-signal', premium: true, render: screenTab('embed-custom') });
    SSA.registerTab({ id: 'embed-activity', label: L.activity, icon: '#i-pulse', premium: true, render: screenTab('embed-activity') });
    SSA.registerTab({ id: 'embed-settings', label: L.settings, icon: '#i-cog', premium: true, render: screenTab('embed-settings') });
  });
}());

