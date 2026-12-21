/* Chat Commands & Kits: the columns of the Activity screen's two tables, the delivery log and the player
 * claims. Loaded by plugin.js, which hands them its helpers in `ctx`. */
(function () {
  'use strict';

  function logColumns(ctx) {
    var T = ctx.T, h = ctx.h, SSA = ctx.SSA, fmtAgo = ctx.fmtAgo, spawnLabel = ctx.spawnLabel, curLabels = ctx.curLabels;
    return [
      { key: 'at', label: T('pl.commands-kits.col.when', 'When'), sort: true, sortVal: function (r) { return r.at || 0; }, tdClass: 'dim', render: function (r) { return document.createTextNode(fmtAgo(r.at)); } },
      { key: 'player', label: T('pl.commands-kits.col.player', 'Player'), sort: true, sortVal: function (r) { return String(r.player || r.steamId || '').toLowerCase(); }, render: function (r) { return SSA.cell.player(r.player, r.steamId); } },
      // The variant column is the only place a weighted roll can be seen and checked against what went out.
      { key: 'reward', label: T('pl.commands-kits.col.reward', 'Reward'), sort: true,
        sortVal: function (r) { return String(r.reward || '').toLowerCase(); },
        render: function (r) {
          var box = document.createElement('span');
          box.appendChild(document.createTextNode(r.reward || ''));
          if (r.variant) box.appendChild(h('span', { class: 'ck-varpill', title: T('pl.commands-kits.log.variant.title', 'Which variant of this kit was given') }, r.variant));
          return box;
        } },
      // Sortable by failures so you can click the header to surface the problem deliveries first.
      // Sorting puts UNPAID above merely-failed: a kit that partly failed to spawn is a bad
      // evening, one that was handed over for free is money.
      { key: 'result', label: T('pl.commands-kits.col.result', 'Result'), sort: true, sortVal: function (r) { return (r.unpaid ? 100 : 0) + (r.failed || 0); }, render: function (r) {
        var bad = (r.failed || 0) > 0;
        var tag = SSA.cell.tag((r.spawned || 0) + '/' + (r.total || 0), bad || r.unpaid ? 'bad' : 'ok');
        // The charge can fail after the items have already landed — they cannot be taken back,
        // so the only thing left is to make it visible. Without this an unpaid delivery sat in
        // this log looking exactly like a paid one.
        if (r.unpaid) {
          var ub = h('div', { class: 'ck-result' }, [tag, SSA.cell.tag(T('pl.commands-kits.tag.notPaid', 'NOT PAID') + (r.priceCurrency ? ' · ' + r.priceAmount + ' ' + (curLabels()[r.priceCurrency] || r.priceCurrency) : (r.price ? ' · ' + r.price : '')), 'bad')]);
          if (bad && (r.failedItems || []).length) {
            (r.failedItems || []).forEach(function (fi) {
              var c = (fi && fi.code) || (typeof fi === 'string' ? fi : '');
              ub.appendChild(SSA.cell.item(c, (fi && fi.name ? spawnLabel(fi) : (fi && fi.label)) || c));
            });
          }
          return ub;
        }
        // Another tool on the same vote key had already rewarded this vote: the player got two.
        var twice = r.voteTwice ? SSA.cell.tag(T('pl.commands-kits.tag.voteTwice', 'vote rewarded twice'), 'warn') : null;
        if (!bad) return twice ? h('div', { class: 'ck-result' }, [tag, twice]) : tag;
        var box = h('div', { class: 'ck-result' }, [tag, twice]);
        // A kit is priced as a whole, so a partial delivery is charged in full. That is a
        // decision for the owner to make case by case — which they can only do if they can SEE
        // it, hence its own tag rather than a number in a column.
        if (r.partial) box.appendChild(SSA.cell.tag(T('pl.commands-kits.tag.paidInFull', 'PAID IN FULL'), 'bad'));
        if (r.actionsRefused) box.appendChild(SSA.cell.tag(T('pl.commands-kits.tag.actionsRefused', 'actions refused — not charged'), 'warn'));
        var items = r.failedItems || [];
        if (items.length) {
          items.forEach(function (fi) {
            var code = (fi && fi.code) || (typeof fi === 'string' ? fi : '');
            var label = (fi && fi.name ? spawnLabel(fi) : (fi && fi.label)) || code;
            // Native clickable item preview — same popover as the mine-protection table / Log Viewer.
            box.appendChild(SSA.cell.item(code, label));
          });
        } else {
          box.appendChild(h('span', { class: 'ck-failed' }, T('pl.commands-kits.tag.failed', '{n} failed', { n: r.failed })));
        }
        return box;
      } },
    ];
  }

  function claimColumns(ctx) {
    var T = ctx.T, h = ctx.h, SSA = ctx.SSA, api = ctx.api, why = ctx.why, toast = ctx.toast, kindLabel = ctx.kindLabel, loadClaims = ctx.loadClaims;
    return [
      { key: 'player', label: T('pl.commands-kits.col.player', 'Player'), sort: true, sortVal: function (r) { return (r.name || r.steamId || '').toLowerCase(); }, render: function (r) { return SSA.cell.player(r.name, r.steamId); } },
      { key: 'packId', label: T('pl.commands-kits.col.reward', 'Reward'), sort: true, sortVal: function (r) { return String(r.reward || r.packId || '').toLowerCase(); },
        render: function (r) { return h('span', {}, [document.createTextNode(r.reward || r.packId || ''), h('span', { class: 'ck-kind' + (r.rewardKind ? '' : ' gone') }, kindLabel(r.rewardKind))]); } },
      { key: 'count', label: T('pl.commands-kits.col.uses', 'Uses'), sort: true, sortVal: function (r) { return r.count || 1; }, tdClass: 'mono', render: function (r) { return document.createTextNode(String(r.count || 1)); } },
      { key: 'at', label: T('pl.commands-kits.col.lastUsed', 'Last used'), sort: true, sortVal: function (r) { return r.at || 0; }, tdClass: 'dim', render: function (r) { return document.createTextNode(r.at ? new Date(r.at).toLocaleString(SSA.lang()) : '—'); } },
      { key: 'reset', label: '', render: function (r) { return h('button', { class: 'secondary', title: T('pl.commands-kits.claims.resetTitle', 'Let this player use it again'), onclick: function () { api('/claims/reset', { method: 'POST', body: { packId: r.packId, steamId: r.steamId } }).then(function () { toast(T('pl.commands-kits.reset', 'Reset')); loadClaims(); }).catch(function (err) { toast(T('pl.commands-kits.claims.resetFailed', 'NOT reset — {why}', { why: why(err) }), 'error'); }); } }, T('pl.commands-kits.reset', 'Reset')); } },
    ];
  }

  window.CKActivity = { logColumns: logColumns, claimColumns: claimColumns };
})();
