// Reads the Field Console API and draws the page. Plain JavaScript, no build step.
(function () {
  'use strict';

  var cfg = window.FIELD_CONSOLE || {};
  var base = String(cfg.server || '').replace(/\/+$/, '') + '/api/v1';
  var refreshMs = Math.max(10, Number(cfg.refreshSeconds) || 30) * 1000;
  var killRows = Math.min(100, Math.max(1, Number(cfg.killRows) || 15));
  var lang = cfg.lang ? '&lang=' + encodeURIComponent(cfg.lang) : '';

  var kills = [];
  var killCursor = null;
  var titleSet = false;

  function $(id) { return document.getElementById(id); }

  // One GET with the key in its header. The browser keeps the answer for as long as the server
  // allows and asks again with the answer's ETag, so an unchanged answer costs almost nothing.
  function get(path) {
    return fetch(base + path, { headers: { 'X-API-Key': cfg.key || '' } }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) {
          var e = new Error(body.reason || body.error || ('HTTP ' + res.status));
          e.code = body.error || String(res.status);
          throw e;
        }
        return body;
      });
    });
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function fill(list, emptyId, nodes) {
    list.replaceChildren.apply(list, nodes);
    $(emptyId).hidden = nodes.length > 0;
  }

  function showError(err) {
    var box = $('error');
    if (!err) { box.hidden = true; return; }
    box.textContent = err.code ? err.code + ': ' + err.message : String(err.message || err);
    box.hidden = false;
  }

  function setTitle() {
    if (titleSet) return Promise.resolve();
    if (cfg.title) { applyTitle(cfg.title); return Promise.resolve(); }
    return get('/server').then(function (r) {
      var d = r.data || {};
      var fc = d.fieldConsole || {};
      applyTitle(fc.siteTitle || d.serverName || 'Server status');
    });
  }

  function applyTitle(t) {
    $('title').textContent = t;
    document.title = t;
    titleSet = true;
  }

  function drawStatus(r) {
    var d = r.data || {};
    var s = $('state');
    if (d.IsOnline) {
      s.className = 'state state-online';
      s.textContent = 'Online · ' + (d.OnlinePlayers || 0) + ' / ' + (d.MaxPlayers || '?');
    } else {
      s.className = 'state state-offline';
      s.textContent = 'Offline';
    }
  }

  function drawPlayers(r) {
    var rows = (r.data && r.data.players) || [];
    var total = r.page ? r.page.total : rows.length;
    $('player-count').textContent = total ? '(' + total + ')' : '';
    fill($('players'), 'players-empty', rows.map(function (p) { return el('li', '', p.name); }));
  }

  function drawBoard(r) {
    var d = r.data || {};
    var cats = d.categories || [];
    var boards = d.leaderboards || {};
    var key = cfg.board || (cats[0] && cats[0].key) || Object.keys(boards)[0];
    var cat = cats.filter(function (c) { return c.key === key; })[0];
    $('h-board').textContent = cat ? cat.label : 'Leaderboard';
    var rows = (boards[key] && boards[key].data) || [];
    fill($('board'), 'board-empty', rows.map(function (row, i) {
      var li = el('li');
      li.appendChild(el('span', 'rank', (i + 1) + '.'));
      li.appendChild(el('span', 'name', row.Name));
      li.appendChild(el('span', 'value', row.FormattedValue != null ? row.FormattedValue : row.Value));
      return li;
    }));
  }

  function timeOf(at) {
    var d = new Date(Number(at));
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function killLine(k) {
    var li = el('li');
    li.appendChild(el('span', 'when', timeOf(k.at)));
    var what = el('span', 'what');
    if (k.killer && k.victim) {
      what.appendChild(el('span', 'who', k.killer));
      what.appendChild(document.createTextNode(' killed '));
      what.appendChild(el('span', 'who', k.victim));
    } else {
      what.appendChild(el('span', 'who', k.victim || k.killer || 'Someone'));
      what.appendChild(document.createTextNode(k.type === 'suicide' ? ' took their own life' : ' died'));
    }
    var how = [];
    if (k.weaponName || k.weapon) how.push(k.weaponName || k.weapon);
    if (k.distance > 0) how.push(Math.round(k.distance) + ' m');
    if (how.length) what.appendChild(el('span', 'how', ' · ' + how.join(' · ')));
    li.appendChild(what);
    return li;
  }

  // The first call takes the newest rows; every later one asks only for what is newer (`since`).
  function loadKills() {
    var q = '/killfeed?limit=' + killRows + lang + (killCursor !== null ? '&since=' + encodeURIComponent(killCursor) : '');
    return get(q).then(function (r) {
      var fresh = (r.data && r.data.kills) || [];
      if (r.page && r.page.cursor !== null && r.page.cursor !== undefined) killCursor = r.page.cursor;
      kills = fresh.concat(kills).slice(0, killRows);
      fill($('kills'), 'kills-empty', kills.map(killLine));
    });
  }

  function refresh() {
    var jobs = [
      setTitle(),
      get('/status').then(drawStatus),
      get('/players?limit=100').then(drawPlayers),
      get('/leaderboards?limit=10').then(drawBoard),
      loadKills(),
    ];
    // One refused part (a tab the owner hid, say) does not blank the others.
    return Promise.allSettled(jobs).then(function (out) {
      var bad = out.filter(function (o) { return o.status === 'rejected'; })[0];
      showError(bad ? bad.reason : null);
      $('updated').textContent = 'Updated ' + new Date().toLocaleTimeString();
    });
  }

  if (!cfg.server || !cfg.key || cfg.key === 'PASTE-YOUR-KEY-HERE' || /your-server\.example/.test(cfg.server)) {
    $('state').textContent = 'Not set up';
    showError({ message: 'Open config.js and fill in your server address and your key.' });
    return;
  }

  refresh();
  setInterval(refresh, refreshMs);
})();
