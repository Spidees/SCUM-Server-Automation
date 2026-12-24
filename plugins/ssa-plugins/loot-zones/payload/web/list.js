/* Loot Zones — admin tab, the zone list, its filters, the variant mix and the zone wizard.
 * plugin.js loads this file beside itself and links it once: the names below are its own functions
 * and those of the other files, the same objects; `env.<name>` is a variable plugin.js owns. */
(function () {
  'use strict';
  var env;
  var T = SSA.t;
  var api, buildBody, bulkBar, card, failed, h, icon, kitDirty, labSave, listFilter, liveIdsOf, metres,
    navLink, note, numIn, openZone, refresh, refreshPresets, render, rerollBody, rotationNote, row, ruleText,
    savedHasVariants, sel, state, toggle, warnText, zoneById, zoneRoute;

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
    var q = env.zoneTable && env.zoneTable.search ? String(env.zoneTable.search.value || '').trim().toLowerCase() : '';
    if (!q) return list;
    return list.filter(function (z) { return zoneHay(z).toLowerCase().indexOf(q) >= 0; });
  }
  function zoneHay(z) {
    var o = ovOf(z);
    return [z.name, env.zoneName(z), z.set, o && o.sector].filter(Boolean).join(' ');
  }
  function sessionOf(z) {
    var st = state.status || {};
    return st.variants ? st.variants[String(z.id)] : null;
  }

  function zoneTableNode() {
    if (typeof SSA.table !== 'function') return note('bad', T('pl.loot-zones.list.noTable', 'This manager is too old to draw the zone list. Update the manager.'));
    if (!env.zoneTable) {
      env.zoneTable = SSA.table({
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
              var attrs = { class: 'lz-pick', type: 'checkbox', 'data-on': env.zonePick[z.id] ? '1' : '0',
                'aria-label': T('pl.loot-zones.bulk.pickOne', 'Tick this zone for the actions above') };
              if (env.zonePick[z.id]) attrs.checked = '';
              var box = h('input', attrs);
              box.checked = !!env.zonePick[z.id];
              var zid = z.id;
              box.addEventListener('change', function () {
                if (box.checked) env.zonePick[zid] = true; else delete env.zonePick[zid];
                listChanged(false);
              });
              return box;
            },
          },
          {
            key: 'name', label: T('pl.loot-zones.col.zone', 'Zone'), sort: true,
            sortVal: function (z) { return String(env.zoneName(z)).toLowerCase(); },
            render: function (z) {
              return h('div', { class: 'lz-zcell' }, [
                // The zone by its name; its loot set's folder name only in the tooltip (the search still finds it).
                navLink(zoneRoute(z.id), { class: 'lz-zname', title: z.set ? T('pl.loot-zones.list.setTip', 'Loot set: {set}', { set: z.set }) : '' },
                  String(z.name || '').trim() ? env.zoneName(z) : T('pl.loot-zones.list.unnamed', '(no name)'), function () { openZone(z.id); }),
                !z.set ? h('small', {}, T('pl.loot-zones.list.noSet', 'no loot set')) : null,
              ]);
            },
          },
          {
            key: 'where', label: T('pl.loot-zones.col.where', 'Where'), sort: true,
            sortVal: function (z) { var o = ovOf(z); return ((o && o.sector) || '~') + String(env.zoneName(z)).toLowerCase(); },
            render: function (z) {
              var o = ovOf(z);
              return h('div', { class: 'lz-zcell' }, [
                h('span', { class: 'lz-sector' }, (o && o.sector) || '–'),
                h('small', {}, o ? areaText(o.area) : ''),
                // With no area there is no place to know the sentries of: "no area yet" says it once.
                o && o.area ? h('small', {}, placeText(o.place)) : null,
              ]);
            },
          },
          {
            // Sorted by a count, but it shows words: not a number column (which would not wrap).
            key: 'session', label: T('pl.loot-zones.col.session', 'This session'), sort: true, numeric: false,
            sortVal: function (z) { return Array.isArray(z.variants) ? z.variants.length : 0; },
            render: function (z) {
              var n = Array.isArray(z.variants) ? z.variants.length : 0;
              if (!n) return h('small', { class: 'lz-dim' }, T('pl.loot-zones.list.noVariants', 'no variants'));
              var run = sessionOf(z);
              return h('div', { class: 'lz-zcell' }, [
                h('span', {}, run ? env.variantName(run.label) : T('pl.loot-zones.list.notPicked', 'not picked yet')),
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
                live ? env.liveBadge(null) : null,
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
      if (env.zoneTable.search) env.zoneTable.search.addEventListener('input', searchTyped);
    }
    env.zoneTable.refresh();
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
    if (slot && env.zoneTable) slot.parentNode.replaceChild(env.zoneTable.el, slot);
  }
  /**
   * A change made in the LIST — a tick, a switch, a filter, a bulk action — redrawn as a patch: the
   * figures, the counts and the bar change and nothing else is touched. `dataChanged` is a change to
   * the zones themselves, which marks the page unsaved and asks the backend for the warnings again.
   */
  function listChanged(dataChanged) {
    if (dataChanged) { env.unsaved = true; kitDirty(); }
    render({ ifChanged: true });
    if (dataChanged) wantOverview();
  }
  function searchTyped() {
    if (env.searchTimer) clearTimeout(env.searchTimer);
    env.searchTimer = setTimeout(function () { env.searchTimer = null; render({ ifChanged: true }); }, 120);
  }

  function filterBar(c) {
    var sectors = {};
    (c.zones || []).forEach(function (z) { var o = ovOf(z); if (o && o.sector) sectors[o.sector] = true; });
    var sectorList = Object.keys(sectors).sort();
    var shown = searchedOf(filteredZones());
    var all = (c.zones || []).length;
    var allTicked = shown.length && shown.every(function (z) { return !!env.zonePick[z.id]; });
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
          var allNow = now.length && now.every(function (z) { return !!env.zonePick[z.id]; });
          now.forEach(function (z) { if (allNow) delete env.zonePick[z.id]; else env.zonePick[z.id] = true; });
          listChanged(false);
        },
      }, [icon(allTicked ? 'close' : 'check'), allTicked
        ? T('pl.loot-zones.bulk.untickShown', 'Untick {n}', { n: shown.length })
        : T('pl.loot-zones.bulk.tickAll', 'Tick {n}', { n: shown.length })]) : null,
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
          env.unsaved = true; kitDirty();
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
      kids.push(h('div', { class: 'lz-listnote' }, env.overview && env.overview.why
        ? note('wait', T('pl.loot-zones.list.overviewFailed', 'The warnings could not be worked out: {why}', { why: env.overview.why })) : null));
    }
    return card('list', T('pl.loot-zones.card.zones', 'Zones'),
      T('pl.loot-zones.list.lead', 'One row per zone. Open a zone to change its area, its guards and its variants.'), kids);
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
      + (env.unsaved ? '\n\n' + T('pl.loot-zones.reroll.unsaved', 'This uses the saved variants; this page\'s changes are not in it yet.') : '');
    Promise.resolve(SSA.confirm(msg, { okLabel: everyZone ? T('pl.loot-zones.reroll.all', 'New variants for every zone now') : T('pl.loot-zones.bulk.reroll', 'New variant now ({n})', { n: list.length }) })).then(function (yes) {
      if (!yes) return;
      api('/reroll', { method: 'POST', body: rerollBody(list, everyZone) })
        .then(function (r) {
          if (!r || r.ok === false) { SSA.toast((r && r.why) || T('pl.loot-zones.refused', 'Refused')); return; }
          var done = r.rerolled || [];
          var removed = done.reduce(function (n, x) { return n + (Number(x.removed) || 0); }, 0);
          SSA.toast(done.length === 1
            ? T('pl.loot-zones.reroll.doneOne', '"{name}" now runs "{label}". {n} guards taken away.', { name: env.shownName(done[0].name), label: env.variantName((done[0].to || {}).label), n: removed })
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
    var list = (env.presets && env.presets.presets) || [];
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
                env.unsaved = true; kitDirty();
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
      var opt = { margin: env.areaMargin, shape: 'auto', variants: true };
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
                env.areaMargin = opt.margin;
                env.unsaved = true; kitDirty();
                env.view = 'zones'; env.editId = null;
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

  // ── what the backend says about every zone the page holds ──────────────────────────────────
  /**
   * `POST /overview` with the PAGE's zones, saved or not, so a warning appears the moment an edit
   * causes it — and asked again only when the zones really changed. The rules, the sector, the
   * place class and the nearest other zone are the backend's; this file never works one out.
   */
  var overviewKey = null;
  var overviewAsking = null;
  var overviewTimer = null;
  // The saved zones are read with GET (no admin-activity row); an unsaved draft is sent in the body.
  function askOverview(c) {
    if (!env.unsaved) return api('/overview');
    return api('/overview', { method: 'POST', body: { zones: c.zones || [], sentries: c.sentries || {} } });
  }
  function wantOverview() {
    var c = state.cfg;
    if (!c || env.drawingProbe) return;
    var key = JSON.stringify([c.zones || [], c.sentries || {}]);
    if (key === overviewKey || key === overviewAsking) return;
    if (overviewTimer) clearTimeout(overviewTimer);
    overviewTimer = setTimeout(function () {
      overviewTimer = null;
      var now = state.cfg;
      if (!now) return;
      var k2 = JSON.stringify([now.zones || [], now.sentries || {}]);
      overviewAsking = k2;
      askOverview(now).then(function (r) {
        if (overviewAsking !== k2) return;
        overviewAsking = null;
        overviewKey = k2;
        env.overview = (r && r.zones) ? r : { zones: {}, why: (r && r.why) || '' };
        render({ ifChanged: true });
      }).catch(function () { overviewAsking = null; });
    }, 300);
  }
  /** The overview for the zones as they are now, asked at once rather than after a pause. */
  function overviewNow() {
    var c = state.cfg;
    if (!c) return Promise.resolve(null);
    var key = JSON.stringify([c.zones || [], c.sentries || {}]);
    if (key === overviewKey) return Promise.resolve(env.overview);
    if (overviewTimer) { clearTimeout(overviewTimer); overviewTimer = null; }
    overviewAsking = key;
    return Promise.resolve(askOverview(c))
      .then(function (r) {
        if (overviewAsking !== key) return env.overview;
        overviewAsking = null;
        overviewKey = key;
        env.overview = (r && r.zones) ? r : { zones: {}, why: (r && r.why) || '' };
        return env.overview;
      }).catch(function () { overviewAsking = null; return env.overview; });
  }
  function ovOf(z) { return (env.overview && env.overview.zones && z && env.overview.zones[String(z.id)]) || null; }
  function warnCount(z) {
    var o = ovOf(z);
    return o ? (o.rules || []).length + (o.warnings || []).length : 0;
  }

  (window.LZParts = window.LZParts || {}).list = {
    give: function (env) {
      env.areaText = areaText; env.ovOf = ovOf; env.overviewNow = overviewNow; env.placeText = placeText;
      env.presetHint = presetHint; env.presetName = presetName; env.wantOverview = wantOverview; env.warnCount = warnCount;
      env.listChanged = listChanged; env.openMixDialog = openMixDialog; env.placeTable = placeTable;
      env.rerollConfirm = rerollConfirm; env.sessionOf = sessionOf; env.zonesCard = zonesCard;
    },
    take: function (e) {
      env = e; api = env.api; buildBody = env.buildBody; bulkBar = env.bulkBar;
      card = env.card; failed = env.failed; h = env.h; icon = env.icon; kitDirty = env.kitDirty;
      labSave = env.labSave; listFilter = env.listFilter; liveIdsOf = env.liveIdsOf; metres = env.metres;
      navLink = env.navLink; note = env.note; numIn = env.numIn; openZone = env.openZone; refresh = env.refresh;
      refreshPresets = env.refreshPresets; render = env.render; rerollBody = env.rerollBody;
      rotationNote = env.rotationNote; row = env.row; ruleText = env.ruleText;
      savedHasVariants = env.savedHasVariants; sel = env.sel; state = env.state; toggle = env.toggle;
      warnText = env.warnText; zoneById = env.zoneById;
      zoneRoute = env.zoneRoute;
    },
  };
})();
