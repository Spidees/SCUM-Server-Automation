/* Loot Zones — admin tab, how busy a zone is and what the guard settings add up to.
 * plugin.js loads this file beside itself and links it once: the names below are its own functions
 * and those of the other files, the same objects; `env.<name>` is a variable plugin.js owns. */
(function () {
  'use strict';
  var env;
  var T = SSA.t;
  var activityPlanBlock, api, bridgeWhere, cardRectangle, chosenGuards, codedText, failed, firstOneOf, h, icon,
    isWarn, labActivityMode, labConfigMode, labMaxGuards, labTechnical, markDirty, metres, more, nElsewhere, nGuards,
    nMinutes, nPlaces, nPlans, nPlansChanged, nSeconds, note, numIn, onEngineRoute, prettyGuard, randomOf, refresh,
    row, sel, state, swName, why;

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

  (window.LZParts = window.LZParts || {}).activity = {
    give: function (env) {
      env.activityControls = activityControls; env.activityHeldBlock = activityHeldBlock;
      env.activitySummary = activitySummary; env.guardSummary = guardSummary; env.keepCaption = keepCaption;
      env.placesCaption = placesCaption; env.zombiesText = zombiesText;
    },
    take: function (e) {
      env = e; activityPlanBlock = env.activityPlanBlock; api = env.api; bridgeWhere = env.bridgeWhere;
      cardRectangle = env.cardRectangle; chosenGuards = env.chosenGuards; codedText = env.codedText;
      failed = env.failed; firstOneOf = env.firstOneOf; h = env.h; icon = env.icon; isWarn = env.isWarn;
      labActivityMode = env.labActivityMode; labConfigMode = env.labConfigMode; labMaxGuards = env.labMaxGuards;
      labTechnical = env.labTechnical; markDirty = env.markDirty; metres = env.metres; more = env.more;
      nElsewhere = env.nElsewhere; nGuards = env.nGuards; nMinutes = env.nMinutes; nPlaces = env.nPlaces;
      nPlans = env.nPlans; nPlansChanged = env.nPlansChanged; nSeconds = env.nSeconds; note = env.note;
      numIn = env.numIn; onEngineRoute = env.onEngineRoute; prettyGuard = env.prettyGuard; randomOf = env.randomOf;
      refresh = env.refresh; row = env.row; sel = env.sel; state = env.state; swName = env.swName; why = env.why;
    },
  };
})();
