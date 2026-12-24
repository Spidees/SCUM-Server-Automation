/* Loot Zones — admin tab, the little controls: switches, boxes, rows, notes and cards.
 * plugin.js loads this file beside itself and links it once: the names below are its own functions
 * and those of the other files, the same objects; `env.<name>` is a variable plugin.js owns. */
(function () {
  'use strict';
  var env;
  var T = SSA.t;
  var api, h, icon, openHints, openMore, typed;

  // ── little controls ────────────────────────────────────────────────────────────────────────────
  /**
   * The panel's own switch.
   *
   * ⚠ It used to be `.lz-tg`, whose whole `on` state was `background: var(--accent)` — a token the
   * panel does not define, so the declaration never applied and a switch that was ON looked exactly
   * like a switch that was OFF. Every "this is enabled" on this page was invisible.
   *
   * `.switch` is a real checkbox underneath, so it keeps the keyboard, the label and the form
   * semantics that a `<button><span></span></button>` had none of.
   */
  function toggle(v, on, label) {
    // ⚠ **THE ATTRIBUTE AS WELL AS THE PROPERTY, OR A ROW CANNOT TELL ON FROM OFF.** `SSA.table`
    // keeps a row whose markup comes out the same as before, and `.checked` is not in the markup: so
    // "Put in the rotation" over five ticked zones changed the five zones and the figure above the
    // list, and left all five switches drawn OFF, because every row's HTML was byte for byte the
    // row it had been. Measured with real input on the owner's 69 zones before this line existed.
    var box = h('input', v ? { type: 'checkbox', checked: '' } : { type: 'checkbox' });
    box.checked = !!v;
    box.addEventListener('change', function () { on(box.checked); });
    return h('label', { class: 'switch' }, [box, label ? h('span', {}, label) : null]);
  }
  function txt(v, ph, on, cls) {
    var i = h('input', { class: cls || 'lz-in', type: 'text', value: v == null ? '' : String(v), placeholder: ph || '' });
    i.addEventListener('change', function () { on(i.value); });
    return typed(i);
  }
  function area(v, on) {
    var t = h('textarea', { class: 'lz-in lz-area', rows: '2' }, v == null ? '' : String(v));
    t.addEventListener('change', function () { on(t.value); });
    return typed(t);
  }
  function num(v, on, min, max) {
    var i = h('input', { class: 'lz-in lz-num', type: 'number', value: v == null ? '' : String(v) });
    if (min != null) i.min = String(min);
    if (max != null) i.max = String(max);
    // ⚠ `Number('')` IS 0. An emptied box is somebody deleting a figure, not somebody choosing
    // zero, and writing the zero is how a coordinate field becomes "aimed at the origin" — a
    // defect this tree has already paid for once on the admin console's own builder.
    i.addEventListener('change', function () {
      if (i.value === '' || !isFinite(Number(i.value))) return;
      on(Number(i.value));
    });
    return typed(i);
  }
  /**
   * A number shown in the unit a person thinks in, with that unit written beside the box.
   *
   * ⚠ **WHAT IS STORED KEEPS ITS OWN UNIT.** Distances are saved in centimetres and durations in
   * seconds, as every configuration already written has them, so `scale` converts on the way to the
   * screen and back. A box nobody touched writes nothing, so opening and saving the page never
   * rewrites a stored value.
   */
  function numIn(v, on, min, max, unit, scale, off) {
    var k = scale || 1;
    var shown = (v == null || v === '') ? '' : String(Math.round((Number(v) / k) * 100) / 100);
    var i = typed(h('input', { class: 'lz-in lz-num', type: 'number', step: 'any', value: shown }));
    if (min != null) i.min = String(min);
    if (max != null) i.max = String(max);
    // ⚠ **`off` IS ONLY EVER A PROVEN FACT ABOUT THE GAME, NEVER AN ABSENT READING.** Every caller
    // that passes it passes a confirmed verdict and nothing else, so a bridge that could not answer
    // leaves the box exactly as editable as a stopped server does — the whole page stays configurable
    // with nothing running, and only a number the game itself has made inert is taken away. The
    // reason travels beside it, or this is a control that stopped working with no explanation.
    if (off) { i.disabled = true; i.setAttribute('aria-disabled', 'true'); }
    i.addEventListener('change', function () {
      if (i.value === '' || !isFinite(Number(i.value))) return;
      on(Math.round(Number(i.value) * k));
    });
    // A unit given as a function of the number is said in that number's form ("1 zone", "2 zóny").
    var word = function () { return typeof unit === 'function' ? unit(i.value === '' ? 2 : Number(i.value)) : unit; };
    var u = unit ? h('small', { class: 'lz-unit' }, word()) : null;
    if (u && typeof unit === 'function') i.addEventListener('input', function () { u.textContent = word(); });
    return h('span', { class: 'lz-unitbox' }, [i, u]);
  }
  /** The unit words beside number boxes, each in the form its number needs. */
  var units = {
    seconds: function (n) { return n === 1 ? T('pl.loot-zones.unit.seconds.one', 'second', { n: n }) : T('pl.loot-zones.unit.seconds', 'seconds', { n: n }); },
    minutes: function (n) { return n === 1 ? T('pl.loot-zones.unit.minutes.one', 'minute', { n: n }) : T('pl.loot-zones.unit.minutes', 'minutes', { n: n }); },
    guards: function (n) { return n === 1 ? T('pl.loot-zones.unit.guards.one', 'guard', { n: n }) : T('pl.loot-zones.unit.guards', 'guards', { n: n }); },
    places: function (n) { return n === 1 ? T('pl.loot-zones.unit.places.one', 'place', { n: n }) : T('pl.loot-zones.unit.places', 'places', { n: n }); },
    zones: function (n) { return n === 1 ? T('pl.loot-zones.unit.zones.one', 'zone', { n: n }) : T('pl.loot-zones.unit.zones', 'zones', { n: n }); },
    gameHours: function (n) { return n === 1 ? T('pl.loot-zones.unit.gameHours.one', 'game hour', { n: n }) : T('pl.loot-zones.unit.gameHours', 'game hours', { n: n }); },
  };
  var M = 100;      // centimetres in a metre
  var MIN = 60;     // seconds in a minute

  /**
   * The game's colour is four numbers from 0 to 1; a person picks a colour and an opacity. A value
   * over 1 is a configuration written against the old 0..255 shape and is read as what it meant.
   */
  function colourIn(col, onChange) {
    var to255 = function (v, d) { var n = (v == null ? d : Number(v)); if (!(n >= 0)) n = d; if (n > 1) n = n / 255; return Math.round(Math.max(0, Math.min(1, n)) * 255); };
    var hex = '#' + [to255(col.r, 1), to255(col.g, 0.64), to255(col.b, 0.1)]
      .map(function (n) { return ('0' + n.toString(16)).slice(-2); }).join('');
    var pick = h('input', { class: 'lz-in lz-colour', type: 'color', value: hex });
    pick.addEventListener('change', function () {
      var v = pick.value;
      col.r = Math.round(parseInt(v.slice(1, 3), 16) / 255 * 1000) / 1000;
      col.g = Math.round(parseInt(v.slice(3, 5), 16) / 255 * 1000) / 1000;
      col.b = Math.round(parseInt(v.slice(5, 7), 16) / 255 * 1000) / 1000;
      onChange();
    });
    var a = col.a == null ? 1 : Number(col.a);
    if (a > 1) a = a / 255;
    var op = h('input', { class: 'lz-in lz-num', type: 'number', min: '0', max: '100', step: '1', value: String(Math.round(a * 100)) });
    op.addEventListener('change', function () {
      if (op.value === '' || !isFinite(Number(op.value))) return;
      col.a = Math.round(Math.max(0, Math.min(100, Number(op.value)))) / 100;
      onChange();
    });
    return h('div', { class: 'lz-routes' }, [pick, h('small', { 'data-fragment': '' }, T('pl.loot-zones.colour.opacity', 'Opacity')),
      h('span', { class: 'lz-unitbox' }, [op, h('small', { class: 'lz-unit' }, '%')])]);
  }

  /** `name` is for a dropdown that stands outside a labelled row: its options are its VALUE, and
   *  "Airfield" alone does not say what it chooses. */
  function sel(v, opts, on, name) {
    var s = h('select', name ? { class: 'lz-in', 'aria-label': name } : { class: 'lz-in' }, opts.map(function (o) {
      var e = h('option', { value: o[0] }, o[1]);
      if (String(o[0]) === String(v)) e.selected = true;
      return e;
    }));
    s.addEventListener('change', function () { on(s.value); });
    return s;
  }
  /** A choice that reads as a word rather than as a bare box. */
  function check(label, v, on) {
    var b = h('button', { class: 'lz-chk' + (v ? ' on' : ''), type: 'button' }, [icon(v ? 'check' : 'close'), h('span', {}, label)]);
    b.addEventListener('click', function () { on(!v); });
    return b;
  }
  function guardClasses() {
    if (env.classTable) return Promise.resolve(env.classTable);
    return api('/guard-classes').then(function (r) {
      env.classTable = (r && r.classes) ? r : { classes: {}, kinds: {} };
      return env.classTable;
    });
  }

  function canPick() {
    return typeof SSA.pickItem === 'function' && (!SSA.canPickItem || SSA.canPickItem());
  }



  /**
   * One settings row: the label, the sentence that explains it, and the control.
   *
   * The hint sits under the LABEL, which is where the panel's own settings screens put it. Under the
   * control it pushes the next row's control out of line with this one, and a column of controls
   * that does not line up is most of what "everything runs together" looks like.
   */
  // `fragment`: the label finishes the row above it ("but let it get this far out first"), so it opens
  // in lower case on purpose and says so to the render check.
  /** The row's label is the control's NAME too: a dropdown reading only its value ("Airfield")
   *  says nothing about what it chooses to a screen reader. */
  function nameCtl(ctl, label) {
    if (typeof label !== 'string' || !label || !ctl || !ctl.tagName) return;
    var f = /^(SELECT|INPUT|TEXTAREA)$/.test(ctl.tagName) ? ctl : (ctl.querySelector ? ctl.querySelector('select') : null);
    if (f && !f.getAttribute('aria-label') && !f.id) f.setAttribute('aria-label', label);
  }
  function row(label, control, hint, fragment) {
    nameCtl(control, label);
    // The explanation is one click away rather than always open: a page where every control carries a
    // paragraph is a page nobody can find a control on. The label plus the zone it belongs to is the
    // key, so it stays open across the redraws a change causes and does NOT open the same paragraph
    // on every other zone, which is what keying on the label alone did.
    var key = env.hintScope + '|' + label;
    var tag = h('label', fragment ? { 'data-fragment': '' } : {}, [label]);
    var node = h('div', { class: 'lz-row' }, [tag, h('div', { class: 'lz-ctl' }, [control])]);
    if (!hint) return node;
    /**
     * ⚠ **OPENING AN EXPLANATION USED TO REBUILD THE WHOLE TAB.** It is the most-pressed control on
     * this page and it changes exactly one paragraph, so a full redraw for it threw away the
     * reader's scroll position and every open dropdown to answer "what does this do?".
     *
     * The paragraph is APPENDED rather than inserted in the middle, and that is safe rather than
     * sloppy: `.lz-row` is a grid and `.lz-hint` names `grid-area: desc`, in both the wide and the
     * narrow layout — so where it sits in the markup decides nothing about where it is drawn.
     */
    var live = null;
    var q = h('button', { class: 'lz-q', type: 'button' }, '?');
    var paint = function () {
      var open = !!openHints[key];
      q.className = 'lz-q' + (open ? ' on' : '');
      q.setAttribute('title', open ? T('pl.loot-zones.hint.hide', 'Hide the explanation')
        : T('pl.loot-zones.hint.show', 'What does this do?'));
      if (open && !live) { live = h('p', { class: 'lz-hint' }, hint); node.appendChild(live); }
      else if (!open && live) { node.removeChild(live); live = null; }
    };
    q.addEventListener('click', function () { openHints[key] = !openHints[key]; paint(); });
    tag.appendChild(q);
    paint();
    return node;
  }
  /**
   * Rows an owner rarely needs, folded under one line that stays open across redraws once opened.
   *
   * `openAt` is what it opens on the FIRST visit, and it exists for one case: a fold whose contents
   * are the reason this row is different from its neighbours. A guard that does not follow its zone
   * is exactly that, and leaving the difference behind a click is leaving an owner to hunt for the
   * thing the block was built to show. A viewer who shuts it keeps it shut — `openMore` is only
   * written by the toggle, so a decision beats a default and absent is not the same as false.
   */
  function more(key, title, kids, openAt) {
    var d = h('details', { class: 'lz-more' }, [h('summary', {}, title)].concat(kids.filter(Boolean)));
    if (openMore[key] === undefined ? !!openAt : openMore[key]) d.open = true;
    d.addEventListener('toggle', function () { openMore[key] = d.open; });
    return d;
  }
  /**
   * A long explanation, one click below the control instead of in front of it: what decides
   * something stays visible (a label, a unit, a count, a warning), what merely explains folds in
   * here. Strings become paragraphs; nodes are taken as they are.
   */
  function why(key, kids, title) {
    var list = (kids || []).filter(Boolean).map(function (x) {
      return typeof x === 'string' ? h('p', { class: 'lz-lead' }, x) : x;
    });
    if (!list.length) return null;
    var d = more('why:' + key, title || T('pl.loot-zones.why', 'How this works'), list);
    d.className = 'lz-more lz-why';
    return d;
  }
  /**
   * A ⚠ sentence is a warning and stays on the screen; the rest of the list folds away. The test is
   * the sentence's own first character, never a second list of which strings are warnings.
   */
  function isWarn(s) { return String(s || '').charAt(0) === '⚠'; }
  /** '' is a plain fact and gets no wash, so 'good' / 'bad' / 'wait' keep their meaning. */
  function note(kind, text) { return h('div', { class: 'lz-note ' + (kind || 'flat') }, text); }
  /**
   * A section.
   *
   * `class="card lz-card"` — the panel's own box, which is what five of the other six plugins do and
   * what the panel's own comment asks for. Its ground, border, radius and padding are then the ones
   * every other box on the screen has, rather than a set of pixel values of this plugin's own that
   * came out a third tighter than everything around them.
   *
   * `lead` is one sentence saying what the section is for. A page of sections reads; a page of rows
   * does not.
   */
  function card(ico, title, lead, kids) {
    return h('section', { class: 'card lz-card' },
      [h('h3', { class: 'set-card-h' }, [icon(ico), title]), lead ? h('p', { class: 'lz-lead' }, lead) : null]
        .concat(kids.filter(Boolean)));
  }
  var metres = function (cm) { return Math.round((cm || 0) / 100); };

  (window.LZParts = window.LZParts || {}).controls = {
    give: function (env) {
      env.M = M; env.MIN = MIN; env.area = area; env.canPick = canPick; env.card = card; env.check = check;
      env.colourIn = colourIn; env.guardClasses = guardClasses; env.isWarn = isWarn; env.metres = metres;
      env.more = more; env.note = note; env.numIn = numIn; env.row = row; env.sel = sel; env.toggle = toggle;
      env.txt = txt; env.units = units; env.why = why;
    },
    take: function (e) {
      env = e; api = env.api; h = env.h; icon = env.icon; openHints = env.openHints;
      openMore = env.openMore; typed = env.typed;
    },
  };
})();
