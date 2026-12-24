/* Discord Embeds — admin UI, the embed editor: the Editor screen, and the component other plugins mount.
 * plugin.js loads this file beside itself and links it once: the names below are its own functions
 * and those of the other files, the same objects; `env.<name>` is a variable plugin.js owns. */
(function () {
  var env;
  var T = SSA.t;
  var DOMAINS, LIMITS, api, ask, askText, clone, defaultModel, domainLabel, eeWatchTokens, esc, h, mdToHtml, refusal,
    styles, why, withBranding;

  function buildEditor(container, opts) {
    opts = opts || {};
    var model = opts.value ? Object.assign(defaultModel(), clone(opts.value)) : defaultModel();
    container.innerHTML = '';
    container.classList.add('ee-root');
    // Delegated once on the root: the preview is rebuilt on every keystroke, so a listener
    // attached to a spoiler span would be thrown away with it.
    container.addEventListener('click', function (ev) {
      var sp = ev.target && ev.target.closest && ev.target.closest('.ee-spoiler');
      if (sp) sp.classList.toggle('revealed');
    });

    // Live data. Two sources, merged: whatever the HOST plugin knows about its own events (a
    // kill's weapon, a rental's price — only it can know those), plus the server-wide catalog the
    // EDITOR fetches for everyone. A plugin that mounts this gets live tokens for free instead of
    // wiring its own picker, and the editor resolves them itself when it sends.
    var tokens = Array.isArray(opts.tokens) ? opts.tokens.slice() : [];
    var sampleMap = {};
    function indexTokens() {
      sampleMap = {};
      tokens.forEach(function (tk) { if (tk && tk.t) sampleMap[tk.t] = tk.sample != null ? String(tk.sample) : ''; });
    }
    indexTokens();
    var tokensReady = false, tokensLoadErr = null;
    // Re-fetched, not fetched once: the samples carry the server's CURRENT numbers, so a preview
    // left open would otherwise keep showing the online count from when the tab was opened.
    //
    // A failure here is deliberately NOT surfaced as a blocking error: `tokens` keeps whatever it
    // already had (a host's own tokens, or an earlier successful fetch), so the editor stays fully
    // usable — this only means the {token} picker's live samples stop refreshing. `tokensLoadErr`
    // is what lets the picker itself say so, rather than reading a stale or empty list as "that's
    // everything there is".
    function loadTokens() {
      return api('/tokens').then(function (list) {
        tokensReady = true; tokensLoadErr = null;
        if (!Array.isArray(list) || !list.length) return;
        var byName = {};
        tokens.forEach(function (t) { if (t && t.t) byName[t.t] = t; });
        list.forEach(function (t) {
          if (!t || !t.t) return;
          // A host token of the same name wins on LABEL (it is the more specific one), but a live
          // value still refreshes the sample — otherwise the preview shows an invented number.
          if (byName[t.t]) { if (t.live) { byName[t.t].sample = t.sample; byName[t.t].live = true; } return; }
          tokens.push(t);
        });
        indexTokens();
        renderPreview();
      }).catch(function (err) { tokensReady = true; tokensLoadErr = why(err); });
    }
    loadTokens();
    eeWatchTokens(container, loadTokens);

    // ── live-preview resolver ───────────────────────────────────────────────────
    // {token} → sample value, plus the item helpers {img:CODE} / {itemName:CODE}, looked up from the
    // game DB async and cached so the preview shows the real image/name instead of literal text.
    var _itemCache = {};
    function _itemLookup(code, key) {
      code = String(code).trim(); var ck = key + ':' + code;
      if (_itemCache[ck] !== undefined) return _itemCache[ck];
      _itemCache[ck] = '';
      var ask = typeof SSA.searchItems === 'function' ? SSA.searchItems(code, { domain: 'all' }) // the reader's language
        : fetch('/api/public/items?domain=all&q=' + encodeURIComponent(code), { credentials: 'same-origin' })
          .then(function (r) { return r.json(); }).then(function (d) { return (d && d.items) || []; });
      ask.then(function (items) { items = items || []; var hit = null;
          for (var i = 0; i < items.length; i++) { if ((items[i].code || items[i].id || items[i].name) === code) { hit = items[i]; break; } }
          if (!hit) hit = items[0];
          _itemCache[ck] = hit ? (key === 'img' ? (hit.image || '') : (hit.name || code)) : (key === 'img' ? '' : code);
          renderPreview();
        }).catch(function () {});
      return '';
    }
    function rs(s) {
      return String(s == null ? '' : s)
        .replace(/\{img:([^}]+)\}/g, function (_m, code) { return _itemLookup(code, 'img'); })
        .replace(/\{itemName:([^}]+)\}/g, function (_m, code) { return _itemLookup(code, 'name') || String(code).trim(); })
        // `[\w.]` and not `\w`: dotted tokens like {location.x} are offered by the picker, so the
        // preview has to recognise them too — otherwise the box says "{location.x}" and the message
        // says "148230", and the preview is lying about the one thing it exists to show.
        .replace(/\{([\w.]+)\}/g, function (mm, k) { return (k in sampleMap) ? sampleMap[k] : mm; });
    }

    function changed() {
      renderPreview(); renderLimits(); pushUndo();
      if (typeof opts.onChange === 'function') { try { opts.onChange(clone(model)); } catch (e) {} }
    }

    // ── one shared popover ──────────────────────────────────────────────────────
    // Emoji, tokens and the game-DB picker all borrow it, anchored to the button that opened it and
    // remembering which input to write into. One popover instead of three permanent panels keeps the
    // form short, and insertion is never ambiguous.
    var pop = h('div', { class: 'ee-pop', hidden: true });
    var popBody = h('div', { class: 'ee-pop-body' });
    pop.appendChild(h('button', { class: 'ee-pop-x', type: 'button', title: T('pl.discord-embeds.tip.close', 'Close'), onclick: function () { closePop(); } }, '×'));
    pop.appendChild(popBody);
    container.appendChild(pop);
    var popFor = null, popKind = null;
    function closePop() { pop.hidden = true; popFor = null; popKind = null; }
    document.addEventListener('mousedown', function (e) {
      if (pop.hidden) return;
      if (pop.contains(e.target) || (e.target.closest && e.target.closest('.ee-tool'))) return;
      closePop();
    });
    function openPop(kind, anchor, input, build) {
      if (!pop.hidden && popKind === kind && popFor === input) return closePop();   // the same button closes it
      popKind = kind; popFor = input;
      popBody.innerHTML = '';
      popBody.appendChild(build(input));
      pop.hidden = false;
      // Positioned in container coordinates and clamped, so it can't hang off the panel edge.
      var cr = container.getBoundingClientRect(), ar = anchor.getBoundingClientRect();
      pop.style.left = Math.max(4, Math.min(ar.left - cr.left, container.clientWidth - pop.offsetWidth - 4)) + 'px';
      pop.style.top = (ar.bottom - cr.top + 6) + 'px';
    }

    // Insert text into a SPECIFIC input at its caret.
    function insertInto(x, text) {
      if (!x) return;
      var v = x.value || '';
      var s = x.selectionStart != null ? x.selectionStart : v.length;
      var e = x.selectionEnd != null ? x.selectionEnd : s;
      x.value = v.slice(0, s) + text + v.slice(e);
      x.focus(); try { x.setSelectionRange(s + text.length, s + text.length); } catch (_) {}
      x.dispatchEvent(new Event('input', { bubbles: true }));
    }
    // Wrap the selection, or drop the markers in with the caret between them. `line` prefixes each
    // touched line instead (quotes, lists, headings).
    function wrapIn(x, before, after, line) {
      if (!x) return;
      var NL = String.fromCharCode(10);
      var v = x.value || '';
      var s0 = x.selectionStart != null ? x.selectionStart : v.length;
      var e0 = x.selectionEnd != null ? x.selectionEnd : s0;
      var sel = v.slice(s0, e0), out, caret;
      if (line) {
        var from = v.lastIndexOf(NL, s0 - 1) + 1;
        var body = v.slice(from, e0) || sel;
        var pre = body.split(NL).map(function (l) { return before + l; }).join(NL);
        out = v.slice(0, from) + pre + v.slice(e0);
        caret = from + pre.length;
      } else {
        out = v.slice(0, s0) + before + sel + after + v.slice(e0);
        caret = sel ? s0 + before.length + sel.length + after.length : s0 + before.length;
      }
      x.value = out;
      x.focus(); try { x.setSelectionRange(caret, caret); } catch (_) {}
      x.dispatchEvent(new Event('input', { bubbles: true }));
    }

    // ── emoji ───────────────────────────────────────────────────────────────────
    // The standard set is GENERATED from Unicode ranges rather than hand-listed: a curated handful
    // is not "all the emoji", and a hand-list goes stale. Codepoints are filtered through
    // Emoji_Presentation, which drops the unassigned holes inside those blocks.
    var EMOJI_RANGES = {
      Smileys: [[0x1F600, 0x1F64F], [0x1F910, 0x1F93A], [0x1F970, 0x1F97A]],
      People: [[0x1F466, 0x1F487], [0x1F9D0, 0x1F9DF], [0x1F44A, 0x1F450]],
      Animals: [[0x1F400, 0x1F43F], [0x1F980, 0x1F9AE], [0x1F330, 0x1F344]],
      Food: [[0x1F345, 0x1F37F], [0x1F950, 0x1F96F]],
      Travel: [[0x1F680, 0x1F6C5], [0x1F30D, 0x1F32C]],
      Activity: [[0x1F3A0, 0x1F3F0], [0x1F93B, 0x1F94F]],
      Objects: [[0x1F4A0, 0x1F4FF], [0x1F526, 0x1F53D], [0x1F6E0, 0x1F6F9]],
      Symbols: [[0x2600, 0x27BF], [0x1F500, 0x1F525], [0x2B00, 0x2BFF]],
    };
    var _std = null;
    function standardEmoji() {
      if (_std) return _std;
      _std = {};
      var canTest = true;
      try { new RegExp('\\p{Emoji_Presentation}', 'u'); } catch (e) { canTest = false; }
      var re = canTest ? new RegExp('\\p{Emoji_Presentation}', 'u') : null;
      Object.keys(EMOJI_RANGES).forEach(function (cat) {
        var out = [];
        EMOJI_RANGES[cat].forEach(function (r) {
          for (var c = r[0]; c <= r[1]; c++) {
            var ch = String.fromCodePoint(c);
            // Without Unicode property escapes (very old browsers) take the range as-is rather than
            // show nothing at all.
            if (!re || re.test(ch)) out.push(ch);
          }
        });
        _std[cat] = out;
      });
      return _std;
    }
    // The category keys above are the identifiers the grid is built from; this is the word beside
    // them. Spelled out one by one so no key is computed — a computed key is invisible to the
    // checker, and every translation of it is then reported as a key nothing asks for.
    function emojiCat(c) {
      if (c === 'Smileys') return T('pl.discord-embeds.emoji.smileys', 'Smileys');
      if (c === 'People') return T('pl.discord-embeds.emoji.people', 'People');
      if (c === 'Animals') return T('pl.discord-embeds.emoji.animals', 'Animals');
      if (c === 'Food') return T('pl.discord-embeds.emoji.food', 'Food');
      if (c === 'Travel') return T('pl.discord-embeds.emoji.travel', 'Travel');
      if (c === 'Activity') return T('pl.discord-embeds.emoji.activity', 'Activity');
      if (c === 'Objects') return T('pl.discord-embeds.emoji.objects', 'Objects');
      if (c === 'Symbols') return T('pl.discord-embeds.emoji.symbols', 'Symbols');
      return c;
    }

    var _custom = null, _customErr = null;
    function emojiPop(input) {
      var wrap = h('div', {});
      var tabs = h('div', { class: 'ee-chips' });
      var body = h('div', {});
      var mode = 'std';
      var cat = 'Smileys';
      var search = h('input', { type: 'text', placeholder: T('pl.discord-embeds.ph.search', 'Search…'), class: 'ee-popsearch' });

      function drawStd() {
        body.innerHTML = '';
        var std = standardEmoji();
        var cats = h('div', { class: 'ee-chips' });
        Object.keys(std).forEach(function (c) {
          cats.appendChild(h('button', { class: 'ee-chip' + (c === cat ? ' active' : ''), type: 'button',
            onclick: function () { cat = c; drawStd(); } }, emojiCat(c)));
        });
        body.appendChild(cats);
        var grid = h('div', { class: 'ee-emogrid' });
        std[cat].forEach(function (e) {
          grid.appendChild(h('button', { class: 'ee-emo', type: 'button', onclick: function () { insertInto(input, e); } }, e));
        });
        body.appendChild(grid);
        body.appendChild(h('div', { class: 'ee-empty' },
          T('pl.discord-embeds.emoji.count', '{n} in {cat}', { n: std[cat].length, cat: emojiCat(cat) })));
      }

      function drawCustom() {
        body.innerHTML = '';
        body.appendChild(search);
        var grid = h('div', { class: 'ee-emogrid' });
        var q = search.value.trim().toLowerCase();
        var list = (_custom || []).filter(function (c) { return !q || c.name.toLowerCase().indexOf(q) >= 0; });
        list.forEach(function (c) {
          var b = h('button', { class: 'ee-emo', type: 'button', title: ':' + c.name + ':', onclick: function () { insertInto(input, c.text); } });
          if (c.url) b.appendChild(h('img', { src: c.url, alt: c.name })); else b.textContent = ':' + c.name + ':';
          grid.appendChild(b);
        });
        body.appendChild(grid);
        // A load that failed must not read as "this Discord server simply has none" — that is a
        // fact about the SERVER, and the truth here is about the REQUEST.
        if (!list.length) {
          body.appendChild(h('div', { class: 'ee-empty' }, _custom === null ? T('pl.discord-embeds.loading', 'Loading…')
            : _customErr ? T('pl.discord-embeds.emoji.loadFailed', 'Could not load custom emoji — {why}', { why: _customErr })
              : (q ? T('pl.discord-embeds.noMatch', 'Nothing matches.')
                : T('pl.discord-embeds.emoji.none', 'This Discord server has no custom emoji.'))));
        }
      }

      function draw() {
        tabs.innerHTML = '';
        [['std', T('pl.discord-embeds.emoji.discord', 'Discord')],
          ['srv', T('pl.discord-embeds.emoji.server', 'Server emoji')]].forEach(function (t) {
          tabs.appendChild(h('button', { class: 'ee-chip' + (mode === t[0] ? ' active' : ''), type: 'button',
            onclick: function () { mode = t[0]; draw(); } }, t[1]));
        });
        if (mode === 'std') drawStd(); else drawCustom();
      }
      search.addEventListener('input', function () { if (mode === 'srv') drawCustom(); });
      if (_custom === null) {
        api('/emojis').then(function (l) {
          _custom = Array.isArray(l) ? l : []; _customErr = null;
          if (mode === 'srv') drawCustom();
        }).catch(function (err) {
          // Land on an empty (rather than still-null) list so the grid stops saying "Loading…"
          // forever, and keep the reason so drawCustom() can say what actually happened.
          _custom = []; _customErr = why(err);
          if (mode === 'srv') drawCustom();
        });
      }
      draw();
      wrap.appendChild(tabs);
      wrap.appendChild(body);
      return wrap;
    }

    // ── live data ───────────────────────────────────────────────────────────────
    // Wide two-column list with its own search and group chips: the catalog runs to dozens of
    // entries, and a small box made finding one of them a scrolling exercise.
    // Per-player figures that are read out of the game database — i.e. the last SAVE, not the running
    // game. They are the ones most likely to be wrong at the exact moment an embed is sent, because
    // an embed about a player is usually sent while that player is online and doing something.
    //
    // Marked rather than replaced, and that is not laziness: every one of these is resolved inside a
    // SYNCHRONOUS embed transform (the manager hands a plugin an embed and takes one straight back),
    // and every live read is asynchronous. There is no live value to put here without polling the
    // game on a timer, which costs more than the staleness it fixes for text on a screen. What an
    // owner needs instead is to know which numbers they are writing into their message.
    // The in-game time and the temperatures belong here too: the manager reads them out of the save's
    // `weather_parameters` row, so on a fast day cycle the clock moves in steps of one save interval.
    var SAVED_TOKENS = ['money', 'fame', 'gold', 'cash', 'bank', 'accountNumber',
      'squad', 'squadSize', 'playerKills', 'playerDeaths',
      'gameTime', 'timeOfDay', 'temperature', 'airTemp', 'waterTemp'];
    function isSaved(t) {
      var k = String(t || '');
      return SAVED_TOKENS.indexOf(k) >= 0 || k.indexOf('stat_') === 0;
    }

    function tokenPop(input) {
      var grid = h('div', { class: 'ee-tokgrid' });
      var tokPager = h('div', { class: 'ee-pagerbox' });
      var search = h('input', { type: 'text', placeholder: T('pl.discord-embeds.tok.search', 'Search live data…'), class: 'ee-popsearch' });
      var curGroup = '';
      var chips = h('div', { class: 'ee-chips' });
      function draw() {
        var q = search.value.trim().toLowerCase();
        chips.innerHTML = '';
        var groups = [];
        tokens.forEach(function (tk) { if (tk.group && groups.indexOf(tk.group) < 0) groups.push(tk.group); });
        if (groups.length > 1) {
          var mk = function (label, g) {
            return h('button', { class: 'ee-chip' + (g === curGroup ? ' active' : ''), type: 'button',
              onclick: function () { curGroup = g; draw(); } }, label);
          };
          chips.appendChild(mk(T('pl.discord-embeds.tok.all', 'All'), ''));
          // `@embed` is this embed's own tokens; the backend sends the id and the words live here.
          // Every other group is the manager's own.
          groups.forEach(function (g) { chips.appendChild(mk(g === '@embed' ? T('pl.discord-embeds.group.embed', 'This embed') : g, g)); });
        }
        grid.innerHTML = '';
        tokPager.innerHTML = '';
        var matches = tokens.filter(function (tk) {
          if (curGroup && tk.group !== curGroup) return false;
          return !q || ((tk.label || '') + ' ' + tk.t).toLowerCase().indexOf(q) >= 0;
        });
        tokPager.appendChild(paginate(grid, matches, function (tk) {
          var full = tk.sample != null ? String(tk.sample) : '';
          var saved = isSaved(tk.t);
          var note = saved ? ' — ' + T('pl.discord-embeds.tok.savedMark', 'the last game save') : '';
          return h('button', { class: 'ee-tok' + (tk.live ? ' live' : ''), type: 'button',
            // The value can be a whole rendered list, so the chip shows a clipped version and the
            // tooltip carries the token plus what it currently resolves to.
            title: '{' + tk.t + '}' + (full ? '\n' + full : '')
              + (saved ? '\n\n' + T('pl.discord-embeds.tok.savedTip', 'From the last save, so it can lag minutes behind an online player.') : ''),
            onclick: function () { insertInto(input, '{' + tk.t + '}'); } },
          [h('b', {}, tk.label || tk.t),
            (full || note) ? h('span', {}, (full.length > 40 ? full.slice(0, 40) + '…' : full) + note) : null]);
        }, { perPage: 60, empty: !tokensReady ? T('pl.discord-embeds.tok.loading', 'Loading live data…')
          : tokensLoadErr && !matches.length ? T('pl.discord-embeds.tok.loadFailed', 'Could not load live data — {why}', { why: tokensLoadErr })
            : T('pl.discord-embeds.noMatch', 'Nothing matches.') }));
      }
      search.addEventListener('input', draw);
      draw();
      loadTokens().then(draw);   // opening the picker is a good moment to be current
      return h('div', { class: 'ee-tokpanel' }, [
        h('div', { class: 'ee-tokhint' }, T('pl.discord-embeds.tok.hint',
          'Greyed values exist only during their event; “{marker}” ones are saved and may lag.',
          { marker: T('pl.discord-embeds.tok.savedMark', 'the last game save') })),
        search, chips, grid, tokPager]);
    }

    /**
     * Render one page of `list` into `grid` with a pager underneath.
     *
     * Long result sets were previously cut to the first 60 rows with nothing said about it, which
     * reads as "that is everything" when it is not — the item database alone runs to thousands.
     * `drawRow(item)` returns the element for a row.
     */
    function paginate(grid, list, drawRow, opts) {
      var perPage = (opts && opts.perPage) || 50;
      var page = 0;
      var pages = Math.max(1, Math.ceil(list.length / perPage));
      var pager = h('div', { class: 'ee-pager' });
      function draw() {
        grid.innerHTML = '';
        if (!list.length) { grid.appendChild(h('span', { class: 'ee-empty' }, (opts && opts.empty) || T('pl.discord-embeds.nothingFound', 'Nothing found.'))); return; }
        var from = page * perPage;
        list.slice(from, from + perPage).forEach(function (it, i) {
          var el = drawRow(it, from + i);
          if (el) grid.appendChild(el);
        });
        pager.innerHTML = '';
        if (pages > 1) {
          var info = h('span', { class: 'ee-pageinfo' },
            T('pl.discord-embeds.pager.range', '{from}–{to} of {total}',
              { from: from + 1, to: Math.min(from + perPage, list.length), total: list.length }));
          var prev = h('button', { class: 'ee-btn xs', type: 'button', disabled: page === 0 ? '' : null,
            onclick: function () { if (page > 0) { page--; draw(); } } }, T('pl.discord-embeds.pager.prev', '‹ Prev'));
          var next = h('button', { class: 'ee-btn xs', type: 'button', disabled: page >= pages - 1 ? '' : null,
            onclick: function () { if (page < pages - 1) { page++; draw(); } } }, T('pl.discord-embeds.pager.next', 'Next ›'));
          pager.appendChild(prev);
          pager.appendChild(info);
          pager.appendChild(next);
        } else {
          pager.appendChild(h('span', { class: 'ee-pageinfo' }, list.length === 1
            ? T('pl.discord-embeds.pager.one', '{n} result', { n: list.length })
            : T('pl.discord-embeds.pager.many', '{n} results', { n: list.length })));
        }
      }
      draw();
      return pager;
    }

    // ── game database ───────────────────────────────────────────────────────────
    // Domains are CHIPS, not a <select>. A native dropdown renders its list outside the DOM, so
    // clicking an option counted as a click outside the popover and closed the whole thing before
    // the choice could take effect.
    function dbPop(input) {
      var domain = 'items';
      var search = h('input', { type: 'text', placeholder: T('pl.discord-embeds.ph.search', 'Search…'), class: 'ee-popsearch' });
      var chips = h('div', { class: 'ee-chips' });
      var grid = h('div', { class: 'ee-dbgrid' });
      var pagerBox = h('div', { class: 'ee-pagerbox' });
      var tmr = null;
      function run() {
        grid.innerHTML = '<span class="ee-empty">' + esc(T('pl.discord-embeds.db.searching', 'Searching…')) + '</span>';
        // A refused search reads "could not be asked", never "nothing found" (`reject: true`, which came
        // with `SSA.bridgeNeeds`; an older manager is asked by hand with the same status check).
        var q = search.value.trim(), ask = SSA.bridgeNeeds ? SSA.searchItems(q, { domain: domain, reject: true })
          : fetch('/api/public/items?domain=' + encodeURIComponent(domain) + '&q=' + encodeURIComponent(q), { credentials: 'same-origin' })
            .then(function (r) { if (!r.ok) throw new Error('http_' + r.status); return r.json(); }).then(function (d) { return (d && d.items) || []; });
        ask.then(function (list) {
            list = list || [];
            grid.innerHTML = '';
            if (pagerBox) pagerBox.innerHTML = '';
            var pager = paginate(grid, list, function (it) {
              var nm = it.name || it.code || '?', code = it.code || it.id || '', img = it.image || '';
              return h('div', { class: 'ee-dbrow' }, [
                img ? h('img', { src: img, alt: '', onerror: function () { this.style.display = 'none'; } }) : h('span', { class: 'ee-dbnoimg' }, '□'),
                h('span', { class: 'ee-dbname', title: code }, nm),
                h('button', { class: 'ee-btn xs', type: 'button', title: T('pl.discord-embeds.db.insertName', 'Insert the name'), onclick: function () { insertInto(input, nm); } }, T('pl.discord-embeds.db.name', 'Name')),
                img ? h('button', { class: 'ee-btn xs', type: 'button', title: T('pl.discord-embeds.db.insertImage', 'Insert the image URL'), onclick: function () { insertInto(input, img); } }, T('pl.discord-embeds.db.image', 'Image')) : null,
                code ? h('button', { class: 'ee-btn xs', type: 'button', title: T('pl.discord-embeds.db.insertToken', 'Insert {img:CODE} — resolved when the embed is sent'), onclick: function () { insertInto(input, '{img:' + code + '}'); } }, '{img}') : null,
              ]);
            }, { empty: T('pl.discord-embeds.nothingFound', 'Nothing found.') });
            if (pagerBox) pagerBox.appendChild(pager);
          }).catch(function () { grid.innerHTML = '<span class="ee-empty">' + esc(T('pl.discord-embeds.db.failed', 'Search failed — try again.')) + '</span>'; });
      }
      DOMAINS.forEach(function (d) {
        chips.appendChild(h('button', { class: 'ee-chip' + (d === domain ? ' active' : ''), type: 'button',
          onclick: function () {
            domain = d;
            chips.querySelectorAll('.ee-chip').forEach(function (x, i) { x.classList.toggle('active', DOMAINS[i] === domain); });
            run();
          } }, domainLabel(d)));
      });
      search.addEventListener('input', function () { clearTimeout(tmr); tmr = setTimeout(run, 250); });
      run();
      return h('div', {}, [chips, search, grid, pagerBox]);
    }

    // ── one labelled field, with its own tools underneath ───────────────────────
    var MD = [
      ['B', T('pl.discord-embeds.md.bold', 'Bold'), '**', '**', false],
      ['I', T('pl.discord-embeds.md.italic', 'Italic'), '*', '*', false],
      ['U', T('pl.discord-embeds.md.underline', 'Underline'), '__', '__', false],
      ['S', T('pl.discord-embeds.md.strikethrough', 'Strikethrough'), '~~', '~~', false],
      ['&lt;/&gt;', T('pl.discord-embeds.md.inlineCode', 'Inline code'), '`', '`', false],
      ['▤', T('pl.discord-embeds.md.codeBlock', 'Code block'), '```\n', '\n```', false],
      ['❝', T('pl.discord-embeds.md.quote', 'Quote'), '> ', '', true],
      ['•', T('pl.discord-embeds.md.list', 'List'), '- ', '', true],
      ['H', T('pl.discord-embeds.md.heading', 'Heading'), '## ', '', true],
      ['◼', T('pl.discord-embeds.md.spoiler', 'Spoiler'), '||', '||', false],
      ['🔗', T('pl.discord-embeds.md.link', 'Link'), '[', '](https://)', false],
    ];
    function field(label, get, set, o) {
      o = o || {};
      var ctl;
      // `textline` is prose Discord shows on ONE line (a title, a field name): it wraps and grows
      // like any text box so the whole of it is visible while it is written, and a line break —
      // which Discord would drop or refuse there — is kept out of it.
      var oneLine = o.type === 'textline';
      if (o.type === 'textarea' || oneLine) {
        ctl = h('textarea', { rows: oneLine ? 1 : (o.rows || 4), placeholder: o.ph || '', oninput: function () {
          if (oneLine && /[\r\n]/.test(ctl.value)) ctl.value = ctl.value.replace(/[\r\n]+/g, ' ');
          set(ctl.value);
        } });
        if (oneLine) {
          ctl.classList.add('ee-line');
          ctl.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') ev.preventDefault(); });
        }
        // Embed text is prose: the box grows with what is in it instead of scrolling inside four
        // lines. Measured only while it is on screen, because a hidden box reports no height at all.
        var grow = function () { if (!ctl.offsetParent) return; ctl.style.height = 'auto'; ctl.style.height = (ctl.scrollHeight + 2) + 'px'; };
        ctl.addEventListener('input', grow);
        ctl.addEventListener('focus', grow);
        setTimeout(grow, 0);
      }
      else if (o.type === 'select') ctl = h('select', { onchange: function () { set(ctl.value); } }, (o.options || []).map(function (op) { return h('option', { value: op[0] }, op[1]); }));
      else ctl = h('input', { type: o.type || 'text', placeholder: o.ph || '', oninput: function () { set(ctl.value); } });
      ctl.value = o.type === 'select' ? String(get()) : (get() == null ? '' : get());

      var kids = [h('span', {}, label), ctl];
      // A picture address: the manager's own control adds an Upload button and a preview beside the
      // box (the backend attaches an uploaded picture to the message, so Discord can show it). An
      // older manager has no `SSA.imageField` and keeps the plain box.
      if (o.image && window.SSA && typeof SSA.imageField === 'function') kids.push(SSA.imageField({ input: ctl, label: label }).el);
      if (o.md) {
        // Ctrl/Cmd+B, I, U, K — what anyone typing into a rich text box already expects. The
        // toolbar stays: shortcuts are for people who know them, buttons are for everyone else.
        ctl.addEventListener('keydown', function (ev) {
          if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
          var k = String(ev.key || '').toLowerCase();
          var map = { b: ['**', '**'], i: ['*', '*'], u: ['__', '__'], k: ['[', '](https://)'] };
          if (!map[k]) return;
          ev.preventDefault();
          wrapIn(ctl, map[k][0], map[k][1], false);
        });
      }
      if (o.md || o.insert) {
        var tools = h('div', { class: 'ee-tools' });
        if (o.md) {
          MD.forEach(function (m) {
            tools.appendChild(h('button', { class: 'ee-tool', type: 'button', title: m[1], html: m[0],
              onclick: function () { wrapIn(ctl, m[2], m[3], m[4]); } }));
          });
          tools.appendChild(h('button', { class: 'ee-tool', type: 'button', title: T('pl.discord-embeds.tip.timestamp', 'Timestamp — shown in each viewer’s own local time'),
            onclick: function () {
              askText(T('pl.discord-embeds.prompt.timestamp', 'Timestamp — minutes from now (negative = past):'), '60').then(function (when) {
                if (when !== null) insertInto(ctl, '<t:' + Math.floor((Date.now() + (Number(when) || 0) * 60000) / 1000) + ':R>');
              });
            } }, '⏱'));
          tools.appendChild(h('button', { class: 'ee-tool', type: 'button', title: T('pl.discord-embeds.tip.mention', 'Mention a user, role, @everyone or @here'),
            onclick: function () {
              askText(T('pl.discord-embeds.prompt.mention', 'Mention — paste a user/role ID, or type everyone / here:'), '').then(function (id) {
                id = String(id || '').trim().replace(/^@(?=(everyone|here)$)/i, '');
                if (/^(everyone|here)$/i.test(id)) return insertInto(ctl, '@' + id.toLowerCase());
                if (/^\d+$/.test(id)) SSA.modal({ title: T('pl.discord-embeds.tip.mention', 'Mention a user, role, @everyone or @here'), body: h('p', {}, h('code', {}, id)), actions: [{ label: T('pl.discord-embeds.prompt.mentionRole', 'Role mention'), primary: true, run: function () { insertInto(ctl, '<@&' + id + '>'); } }, { label: T('pl.discord-embeds.prompt.mentionUser', 'User mention'), run: function () { insertInto(ctl, '<@' + id + '>'); } }] });
              });
            } }, '@'));
        }
        var eb = h('button', { class: 'ee-tool', type: 'button', title: T('pl.discord-embeds.tip.emoji', 'Emoji') }, '😀');
        eb.addEventListener('click', function () { openPop('emoji', eb, ctl, emojiPop); });
        tools.appendChild(eb);
        var tb = h('button', { class: 'ee-tool', type: 'button', title: T('pl.discord-embeds.tip.liveData', 'Insert live data') }, '{ }');
        tb.addEventListener('click', function () { openPop('tok', tb, ctl, tokenPop); });
        tools.appendChild(tb);
        var dbb = h('button', { class: 'ee-tool', type: 'button', title: T('pl.discord-embeds.tip.gameDb', 'Items, vehicles, animals…') }, '📦');
        dbb.addEventListener('click', function () { openPop('db', dbb, ctl, dbPop); });
        tools.appendChild(dbb);
        kids.push(tools);
      }
      if (o.max) {
        var counter = h('span', { class: 'ee-count' });
        var upd = function () {
          var n = (ctl.value || '').length;
          counter.textContent = n + ' / ' + o.max;
          counter.classList.toggle('over', n > o.max);
        };
        ctl.addEventListener('input', upd); upd();
        kids.push(counter);
      }
      return h('label', { class: 'ee-f' }, kids);
    }

    // ── limits ──────────────────────────────────────────────────────────────────
    function limitProblems() {
      var out = [], len = function (x) { return String(x || '').length; };
      if (len(model.title) > LIMITS.title) out.push(T('pl.discord-embeds.lim.title', 'Title is {n}/{max}', { n: len(model.title), max: LIMITS.title }));
      if (len(model.description) > LIMITS.description) out.push(T('pl.discord-embeds.lim.description', 'Description is {n}/{max}', { n: len(model.description), max: LIMITS.description }));
      if (len(model.content) > LIMITS.content) out.push(T('pl.discord-embeds.lim.content', 'Message text is {n}/{max}', { n: len(model.content), max: LIMITS.content }));
      if (len(model.footer.text) > LIMITS.footer) out.push(T('pl.discord-embeds.lim.footer', 'Footer is {n}/{max}', { n: len(model.footer.text), max: LIMITS.footer }));
      if (len(model.author.name) > LIMITS.author) out.push(T('pl.discord-embeds.lim.author', 'Author is {n}/{max}', { n: len(model.author.name), max: LIMITS.author }));
      if (model.fields.length > LIMITS.fields) out.push(T('pl.discord-embeds.lim.fields', '{n} fields (max {max})', { n: model.fields.length, max: LIMITS.fields }));
      model.fields.forEach(function (f, i) {
        if (len(f.name) > LIMITS.fieldName) out.push(T('pl.discord-embeds.lim.fieldName', 'Field {i} name is {n}/{max}', { i: i + 1, n: len(f.name), max: LIMITS.fieldName }));
        if (len(f.value) > LIMITS.fieldValue) out.push(T('pl.discord-embeds.lim.fieldValue', 'Field {i} value is {n}/{max}', { i: i + 1, n: len(f.value), max: LIMITS.fieldValue }));
      });
      // Discord counts the 6000 across EVERY embed in the message, not per embed. Counting only the
      // first one meant a message with extra embeds passed here and was refused by Discord, with
      // nothing on screen having warned about it.
      function embedChars(e) {
        if (!e) return 0;
        return len(e.title) + len(e.description) + len((e.footer || {}).text) + len((e.author || {}).name)
          + (Array.isArray(e.fields) ? e.fields.reduce(function (a, f) { return a + len(f.name) + len(f.value); }, 0) : 0);
      }
      var total = embedChars(model) + (model.extraEmbeds || []).reduce(function (a, e) { return a + embedChars(e); }, 0);
      if (total > LIMITS.total) {
        out.push(T('pl.discord-embeds.lim.total', 'All embeds total {n}/{max} characters', { n: total, max: LIMITS.total }));
      }
      if (1 + (model.extraEmbeds || []).length > LIMITS.embeds) {
        out.push(T('pl.discord-embeds.lim.embeds', '{n} embeds (max {max} per message)', { n: 1 + model.extraEmbeds.length, max: LIMITS.embeds }));
      }

      // Components. The backend silently drops whatever will not fit, which is the right thing for a
      // send that must not fail — but the editor is where it can still be fixed, so it says so.
      var btns = model.buttons || [];
      var sels = model.selects || [];
      var rows = sels.length + Math.ceil(btns.length / 5);
      if (rows > LIMITS.rows) {
        out.push(T('pl.discord-embeds.lim.rows', '{n} component rows (max {max}); a menu takes a row, five buttons fit one.', { n: rows, max: LIMITS.rows }));
      }
      btns.forEach(function (b, i) {
        if (len(b.label) > LIMITS.buttonLabel) out.push(T('pl.discord-embeds.lim.buttonLabel', 'Button {i} label is {n}/{max}', { i: i + 1, n: len(b.label), max: LIMITS.buttonLabel }));
      });
      sels.forEach(function (sl, i) {
        if (len(sl.placeholder) > LIMITS.selectPlaceholder) out.push(T('pl.discord-embeds.lim.selectPlaceholder', 'Select {i} placeholder is {n}/{max}', { i: i + 1, n: len(sl.placeholder), max: LIMITS.selectPlaceholder }));
        var opts = sl.options || [];
        if (opts.length > LIMITS.options) out.push(T('pl.discord-embeds.lim.selectOptions', 'Select {i} has {n} options (max {max})', { i: i + 1, n: opts.length, max: LIMITS.options }));
        if (!opts.length) out.push(T('pl.discord-embeds.lim.selectEmpty', 'Select {i} has no options — Discord refuses an empty menu', { i: i + 1 }));
        opts.forEach(function (o, j) {
          if (len(o.label) > LIMITS.optionLabel) out.push(T('pl.discord-embeds.lim.optionLabel', 'Select {i} option {j} label is {n}/{max}', { i: i + 1, j: j + 1, n: len(o.label), max: LIMITS.optionLabel }));
          if (len(o.description) > LIMITS.optionDescription) out.push(T('pl.discord-embeds.lim.optionDescription', 'Select {i} option {j} description is {n}/{max}', { i: i + 1, j: j + 1, n: len(o.description), max: LIMITS.optionDescription }));
        });
      });
      return out;
    }
    /**
     * What the limits look like once the TOKENS ARE FILLED IN.
     *
     * Everything above measures the template as typed, where `{onlineList}` is thirteen characters.
     * On a full server it is around two thousand, so an embed that is comfortably legal while you
     * write it is over the limit the moment it goes out — the one thing about these fields that
     * cannot be seen by looking at them.
     *
     * These are NOTICES, not problems: they never block a save. The backend trims rather than fails,
     * so the embed still posts; this is what tells you it is going to be cut, while you can still
     * decide to shorten it yourself. The numbers come from the same live samples the preview draws
     * with, so they are this server's real values, not invented ones.
     */
    function limitNotices() {
      var out = [];
      var grew = function (raw) { var a = String(raw || ''); var b = rs(a); return b.length !== a.length ? b.length : 0; };
      var check = function (raw, cap, what) {
        var n = grew(raw);
        if (n > cap) out.push(T('pl.discord-embeds.lim.grew', '{what} fits now, but live data makes it {n}/{max}; it will be trimmed.', { what: what, n: n, max: cap }));
      };
      check(model.title, LIMITS.title, T('pl.discord-embeds.part.title', 'Title'));
      check(model.description, LIMITS.description, T('pl.discord-embeds.part.description', 'Description'));
      check(model.content, LIMITS.content, T('pl.discord-embeds.part.content', 'Message text'));
      (model.fields || []).forEach(function (f, i) {
        check(f.name, LIMITS.fieldName, T('pl.discord-embeds.part.fieldName', 'Field {i} name', { i: i + 1 }));
        check(f.value, LIMITS.fieldValue, T('pl.discord-embeds.part.fieldValue', 'Field {i} value', { i: i + 1 }));
      });
      (model.buttons || []).forEach(function (b, i) { check(b.label, LIMITS.buttonLabel, T('pl.discord-embeds.part.buttonLabel', 'Button {i} label', { i: i + 1 })); });
      // And the 6000 across the whole message, which is the one that bites without any single field
      // looking wrong.
      var chars = function (e) {
        if (!e) return 0;
        var l = function (x) { return rs(String(x || '')).length; };
        return l(e.title) + l(e.description) + l((e.footer || {}).text) + l((e.author || {}).name)
          + (Array.isArray(e.fields) ? e.fields.reduce(function (a, f) { return a + l(f.name) + l(f.value); }, 0) : 0);
      };
      var total = chars(model) + (model.extraEmbeds || []).reduce(function (a, e) { return a + chars(e); }, 0);
      if (total > LIMITS.total) out.push(T('pl.discord-embeds.lim.grewTotal', 'With live data, all embeds total {n}/{max} characters; the message will be trimmed.', { n: total, max: LIMITS.total }));
      return out;
    }

    var limitBox = h('div', { class: 'ee-limits' });
    function renderLimits() {
      var probs = limitProblems();
      var notes = [];
      // A notice is worked out from live sample values, so it must never take the editor down with
      // it if one of them is missing.
      try { notes = limitNotices(); } catch (e) { notes = []; }
      limitBox.innerHTML = '';
      limitBox.className = 'ee-limits' + (probs.length ? ' bad' : (notes.length ? ' warn' : ''));
      probs.forEach(function (p) { limitBox.appendChild(h('div', {}, '⚠ ' + p)); });
      notes.forEach(function (p) { limitBox.appendChild(h('div', { class: 'ee-lim-note' }, '✂ ' + p)); });
    }

    // ── the editor form ─────────────────────────────────────────────────────────
    var preview = h('div', { class: 'ee-embed' });
    var pvContent = h('div', { class: 'ee-pv-content' });
    var pvExtra = h('div', { class: 'ee-pv-extra' });
    var pvBtns = h('div', { class: 'ee-pv-btns' });
    var form = h('div', { class: 'ee-col' });
    function sec(title, body, open) { return h('details', { class: 'ee-sec', open: open ? true : false }, [h('summary', {}, title), h('div', { class: 'ee-body' }, body)]); }

    form.appendChild(limitBox);
    form.appendChild(sec(T('pl.discord-embeds.sec.messageText', 'Message text (above the embed)'), [
      field(T('pl.discord-embeds.f.text', 'Text'), function () { return model.content; }, function (v) { model.content = v; changed(); },
        { type: 'textarea', rows: 2, md: true, max: LIMITS.content, ph: T('pl.discord-embeds.ph.content', 'Optional — only mentions HERE actually ping.') }),
    ]));
    form.appendChild(sec(T('pl.discord-embeds.sec.content', 'Content'), [
      field(T('pl.discord-embeds.f.title', 'Title'), function () { return model.title; }, function (v) { model.title = v; changed(); }, { type: 'textline', md: true, max: LIMITS.title, ph: T('pl.discord-embeds.ph.title', 'Embed title') }),
      field(T('pl.discord-embeds.f.titleUrl', 'Title URL'), function () { return model.url; }, function (v) { model.url = v; changed(); }, { insert: true, ph: 'https://…' }),
      field(T('pl.discord-embeds.f.description', 'Description'), function () { return model.description; }, function (v) { model.description = v; changed(); }, { type: 'textarea', md: true, max: LIMITS.description, ph: T('pl.discord-embeds.ph.description', 'Supports **markdown**') }),
      h('label', { class: 'ee-f' }, [h('span', {}, T('pl.discord-embeds.f.colour', 'Colour')), h('input', { type: 'color', value: model.color, oninput: function (e) { model.color = e.target.value; changed(); } })]),
    ], true));
    form.appendChild(sec(T('pl.discord-embeds.sec.author', 'Author'), [
      field(T('pl.discord-embeds.f.name', 'Name'), function () { return model.author.name; }, function (v) { model.author.name = v; changed(); }, { type: 'textline', insert: true, max: LIMITS.author }),
      field(T('pl.discord-embeds.f.url', 'URL'), function () { return model.author.url; }, function (v) { model.author.url = v; changed(); }, { insert: true }),
      field(T('pl.discord-embeds.f.iconUrl', 'Icon URL'), function () { return model.author.icon_url; }, function (v) { model.author.icon_url = v; changed(); }, { insert: true, image: true }),
    ]));
    form.appendChild(sec(T('pl.discord-embeds.sec.images', 'Images'), [
      field(T('pl.discord-embeds.f.thumbnailUrl', 'Thumbnail URL'), function () { return model.thumbnail.url; }, function (v) { model.thumbnail.url = v; changed(); }, { insert: true, image: true }),
      field(T('pl.discord-embeds.f.imageUrl', 'Image URL'), function () { return model.image.url; }, function (v) { model.image.url = v; changed(); }, { insert: true, image: true }),
    ]));
    // The footer is not editable, on ANY embed, and saying so is the whole point of this section.
    //
    // The manager stamps its branded footer and a timestamp on every embed as it goes out — its own
    // and every one a plugin sends. A footer typed here was overwritten a moment later: the field
    // looked like it worked, the preview even showed it, and Discord never did. It used to be worse
    // than that — the same field DID survive on embeds this plugin sent, so whether it worked
    // depended on which screen you were on, with nothing telling you which. Branding applies
    // everywhere now, and the field is gone everywhere with it.
    //
    // The preview still draws the footer, because that IS what Discord will show.
    form.appendChild(sec(T('pl.discord-embeds.sec.footer', 'Footer'), [
      h('p', { class: 'ee-note' },
        T('pl.discord-embeds.footer.note',
          'Footer and timestamp come from your bot’s branding, on every embed. Change them in {where} (Premium).',
          { where: T('nav.settings', 'Settings') + ' → ' + T('setthing.discord-bot', 'Discord bot') + ' → ' + T('cfg.Discord.Branding.Name', 'Footer name') })),
    ]));

    var fieldsBox = h('div', {});
    function renderFields() {
      fieldsBox.innerHTML = '';
      model.fields.forEach(function (f, i) {
        fieldsBox.appendChild(h('div', { class: 'ee-item' }, [
          h('div', { class: 'ee-itemhead' }, [
            h('b', {}, T('pl.discord-embeds.item.field', 'Field {i}', { i: i + 1 })),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.moveUp', 'Move up'), onclick: function () { if (i > 0) { model.fields.splice(i - 1, 0, model.fields.splice(i, 1)[0]); renderFields(); changed(); } } }, '↑'),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.moveDown', 'Move down'), onclick: function () { if (i < model.fields.length - 1) { model.fields.splice(i + 1, 0, model.fields.splice(i, 1)[0]); renderFields(); changed(); } } }, '↓'),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.duplicate', 'Duplicate'), onclick: function () { model.fields.splice(i + 1, 0, clone(f)); renderFields(); changed(); } }, '⧉'),
            h('button', { class: 'ee-mini danger', type: 'button', title: T('pl.discord-embeds.tip.remove', 'Remove'), onclick: function () { model.fields.splice(i, 1); renderFields(); changed(); } }, '✕'),
          ]),
          field(T('pl.discord-embeds.f.name', 'Name'), function () { return f.name; }, function (v) { f.name = v; changed(); }, { type: 'textline', md: true, max: LIMITS.fieldName }),
          field(T('pl.discord-embeds.f.value', 'Value'), function () { return f.value; }, function (v) { f.value = v; changed(); }, { type: 'textarea', rows: 2, md: true, max: LIMITS.fieldValue }),
          h('label', { class: 'ee-chk' }, [(function () { var c = h('input', { type: 'checkbox', onchange: function (e) { f.inline = e.target.checked; changed(); } }); c.checked = !!f.inline; return c; })(), T('pl.discord-embeds.f.inline', 'Inline')]),
        ]));
      });
      if (!model.fields.length) fieldsBox.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.empty.fields', 'No fields yet.')));
    }
    renderFields();
    form.appendChild(sec(T('pl.discord-embeds.sec.fields', 'Fields'), [fieldsBox, h('button', { class: 'ee-btn add', type: 'button', onclick: function () { if (model.fields.length < LIMITS.fields) { model.fields.push({ name: '', value: '', inline: false }); renderFields(); changed(); } } }, T('pl.discord-embeds.btn.addField', '+ Add field'))]));

    var btnBox = h('div', {});
    function renderBtns() {
      btnBox.innerHTML = '';
      model.buttons.forEach(function (b, i) {
        btnBox.appendChild(h('div', { class: 'ee-item' }, [
          h('div', { class: 'ee-itemhead' }, [
            h('b', {}, T('pl.discord-embeds.item.button', 'Button {i}', { i: i + 1 })),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.moveLeft', 'Move left'), onclick: function () { if (i > 0) { model.buttons.splice(i - 1, 0, model.buttons.splice(i, 1)[0]); renderBtns(); changed(); } } }, '←'),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.moveRight', 'Move right'), onclick: function () { if (i < model.buttons.length - 1) { model.buttons.splice(i + 1, 0, model.buttons.splice(i, 1)[0]); renderBtns(); changed(); } } }, '→'),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.duplicate', 'Duplicate'), onclick: function () { model.buttons.splice(i + 1, 0, clone(b)); renderBtns(); changed(); } }, '⧉'),
            h('button', { class: 'ee-mini danger', type: 'button', title: T('pl.discord-embeds.tip.remove', 'Remove'), onclick: function () { model.buttons.splice(i, 1); renderBtns(); changed(); } }, '✕'),
          ]),
          field(T('pl.discord-embeds.f.label', 'Label'), function () { return b.label; }, function (v) { b.label = v; changed(); }, { insert: true, max: LIMITS.buttonLabel }),
          field(T('pl.discord-embeds.f.style', 'Style'), function () { return b.style || '1'; }, function (v) { b.style = v; renderBtns(); changed(); }, { type: 'select', options: styles() }),
          field(String(b.style) === '5' ? T('pl.discord-embeds.f.url', 'URL') : T('pl.discord-embeds.f.customId', 'Custom id'),
            function () { return String(b.style) === '5' ? b.url : b.custom_id; },
            function (v) { if (String(b.style) === '5') b.url = v; else b.custom_id = v; changed(); }),
          field(T('pl.discord-embeds.f.emoji', 'Emoji'), function () { return b.emoji; }, function (v) { b.emoji = v; changed(); }, { insert: true }),
        ]));
      });
      if (!model.buttons.length) btnBox.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.empty.buttons', 'No buttons yet.')));
    }
    renderBtns();
    form.appendChild(sec(T('pl.discord-embeds.sec.buttons', 'Buttons'), [btnBox, h('button', { class: 'ee-btn add', type: 'button', onclick: function () { if (model.buttons.length < 25) { model.buttons.push({ label: 'Button', style: '1', custom_id: '', url: '', emoji: '' }); renderBtns(); changed(); } } }, T('pl.discord-embeds.btn.addButton', '+ Add button'))]));

    // ── undo / redo ─────────────────────────────────────────────────────────────
    // Snapshots of the model, not of the DOM: setValue already rebuilds the whole editor, so
    // restoring one is just handing it back. Coalesced — one keystroke per undo step would make
    // Ctrl+Z useless in a textarea.
    // Carried across a rebuild (see the handle below); a fresh editor starts with its first state on
    // the stack, so the very first edit can be undone too. It could not: the stack held only states
    // AFTER an edit, and the one the editor opened with was never restorable.
    var carried = opts._carry || null;
    var undoStack = (carried && Array.isArray(carried.undo)) ? carried.undo : [JSON.stringify(model)];
    var redoStack = (carried && Array.isArray(carried.redo)) ? carried.redo : [];
    var undoTimer = null, undoBusy = false;
    var UNDO_MAX = 60;
    function pushUndo() {
      if (undoBusy) return;                       // don't record the change an undo itself made
      clearTimeout(undoTimer);
      undoTimer = setTimeout(function () {
        var snap = JSON.stringify(model);
        if (undoStack.length && undoStack[undoStack.length - 1] === snap) return;
        undoStack.push(snap);
        if (undoStack.length > UNDO_MAX) undoStack.shift();
        redoStack.length = 0;                     // a new edit forks the timeline
        syncUndoBtns();
      }, 400);
    }
    function applySnapshot(snap) {
      undoBusy = true;
      try { editor.setValue(JSON.parse(snap)); } finally { undoBusy = false; }
    }
    function doUndo() {
      if (undoStack.length < 2) return;           // the top entry is the current state
      redoStack.push(undoStack.pop());
      applySnapshot(undoStack[undoStack.length - 1]);
    }
    function doRedo() {
      if (!redoStack.length) return;
      var snap = redoStack.pop();
      undoStack.push(snap);
      applySnapshot(snap);
    }
    function syncUndoBtns() {
      if (undoBtn) undoBtn.disabled = undoStack.length < 2;
      if (redoBtn) redoBtn.disabled = !redoStack.length;
    }
    var undoBtn = null, redoBtn = null;

    // ── extra embeds ────────────────────────────────────────────────────────────
    // Discord allows ten embeds in one message. They are kept OUTSIDE the main model shape
    // (`extraEmbeds`), so a plugin that mounts this editor for a single embed is unaffected.
    function renderExtras(box) {
      box.innerHTML = '';
      var list = model.extraEmbeds || (model.extraEmbeds = []);
      list.forEach(function (ex, i) {
        box.appendChild(h('div', { class: 'ee-item' }, [
          h('div', { class: 'ee-itemhead' }, [
            h('b', {}, T('pl.discord-embeds.item.embed', 'Embed {i}', { i: i + 2 })),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.moveUp', 'Move up'), onclick: function () { if (i > 0) { list.splice(i - 1, 0, list.splice(i, 1)[0]); renderExtras(box); changed(); } } }, '↑'),
            h('button', { class: 'ee-mini', type: 'button', title: T('pl.discord-embeds.tip.moveDown', 'Move down'), onclick: function () { if (i < list.length - 1) { list.splice(i + 1, 0, list.splice(i, 1)[0]); renderExtras(box); changed(); } } }, '↓'),
            h('button', { class: 'ee-mini danger', type: 'button', title: T('pl.discord-embeds.tip.remove', 'Remove'), onclick: function () { list.splice(i, 1); renderExtras(box); changed(); } }, '✕'),
          ]),
          field(T('pl.discord-embeds.f.title', 'Title'), function () { return ex.title; }, function (v) { ex.title = v; changed(); }, { type: 'textline', md: true, max: LIMITS.title }),
          field(T('pl.discord-embeds.f.description', 'Description'), function () { return ex.description; }, function (v) { ex.description = v; changed(); }, { type: 'textarea', rows: 3, md: true, max: LIMITS.description }),
          field(T('pl.discord-embeds.f.imageUrl', 'Image URL'), function () { return (ex.image || (ex.image = {})).url; }, function (v) { ex.image.url = v; changed(); }, { insert: true, image: true }),
          h('label', { class: 'ee-f' }, [h('span', {}, T('pl.discord-embeds.f.colour', 'Colour')), h('input', { type: 'color', value: ex.color || '#ff6a1a', oninput: function (e) { ex.color = e.target.value; changed(); } })]),
        ]));
      });
      if (!list.length) box.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.empty.extras', 'Just the one embed. Discord allows up to 10 in a message.')));
    }

    // ── select menus ────────────────────────────────────────────────────────────
    function renderSelects(box) {
      box.innerHTML = '';
      var list = model.selects || (model.selects = []);
      list.forEach(function (sel, i) {
        var optBox = h('div', {});
        function renderOpts() {
          optBox.innerHTML = '';
          (sel.options || (sel.options = [])).forEach(function (o, oi) {
            optBox.appendChild(h('div', { class: 'ee-optrow' }, [
              field(T('pl.discord-embeds.f.label', 'Label'), function () { return o.label; }, function (v) { o.label = v; changed(); }, { insert: true, max: LIMITS.optionLabel }),
              field(T('pl.discord-embeds.f.optionValue', 'Value (id)'), function () { return o.value; }, function (v) { o.value = v; changed(); }),
              field(T('pl.discord-embeds.f.description', 'Description'), function () { return o.description; }, function (v) { o.description = v; changed(); }, { type: 'textline', insert: true, max: LIMITS.optionDescription }),
              h('button', { class: 'ee-mini danger', type: 'button', title: T('pl.discord-embeds.tip.removeOption', 'Remove option'), onclick: function () { sel.options.splice(oi, 1); renderOpts(); changed(); } }, '✕'),
            ]));
          });
          if (!sel.options.length) optBox.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.empty.options', 'A menu needs at least one option, or Discord refuses the message.')));
        }
        renderOpts();
        box.appendChild(h('div', { class: 'ee-item' }, [
          h('div', { class: 'ee-itemhead' }, [
            h('b', {}, T('pl.discord-embeds.item.menu', 'Menu {i}', { i: i + 1 })),
            h('button', { class: 'ee-mini danger', type: 'button', title: T('pl.discord-embeds.tip.remove', 'Remove'), onclick: function () { list.splice(i, 1); renderSelects(box); changed(); } }, '✕'),
          ]),
          field(T('pl.discord-embeds.f.placeholder', 'Placeholder'), function () { return sel.placeholder; }, function (v) { sel.placeholder = v; changed(); }, { insert: true, max: LIMITS.selectPlaceholder, ph: T('pl.discord-embeds.ph.choose', 'Choose…') }),
          field(T('pl.discord-embeds.f.customId', 'Custom id'), function () { return sel.custom_id; }, function (v) { sel.custom_id = v; changed(); }, { ph: T('pl.discord-embeds.ph.customId', 'another plugin handles this id') }),
          optBox,
          h('button', { class: 'ee-btn add', type: 'button', onclick: function () { if (sel.options.length < 25) { sel.options.push({ label: 'Option', value: '' }); renderOpts(); changed(); } } }, T('pl.discord-embeds.btn.addOption', '+ Add option')),
        ]));
      });
      if (!list.length) box.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.empty.menus', 'No menus. Each takes a whole row; a message has five rows.')));
    }

    var selBox = h('div', {});
    renderSelects(selBox);
    form.appendChild(sec(T('pl.discord-embeds.sec.selects', 'Select menus'), [selBox,
      h('button', { class: 'ee-btn add', type: 'button', onclick: function () {
        if ((model.selects || []).length < 5) { model.selects.push({ placeholder: '', custom_id: '', options: [{ label: 'Option', value: '' }] }); renderSelects(selBox); changed(); }
      } }, T('pl.discord-embeds.btn.addMenu', '+ Add menu'))]));

    var extraBox = h('div', {});
    renderExtras(extraBox);
    form.appendChild(sec(T('pl.discord-embeds.sec.moreEmbeds', 'More embeds'), [extraBox,
      h('button', { class: 'ee-btn add', type: 'button', onclick: function () {
        if ((model.extraEmbeds || []).length < 9) { model.extraEmbeds.push({ title: '', description: '', color: '#ff6a1a', image: { url: '' } }); renderExtras(extraBox); changed(); }
      } }, T('pl.discord-embeds.btn.addEmbed', '+ Add another embed'))]));

    // ── preview ─────────────────────────────────────────────────────────────────
    // Discord groups CONSECUTIVE inline fields into rows of up to three, and a row shares its width
    // between however many it holds — two inline fields are two half-width columns, not two thirds
    // of a row with a gap where the third would be. A non-inline field breaks the run and takes a
    // row to itself.
    //
    // One function, because the main embed and the extra embeds must lay out identically: two copies
    // of this rule would disagree the first time one of them was corrected.
    function fieldGrid(fields) {
      var grid = h('div', { class: 'ee-fields' });
      var rows = [];
      var run = null;
      (fields || []).forEach(function (f) {
        if (!f.inline) { rows.push([f]); run = null; return; }
        if (!run || run.length >= 3) { run = []; rows.push(run); }
        run.push(f);
      });
      rows.forEach(function (r) {
        var rowEl = h('div', { class: 'ee-frow' });
        rowEl.style.gridTemplateColumns = 'repeat(' + r.length + ', 1fr)';
        r.forEach(function (f) {
          rowEl.appendChild(h('div', { class: 'ee-field' }, [
            h('b', { html: mdToHtml(rs(f.name)) || '​' }),
            h('span', { html: mdToHtml(rs(f.value)) || '​' }),
          ]));
        });
        grid.appendChild(rowEl);
      });
      return grid;
    }

    function renderPreview() {
      pvContent.innerHTML = model.content ? mdToHtml(rs(model.content)) : '';
      pvContent.style.display = model.content ? '' : 'none';
      preview.style.borderLeftColor = model.color || '#ff6a1a';
      var main = h('div', { class: 'ee-main' });
      if (model.author.name) main.appendChild(h('div', { class: 'ee-author' }, [model.author.icon_url ? h('img', { src: model.author.icon_url, onerror: function () { this.style.display = 'none'; } }) : null, rs(model.author.name)]));
      if (model.title) main.appendChild(h('div', { class: 'ee-title' + (model.url ? '' : ' plain'), html: mdToHtml(rs(model.title)) }));
      if (model.description) main.appendChild(h('div', { class: 'ee-desc', html: mdToHtml(rs(model.description)) }));
      if (model.fields.length) main.appendChild(fieldGrid(model.fields));
      if (model.image.url) main.appendChild(h('div', { class: 'ee-img' }, h('img', { src: model.image.url, onerror: function () { this.style.display = 'none'; } })));
      // Discord stamps the branded footer and a timestamp on EVERY embed as it goes out, so the
      // preview shows them unconditionally. It used to draw them only when the model happened to
      // carry a footer, which is why the same built-in embed showed one here and not there — the
      // preview was describing the model instead of describing the message.
      var pvFoot = (model.footer.text || env.brandFooter.text || '');
      var pvIcon = (model.footer.icon_url || env.brandFooter.icon_url || '');
      // The time is one value: on a phone the footer wraps BETWEEN footer text and time, never
      // inside "10:12:55 AM" (the render rig's line-break rule).
      main.appendChild(h('div', { class: 'ee-footer' }, [
        pvIcon ? h('img', { src: pvIcon, onerror: function () { this.style.display = 'none'; } }) : null,
        pvFoot ? h('span', { class: 'ee-foot-text' }, rs(pvFoot) + ' •') : null,
        h('span', { class: 'ee-foot-time' }, new Date().toLocaleString(SSA.lang())),
      ]));
      preview.innerHTML = '';
      preview.appendChild(main);
      if (model.thumbnail.url) preview.appendChild(h('div', { class: 'ee-thumb' }, h('img', { src: model.thumbnail.url, onerror: function () { this.style.display = 'none'; } })));
      // Extra embeds render as smaller cards under the first — enough to see their order and
      // colours, which is what goes wrong once there is more than one.
      pvExtra.innerHTML = '';
      // An extra embed can carry MORE than the four things its editor offers: adopting an existing
      // multi-embed message with /fetch brings its author and fields along, and they are sent. The
      // preview draws them for the same reason it draws the footer — it is supposed to show the
      // message, not the subset of the message this editor happens to have inputs for.
      (model.extraEmbeds || []).forEach(function (ex) {
        var card = h('div', { class: 'ee-embed ee-embed-x' });
        card.style.borderLeftColor = ex.color || '#ff6a1a';
        var inner = h('div', { class: 'ee-main' });
        if (ex.author && ex.author.name) {
          inner.appendChild(h('div', { class: 'ee-author' }, [
            ex.author.icon_url ? h('img', { src: ex.author.icon_url, onerror: function () { this.style.display = 'none'; } }) : null,
            rs(ex.author.name),
          ]));
        }
        if (ex.title) inner.appendChild(h('div', { class: 'ee-title' + (ex.url ? '' : ' plain'), html: mdToHtml(rs(ex.title)) }));
        if (ex.description) inner.appendChild(h('div', { class: 'ee-desc', html: mdToHtml(rs(ex.description)) }));
        if (Array.isArray(ex.fields) && ex.fields.length) inner.appendChild(fieldGrid(ex.fields));
        if (ex.image && ex.image.url) inner.appendChild(h('div', { class: 'ee-img' }, h('img', { src: ex.image.url, onerror: function () { this.style.display = 'none'; } })));
        card.appendChild(inner);
        if (ex.thumbnail && ex.thumbnail.url) card.appendChild(h('div', { class: 'ee-thumb' }, h('img', { src: ex.thumbnail.url, onerror: function () { this.style.display = 'none'; } })));
        pvExtra.appendChild(card);
      });
      pvBtns.innerHTML = '';
      (model.selects || []).forEach(function (sl) {
        pvBtns.appendChild(h('div', { class: 'ee-pv-sel' }, (sl.placeholder || T('pl.discord-embeds.pv.selectPlaceholder', 'Select an option')) + '  ▾'));
      });
      model.buttons.forEach(function (b) { pvBtns.appendChild(h('button', { class: 'ee-pv-btn s' + (b.style || '1'), type: 'button' }, (b.emoji ? b.emoji + ' ' : '') + (b.label || T('pl.discord-embeds.pv.buttonLabel', 'Button')))); });
    }

    var editorPane = h('div', { class: 'ee-wrap' }, [form, h('div', { class: 'ee-col ee-pv' }, [h('div', { class: 'ee-pvlabel' }, T('pl.discord-embeds.pv.label', 'Preview')), pvContent, preview, pvExtra, pvBtns])]);

    /* ⚠ ONE HANDLE FOR THE LIFE OF THE EDITOR, AND WHAT THE REBUILD MUST CARRY.
     *
     * `setValue` rebuilds the editor from scratch, which is right for the form and was wrong for
     * three things the old closure held and the new one started without:
     *   • WHICH POSTED MESSAGE IS BEING EDITED. "Edit" on a sent message set it and then called
     *     setValue, so the rebuilt editor said "Send to channel" and posted a SECOND copy instead of
     *     updating the first. Loading a message by its link did the same.
     *   • THE UNDO HISTORY. Undo itself goes through setValue, so the first Ctrl+Z emptied both
     *     stacks: Redo never worked and a second Undo did nothing.
     *   • THE HANDLE. Another screen keeps what `mount()` returned; after a rebuild its `problems()`
     *     and `getValue()` answered about the OLD model, so a save checked the limits of a version
     *     that was no longer on the screen.
     * The handle is now kept and re-pointed at each rebuild, and the rest travels in `_carry`. */
    var editor = opts._handle || {};
    editor.getValue = function () { return clone(model); };
    // What Discord would refuse about this message right now. Send and Schedule already checked
    // it; SAVING did not, so an over-long title stored cleanly and the damage only surfaced the
    // next time that embed fired, with nothing connecting it to the edit that caused it.
    editor.problems = function () { return limitProblems(); };
    editor.setValue = function (v) {
      model = Object.assign(defaultModel(), clone(v || {}));
      // A value loaded from outside (a template, a sent message) is a new state on the undo stack;
      // the one Undo itself restores is not.
      if (!undoBusy) {
        var snapV = JSON.stringify(model);
        if (undoStack[undoStack.length - 1] !== snapV) { undoStack.push(snapV); if (undoStack.length > UNDO_MAX) undoStack.shift(); }
        redoStack.length = 0;
      }
      var carry = { editing: (typeof editing !== 'undefined') ? editing : null, undo: undoStack, redo: redoStack,
        channel: (typeof chanSel !== 'undefined' && chanSel) ? chanSel.value : '' };
      container.innerHTML = '';
      buildEditor(container, Object.assign({}, opts, { value: model, _handle: editor, _carry: carry }));
    };
    editor.destroy = function () { container.innerHTML = ''; };

    // Embedded in another plugin: just the editor. Its host owns saving and its own layout.
    //
    // The branding load has to happen HERE too, not only on the standalone path further down. This
    // return used to come first, so Built-in Embeds and Custom Live Embeds — the two tabs that mount
    // the editor this way — never learned the bot's footer and drew one containing nothing but a
    // date. Which is exactly the "sometimes there is a footer, sometimes not" the preview was
    // reported for: the ones that showed it were the kinds whose own sample happened to carry one.
    if (!opts.standalone) {
      container.appendChild(editorPane);
      renderPreview(); renderLimits();
      withBranding(renderPreview);
      return editor;
    }

    // ── standalone: three pages ─────────────────────────────────────────────────
    var chanSel = h('select', {}, [h('option', { value: '' }, T('pl.discord-embeds.send.loadingChannels', 'Loading channels…'))]);
    api('/channels').then(function (list) {
      chanSel.innerHTML = '';
      chanSel.appendChild(h('option', { value: '' }, list && list.length
        ? T('pl.discord-embeds.send.pickChannel', '— pick a channel —')
        : T('pl.discord-embeds.send.noChannels', 'No channels (bot offline?)')));
      (list || []).forEach(function (c) { chanSel.appendChild(h('option', { value: c.id }, '#' + c.name)); });
      // The channel this editor was on before a rebuild, else the one being edited, else the
      // default from Settings. A value the list does not hold is simply not selected.
      var want = (editing && editing.channelId) || (carried && carried.channel) || '';
      if (want) chanSel.value = want;
      else window.eeSettingsLoad().then(function (st) { if (!chanSel.value && st && st.defaultChannelId) chanSel.value = st.defaultChannelId; gateSend(); });
      gateSend();
    }).catch(function (err) {
      // An empty dropdown that failed to load must not read as "there are no channels" — that is a
      // sentence about the DISCORD SERVER, and the truth here is that this could not be asked at
      // all. Without this the box was left on "Loading channels…" forever, on a rejected promise
      // nothing here ever caught.
      chanSel.innerHTML = '';
      chanSel.appendChild(h('option', { value: '' }, T('pl.discord-embeds.send.channelsFailed', 'Could not load channels — {why}', { why: why(err) })));
    });

    var sendStatus = h('span', { class: 'ee-empty' });
    var editing = null;
    var sendBtn = h('button', { class: 'ee-btn primary', type: 'button' }, T('pl.discord-embeds.send.button', 'Send to channel'));
    var newBtn = h('button', { class: 'ee-btn', type: 'button', style: 'display:none' }, T('pl.discord-embeds.send.new', 'New message'));
    var editNote = h('div', { class: 'ee-empty' });
    function setEditing(entry) {
      editing = entry;
      sendBtn.textContent = entry ? T('pl.discord-embeds.send.update', 'Update message') : T('pl.discord-embeds.send.button', 'Send to channel');
      newBtn.style.display = entry ? '' : 'none';
      // Two whole sentences rather than one with an optional tail: a translator needs the channel in
      // the place their own grammar puts it, which is not always the end.
      editNote.textContent = !entry ? ''
        : (entry.channelName
          ? T('pl.discord-embeds.send.editingIn', 'Editing the message posted {when} in #{channel}', { when: new Date(entry.sentAt).toLocaleString(SSA.lang()), channel: entry.channelName })
          : T('pl.discord-embeds.send.editing', 'Editing the message posted {when}', { when: new Date(entry.sentAt).toLocaleString(SSA.lang()) }));
      if (entry && entry.channelId) chanSel.value = entry.channelId;
    }
    newBtn.addEventListener('click', function () { setEditing(null); });
    if (carried && carried.editing) setEditing(carried.editing);
    sendBtn.addEventListener('click', function onSend(ev, asked) {
      var probs = limitProblems();
      if (probs.length) { sendStatus.textContent = T('pl.discord-embeds.send.tooLong', 'Too long: {what}', { what: probs[0] }); return; }   // Discord would reject it anyway
      if (!chanSel.value && !editing) { sendStatus.textContent = T('pl.discord-embeds.send.needChannel', 'Pick a channel first.'); return; }
      // Mentions in the message TEXT really do ping everyone — unlike the same text inside the
      // embed, which never does. One confirm is cheap next to notifying a whole server by accident.
      var ping = /(^|\s)@(everyone|here)\b/.exec(model.content || '');
      if (ping && !asked) {
        ask(T('pl.discord-embeds.send.pingConfirm', 'This will ping @{who} — everyone in the channel gets a notification. Send it?', { who: ping[2] }), T('pl.discord-embeds.send.button', 'Send to channel')).then(function (go) { if (go) onSend(null, true); else sendStatus.textContent = T('pl.discord-embeds.send.cancelled', 'Cancelled.'); });
        return;
      }
      var body = {
        channelId: editing ? editing.channelId : chanSel.value,
        channelName: (chanSel.options[chanSel.selectedIndex] || {}).text || '',
        embed: clone(model), buttons: model.buttons, selects: model.selects || [],
        extraEmbeds: model.extraEmbeds || [], content: model.content || '',
      };
      if (editing) body.messageId = editing.messageId;
      sendStatus.textContent = editing ? T('pl.discord-embeds.send.updating', 'Updating…') : T('pl.discord-embeds.send.sending', 'Sending…');
      api(editing ? '/edit' : '/send', { method: 'POST', body: body }).then(function (r) {
        sendStatus.textContent = (r && r.ok)
          ? (editing ? T('pl.discord-embeds.send.updated', 'Updated ✓') : T('pl.discord-embeds.send.sent', 'Sent ✓'))
          : (r ? T('pl.discord-embeds.failedWhy', 'Failed: {why}', { why: refusal(r) }) : T('pl.discord-embeds.failed', 'Failed'));
      }).catch(function (err) {
        // A rejected request is not the 200-with-refusal `Failed:` above — it never reached Discord
        // at all, and the sentence has to lead with what did NOT happen: nothing was sent or
        // updated, whatever this screen showed a moment ago is still what Discord has.
        sendStatus.textContent = editing
          ? T('pl.discord-embeds.send.notUpdated', 'NOT updated — {why}', { why: why(err) })
          : T('pl.discord-embeds.send.notSent', 'NOT sent — {why}', { why: why(err) });
      });
    });
    // Adopt a message this editor never sent — paste its link (or its id). Right-click a message
    // in Discord → Copy Message Link. Without this, anything posted before this plugin existed, or
    // by another feature, could never be corrected here.
    var loadInp = h('input', { type: 'text', placeholder: T('pl.discord-embeds.ph.messageLink', 'https://discord.com/channels/…  or a message id'), class: 'ee-loadinp' });
    var loadStatus = h('span', { class: 'ee-empty' });
    var loadBtn = h('button', { class: 'ee-btn', type: 'button' }, T('pl.discord-embeds.load.button', 'Load message'));
    loadBtn.addEventListener('click', function () {
      var v = loadInp.value.trim();
      if (!v) { loadStatus.textContent = T('pl.discord-embeds.load.needInput', 'Paste a message link or id.'); return; }
      // A link carries the channel; a bare id needs the channel picked above.
      var m = /channels\/\d+\/(\d+)\/(\d+)/.exec(v);
      var chId = m ? m[1] : chanSel.value;
      var msgId = m ? m[2] : (/^\d+$/.test(v) ? v : '');
      if (!chId || !msgId) {
        loadStatus.textContent = m ? T('pl.discord-embeds.load.badLink', 'Could not read that link.')
          : T('pl.discord-embeds.load.needChannel', 'Pick the channel first, or paste the full link.');
        return;
      }
      loadStatus.textContent = T('pl.discord-embeds.loading', 'Loading…');
      api('/fetch' + '?b=' + encodeURIComponent(JSON.stringify({ channelId: chId, messageId: msgId }))).then(function (r) {
        if (!r || !r.ok) { loadStatus.textContent = r ? T('pl.discord-embeds.load.failedWhy', 'Could not load it — {why}', { why: refusal(r) }) : T('pl.discord-embeds.load.failed', 'Could not load it.'); return; }
        loadStatus.textContent = T('pl.discord-embeds.load.loaded', 'Loaded — editing it now.');
        setEditing({ messageId: r.messageId, channelId: r.channelId, channelName: '', sentAt: r.sentAt, title: r.embed.title || '' });
        gateSend();
        var v2 = r.embed; v2.content = r.content || '';
        editor.setValue(v2);
      }).catch(function (err) { loadStatus.textContent = T('pl.discord-embeds.load.failedWhy', 'Could not load it — {why}', { why: why(err) }); });
    });

    undoBtn = h('button', { class: 'ee-btn', type: 'button', title: T('pl.discord-embeds.tip.undo', 'Undo (Ctrl+Z)'), onclick: doUndo }, '↶ ' + T('pl.discord-embeds.btn.undo', 'Undo'));
    redoBtn = h('button', { class: 'ee-btn', type: 'button', title: T('pl.discord-embeds.tip.redo', 'Redo (Ctrl+Shift+Z)'), onclick: doRedo }, '↷ ' + T('pl.discord-embeds.btn.redo', 'Redo'));
    syncUndoBtns();
    // Ctrl+Z inside a textarea is the browser's own undo, which only knows about that one box —
    // ours restores the whole embed, so it takes over.
    container.addEventListener('keydown', function (e) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      var k = String(e.key || '').toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); doRedo(); }
    });

    // Scheduling. Kept next to Send because it is the same decision — now, or later.
    var whenInp = h('input', { type: 'datetime-local', class: 'ee-loadinp' });
    var schedStatus = h('span', { class: 'ee-empty' });
    var schedBtn = h('button', { class: 'ee-btn', type: 'button' }, T('pl.discord-embeds.sched.button', 'Schedule'));
    schedBtn.addEventListener('click', function onSched(ev, asked) {
      var probs = limitProblems();
      if (probs.length) { schedStatus.textContent = T('pl.discord-embeds.send.tooLong', 'Too long: {what}', { what: probs[0] }); return; }
      if (!chanSel.value) { schedStatus.textContent = T('pl.discord-embeds.send.needChannel', 'Pick a channel first.'); return; }
      if (!whenInp.value) { schedStatus.textContent = T('pl.discord-embeds.sched.needTime', 'Pick a date and time.'); return; }
      var at = new Date(whenInp.value).getTime();
      if (!at || isNaN(at)) { schedStatus.textContent = T('pl.discord-embeds.sched.badTime', 'That time is not valid.'); return; }
      // The same question Send asks: a booked @everyone pings the whole channel just the same.
      var ping = /(^|\s)@(everyone|here)\b/.exec(model.content || '');
      if (ping && !asked) {
        ask(T('pl.discord-embeds.send.pingConfirm', 'This will ping @{who} — everyone in the channel gets a notification. Send it?', { who: ping[2] }), T('pl.discord-embeds.sched.button', 'Schedule')).then(function (go) { if (go) onSched(null, true); else schedStatus.textContent = T('pl.discord-embeds.send.cancelled', 'Cancelled.'); });
        return;
      }
      schedStatus.textContent = T('pl.discord-embeds.sched.scheduling', 'Scheduling…');
      api('/scheduled', { method: 'POST', body: {
        channelId: chanSel.value, channelName: (chanSel.options[chanSel.selectedIndex] || {}).text || '',
        at: at, embed: clone(model), extraEmbeds: model.extraEmbeds || [],
        buttons: model.buttons, selects: model.selects || [], content: model.content || '',
      } }).then(function (r) {
        schedStatus.textContent = (r && r.ok) ? T('pl.discord-embeds.sched.done', 'Scheduled ✓')
          : (r ? T('pl.discord-embeds.failedWhy', 'Failed: {why}', { why: refusal(r) }) : T('pl.discord-embeds.failed', 'Failed'));
        if (r && r.ok) loadScheduled();
      }).catch(function (err) { schedStatus.textContent = T('pl.discord-embeds.sched.notScheduled', 'NOT scheduled — {why}', { why: why(err) }); });
    });

    // Send and Load are disabled with their reason while nothing can go out (switched off, no bot) or no
    // channel is picked; the status poll and the channel box keep it current.
    function gateSend() {
      var block = window.eeSendBlock ? window.eeSendBlock() : '';
      window.eeGate(sendBtn, block || (!editing && !chanSel.value ? T('pl.discord-embeds.send.needChannel', 'Pick a channel first.') : ''));
      window.eeGate(loadBtn, block);
    }
    chanSel.addEventListener('change', gateSend);
    newBtn.addEventListener('click', gateSend);
    if (window.eeOnStatus) window.eeOnStatus(sendBtn, gateSend);
    form.appendChild(sec(T('pl.discord-embeds.sec.send', 'Send'), [
      h('label', { class: 'ee-f' }, [h('span', {}, T('pl.discord-embeds.f.channel', 'Channel')), chanSel]),
      h('div', { class: 'ee-actions' }, [sendBtn, newBtn, sendStatus]),
      editNote,
      h('div', { class: 'ee-loadrow' }, [whenInp, schedBtn, schedStatus]),
      h('div', { class: 'ee-loadrow' }, [loadInp, loadBtn, loadStatus]),
      h('div', { class: 'ee-actions' }, [undoBtn, redoBtn]),
    ], true));

    // Templates — its own page. A searchable, paged table with ticks: templates accumulate the way
    // saved files do, and are found by a name somebody half remembers.
    var tplPane = h('div', { class: 'ee-page' });
    var tplData = {};
    var tplTable = null, tplBulk = null;
    // Where a failed load of this page's own list goes. Without this the pane sat on whatever it
    // last showed — nothing, on the first visit — with no way back short of reloading the whole
    // panel, because a rejected `api('/templates')` had nothing downstream of it to catch it.
    function tplLoadFailed(err) {
      tplPane.innerHTML = '';
      var retry = h('button', { type: 'button', class: 'ee-btn', onclick: loadTpls }, T('pl.discord-embeds.tryAgain', 'Try again'));
      tplPane.appendChild(h('div', { class: 'ee-empty' }, [
        document.createTextNode(T('pl.discord-embeds.listFailed', 'This list could not load — {why} ', { why: why(err) })),
        retry,
      ]));
    }
    function tplRows() { return Object.keys(tplData).sort(function (a, b) { return a.localeCompare(b); }).map(function (n) { return { name: n, data: tplData[n] || {} }; }); }
    function tplText(r) { return r.name + ' ' + ((r.data && r.data.title) || ''); }
    function drawTpls() {
      tplPane.innerHTML = '';
      tplBulk = window.eeBulk({
        idOf: function (r) { return r.name; },
        shown: function () { return window.eeShown(tplRows(), tplTable, tplText); },
        onChange: function () { if (tplTable) tplTable.refresh(); },
        actions: [{ label: T('pl.discord-embeds.bulk.delete', 'Delete ticked'), danger: true, run: function (names) {
          return ask(T('pl.discord-embeds.tpl.deleteManyConfirm', 'Delete {n} templates?', { n: names.length }), T('pl.discord-embeds.bulk.delete', 'Delete ticked')).then(function (ok) { if (!ok) return false;
          return api('/templates/delete', { method: 'POST', body: { names: names } }).then(loadTpls)
            .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.notDeleted', 'NOT deleted — {why}', { why: why(err) }), 'error'); } catch (e) {} return false; }); });
        } }],
      });
      var saveBtn = h('button', { class: 'ee-btn primary', type: 'button', onclick: function () {
        askText(T('pl.discord-embeds.tpl.savePrompt', 'Save the current embed as:'), '').then(function (n) { if (!n || !n.trim()) return;
        api('/templates', { method: 'POST', body: { name: n.trim(), data: clone(model) } }).then(loadTpls)
          .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.notSaved', 'NOT saved — {why}', { why: why(err) }), 'error'); } catch (e) {} }); });
      } }, T('pl.discord-embeds.tpl.saveCurrent', 'Save current embed'));
      tplTable = SSA.table({
        columns: [
          tplBulk.column(),
          { key: 'name', label: T('pl.discord-embeds.f.name', 'Name'), title: true, sort: true, sortVal: function (r) { return r.name.toLowerCase(); }, render: function (r) { return h('b', {}, r.name); } },
          { key: 'title', label: T('pl.discord-embeds.f.title', 'Title'), render: function (r) { return h('span', { class: 'ee-hmeta' }, (r.data && r.data.title) || T('pl.discord-embeds.noTitle', '(no title)')); } },
          { key: 'act', label: '', tdClass: 'ee-rowacts', render: function (r) {
            return h('span', { class: 'ee-rowbtns' }, [
              h('button', { class: 'ee-btn xs', type: 'button', onclick: function () { editor.setValue(r.data); } }, T('pl.discord-embeds.tpl.load', 'Load')),
              h('button', { class: 'ee-btn xs danger', type: 'button', title: T('pl.discord-embeds.tip.remove', 'Remove'), onclick: function () {
                // The quotes are ESCAPED rather than typed: a bare `"` inside the fallback is a string
                // the locale reader cannot see whole, and its value rules then go quiet on this key.
                ask(T('pl.discord-embeds.tpl.deleteConfirm', 'Delete \"{name}\"?', { name: r.name }), T('pl.discord-embeds.tip.remove', 'Remove')).then(function (ok) { if (!ok) return;
                api('/templates/delete', { method: 'POST', body: { name: r.name } }).then(loadTpls)
                  .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.notDeleted', 'NOT deleted — {why}', { why: why(err) }), 'error'); } catch (e) {} }); });
              } }, '✕'),
            ]);
          } },
        ],
        rows: tplRows,
        search: tplText,
        searchPlaceholder: T('pl.discord-embeds.tpl.search', 'Search templates…'),
        pageSize: 25,
        sort: { key: 'name', dir: 'asc' },
        // The page this sends somebody to is one of this editor's own three, named from the same key
        // the tab strip draws itself from — so it cannot drift from what is on the button.
        empty: T('pl.discord-embeds.tpl.none', 'No templates yet. Build an embed on the {tab} tab, then save it here.', { tab: T('pl.discord-embeds.page.editor', 'Editor') }),
        toolbar: [saveBtn],
      });
      tplPane.appendChild(tplTable.el);
      tplPane.appendChild(tplBulk.bar);
      // Moving a layout between servers or into another plugin. The editor model is the format.
      tplPane.appendChild(h('details', { class: 'ee-sec' }, [h('summary', {}, T('pl.discord-embeds.tpl.json', 'JSON (import / export)')), h('div', { class: 'ee-body' }, (function () {
        var ta = h('textarea', { rows: 8, style: 'width:100%' });
        return [ta, h('div', { class: 'ee-actions' }, [
          h('button', { class: 'ee-btn', type: 'button', onclick: function () { ta.value = JSON.stringify(clone(model), null, 2); } }, T('pl.discord-embeds.tpl.export', 'Export current')),
          // `SSA.toast`, not `alert()`: the parser's own message names the character it stopped at.
          h('button', { class: 'ee-btn', type: 'button', onclick: function () { try { editor.setValue(JSON.parse(ta.value)); SSA.toast(T('pl.discord-embeds.tpl.imported', 'Imported')); } catch (e) { try { SSA.toast(T('pl.discord-embeds.tpl.badJson', 'That is not valid JSON — {why}', { why: (e && e.message ? e.message : T('pl.discord-embeds.tpl.unreadable', 'it could not be read')) }), 'error'); } catch (x) { /* nothing left to try */ } } } }, T('pl.discord-embeds.tpl.import', 'Import')),
        ])];
      })())]));
    }
    function loadTpls() {
      if (!tplTable) { tplPane.innerHTML = ''; tplPane.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.loading', 'Loading…'))); }
      return api('/templates').then(function (t) {
        tplData = (t && typeof t === 'object') ? t : {};
        if (!tplTable || !tplTable.el.isConnected) drawTpls();
        tplBulk.prune(tplRows());
        tplTable.refresh();
      }).catch(function (err) { tplTable = null; tplLoadFailed(err); });
    }

    // Sent messages — its own page: what is booked, then what went out. Both lists are tables with
    // search, pages and ticks, because both only grow.
    var histPane = h('div', { class: 'ee-page' });
    var schedBox = h('div', {});
    var schedData = [];
    var schedTable = null, schedBulk = null;
    function schedText(r) { return (r.title || '') + ' ' + (r.channelName || ''); }
    function drawSched() {
      schedBox.innerHTML = '';
      schedBulk = window.eeBulk({
        idOf: function (r) { return r.id; },
        shown: function () { return window.eeShown(schedData, schedTable, schedText); },
        onChange: function () { if (schedTable) schedTable.refresh(); },
        actions: [{ label: T('pl.discord-embeds.bulk.cancel', 'Cancel ticked'), danger: true, run: function (ids) {
          return ask(T('pl.discord-embeds.sched.cancelManyConfirm', 'Cancel {n} scheduled messages?', { n: ids.length }), T('pl.discord-embeds.bulk.cancel', 'Cancel ticked')).then(function (ok) { if (!ok) return false;
          return api('/scheduled/delete', { method: 'POST', body: { ids: ids } }).then(loadScheduled)
            .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.sched.notCancelled', 'NOT cancelled — {why}', { why: why(err) }), 'error'); } catch (e) {} return false; }); });
        } }],
      });
      schedTable = SSA.table({
        columns: [
          schedBulk.column(),
          { key: 'at', label: T('pl.discord-embeds.col.when', 'When'), sort: true, sortVal: function (r) { return r.at; }, render: function (r) {
            return h('span', { class: 'ee-when' + (r.at <= Date.now() ? ' due' : '') }, new Date(r.at).toLocaleString(SSA.lang()));
          } },
          { key: 'title', label: T('pl.discord-embeds.f.title', 'Title'), render: function (r) { return h('b', {}, r.title || T('pl.discord-embeds.noTitle', '(no title)')); } },
          { key: 'ch', label: T('pl.discord-embeds.f.channel', 'Channel'), render: function (r) { return h('span', { class: 'ee-hmeta' }, window.eeChan(r.channelName) || r.channelId || ''); } },
          { key: 'act', label: '', tdClass: 'ee-rowacts', render: function (r) {
            return h('span', { class: 'ee-rowbtns' }, [
              h('button', { class: 'ee-btn xs', type: 'button', title: T('pl.discord-embeds.tip.copyIntoEditor', 'Load a copy into the editor'),
                onclick: function () { setEditing(null); editor.setValue((r.data && r.data.embed) || {}); } }, T('pl.discord-embeds.btn.copy', 'Copy')),
              h('button', { class: 'ee-btn xs danger', type: 'button', title: T('pl.discord-embeds.tip.cancelIt', 'Cancel it'),
                onclick: function () {
                  api('/scheduled/delete', { method: 'POST', body: { id: r.id } }).then(loadScheduled)
                    .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.sched.notCancelled', 'NOT cancelled — {why}', { why: why(err) }), 'error'); } catch (e) {} });
                } }, '✕'),
            ]);
          } },
        ],
        rows: function () { return schedData; },
        search: schedText,
        searchPlaceholder: T('pl.discord-embeds.sched.search', 'Search scheduled messages…'),
        pageSize: 10,
        sort: { key: 'at', dir: 'asc' },
        empty: T('pl.discord-embeds.sched.none', 'Nothing is scheduled. Use {button} on the {tab} tab.', { button: T('pl.discord-embeds.sched.button', 'Schedule'), tab: T('pl.discord-embeds.page.editor', 'Editor') }),
      });
      schedBox.appendChild(h('div', { class: 'ee-pvlabel' }, T('pl.discord-embeds.sched.waiting', 'Waiting to be sent')));
      schedBox.appendChild(schedTable.el);
      schedBox.appendChild(schedBulk.bar);
    }
    function loadScheduled() {
      return api('/scheduled').then(function (list) {
        schedData = Array.isArray(list) ? list : [];
        if (!schedTable || !schedTable.el.isConnected) drawSched();
        schedBulk.prune(schedData);
        schedTable.refresh();
      }).catch(function (err) {
        // This box sits above the sent list — a failure here must say so on its own rather than
        // leaving whatever it last showed looking like "there is nothing scheduled".
        schedTable = null;
        schedBox.innerHTML = '';
        schedBox.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.sched.loadFailed', 'Could not load scheduled messages — {why}.', { why: why(err) })));
      });
    }
    var histBox = h('div', {});
    var histData = [];
    var histTable = null, histBulk = null;
    function histText(r) { return (r.title || '') + ' ' + (r.channelName || ''); }
    /** Delete each ticked message in Discord, one after another, and say how many went. */
    function deleteMany(entries) {
      var done = 0, failed = [];
      var step = function (i) {
        if (i >= entries.length) return Promise.resolve();
        var e = entries[i];
        return api('/delete', { method: 'POST', body: { channelId: e.channelId, messageId: e.messageId } })
          .then(function (r) { if (r && r.ok === false) failed.push(refusal(r)); else done++; })
          .catch(function (err) { failed.push(why(err)); })
          .then(function () { return step(i + 1); });
      };
      return step(0).then(function () {
        if (editing && entries.some(function (x) { return x.messageId === editing.messageId; })) setEditing(null);
        try {
          SSA.toast(failed.length
            ? T('pl.discord-embeds.hist.deletedSome', 'Deleted {n}; {m} were not: {why}', { n: done, m: failed.length, why: failed[0] })
            : T('pl.discord-embeds.hist.deletedAll', 'Deleted {n} in Discord.', { n: done }), failed.length ? 'error' : undefined);
        } catch (x) { /* toast optional */ }
        return loadHistory();
      });
    }
    function drawHist() {
      histBox.innerHTML = '';
      histBulk = window.eeBulk({
        idOf: function (r) { return r.messageId; },
        shown: function () { return window.eeShown(histData, histTable, histText); },
        onChange: function () { if (histTable) histTable.refresh(); },
        actions: [
          { label: T('pl.discord-embeds.bulk.forget', 'Remove ticked from the list'), run: function (ids) {
            return api('/history/forget', { method: 'POST', body: { messageIds: ids } }).then(loadHistory)
              .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.hist.notCleared', 'NOT cleared — {why}', { why: why(err) }), 'error'); } catch (e) {} return false; });
          } },
          { label: T('pl.discord-embeds.bulk.deleteDiscord', 'Delete ticked in Discord'), danger: true, run: function (ids) {
            return ask(T('pl.discord-embeds.hist.deleteManyConfirm', 'Delete {n} messages in Discord?', { n: ids.length }), T('pl.discord-embeds.bulk.deleteDiscord', 'Delete ticked in Discord')).then(function (ok) { if (!ok) return false;
            var pick = {}; ids.forEach(function (id) { pick[id] = 1; });
            return deleteMany(histData.filter(function (x) { return pick[x.messageId]; })); });
          } },
        ],
      });
      var clearBtn = h('button', { class: 'ee-btn', type: 'button', onclick: function () {
        ask(T('pl.discord-embeds.hist.clearConfirm', 'Clear the list? Messages in Discord are not touched.'), T('pl.discord-embeds.hist.clear', 'Clear list')).then(function (ok) { if (!ok) return;
        api('/history/clear', { method: 'POST', body: {} }).then(loadHistory)
          .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.hist.notCleared', 'NOT cleared — {why}', { why: why(err) }), 'error'); } catch (e) {} }); });
      } }, T('pl.discord-embeds.hist.clear', 'Clear list'));
      histTable = SSA.table({
        columns: [
          histBulk.column(),
          { key: 'at', label: T('pl.discord-embeds.col.when', 'When'), sort: true, sortVal: function (r) { return r.editedAt || r.sentAt || 0; }, render: function (r) {
            return h('span', {}, new Date(r.editedAt || r.sentAt).toLocaleString(SSA.lang()) + (r.editedAt ? ' · ' + T('pl.discord-embeds.hist.edited', 'edited') : ''));
          } },
          { key: 'title', label: T('pl.discord-embeds.f.title', 'Title'), render: function (r) { return h('b', {}, r.title || T('pl.discord-embeds.noTitle', '(no title)')); } },
          { key: 'ch', label: T('pl.discord-embeds.f.channel', 'Channel'), render: function (r) { return h('span', { class: 'ee-hmeta' }, window.eeChan(r.channelName) || r.channelId || ''); } },
          { key: 'act', label: '', tdClass: 'ee-rowacts', render: function (r) {
            return h('span', { class: 'ee-rowbtns' }, [
              h('button', { class: 'ee-btn xs', type: 'button', title: T('pl.discord-embeds.tip.editOriginal', 'Load it and update the original in place'),
                onclick: function () { setEditing(r); editor.setValue((r.data && r.data.embed) || {}); } }, T('pl.discord-embeds.btn.edit', 'Edit')),
              h('button', { class: 'ee-btn xs', type: 'button', title: T('pl.discord-embeds.tip.copyLeaving', 'Load a copy, leaving the original alone'),
                onclick: function () { setEditing(null); editor.setValue((r.data && r.data.embed) || {}); } }, T('pl.discord-embeds.btn.copy', 'Copy')),
              h('button', { class: 'ee-btn xs danger', type: 'button', title: T('pl.discord-embeds.tip.deleteInDiscord', 'Delete it in Discord'),
                onclick: function () {
                  ask(T('pl.discord-embeds.hist.deleteConfirm', 'Delete that message in Discord?'), T('pl.discord-embeds.tip.deleteInDiscord', 'Delete it in Discord')).then(function (ok) { if (!ok) return;
                  api('/delete', { method: 'POST', body: { channelId: r.channelId, messageId: r.messageId } })
                    .then(function (res) {
                      // A 200 that itself refuses (`{ok:false}`) is not a deletion: Discord still has
                      // the message, so `editing` stays and the list is not reloaded as if it were gone.
                      if (res && res.ok === false) { try { SSA.toast(T('pl.discord-embeds.notDeleted', 'NOT deleted — {why}', { why: refusal(res) }), 'error'); } catch (e) {} return; }
                      if (editing && editing.messageId === r.messageId) setEditing(null);
                      loadHistory();
                    })
                    .catch(function (err) { try { SSA.toast(T('pl.discord-embeds.notDeleted', 'NOT deleted — {why}', { why: why(err) }), 'error'); } catch (e) {} }); });
                } }, '✕'),
            ]);
          } },
        ],
        rows: function () { return histData; },
        search: histText,
        searchPlaceholder: T('pl.discord-embeds.hist.search', 'Search sent messages…'),
        pageSize: 25,
        sort: { key: 'at', dir: 'desc' },
        empty: T('pl.discord-embeds.hist.none', 'Nothing sent yet.'),
        toolbar: [clearBtn],
      });
      histBox.appendChild(h('div', { class: 'ee-pvlabel' }, T('pl.discord-embeds.page.sent', 'Sent messages')));
      histBox.appendChild(histTable.el);
      histBox.appendChild(histBulk.bar);
    }
    function loadHistory() {
      if (!histTable) { histBox.innerHTML = ''; histBox.appendChild(h('div', { class: 'ee-empty' }, T('pl.discord-embeds.loading', 'Loading…'))); }
      return api('/history').then(function (list) {
        histData = Array.isArray(list) ? list : [];
        if (!histTable || !histTable.el.isConnected) drawHist();
        histBulk.prune(histData);
        histTable.refresh();
      }).catch(function (err) {
        histTable = null;
        histBox.innerHTML = '';
        var retry = h('button', { type: 'button', class: 'ee-btn', onclick: loadHistory }, T('pl.discord-embeds.tryAgain', 'Try again'));
        histBox.appendChild(h('div', { class: 'ee-empty' }, [
          document.createTextNode(T('pl.discord-embeds.listFailed', 'This list could not load — {why} ', { why: why(err) })),
          retry,
        ]));
      });
    }

    var PAGES = [['edit', T('pl.discord-embeds.page.editor', 'Editor'), editorPane],
      ['tpl', T('pl.discord-embeds.page.templates', 'Templates'), tplPane],
      ['hist', T('pl.discord-embeds.page.sent', 'Sent messages'), histPane]];
    var nav = h('div', { class: 'ee-tabs' });
    // Three views of one screen: the panel's tab bar where the manager has it, its segmented control on 7.0.6.
    var seg = (SSA.ui && typeof SSA.ui.tabs === 'function')
      ? SSA.ui.tabs({ label: T('pl.discord-embeds.page.label', 'View'), active: 'edit',
        tabs: PAGES.map(function (p) { return { id: p[0], label: p[1] }; }), onChange: function (v) { go(v); } })
      : (SSA.ui && typeof SSA.ui.segmented === 'function')
      ? SSA.ui.segmented({ label: T('pl.discord-embeds.page.label', 'View'), value: 'edit',
        options: PAGES.map(function (p) { return { value: p[0], label: p[1] }; }), onChange: function (v) { go(v); } })
      : null;
    function go(id) {
      closePop();
      PAGES.forEach(function (p) { p[2].style.display = p[0] === id ? '' : 'none'; });
      if (seg) { if (seg.get() !== id) seg.set(id); }
      else nav.querySelectorAll('.ee-tab').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-p') === id); });
      if (id === 'tpl') loadTpls();
      if (id === 'hist') { loadScheduled(); loadHistory(); }
    }
    if (seg) nav = h('div', { class: 'ee-seg' }, [seg.el]);
    else PAGES.forEach(function (p) {
      nav.appendChild(h('button', { class: 'ee-tab', 'data-p': p[0], type: 'button', onclick: function () { go(p[0]); } }, p[1]));
    });
    container.appendChild(nav);
    histPane.appendChild(schedBox);
    histPane.appendChild(histBox);
    PAGES.forEach(function (p) { container.appendChild(p[2]); });
    go('edit');

    // The bot's footer, for the PREVIEW only. It is no longer written into the model: the manager
    // stamps it at send time on every embed, so storing a copy in the template would just be a stale
    // duplicate that goes wrong the moment the branding changes.
    withBranding(renderPreview);

    renderPreview(); renderLimits();
    return editor;
  }

  (window.EEParts = window.EEParts || {}).editor = {
    give: function (env) {
      env.buildEditor = buildEditor;
    },
    take: function (e) {
      env = e; DOMAINS = env.DOMAINS; LIMITS = env.LIMITS; api = env.api; ask = env.ask; askText = env.askText; clone = env.clone;
      defaultModel = env.defaultModel; domainLabel = env.domainLabel; eeWatchTokens = env.eeWatchTokens;
      esc = env.esc; h = env.h; mdToHtml = env.mdToHtml; refusal = env.refusal; styles = env.styles; why = env.why;
      withBranding = env.withBranding;
    },
  };
})();
