/* Chat Commands & Kits — admin UI, the two time-window editors: the server clock's window and the
 * in-game hours. plugin.js loads this file and builds it once with its own helpers; the clocks are
 * asked once per tab, as before. */
(function () {
  'use strict';
  window.CKWindows = function (env) {
    var T = SSA.t, h = env.h, api = env.api, why = env.why, toggle = env.toggle, noGameClockText = env.noGameClockText;

    // ── Time windows ────────────────────────────────────────────────────────────────────────────────
    // The manager's own window rule (host.time) drawn here, never re-derived. The clock is the server's, not the game's.
    function twDays() {
      return [T('pl.commands-kits.day.mon', 'Mon'), T('pl.commands-kits.day.tue', 'Tue'), T('pl.commands-kits.day.wed', 'Wed'),
        T('pl.commands-kits.day.thu', 'Thu'), T('pl.commands-kits.day.fri', 'Fri'), T('pl.commands-kits.day.sat', 'Sat'),
        T('pl.commands-kits.day.sun', 'Sun')];
    }
    var twClock = null;                      // { supported, now, zone } — asked once per tab
    function twClockLine() {
      if (!twClock) return '';
      if (twClock.supported === false) {
        if (twClock.code === 'managerTooOld') return T('pl.commands-kits.tw.tooOld', 'This manager is too old for time windows. Entries with one stay closed until you update.');
        return twClock.why || T('pl.commands-kits.tw.unsupported', 'This manager cannot evaluate time windows.');
      }
      var z = twClock.zone || {}, n = twClock.now || {};
      return T('pl.commands-kits.tw.clock', 'Server clock: {time} {zone}. This is real time, not in-game time.',
        { time: n.hhmm || '??:??', zone: z.label || T('pl.commands-kits.tw.zoneUnknown', 'server time') });
    }
    function twLoadClock(then) {
      if (twClock) { then(); return; }
      api('/clock').then(function (c) { twClock = c || { supported: false }; then(); })
        // A failed check is not "this manager cannot evaluate time windows" — it may well be able to,
        // and the request just did not land. Carry the real reason rather than the generic sentence.
        .catch(function (err) { twClock = { supported: false, why: why(err) }; then(); });
    }

    /**
     * The editor for one `windows` list.
     *
     * `owner` is whatever carries the list — a command, a pack, a vehicle, a plan, or the config
     * itself. `onChange` is the host page's dirty-marker. An owner with no windows sees one line
     * saying it is always available and a button; nothing else appears until they ask for it, because
     * this is an advanced setting on a screen that already has plenty.
     */
    function twEditor(owner, onChange) {
      var box = h('div', { class: 'tw' });
      var rows = h('div', { class: 'tw-rows' });
      var note = h('p', { class: 'tw-note' }, T('pl.commands-kits.tw.always', 'Always available — no time window is set.'));
      var clockNote = h('p', { class: 'tw-clock' }, '');
      var add = h('button', {
        type: 'button', class: 'tw-add',
        onclick: function () {
          owner.windows = (owner.windows || []).concat([{ days: [], from: '20:00', to: '22:00' }]);
          onChange(); draw();
        },
      }, T('pl.commands-kits.tw.add', '+ Add a time window'));

      var seq = 0;
      // Whether a preview has ever come back for THIS window list. Without it a failed first check
      // leaves the note on its initial "Always available" text even though the owner has windows
      // set — a request failure silently reading as the one answer it can never actually be.
      var everGood = false;
      function preview() {
        var list = owner.windows || [];
        if (!list.length) { note.className = 'tw-note'; note.textContent = T('pl.commands-kits.tw.always', 'Always available — no time window is set.'); return; }
        // Every keystroke asks, and only the LAST answer is allowed to paint. Without the token an
        // earlier reply can land after a later one and leave the note describing a window the owner
        // has already changed — which is worse than a stale number, because it reads as authoritative.
        var mine = ++seq;
        api('/clock/preview' + '?b=' + encodeURIComponent(JSON.stringify({ windows: list }))).then(function (r) {
          if (mine !== seq) return;
          everGood = true;
          if (!r || r.supported === false) {
            note.className = 'tw-note bad';
            note.textContent = T('pl.commands-kits.tw.closedNote', '⚠ This manager can\'t read time windows; they count as closed. Update or remove them.');
            return;
          }
          if (r.errors && r.errors.length) { note.className = 'tw-note bad'; note.textContent = '⚠ ' + r.errors.join(' · '); return; }
          note.className = 'tw-note' + (r.open ? ' ok' : '');
          note.textContent = r.text + '  ' + (r.open ? T('pl.commands-kits.tw.openNow', '● Open right now.') : T('pl.commands-kits.tw.shutNow', '○ Shut right now.'));
        }).catch(function (err) {
          if (mine !== seq) return;
          // A request that failed after a good answer already painted keeps that answer — it is
          // stale, not wrong, and clearing it would say "always available" about a window that is not.
          // Before any good answer has ever arrived there is nothing honest to keep, so say so instead.
          if (everGood) return;
          note.className = 'tw-note bad';
          note.textContent = T('pl.commands-kits.tw.checkFailed',
            '⚠ Could not check this window — {why} It is still saved.', { why: why(err) });
        });
      }

      function dayChips(w) {
        // An empty list means EVERY DAY, so all seven read as on. Clicking one then has to turn that
        // day off rather than leave six unexplained — which means materialising the full week first.
        var chosen = (w.days && w.days.length) ? w.days.slice() : [1, 2, 3, 4, 5, 6, 7];
        return twDays().map(function (name, i) {
          var d = i + 1, on = chosen.indexOf(d) >= 0;
          return h('button', {
            type: 'button', class: 'tw-day' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false',
            onclick: function () {
              var next = chosen.slice();
              var at = next.indexOf(d);
              if (at >= 0) next.splice(at, 1); else next.push(d);
              next.sort(function (a, b) { return a - b; });
              // All seven and none at all are the same thing — every day — and an empty list is how
              // that is stored. Turning the last day off therefore turns them all back on, which is
              // the honest answer to "a window on no days": there is no such window.
              w.days = (next.length === 7 || next.length === 0) ? [] : next;
              onChange(); draw();
            },
          }, name);
        });
      }

      function draw() {
        rows.innerHTML = '';
        (owner.windows || []).forEach(function (w, idx) {
          var from = h('input', { type: 'time', class: 'tw-t', value: w.from || '' });
          from.addEventListener('input', function () { w.from = from.value; onChange(); preview(); });
          var to = h('input', { type: 'time', class: 'tw-t', value: w.to || '' });
          to.addEventListener('input', function () { w.to = to.value; onChange(); preview(); });
          rows.appendChild(h('div', { class: 'tw-row' }, [
            h('div', { class: 'tw-days' }, dayChips(w)),
            h('div', { class: 'tw-times' }, [h('span', {}, T('pl.commands-kits.tw.from', 'from')), from, h('span', {}, T('pl.commands-kits.tw.to', 'to')), to]),
            h('button', {
              type: 'button', class: 'tw-del', title: T('pl.commands-kits.tw.remove', 'Remove this window'),
              onclick: function () { owner.windows.splice(idx, 1); if (!owner.windows.length) delete owner.windows; onChange(); draw(); },
            }, '×'),
          ]));
        });
        preview();
        clockNote.textContent = twClockLine();
      }

      box.appendChild(rows);
      box.appendChild(h('div', { class: 'tw-foot' }, [add, note]));
      box.appendChild(clockNote);
      twLoadClock(draw);
      return box;
    }

    // ── the game clock: a second window ANDed with the one above; unreadable means not applied, never closed ──
    var gwClock = null;                      // { known, hhmm, speed } — asked once per tab
    // One request per tab: every editor's callback queues behind it and all of them repaint when it lands.
    var gwWaiting = null;
    function gwLoadClock(then) {
      if (gwClock) { then(); return; }
      if (gwWaiting) { gwWaiting.push(then); return; }
      gwWaiting = [then];
      var done = function (c) {
        gwClock = c;
        var list = gwWaiting; gwWaiting = null;
        list.forEach(function (fn) { try { fn(); } catch (e) { /* one editor's paint must not stop the rest */ } });
      };
      api('/game-clock').then(function (c) { done(c || { known: false }); })
        // A request that did not land is not "the clock is off" — it may well be on. Carry the real
        // reason rather than the generic one, the same rule the wall-clock editor follows above.
        .catch(function (err) { done({ known: false, why: why(err) }); });
    }
    /** Whole game hours, 0–24, as the number an <input type="number"> gives back. */
    function gwHour(v, d) { var n = Number(v); return Math.max(0, Math.min(24, Math.round(isFinite(n) ? n : d))); }
    function gwHHMM(v) { return String(gwHour(v, 0) % 24).padStart(2, '0') + ':00'; }
    function gwEditor(owner, onChange) {
      var box = h('div', { class: 'tw gw' });
      var body = h('div', { class: 'tw-rows' });
      var note = h('p', { class: 'tw-note' }, '');
      var clockNote = h('p', { class: 'tw-clock' }, '');

      function on() { return !!(owner.gameTime && owner.gameTime.enabled === true); }
      function g() {
        if (!owner.gameTime || typeof owner.gameTime !== 'object') owner.gameTime = { enabled: false, fromHour: 21, toHour: 5 };
        return owner.gameTime;
      }

      function paint() {
        body.innerHTML = '';
        var sw = toggle(on(), function (v) {
          g().enabled = !!v;
          // An owner switching it OFF keeps their hours: they are what they will switch back on to,
          // and clearing them would make the toggle a destructive control. The backend reads
          // `enabled === true` and ignores the rest, so nothing acts on them meanwhile.
          onChange(); paint();
        });
        body.appendChild(h('div', { class: 'ck-inl' }, [
          h('span', {}, T('pl.commands-kits.gw.enable', 'Only at certain hours IN GAME')), sw,
        ]));
        if (on()) {
          var from = h('input', { class: 'ck-in ck-num', type: 'number', min: 0, max: 24, step: 1 });
          from.value = gwHour(g().fromHour, 21);
          from.addEventListener('input', function () { g().fromHour = gwHour(from.value, 0); onChange(); describe(); });
          var to = h('input', { class: 'ck-in ck-num', type: 'number', min: 0, max: 24, step: 1 });
          to.value = gwHour(g().toHour, 5);
          to.addEventListener('input', function () { g().toHour = gwHour(to.value, 24); onChange(); describe(); });
          body.appendChild(h('div', { class: 'tw-times' }, [
            h('span', {}, T('pl.commands-kits.gw.from', 'from game hour')), from,
            h('span', {}, T('pl.commands-kits.gw.to', 'to')), to,
          ]));
        }
        describe();
      }

      /**
       * The three states, in words. Nothing here is composed out of a boolean: "shut" and "not being
       * applied" are different facts, and an owner who reads the second as the first goes looking for
       * a window that is not running.
       */
      function describe() {
        if (!on()) {
          note.className = 'tw-note';
          note.textContent = T('pl.commands-kits.gw.off', 'Any hour of the game day — no in-game window is set.');
          clockNote.textContent = '';
          return;
        }
        var a = gwHour(g().fromHour, 21), b = gwHour(g().toHour, 5);
        var span = (a === b || (a === 0 && b === 24))
          ? T('pl.commands-kits.gw.whole', 'Every hour of the game day — a window from {from} to {to} covers all of it.', { from: gwHHMM(a), to: gwHHMM(b) })
          : T('pl.commands-kits.gw.span', 'In game, between {from} and {to}{wrap}.',
            { from: gwHHMM(a), to: gwHHMM(b), wrap: b < a ? T('pl.commands-kits.gw.wrap', ' (across midnight)') : '' });
        if (!gwClock || gwClock.known !== true) {
          // ⚠ **NOT "CLOSED", AND NOT "OPEN" EITHER.** The window is set and is not being used, the
          // command or kit runs as though it had none, and the owner is told which switch changes
          // that. This is the one sentence on the screen that must never be collapsed into the two
          // states beside it. This editor serves BOTH surfaces, so the sentence names neither.
          note.className = 'tw-note bad';
          note.textContent = T('pl.commands-kits.gw.blind',
            '⚠ {span} — not applied: {why} Until then it works at any hour.',
            { span: span, why: (gwClock && gwClock.code === 'noGameClock') ? noGameClockText()
              : ((gwClock && gwClock.why) || T('pl.commands-kits.gw.noClock', 'the game\'s own clock could not be read.')) });
          clockNote.textContent = '';
          return;
        }
        var open = (a === b || (a === 0 && b === 24))
          || (a < b ? (gwClock.hour >= a && gwClock.hour < b) : (gwClock.hour >= a || gwClock.hour < b));
        note.className = 'tw-note' + (open ? ' ok' : '');
        note.textContent = span + '  ' + (open
          ? T('pl.commands-kits.gw.openNow', '● Open right now.')
          : T('pl.commands-kits.gw.shutNow', '○ Shut right now.'));
        // The speed is what turns "21:00 in game" into something an owner can plan around, so it is
        // beside the hour rather than left for them to work out. It is also the number that makes the
        // difference between the two clocks concrete on the one screen that has both.
        clockNote.textContent = Number(gwClock.speed) > 0
          ? T('pl.commands-kits.gw.clockSpeed', 'Game clock: {time}. {n} game hours per real hour; one game hour ≈ {mins} real minutes.',
            { time: gwClock.hhmm || '??:00', n: gwClock.speed, mins: Math.round(600 / Number(gwClock.speed)) / 10 })
          : T('pl.commands-kits.gw.clock', 'Game clock: {time}. This is the hour inside the game, not the server\'s own clock.',
            { time: gwClock.hhmm || '??:00' });
      }

      box.appendChild(body);
      box.appendChild(h('div', { class: 'tw-foot' }, [note]));
      box.appendChild(clockNote);
      gwLoadClock(paint);
      paint();
      return box;
    }

    return { twEditor: twEditor, gwEditor: gwEditor };
  };
})();
