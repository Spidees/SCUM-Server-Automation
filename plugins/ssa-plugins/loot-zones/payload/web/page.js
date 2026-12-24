/* Loot Zones — admin tab, the page: the header every screen opens with, its body and the save bar.
 * plugin.js loads this file beside itself and links it once: the names below are its own functions
 * and those of the other files, the same objects; `env.<name>` is a variable plugin.js owns. */
(function () {
  'use strict';
  var env;
  var T = SSA.t;
  var MESSAGES, activityHeldBlock, allChosenGuards, api, bridgeWhere, card, cardActions, cardBridge,
    cardRectangle, cardRotation, codedText, colourIn, defaultsCard, discard, drawEditor, failed, h, icon, itemFor,
    itemMod, itemSw, journalCard, labConfigMode, labDiscard, labMasterOn, labReconcile, labReloadOnSwitch, labSave,
    liveIdsOf, looksLikeBoss, markDirty, messageBlock, metres, modName, navLabels, nextCard, note, noteRoute,
    nowCard, numIn, optRestart, refresh, render, rotationNote, row, save, sel, state, swName, tabNav, toggle,
    turnOnInBridge, txt, wantOverview, whenPhrase, why, zoneById, zonesCard;

  /**
   * ── THE HEADER EVERY SCREEN OPENS WITH ─────────────────────────────────────────────────────────
   *
   * The figures an owner opens this tab to see, the plugin's own switch, and the two things it cannot
   * do without: a running game, and the bridge switches this configuration really uses. Those four
   * switches are named by the bridge's own captions (the words on its card), each with the state the
   * bridge reports; the full list stays on the Bridge card under Zones.
   */
  /** The live zones split by whether the zone list still has them: the zones count and the held line read this. */
  function heldSplit(c, st) {
    var ids = {};
    (c.zones || []).forEach(function (z) { if (z) ids[String(z.id)] = true; });
    var out = { listed: [], gone: [] };
    (st.active || []).forEach(function (a) { if (a) (ids[String(a.id)] ? out.listed : out.gone).push(a); });
    return out;
  }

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
    if (env.KIT) {
      // The frame's status line holds the figures. The plugin's own switch is the frame's master row,
      // and a stopped server is the status block's: neither is said again here, and nothing live is
      // counted while the game is not running.
      // A word after a count takes the count's plural form (`key.one` / `key.few` beside the base).
      var up = st.serverRunning !== false && c.enabled !== false;
      var nz = (c.zones || []).length; var nl = (st.active || []).length;
      var pills = [
        { label: nz === 1 ? T('pl.loot-zones.fig.zones.one', 'zone', { n: nz }) : T('pl.loot-zones.fig.zones', 'zones', { n: nz }), value: String(nz) },
        { label: T('pl.loot-zones.fig.inRotation', 'in rotation'), value: String(enabledZones) },
      ];
      if (up) pills.push({ label: nl === 1 ? T('pl.loot-zones.fig.liveNow.one', 'live now', { n: nl }) : T('pl.loot-zones.fig.liveNow', 'live now', { n: nl }), value: String(nl), tone: nl ? 'ok' : null });
      if (up && postsAll) pills.push({ label: T('pl.loot-zones.fig.postsHeld', 'posts held'), value: held + '/' + postsAll, tone: held < postsAll ? 'warn' : 'ok' });
      if (up && guardsUp) pills.push({ label: guardsUp === 1 ? T('pl.loot-zones.fig.guardsOut.one', 'guard in the zones', { n: guardsUp }) : T('pl.loot-zones.fig.guardsOut', 'guards in the zones', { n: guardsUp }), value: String(guardsUp) });
      env.KIT.status(pills);
      var needK = headerNeeds(c, st);
      return needK ? h('div', { class: 'lz-stat' }, [needK]) : null;
    }
    // On or off is said once, by the master switch above this strip; a chip here repeated it.
    var on = c.enabled === true;
    var kids = [h('div', { class: 'lz-figs' }, [
      h('div', { class: 'lz-fig' }, [h('b', {}, String((c.zones || []).length)), h('span', {}, T('pl.loot-zones.fig.zones', 'zones'))]),
      h('div', { class: 'lz-fig' }, [h('b', {}, String(enabledZones)), h('span', {}, T('pl.loot-zones.fig.inRotation', 'in rotation'))]),
      h('div', { class: 'lz-fig' + ((st.active || []).length && on && st.serverRunning !== false ? ' good' : '') },
        [h('b', {}, String((st.active || []).length)), h('span', {}, T('pl.loot-zones.fig.liveNow', 'live now'))]),
      postsAll ? h('div', { class: 'lz-fig' + (held < postsAll ? ' wait' : ' good') },
        [h('b', {}, held + '/' + postsAll), h('span', {}, T('pl.loot-zones.fig.postsHeld', 'posts held'))]) : null,
      guardsUp ? h('div', { class: 'lz-fig' }, [h('b', {}, String(guardsUp)), h('span', {}, T('pl.loot-zones.fig.guardsOut', 'guards in the zones'))]) : null,
    ].filter(Boolean))];
    // Everything on the four screens is configured with the server stopped, and that is the better
    // moment to do it; only what is drawn, guarded and announced waits for a running game. Said in
    // words, because zeroes and an empty log otherwise read as "it is not working".
    if (st.serverRunning === false && !(zonesListBlocked() && env.editId == null && !/^(activity|messages|settings)$/.test(env.view))) {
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
    // With Loot Zones off nothing here uses the bridge, so its switches are not this page's to show.
    if (c.enabled === false) return null;
    var items = (state.bridge && state.bridge.items) || [];
    var chips = [];
    HEADER_SWITCHES.forEach(function (k) {
      var x = items.filter(function (it) { return it && it.module === k[0] && it.key === k[1]; })[0];
      if (!x) return;
      // From the owner's settings while the bridge does not answer: what it will start with, said as such.
      var setOn = x.state === 'on' && (x.source === 'settings' || st.serverRunning === false);
      var stateWord = setOn ? T('pl.loot-zones.stat.swSetOn', 'set on')
        : x.state === 'on' ? T('pl.loot-zones.stat.swOn', 'on')
        : (x.state === 'off' ? T('pl.loot-zones.stat.swOff', 'off') : T('pl.loot-zones.stat.swUnknown', 'not known'));
      chips.push(h('span', { class: 'lz-swchip ' + (setOn ? '' : x.state === 'on' ? 'good' : (x.state === 'off' ? 'bad' : 'wait')) },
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
  function zonesListBlocked() {
    var s = state.sets || {};
    return s.serverConfigured === false || s.readable === false;
  }
  function stateNoticeShown(st) {
    return st.serverRunning === false || zonesListBlocked();
  }
  function firstRunNote(c, st) {
    var L = navLabels();
    var yields = stateNoticeShown(st || {});   // at most one notice above the content
    if (env.KIT) {
      env.KIT.notice('first', 'info', (c.zones || []).length || yields ? null : [
        T('pl.loot-zones.first.on', ' On ').trim() + ' ', h('b', {}, L.zones),
        T('pl.loot-zones.first.zones', ' you create zones from your loot sets. On '), h('b', {}, L.settings),
        T('pl.loot-zones.first.settings', ' you pick how zones change. '),
        h('b', {}, L.activity),
        T('pl.loot-zones.first.activity', ' then shows every switch, guard and refusal.'),
      ], { title: T('pl.loot-zones.first.title', 'New here? Three screens to start with.') });
      return null;
    }
    if ((c.zones || []).length || yields) return null;
    return h('div', { class: 'lz-note lz-first' }, [
      h('b', {}, T('pl.loot-zones.first.title', 'New here? Three screens to start with.')),
      T('pl.loot-zones.first.on', ' On '), h('b', {}, L.zones),
      T('pl.loot-zones.first.zones', ' you create zones from your loot sets. On '), h('b', {}, L.settings),
      T('pl.loot-zones.first.settings', ' you pick how zones change. '),
      h('b', {}, L.activity),
      T('pl.loot-zones.first.activity', ' then shows every switch, guard and refusal.'),
    ]);
  }

  function draw() {
    if (!env.root) return;
    env.root.innerHTML = '';
    var c = state.cfg;
    if (!c) {
      // Drawing a settings form out of nothing would let an owner "save" that nothing over what they
      // had, so this is reported instead — by name, with the two places the answer really comes from.
      env.root.appendChild(env.broken
        ? h('div', { class: 'lz-note bad' }, T('pl.loot-zones.noSettings',
          'Backend not answering. Check the plugin is on, the licence active, and the manager log.'))
        : h('div', { class: 'lz-note' }, T('pl.loot-zones.loading', 'Loading…')));
      env.root.appendChild(h('div', { class: 'lz-actions' }, [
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

    if (env.KIT) {
      if (env.KIT.tab() !== env.view) env.KIT.tab(env.view);
      if (env.kitCount !== (c.zones || []).length) { env.kitCount = (c.zones || []).length; env.KIT.count('zones', env.kitCount); }
    } else env.root.appendChild(tabNav(c));
    var head = statHeader(c, st);
    if (head) env.root.appendChild(head);
    // A stopped server is said once, by the frame's status block: nothing live is drawn under it.
    var down = !!env.KIT && st.serverRunning === false;
    var first = firstRunNote(c, st);
    if (first) env.root.appendChild(first);
    // A sets folder that is not there yet is where a new owner starts, not a fault: the frame's notice
    // says where the sets go. (A manager that gives the plugin no data folder is older than its minimum.)
    var setsText = (state.sets && state.sets.readable === false && state.sets.missing === true)
      ? T('pl.loot-zones.sets.missing',
        'Put your loot sets in {path}: one folder per zone, each with the Zones.json that #ExportItemSpawnerPresetsInZone writes. The folder does not exist yet.',
        { path: state.sets.root || '' }) : null;
    if (env.KIT) {
      env.KIT.notice('sets', (c.zones || []).length ? 'warn' : 'info', setsText,
        { title: T('pl.loot-zones.sets.missingTitle', 'No loot sets folder yet') });
    }
    var zEdit = env.editId != null ? zoneById(env.editId) : null;
    // An address naming a zone this configuration does not have (removed since, or an unsaved one
    // opened in a new tab) lands on the list, and the address says so.
    if (env.editId != null && !zEdit) { env.editId = null; env.editVariant = null; noteRoute(true); }
    if (env.view === 'activity') {
      // ── what happened, what is live, what comes next ──────────────────────────────────────────
      env.root.appendChild(nowCard(c, st));
      env.root.appendChild(nextCard(c, st));
      env.root.appendChild(journalCard(c));
    } else if (env.view === 'messages') {
      // ── what players are told ────────────────────────────────────────────────────────────────────
      env.root.appendChild(card('chat', T('pl.loot-zones.card.messages', 'What players are told'),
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

    } else if (env.view === 'settings') {
      // ── the zone as players meet it ──────────────────────────────────────────────────────────────
      var own = c.zone.configMode === 'own';
      env.root.appendChild(card('map', cardRectangle(),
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
      env.root.appendChild(card('sliders', cardRotation(),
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
      env.root.appendChild(defaultsCard(c));

      // ── everything else ──────────────────────────────────────────────────────────────────────────
      env.root.appendChild(card('cog', cardActions(),
        T('pl.loot-zones.card.actions.lead', 'Nothing here is a setting — each one does something to the server now.'), [
        h('div', { class: 'lz-actions' }, [
          h('button', {
            class: 'secondary', type: 'button', onclick: function () {
              SSA.confirm(T('pl.loot-zones.act.offConfirm', 'Switch every loot zone off and put the loot back to normal?'), { okLabel: T('pl.loot-zones.act.off', 'Switch everything off') }).then(function (yes) {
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
              SSA.confirm(T('pl.loot-zones.act.reloadConfirm', 'Reload loot now? Every searchable container on the whole map resets.'), { okLabel: T('pl.loot-zones.act.reloadLoot', 'Reload loot now') }).then(function (yes) {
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
      if (setsText && !env.KIT) live.push(note('', setsText));
      if (state.sets && state.sets.readable === false && state.sets.missing === false) {
        live.push(note('bad', T('pl.loot-zones.live.setsUnreadable',
          'Sets folder unreadable: {path} ({why}). No zone can be switched on until it opens.',
        { path: state.sets.root || '', why: state.sets.why || '' })));
      }
      if (st.zonesKnown === false && !down) {
        live.push(note('', st.zonesUnknownWhy
          ? codedText(st.zonesUnknownCode, String(st.zonesUnknownWhy))
          : T('pl.loot-zones.live.noZoneList', 'The game has not sent its zone list yet; nothing to draw.')));
      }
      // The head counts the zone list, so a live zone the list no longer has is said apart from it:
      // "0 zones" above "Switched on: A2 Cheese Factory" read as two pages disagreeing.
      var held = heldSplit(c, st);
      if (held.gone.length) {
        live.push(note('wait', T('pl.loot-zones.live.onGone',
          'Still switched on but no longer in the zone list: {list}. "{button}" under {screen} takes it off.',
          { list: held.gone.map(function (a) { return a.name || a.set || String(a.id); }).join(', '),
            button: T('pl.loot-zones.act.off', 'Switch everything off'), screen: navLabels().settings })));
      }
      if (held.listed.length) {
        var onList = held.listed.map(function (a) {
            // Which of the two routes drew it, because "players can see this now" and "players will see
            // this when the server starts" are different facts and a rectangle looks the same either way.
            if (a.drawn === false) {
              return T('pl.loot-zones.live.on.waiting', '{name} (loot only — the rectangle is waiting)', { name: a.name || a.set });
            }
            if (a.drawnBy === 'save') {
              return T('pl.loot-zones.live.on.save', '{name} (rectangle written into the save — visible when the server starts)', { name: a.name || a.set });
            }
            return a.name || a.set;
        }).join(', ');
        // Green "Switched on" only while something runs the zones; off or stopped, the line says when they go live.
        var heldOff = c.enabled === false, notUp = st.serverRunning === false;
        live.push(note(heldOff || notUp ? '' : 'good', heldOff
          ? T('pl.loot-zones.live.onHeld', 'Loot Zones is off. These zones go live again once it is on: {list}', { list: onList })
          : notUp ? T('pl.loot-zones.live.onAtStart', 'Live once the server starts: {list}', { list: onList })
            : T('pl.loot-zones.live.on', 'Switched on: {list}', { list: onList })));
      } else if (!held.gone.length && st.zonesKnown && !down && c.enabled !== false) {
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
      if (st.nextSwitchInMs > 0 && !down) {
        live.push(note('', T('pl.loot-zones.live.held', 'Next switch waits {n} more min: each switch resets containers across the whole map.',
        { n: Math.ceil(st.nextSwitchInMs / 60000) })));
      }
      if (live.length || !env.KIT) env.root.appendChild(h('div', { class: 'lz-live' }, live));

      // ── what this configuration needs in the bridge ──────────────────────────────────────────────
      var br = state.bridge;
      // With the panel's frame a page that needs nothing from the bridge says nothing about it.
      if (br && !(env.KIT && !br.items.length && !(allChosenGuards(c).some(looksLikeBoss)))) {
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
          kidsB = null; // nothing needs the bridge: no card at all
        } else if (!off.length && !gone.length && !unsure.length && !bossGap) {
          // Only a bridge that answered can confirm it: read from the settings it is a plan, said plainly.
          var fromSettings = down || br.source === 'settings' || (br.reach && br.reach !== 'ready')
            || br.items.some(function (x) { return x.source === 'settings'; });
          kidsB.push(fromSettings
            ? note('', T('pl.loot-zones.bridge.setOnChecked', 'Everything this page uses is set on. It is checked when the server runs.'))
            : note('good', T('pl.loot-zones.bridge.allOn', 'Everything this page uses is switched on in the bridge.')));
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
          if (br.online === false && !env.KIT) {
            kidsB.push(note('', T('pl.loot-zones.bridge.startsWith', 'The server is not running, so this is what the bridge will start with.')));
          }
        }
        if (bossGap) {
          kidsB.push(h('div', { class: 'lz-need' }, [icon('alert'),
            h('span', {}, [h('b', {}, T('pl.loot-zones.bridge.sendingGuards', 'Sending guards: ')),
              T('pl.loot-zones.bridge.bossGap',
                'One guard is a boss, so turn on Precise spawning → Bosses (Brenner, Razor, Dropship, Sentry).')])]));
        }
        if (kidsB) env.root.appendChild(card('check-shield', cardBridge(), null, kidsB));
      }

      // The figures are in the header above every screen (`statHeader`), so they are not repeated here.
      env.root.appendChild(rotationNote(c, null, false, true));

      env.root.appendChild(zonesCard(c, st, sets));
    }

    if (!env.KIT) {
      env.saveBar = saveBarNode();
      env.root.appendChild(env.saveBar);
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
      h('button', { class: env.unsaved ? '' : 'secondary', type: 'button', onclick: save }, labSave()),
      env.unsaved ? h('button', {
        class: 'secondary', type: 'button', onclick: discard,
        title: T('pl.loot-zones.discard.title', 'Put every zone, message and guard back to the settings the server is holding'),
      }, [icon('refresh'), labDiscard()]) : null,
      h('span', {
        class: 'lz-dirty' + (env.unsaved ? ' unsaved' : ''),
        title: env.unsaved
          ? T('pl.loot-zones.dirty.title',
            'Not sent to the server yet. Live figures are paused until you save.')
          : T('pl.loot-zones.clean.title', 'Everything on this page is what the server is holding'),
      }, [icon(env.unsaved ? 'alert' : 'check'),
        env.unsaved ? T('pl.loot-zones.dirty', 'Unsaved — nothing here is on the server yet')
          : T('pl.loot-zones.clean', 'Everything is saved')]),
    ]);
  }

  (window.LZParts = window.LZParts || {}).page = {
    give: function (env) {
      env.draw = draw; env.saveBarNode = saveBarNode;
    },
    take: function (e) {
      env = e; MESSAGES = env.MESSAGES; activityHeldBlock = env.activityHeldBlock;
      allChosenGuards = env.allChosenGuards; api = env.api; bridgeWhere = env.bridgeWhere; card = env.card;
      cardActions = env.cardActions; cardBridge = env.cardBridge; cardRectangle = env.cardRectangle;
      cardRotation = env.cardRotation; codedText = env.codedText; colourIn = env.colourIn;
      defaultsCard = env.defaultsCard; discard = env.discard; drawEditor = env.drawEditor; failed = env.failed;
      h = env.h; icon = env.icon; itemFor = env.itemFor; itemMod = env.itemMod; itemSw = env.itemSw;
      journalCard = env.journalCard; labConfigMode = env.labConfigMode; labDiscard = env.labDiscard;
      labMasterOn = env.labMasterOn; labReconcile = env.labReconcile; labReloadOnSwitch = env.labReloadOnSwitch;
      labSave = env.labSave; liveIdsOf = env.liveIdsOf; looksLikeBoss = env.looksLikeBoss; markDirty = env.markDirty;
      messageBlock = env.messageBlock; metres = env.metres; modName = env.modName; navLabels = env.navLabels;
      nextCard = env.nextCard; note = env.note; noteRoute = env.noteRoute; nowCard = env.nowCard; numIn = env.numIn;
      optRestart = env.optRestart; refresh = env.refresh; render = env.render; rotationNote = env.rotationNote;
      row = env.row; save = env.save; sel = env.sel; state = env.state; swName = env.swName; tabNav = env.tabNav;
      toggle = env.toggle; turnOnInBridge = env.turnOnInBridge; txt = env.txt; wantOverview = env.wantOverview;
      whenPhrase = env.whenPhrase; why = env.why; zoneById = env.zoneById; zonesCard = env.zonesCard;
    },
  };
})();
