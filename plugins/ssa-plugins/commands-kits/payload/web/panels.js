/* Chat Commands & Kits: the two Discord panels on the Settings screen, the claim panel and the vote
 * panel, each with its look (colour, picture, thumbnail, words) and a preview drawn the way Discord
 * draws the message. Loaded by plugin.js, which hands every card its helpers in `ctx`. */
(function () {
  'use strict';

  // What the tab's previews need from the server: the bot's footer, the server's name, the built-in
  // words in the server's language, and where each panel was posted last. Asked once per screen.
  function panelsInfo(ctx, fresh) {
    if (!fresh && ctx.cache.panels) return ctx.cache.panels;
    ctx.cache.panels = ctx.api('/panels').catch(function () { return null; });
    return ctx.cache.panels;
  }

  var HEX = /^#?([0-9a-f]{6})$/i;
  function hexOf(v, dflt) { var m = HEX.exec(String(v || '').trim()); return '#' + (m ? m[1] : dflt).toLowerCase(); }
  function fill(s, vars) { return String(s || '').replace(/\{(\w+)\}/g, function (all, k) { return vars[k] != null ? String(vars[k]) : all; }); }

  /** A Discord message drawn in the page: an embed and one row of buttons. */
  function drawMessage(ctx, m) {
    var h = ctx.h;
    var main = h('div', { class: 'ck-dc-main' }, [
      m.title ? h('div', { class: 'ck-dc-title' }, m.title) : null,
      m.description ? h('div', { class: 'ck-dc-desc' }, m.description) : null,
      (m.fields || []).length ? h('div', { class: 'ck-dc-fields' }, m.fields.map(function (f) {
        return h('div', { class: 'ck-dc-field' }, [h('div', { class: 'ck-dc-fn' }, f.name), h('div', { class: 'ck-dc-fv' }, f.value)]);
      })) : null,
      m.image ? h('img', { class: 'ck-dc-img', src: m.image, alt: '' }) : null,
    ]);
    var embed = h('div', { class: 'ck-dc-embed', style: { borderLeftColor: m.color } }, [
      h('div', { class: 'ck-dc-body' }, [main, m.thumbnail ? h('img', { class: 'ck-dc-thumb', src: m.thumbnail, alt: '' }) : null]),
      m.footer ? h('div', { class: 'ck-dc-foot' }, [m.footer.icon ? h('img', { src: m.footer.icon, alt: '' }) : null, h('span', {}, m.footer.text)]) : null,
    ]);
    var row = h('div', { class: 'ck-dc-row' }, (m.buttons || []).map(function (b) {
      return h('span', { class: 'ck-dc-btn ' + (b.link ? 'link' : 'ok') }, b.link ? [b.label, h('span', { class: 'ck-dc-ext', 'aria-hidden': 'true' }, '↗')] : b.label);
    }));
    // A picture that does not load is left out, as Discord leaves it out.
    [].forEach.call(embed.querySelectorAll('img'), function (i) { i.addEventListener('error', function () { i.remove(); }); });
    return h('div', { class: 'ck-dc' }, [h('div', { class: 'ck-dc-msg' }, [embed, row])]);
  }

  /** A box the preview is redrawn into, with its heading. */
  function previewBox(ctx) {
    var T = ctx.T;
    var slot = ctx.h('div', { class: 'ck-dc-slot' });
    var el = ctx.h('div', { class: 'ck-dpanel-prev' }, [
      ctx.h('div', { class: 'ck-sub-h' }, T('pl.commands-kits.look.preview', 'Preview')),
      slot,
      ctx.h('p', { class: 'ck-hint' }, T('pl.commands-kits.look.footer', 'The footer is the bot\'s own branding, set in the manager\'s Discord settings.')),
    ]);
    return { el: el, show: function (m) { slot.innerHTML = ''; slot.appendChild(drawMessage(ctx, m)); } };
  }

  /** Colour, picture and thumbnail of a panel, written into `obj`; `redraw` after every change. */
  function lookFields(ctx, obj, dfltHex, redraw) {
    var h = ctx.h, T = ctx.T;
    var color = h('input', { type: 'color', class: 'ck-color', 'aria-label': T('pl.commands-kits.look.color', 'Colour') });
    var reset = h('button', { type: 'button', class: 'secondary ck-color-reset', onclick: function () { obj.color = ''; sync(); ctx.markDirty(); redraw(); } }, T('pl.commands-kits.look.colorDefault', 'Default'));
    function sync() { color.value = hexOf(obj.color, dfltHex); reset.hidden = !HEX.test(String(obj.color || '').trim()); }
    color.addEventListener('input', function () { obj.color = color.value; sync(); ctx.markDirty(); redraw(); });
    sync();
    function picture(key, label) {
      var on = function (v) { obj[key] = v; ctx.markDirty(); redraw(); };
      if (ctx.SSA && typeof ctx.SSA.imageField === 'function') {
        return ctx.field(label, ctx.SSA.imageField({ value: obj[key] || '', label: label, onChange: on }).el);
      }
      var i = h('input', { type: 'text', class: 'ck-in', placeholder: 'https://…', oninput: function () { on(i.value.trim()); } });
      i.value = obj[key] || '';
      return ctx.field(label, i);
    }
    return h('div', { class: 'ck-grid' }, [
      ctx.field(T('pl.commands-kits.look.color', 'Colour'), h('div', { class: 'ck-color-row' }, [color, reset])),
      picture('image', T('pl.commands-kits.look.image', 'Image')),
      picture('thumbnail', T('pl.commands-kits.look.thumbnail', 'Thumbnail')),
    ]);
  }

  /** A text box that redraws the preview as it is typed into. */
  function words(ctx, label, obj, key, ph, max, redraw) {
    return ctx.field(label, ctx.growArea(obj[key] || '', ph, function (v) { obj[key] = v; redraw(); }, max));
  }

  /** A button whose precondition is known before the press: disabled, the reason beside it (the panel's gate where it has one). */
  function gate(ctx, ctrl, why) {
    if (!ctrl) return;
    if (ctx.SSA && ctx.SSA.ui && typeof ctx.SSA.ui.gate === 'function') { ctx.SSA.ui.gate(ctrl, why || ''); return; }
    ctrl.disabled = !!why; ctrl.title = why || '';
    var w = ctrl.nextElementSibling && ctrl.nextElementSibling.classList.contains('ck-gate-why') ? ctrl.nextElementSibling : null;
    if (!why) { if (w) w.remove(); return; }
    if (!w) { w = document.createElement('span'); w.className = 'ck-gate-why'; ctrl.insertAdjacentElement('afterend', w); }
    w.textContent = why;
  }

  /** Keeps a Post button gated: the plugin's switch, then the bot, then the channel; re-read on a pick and every few seconds. */
  function postGate(ctx, btn, obj) {
    var T = ctx.T, list = null, last = null;
    function why() {
      if (ctx.isOff && ctx.isOff()) return T('pl.commands-kits.gate.off', 'Commands & Kits is switched off at the top of the page.');
      if (list && !list.length) return T('pl.commands-kits.gate.noBot', 'The Discord bot is not connected, so there is no channel to post in.');
      if (!obj.channelId) return T('pl.commands-kits.gate.noChannel', 'Pick a channel first.');
      return '';
    }
    function refresh() { var w = why(); if (w !== last) { last = w; gate(ctx, btn, w); } }
    if (!ctx.cache.channels) ctx.cache.channels = ctx.api('/discord-channels');
    ctx.cache.channels.then(function (l) { list = l || []; refresh(); }).catch(function () { refresh(); });
    refresh();
    var seen = false;
    var timer = setInterval(function () {
      if (btn.isConnected) seen = true; else if (seen) { clearInterval(timer); return; }
      refresh();
    }, 3000);
    return refresh;
  }

  /** The channel list of the bot's server; `obj.channelId` follows the pick. */
  function channelPick(ctx, obj) {
    var h = ctx.h, T = ctx.T;
    var s = h('select', { class: 'ck-in' }, [h('option', { value: obj.channelId || '' }, obj.channelId ? T('pl.commands-kits.dc.current', '(current)') : T('pl.commands-kits.dc.pick', '— pick a channel —'))]);
    if (!ctx.cache.channels) ctx.cache.channels = ctx.api('/discord-channels');
    ctx.cache.channels.then(function (list) {
      s.innerHTML = '';
      s.appendChild(h('option', { value: '' }, (list && list.length) ? T('pl.commands-kits.dc.pick', '— pick a channel —') : T('pl.commands-kits.dc.noChannels', 'No channels (bot offline?)')));
      (list || []).forEach(function (ch) { s.appendChild(h('option', { value: ch.id }, '#' + ch.name)); });
      s.value = obj.channelId || '';
    }).catch(function (err) {
      // The request failed, which is not the same as a bot with no channels.
      s.innerHTML = '';
      s.appendChild(h('option', { value: '' }, T('pl.commands-kits.dc.loadFailed', 'Could not load channels — {why}', { why: ctx.why(err) })));
      s.value = '';
    });
    s.addEventListener('change', function () { obj.channelId = s.value; ctx.markDirty(); });
    return s;
  }

  /** "Posted in #x on <date>", or that the last one could not be updated any more. */
  function postedLine(ctx, at, el) {
    var T = ctx.T;
    if (!at) { el.textContent = T('pl.commands-kits.look.notPosted', 'Not posted yet.'); el.className = 'ck-hint'; return; }
    var when = at.at ? new Date(at.at).toLocaleString(ctx.SSA.lang()) : '';
    el.className = at.stale ? 'ck-warn' : 'ck-hint';
    el.textContent = at.stale
      ? T('pl.commands-kits.look.stale', 'The panel posted on {when} could not be updated (deleted, or the bot lost access). Post it again.', { when: when })
      : T('pl.commands-kits.look.posted', 'Posted on {when}. Posting again updates that message.', { when: when });
  }

  /** The Discord claim panel's card: where it goes, its words and look, and the post button. */
  function claimCard(ctx) {
    var h = ctx.h, T = ctx.T, state = ctx.state;
    state.discord = state.discord || {};
    var d = state.discord;
    var info = null;
    var prev = previewBox(ctx);
    var posted = h('p', { class: 'ck-hint' });
    function redraw() {
      var dflt = (info && info.claim) || {};
      var title = String(d.title || '').trim() || dflt.title || ctx.META.claimDefault || '🎁 Claim a kit';
      prev.show({
        color: hexOf(d.color, 'ff6a1a'), title: title,
        description: String(d.description || '').trim() || dflt.description || '',
        image: String(d.image || '').trim(), thumbnail: String(d.thumbnail || '').trim(),
        footer: info && info.branding ? info.branding : null,
        buttons: [{ label: String(d.buttonLabel || '').trim() || dflt.button || title }],
      });
    }
    // The route answers a code; the sentence is this panel's, in the reader's language.
    var refusal = function (r) {
      var c = r && r.code;
      if (c === 'off') return T('pl.commands-kits.err.off', 'the plugin is switched off: turn it on at the top of the page first');
      if (c === 'noChannel') return T('pl.commands-kits.dc.err.noChannel', 'no channel is set for the Discord panel');
      if (c === 'noKits') return T('pl.commands-kits.dc.err.noKits', 'no kit has "{switch}" on yet', { switch: T('pl.commands-kits.kit.discord', 'Claim from Discord') });
      if (c === 'postFailed') return T('pl.commands-kits.dc.err.postFailed', 'the bot could not post there (missing channel or permission)');
      return (r && r.reason) || (r && r.error) || T('pl.commands-kits.dc.unknown', 'unknown');
    };
    var status = h('span', { class: 'muted', style: 'font-size:.82rem' });
    var claimable = state.packs.filter(function (p) { return p.discord && p.enabled !== false; });
    var post = h('button', { class: 'primary', onclick: function () {
      status.textContent = T('pl.commands-kits.dc.posting', 'Posting…');
      ctx.api('/post-panel', { method: 'POST', body: { channelId: d.channelId } }).then(function (r) {
        // A 200 without `ok` is a refusal too, and it says why rather than "Posted".
        status.textContent = (r && r.ok) ? (r.edited ? T('pl.commands-kits.look.updated', 'Updated ✓') : T('pl.commands-kits.dc.posted', 'Posted ✓'))
          : T('pl.commands-kits.dc.notPosted', 'Not posted — {why}', { why: refusal(r) });
        if (r && r.ok) panelsInfo(ctx, true).then(function (p) { if (p) postedLine(ctx, p.claim.posted, posted); });
      }).catch(function (err) { status.textContent = T('pl.commands-kits.dc.notPosted', 'Not posted — {why}', { why: ctx.why(err) }); });
    } }, [ctx.icon('discord'), T('pl.commands-kits.look.post', 'Post or update')]);
    var pick = channelPick(ctx, d);
    pick.addEventListener('change', postGate(ctx, post, d));
    var edit = h('div', { class: 'ck-dpanel-edit' }, [
      h('div', { class: 'ck-grid' }, [
        ctx.inlineField(T('pl.commands-kits.dc.channel', 'Channel'), pick, T('pl.commands-kits.dc.channel.hint', 'Where the panel message is posted.')),
      ]),
      // One message in a channel everybody reads, so one text in the bot's language.
      words(ctx, T('pl.commands-kits.dc.button', 'Button label'), d, 'buttonLabel', ctx.META.claimDefault || '🎁 Claim a kit', 80, redraw),
      words(ctx, T('pl.commands-kits.dc.title', 'Title'), d, 'title', ctx.META.claimDefault || '🎁 Claim a kit', 256, redraw),
      words(ctx, T('pl.commands-kits.dc.description', 'Description'), d, 'description', T('pl.commands-kits.dc.description.ph', 'Text inside the panel embed (optional).'), 4096, redraw),
      lookFields(ctx, d, 'ff6a1a', redraw),
      // Which kits it offers: the switch lives on each kit, so the card says what it found.
      h('p', { class: claimable.length ? 'ck-card-sub' : 'ck-warn' }, claimable.length
        ? (claimable.length === 1
          ? T('pl.commands-kits.dc.offers.one', 'Offers {n} kit: {list}. Turn "{switch}" on a kit to add it.', ctx.offersVars(claimable))
          : T('pl.commands-kits.dc.offers', 'Offers {n} kits: {list}. Turn "{switch}" on a kit to add it.', ctx.offersVars(claimable)))
        : T('pl.commands-kits.dc.offersNone', '⚠ No kit has "{switch}" on. Turn it on for one in the {where} tab.',
          { switch: T('pl.commands-kits.kit.discord', 'Claim from Discord'), where: ctx.navLabels().packs })),
      h('div', { class: 'ck-actions' }, [post, status]),
      posted,
    ]);
    redraw();
    panelsInfo(ctx).then(function (p) { info = p; redraw(); postedLine(ctx, p && p.claim.posted, posted); });
    return h('div', { class: 'card ck-card ck-open-card' }, [
      h('h3', { class: 'ck-card-t set-card-h' }, T('pl.commands-kits.dc.section', 'Discord claim panel')),
      h('p', { class: 'ck-card-sub' }, T('pl.commands-kits.dc.sectionSub', 'Post a button so players claim kits from Discord; the in-game rules still apply.')),
      h('div', { class: 'ck-dpanel' }, [edit, prev.el]),
    ]);
  }

  window.CKPanels = {
    channelPick: channelPick, claimCard: claimCard, fill: fill, gate: gate, hexOf: hexOf, lookFields: lookFields, postGate: postGate,
    panelsInfo: panelsInfo, postedLine: postedLine, previewBox: previewBox, words: words,
  };
})();
