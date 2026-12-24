/* Loot Zones — admin tab, the Activity screen and the defaults every zone starts from.
 * plugin.js loads this file beside itself and links it once: the names below are its own functions
 * and those of the other files, the same objects; `env.<name>` is a variable plugin.js owns. */
(function () {
  'use strict';
  var env;
  var T = SSA.t;
  var activityControls, api, card, cardActivity, clockOf, guardControls, h, humanMins, icon, journalText,
    labMasterOn, navLink, note, openZone, refusalText, render, rotationNote, sel, whenPhrase, zoneById, zoneRoute;
  var journalFilter = { kind: '', q: '', page: 0 };
  var JOURNAL_PAGE = 25;
  function refreshJournal() {
    if (env.journalAsking) return Promise.resolve(env.journal);
    env.journalAsking = true;
    return Promise.resolve(api('/journal'))
      .then(function (r) {
        env.journalAsking = false;
        env.journal = (r && Array.isArray(r.entries)) ? r : { err: T('pl.loot-zones.act.noJournal', 'The plugin did not answer with its activity. Update the plugin, or check the manager log.') };
        if (env.view === 'activity') render({ ifChanged: true });
        return env.journal;
      })
      .catch(function (err) {
        env.journalAsking = false;
        env.journal = { err: (SSA.apiError ? SSA.apiError(err) : ((err && err.message) || T('pl.loot-zones.noAnswer', 'no answer'))) };
        if (env.view === 'activity') render({ ifChanged: true });
        return env.journal;
      });
  }
  /** A new entry was written: the screen asks again a moment later, once, however many arrive. */
  function bindJournalSocket() {
    if (env.journalSocket || !SSA.socket || typeof SSA.socket.on !== 'function') return;
    env.journalSocket = true;
    SSA.socket.on('loot-zones:journal', function () {
      if (env.view !== 'activity' || !env.root || !document.body.contains(env.root)) return;
      if (env.journalTimer) return;
      env.journalTimer = setTimeout(function () { env.journalTimer = null; refreshJournal(); }, 800);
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
    var list = (env.journal && env.journal.entries) || [];
    var f = journalFilter;
    var q = String(f.q || '').trim().toLowerCase();
    return list.filter(function (e) {
      if (f.kind === 'refusal') { if (!(e.ok === false || e.kind === 'refusal' || e.kind === 'gap' || e.kind === 'refused')) return false; }
      else if (f.kind && JOURNAL_GROUPS[f.kind] && JOURNAL_GROUPS[f.kind].indexOf(e.kind) < 0) return false;
      if (q && String(e.name || '').toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  function journalRow(e, c) {
    var z = e.zone != null ? zoneById(e.zone) : null;
    var bad = e.ok === false || e.kind === 'refusal' || e.kind === 'refused';
    var waitK = e.kind === 'gap';
    var zoneCell = z
      ? navLink(zoneRoute(z.id), { class: 'lz-zname' }, env.zoneName(z) || String(z.id), function () { openZone(z.id); })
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
    if (c.enabled !== true && !env.KIT) {
      kids.push(note('bad', T('pl.loot-zones.now.offTop', 'Loot Zones is switched off: nothing is switched, guarded or announced. Turn on "{control}" at the top.', { control: labMasterOn() })));
    }
    kids.push(rotationNote(c, null, true, c.enabled !== true && !env.KIT));
    var live = st.active || [];
    // A stopped server is the frame's status block; "nothing live" under it would be a second word on it.
    var down = !!env.KIT && st.serverRunning === false;
    if (!live.length) {
      if (!down) kids.push(note('', T('pl.loot-zones.now.none', 'No zone is live right now.')));
    } else {
      live.forEach(function (a) {
        var z = zoneById(a.id);
        var pat = (st.patrols || {})[String(a.id)] || null;
        var v = (st.variants || {})[String(a.id)];
        var bits = [];
        if (a.at) bits.push(T('pl.loot-zones.now.since', 'live since {at}', { at: clockOf(a.at) }));
        if (v && v.label) bits.push(T('pl.loot-zones.now.variant', 'variant {label}', { label: env.variantName(v.label) }));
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
            ? navLink(zoneRoute(z.id), { class: 'lz-zname' }, env.zoneName(z), function () { openZone(z.id); })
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
    var idle = live.length && (c.enabled === false || st.serverRunning === false);
    return card('pulse', idle ? T('pl.loot-zones.card.nowWaiting', 'Switched on, waiting to go live') : T('pl.loot-zones.card.now', 'Live now'), null, kids);
  }

  /** What changes next by itself, in the rotation this server has. Read, never taken. */
  function nextCard(c, st) {
    var kids = [];
    var nameOf = function (id) { var z = zoneById(id); return z ? (env.zoneName(z) || String(id)) : String(id); };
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
    if (!env.journal) {
      kids.push(note('', T('pl.loot-zones.loading', 'Loading…')));
      return card('list', T('pl.loot-zones.card.journal', 'What happened'), null, kids);
    }
    if (env.journal.err) {
      kids.push(note('bad', T('pl.loot-zones.j.failed', 'The activity could not be read: {why}', { why: env.journal.err })));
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
      h('span', { class: 'lz-bulk-n' }, T('pl.loot-zones.j.count', '{n} of {total} entries', { n: shown.length, total: Number(env.journal.total) || 0 })),
      h('button', { class: 'secondary', type: 'button', onclick: function () { refreshJournal(); } }, [icon('refresh'), T('pl.loot-zones.j.refresh', 'Refresh')]),
    ]));
    if (!shown.length) {
      kids.push(note('', (env.journal.entries || []).length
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
    kids.push(h('small', { class: 'lz-dim' }, T('pl.loot-zones.j.keeps', 'The last {n} entries are kept, across manager restarts.', { n: Number(env.journal.max) || 400 })));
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
    var was = env.hintScope;
    env.hintScope = 'defaults';
    try {
      kids.push(h('h4', { class: 'lz-group' }, T('pl.loot-zones.defaults.guards', 'Sentries, zombies and guards')));
      guardControls(c.sentries, 'defaults', null, null).forEach(function (x) { if (x) kids.push(x); });
      kids.push(h('h4', { class: 'lz-group' }, cardActivity()));
      activityControls(c.activity, 'defaults', false).forEach(function (x) { if (x) kids.push(x); });
    } finally { env.hintScope = was; }
    return card('shield', T('pl.loot-zones.card.defaults', 'Defaults for new zones'),
      T('pl.loot-zones.card.defaults.lead', 'A zone with no settings of its own runs on these. A zone keeps its own once you change it.'), kids);
  }

  (window.LZParts = window.LZParts || {}).journal = {
    give: function (env) {
      env.bindJournalSocket = bindJournalSocket; env.defaultsCard = defaultsCard; env.journalCard = journalCard;
      env.nextCard = nextCard; env.nowCard = nowCard; env.refreshJournal = refreshJournal;
    },
    take: function (e) {
      env = e; activityControls = env.activityControls; api = env.api; card = env.card;
      cardActivity = env.cardActivity; clockOf = env.clockOf; guardControls = env.guardControls; h = env.h;
      humanMins = env.humanMins; icon = env.icon; journalText = env.journalText; labMasterOn = env.labMasterOn;
      navLink = env.navLink; note = env.note; openZone = env.openZone; refusalText = env.refusalText;
      render = env.render; rotationNote = env.rotationNote; sel = env.sel; whenPhrase = env.whenPhrase;
      zoneById = env.zoneById; zoneRoute = env.zoneRoute;
    },
  };
})();
