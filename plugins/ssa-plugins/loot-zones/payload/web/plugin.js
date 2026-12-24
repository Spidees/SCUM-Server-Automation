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
   * ── A SENTENCE THE BACKEND SENT AS A CODE ─────────────────────────────────────────────────────
   *
   * The patrol's refusals and the spawn-plan answers travel as English text with `{ code, vars }`
   * beside them (see `coded()` in the backend). A code this page knows is rendered here, in the
   * reader's language and with every control it names built from the panel's own keys and the
   * bridge's own captions; one it does not know falls back to the backend's English, word for word.
   */
  function codedText(c, fallback) {
    if (!c || !c.code) return fallback;
    var v = c.vars || {};
    var n = Number(v.n) || 0;
    var why = v.why == null ? '' : String(v.why);
    var liveOn = bridgeLabel('live', 'enabled', 'Read live player data');
    var liveWhere = bridgeLabel('live', 'where', 'Position, facing and speed');
    switch (c.code) {
      case 'no_bridge_answer':
        return T('pl.loot-zones.c.noBridge', 'The bridge did not answer: not deployed, not running, or too old.');
      case 'bridge_silent':
        return T('pl.loot-zones.c.bridgeSilent', 'The bridge is not answering. Check it is installed, running and switched on.');
      case 'module_off':
        return T('pl.loot-zones.c.moduleOff', 'The bridge module "{module}" is switched off, so this cannot be read. Turn it on under {where}.',
          { module: v.module || '', where: bridgeWhere() });
      case 'module_refused':
        return T('pl.loot-zones.c.moduleRefused', 'The bridge module "{module}" refused this read. See the manager log for why.',
          { module: v.module || '' });
      case 'zones_not_known':
        return T('pl.loot-zones.c.zonesNotKnown',
          // The game hands its zone list over only through a player, so the drawing waits for one.
          'The game has not sent its zone list yet. Loot is live; the rectangle appears when a player joins.');
      case 'no_prefix':
        return T('pl.loot-zones.c.noPrefix', 'The zone name prefix is empty. Fill it in where this tab sets up the rectangle.');
      case 'old_manager':
        return T('pl.loot-zones.c.oldManager',
          'This manager is older than the spawn-plan reading. Update the manager to {version} or newer for this part.',
          { version: v.version || '5.20.0' });
      case 'players_unknown':
        return T('pl.loot-zones.c.playersUnknown',
          'Player positions are unknown, so nothing was done. Turn on "{a}" and "{b}" under {where}.',
          { a: liveOn, b: liveWhere, where: bridgeWhere() });
      case 'no_positions':
        return T('pl.loot-zones.c.noPositions',
          'No guard sent: player positions are unknown. Turn on "{a}" and "{b}" under {where}.',
          { a: liveOn, b: liveWhere, where: bridgeWhere() });
      case 'not_removed':
        return T('pl.loot-zones.c.notRemoved', '{kind}: not removed. Turn on "{switch}" under {where}.', {
          kind: v.kind || '',
          'switch': v.key ? bridgeLabel('despawn', v.key, v.label || v.key) : (v.label || ''),
          where: bridgeWhere(),
        });
      case 'loose':
        return T('pl.loot-zones.c.loose', 'Guards outside the zone not taken back yet: {n}. {why}', { n: n, why: why });
      case 'stuck':
        return T('pl.loot-zones.c.stuck', 'Guards that walked out and could not be removed: {n}. {why} Retried next round.',
          { n: n, why: why });
      case 'spots_dropped':
        return T('pl.loot-zones.c.spotsDropped', 'Guard places left out, no room to stand within 30 m: {n} ({why}). Retried later.',
          { n: n, why: why });
      case 'ground_why':
        return T('pl.loot-zones.c.groundWhy', 'Some guard places could not be settled on the ground this round: {why}',
          { why: why });
      case 'half_typed':
        return T('pl.loot-zones.c.halfTyped', 'Named points missing a number, skipped: {n}. Fill all three, or remove the point.',
          { n: n });
      case 'more_unused':
        return T('pl.loot-zones.c.moreUnused', 'More named points unused: {n}. Press "Check this spot" on each in its guard.',
          { n: n });
      case 'pool_why':
        return T('pl.loot-zones.c.poolWhy', 'This zone is still finding places; the last check failed: {why} Retrying in seconds.',
          { why: why });
      case 'pool_rest':
        return T('pl.loot-zones.c.poolRest',
          'This zone is running out of places of its own. Name points on a guard\'s row, or move the rectangle.');
      case 'no_guard_chosen':
        return T('pl.loot-zones.c.noGuardChosen', 'No guard has been chosen yet, so the places stand empty.');
      case 'window_blind':
        return T('pl.loot-zones.c.windowBlind',
          '"{guard}" has game hours {from} to {to} that are NOT applied: {why} Guards are sent as if none were set.',
          { guard: v.guard || '', from: v.from || '', to: v.to || '', why: why });
      case 'window_closed':
        return T('pl.loot-zones.c.windowClosed', '"{guard}" is outside its game hours ({from} to {to}; now {now}).',
          { guard: v.guard || '', from: v.from || '', to: v.to || '', now: v.now || '' })
          + (v.minutes != null
            ? ' ' + T('pl.loot-zones.c.gameHour', 'A game hour is {n} real minutes.', { n: v.minutes }) : '');
      case 'cooldown':
        return T('pl.loot-zones.c.cooldown', 'No guard sent this round: cooldown, {n} s left.', { n: n });
      case 'post_unchecked':
        return T('pl.loot-zones.c.postUnchecked', 'A place could not be checked: {why}', { why: why });
      case 'spot_removed':
        return T('pl.loot-zones.c.spotRemoved',
          'The game kept removing guards at one spot, so it rests. Move the rectangle or add guard places.');
      case 'post_never_kept':
        return T('pl.loot-zones.c.postNeverKept',
          'A place never kept a guard, so it rests. Widen the search height or name the point yourself.');
      case 'wait_move':
        return T('pl.loot-zones.c.waitMove', 'Places waiting for a spot away from where the last guard fell: {n}.', { n: n });
      case 'resting':
        return T('pl.loot-zones.c.resting', 'Places resting after the game refused a guard: {n}. If it repeats, move the rectangle.',
          { n: n });
      case 'need_player_near':
        return T('pl.loot-zones.c.needPlayerNear',
          'No guard sent: guards need a player within 150 m. Places further than that from everybody: {n}.', { n: n });
      case 'surface_wait':
        return T('pl.loot-zones.c.surfaceWait', 'Surface places waiting while nearby players are underground: {n}.', { n: n });
      case 'near_player':
        return T('pl.loot-zones.c.nearPlayer', 'Places left empty because a player is near: {n}. They fill once clear.', { n: n });
      case 'unplaced':
        return why
          ? T('pl.loot-zones.c.unplacedWhy', 'Places not settled on the ground yet, so nothing is sent: {n}. The last check failed: {why}',
            { n: n, why: why })
          : T('pl.loot-zones.c.unplaced', 'Places not settled on the ground yet, so nothing is sent: {n}. They settle within a minute or so.',
            { n: n });
      case 'over_want':
        return T('pl.loot-zones.c.overWant', 'Places left empty because that guard\'s number is reached: {n}. Raise it, or add a guard with no number.',
          { n: n });
      case 'spare':
        return T('pl.loot-zones.c.spare', 'Places with no guard: {n}. Raise a guard\'s number, add one with no number, or lower "{max}".',
          { n: n, max: labMaxPosts() });
      case 'census_unknown':
        return T('pl.loot-zones.c.censusUnknown', 'Guards could not be counted across the zone ({why}); each place was checked instead.',
          { why: why });
      case 'prefix_empty':
        return T('pl.loot-zones.c.prefixEmpty',
          'Nothing was saved: the zone name prefix cannot be empty. It is how this plugin tells its zones from yours.');
      case 'plugin_off':
        return T('pl.loot-zones.c.pluginOffTop', 'Loot Zones is switched off. Turn on "{control}" at the top of this page first.', { control: labMasterOn() });
      case 'config_unreadable':
        return T('pl.loot-zones.c.configUnreadable',
          'Nothing was saved: the plugin\'s config.json could not be read. Try again; if it repeats, check nothing holds it open.');
      default:
        return fallback;
    }
  }
  /** One refusal off a patrol row, translated when the row carried its code. */
  function refusalText(pat, s) {
    var c = pat && pat.refusalCodes ? pat.refusalCodes[s] : null;
    return codedText(c, String(s == null ? '' : s));
  }
  /**
   * A COUNT AND ITS NOUN TRAVEL TOGETHER, ALWAYS.
   *
   * `n + ' ' + (n === 1 ? 'place' : 'places')` is a translated word glued to a number, which is the
   * one shape that cannot survive a language whose plural does not work that way — and it was the
   * commonest shape on this page. Each of these is one whole phrase per form, written literally at
   * its own key, so a translator sees the number in the sentence it belongs to.
   */
  function nPlaces(n) {
    return n === 1 ? T('pl.loot-zones.n.place.one', '{n} place', { n: n })
      : T('pl.loot-zones.n.place.many', '{n} places', { n: n });
  }
  function nGuards(n) {
    return n === 1 ? T('pl.loot-zones.n.guard.one', '{n} guard', { n: n })
      : T('pl.loot-zones.n.guard.many', '{n} guards', { n: n });
  }
  function nMinutes(n) {
    return n === 1 ? T('pl.loot-zones.n.minute.one', '{n} minute', { n: n })
      : T('pl.loot-zones.n.minute.many', '{n} minutes', { n: n });
  }
  function nSeconds(n) {
    return n === 1 ? T('pl.loot-zones.n.second.one', '{n} second', { n: n })
      : T('pl.loot-zones.n.second.many', '{n} seconds', { n: n });
  }
  function nHours(n) {
    return n === 1 ? T('pl.loot-zones.n.hour.one', '{n} hour', { n: n })
      : T('pl.loot-zones.n.hour.many', '{n} hours', { n: n });
  }
  function nDays(n) {
    return n === 1 ? T('pl.loot-zones.n.day.one', '{n} day', { n: n })
      : T('pl.loot-zones.n.day.many', '{n} days', { n: n });
  }
  /** A SPAWN PLAN is the game's own word for it on this page: one plan is shared by many places. */
  function nPlans(n) {
    return n === 1 ? T('pl.loot-zones.n.plan.one', '{n} spawn plan', { n: n })
      : T('pl.loot-zones.n.plan.many', '{n} spawn plans', { n: n });
  }
  function nElsewhere(n) {
    return n === 1 ? T('pl.loot-zones.n.elsewhere.one', '{n} other place', { n: n })
      : T('pl.loot-zones.n.elsewhere.many', '{n} other places', { n: n });
  }
  /** A place the OWNER named, which is a different thing from a place the zone laid out. */
  function nPoints(n) {
    return n === 1 ? T('pl.loot-zones.n.point.one', '{n} point', { n: n })
      : T('pl.loot-zones.n.point.many', '{n} points', { n: n });
  }
  /** What a roll of a plan MAKES, which is the half the chance never decides. */
  function nCharacters(n) {
    return n === 1 ? T('pl.loot-zones.n.character.one', '{n} character', { n: n })
      : T('pl.loot-zones.n.character.many', '{n} characters', { n: n });
  }
  /**
   * The same count carrying its VERB, because the sentence it finishes is about a state rather than
   * about a number: "{n} changed right now" needs *is* or *are*, and a language that agrees the verb
   * with the noun cannot be given the two halves separately.
   */
  function nPlansChanged(n) {
    return n === 1 ? T('pl.loot-zones.n.planChanged.one', '{n} spawn plan is', { n: n })
      : T('pl.loot-zones.n.planChanged.many', '{n} spawn plans are', { n: n });
  }
  /** The labels this page quotes at itself, each read from the ONE key that also draws the control. */
  function labSentriesOut() { return T('pl.loot-zones.set.sentriesOut', 'Keep sentries out'); }
  function labZombiesOut() { return T('pl.loot-zones.set.zombiesOut', 'Keep zombies out'); }
  function labMaxGuards() { return T('pl.loot-zones.set.maxGuards', 'Guards at the same time'); }
  function labCooldown() { return T('pl.loot-zones.set.cooldown', 'A new guard at most every'); }
  function labOwnPosts() { return T('pl.loot-zones.set.ownPosts', 'Places spread over the zone'); }
  function labMaxPosts() { return T('pl.loot-zones.set.maxPosts', 'At most this many places'); }
  function labTechnical() { return T('pl.loot-zones.more.technical', 'Technical settings'); }
  function labPerGuard() { return T('pl.loot-zones.ovr.only', 'Only for this guard'); }
  function labMasterOn() { return T('pl.loot-zones.set.masterOn', 'Loot Zones on'); }
  function labReloadOnSwitch() { return T('pl.loot-zones.set.reloadOnSwitch', 'Reload loot after a switch'); }
  function labConfigMode() { return T('pl.loot-zones.set.configMode', 'Colour and visibility'); }
  function labSave() { return T('pl.loot-zones.save', 'Save'); }
  function labDiscard() { return T('pl.loot-zones.discard', 'Discard changes'); }
  function labWhatIsIn() { return T('pl.loot-zones.zone.whatIsIn', 'What is in this zone?'); }
  function labReconcile() { return T('pl.loot-zones.act.reconcile', 'Check against the game'); }
  function labActivityMode() { return T('pl.loot-zones.set.activityMode', 'Spawning in this zone'); }
  function cardActivity() { return T('pl.loot-zones.card.activity', 'How busy the zone is'); }
  function cardBridge() { return T('pl.loot-zones.card.bridge', 'Bridge'); }
  function cardActions() { return T('pl.loot-zones.card.actions', 'Actions'); }
  function cardRotation() { return T('pl.loot-zones.card.rotation', 'How zones are chosen'); }
  function cardRectangle() { return T('pl.loot-zones.card.rectangle', 'The rectangle players see'); }
  function optRestart() { return T('pl.loot-zones.rot.restart', 'One zone per server restart'); }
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

  /**
   * "(12 min ago)" is the only text on this tab that changes while nothing happens. Written into
   * the card as plain text, it made every poll that crossed a minute draw a DIFFERENT page, so
   * `render({ ifChanged })` threw the whole tab away and drew it again: open dropdowns shut and every
   * card repainted, once a minute, on a page where nothing had moved. So it becomes a `.lz-ago`
   * span, which `render()` leaves out of the comparison and updates in place.
   */
  var AGO_MARK = '\uE000';
  function withAgo(text, shown) {
    var s = String(text);
    if (shown == null || s.indexOf(AGO_MARK) < 0) return s;
    var out = [];
    s.split(AGO_MARK).forEach(function (part, i) {
      if (i) out.push(h('span', { class: 'lz-ago' }, String(shown)));
      if (part) out.push(part);
    });
    return out;
  }
  function withoutAgo(html) {
    return String(html).replace(/(<span class="lz-ago">)[^<]*(<\/span>)/g, '$1$2');
  }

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
      'Throw away every change since the last save?\n\nThe server is not affected.')))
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
    return Promise.resolve(api('/bridge-check'))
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
      { lines: lines.join('\n'), where: bridgeWhere() })))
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
    return h('span', { class: 'lz-unitbox' }, [i, unit ? h('small', { class: 'lz-unit' }, unit) : null]);
  }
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
  // Spawn code -> class path for the build this was packaged against, fetched once. A code that is
  // not in it is answered as not in it: the box stays typeable and nothing is guessed.
  var classTable = null;
  function guardClasses() {
    if (classTable) return Promise.resolve(classTable);
    return api('/guard-classes').then(function (r) {
      classTable = (r && r.classes) ? r : { classes: {}, kinds: {} };
      return classTable;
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
    var key = hintScope + '|' + label;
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
   * A long explanation, one click below the control instead of in front of it.
   *
   * ⚠ **AN EXPLANATION THAT IS ALWAYS ON THE SCREEN IS NOT AN EXPLANATION, IT IS THE SCREEN.** Every
   * paragraph this page used to print above a control pushed the next control further down, and a
   * column of settings nobody can scan is a column nobody configures. What decides something stays
   * visible — a label, a unit, a count, a warning that stops somebody breaking their server. What
   * merely explains goes in here.
   *
   * Strings become paragraphs; nodes are taken as they are, so a list or a note can be folded too.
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
   * A ⚠ sentence is a warning and stays on the screen; everything else in the same list is working
   * and folds away.
   *
   * ⚠ **THE TEST IS THE SENTENCE'S OWN FIRST CHARACTER, NOT A SECOND LIST SOMEWHERE.** Every one of
   * these strings already opens with the mark where it means it, in all eighteen languages, because
   * the mark is outside the translated part of nothing — it is the first thing the key's own value
   * says. A parallel list of "which of these are warnings" would be the two-lists-of-one-thing shape
   * this project keeps paying for, and it would drift the first time somebody adds a sentence.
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
      [h('h3', {}, [icon(ico), title]), lead ? h('p', { class: 'lz-lead' }, lead) : null]
        .concat(kids.filter(Boolean)));
  }
  var metres = function (cm) { return Math.round((cm || 0) / 100); };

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

  /** What each token stands in for, in the reader's words rather than as a bare brace. */
  function tokenMeans(tok) {
    if (tok === 'zone') return T('pl.loot-zones.token.zone', 'the zone\'s name');
    if (tok === 'zones') return T('pl.loot-zones.token.zones', 'every zone that is live, listed');
    if (tok === 'set') return T('pl.loot-zones.token.set', 'the loot set behind it');
    if (tok === 'player') return T('pl.loot-zones.token.player', 'the player being written to');
    if (tok === 'count') return T('pl.loot-zones.token.count', 'how many zones are live');
    return null;
  }

  // The shipped wording of each message, which every player reads in their own language until the
  // owner changes it. Kept in step with the backend's DEFAULTS and its `pl.loot-zones.default.*`.
  // The same lines in every player language, from the backend (`/text-defaults`): `undefined` until
  // asked, `null` when the backend has none.
  var shippedByLang;
  function shippedFor(key) {
    if (!shippedByLang) return undefined;
    var out = {};
    Object.keys(shippedByLang).forEach(function (l) {
      var t = shippedByLang[l] && shippedByLang[l][key];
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
        h('button', {
          class: 'secondary', type: 'button', onclick: function () {
            // The backend sends what is SAVED, so an edit not saved yet is not what goes out.
            var saved = unsaved ? T('pl.loot-zones.test.saved', ' This is the saved text: save to try your changes.') : '';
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
        }, [icon('play'), T('pl.loot-zones.test.button', 'Try it in game')]),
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
      verdict = note(v.open ? 'good' : 'wait', v.open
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
    editId = String(copy.id);
    editTab = 'general';
    markDirty();
    noteRoute();
    // The two NAMES are values — a zone's name is what the game calls it — so they travel as vars.
    SSA.toast(T('pl.loot-zones.zone.copied',
      'Copied as "{name}", off, sharing "{from}"\'s loot set. Give it its own.',
      { name: copy.name, from: z.name || z.set || T('pl.loot-zones.zone.theOriginal', 'the original') }));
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
      out.push(note('bad', String(said.why || '')));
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
              { name: z.name || z.set || T('pl.loot-zones.zone.thisZone', 'this zone') }),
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
        api('/area-check', { method: 'POST', body: { set: z.set || '', name: z.name || '', area: areaOf(z) } })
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
    else if (!set.ok) meta.push(set.why);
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
    hintScope = 'z:' + z.id;
    var where = h('div', { class: 'lz-when' },
      [h('h4', { class: 'lz-group' }, T('pl.loot-zones.area.title', 'Where this zone is'))]
        .concat(areaBlock(z, set, pat)).concat(areaExtras(z, set)));
    // The place the area holds decides what "Keep sentries out" may mean here; see `guardPlace`.
    var placeNow = ovOf(z);
    guardPlace = placeNow ? placeNow.place : null;
    var guards;
    try {
      guards = h('div', { class: 'lz-when' },
        [variantBaseNote(z)].concat(zoneWarnNotes(z, null)).concat(guardControls(z.sentries, z.id, pat, zoneRectSource(z, set))));
    } finally { guardPlace = null; }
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
    hintScope = '';

    /**
     * ⚠ **A BUTTON THAT IS ABOUT TO BE REFUSED SAYS SO BEFORE IT IS PRESSED.** `/activate` refuses a
     * zone with no loot set and a zone the saved configuration has never heard of, both in perfectly
     * good sentences — but a sentence that arrives as a toast after a click is a sentence about
     * something that already happened. Both are decidable here.
     */
    var isNew = !!savedIds && savedIds.indexOf(String(z.id)) < 0;
    var onBlocked = c.enabled !== true
      ? T('pl.loot-zones.c.pluginOffTop', 'Loot Zones is switched off. Turn on "{control}" at the top of this page first.', { control: labMasterOn() })
      : !z.set
      ? T('pl.loot-zones.zone.blockedNoSet', 'Pick a loot set for this zone first.')
      : (isNew ? T('pl.loot-zones.zone.blockedNew', 'This zone is not on the server yet. Press {save}, then switch it on.', { save: labSave() }) : null);

    var actionsRow = h('div', { class: 'lz-actions' }, [
        h('button', {
          class: 'secondary', type: 'button',
          disabled: onBlocked ? '' : null,
          title: onBlocked || (unsaved ? T('pl.loot-zones.zone.onTitleUnsaved',
            'Switches on the saved settings, not this page\'s changes. Save first to include them.')
            : T('pl.loot-zones.zone.onTitle', 'Put this zone\'s loot on the server now')),
          onclick: function () {
            if (onBlocked) return;
            api('/activate', { method: 'POST', body: { id: z.id } }).then(function (r) {
              if (r && r.ok === false) SSA.toast(codedText(r.code ? { code: r.code, vars: r.vars } : null, r.why || T('pl.loot-zones.refused', 'Refused')));
              else if (r && r.unchanged) SSA.toast(T('pl.loot-zones.zone.alreadyOn', 'That one is already on'));
              else {
                SSA.toast(unsaved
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
            api('/guard-preview', { method: 'POST', body: { id: z.id } }).then(function (r) {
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

  /**
   * ── THE GAME'S OWN RANDOM SPAWNS ───────────────────────────────────────────────────────────────
   *
   * A row that names no class at all. `SpawnRandomZombie`, `SpawnRandomZombie2` and
   * `SpawnRandomAnimal` take a count and a place and nothing else, so nothing has to be loaded and
   * nothing has to be looked up — which makes this **the one guard that works on a fresh server
   * whatever the game has ever made**, the single thing a class-named row cannot do. And they AIM:
   * measured 46 cm from the point asked for, the same as the named creature verbs.
   *
   * ⚠ **WHAT IT COSTS IS IDENTITY, AND THAT COST HAS TO BE ON THE SCREEN.** The command hands back
   * no id and what appears is not known in advance, so a post filled this way cannot be asked about
   * and cannot even be recognised by name: it is held by ANY creature of that kind standing on it,
   * the game's own wildlife included. An owner who believes they have placed three zombies and
   * finds the post satisfied by a passing deer should have been told first, so every random row
   * says it and so does the zone's summary.
   */
  var RANDOM_KINDS = {
    zombie: { kindWord: 'zombie' },
    zombie_safe: { kindWord: 'zombie' },
    animal: { kindWord: 'animal' },
  };
  /** The words for one of those three. Literal keys, so nothing here is built out of `t.random`. */
  function randomLabel(k) {
    if (k === 'zombie') return T('pl.loot-zones.random.zombie', 'Random zombie');
    if (k === 'zombie_safe') return T('pl.loot-zones.random.zombieSafe', 'Random zombie (narrower list)');
    return T('pl.loot-zones.random.animal', 'Random animal');
  }
  /**
   * ⚠ **THE BACKTICKS WERE ON THE SCREEN.** These three read `\`SpawnRandomZombie\`` — markdown, in a
   * page that renders every string through `document.createTextNode` and has no markdown renderer
   * and no `innerHTML` anywhere. So an owner read the punctuation, in nineteen languages, because
   * all eighteen translations carried it faithfully. A command's name is a game identifier and
   * travels as itself.
   */
  function randomNote(k) {
    if (k === 'zombie') {
      return T('pl.loot-zones.random.zombie.note',
        'The game\'s own SpawnRandomZombie — any puppet it likes, from the whole list.');
    }
    if (k === 'zombie_safe') {
      return T('pl.loot-zones.random.zombieSafe.note',
        'The game\'s SpawnRandomZombie2: leaves out loot, suicide, hospital and nuclear puppets. The safer choice.');
    }
    return T('pl.loot-zones.random.animal.note',
      'The game\'s own SpawnRandomAnimal — any of the island\'s wildlife.');
  }
  function randomOf(t) {
    var k = t && String(t.random || '').trim();
    return (k && RANDOM_KINDS[k]) ? { key: k, kindWord: RANDOM_KINDS[k].kindWord } : null;
  }

  /**
   * The entries that really name something to send. The same test the backend makes — and a random
   * row names no class on purpose, so asking only about the class read every one of them as "nothing
   * chosen" and would have hidden a zone's whole guard list.
   */
  function chosenGuards(rp) {
    var list = (Array.isArray(rp.types) && rp.types.length) ? rp.types : [rp];
    return list.filter(function (t) {
      if (!t) return false;
      // A misspelt key is dropped here exactly as the backend drops it, rather than counted as a
      // guard that will never be sent.
      if (t.random) return !!randomOf(t);
      return !!String((t.route === 'persistent' ? t.spawnName : t.classPath) || '').trim();
    });
  }

  /**
   * Lift a pre-list configuration into the list, without changing what it means.
   *
   * Every configuration written before the list existed carries the single `route`/`classPath`/
   * `spawnName` beside it, and the backend reads an EMPTY list as exactly that — so seeding the list
   * from those fields changes no behaviour at all, and the screen can then have one shape instead of
   * two. Nothing is seeded when nothing was chosen: an empty list is an owner who has not picked a
   * guard, which is a real state and has its own sentence.
   */
  function normaliseGuards(sm) {
    if (!sm || typeof sm !== 'object') return;
    var rp = sm.replace || (sm.replace = {});
    if (!Array.isArray(rp.types)) rp.types = [];
    if (rp.types.length) return;
    if (!String((rp.route === 'persistent' ? rp.spawnName : rp.classPath) || '').trim()) return;
    rp.types = [{
      route: rp.route === 'persistent' ? 'persistent' : 'spawn',
      kind: rp.kind || 'npc', classPath: rp.classPath || '',
      spawnKind: rp.spawnKind || 'armednpc', spawnName: rp.spawnName || '',
      count: rp.count || 1, weight: 1, label: '',
    }];
  }


  /**
   * The guard's own IDENTITY, as the game spells it — never its display name.
   *
   * ⚠ **THIS IS A WIRE RULE AND NOT A PREFIX STRIP TO BE TIDIED AWAY.** The word it produces is
   * matched against the word the BACKEND publishes on a patrol row (`patWindowOf`) and against the
   * keys of the class table (`firstOneOf`, `routeAlternative`), so both sides have to spell it the
   * same way and the spelling is the game's. What a PERSON reads is `prettyGuard` below, and that
   * one asks the manager's resolver.
   *
   * ⚠ A RANDOM ROW HAS NO CLASS, so it gets the word the backend gives it — `random_<key>` — which
   * matches no actor and is not meant to. It is what a patrol's own row is keyed by, so the two
   * have to spell it the same way.
   */
  function guardWordOf(t) {
    if (t && t.random) return 'random_' + String(t.random).replace(/[^a-z0-9_]/gi, '');
    var raw = String((t.route === 'persistent' ? t.spawnName : t.classPath) || '').trim();
    if (!raw) return '';
    return raw.split('/').pop().split('.').pop().replace(/_C$/, '');
  }

  /**
   * ── WHICH WIRE THIS GUARD REALLY GOES OUT ON ──────────────────────────────────────────────────
   *
   * ⚠ **READ, NEVER RE-DERIVED.** Since bridge 2.27.0 a guard picked from the NPC, Zombie or
   * Animal picker is sent by the ENGINE rather than by the game's own command, because only that
   * way does it survive the encounter manager's 175 m cull. Working that out needs the bridge's
   * version, the shipped class catalogue and the `/Script/` rule, and a copy of it here would be a
   * second rule over three inputs — the six-disagreeing-prefix-strips shape this project already
   * paid for. `/status` publishes the list of guard words that are on the engine route, and this
   * only looks in it.
   *
   * With no status yet — the first paint, an older backend — it falls back to the owner's own
   * choice, which is exactly what this page drew before any of this existed.
   */
  function onEngineRoute(t) {
    if (!t || t.random) return false;
    var sr = state.status && state.status.spawnRoute;
    if (!sr || !Array.isArray(sr.engine)) return t.route !== 'persistent';
    return sr.engine.indexOf(guardWordOf(t)) >= 0;
  }
  /** True only where the plugin moved a guard off the route its own row names. */
  function routeMoved(t) {
    return !!t && !t.random && t.route === 'persistent' && onEngineRoute(t);
  }

  /* A guard's name: the picker's stored label, else SSA.itemInfo (the one resolver), else the raw code. */
  var actorName = {};        // word -> the resolver's answer, once it has really come back
  var actorTries = {};       // word -> how many times it has been asked, so this cannot loop
  var actorBusy = {};        // word -> in flight, so one render does not ask five times
  var actorSoon = null;
  /**
   * ⚠ **A LOOKUP THAT FAILED IS NOT AN ANSWER, AND LATCHING IT WOULD LEAVE A RAW CLASS ON THE
   * SCREEN FOR THE WHOLE SESSION.** `SSA.itemInfo` turns a failed fetch into an empty list, which
   * is indistinguishable from "the resolver has no such code" at the call site — so an answer is
   * only remembered when a ROW came back, and an empty one is retried on a later render. Capped at
   * three, because the alternative is one request per guard every fifteen seconds for as long as
   * the route is unhappy, against an API this tree has already watched answer 429.
   */
  function resolveActor(word) {
    if (Object.prototype.hasOwnProperty.call(actorName, word)) return actorName[word];
    if (actorBusy[word]) return null;
    if ((actorTries[word] || 0) >= 3) return null;
    if (typeof SSA.itemInfo !== 'function') { actorName[word] = null; return null; }
    actorBusy[word] = true;
    actorTries[word] = (actorTries[word] || 0) + 1;
    Promise.resolve(SSA.itemInfo([word])).then(function (rows) {
      actorBusy[word] = false;
      var r = (rows || [])[0];
      if (!r) return;                                  // nothing came back — ask again next render
      actorName[word] = r.name ? String(r.name) : null;
      // One redraw for however many names land together, so a zone with eight guards redraws once.
      if (actorSoon) return;
      actorSoon = setTimeout(function () { actorSoon = null; render(); }, 0);
    }).catch(function () { actorBusy[word] = false; });
    return null;
  }
  function prettyGuard(t) {
    var r = randomOf(t);
    if (r) return String(t.label || '').trim() || randomLabel(r.key);
    var w = guardWordOf(t);
    // The catalogue's own name is the GAME's word and stays exactly as it is.
    return String(t.label || '').trim() || (w ? (resolveActor(w) || w) : '')
      || T('pl.loot-zones.guard.nothingChosen', 'nothing chosen');
  }

  var addKind = 'npcs';
  var randomPick = 'zombie_safe';
  // ⚠ The VALUES are the picker's own domains and never move; only the words beside them do.
  var ADD_KINDS = ['npcs', 'zombies', 'animals', 'creatures', 'random'];
  function addKindLabel(k) {
    if (k === 'npcs') return T('pl.loot-zones.add.npcs', 'NPC');
    if (k === 'zombies') return T('pl.loot-zones.add.zombies', 'Zombie');
    if (k === 'animals') return T('pl.loot-zones.add.animals', 'Animal');
    if (k === 'creatures') return T('pl.loot-zones.add.creatures', 'Boss or creature');
    return T('pl.loot-zones.add.random', 'Random — no class');
  }
  var PERSISTENT_KIND = { npcs: 'armednpc', zombies: 'zombie', animals: 'animal' };

  /**
   * Does the BRIDGE read this guard as a boss?
   *
   * ⚠ **THE SAME TEST THE BRIDGE MAKES, ON THE SAME STRING.** Its `looks_like_boss()` reads the class
   * PATH and never the kind a caller asked for — so a Razor added from the creature picker is still a
   * boss, and the spawn is refused unless the boss switch is on. Two different tests either side of
   * the wire would let this screen promise a guard the bridge then refuses, which is exactly the kind
   * of refusal nobody can act on.
   */
  var BOSS_PATH = /brenner|razor|dropship|sentry/i;
  function looksLikeBoss(t) {
    return !!t && t.route !== 'persistent' && BOSS_PATH.test(String(t.classPath || ''));
  }

  /**
   * Which of the two routes a guard takes, in the owner's words — and it decides whether the guard is
   * still there tomorrow.
   *
   * Until now which route you got was a hidden consequence of which picker you happened to open: NPC,
   * Zombie and Animal go through the game's own spawn command, and *Boss or creature* is placed
   * directly because that is the only route the bridge offers for those. One of the two survives a
   * restart and the other does not, and nothing on this page said so.
   */
  function routeOf(t) {
    var r = randomOf(t);
    if (r) {
      return {
        // ⚠ TWO WHOLE SENTENCES rather than one with the creature's noun spliced into the middle:
        // a language that inflects "any puppet standing on it" differently cannot be served by a
        // sentence whose subject arrives as a variable.
        badge: T('pl.loot-zones.badge.random', 'random, no identity'), cls: 'lz-badge wait',
        text: r.kindWord === 'animal'
          ? T('pl.loot-zones.route.random.animal',
            'Random animal; nothing to load. Any animal on the spot counts, so refills may stop.')
          : T('pl.loot-zones.route.random.puppet',
            'Random puppet; nothing to load. Any puppet on the spot counts, so refills may stop.'),
      };
    }
    return t.route === 'persistent'
      ? {
        badge: T('pl.loot-zones.badge.gameSpawn', 'game spawn'), cls: 'lz-badge good',
        text: T('pl.loot-zones.route.persistent',
          'Spawned by the game\'s spawn command, as one of its own. Needs somebody online.'),
      }
      : {
        badge: T('pl.loot-zones.badge.direct', 'gone at restart'), cls: 'lz-badge wait',
        text: T('pl.loot-zones.route.direct',
          'Placed directly. Gone at the next restart; the zone puts it back when players return.'),
      };
  }

  /* Whether the game can place this class directly: null (an ordinary creature), {auto:true} (an aimable command
     places the first), {atPlayer:true} (a boss command that lands on the player, behind a switch), {auto:false}. */
  function firstOneOf(t) {
    // A random row resolves no class at all, so none of this applies to it.
    if (!t || t.random || t.route === 'persistent' || !looksLikeBoss(t)) return null;
    // ⚠ NOT FETCHED YET IS NOT "IT HAS NO COMMAND". The table is fetched when a guard is ADDED, so a
    // saved configuration draws its rows before it has arrived — and answering the pessimistic case
    // from an absent table would tell the owner of a Razor the exact opposite of the truth. Silence
    // until it is here; `guardRows` asks for it and redraws.
    if (!classTable) return null;
    var e = (classTable.gameSpawn || {})[guardWordOf(t)];
    if (e && e.places) return { auto: true, verb: e.verb };
    // ⚠ `atPlayer`, which is the catalogue's own key and the one the backend's refusal branches on.
    // A verb that WORKS and cannot be aimed is a third answer, and reading it as either of the other
    // two is how this row came to promise the opposite of the truth twice running: once that a boss
    // would appear at its post, and once that it would never be sent at all.
    if (e && e.verb && e.atPlayer) return { atPlayer: true, verb: e.verb };
    return { auto: false };
  }

  /* THE PER-GUARD COPY OF THAT SWITCH IS GONE TOO, AND FOR THE SAME REASON.
   *
   * One row could answer the boss question for itself, inheriting the zone's answer when it did
   * not. With the question itself withdrawn there is nothing to answer: the backend reads no such
   * key, so a row drawing it would be offering a choice that changes nothing — which is worse than
   * an absent feature, because somebody sets it, watches nothing happen, and concludes the plugin
   * is broken. The generic overrides fold is what surfaces a leftover value now. */

  /** kind in the class table -> the spawn kind SCUM's own command takes. */
  var LASTING_KIND = { npc: 'armednpc', puppet: 'zombie', animal: 'animal' };

  /**
   * THE OTHER ROUTE, WHERE THE GAME LEAVES ONE — or `null`.
   *
   * ⚠ **THE ROUTE USED TO BE DECIDED BY WHICH ENTRY OF THE ADD MENU A GUARD CAME FROM, AND BY
   * NOTHING ELSE.** NPCs, zombies and animals were always sent through SCUM's own spawn command and
   * a boss or a sentry was always placed directly, because that is the only route the bridge offers
   * for those. That was invisible and it was also unactionable: when a post rests because nothing
   * was ever seen standing on it, the backend's own refusal offers the direct route — which can be
   * asked whether the guard it made is alive — and for an NPC there was no way to take it. A
   * sentence an owner cannot act on is the defect, not the advice.
   *
   * The swap is a lookup in both directions over the one class table, so it can only ever produce a
   * guard the other route really accepts. It answers `null` — and the row keeps its plain badge —
   * for a boss, a sentry, a dropship or a drone, because SCUM's `#SpawnBrenner` takes no arguments
   * at all and `#SpawnRazor` takes a shape nobody here has driven. Offering it would be the same
   * defect wearing the other hat.
   */
  function routeAlternative(t) {
    if (t && t.random) return null;                  // it has no class, so there is no other route
    if (!classTable) return null;                    // not fetched yet; the row shows the badge
    var classes = classTable.classes || {};
    var kinds = classTable.kinds || {};
    if (t.route === 'persistent') {
      var code = String(t.spawnName || '');
      var cls = classes[code];
      if (!cls) return null;
      /**
       * ⚠ **THE `label` THAT USED TO BE HERE IS GONE, AND ITS COMMENT IS WHY IT HAD TO GO.** It
       * said "placed directly" and "through the game's own spawn", excused as reaching no screen —
       * and the backend then quoted *set this guard to "placed directly"* at an owner, naming a
       * control that exists in no language including English: the box on this row is a two-option
       * select reading "game spawn" and "gone at restart". An English control name sitting in a
       * field nothing renders is the precedent that makes the next one look reasonable, so there is
       * nothing here to copy. The two words a reader sees are `badge.gameSpawn` and `badge.direct`.
       */
      return { apply: function () {
        t.route = 'spawn'; t.classPath = cls; t.kind = kinds[code] || 'npc'; t.spawnName = '';
      } };
    }
    var path = String(t.classPath || '');
    if (!path || BOSS_PATH.test(path)) return null;  // no lasting route exists for these
    var found = null;
    Object.keys(classes).forEach(function (k) { if (!found && classes[k] === path) found = k; });
    if (!found) return null;
    var lasting = LASTING_KIND[kinds[found] || t.kind];
    if (!lasting) return null;
    return { apply: function () {
      t.route = 'persistent'; t.spawnName = found; t.spawnKind = lasting; t.classPath = '';
    } };
  }

  /**
   * What this guard DOES once it is standing there.
   *
   * Measured on a live server rather than assumed, because "a guard" and "an NPC that walks at you"
   * are different things to put in a zone and the picker's own names do not say which is which.
   */
  function behaviourOf(t) {
    var rnd = randomOf(t);
    if (rnd) {
      return randomNote(rnd.key) + T('pl.loot-zones.behaviour.random',
        ' What appears is not known in advance, and acts as that creature does.');
    }
    var w = guardWordOf(t);
    var kind = t.route === 'persistent' ? String(t.spawnKind || 'armednpc') : String(t.kind || 'npc');
    if (/drifter/i.test(w)) {
      return T('pl.loot-zones.behaviour.drifter',
        'A Drifter walks towards players and does not stay on its place.');
    }
    if (/guard/i.test(w)) {
      return T('pl.loot-zones.behaviour.guard', 'A Guard stands at its place and returns to it.');
    }
    if (kind === 'zombie' || kind === 'puppet' || /zombie|puppet/i.test(w)) {
      return T('pl.loot-zones.behaviour.puppet', 'A puppet wanders like any zombie and drifts off its place.');
    }
    if (looksLikeBoss(t)) {
      return T('pl.loot-zones.behaviour.boss',
        'Stands where placed. A sentry placed this way may never fire.');
    }
    if (kind === 'animal') {
      return T('pl.loot-zones.behaviour.animal', 'An animal, behaving as the game\'s animals do: it moves about on its own.');
    }
    return T('pl.loot-zones.behaviour.other', 'What it does once it is there is the game\'s own behaviour for that class.');
  }

  /**
   * The ONE bridge switch this guard needs, by the label on the bridge's own card.
   *
   * ⚠ A boss needs the boss switch and NOT *Creatures*: the bridge runs its boss guard first and
   * skips the kind's own switch for it, so asking for both would be asking for a switch the spawn
   * never consults.
   */
  // ⚠ `card` and `label` are the BRIDGE'S OWN captions, on the bridge's own cards — the words an
  // owner has to go and find. They are quoted, never translated, exactly as the labels the
  // /bridge-check route hands back are: a translated copy would send somebody looking for a control
  // that does not carry those words.
  function switchFor(t) {
    // ⚠ A RANDOM ROW GOES THROUGH THE GAME'S OWN ADMIN COMMAND, not through the bridge's spawn
    // module, so none of the three spawn switches governs it. Naming one anyway would send an owner
    // to turn on a control that decides nothing about this row — the refusal-that-points-nowhere
    // defect, in the opposite direction.
    if (t.random) return null;
    // ⚠ THE ROUTE IT IS REALLY ON. A guard the plugin moved onto the engine route no longer goes
    // near `spawn.persistent`, and naming that switch would send an owner to turn on a control
    // this guard's spawn never consults — the refusal-that-points-nowhere defect, in the
    // direction where the control exists and simply governs something else.
    if (!onEngineRoute(t)) {
      return { key: 'spawn.persistent', card: 'Precise spawning',
        label: 'Also spawn things that LAST, through the game\'s admin commands' };
    }
    if (looksLikeBoss(t)) {
      return { key: 'spawn.bosses', card: 'Precise spawning', label: 'Bosses (Brenner, Razor, Dropship, Sentry)' };
    }
    return { key: 'spawn.creatures', card: 'Precise spawning',
      label: 'Creatures (animals, puppets, NPCs, drones, sentries)' };
  }

  /** What the Bridge box at the top of the tab said about one switch, or null if it said nothing. */
  function bridgeStateOf(key) {
    var items = (state.bridge && state.bridge.items) || [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].module + '.' + items[i].key === key) return items[i].state;
    }
    return null;
  }

  /** Every guard this whole configuration would really send, across the page default and every zone. */
  function allChosenGuards(c) {
    var out = [];
    [c.sentries || {}].concat((c.zones || []).map(function (z) { return z && z.sentries; }))
      .forEach(function (sm) {
        if (!sm || sm.mode !== 'replace') return;
        chosenGuards(sm.replace || {}).forEach(function (t) { out.push(t); });
      });
    return out;
  }

  /** A small labelled number, for the three that sit side by side on a guard's row. */
  function guardNum(label, control, caption) {
    return h('div', { class: 'lz-ctl' }, [h('small', {}, label), control, caption ? h('small', { 'data-fragment': '' }, caption) : null]);
  }

  // ── a guard's own settings, over the zone's ────────────────────────────────────────────────────
  /**
   * ⚠ **ABSENT MEANS INHERIT, SO THE TEST IS KEY PRESENCE AND NEVER TRUTHINESS.** `0` is "no
   * cooldown at all" and `false` is somebody's answer; both are falsy and both are settings. A
   * truthiness test here draws them as inherited, and the next edit writes the zone's value over the
   * choice somebody made. It is the same rule the backend merges a config by, one layer in.
   */
  function hasOwnKey(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }

  /**
   * What a guard's entry IS, rather than a setting it may have its own copy of.
   *
   * These are never offered as overrides: `classPath` and its siblings are WHICH GUARD this is, and
   * `want` / `count` / `weight` already have their own boxes across the top of the row.
   */
  var GUARD_IDENTITY = ['route', 'kind', 'classPath', 'spawnKind', 'spawnName', 'types',
    'want', 'count', 'weight', 'label',
    // `random` is WHICH GUARD this is — it replaces the class entirely, and is drawn by a control
    // of its own below, so the generic form must not touch it or report it as a leftover.
    //
    // ⚠ `bossAtPlayer` and `_zoneBossAtPlayer` were here for the same reason and are DELIBERATELY
    // GONE. The switch they belonged to has been withdrawn and the backend reads neither, so a
    // value left in somebody's saved config is now exactly what this list is protecting real
    // settings FROM: a key nothing reads. Keeping them here would hide it; letting them through
    // means the overrides fold shows the value, says nothing reads it, and offers Remove it —
    // which is the third state this tab already has for precisely this case.
    'random',
    // `at` and `andAuto` are the guard's own places and are drawn by the places editor; read as a
    // leftover, `andAuto` showed as "And auto · not used · Remove it" while the backend obeys it.
    'at', 'andAuto'];

  /**
   * The words for the keys this page already draws a zone-level row for, so an override reads as the
   * SAME setting rather than as a second one with a different name.
   *
   * A key with no entry here is still offered — humanised, with a control chosen from the value's own
   * kind, which is what the panel's own settings screens do for an ini key nothing declares. So a
   * setting the backend gains is on this screen the day it exists rather than the day somebody
   * remembers this table.
   */
  function guardKey(k) {
    if (k === 'maxGuards') {
      return { label: labMaxGuards(), unit: T('pl.loot-zones.unit.guards', 'guards'), min: 0, max: 50,
        hint: T('pl.loot-zones.gk.maxGuards.hint', 'Every kind of guard together. 0 means as many as there are places.'),
        zoneOnly: T('pl.loot-zones.gk.maxGuards.zoneOnly',
          'Counts every guard in the zone, so it is the zone\'s: "{label}" above.', { label: labMaxGuards() }) };
    }
    if (k === 'cooldownSeconds') {
      return { label: labCooldown(), unit: T('pl.loot-zones.unit.minutes', 'minutes'), scale: MIN, min: 0, max: 60,
        hint: T('pl.loot-zones.gk.cooldown.hint', 'How long the zone waits after sending one before it sends the next.'),
        zoneOnly: T('pl.loot-zones.gk.cooldown.zoneOnly',
          'One guard is sent at a time, so this is the zone\'s: "{label}" above.', { label: labCooldown() }) };
    }
    if (k === 'afterDeathSeconds') {
      return { label: T('pl.loot-zones.set.afterDeath', 'After a guard is killed, wait'),
        unit: T('pl.loot-zones.unit.minutes', 'minutes'), scale: MIN, min: 0, max: 1440,
        hint: T('pl.loot-zones.gk.afterDeath.hint', 'How long this guard\'s place stands empty before its replacement comes.') };
    }
    if (k === 'keepAwayFromPlayers') {
      return { label: T('pl.loot-zones.set.keepAway', 'Never appear closer to a player than'),
        unit: T('pl.loot-zones.unit.metres', 'm'), scale: M, min: 0, max: 1000,
        hint: T('pl.loot-zones.gk.keepAway.hint', 'A place with a player this close waits until they move away.') };
    }
    if (k === 'maxPosts') {
      return { label: labMaxPosts(), unit: T('pl.loot-zones.unit.places', 'places'), min: 1, max: 60,
        zoneOnly: T('pl.loot-zones.gk.maxPosts.zoneOnly',
          'Places are chosen before guards, so this ceiling belongs to the zone: under {fold} above.', { fold: labTechnical() }) };
    }
    if (k === 'postRadius') {
      return { label: T('pl.loot-zones.gk.postRadius', 'How far apart the places are'),
        unit: T('pl.loot-zones.unit.metres', 'm'), scale: M, min: 0, max: 500 };
    }
    return {};
  }

  /** `afterDeathSeconds` -> "After death seconds", for a key nothing here has words for yet. */
  function humanKey(k) {
    var s = String(k).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  /**
   * Which zone settings a guard may hold its own copy of.
   *
   * ⚠ **THE BACKEND'S OWN LIST, NEVER ONE DERIVED HERE.** `/status` publishes `guardOverridable`,
   * and it is three of the six this screen used to work out for itself: `maxGuards`,
   * `cooldownSeconds` and `maxPosts` are zone-wide and an entry carrying one is READ AND DISCARDED.
   * Offering a box for those is a setting somebody can set that nothing implements — the defect
   * `check-config-read` exists for, one layer out — so they are named as the zone's instead of being
   * left to be dropped in silence.
   *
   * ⚠ **AND WITH NO LIST, NOTHING IS OFFERED.** An answer that has not arrived and a backend too old
   * to have the field look alike from here, and guessing in that state is guessing in the direction
   * that invents settings. It costs nothing but capability, and it comes back the moment `/status`
   * answers.
   */
  function allowedGuardKeys() {
    var said = state.status && state.status.guardOverridable;
    return Array.isArray(said) ? said.slice() : null;
  }

  /**
   * Every key this guard's row has to DRAW: the ones it may hold, plus any it is already holding.
   *
   * The second half is not a nicety. Nothing strips an unknown key out of a saved configuration, so
   * a `maxGuards` written onto an entry by an older build of this tab sits there for ever, doing
   * nothing, invisible — and a screen that simply stopped showing it would be the reason nobody
   * could ever take it out again. It is drawn as **not used**, with a button that removes it.
   */
  function overridableKeys(rp, t) {
    var allow = allowedGuardKeys() || [];
    var out = [];
    function add(k) {
      if (GUARD_IDENTITY.indexOf(k) >= 0 || out.indexOf(k) >= 0) return;
      var v = hasOwnKey(t, k) ? t[k] : (rp || {})[k];
      // A block of its own is not something one row can edit — `gameTime` is the one that matters
      // and it has its own rows below, built for a window rather than for a number.
      if (v !== null && typeof v === 'object') return;
      out.push(k);
    }
    allow.forEach(add);
    Object.keys(t || {}).forEach(add);
    return out;
  }

  /** A key an entry is carrying that the backend does not read. */
  function isStaleGuardKey(k) {
    var allow = allowedGuardKeys();
    return !!allow && allow.indexOf(k) < 0;
  }

  /** The zone's own value for one key, in the words the box beside it uses. */
  function showGuardValue(k, v) {
    var meta = guardKey(k);
    if (v === undefined) return T('pl.loot-zones.value.unset', 'nothing set');
    if (typeof v === 'boolean') return v ? T('pl.loot-zones.badge.on', 'on') : T('pl.loot-zones.badge.off', 'off');
    if (v === null || v === '') return T('pl.loot-zones.value.empty', 'empty');
    if (typeof v === 'number') {
      var n = meta.scale ? Math.round((v / meta.scale) * 100) / 100 : v;
      return meta.unit ? T('pl.loot-zones.value.withUnit', '{n} {unit}', { n: n, unit: meta.unit }) : String(n);
    }
    return String(v);
  }

  /** The control for one key, chosen from the value's own kind. */
  function guardValueControl(k, v, on) {
    var meta = guardKey(k);
    if (typeof v === 'boolean') return toggle(v, on);
    if (typeof v === 'number') return numIn(v, on, meta.min, meta.max, meta.unit, meta.scale);
    return txt(v == null ? '' : v, '', on);
  }

  /** How many of this zone's guards carry their own value for one key. */
  function ownersOf(rp, key) {
    return (Array.isArray(rp && rp.types) ? rp.types : [])
      .filter(function (t) { return hasOwnKey(t, key); }).length;
  }

  /**
   * The caption that stops a ZONE-LEVEL number from lying.
   *
   * The mirror of the fold below: a zone number with three guards ignoring it is not the number that
   * governs those guards, and a screen showing it alone reads as though it were.
   */
  function overriddenNote(rp, key) {
    var n = ownersOf(rp, key);
    if (!n) return null;
    return n === 1 ? T('pl.loot-zones.ovr.ownersOne', '1 guard uses its own')
      : T('pl.loot-zones.ovr.ownersMany', '{n} guards use their own', { n: n });
  }

  /** Two captions under one control, either of which may be absent. */
  function caps() {
    var bits = [];
    for (var i = 0; i < arguments.length; i++) if (arguments[i]) bits.push(arguments[i]);
    return bits.length ? bits.join('  ·  ') : null;
  }

  /**
   * One guard's own settings — and, the half that is the whole point, WHICH OF THEM ARE ITS OWN.
   *
   * ⚠ **A SCREEN THAT DRAWS AN INHERITED VALUE AS THOUGH IT WERE SET IS THE DEFECT HERE.** An owner
   * editing what looks like a box for this guard, and finding they have moved every guard in the
   * zone, is exactly the kind of "partly working" this plugin is being rebuilt for. So an inherited
   * row is NEVER an editable box: it is the zone's value in words, marked "from the zone", with one
   * button that makes it this guard's. A row that IS its own carries the box, is marked "set here",
   * and carries the button that gives it back. The two states cannot be confused by looking, and
   * nothing can be changed without also changing which of the two it is.
   */
  function guardOverrides(t, rp, scope, i, patRow) {
    var keys = overridableKeys(rp, t);
    var gt = gameTimeRows(t, rp, patRow);
    if (!keys.length && !gt.rows.length) return null;
    var mine = keys.filter(function (k) { return hasOwnKey(t, k); }).concat(gt.mine);
    // Only a guard's own values are rows; every value it follows is one entry of the "add" menu.
    var add = [];
    var rows = keys.map(function (k) {
      var meta = guardKey(k);
      var own = hasOwnKey(t, k);
      var zoneVal = (rp || {})[k];
      /**
       * ⚠ **A KEY THE BACKEND DOES NOT READ IS NOT AN OVERRIDE, AND MUST NOT LOOK LIKE ONE.** It
       * gets no box and no "set here": a value, the sentence naming the zone control that really
       * governs it, and one button that takes it out.
       */
      if (own && isStaleGuardKey(k)) {
        return h('div', { class: 'lz-ovr stale' }, [
          h('div', { class: 'lz-ovr-head' }, [
            h('span', { class: 'lz-ovr-label' }, meta.label || humanKey(k)),
            h('span', { class: 'lz-badge wait' }, T('pl.loot-zones.ovr.notUsed', 'not used')),
          ]),
          h('div', { class: 'lz-routes' }, [
            h('small', { class: 'lz-ovr-from' }, T('pl.loot-zones.ovr.setOnGuard', 'Set on this guard: {value}',
              { value: showGuardValue(k, t[k]) })),
            h('button', {
              class: 'lz-link', type: 'button', title: T('pl.loot-zones.ovr.staleTitle', 'Take this leftover off the guard'),
              onclick: function () { delete t[k]; markDirty(); },
            }, T('pl.loot-zones.ovr.remove', 'Remove it')),
          ]),
          /**
           * ⚠ **A SETTING THE BACKEND NO LONGER READS IS A THIRD STATE**, and it is neither a
           * window that is closed nor a setting that is not being applied for want of a reading:
           * this one is a leftover that ought to be taken out. Its own key, so a translator is not
           * left choosing between the three.
           */
          h('small', { class: 'lz-warn' }, T('pl.loot-zones.ovr.stale',
            '⚠ This one is not read per guard — whatever is set here '
            + 'is ignored. {where}', { where: meta.zoneOnly || T('pl.loot-zones.ovr.stale.zone', 'It belongs to the zone.') })),
        ]);
      }
      if (!own) {
        // Seeded from what it was ALREADY following, so taking its own value changes nothing until a
        // number is typed. Where the zone has nothing either, the row opens on the empty shape its
        // words imply: a number where this page has a unit for the key, and a box otherwise.
        add.push({ label: (meta.label || humanKey(k)) + '  ·  ' + (zoneVal === undefined
          ? T('pl.loot-zones.ovr.noZoneValue', 'The zone has no value either, so the plugin default applies.')
          : T('pl.loot-zones.ovr.zoneValue', 'The zone\'s: {value}', { value: showGuardValue(k, zoneVal) })),
        set: function () { t[k] = (zoneVal === undefined || zoneVal === null) ? (meta.unit ? 0 : '') : zoneVal; } });
        return null;
      }
      return h('div', { class: 'lz-ovr own' }, [
        h('div', { class: 'lz-ovr-head' }, [
          h('span', { class: 'lz-ovr-label' }, meta.label || humanKey(k)),
          h('span', { class: 'lz-badge on' }, T('pl.loot-zones.ovr.setHere', 'set here')),
        ]),
        h('div', { class: 'lz-routes' }, [
          guardValueControl(k, t[k], function (v) { t[k] = v; markDirty(); }),
          h('button', {
            class: 'lz-link', type: 'button',
            title: T('pl.loot-zones.ovr.useZoneTitle', 'Drop this guard\'s own value and follow the zone again'),
            // `delete`, never a write of the zone's value: the two are indistinguishable today and
            // opposite the moment the zone's own number is changed.
            onclick: function () { delete t[k]; markDirty(); },
          }, T('pl.loot-zones.ovr.useZone', 'Use the zone\'s')),
        ]),
        meta.hint ? h('small', {}, meta.hint) : null,
      ]);
    }).filter(Boolean);
    add = add.concat(gt.add);
    var all = rows.concat(gt.rows);
    if (add.length) {
      all.push(h('select', {
        class: 'lz-ovr-add', 'aria-label': T('pl.loot-zones.ovr.add', 'Give this guard its own value for…'),
        onchange: function () { var a = add[this.selectedIndex - 1]; if (a) { a.set(); markDirty(); } },
      }, [h('option', { value: '' }, T('pl.loot-zones.ovr.add', 'Give this guard its own value for…'))]
        .concat(add.map(function (a, n) { return h('option', { value: String(n) }, a.label); }))));
    }
    if (mine.length) {
      all.push(h('div', { class: 'lz-actions' }, [
        h('button', {
          class: 'secondary', type: 'button',
          title: T('pl.loot-zones.ovr.followAllTitle', 'Drop this guard\'s own values and follow the zone for all of them'),
          onclick: function () {
            keys.forEach(function (k) { if (hasOwnKey(t, k)) delete t[k]; });
            delete t.gameTime;
            markDirty();
          },
        }, [icon('refresh'), T('pl.loot-zones.ovr.followAll', 'Follow the zone for all {n}', { n: mine.length })]),
      ]));
    }
    all.push(h('small', { 'data-fragment': '' }, T('pl.loot-zones.ovr.foot',
      'Unset values follow the zone; "{maxGuards}", "{cooldown}" and the place limit are zone-wide.',
      { maxGuards: labMaxGuards(), cooldown: labCooldown() })));
    var total = keys.length + (gt.rows.length ? GT_KEY.length : 0);
    return more('ovr:' + scope + ':' + i,
      T('pl.loot-zones.ovr.fold', '{title}  ·  {state}', {
        title: labPerGuard(),
        state: mine.length
          ? T('pl.loot-zones.ovr.foldSome', '{n} of {total} set here', { n: mine.length, total: total })
          : T('pl.loot-zones.ovr.foldNone', 'all {total} from the zone', { total: total }),
      }),
      all,
      // Open where this guard really differs from its zone — that is the whole thing this fold is
      // for, and a difference behind a click is a difference nobody finds.
      mine.length > 0);
  }

  // ── a guard's own hours, on the GAME'S clock ──────────────────────────────────────────────────
  /**
   * ⚠ **THE UNIT IS GAME HOURS AND IT IS SAID BESIDE EVERY NUMBER.** This tree has shipped three
   * duration bugs from a bare figure on a screen, and this one is the easiest of all to misread: the
   * game's clock runs at the owner's own `TimeOfDaySpeed`, so "from 21 to 5" is a stretch of the
   * game's night rather than eight hours of anybody's evening.
   *
   * The window is three keys — `enabled`, `fromHour`, `toHour` — merged over the zone's ONE KEY AT A
   * TIME by the backend, so they are drawn one at a time here too. `0` is midnight and is a value
   * somebody chose, so every test is key presence.
   */
  var GT_KEY = ['enabled', 'fromHour', 'toHour'];
  /** That window's three labels and their captions, each written literally at its own key. */
  function gtLabel(k) {
    if (k === 'enabled') return T('pl.loot-zones.set.gameHours', 'Only at these game hours');
    if (k === 'fromHour') return T('pl.loot-zones.gt.from', 'From');
    return T('pl.loot-zones.gt.to', 'Until');
  }
  function gtCaption(k) {
    if (k === 'fromHour') return T('pl.loot-zones.gt.from.cap', 'game clock, this hour included');
    if (k === 'toHour') return T('pl.loot-zones.gt.to.cap', 'game clock, this hour NOT included');
    return null;
  }

  function gameTimeRows(t, rp, patRow) {
    var zoneGT = (rp && rp.gameTime && typeof rp.gameTime === 'object') ? rp.gameTime : null;
    var ownGT = (t.gameTime && typeof t.gameTime === 'object') ? t.gameTime : null;
    // The zone has no window block at all on a backend that predates it: nothing to inherit from
    // and nothing to offer, which is not the same as a window that is switched off.
    if (!zoneGT && !ownGT) return { rows: [], mine: [], add: [] };
    var mine = [];
    var add = [];
    var eff = function (k) { return (ownGT && hasOwnKey(ownGT, k)) ? ownGT[k] : (zoneGT || {})[k]; };
    var rows = GT_KEY.map(function (k) {
      var own = !!(ownGT && hasOwnKey(ownGT, k));
      if (own) mine.push('gameTime.' + k);
      var zoneVal = (zoneGT || {})[k];
      var write = function (v) {
        if (!t.gameTime || typeof t.gameTime !== 'object') t.gameTime = {};
        t.gameTime[k] = v; markDirty();
      };
      var giveBack = function () {
        if (t.gameTime) {
          delete t.gameTime[k];
          if (!Object.keys(t.gameTime).length) delete t.gameTime;
        }
        markDirty();
      };
      if (!own) {
        add.push({ label: gtLabel(k) + '  ·  ' + T('pl.loot-zones.ovr.zoneValue', 'The zone\'s: {value}', {
          value: k === 'enabled'
            ? (zoneVal ? T('pl.loot-zones.badge.on', 'on') : T('pl.loot-zones.badge.off', 'off'))
            : (zoneVal == null ? T('pl.loot-zones.value.unset', 'nothing set')
              : T('pl.loot-zones.gt.clockValue', '{t} (game clock)', { t: hhmm(zoneVal) })),
        }), set: function () { write(zoneVal === undefined ? (k === 'enabled' ? false : 0) : zoneVal); } });
        return null;
      }
      return h('div', { class: 'lz-ovr own' }, [
        h('div', { class: 'lz-ovr-head' }, [
          h('span', { class: 'lz-ovr-label' }, gtLabel(k)),
          h('span', { class: 'lz-badge on' }, T('pl.loot-zones.ovr.setHere', 'set here')),
        ]),
        h('div', { class: 'lz-routes' }, [
          k === 'enabled'
            ? toggle(!!ownGT[k], function (v) { write(v); })
            : numIn(ownGT[k], function (v) { write(Math.max(0, Math.min(24, v))); }, 0, 24, T('pl.loot-zones.unit.gameHours', 'game hours')),
          h('button', {
            class: 'lz-link', type: 'button', title: T('pl.loot-zones.ovr.useZoneWindowTitle', 'Follow the zone\'s window again'),
            onclick: giveBack,
          }, T('pl.loot-zones.ovr.useZone', 'Use the zone\'s')),
        ]),
        gtCaption(k) ? h('small', {}, gtCaption(k)) : null,
      ]);
    }).filter(Boolean);
    // One sentence under the three, saying what they add up to and what is really happening now.
    rows.push(h('small', {}, gameTimeSentence(eff, patRow, t)));
    return { rows: rows, mine: mine, add: add };
  }

  /** A whole game hour as a clock face. The window bounds are whole hours by the backend's own rule. */
  function hhmm(v) {
    var n = Math.max(0, Math.min(24, Math.round(Number(v) || 0)));
    return (n === 24 ? '24' : ('0' + n).slice(-2)) + ':00';
  }
  /**
   * The game's clock READING, which is not a whole hour.
   *
   * ⚠ Rounding it to one loses the half the reader is standing in — 22.5 is half past ten at night
   * and `hhmm` would print it as eleven. Different question, different formatter.
   */
  function gameClockText(v) {
    var n = Math.max(0, Math.min(24, Number(v) || 0));
    var hrs = Math.floor(n);
    var mins = Math.round((n - hrs) * 60);
    if (mins === 60) { hrs += 1; mins = 0; }
    return ('0' + (hrs % 24)).slice(-2) + ':' + ('0' + mins).slice(-2);
  }

  /**
   * What this guard's window means — and, when a patrol has run, whether it is IN FORCE.
   *
   * ⚠ **`applied` IS NOT `open`, AND THAT IS THE WHOLE SENTENCE.** When the game's clock cannot be
   * read the window is deliberately NOT applied and guards go on being sent exactly as they were
   * before anybody set one: closing instead would quietly disarm every zone the moment a bridge
   * switch went off. So a screen that shows only "open" or "closed" is telling a reader a schedule
   * is running when nothing of the sort is happening, and this says which of the three it is, every
   * round.
   */
  function gameTimeSentence(eff, patRow, t) {
    if (!eff('enabled')) {
      return T('pl.loot-zones.gt.noHours', 'No hours set: this guard is sent whenever the zone is being looked after.');
    }
    var from = eff('fromHour'); var to = eff('toHour');
    /**
     * Three whole sentences rather than one with two optional clauses posted into the middle of it.
     * The two conditions cannot both hold — `from > to` and `from === to` are exclusive, and so are
     * `from > to` and 0..24 — so there are exactly three, and each is a sentence a translator can
     * read end to end.
     */
    var wraps = Number(from) > Number(to);
    var always = Number(from) === Number(to) || (Number(from) === 0 && Number(to) === 24);
    var vars = { from: hhmm(from), to: hhmm(to) };
    var base = wraps
      ? T('pl.loot-zones.gt.base.wraps', 'Sent between {from} and {to} game time, across midnight. Guards already standing stay when it closes.', vars)
      : (always
        ? T('pl.loot-zones.gt.base.always', 'Sent between {from} and {to} game time, which covers every hour.', vars)
        : T('pl.loot-zones.gt.base', 'Sent between {from} and {to} game time. Guards already standing stay when it closes.', vars));
    var w = patWindowOf(patRow, t);
    if (!w) return base;
    /**
     * ⚠ **THREE STATES, THREE KEYS, AND THE FIRST TWO ARE OPPOSITES.**
     *
     *   notApplied  the clock could not be read, so the window is being IGNORED and every guard is
     *               sent exactly as it was before anybody set hours. Nothing is disarmed.
     *   closed      the window is in force and shut right now, so these posts are held back.
     *   open        the window is in force and open.
     *
     * A language that used one sentence for the first two would tell an owner their guards are held
     * back when they are all being sent, or that a zone is working when its hours were thrown away.
     */
    if (w.applied === false) {
      return base + T('pl.loot-zones.gt.notApplied',
        ' ⚠ Not applied: game clock unreadable, so guards come at any hour. See note above.');
    }
    return base + (w.open ? T('pl.loot-zones.gt.open', ' It is open right now.')
      : T('pl.loot-zones.gt.closed', ' It is closed right now, so these posts are '
        + 'not being filled.'));
  }

  /** The window row the last patrol published for THIS guard, matched on the game's own word. */
  function patWindowOf(patRow, t) {
    var list = (patRow && Array.isArray(patRow.types)) ? patRow.types : [];
    var word = guardWordOf(t);
    for (var i = 0; i < list.length; i++) {
      if (list[i] && String(list[i].word || '') === word && list[i].window) return list[i].window;
    }
    return null;
  }

  // ══════════════════════════════════════════════════════════════════════════════════════════════
  // WHERE A GUARD STANDS — the owner's own coordinates, per guard
  // ══════════════════════════════════════════════════════════════════════════════════════════════
  //
  // ⚠ **UNTIL NOW THE PLUGIN DECIDED WHERE AND THE OWNER DECIDED HOW MANY, AND THERE WAS NO THIRD
  // OPTION.** A creature could appear in exactly five kinds of place and not one of them could be
  // chosen: where a sentry had just been cleared, at one of a handful of cell centres of a regular
  // grid laid over the rectangle (identical every patrol and every restart — the whole of *"they
  // spawn in the same places"*), in a ring round a player on a server that allows no NPCs, on a
  // floor somebody had personally walked on underground, or shuffled a few metres after repeated
  // failures. None of that is a coordinate and none of it is the owner's.
  //
  // So a guard entry may now carry its own list of points. Absent, or empty, is exactly what every
  // configuration written before today has and behaves exactly as it does today — this is additive
  // by key presence and nothing already saved changes meaning.
  //
  // ⚠ **A POINT THAT CANNOT BE USED IS REFUSED BY NAME AND IS NEVER MOVED.** Somebody who typed a
  // coordinate meant that coordinate, and quietly standing the guard thirty metres away is the
  // sentry-swap failure this project already records for artwork, in the one place where it puts a
  // boss somewhere nobody chose. That is the backend's promise; what this screen owes is the three
  // ways of getting a coordinate that is right in the first place.

  /**
   * What the game said about a point, keyed by the POINT — its three numbers — and never by where
   * it sits in the list.
   *
   * ⚠ A verdict belongs to the coordinate it was taken at. Keying it on a position would leave
   * yesterday's answer sitting under a number somebody has since retyped, which is the one shape
   * that makes a check button worse than no check button. Change a digit and the old answer is
   * simply no longer about this point, which a key of the coordinates gives for nothing.
   */
  var spotSaid = {};
  function spotKey(p) { return [p && p.x, p && p.y, p && p.z].join('|'); }
  function spotReady(p) {
    return !!p && [p.x, p.y, p.z].every(function (v) { return v != null && v !== '' && isFinite(Number(v)); });
  }
  function atList(t) { return Array.isArray(t.at) ? t.at : []; }
  function atUsed(t) { return atList(t).filter(function (p) { return p && p.on !== false; }).length; }

  /**
   * ONE COORDINATE, IN CENTIMETRES.
   *
   * ⚠ **NOT metres, and not through numIn.** Every other distance on this page is a LENGTH and is
   * shown in the unit a person thinks in; this is a POSITION, and the game, the map, the bridge and
   * the console all speak the same centimetres — so converting it would mean an owner reading a
   * number off one screen and typing a different one into this.
   *
   * ⚠ **AN EMPTIED BOX WRITES null, NEVER 0.** Number('') is 0, and 0,0,0 is a real place on the
   * island: the admin console shipped that exact defect once and read an empty form as "aimed at
   * the origin". Deleting a figure is somebody clearing a box, not somebody choosing the map's
   * corner, and the check button refuses an incomplete point rather than guessing at it.
   */
  function coordIn(v, on) {
    var i = typed(h('input', { class: 'lz-in lz-num', type: 'number', step: '1',
      value: (v == null || v === '') ? '' : String(Math.round(Number(v))) }));
    i.addEventListener('change', function () {
      if (i.value === '' || !isFinite(Number(i.value))) { on(null); return; }
      on(Math.round(Number(i.value)));
    });
    return h('span', { class: 'lz-unitbox' }, [i, h('small', { class: 'lz-unit' }, T('pl.loot-zones.unit.cm', 'cm'))]);
  }

  /** The game's own reason, in a word this page has. A code it does not know answers null. */
  function spotKindWord(code) {
    if (code === 'water') return T('pl.loot-zones.at.kind.water', 'it is in water');
    if (code === 'structure') return T('pl.loot-zones.at.kind.structure', 'a structure is in the way');
    if (code === 'indoors') return T('pl.loot-zones.at.kind.indoors', 'it is inside a building');
    if (code === 'outside') return T('pl.loot-zones.at.kind.outside', 'it is outside this zone');
    if (code === 'no_ground') return T('pl.loot-zones.at.kind.noGround', 'there is nothing here to stand on');
    return null;
  }

  /**
   * What the game answered, drawn as one of THREE things.
   *
   * ⚠ **"unknown" IS NOT A REJECTION AND MUST NOT BE PAINTED AS ONE.** A point in a tunnel with
   * nobody down there answers unknown, and so does a point in a level the server has not streamed
   * in — SCUM puts nothing into a place no player is near, which is the ordinary state of most of
   * the island. Drawing that in red tells an owner their correct coordinate is wrong and sends them
   * to change the one thing that was right.
   *
   * ⚠ And the environment word the route can carry is DELIBERATELY NOT PRINTED. It is the game's
   * own token (Indoor_Medium, Outdoor_Large), the manager's one resolver has never heard of it, and
   * a raw identifier in front of an owner is the defect this page already has a rule about. Whether
   * the spot is underground is the half a reader actually wants and it comes back as a boolean.
   */
  function spotVerdict(said) {
    if (said === 'asking') return note('', T('pl.loot-zones.at.checking', 'Asking the game about this spot…'));
    if (!said) return null;
    if (said.ok === true) {
      return note('good', T('pl.loot-zones.at.ok', 'The game takes this spot. The ground under it is at {z} cm.',
        { z: (said.z == null ? '?' : Math.round(Number(said.z))) })
        + (said.underground ? ' ' + T('pl.loot-zones.at.ok.under', 'It is underground.') : '')
        + (said.note ? ' ' + String(said.note) : ''));
    }
    if (said.code === 'unknown' || !said.code) {
      return note('wait', T('pl.loot-zones.at.unknown',
        'The game could not check this spot. {why} Kept as typed; needs a player near.', { why: said.why ? String(said.why) : '' }));
    }
    var kind = spotKindWord(said.code);
    return note('bad', kind
      ? T('pl.loot-zones.at.no', 'The game will not take this spot — {kind}. {why}',
        { kind: kind, why: said.why ? String(said.why) : '' })
      : T('pl.loot-zones.at.no.plain', 'The game will not take this spot: {why}',
        { why: String(said.why || said.code || '') }));
  }

  /**
   * One point on one guard: three numbers, a facing, the owner's own note, a switch, and the
   * game's own verdict.
   *
   * ⚠ The NOTE is the owner's data and is never keyed, never translated and never rewritten — the
   * same rule this file already keeps for a zone's name, a message template and a loot folder.
   */
  function pointRow(t, p, pi, zoneId) {
    var said = spotSaid[spotKey(p)];
    var off = p.on === false;
    return h('div', { class: 'lz-pt' + (off ? ' off' : '') }, [
      h('div', { class: 'lz-ovr-head' }, [
        h('span', { class: 'lz-sub-n' }, String(pi + 1)),
        toggle(!off, function (v) { p.on = v; markDirty(); }, off
          ? T('pl.loot-zones.at.offWord', 'not used') : T('pl.loot-zones.at.onWord', 'in use')),
        h('button', {
          class: 'lz-del', type: 'button', title: T('pl.loot-zones.at.remove', 'Remove this point'),
          onclick: function () {
            var l = atList(t);
            l.splice(pi, 1);
            if (!l.length) delete t.at;
            markDirty();
          },
        }, [icon('close')]),
      ]),
      h('div', { class: 'lz-routes' }, [
        // The axis letters are notation rather than words and are the same in every language SCUM
        // ships, so they are literals. The unit beside each box is translated.
        guardNum('X', coordIn(p.x, function (v) { p.x = v; markDirty(); })),
        guardNum('Y', coordIn(p.y, function (v) { p.y = v; markDirty(); })),
        guardNum('Z', coordIn(p.z, function (v) { p.z = v; markDirty(); })),
        guardNum(T('pl.loot-zones.at.facing', 'Facing'),
          numIn(p.yaw == null ? 0 : p.yaw, function (v) { p.yaw = v; markDirty(); }, 0, 360,
            T('pl.loot-zones.unit.degrees', '°')),
          T('pl.loot-zones.at.facing.cap', 'which way it looks')),
      ]),
      row(T('pl.loot-zones.at.note', 'Your note'),
        txt(p.note, T('pl.loot-zones.at.note.ph', 'e.g. the tunnel mouth'), function (v) { p.note = v; markDirty(); }),
        T('pl.loot-zones.at.note.hint', 'For you, not for the game. It is never shown to players and never translated.')),
      h('div', { class: 'lz-actions' }, [
        h('button', {
          class: 'secondary', type: 'button', onclick: function () {
            if (!spotReady(p)) { SSA.toast(T('pl.loot-zones.at.checkNeeds', 'Type all three numbers first.')); return; }
            var key = spotKey(p);
            spotSaid[key] = 'asking';
            render();
            api('/check-spot', { method: 'POST', body: { id: zoneId, x: p.x, y: p.y, z: p.z } })
              .then(function (r) {
                // ⚠ An answer with no verdict in it at all is the route being absent or the fetch
                // having been turned into {} — which is silence, and silence is "unknown" rather
                // than a refusal of the coordinate.
                spotSaid[key] = (r && typeof r === 'object' && ('ok' in r)) ? r
                  : { ok: false, code: 'unknown', why: T('pl.loot-zones.at.noRoute',
                    'This plugin\'s backend did not answer — it may be older than this screen.') };
                render();
              })
              .catch(function (err) {
                spotSaid[key] = { ok: false, code: 'unknown',
                  why: SSA.apiError ? SSA.apiError(err) : ((err && err.message) || '') };
                render();
              });
          },
        }, [icon('eye'), T('pl.loot-zones.at.check', 'Check this spot')]),
        h('small', { 'data-fragment': '' }, T('pl.loot-zones.at.check.cap',
          'Asks the game what is there. Nothing is sent or saved.')),
      ]),
      spotVerdict(said),
    ]);
  }

  /**
   * THE GUARD ENTRY AGAIN, AFTER THE PANEL HAS TAKEN THE READER TO THE MAP AND BROUGHT THEM BACK.
   *
   * ⚠ **COMING BACK RE-RENDERS THIS TAB, AND THIS TAB'S OWN render() CALLS refresh().** On a page
   * with nothing unsaved that REPLACES state.cfg with what the server holds — so the entry a click
   * handler captured before the call is an orphan by the time the answer arrives, and a point
   * written into it is written into nothing at all. Nothing throws and nothing is on screen: the
   * owner picks a spot on the map, comes back, and the list is exactly as they left it. The SDK
   * says so in as many words beside pickOnMap.
   *
   * ⚠ And a POSITION IS NOT AN IDENTITY. The entry is found again by zone and index and then
   * CHECKED against what was there before, because a config re-read in between can carry a
   * different list — and attaching somebody's coordinate to whatever now sits at that index is the
   * swap failure this project already records, in the place where it puts a boss somewhere nobody
   * chose. It refuses and says so rather than guessing.
   */
  function guardAgain(zoneId, i, was) {
    // A zone's own block, or the open variant's draft (`zone::vN`), found again by its scope.
    var sm = sentriesOfScope(zoneId);
    var list = (sm && sm.replace && sm.replace.types) || null;
    var t = Array.isArray(list) ? list[i] : null;
    if (!t) return null;
    if (guardWordOf(t) !== guardWordOf(was)) return null;
    if (String(t.route || '') !== String(was.route || '')) return null;
    return t;
  }

  /**
   * The whole fold for one guard: its points, whether the zone may add its own beside them, and
   * the three ways of getting a coordinate.
   */
  function guardPlaces(t, zoneId, i) {
    /**
     * ⚠ **THE EXPLANATIONS IN HERE BELONG TO ONE GUARD, AND THE SCOPE ONLY WENT AS DEEP AS THE
     * ZONE.** `row()` keys an open explanation on `hintScope + '|' + label`, and the scope set
     * around a zone's block is the ZONE — which is right for every other row on this page, because
     * every one of those appears once per zone. These appear once per GUARD and carry the same
     * labels, so opening "Your note" on the first guard opened it on all eight, and closing it
     * closed them all: exactly the defect the scope was introduced for, one level further in.
     *
     * Set around this block and put back after it, which is what the zone's own scope does.
     */
    var outerScope = hintScope;
    hintScope = outerScope + '|g' + i;
    try {
      return guardPlacesInner(t, zoneId, i);
    } finally {
      hintScope = outerScope;
    }
  }
  function guardPlacesInner(t, zoneId, i) {
    var pts = atList(t);
    var used = atUsed(t);
    var addPoint = function (p) {
      if (!Array.isArray(t.at)) t.at = [];
      t.at.push(p);
      markDirty();
    };
    var kids = [];

    kids.push(h('p', { class: 'lz-lead' }, !pts.length
      ? T('pl.loot-zones.at.none',
        'No point set: the zone places this guard. Add one below to choose.')
      : (t.andAuto
        ? T('pl.loot-zones.at.also',
          'This guard stands at {points} of your own and at the zone\'s places.',
          { points: nPoints(used) })
        : T('pl.loot-zones.at.only',
          'Stands only at {points} of your own. A rejected point is refused, never moved nearby.',
          { points: nPoints(used) }))));

    /**
     * ⚠ **THE TWO THINGS A BOSS AT A CHOSEN POINT COSTS, ON THE SCREEN AND NOT ONLY IN THE CODE.**
     * Both are surprises and an owner meets them at the worst possible moment — one of them the
     * morning after a restart, and the other as a server that is no longer running.
     */
    if (looksLikeBoss(t)) {
      kids.push(h('small', { class: 'lz-warn' }, T('pl.loot-zones.at.boss.gone',
        '⚠ A boss at your own point is lost on restart; the zone replaces it.')));
      kids.push(h('small', { 'data-fragment': '' }, T('pl.loot-zones.at.boss.class',
        'Placed from the blueprint class you pick; only that kind has behaviour.')));
    }

    pts.forEach(function (p, pi) { kids.push(pointRow(t, p, pi, zoneId)); });

    // Two points with the same three numbers are one place asked for twice — worth a word, since
    // nothing refuses it and the second simply never has anybody standing on it.
    var seen = {};
    var twin = false;
    pts.forEach(function (p) {
      if (!spotReady(p)) return;
      var k = spotKey(p);
      if (seen[k]) twin = true;
      seen[k] = true;
    });
    if (twin) {
      kids.push(note('wait', T('pl.loot-zones.at.twin',
        'Two points are identical. Change or remove one.')));
    }
    if (pts.length && pts.some(function (p) { return !spotReady(p); })) {
      kids.push(note('wait', T('pl.loot-zones.at.incomplete',
        'A point with an empty box is skipped. Fill all three numbers or remove it.')));
    }

    if (pts.length) {
      kids.push(row(T('pl.loot-zones.at.andAuto', 'Also use the places the zone chooses'),
        toggle(!!t.andAuto, function (v) { t.andAuto = v; markDirty(); }),
        T('pl.loot-zones.at.andAuto.hint',
          'Off: only your points above. On: the zone\'s own places too, yours first.')));
    }

    var buttons = [
      h('button', {
        class: 'secondary', type: 'button',
        onclick: function () { addPoint({ x: null, y: null, z: null, yaw: 0, note: '', on: true }); },
      }, [icon('target'), T('pl.loot-zones.at.add', 'Add a point')]),
      h('button', {
        class: 'secondary', type: 'button',
        // ⚠ THE RESOLVER, never `addPoint` — see `takePlayerPosition` for the window this closes.
        onclick: function () { takePlayerPosition(function () { return guardAgain(zoneId, i, t); }); },
      }, [icon('user'), T('pl.loot-zones.at.fromPlayer', 'Take a player\'s position')]),
    ];
    /**
     * ⚠ **FEATURE-DETECTED, AND THE BUTTON IS SIMPLY NOT DRAWN WHERE THE PANEL CANNOT DO IT.** The
     * panel's own map has had a placing mode for a long time and it was never handed to plugins;
     * SSA.showOnMap is one-way. Where the manager offers the other direction this uses it, and on
     * every manager that does not, an owner loses this button and NOTHING else — the typed boxes
     * and the player's position are both whole ways of naming a point on their own. That is what
     * keeps minManagerVersion where it is. Both halves are tested, the way canPickItem() is beside
     * pickItem() above: an SDK that has the function and a panel that cannot open the map are
     * different states and only the second has a capability flag.
     *
     * ⚠ **A MAP IS A PICTURE AND A PICTURE HAS TWO AXES.** The panel deliberately hands back no z,
     * and { ground: true } puts its line trace in a box of its own with three shapes rather than a
     * number: a reading, an explicit null for "asked and nothing could answer", and no key at all
     * for "never asked". The reading starts in the SKY, so indoors it is the ROOF — which is the
     * measured rule this tree already has about tracing from above — and that is said to the owner
     * rather than written into a box as though somebody had stood there.
     */
    if (typeof SSA.pickOnMap === 'function' && (!SSA.canPickOnMap || SSA.canPickOnMap())) {
      buttons.push(h('button', {
        class: 'secondary', type: 'button',
        onclick: function () {
          Promise.resolve(SSA.pickOnMap({
            // The panel puts this on the map as text and translates nothing: only the plugin knows
            // what it is asking for, so the sentence is ours and is already in the reader's words.
            note: T('pl.loot-zones.at.pickMap.note', 'Tap the map where {name} should stand.',
              { name: prettyGuard(t) }),
            ground: true,
          })).then(function (at) {
            if (!at) return;                                   // cancelled, which is an answer
            var now = guardAgain(zoneId, i, t);
            if (!now) {
              SSA.toast(T('pl.loot-zones.at.pickMap.gone',
                'The guard list changed while the map was open. Nothing was added — pick again.'));
              return;
            }
            var g = at.ground;
            var gz = (g && isFinite(Number(g.z))) ? Math.round(Number(g.z)) : null;
            if (!Array.isArray(now.at)) now.at = [];
            now.at.push({ x: Math.round(Number(at.x)), y: Math.round(Number(at.y)), z: gz,
              yaw: 0, note: '', on: true });
            markDirty();
            SSA.toast(gz == null
              ? T('pl.loot-zones.at.pickMap.noHeight',
                'The map gave no height. Type Z, or use a player\'s position.')
              : T('pl.loot-zones.at.pickMap.sky',
                'Height is taken from above: over a building, that is the roof. Check it.'));
          }).catch(function () { /* the picker settled on its own */ });
        },
      }, [icon('map'), T('pl.loot-zones.at.pickMap', 'Pick it on the map')]));
    }
    kids.push(h('div', { class: 'lz-actions' }, buttons));
    kids.push(h('small', { 'data-fragment': '' }, T('pl.loot-zones.at.coords.hint',
      'Centimetres, as in game, map and console. In tunnels, stand there and press "{button}".',
      { button: T('pl.loot-zones.at.fromPlayer', 'Take a player\'s position') })));

    return more('at:' + (zoneId || 'default') + ':' + i,
      T('pl.loot-zones.at.fold', '{title}  ·  {state}', {
        title: T('pl.loot-zones.at.title', 'Where it stands'),
        state: used
          ? T('pl.loot-zones.at.foldSome', '{points} of its own', { points: nPoints(used) })
          : T('pl.loot-zones.at.foldNone', 'wherever the zone puts it'),
      }),
      kids,
      // Open where this guard really has points of its own, for the same reason the overrides fold
      // opens on a difference: a difference behind a click is a difference nobody finds.
      used > 0);
  }

  /**
   * WHO IS ONLINE AND WHERE THEY ARE STANDING — the answer to the hardest half of "it does not work
   * in tunnels".
   *
   * ⚠ **AN EMPTY LIST HAS TWO CAUSES AND THEY ARE NOT THE SAME SENTENCE.** "Nobody is on the
   * server" is something an owner fixes by walking somewhere; "the bridge could not be asked" is
   * something they fix by starting a server or switching a module on. One list with one sentence
   * over it sends half of them to do the wrong thing, so the route's own reason is printed word for
   * word where there is one and the ordinary case gets its own words where there is not.
   */
  /**
   * ⚠ **`again()`, AND NOT AN ENTRY CAPTURED BEFORE THE DIALOG OPENED.** This dialog stays open for
   * as long as somebody reads it, and the tab polls every fifteen seconds — a poll on a page with
   * nothing unsaved REPLACES `state.cfg` with what the server holds. So an entry captured when the
   * button was pressed is an orphan by the time the reader picks a player out of the list, and the
   * point is written into an object nothing renders: no error, no toast, and a list exactly as
   * they left it. It is the same window `guardAgain` exists for on the map picker, only far wider,
   * because a dialog waits for a person rather than for a promise.
   */
  /**
   * `use(target, player)` is what the caller does with the position. Absent, it adds a point to a
   * guard, which is what every caller did when this dialog was written; the zone's own centre wants
   * the same list and a different destination, and two copies of a dialog about who is online would
   * be two sets of the three sentences above to keep in step.
   */
  function takePlayerPosition(again, use) {
    Promise.resolve(api('/positions')).then(function (r) {
      var list = (r && Array.isArray(r.players)) ? r.players : [];
      var kids = [];
      var dlg = null;
      if (!list.length) {
        kids.push(h('p', { class: 'lz-note wait' }, (r && r.why)
          ? String(r.why)
          : T('pl.loot-zones.at.players.nobody',
            'Nobody is online. Stand where the guard should go, then press this again.')));
      } else if (r.source === 'saved') {
        // A saved position is where the game last WROTE somebody down, which is not where they are
        // standing. Said before the list rather than after it, because it decides what the numbers
        // in the list mean.
        kids.push(h('p', { class: 'lz-note wait' }, T('pl.loot-zones.at.players.saved',
          'Saved positions, not live ones. Stand still until the server saves, then ask again.')));
      }
      list.forEach(function (pl) {
        kids.push(h('div', { class: 'lz-routes' }, [
          h('b', {}, String(pl.name || '')),
          h('small', { 'data-fragment': '' }, T('pl.loot-zones.at.players.at', 'at {x}, {y}, {z}',
            { x: Math.round(Number(pl.x) || 0), y: Math.round(Number(pl.y) || 0), z: Math.round(Number(pl.z) || 0) })),
          // The route's own words about this one player, where it has any. Never re-worded here.
          pl.note ? h('small', {}, String(pl.note)) : null,
          h('button', {
            class: 'secondary', type: 'button',
            onclick: function () {
              var t = again();
              if (dlg && dlg.close) dlg.close();
              if (!t) {
                SSA.toast(T('pl.loot-zones.at.players.gone',
                  'The guard list changed while this was open. Nothing was added — open it again.'));
                return;
              }
              if (typeof use === 'function') { use(t, pl); return; }
              if (!Array.isArray(t.at)) t.at = [];
              t.at.push({ x: Math.round(Number(pl.x)), y: Math.round(Number(pl.y)), z: Math.round(Number(pl.z)),
                yaw: 0, note: pl.note ? String(pl.note) : '', on: true });
              markDirty();
              SSA.toast(T('pl.loot-zones.at.players.took', 'Added the spot {name} is standing on.',
                { name: String(pl.name || '') }));
            },
          }, [icon('check'), T('pl.loot-zones.at.players.use', 'Use where they are standing')]),
        ]));
      });
      dlg = SSA.modal({
        title: T('pl.loot-zones.at.players.title', 'Take a player\'s position'),
        body: h('div', { class: 'lz-lines' }, kids),
      });
    }).catch(failed(T('pl.loot-zones.fail.positions', 'Could not ask who is online')));
  }

  /**
   * Who guards the zone — one ROW per guard, and every number on it editable.
   *
   * ⚠ **THE CHIP THIS REPLACES COULD NOT EXPRESS WHAT WAS BEING ASKED FOR.** `count` and `weight`
   * have been in the configuration since the list existed and nothing on this page could change
   * either: a guard was added with both hard-coded to 1, and the chip only ever DISPLAYED the count.
   * So *how many of these stand in my zone* — the question the whole guard section is for — was a
   * setting an owner could hold and no screen could draw.
   *
   * `want` is the key that answers it: how many of THIS guard the zone should hold. Absent, or 0, is
   * exactly the behaviour every configuration written before it has, so nothing already set changes
   * meaning.
   */
  function guardRows(rp, sm, pat, scope) {
    var types = rp.types || (rp.types = []);
    var addPersistent = function (code, name) {
      types.push({ route: 'persistent', kind: 'npc', classPath: '', spawnKind: PERSISTENT_KIND[addKind] || 'armednpc',
        spawnName: code, count: 1, weight: 1, label: name || '' });
      markDirty();
    };
    var addDirect = function (code, name) {
      guardClasses().then(function (table) {
        var cls = (table.classes || {})[code];
        if (!cls) {
          SSA.toast(T('pl.loot-zones.guard.cannotPlace', '"{name}" cannot be placed as a guard in this build.',
            { name: name || code }));
          return;
        }
        /**
         * ⚠ **A NATIVE CLASS IS A STATUE WITH NO BRAIN, AND ONE TOOK A LIVE SERVER DOWN.** The
         * direct route wants the BLUEPRINT — /Game/.../BP_Razor.BP_Razor_C — and /Script/SCUM.Razor
         * is the other thing entirely. It is refused where a guard is CHOSEN rather than where it
         * is sent, because a configuration that is known not to work the moment it is picked should
         * never reach a save, let alone a patrol three rounds later.
         */
        if (/^\/Script\//i.test(String(cls))) {
          SSA.toast(T('pl.loot-zones.guard.nativeClass',
            '"{name}" is a native class and can crash the server, so it is hidden.', { name: name || code }));
          return;
        }
        types.push({ route: 'spawn', kind: (table.kinds || {})[code] || 'npc', classPath: cls, spawnKind: 'armednpc',
          spawnName: '', count: 1, weight: 1, label: name || '' });
        markDirty();
      });
    };
    var add = function (code, name) { if (addKind === 'creatures') addDirect(code, name); else addPersistent(code, name); };
    /**
     * A row that names no class. It carries a key, a count and a share and nothing else — which is
     * the whole of what the game's own random verbs take, so there is no picker to open and nothing
     * to resolve against a catalogue.
     */
    var addRandom = function (key) {
      types.push({ random: key, count: 1, weight: 1, label: '' });
      markDirty();
    };

    // A boss's row has a sentence that cannot be written without the class table, and a saved
    // configuration reaches this before anything has fetched it. Asked for once, and the row is drawn
    // again when it lands — `guardClasses()` caches, so a redraw costs nothing.
    if (!classTable && types.some(looksLikeBoss)) guardClasses().then(render).catch(function () {});

    var anyWant = types.some(function (t) { return Number(t.want) > 0; });
    var rows = types.map(function (t, i) {
      var r = routeOf(t);
      var sw = switchFor(t);
      var swState = sw ? bridgeStateOf(sw.key) : null;
      var wanted = Number(t.want) > 0;
      // How many settings this guard holds of its own, on the row itself — so "this one is not like
      // the others" is visible without opening anything. The window counts key by key, exactly as
      // the backend merges it.
      var ownCount = overridableKeys(rp, t).filter(function (k) { return hasOwnKey(t, k); }).length
        + ((t.gameTime && typeof t.gameTime === 'object') ? Object.keys(t.gameTime).length : 0);
      return h('div', { class: 'lz-sub' + (ownCount ? ' has-own' : '') }, [
        h('div', { class: 'lz-sub-head' }, [
          h('span', { class: 'lz-sub-n' }, String(i + 1)),
          h('b', {}, prettyGuard(t)),
          ownCount ? h('span', { class: 'lz-badge on',
            title: T('pl.loot-zones.guard.ownCountTitle', 'This guard does not follow the zone for {n} of its settings', { n: ownCount }) },
          T('pl.loot-zones.guard.ownCount', '{n} of its own', { n: ownCount })) : null,
          // Points of its own, on the row, for the same reason the settings count is: "this one is
          // not like the others" has to be visible without opening anything.
          atUsed(t) ? h('span', { class: 'lz-badge on',
            title: T('pl.loot-zones.guard.atBadgeTitle',
              'This guard stands at your points, not where the zone puts it') },
          T('pl.loot-zones.guard.atBadge', '{points} of your own', { points: nPoints(atUsed(t)) })) : null,
          (function () {
            var alt = routeAlternative(t);
            if (!alt) return h('span', { class: r.cls }, r.badge);
            var cur = t.route === 'persistent' ? 'persistent' : 'spawn';
            var routeOpts = [['persistent', T('pl.loot-zones.badge.gameSpawn', 'game spawn')], ['spawn', T('pl.loot-zones.badge.direct', 'gone at restart')]];
            return h('span', { class: 'lz-choose', title: routeOpts[cur === 'persistent' ? 0 : 1][1] }, [sel(cur, routeOpts, function (v) {
              if (v === cur) return;
              alt.apply(); markDirty();
            }, T('pl.loot-zones.guard.routeLabel', 'How it spawns'))]);
          })(),
          h('button', {
            class: 'lz-del', type: 'button', title: T('pl.loot-zones.guard.removeTitle', 'Remove {name}', { name: prettyGuard(t) }),
            onclick: function () { types.splice(i, 1); markDirty(); },
          }, [icon('close')]),
        ]),
        h('div', { class: 'lz-routes' }, [
          guardNum(T('pl.loot-zones.guard.want', 'How many in the zone'),
            numIn(t.want == null ? 0 : t.want, function (v) { t.want = Math.max(0, v); markDirty(); }, 0, 100, T('pl.loot-zones.unit.guards', 'guards')),
            wanted ? null : T('pl.loot-zones.guard.want.cap', '0 shares the places out')),
          guardNum(T('pl.loot-zones.guard.count', 'At each place'),
            numIn(t.count == null ? 1 : t.count, function (v) { t.count = Math.max(1, Math.min(10, v)); markDirty(); }, 1, 10),
            T('pl.loot-zones.guard.count.cap', 'standing together')),
          guardNum(T('pl.loot-zones.guard.weight', 'Share of the rest'),
            numIn(t.weight == null ? 1 : t.weight, function (v) { t.weight = Math.max(1, Math.min(100, v)); markDirty(); }, 1, 100),
            wanted ? T('pl.loot-zones.guard.weight.unused', 'not used: a number is set above')
              : (anyWant ? T('pl.loot-zones.guard.weight.leftover', 'of the places left over')
                : T('pl.loot-zones.guard.weight.against', 'against the other guards'))),
        ]),
        /**
         * ⚠ **A WARNING IS ONE LINE, AND THE FOUR SENTENCES BEHIND IT ARE ONE CLICK BELOW.** This
         * row used to print five paragraphs under every guard — what it does, which wire it goes
         * out on, whether the game has ever made one, which bridge switch it needs and whether the
         * plugin moved it — always open, for every guard in the list. A zone with eight guards was
         * forty paragraphs, and the one line that stops a guard being sent was somewhere in the
         * middle of them. Nothing is lost: everything below is in the fold at the end of the row.
         */
        (function () {
          var f = firstOneOf(t);
          var lines = [];
          /**
           * ⚠ **TWO REASONS A GUARD IS NOT SENT, AND THEY ARE NOT THE SAME SENTENCE.** One class
           * has no command anywhere in the game; the other has one that WORKS and cannot be aimed,
           * so the boss would land on whoever the command ran through. Telling an owner the verb
           * does not exist is the most expensive mistake this project makes, so the line that
           * mentions the verb says what is really wrong with it.
           */
          if (f && f.atPlayer) {
            lines.push(h('small', { class: 'lz-warn' }, T('pl.loot-zones.guard.warn.bossAim',
              '⚠ The game\'s {verb} command cannot be aimed; waiting until the game spawns one itself.', { verb: f.verb })));
          } else if (f && f.auto === false) {
            lines.push(h('small', { class: 'lz-warn' }, T('pl.loot-zones.guard.warn.notSent',
              '⚠ Not sent until the game has made one of these on this server itself.')));
          }
          if (swState === 'off' && sw) {
            lines.push(h('small', { class: 'lz-warn' }, T('pl.loot-zones.guard.warn.switchOff',
              '⚠ Needs {card} → {label} in the bridge, and it is off.', { card: sw.card, label: sw.label })));
          } else if (swState === 'missing' && sw) {
            lines.push(h('small', { class: 'lz-warn' }, T('pl.loot-zones.guard.warn.switchMissing',
              '⚠ Needs {card} → {label}, which this bridge does not have.', { card: sw.card, label: sw.label })));
          }
          /**
           * ⚠ **THE SHORT LINE KEEPS THE KEY, AND THAT IS NOT BOOKKEEPING.** This is the one
           * sentence on the tab a gate outside this plugin reads BY KEY — it draws the page in
           * three languages and asserts the value of `guard.movedToEngine` is really on screen,
           * reading it out of these very files. So the key belongs to whatever a reader SEES: a
           * route the plugin chose for them, and what it costs. The four sentences of mechanism
           * behind it moved down into the fold under a key of their own, unchanged.
           */
          if (routeMoved(t)) {
            lines.push(h('small', { class: 'lz-warn' }, T('pl.loot-zones.guard.movedToEngine',
              '⚠ Placed by the bridge: stays with nobody near, gone after a restart.')));
          }
          return lines.length ? h('div', { class: 'lz-warns' }, lines) : null;
        })(),
        why('g:' + (scope || 'default') + ':' + i, [
          behaviourOf(t),
          r.text,
        (function () {
          var f = firstOneOf(t);
          if (!f) return null;
          if (f.auto) {
            return h('small', { 'data-fragment': '' }, T('pl.loot-zones.guard.firstAuto',
              'The first one is sent with the game\'s {verb} command; the rest are placed directly.', { verb: f.verb }));
          }
          if (f.atPlayer) {
            /**
             * ⚠ **THE COMMAND WORKS. IT JUST CANNOT BE AIMED.** This row said the opposite twice: once
             * that a boss would appear at its post, and then — correcting that — that it would never
             * be sent at all. Both were wrong in the same way, by turning a measurement about WHERE
             * into a claim about WHETHER. What it is, is a capability with a cost, and the cost is
             * the place.
             */
            /**
             * ⚠ **THERE IS ONE STATE HERE AND THERE USED TO BE TWO.** A switch let the zone send the
             * boss anyway and accept that it landed on whoever ran the command; the owner refused it
             * outright — a boss appearing on a player is not a cost to be accepted — so it is gone,
             * from the backend, the config and this card.
             *
             * What is left has to say three things and keep them apart: the command WORKS (telling
             * an owner it does not exist is the most expensive error this project makes), it cannot
             * be AIMED, and therefore nothing is SENT. "Not sent" is not "cannot". And it has to say
             * what ends the wait and what starts it again, because a wait whose end is unstated
             * reads as a wall.
             */
            return h('small', { class: 'lz-warn' },
              T('pl.loot-zones.guard.bossOff',
                '⚠ {verb} cannot be aimed. Waiting for the game to spawn one; a restart resets it.',
                { verb: f.verb }));
          }
          return h('small', { class: 'lz-warn' }, T('pl.loot-zones.guard.noFirst',
            '⚠ Placed only after the game spawns one itself. Until then this spot stays empty.'));
        })(),
        sw
          ? h('small', {}, swState === 'off'
            ? T('pl.loot-zones.guard.needsOff', '⚠ Needs {card} → {label}, which is off. Turn on {box} at the top of this tab.',
              { card: sw.card, label: sw.label, box: cardBridge() })
            : (swState === 'missing'
              ? T('pl.loot-zones.guard.needsMissing', 'Needs {card} → {label}, which this bridge does not have: update the bridge.',
                { card: sw.card, label: sw.label })
              : T('pl.loot-zones.guard.needs', 'Needs {card} → {label}.', { card: sw.card, label: sw.label })))
          : h('small', { 'data-fragment': '' }, T('pl.loot-zones.guard.needsNone',
            'Needs no bridge spawn switch: it uses the game\'s admin command.')),
        /**
         * ⚠ **A ROUTE THE PLUGIN CHOSE HAS TO BE ONE THE OWNER CAN SEE.** On a bridge that can
         * place a humanoid directly, a guard picked from the NPC, Zombie or Animal picker is sent
         * that way instead of by the game's own command — because it is the only way it survives
         * the 175 m cull, which is the thing an owner asks for and no setting in the game gives.
         * It is not a free swap and this says what it costs in the same breath as what it buys.
         */
        routeMoved(t)
          ? h('small', { 'data-fragment': '' }, T('pl.loot-zones.guard.moved.why',
            '⚠ Bridge-placed so it stays with nobody near. Lost on restart; the zone replaces it.'))
          : null,
        ]),
        guardOverrides(t, rp, scope || 'default', i, pat),
        guardPlaces(t, scope, i),
      ]);
    });

    var kindSel = sel(addKind, ADD_KINDS.map(function (k) { return [k, addKindLabel(k)]; }),
      function (v) { addKind = v; render(); }, T('pl.loot-zones.add.kindLabel', 'What to add'));
    // ⚠ THE ROUTE IS DECIDED BY THIS BOX AND BY NOTHING ELSE, so it says what it decides BEFORE the
    // pick rather than only on the row afterwards. Somebody reaching for a Razor has to see, at that
    // moment, what that will really do.
    /**
     * ⚠ **THIS LINE HAS BEEN WRONG TWICE, IN OPPOSITE DIRECTIONS, OFF THE SAME MEASUREMENT.** First
     * it said the zone could make a Razor itself and put it at the post; then, correcting that, that
     * a boss was never sent at all. What was measured is WHERE a boss lands, and neither sentence is
     * what that measures: both verbs really do spawn — a bare `SpawnBrenner` put one 1.1 m from the
     * player — and neither takes a place. So it is a capability with a cost, the cost is the place,
     * and the owner decides.
     */
    var addNote = addKind === 'random'
      ? T('pl.loot-zones.add.note.random',
        'Random spawn works anywhere; a wild one of that kind on the post blocks refills.')
      : (addKind === 'creatures'
        ? T('pl.loot-zones.add.note.creatures',
          'Placed directly; gone after a restart. Works only once the game has spawned one itself.')
        : T('pl.loot-zones.add.note.spawn',
          'Sent through the game\'s spawn command, like the game\'s own.'));
    /**
     * A random row is picked from a list rather than from the catalogue, because there is no class
     * to pick: the whole of the choice is which of the game's three random verbs to send.
     */
    var adder = addKind === 'random'
      ? [sel(randomPick, Object.keys(RANDOM_KINDS).map(function (k) { return [k, randomLabel(k)]; }),
        function (v) { randomPick = v; render(); }, T('pl.loot-zones.add.randomLabel', 'Which random spawn')),
      h('button', {
        class: 'secondary', type: 'button',
        onclick: function () { addRandom(randomPick); },
      }, [icon('users'), T('pl.loot-zones.add.button', 'Add')])]
      : [canPick()
        ? h('button', {
          class: 'secondary', type: 'button', onclick: function () {
            Promise.resolve(SSA.pickItem({ domain: addKind, title: T('pl.loot-zones.add.pickTitle', 'Add a guard') })).then(function (picked) {
              if (picked && picked.id) add(picked.id, picked.name);
            });
          },
        }, [icon('users'), T('pl.loot-zones.add.button', 'Add')])
        : txt('', T('pl.loot-zones.add.placeholder', 'spawn name, e.g. BP_Guard_Lvl_5'), function (v) { v = String(v || '').trim(); if (v) add(v, ''); })];
    rows.push(h('div', { class: 'lz-chips' }, [h('span', { class: 'lz-choose', title: addKindLabel(addKind) }, [kindSel])].concat(adder)));
    // What the box above decides, folded. It is four or five sentences and it is the same four or
    // five whichever guard is being added, so it is a thing to read once rather than a thing to
    // scroll past every time.
    rows.push(why('add:' + (scope || 'default'), [addNote]));
    var math = guardMathNote(rp, sm, pat, scope);
    if (math) rows.push(math);
    return h('div', { class: 'lz-when' }, rows);
  }

  /**
   * How many places this zone really has, and whether that is known at all.
   *
   * ⚠ **THREE SOURCES, AND ONLY ONE OF THEM IS KNOWN WITH THE SERVER STOPPED.** Places spread over
   * the zone are the owner's own number; places where sentries stood and places learned in tunnels
   * exist only once a patrol has run with somebody near. So a patrol's figure is used where there is
   * one and is SAID to be a reading, and without one the answer names what is missing rather than
   * passing an owner's own number off as the total.
   */
  function placesOf(sm, pat) {
    var rp = sm.replace || {};
    var own = Math.max(0, Number(sm.ownPosts) || 0);
    var cap = Math.max(1, Number(rp.maxPosts == null ? 12 : rp.maxPosts) || 12);
    if (pat && pat.posts != null) return { n: Math.min(Number(pat.posts) || 0, cap), measured: true, own: own, cap: cap };
    return { n: Math.min(own, cap), measured: false, own: own, cap: cap };
  }

  /**
   * How the places are shared out when no guard carries a number of its own — the backend's own rule,
   * which lays the weights out in ORDER and takes position `i`, so the answer is exact rather than a
   * roll. Shown only while every guard is on shares: once one carries a number the assignment is no
   * longer this arithmetic, and claiming it would be inventing one.
   */
  function splitByWeight(types, places) {
    var out = types.map(function () { return 0; });
    var total = types.reduce(function (n, t) { return n + Math.max(1, Number(t.weight) || 1); }, 0);
    if (!total || places <= 0) return out;
    for (var i = 0; i < places; i++) {
      var at = i % total;
      for (var j = 0; j < types.length; j++) {
        var w = Math.max(1, Number(types[j].weight) || 1);
        if (at < w) { out[j]++; break; }
        at -= w;
      }
    }
    return out;
  }

  /**
   * ⚠ **THE ARITHMETIC, SAID OUT LOUD.** Somebody can ask for forty guards in a zone with twelve
   * places and nothing anywhere tells them: the zone fills what it has, the rest never arrive, and
   * the only symptom is a base that looks thinner than the numbers say. Every figure here comes from
   * the settings themselves, so it is answerable with the server stopped.
   */
  function guardMathNote(rp, sm, pat, scope) {
    var types = chosenGuards(rp);
    if (!types.length) return null;
    var p = placesOf(sm, pat);
    var named = types.filter(function (t) { return Number(t.want) > 0; });
    var each = function (t) { return Math.max(1, Number(t.count) || 1); };
    var asked = named.reduce(function (n, t) { return n + Number(t.want); }, 0);
    var needs = named.reduce(function (n, t) { return n + Math.ceil(Number(t.want) / each(t)); }, 0);
    var maxG = Math.max(0, Number(rp.maxGuards) || 0);
    var nTimes = function (n, t) { return T('pl.loot-zones.math.times', '{n} × {name}', { n: n, name: prettyGuard(t) }); };
    var whereFrom = p.measured
      ? T('pl.loot-zones.math.where.measured', '{places} right now, counted by the last patrol', { places: nPlaces(p.n) })
      : (p.own > 0
        ? T('pl.loot-zones.math.where.own', '{places} spread over it, plus sentry spots and tunnels once a patrol has run', { places: nPlaces(p.own) })
        : T('pl.loot-zones.math.where.none', 'no places yet: they come from sentry spots once a patrol has run'));
    /**
     * ⚠ **THE ARITHMETIC IS FOLDED AND THE THINGS THAT WILL NOT FIT ARE NOT.** Both used to sit open
     * under every guard list, so the two lines that say *you have asked for more than this zone can
     * hold* were the fourth and fifth items of a bulleted paragraph. A warning belongs on the screen;
     * the working behind it belongs one click down.
     */
    var lines = [];
    var stops = [];
    if (named.length) {
      lines.push(h('li', {}, T('pl.loot-zones.math.named',
        'You have asked for {list} by name: {guards} standing on {places}.', {
        list: named.map(function (t) { return nTimes(Number(t.want), t); }).join(', '),
        guards: nGuards(asked), places: nPlaces(needs),
      })));
    } else {
      var split = splitByWeight(types, p.n);
      lines.push(h('li', {}, p.n > 0
        ? T('pl.loot-zones.math.shares',
          'No guard has its own number, so places are split by share: {list}.',
          { list: types.map(function (t, i) { return nTimes(split[i], t); }).join(', ') })
        : T('pl.loot-zones.math.sharesOnly',
          'No guard has its own number, so places are split by share.')));
    }
    lines.push(h('li', {}, T('pl.loot-zones.math.total', 'This zone has {where}, and never more than {cap}.',
      { where: whereFrom, cap: nPlaces(p.cap) })));
    if (named.length && needs > p.cap) {
      stops.push(T('pl.loot-zones.math.overCap',
        '⚠ Too many places. Raise "{control}" under {fold}, or use fewer guards.',
        { control: labMaxPosts(), fold: labTechnical() }));
    } else if (named.length && needs > p.n) {
      (p.measured ? stops : lines).push(p.measured
        ? T('pl.loot-zones.math.overNow',
          '⚠ Room for {places} only; the rest wait. Raise "{control}".', { places: nPlaces(p.n), control: labOwnPosts() })
        : h('li', {}, T('pl.loot-zones.math.maybeOver',
          'Room depends on the zone\'s sentry places. Raise "{control}" to be sure.', { control: labOwnPosts() })));
    }
    if (maxG && asked > maxG) {
      stops.push(T('pl.loot-zones.math.overMaxGuards',
        '⚠ "{control}" is {max}, so {max} of those {asked} is all that ever stands.',
        { control: labMaxGuards(), max: maxG, asked: asked }));
    }
    return h('div', {}, stops.map(function (s) { return note('wait', s); }).concat([
      why('math:' + (scope || 'default'), [h('div', { class: 'lz-summary' },
        [h('p', {}, T('pl.loot-zones.math.title', 'How that adds up:')), h('ul', {}, lines)])]),
    ]));
  }

  // ── how long a guard of your own lives ─────────────────────────────────────────────────────────
  /**
   * ⚠ **THE GAME DOES NOT KEEP A CHARACTER IN A PLACE NOBODY IS NEAR, AND A GUARD PLACED DIRECTLY BY
   * THE BRIDGE IS THE EXCEPTION.** That is what an owner asks for — a post that is still held when
   * the next player walks up — and it is also how a server ends up carrying every guard it has ever
   * placed, in villages nobody has visited since.
   *
   * So the zone takes its own guards away again when the last player leaves, and an owner who wants
   * the other behaviour asks for it by name. The default is the one that cleans up after itself.
   *
   * The grace is there because "the last player left" flickers: somebody crossing the edge of the
   * wake distance, a reading that missed a poll, a player logging back in. Taking a zone's guards
   * away and putting them back twice a minute is worse than either answer.
   */
  function ownLifeOf(sm) {
    return (sm.ownLife && typeof sm.ownLife === 'object') ? sm.ownLife : {};
  }
  function ownLifeWrite(sm) {
    if (!sm.ownLife || typeof sm.ownLife !== 'object') sm.ownLife = {};
    return sm.ownLife;
  }
  function ownLifeRows(sm) {
    var ol = ownLifeOf(sm);
    var mode = ol.mode === 'persist' ? 'persist' : 'nearby';
    var leash = ol.leash === 'none' ? 'none' : 'zone';
    var grace = ol.sleepGraceSeconds == null ? 20 : Number(ol.sleepGraceSeconds);
    var slack = ol.leashSlackCm == null ? 2000 : Number(ol.leashSlackCm);
    var out = [
      row(T('pl.loot-zones.life.mode', 'Guards stay'), sel(mode, [
        ['nearby', T('pl.loot-zones.life.mode.nearby', 'Only while a player is near')],
        ['persist', T('pl.loot-zones.life.mode.persist', 'Once placed, they stay')],
      ], function (v) { ownLifeWrite(sm).mode = v === 'persist' ? 'persist' : 'nearby'; markDirty(); }),
      T('pl.loot-zones.life.mode.hint',
        'Guards leave with the last player. "Once placed, they stay" keeps them until killed or restart.')),
    ];
    if (mode === 'nearby') {
      out.push(row(T('pl.loot-zones.life.grace', 'Take them away after'),
        h('div', { class: 'lz-ctl' }, [
          numIn(grace, function (v) { ownLifeWrite(sm).sleepGraceSeconds = Math.max(0, v); markDirty(); },
            0, 3600, T('pl.loot-zones.unit.seconds', 'seconds')),
          h('small', { 'data-fragment': '' }, T('pl.loot-zones.life.grace.cap', 'once the last player has left the zone')),
        ]),
        T('pl.loot-zones.life.grace.hint',
          'A delay against guards coming and going at the edge. 0 removes them at once.')));
    }
    out.push(row(T('pl.loot-zones.life.leash', 'If one walks out of the zone'), sel(leash, [
      ['zone', T('pl.loot-zones.life.leash.zone', 'Take it away')],
      ['none', T('pl.loot-zones.life.leash.none', 'Let it walk')],
    ], function (v) { ownLifeWrite(sm).leash = v === 'none' ? 'none' : 'zone'; markDirty(); }),
    T('pl.loot-zones.life.leash.hint',
      'Drifters chase, puppets wander. Remove strays to free their place, or let them chase.')));
    if (leash === 'zone') {
      out.push(row(T('pl.loot-zones.life.slack', 'but let it get this far out first'),
        h('div', { class: 'lz-ctl' }, [
          numIn(slack, function (v) { ownLifeWrite(sm).leashSlackCm = Math.max(0, v); markDirty(); },
            0, 1000, T('pl.loot-zones.unit.metres', 'm'), M),
          h('small', { 'data-fragment': '' }, T('pl.loot-zones.life.slack.cap', 'past the edge of the rectangle')),
        ]),
        T('pl.loot-zones.life.slack.hint',
          'A guard fighting just past the line is working. 0 removes it on crossing.'), true));
    }
    return out;
  }

  /**
   * The guard controls, for ONE settings object.
   *
   * The page's default and a zone's own override are the same screen over a different object, so
   * they are the same function. Two copies would be two screens to keep in step and the less-edited
   * one would quietly stop matching — which for a control that clears things out of a running world
   * is the wrong thing to be relaxed about.
   */
  function guardControls(sm, scope, pat, set) {
    normaliseGuards(sm);
    var rp = sm.replace || (sm.replace = {});
    // The zone's own window. Read only — it is created here so the three boxes have somewhere to
    // write, exactly as `sm.replace` and `sm.globalRespawn` beside it are.
    var gt = (rp.gameTime && typeof rp.gameTime === 'object') ? rp.gameTime : (rp.gameTime = {});
    var gr = sm.globalRespawn || (sm.globalRespawn = {});
    var kinds = (sm.kinds || []).filter(Boolean);
    var has = function (k) { return kinds.indexOf(k) >= 0; };
    var sentriesOut = has('mapsentry') || has('sentry');
    var zombiesOut = has('puppet');
    var guardsOn = sm.mode === 'replace';
    /**
     * The three questions an owner actually has, and the mode follows from the answers.
     *
     * "What to do here" used to be a choice of three words that meant nothing until the rest of the
     * section had been read — and choosing "only clear" hid the guard list while a guard stayed
     * chosen, so a zone set up for guards sent none and the screen gave no clue why.
     */
    // ⚠ WHICH SENTRIES, AT THIS PLACE. The save refuses "keep fixed map sentries out" where no sentry
    // post stands, so an abandoned bunker keeps out the deployed kind only; where the place is not
    // known yet, both, as before.
    var pc = guardPlace && guardPlace.cls;
    function apply(nextSentries, nextZombies, nextGuards) {
      var list = [];
      if (nextSentries) { if (pc !== 'D') list.push('mapsentry'); list.push('sentry'); }
      if (nextZombies) list.push('puppet');
      sm.kinds = list;
      sm.mode = nextGuards ? 'replace' : (list.length ? 'remove' : 'leave');
      markDirty();
    }
    var noSpot = guardsOn && !sentriesOut && !(Number(sm.ownPosts) > 0) && !(state.status && state.status.npcLimit === 0);
    var caption = function (t) { return h('small', { 'data-fragment': '' }, t); };
    var field = function (control, t) { return h('div', { class: 'lz-ctl' }, [control, t ? caption(t) : null]); };
    return [
      guardSummary(sm, pat, set, scope),
      (pc === 'N' && !sentriesOut)
        ? row(labSentriesOut(), h('small', {}, T('pl.loot-zones.set.sentriesOut.none', 'No sentry stands in this area (the game\'s own map data), so there is none to keep out.')))
        : row(labSentriesOut(), toggle(sentriesOut, function (v) { apply(v, zombiesOut, guardsOn); }),
          T('pl.loot-zones.set.sentriesOut.hint', 'Sentries are put away while players are near, so the game builds no new ones.')),
      row(labZombiesOut(), toggle(zombiesOut, function (v) { apply(sentriesOut, v, guardsOn); }),
        zombiesText()),
      row(T('pl.loot-zones.set.guardsOn', 'Guards of my own'), toggle(guardsOn, function (v) { apply(sentriesOut, zombiesOut, v); }),
        T('pl.loot-zones.set.guardsOn.hint', 'NPCs, zombies, animals or bosses you choose, standing in the zone while players are near.')),
      guardsOn ? h('h4', { class: 'lz-group' }, T('pl.loot-zones.group.who', 'Who and how many')) : null,
      // ⚠ NOT inside a `row()`. That grid gives its control column 22rem at most, which is right for
      // a box and a caption and far too narrow for a guard's three numbers and the sentences beside
      // them — a list of guards is a block of the page, not a setting on the right of a label.
      guardsOn ? why('guards:' + (scope || 'default'), [T('pl.loot-zones.guards.lead',
        'Per guard: count, count per place, share of spare places. Zone-wide: "{group}"; own: "{fold}".',
        { group: T('pl.loot-zones.group.when', 'When they come'), fold: labPerGuard() })]) : null,
      guardsOn ? guardRows(rp, sm, pat, scope) : null,
      guardsOn && !chosenGuards(rp).length ? note('wait', T('pl.loot-zones.guards.none', 'Add a guard, or nobody is sent.')) : null,
      /**
       * ⚠ **THE WORDS ARE THE BACKEND'S REFUSAL'S OWN, AND THEY ARE NOT TO BE IMPROVED.** Its
       * sentence reads *switch on "Let a boss arrive on a player"*, so a label here that said
       * anything else — "Allow unplaced bosses", "Boss first spawn" — would send an owner looking
       * for a control this tab does not have. Drawn while any guard in the list is a boss the game
       * cannot aim, and also whenever it is already on, so a stored yes can always be found again.
       */
      /* THE SWITCH THAT USED TO BE HERE IS GONE AND IS NOT COMING BACK.
       *
       * It let the zone send a boss the game cannot aim and accept that it landed on whoever the
       * command ran through. The owner refused it outright, and `check-loot-zones` now asserts that
       * this card offers no way to do it — so a control here would not merely be dead, it would be
       * the thing that was rejected. The backend no longer reads the key either. A value left in
       * somebody's saved config is handled where every other unread key is: the overrides fold
       * shows it, says nothing reads it, and offers Remove it. */
      guardsOn ? row(labMaxGuards(), field(numIn(rp.maxGuards || 0, function (v) { rp.maxGuards = v; markDirty(); }, 0, 50, T('pl.loot-zones.unit.guards', 'guards')),
        caps(T('pl.loot-zones.set.maxGuards.cap', '0 means as many as there are places'), overriddenNote(rp, 'maxGuards'))),
      T('pl.loot-zones.set.maxGuards.hint', 'All guards together across the zone. A killed guard counts until its replacement is due.')) : null,
      guardsOn ? row(labOwnPosts(), field(numIn(sm.ownPosts, function (v) {
        sm.ownPosts = v;
        // The cap on places must never be what silently stops the number just typed.
        if (Number(v) > Number(rp.maxPosts || 12)) rp.maxPosts = Number(v);
        markDirty();
      }, 0, 60, T('pl.loot-zones.unit.places', 'places')), placesCaption(sentriesOut, pat)),
      T('pl.loot-zones.set.ownPosts.hint2', 'Random places the zone finds; each sentry put away adds one, and a killed guard returns elsewhere.')) : null,
      noSpot ? note('bad', T('pl.loot-zones.guards.noSpot', 'No place for guards yet: no sentries put away, none spread. Set "{control}".',
        { control: labOwnPosts() })) : null,
      guardsOn ? h('h4', { class: 'lz-group' }, T('pl.loot-zones.group.when', 'When they come')) : null,
      guardsOn ? row(labCooldown(), field(numIn(rp.cooldownSeconds, function (v) { rp.cooldownSeconds = v; markDirty(); }, 0, 60, T('pl.loot-zones.unit.minutes', 'minutes'), MIN),
        caps(T('pl.loot-zones.set.cooldown.cap', '0 means a few seconds apart'), overriddenNote(rp, 'cooldownSeconds'))),
      T('pl.loot-zones.set.cooldown.hint', 'The zone waits this long between guards, so it fills gradually.')) : null,
      guardsOn ? row(T('pl.loot-zones.set.afterDeath', 'After a guard is killed, wait'), field(numIn(rp.afterDeathSeconds, function (v) { rp.afterDeathSeconds = v; markDirty(); }, 0, 1440, T('pl.loot-zones.unit.minutes', 'minutes'), MIN),
        caps(T('pl.loot-zones.set.afterDeath.cap', 'before its replacement comes'), overriddenNote(rp, 'afterDeathSeconds'))),
      T('pl.loot-zones.set.afterDeath.hint', 'Gives the killer time to loot. Guards the game removed return when a player nears.')) : null,
      guardsOn ? row(T('pl.loot-zones.set.moveAfter', 'Move a standing guard after'), field(numIn(rp.moveAfterSeconds || 0, function (v) { rp.moveAfterSeconds = v; markDirty(); }, 0, 240, T('pl.loot-zones.unit.minutes', 'minutes'), MIN),
        caps(T('pl.loot-zones.set.moveAfter.cap', '0 means never'), overriddenNote(rp, 'moveAfterSeconds'))),
      T('pl.loot-zones.set.moveAfter.hint', 'Only on the zone\'s own places, and never with a player within 50 m.')) : null,
      guardsOn ? row(T('pl.loot-zones.set.keepAway', 'Never appear closer to a player than'), field(numIn(rp.keepAwayFromPlayers, function (v) { rp.keepAwayFromPlayers = v; markDirty(); }, 0, 1000, T('pl.loot-zones.unit.metres', 'm'), M),
        caps(keepCaption(rp), overriddenNote(rp, 'keepAwayFromPlayers'))),
      T('pl.loot-zones.set.keepAway.hint', 'Places this close to a player wait until they leave, so no guard pops up.')) : null,
      /**
       * ⚠ **THE GAME'S CLOCK, NOT THE SERVER'S, AND NOT THE ONE THE SCHEDULE ABOVE USES.** A zone's
       * days and hours are the manager's own evaluator on the SERVER'S clock, because a game clock
       * has no day of the week. This is the other feature: "guards only after dark" is a sentence
       * about the world a player is standing in. Both are on this page and they must never be read
       * as the same control, so each says whose clock it is in its own words.
       */
      guardsOn ? row(T('pl.loot-zones.set.gameHours', 'Only at these game hours'), field(h('div', { class: 'lz-routes' }, [
        toggle(!!(gt.enabled), function (v) { gt.enabled = v; markDirty(); }),
        h('small', { 'data-fragment': '' }, T('pl.loot-zones.gt.from', 'From')),
        numIn(gt.fromHour == null ? 0 : gt.fromHour, function (v) { gt.fromHour = Math.max(0, Math.min(24, v)); markDirty(); }, 0, 24, T('pl.loot-zones.unit.gameHours', 'game hours')),
        h('small', { 'data-fragment': '' }, T('pl.loot-zones.gt.until', 'until')),
        numIn(gt.toHour == null ? 24 : gt.toHour, function (v) { gt.toHour = Math.max(0, Math.min(24, v)); markDirty(); }, 0, 24, T('pl.loot-zones.unit.gameHours', 'game hours')),
      ]), caps(gt.enabled
        ? T('pl.loot-zones.set.gameHours.cap', '{from} to {to} on the game clock', { from: hhmm(gt.fromHour), to: hhmm(gt.toHour) })
        : T('pl.loot-zones.set.gameHours.off', 'off: sent at any hour'),
      overriddenNote(rp, 'gameTime'))),
      // ⚠ The last sentence here is the NOT-APPLIED one and it is the only place it appears in this
      // hint. It must never be reworded into "the window closes", which is a different state with
      // its own key (`pl.loot-zones.gt.closed`).
      T('pl.loot-zones.set.gameHours.hint',
        'Game time, not server time. 21–5 crosses midnight. Closing stops refills. Per guard: "{fold}".', { fold: labPerGuard() })) : null,
      row(T('pl.loot-zones.set.wake', 'Only while a player is within'), field(numIn(sm.wakeDistance == null ? 40000 : sm.wakeDistance, function (v) { sm.wakeDistance = v; markDirty(); }, 50, 2000, T('pl.loot-zones.unit.metres', 'm'), M),
        T('pl.loot-zones.set.wake.cap', 'of the zone')),
      T('pl.loot-zones.set.wake.hint', 'Acts only with a player this close. Over 500 m, it acts before sentries appear.')),
    ].concat(guardsOn ? [h('h4', { class: 'lz-group' }, T('pl.loot-zones.group.life', 'How long they stay'))]
      .concat(ownLifeRows(sm)) : []).concat([
      // ⚠ A FEATURE WITH A SWITCH OF ITS OWN, AND THE ONE WHOSE EFFECT LEAVES THE ZONE: it was inside
      // "Technical settings", where nobody looking for it would open.
      row(T('pl.loot-zones.set.globalRespawn', 'Also slow SCUM\'s own sentry respawn'), toggle(!!gr.enabled, function (v) { gr.enabled = v; markDirty(); }),
        T('pl.loot-zones.set.globalRespawn.hint', 'For the whole island, not just this zone.')),
      gr.enabled ? row(T('pl.loot-zones.set.respawnDelay', 'Sentry respawn delay'), numIn(gr.seconds, function (v) { gr.seconds = v; markDirty(); }, 0, 1440, T('pl.loot-zones.unit.minutes', 'minutes'), MIN),
        T('pl.loot-zones.set.respawnDelay.hint', 'The game ships 10 minutes.')) : null,
      more('guards:' + (scope || 'default'), labTechnical(), [
        guardsOn ? row(labMaxPosts(), field(numIn(rp.maxPosts, function (v) { rp.maxPosts = v; markDirty(); }, 1, 60, T('pl.loot-zones.unit.places', 'places')),
          overriddenNote(rp, 'maxPosts')),
        T('pl.loot-zones.set.maxPosts.hint', 'Ceiling on sentry spots plus spread places. Tunnel places have their own.')) : null,
        row(T('pl.loot-zones.set.patrolEvery', 'Look every'), numIn(sm.nearbyPatrolSeconds == null ? 5 : sm.nearbyPatrolSeconds, function (v) { sm.nearbyPatrolSeconds = v; markDirty(); }, 3, 60, T('pl.loot-zones.unit.seconds', 'seconds')),
          T('pl.loot-zones.set.patrolEvery.hint', 'How often the zone is checked while a player is near.')),
        row(T('pl.loot-zones.set.searchBox', 'Search height and reach'), h('div', { class: 'lz-routes' }, [
          h('small', { 'data-fragment': '' }, T('pl.loot-zones.set.searchBox.height', 'Height')),
          numIn(sm.centreZ, function (v) { sm.centreZ = v; markDirty(); }, null, null, T('pl.loot-zones.unit.metres', 'm'), M),
          h('small', { 'data-fragment': '' }, T('pl.loot-zones.set.searchBox.reach', 'Up and down')),
          numIn(sm.reachZ, function (v) { sm.reachZ = v; markDirty(); }, 0, null, T('pl.loot-zones.unit.metres', 'm'), M),
        ]), T('pl.loot-zones.set.searchBox.hint', 'Where the zone looks for sentries and zombies. Defaults cover the whole map.')),
      ]),
    ]);
  }

  /**
   * ── HOW BUSY THE ZONE IS ───────────────────────────────────────────────────────────────────────
   *
   * The OTHER creature question on this page, and it must never be read as the guards above. A guard
   * is one character this plugin puts in one place, which needs the spawn route and somebody online.
   * How busy a PLACE is is the game's own spawn plan — SCUM authors the whole population plan in one
   * cooked asset and the running server re-reads it — so this reaches the game with nobody online at
   * all. What it cannot do is put anything into an empty world: the game never places a creature, it
   * authors a place and spawns when a player comes near it. Every sentence here says so.
   *
   * ⚠ **A PLAN IS SHARED BY EVERY PLACE OF ITS KIND**, and no setting on this page can undo that:
   * the plan is the game's, shared by construction. So a zone does not turn up ITS village, it turns
   * up villages — which is why the sentence ABOVE the controls counts the spill before anything has
   * been chosen, and why "Leave a kind of place alone if more than" exists at all.
   */
  /**
   * The bridge's caption for the switch this needs, through the panel's own key (`swName`), so it
   * reads as the card reads in the reader's language; the ROUTE to that card is `bridgeWhere()`.
   */
  var ACTIVITY_SWITCH = 'Allow changing how busy a kind of place is';

  /**
   * What this zone covers, what changing it would reach, and what is stopping it — read live.
   *
   * ⚠ **THREE ANSWERS, NOT TWO.** "The bridge could not be asked", "the rectangle covers nothing"
   * and "it covers six places" are different facts that a screen printing a zero runs together — and
   * telling somebody their zone reaches nothing when nobody has looked is the worse half of that.
   * So the first is the BACKEND's own sentence, word for word, and never one written here. Every
   * control below this stays editable in all three.
   */
  function activitySummary(z, a) {
    // ⚠ `act`, and NEVER `st`. `st` and `state.status` are the STATUS object everywhere on this page,
    // and `check-loot-zones` Y5 asserts that every field read off either name is one `GET /status`
    // really publishes — so a local called `st` holding this route's body reports eight of its own
    // fields as status fields the backend has never had.
    var act = state.activity;
    var out = [];
    // Nobody has answered yet, which is silence rather than a fact. A guess here would be a number.
    if (!act) return out;
    if (act.known === false) {
      out.push(note('', T('pl.loot-zones.sum.activity.unknown', '{why}', { why: codedText(act.whyCode, act.why || '') })));
      return out;
    }
    // Said only while this zone is asking for something: a switch that governs nothing is noise on a
    // zone whose answer is "leave the game alone", and noise is how a note like this stops being read.
    if (act.canChange === false && a && (a.mode === 'busier' || a.mode === 'quieter')) {
      out.push(note('bad', T('pl.loot-zones.sum.activity.off',
        'The bridge will not change a spawn plan until "{switch}" is on, under {where}.',
        { switch: swName('encounters', 'zonetune', ACTIVITY_SWITCH), where: bridgeWhere() })));
    }
    var zr = (act.zones || {})[String(z.id)];
    if (!zr) return out;
    if (!zr.coverage) {
      out.push(note('', T('pl.loot-zones.sum.activity.unknown', '{why}', { why: codedText(zr.whyCode, zr.why || '') })));
      return out;
    }
    var kinds = zr.coverage.kinds || [];
    /**
     * ⚠ **A SHARE NOTHING COULD READ IS NOT A SHARE OF ZERO.** `elsewhere` is `null` for a plan the
     * island's own list does not carry, and folding that into the total would publish a number
     * smaller than the world as though it had been measured. It is counted apart, and the note
     * underneath is what says the figures are a floor.
     */
    var unknownShare = kinds.filter(function (k) { return k.elsewhere == null; }).length;
    var elsewhere = kinds.reduce(function (n, k) {
      return n + (k.elsewhere == null ? 0 : Math.max(0, Number(k.elsewhere) || 0));
    }, 0);
    var here = Number(zr.coverage.here) || 0;
    var line;
    if (!here) {
      line = T('pl.loot-zones.sum.activity.none',
        'No game spawn places fall inside this zone, so there is nothing to change.');
    } else if (elsewhere > 0) {
      line = T('pl.loot-zones.sum.activity.spread',
        'This zone covers {here} running on {kinds}, shared with {elsewhere} elsewhere. This changes those too.',
        { here: nPlaces(here), kinds: nPlans(kinds.length), elsewhere: nElsewhere(elsewhere) });
    } else {
      line = T('pl.loot-zones.sum.activity.only',
        'This zone covers {here}, and nothing else on the island shares their spawn plan.',
        { here: nPlaces(here) });
    }
    out.push(h('div', { class: 'lz-summary' }, [h('p', {}, line)]));
    // A place whose own plan could not be read is counted in `here` and can never be acted on, so it
    // belongs in the same sentence as a list the bridge had to cut short: the counts are a floor.
    if (act.truncated || act.positionsUnavailable || unknownShare || zr.coverage.unnamed) {
      out.push(note('', T('pl.loot-zones.sum.activity.partial',
        'Some places could not be read, so the counts above are too low.')));
    }
    return out.concat(activityPlanBlock(zr.coverage,
      !!(a && (a.mode === 'busier' || a.mode === 'quieter')), z.id));
  }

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

  /**
   * The activity controls, for ONE settings object — the zone's own copy of them.
   *
   * Every one of them is editable with the server stopped and the bridge absent, which is this
   * page's rule everywhere: only the counts above go away, replaced by the backend's own sentence.
   */
  /**
   * The activity controls, for ONE settings object — the zone's own copy of them.
   *
   * ⚠ **`inert` IS THE ONE THING LIVE DATA MAY TAKE AWAY, AND IT TAKES AWAY EXACTLY ONE BOX.** The
   * mode select, the roll interval and the ceiling stay editable in every state, so a zone is still
   * configured end to end with the server stopped — which is this page's rule everywhere. Only the
   * percentage goes, only when every plan under the rectangle is a CONFIRMED zero, and only with the
   * reason printed beside it. `activityInert()` answers false for a reading that failed, so nothing
   * here is ever taken away because nobody could look.
   */
  function activityControls(a, scope, inert) {
    var mode = (a.mode === 'busier' || a.mode === 'quieter') ? a.mode : 'leave';
    var field = function (control, t) { return h('div', { class: 'lz-ctl' }, [control, t ? h('small', { 'data-fragment': '' }, t) : null]); };
    return [
      // ⚠ The VALUES are the backend's own words and are never translated; only the captions are.
      row(labActivityMode(), sel(mode, [
        ['leave', T('pl.loot-zones.actmode.leave', 'Leave the game\'s own spawning alone')],
        ['busier', T('pl.loot-zones.actmode.busier', 'Busier')],
        ['quieter', T('pl.loot-zones.actmode.quieter', 'Quieter')],
      ], function (v) { a.mode = v; markDirty(); }),
      T('pl.loot-zones.set.activityMode.hint',
        'Leaves the game alone until you change it, so existing zones behave as before.')),
      mode === 'leave' ? null
        : row(T('pl.loot-zones.set.activityPercent', 'Of what the game itself spawns here'),
          field(numIn(a.percent == null ? 100 : a.percent, function (v) {
            a.percent = Math.max(0, Math.min(300, v)); markDirty();
          }, 0, 300, T('pl.loot-zones.unit.percent', '%'), 1, inert === true),
          inert === true
            ? T('pl.loot-zones.set.activityPercent.inert',
              'No spawn plan here makes characters. Set the mode back, or move the zone.')
            : null),
          T('pl.loot-zones.set.activityPercent.hint',
            'Percent of the game\'s default (100). Sets how often it rolls, not how many spawn.')),
      more('activity:' + (scope || 'default'), labTechnical(), [
        row(T('pl.loot-zones.set.activityCheck', 'How often the game rolls for a spawn'),
          // 0 or 30 upwards: anything between is a roll so tight it costs the server real work for a
          // change nobody would see, so it is taken to the floor rather than stored as typed.
          field(numIn(a.checkSeconds || 0, function (v) {
            a.checkSeconds = v <= 0 ? 0 : Math.max(30, Math.min(3600, v)); markDirty();
          }, 0, 3600, T('pl.loot-zones.unit.seconds', 'seconds')),
          Number(a.checkSeconds) > 0 ? null
            : T('pl.loot-zones.set.activityCheck.off', 'Left exactly as the game has it')),
          // ⚠ **THE UNIT IS IN THE SENTENCE.** This tree has been bitten three times in one day by a
          // duration published bare — game minutes read as seconds, two intervals on one card at
          // different multiples of the clock. These are REAL seconds and the screen says so.
          T('pl.loot-zones.set.activityCheck.hint',
            'Real seconds; the game\'s own is 5–10 minutes. Shorter shows changes sooner, costs more.')),
        row(T('pl.loot-zones.set.activityMax', 'Leave a kind of place alone if more than'),
          field(numIn(a.maxPlaces || 0, function (v) { a.maxPlaces = Math.max(0, v); markDirty(); },
            0, 999, T('pl.loot-zones.unit.places', 'places')),
          Number(a.maxPlaces) > 0 ? null
            : T('pl.loot-zones.set.activityMax.off', 'No limit — every kind of place your zone covers is changed')),
          T('pl.loot-zones.set.activityMax.hint',
            'Places of one kind share one spawn plan. This caps how far changes reach.')),
      ]),
    ];
  }

  /**
   * The spawn plans this plugin is holding right now, and the one button that gives them back.
   *
   * ⚠ **PAGE LEVEL, AND THAT IS NOT A LAYOUT CHOICE.** A plan belongs to the ISLAND rather than to
   * whichever zone asked for it — two zones can want the same one — so a per-zone button would
   * promise to put back something it does not own. Drawn only while there is something to say.
   */
  function activityHeldBlock() {
    // ⚠ `act`, never `st` — see `activitySummary()` above for what that name costs here.
    var act = state.activity;
    if (!act) return null;
    var held = (act.heldByUs || []).length;
    var refused = act.known === true ? (act.refused || []) : [];
    if (!held && !refused.length) return null;
    var kids = [];
    if (held) {
      // Two whole sentences, each at its own key: the second is true whatever the first counts, and
      // it is the one that makes this safe to have left running.
      kids.push(note('wait',
        T('pl.loot-zones.sum.activity.held', '{n} changed right now.', { n: nPlansChanged(held) })
        + ' ' + T('pl.loot-zones.sum.activity.backs',
          'They revert by themselves, when the zone turns off, and on server restart.')));
    }
    refused.forEach(function (r) {
      // ⚠ `asset` is the GAME's own name for a spawn plan and `zone` is what the owner called their
      // zone: both are values and travel as values. A refusal the backend spelled out itself is
      // printed in its own words rather than being re-derived here.
      var why = r.why === 'shared'
        ? T('pl.loot-zones.fail.activity.shared',
          '{asset} is shared by {usedBy} places, more than the {limit} you allowed, so it was left alone.',
          { asset: r.asset, usedBy: r.usedBy, limit: r.limit })
        : (r.why === 'unreadable'
          ? T('pl.loot-zones.fail.activity.unreadable', '{asset} could not be read, so it was left alone.',
            { asset: r.asset })
          // ⚠ The reason an owner can ACT on, and the act is not "raise a limit": there is nothing
          // in that plan to raise. Said in the same words as the card above it.
          : (r.why === 'nothing'
            ? T('pl.loot-zones.fail.activity.nothing',
              '{asset} makes no characters, so rolling it more often changes nothing. Left alone.', { asset: r.asset })
            : codedText(r.whyCode, String(r.why || ''))));
      if (!why) return;
      kids.push(note('', T('pl.loot-zones.fail.activity.zone', '{zone}: {why}', { zone: r.zone || '', why: why })));
    });
    if (held) {
      kids.push(h('div', { class: 'lz-actions' }, [
        h('button', {
          class: 'secondary', type: 'button', onclick: function () {
            api('/activity-restore', { method: 'POST', body: {} }).then(function (r) {
              var bad = (r && Number(r.failed)) || 0;
              var back = (r && Number(r.restored)) || 0;
              SSA.toast(bad
                ? T('pl.loot-zones.fail.activityRestore',
                  '{n} could not be put back. They revert when their hold ends, or on restart.', { n: nPlans(bad) })
                : T('pl.loot-zones.did.activityRestored', '{n} put back.', { n: nPlans(back) }));
              refresh();
            }).catch(failed(T('pl.loot-zones.fail.restoreActivity', 'Not put back')));
          },
        }, [icon('refresh'), T('pl.loot-zones.act.activityRestore', 'Put the spawn plans back')]),
      ]));
    }
    return h('div', { class: 'lz-live' }, kids);
  }

  // ── what the guard settings add up to, in words ──────────────────────────────────────────────────
  // ⚠ `plural(n, 'place', 'places')` is GONE and must not come back: it glues a translated word to a
  // number, which is the one shape a language whose plural is not "add an s" cannot be given. Every
  // caller now asks `nPlaces` / `nGuards` / `nMinutes` / `nSeconds` / `nHours` / `nDays` at the top
  // of this file, each of which is one whole phrase per form at its own key.
  var minutesText = function (sec) {
    var n = Number(sec) || 0;
    if (n <= 0) return null;
    if (n < 60) return nSeconds(Math.round(n));
    return nMinutes(Math.round((n / 60) * 10) / 10);
  };
  /** The distance "Never appear closer than" really works at: a server with no NPCs caps it at 80 m. */
  function keepEffective(rp) {
    var keep = Math.max(0, Number(rp.keepAwayFromPlayers == null ? 5000 : rp.keepAwayFromPlayers));
    var noNpcs = state.status && state.status.npcLimit === 0;
    return { keep: keep, eff: noNpcs ? Math.min(keep, 8000) : keep, capped: noNpcs && keep > 8000 };
  }
  function keepCaption(rp) {
    var k = keepEffective(rp);
    if (k.keep <= 0) return T('pl.loot-zones.keep.off', 'off: a guard may appear right next to a player');
    return k.capped ? T('pl.loot-zones.keep.capped', 'this server allows no NPCs, so this works at 80 m at most') : null;
  }
  function placesCaption(sentriesOut, pat) {
    if (!pat || pat.posts == null) return null;
    var under = Number(pat.underSpots) || 0;
    var surface = Math.max(0, (Number(pat.posts) || 0) - under);
    var bits = [T('pl.loot-zones.places.surface', '{places} on the surface now', { places: nPlaces(surface) })];
    if (under) bits.push(T('pl.loot-zones.places.tunnels', '{places} learned in tunnels', { places: nPlaces(under) }));
    return bits.join(', ');
  }

  /**
   * ⚠ **THE SETTINGS SAY WHAT THEY ADD UP TO.** The owner, looking at eleven numbers: *"moc mi nedava
   * smysl co co dela ... abych mel predstavu kolik kde ceho kdy jak bude"*. Each number was explained on
   * its own and none of them said what the zone would actually do. This is that sentence, rebuilt from
   * the same values on every change, including the ones the server itself decides.
   *
   * ⚠ **TWO LISTS, AND THE SPLIT IS THE POINT.** The first says what WILL happen; the second says what
   * will STOP it. Every ceiling in the second one used to be met as a refusal after a patrol had run
   * on a live server — or, worse, as nothing happening at all and no refusal anywhere — and most of
   * them are answerable with the server stopped, off the owner's own numbers and the set's rectangle.
   */
  /**
   * What "Keep zombies out" really does, which depends on a setting on a different card: the game's
   * own availability grid rule is written only onto a configuration this plugin keeps itself. On an
   * existing configuration the plugin changes nothing about it, so zombies still spawn there and are
   * removed while a player is near.
   */
  function zombiesText() {
    var own = !!(state.cfg && state.cfg.zone && state.cfg.zone.configMode === 'own');
    return own
      ? T('pl.loot-zones.zombies.own', 'Zombies do not spawn inside the zone, and any that walk in are removed.')
      : T('pl.loot-zones.zombies.shared',
        'Zombies here are removed while a player is near. To stop spawns: {card}, {row}.',
        { card: cardRectangle(), row: labConfigMode() });
  }

  function guardSummary(sm, pat, set, scope) {
    var rp = sm.replace || {};
    var kinds = (sm.kinds || []).filter(Boolean);
    var sentriesOut = kinds.indexOf('mapsentry') >= 0 || kinds.indexOf('sentry') >= 0;
    var zombiesOut = kinds.indexOf('puppet') >= 0;
    var guardsOn = sm.mode === 'replace';
    if (!sentriesOut && !zombiesOut && !guardsOn) {
      return h('div', { class: 'lz-summary' }, [h('p', {},
        T('pl.loot-zones.sum.nothing', 'Nothing changes here: sentries, zombies and NPCs are as the game makes them.'))]);
    }
    var wake = Math.round((sm.wakeDistance == null ? 40000 : Number(sm.wakeDistance)) / 100);
    var chosen = chosenGuards(rp);
    var items = [];
    if (sentriesOut) items.push(T('pl.loot-zones.sum.sentries', 'The sentries are put away.'));
    if (zombiesOut) items.push(zombiesText());
    if (guardsOn) {
      if (!chosen.length) {
        items.push(T('pl.loot-zones.sum.noGuard', 'No guard is chosen yet, so nobody is sent.'));
      } else {
        var max = Number(rp.maxGuards) || 0;
        var anyWant = chosen.some(function (t) { return Number(t.want) > 0; });
        var oneEach = chosen.every(function (t) { return (Number(t.count) || 1) === 1; });
        // The names carry their own numbers where they have one, because "8 Guard (Lvl 5) and 4 Bear"
        // is the sentence that was being asked for and "Guard and Bear" is not.
        var names = chosen.map(function (t) {
          return Number(t.want) > 0
            ? T('pl.loot-zones.math.times', '{n} × {name}', { n: Number(t.want), name: prettyGuard(t) })
            : prettyGuard(t);
        });
        var andList = function (list) {
          return list.length === 1 ? list[0]
            : T('pl.loot-zones.sum.and', '{list} and {last}',
              { list: list.slice(0, -1).join(', '), last: list[list.length - 1] });
        };
        items.push(T('pl.loot-zones.sum.guards', '{who} guard the zone, {how}.', {
          who: andList(names),
          how: max ? T('pl.loot-zones.sum.atMost', 'at most {guards} at the same time', { guards: nGuards(max) })
            : (anyWant ? T('pl.loot-zones.sum.asFar', 'as far as the places allow')
              : (oneEach ? T('pl.loot-zones.sum.oneEach', 'one on every place')
                : T('pl.loot-zones.sum.fillAll', 'filling every place'))),
        }));
        var where = [];
        if (sentriesOut) where.push(T('pl.loot-zones.sum.whereSentries2', 'at one more place for each sentry put away'));
        if (Number(sm.ownPosts) > 0) {
          where.push(T('pl.loot-zones.sum.whereOwn', 'at {places} spread over the zone',
            { places: nPlaces(Number(sm.ownPosts)) }));
        }
        where.push(T('pl.loot-zones.sum.whereTunnels', 'in tunnels players have walked through'));
        items.push(T('pl.loot-zones.sum.theyStand', 'They stand {where}.', { where: andList(where) }));
        if (sentriesOut || Number(sm.ownPosts) > 0) {
          items.push(T('pl.loot-zones.sum.killedMoves', 'A killed guard comes back at another place, never where it fell.'));
          var every = minutesText(rp.moveAfterSeconds);
          if (every) items.push(T('pl.loot-zones.sum.moveAfter', 'A guard nobody touches changes place after {time}.', { time: every }));
        }
      }
    }
    /**
     * ⚠ **TWELVE SENTENCES OF "WHAT WILL STOP IT" USED TO SIT OPEN ABOVE EVERY GUARD SETTING, AND
     * THE TWO THAT MATTER WERE SOMEWHERE IN THE MIDDLE OF THEM.** They are still all here and still
     * all written from the owner's own numbers — a ceiling met as a refusal minutes later on a live
     * server is a ceiling nobody told them about, which is the whole reason the list exists. What
     * changed is which ones are in the way: a ⚠ sentence is a thing that is going wrong and stays
     * on the screen, and the rest are the working.
     */
    var limits = guardLimits(sm, set, chosen, sentriesOut || zombiesOut, guardsOn);
    var loud = limits.filter(isWarn);
    var quiet = limits.filter(function (t) { return !isWarn(t); });
    return h('div', {}, [
      h('div', { class: 'lz-summary' }, [
        h('p', {}, T('pl.loot-zones.sum.head', 'While a player is within {m} m of this zone:', { m: wake })),
        h('ul', {}, items.map(function (t) { return h('li', {}, t); })),
      ]),
    ].concat(loud.map(function (t) { return note('wait', t); })).concat([
      quiet.length ? why('limits:' + (scope || 'default'),
        [h('ul', { class: 'lz-stops' }, quiet.map(function (t) { return h('li', {}, t); }))],
        T('pl.loot-zones.sum.limits', 'What will stop it:')) : null,
    ]));
  }

  /**
   * Every ceiling this zone will really meet, in one place, while the guards are switched on.
   *
   * ⚠ **A LIMIT AN OWNER MEETS AS A REFUSAL IS A LIMIT NOBODY TOLD THEM ABOUT.** Two of these have no
   * refusal at all — a zone nobody is near simply does nothing, and an NPC the game culls leaves no
   * trace on this side — and one of them (the sweep the bridge will accept) is refused after a patrol
   * has run, minutes later, on a screen nobody is looking at. All of them are said here instead.
   */
  function guardLimits(sm, set, chosen, clearing, guardsOn) {
    var rp = sm.replace || {};
    var out = [];
    var wake = Math.round((sm.wakeDistance == null ? 40000 : Number(sm.wakeDistance)) / 100);
    out.push(T('pl.loot-zones.lim.asleep',
      'Nobody within {m} m, so nothing happens here: no creatures exist without a player near.', { m: wake }));

    if (guardsOn) {
      /**
       * ⚠ **THE POSITIVE CASE IS NOT MEASURED AND SAYS SO.** At zero the figure is a measurement —
       * guards at 120, 162 and 173 m stayed and guards at 177 m and beyond were destroyed three to
       * four seconds after they appeared. Above zero nobody has driven it, and quoting the 175 m
       * there would be handing an owner a number this plugin does not have.
       */
      var lim = state.status ? state.status.npcLimit : undefined;
      if (lim === 0) {
        out.push(T('pl.loot-zones.lim.npcZero',
          'NPC limit is 0: a guard with no player within 175 m vanishes in seconds.'));
      } else if (lim > 0) {
        out.push(T('pl.loot-zones.lim.npcSome',
          'This server allows {n} NPCs at once. How far from players guards last is unknown.', { n: lim }));
      } else {
        out.push(T('pl.loot-zones.lim.npcUnknown',
          'The NPC limit could not be read, so how far guards last is unknown.'));
      }

      var k = keepEffective(rp);
      if (k.keep <= 0) {
        out.push(T('pl.loot-zones.lim.keepOff',
          '"{control}" is off, so a guard may appear right in front '
          + 'of somebody.', { control: T('pl.loot-zones.set.keepAway', 'Never appear closer to a player than') }));
      } else {
        out.push(k.capped
          ? T('pl.loot-zones.lim.keepCapped', 'Places within {m} m of a player wait until they leave (80 m max).',
          { m: Math.round(k.eff / 100) })
          : T('pl.loot-zones.lim.keepOn', 'A place within {m} m of a player waits until they move on.', { m: Math.round(k.eff / 100) }));
      }

      var cap = Math.max(1, Number(rp.maxPosts == null ? 12 : rp.maxPosts) || 12);
      out.push(T('pl.loot-zones.lim.places', 'At most {places} here, sentry spots included; extra ones stay unguarded. Tunnels count separately.', { places: nPlaces(cap) }));

      var maxG = Math.max(0, Number(rp.maxGuards) || 0);
      out.push(maxG
        ? T('pl.loot-zones.lim.maxGuards', 'At most {guards} stand here at once, whatever the places '
          + 'would take.', { guards: nGuards(maxG) })
        : T('pl.loot-zones.lim.noMaxGuards', '"{control}" is 0, so nothing caps the total but the places themselves.',
          { control: labMaxGuards() }));

      var cool = minutesText(rp.cooldownSeconds);
      out.push(cool
        ? T('pl.loot-zones.lim.cooldown', 'At most one new guard every {t}; twelve places take twelve of those.', { t: cool })
        : T('pl.loot-zones.lim.noCooldown', 'No cooldown: guards arrive a few seconds apart until every place is taken.'));

      var death = minutesText(rp.afterDeathSeconds);
      out.push(death
        ? T('pl.loot-zones.lim.afterDeath', 'A killed guard\'s place stands empty for {t} before the next one comes.', { t: death })
        : T('pl.loot-zones.lim.noAfterDeath', 'A killed guard is replaced straight away.'));

      /**
       * ⚠ **A GUARD THAT CANNOT BE SENT AT ALL BELONGS IN "WHAT WILL STOP IT", not only in a line on
       * its own row.** This is the list an owner reads to find out why a zone looks thinner than the
       * numbers say, and a boss on a server that has never had one is the strongest answer there is.
       */
      // ⚠ ONE LIST, WHERE THERE USED TO BE TWO. The split was on a switch that let the zone send a
      // boss it cannot aim; the owner refused it, so there is no longer a case in which one arrives
      // beside a player, and a sentence describing that case would describe nothing.
      var noFirst = chosen.filter(function (t) {
        var f = firstOneOf(t);
        return !!f && (f.atPlayer || f.auto === false);
      });
      if (noFirst.length) {
        out.push(noFirst.length === 1
          ? T('pl.loot-zones.lim.noFirstOne',
            '⚠ {list} waits until the game spawns one here itself; its places stay empty meanwhile.',
            { list: noFirst.map(prettyGuard).join(', ') })
          : T('pl.loot-zones.lim.noFirstMany',
            '⚠ {list} wait until the game spawns one here itself; their places stay empty meanwhile.',
            { list: noFirst.map(prettyGuard).join(', ') }));
      }

      /**
       * ⚠ **A RANDOM POST IS HELD BY ANYTHING OF ITS KIND, AND THIS IS THE LIST THAT HAS TO SAY SO.**
       * It is not a refusal and it produces no message anywhere: the post simply reads as held and
       * is not refilled. The owner who finds a deer standing in for a guard should have read it here.
       */
      var rnd = chosen.filter(randomOf);
      if (rnd.length) {
        out.push(rnd.length === 1
          ? T('pl.loot-zones.lim.randomOne',
            '⚠ {list}: any creature of that kind, wildlife included, holds its post, so it may not refill.', { list: rnd.map(prettyGuard).join(', ') })
          : T('pl.loot-zones.lim.randomMany',
            '⚠ {list}: any creature of that kind, wildlife included, holds their posts, so they may not refill.', { list: rnd.map(prettyGuard).join(', ') }));
      }

      // ⚠ THE ROUTE EACH ONE IS REALLY ON, not the one its row names. Since bridge 2.27.0 an
      // ordinary guard is placed by the engine, so this used to promise that a guard "goes through
      // the game's own spawn command" about one that does not — and the two differ in exactly the
      // things this sentence is about: an id, a facing, and whether it is there tomorrow.
      var direct = chosen.filter(onEngineRoute);
      var lasting = chosen.filter(function (t) { return !t.random && !onEngineRoute(t); });
      if (direct.length) {
        var lastingText = !lasting.length ? ''
          : (lasting.length === 1
            ? T('pl.loot-zones.lim.lastingOne', ' {list} uses the game\'s spawn command; whether it survives a restart is unknown.', { list: lasting.map(prettyGuard).join(', ') })
            : T('pl.loot-zones.lim.lastingMany', ' {list} use the game\'s spawn command; whether they survive a restart is unknown.', { list: lasting.map(prettyGuard).join(', ') }));
        out.push(direct.length === 1
          ? T('pl.loot-zones.lim.directOne', '{list} is gone after a restart; the zone puts it back when players return.{lasting}', { list: direct.map(prettyGuard).join(', '), lasting: lastingText })
          : T('pl.loot-zones.lim.directMany', '{list} are gone after a restart; the zone puts them back when players return.{lasting}', { list: direct.map(prettyGuard).join(', '), lasting: lastingText }));
      }
    }

    /**
     * ⚠ **THE SWEEP THE BRIDGE WILL ACCEPT, AGAINST THE ONE THIS ZONE NEEDS.** The removal module
     * REFUSES a radius over its own "Largest radius one call may use" rather than narrowing to it, so
     * a zone too big for that setting has its sentries left exactly where they are — and the refusal
     * arrives minutes later, after a patrol, on a card nobody is looking at. The rectangle comes from
     * the set's own `Zones.json`, so this is answerable before the server has ever been started.
     */
    if (clearing) {
      var rect = ((set && set.ok && set.rects) || [])[0];
      if (rect) {
        // ⚠ THE RECTANGLE ALONE, the backend's own floor. "Search height and reach" is VERTICAL and is
        // bought out of whatever the ceiling leaves over, never added to the distance — adding it made
        // every zone on an untouched install "need" over a kilometre against a 50 m ceiling, and the
        // backend stopped doing that long before this screen did.
        var need = Math.ceil(Math.sqrt(Math.pow(Number(rect.width) / 2, 2)
          + Math.pow(Number(rect.height) / 2, 2)));
        // Published by the plugin's own status (`despawn.maxRadius`) only where the bridge has
        // answered; absent is absent, and is said as such rather than as the shipped default
        // pretending to be this server's.
        var dsp = state.status && state.status.despawn;
        var said = (dsp && Number(dsp.maxRadius) > 0) ? Number(dsp.maxRadius) : null;
        if (said != null && need > said) {
          out.push(T('pl.loot-zones.lim.sweepTooWide',
            '⚠ Needs a {need} m sweep; the limit is {max} m. Raise "Largest radius one call may use".',
            { need: metres(need), max: metres(said) }));
        } else if (said != null) {
          out.push(T('pl.loot-zones.lim.sweepOk', 'Clearing this zone sweeps {need} m, inside the {max}'
            + ' m the bridge allows.', { need: metres(need), max: metres(said) }));
        } else {
          out.push(T('pl.loot-zones.lim.sweepUnknown',
            'Needs a {need} m sweep. Nothing clears? Raise "Largest radius one call may use" (default 50 m).', { need: metres(need) }));
        }
      }
    }
    return out;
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

  /**
   * ── THE HEADER EVERY SCREEN OPENS WITH ─────────────────────────────────────────────────────────
   *
   * The figures an owner opens this tab to see, the plugin's own switch, and the two things it cannot
   * do without: a running game, and the bridge switches this configuration really uses. Those four
   * switches are named by the bridge's own captions (the words on its card), each with the state the
   * bridge reports; the full list stays on the Bridge card under Zones.
   */
  function statHeader(c, st) {
    var held = 0; var postsAll = 0; var guardsUp = 0;
    Object.keys(st.patrols || {}).forEach(function (k) {
      var p = st.patrols[k] || {};
      if (!liveIdsOf(st)[String(k)]) return;
      held += Number(p.held) || 0;
      postsAll += Number(p.posts) || 0;
      guardsUp += Number(p.inZone) || 0;
    });
    var enabledZones = (c.zones || []).filter(function (z) { return z.enabled !== false; }).length;
    if (KIT) {
      // The frame's status line holds the figures. The plugin's own switch is the frame's master row,
      // and a stopped server is the status block's: neither is said again here, and nothing live is
      // counted while the game is not running.
      // A word after a count takes the count's plural form (`key.one` / `key.few` beside the base).
      var up = st.serverRunning !== false;
      var nz = (c.zones || []).length; var nl = (st.active || []).length;
      var pills = [
        { label: nz === 1 ? T('pl.loot-zones.fig.zones.one', 'zone', { n: nz }) : T('pl.loot-zones.fig.zones', 'zones', { n: nz }), value: String(nz) },
        { label: T('pl.loot-zones.fig.inRotation', 'in rotation'), value: String(enabledZones) },
      ];
      if (up) pills.push({ label: nl === 1 ? T('pl.loot-zones.fig.liveNow.one', 'live now', { n: nl }) : T('pl.loot-zones.fig.liveNow', 'live now', { n: nl }), value: String(nl), tone: nl ? 'ok' : null });
      if (up && postsAll) pills.push({ label: T('pl.loot-zones.fig.postsHeld', 'posts held'), value: held + '/' + postsAll, tone: held < postsAll ? 'warn' : 'ok' });
      if (up && guardsUp) pills.push({ label: guardsUp === 1 ? T('pl.loot-zones.fig.guardsOut.one', 'guard in the zones', { n: guardsUp }) : T('pl.loot-zones.fig.guardsOut', 'guards in the zones', { n: guardsUp }), value: String(guardsUp) });
      KIT.status(pills);
      var needK = headerNeeds(c, st);
      return needK ? h('div', { class: 'lz-stat' }, [needK]) : null;
    }
    var on = c.enabled === true;
    var kids = [h('div', { class: 'lz-figs' }, [
      h('div', { class: 'lz-fig lz-fig-sw' + (on ? ' good' : ' off') }, [h('span', { class: 'lz-dot' }),
        h('span', {}, on ? T('pl.loot-zones.stat.on', 'Loot Zones on') : T('pl.loot-zones.stat.off', 'Loot Zones off'))]),
      h('div', { class: 'lz-fig' }, [h('b', {}, String((c.zones || []).length)), h('span', {}, T('pl.loot-zones.fig.zones', 'zones'))]),
      h('div', { class: 'lz-fig' }, [h('b', {}, String(enabledZones)), h('span', {}, T('pl.loot-zones.fig.inRotation', 'in rotation'))]),
      h('div', { class: 'lz-fig' + ((st.active || []).length ? ' good' : '') },
        [h('b', {}, String((st.active || []).length)), h('span', {}, T('pl.loot-zones.fig.liveNow', 'live now'))]),
      postsAll ? h('div', { class: 'lz-fig' + (held < postsAll ? ' wait' : ' good') },
        [h('b', {}, held + '/' + postsAll), h('span', {}, T('pl.loot-zones.fig.postsHeld', 'posts held'))]) : null,
      guardsUp ? h('div', { class: 'lz-fig' }, [h('b', {}, String(guardsUp)), h('span', {}, T('pl.loot-zones.fig.guardsOut', 'guards in the zones'))]) : null,
    ].filter(Boolean))];
    // Everything on the four screens is configured with the server stopped, and that is the better
    // moment to do it; only what is drawn, guarded and announced waits for a running game. Said in
    // words, because zeroes and an empty log otherwise read as "it is not working".
    if (st.serverRunning === false) {
      kids.push(h('div', { class: 'lz-note wait' }, [
        h('b', {}, T('pl.loot-zones.stat.stoppedTitle', 'The server is not running.')),
        ' ', T('pl.loot-zones.stat.stoppedText', 'Set up everything now. Zones are drawn, guarded and announced once it runs.'),
      ]));
    }
    var need = headerNeeds(c, st);
    if (need) kids.push(need);
    return h('div', { class: 'lz-stat' }, kids);
  }

  /**
   * The bridge settings that decide whether a guard ever appears and whether a zone can be
   * cleared, each only where this configuration uses it: the boss switch and the
   * game clock come from `/bridge-check` (which lists a switch only when something here needs it),
   * and the reach of one despawn call comes from `/status`.
   */
  var HEADER_SWITCHES = [['spawn', 'bosses'], ['live', 'time']];
  // The despawn module's caption for the reach of one call, as its card ships it in English.
  var DESPAWN_RADIUS = 'Largest radius one call may use';
  function headerNeeds(c, st) {
    var items = (state.bridge && state.bridge.items) || [];
    var chips = [];
    HEADER_SWITCHES.forEach(function (k) {
      var x = items.filter(function (it) { return it && it.module === k[0] && it.key === k[1]; })[0];
      if (!x) return;
      var stateWord = x.state === 'on' ? T('pl.loot-zones.stat.swOn', 'on')
        : (x.state === 'off' ? T('pl.loot-zones.stat.swOff', 'off') : T('pl.loot-zones.stat.swUnknown', 'not known'));
      chips.push(h('span', { class: 'lz-swchip ' + (x.state === 'on' ? 'good' : (x.state === 'off' ? 'bad' : 'wait')) },
        [itemMod(x) + ' → ' + itemSw(x) + ': ', h('b', {}, stateWord)]));
    });
    var d = st.despawn || {};
    var clearing = [c.sentries || {}].concat((c.zones || []).map(function (z) { return z && z.sentries; }))
      .some(function (s) { return s && (s.mode === 'remove' || s.mode === 'replace'); });
    if (clearing && d.maxRadius > 0) {
      var over = (d.zones || []).filter(function (z) { return z && z.overCeiling; });
      var most = over.reduce(function (m, z) { return Math.max(m, Number(z.need) || 0); }, 0);
      // The module's name and the caption are the bridge's own words, exactly as its card shows them.
      var dmod = modName('despawn', (items.filter(function (it) { return it && it.module === 'despawn' && it.moduleName; })[0] || {}).moduleName || 'Remove from the world');
      var sw = dmod + ' → ' + swName('despawn', 'maxRadius', DESPAWN_RADIUS);
      chips.push(h('span', { class: 'lz-swchip ' + (over.length ? 'bad' : 'good') }, over.length
        ? [sw + ': ', h('b', {}, T('pl.loot-zones.stat.reachShort', '{max} m; {n} zones need up to {need} m', { max: metres(d.maxRadius), n: over.length, need: metres(most) }))]
        : [sw + ': ', h('b', {}, T('pl.loot-zones.stat.reachOk', '{max} m, enough for every zone', { max: metres(d.maxRadius) }))]));
    }
    if (!chips.length) return null;
    return h('div', { class: 'lz-swline' }, [h('small', {}, T('pl.loot-zones.stat.bridge', 'Bridge settings this setup uses:'))].concat(chips));
  }

  /**
   * What a new owner meets first. Shown while there is no zone at all, and it names the screens in
   * the order they are worth visiting, by the names the tabs above carry.
   */
  function firstRunNote(c) {
    var L = navLabels();
    if (KIT) {
      KIT.notice('first', 'info', (c.zones || []).length ? null : [
        T('pl.loot-zones.first.on', ' On ').trim() + ' ', h('b', {}, L.zones),
        T('pl.loot-zones.first.zones', ' you create zones from your loot sets. On '), h('b', {}, L.settings),
        T('pl.loot-zones.first.settings', ' you pick how zones change. '),
        h('b', {}, L.activity),
        T('pl.loot-zones.first.activity', ' then shows every switch, guard and refusal.'),
      ], { title: T('pl.loot-zones.first.title', 'New here? Three screens to start with.') });
      return null;
    }
    if ((c.zones || []).length) return null;
    return h('div', { class: 'lz-note lz-first' }, [
      h('b', {}, T('pl.loot-zones.first.title', 'New here? Three screens to start with.')),
      T('pl.loot-zones.first.on', ' On '), h('b', {}, L.zones),
      T('pl.loot-zones.first.zones', ' you create zones from your loot sets. On '), h('b', {}, L.settings),
      T('pl.loot-zones.first.settings', ' you pick how zones change. '),
      h('b', {}, L.activity),
      T('pl.loot-zones.first.activity', ' then shows every switch, guard and refusal.'),
    ]);
  }

  // ── the Activity screen ─────────────────────────────────────────────────────────────────────────
  /**
   * `null` while nobody has answered, `{ err }` when the request failed, the backend's answer
   * otherwise. Asked only while the Activity screen is open, so the other screens' poll is unchanged.
   */
  var journal = null;
  var journalAsking = false;
  var journalFilter = { kind: '', q: '', page: 0 };
  var JOURNAL_PAGE = 25;
  var journalSocket = false;
  var journalTimer = null;
  function refreshJournal() {
    if (journalAsking) return Promise.resolve(journal);
    journalAsking = true;
    return Promise.resolve(api('/journal'))
      .then(function (r) {
        journalAsking = false;
        journal = (r && Array.isArray(r.entries)) ? r : { err: T('pl.loot-zones.act.noJournal', 'The plugin did not answer with its activity. Update the plugin, or check the manager log.') };
        if (view === 'activity') render({ ifChanged: true });
        return journal;
      })
      .catch(function (err) {
        journalAsking = false;
        journal = { err: (SSA.apiError ? SSA.apiError(err) : ((err && err.message) || T('pl.loot-zones.noAnswer', 'no answer'))) };
        if (view === 'activity') render({ ifChanged: true });
        return journal;
      });
  }
  /** A new entry was written: the screen asks again a moment later, once, however many arrive. */
  function bindJournalSocket() {
    if (journalSocket || !SSA.socket || typeof SSA.socket.on !== 'function') return;
    journalSocket = true;
    SSA.socket.on('loot-zones:journal', function () {
      if (view !== 'activity' || !root || !document.body.contains(root)) return;
      if (journalTimer) return;
      journalTimer = setTimeout(function () { journalTimer = null; refreshJournal(); }, 800);
    });
  }

  var JOURNAL_GROUPS = {
    switch: ['on', 'off', 'rotation', 'gap', 'refused', 'master'],
    guards: ['spawn', 'guardsAway', 'strayed'],
    despawn: ['despawn'],
    variant: ['variant', 'variants'],
    island: ['reload', 'activity', 'activityBack', 'respawn', 'drawn', 'leftover', 'message'],
  };
  function journalShown() {
    var list = (journal && journal.entries) || [];
    var f = journalFilter;
    var q = String(f.q || '').trim().toLowerCase();
    return list.filter(function (e) {
      if (f.kind === 'refusal') { if (!(e.ok === false || e.kind === 'refusal' || e.kind === 'gap' || e.kind === 'refused')) return false; }
      else if (f.kind && JOURNAL_GROUPS[f.kind] && JOURNAL_GROUPS[f.kind].indexOf(e.kind) < 0) return false;
      if (q && String(e.name || '').toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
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
          return T('pl.loot-zones.j.reroll', 'A new variant was picked by hand: {label}.', { label: e.label || '' })
            + (n ? ' ' + T('pl.loot-zones.j.rerollGuards', 'Guards of the old one taken away: {n}.', { n: n }) : '')
            + (why ? ' ' + why : '');
        }
        return e.by === 'restart'
          ? T('pl.loot-zones.j.variantRestart', 'Variant for the next session: {label}.', { label: e.label || '' })
          : T('pl.loot-zones.j.variantFirst', 'First variant picked: {label}.', { label: e.label || '' });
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
  function journalRow(e, c) {
    var z = e.zone != null ? zoneById(e.zone) : null;
    var bad = e.ok === false || e.kind === 'refusal' || e.kind === 'refused';
    var waitK = e.kind === 'gap';
    var zoneCell = z
      ? navLink(zoneRoute(z.id), { class: 'lz-zname' }, z.name || z.set || String(z.id), function () { openZone(z.id); })
      : h('span', { class: 'lz-dim' }, e.name || T('pl.loot-zones.j.island', 'whole island'));
    return h('div', { class: 'lz-jrow' + (bad ? ' bad' : (waitK ? ' wait' : '')) }, [
      h('span', { class: 'lz-jt' }, [clockOf(e.at), Number(e.times) > 1
        ? h('small', {}, T('pl.loot-zones.j.times', '{n}×, last {at}', { n: Number(e.times), at: clockOf(e.last) })) : null]),
      h('span', { class: 'lz-jz' }, [zoneCell]),
      h('span', { class: 'lz-jw' }, journalText(e)),
      h('span', { class: 'lz-badge' + (bad ? ' bad' : (waitK ? ' wait' : ' on')) }, bad
        ? T('pl.loot-zones.j.refusedBadge', 'refused') : (waitK ? T('pl.loot-zones.j.waitBadge', 'waiting') : T('pl.loot-zones.j.doneBadge', 'done'))),
    ]);
  }

  /** What is live this moment, zone by zone, with what its guards are doing. */
  function nowCard(c, st) {
    var kids = [];
    // With the panel's frame its master row says the plugin is off, once.
    if (c.enabled !== true && !KIT) {
      kids.push(note('bad', T('pl.loot-zones.now.offTop', 'Loot Zones is switched off: nothing is switched, guarded or announced. Turn on "{control}" at the top.', { control: labMasterOn() })));
    }
    kids.push(rotationNote(c, null, true));
    var live = st.active || [];
    // A stopped server is the frame's status block; "nothing live" under it would be a second word on it.
    var down = !!KIT && st.serverRunning === false;
    if (!live.length) {
      if (!down) kids.push(note('', T('pl.loot-zones.now.none', 'No zone is live right now.')));
    } else {
      live.forEach(function (a) {
        var z = zoneById(a.id);
        var pat = (st.patrols || {})[String(a.id)] || null;
        var v = (st.variants || {})[String(a.id)];
        var bits = [];
        if (a.at) bits.push(T('pl.loot-zones.now.since', 'live since {at}', { at: clockOf(a.at) }));
        if (v && v.label) bits.push(T('pl.loot-zones.now.variant', 'variant {label}', { label: v.label }));
        if (a.drawn === false) bits.push(T('pl.loot-zones.now.notDrawn', 'rectangle not drawn yet'));
        else if (a.drawnBy === 'save') bits.push(T('pl.loot-zones.now.inSave', 'rectangle in the save'));
        var guard = null;
        if (pat && pat.awake === true) {
          guard = T('pl.loot-zones.now.awake', 'A player is near: {held} of {posts} places held, {n} guards in the zone.',
            { held: Number(pat.held) || 0, posts: Number(pat.posts) || 0, n: Number(pat.inZone) || 0 });
        } else if (pat && pat.awake === false) {
          guard = T('pl.loot-zones.now.asleep', 'Nobody is near, so the zone rests.');
        } else if (pat && pat.awake === null && pat.playersKnown === false) {
          guard = T('pl.loot-zones.now.blind', 'Player positions are unknown, so the zone is not worked.');
        }
        var first = pat && (pat.refusals || [])[0];
        kids.push(h('div', { class: 'lz-nowrow' }, [
          h('div', { class: 'lz-nowhead' }, [icon('map'), z
            ? navLink(zoneRoute(z.id), { class: 'lz-zname' }, z.name || z.set, function () { openZone(z.id); })
            : h('b', {}, a.name || a.set || String(a.id)),
            h('small', {}, bits.join(' · '))]),
          guard ? h('small', {}, guard) : null,
          first ? h('small', { class: 'lz-warn' }, refusalText(pat, first)) : null,
        ]));
      });
    }
    if (st.lootPending === true && !down) {
      kids.push(note('wait', T('pl.loot-zones.now.pending', 'Loot changed since the server read it; it lands on "{button}" or at the next start.',
        { button: T('pl.loot-zones.act.reloadLoot', 'Reload loot now') })));
    }
    return card('pulse', T('pl.loot-zones.card.now', 'Live now'), null, kids);
  }

  /** What changes next by itself, in the rotation this server has. Read, never taken. */
  function nextCard(c, st) {
    var kids = [];
    var nameOf = function (id) { var z = zoneById(id); return z ? (z.name || z.set || String(id)) : String(id); };
    if (c.enabled !== true) {
      kids.push(note('', T('pl.loot-zones.next.off', 'Nothing changes by itself while Loot Zones is switched off.')));
    } else if (c.rotation === 'time') {
      var sch = st.schedule || {};
      var steps = [];
      Object.keys(sch).forEach(function (id) {
        var s = sch[id] || {};
        if (s.disabled || s.unscheduled) return;
        if (s.open && s.closesInMinutes != null) steps.push({ id: id, m: Number(s.closesInMinutes), open: false });
        else if (!s.open && s.opensInMinutes != null) steps.push({ id: id, m: Number(s.opensInMinutes), open: true });
      });
      steps.sort(function (a, b) { return a.m - b.m; });
      if (!steps.length) kids.push(note('', T('pl.loot-zones.next.timeNone', 'No zone in rotation has times set, so they stay on while rotation runs.')));
      steps.slice(0, 6).forEach(function (s) {
        kids.push(h('div', { class: 'lz-nextrow' }, [icon('clock'), h('span', {}, s.open
          ? T('pl.loot-zones.next.opens', '{zone} opens in {t}.', { zone: nameOf(s.id), t: humanMins(s.m) })
          : T('pl.loot-zones.next.closes', '{zone} closes in {t}.', { zone: nameOf(s.id), t: humanMins(s.m) }))]));
      });
      if (steps.length > 6) kids.push(h('small', {}, T('pl.loot-zones.next.more', 'And {n} more changes after those.', { n: steps.length - 6 })));
    } else if (c.rotation === 'restart') {
      var rn = st.restartNext || {};
      var when = st.nextRestartUnix
        ? T('pl.loot-zones.next.restartAt', 'The next restart the manager has scheduled is {when}.', { when: whenPhrase(st.nextRestartUnix) })
        : T('pl.loot-zones.next.restartNone', 'No restart is scheduled; it happens whenever the server next stops.');
      kids.push(h('div', { class: 'lz-nextrow' }, [icon('refresh'), h('span', {}, rn.pick === 'random'
        ? T('pl.loot-zones.next.restartRandom', 'At the next restart: one of {n} zones in rotation, at random.', { n: Number(rn.inRotation) || 0 })
        : (rn.id ? T('pl.loot-zones.next.restartOrder', 'At the next restart: {zone}, next in turn.', { zone: nameOf(rn.id) })
          : T('pl.loot-zones.next.restartEmpty', 'No zone is in rotation, so the next restart switches everything off.')))]));
      kids.push(h('small', {}, when));
    } else {
      kids.push(note('', T('pl.loot-zones.next.manual', 'Rotation is by hand: nothing changes until you switch a zone on or off.')));
    }
    var withVariants = (c.zones || []).filter(function (z) { return Array.isArray(z.variants) && z.variants.some(function (v) { return v && v.enabled !== false; }); }).length;
    if (withVariants) {
      kids.push(h('div', { class: 'lz-nextrow' }, [icon('refresh'), h('span', {},
        T('pl.loot-zones.next.variants', 'Zones with variants pick a new one each time the server stops: {n}.', { n: withVariants }))]));
    }
    if (st.nextSwitchInMs > 0) {
      kids.push(note('wait', T('pl.loot-zones.next.gap', 'The next switch can happen in {t}: each one resets loot map-wide.', { t: humanMins(st.nextSwitchInMs / 60000) })));
    }
    return card('clock', T('pl.loot-zones.card.next', 'Comes next'), null, kids);
  }

  /** The journal, with a filter, a zone search and pages of 25. */
  function journalCard(c) {
    var kids = [];
    if (!journal) {
      kids.push(note('', T('pl.loot-zones.loading', 'Loading…')));
      return card('list', T('pl.loot-zones.card.journal', 'What happened'), null, kids);
    }
    if (journal.err) {
      kids.push(note('bad', T('pl.loot-zones.j.failed', 'The activity could not be read: {why}', { why: journal.err })));
      kids.push(h('div', { class: 'lz-actions' }, [h('button', { class: 'secondary', type: 'button', onclick: function () { refreshJournal(); } },
        [icon('refresh'), T('pl.loot-zones.tryAgain', 'Try again')])]));
      return card('list', T('pl.loot-zones.card.journal', 'What happened'), null, kids);
    }
    var shown = journalShown();
    var pages = Math.max(1, Math.ceil(shown.length / JOURNAL_PAGE));
    if (journalFilter.page > pages - 1) journalFilter.page = pages - 1;
    var from = journalFilter.page * JOURNAL_PAGE;
    var search = h('input', { class: 'lz-in lz-jsearch', type: 'search', value: journalFilter.q || '',
      placeholder: T('pl.loot-zones.j.search', 'Search a zone'), 'aria-label': T('pl.loot-zones.j.search', 'Search a zone') });
    var sTimer = null;
    search.addEventListener('input', function () {
      journalFilter.q = search.value; journalFilter.page = 0;
      if (sTimer) clearTimeout(sTimer);
      sTimer = setTimeout(function () { sTimer = null; render({ ifChanged: true }); }, 150);
    });
    kids.push(h('div', { class: 'lz-bulk' }, [
      sel(journalFilter.kind, [
        ['', T('pl.loot-zones.j.kind.all', 'Everything')],
        ['switch', T('pl.loot-zones.j.kind.switch', 'Switches and rotation')],
        ['guards', T('pl.loot-zones.j.kind.guards', 'Guards')],
        ['despawn', T('pl.loot-zones.j.kind.despawn', 'Sentries and zombies kept out')],
        ['variant', T('pl.loot-zones.j.kind.variant', 'Variants')],
        ['refusal', T('pl.loot-zones.j.kind.refusal', 'Refusals and waits')],
        ['island', T('pl.loot-zones.j.kind.island', 'Loot, spawn plans and messages')],
      ], function (v) { journalFilter.kind = v; journalFilter.page = 0; render({ ifChanged: true }); }, T('pl.loot-zones.j.kind.label', 'Show')),
      search,
      h('span', { class: 'lz-bulk-n' }, T('pl.loot-zones.j.count', '{n} of {total} entries', { n: shown.length, total: Number(journal.total) || 0 })),
      h('button', { class: 'secondary', type: 'button', onclick: function () { refreshJournal(); } }, [icon('refresh'), T('pl.loot-zones.j.refresh', 'Refresh')]),
    ]));
    if (!shown.length) {
      kids.push(note('', (journal.entries || []).length
        ? T('pl.loot-zones.j.noMatch', 'Nothing matches this filter.')
        : T('pl.loot-zones.j.empty', 'Nothing yet. Switches, guards and refusals appear here as they happen.')));
    } else {
      kids.push(h('div', { class: 'lz-journal' }, shown.slice(from, from + JOURNAL_PAGE).map(function (e) { return journalRow(e, c); })));
      if (pages > 1) {
        kids.push(h('div', { class: 'lz-actions lz-pager' }, [
          h('button', { class: 'secondary', type: 'button', disabled: journalFilter.page <= 0 ? '' : null,
            onclick: function () { if (journalFilter.page > 0) { journalFilter.page--; render({ ifChanged: true }); } } }, T('pl.loot-zones.j.newer', 'Newer')),
          h('span', {}, T('pl.loot-zones.j.page', 'Page {n} of {of}', { n: journalFilter.page + 1, of: pages })),
          h('button', { class: 'secondary', type: 'button', disabled: journalFilter.page >= pages - 1 ? '' : null,
            onclick: function () { if (journalFilter.page < pages - 1) { journalFilter.page++; render({ ifChanged: true }); } } }, T('pl.loot-zones.j.older', 'Older')),
        ]));
      }
    }
    kids.push(h('small', { class: 'lz-dim' }, T('pl.loot-zones.j.keeps', 'The last {n} entries are kept, across manager restarts.', { n: Number(journal.max) || 400 })));
    return card('list', T('pl.loot-zones.card.journal', 'What happened'), null, kids);
  }

  /**
   * ── THE DEFAULTS EVERY ZONE STARTS FROM ────────────────────────────────────────────────────────
   *
   * ⚠ **THESE TWO BLOCKS WERE ONLY EVER IN `config.json`.** A zone with no guard or spawn settings of
   * its own runs on them, and a zone opened in its editor for the first time copies them as its own
   * — so they decide what every new zone starts with, and nothing on this tab could show or change
   * them. Same controls as a zone's own sections, with the scope named so an explanation opened here
   * does not open on every zone.
   */
  function defaultsCard(c) {
    var kids = [];
    var was = hintScope;
    hintScope = 'defaults';
    try {
      kids.push(h('h4', { class: 'lz-group' }, T('pl.loot-zones.defaults.guards', 'Sentries, zombies and guards')));
      guardControls(c.sentries, 'defaults', null, null).forEach(function (x) { if (x) kids.push(x); });
      kids.push(h('h4', { class: 'lz-group' }, cardActivity()));
      activityControls(c.activity, 'defaults', false).forEach(function (x) { if (x) kids.push(x); });
    } finally { hintScope = was; }
    return card('shield', T('pl.loot-zones.card.defaults', 'Defaults for new zones'),
      T('pl.loot-zones.card.defaults.lead', 'A zone with no settings of its own runs on these. A zone keeps its own once you change it.'), kids);
  }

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

  // ── what the backend says about every zone the page holds ──────────────────────────────────
  /**
   * `POST /overview` with the PAGE's zones, saved or not, so a warning appears the moment an edit
   * causes it — and asked again only when the zones really changed. The rules, the sector, the
   * place class and the nearest other zone are the backend's; this file never works one out.
   */
  var overview = null;
  var overviewKey = null;
  var overviewAsking = null;
  var overviewTimer = null;
  function wantOverview() {
    var c = state.cfg;
    if (!c || drawingProbe) return;
    var key = JSON.stringify([c.zones || [], c.sentries || {}]);
    if (key === overviewKey || key === overviewAsking) return;
    if (overviewTimer) clearTimeout(overviewTimer);
    overviewTimer = setTimeout(function () {
      overviewTimer = null;
      var now = state.cfg;
      if (!now) return;
      var k2 = JSON.stringify([now.zones || [], now.sentries || {}]);
      overviewAsking = k2;
      api('/overview', { method: 'POST', body: { zones: now.zones || [], sentries: now.sentries || {} } }).then(function (r) {
        if (overviewAsking !== k2) return;
        overviewAsking = null;
        overviewKey = k2;
        overview = (r && r.zones) ? r : { zones: {}, why: (r && r.why) || '' };
        render({ ifChanged: true });
      }).catch(function () { overviewAsking = null; });
    }, 300);
  }
  /** The overview for the zones as they are now, asked at once rather than after a pause. */
  function overviewNow() {
    var c = state.cfg;
    if (!c) return Promise.resolve(null);
    var key = JSON.stringify([c.zones || [], c.sentries || {}]);
    if (key === overviewKey) return Promise.resolve(overview);
    if (overviewTimer) { clearTimeout(overviewTimer); overviewTimer = null; }
    overviewAsking = key;
    return Promise.resolve(api('/overview', { method: 'POST', body: { zones: c.zones || [], sentries: c.sentries || {} } }))
      .then(function (r) {
        if (overviewAsking !== key) return overview;
        overviewAsking = null;
        overviewKey = key;
        overview = (r && r.zones) ? r : { zones: {}, why: (r && r.why) || '' };
        return overview;
      }).catch(function () { overviewAsking = null; return overview; });
  }
  function ovOf(z) { return (overview && overview.zones && z && overview.zones[String(z.id)]) || null; }
  function warnCount(z) {
    var o = ovOf(z);
    return o ? (o.rules || []).length + (o.warnings || []).length : 0;
  }
  function refreshPresets() {
    if (presets) return Promise.resolve(presets);
    return Promise.resolve(api('/presets')).then(function (r) {
      if (r && Array.isArray(r.presets)) presets = r;
      return presets;
    }).catch(function () { return null; });
  }

  /**
   * A preset's name and what it does, in the reader's language. One literal key per preset, so the
   * translations can be found; the English beside each is the backend's own table, which is also
   * what is stored as a new variant's label (an owner's value, renamed freely).
   */
  function presetName(k, en) {
    if (k === 'npc_nozombies') return T('pl.loot-zones.preset.npc_nozombies', 'NPC guards (level 4-5), no zombies');
    if (k === 'npc') return T('pl.loot-zones.preset.npc', 'NPC guards (level 4-5) among the zombies');
    if (k === 'razors') return T('pl.loot-zones.preset.razors', 'Razors');
    if (k === 'zombies') return T('pl.loot-zones.preset.zombies', 'A horde');
    if (k === 'sentries_nozombies') return T('pl.loot-zones.preset.sentries_nozombies', 'Only the sentries, no zombies');
    if (k === 'pvp_clean') return T('pl.loot-zones.preset.pvp_clean', 'Clean PvP: no sentries, no zombies, no guards');
    if (k === 'day_npc_night_razors') return T('pl.loot-zones.preset.day_npc_night_razors', 'NPC guards by day, Razors at night');
    if (k === 'night_razors') return T('pl.loot-zones.preset.night_razors', 'Quiet by day, Razors at night');
    return en || k;
  }
  function presetHint(k, en) {
    if (k === 'npc_nozombies') return T('pl.loot-zones.preset.npc_nozombies.hint', 'Armed NPCs of level 4 and 5 hold the zone. Zombies are kept out, and sentries where there are any.');
    if (k === 'npc') return T('pl.loot-zones.preset.npc.hint', 'The same NPC guards, with the game\'s own zombies left in. Sentries are kept out where the place has any.');
    if (k === 'razors') return T('pl.loot-zones.preset.razors.hint', 'A few Razors roam the zone. Where the place has sentries, they stay or go at random.');
    if (k === 'zombies') return T('pl.loot-zones.preset.zombies.hint', 'Extra zombies of the place\'s own kind. Where the place has sentries, they stay or go at random.');
    if (k === 'sentries_nozombies') return T('pl.loot-zones.preset.sentries_nozombies.hint', 'The place\'s own sentries stand, zombies are kept out, no guards are sent. Only at places with sentry posts.');
    if (k === 'pvp_clean') return T('pl.loot-zones.preset.pvp_clean.hint', 'Nothing but players: sentries and zombies kept out, no guards. Only where the place has sentries to take away.');
    if (k === 'day_npc_night_razors') return T('pl.loot-zones.preset.day_npc_night_razors.hint', 'NPC guards 05:00 to 21:00 game time, Razors 21:00 to 05:00. Sentries kept out where the place has any.');
    if (k === 'night_razors') return T('pl.loot-zones.preset.night_razors.hint', 'Nothing extra by day; Razors from 21:00 to 05:00 game time. The place\'s own sentries stay.');
    return en || '';
  }
  /** What the zone's area holds, in words: the reason some presets and switches are not offered. */
  function placeText(p) {
    if (!p) return T('pl.loot-zones.place.unknown', 'Sentries in this area: not known yet');
    if (p.cls === 'S') {
      return p.posts === 1 ? T('pl.loot-zones.place.posts.one', '{n} sentry post', { n: p.posts })
        : T('pl.loot-zones.place.posts', '{n} sentry posts', { n: p.posts });
    }
    if (p.cls === 'D') return T('pl.loot-zones.place.bunker', 'Abandoned bunker (dropship sentries)');
    return T('pl.loot-zones.place.none', 'No sentries');
  }
  /** The shape and size in metres, the way a person paces it out. */
  function areaText(a) {
    if (!a) return T('pl.loot-zones.area.short.none', 'no area yet');
    if (a.shape === 'circle') return T('pl.loot-zones.area.short.circle', 'circle, {m} m across', { m: metres(a.radius * 2) });
    return T('pl.loot-zones.area.short.rect', 'rectangle, {w} × {h} m', { w: metres(a.width), h: metres(a.height) });
  }
  function liveIdsOf(st) {
    var out = {};
    ((st && st.active) || []).forEach(function (a) { out[String(a.id)] = a; });
    return out;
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
  function rotationNote(c, picked, plain) {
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
    if (c.enabled === false && !KIT) {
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

  // ── the list ───────────────────────────────────────────────────────────────────────────────
  function zoneShown(z, live) {
    var o = ovOf(z);
    if (listFilter.sector && !(o && o.sector === listFilter.sector)) return false;
    if (listFilter.place && !(o && o.place && o.place.cls === listFilter.place)) return false;
    var nv = Array.isArray(z.variants) ? z.variants.length : 0;
    switch (listFilter.show) {
      case 'on': return z.enabled !== false;
      case 'off': return z.enabled === false;
      case 'live': return !!live[String(z.id)];
      case 'variants': return nv > 0;
      case 'novariants': return nv === 0;
      case 'warnings': return warnCount(z) > 0;
      case 'rules': return !!(o && (o.rules || []).length);
      default: return true;
    }
  }
  function filteredZones() {
    var c = state.cfg || {};
    var live = liveIdsOf(state.status);
    return (c.zones || []).filter(function (z) { return z && zoneShown(z, live); });
  }
  /** What the table's own search box would leave of a list: the same test it applies. */
  function searchedOf(list) {
    var q = zoneTable && zoneTable.search ? String(zoneTable.search.value || '').trim().toLowerCase() : '';
    if (!q) return list;
    return list.filter(function (z) { return zoneHay(z).toLowerCase().indexOf(q) >= 0; });
  }
  function zoneHay(z) {
    var o = ovOf(z);
    return [z.name, z.set, o && o.sector].filter(Boolean).join(' ');
  }
  function sessionOf(z) {
    var st = state.status || {};
    return st.variants ? st.variants[String(z.id)] : null;
  }

  function zoneTableNode() {
    if (typeof SSA.table !== 'function') return note('bad', T('pl.loot-zones.list.noTable', 'This manager is too old to draw the zone list. Update the manager.'));
    if (!zoneTable) {
      zoneTable = SSA.table({
        pageSize: 25,
        searchPlaceholder: T('pl.loot-zones.bulk.find.ph', 'Find a zone or a loot set'),
        search: zoneHay,
        rows: filteredZones,
        empty: function () {
          return (state.cfg && (state.cfg.zones || []).length)
            ? T('pl.loot-zones.list.noneShown', 'No zone matches these filters.')
            : T('pl.loot-zones.zones.none', 'No zones yet. Add one and pick a loot set for it.');
        },
        columns: [
          {
            key: 'pick', label: '', thClass: 'lz-col-pick',
            render: function (z) {
              var attrs = { class: 'lz-pick', type: 'checkbox', 'data-on': zonePick[z.id] ? '1' : '0',
                'aria-label': T('pl.loot-zones.bulk.pickOne', 'Tick this zone for the actions above') };
              if (zonePick[z.id]) attrs.checked = '';
              var box = h('input', attrs);
              box.checked = !!zonePick[z.id];
              var zid = z.id;
              box.addEventListener('change', function () {
                if (box.checked) zonePick[zid] = true; else delete zonePick[zid];
                listChanged(false);
              });
              return box;
            },
          },
          {
            key: 'name', label: T('pl.loot-zones.col.zone', 'Zone'), sort: true,
            sortVal: function (z) { return String(z.name || z.set || '').toLowerCase(); },
            render: function (z) {
              return h('div', { class: 'lz-zcell' }, [
                navLink(zoneRoute(z.id), { class: 'lz-zname' },
                  String(z.name || '').trim() || T('pl.loot-zones.list.unnamed', '(no name)'), function () { openZone(z.id); }),
                // The set only where it adds something: "Airfield / Airfield" says one fact twice.
                // The search still matches the set either way (see `zoneHay`).
                !z.set ? h('small', {}, T('pl.loot-zones.list.noSet', 'no loot set'))
                  : (String(z.set).trim().toLowerCase() !== String(z.name || '').trim().toLowerCase()
                    ? h('small', {}, String(z.set)) : null),
              ]);
            },
          },
          {
            key: 'where', label: T('pl.loot-zones.col.where', 'Where'), sort: true,
            sortVal: function (z) { var o = ovOf(z); return ((o && o.sector) || '~') + String(z.name || '').toLowerCase(); },
            render: function (z) {
              var o = ovOf(z);
              return h('div', { class: 'lz-zcell' }, [
                h('span', { class: 'lz-sector' }, (o && o.sector) || '–'),
                h('small', {}, o ? areaText(o.area) : ''),
                h('small', {}, o ? placeText(o.place) : ''),
              ]);
            },
          },
          {
            key: 'session', label: T('pl.loot-zones.col.session', 'This session'), sort: true,
            sortVal: function (z) { return Array.isArray(z.variants) ? z.variants.length : 0; },
            render: function (z) {
              var n = Array.isArray(z.variants) ? z.variants.length : 0;
              if (!n) return h('small', { class: 'lz-dim' }, T('pl.loot-zones.list.noVariants', 'no variants'));
              var run = sessionOf(z);
              return h('div', { class: 'lz-zcell' }, [
                h('span', {}, run ? String(run.label || '') : T('pl.loot-zones.list.notPicked', 'not picked yet')),
                h('small', {}, run
                  ? T('pl.loot-zones.list.variantOf', 'variant {i} of {n}', { i: Number(run.index) + 1, n: n })
                  : (n === 1 ? T('pl.loot-zones.list.variants.one', '{n} variant', { n: n })
                    : T('pl.loot-zones.list.variants', '{n} variants', { n: n }))),
              ]);
            },
          },
          {
            key: 'warn', label: T('pl.loot-zones.col.warnings', 'Warnings'), sort: true,
            sortVal: function (z) { var o = ovOf(z); return -(((o && o.rules) || []).length * 100 + warnCount(z)); },
            render: function (z) {
              var o = ovOf(z);
              if (!o) return h('small', { class: 'lz-dim' }, '…');
              var rules = o.rules || [];
              var warns = o.warnings || [];
              if (!rules.length && !warns.length) {
                return h('span', { class: 'lz-ok', title: T('pl.loot-zones.list.allGood', 'Nothing to fix') }, [icon('check'), T('pl.loot-zones.list.ok', 'OK')]);
              }
              var lines = rules.map(ruleText).concat(warns.map(warnText));
              var where = rules.length ? (rules[0].variant != null ? 'variants' : 'guards') : 'general';
              return navLink(zoneRoute(z.id, where), {
                class: 'lz-warnbtn' + (rules.length ? ' bad' : ''), title: lines.join('\n'),
              }, [icon('alert'), rules.length
                ? T('pl.loot-zones.list.rules', '{n} to fix', { n: rules.length + warns.length })
                : T('pl.loot-zones.list.warns', '{n} to check', { n: warns.length })], function () { openZone(z.id, where); });
            },
          },
          {
            key: 'on', label: T('pl.loot-zones.col.on', 'In rotation'), sort: true,
            sortVal: function (z) { return z.enabled === false ? 1 : 0; },
            render: function (z) {
              var live = liveIdsOf(state.status)[String(z.id)];
              var zid = z.id;
              // By ID at the moment of the click, never the object this row was drawn from: a row
              // the table keeps across a save still holds the zone as it was BEFORE the save, and a
              // switch written into that orphan changed nothing anybody would ever save.
              return h('div', { class: 'lz-oncell' }, [
                toggle(z.enabled !== false, function (v) { var now = zoneById(zid); if (now) now.enabled = v; listChanged(true); }),
                live ? h('span', { class: 'lz-badge on' }, T('pl.loot-zones.badge.live', 'live')) : null,
              ]);
            },
          },
          {
            key: 'open', label: '',
            render: function (z) {
              return navLink(zoneRoute(z.id), { class: 'lz-btnlink lz-open' },
                [icon('chev-right'), T('pl.loot-zones.list.edit', 'Edit')], function () { openZone(z.id); });
            },
          },
        ],
      });
      // ⚠ The counts and "Tick n" above the table read the SAME search, so they must follow it: the
      // table filters on every key while the bar above went on saying "69 of 69" and "Tick 69", and
      // pressing it ticked every zone the search had just hidden.
      if (zoneTable.search) zoneTable.search.addEventListener('input', searchTyped);
    }
    zoneTable.refresh();
    return h('div', { 'data-lz-table': '' });
  }
  /**
   * The table is ONE element kept for the life of the tab, and every draw puts a placeholder where it
   * goes; this puts the real one there. So a draw's markup never contains the 25 rows (the table keeps
   * those itself, row by row), and a redraw that leaves the list's card alone leaves the table where
   * it is: its search box keeps the caret, its page and its sort.
   */
  function placeTable(r) {
    var slot = r && r.querySelector ? r.querySelector('[data-lz-table]') : null;
    if (slot && zoneTable) slot.parentNode.replaceChild(zoneTable.el, slot);
  }
  /**
   * A change made in the LIST — a tick, a switch, a filter, a bulk action — redrawn as a patch: the
   * figures, the counts and the bar change and nothing else is touched. `dataChanged` is a change to
   * the zones themselves, which marks the page unsaved and asks the backend for the warnings again.
   */
  function listChanged(dataChanged) {
    if (dataChanged) { unsaved = true; kitDirty(); }
    render({ ifChanged: true });
    if (dataChanged) wantOverview();
  }
  /** The searched list's counts follow the search box, a moment after the last key. */
  var searchTimer = null;
  function searchTyped() {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(function () { searchTimer = null; render({ ifChanged: true }); }, 120);
  }

  function filterBar(c) {
    var sectors = {};
    (c.zones || []).forEach(function (z) { var o = ovOf(z); if (o && o.sector) sectors[o.sector] = true; });
    var sectorList = Object.keys(sectors).sort();
    var shown = searchedOf(filteredZones());
    var all = (c.zones || []).length;
    var allTicked = shown.length && shown.every(function (z) { return !!zonePick[z.id]; });
    return h('div', { class: 'lz-bulk' }, [
      sel(listFilter.sector, [['', T('pl.loot-zones.filter.allSectors', 'Every sector')]].concat(sectorList.map(function (s) { return [s, s]; })),
        function (v) { listFilter.sector = v; listChanged(false); }, T('pl.loot-zones.filter.sector', 'Sector')),
      sel(listFilter.place, [
        ['', T('pl.loot-zones.filter.allPlaces', 'Any place')],
        ['S', T('pl.loot-zones.filter.placeS', 'With sentry posts')],
        ['D', T('pl.loot-zones.filter.placeD', 'Abandoned bunkers')],
        ['N', T('pl.loot-zones.filter.placeN', 'Without sentries')],
      ], function (v) { listFilter.place = v; listChanged(false); }, T('pl.loot-zones.filter.place', 'Place')),
      sel(listFilter.show, [
        ['all', T('pl.loot-zones.bulk.show.all', 'All zones')],
        ['on', T('pl.loot-zones.bulk.show.on', 'In rotation')],
        ['off', T('pl.loot-zones.bulk.show.off', 'Out of rotation')],
        ['live', T('pl.loot-zones.bulk.show.live', 'Live now')],
        ['variants', T('pl.loot-zones.filter.withVariants', 'With variants')],
        ['novariants', T('pl.loot-zones.filter.withoutVariants', 'Without variants')],
        ['warnings', T('pl.loot-zones.filter.withWarnings', 'With something to check')],
        ['rules', T('pl.loot-zones.filter.withRules', 'Breaking a rule')],
      ], function (v) { listFilter.show = v; listChanged(false); }, T('pl.loot-zones.bulk.show.label', 'Show')),
      h('span', { class: 'lz-bulk-n' }, shown.length === all
        ? T('pl.loot-zones.bulk.count', '{n} of {total}', { n: shown.length, total: all })
        : T('pl.loot-zones.bulk.countFiltered', '{n} of {total} shown', { n: shown.length, total: all })),
      shown.length ? h('button', {
        class: 'secondary', type: 'button',
        onclick: function () {
          // Read at the PRESS: a list narrowed by the search since this bar was drawn is the list
          // the reader is looking at, and the one this acts on.
          var now = searchedOf(filteredZones());
          var allNow = now.length && now.every(function (z) { return !!zonePick[z.id]; });
          now.forEach(function (z) { if (allNow) delete zonePick[z.id]; else zonePick[z.id] = true; });
          listChanged(false);
        },
      }, [icon(allTicked ? 'close' : 'check'), allTicked
        ? T('pl.loot-zones.bulk.untickShown', 'Untick {n}', { n: shown.length })
        : T('pl.loot-zones.bulk.tickAll', 'Tick {n}', { n: shown.length })]) : null,
    ]);
  }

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
    var names = picked.map(function (z) { return z.name || z.set || ''; }).filter(Boolean);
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
            { n: b.withVariants.length, names: b.short, save: labSave() })).then(function (yes) {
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
              'Remove {n} zones from the list?{live}\n\n{names}\n\nNothing changes until {save}; "{discard}" undoes it.', rmVars)).then(function (yes) {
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
      rotationNote(c, picked),
    ]);
  }

  function zonesCard(c, st, sets) {
    var zones = c.zones || [];
    var free = sets.filter(function (s) { return s.ok && !zones.some(function (z) { return z.set === s.name; }); });
    var anyVariants = zones.some(savedHasVariants);
    var head = h('div', { class: 'lz-actions' }, [
      h('button', {
        class: free.length ? '' : 'secondary', type: 'button', disabled: free.length ? null : '',
        title: free.length ? null : T('pl.loot-zones.wiz.noneFree', 'Every loot set in the sets folder already has a zone.'),
        onclick: function () {
          var zs = (state.cfg && state.cfg.zones) || [];
          openWizard(((state.sets && state.sets.sets) || []).filter(function (s) { return s.ok && !zs.some(function (z) { return z.set === s.name; }); }));
        },
      }, [icon('box'), T('pl.loot-zones.wiz.open', 'Create zones from loot sets ({n} without a zone)', { n: free.length })]),
      h('button', {
        class: 'secondary', type: 'button', onclick: function () {
          var fresh = {
            id: 'z' + Date.now().toString(36), name: '', set: free.length ? free[0].name : (sets.length ? sets[0].name : ''),
            enabled: true, windows: [],
          };
          // The CURRENT list: the head is kept across patches, and `zones` here may be an array a
          // removal has since replaced — concatenating onto it would bring the removed zones back.
          var cc = state.cfg;
          if (!cc) return;
          cc.zones = (cc.zones || []).concat([fresh]);
          unsaved = true; kitDirty();
          openZone(fresh.id);
        },
      }, [icon('box'), T('pl.loot-zones.zones.add', 'Add a zone')]),
      anyVariants ? h('button', {
        class: 'secondary', type: 'button', onclick: function () { rerollConfirm(((state.cfg && state.cfg.zones) || []).filter(savedHasVariants), true); },
      }, [icon('refresh'), T('pl.loot-zones.reroll.all', 'New variants for every zone now')]) : null,
    ]);
    var kids = [head];
    if (!zones.length) {
      kids.push(note('', sets.length
        ? T('pl.loot-zones.zones.noneYet', 'No zones yet. "Create zones from loot sets" makes one per set in one go.')
        : T('pl.loot-zones.zones.noSets', 'No loot sets. Add one folder per zone, each with a Zones.json from #ExportItemSpawnerPresetsInZone.')));
    } else {
      kids.push(filterBar(c));
      kids.push(bulkBar(c, st));
      kids.push(zoneTableNode());
      kids.push(h('div', { class: 'lz-listnote' }, overview && overview.why
        ? note('wait', T('pl.loot-zones.list.overviewFailed', 'The warnings could not be worked out: {why}', { why: overview.why })) : null));
    }
    return card('list', T('pl.loot-zones.card.zones', 'Zones'),
      T('pl.loot-zones.list.lead', 'One row per zone. Open a zone to change its area, its guards and its variants.'), kids);
  }

  // ── a new variant now ──────────────────────────────────────────────────────────────────────
  /** ONE request for every zone it names: one id, the ticked ids, or every zone. */
  function rerollBody(list, everyZone) {
    if (everyZone) return { all: true };
    if (list.length === 1) return { id: list[0].id };
    return { all: false, id: null, ids: list.map(function (z) { return z.id; }) };
  }
  function rerollConfirm(list, everyZone) {
    if (!list.length) return;
    var guardsNow = list.some(function (z) {
      var p = ((state.status || {}).patrols || {})[String(z.id)];
      return p && (Number(p.inZone) > 0 || Number(p.held) > 0);
    });
    var msg = (everyZone
      ? T('pl.loot-zones.reroll.confirmAll', 'Pick a new variant for all {n} zones with variants, right now?', { n: list.length })
      : (list.length === 1
        ? T('pl.loot-zones.reroll.confirmOne', 'Pick a new variant for "{name}" right now?', { name: list[0].name || list[0].set || '' })
        : T('pl.loot-zones.reroll.confirmMany', 'Pick a new variant for {n} zones right now?', { n: list.length })))
      + '\n\n' + T('pl.loot-zones.reroll.what',
        'Its standing guards are taken away now; the new variant\'s guards come with the next patrol. Loot and area stay.')
      + (guardsNow ? '\n\n' + T('pl.loot-zones.reroll.guardsNow', '⚠ Guards are standing in at least one of these zones, and nearby players will see them go.') : '')
      + (unsaved ? '\n\n' + T('pl.loot-zones.reroll.unsaved', 'This uses the saved variants; this page\'s changes are not in it yet.') : '');
    Promise.resolve(SSA.confirm(msg)).then(function (yes) {
      if (!yes) return;
      api('/reroll', { method: 'POST', body: rerollBody(list, everyZone) })
        .then(function (r) {
          if (!r || r.ok === false) { SSA.toast((r && r.why) || T('pl.loot-zones.refused', 'Refused')); return; }
          var done = r.rerolled || [];
          var removed = done.reduce(function (n, x) { return n + (Number(x.removed) || 0); }, 0);
          SSA.toast(done.length === 1
            ? T('pl.loot-zones.reroll.doneOne', '"{name}" now runs "{label}". {n} guards taken away.', { name: done[0].name, label: (done[0].to || {}).label || '', n: removed })
            : T('pl.loot-zones.reroll.done', '{z} zones picked a new variant. {n} guards taken away.', { z: done.length, n: removed }));
          refresh();
        }).catch(failed(T('pl.loot-zones.fail.reroll', 'No new variant')));
    });
  }

  // ── the variant mix, for one zone or many ───────────────────────────────────────────────────
  /**
   * Presets for the ticked zones, or a mix the backend picks per zone by its place. Built by the
   * backend and laid onto the PAGE — nothing is saved until Save, and Discard takes it back.
   */
  function presetChoice(onDone, opts) {
    var o = opts || {};
    var list = (presets && presets.presets) || [];
    var mode = { v: 'mix', count: '0', replace: true, picks: {} };
    var countSel = sel(mode.count, [
      ['0', T('pl.loot-zones.mix.byPlace', 'As many as suit the place (3 to 5)')],
      ['3', T('pl.loot-zones.mix.n3', '3 variants')], ['4', T('pl.loot-zones.mix.n4', '4 variants')], ['5', T('pl.loot-zones.mix.n5', '5 variants')],
    ], function (v) { mode.count = v; }, T('pl.loot-zones.mix.count', 'How many'));
    var boxes = list.map(function (p) {
      var b = h('input', { type: 'checkbox' });
      b.addEventListener('change', function () { if (b.checked) mode.picks[p.key] = true; else delete mode.picks[p.key]; });
      return h('label', { class: 'lz-presetpick' }, [b, h('span', {}, [h('b', {}, presetName(p.key, p.label)), h('small', {}, presetHint(p.key, p.hint))])]);
    });
    var pickBox = h('div', { class: 'lz-presetlist', hidden: '' }, boxes);
    var modeSel = sel(mode.v, [
      ['mix', T('pl.loot-zones.mix.modeMix', 'A mix chosen for each zone by its place')],
      ['pick', T('pl.loot-zones.mix.modePick', 'These presets, wherever they suit the place')],
    ], function (v) { mode.v = v; if (v === 'pick') pickBox.removeAttribute('hidden'); else pickBox.setAttribute('hidden', ''); countRow.hidden = v === 'pick'; },
    T('pl.loot-zones.mix.mode', 'Variants'));
    var countRow = row(T('pl.loot-zones.mix.count', 'How many'), countSel);
    var rows = [row(T('pl.loot-zones.mix.mode', 'Variants'), modeSel), countRow, pickBox];
    if (o.replaceChoice) {
      rows.push(row(T('pl.loot-zones.mix.replace', 'Replace the variants they have'), toggle(true, function (v) { mode.replace = v; }),
        T('pl.loot-zones.mix.replace.hint', 'Off adds the new variants after the ones a zone already has.')));
    }
    rows.push(note('', T('pl.loot-zones.mix.rules', 'A preset goes only where it suits the place: no sentry options without sentries, NPC guards always without sentries.')));
    return { node: h('div', { class: 'lz-lines' }, rows), get: function () { return mode; } };
  }
  function buildBody(mode, zones) {
    var body = { zones: zones, seed: Date.now() };
    if (mode.v === 'pick') body.presets = Object.keys(mode.picks);
    else { body.mix = true; if (mode.count !== '0') body.count = Number(mode.count); }
    return body;
  }
  function skippedText(results) {
    var out = [];
    Object.keys(results || {}).forEach(function (id) {
      var r = results[id] || {};
      (r.skipped || []).forEach(function (s) { out.push(s.why); });
      if (r.ok === false && r.why) out.push(r.why);
    });
    return out;
  }
  function openMixDialog(zones) {
    refreshPresets().then(function () {
      var ch = presetChoice(null, { replaceChoice: true });
      SSA.modal({
        title: zones.length === 1 ? T('pl.loot-zones.mix.titleOne', 'Variants for "{name}"', { name: zones[0].name || zones[0].set || '' })
          : T('pl.loot-zones.mix.title', 'Variants for {n} zones', { n: zones.length }),
        body: ch.node,
        actions: [
          { label: T('pl.loot-zones.mix.cancel', 'Cancel') },
          {
            label: T('pl.loot-zones.mix.apply', 'Add the variants'), primary: true,
            run: function () {
              var mode = ch.get();
              if (mode.v === 'pick' && !Object.keys(mode.picks).length) { SSA.toast(T('pl.loot-zones.mix.pickOne', 'Tick at least one preset.')); return true; }
              api('/variants/build', { method: 'POST', body: buildBody(mode, zones) }).then(function (r) {
                if (!r || r.ok === false) { SSA.toast((r && r.why) || T('pl.loot-zones.refused', 'Refused')); return; }
                var got = 0;
                zones.forEach(function (z) {
                  var now = zoneById(z.id);
                  var res = r.results && r.results[String(z.id)];
                  if (!now || !res || !res.ok || !(res.variants || []).length) return;
                  now.variants = (mode.replace || !Array.isArray(now.variants)) ? res.variants : now.variants.concat(res.variants);
                  got++;
                });
                var skipped = skippedText(r.results);
                unsaved = true; kitDirty();
                render();
                SSA.toast(T('pl.loot-zones.mix.done', '{n} zones got variants. Press {save} to keep them.', { n: got, save: labSave() })
                  + (skipped.length ? ' ' + T('pl.loot-zones.mix.skipped', '{n} presets did not suit their place and were left out.', { n: skipped.length }) : ''));
              }).catch(failed(T('pl.loot-zones.fail.mix', 'No variants added')));
              return false;
            },
          },
        ],
      });
    });
  }

  // ── creating zones from loot sets ──────────────────────────────────────────────────────────
  function openWizard(free) {
    refreshPresets().then(function () {
      var pick = {};
      free.forEach(function (s) { pick[s.name] = true; });
      var opt = { margin: areaMargin, shape: 'auto', variants: true };
      var setRows = free.map(function (s) {
        var b = h('input', { type: 'checkbox' });
        b.checked = true;
        b.addEventListener('change', function () { if (b.checked) pick[s.name] = true; else delete pick[s.name]; });
        var r = (s.rects || [])[0] || {};
        return h('label', { class: 'lz-presetpick' }, [b, h('span', {}, [h('b', {}, s.name),
          h('small', {}, T('pl.loot-zones.wiz.setFacts', '{n} loot files, {w} × {h} m', { n: s.presets, w: metres(r.width), h: metres(r.height) }))])]);
      });
      var ch = presetChoice(null, {});
      var vBox = h('div', {}, [ch.node]);
      var body = h('div', { class: 'lz-lines' }, [
        h('p', { class: 'lz-lead' }, T('pl.loot-zones.wiz.lead', 'One zone per ticked loot set, named after its folder, with the set\'s Zones.json box grown on every side.')),
        // The new zones arrive in rotation, and what that means is this server's rotation.
        state.cfg ? rotationNote(state.cfg, null, true) : null,
        h('div', { class: 'lz-presetlist' }, setRows),
        row(T('pl.loot-zones.wiz.margin', 'Grow the area by'), numIn(opt.margin, function (v) { opt.margin = Math.max(0, v); }, 0, 500, T('pl.loot-zones.unit.metres', 'm')),
          T('pl.loot-zones.wiz.margin.hint', 'Added on every side of the set\'s box. The loot itself still covers only the set\'s own box.')),
        row(T('pl.loot-zones.area.shape', 'Shape'), sel(opt.shape, [
          ['auto', T('pl.loot-zones.wiz.shapeAuto', 'Circle for a near-square place, rectangle otherwise')],
          ['rect', T('pl.loot-zones.area.shape.rect', 'Rectangle')],
          ['circle', T('pl.loot-zones.area.shape.circle', 'Circle')],
        ], function (v) { opt.shape = v; })),
        row(T('pl.loot-zones.wiz.withVariants', 'Give them variants'), toggle(true, function (v) {
          opt.variants = v; if (v) vBox.removeAttribute('hidden'); else vBox.setAttribute('hidden', '');
        })),
        vBox,
      ]);
      SSA.modal({
        title: T('pl.loot-zones.wiz.title', 'Create zones from loot sets'),
        wide: true,
        body: body,
        actions: [
          { label: T('pl.loot-zones.mix.cancel', 'Cancel') },
          {
            label: T('pl.loot-zones.wiz.create', 'Create the zones'), primary: true,
            run: function () {
              var names = Object.keys(pick);
              if (!names.length) { SSA.toast(T('pl.loot-zones.wiz.pickOne', 'Tick at least one loot set.')); return true; }
              var mode = ch.get();
              var reqBody = { sets: names, marginM: opt.margin, shape: opt.shape, zones: (state.cfg && state.cfg.zones) || [], seed: Date.now() };
              if (opt.variants) {
                if (mode.v === 'pick') reqBody.presets = Object.keys(mode.picks);
                else { reqBody.mix = true; if (mode.count !== '0') reqBody.count = Number(mode.count); }
              }
              api('/zones/from-sets', { method: 'POST', body: reqBody }).then(function (r) {
                if (!r || r.ok === false) { SSA.toast((r && r.why) || T('pl.loot-zones.refused', 'Refused')); return; }
                var c = state.cfg;
                c.zones = (c.zones || []).concat(r.zones || []);
                areaMargin = opt.margin;
                unsaved = true; kitDirty();
                view = 'zones'; editId = null;
                render();
                var left = (r.skipped || []).filter(function (s) { return !s.preset; }).length;
                SSA.toast(T('pl.loot-zones.wiz.done', '{n} zones created. Press {save} to keep them.', { n: (r.zones || []).length, save: labSave() })
                  + (left ? ' ' + T('pl.loot-zones.wiz.skipped', '{n} sets were left out: {why}', { n: left, why: (r.skipped || []).filter(function (s) { return !s.preset; }).map(function (s) { return s.why; }).join('; ') }) : ''));
              }).catch(failed(T('pl.loot-zones.fail.create', 'No zones created')));
              return false;
            },
          },
        ],
      });
    });
  }

  // ── one zone ───────────────────────────────────────────────────────────────────────────────
  /* A rule or warning in the reader's language from its key and parameters; an older backend's English otherwise. */
  // One literal call per key, so every key and its English are readable where they are asked for.
  var RULE_T = {
    no_fixed_sentries: function (v) { return T('pl.loot-zones.rule.no_fixed_sentries', '"{sentriesOut}" names the fixed map sentries, and no sentry post stands in this area. Switch it off here.', v); },
    no_deployed_sentries: function (v) { return T('pl.loot-zones.rule.no_deployed_sentries', '"{sentriesOut}" names deployed sentries, but no sentry post or abandoned bunker here brings them. Switch it off.', v); },
    'npc_sentries.posts': function (v) { return T('pl.loot-zones.rule.npc_sentries.posts', 'NPC guards rule out sentries. This area holds sentry posts ({n}). Switch on "{sentriesOut}" or pick non-NPC guards.', v); },
    'npc_sentries.bunker': function (v) { return T('pl.loot-zones.rule.npc_sentries.bunker', 'NPC guards rule out sentries. This area\'s abandoned bunker alarm brings them. Switch on "{sentriesOut}" or pick non-NPC guards.', v); },
    'zombies_out.guards': function (v) { return T('pl.loot-zones.rule.zombies_out.guards', '"{zombiesOut}" needs NPC guards; this zone sends others (Razors, zombies, animals). Switch it off, or make the guards NPCs.', v); },
    'zombies_out.none': function (v) { return T('pl.loot-zones.rule.zombies_out.none', '"{zombiesOut}" needs NPC guards, the place\'s own sentries standing, or clean PvP (sentries out, no guards). None holds here.', v); },
  };
  var TROUBLE_T = {
    clear_none: function (v) { return T('pl.loot-zones.trouble.clear_none', 'it is set to clear guards, but no kind of guard is ticked', v); },
    replace_nowhere: function (v) { return T('pl.loot-zones.trouble.replace_nowhere', 'it replaces guards but has nowhere to put them. Tick a kind to clear, or set "{ownPosts}"', v); },
    replace_none: function (v) { return T('pl.loot-zones.trouble.replace_none', 'it is set to replace guards and no guard has been chosen, so its places will stand empty', v); },
    replace_no_own: function (v) { return T('pl.loot-zones.trouble.replace_no_own', 'with "{ownPosts}" at 0, guards stand only where the game put a sentry. Raise it', v); },
  };
  var WARN_T = {
    no_set: function (v) { return T('pl.loot-zones.warn.no_set', 'No loot set chosen, so this zone cannot be switched on.', v); },
    set_missing: function (v) { return T('pl.loot-zones.warn.set_missing', 'The loot set "{set}" is not in the sets folder.', v); },
    no_name: function (v) { return T('pl.loot-zones.warn.no_name', 'No name: players see only the prefix.', v); },
    twin_name: function (v) { return T('pl.loot-zones.warn.twin_name', 'Another zone is also called "{name}"; both on would clash in game.', v); },
    twin_set: function (v) { return T('pl.loot-zones.warn.twin_set', 'Another zone in rotation uses the loot set "{set}".', v); },
  };
  function ruleText(b) {
    if (!b || !RULE_T[b.key] || b.name == null) return b ? b.text : '';
    var where = b.label != null
      ? T('pl.loot-zones.rule.whereVariant', '"{name}", variant "{label}"', { name: b.name, label: b.label })
      : T('pl.loot-zones.rule.where', '"{name}"', { name: b.name });
    return where + ': ' + RULE_T[b.key](Object.assign({ sentriesOut: labSentriesOut(), zombiesOut: labZombiesOut() }, b.vars || {}));
  }
  function warnText(w) {
    if (!w) return '';
    var v = w.vars || {};
    if (TROUBLE_T[w.key]) {
      var why = TROUBLE_T[w.key]({ ownPosts: labOwnPosts() });
      return /^variant_/.test(w.code)
        ? T('pl.loot-zones.warn.variantTrouble', 'Variant "{label}": {why}.', { label: v.label, why: why })
        : T('pl.loot-zones.warn.guardsTrouble', 'Guards: {why}.', { why: why });
    }
    if (w.code === 'overlaps' && v.n) {
      return v.n === 1 ? T('pl.loot-zones.warn.overlaps.one', 'The area overlaps another zone.')
        : T('pl.loot-zones.warn.overlaps', 'The area overlaps other zones ({n}).', { n: v.n });
    }
    if (WARN_T[w.code] && (w.code === 'no_set' || w.code === 'no_name' || w.vars)) return WARN_T[w.code](v);
    return w.text;
  }

  /** The rules and warnings for one zone, as notes: red for a rule, amber for a thing to check. */
  // `skip`: warning codes the screen below already says in its own words, beside the field they are about.
  function zoneWarnNotes(z, onlyVariant, skip) {
    var o = ovOf(z);
    if (!o) return [];
    var out = [];
    (o.rules || []).forEach(function (b) {
      if (onlyVariant !== undefined && b.variant !== onlyVariant) return;
      out.push(note('bad', [h('b', {}, T('pl.loot-zones.rule.title', 'Breaks a rule: ')), ruleText(b)]));
    });
    if (onlyVariant === undefined) {
      (o.warnings || []).forEach(function (w) { if (!skip || skip.indexOf(w.code) < 0) out.push(note('wait', warnText(w))); });
    } else {
      (o.warnings || []).forEach(function (w) { if (w.variant === onlyVariant) out.push(note('wait', warnText(w))); });
    }
    return out;
  }
  function factChips(z, o) {
    var chips = [];
    var chip = function (cls, text) { chips.push(h('span', { class: 'lz-badge' + (cls ? ' ' + cls : '') }, text)); };
    if (o && o.sector) chip('', T('pl.loot-zones.fact.sector', 'Sector {s}', { s: o.sector }));
    if (o) chip('', areaText(o.area));
    if (o) chip(o.place && o.place.cls !== 'N' ? 'wait' : '', placeText(o.place));
    var run = sessionOf(z);
    var n = Array.isArray(z.variants) ? z.variants.length : 0;
    if (n) chip('good', run ? T('pl.loot-zones.fact.session', 'This session: {label}', { label: String(run.label || '') })
      : (n === 1 ? T('pl.loot-zones.list.variants.one', '{n} variant', { n: n }) : T('pl.loot-zones.list.variants', '{n} variants', { n: n })));
    return h('div', { class: 'lz-routes lz-facts' }, chips);
  }

  function drawEditor(z, c, st, sets) {
    var all = c.zones || [];
    var i = all.indexOf(z);
    var o = ovOf(z);
    // Links, every one: the next zone, the previous one and the list are each an address, so a
    // middle click opens them beside this one and Back walks back through the zones opened.
    var step = function (d, glyph, label) {
      var n = all[i + d];
      if (!n) return h('a', { class: 'lz-btnlink', 'aria-disabled': 'true', title: label, 'aria-label': label }, glyph);
      return navLink(zoneRoute(n.id, editTab), { class: 'lz-btnlink', title: label, 'aria-label': label }, glyph,
        function () { openZone(n.id, editTab); });
    };
    root.appendChild(h('div', { class: 'lz-ednav' }, [
      navLink('', { class: 'lz-btnlink' }, T('pl.loot-zones.ed.back', '← All zones'), closeZone),
      h('span', { class: 'lz-edpos' }, T('pl.loot-zones.ed.pos', 'Zone {i} of {n}', { i: i + 1, n: all.length })),
      step(-1, '‹', T('pl.loot-zones.ed.prev', 'Previous zone')),
      step(1, '›', T('pl.loot-zones.ed.next', 'Next zone')),
    ]));
    var parts = zoneParts(z, i, c, sets, st);
    var nv = Array.isArray(z.variants) ? z.variants.length : 0;
    var pills = [
      ['general', T('pl.loot-zones.ed.general', 'General')],
      ['area', T('pl.loot-zones.ed.area', 'Area')],
      ['guards', T('pl.loot-zones.ed.guards', 'Guards and protection')],
      ['busy', cardActivity()],
      ['variants', T('pl.loot-zones.ed.variants', 'Variants ({n})', { n: nv })],
    ];
    var ruleCount = function (key) {
      if (!o) return 0;
      if (key === 'variants') return (o.rules || []).filter(function (b) { return b.variant != null; }).length;
      if (key === 'guards') return (o.rules || []).filter(function (b) { return b.variant == null; }).length;
      return 0;
    };
    // The panel's segmented control where the manager has one; a section with refusals carries their count.
    var seg = (SSA.ui && typeof SSA.ui.segmented === 'function') ? SSA.ui.segmented({
      label: T('pl.loot-zones.ed.sections', 'Sections of this zone'),
      value: editTab,
      options: pills.map(function (p) { var bad = ruleCount(p[0]); return { value: p[0], label: bad ? p[1] + ' ⚠ ' + bad : p[1] }; }),
      onChange: function (v) { editTab = v; editVariant = null; render(); noteRoute(true); },
    }) : null;
    if (seg) seg.el.classList.add('lz-seg');
    var pillRow = seg ? seg.el : h('div', { class: 'lz-pills', role: 'tablist' }, pills.map(function (p) {
      var on = editTab === p[0];
      var bad = ruleCount(p[0]);
      // A section of the same zone REPLACES the address rather than adding to it: Back from a zone
      // goes to the list, not through every section the reader looked at on the way.
      return navLink(zoneRoute(z.id, p[0]), {
        class: 'lz-pill' + (on ? ' on' : '') + (bad ? ' bad' : ''), role: 'tab', 'aria-selected': on ? 'true' : 'false',
      }, [p[1], bad ? h('span', { class: 'lz-pillbad' }, String(bad)) : null], function () {
        editTab = p[0]; editVariant = null; render(); noteRoute(true);
      });
    }));
    var title = String(z.name || '').trim() || T('pl.loot-zones.list.unnamed', '(no name)');
    var body;
    if (editTab === 'area') body = [parts.where];
    else if (editTab === 'guards') body = [parts.guards];
    else if (editTab === 'busy') body = [parts.busy];
    else if (editTab === 'variants') body = variantsSection(z, c, st, sets);
    else body = [parts.general];
    var headWarn = editTab === 'general' ? zoneWarnNotes(z, undefined, ['no_set', 'no_name', 'twin_name']) : [];
    root.appendChild(h('section', { class: 'card lz-card lz-editor' }, [
      h('div', { class: 'lz-edhead' }, [
        h('h3', {}, [icon('box'), title]),
        h('div', { class: 'lz-oncell' }, [
          toggle(z.enabled !== false, function (v) { z.enabled = v; markDirty(); }, T('pl.loot-zones.col.on', 'In rotation')),
          parts.live ? h('span', { class: 'lz-badge on' }, parts.live.drawn === false
            ? T('pl.loot-zones.badge.liveNotDrawn', 'live, not drawn') : T('pl.loot-zones.badge.live', 'live')) : null,
        ]),
      ]),
      factChips(z, o),
      headWarn.length ? h('div', { class: 'lz-live' }, headWarn) : null,
      pillRow,
    ].concat(body).filter(Boolean)));
  }

  /** The General section: what the zone is called, which loot it brings, when it is on, and what it is doing. */
  function generalSection(z, i, c, sets, st, bits) {
    var all = c.zones || [];
    var rows = [
      row(T('pl.loot-zones.ed.name', 'Name players read'), txt(z.name, T('pl.loot-zones.zone.namePlaceholder', 'a name players will read'),
        function (v) { z.name = v; markDirty(); }, 'lz-in lz-name'),
      T('pl.loot-zones.ed.name.hint', 'Shown on the map and in the messages, after the name prefix. Must be unique.')),
      row(T('pl.loot-zones.zone.setLabel', 'Loot set'), sel(z.set, [['', T('pl.loot-zones.zone.pickSet', '— pick a loot set —')]].concat(sets.map(function (s) {
        return [s.name, s.ok ? s.name : T('pl.loot-zones.zone.setUnusable', '{name}  (unusable)', { name: s.name })];
      })), function (v) { z.set = v; markDirty(); }),
      T('pl.loot-zones.ed.set.hint', 'A folder in the sets folder: the loot files this zone brings, and its Zones.json.')),
      bits.meta ? h('div', { class: 'lz-zmeta' }, bits.meta) : null,
      bits.notes,
      bits.life,
      bits.when,
      bits.actions,
      all.length > 1 ? h('div', { class: 'lz-actions' }, [
        h('button', {
          class: 'secondary', type: 'button', disabled: i === 0 ? '' : null,
          title: T('pl.loot-zones.zone.moveUp', 'Move up — the order is the turn order under "{option}"', { option: optRestart() }),
          onclick: function () { if (i === 0) return; c.zones.splice(i - 1, 0, c.zones.splice(i, 1)[0]); markDirty(); },
        }, ['↑ ', T('pl.loot-zones.ed.up', 'Earlier in the list')]),
        h('button', {
          class: 'secondary', type: 'button', disabled: i >= all.length - 1 ? '' : null,
          title: T('pl.loot-zones.zone.moveDown', 'Move down — the order is the turn order under "{option}"', { option: optRestart() }),
          onclick: function () { if (i >= c.zones.length - 1) return; c.zones.splice(i + 1, 0, c.zones.splice(i, 1)[0]); markDirty(); },
        }, ['↓ ', T('pl.loot-zones.ed.down', 'Later in the list')]),
        h('button', {
          class: 'secondary', type: 'button', title: T('pl.loot-zones.zone.copyTitle', 'Add a copy of this zone with all its settings, right below it'),
          onclick: function () { duplicateZone(z, i, c); },
        }, T('pl.loot-zones.ed.copy', 'Copy this zone')),
        h('button', {
          class: 'lz-del', type: 'button', title: T('pl.loot-zones.zone.removeTitle', 'Remove this zone'),
          onclick: function () {
            var live = liveIdsOf(st)[String(z.id)];
            SSA.confirm(T('pl.loot-zones.zone.removeConfirm', 'Remove "{name}" from the list?{live}\n\nNothing changes until {save}; "{discard}" beside {save} undoes it.', {
              name: z.name || z.set || T('pl.loot-zones.zone.thisZone', 'this zone'),
              live: live ? T('pl.loot-zones.zone.removeLive',
                '\n\n⚠ This zone is live. Switch it off first, or press "{button}" under {card} afterwards.',
                { button: labReconcile(), card: cardActions() }) : '',
              save: labSave(), discard: labDiscard(),
            })).then(function (yes) {
              if (!yes) return;
              var k = c.zones.indexOf(z);
              if (k >= 0) c.zones.splice(k, 1);
              editId = null;
              markDirty();
              noteRoute(true);
            });
          },
        }, T('pl.loot-zones.ed.remove', 'Remove this zone')),
      ]) : null,
    ];
    return h('div', { class: 'lz-when' }, rows.filter(Boolean));
  }

  /** Under the area: the set's own box grown by a margin, the sector, and the nearest other zone. */
  function areaExtras(z, set) {
    var o = ovOf(z);
    var out = [];
    out.push(h('h4', { class: 'lz-group' }, T('pl.loot-zones.area.fromSetTitle', 'From the loot set\'s own box')));
    out.push(row(T('pl.loot-zones.area.fromSet', 'Take the box from Zones.json, grown by'), h('div', { class: 'lz-routes' }, [
      numIn(areaMargin, function (v) { areaMargin = Math.max(0, v); }, 0, 500, T('pl.loot-zones.unit.metres', 'm')),
      sel(areaShape, [['rect', T('pl.loot-zones.area.shape.rect', 'Rectangle')], ['circle', T('pl.loot-zones.area.shape.circle', 'Circle')],
        ['auto', T('pl.loot-zones.wiz.shapeAuto', 'Circle for a near-square place, rectangle otherwise')]],
      function (v) { areaShape = v; }, T('pl.loot-zones.area.shape', 'Shape')),
      h('button', {
        class: 'secondary', type: 'button', disabled: (set && set.ok) ? null : '',
        onclick: function () {
          api('/area-from-set', { method: 'POST', body: { set: z.set, marginM: areaMargin, shape: areaShape } }).then(function (r) {
            if (!r || !r.ok) { SSA.toast((r && r.why) || T('pl.loot-zones.refused', 'Refused')); return; }
            var now = zoneById(z.id);
            if (!now) return;
            now.area = r.area;
            markDirty();
            SSA.toast(T('pl.loot-zones.area.fromSetDone', 'Area taken from the loot set, {m} m wider on every side.', { m: areaMargin }));
          }).catch(failed(T('pl.loot-zones.fail.area', 'No area taken')));
        },
      }, [icon('download'), T('pl.loot-zones.area.fromSetButton', 'Take it')]),
    ]), T('pl.loot-zones.area.fromSet.hint', 'Replaces the numbers above with the set\'s own box plus this margin. The loot still covers only the set\'s box.')));
    out.push(h('h4', { class: 'lz-group' }, T('pl.loot-zones.area.whereTitle', 'Where that is')));
    var lines = [];
    if (!o) lines.push(T('pl.loot-zones.area.working', 'Working out where this is…'));
    else if (!o.area) lines.push(o.placeWhy || T('pl.loot-zones.area.short.none', 'no area yet'));
    else {
      lines.push(o.sector ? T('pl.loot-zones.area.sector', 'Sector {s}, centre {x}, {y}.', { s: o.sector, x: o.area.x, y: o.area.y })
        : T('pl.loot-zones.area.noSector', 'Centre {x}, {y}. The sector appears once the manager has its map calibration.', { x: o.area.x, y: o.area.y }));
      lines.push(placeText(o.place) + '.');
      if (o.nearest) {
        lines.push(o.nearest.gapCm <= 0
          ? T('pl.loot-zones.area.overlap', '⚠ It overlaps "{name}".', { name: o.nearest.name })
          : T('pl.loot-zones.area.nearest', 'The nearest other zone is "{name}", {m} m away.', { name: o.nearest.name, m: metres(o.nearest.gapCm) }));
      }
    }
    out.push(note('', lines.join(' ')));
    // ⚠ Said once and plainly: the panel's map has no way for a plugin to draw an area, so this
    // screen does not pretend to preview one. "Show me where that is" above puts the map on the centre.
    out.push(h('small', { class: 'lz-dim' }, T('pl.loot-zones.area.noPreview', 'The live map cannot draw a plugin\'s area yet. "Show me where that is" puts the map on its centre.')));
    return out;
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
  function variantBase(z, c) {
    return {
      sentries: mergeKeys(z.sentries || {}, c.sentries || {}),
      activity: mergeKeys(z.activity || {}, c.activity || {}),
    };
  }
  function diffPaths(a, b, pre, out) {
    if (isPlainObj(a) && isPlainObj(b)) {
      var keys = {};
      Object.keys(a).forEach(function (k) { keys[k] = true; });
      Object.keys(b).forEach(function (k) { keys[k] = true; });
      Object.keys(keys).forEach(function (k) { diffPaths(a[k], b[k], pre.concat([k]), out); });
      return;
    }
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push(pre);
  }
  function getPath(o, p) { for (var i = 0; i < p.length; i++) { if (!isPlainObj(o)) return undefined; o = o[p[i]]; } return o; }
  function setPath(o, p, v) {
    for (var i = 0; i < p.length - 1; i++) { if (!isPlainObj(o[p[i]])) o[p[i]] = {}; o = o[p[i]]; }
    if (v === undefined) delete o[p[p.length - 1]]; else o[p[p.length - 1]] = clone(v);
  }
  function dropPath(o, p) {
    if (!isPlainObj(o)) return;
    if (p.length === 1) { delete o[p[0]]; return; }
    var child = o[p[0]];
    dropPath(child, p.slice(1));
    if (isPlainObj(child) && !Object.keys(child).length) delete o[p[0]];
  }
  /** Write what the owner changed in the open variant's controls back into the variant. */
  function syncDraft() {
    if (!vdraft || vdraft.snapS == null) return;
    var z = zoneById(vdraft.zid);
    var v = z && Array.isArray(z.variants) ? z.variants[vdraft.i] : null;
    if (!v) { vdraft = null; return; }
    ['sentries', 'activity'].forEach(function (key) {
      var snap = key === 'sentries' ? vdraft.snapS : vdraft.snapA;
      var now = vdraft[key];
      var paths = [];
      diffPaths(JSON.parse(snap), now, [], paths);
      if (!paths.length) return;
      if (!isPlainObj(v[key])) v[key] = {};
      paths.forEach(function (p) { setPath(v[key], p, getPath(now, p)); });
    });
    vdraft.snapS = JSON.stringify(vdraft.sentries);
    vdraft.snapA = JSON.stringify(vdraft.activity);
  }
  /** Called once the page is drawn: from here on, a difference is something the owner did. */
  function snapDraft() {
    if (!vdraft) return;
    vdraft.snapS = JSON.stringify(vdraft.sentries);
    vdraft.snapA = JSON.stringify(vdraft.activity);
  }
  /** The sentries block a guard control's scope stands for: a zone's, or the open variant's draft. */
  function sentriesOfScope(scope) {
    var m = /^(.*)::v(\d+)$/.exec(String(scope));
    if (m) return (vdraft && String(vdraft.zid) === m[1] && vdraft.i === Number(m[2])) ? vdraft.sentries : null;
    var z = zoneById(scope);
    return z ? z.sentries : null;
  }

  /** The fields a variant may hold of its own, with the words the controls themselves use. */
  function variantFields() {
    return [
      { p: ['sentries', 'mode'], l: T('pl.loot-zones.vf.mode', 'What the zone does') },
      { p: ['sentries', 'kinds'], l: T('pl.loot-zones.vf.kinds', 'What is kept out') },
      { p: ['sentries', 'replace', 'types'], l: T('pl.loot-zones.vf.types', 'Which guards') },
      { p: ['sentries', 'ownPosts'], l: labOwnPosts() },
      { p: ['sentries', 'replace', 'maxGuards'], l: labMaxGuards() },
      { p: ['sentries', 'replace', 'cooldownSeconds'], l: labCooldown() },
      { p: ['sentries', 'replace', 'afterDeathSeconds'], l: T('pl.loot-zones.set.afterDeath', 'After a guard is killed, wait') },
      { p: ['sentries', 'replace', 'moveAfterSeconds'], l: T('pl.loot-zones.set.moveAfter', 'Move a standing guard after') },
      { p: ['sentries', 'replace', 'keepAwayFromPlayers'], l: T('pl.loot-zones.set.keepAway', 'Never appear closer to a player than') },
      { p: ['sentries', 'replace', 'gameTime'], l: T('pl.loot-zones.set.gameHours', 'Only at these game hours') },
      { p: ['sentries', 'replace', 'maxPosts'], l: labMaxPosts() },
      { p: ['sentries', 'wakeDistance'], l: T('pl.loot-zones.set.wake', 'Only while a player is within') },
      { p: ['sentries', 'ownLife'], l: T('pl.loot-zones.group.life', 'How long they stay') },
      { p: ['activity'], l: cardActivity() },
    ];
  }
  function fieldValueText(p, v) {
    var last = p[p.length - 1];
    if (v === undefined || v === null) return '–';
    if (last === 'mode' && p[0] === 'sentries') {
      if (v === 'replace') return T('pl.loot-zones.vf.mode.replace', 'sends guards');
      if (v === 'remove') return T('pl.loot-zones.vf.mode.remove', 'only keeps things out');
      return T('pl.loot-zones.vf.mode.leave', 'leaves the place as the game made it');
    }
    if (last === 'kinds') {
      var w = [];
      if (v.indexOf('mapsentry') >= 0 || v.indexOf('sentry') >= 0) w.push(T('pl.loot-zones.vf.kinds.sentries', 'sentries'));
      if (v.indexOf('puppet') >= 0) w.push(T('pl.loot-zones.vf.kinds.zombies', 'zombies'));
      return w.length ? w.join(', ') : T('pl.loot-zones.vf.nothing', 'nothing');
    }
    if (last === 'types') {
      var names = (Array.isArray(v) ? v : []).map(function (t) { return prettyGuard(t); }).filter(Boolean);
      return names.length ? names.join(', ') : T('pl.loot-zones.vf.nobody', 'nobody');
    }
    if (last === 'gameTime') return v && v.enabled ? hhmm(v.fromHour) + '–' + hhmm(v.toHour) : T('pl.loot-zones.vf.anyHour', 'any hour');
    if (/Seconds$/.test(last)) return nMinutes(Math.round(Number(v) / 60));
    if (last === 'keepAwayFromPlayers' || last === 'wakeDistance') return metres(v) + ' m';
    if (p[0] === 'activity' && isPlainObj(v)) {
      return v.mode === 'leave' || !v.mode ? T('pl.loot-zones.vf.busy.leave', 'as the game makes it')
        : T('pl.loot-zones.vf.busy.percent', '{n}% of the game\'s own', { n: Number(v.percent) || 0 });
    }
    if (isPlainObj(v)) return T('pl.loot-zones.vf.several', 'several settings');
    if (typeof v === 'boolean') return v ? T('pl.loot-zones.vf.on', 'on') : T('pl.loot-zones.vf.off', 'off');
    return String(v);
  }
  /** One line saying what a variant does, out of the variant as it runs. */
  function variantSummary(eff) {
    var s = eff.sentries || {};
    var bits = [];
    var mode = s.mode || 'leave';
    var kinds = (mode === 'leave') ? [] : (s.kinds || []);
    if (mode === 'replace') {
      var names = chosenGuards(s.replace || {}).map(function (t) { return prettyGuard(t); }).filter(Boolean);
      bits.push(names.length ? T('pl.loot-zones.vs.guards', 'guards: {list}', { list: names.join(', ') }) : T('pl.loot-zones.vs.noGuards', 'guards: none chosen'));
    }
    if (kinds.indexOf('mapsentry') >= 0 || kinds.indexOf('sentry') >= 0) bits.push(T('pl.loot-zones.vs.sentriesOut', 'sentries kept out'));
    if (kinds.indexOf('puppet') >= 0) bits.push(T('pl.loot-zones.vs.zombiesOut', 'zombies kept out'));
    var a = eff.activity || {};
    if (a.mode && a.mode !== 'leave') bits.push(T('pl.loot-zones.vs.busy', 'spawning {n}%', { n: Number(a.percent) || 0 }));
    var line = bits.length ? bits.join('; ') : T('pl.loot-zones.vs.nothing', 'nothing changed: the place as the game made it');
    // A sentence on its own line opens with a capital, whichever fragment came first.
    return line.charAt(0).toUpperCase() + line.slice(1);
  }
  function shareText(w, total) { return total ? Math.round((w / total) * 100) + '%' : '0%'; }

  function variantsSection(z, c, st, sets) {
    var list = Array.isArray(z.variants) ? z.variants : [];
    var base = variantBase(z, c);
    var o = ovOf(z);
    var run = sessionOf(z);
    var on = list.map(function (v, i) { return { v: v, i: i }; }).filter(function (x) { return x.v && x.v.enabled !== false; });
    var weightOf = function (v) { return Math.max(1, Math.min(100, Math.round(Number(v.weight) || 1))); };
    var total = on.reduce(function (n, x) { return n + weightOf(x.v); }, 0);
    var out = [];
    out.push(h('p', { class: 'lz-lead' }, T('pl.loot-zones.var.lead',
      'A variant is one way this zone turns out; one is picked by its share at each server stop.')));
    // The shares at a glance: the one picture on this tab, because a weight means nothing until it
    // is set against the others.
    if (on.length) {
      out.push(h('div', { class: 'lz-share', role: 'img', 'aria-label': T('pl.loot-zones.var.shareLabel', 'How often each variant comes up') },
        on.map(function (x) {
          var running = run && Number(run.index) === x.i;
          return h('span', {
            class: 'lz-share-seg' + (running ? ' run' : ''), style: 'flex-grow:' + weightOf(x.v),
            title: String(x.v.label || '') + ' · ' + shareText(weightOf(x.v), total),
          }, h('span', {}, shareText(weightOf(x.v), total)));
        })));
    }
    // This session.
    var sess = [];
    if (run) {
      sess.push(h('span', {}, T('pl.loot-zones.var.running', 'This session runs "{label}", variant {i} of {n}.', { label: String(run.label || ''), i: Number(run.index) + 1, n: list.length })));
    } else if (list.length) {
      sess.push(h('span', {}, unsaved || !savedHasVariants(z)
        ? T('pl.loot-zones.var.notSaved', 'One is picked as soon as these variants are saved.')
        : T('pl.loot-zones.var.notPicked', 'Not picked yet.')));
    }
    if (list.length) sess.push(h('small', {}, T('pl.loot-zones.var.nextStop', 'A new one is picked automatically every time the server stops.')));
    if (savedHasVariants(z)) {
      sess.push(h('button', { class: 'secondary', type: 'button', onclick: function () { rerollConfirm([z], false); } },
        [icon('refresh'), T('pl.loot-zones.var.rerollNow', 'Pick a new one now')]));
    }
    if (sess.length) out.push(h('div', { class: 'lz-session' }, sess));
    // The list.
    var rows = list.map(function (v, i) {
      if (!v || typeof v !== 'object') return null;
      var eff = { sentries: mergeKeys(v.sentries || {}, base.sentries), activity: mergeKeys(v.activity || {}, base.activity) };
      var bad = o ? (o.rules || []).filter(function (b) { return b.variant === i; }).length : 0;
      var running = run && Number(run.index) === i;
      var label = txt(v.label, T('pl.loot-zones.var.labelPh', 'a name only you see'), function (val) { v.label = val; markDirty(); }, 'lz-in lz-vlabel');
      label.setAttribute('aria-label', T('pl.loot-zones.var.label', 'Variant name'));
      var weight = numIn(v.weight == null ? 1 : v.weight, function (val) { v.weight = Math.max(1, Math.min(100, Math.round(val))); markDirty(); }, 1, 100, '');
      weight.querySelector('input').setAttribute('aria-label', T('pl.loot-zones.var.weight', 'Share'));
      var open = editVariant === i;
      return h('div', { class: 'lz-vrow' + (open ? ' open' : '') + (v.enabled === false ? ' off' : '') + (bad ? ' bad' : '') }, [
        h('div', { class: 'lz-vrow-main' }, [
          toggle(v.enabled !== false, function (val) { v.enabled = val; markDirty(); }),
          label,
          h('span', { class: 'lz-vweight' }, [weight, h('small', {}, v.enabled === false
            ? T('pl.loot-zones.var.never', 'never comes up') : shareText(weightOf(v), total))]),
          running ? h('span', { class: 'lz-badge good' }, T('pl.loot-zones.var.now', 'running now')) : null,
          v.preset ? h('span', { class: 'lz-badge' }, presetName(v.preset, v.preset)) : null,
          bad ? h('span', { class: 'lz-badge bad' }, T('pl.loot-zones.var.breaks', 'breaks a rule')) : null,
        ]),
        h('div', { class: 'lz-vrow-sum' }, [h('small', {}, variantSummary(eff))]),
        h('div', { class: 'lz-vrow-acts' }, [
          h('button', { class: open ? '' : 'secondary', type: 'button', 'aria-expanded': open ? 'true' : 'false',
            onclick: function () { editVariant = open ? null : i; render(); } },
          open ? T('pl.loot-zones.var.close', 'Close') : T('pl.loot-zones.var.edit', 'Edit')),
          h('button', { class: 'secondary', type: 'button', disabled: i === 0 ? '' : null, 'aria-label': T('pl.loot-zones.var.up', 'Move up'), title: T('pl.loot-zones.var.up', 'Move up'),
            onclick: function () { if (!i) return; list.splice(i - 1, 0, list.splice(i, 1)[0]); editVariant = null; markDirty(); } }, '↑'),
          h('button', { class: 'secondary', type: 'button', disabled: i >= list.length - 1 ? '' : null, 'aria-label': T('pl.loot-zones.var.down', 'Move down'), title: T('pl.loot-zones.var.down', 'Move down'),
            onclick: function () { if (i >= list.length - 1) return; list.splice(i + 1, 0, list.splice(i, 1)[0]); editVariant = null; markDirty(); } }, '↓'),
          h('button', { class: 'secondary', type: 'button', onclick: function () {
            var copy = clone(v);
            copy.label = String(v.label || '') + T('pl.loot-zones.var.copySuffix', ' (copy)');
            list.splice(i + 1, 0, copy);
            editVariant = i + 1;
            markDirty();
          } }, T('pl.loot-zones.var.copy', 'Copy')),
          h('button', { class: 'lz-del', type: 'button', title: T('pl.loot-zones.var.remove', 'Remove this variant'), 'aria-label': T('pl.loot-zones.var.remove', 'Remove this variant'),
            onclick: function () {
              SSA.confirm(T('pl.loot-zones.var.removeConfirm', 'Remove the variant "{label}"?\n\nNothing changes until {save}.', { label: v.label || '', save: labSave() })).then(function (yes) {
                if (!yes) return;
                list.splice(i, 1);
                if (!list.length) delete z.variants;
                editVariant = null;
                markDirty();
              });
            } }, [icon('close')]),
        ]),
        open ? variantEditor(z, c, v, i, base, sets) : null,
      ]);
    }).filter(Boolean);
    if (!list.length) {
      out.push(note('', T('pl.loot-zones.var.none', 'No variants: this zone runs its own guard settings every session. Add one from a preset below.')));
    }
    out = out.concat(rows);
    out.push(variantAddBar(z, c));
    return out;
  }

  function variantAddBar(z, c) {
    var o = ovOf(z);
    var cls = o && o.place ? o.place.cls : null;
    var list = (presets && presets.presets) || [];
    var choice = { key: '' };
    var opts = [['', T('pl.loot-zones.var.pickPreset', '— add a variant from a preset —')]].concat(list.map(function (p) {
      var fits = !cls || p.places.indexOf(cls) >= 0;
      return [p.key, fits ? presetName(p.key, p.label) : T('pl.loot-zones.var.notHere', '{name} (not for this place)', { name: presetName(p.key, p.label) })];
    }));
    var picker = sel('', opts, function (v) { choice.key = v; }, T('pl.loot-zones.var.pickPreset', '— add a variant from a preset —'));
    var add = function (body, replace) {
      api('/variants/build', { method: 'POST', body: body }).then(function (r) {
        var res = r && r.results && r.results[String(z.id)];
        if (!res || res.ok === false) { SSA.toast((res && res.why) || (r && r.why) || T('pl.loot-zones.refused', 'Refused')); return; }
        if (!(res.variants || []).length) { SSA.toast(((res.skipped || [])[0] || {}).why || T('pl.loot-zones.refused', 'Refused')); return; }
        var now = zoneById(z.id);
        if (!now) return;
        now.variants = (replace || !Array.isArray(now.variants)) ? res.variants : now.variants.concat(res.variants);
        editVariant = replace ? null : now.variants.length - 1;
        markDirty();
      }).catch(failed(T('pl.loot-zones.fail.mix', 'No variants added')));
    };
    if (!presets) refreshPresets().then(function (p) { if (p) render(); });
    return h('div', { class: 'lz-actions lz-vadd' }, [
      picker,
      h('button', { class: 'secondary', type: 'button', onclick: function () {
        if (!choice.key) { SSA.toast(T('pl.loot-zones.var.pickFirst', 'Pick a preset first.')); return; }
        add({ zones: [z], presets: [choice.key], seed: Date.now() }, false);
      } }, [icon('box'), T('pl.loot-zones.var.addPreset', 'Add')]),
      h('button', { class: 'secondary', type: 'button', onclick: function () {
        var now = zoneById(z.id);
        if (!now) return;
        now.variants = (Array.isArray(now.variants) ? now.variants : []).concat([{ label: T('pl.loot-zones.var.newLabel', 'New variant'), weight: 1, enabled: true }]);
        editVariant = now.variants.length - 1;
        markDirty();
      } }, [icon('box'), T('pl.loot-zones.var.addEmpty', 'Add one that starts as the zone')]),
      h('button', { class: 'secondary', type: 'button', onclick: function () { openMixDialog([z]); } },
        [icon('copy'), T('pl.loot-zones.var.mix', 'Replace them with a mix…')]),
    ]);
  }

  function variantEditor(z, c, v, i, base, sets) {
    var draft = {
      zid: String(z.id), i: i,
      sentries: mergeKeys(v.sentries || {}, base.sentries),
      activity: mergeKeys(v.activity || {}, base.activity),
      snapS: null, snapA: null,
    };
    vdraft = draft;
    var fieldRows = variantFields().map(function (f) {
      var own = getPath(v, f.p) !== undefined;
      var val = own ? getPath(v, f.p) : getPath({ sentries: base.sentries, activity: base.activity }, f.p);
      return h('div', { class: 'lz-vf' + (own ? ' own' : '') }, [
        h('span', { class: 'lz-vf-label' }, f.l),
        h('span', { class: 'lz-vf-val' }, fieldValueText(f.p, val)),
        own ? h('span', { class: 'lz-badge on' }, T('pl.loot-zones.vf.own', 'this variant'))
          : h('span', { class: 'lz-badge' }, T('pl.loot-zones.vf.inherits', 'inherits the zone\'s value')),
        !own ? h('span', {}) : h('button', { class: 'lz-link', type: 'button', onclick: function () {
          var now = zoneById(z.id);
          var vv = now && now.variants ? now.variants[i] : null;
          if (!vv) return;
          vdraft = null;   // the draft is drawn again from the variant, without this field
          dropPath(vv, f.p);
          markDirty();
        } }, T('pl.loot-zones.vf.reset', 'use the zone\'s value')),
      ]);
    });
    var src = null;
    var set = (sets || []).filter(function (s) { return s.name === z.set; })[0];
    src = zoneRectSource(z, set);
    var o = ovOf(z);
    var scope = String(z.id) + '::v' + i;
    var outerScope = hintScope;
    hintScope = 'z:' + scope;
    guardPlace = o ? o.place : null;
    var controls;
    try {
      controls = guardControls(draft.sentries, scope, null, src);
    } finally { guardPlace = null; }
    var busy = activityControls(draft.activity, scope, activityInert(z));
    hintScope = outerScope;
    return h('div', { class: 'lz-veditor' }, [
      h('div', { class: 'lz-live' }, zoneWarnNotes(z, i)),
      more('vf:' + scope, T('pl.loot-zones.vf.title', 'What this variant sets of its own'), [h('div', { class: 'lz-vfs' }, fieldRows)], true),
      h('p', { class: 'lz-lead' }, T('pl.loot-zones.vf.lead', 'Change anything below and it becomes this variant\'s own; everything else follows the zone\'s Guards and How busy sections.')),
      h('h4', { class: 'lz-group' }, T('pl.loot-zones.ed.guards', 'Guards and protection')),
    ].concat(controls).concat([
      h('h4', { class: 'lz-group' }, cardActivity()),
    ]).concat(busy));
  }
  /** What the zone's own Guards section says while variants exist: it is the base, not what runs. */
  function variantBaseNote(z) {
    var n = Array.isArray(z.variants) ? z.variants.filter(function (v) { return v && v.enabled !== false; }).length : 0;
    if (!n) return null;
    return note('wait', [h('b', {}, T('pl.loot-zones.var.baseTitle', 'This zone runs one of its {n} variants each session. ', { n: n })),
      T('pl.loot-zones.var.baseNote', 'Every variant starts from these settings: what a variant does not set follows this section. Edit them under "{tab}".',
        { tab: T('pl.loot-zones.ed.variants', 'Variants ({n})', { n: n }) })]);
  }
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

  function draw() {
    if (!root) return;
    root.innerHTML = '';
    var c = state.cfg;
    if (!c) {
      // Drawing a settings form out of nothing would let an owner "save" that nothing over what they
      // had, so this is reported instead — by name, with the two places the answer really comes from.
      root.appendChild(broken
        ? h('div', { class: 'lz-note bad' }, T('pl.loot-zones.noSettings',
          'Backend not answering. Check the plugin is on, the licence active, and the manager log.'))
        : h('div', { class: 'lz-note' }, T('pl.loot-zones.loading', 'Loading…')));
      root.appendChild(h('div', { class: 'lz-actions' }, [
        h('button', { class: 'secondary', type: 'button', onclick: function () { refresh(); } },
          [icon('refresh'), T('pl.loot-zones.tryAgain', 'Try again')]),
      ]));
      return;
    }
    // Every nested read below is defended: the backend merges its own defaults, so a complete answer
    // is what a working install sends, and this is about the answers a broken one sends. One missing
    // key must cost that row, never the whole page.
    if (!c.zone) c.zone = {};
    if (!c.zone.colour) c.zone.colour = {};
    if (!c.messages) c.messages = {};
    if (!c.sentries) c.sentries = {};
    if (!c.activity) c.activity = {};
    if (!Array.isArray(c.zones)) c.zones = [];
    var st = state.status || {};
    var sets = (state.sets && state.sets.sets) || [];

    if (KIT) {
      if (KIT.tab() !== view) KIT.tab(view);
      if (kitCount !== (c.zones || []).length) { kitCount = (c.zones || []).length; KIT.count('zones', kitCount); }
    } else root.appendChild(tabNav(c));
    var head = statHeader(c, st);
    if (head) root.appendChild(head);
    // A stopped server is said once, by the frame's status block: nothing live is drawn under it.
    var down = !!KIT && st.serverRunning === false;
    var first = firstRunNote(c);
    if (first) root.appendChild(first);
    var zEdit = editId != null ? zoneById(editId) : null;
    // An address naming a zone this configuration does not have (removed since, or an unsaved one
    // opened in a new tab) lands on the list, and the address says so.
    if (editId != null && !zEdit) { editId = null; editVariant = null; noteRoute(true); }
    if (view === 'activity') {
      // ── what happened, what is live, what comes next ──────────────────────────────────────────
      root.appendChild(nowCard(c, st));
      root.appendChild(nextCard(c, st));
      root.appendChild(journalCard(c));
    } else if (view === 'messages') {
      // ── what players are told ────────────────────────────────────────────────────────────────────
      root.appendChild(card('chat', T('pl.loot-zones.card.messages', 'What players are told'),
        T('pl.loot-zones.card.messages.lead', 'Four messages. Leave one empty to switch it off.'), [
        // ⚠ The VALUES are the game's own chat channels and are sent on the wire; only their captions
        // are translated.
        row(T('pl.loot-zones.set.chatChannel', 'Chat channel'), sel(c.chatChannel, [
          ['global', T('pl.loot-zones.chan.global', 'Global')], ['local', T('pl.loot-zones.chan.local', 'Local')],
          ['squad', T('pl.loot-zones.chan.squad', 'Squad')],
          ['admin', T('pl.loot-zones.chan.admin', 'Admin')], ['server', T('pl.loot-zones.chan.server', 'Server')],
        ], function (v) { c.chatChannel = v; markDirty(); }),
        T('pl.loot-zones.set.chatChannel.hint',
          'Channel for chat messages below. Server suits announcements; Local reaches only nearby players.')),
      ].concat(MESSAGES.map(function (d) { return messageBlock(d, c); }))));

    } else if (view === 'settings') {
      // ── the zone as players meet it ──────────────────────────────────────────────────────────────
      var own = c.zone.configMode === 'own';
      root.appendChild(card('map', cardRectangle(),
        T('pl.loot-zones.card.rectangle.lead', 'Name, colour and visibility. Shows at once; loot goes live on reload or next start.'), [
        // ⚠ The two placeholders here are VALUES — the prefix is written into the zone's name in the
        // game and the configuration name is what the zone set is found by — so neither is translated.
        row(T('pl.loot-zones.set.namePrefix', 'Zone name prefix'), txt(c.zone.namePrefix, 'Loot ', function (v) { c.zone.namePrefix = v; markDirty(); }),
          T('pl.loot-zones.set.namePrefix.hint',
            'Marks this plugin\'s zones: never empty, no colon. Switch all off before changing.')),
        row(labConfigMode(), sel(c.zone.configMode, [
          ['existing', T('pl.loot-zones.cfgmode.existing', 'Use one of my existing zone configurations')],
          ['own', T('pl.loot-zones.cfgmode.own', 'Keep a configuration of its own')],
        ], function (v) { c.zone.configMode = v; markDirty(); }),
        T('pl.loot-zones.set.configMode.hint',
          'Colour, visibility and entry notice belong to a configuration; this picks which one.')),
        !own ? row(T('pl.loot-zones.set.configIndex', 'Configuration number'), numIn(c.zone.configIndex, function (v) { c.zone.configIndex = v; markDirty(); }, 0, 99, ''),
          st.configs && st.configs.length
            ? T('pl.loot-zones.set.configIndex.list', 'This server has: {list}', {
              list: st.configs.map(function (x) {
                return T('pl.loot-zones.set.configIndex.entry', '{index} = {name}',
                  { index: x.index, name: x.name || T('pl.loot-zones.set.configIndex.unnamed', '(unnamed)') });
              }).join(', '),
            })
            : T('pl.loot-zones.set.configIndex.hint', 'The list appears here once the game has sent its zones.')) : null,
        own ? row(T('pl.loot-zones.set.ownConfigName', 'Its name'), txt(c.zone.ownConfigName, 'Loot Zones', function (v) { c.zone.ownConfigName = v; markDirty(); }),
          T('pl.loot-zones.set.ownConfigName.hint',
            'Created once if missing, then always found by this name.')) : null,
        own ? row(T('pl.loot-zones.set.visibleOnMap', 'Players can see it on the map'), toggle(!!c.zone.visibleOnMap, function (v) { c.zone.visibleOnMap = v; markDirty(); })) : null,
        own ? row(T('pl.loot-zones.set.notifyOnEntry', 'Walking in tells them'), toggle(!!c.zone.notifyOnEntry, function (v) { c.zone.notifyOnEntry = v; markDirty(); }),
          T('pl.loot-zones.set.notifyOnEntry.hint', 'The game\'s own entry notification, which is separate from the messages below.')) : null,
        own ? row(T('pl.loot-zones.set.colour', 'Colour'), colourIn(c.zone.colour, function () { markDirty(); render(); }),
          T('pl.loot-zones.set.colour.hint', 'The colour players see the zone in on the map, and how see-through it is.')) : null,
      ]));

      // ── settings ─────────────────────────────────────────────────────────────────────────────────
      root.appendChild(card('sliders', cardRotation(),
        T('pl.loot-zones.card.rotation.lead', 'Which loot zone is live, and what may change it.'), [
        row(T('pl.loot-zones.set.rotation', 'How zones change'), sel(c.rotation, [
          ['manual', T('pl.loot-zones.rot.manual', 'Only by hand, from this page')],
          ['time', T('pl.loot-zones.rot.time', 'On a schedule, per zone')],
          ['restart', optRestart()],
        ], function (v) { c.rotation = v; markDirty(); }),
        c.rotation === 'time'
          ? T('pl.loot-zones.set.rotation.hint.time', 'Each zone below has its own days and hours; no schedule means always on.')
          : (c.rotation === 'restart'
            ? T('pl.loot-zones.set.rotation.hint.restart',
              'Zones take turns, one per server restart, chosen when the server stops.')
            : '')),
        c.rotation === 'time' && state.clock ? why('clock', [T('pl.loot-zones.set.managerClock',
          'Times use the manager\'s clock, now {t}{zone} — not the game\'s day cycle.', {
          t: state.clock.now.hhmm,
          zone: (state.clock.zone && state.clock.zone.label)
            ? T('pl.loot-zones.set.managerClock.zone', ' ({label})', { label: state.clock.zone.label }) : '',
        })]) : null,
        c.rotation === 'restart' ? row(T('pl.loot-zones.set.restartPick', 'Which one'), sel(c.restartPick, [
          ['order', T('pl.loot-zones.pick.order', 'In turn, down the list')],
          ['random', T('pl.loot-zones.pick.random', 'At random')],
        ], function (v) { c.restartPick = v; markDirty(); })) : null,
        // ⚠ OUT OF THE FOLD. Together with the rotation above it decides what "In rotation" does on the
        // list — by hand with 1 here, putting fifty zones in rotation leaves one live — and an owner
        // who set it to 1 while trying things out had to open "More options" to find out why.
        row(T('pl.loot-zones.set.maxActive', 'Zones at once'), numIn(c.maxActive, function (v) { c.maxActive = v; markDirty(); }, 1, 10, T('pl.loot-zones.unit.zones', 'zones')),
          T('pl.loot-zones.set.maxActive.hint', 'The game allows several. Each one is another folder the game reads when it starts.')),
        rotationNote(c, null, true),
          // ⚠ OUT OF THE FOLD, all four. "Reload loot after a switch" is a feature with a switch of
          // its own and the gap between switches decides whether a switch happens at all; neither
          // belongs behind "More options".
          row(T('pl.loot-zones.set.minBetween', 'Time between switches'), numIn(c.minMinutesBetweenSwitches, function (v) { c.minMinutesBetweenSwitches = v; markDirty(); }, 0, 1440, T('pl.loot-zones.unit.minutes', 'minutes')),
            T('pl.loot-zones.set.minBetween.hint',
              'Minimum time between loot swaps; switching off counts. Stops a crash loop cycling every zone.')),
          row(labReloadOnSwitch(), toggle(c.reloadOnSwitch !== false, function (v) { c.reloadOnSwitch = v; markDirty(); }),
            T('pl.loot-zones.set.reloadOnSwitch.hint', 'Loot goes live at once; resets every searchable container on the map. Needs Bridge 2.22.2+.')),
          row(T('pl.loot-zones.set.checkEvery', 'Check every'), numIn(c.checkEverySeconds, function (v) { c.checkEverySeconds = v; markDirty(); }, 15, 3600, T('pl.loot-zones.unit.seconds', 'seconds')),
            T('pl.loot-zones.set.checkEvery.hint', 'How often the schedule is checked and failed rectangles are retried.')),
          row(T('pl.loot-zones.set.setsDir', 'Loot sets folder'), txt(c.setsDir, (state.sets && state.sets.root) || '', function (v) { c.setsDir = v; markDirty(); }, 'lz-in lz-wide'),
            (state.sets && state.sets.root)
              ? T('pl.loot-zones.set.setsDir.hintPath', 'Leave it empty for the plugin\'s own folder: {path}', { path: state.sets.root })
              : T('pl.loot-zones.set.setsDir.hint', 'Leave it empty for the plugin\'s own folder.')),
      ]));
      root.appendChild(defaultsCard(c));

      // ── everything else ──────────────────────────────────────────────────────────────────────────
      root.appendChild(card('cog', cardActions(),
        T('pl.loot-zones.card.actions.lead', 'Nothing here is a setting — each one does something to the server now.'), [
        h('div', { class: 'lz-actions' }, [
          h('button', {
            class: 'secondary', type: 'button', onclick: function () {
              SSA.confirm(T('pl.loot-zones.act.offConfirm', 'Switch every loot zone off and put the loot back to normal?')).then(function (yes) {
                if (!yes) return;
                api('/deactivate', { method: 'POST', body: { force: true } }).then(function (r) {
                  SSA.toast(r && r.ok === false ? (r.why || T('pl.loot-zones.refused', 'Refused'))
                    : T('pl.loot-zones.act.offDone', 'Everything is off'));
                  refresh();
                }).catch(failed(T('pl.loot-zones.fail.deactivate', 'Not switched off')));
              });
            },
          }, [icon('stop'), T('pl.loot-zones.act.off', 'Switch everything off')]),
          // Back since bridge 2.22.2, which runs the command on the game thread. An older bridge is
          // refused by the backend with a sentence, never sent the command that crashed it.
          h('button', {
            class: 'secondary', type: 'button', onclick: function () {
              SSA.confirm(T('pl.loot-zones.act.reloadConfirm', 'Reload loot now? Every searchable container on the whole map resets.')).then(function (yes) {
                if (!yes) return;
                api('/reload-loot', { method: 'POST', body: {} }).then(function (r) {
                  SSA.toast(r && r.ok ? T('pl.loot-zones.act.reloadDone', 'Loot reloaded')
                    : ((r && r.why) || T('pl.loot-zones.act.reloadUnconfirmed', 'The reload was not confirmed')));
                  refresh();
                }).catch(failed(T('pl.loot-zones.fail.reload', 'Not reloaded')));
              });
            },
          }, [icon('refresh'), T('pl.loot-zones.act.reloadLoot', 'Reload loot now')]),
          h('button', {
            class: 'secondary', type: 'button', onclick: function () {
              api('/reconcile', { method: 'POST', body: {} }).then(function (r) {
                if (r && r.skipped) SSA.toast(T('pl.loot-zones.act.noZoneList', 'The game has not sent its zone list yet'));
                else if (r && r.error) SSA.toast(T('pl.loot-zones.act.checkFailed', 'The check did not finish: {why}', { why: r.error }));
                // A leftover FOUND is not a leftover REMOVED. Counting what was found told an owner the
                // map was clean while the rectangle was still on it.
                else if (r && (r.stubborn || []).length) {
                  SSA.toast(r.stubborn.length === 1
                    ? T('pl.loot-zones.act.stuck.one', '{n} leftover zone could not be removed: {why}', { n: 1, why: r.why || '' })
                    : T('pl.loot-zones.act.stuck', '{n} leftover zones could not be removed: {why}', { n: r.stubborn.length, why: r.why || '' }));
                } else {
                  var n = ((r && r.removed) || (r && r.strayZones) || []).length + ((r && r.strayFolders) || []).length;
                  SSA.toast(n ? (n === 1 ? T('pl.loot-zones.act.cleared.one', 'Cleared {n} leftover', { n: n })
                    : T('pl.loot-zones.act.cleared', 'Cleared {n} leftovers', { n: n }))
                    : T('pl.loot-zones.act.agrees', 'The game agrees with this page'));
                }
                refresh();
              }).catch(failed(T('pl.loot-zones.fail.check', 'Not checked')));
            },
          }, [icon('check-shield'), labReconcile()]),
        ]),
        // The spawn plans held right now, the refusals, and the button that gives them back. Here
        // rather than inside a zone because a plan is the island's and not one zone's.
        activityHeldBlock(),
        why('actions', [T('pl.loot-zones.act.note',
          'Bridge 2.22.2+ reloads loot on switch (see "{control}"); older bridges at next start.',
          { control: labReloadOnSwitch() })]),
      ]));

    } else if (zEdit) {
      drawEditor(zEdit, c, st, sets);
    } else {
      // ── what is true right now ───────────────────────────────────────────────────────────────────
      var live = [];
      if (state.sets && state.sets.serverConfigured === false) {
        live.push(note('bad', T('pl.loot-zones.live.noServerDir',
          'No server folder set yet. You can still set up everything here.')));
      }
      /**
       * ⚠ **"IT IS NOT THERE" AND "I COULD NOT OPEN IT" ARE OPPOSITE FACTS AND THIS DREW ONE
       * SENTENCE FOR BOTH.** An owner whose folder is right where they put it — held open by a
       * backup, refused by an ACL, on a share that has gone away — was told to create it. The
       * backend answers `missing` now and each state gets the sentence its reader can act on; the
       * failure's own code travels, because "EPERM" is the whole diagnosis for whoever has to fix it.
       */
      if (state.sets && state.sets.readable === false) {
        if (state.sets.missing === false) {
          live.push(note('bad', T('pl.loot-zones.live.setsUnreadable',
            'Sets folder unreadable: {path} ({why}). No zone can be switched on until it opens.',
          { path: state.sets.root || '', why: state.sets.why || '' })));
        } else if (state.sets.missing === true) {
          live.push(note('bad', T('pl.loot-zones.live.noSetsFolder', 'Sets folder missing: {path}. Create it with one folder per zone, each with a Zones.json.',
          { path: state.sets.root || '' })));
        } else {
          live.push(note('bad', T('pl.loot-zones.live.noSetsRoot',
            'No sets folder: the manager gave no data folder and none is set below.')));
        }
      }
      if (st.zonesKnown === false && !down) {
        live.push(note('', st.zonesUnknownWhy
          ? codedText(st.zonesUnknownCode, String(st.zonesUnknownWhy))
          : T('pl.loot-zones.live.noZoneList', 'The game has not sent its zone list yet; nothing to draw.')));
      }
      if (st.active && st.active.length) {
        live.push(note('good', T('pl.loot-zones.live.on', 'Switched on: {list}', {
          list: st.active.map(function (a) {
            // Which of the two routes drew it, because "players can see this now" and "players will see
            // this when the server starts" are different facts and a rectangle looks the same either way.
            if (a.drawn === false) {
              return T('pl.loot-zones.live.on.waiting', '{name} (loot only — the rectangle is waiting)', { name: a.name || a.set });
            }
            if (a.drawnBy === 'save') {
              return T('pl.loot-zones.live.on.save', '{name} (rectangle written into the save — visible when the server starts)', { name: a.name || a.set });
            }
            return a.name || a.set;
          }).join(', '),
        })));
      } else if (st.zonesKnown && !down) {
        live.push(note('', T('pl.loot-zones.live.none', 'No loot zone is switched on.')));
      }

      // ⚠ THE MOST IMPORTANT SENTENCE ON THIS PAGE. The rectangle appears at once and the loot behind
      // it does not: SCUM reads its Loot folder when it STARTS, and a running server re-reads it only
      // through the reload command, which is sent only through bridge 2.22.2 or newer (through an
      // older bridge it crashed the game) — so where it was not sent, say when the loot really lands.
      if (st.lootPending === true && !down) {
        // WHICH WAY the waiting change goes. After "Switch everything off" the files are GONE and the
        // zone's loot is what players still see, so the sentence for a switch-on is false in every
        // clause there — the backend has published which one it is all along.
        var goingOff = st.lootPendingKind === 'off';
        var reloadBtn = T('pl.loot-zones.act.reloadLoot', 'Reload loot now');
        var whenLands = st.nextRestartUnix
          ? T('pl.loot-zones.live.nextRestart', ' The next restart the manager has scheduled is {when}, and the loot lands then.',
            { when: whenPhrase(st.nextRestartUnix) })
          : T('pl.loot-zones.live.restartWhenever', ' Restart the server when it suits you and it lands then.');
        live.push(note('wait', (goingOff
          ? T('pl.loot-zones.live.pendingOff',
            'Zone loot stays until reload. Press "{button}" (Bridge 2.22.2+) or restart the server.', { button: reloadBtn })
          : T('pl.loot-zones.live.pendingOn',
            'Loot waits for a reload: press "{button}" (Bridge 2.22.2+) or restart. Rectangle already shown.', { button: reloadBtn }))
          + whenLands));
      } else if (st.lootPending === null && (st.active || []).length && !down) {
        // Not knowing is its own answer. Saying "it is live" here would tell an owner their loot is
        // in when it may be waiting; saying "it is waiting" would send them to restart a server that
        // needs nothing.
        live.push(note('', T('pl.loot-zones.live.pendingUnknown',
          'Live status unknown. Switched on since the last start? It lands at the next restart.')));
      }
      /**
       * ⚠ **A SCHEDULE THAT WILL NEVER RUN LOOKED EXACTLY LIKE A SCHEDULE THAT WORKS.** Rotation ships
       * OFF, and every zone's days and hours draw, verdict and all, whether or not anything will ever
       * read them. That is the panel's own switch at the top of the page, and it is the first thing to
       * check when the answer to "why does nothing happen" is "nothing is meant to".
       */
      if (c.enabled === false && !KIT) {
        live.push(note('bad', T('pl.loot-zones.live.pluginOffTop', 'Loot Zones is off: no zone is switched on, guarded or announced. Turn on "{control}" at the top.',
          { control: labMasterOn() })));
      }
      if (st.nextSwitchInMs > 0 && !down) {
        live.push(note('', T('pl.loot-zones.live.held', 'Next switch waits {n} more min: each switch resets containers across the whole map.',
        { n: Math.ceil(st.nextSwitchInMs / 60000) })));
      }
      if (live.length || !KIT) root.appendChild(h('div', { class: 'lz-live' }, live));

      // ── what this configuration needs in the bridge ──────────────────────────────────────────────
      var br = state.bridge;
      // With the panel's frame a page that needs nothing from the bridge says nothing about it.
      if (br && !(KIT && !br.items.length && !(allChosenGuards(c).some(looksLikeBoss)))) {
        var off = br.items.filter(function (x) { return x.state === 'off'; });
        var canOn = off.filter(function (x) { return x.ownerMay; });
        var gone = br.items.filter(function (x) { return x.state === 'missing'; });
        /**
         * ⚠ **"I COULD NOT FIND OUT" IS NOT "IT IS ON".** A switch the bridge could not report
         * (`unknown`: the module is not in the list it answered with) used to count as on, so the
         * card said everything was switched on while the note above it said the zones module was
         * off. Each one is named, with its own sentence, and the all-clear needs none of them.
         */
        var unsure = br.items.filter(function (x) { return x.state === 'unknown'; });
        /**
         * ⚠ **A BOSS IS DECIDED BY THE CLASS NAME, NOT BY THE KIND**, and this list is built from what
         * the configuration asks for — so a switch nothing in it names cannot appear in it at all. A
         * Razor or a Sentry added from the creature picker needs the BOSS switch and is refused without
         * it, which is the one refusal on this page whose fix was nowhere on this page.
         *
         * Said only while the list does not carry it already: once the switch is named there it comes
         * with its real state, which is more than this line can say, and two lines about one switch is
         * how a box like this stops being read.
         */
        var bossGap = allChosenGuards(c).some(looksLikeBoss)
          && !br.items.some(function (x) { return x.module === 'spawn' && x.key === 'bosses'; });
        var kidsB = [];
        if (!br.items.length && !bossGap) {
          kidsB.push(note('', T('pl.loot-zones.bridge.notNeeded', 'Nothing on this page needs the bridge yet.')));
        } else if (!off.length && !gone.length && !unsure.length && !bossGap) {
          kidsB.push(note('good', T('pl.loot-zones.bridge.allOn', 'Everything this page uses is switched on in the bridge.')));
        } else {
          off.forEach(function (x) {
            // The module and the switch by the names on their card (`itemMod`, `itemSw`); the ROUTE
            // to that card is `bridgeWhere()`, the panel's own words.
            kidsB.push(h('div', { class: 'lz-need' }, [icon('alert'),
              h('span', {}, [h('b', {}, T('pl.loot-zones.bridge.forWhat', '{what}: ', { what: itemFor(x) })),
                T('pl.loot-zones.bridge.need', '{module} → {label}{byHand}', {
                  module: itemMod(x), label: itemSw(x),
                  byHand: x.manual ? T('pl.loot-zones.bridge.byHand',
                    ' (turn it on by hand in {where}, on that module\'s card, then restart the server)',
                    { where: bridgeWhere() }) : '',
                })])]));
          });
          // ONE line for all of them, grouped by module: sixteen rows saying the same "could not
          // say" is a box nobody reads, and the reason is the same for every one.
          if (unsure.length) {
            var byModule = {};
            var order = [];
            unsure.forEach(function (x) {
              var m = itemMod(x);
              if (!byModule[m]) { byModule[m] = []; order.push(m); }
              if (byModule[m].indexOf(itemSw(x)) < 0) byModule[m].push(itemSw(x));
            });
            kidsB.push(h('div', { class: 'lz-need' }, [icon('alert'),
              h('span', {}, T('pl.loot-zones.bridge.unknownAll', 'The bridge could not say whether these are on: {list}', {
                list: order.map(function (m) { return m + ' (' + byModule[m].join(', ') + ')'; }).join('; '),
              }))]));
          }
          gone.forEach(function (x) {
            kidsB.push(h('div', { class: 'lz-need' }, [icon('close'),
              h('span', {}, [h('b', {}, T('pl.loot-zones.bridge.forWhat', '{what}: ', { what: itemFor(x) })),
                T('pl.loot-zones.bridge.missing', 'this bridge has no "{label}" — update the bridge', { label: itemSw(x) })])]));
          });
          if (canOn.length) {
            kidsB.push(h('div', { class: 'lz-actions' }, [
              h('button', { type: 'button', onclick: function () { turnOnInBridge(canOn); } },
                [icon('check'), canOn.length === 1
                  ? T('pl.loot-zones.bridge.turnOnOne', 'Turn it on in the bridge')
                  : T('pl.loot-zones.bridge.turnOnMany', 'Turn them on in the bridge')]),
            ]));
          }
          if (br.online === false && !KIT) {
            kidsB.push(note('', T('pl.loot-zones.bridge.startsWith', 'The server is not running, so this is what the bridge will start with.')));
          }
        }
        if (bossGap) {
          kidsB.push(h('div', { class: 'lz-need' }, [icon('alert'),
            h('span', {}, [h('b', {}, T('pl.loot-zones.bridge.sendingGuards', 'Sending guards: ')),
              T('pl.loot-zones.bridge.bossGap',
                'One guard is a boss, so turn on Precise spawning → Bosses (Brenner, Razor, Dropship, Sentry).')])]));
        }
        root.appendChild(card('check-shield', cardBridge(), null, kidsB));
      }

      // The figures are in the header above every screen (`statHeader`), so they are not repeated here.
      root.appendChild(rotationNote(c, null));

      root.appendChild(zonesCard(c, st, sets));
    }

    if (!KIT) {
      saveBar = saveBarNode();
      root.appendChild(saveBar);
    }
    wantOverview();
  }

  /**
   * The bar that says whether anything on this page has reached the server, and the one way back.
   *
   * Its own function because `dirtyOnly()` swaps it in place — a change made from inside a control
   * the owner is still typing in must not redraw the page under them.
   */
  function saveBarNode() {
    return h('div', { class: 'lz-save' }, [
      h('button', { class: unsaved ? '' : 'secondary', type: 'button', onclick: save }, labSave()),
      unsaved ? h('button', {
        class: 'secondary', type: 'button', onclick: discard,
        title: T('pl.loot-zones.discard.title', 'Put every zone, message and guard back to the settings the server is holding'),
      }, [icon('refresh'), labDiscard()]) : null,
      h('span', {
        class: 'lz-dirty' + (unsaved ? ' unsaved' : ''),
        title: unsaved
          ? T('pl.loot-zones.dirty.title',
            'Not sent to the server yet. Live figures are paused until you save.')
          : T('pl.loot-zones.clean.title', 'Everything on this page is what the server is holding'),
      }, [icon(unsaved ? 'alert' : 'check'),
        unsaved ? T('pl.loot-zones.dirty', 'Unsaved — nothing here is on the server yet')
          : T('pl.loot-zones.clean', 'Everything is saved')]),
    ]);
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
      intro: T('pl.loot-zones.intro', 'Each zone is a rectangle with its own loot, drawn on the players\' map. Switch zones by hand, on a schedule or once per restart.'),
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
    if (typeof statusFn === 'function') {
      var blk = statusFn({ needs: ['server', 'bridge'], text: {
        server: T('pl.loot-zones.stat.stoppedText', 'Set up everything now. Zones are drawn, guarded and announced once it runs.'),
      } });
      if (blk && blk.el) KIT.body.appendChild(blk.el);
    }
    var inner = h('div', { class: 'lz' });
    KIT.body.appendChild(inner);
    return inner;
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
      },
    });
  });
})();
