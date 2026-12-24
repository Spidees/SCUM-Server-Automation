/* Loot Zones — admin tab, the four messages and the schedule.
 * plugin.js loads this file beside itself and links it once: the names below are its own functions
 * and those of the other files, the same objects; `env.<name>` is a variable plugin.js owns. */
(function () {
  'use strict';
  var env;
  var T = SSA.t;
  var api, area, check, dirtyOnly, failed, h, icon, markDirty, nDays, nHours, nMinutes, note, numIn, render, row,
    shut, toggle, txt, why;

  // ── the four messages ──────────────────────────────────────────────────────────────────────────
  //
  // They differ in two ways only — which tokens they carry, and whether they go to one player or to
  // everybody — so this is one renderer with those two facts passed in, rather than four blocks that
  // drift apart the first time somebody edits one of them.
  var MESSAGES = [
    { key: 'activate', broadcast: true, tokens: ['zone', 'set'] },
    { key: 'deactivate', broadcast: true, tokens: ['zone', 'set'] },
    { key: 'join', broadcast: false, tokens: ['player', 'zones', 'zone', 'count'] },
    { key: 'reminder', broadcast: true, tokens: ['zones', 'zone', 'count'] },
  ];
  /**
   * ⚠ The title and the hint are FUNCTIONS with a literal key in each branch, not fields on the
   * table above. A key built as `'pl.loot-zones.msg.' + def.key` is invisible to anything reading
   * this file, so every translation of it would be reported as a word nobody asks for — and a
   * missing one would never be reported at all.
   */
  function messageTitle(k) {
    if (k === 'activate') return T('pl.loot-zones.msg.activate', 'When a zone opens');
    if (k === 'deactivate') return T('pl.loot-zones.msg.deactivate', 'When a zone closes');
    if (k === 'join') return T('pl.loot-zones.msg.join', 'To a player logging in');
    return T('pl.loot-zones.msg.reminder', 'While a zone is running');
  }
  function messageHint(k) {
    if (k === 'activate') return T('pl.loot-zones.msg.activate.hint', 'Sent once, the moment the loot changes.');
    if (k === 'deactivate') return T('pl.loot-zones.msg.deactivate.hint', 'Sent as the loot goes back to normal.');
    if (k === 'join') return T('pl.loot-zones.msg.join.hint', 'Reaches that player alone, and only while something is really live.');
    return T('pl.loot-zones.msg.reminder.hint', 'For anyone who was not on when it opened.');
  }
  // A try in game needs the game: the panel disables the button with its reason while it is not there.
  function gameGated(btn) { if (SSA.needsGame) SSA.needsGame(btn); return btn; }

  /** What each token stands in for, in the reader's words rather than as a bare brace. */
  function tokenMeans(tok) {
    if (tok === 'zone') return T('pl.loot-zones.token.zone', 'the zone\'s name');
    if (tok === 'zones') return T('pl.loot-zones.token.zones', 'every zone that is live, listed');
    if (tok === 'set') return T('pl.loot-zones.token.set', 'the loot set behind it');
    if (tok === 'player') return T('pl.loot-zones.token.player', 'the player being written to');
    if (tok === 'count') return T('pl.loot-zones.token.count', 'how many zones are live');
    return null;
  }
  function shippedFor(key) {
    if (!env.shippedByLang) return undefined;
    var out = {};
    Object.keys(env.shippedByLang).forEach(function (l) {
      var t = env.shippedByLang[l] && env.shippedByLang[l][key];
      if (typeof t === 'string' && t) out[l] = t;
    });
    return Object.keys(out).length ? out : undefined;
  }
  // What a blank editor means for the stored text. The SDK reports both "this box reads its built-in
  // line" and "the owner emptied this box" as a blank; only the second switches the message off. The
  // active tab and its box tell the two apart.
  function builtinOrBlank(edEl, value, en) {
    if (String(value || '').trim()) return value;
    var act = edEl && edEl.querySelector('.ssa-lt-tab.is-active');
    var ta = edEl && edEl.querySelector('textarea');
    return (act && act.querySelector('.ssa-lt-def') && ta && !ta.value.trim()) ? '' : en;
  }
  var SHIPPED_TEXT = {
    activate: '{zone} now has different loot. It stays that way for a while.',
    deactivate: '{zone} is back to its normal loot.',
    join: 'Right now the richer loot is in {zones}.',
    reminder: '{zones} still has the better loot.',
  };

  function messageBlock(def, c) {
    var m = (c.messages || {})[def.key] || {};
    /**
     * ⚠ **A MESSAGE THAT IS SWITCHED OFF OPENS FOLDED, AND A DECISION STILL BEATS THAT.** All four
     * drew themselves open — four text boxes, four token strips, four route rows and eight
     * explanations — so the card was a page of its own whether an owner used one message or all of
     * them. The head keeps the switch, the name and the on/off pill, which is everything needed to
     * decide whether to open it. `shut` is written only by the fold control.
     */
    var k = 'm-' + def.key;
    var folded = Object.prototype.hasOwnProperty.call(shut, k) ? !!shut[k] : !m.enabled;
    var head = h('div', { class: 'lz-zhead' }, [
      toggle(!!m.enabled, function (v) { m.enabled = v; markDirty(); }),
      h('button', {
        class: 'lz-link', type: 'button',
        onclick: function () { shut[k] = !folded; render(); },
      }, messageTitle(def.key)),
      h('span', { class: 'lz-badge' + (m.enabled ? ' on' : '') },
        m.enabled ? T('pl.loot-zones.badge.on', 'on') : T('pl.loot-zones.badge.off', 'off')),
    ]);
    if (folded) return h('div', { class: 'lz-zone' }, [head]);

    /**
     * ⚠ **THE TOKENS WERE ONLY EVER WRITTEN IN A PARAGRAPH THAT IS FOLDED AWAY.** `{zone}` and its
     * four siblings are the whole reason this text box is not a plain string, and the only mention of
     * them on the page was inside the `?` explanation, which is shut until somebody opens it. So a
     * message written by anybody who did not press `?` carries no token at all.
     *
     * Each chip puts its token in at the caret, and does it WITHOUT redrawing the page: a redraw
     * destroys the textarea the owner is typing in. `mousedown` is cancelled so the box never loses
     * focus in the first place, which also means its own `change` does not fire and fight this.
     */
    /**
     * One tab per language where the manager has the editor (`SSA.locText`): the Default tab is
     * `text`, every other one an entry of `textI18n`, and each player reads their own. The editor
     * brings its own token chips; the older manager keeps the box and the chips below.
     */
    if (typeof SSA.locText === 'function') {
      if (!m.textI18n || typeof m.textI18n !== 'object') m.textI18n = {};
      var en = SHIPPED_TEXT[def.key];
      var shipped = !!(en && en === m.text);
      // The built-in line in each language is shown in its own tab, so it needs no sentence of its
      // own; a message switched off by an empty Default is drawn empty, as before.
      var defs = en && String(m.text == null ? '' : m.text).trim() ? shippedFor(def.key) : undefined;
      var ed = SSA.locText({
        value: defs && shipped ? '' : (m.text == null ? '' : String(m.text)),
        i18n: m.textI18n,
        rows: 2,
        defaults: defs,
        tokens: def.tokens.map(function (tok) { return { token: '{' + tok + '}', label: tokenMeans(tok) || ('{' + tok + '}') }; }),
        help: shipped && !defs ? T('pl.loot-zones.msg.shipped', 'Shipped wording: every player reads it in their own language until you change it.') : '',
        onChange: function (value, i18n) {
          m.text = defs ? builtinOrBlank(ed && ed.el, value, en) : value;
          // A cleared language is written as empty so the save, which merges, replaces it.
          var next = {};
          Object.keys(m.textI18n || {}).forEach(function (l) { next[l] = ''; });
          Object.keys(i18n || {}).forEach(function (l) { next[l] = i18n[l]; });
          m.textI18n = next;
          dirtyOnly();
        },
      });
      // The chips name every token already, so no second list of them under the box.
      var multiBox = h('div', { class: 'lz-ctl' }, [ed.el]);
      return messageCard(head, m, def, multiBox,
        T('pl.loot-zones.msg.langs', 'A player reads the tab for their language (/lang in game), else Default. Empty Default switches the message off.'));
    }
    var box = area(m.text, function (v) { m.text = v; markDirty(); });
    var tokenChips = h('div', { class: 'lz-chips' }, [h('small', { 'data-fragment': '' }, T('pl.loot-zones.msg.putIn', 'Put in:'))].concat(
      def.tokens.map(function (tok) {
        // ⚠ The token itself is NOT translated: it is written into the message template and the
        // backend substitutes it by name, so a translated brace would reach players as itself.
        var word = '{' + tok + '}';
        var b = h('button', { class: 'lz-chk', type: 'button', title: tokenMeans(tok) || word },
          [h('span', {}, word)]);
        b.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
        b.addEventListener('click', function () {
          var here = document.activeElement === box;
          var s = here ? box.selectionStart : box.value.length;
          var e = here ? box.selectionEnd : s;
          box.value = box.value.slice(0, s) + word + box.value.slice(e);
          try { box.selectionStart = box.selectionEnd = s + word.length; } catch (ignored) { /* not selectable */ }
          box.focus();
          m.text = box.value;
          dirtyOnly();
        });
        return b;
      })));

    return messageCard(head, m, def, h('div', { class: 'lz-ctl' }, [box, tokenChips,
      h('small', {}, def.tokens.map(function (t) {
        return T('pl.loot-zones.token.pair', '{token} = {means}', { token: '{' + t + '}', means: tokenMeans(t) || t });
      }).join(' · '))]),
      T('pl.loot-zones.msg.text.hint', 'Leave it empty to switch this message off however the routes are set.'));
  }

  /** One message's card below its head: the text, then where it goes, then its test buttons. */
  function messageCard(head, m, def, textCtl, textHint) {
    return h('div', { class: 'lz-zone' }, [
      head,
      row(T('pl.loot-zones.msg.text', 'What it says'), textCtl, textHint),
      row(T('pl.loot-zones.msg.routes', 'Where it goes'), h('div', { class: 'lz-routes' }, [
        check(T('pl.loot-zones.route.chat', 'Chat'), !!m.chat, function (v) { m.chat = v; markDirty(); }),
        check(T('pl.loot-zones.route.hud', 'On screen'), !!m.hud, function (v) { m.hud = v; markDirty(); }),
        check(T('pl.loot-zones.route.alert', 'With a sound'), !!m.alert, function (v) { m.alert = v; markDirty(); }),
        check(T('pl.loot-zones.route.killFeed', 'Kill feed'), !!m.killFeed, function (v) { m.killFeed = v; markDirty(); }),
        // ⚠ Not offered for the join message: that one goes to ONE player and the history is public.
        def.broadcast ? check(T('pl.loot-zones.route.history', 'Chat history'), !!m.history, function (v) { m.history = v; markDirty(); }) : null,
      ]),
        // ⚠ ONE WHOLE SENTENCE PER CASE, not a shared middle clause bolted onto two different ends.
        // The two differ in what they claim about who receives the line, and a fragment stitched into
        // both is a fragment a translator has to make true of both at once.
        (def.broadcast
          ? T('pl.loot-zones.msg.routes.hint.all',
            'Screen lines scroll away; kill-feed lines stay. No colours. Chat history also logs it.')
          : T('pl.loot-zones.msg.routes.hint.one',
            'Reaches only that player. Sound comes with a kill-feed entry. No colours or history.'))),
      def.key === 'join' ? row(T('pl.loot-zones.msg.delay', 'Wait before sending'),
        numIn(m.delaySeconds, function (v) { m.delaySeconds = v; markDirty(); }, 0, 300, T('pl.loot-zones.unit.seconds', 'seconds')),
        T('pl.loot-zones.msg.delay.hint', 'A player who just joined is still loading and would miss the line.')) : null,
      def.key === 'reminder' ? row(T('pl.loot-zones.msg.every', 'How often'),
        numIn(m.everyMinutes, function (v) { m.everyMinutes = v; markDirty(); }, 1, 1440, T('pl.loot-zones.unit.minutes', 'minutes')),
        T('pl.loot-zones.msg.every.hint', 'Counted from the moment a zone went live, and never less than one.')) : null,
      h('div', { class: 'lz-actions' }, [
        gameGated(h('button', {
          class: 'secondary', type: 'button', onclick: function () {
            // The backend sends what is SAVED, so an edit not saved yet is not what goes out.
            var saved = env.unsaved ? T('pl.loot-zones.test.saved', ' This is the saved text: save to try your changes.') : '';
            api('/test-message', { method: 'POST', body: { which: def.key } })
              .then(function (r) {
                if (r && r.sent === false) {
                  SSA.toast(T('pl.loot-zones.test.nothingSent', 'Nothing was sent: {why}.{saved}', {
                    why: r.why || T('pl.loot-zones.test.noRoute', 'no route reached the game'), saved: saved,
                  }));
                  return;
                }
                var bad = (r && r.failed) || [];
                SSA.toast(bad.length
                  ? (bad.length === 1
                    ? T('pl.loot-zones.test.partly.one', 'Sent, but {n} route did not arrive: {list}.{saved}',
                      { n: bad.length, list: bad.join('; '), saved: saved })
                    : T('pl.loot-zones.test.partly', 'Sent, but {n} routes did not arrive: {list}.{saved}',
                      { n: bad.length, list: bad.join('; '), saved: saved }))
                  : T('pl.loot-zones.test.sent', 'Sent.{saved}', { saved: saved }));
              })
              .catch(failed(T('pl.loot-zones.fail.send', 'Not sent')));
          },
        }, [icon('play'), T('pl.loot-zones.test.button', 'Try it in game')])),
        h('small', {}, messageHint(def.key)),
      ]),
    ]);
  }

  /**
   * ⚠ **1 IS MONDAY AND 7 IS SUNDAY.**
   *
   * These are the numbers `timeWindows.js` reads, and this screen wrote 0..6 for as long as it
   * existed — placeholder, filter and the list "Add a time" seeded, all three. A Sunday written as 0
   * is a window the evaluator REFUSES, and it treats a refused window as CLOSED: the zone never came
   * on and nothing said why. A weekend written "5,6" was Friday and Saturday.
   *
   * Buttons rather than a typed list, so the vocabulary is not something an owner can be wrong about.
   */
  var DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']];
  /**
   * The day's name on the button. The NUMBER above is the evaluator's and is never translated; only
   * the three letters a reader sees are, and each one is written literally at its own key so the
   * checker can see all seven.
   */
  function dayName(n) {
    if (n === 1) return T('pl.loot-zones.day.1', 'Mon');
    if (n === 2) return T('pl.loot-zones.day.2', 'Tue');
    if (n === 3) return T('pl.loot-zones.day.3', 'Wed');
    if (n === 4) return T('pl.loot-zones.day.4', 'Thu');
    if (n === 5) return T('pl.loot-zones.day.5', 'Fri');
    if (n === 6) return T('pl.loot-zones.day.6', 'Sat');
    return T('pl.loot-zones.day.7', 'Sun');
  }

  /** Every day, in the evaluator's numbers. Used by "Add a time" and by "All week". */
  function allDays() { return DAYS.map(function (d) { return d[0]; }); }

  function dayPicker(win) {
    var listed = Array.isArray(win.days) ? win.days.map(Number).filter(function (n) { return n >= 1 && n <= 7; }) : [];
    // ⚠ AN EMPTY LIST MEANS EVERY DAY. That is the evaluator's rule — `days.length === 0` is
    // unrestricted — so seven grey buttons were a zone open all week, with nothing to say so. Drawing
    // empty as all-on makes the picker say what the setting means; turning one off then writes the
    // other six, and turning the last one off comes back round to every day, which is the only other
    // thing "no days" can honestly be.
    var on = listed.length ? listed : DAYS.map(function (d) { return d[0]; });
    return h('div', { class: 'lz-days' }, DAYS.map(function (d) {
      var picked = on.indexOf(d[0]) >= 0;
      return h('button', {
        class: 'lz-day' + (picked ? ' on' : ''), type: 'button',
        title: picked ? T('pl.loot-zones.day.off', 'Not on {day}', { day: dayName(d[0]) })
          : T('pl.loot-zones.day.on', 'Also on {day}', { day: dayName(d[0]) }),
        onclick: function () {
          var next = picked ? on.filter(function (x) { return x !== d[0]; }) : on.concat([d[0]]);
          next.sort(function (a, b) { return a - b; });
          // All seven, and none at all, are the same thing to the evaluator. Storing the empty form
          // keeps the config honest about "not restricted" rather than listing every day.
          win.days = (next.length === 0 || next.length === 7) ? [] : next;
          markDirty();
        },
      }, dayName(d[0]));
    }));
  }

  /**
   * A zone's schedule, plus what the evaluator makes of it right now.
   *
   * The verdict is READ from the backend rather than worked out here: `host.time` is the manager's
   * one evaluator, it already knows what "Friday 22:00 to 02:00" means at one in the morning, and a
   * second reading of that on this screen would be a second set of edge cases to get wrong.
   */
  function scheduleBlock(z, st) {
    var w = Array.isArray(z.windows) ? z.windows : (z.windows = []);
    var v = (st.schedule || {})[String(z.id)] || null;

    /**
     * ⚠ **"CLOSED" AND "REFUSED" ARE DIFFERENT CLAIMS AND GET DIFFERENT KEYS.** A window that is
     * shut right now is a zone working exactly as it was set up; a window the evaluator could not
     * read at all is a zone that will never come on. Reusing one sentence for both would tell an
     * owner their schedule is running when it has been thrown away, or the reverse.
     */
    var verdict = null;
    if (v && (v.errors || []).length) {
      verdict = note('bad', T('pl.loot-zones.sched.refused', 'This zone stays OFF: {why}', { why: v.errors.join(' ') }));
    } else if (v && v.unscheduled) {
      verdict = note('', T('pl.loot-zones.sched.none',
        'No times set, so this zone is on whenever rotation runs.'));
    } else if (v) {
      var detail = v.text ? T('pl.loot-zones.sched.detail', ' — {text}', { text: v.text }) : '';
      var idle = (env.state && env.state.cfg && env.state.cfg.enabled === false) || st.serverRunning === false;
      verdict = note(v.open ? (idle ? '' : 'good') : 'wait', v.open
        ? (v.closesInMinutes != null
          ? T('pl.loot-zones.sched.open.closes', 'Open now{detail}. It closes in {t}.',
            { detail: detail, t: humanMins(v.closesInMinutes) })
          : T('pl.loot-zones.sched.open', 'Open now{detail}', { detail: detail }))
        : (v.opensInMinutes != null
          ? T('pl.loot-zones.sched.closed.opens', 'Closed now{detail}. It opens in {t}.',
            { detail: detail, t: humanMins(v.opensInMinutes) })
          : T('pl.loot-zones.sched.closed', 'Closed now{detail}', { detail: detail })));
    }

    return h('div', { class: 'lz-when' }, [
      h('h4', { class: 'lz-group' }, T('pl.loot-zones.sched.title', 'When it is on')),
      verdict,
      why('sched:' + z.id, [T('pl.loot-zones.sched.clock',
        'Server clock, not the game\'s. A time past midnight belongs to its start day.')]),
    ].concat(w.map(function (win, wi) {
      return h('div', { class: 'lz-win' }, [
        dayPicker(win),
        txt(win.from, '20:00', function (val) { win.from = val; markDirty(); }),
        h('span', { class: 'lz-win-sep' }, T('pl.loot-zones.sched.to', 'to')),
        txt(win.to, '23:00', function (val) { win.to = val; markDirty(); }),
        h('button', {
          class: 'lz-del', type: 'button', title: T('pl.loot-zones.sched.remove', 'Remove this time'),
          onclick: function () { w.splice(wi, 1); markDirty(); },
        }, [icon('close')]),
      ]);
    })).concat([
      h('div', { class: 'lz-actions' }, [
        h('button', {
          class: 'secondary', type: 'button', onclick: function () {
            w.push({ days: allDays(), from: '20:00', to: '23:00' });
            markDirty();
          },
        }, [icon('clock'), T('pl.loot-zones.sched.add', 'Add a time')]),
        // All day is what an owner asks for by name, and 00:00 to 00:00 is exactly the shape the
        // evaluator refuses as ambiguous — so the button writes the one that works.
        h('button', {
          class: 'secondary', type: 'button', onclick: function () {
            w.push({ days: allDays(), from: '00:00', to: '23:59' });
            markDirty();
          },
        }, [icon('clock'), T('pl.loot-zones.sched.addDay', 'Add a whole day')]),
      ]),
    ]));
  }

  /** A unix time as something a person reads: "at 04:00, in about 3 hours". */
  function whenPhrase(unix) {
    var d = new Date(Number(unix) * 1000);
    if (!(d.getTime() > 0)) return T('pl.loot-zones.when.scheduled', 'scheduled');
    var mins = Math.round((d.getTime() - Date.now()) / 60000);
    var at = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    return mins > 0 ? T('pl.loot-zones.when.atIn', 'at {at}, in about {t}', { at: at, t: humanMins(mins) })
      : T('pl.loot-zones.when.at', 'at {at}', { at: at });
  }

  /** "40 minutes", "3 hours", "2 days" — the same shape the evaluator's own sentences use. */
  function humanMins(m) {
    var n = Math.max(0, Math.round(Number(m) || 0));
    if (n < 60) return nMinutes(n);
    if (n < 1440) return nHours(Math.round(n / 60));
    return nDays(Math.round(n / 1440));
  }

  (window.LZParts = window.LZParts || {}).messages = {
    give: function (env) {
      env.MESSAGES = MESSAGES; env.humanMins = humanMins; env.messageBlock = messageBlock;
      env.messageTitle = messageTitle; env.scheduleBlock = scheduleBlock; env.whenPhrase = whenPhrase;
    },
    take: function (e) {
      env = e; api = env.api; area = env.area; check = env.check; dirtyOnly = env.dirtyOnly;
      failed = env.failed; h = env.h; icon = env.icon; markDirty = env.markDirty; nDays = env.nDays;
      nHours = env.nHours; nMinutes = env.nMinutes; note = env.note; numIn = env.numIn; render = env.render;
      row = env.row; shut = env.shut; toggle = env.toggle; txt = env.txt; why = env.why;
    },
  };
})();
