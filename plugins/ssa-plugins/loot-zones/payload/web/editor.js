/* Loot Zones — admin tab, the zone editor and its variants.
 * plugin.js loads this file beside itself and links it once: the names below are its own functions
 * and those of the other files, the same objects; `env.<name>` is a variable plugin.js owns. */
(function () {
  'use strict';
  var env;
  var T = SSA.t;
  var activityControls, activityInert, api, areaText, cardActions, cardActivity, chosenGuards, clone, closeZone,
    duplicateZone, failed, guardControls, h, hhmm, icon, isPlainObj, labCooldown, labDiscard, labMaxGuards,
    labMaxPosts, labOwnPosts, labReconcile, labSave, labSentriesOut, labZombiesOut, liveIdsOf, markDirty, mergeKeys,
    metres, more, nMinutes, navLink, note, noteRoute, numIn, openMixDialog, openZone, optRestart, ovOf, placeText,
    presetName, prettyGuard, refreshPresets, render, rerollConfirm, row, savedHasVariants, sel, sessionOf, toggle,
    txt, zoneById, zoneParts, zoneRectSource, zoneRoute, codedText;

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
      ? T('pl.loot-zones.rule.whereVariant', '"{name}", variant "{label}"', { name: env.shownName(b.name), label: env.variantName(b.label) })
      : T('pl.loot-zones.rule.where', '"{name}"', { name: env.shownName(b.name) });
    return where + ': ' + RULE_T[b.key](Object.assign({ sentriesOut: labSentriesOut(), zombiesOut: labZombiesOut() }, b.vars || {}));
  }
  function warnText(w) {
    if (!w) return '';
    var v = w.vars || {};
    if (TROUBLE_T[w.key]) {
      var why = TROUBLE_T[w.key]({ ownPosts: labOwnPosts() });
      return /^variant_/.test(w.code)
        ? T('pl.loot-zones.warn.variantTrouble', 'Variant "{label}": {why}.', { label: env.variantName(v.label), why: why })
        : T('pl.loot-zones.warn.guardsTrouble', 'Guards: {why}.', { why: why });
    }
    if (w.code === 'overlaps' && v.n) {
      return v.n === 1 ? T('pl.loot-zones.warn.overlaps.one', 'The area overlaps another zone.')
        : T('pl.loot-zones.warn.overlaps', 'The area overlaps other zones ({n}).', { n: v.n });
    }
    // A set that cannot be used, or an area that cannot be worked out: the reason itself, in words.
    if (w.code === 'set_unusable' || w.code === 'no_area') return codedText(w.reason, w.text);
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
    if (n) chip('good', run ? T('pl.loot-zones.fact.session', 'This session: {label}', { label: env.variantName(run.label) })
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
      return navLink(zoneRoute(n.id, env.editTab), { class: 'lz-btnlink', title: label, 'aria-label': label }, glyph,
        function () { openZone(n.id, env.editTab); });
    };
    env.root.appendChild(h('div', { class: 'lz-ednav' }, [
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
    // The panel's own tab bar where the manager has one (the same underline as the plugin's page tabs), each
    // section a link; then the segmented control of a 7.0.6 manager. A section with refusals carries their count.
    var pick = function (v) { env.editTab = v; env.editVariant = null; render(); noteRoute(true); };
    var seg = (SSA.ui && typeof SSA.ui.tabs === 'function') ? SSA.ui.tabs({
      label: T('pl.loot-zones.ed.sections', 'Sections of this zone'),
      active: env.editTab,
      href: function (k) { return env.routeHref(zoneRoute(z.id, k)); },
      tabs: pills.map(function (p) { var bad = ruleCount(p[0]); return { id: p[0], label: bad ? p[1] + ' ⚠ ' + bad : p[1] }; }),
      onChange: pick,
    }) : (SSA.ui && typeof SSA.ui.segmented === 'function') ? SSA.ui.segmented({
      label: T('pl.loot-zones.ed.sections', 'Sections of this zone'),
      value: env.editTab,
      options: pills.map(function (p) { var bad = ruleCount(p[0]); return { value: p[0], label: bad ? p[1] + ' ⚠ ' + bad : p[1] }; }),
      onChange: pick,
    }) : null;
    if (seg) seg.el.classList.add(typeof SSA.ui.tabs === 'function' ? 'lz-edtabs' : 'lz-seg');
    var pillRow = seg ? seg.el : h('div', { class: 'lz-pills', role: 'tablist' }, pills.map(function (p) {
      var on = env.editTab === p[0];
      var bad = ruleCount(p[0]);
      // A section of the same zone REPLACES the address rather than adding to it: Back from a zone
      // goes to the list, not through every section the reader looked at on the way.
      return navLink(zoneRoute(z.id, p[0]), {
        class: 'lz-pill' + (on ? ' on' : '') + (bad ? ' bad' : ''), role: 'tab', 'aria-selected': on ? 'true' : 'false',
      }, [p[1], bad ? h('span', { class: 'lz-pillbad' }, String(bad)) : null], function () {
        env.editTab = p[0]; env.editVariant = null; render(); noteRoute(true);
      });
    }));
    var title = String(z.name || '').trim() ? env.zoneName(z) : T('pl.loot-zones.list.unnamed', '(no name)');
    var body;
    if (env.editTab === 'area') body = [parts.where];
    else if (env.editTab === 'guards') body = [parts.guards];
    else if (env.editTab === 'busy') body = [parts.busy];
    else if (env.editTab === 'variants') body = variantsSection(z, c, st, sets);
    else body = [parts.general];
    var headWarn = env.editTab === 'general' ? zoneWarnNotes(z, undefined, ['no_set', 'no_name', 'twin_name']) : [];
    env.root.appendChild(h('section', { class: 'card lz-card lz-editor' }, [
      h('div', { class: 'lz-edhead' }, [
        h('h3', {}, [icon('box'), title]),
        h('div', { class: 'lz-oncell' }, [
          toggle(z.enabled !== false, function (v) { z.enabled = v; markDirty(); }, T('pl.loot-zones.col.on', 'In rotation')),
          parts.live ? env.liveBadge(parts.live) : null,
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
        // Each set by its place; the folder's own name is said once, in the line under the picker.
        var named = env.setPlaceName(s.name);
        return [s.name, s.ok ? named : T('pl.loot-zones.zone.setUnusable', '{name}  (unusable)', { name: named })];
      })), function (v) { z.set = v; markDirty(); }),
      z.set ? T('pl.loot-zones.ed.set.hintFolder', 'The folder "{set}" in the sets folder: the loot files this zone brings, and its Zones.json.', { set: z.set })
        : T('pl.loot-zones.ed.set.hint', 'A folder in the sets folder: the loot files this zone brings, and its Zones.json.')),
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
              name: env.zoneName(z) || T('pl.loot-zones.zone.thisZone', 'this zone'),
              live: live ? T('pl.loot-zones.zone.removeLive',
                '\n\n⚠ This zone is live. Switch it off first, or press "{button}" under {card} afterwards.',
                { button: labReconcile(), card: cardActions() }) : '',
              save: labSave(), discard: labDiscard(),
            }), { okLabel: T('pl.loot-zones.zone.removeTitle', 'Remove this zone') }).then(function (yes) {
              if (!yes) return;
              var k = c.zones.indexOf(z);
              if (k >= 0) c.zones.splice(k, 1);
              env.editId = null;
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
    // No set chosen: nothing here may talk about a set's box. The centre's own hint above says what is missing.
    var hasSet = !!String(z.set || '').trim();
    var noCentre = !!(o && !o.area && o.placeWhyCode && o.placeWhyCode.code === 'area_no_centre');
    if (hasSet) out = out.concat(fromSetRows(z, set));
    if (!hasSet && noCentre) return out;
    return out.concat(whereRows(o));
  }
  function fromSetRows(z, set) {
    var out = [];
    out.push(h('h4', { class: 'lz-group' }, T('pl.loot-zones.area.fromSetTitle', 'From the loot set\'s own box')));
    out.push(row(T('pl.loot-zones.area.fromSet', 'Take the box from Zones.json, grown by'), h('div', { class: 'lz-routes' }, [
      numIn(env.areaMargin, function (v) { env.areaMargin = Math.max(0, v); }, 0, 500, T('pl.loot-zones.unit.metres', 'm')),
      sel(env.areaShape, [['rect', T('pl.loot-zones.area.shape.rect', 'Rectangle')], ['circle', T('pl.loot-zones.area.shape.circle', 'Circle')],
        ['auto', T('pl.loot-zones.wiz.shapeAuto', 'Circle for a near-square place, rectangle otherwise')]],
      function (v) { env.areaShape = v; }, T('pl.loot-zones.area.shape', 'Shape')),
      h('button', {
        class: 'secondary', type: 'button', disabled: (set && set.ok) ? null : '',
        onclick: function () {
          api('/area-from-set' + '?b=' + encodeURIComponent(JSON.stringify({ set: z.set, marginM: env.areaMargin, shape: env.areaShape }))).then(function (r) {
            if (!r || !r.ok) { SSA.toast((r && r.why) || T('pl.loot-zones.refused', 'Refused')); return; }
            var now = zoneById(z.id);
            if (!now) return;
            now.area = r.area;
            markDirty();
            SSA.toast(T('pl.loot-zones.area.fromSetDone', 'Area taken from the loot set, {m} m wider on every side.', { m: env.areaMargin }));
          }).catch(failed(T('pl.loot-zones.fail.area', 'No area taken')));
        },
      }, [icon('download'), T('pl.loot-zones.area.fromSetButton', 'Take it')]),
    ]), T('pl.loot-zones.area.fromSet.hint', 'Replaces the numbers above with the set\'s own box plus this margin. The loot still covers only the set\'s box.')));
    return out;
  }
  function whereRows(o) {
    var out = [];
    out.push(h('h4', { class: 'lz-group' }, T('pl.loot-zones.area.whereTitle', 'Where that is')));
    var lines = [];
    if (!o) lines.push(T('pl.loot-zones.area.working', 'Working out where this is…'));
    else if (!o.area) lines.push(o.placeWhy ? codedText(o.placeWhyCode, o.placeWhy) : T('pl.loot-zones.area.short.none', 'no area yet'));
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
    if (!env.vdraft || env.vdraft.snapS == null) return;
    var z = zoneById(env.vdraft.zid);
    var v = z && Array.isArray(z.variants) ? z.variants[env.vdraft.i] : null;
    if (!v) { env.vdraft = null; return; }
    ['sentries', 'activity'].forEach(function (key) {
      var snap = key === 'sentries' ? env.vdraft.snapS : env.vdraft.snapA;
      var now = env.vdraft[key];
      var paths = [];
      diffPaths(JSON.parse(snap), now, [], paths);
      if (!paths.length) return;
      if (!isPlainObj(v[key])) v[key] = {};
      paths.forEach(function (p) { setPath(v[key], p, getPath(now, p)); });
    });
    env.vdraft.snapS = JSON.stringify(env.vdraft.sentries);
    env.vdraft.snapA = JSON.stringify(env.vdraft.activity);
  }
  /** Called once the page is drawn: from here on, a difference is something the owner did. */
  function snapDraft() {
    if (!env.vdraft) return;
    env.vdraft.snapS = JSON.stringify(env.vdraft.sentries);
    env.vdraft.snapA = JSON.stringify(env.vdraft.activity);
  }
  /** The sentries block a guard control's scope stands for: a zone's, or the open variant's draft. */
  function sentriesOfScope(scope) {
    var m = /^(.*)::v(\d+)$/.exec(String(scope));
    if (m) return (env.vdraft && String(env.vdraft.zid) === m[1] && env.vdraft.i === Number(m[2])) ? env.vdraft.sentries : null;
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
            title: env.variantName(x.v.label) + ' · ' + shareText(weightOf(x.v), total),
          }, h('span', {}, shareText(weightOf(x.v), total)));
        })));
    }
    // This session.
    var sess = [];
    if (run) {
      sess.push(h('span', {}, T('pl.loot-zones.var.running', 'This session runs "{label}", variant {i} of {n}.', { label: env.variantName(run.label), i: Number(run.index) + 1, n: list.length })));
    } else if (list.length) {
      sess.push(h('span', {}, env.unsaved || !savedHasVariants(z)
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
      // A preset's own label reads in the page's language; the stored label changes only when the owner types.
      var label = txt(env.variantName(v.label), T('pl.loot-zones.var.labelPh', 'a name only you see'), function (val) { v.label = val; markDirty(); }, 'lz-in lz-vlabel');
      label.setAttribute('aria-label', T('pl.loot-zones.var.label', 'Variant name'));
      var weight = numIn(v.weight == null ? 1 : v.weight, function (val) { v.weight = Math.max(1, Math.min(100, Math.round(val))); markDirty(); }, 1, 100, '');
      weight.querySelector('input').setAttribute('aria-label', T('pl.loot-zones.var.weight', 'Share'));
      var open = env.editVariant === i;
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
            onclick: function () { env.editVariant = open ? null : i; render(); } },
          open ? T('pl.loot-zones.var.close', 'Close') : T('pl.loot-zones.var.edit', 'Edit')),
          h('button', { class: 'secondary', type: 'button', disabled: i === 0 ? '' : null, 'aria-label': T('pl.loot-zones.var.up', 'Move up'), title: T('pl.loot-zones.var.up', 'Move up'),
            onclick: function () { if (!i) return; list.splice(i - 1, 0, list.splice(i, 1)[0]); env.editVariant = null; markDirty(); } }, '↑'),
          h('button', { class: 'secondary', type: 'button', disabled: i >= list.length - 1 ? '' : null, 'aria-label': T('pl.loot-zones.var.down', 'Move down'), title: T('pl.loot-zones.var.down', 'Move down'),
            onclick: function () { if (i >= list.length - 1) return; list.splice(i + 1, 0, list.splice(i, 1)[0]); env.editVariant = null; markDirty(); } }, '↓'),
          h('button', { class: 'secondary', type: 'button', onclick: function () {
            var copy = clone(v);
            copy.label = String(v.label || '') + T('pl.loot-zones.var.copySuffix', ' (copy)');
            list.splice(i + 1, 0, copy);
            env.editVariant = i + 1;
            markDirty();
          } }, T('pl.loot-zones.var.copy', 'Copy')),
          h('button', { class: 'lz-del', type: 'button', title: T('pl.loot-zones.var.remove', 'Remove this variant'), 'aria-label': T('pl.loot-zones.var.remove', 'Remove this variant'),
            onclick: function () {
              SSA.confirm(T('pl.loot-zones.var.removeConfirm', 'Remove the variant "{label}"?\n\nNothing changes until {save}.', { label: env.variantName(v.label), save: labSave() }), { okLabel: T('pl.loot-zones.var.remove', 'Remove this variant') }).then(function (yes) {
                if (!yes) return;
                list.splice(i, 1);
                if (!list.length) delete z.variants;
                env.editVariant = null;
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
    var list = (env.presets && env.presets.presets) || [];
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
        env.editVariant = replace ? null : now.variants.length - 1;
        markDirty();
      }).catch(failed(T('pl.loot-zones.fail.mix', 'No variants added')));
    };
    if (!env.presets) refreshPresets().then(function (p) { if (p) render(); });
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
        env.editVariant = now.variants.length - 1;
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
    env.vdraft = draft;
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
          env.vdraft = null;   // the draft is drawn again from the variant, without this field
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
    var outerScope = env.hintScope;
    env.hintScope = 'z:' + scope;
    env.guardPlace = o ? o.place : null;
    var controls;
    try {
      controls = guardControls(draft.sentries, scope, null, src);
    } finally { env.guardPlace = null; }
    var busy = activityControls(draft.activity, scope, activityInert(z));
    env.hintScope = outerScope;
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

  (window.LZParts = window.LZParts || {}).editor = {
    give: function (env) {
      env.areaExtras = areaExtras; env.drawEditor = drawEditor; env.generalSection = generalSection;
      env.ruleText = ruleText; env.sentriesOfScope = sentriesOfScope; env.snapDraft = snapDraft;
      env.syncDraft = syncDraft; env.variantBaseNote = variantBaseNote; env.warnText = warnText;
      env.zoneWarnNotes = zoneWarnNotes;
    },
    take: function (e) {
      env = e; activityControls = env.activityControls; activityInert = env.activityInert; api = env.api;
      areaText = env.areaText; cardActions = env.cardActions; cardActivity = env.cardActivity;
      chosenGuards = env.chosenGuards; clone = env.clone; closeZone = env.closeZone;
      duplicateZone = env.duplicateZone; failed = env.failed; guardControls = env.guardControls; h = env.h;
      hhmm = env.hhmm; icon = env.icon; isPlainObj = env.isPlainObj; labCooldown = env.labCooldown;
      labDiscard = env.labDiscard; labMaxGuards = env.labMaxGuards; labMaxPosts = env.labMaxPosts;
      labOwnPosts = env.labOwnPosts; labReconcile = env.labReconcile; labSave = env.labSave;
      labSentriesOut = env.labSentriesOut; labZombiesOut = env.labZombiesOut; liveIdsOf = env.liveIdsOf;
      markDirty = env.markDirty; mergeKeys = env.mergeKeys; metres = env.metres; more = env.more;
      nMinutes = env.nMinutes; navLink = env.navLink; note = env.note; noteRoute = env.noteRoute; numIn = env.numIn;
      openMixDialog = env.openMixDialog; openZone = env.openZone; optRestart = env.optRestart; ovOf = env.ovOf;
      placeText = env.placeText; presetName = env.presetName; prettyGuard = env.prettyGuard;
      refreshPresets = env.refreshPresets; render = env.render; rerollConfirm = env.rerollConfirm; row = env.row;
      savedHasVariants = env.savedHasVariants; sel = env.sel; sessionOf = env.sessionOf; toggle = env.toggle;
      txt = env.txt; zoneById = env.zoneById; zoneParts = env.zoneParts; zoneRectSource = env.zoneRectSource;
      zoneRoute = env.zoneRoute; codedText = env.codedText;
    },
  };
})();
