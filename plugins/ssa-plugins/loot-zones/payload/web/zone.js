/* Loot Zones — admin tab, one zone: copying it, its area and what the guard lifecycle did.
 * plugin.js loads this file beside itself and links it once: the names below are its own functions
 * and those of the other files, the same objects; `env.<name>` is a variable plugin.js owns. */
(function () {
  'use strict';
  var env;
  var T = SSA.t;
  var AGO_MARK, activityControls, activityInert, activitySummary, api, areaExtras, cardActivity, cardBridge,
    codedText, coordIn, failed, gameClockText, generalSection, guardControls, guardNum, h, icon, labMasterOn,
    labSave, labSentriesOut, labWhatIsIn, labZombiesOut, markDirty, metres, nDays, nHours, nSeconds, note, noteRoute,
    numIn, ovOf, refresh, refusalText, render, row, scheduleBlock, sel, state, takePlayerPosition, variantBaseNote,
    why, withAgo, zoneWarnNotes;

  // ── copying a zone ─────────────────────────────────────────────────────────────────────────────
  /**
   * A name no other zone on the page has.
   *
   * ⚠ **THE PREFIX PLUS THE NAME IS THE ZONE'S NAME IN THE GAME**, and the plugin finds its own zones
   * by that name — so two zones called the same thing are ONE zone to the server, and whichever is
   * written second is the one that exists. A copy that simply appends "(copy)" collides with itself
   * the second time it is pressed, which is the commonest way to reach that state.
   */
  function uniqueZoneName(zones, stem) {
    var taken = {};
    (zones || []).forEach(function (x) {
      taken[String((x && x.name) || '').trim().toLowerCase()] = true;
    });
    var base = String(stem || '').trim() || 'Zone';
    var want = base + ' (copy)';
    for (var n = 2; taken[want.toLowerCase()]; n++) want = base + ' (copy ' + n + ')';
    return want;
  }

  /* A copy shares nothing by reference, carries the guards its source really follows, never collides by name,
     and arrives switched off: it draws the same area under a second name. */
  function duplicateZone(z, i, c) {
    var copy = JSON.parse(JSON.stringify(z));
    copy.sentries = JSON.parse(JSON.stringify(z.sentries || c.sentries || {}));
    // Same reasoning for how busy the zone is: a zone that has never been opened on this page
    // carries no `activity` block of its own and follows the page's copy, so a copy that took only
    // what the object HOLDS would agree today and drift the moment its source's own block is
    // written. The copy is given exactly what its source really follows right now.
    copy.activity = JSON.parse(JSON.stringify(z.activity || c.activity || {}));
    // Two presses inside one millisecond gave one id, and two zones with one id are one zone to every
    // route on the backend.
    copy.id = 'z' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 46656).toString(36);
    copy.name = uniqueZoneName(c.zones, z.name || z.set || 'Zone');
    copy.enabled = false;
    c.zones.splice(i + 1, 0, copy);
    // Opened, so what was copied is in front of whoever pressed it.
    env.editId = String(copy.id);
    env.editTab = 'general';
    markDirty();
    noteRoute();
    // The two NAMES are values — a zone's name is what the game calls it — so they travel as vars.
    SSA.toast(T('pl.loot-zones.zone.copied',
      'Copied as "{name}", off, sharing "{from}"\'s loot set. Give it its own.',
      { name: env.zoneName(copy), from: env.zoneName(z) || T('pl.loot-zones.zone.theOriginal', 'the original') }));
  }

  // ── where the zone is, and how big ─────────────────────────────────────────────────────────────
  /**
   * ⚠ **A RECTANGLE'S SIZE IS HALF ITS SPAN, AND THIS PRODUCT HAS ALREADY SHIPPED EVERY RECTANGLE AT
   * TWICE THE SIZE SOMEBODY ASKED FOR BY FORGETTING IT.** The game stores the distance from the
   * CENTRE to the edge, exactly as a circle stores a radius — so a zone meant to be 400 m across is
   * 20000, not 40000.
   *
   * There is no way to make that safe with a label alone, so the screen says it three ways at once:
   * the label names the half ("centre to the edge"), the unit is on the box, and the caption under
   * every box turns the number back into the span a person measures — *"20000 cm · 400 m across"*.
   * A reader who types the whole width sees 800 m under it immediately.
   */
  /**
   * ⚠ **THE SAME CEILINGS THE BACKEND REFUSES AT, SO A BOX CANNOT ACCEPT WHAT THE SAVE WILL NOT.**
   * A field whose own `max` is tighter than the rule behind it takes a value away that is really
   * allowed; one that is looser lets somebody type a zone the backend then refuses, minutes later,
   * in a sentence about a number they cannot see any more. 20 km is half the island's own span.
   */
  var HALF_MAX = 2000000;   // centimetres, half-span or radius
  function areaOf(z) { return (z.area && typeof z.area === 'object') ? z.area : {}; }
  /** The same object, created to be written into. Never called while merely drawing. */
  function areaWrite(z) {
    if (!z.area || typeof z.area !== 'object') z.area = { mode: 'file' };
    return z.area;
  }
  function areaCustom(z) { return areaOf(z).mode === 'custom'; }
  /**
   * The zone's own numbers as the rest of this page already speaks about a rectangle: a centre and a
   * WHOLE span, which is what the loot set's `Zones.json` reader produces too.
   *
   * ⚠ **THE DOUBLING IS DONE HERE, ONCE.** `sizeX` and `radius` are half-spans, and every reader of
   * a rectangle on this page — the sweep the bridge will accept, the facts line, the summary — wants
   * the whole one. A second place that remembered to double would be a second place that could
   * forget, which is exactly how this product shipped every rectangle at twice its size.
   */
  function customRect(z) {
    var a = areaOf(z);
    if (!isFinite(Number(a.x)) || !isFinite(Number(a.y)) || a.x == null || a.y == null) return null;
    var half = a.shape === 'circle' ? Number(a.radius) : null;
    var w = half != null ? half * 2 : Number(a.sizeX) * 2;
    var hgt = half != null ? half * 2 : Number(a.sizeY) * 2;
    if (!(w > 0) || !(hgt > 0)) return null;
    return { x: Number(a.x), y: Number(a.y), width: w, height: hgt };
  }
  /** The rectangle this zone really covers — the owner's own where they set one, the set's where not. */
  function zoneRectSource(z, set) {
    if (!areaCustom(z)) return set;
    var r = customRect(z);
    if (!r) return { ok: false, why: null, rects: [] };
    return { ok: true, why: null, rects: [r], presets: (set && set.presets) || 0 };
  }
  /** A half-span in centimetres, said as the distance a person would pace out. */
  function acrossText(halfCm) {
    var n = Number(halfCm);
    if (!isFinite(n) || n <= 0) return T('pl.loot-zones.area.acrossNone', 'nothing yet');
    return T('pl.loot-zones.area.across', '{cm} cm · {m} m across', { cm: Math.round(n), m: metres(n * 2) });
  }
  /**
   * ── WHAT THE GAME SAYS ABOUT AN AREA SOMEBODY TYPED ────────────────────────────────────────────
   *
   * ⚠ **A VERDICT BELONGS TO THE NUMBERS IT WAS TAKEN AT.** Keyed on the area's own values, exactly
   * as a guard's spot check is: change a digit and yesterday's answer is simply no longer about this
   * area, rather than sitting under a number nobody has re-checked. Per visit, never saved.
   */
  var areaSaid = {};
  function areaKey(z) {
    var a = areaOf(z);
    return [z.id, a.mode, a.shape, a.x, a.y, a.sizeX, a.sizeY, a.radius].join('|');
  }
  /** Square metres, with a thousands gap a reader can count. */
  function sqm(n) {
    var v = Math.max(0, Math.round(Number(n) || 0));
    return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }
  function areaVerdict(said) {
    if (said === 'asking') return [note('', T('pl.loot-zones.area.checking', 'Asking the game about this area…'))];
    if (!said) return [];
    var out = [];
    /**
     * ⚠ **THREE ANSWERS, AND THE MIDDLE ONE IS NOT A REFUSAL.** `onMap` is true, false, or null for
     * a question the game could not be asked — a server that is not running, a bridge that is off.
     * Painting that third one red tells an owner their correct coordinate is wrong and sends them
     * to change the one thing that was right, which is the rule this page already keeps for a
     * guard's own spot.
     */
    if (said.ok === false) {
      out.push(note('bad', codedText(said.whyCode, String(said.why || ''))));
    } else if (said.onMap === false) {
      out.push(note('bad', T('pl.loot-zones.area.check.off', '⚠ The game says this is off the map. {why}',
        { why: said.why ? String(said.why) : '' })));
    } else if (said.onMap === true) {
      out.push(note('good', T('pl.loot-zones.area.check.ok', 'The game takes this area.')));
    } else {
      out.push(note('wait', T('pl.loot-zones.area.check.unknown',
        'These numbers could not be checked. {why} They are kept as typed.', { why: said.onMapWhy ? String(said.onMapWhy) : '' })));
    }
    /**
     * ⚠ **THE LOOT DOES NOT GROW WITH THE RECTANGLE, AND NOTHING ELSE ON THIS PAGE SAYS SO.** The
     * area decides what players SEE and what the zone sweeps; the loot files still cover whatever
     * ground the set's own Zones.json covers. An area drawn four times the size is four times the
     * circle with the same loot in one corner of it, and the owner should meet that here rather
     * than on the map.
     */
    if (said.drawnSquareMetres != null) {
      out.push(note('', said.lootSquareMetres != null
        ? T('pl.loot-zones.area.check.loot',
          'Drawn: {drawn} m². The loot set covers {loot} m²; the rest gets ordinary loot.',
          { drawn: sqm(said.drawnSquareMetres), loot: sqm(said.lootSquareMetres) })
        : T('pl.loot-zones.area.check.lootUnknown',
          'You have drawn {drawn} m². How much ground the loot itself covers could not be read. {why}',
          { drawn: sqm(said.drawnSquareMetres), why: said.lootWhy ? String(said.lootWhy) : '' })));
    }
    return out;
  }

  /** The zone as the config now holds it, or null while it still follows the loot set. */
  function zoneAgain(id) {
    var c = state.cfg;
    return ((c && c.zones) || []).filter(function (x) { return String(x && x.id) === String(id); })[0] || null;
  }

  function areaBlock(z, set, pat) {
    var a = areaOf(z);
    var custom = a.mode === 'custom';
    var shape = a.shape === 'circle' ? 'circle' : 'rect';
    var fileRect = ((set && set.ok && set.rects) || [])[0] || null;

    /**
     * Switching to numbers of your own SEEDS them from the loot set's own rectangle, so the first
     * thing the boxes say is what the zone already was. An owner then nudges it instead of starting
     * from zeros — and a zone that was 400 m across cannot silently become a point at the origin.
     */
    var toCustom = function () {
      var w = areaWrite(z);
      w.mode = 'custom';
      if (w.shape !== 'circle') w.shape = 'rect';
      if (fileRect) {
        if (w.x == null) w.x = Math.round(Number(fileRect.x) || 0);
        if (w.y == null) w.y = Math.round(Number(fileRect.y) || 0);
        if (!(Number(w.sizeX) > 0)) w.sizeX = Math.round(Math.abs(Number(fileRect.width) || 0) / 2);
        if (!(Number(w.sizeY) > 0)) w.sizeY = Math.round(Math.abs(Number(fileRect.height) || 0) / 2);
        if (!(Number(w.radius) > 0)) {
          w.radius = Math.round(Math.max(Math.abs(Number(fileRect.width) || 0),
            Math.abs(Number(fileRect.height) || 0)) / 2);
        }
      }
      markDirty();
    };

    var rows = [row(T('pl.loot-zones.area.mode', 'Take the area from'), sel(custom ? 'custom' : 'file', [
      ['file', T('pl.loot-zones.area.mode.file', 'From the loot set\'s own Zones.json')],
      ['custom', T('pl.loot-zones.area.mode.custom', 'Numbers of my own')],
    ], function (v) {
      if (v === 'custom') { toCustom(); return; }
      areaWrite(z).mode = 'file';
      markDirty();
    }), T('pl.loot-zones.area.mode.hint',
      'By default players see the loot set\'s rectangle. Your own numbers move or resize it.'))];

    rows.push(areaSourceLine(z, pat));

    if (!custom) {
      rows.push(fileRect
        ? note('', T('pl.loot-zones.area.fromFile',
          'Centre {x}, {y} · {w} m by {h} m, from the loot set.', {
          x: Math.round(Number(fileRect.x) || 0), y: Math.round(Number(fileRect.y) || 0),
          w: metres(fileRect.width), h: metres(fileRect.height),
        }))
        : null);
      return rows.filter(Boolean);
    }

    var centreReady = isFinite(Number(a.x)) && isFinite(Number(a.y)) && a.x != null && a.y != null;
    var cx = Math.round(Number(a.x) || 0);
    var cy = Math.round(Number(a.y) || 0);

    rows.push(row(T('pl.loot-zones.area.shape', 'Shape'), sel(shape, [
      ['rect', T('pl.loot-zones.area.shape.rect', 'Rectangle')],
      ['circle', T('pl.loot-zones.area.shape.circle', 'Circle')],
    ], function (v) { areaWrite(z).shape = v === 'circle' ? 'circle' : 'rect'; markDirty(); })));

    rows.push(row(T('pl.loot-zones.area.centre', 'Centre'), h('div', { class: 'lz-ctl' }, [
      h('div', { class: 'lz-routes' }, [
        guardNum('X', coordIn(a.x, function (v) { areaWrite(z).x = v; markDirty(); })),
        guardNum('Y', coordIn(a.y, function (v) { areaWrite(z).y = v; markDirty(); })),
      ]),
      h('small', { 'data-fragment': '' }, T('pl.loot-zones.area.centre.cap',
        'Centimetres — the same numbers the game, the map and the admin console use.')),
    ]), T('pl.loot-zones.area.centre.hint',
      'The zone\'s middle, not a corner. An empty box means no centre, never zero.')));

    if (shape === 'rect') {
      rows.push(row(T('pl.loot-zones.area.sizeX', 'Half-width · centre to the east edge'),
        h('div', { class: 'lz-ctl' }, [
          numIn(a.sizeX, function (v) { areaWrite(z).sizeX = Math.max(0, v); markDirty(); }, 0, HALF_MAX,
            T('pl.loot-zones.unit.cm', 'cm')),
          h('small', {}, acrossText(a.sizeX)),
        ]),
        T('pl.loot-zones.area.half.hint',
          'Half the width, from the centre out. The line below shows the full distance.')));
      rows.push(row(T('pl.loot-zones.area.sizeY', 'Half-depth · centre to the north edge'),
        h('div', { class: 'lz-ctl' }, [
          numIn(a.sizeY, function (v) { areaWrite(z).sizeY = Math.max(0, v); markDirty(); }, 0, HALF_MAX,
            T('pl.loot-zones.unit.cm', 'cm')),
          h('small', {}, acrossText(a.sizeY)),
        ])));
    } else {
      rows.push(row(T('pl.loot-zones.area.radius', 'Radius · centre to the edge'),
        h('div', { class: 'lz-ctl' }, [
          numIn(a.radius, function (v) { areaWrite(z).radius = Math.max(0, v); markDirty(); }, 0, HALF_MAX,
            T('pl.loot-zones.unit.cm', 'cm')),
          h('small', {}, acrossText(a.radius)),
        ]),
        T('pl.loot-zones.area.radius.hint', 'Centre to the edge, in centimetres.')));
    }

    // What those numbers add up to, above the buttons that check it — the one line somebody reads
    // before they believe the boxes.
    rows.push(note(centreReady ? '' : 'wait', centreReady
      ? (shape === 'circle'
        ? T('pl.loot-zones.area.sum.circle', 'A circle {m} m across, centred on {x}, {y}.',
          { m: metres(Number(a.radius) * 2), x: cx, y: cy })
        : T('pl.loot-zones.area.sum.rect', 'A rectangle {w} m by {h} m, centred on {x}, {y}.', {
          w: metres(Number(a.sizeX) * 2), h: metres(Number(a.sizeY) * 2), x: cx, y: cy,
        }))
      : T('pl.loot-zones.area.sum.nocentre',
        'No centre yet, so not drawn. Type X and Y or pick on the map.')));

    var buttons = [];
    /**
     * ⚠ **THE ZONE IS FOUND AGAIN BY ID AFTER THE MAP CLOSES, NEVER HELD ACROSS IT.** Opening the
     * picker re-renders this tab, and a render with nothing unsaved replaces `state.cfg` with what
     * the server holds — so the object a click handler captured is an orphan by the time the answer
     * comes back and a centre written into it is written into nothing at all. Same window
     * `guardAgain` exists for on a guard's own points.
     */
    if (typeof SSA.pickOnMap === 'function' && (!SSA.canPickOnMap || SSA.canPickOnMap())) {
      buttons.push(h('button', {
        class: 'secondary', type: 'button',
        onclick: function () {
          Promise.resolve(SSA.pickOnMap({
            note: T('pl.loot-zones.area.pick.note', 'Tap the middle of {name}.',
              { name: env.zoneName(z) || T('pl.loot-zones.zone.thisZone', 'this zone') }),
          })).then(function (at) {
            if (!at) return;
            var now = zoneAgain(z.id);
            if (!now) {
              SSA.toast(T('pl.loot-zones.area.pick.gone',
                'That zone is not in the list any more, so nothing was changed.'));
              return;
            }
            var w = areaWrite(now);
            w.mode = 'custom';
            w.x = Math.round(Number(at.x)); w.y = Math.round(Number(at.y));
            markDirty();
            SSA.toast(T('pl.loot-zones.area.pick.took', 'Centre taken from the map.'));
          }).catch(function () { /* the picker settled on its own */ });
        },
      }, [icon('map'), T('pl.loot-zones.area.pick', 'Pick the centre on the map')]));
    }
    buttons.push(h('button', {
      class: 'secondary', type: 'button',
      onclick: function () {
        takePlayerPosition(function () { return zoneAgain(z.id); }, function (now, pl) {
          var w = areaWrite(now);
          w.mode = 'custom';
          w.x = Math.round(Number(pl.x)); w.y = Math.round(Number(pl.y));
          markDirty();
          SSA.toast(T('pl.loot-zones.area.centre.took', 'Centre set to where {name} is standing.',
            { name: String(pl.name || '') }));
        });
      },
    }, [icon('user'), T('pl.loot-zones.area.fromPlayer', 'Centre on a player')]));
    if (typeof SSA.showOnMap === 'function' && centreReady) {
      buttons.push(h('button', {
        class: 'secondary', type: 'button',
        onclick: function () { SSA.showOnMap(cx, cy, 0); },
      }, [icon('eye'), T('pl.loot-zones.area.show', 'Show me where that is')]));
    }
    // ⚠ THE AREA AS IT IS ON THIS PAGE, not the one the server is holding. The route is given the
    // block verbatim, so an owner checks what they just typed rather than what they last saved —
    // which is the whole reason a check button exists before a save button.
    buttons.push(h('button', {
      class: 'secondary', type: 'button',
      onclick: function () {
        var k = areaKey(z);
        areaSaid[k] = 'asking';
        render();
        api('/area-check' + '?b=' + encodeURIComponent(JSON.stringify({ set: z.set || '', name: z.name || '', area: areaOf(z) })))
          .then(function (r) {
            areaSaid[k] = (r && typeof r === 'object' && ('ok' in r)) ? r
              : { ok: true, onMap: null, onMapWhy: T('pl.loot-zones.at.noRoute',
                'This plugin\'s backend did not answer — it may be older than this screen.') };
            render();
          })
          .catch(function (err) {
            areaSaid[k] = { ok: true, onMap: null,
              onMapWhy: SSA.apiError ? SSA.apiError(err) : ((err && err.message) || '') };
            render();
          });
      },
    }, [icon('check-shield'), T('pl.loot-zones.area.check', 'Check this area')]));
    rows.push(h('div', { class: 'lz-actions' }, buttons.concat([
      h('small', { 'data-fragment': '' }, T('pl.loot-zones.area.check.cap',
        'Checking asks the game where this lands. Nothing is drawn and nothing is saved.')),
    ])));
    areaVerdict(areaSaid[areaKey(z)]).forEach(function (n) { rows.push(n); });
    return rows.filter(Boolean);
  }

  // ── what the guard lifecycle DID, per zone ─────────────────────────────────────────────────────
  /**
   * One row of chips — awake or asleep, when the guards go, how many were taken away, how many had
   * walked out — plus ONE ⚠ note, and nothing else. The backend publishes all of it on the zone's
   * patrol row; the tab used to read none of it.
   *
   * ⚠ **"THE ZONE WENT TO SLEEP" IS NOT "THE ZONE IS EMPTY", AND `sleptUnidentified` IS THE
   * DIFFERENCE.** A guard sent through the game's own spawn command comes back with no identifier,
   * so this plugin cannot take it away when the zone sleeps and cannot leash it. The backend counts
   * those rather than implying a clean sweep, and a screen that stayed quiet about the count would
   * put the implication back. It is a warning, so it is a line of its own and never a chip.
   *
   * ⚠ The sweep counts (`slept`, `sleptMissing`, `sleptUnidentified`) are what the zone's last
   * sleep sweep did, and they stay on the row until the zone wakes; `strayed` counts every guard
   * taken back since the zone last woke. So a reader opening the tab at any moment sees them, not
   * only on the one patrol that did the work. A zero is drawn as nothing — a chip reading "0 taken
   * away" on every quiet zone is noise, and noise is how a row like this stops being read.
   */
  function lifeStatus(pat) {
    if (!pat) return [];
    var chips = [];
    var chip = function (cls, text) { chips.push(h('span', { class: 'lz-badge' + (cls ? ' ' + cls : '') }, text)); };
    if (pat.awake === true) chip('good', T('pl.loot-zones.life.chip.awake', 'awake'));
    else if (pat.awake === false) chip('', T('pl.loot-zones.life.chip.asleep', 'asleep'));
    if (pat.sleepInMs != null && Number(pat.sleepInMs) >= 0) {
      chip('wait', T('pl.loot-zones.life.chip.sleepIn', 'guards go in {t}',
        { t: nSeconds(Math.ceil(Number(pat.sleepInMs) / 1000)) }));
    }
    if (Number(pat.slept) > 0) chip('', T('pl.loot-zones.life.chip.slept', '{n} taken away', { n: Number(pat.slept) }));
    if (Number(pat.sleptMissing) > 0) {
      chip('', T('pl.loot-zones.life.chip.missing', '{n} already gone', { n: Number(pat.sleptMissing) }));
    }
    if (Number(pat.strayed) > 0) {
      chip('wait', T('pl.loot-zones.life.chip.strayed', '{n} walked out, taken away', { n: Number(pat.strayed) }));
    }
    var out = chips.length ? [h('div', { class: 'lz-routes lz-lifechips' }, chips)] : [];
    if (Number(pat.sleptUnidentified) > 0) {
      out.push(note('wait', T('pl.loot-zones.life.warn.unidentified',
        '⚠ {n} could not be removed (no id). The game clears them when nobody is near.',
        { n: Number(pat.sleptUnidentified) })));
    } else if (pat.awake === true && Number(pat.untracked) > 0) {
      // A guard placed with no id cannot be followed, leashed or taken away by the zone.
      out.push(note('wait', T('pl.loot-zones.life.warn.untracked',
        '⚠ {n} placed without an id: the zone cannot track or leash them.',
        { n: Number(pat.untracked) })));
    }
    return out;
  }

  /**
   * Which area the RUNNING plugin used on its last patrol — the set's file or the owner's numbers —
   * set against what this page now says. The two differ exactly while an edit is unsaved, and a
   * reader of the map is looking at the server's answer, not at the page's.
   */
  function areaSourceLine(z, pat) {
    var src = pat && pat.areaSource;
    if (src !== 'custom' && src !== 'file') return null;
    var page = areaCustom(z) ? 'custom' : 'file';
    if (src === page) {
      return h('small', {}, src === 'custom'
        ? T('pl.loot-zones.area.src.custom', 'The server is using your own numbers.')
        : T('pl.loot-zones.area.src.file', 'The server is using the loot set\'s own area.'));
    }
    return h('small', { class: 'lz-warn' }, src === 'custom'
      ? T('pl.loot-zones.area.src.customUnsaved', '⚠ Until you save, the server still uses your own numbers.')
      : T('pl.loot-zones.area.src.fileUnsaved', '⚠ Until you save, the server still uses the loot set\'s own area.'));
  }

  // ── one zone ───────────────────────────────────────────────────────────────────────────────────
  function zoneParts(z, i, c, sets, st) {
    var live = (st.active || []).filter(function (a) { return String(a.id) === String(z.id); })[0];
    var set = sets.filter(function (s) { return s.name === z.set; })[0];
    var all = c.zones || [];

    var meta = [];
    if (!z.set) meta.push(T('pl.loot-zones.zone.noSet', 'No loot set chosen yet, so this zone cannot be switched on.'));
    else if (!set) meta.push(T('pl.loot-zones.zone.setGone', 'The set "{name}" is not in the sets folder any more.', { name: z.set }));
    else if (!set.ok) meta.push(codedText(set.whyCode, String(set.why || '')));
    else if (areaCustom(z)) {
      // The loot still comes from the set; the ground does not. Saying both in one line stops an
      // owner reading the set's own rectangle as the zone's.
      var own = customRect(z);
      meta.push(own
        ? T('pl.loot-zones.zone.setFactsOwn', '{n} loot files, on an area of your own, {w} x {h} m.',
          { n: set.presets, w: metres(own.width), h: metres(own.height) })
        : T('pl.loot-zones.zone.setFactsOwnEmpty', '{n} loot files. The area of your own is not filled in yet.',
          { n: set.presets }));
    } else {
      var r = set.rects[0] || {};
      meta.push(T('pl.loot-zones.zone.setFacts', '{n} loot files, area {w} x {h} m{more}.', {
        n: set.presets, w: metres(r.width), h: metres(r.height),
        more: set.rects.length > 1
          ? T('pl.loot-zones.zone.setMoreRects', ' (+{n} more)', { n: set.rects.length - 1 }) : '',
      }));
    }
    if (live && live.drawn === false) {
      meta.push(T('pl.loot-zones.zone.lootLiveNotDrawn',
        'The loot is live; the rectangle is not on the map yet. {why}', { why: live.drawnWhy || '' }));
    }
    // ⚠ A PATROL THAT COULD NOT DO ITS WORK IS THE ANSWER TO "WHY IS NOTHING HAPPENING", so it gets its
    // own note and names the thing to press rather than being the last clause of a muted paragraph.
    var zoneNotes = [];
    /**
     * ⚠ **TWO ZONES CAN BE ONE ZONE, AND NOTHING ANYWHERE SAID SO.** The plugin names its zones
     * `<prefix><name>` and finds them again by that name, so a blank name is "just the prefix" and a
     * repeated name is the same zone written twice — the second one wins and the first is orphaned on
     * the map. Both are answerable here, off the page's own values, with the server stopped.
     */
    var myName = String(z.name || '').trim();
    var twinName = (c.zones || []).filter(function (x) {
      return x !== z && String((x && x.name) || '').trim().toLowerCase() === myName.toLowerCase();
    }).length;
    if (!myName) {
      zoneNotes.push(note('wait', T('pl.loot-zones.zone.noName',
        'No name: players see only "{prefix}". Type a name at the top.',
        { prefix: (c.zone || {}).namePrefix || '' })));
    } else if (twinName) {
      zoneNotes.push(note('bad', T('pl.loot-zones.zone.twinName',
        'Another zone is also called "{name}". Both on would clash in game; rename one.', { name: myName })));
    }
    // The rectangle belongs to the SET, so two zones on one set are two names over one rectangle.
    var twinSet = z.set && (c.zones || []).filter(function (x) {
      return x !== z && x && x.set === z.set && x.enabled !== false;
    }).length;
    if (twinSet && z.enabled !== false) {
      zoneNotes.push(note('wait', T('pl.loot-zones.zone.twinSet',
        'Another zone in rotation uses loot set "{set}" — same ground. Give one its own set.', { set: z.set })));
    }
    var pat = (st.patrols || {})[String(z.id)];
    var sm0 = z.sentries || c.sentries || {};
    var guarding = sm0.mode === 'remove' || sm0.mode === 'replace';
    if (pat && guarding) {
      if ((pat.refusals || []).length) {
        zoneNotes.push(note('bad', T('pl.loot-zones.zone.patrolRefused',
          'The last patrol could not do everything: {why}', {
            why: (pat.refusals || []).map(function (x) { return refusalText(pat, x); }).join(' — '),
          })));
      } else if (pat.awake === true && pat.reached === 0 && (sm0.kinds || []).length) {
        zoneNotes.push(note('wait', T('pl.loot-zones.zone.nothingFound',
          'A player is near; nothing to clear. "{button}" shows what is inside.', { button: labWhatIsIn() })));
      }
    }
    /**
     * ⚠ **ASLEEP IS THE ORDINARY STATE, AND THE CARD SAYS SO RATHER THAN SHOWING ZEROS.** SCUM puts
     * sentries, NPCs, animals and puppets into the world only around a player, so a zone nobody is
     * near has nothing in it to count and the plugin does not look. Three states, because "nobody is
     * near" and "where the players are could not be read" are opposite things to tell an owner.
     */
    if (pat && guarding) {
      var ago = Math.max(0, Math.round((Date.now() - pat.at) / 1000));
      // Hours and days past an hour and a half: a patrol from three months ago read "141386 min".
      var agoText = ago < 90 ? T('pl.loot-zones.ago.seconds', '{n}s', { n: ago })
        : ago < 5400 ? T('pl.loot-zones.ago.minutes', '{n} min', { n: Math.round(ago / 60) })
          : ago < 129600 ? nHours(Math.round(ago / 3600)) : nDays(Math.round(ago / 86400));
      // The elapsed time is the one part of this card that moves while nothing happens. It goes
      // into the sentence as a marker and comes out as its own span (`withAgo`), so a poll can
      // update that span in place instead of redrawing the whole tab once a minute.
      var agoNow = agoText;
      agoText = AGO_MARK;
      if (pat.awake === false) {
        meta.push(T('pl.loot-zones.patrol.asleep', 'Waiting for players: nobody within {m} m{detail}.', {
          m: metres(pat.wakeDistance),
          detail: pat.nearest != null
            ? T('pl.loot-zones.patrol.nearest', ' (nearest {m} m)', { m: metres(pat.nearest) })
            : (pat.playersOnline === 0 ? T('pl.loot-zones.patrol.nobodyOnline', ' (nobody online)') : ''),
        }));
      } else if (pat.awake === null || pat.awake === undefined) {
        meta.push(T('pl.loot-zones.patrol.unknown',
          'Player positions could not be read {ago} ago, so this zone was skipped.', { ago: agoText }));
      } else {
        var did = [];
        if (pat.stowed) {
          did.push(pat.stowed === 1 ? T('pl.loot-zones.did.stowedOne', '{n} sentry put away', { n: pat.stowed })
            : T('pl.loot-zones.did.stowedMany', '{n} sentries put away', { n: pat.stowed }));
        }
        if (pat.removed) did.push(T('pl.loot-zones.did.removed', '{n} removed', { n: pat.removed }));
        if (pat.puppets) did.push(pat.puppets === 1 ? T('pl.loot-zones.did.puppets.one', '{n} zombie removed', { n: pat.puppets })
          : T('pl.loot-zones.did.puppets', '{n} zombies removed', { n: pat.puppets }));
        if (pat.spawned) did.push(pat.spawned === 1 ? T('pl.loot-zones.did.spawned.one', '{n} guard sent', { n: pat.spawned })
          : T('pl.loot-zones.did.spawned', '{n} guards sent', { n: pat.spawned }));
        if (pat.inZone != null) {
          did.push(pat.maxGuards
            ? (pat.inZone === 1
              ? T('pl.loot-zones.did.standingOf.one', '{n} of at most {max} guards standing', { n: pat.inZone, max: pat.maxGuards })
              : T('pl.loot-zones.did.standingOf', '{n} of at most {max} guards standing', { n: pat.inZone, max: pat.maxGuards }))
            : (pat.inZone === 1
              ? T('pl.loot-zones.did.standing.one', '{n} guard standing', { n: pat.inZone })
              : T('pl.loot-zones.did.standing', '{n} guards standing', { n: pat.inZone })));
        } else if (pat.posts) {
          did.push(pat.held === 1
            ? T('pl.loot-zones.did.held.one', '{n} of {posts} guard spots held', { n: pat.held, posts: pat.posts })
            : T('pl.loot-zones.did.held', '{n} of {posts} guard spots held', { n: pat.held, posts: pat.posts }));
        }
        // ⚠ A POST LEFT EMPTY ON PURPOSE IS NOT A POST THAT FAILED, and without this it renders as
        // "held 4 of 12" with nothing saying the other eight are outside their guard's hours. Its
        // own key, because this is a window that is CLOSED — not a window nobody could read.
        if (pat.outsideWindow) {
          did.push(pat.outsideWindow === 1
            ? T('pl.loot-zones.did.outsideWindow.one',
              '{n} place left for now: its guard is outside its game hours', { n: pat.outsideWindow })
            : T('pl.loot-zones.did.outsideWindow',
              '{n} places left for now: their guard is outside its game hours', { n: pat.outsideWindow }));
        }
        if (pat.killed) did.push(pat.killed === 1 ? T('pl.loot-zones.did.killed.one', '{n} killed, back after the respawn time', { n: pat.killed })
          : T('pl.loot-zones.did.killed', '{n} killed, back after the respawn time', { n: pat.killed }));
        if (pat.underground) did.push(pat.underground === 1 ? T('pl.loot-zones.did.underground.one', '{n} player under the ground', { n: pat.underground })
          : T('pl.loot-zones.did.underground', '{n} players under the ground', { n: pat.underground }));
        if (pat.underSpots) did.push(pat.underSpots === 1 ? T('pl.loot-zones.did.underSpots.one', '{n} underground spot learned', { n: pat.underSpots })
          : T('pl.loot-zones.did.underSpots', '{n} underground spots learned', { n: pat.underSpots }));
        meta.push(T('pl.loot-zones.patrol.active', 'Active, a player is {where}{did} ({ago} ago).', {
          where: pat.nearest ? T('pl.loot-zones.patrol.away', '{m} m away', { m: metres(pat.nearest) })
            : T('pl.loot-zones.patrol.inside', 'inside'),
          did: did.length ? T('pl.loot-zones.patrol.did', ': {list}', { list: did.join(', ') }) : '',
          ago: agoText,
        }));
      }
    } else if (guarding && live) {
      meta.push(T('pl.loot-zones.patrol.never', 'The patrol has not run here yet.'));
    }
    /**
     * ⚠ **THE GAME'S CLOCK, AND WHETHER THE WINDOWS ARE IN FORCE AT ALL.** Three states and the
     * middle one is the whole reason this is a note rather than a number: a clock that could not be
     * read means the windows are deliberately NOT applied and every guard is being sent exactly as
     * it was before anybody set one. A reader who is not told that believes a schedule is running.
     * Absent is the fourth state and is silence — nobody asked for a clock, because no guard in this
     * zone has hours.
     */
    if (pat && pat.clock) {
      if (pat.clock.unknown) {
        /**
         * ⚠ **THIS IS THE "NOT APPLIED" SENTENCE AND IT IS NOT THE "CLOSED" ONE.** A window nobody
         * could read is a window that is being IGNORED — every guard is sent exactly as it was
         * before anybody set hours — while a closed window is a zone deliberately holding back. Its
         * own key, never shared with `pl.loot-zones.gt.closed`, because a language that blurred the
         * two would tell an owner their defences are off when they are running.
         */
        zoneNotes.push(note('bad', T('pl.loot-zones.zone.clockUnreadable',
          'Game clock unreadable{why} Guard hours are ignored for now. Tick {box} at the top.', {
          why: pat.clock.why ? T('pl.loot-zones.zone.clockWhy', ': {why}', { why: pat.clock.why })
            : T('pl.loot-zones.zone.clockStop', '.'),
          box: cardBridge(),
        })));
      } else {
        // The unit travels with the number, always — and so does the speed, because that is what
        // makes a game hour something other than an hour. The backend sends the unit as a machine
        // word; the two it sends today are said in the reader's language, and one this page has
        // never heard of is shown as it came.
        var unitWord = function (u, fallback) {
          var code = u || fallback;
          if (code === 'game-hours') return T('pl.loot-zones.unit.gameTime', 'game time');
          if (code === 'game-hours-per-real-hour') return T('pl.loot-zones.unit.gameHoursPerHour', 'game hours per real hour');
          return code;
        };
        meta.push(T('pl.loot-zones.zone.clockNow', 'The game says it is {t} ({unit}){speed}.', {
          t: gameClockText(pat.clock.hour),
          unit: unitWord(pat.clock.unit, 'game-hours'),
          speed: pat.clock.speed != null
            ? T('pl.loot-zones.zone.clockSpeed', ', running at {n} {unit}',
              { n: pat.clock.speed, unit: unitWord(pat.clock.speedUnit, 'game-hours-per-real-hour') })
            : '',
        }));
      }
    }

    var when = (c.rotation === 'time') ? scheduleBlock(z, st) : null;

    // The zone's OWN guards, or the page's default. Asking for its own copies the current default
    // into it — an owner starts from what they already had, not from the shipped values — and giving
    // it up removes the block, which is what makes "falls back to the default" true rather than a
    // sentence about it.
    // ⚠ ONE PLACE. A zone used to fall back to a page-wide default unless it was switched to settings
    // of its own, which put the same controls on the screen twice. A zone with no settings of its own
    // now starts from a copy of that default — exactly what it was already following, so nothing about
    // it changes — and the zone is the only place they are edited.
    if (!z.sentries) z.sentries = JSON.parse(JSON.stringify(c.sentries || {}));
    // How busy the zone is follows the same rule, and for the same reason: one place to edit it, and
    // a zone that has never been opened starts from a copy of exactly what it was already following.
    if (!z.activity) z.activity = JSON.parse(JSON.stringify(c.activity || {}));
    // `set` travels in because the RECTANGLE is what decides whether the bridge will sweep this zone
    // at all, and it is known from the set's own `Zones.json` with the server stopped.
    // ⚠ The SCOPE is the zone's id and not its name: a name is typed, so keying a fold on it moves
    // the fold's identity mid-edit, and two zones sharing a name would share their folds.
    env.hintScope = 'z:' + z.id;
    var where = h('div', { class: 'lz-when' },
      [h('h4', { class: 'lz-group' }, T('pl.loot-zones.area.title', 'Where this zone is'))]
        .concat(areaBlock(z, set, pat)).concat(areaExtras(z, set)));
    // The place the area holds decides what "Keep sentries out" may mean here; see `guardPlace`.
    var placeNow = ovOf(z);
    env.guardPlace = placeNow ? placeNow.place : null;
    var guards;
    try {
      guards = h('div', { class: 'lz-when' },
        [variantBaseNote(z)].concat(zoneWarnNotes(z, null)).concat(guardControls(z.sentries, z.id, pat, zoneRectSource(z, set))));
    } finally { env.guardPlace = null; }
    var busy = h('div', { class: 'lz-when' }, [
      h('h4', { class: 'lz-group' }, cardActivity()),
      /**
       * ⚠ **ONE SENTENCE STAYS AND THE PARAGRAPH FOLDS, BECAUSE TWO OF ITS FACTS DECIDE SOMETHING
       * AND THE REST EXPLAINS THEM.** What a reader has to know before touching the dial is that it
       * moves the GAME's own spawn plan rather than placing anything, and that it cannot fill an
       * empty server — one is why nobody has to be online, the other is why nothing appears when
       * nobody is. Folding those away leaves a percentage box with no subject.
       */
      h('p', { class: 'lz-lead' }, T('pl.loot-zones.card.activity.short',
        'Changes what spawns in your zone\'s places. Works offline, but cannot fill an empty server.')),
      why('busy:' + z.id, [T('pl.loot-zones.card.activity.lead',
        'Changes what spawns here, even offline. Spawns still need a player nearby.')]),
    ].concat(activitySummary(z, z.activity)).concat(activityControls(z.activity, z.id, activityInert(z))));
    env.hintScope = '';

    /**
     * ⚠ **A BUTTON THAT IS ABOUT TO BE REFUSED SAYS SO BEFORE IT IS PRESSED.** `/activate` refuses a
     * zone with no loot set and a zone the saved configuration has never heard of, both in perfectly
     * good sentences — but a sentence that arrives as a toast after a click is a sentence about
     * something that already happened. Both are decidable here.
     */
    var isNew = !!env.savedIds && env.savedIds.indexOf(String(z.id)) < 0;
    var onBlocked = c.enabled !== true
      ? T('pl.loot-zones.c.pluginOffTop', 'Loot Zones is switched off. Turn on "{control}" at the top of this page first.', { control: labMasterOn() })
      : !z.set
      ? T('pl.loot-zones.zone.blockedNoSet', 'Pick a loot set for this zone first.')
      : (isNew ? T('pl.loot-zones.zone.blockedNew', 'This zone is not on the server yet. Press {save}, then switch it on.', { save: labSave() }) : null);

    var actionsRow = h('div', { class: 'lz-actions' }, [
        h('button', {
          class: 'secondary', type: 'button',
          disabled: onBlocked ? '' : null,
          title: onBlocked || (env.unsaved ? T('pl.loot-zones.zone.onTitleUnsaved',
            'Switches on the saved settings, not this page\'s changes. Save first to include them.')
            : T('pl.loot-zones.zone.onTitle', 'Put this zone\'s loot on the server now')),
          onclick: function () {
            if (onBlocked) return;
            api('/activate', { method: 'POST', body: { id: z.id } }).then(function (r) {
              if (r && r.ok === false) SSA.toast(codedText(r.code ? { code: r.code, vars: r.vars } : null, r.why || T('pl.loot-zones.refused', 'Refused')));
              else if (r && r.unchanged) SSA.toast(T('pl.loot-zones.zone.alreadyOn', 'That one is already on'));
              else {
                SSA.toast(env.unsaved
                  ? T('pl.loot-zones.zone.onUnsaved', 'Switched on with the saved settings — this page\'s changes are not in it yet')
                  : T('pl.loot-zones.zone.on', 'Switched on'));
              }
              refresh();
            }).catch(failed(T('pl.loot-zones.fail.activate', 'Not switched on')));
          },
        }, [icon('play'), T('pl.loot-zones.zone.onButton', 'Switch this one on now')]),
        // Beside the button rather than in its tooltip: a reason nobody hovers over is a reason
        // nobody reads, and this is the one that answers "why does the button do nothing".
        onBlocked ? h('small', { class: 'lz-warn' }, onBlocked) : null,
        ((z.sentries || c.sentries || {}).mode !== 'leave') ? h('button', {
          class: 'secondary', type: 'button', onclick: function () {
            api('/guard-preview' + '?b=' + encodeURIComponent(JSON.stringify({ id: z.id }))).then(function (r) {
              if (r && r.error) return SSA.toast(r.error);
              var kindName = function (kind) {
                if (kind === 'sentry') return T('pl.loot-zones.kind.sentry', 'Deployed sentries');
                if (kind === 'mapsentry') return T('pl.loot-zones.kind.mapsentry', 'Fixed map sentries');
                if (kind === 'puppet') return T('pl.loot-zones.kind.puppet', 'Puppets (zombies)');
                return kind;
              };
              // ⚠ BEFORE the counts, because it decides what they mean. A survey taken with
              // nobody in the zone reports zero of everything on a base full of sentries.
              var nobody = r.playersKnown === true && r.playersOnline === 0;
              var lines = (r.kinds || []).map(function (k) {
                var who = kindName(k.kind);
                if (k.error) return T('pl.loot-zones.preview.error', '{who}: {why}', { who: who, why: k.error });
                return T('pl.loot-zones.preview.line',
                  '{who}: {inside} inside this zone, {found} found in total; those outside are left alone',
                  { who: who, inside: k.inside, found: k.found })
                  + (k.stowed ? T('pl.loot-zones.preview.stowed', '. {n} of those inside are already put away', { n: k.stowed }) : '')
                  // A fixed sentry is put away, which has its own switch; the removal switch the
                  // preview reports on does not decide it.
                  + (k.kind === 'mapsentry'
                    ? (r.stow && r.stow.allowed ? ''
                      // ⚠ **"Remove from the world" IS THE CARD; "Removal" IS A GROUP INSIDE IT.**
                      // Its two siblings in `guardLimits` name the card correctly and this one named
                      // the heading, so one bridge card had two names on one page — and eighteen
                      // translations carried the wrong one.
                      : T('pl.loot-zones.preview.noStow',
                        '. Turn on "Put fixed map sentries away instead of removing them" first'))
                    : (k.allowed ? '' : T('pl.loot-zones.preview.noRemove', '. The bridge will not remove this kind yet')))
                  // ⚠ THE SENTENCE THAT WAS IMPOSSIBLE BEFORE. This button used to survey only the
                  // kinds already ticked, so the kind an owner had NOT chosen — which is the one
                  // they need to hear about — could never be reported. A naval base carries fixed
                  // emplacements and no deployed sentries at all.
                  + (k.inside > 0 && !k.ticked
                    ? T('pl.loot-zones.preview.notTicked', '. ⚠ This zone is not set to clear these — switch on "{switch}".',
                      { switch: k.kind === 'puppet' ? labZombiesOut() : labSentriesOut() })
                    : '')
                  // ⚠ "THERE ARE NONE" IS A CLAIM ABOUT THE WORLD, and with nobody in the zone
                  // the world has not been asked. SCUM only puts sentries, NPCs, animals and
                  // puppets in around a player, so on a quiet server every kind reads zero on a
                  // base full of them.
                  + (k.inside === 0 && k.ticked && !nobody
                    ? T('pl.loot-zones.preview.none', '. This zone is set to clear that kind and there are none.') : '');
              });
              // Built as nodes, never as a string: a string body goes through innerHTML, and this
              // text is the bridge's own words rather than ours.
              SSA.modal({
                title: T('pl.loot-zones.preview.title', 'What is in this zone'),
                body: h('div', { class: 'lz-lines' }, [
                  nobody ? h('p', { class: 'lz-note wait' }, T('pl.loot-zones.preview.nobody',
                    'Nobody is online, so nothing has spawned yet. Ask again with someone inside.')) : null,
                  r.playersKnown === false ? h('p', { class: 'lz-note wait' }, T('pl.loot-zones.preview.unknown',
                    'Player positions unreadable, so a zero below may mean nobody was near.')) : null,
                ].concat(lines.length
                  ? lines.map(function (t) { return h('p', {}, t); })
                  : [h('p', {}, nobody ? T('pl.loot-zones.preview.emptyWorld', 'Nothing was in the world to find.')
                    : T('pl.loot-zones.preview.nothing', 'Nothing found.'))])),
              });
            }).catch(failed(T('pl.loot-zones.fail.look', 'Could not look')));
          },
        }, [icon('eye'), labWhatIsIn()]) : null,
      ]);
    var general = generalSection(z, i, c, sets, st, {
      meta: meta.length ? withAgo(meta.join(' '), agoNow) : null,
      notes: zoneNotes.length ? h('div', { class: 'lz-live' }, zoneNotes) : null,
      life: (function () { var ls = guarding ? lifeStatus(pat) : []; return ls.length ? h('div', { class: 'lz-live' }, ls) : null; })(),
      when: when,
      actions: actionsRow,
    });
    return { live: live, general: general, where: where, guards: guards, busy: busy };
  }

  (window.LZParts = window.LZParts || {}).zone = {
    give: function (env) {
      env.duplicateZone = duplicateZone; env.zoneParts = zoneParts; env.zoneRectSource = zoneRectSource;
    },
    take: function (e) {
      env = e; AGO_MARK = env.AGO_MARK; activityControls = env.activityControls;
      activityInert = env.activityInert; activitySummary = env.activitySummary; api = env.api;
      areaExtras = env.areaExtras; cardActivity = env.cardActivity; cardBridge = env.cardBridge;
      codedText = env.codedText; coordIn = env.coordIn; failed = env.failed; gameClockText = env.gameClockText;
      generalSection = env.generalSection; guardControls = env.guardControls; guardNum = env.guardNum; h = env.h;
      icon = env.icon; labMasterOn = env.labMasterOn; labSave = env.labSave; labSentriesOut = env.labSentriesOut;
      labWhatIsIn = env.labWhatIsIn; labZombiesOut = env.labZombiesOut; markDirty = env.markDirty;
      metres = env.metres; nDays = env.nDays; nHours = env.nHours; nSeconds = env.nSeconds; note = env.note;
      noteRoute = env.noteRoute; numIn = env.numIn; ovOf = env.ovOf; refresh = env.refresh;
      refusalText = env.refusalText; render = env.render; row = env.row; scheduleBlock = env.scheduleBlock;
      sel = env.sel; state = env.state; takePlayerPosition = env.takePlayerPosition;
      variantBaseNote = env.variantBaseNote; why = env.why; withAgo = env.withAgo; zoneWarnNotes = env.zoneWarnNotes;
    },
  };
})();
