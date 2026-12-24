/* Loot Zones — admin tab, where the guards stand, how many and how long they live.
 * plugin.js loads this file beside itself and links it once: the names below are its own functions
 * and those of the other files, the same objects; `env.<name>` is a variable plugin.js owns. */
(function () {
  'use strict';
  var env;
  var T = SSA.t;
  var ADD_KINDS, M, MIN, PERSISTENT_KIND, RANDOM_KINDS, addKindLabel, api, behaviourOf, bridgeStateOf, canPick,
    caps, cardBridge, chosenGuards, failed, firstOneOf, guardClasses, guardNum, guardOverrides, guardSummary,
    guardWordOf, h, hasOwnKey, hhmm, icon, keepCaption, labCooldown, labMaxGuards, labMaxPosts, labOwnPosts,
    labPerGuard, labSentriesOut, labTechnical, labZombiesOut, looksLikeBoss, markDirty, more, nGuards, nPlaces,
    nPoints, normaliseGuards, note, numIn, overridableKeys, overriddenNote, placesCaption, prettyGuard, randomLabel,
    render, routeAlternative, routeMoved, routeOf, row, sel, sentriesOfScope, state, switchFor, toggle, txt, typed,
    why, zombiesText;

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
            api('/check-spot' + '?b=' + encodeURIComponent(JSON.stringify({ id: zoneId, x: p.x, y: p.y, z: p.z })))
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
    var outerScope = env.hintScope;
    env.hintScope = outerScope + '|g' + i;
    try {
      return guardPlacesInner(t, zoneId, i);
    } finally {
      env.hintScope = outerScope;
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
      types.push({ route: 'persistent', kind: 'npc', classPath: '', spawnKind: PERSISTENT_KIND[env.addKind] || 'armednpc',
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
    var add = function (code, name) { if (env.addKind === 'creatures') addDirect(code, name); else addPersistent(code, name); };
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
    if (!env.classTable && types.some(looksLikeBoss)) guardClasses().then(render).catch(function () {});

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

    var kindSel = sel(env.addKind, ADD_KINDS.map(function (k) { return [k, addKindLabel(k)]; }),
      function (v) { env.addKind = v; render(); }, T('pl.loot-zones.add.kindLabel', 'What to add'));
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
    var addNote = env.addKind === 'random'
      ? T('pl.loot-zones.add.note.random',
        'Random spawn works anywhere; a wild one of that kind on the post blocks refills.')
      : (env.addKind === 'creatures'
        ? T('pl.loot-zones.add.note.creatures',
          'Placed directly; gone after a restart. Works only once the game has spawned one itself.')
        : T('pl.loot-zones.add.note.spawn',
          'Sent through the game\'s spawn command, like the game\'s own.'));
    /**
     * A random row is picked from a list rather than from the catalogue, because there is no class
     * to pick: the whole of the choice is which of the game's three random verbs to send.
     */
    var adder = env.addKind === 'random'
      ? [sel(env.randomPick, Object.keys(RANDOM_KINDS).map(function (k) { return [k, randomLabel(k)]; }),
        function (v) { env.randomPick = v; render(); }, T('pl.loot-zones.add.randomLabel', 'Which random spawn')),
      h('button', {
        class: 'secondary', type: 'button',
        onclick: function () { addRandom(env.randomPick); },
      }, [icon('users'), T('pl.loot-zones.add.button', 'Add')])]
      : [canPick()
        ? h('button', {
          class: 'secondary', type: 'button', onclick: function () {
            Promise.resolve(SSA.pickItem({ domain: env.addKind, title: T('pl.loot-zones.add.pickTitle', 'Add a guard') })).then(function (picked) {
              if (picked && picked.id) add(picked.id, picked.name);
            });
          },
        }, [icon('users'), T('pl.loot-zones.add.button', 'Add')])
        : txt('', T('pl.loot-zones.add.placeholder', 'spawn name, e.g. BP_Guard_Lvl_5'), function (v) { v = String(v || '').trim(); if (v) add(v, ''); })];
    rows.push(h('div', { class: 'lz-chips' }, [h('span', { class: 'lz-choose', title: addKindLabel(env.addKind) }, [kindSel])].concat(adder)));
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
    var pc = env.guardPlace && env.guardPlace.cls;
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
      row(T('pl.loot-zones.set.wake', 'Only while a player is within'), field(numIn(sm.wakeDistance == null ? 40000 : sm.wakeDistance, function (v) { sm.wakeDistance = v; markDirty(); }, 50, 2000,
        T('pl.loot-zones.unit.metres', 'm') + ' ' + T('pl.loot-zones.set.wake.cap', 'of the zone'), M)),   // one phrase beside the box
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
        row(T('pl.loot-zones.set.searchBox', 'Search height and reach'), h('div', { class: 'lz-pairs' }, [
          h('small', { 'data-fragment': '' }, T('pl.loot-zones.set.searchBox.height', 'Height')),
          numIn(sm.centreZ, function (v) { sm.centreZ = v; markDirty(); }, null, null, T('pl.loot-zones.unit.metres', 'm'), M),
          h('small', { 'data-fragment': '' }, T('pl.loot-zones.set.searchBox.reach', 'Up and down')),
          numIn(sm.reachZ, function (v) { sm.reachZ = v; markDirty(); }, 0, null, T('pl.loot-zones.unit.metres', 'm'), M),
        ]), T('pl.loot-zones.set.searchBox.hint', 'Where the zone looks for sentries and zombies. Defaults cover the whole map.')),
      ]),
    ]);
  }

  (window.LZParts = window.LZParts || {}).places = {
    give: function (env) {
      env.coordIn = coordIn; env.guardControls = guardControls; env.takePlayerPosition = takePlayerPosition;
    },
    take: function (e) {
      env = e; ADD_KINDS = env.ADD_KINDS; M = env.M; MIN = env.MIN; PERSISTENT_KIND = env.PERSISTENT_KIND;
      RANDOM_KINDS = env.RANDOM_KINDS; addKindLabel = env.addKindLabel; api = env.api;
      behaviourOf = env.behaviourOf; bridgeStateOf = env.bridgeStateOf; canPick = env.canPick; caps = env.caps;
      cardBridge = env.cardBridge; chosenGuards = env.chosenGuards; failed = env.failed; firstOneOf = env.firstOneOf;
      guardClasses = env.guardClasses; guardNum = env.guardNum; guardOverrides = env.guardOverrides;
      guardSummary = env.guardSummary; guardWordOf = env.guardWordOf; h = env.h; hasOwnKey = env.hasOwnKey;
      hhmm = env.hhmm; icon = env.icon; keepCaption = env.keepCaption; labCooldown = env.labCooldown;
      labMaxGuards = env.labMaxGuards; labMaxPosts = env.labMaxPosts; labOwnPosts = env.labOwnPosts;
      labPerGuard = env.labPerGuard; labSentriesOut = env.labSentriesOut; labTechnical = env.labTechnical;
      labZombiesOut = env.labZombiesOut; looksLikeBoss = env.looksLikeBoss; markDirty = env.markDirty;
      more = env.more; nGuards = env.nGuards; nPlaces = env.nPlaces; nPoints = env.nPoints;
      normaliseGuards = env.normaliseGuards; note = env.note; numIn = env.numIn;
      overridableKeys = env.overridableKeys; overriddenNote = env.overriddenNote; placesCaption = env.placesCaption;
      prettyGuard = env.prettyGuard; randomLabel = env.randomLabel; render = env.render;
      routeAlternative = env.routeAlternative; routeMoved = env.routeMoved; routeOf = env.routeOf; row = env.row;
      sel = env.sel; sentriesOfScope = env.sentriesOfScope; state = env.state; switchFor = env.switchFor;
      toggle = env.toggle; txt = env.txt; typed = env.typed; why = env.why; zombiesText = env.zombiesText;
    },
  };
})();
