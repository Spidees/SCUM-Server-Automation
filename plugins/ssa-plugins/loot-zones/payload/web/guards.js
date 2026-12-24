/* Loot Zones — admin tab, the guards: the game's own random spawns, each guard's route and its own settings and hours.
 * plugin.js loads this file beside itself and links it once: the names below are its own functions
 * and those of the other files, the same objects; `env.<name>` is a variable plugin.js owns. */
(function () {
  'use strict';
  var env;
  var T = SSA.t;
  var M, MIN, h, icon, labCooldown, labMaxGuards, labMaxPosts, labPerGuard, labTechnical, markDirty, more, numIn,
    render, state, toggle, txt;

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
      if (env.actorSoon) return;
      env.actorSoon = setTimeout(function () { env.actorSoon = null; render(); }, 0);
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
    if (!env.classTable) return null;
    var e = (env.classTable.gameSpawn || {})[guardWordOf(t)];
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
    if (!env.classTable) return null;                    // not fetched yet; the row shows the badge
    var classes = env.classTable.classes || {};
    var kinds = env.classTable.kinds || {};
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

  (window.LZParts = window.LZParts || {}).guards = {
    give: function (env) {
      env.ADD_KINDS = ADD_KINDS; env.PERSISTENT_KIND = PERSISTENT_KIND; env.RANDOM_KINDS = RANDOM_KINDS;
      env.addKindLabel = addKindLabel; env.allChosenGuards = allChosenGuards; env.behaviourOf = behaviourOf;
      env.bridgeStateOf = bridgeStateOf; env.caps = caps; env.chosenGuards = chosenGuards;
      env.firstOneOf = firstOneOf; env.gameClockText = gameClockText; env.guardNum = guardNum;
      env.guardOverrides = guardOverrides; env.guardWordOf = guardWordOf; env.hasOwnKey = hasOwnKey; env.hhmm = hhmm;
      env.looksLikeBoss = looksLikeBoss; env.normaliseGuards = normaliseGuards; env.onEngineRoute = onEngineRoute;
      env.overridableKeys = overridableKeys; env.overriddenNote = overriddenNote; env.prettyGuard = prettyGuard;
      env.randomLabel = randomLabel; env.randomOf = randomOf; env.routeAlternative = routeAlternative;
      env.routeMoved = routeMoved; env.routeOf = routeOf; env.switchFor = switchFor;
    },
    take: function (e) {
      env = e; M = env.M; MIN = env.MIN; h = env.h; icon = env.icon; labCooldown = env.labCooldown;
      labMaxGuards = env.labMaxGuards; labMaxPosts = env.labMaxPosts; labPerGuard = env.labPerGuard;
      labTechnical = env.labTechnical; markDirty = env.markDirty; more = env.more; numIn = env.numIn;
      render = env.render; state = env.state; toggle = env.toggle; txt = env.txt;
    },
  };
})();
