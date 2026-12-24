/* ── styler half — built-in embed restyling + custom live embeds ───────────────────
   Its own file, loaded by plugin.js after it, so nothing here shares a name with the editor. It
   mounts the editor through SSA.consume('embed-editor'), which plugin.js registers on load. */
/* Styler half — admin UI. Pick any built-in manager embed, toggle customization on,
   and design the style overrides with the editor (editor.js, same plugin). Saves all
   kinds at once; changes apply to the next embed the manager sends. */
(function () {
  // The client plugin.js captured: this file loads with no SDK context, so `SSA.apiClient()` here
  // could name another plugin. The fetch wrapper this replaced had the
  // identical pair of holes — a body that was not JSON swallowed by `r.json().catch(() => ({}))`,
  // and no `.catch` on the fetch itself, so a dropped connection rejected with nothing downstream
  // to catch it. It DID read `r.ok`, which is why the old comment below could tell the 401 story —
  // but a network failure still went unhandled, and the `_httpError` sentinel it used is gone now
  // that a failure REJECTS instead of resolving to a tagged object.
  var api = window.eeApi;
  // This IIFE shares no scope with the editor's, so it binds the panel's translator again. Same
  // dictionary, same keys — a key written on one side is the one the other side reads.
  var T = SSA.t;
  // One sentence for a failure, the route's own words first. Used by every catch in this IIFE.
  function why(err) { return window.eeRefusal(err); }
  function ask(text, okLabel) { return Promise.resolve(SSA.confirm(text, okLabel ? { okLabel: okLabel } : {})); }   // as in the editor's IIFE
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
          { key: 'label', label: T('pl.discord-embeds.f.embed', 'Embed'), title: true, sort: true, sortVal: function (k) { return String(k.label || '').toLowerCase(); }, render: function (k) {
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
            if (!c || !c.applied) return h('span', { class: 'ee-hmeta' }, (styles[k.key] && styles[k.key].enabled) ? T('pl.discord-embeds.builtin.notYet', 'not sent yet') : '–');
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
        renderActions(); gatePost();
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
            return ask(T('pl.discord-embeds.custom.removeManyConfirm', 'Remove {n} live embeds? Their messages stay in Discord.', { n: ids.length }), T('pl.discord-embeds.custom.bulkRemove', 'Remove ticked')).then(function (ok) { if (!ok) return false;
            var drop = {}; ids.forEach(function (id) { drop[id] = 1; });
            var before = items.slice();
            items = items.filter(function (ce, i) { return !drop[ce.id || ('i' + i)]; });
            cur = 0; refreshSel(); showOne();
            return saveAll().then(function (r) {
              if (r && r.ok === false) { items = before; refreshSel(); showOne(); table.refresh(); return false; }
              table.refresh();
            }); });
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
          { key: 'name', label: T('pl.discord-embeds.f.name', 'Name'), title: true, sort: true, sortVal: function (r) { return String(r.ce.name || '').toLowerCase(); }, render: function (r) {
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
      chanSel.addEventListener('change', function () { if (items[cur]) { items[cur].channelId = chanSel.value; markDirty(); table.refresh(); } gatePost(); });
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
      var postBtn = null;
      // Posting is disabled with its reason while nothing can go out, live embeds are off or this embed has no channel.
      function gatePost() {
        if (!postBtn) return;
        var s = window.eeStatus() || {}, ce = items[cur];
        var block = window.eeSendBlock() || ((s.switches || {}).liveEmbeds === false ? refusal({ code: 'live_off' }) : '');
        window.eeGate(postBtn, block || (ce && !ce.channelId ? T('pl.discord-embeds.send.needChannel', 'Pick a channel first.') : ''));
      }
      body.appendChild(h('div', { class: 'card es-card' }, [
        edBox,
        actionsBox,
        h('div', { class: 'es-actions' }, [
          postBtn = h('button', { class: 'es-btn primary', onclick: function () {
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

      if (window.eeOnStatus) window.eeOnStatus(postBtn, gatePost);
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
          ask(T('pl.discord-embeds.activity.clearConfirm', 'Clear the activity log? Nothing in Discord changes.'), T('pl.discord-embeds.activity.clear', 'Clear log')).then(function (ok) { if (!ok) return;
          api('/activity/clear', { method: 'POST', body: {} }).then(loadLog)
            .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.hist.notCleared', 'NOT cleared — {why}', { why: why(err) }), 'error'); } catch (e) {} }); });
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

  // The four screens, by tab id. plugin.js registers the tabs and draws these once this file is in.
  window.eeScreens = { 'embed-styler': editor, 'embed-custom': customEditor, 'embed-activity': activityTab, 'embed-settings': settingsTab };
}());
