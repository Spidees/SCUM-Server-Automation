/* Loot Zones — admin tab.
 *
 * Every control on this page is editable with the server stopped; the live half (what the game
 * currently holds) is drawn as a note beside them and never gates anything. That is the rule the
 * whole plugin section of this product follows: an owner sets a server up before they start it.
 *
 * Where a control needs something switched on in the bridge that no plugin may ask for on an
 * owner's behalf, this page names that switch by its own label — the words on the card they have to
 * go and find — rather than saying the feature is unavailable.
 *
 * Every word an admin reads on this page goes through the panel's translator, with the English
 * written beside the key at the call site: a language nobody has translated yet renders exactly
 * what it renders today. What is NOT translated is what leaves this page — a zone's name, a message
 * template and its {tokens}, a loot set's folder name, a game class — because those are values the
 * server and the game read back.
 */
(function () {
  'use strict';

  // The tab's screens live in the files beside this one, one file per part of the page. The tab is
  // drawn once all of them have loaded or failed; linkParts() below joins them.
  var partsLeft = 0, partsWaiting = [];
  function whenParts(fn) { if (partsLeft <= 0) fn(); else partsWaiting.push(fn); }
  (function () {
    var src = (document.currentScript && document.currentScript.src) || '';
    var m = /^(.*\/)[^/?#]*(\?[^#]*)?/.exec(src);
    if (!m) return;
    ['text.js', 'controls.js', 'messages.js', 'zone.js', 'guards.js', 'places.js', 'activity.js', 'page.js', 'journal.js', 'list.js', 'editor.js'].forEach(function (f) {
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
  var bindJournalSocket, cardActions, codedText, draw, humanMins, labDiscard, labReconcile, labSave, listChanged,
    messageTitle, nCharacters, nElsewhere, nPlaces, nPlans, note, openMixDialog, overviewNow, placeTable,
    refreshJournal, rerollConfirm, saveBarNode, snapDraft, syncDraft, variantName, why, withoutAgo, zoneName;

  /**
   * ⚠ **`apiClient()` TAKES NO ARGUMENT, AND PASSING ONE READ AS IF IT DID.** It captures whichever
   * plugin the SDK is loading right now and binds it for the life of the tab; the id written here
   * was silently dropped. Harmless today and a lie in the source, which is the shape that gets
   * copied into the next plugin and then into one where the two names differ.
   */
  var API = SSA.apiClient ? SSA.apiClient() : null;
  /**
   * The address of each screen of this tab: `#plugins/p/loot-zones/zone/<id>[/<section>]`,
   * `…/messages`, `…/settings`, and the plain page for the list. Every Edit, every zone name, the
   * zone-to-zone arrows and "All zones" are real links to these, so a middle click or ctrl click
   * opens that zone in a new tab, and Back walks back through what was opened.
   *
   * A manager older than the hook has no `SSA.route`: the links still carry an address (that panel
   * opens this plugin's first screen from it), a plain click still opens the zone in place, and
   * Back leaves the page as it always did.
   */
  var ROUTE = (SSA.route && typeof SSA.route.client === 'function') ? SSA.route.client() : null;
  var NEEDS = (SSA.bridgeNeeds && typeof SSA.bridgeNeeds.client === 'function') ? SSA.bridgeNeeds.client() : null;
  // Back and Forward inside this page, and an address followed while it is open, draw that screen.
  // The panel leaves the page itself alone for these (it used to open the whole plugin again).
  if (ROUTE) {
    ROUTE.onChange(function (sub) {
      applyRoute(sub);
      if (root && document.body.contains(root)) {
        render();
        try { if (root.scrollIntoView) root.scrollIntoView({ block: 'start' }); } catch (ignored) { /* detached */ }
      }
    });
  }
  var T = SSA.t;
  /**
   * WHERE THE BRIDGE'S SETTINGS REALLY ARE, IN THE PANEL'S OWN WORDS.
   *
   * ⚠ Two sentences on this page used to send an owner to "Settings → Bridge" and to "Settings,
   * Bridge, SSA Bridge card", and neither route has ever existed: Settings holds Manager, Discord,
   * Server, Frontend, Game Settings and Translations, and the bridge's module cards live under
   * Plugins on a tab called SSA Bridge. A route nobody can walk is worse than no route at all, and
   * translating one multiplies the wrong sentence by eighteen.
   *
   * So it is not written down here either. Both halves are looked up in the PANEL's own dictionary —
   * `nav.plugins` and `plugins.viewInGame` are the very keys the nav and the tab strip render
   * themselves from — which makes the sentence right in all nineteen languages and keeps it right on
   * the day somebody renames that tab. This plugin's own locale files carry `{where}` and no route.
   */
  function bridgeWhere() {
    return T('nav.plugins', 'Plugins') + ' → ' + T('plugins.viewInGame', 'SSA Bridge');
  }
  /**
   * A bridge switch's caption, in the words of the card an owner has to find. The panel draws its
   * bridge cards from its own `mod.<module>.<key>` and `modname.<module>.<module>` keys, so the same
   * keys give the same name here in every language; the bridge's English (from `/bridge-check`, or
   * the fallback beside each call) is used where the panel has no key.
   */
  function swName(module, key, english) {
    return T('mod.' + module + '.' + key, String(english || key));
  }
  function modName(module, english) {
    return T('modname.' + module + '.' + module, String(english || module));
  }
  function bridgeLabel(module, key, fallback) {
    var items = (state.bridge && state.bridge.items) || [];
    for (var i = 0; i < items.length; i++) {
      var x = items[i];
      if (x && x.module === module && x.key === key && x.label && x.label !== key) return swName(module, key, x.label);
    }
    return swName(module, key, fallback);
  }
  /** A `/bridge-check` item named for a reader: the module and the switch by name, never by id. */
  function itemMod(x) { return modName(String(x.module || ''), x.moduleName || x.module); }
  function itemSw(x) { return swName(String(x.module || ''), String(x.key || ''), x.label || x.key); }
  // What each switch is FOR, sent by the backend in English; the same sentences in the reader's language.
  var FOR_WHAT = {
    'Drawing the zone on the map': 'draw', 'Knowing who is near a zone': 'near', 'Keeping sentries out': 'sentries',
    'Keeping zombies out': 'zombies', 'Sending guards': 'guards', 'Guard hours on the game clock': 'hours',
    'Slowing the sentry respawn': 'respawn', 'On-screen messages': 'messages',
  };
  var FOR_WHAT_T = {
    draw: function () { return T('pl.loot-zones.for.draw', 'Drawing the zone on the map'); },
    near: function () { return T('pl.loot-zones.for.near', 'Knowing who is near a zone'); },
    sentries: function () { return T('pl.loot-zones.for.sentries', 'Keeping sentries out'); },
    zombies: function () { return T('pl.loot-zones.for.zombies', 'Keeping zombies out'); },
    guards: function () { return T('pl.loot-zones.for.guards', 'Sending guards'); },
    hours: function () { return T('pl.loot-zones.for.hours', 'Guard hours on the game clock'); },
    respawn: function () { return T('pl.loot-zones.for.respawn', 'Slowing the sentry respawn'); },
    messages: function () { return T('pl.loot-zones.for.messages', 'On-screen messages'); },
  };
  function itemFor(x) { var k = FOR_WHAT[String(x.forWhat || '')]; return k ? FOR_WHAT_T[k]() : String(x.forWhat || ''); }
  /**
   * ⚠ A BODY IS AN OBJECT, NEVER A STRING.
   *
   * The SDK stringifies an object body and sets `Content-Type: application/json` in the same breath
   * — and only in that branch. Hand it a string that has already been stringified and the branch is
   * skipped, the header never goes out, and `express.json()` parses nothing without one: the route
   * receives `{}`. A save then stores what was already there, answers with it, and the screen draws
   * that back over everything the owner just typed. Nothing fails and nothing is saved.
   *
   * The fallback below sets the header itself, which is why driving this through a fallback proves
   * nothing about the real path. Both take an object.
   */
  var api = function (p, opts) {
    var o = opts || {};
    if (API) return API(p, o);
    // The plugin's own routes are under /api/plugin-host/; /api/plugins/ is the plugin MANAGEMENT
    // surface and answers none of them.
    var url = '/api/plugin-host/loot-zones' + p;
    // Built rather than mutated: the request init is assembled in one place, and an assignment onto
    // an object that looks like a config root reads to the plugin checker as a setting being saved.
    var init = (o.body && typeof o.body === 'object')
      ? Object.assign({}, o, {
        headers: Object.assign({ 'Content-Type': 'application/json' }, o.headers || {}),
        body: JSON.stringify(o.body),
      })
      : Object.assign({}, o);
    return fetch(url, init).then(function (r) { return r.json(); }).catch(function () { return {}; });
  };

  // ⚠ `SSA.el`, and it is not a preference. There is no `SSA.h` on the SDK — this line read
  // `SSA.h || …` and therefore took its own fallback on every render this tab has ever done, which
  // is a second element helper living beside the real one and drifting from it for free.
  var h = SSA.el || function (t, a, c) {
    var e = document.createElement(t);
    if (a) Object.keys(a).forEach(function (k) {
      if (k === 'class') e.className = a[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), a[k]);
      else if (a[k] != null) e.setAttribute(k, a[k]);
    });
    (Array.isArray(c) ? c : [c]).forEach(function (x) {
      if (x == null || x === false) return;
      e.appendChild(typeof x === 'string' ? document.createTextNode(x) : x);
    });
    return e;
  };
  var icon = function (n) { return SSA.icon ? SSA.icon(n) : h('span', {}, ''); };

  var state = { cfg: null, sets: null, status: null, clock: null, bridge: null, activity: null };
  // Which explanations and which "More options" folds a viewer has opened. Per visit, never saved.
  var openHints = {};
  var openMore = {};
  // Whether the settings could be READ is UI state, not a setting — so it does not live on the
  // object the config lives on. Anything assigned there reads as something the backend ought to
  // know about, which is the same reading `unsaved` was moved out for.
  var broken = false;
  // Unsaved-ness is UI state, not a setting, so it does NOT live on the object the config lives on:
  // anything assigned there reads as a setting the backend ought to know about, and rightly so.
  var unsaved = false;
  // Which blocks a viewer has folded away. Per viewer and per visit, deliberately — it is not a
  // server setting and has no business being saved as one.
  var shut = {};
  /**
   * ── THE ZONE LIST'S OWN STATE, AND NONE OF IT IS A SETTING ─────────────────────────────────────
   *
   * A search box, which zones are ticked and whether the list is folded are all per viewer and per
   * visit. They never reach `state.cfg`: anything written there reads as something the backend ought
   * to store, and a filter somebody typed is not.
   *
   * ⚠ **A TICK IS KEYED ON THE ZONE'S ID AND NEVER ON ITS POSITION.** A zone moved up the list, a
   * zone removed or a copy inserted above it all change the index and none of them change what the
   * reader ticked — and acting on the wrong row here switches off somebody's live zone.
   */
  var zonePick = {};
  var root = null;
  var poll = null;
  /**
   * The ids of the zones the BACKEND last answered with, or `null` while that is unknown.
   *
   * ⚠ **"NOT SAVED YET" IS A REFUSAL THIS PAGE CAN SEE COMING.** `/activate` refuses a zone whose id
   * the saved configuration does not carry — *"this zone is not saved yet. Save, then switch it on"* —
   * which is exactly what a zone just added or just copied is. Knowing which ids are saved turns that
   * from a toast after a click into a sentence beside the button before one.
   */
  var savedIds = null;
  /** The save bar, so a change made inside a control the owner is still typing in can mark the page
   *  dirty without a redraw destroying the caret. */
  var saveBar = null;
  /**
   * Which zone the rows being built belong to, so two zones do not share one explanation.
   *
   * ⚠ `openHints` used to be keyed on the LABEL alone, and every zone draws the same labels — so
   * opening "Keep sentries out" on one zone opened the same paragraph on every zone on the page, and
   * closing it closed them all. Set around the block that builds a zone's rows and cleared after.
   */
  var hintScope = '';

  /**
   * The panel's page frame (`SSA.page`) where the manager has one: its tabs, status line, notices and
   * the save bar with Discard. `null` on an older manager, which keeps this tab's own frame.
   */
  var KIT = null;
  var kitCount = null;
  function kitDirty() { if (KIT) KIT.dirty(true); }
  function markDirty() { unsaved = true; kitDirty(); render(); }

  /* A redraw empties the root, so it keeps what a reader loses: half-typed text (marked unsaved on the first key),
     the scroll offset, and the caret of a field at the same place (fields only, never a button). */
  function scrollerOf(el) {
    for (var n = el && el.parentNode; n && n.nodeType === 1; n = n.parentNode) {
      var s = null;
      try { s = window.getComputedStyle(n); } catch (ignored) { return null; }
      if (s && /auto|scroll|overlay/.test(s.overflowY) && n.scrollHeight > n.clientHeight) return n;
    }
    return document.scrollingElement || document.documentElement;
  }

  function beforeRedraw() {
    if (!root) return null;
    var sc = scrollerOf(root);
    var keep = { sc: sc, top: sc ? sc.scrollTop : 0, f: null };
    var a = document.activeElement;
    if (!a || !root.contains(a) || !/^(?:INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return keep;
    var path = [];
    for (var n = a; n && n !== root; n = n.parentNode) {
      var p = n.parentNode;
      if (!p) return keep;
      path.unshift(Array.prototype.indexOf.call(p.children, n));
    }
    var f = { path: path, tag: a.tagName, type: a.getAttribute('type') || '', cls: a.className, s: null, e: null };
    // A number box and a colour box have no selection at all and throw when asked for one.
    try { f.s = a.selectionStart; f.e = a.selectionEnd; } catch (ignored) { /* not a text field */ }
    keep.f = f;
    return keep;
  }

  function afterRedraw(keep) {
    if (!keep || !root) return;
    var f = keep.f;
    if (f) {
      var n = root;
      for (var i = 0; i < f.path.length && n; i++) n = n.children[f.path[i]];
      // Every one of the four has to agree, or this is a different control wearing the same
      // position — which is the whole reason the rule is written as a match rather than a lookup.
      if (n && n.tagName === f.tag && (n.getAttribute('type') || '') === f.type && n.className === f.cls) {
        // `preventScroll`, or the browser's own scroll-into-view fights the offset put back below.
        try { n.focus({ preventScroll: true }); } catch (ignored) { try { n.focus(); } catch (e2) { /* gone */ } }
        if (f.s != null) { try { n.selectionStart = f.s; n.selectionEnd = f.e; } catch (ignored) { /* no selection */ } }
      }
    }
    if (keep.sc && keep.top) { try { keep.sc.scrollTop = keep.top; } catch (ignored) { /* detached */ } }
  }

  /**
   * Unsaved from the first keystroke, and NOT from the first blur.
   *
   * ⚠ It deliberately does not redraw and deliberately fires once: `dirtyOnly()` swaps the save bar
   * in place, and doing that on every character would be a node swap per keypress for no change.
   */
  function typed(el) {
    el.addEventListener('input', function () { if (!unsaved) dirtyOnly(); });
    return el;
  }

  /**
   * Mark the page unsaved WITHOUT redrawing it.
   *
   * For a change made from inside a control the owner still has the caret in — the token chips under
   * a message. A full redraw there destroys the textarea, the focus and the selection, which is the
   * `innerHTML =` lesson one control wide.
   */
  function dirtyOnly() {
    unsaved = true; kitDirty();
    if (KIT) return;
    if (!saveBar || !saveBar.parentNode) { render(); return; }
    var next = saveBarNode();
    saveBar.parentNode.replaceChild(next, saveBar);
    saveBar = next;
  }

  /**
   * A request that failed, in words. The SDK client REJECTS for a 404, a 500, an expired session and
   * a manager that has stopped, and a button whose promise has no `catch` then does nothing at all:
   * no toast, no change, nothing to act on.
   */
  function failed(what) {
    return function (err) {
      SSA.toast(T('pl.loot-zones.failed', '{what}: {why}', {
        what: what,
        why: (SSA.apiError ? SSA.apiError(err) : ((err && err.message) || T('pl.loot-zones.noAnswer', 'no answer'))),
      }));
    };
  }

  // With the panel's frame the save answers its bar (true, or `{ ok: false, error }` with the reason)
  // and the bar says "Saved"; on an older manager it says so in a toast.
  function save() {
    if (!state.cfg) return Promise.resolve(KIT ? { ok: false, error: { reason: T('pl.loot-zones.loading', 'Loading…') } } : undefined);
    syncDraft();
    // Never `enabled`: the panel's own switch above the tab owns it, and this copy may be older than its last click.
    var sent = Object.assign({}, state.cfg); delete sent.enabled;
    return api('/config', { method: 'POST', body: sent })
      .then(function (r) {
        if (!r || !r.config) {
          var whyNot = r && (r.code ? codedText({ code: r.code, vars: r.vars }, r.why || r.code) : (r.why || r.reason || r.error));
          if (KIT) return { ok: false, error: { reason: whyNot || T('pl.loot-zones.save.failed', 'Save failed') } };
          SSA.toast(whyNot
            ? T('pl.loot-zones.save.failedWhy', 'Save failed: {why}', { why: whyNot })
            : T('pl.loot-zones.save.failed', 'Save failed'));
          return;
        }
        state.cfg = r.config; unsaved = false;
        savedIds = (r.config.zones || []).map(function (z) { return String((z && z.id) || ''); });
        if ((r.warnings || []).length) r.warnings.forEach(function (w) { SSA.toast(w); });
        else if (!KIT) SSA.toast(T('pl.loot-zones.save.done', 'Saved'));
        render();
        return true;
      }, function (err) {
        if (KIT) return { ok: false, error: err };
        failed(T('pl.loot-zones.fail.save', 'Not saved'))(err);
      });
  }

  /**
   * Put everything back to the last save.
   *
   * ⚠ **NOTHING ON THIS PAGE COULD BE TAKEN BACK.** A zone removed, a guard removed, a message
   * rewritten — all of them live only in the browser until Save, and the only way out was to know
   * that and reload the page by hand. So the delete confirmations can now honestly say a removal is
   * undoable, which is what makes them safe to press.
   */
  function discard() {
    return Promise.resolve(SSA.confirm(T('pl.loot-zones.discard.confirm',
      'Throw away every change since the last save?\n\nThe server is not affected.'), { okLabel: labDiscard() }))
      .then(function (yes) {
        if (!yes) return null;
        unsaved = false;
        SSA.toast(T('pl.loot-zones.discard.done', 'Back to the saved settings'));
        return refresh();
      });
  }
  /** The frame's Discard: it has asked already, so this only goes back to what the server holds. */
  function discardKit() { unsaved = false; refresh(); }

  /**
   * Did this answer come from the plugin, or from `api()` giving up?
   *
   * `api()` turns any failed fetch into `{}` — which is TRUTHY, so "the backend never answered"
   * and "the backend answered with nothing" arrive here as the same value. They are opposites, and
   * telling them apart is the difference between a screen that says what is wrong and a blank tab.
   */
  var OWN_KEYS = ['enabled', 'rotation', 'zone', 'zones', 'messages', 'sentries', 'setsDir',
    'maxActive', 'minMinutesBetweenSwitches', 'chatChannel'];
  function looksLikeConfig(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    // The WEAKER claim on purpose. Asking for the newest keys turned a config from an older deployed
    // backend — an ordinary state while an update lands — into "this tab could not read its
    // settings", which is a different fault with a different fix. An empty object carries none of
    // these, and an empty object is exactly what `api()` makes of a fetch that failed.
    for (var i = 0; i < OWN_KEYS.length; i++) if (OWN_KEYS[i] in v) return true;
    return false;
  }

  /**
   * Which clock a window is read on. "From 20:00" means two different things and this page must
   * never leave which one to a guess.
   *
   * ⚠ ON ITS OWN, and never inside the `Promise.all` the page is drawn from. A backend deployed
   * before this route existed does not answer it, and an update lands in two steps — so folding it
   * in made the whole tab depend on it and report "could not read its own settings", which is a
   * different fault with a different fix. A nicety on one note may not be able to take a page down.
   */
  function refreshClock() {
    return Promise.resolve(api('/clock'))
      .then(function (r) { state.clock = (r && r.now) ? r : null; })
      .catch(function () { state.clock = null; });
  }

  /**
   * ⚠ **A RE-RENDER EMPTIES THE ROOT, AND AN INPUT COMMITS ON `change`.**
   *
   * So anything typed and not yet blurred is not in `state.cfg` and is destroyed by a redraw, along
   * with focus and the caret — and this page redraws on a 15-second poll. `unsaved` already protects
   * the CONFIG from being overwritten; it has to protect the DOM too, which it did not.
   *
   * Live status stops updating while there are unsaved edits. That is the right way round: the
   * status is a few seconds stale and the owner's half-typed message is not recoverable.
   */
  function refresh(opts) {
    var quiet = !!(opts && opts.quiet);
    // Never on its own. Folding the clock into the page's own load made the whole tab depend on a
    // route older backends do not have; giving it its own render made every refresh redraw twice.
    refreshClock();
    refreshBridge();
    refreshActivity();
    refreshPresets();
    // Only while the Activity screen is open: every other screen polls exactly what it did before.
    if (view === 'activity') refreshJournal();
    var reqs = [api('/config'), api('/sets'), api('/status')];
    // The shipped wording in every language, asked once: it changes only with the plugin.
    if (shippedByLang === undefined) reqs.push(api('/text-defaults').catch(function () { return null; }));
    return Promise.all(reqs).then(function (r) {
      if (r.length > 3) shippedByLang = (r[3] && r[3].byLang) || null;
      if (!unsaved) {
        /**
         * ⚠ **THE SAME CONFIGURATION IS KEPT AS THE SAME OBJECTS.** Every poll used to put a fresh
         * copy in place, while the controls on the page — left alone because nothing on it had
         * changed — still held the zones of the copy before. A change made in such a control went
         * into an object nothing saves, and the next redraw drew the setting back the way it was.
         */
        var got = looksLikeConfig(r[0]) ? r[0] : null;
        if (!(got && state.cfg && JSON.stringify(got) === JSON.stringify(state.cfg))) state.cfg = got;
        broken = !looksLikeConfig(r[0]);
      }
      // Taken on every answer, whether or not the screen is being written over: it is a reading of
      // what the SERVER holds, and it stays true while the page is edited. That is the point — a zone
      // added since is exactly a zone whose id is not in it.
      if (looksLikeConfig(r[0])) {
        savedIds = (r[0].zones || []).map(function (z) { return String((z && z.id) || ''); });
      }
      state.sets = r[1];
      state.status = r[2];
      // A poll redraws only when the page would come out DIFFERENT. It used to redraw the whole tab
      // every fifteen seconds whatever the answer was, which shut an open dropdown and repainted
      // every card under the reader on a page where nothing had moved.
      // The list's warnings, sectors and places come with the page rather than after it: a column
      // that fills in a moment later is a page that redraws itself under the reader. Asked only
      // when the zones really changed, so an idle poll costs nothing here.
      return overviewNow().then(function () {
        if (!(quiet && unsaved)) render(quiet ? { ifChanged: true } : undefined);
      });
    }).catch(function () {
      broken = true;
      render();
    });
  }

  /**
   * What this configuration needs switched on in the bridge, and whether it is. On its own for the same
   * reason as the clock: a backend older than the route must not take the page down.
   */
  function refreshBridge() {
    var lang = typeof SSA.lang === 'function' ? SSA.lang() : '';
    return Promise.resolve(api('/bridge-check' + (lang ? '?lang=' + encodeURIComponent(lang) : '')))
      .then(function (r) { state.bridge = (r && Array.isArray(r.items)) ? r : null; })
      .catch(function () { state.bridge = null; });
  }

  /**
   * What the island's spawn plans look like, what each zone's rectangle covers and which plans this
   * plugin is holding. On its own for the same reason as the clock and the bridge check: a backend
   * older than the route does not answer it, and a nicety on one note may not take a page down.
   *
   * ⚠ **`null` HERE IS "NOBODY HAS ANSWERED YET", AND IT IS NOT `known: false`.** The route answers
   * `known: false` with a sentence of its own when the bridge could not be asked, which is a fact
   * worth printing; `api()` turns a failed fetch into `{}`, which carries no `known` at all and is
   * silence. The two are told apart here so the screen never prints an empty sentence.
   */
  function refreshActivity() {
    return Promise.resolve(api('/activity'))
      .then(function (r) { state.activity = (r && typeof r.known === 'boolean') ? r : null; })
      .catch(function () { state.activity = null; });
  }

  /**
   * Turn on, in the bridge, exactly the switches listed — after saying what each one does.
   *
   * The manager's own route, reached with the owner's session: `confirm: true` with the names shown
   * is what lets it switch on what a plugin may only name. Nothing here runs without the click.
   */
  function turnOnInBridge(items) {
    var lines = items.map(function (x) {
      return T('pl.loot-zones.bridge.line', '• {module} → {label}{warn}', {
        module: itemMod(x),
        label: itemSw(x),
        warn: x.danger ? T('pl.loot-zones.bridge.line.danger', '  (changes the running world)') : '',
      });
    });
    return Promise.resolve(SSA.confirm(T('pl.loot-zones.bridge.confirm',
      'Turn these on in the SSA Bridge?\n\n{lines}\n\nSwitch any off again in {where}.',
      { lines: lines.join('\n'), where: bridgeWhere() }), { okLabel: items.length === 1 ? T('pl.loot-zones.bridge.turnOnOne', 'Turn it on in the bridge') : T('pl.loot-zones.bridge.turnOnMany', 'Turn them on in the bridge') }))
      .then(function (yes) {
        if (!yes) return null;
        var only = items.map(function (x) { return x.module + '.' + x.key; });
        if (NEEDS) return NEEDS.apply({ confirm: true, only: only });
        return fetch('/api/plugins/loot-zones/bridge-needs/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirm: true, only: only }) }).then(function (r) { return r.json(); }).catch(function () { return null; });
      })
      .then(function (r) {
        if (r === null) return;
        if (!r || r.ok === false) {
          SSA.toast(r && r.error === 'bridge_ui_disabled'
            ? T('pl.loot-zones.bridge.uiDisabled', 'In-game control is switched off for this panel, so nothing was changed')
            : (r && r.error
              ? T('pl.loot-zones.bridge.changeFailedWhy', 'The bridge settings could not be changed ({why})', { why: r.error })
              : T('pl.loot-zones.bridge.changeFailed', 'The bridge settings could not be changed')));
          return;
        }
        var n = (r.applied || []).reduce(function (k, a) { return k + (a.keys || []).length; }, 0);
        SSA.toast(n
          ? (n === 1 ? T('pl.loot-zones.bridge.switched.one', 'Switched on {n} setting in the bridge', { n: n })
            : T('pl.loot-zones.bridge.switched', 'Switched on {n} settings in the bridge', { n: n }))
          : T('pl.loot-zones.bridge.nothingNeeded', 'Nothing needed changing'));
        refreshBridge().then(render);
      });
  }
  // Spawn code -> class path for the build this was packaged against, fetched once. A code that is
  // not in it is answered as not in it: the box stays typeable and nothing is guessed.
  var classTable = null;

  // The shipped wording of each message, which every player reads in their own language until the
  // owner changes it. Kept in step with the backend's DEFAULTS and its `pl.loot-zones.default.*`.
  // The same lines in every player language, from the backend (`/text-defaults`): `undefined` until
  // asked, `null` when the backend has none.
  var shippedByLang;
  var actorSoon = null;

  var addKind = 'npcs';
  var randomPick = 'zombie_safe';

  /**
   * ── WHAT THESE PLACES CAN ACTUALLY PRODUCE ───────────────────────────────────────────────────
   *
   * **A plan's chance decides how OFTEN the game rolls; the AMOUNT is on the encounter behind it**,
   * and a plan can be authored to make none. Driven on a dev server: one kind of place authors an
   * encounter whose base amount is zero, and at a hundred percent with a five-to-ten-second roll and
   * a player standing in it, about forty successful rolls over five minutes put nothing in the
   * world. The control group — the same place at 0% and then at 100% — gave nothing and then five
   * characters, so the dial does drive the game. It cannot conjure something out of a plan that
   * makes nothing, and a card reading "busier" over one of those is a promise with no symptom.
   *
   * ⚠ **THREE STATES, AND THEY LOOK DIFFERENT ON THE SCREEN.** *Can spawn* is a fact and carries the
   * number. *Makes nothing* is a fact and carries a refusal. *Could not be read* is NEITHER, carries
   * the bridge's own sentence, and — this is the half that matters — **leaves every control exactly
   * as it was**. Greying a dial out over a reading that failed is how "I could not find out" becomes
   * "the game does not have it", which is the one collapse this whole block exists to prevent.
   */
  function activityPlanBlock(cov, asking, scope) {
    var kinds = (cov && cov.kinds) || [];
    if (!kinds.length) return [];
    /**
     * ⚠ **THE LIST IS ONE LINE PER PLAN AND A ZONE COVERS SIX OF THEM, SO IT IS FOLDED.** The one
     * thing that has to be read before a dial is touched — every plan under this rectangle makes no
     * characters, so turning it up changes nothing — is a refusal and stays on the screen. The rest
     * is a reading, and a reading is what a fold is for.
     */
    var out = [];
    var no = kinds.filter(function (k) { return k.spawns === 'no'; });
    var unknown = kinds.filter(function (k) { return k.spawns !== 'no' && k.spawns !== 'yes'; });
    var yes = kinds.filter(function (k) { return k.spawns === 'yes'; });

    /**
     * One line per plan, because the owner is configuring a rectangle and the rectangle covers
     * several — and "two of these work and one does not" is a sentence a total cannot carry.
     * ⚠ `asset` is the GAME's own name for a plan and travels as a VALUE, never as a key.
     */
    out.push(h('ul', { class: 'lz-plan' }, kinds.map(function (k) {
      var what;
      if (k.spawns === 'yes') {
        what = k.maxBaseAmount != null
          ? T('pl.loot-zones.plan.makes', 'makes up to {n} each time a roll succeeds',
            { n: nCharacters(k.maxBaseAmount) })
          : T('pl.loot-zones.plan.makesSome', 'puts something in the world when a roll succeeds');
      } else if (k.spawns === 'no') {
        what = T('pl.loot-zones.plan.makesNothing',
          'makes no characters at all, however often it is rolled');
      } else {
        what = T('pl.loot-zones.plan.unknown', 'what it makes could not be read');
      }
      return h('li', { class: 'lz-plan-' + (k.spawns === 'yes' ? 'yes' : (k.spawns === 'no' ? 'no' : 'unsure')) }, [
        /**
         * ⚠ **A RAW GAME IDENTIFIER, DRAWN AS ONE RATHER THAN DRESSED UP AS A NAME.** This was
         * `<b>Enc_Puppets_Village</b>` — bold, where every other bold word on this page is
         * something a person wrote. There is nothing to resolve it with and that is a fact about
         * the product rather than a gap in this line: the payload carries no display name for a
         * spawn plan, and the manager's one resolver (`src/discord/items.js`, reached from here as
         * `SSA.itemInfo`) has never heard of an encounter class — the backend says so in its own
         * words where it builds these rows. Tidying it here would be a prefix-strip rule of this
         * file's own, and would turn a class into something that READS like the game's word for
         * the place while being nothing of the kind.
         *
         * So it is the code, in the panel's data face, with the sentence saying what it is.
         */
        h('code', { class: 'lz-code' }, String(k.asset || '')),
        ' — ' + T('pl.loot-zones.plan.isPlan', 'the game\'s own name for this spawn plan') + ', ',
        T('pl.loot-zones.plan.line', '{here} here, {what}.',
          { here: nPlaces(Number(k.here) || 0), what: what }),
        // ⚠ **THE BASE AMOUNT IS NOT THE WHOLE NUMBER**, and saying the first without the second is
        // how a screen is accurate and still wrong. Both are whole sentences of their own rather
        // than clauses glued onto the one above, and both are drawn only where the plan can spawn at
        // all — they say nothing about a plan that makes none.
        (k.spawns === 'yes' && Number(k.extraPerPlayer) > 0)
          ? ' ' + T('pl.loot-zones.plan.perPlayer', 'It adds {n} more for every player nearby.',
            { n: nCharacters(Number(k.extraPerPlayer)) })
          : null,
        // What the game then does with its own curve is not established, so this says that a curve
        // exists and claims no direction for it. A guess here would be this page inventing a number.
        (k.spawns === 'yes' && k.amountCurve === true)
          ? ' ' + T('pl.loot-zones.plan.curve',
            'The game also applies its own curve, so treat this as a starting figure.')
          : null,
        // The spill again, per plan rather than as one total: it is the honest cost of the setting
        // and it is a different number for each of these rows.
        (k.elsewhere == null || !k.elsewhere) ? null
          : ' ' + T('pl.loot-zones.plan.shared', 'Shared with {n} on the island.',
            { n: nElsewhere(Number(k.elsewhere)) }),
      ]);
    })));

    // The headline, and it is a REFUSAL rather than a note when every plan here is a confirmed zero:
    // nothing this setting can do will make that rectangle busier, and the backend leaves those
    // plans alone rather than writing a change that reads as success and does nothing.
    // ⚠ **THE WASH FOLLOWS WHAT THE ZONE ASKED FOR, THE SENTENCE DOES NOT.** The fact is worth
    // knowing before anybody touches a control, so it is on the screen whatever the mode says; the
    // RED is a refusal, and a zone set to leave the game alone has had nothing refused. An alarm on
    // a zone that asked for nothing is how a note like this stops being read at all.
    var loud = [];
    if (no.length && !yes.length && !unknown.length) {
      (asking ? loud : out).push(note(asking ? 'bad' : '', T('pl.loot-zones.plan.allZero',
        'Each plan here makes no characters: nothing here to turn up or down.')));
    } else if (no.length) {
      out.push(note('', T('pl.loot-zones.plan.someZero',
        '{n} here make no characters, so they are left alone: {list}. The rest change as asked.',
        { n: nPlans(no.length), list: no.map(function (k) { return k.asset; }).join(', ') })));
    }
    // ⚠ The bridge's OWN sentence, word for word and once per distinct reason — a reading that
    // failed is not a verdict, and re-wording it here is how a screen starts claiming one.
    var reasons = [];
    unknown.forEach(function (k) {
      var w = String(k.planWhy || '');
      if (w && reasons.indexOf(w) < 0) reasons.push(w);
    });
    if (unknown.length) {
      out.push(note('', T('pl.loot-zones.plan.unsure',
        '{n} could not be read and are changed as asked anyway. {why}',
        { n: nPlans(unknown.length), why: reasons.join(' ') })));
    }
    return loud.concat([why('plans:' + (scope || 'default'), out,
      T('pl.loot-zones.plan.fold', 'What these places can produce'))]);
  }

  /**
   * The rollup the CONTROLS read, and the only thing that may take one away.
   *
   * ⚠ It answers `true` for "confirmed inert" on one shape and one shape only: at least one plan
   * here, every one of them a confirmed `'no'`. An unreadable plan, an empty coverage, a bridge that
   * never answered and a server that is not running all leave it `false`, which is the direction
   * that keeps the page editable.
   */
  function activityInert(z) {
    var act = state.activity;
    if (!act || act.known !== true) return false;
    var zr = (act.zones || {})[String(z && z.id)];
    var kinds = (zr && zr.coverage && zr.coverage.kinds) || [];
    if (!kinds.length) return false;
    return kinds.every(function (k) { return k.spawns === 'no'; });
  }

  // ── the page ───────────────────────────────────────────────────────────────────────────────────
  /**
   * ⚠ `render()` EMPTIES THE ROOT BEFORE IT BUILDS ANYTHING, so anything it throws leaves a blank
   * tab — no error, no half-drawn form, nothing an owner can act on. That is what a report of "the
   * panel is empty" was, and a guard against the one cause found is not a guard against the next
   * one, so the whole of it is wrapped.
   */
  /**
   * `opts.ifChanged`: draw into a detached box first and compare it with what the last real draw
   * produced. Equal means nothing on the page would change, so the page is left exactly as it is —
   * same nodes, same open dropdown, same hover. Only `saveBar` is written by `draw()` from outside
   * the box, so it is put back after the trial draw.
   *
   * ⚠ **AND WHAT DIFFERS IS PATCHED, NOT REDRAWN.** "Equal or redraw everything" redrew the whole tab
   * for every poll whose status had moved — a post held, a guard sent, one zone's session — and for
   * every tick, switch and filter in the list. Measured with real input on the owner's 69 zones and
   * 305 variants: 130 to 180 nodes thrown away and rebuilt per press, and an idle poll replacing 182
   * of them under the reader, which is the open dropdown that shuts and the press that lands on a
   * node that is no longer there. `lastTree` is a detached copy of what the last draw produced,
   * before the panel enhanced anything in it; the trial draw is compared with it element by element
   * (`diffInto`), and only the elements that really differ are swapped in. The zone table is never
   * part of either: a draw holds a placeholder for it (`placeTable`).
   */
  // ══ THE FOUR SCREENS, THE HEADER ABOVE THEM, AND THE ACTIVITY SCREEN ════════════════════════════
  /**
   * THE SCREEN NAMES, IN ONE PLACE, BECAUSE SENTENCES POINT AT THEM.
   *
   * "Change it under Settings and actions", the first-run note and the Activity screen's own lines
   * all name a screen this tab really has. A route written out a second time is a route free to be
   * wrong, so the tabs and every sentence that points at one read the SAME key.
   */
  function navLabels() {
    return {
      zones: T('pl.loot-zones.nav.zonesName', 'Zones'),
      messages: T('pl.loot-zones.nav.messages', 'Messages'),
      settings: T('pl.loot-zones.nav.settings', 'Settings and actions'),
      activity: T('pl.loot-zones.nav.activity', 'Activity'),
    };
  }

  // ── the Activity screen ─────────────────────────────────────────────────────────────────────────
  /**
   * `null` while nobody has answered, `{ err }` when the request failed, the backend's answer
   * otherwise. Asked only while the Activity screen is open, so the other screens' poll is unchanged.
   */
  var journal = null;
  var journalAsking = false;
  var journalSocket = false;
  var journalTimer = null;

  var lastTree = null;
  // The configuration object the last full draw was made from. A different one (a save, a discard, a
  // poll that brought back somebody else's change) is always a full draw: every control on the page
  // holds the objects it was drawn with.
  var drawnCfg = null;
  // ══ THE TAB AS AN OWNER WITH A HUNDRED ZONES MEETS IT ════════════════════════════════════════════
  /**
   * ⚠ **EVERY ZONE USED TO BE A FULL SETTINGS SCREEN, ONE UNDER THE OTHER.** With 69 zones that was
   * sixty-nine copies of the guard section to scroll past, variants only in `config.json`, and no way
   * to see at a glance which zone was where, what it ran tonight or what was wrong with it. The
   * owner's verdict was that the plugin could not be configured; the screen is now three things:
   *
   *   · the LIST — one compact row per zone (name, sector, area, what this session runs, warnings,
   *     on/off), with search, filters, sort, paging and ticks for bulk actions;
   *   · the EDITOR — one zone at a time, its settings split into General, Area, Guards, How busy and
   *     Variants, with the next and previous zone one press away;
   *   · the VARIANTS — per zone, in the tab, built from presets or by hand, each one an override of
   *     the zone's own guard settings with every field saying whether it is its own or inherited.
   *
   * Which view is showing is the viewer's own and never a setting.
   */
  var view = 'zones';          // 'zones' | 'messages' | 'settings'
  var editId = null;           // the zone open in the editor, by ID (never by position)
  var editTab = 'general';     // 'general' | 'area' | 'guards' | 'busy' | 'variants'
  var editVariant = null;      // the variant open below the variant list, by index
  var listFilter = { sector: '', place: '', show: 'all' };
  var zoneTable = null;
  var presets = null;          // GET /presets, once
  var areaMargin = 30;         // metres, the "grow the set's box" control's own number
  var areaShape = 'rect';
  // While `render({ ifChanged })` draws into a scratch element to compare, nothing may be MOVED out
  // of the live page: the zone table is one element kept across draws, so the probe gets a copy.
  var drawingProbe = false;

  function zoneById(id) {
    var c = state.cfg;
    return ((c && c.zones) || []).filter(function (x) { return x && String(x.id) === String(id); })[0] || null;
  }
  function isPlainObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  /** The backend's own merge, key by key: `stored` wins where it has the key, `defaults` fills the rest. */
  function mergeKeys(stored, defaults) {
    var out = isPlainObj(defaults) ? clone(defaults) : {};
    if (!isPlainObj(stored)) return out;
    Object.keys(stored).forEach(function (k) {
      var v = stored[k];
      out[k] = (isPlainObj(v) && isPlainObj(out[k])) ? mergeKeys(v, out[k]) : clone(v);
    });
    return out;
  }

  function refreshPresets() {
    if (presets) return Promise.resolve(presets);
    return Promise.resolve(api('/presets')).then(function (r) {
      if (r && Array.isArray(r.presets)) presets = r;
      return presets;
    }).catch(function () { return null; });
  }

  function byWord(by) {
    if (by === 'schedule') return T('pl.loot-zones.j.by.schedule', 'by the schedule');
    if (by === 'restart') return T('pl.loot-zones.j.by.restart', 'by the restart rotation');
    if (by === 'boot') return T('pl.loot-zones.j.by.boot', 'again after a manager restart');
    return T('pl.loot-zones.j.by.owner', 'by hand');
  }
  function jWhy(e) {
    if (e.why == null || e.why === '') return '';
    return codedText(e.whyCode, String(e.why));
  }
  /** One entry, as a sentence in the reader's language. The bridge's own words travel as a value. */
  function journalText(e) {
    var n = Number(e.n) || 0;
    var why = jWhy(e);
    switch (e.kind) {
      case 'on':
        if (e.ok === false) return T('pl.loot-zones.j.onFailed', 'Not switched on: {why}', { why: why });
        return T('pl.loot-zones.j.on', 'Switched on {by}.', { by: byWord(e.by) })
          + (e.variant ? ' ' + T('pl.loot-zones.j.onVariant', 'Variant: {label}.', { label: e.variant }) : '')
          + (e.drawn === false ? ' ' + T('pl.loot-zones.j.onNotDrawn', 'The rectangle waits: {why}', { why: why }) : '')
          + (e.drawnBy === 'save' ? ' ' + T('pl.loot-zones.j.onSave', 'The rectangle is in the save; players see it at the next start.') : '');
      case 'off':
        return T('pl.loot-zones.j.off', 'Switched off {by}.', { by: byWord(e.by) })
          + (e.ok === false ? ' ' + T('pl.loot-zones.j.offStuck', 'The rectangle stays on the map until it can be removed: {why}', { why: why }) : '');
      case 'rotation':
        if (e.ok === false) return T('pl.loot-zones.j.rotationFailed', 'The restart rotation could not switch: {why}', { why: why });
        return e.pick === 'random'
          ? T('pl.loot-zones.j.rotationRandom', 'The server stopped. The restart rotation picked this zone at random.')
          : T('pl.loot-zones.j.rotationOrder', 'The server stopped. The restart rotation took the next zone in turn.');
      case 'gap':
        return T('pl.loot-zones.j.gap', 'A switch waited: at least {n} min between switches, because each one resets loot map-wide.', { n: Number(e.gap) || 0 });
      case 'refused':
        return T('pl.loot-zones.j.refused', 'A switch was refused: {why}', { why: why });
      case 'master':
        return e.on
          ? T('pl.loot-zones.j.masterOn', 'Loot Zones was switched on.')
          : T('pl.loot-zones.j.masterOff', 'Loot Zones was switched off. Spawn plans and the respawn delay were put back.')
            + (n ? ' ' + T('pl.loot-zones.j.masterGuards', 'Guards taken away: {n}.', { n: n }) : '')
            + (why ? ' ' + why : '');
      case 'variant':
        if (e.by === 'owner') {
          return T('pl.loot-zones.j.reroll', 'A new variant was picked by hand: {label}.', { label: variantName(e.label) })
            + (n ? ' ' + T('pl.loot-zones.j.rerollGuards', 'Guards of the old one taken away: {n}.', { n: n }) : '')
            + (why ? ' ' + why : '');
        }
        return e.by === 'restart'
          ? T('pl.loot-zones.j.variantRestart', 'Variant for the next session: {label}.', { label: variantName(e.label) })
          : T('pl.loot-zones.j.variantFirst', 'First variant picked: {label}.', { label: variantName(e.label) });
      case 'variants':
        return e.by === 'restart'
          ? T('pl.loot-zones.j.variantsRestart', 'Zones not live picked their variant for the next session: {n}.', { n: n })
          : T('pl.loot-zones.j.variantsFirst', 'Zones not live picked their first variant: {n}.', { n: n });
      case 'spawn':
        return T('pl.loot-zones.j.spawn', 'Guards sent: {n}. Places held: {held} of {posts}.', { n: n, held: Number(e.held) || 0, posts: Number(e.posts) || 0 });
      case 'despawn': {
        var parts = [];
        if (Number(e.stowed)) parts.push(T('pl.loot-zones.j.stowed', 'fixed sentries put away: {n}', { n: Number(e.stowed) }));
        if (Number(e.removed)) parts.push(T('pl.loot-zones.j.removedSentries', 'deployed sentries removed: {n}', { n: Number(e.removed) }));
        if (Number(e.puppets)) parts.push(T('pl.loot-zones.j.puppets', 'zombies removed: {n}', { n: Number(e.puppets) }));
        return T('pl.loot-zones.j.despawn', 'Kept out of the zone: {list}.', { list: parts.join(', ') });
      }
      case 'guardsAway': {
        var r = e.reason === 'off' ? T('pl.loot-zones.j.awayWhy.off', 'the zone was switched off')
          : (e.reason === 'asleep' ? T('pl.loot-zones.j.awayWhy.asleep', 'nobody was near')
            : (e.reason === 'reroll' ? T('pl.loot-zones.j.awayWhy.reroll', 'a new variant was picked')
              : (e.reason === 'master' ? T('pl.loot-zones.j.awayWhy.master', 'Loot Zones was switched off') : T('pl.loot-zones.j.awayWhy.misc', 'the zone asked for it'))));
        return T('pl.loot-zones.j.away', 'Guards taken away because {why}: {n}.', { why: r, n: n })
          + (e.ok === false && why ? ' ' + T('pl.loot-zones.j.awayLeft', 'Some stayed: {why}', { why: why }) : '');
      }
      case 'strayed':
        return T('pl.loot-zones.j.strayed', 'Guards walked out of the zone and were taken away: {n}.', { n: n });
      case 'refusal':
        return why;
      case 'reload':
        return e.ok === false
          ? T('pl.loot-zones.j.reloadFailed', 'Loot not reloaded: {why}', { why: why })
          : T('pl.loot-zones.j.reload', 'Loot reloaded on the running server.');
      case 'activity':
        return e.ok === false
          ? T('pl.loot-zones.j.activityFailed', '{asset} was not changed: {why}', { asset: e.asset || '', why: why })
          : T('pl.loot-zones.j.activity', '{asset} now spawns at {chance}% of its {base}%.', { asset: e.asset || '', chance: e.chance, base: e.base });
      case 'activityBack':
        return T('pl.loot-zones.j.activityBack', 'Spawn plans put back: {n}.', { n: n })
          + (Number(e.failed) ? ' ' + T('pl.loot-zones.j.activityBackFailed', 'Still changed: {n}. A server restart puts them back.', { n: Number(e.failed) }) : '');
      case 'respawn':
        if (e.ok === false) return T('pl.loot-zones.j.respawnFailed', 'The sentry respawn delay was not set: {why}', { why: why });
        return e.back
          ? T('pl.loot-zones.j.respawnBack', 'The sentry respawn delay was put back to {t}.', { t: humanMins((Number(e.seconds) || 0) / 60) })
          : T('pl.loot-zones.j.respawnSet', 'The sentry respawn delay is {t} for the whole island.', { t: humanMins((Number(e.seconds) || 0) / 60) });
      case 'drawn':
        return e.drawnBy === 'save'
          ? T('pl.loot-zones.j.drawnSave', 'The rectangle was written into the save; players see it at the next start.')
          : T('pl.loot-zones.j.drawn', 'The rectangle is on the map now.');
      case 'leftover':
        return e.folder
          ? T('pl.loot-zones.j.leftoverFolder', 'A leftover loot folder was removed: {name}.', { name: e.folder })
          : T('pl.loot-zones.j.leftover', 'A leftover zone was taken off the map: {name}.', { name: (e.names || []).join(', ') });
      case 'message':
        return e.ok === false
          ? T('pl.loot-zones.j.messageFailed', 'Message "{title}" did not arrive: {why}', { title: messageTitle(e.which), why: why })
          : T('pl.loot-zones.j.message', 'Message "{title}" sent to the game.', { title: messageTitle(e.which) });
      default:
        return String(e.kind || '');
    }
  }
  function clockOf(ms) {
    var d = new Date(Number(ms) || 0);
    var hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    var now = new Date();
    if (d.toDateString() === now.toDateString()) return hm;
    return String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + ' ' + hm;
  }
  function liveIdsOf(st) {
    var out = {};
    ((st && st.active) || []).forEach(function (a) { out[String(a.id)] = a; });
    return out;
  }
  // A switched-on zone reads "live" only while Loot Zones is on and the server runs; otherwise it says when.
  function liveBadge(a) {
    if (pluginOff()) return h('span', { class: 'lz-badge' }, T('pl.loot-zones.badge.held', 'on hold'));
    if ((state.status || {}).serverRunning === false) return h('span', { class: 'lz-badge' }, T('pl.loot-zones.badge.atStart', 'at start'));
    return h('span', { class: 'lz-badge on' }, a && a.drawn === false
      ? T('pl.loot-zones.badge.liveNotDrawn', 'live, not drawn') : T('pl.loot-zones.badge.live', 'live'));
  }
  /**
   * ── WHAT "IN ROTATION" DOES UNDER THE ROTATION THIS SERVER HAS, SAID WHERE IT IS PRESSED ──────
   *
   * The owner ticked many zones, pressed "Put in the rotation" and saw one zone live, and read that as
   * the bulk action failing. It was the rotation he had set: by hand, one zone at a time. Neither fact
   * was on the list — both sat under Settings and actions, inside a fold — so the list now says, next
   * to its figures and inside the bar the action is pressed in, which rotation this is, how many zones
   * can be live at once, and where that is changed. Nothing here changes either setting.
   */
  // Is the plugin switched off? The panel's own master row marks its workspace `is-off` the moment it is
  // flipped; the saved configuration answers where there is no such row, and after the next poll.
  function masterHolder() {
    var at = root || (KIT && KIT.body);
    return at && at.closest ? at.closest('[data-master="1"]') : null;
  }
  function pluginOff(c) {
    var ws = masterHolder();
    if (ws) return ws.classList.contains('is-off');
    c = c || state.cfg || {};
    return c.enabled === false;
  }
  function rotationNote(c, picked, plain, offSaid) {
    var n = Math.max(1, Math.round(Number(c.maxActive) || 1));
    var inRot = (c.zones || []).filter(function (z) { return z && z.enabled !== false; }).length;
    var parts = [];
    if (c.rotation === 'time') {
      parts.push(T('pl.loot-zones.rot.line.time', 'Rotation: on a schedule. A zone in rotation goes live while its times are open; at most {n} at once.', { n: n }));
      if (inRot > n) parts.push(T('pl.loot-zones.rot.line.over', '{k} zones are in rotation and only {n} can be live at once.', { k: inRot, n: n }));
    } else if (c.rotation === 'restart') {
      parts.push(T('pl.loot-zones.rot.line.restart', 'Rotation: one zone per server restart, chosen from the zones in rotation.'));
    } else {
      parts.push(T('pl.loot-zones.rot.line.manual', 'Rotation: by hand. A zone goes live only when you switch it on in its editor; at most {n} at once.', { n: n }));
      if (picked) parts.push(T('pl.loot-zones.rot.line.bulkManual', 'Putting zones in rotation does not switch them on while rotation is by hand.'));
    }
    // The master row's flip is mirrored into the page's copy at once, so the saved switch answers here.
    if (c.enabled === false && !offSaid) { // offSaid: an off notice is already drawn beside it
      parts.push(T('pl.loot-zones.rot.line.pluginOff', 'Loot Zones is switched off, so no zone can go live.'));
    }
    var tab = navLabels().settings;
    // `plain`: on the Settings card itself, and inside a dialog, where a link away is no help.
    if (plain) return h('div', { class: 'lz-rotline' }, [icon('clock'), h('span', {}, parts.join(' '))]);
    return h('div', { class: 'lz-rotline' }, [icon('clock'), h('span', {}, parts.join(' ')),
      navLink('settings', { class: 'lz-btnlink lz-rotlink' }, T('pl.loot-zones.rot.line.change', 'Change it under {tab}', { tab: tab }), function () {
        view = 'settings'; editId = null; editVariant = null; render(); noteRoute();
      })]);
  }
  function savedHasVariants(z) {
    // What the SERVER holds decides whether a re-roll can act: a variant added on this page and not
    // saved yet is a variant the backend has never heard of.
    return !!(savedIds && savedIds.indexOf(String(z.id)) >= 0 && Array.isArray(z.variants) && z.variants.some(function (v) { return v && v.enabled !== false; }));
  }

  // ── the navigation inside the tab, and the address of each screen ──────────────────────────
  var EDIT_TABS = ['general', 'area', 'guards', 'busy', 'variants'];
  /** The sub-route of what is on screen now. */
  function routeNow() {
    if (view === 'messages' || view === 'settings' || view === 'activity') return view;
    if (editId != null) return 'zone/' + encodeURIComponent(String(editId)) + (editTab && editTab !== 'general' ? '/' + editTab : '');
    return '';
  }
  function routeHref(sub) {
    return ROUTE ? ROUTE.href(sub) : '#plugins/p/loot-zones' + (sub ? '/' + sub : '');
  }
  function zoneRoute(id, tab) {
    return 'zone/' + encodeURIComponent(String(id)) + (tab && tab !== 'general' ? '/' + tab : '');
  }
  /** Read an address into the screen state. Answers false for one this page cannot draw. */
  function applyRoute(sub) {
    var p = String(sub || '').split('/');
    if (p[0] === 'messages' || p[0] === 'settings' || p[0] === 'activity') { view = p[0]; editId = null; editVariant = null; return true; }
    if (p[0] === 'zone' && p[1]) {
      var id;
      try { id = decodeURIComponent(p[1]); } catch (ignored) { id = p[1]; }
      view = 'zones'; editId = String(id); editVariant = null;
      editTab = EDIT_TABS.indexOf(p[2]) >= 0 ? p[2] : 'general';
      return true;
    }
    view = 'zones'; editId = null; editVariant = null;
    return !p[0];
  }
  /** What the page now draws, written into the address: a history entry, or a replacement. */
  function noteRoute(replace) {
    if (ROUTE && !drawingProbe) ROUTE.go(routeNow(), { replace: !!replace });
  }
  /**
   * A REAL LINK whose plain left click is handled here and whose every other click is the
   * browser's. ⚠ Nothing but an unmodified primary click is ever prevented: a middle click, a
   * ctrl/cmd/shift click and the context menu's "open in new tab" are the reader asking the
   * browser for a second window, and swallowing them is exactly the defect this replaces.
   */
  function navLink(sub, attrs, kids, onPlain) {
    var a = h('a', Object.assign({ href: routeHref(sub) }, attrs || {}), kids);
    a.addEventListener('click', function (ev) {
      if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      ev.preventDefault();
      onPlain();
    });
    return a;
  }
  function tabNav(c) {
    var b = function (key, ico, label) {
      var on = view === key;
      return navLink(key === 'zones' ? '' : key, {
        class: 'lz-tab' + (on ? ' on' : ''), 'aria-current': on ? 'page' : null,
      }, [icon(ico), label], function () {
        view = key; if (key === 'zones') { editId = null; editVariant = null; }
        if (key === 'activity') refreshJournal();
        render(); noteRoute();
      });
    };
    var L = navLabels();
    // ⚠ Activity is the FOURTH tab, after Settings, so the three that were there keep their places:
    // a bookmark, a habit and the render check all find Messages second and Settings third.
    return h('nav', { class: 'lz-tabs', 'aria-label': T('pl.loot-zones.nav.label', 'Loot Zones sections') }, [
      b('zones', 'list', T('pl.loot-zones.nav.zones', 'Zones ({n})', { n: (c.zones || []).length })),
      b('messages', 'chat', L.messages),
      b('settings', 'sliders', L.settings),
      b('activity', 'pulse', L.activity),
    ]);
  }
  function openZone(id, tab, replace) {
    editId = String(id);
    editTab = tab || 'general';
    editVariant = null;
    view = 'zones';
    render();
    noteRoute(replace);
    try { if (root && root.scrollIntoView) root.scrollIntoView({ block: 'start' }); } catch (ignored) { /* detached */ }
  }
  /** Back to the list from a zone, as a history entry of its own. */
  function closeZone() {
    editId = null; editVariant = null;
    render();
    noteRoute();
  }
  /** The searched list's counts follow the search box, a moment after the last key. */
  var searchTimer = null;

  /**
   * The ticked zones, read NOW. ⚠ Every bulk handler asks this at the press and never closes over
   * the list it was drawn with: a bar left in place by a patch (`render({ ifChanged })`) is a bar
   * whose markup came out the same — "3 ticked" — over a DIFFERENT three, and acting on the three it
   * was drawn with switches off somebody else's zones.
   */
  function bulkNow() {
    var c = state.cfg || {};
    var zones = c.zones || [];
    var picked = zones.filter(function (z) { return z && !!zonePick[z.id]; });
    var names = picked.map(function (z) { return zoneName(z); }).filter(Boolean);
    return {
      c: c, zones: zones, picked: picked,
      short: names.slice(0, 8).join(', ') + (names.length > 8 ? T('pl.loot-zones.bulk.andMore', ' and {n} more', { n: names.length - 8 }) : ''),
      withVariants: picked.filter(function (z) { return Array.isArray(z.variants) && z.variants.length; }),
      rerollable: picked.filter(savedHasVariants),
    };
  }
  function bulkBar(c, st) {
    var b0 = bulkNow();
    var picked = b0.picked;
    // Always an element, so the card's shape does not change with the first tick and the table
    // below it is never moved (see `placeTable`).
    if (!picked.length) return h('div', { class: 'lz-bulk lz-bulk-sel', hidden: '' });
    return h('div', { class: 'lz-bulk lz-bulk-sel' }, [
      h('span', { class: 'lz-badge on' }, T('pl.loot-zones.bulk.picked', '{n} ticked', { n: picked.length })),
      h('button', {
        class: 'secondary', type: 'button', disabled: picked.every(function (z) { return z.enabled !== false; }) ? '' : null,
        onclick: function () { bulkNow().picked.forEach(function (z) { z.enabled = true; }); listChanged(true); },
      }, [icon('power'), T('pl.loot-zones.bulk.on', 'Put in the rotation')]),
      h('button', {
        class: 'secondary', type: 'button', disabled: picked.every(function (z) { return z.enabled === false; }) ? '' : null,
        onclick: function () { bulkNow().picked.forEach(function (z) { z.enabled = false; }); listChanged(true); },
      }, [icon('ban'), T('pl.loot-zones.bulk.off', 'Take out of the rotation')]),
      h('button', { class: 'secondary', type: 'button', onclick: function () { openMixDialog(bulkNow().picked); } },
        [icon('copy'), T('pl.loot-zones.bulk.mix', 'Give them variants…')]),
      b0.withVariants.length ? h('button', {
        class: 'secondary', type: 'button',
        onclick: function () {
          var b = bulkNow();
          if (!b.withVariants.length) return;
          SSA.confirm(T('pl.loot-zones.bulk.dropVariantsConfirm',
            'Remove every variant from {n} zones?\n\n{names}\n\nEach zone then runs its own guard settings every session. Nothing changes until {save}.',
            { n: b.withVariants.length, names: b.short, save: labSave() }), { okLabel: T('pl.loot-zones.bulk.dropVariants', 'Remove their variants') }).then(function (yes) {
            if (!yes) return;
            b.withVariants.forEach(function (z) { delete z.variants; });
            listChanged(true);
          });
        },
      }, [icon('close'), T('pl.loot-zones.bulk.dropVariants', 'Remove their variants')]) : null,
      b0.rerollable.length ? h('button', {
        class: 'secondary', type: 'button', onclick: function () { rerollConfirm(bulkNow().rerollable, false); },
      }, [icon('refresh'), T('pl.loot-zones.bulk.reroll', 'New variant now ({n})', { n: b0.rerollable.length })]) : null,
      h('button', {
        class: 'lz-del', type: 'button', title: T('pl.loot-zones.bulk.remove', 'Remove the ticked zones'),
        onclick: function () {
          var b = bulkNow();
          if (!b.picked.length) return;
          var liveIds = liveIdsOf(state.status);
          var stillOn = b.picked.filter(function (z) { return liveIds[String(z.id)]; });
          var rmVars = {
            n: b.picked.length, names: b.short,
            live: stillOn.length
              ? T('pl.loot-zones.bulk.removeLive',
                '\n\n⚠ {n} are live and stay on the server. Press "{button}" under {card} afterwards.', { n: stillOn.length, button: labReconcile(), card: cardActions() })
              : '',
            save: labSave(), discard: labDiscard(),
          };
          SSA.confirm(b.picked.length === 1
            ? T('pl.loot-zones.bulk.removeConfirm.one',
              'Remove {n} zone from the list?{live}\n\n{names}\n\nNothing changes until {save}; "{discard}" undoes it.', rmVars)
            : T('pl.loot-zones.bulk.removeConfirm',
              'Remove {n} zones from the list?{live}\n\n{names}\n\nNothing changes until {save}; "{discard}" undoes it.', rmVars), { okLabel: T('pl.loot-zones.bulk.removeButton', 'Remove') }).then(function (yes) {
            if (!yes) return;
            var cc = state.cfg;
            if (!cc) return;
            cc.zones = (cc.zones || []).filter(function (z) { return !zonePick[z.id]; });
            zonePick = {};
            listChanged(true);
          });
        },
      }, [icon('close'), T('pl.loot-zones.bulk.removeButton', 'Remove')]),
      h('button', { class: 'secondary', type: 'button', onclick: function () { zonePick = {}; listChanged(false); } },
        T('pl.loot-zones.bulk.untick', 'Untick all')),
      rotationNote(c, picked, false, true),
    ]);
  }

  // ── a new variant now ──────────────────────────────────────────────────────────────────────
  /** ONE request for every zone it names: one id, the ticked ids, or every zone. */
  function rerollBody(list, everyZone) {
    if (everyZone) return { all: true };
    if (list.length === 1) return { id: list[0].id };
    return { all: false, id: null, ids: list.map(function (z) { return z.id; }) };
  }
  function buildBody(mode, zones) {
    var body = { zones: zones, seed: Date.now() };
    if (mode.v === 'pick') body.presets = Object.keys(mode.picks);
    else { body.mix = true; if (mode.count !== '0') body.count = Number(mode.count); }
    return body;
  }

  // ── variants ───────────────────────────────────────────────────────────────────────────────
  /**
   * ⚠ **A VARIANT IS AN OVERRIDE, AND THE SCREEN MUST SAY WHICH HALF IS WHICH.** The backend lays a
   * variant's `sentries` and `activity` over the zone's own by key presence, so a field the variant
   * does not carry follows the zone. The editor below shows the variant AS IT RUNS (the zone with
   * the variant laid over it) and writes back ONLY what the owner changed: a snapshot is taken right
   * after the controls are drawn, and every change is diffed against it, path by path. Drawing a
   * control may fill in a default (`sm.replace` is created to have somewhere to write) and that is
   * not the owner changing anything, so it never becomes an override.
   */
  var vdraft = null;
  /** The place the guard controls being drawn belong to, so "keep sentries out" offers only what is there. */
  var guardPlace = null;

  /** Equal for the purpose of a redraw: the same markup, the elapsed-time spans aside. */
  function sameNode(a, b) {
    if (a.nodeType !== b.nodeType) return false;
    if (a.nodeType === 3) return a.data === b.data;
    if (a.nodeType !== 1) return true;
    return withoutAgo(a.outerHTML) === withoutAgo(b.outerHTML);
  }
  function shallowSame(a, b) {
    return a.tagName === b.tagName && a.cloneNode(false).outerHTML === b.cloneNode(false).outerHTML;
  }
  /**
   * Walk the last drawn tree (`o`), the trial draw (`n`) and the page (`l`) together and collect the
   * page nodes to swap for trial nodes. Recurses into an element whose own tag and attributes are
   * unchanged, so a changed count inside the list's card swaps the count and not the card. Answers
   * false when the shapes do not line up, which the caller answers with a full redraw.
   */
  function diffInto(o, n, l, depth, plan) {
    var oc = o.childNodes, nc = n.childNodes, lc = l.childNodes;
    if (oc.length !== nc.length || lc.length !== oc.length) return false;
    for (var i = 0; i < nc.length; i++) {
      var a = oc[i], b = nc[i], c = lc[i];
      if (sameNode(a, b)) continue;
      if (depth < 5 && a.nodeType === 1 && b.nodeType === 1 && c.nodeType === 1 && c.tagName === a.tagName && shallowSame(a, b)) {
        var sub = [];
        if (diffInto(a, b, c, depth + 1, sub)) { for (var k = 0; k < sub.length; k++) plan.push(sub[k]); continue; }
      }
      if (c.nodeType !== b.nodeType && (c.nodeType !== 1 || b.nodeType !== 1)) return false;
      plan.push([c, b]);
    }
    return true;
  }
  /** The patch half of `render({ ifChanged })`. Answers false where only a full redraw will do. */
  function patchRender() {
    var live = root, bar = saveBar, probe = document.createElement('div');
    var liveDraft = vdraft;
    var drew = true;
    root = probe;
    drawingProbe = true;
    vdraft = null;
    try { draw(); } catch (ignored) { drew = false; }
    drawingProbe = false;
    root = live;
    saveBar = bar;
    vdraft = liveDraft;
    if (!drew) return false;
    var next = probe.cloneNode(true);
    var plan = [];
    if (!diffInto(lastTree, probe, root, 0, plan)) return false;
    var focus = document.activeElement;
    var todo = [];
    for (var i = 0; i < plan.length; i++) {
      var was = plan[i][0];
      if (was.nodeType === 1) {
        // A variant being edited holds a draft that the trial draw did not build; only a full redraw
        // keeps the two together.
        if ((was.matches && was.matches('.lz-veditor')) || (was.querySelector && was.querySelector('.lz-veditor'))) return false;
        // A field the reader is in stays exactly as it is, caret and all, until the next draw.
        if (focus && was !== focus && was.contains(focus) && /^(?:INPUT|SELECT|TEXTAREA)$/.test(focus.tagName)
          && !(zoneTable && zoneTable.el.contains(focus))) continue;
      }
      todo.push(plan[i]);
    }
    for (var j = 0; j < todo.length; j++) {
      if (todo[j][0].parentNode) todo[j][0].parentNode.replaceChild(todo[j][1], todo[j][0]);
    }
    placeTable(root);
    var sb = null;
    for (var ch = root.lastElementChild; ch; ch = ch.previousElementSibling) { if (ch.classList && ch.classList.contains('lz-save')) { sb = ch; break; } }
    if (sb) saveBar = sb;
    // The elapsed-time spans of what was kept, brought up to date in place — see `withAgo`.
    var fresh = next.querySelectorAll('.lz-ago');
    var shown = root.querySelectorAll('.lz-ago');
    if (fresh.length === shown.length) {
      for (var ai = 0; ai < fresh.length; ai++) {
        if (shown[ai].textContent !== fresh[ai].textContent) shown[ai].textContent = fresh[ai].textContent;
      }
    }
    lastTree = next;
    return true;
  }

  function render(opts) {
    // Whatever the owner changed in an open variant reaches the variant before anything is redrawn.
    syncDraft();
    // The block's first words were chosen before the page was mounted and the configuration read.
    if (statusBlk && statusOffSaid !== null && pluginOff() !== statusOffSaid) statusBlk.refresh();
    if (opts && opts.ifChanged && root && lastTree && drawnCfg === state.cfg) {
      var patched = false;
      try { patched = patchRender(); } catch (e) { patched = false; }
      if (patched) return;
    }
    // ⚠ BEFORE `draw()`, which empties the root — see `beforeRedraw` for what is being kept and
    // why a reconciler is not what is used here.
    var keep = beforeRedraw();
    lastTree = null;
    vdraft = null;
    try {
      draw(); snapDraft();
      lastTree = root ? root.cloneNode(true) : null;
      drawnCfg = state.cfg;
      placeTable(root);
    } catch (e) {
      try {
        root.innerHTML = '';
        root.appendChild(h('div', { class: 'lz-note bad' },
          T('pl.loot-zones.drawFailed', 'This tab could not draw: {why}. A plugin fault; your settings are unchanged.',
          { why: (e && e.message) || T('pl.loot-zones.unknownError', 'unknown error') })));
      } catch (ignored) { /* nothing left to draw on */ }
      if (typeof console !== 'undefined' && console.error) console.error('[loot-zones]', e);
    }
    afterRedraw(keep);
  }

  /**
   * The panel's page frame around this tab: its four screens as the frame's tabs, its status line,
   * one block for a stopped server or a silent bridge, and the save bar with Discard. The address
   * stays this plugin's own (`ROUTE`), so a zone opened in a new tab still lands on that zone.
   */
  function mountKit(container) {
    var L = navLabels();
    kitCount = null;
    KIT = SSA.page(container, {
      intro: T('pl.loot-zones.intro', 'Each zone is a rectangle of loot on the players\' map, switched by hand, on a schedule or each restart.'),
      tabs: [
        { id: 'zones', label: L.zones, icon: 'list' },
        { id: 'messages', label: L.messages, icon: 'chat' },
        { id: 'settings', label: L.settings, icon: 'sliders' },
        { id: 'activity', label: L.activity, icon: 'pulse', readOnly: true },
      ],
      active: view,
      href: function (id) { return routeHref(id === 'zones' ? '' : id); },
      onTab: function (id) {
        view = id; editId = null; editVariant = null;
        if (id === 'activity') refreshJournal();
        render(); noteRoute();
      },
      save: {
        run: function () { return save(); },
        discard: discardKit,
      },
    });
    var statusFn = (SSA.ui && typeof SSA.ui.status === 'function') ? SSA.ui.status
      : (typeof SSA.statusBlock === 'function' ? SSA.statusBlock : null);
    var blk = null;
    if (typeof statusFn === 'function') {
      // "Zones are drawn once it runs" is true only while the plugin is on; switched off, the block says so.
      blk = statusFn({ needs: ['server', 'bridge'], text: function (f) {
        if (!f || f.key !== 'server') return null;
        statusOffSaid = pluginOff();
        return statusOffSaid ? T('pl.loot-zones.stat.stoppedTextOff', 'Set up everything now. Nothing is drawn, guarded or announced while Loot Zones is switched off above.')
          : T('pl.loot-zones.stat.stoppedText', 'Set up everything now. Zones are drawn, guarded and announced once it runs.');
      } });
      if (blk && blk.el) KIT.body.appendChild(blk.el);
    }
    var inner = h('div', { class: 'lz' });
    KIT.body.appendChild(inner);
    statusBlk = blk; statusOffSaid = null;
    watchMaster(inner, blk);
    // The block painted once before the page was in the frame; paint it again now the switch is known.
    if (blk && typeof blk.refresh === 'function') blk.refresh();
    return inner;
  }
  // The page repaints when the master row is flipped, so no line that only holds while it is on stays up.
  var masterWatch = null;
  // The status block, and whether its last words said the plugin was off (null: it has not said yet).
  var statusBlk = null, statusOffSaid = null;
  function watchMaster(inner, blk) {
    if (masterWatch) { masterWatch(); masterWatch = null; }
    var flipped = function (on) {
      // A save never sends `enabled`, so the switch is mirrored even into unsaved edits.
      if (state.cfg) state.cfg.enabled = on;
      if (blk && typeof blk.refresh === 'function') blk.refresh();
      render();
    };
    // The panel says when the switch was flipped; an older one only marks its workspace, so watch that instead.
    if (typeof SSA.onMaster === 'function') { masterWatch = SSA.onMaster(inner, flipped); return; }
    var ws = inner.closest ? inner.closest('[data-master="1"]') : null;
    if (!ws || typeof MutationObserver !== 'function') return;
    var was = ws.classList.contains('is-off');
    var mo = new MutationObserver(function () {
      if (!document.body.contains(inner)) { mo.disconnect(); masterWatch = null; return; }
      var now = ws.classList.contains('is-off');
      if (now === was) return;
      was = now;
      flipped(!now);
    });
    mo.observe(ws, { attributes: true, attributeFilter: ['class'] });
    masterWatch = function () { mo.disconnect(); };
  }
  /** The other files of this tab, linked once: every name they share, and the variables they change. */
  var linked = false;
  function linkParts() {
    if (linked) return true;
    var parts = window.LZParts || {}, names = ['text', 'controls', 'messages', 'zone', 'guards', 'places', 'activity', 'page', 'journal', 'list', 'editor'];
    if (names.some(function (n) { return !parts[n]; })) return false;
    var env = {};
    env.activityInert = activityInert; env.activityPlanBlock = activityPlanBlock; env.api = api;
    env.bridgeLabel = bridgeLabel; env.bridgeWhere = bridgeWhere; env.buildBody = buildBody;
    env.bulkBar = bulkBar; env.clone = clone; env.closeZone = closeZone; env.dirtyOnly = dirtyOnly;
    env.discard = discard; env.failed = failed; env.h = h; env.icon = icon; env.isPlainObj = isPlainObj;
    env.itemFor = itemFor; env.itemMod = itemMod; env.itemSw = itemSw; env.kitDirty = kitDirty;
    env.clockOf = clockOf; env.journalText = journalText; env.listFilter = listFilter; env.liveIdsOf = liveIdsOf;
    env.liveBadge = liveBadge;
    env.markDirty = markDirty; env.mergeKeys = mergeKeys;
    env.modName = modName; env.navLabels = navLabels; env.navLink = navLink; env.noteRoute = noteRoute;
    env.openHints = openHints; env.openMore = openMore; env.openZone = openZone;
    env.refresh = refresh;
    env.refreshPresets = refreshPresets; env.render = render; env.rerollBody = rerollBody;
    env.rotationNote = rotationNote; env.save = save; env.savedHasVariants = savedHasVariants; env.shut = shut;
    env.state = state; env.swName = swName; env.tabNav = tabNav; env.turnOnInBridge = turnOnInBridge;
    env.typed = typed; env.zoneById = zoneById;
    env.zoneRoute = zoneRoute; env.routeHref = routeHref;
    function live(name, get, set) { Object.defineProperty(env, name, { get: get, set: set }); }
    live('KIT', function () { return KIT; }, function (v) { KIT = v; });
    live('actorSoon', function () { return actorSoon; }, function (v) { actorSoon = v; });
    live('addKind', function () { return addKind; }, function (v) { addKind = v; });
    live('areaMargin', function () { return areaMargin; }, function (v) { areaMargin = v; });
    live('areaShape', function () { return areaShape; }, function (v) { areaShape = v; });
    live('broken', function () { return broken; }, function (v) { broken = v; });
    live('classTable', function () { return classTable; }, function (v) { classTable = v; });
    live('drawingProbe', function () { return drawingProbe; }, function (v) { drawingProbe = v; });
    live('editId', function () { return editId; }, function (v) { editId = v; });
    live('editTab', function () { return editTab; }, function (v) { editTab = v; });
    live('editVariant', function () { return editVariant; }, function (v) { editVariant = v; });
    live('guardPlace', function () { return guardPlace; }, function (v) { guardPlace = v; });
    live('hintScope', function () { return hintScope; }, function (v) { hintScope = v; });
    live('journal', function () { return journal; }, function (v) { journal = v; });
    live('journalAsking', function () { return journalAsking; }, function (v) { journalAsking = v; });
    live('journalSocket', function () { return journalSocket; }, function (v) { journalSocket = v; });
    live('journalTimer', function () { return journalTimer; }, function (v) { journalTimer = v; });
    live('kitCount', function () { return kitCount; }, function (v) { kitCount = v; });
    live('presets', function () { return presets; }, function (v) { presets = v; });
    live('randomPick', function () { return randomPick; }, function (v) { randomPick = v; });
    live('root', function () { return root; }, function (v) { root = v; });
    live('saveBar', function () { return saveBar; }, function (v) { saveBar = v; });
    live('savedIds', function () { return savedIds; }, function (v) { savedIds = v; });
    live('searchTimer', function () { return searchTimer; }, function (v) { searchTimer = v; });
    live('shippedByLang', function () { return shippedByLang; }, function (v) { shippedByLang = v; });
    live('unsaved', function () { return unsaved; }, function (v) { unsaved = v; });
    live('vdraft', function () { return vdraft; }, function (v) { vdraft = v; });
    live('view', function () { return view; }, function (v) { view = v; });
    live('zonePick', function () { return zonePick; }, function (v) { zonePick = v; });
    live('zoneTable', function () { return zoneTable; }, function (v) { zoneTable = v; });
    names.forEach(function (n) { parts[n].give(env); });
    names.forEach(function (n) { parts[n].take(env); });
    bindJournalSocket = env.bindJournalSocket; cardActions = env.cardActions; codedText = env.codedText;
    draw = env.draw; labDiscard = env.labDiscard; labReconcile = env.labReconcile; labSave = env.labSave;
    humanMins = env.humanMins; listChanged = env.listChanged; messageTitle = env.messageTitle; nCharacters = env.nCharacters;
    nElsewhere = env.nElsewhere; overviewNow = env.overviewNow;
    nPlaces = env.nPlaces; nPlans = env.nPlans; note = env.note; openMixDialog = env.openMixDialog;
    placeTable = env.placeTable; refreshJournal = env.refreshJournal; rerollConfirm = env.rerollConfirm;
    saveBarNode = env.saveBarNode; snapDraft = env.snapDraft; syncDraft = env.syncDraft; why = env.why;
    withoutAgo = env.withoutAgo; zoneName = env.zoneName; variantName = env.variantName;
    linked = true;
    return true;
  }

  // Opens the tab once every file of it is linked.
  function openTab(container) {
    // The screen the address names first (a zone opened in a new tab, a bookmark, Back into this
    // page), so the frame opens on the right tab.
    if (ROUTE) applyRoute(ROUTE.get());
    KIT = null;
    if (typeof SSA.page === 'function' && SSA.ui) root = mountKit(container);
    else { root = container; root.classList.add('lz'); }
    bindJournalSocket();
    refresh();
    // One timer across opens, or reopening the tab stacks them.
    if (poll) clearInterval(poll);
    poll = setInterval(function () {
      // `quiet`: a poll must not redraw over somebody who is halfway through typing. A refresh
      // the OWNER asked for still redraws, because they are not typing when they press a button.
      // A tab the panel has switched away from is still in the document, only not drawn, so it
      // is asked whether it has a box at all: no box, no request.
      if (root && document.body.contains(root)) {
        if (!document.hidden && root.getClientRects().length) refresh({ quiet: true });
      } else { clearInterval(poll); poll = null; }
    }, 15000);
  }

  // ⚠ The option names are the SDK's, and getting one wrong is SILENT. `registerTab` reads
  // `opts.render` and falls back to an empty function, so a tab passing `mount` registers, appears
  // in the nav, opens, and draws nothing at all — which is exactly what it looks like when a plugin
  // failed to load, and sends whoever is looking at the backend instead. `label` and an icon with
  // its `#i-` prefix are read the same way, each with a quiet fallback of its own.
  //
  // `render(container)` is called EVERY time the tab is opened, and the container is emptied first,
  // so everything that has to survive being reopened is re-armed here.
  SSA.ready(function () {
    /**
     * ⚠ **THE TAB PILL CARRIES THE SAME WORDS IN EVERY LANGUAGE, AND THAT IS A DECISION RATHER
     * THAN AN OVERSIGHT.** The manifest field that names this plugin — what the installed-plugins
     * list, the install dialog and the site all show — has no translation anywhere, so a
     * translated pill above an untranslated card makes an owner work out that the two are one
     * plugin. Three languages had translated it and fifteen had not, which is the worst of both.
     * The key stays, so the decision can be reversed in one place if the manifest ever gains a
     * translation of its own.
     *
     * ⚠ **AND THE COMMENT LIVES OUT HERE RATHER THAN INSIDE THE CALL.** `check-plugins` reads the
     * options handed to `registerTab` with a brace-and-quote scanner that has no comment phase, so
     * one apostrophe in a note between two keys opens a string literal that swallows the rest of
     * the object — and the run then reports this tab as having no `render` at all, which is a
     * finding about correct code. Same family as every other scanner in this tree that loses its
     * string phase; keep prose about these options above them.
     */
    SSA.registerTab({
      id: 'loot-zones',
      label: T('pl.loot-zones.tab', 'Loot Zones'),
      icon: '#i-box',
      premium: true,
      render: function (container) {
        whenParts(function () {
          if (linkParts()) openTab(container);
          else container.textContent = T('pl.loot-zones.partsMissing', 'Part of this screen did not load. Reload the page to try again.');
        });
      },
    });
  });
})();
