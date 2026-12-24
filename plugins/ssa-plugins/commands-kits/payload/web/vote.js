/* Chat Commands & Kits: the vote rewards cards on the Settings screen. The key and its test, the link
 * players are given and where it came from, this month's count, the vote kits, and the Discord vote
 * panel. Loaded by plugin.js, which hands the cards their helpers in `ctx`. */
(function () {
  'use strict';

  var P = function () { return window.CKPanels; };

  /** The kits a vote reward is: typed for, and needing a vote. */
  function voteKits(state) {
    return (state.packs || []).filter(function (p) { return p.requireVote === true && p.trigger === 'command'; });
  }

  /** What the key test answered, as one sentence and whether it is a warning. */
  function testLine(T, r) {
    if (r && r.ok) {
      var s = r.server || {};
      var text = T('pl.commands-kits.vote.testOk', 'The key works. It belongs to {name} ({addr}).', { name: s.name || '?', addr: s.addr || '?' });
      if (r.sameServer === false) return { warn: true, text: text + ' ' + T('pl.commands-kits.vote.otherServer', 'That is not this server\'s address: players who vote there get the reward here.') };
      return { warn: false, text: text };
    }
    var e = r && r.error;
    if (e === 'no-credentials') return { warn: true, text: T('pl.commands-kits.vote.err.old', 'This manager is too old for vote rewards. They need manager 7.0.3 or newer.') };
    if (e === 'no-key') return { warn: true, text: T('pl.commands-kits.vote.err.noKey', 'No key is saved yet.') };
    if (e === 'key') return { warn: true, text: T('pl.commands-kits.vote.err.key', 'scumsa.com refused this key. Copy it again from your server\'s page.') };
    if (e === 'rate') return { warn: true, text: T('pl.commands-kits.vote.err.rate', 'Too many requests. Try again in a minute.') };
    if (e === 'net') return { warn: true, text: T('pl.commands-kits.vote.err.net', 'scumsa.com could not be reached.') };
    return { warn: true, text: T('pl.commands-kits.vote.err.site', 'scumsa.com answered with an error (HTTP {http}).', { http: (r && r.http) || '?' }) };
  }

  /** Where the link came from, in the owner's words. */
  function sourceLabel(T, src) {
    if (src === 'own') return T('pl.commands-kits.vote.src.own', 'your own address');
    if (src === 'manager') return T('pl.commands-kits.vote.src.manager', 'from the manager');
    if (src === 'key') return T('pl.commands-kits.vote.src.key', 'from your vote key');
    return '';
  }

  /** Saves (or with null clears) the key in the manager's credential store, the route its settings form uses. */
  function saveKey(value) {
    return fetch('/api/plugins/commands-kits/settings/credential', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'voteApiKey', credential: value }),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) throw Object.assign(new Error((d && (d.reason || d.error)) || ('HTTP ' + r.status)), { status: r.status, reason: d && d.reason });
        return d;
      });
    });
  }

  /** Copies text, with the old selection route where the clipboard API is refused (plain http on a LAN address). */
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var t = document.createElement('textarea');
      t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      t.remove();
      if (ok) resolve(); else reject(new Error('copy'));
    });
  }

  /** The vote rewards card: key, link, count and kits. */
  function setupCard(ctx, redrawPanel) {
    var h = ctx.h, T = ctx.T, state = ctx.state;
    var v = state.vote;
    var kits = voteKits(state);

    // The key: typed here, masked, kept by the manager and never shown back; its state and a test of it.
    var keyLine = h('p', { class: 'ck-card-sub' });
    var testOut = h('p', { class: 'ck-hint', role: 'status', hidden: true });
    var keyIn = h('input', { class: 'ck-in ck-vkey-in', type: 'password', autocomplete: 'new-password', spellcheck: 'false', maxlength: '64',
      'aria-label': T('pl.commands-kits.vote.keyField', 'scumsa.com vote API key') });
    function say(cls, text) { testOut.hidden = false; testOut.className = cls; testOut.textContent = text; }
    function runTest() {
      test.disabled = true;
      say('ck-hint', T('pl.commands-kits.vote.testing', 'Asking scumsa.com…'));
      return ctx.api('/vote/test', { method: 'POST', body: {} }).then(function (r) {
        var l = testLine(T, r);
        say(l.warn ? 'ck-warn' : 'ck-hint', l.text);
        refresh(r);
      }).catch(function (err) {
        say('ck-warn', T('pl.commands-kits.vote.testFailed', 'The test did not run: {why}', { why: ctx.why(err) }));
      }).then(function () { test.disabled = false; testGate(); });
    }
    // Nothing to test until a key is saved or typed: the button says so rather than asking scumsa.com for nothing.
    var keyState = null;
    function testGate() {
      var none = keyState && !keyState.failed && keyState.credentials && !keyState.keySet && !keyIn.value.trim();
      P().gate(ctx, test, none ? T('pl.commands-kits.gate.noKey', 'Paste the key first.') : '');
    }
    // A typed key is saved first, so "test" always tests the key the field holds.
    function saveThenTest() {
      var typed = keyIn.value.trim();
      if (!typed) return runTest();
      test.disabled = true;
      say('ck-hint', T('pl.commands-kits.vote.saving', 'Saving the key…'));
      return saveKey(typed).then(function () {
        keyIn.value = ''; showTestLabel();
        return runTest();
      }).catch(function (err) {
        test.disabled = false; testGate();
        say('ck-warn', T('pl.commands-kits.vote.saveFailed', 'The key was not saved: {why}', { why: err.reason || ctx.why(err) }));
      });
    }
    var test = h('button', { type: 'button', class: 'primary', onclick: saveThenTest }, T('pl.commands-kits.vote.test', 'Test the key'));
    function showTestLabel() {
      test.textContent = keyIn.value.trim() ? T('pl.commands-kits.vote.saveTest', 'Save and test') : T('pl.commands-kits.vote.test', 'Test the key');
    }
    keyIn.addEventListener('input', function () { showTestLabel(); testGate(); });
    keyIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); saveThenTest(); } });
    var clear = h('button', { type: 'button', class: 'secondary', hidden: true, onclick: function () {
      ctx.SSA.confirm(T('pl.commands-kits.vote.clearAsk', 'Clear the vote API key? Vote kits answer "not set up" until a key is saved again.'), { okLabel: T('pl.commands-kits.vote.clear', 'Clear the key') }).then(function (yes) {
        if (!yes) return;
        clear.disabled = true;
        saveKey(null).then(function () {
          testOut.hidden = true;
          ctx.SSA.toast(T('pl.commands-kits.vote.cleared', 'The key is cleared.'), 'ok');
          return ctx.api('/vote/state').then(refresh);
        }).catch(function (err) {
          say('ck-warn', T('pl.commands-kits.vote.saveFailed', 'The key was not saved: {why}', { why: err.reason || ctx.why(err) }));
        }).then(function () { clear.disabled = false; });
      });
    } }, T('pl.commands-kits.vote.clear', 'Clear the key'));
    var keyRow = h('div', { class: 'ck-vkey' }, [
      h('label', { class: 'ck-f ck-vkey-f' }, [h('span', {}, T('pl.commands-kits.vote.keyField', 'scumsa.com vote API key')), keyIn]),
      h('div', { class: 'ck-vkey-acts' }, [test, clear]),
    ]);
    function showKey(s) {
      keyState = s; testGate();
      keyLine.className = 'ck-card-sub';
      // A saved key's standing line steps aside while the answer of a test is on screen: one fact, said once.
      keyLine.hidden = !!(s && !s.failed && s.keySet && !testOut.hidden);
      // Without the manager's credential store there is nowhere to keep a key, so there is no field.
      keyRow.hidden = !s || !!s.failed || !s.credentials;
      clear.hidden = !(s && s.keySet);
      keyIn.placeholder = (s && s.keySet)
        ? T('pl.commands-kits.vote.keyPhSet', 'A key is saved. Paste a new one to replace it.')
        : T('pl.commands-kits.vote.keyPh', 'Paste the key from scumsa.com');
      if (!s) { keyLine.textContent = T('pl.commands-kits.loading', 'Loading…'); return; }
      if (s.failed) { keyLine.className = 'ck-warn'; keyLine.textContent = T('pl.commands-kits.vote.stateFailed', 'The vote settings could not be read: {why}', { why: s.failed }); return; }
      if (!s.credentials) { keyLine.className = 'ck-warn'; keyLine.textContent = T('pl.commands-kits.vote.err.old', 'This manager is too old for vote rewards. They need manager 7.0.3 or newer.'); return; }
      if (!s.keySet) { keyLine.className = 'ck-warn'; keyLine.textContent = T('pl.commands-kits.vote.keyMissing', 'No vote API key yet. Find it on scumsa.com, in your server\'s settings, tab Votes & API, and paste it here.'); return; }
      if (s.key === 'rejected') { keyLine.className = 'ck-warn'; keyLine.textContent = T('pl.commands-kits.vote.keyRejected', 'The key is saved, but scumsa.com refused it the last time it was used.'); return; }
      keyLine.textContent = s.key === 'ok' ? T('pl.commands-kits.vote.keyOk', 'The key is saved and scumsa.com accepted it.') : T('pl.commands-kits.vote.keySet', 'The key is saved. Test it to see the server it belongs to.');
    }

    // The link: what players are given, where it came from, what they type, and the owner's own address.
    var linkLine = h('p', { class: 'ck-warn', hidden: true });
    var typeLink = h('code', { class: 'ck-vtype-link' });
    var copy = h('button', { type: 'button', class: 'secondary ck-vtype-copy', onclick: function () {
      copyText(typeLink.textContent).then(function () {
        ctx.SSA.toast(T('pl.commands-kits.vote.copied', 'Copied.'), 'ok');
      }).catch(function () {
        ctx.SSA.toast(T('pl.commands-kits.vote.copyFailed', 'Could not copy. Select the address and copy it by hand.'), 'error');
      });
    } }, [ctx.icon('copy'), T('pl.commands-kits.vote.copy', 'Copy')]);
    // The sentence is split around {link} so each language keeps its own word order.
    var typeParts = T('pl.commands-kits.vote.typeLine', 'Players type: {link}').split('{link}');
    // Where the link came from rides in the same row, quietly: the link is said once.
    var typeSrc = h('span', { class: 'ck-vtype-src' });
    var typeLine = h('p', { class: 'ck-card-sub ck-vtype', hidden: true }, [typeParts[0] || '', typeLink, typeParts[1] || '', copy, typeSrc]);
    var countLine = h('p', { class: 'ck-card-sub' });
    function showLink(s) {
      if (!s || s.failed) { linkLine.hidden = true; typeLine.hidden = true; countLine.hidden = true; return; }
      // A line of its own only when there is no link at all.
      linkLine.hidden = !!s.link;
      linkLine.textContent = T('pl.commands-kits.vote.noLink', 'There is no vote link yet. Test the key, or type your own address.');
      typeLink.textContent = s.link || '';
      typeSrc.textContent = sourceLabel(T, s.linkSource);
      // A link remembered from a cleared key is not offered; the missing key is said above.
      typeLine.hidden = !s.link || (s.linkSource === 'key' && !s.keySet);
      var parts = [];
      if (s.month && s.month.votes != null) {
        parts.push(s.month.rank != null
          ? T('pl.commands-kits.vote.month', 'This month: {votes} votes, rank #{rank}.', { votes: s.month.votes, rank: s.month.rank })
          : T('pl.commands-kits.vote.monthNoRank', 'This month: {votes} votes.', { votes: s.month.votes }));
      }
      if (s.pending) parts.push(T('pl.commands-kits.vote.pending', '{n} rewards given are still to be reported to scumsa.com; it is retried every 5 minutes.', { n: s.pending }));
      countLine.textContent = parts.join(' ');
      countLine.hidden = !parts.length;
    }
    // The state as the typed own address makes it, so the link line and the preview follow the field.
    var last = null;
    function withOwn(s) {
      if (!s || s.failed) return s;
      var o = String(v.link || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
      var x = Object.assign({}, s);
      if (o) { x.link = o; x.linkSource = 'own'; } else if ('baseLink' in s) { x.link = s.baseLink; x.linkSource = s.baseSource; }
      return x;
    }
    function show(s) { last = s; showKey(s); var e = withOwn(s); showLink(e); redrawPanel(e); }
    function refresh(s) { ctx.cache.vote = Promise.resolve(s); show(s); }

    var own = ctx.txt(v.link || '', T('pl.commands-kits.vote.own.ph', 'Leave blank to use the address from scumsa.com'), function (x) {
      v.link = x.trim();
      if (last) { var e = withOwn(last); showLink(e); redrawPanel(e); }
    });

    // The kits: what a vote gives, and the shipped templates for a list that predates them.
    var tpl = ctx.META.voteTemplates || {};
    var hasCmd = (state.commands || []).some(function (c) { return String(c.name || '').trim().toLowerCase() === 'vote'; });
    var add = [];
    if (!hasCmd && tpl.command) add.push(h('button', { type: 'button', class: 'secondary', onclick: function () {
      state.commands.push(JSON.parse(JSON.stringify(tpl.command)));
      ctx.markDirty(); ctx.render();
    } }, T('pl.commands-kits.vote.addCmd', 'Add the /vote command')));
    if (!kits.length && tpl.pack) add.push(h('button', { type: 'button', class: 'secondary', onclick: function () {
      var k = JSON.parse(JSON.stringify(tpl.pack));
      var taken = function (id) { return state.packs.some(function (p) { return p.id === id; }); };
      for (var n = 2; taken(k.id); n++) k.id = 'vote' + n;
      state.packs.push(k);
      ctx.markDirty(); ctx.render();
    } }, T('pl.commands-kits.vote.addKit', 'Add a vote reward kit')));
    var prefix = state.commandPrefix || '/';
    var kitLine = h('p', { class: kits.length ? 'ck-card-sub' : 'ck-warn' }, kits.length
      ? T('pl.commands-kits.vote.kits', 'Vote reward kits: {list}.', { list: kits.map(function (k) {
        return (k.name || k.id) + ' (' + prefix + String(k.command || '').replace(/^\/+/, '') + (k.enabled === false ? ', ' + T('pl.commands-kits.vote.off', 'off') : '') + ')';
      }).join(', ') })
      : T('pl.commands-kits.vote.noKits', 'No kit needs a vote yet. Turn "{switch}" on a command kit in the {where} tab.', { switch: T('pl.commands-kits.kit.vote', 'Needs a vote on scumsa.com'), where: ctx.navLabels().packs }));

    var el = h('div', { class: 'card ck-card ck-open-card ck-vcard' }, [
      h('h3', { class: 'ck-card-t set-card-h' }, T('pl.commands-kits.vote.section', 'Vote rewards')),
      h('p', { class: 'ck-card-sub' }, T('pl.commands-kits.vote.sectionSub', 'Players vote for your server on scumsa.com, then take a kit once per vote with a command in game or a button in Discord.')),
      keyRow,
      testOut,
      keyLine,
      h('div', { class: 'ck-grid' }, [
        ctx.field(T('pl.commands-kits.vote.own', 'Your own vote address'), own, T('pl.commands-kits.vote.own.hint', 'Optional. Players get this address instead of the scumsa.com one.')),
      ]),
      linkLine,
      typeLine,
      countLine,
      kitLine,
      add.length ? h('div', { class: 'ck-actions' }, add) : null,
    ]);
    return { el: el, show: show };
  }

  /** The Discord vote panel's card: channel, words, look, preview and the post button. */
  function panelCard(ctx) {
    var h = ctx.h, T = ctx.T, state = ctx.state;
    state.vote.panel = (state.vote.panel && typeof state.vote.panel === 'object') ? state.vote.panel : {};
    var p = state.vote.panel;
    var info = null, vs = null;
    var prev = P().previewBox(ctx);
    var posted = h('p', { class: 'ck-hint' });
    function redraw() {
      var D = (info && info.vote) || {};
      var kits = voteKits(state).filter(function (k) { return k.enabled !== false; });
      var link = (vs && vs.link) || '';
      var vars = {
        server: (info && info.server) || '?', prefix: state.commandPrefix || '/', votelink: link || '?',
        rewardcmd: kits.length ? String(kits[0].command || '').replace(/^\/+/, '') : '?',
        rewards: kits.map(function (k) { return k.name || k.id; }).join(', ') || '?',
      };
      var own = String(p.description || '').trim();
      var text = own || ((D.description || '') + (kits.length && D.reward ? '\n\n' + D.reward : ''));
      var fields = [];
      if (p.showCount !== false && vs && vs.month && vs.month.votes != null && D.countName) {
        fields.push({ name: D.countName, value: P().fill(vs.month.rank != null ? D.countValue : D.countNoRank, { votes: vs.month.votes, rank: vs.month.rank }) });
      }
      var buttons = [{ link: true, label: String(p.voteLabel || '').trim() || D.voteLabel || '🗳️ Vote' }];
      if (p.claimButton !== false && kits.length) buttons.push({ label: String(p.claimLabel || '').trim() || D.claimLabel || '🎁 Claim reward' });
      prev.show({
        color: P().hexOf(p.color, '2ecc71'), title: P().fill(String(p.title || '').trim() || D.title || '', vars),
        description: P().fill(text, vars), fields: fields,
        image: String(p.image || '').trim(), thumbnail: String(p.thumbnail || '').trim(),
        footer: info && info.branding ? info.branding : null, buttons: buttons,
      });
    }
    var refusal = function (r) {
      var c = r && r.code;
      if (c === 'off') return T('pl.commands-kits.err.off', 'the plugin is switched off: turn it on at the top of the page first');
      if (c === 'noLink') return T('pl.commands-kits.vote.err.noLink', 'there is no vote link yet: test the key or type your own address');
      if (c === 'badLink') return T('pl.commands-kits.vote.err.badLink', 'the vote link is not a web address');
      if (c === 'noChannel') return T('pl.commands-kits.vote.err.noChannel', 'no channel is set for the vote panel');
      if (c === 'postFailed') return T('pl.commands-kits.dc.err.postFailed', 'the bot could not post there (missing channel or permission)');
      return (r && r.error) || T('pl.commands-kits.dc.unknown', 'unknown');
    };
    var status = h('span', { class: 'muted', style: 'font-size:.82rem' });
    var post = h('button', { class: 'primary', onclick: function () {
      status.textContent = T('pl.commands-kits.dc.posting', 'Posting…');
      ctx.api('/vote/post-panel', { method: 'POST', body: { channelId: p.channelId } }).then(function (r) {
        status.textContent = (r && r.ok) ? (r.edited ? T('pl.commands-kits.look.updated', 'Updated ✓') : T('pl.commands-kits.dc.posted', 'Posted ✓'))
          : T('pl.commands-kits.dc.notPosted', 'Not posted — {why}', { why: refusal(r) });
        if (r && r.ok) P().panelsInfo(ctx, true).then(function (x) { if (x) P().postedLine(ctx, x.vote.posted, posted); });
      }).catch(function (err) { status.textContent = T('pl.commands-kits.dc.notPosted', 'Not posted — {why}', { why: ctx.why(err) }); });
    } }, [ctx.icon('discord'), T('pl.commands-kits.look.post', 'Post or update')]);
    var tok = T('pl.commands-kits.vote.panel.tokens', 'You can use {server}, {votelink}, {rewards}, {rewardcmd} and {prefix}.');
    var pick = P().channelPick(ctx, p);
    pick.addEventListener('change', P().postGate(ctx, post, p));
    var edit = h('div', { class: 'ck-dpanel-edit' }, [
      h('div', { class: 'ck-grid' }, [
        ctx.inlineField(T('pl.commands-kits.dc.channel', 'Channel'), pick, T('pl.commands-kits.vote.panel.channel.hint', 'Where the vote panel is posted.')),
        h('div', { class: 'ck-inl' }, [h('span', {}, T('pl.commands-kits.vote.panel.claimButton', 'Claim reward button')), ctx.toggle(p.claimButton !== false, function (x) { p.claimButton = x; redraw(); })]),
        h('div', { class: 'ck-inl' }, [h('span', {}, T('pl.commands-kits.vote.panel.showCount', 'Show this month\'s votes')), ctx.toggle(p.showCount !== false, function (x) { p.showCount = x; redraw(); })]),
      ]),
      P().words(ctx, T('pl.commands-kits.dc.title', 'Title'), p, 'title', '🗳️ Vote for {server}', 256, redraw),
      P().words(ctx, T('pl.commands-kits.dc.description', 'Description'), p, 'description', T('pl.commands-kits.vote.panel.description.ph', 'Leave blank for the built-in text, which names the reward.'), 4096, redraw),
      h('p', { class: 'ck-hint' }, tok),
      h('div', { class: 'ck-grid' }, [
        P().words(ctx, T('pl.commands-kits.vote.panel.voteLabel', 'Vote button label'), p, 'voteLabel', '🗳️ Vote', 80, redraw),
        P().words(ctx, T('pl.commands-kits.vote.panel.claimLabel', 'Claim button label'), p, 'claimLabel', '🎁 Claim reward', 80, redraw),
      ]),
      P().lookFields(ctx, p, '2ecc71', redraw),
      h('div', { class: 'ck-actions' }, [post, status]),
      posted,
    ]);
    redraw();
    P().panelsInfo(ctx).then(function (x) { info = x; redraw(); P().postedLine(ctx, x && x.vote.posted, posted); });
    var el = h('div', { class: 'card ck-card ck-open-card' }, [
      h('h3', { class: 'ck-card-t set-card-h' }, T('pl.commands-kits.vote.panel.section', 'Discord vote panel')),
      h('p', { class: 'ck-card-sub' }, T('pl.commands-kits.vote.panel.sectionSub', 'A message with a Vote button that opens your server\'s page on scumsa.com, and a Claim reward button while a vote kit is on.')),
      h('div', { class: 'ck-dpanel' }, [edit, prev.el]),
    ]);
    return { el: el, show: function (s) { vs = s; redraw(); } };
  }

  /** Both vote cards, filled once the state answers. */
  function card(ctx) {
    ctx.state.vote = (ctx.state.vote && typeof ctx.state.vote === 'object') ? ctx.state.vote : {};
    var panel = panelCard(ctx);
    var setup = setupCard(ctx, panel.show);
    if (!ctx.cache.vote) ctx.cache.vote = ctx.api('/vote/state').catch(function (err) { return { failed: ctx.why(err) }; });
    setup.show(null);
    ctx.cache.vote.then(function (s) { setup.show(s); });
    var wrap = ctx.h('div', { class: 'ck-late' }, [setup.el, panel.el]);
    return wrap;
  }

  window.CKVote = { card: card, voteKits: voteKits };
})();
