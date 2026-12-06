'use strict';

// Commands & Kits: the {tokens} in every line a player reads, and the live ones read from the game.
// State the entry owns is read and set through `shared`, so there is one copy of it:
// _maxPlayers, worldAt, worldWas.

module.exports = {
  make(host, deps, shared) {
    const {
      chatPrefix, fill, GAME_CLOCK_MS, GAME_EN, gameClock, ledger, onlineCount, pad2, refreshMax, voteVars, wordsFor,
    } = deps;

    // ── context / tokens ────────────────────────────────────────────────────────
    const serverName = () => { try { return (host.server.info() || {}).name || 'the server'; } catch { return 'the server'; } };
    // A server value from the manager's one token registry (`host.data`), so this plugin prints the
    // same {online} as the manager's notices; null when there is none.
    function sharedValue(key) {
      try {
        if (host.data && typeof host.data.value === 'function') {
          const v = host.data.value(key);
          if (v != null && String(v).trim() !== '') return String(v);
        }
      } catch { /* the plugin's own reading, below */ }
      return null;
    }
    function playerLoc(steamId) {
      try {
        const w = host.map.world() || {};
        const list = w.players || w.player || [];
        const p = (Array.isArray(list) ? list : []).find((pl) => String(pl.steamId || pl.steamid || pl.SteamID) === String(steamId));
        if (p) return { x: Math.round(p.x || 0), y: Math.round(p.y || 0), z: Math.round(p.z || 0) };
      } catch { /* not ready */ }
      return null;
    }
    // Where the player stands now, from the running game, else the last save (`playerLoc`). `null`
    // when neither knows; never `{0,0,0}`, which is a real place on the island.
    async function playerLocNow(steamId) {
      try {
        const p = await host.players.live(steamId);
        if (p && p.source === 'live') {
          const x = Number(p.x), y = Number(p.y), z = Number(p.z);
          if (p.x != null && p.y != null && p.z != null && Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
            return { x: Math.round(x), y: Math.round(y), z: Math.round(z) };
          }
        }
      } catch { /* the saved position below */ }
      return playerLoc(steamId);
    }
    const USES_POS = /\{(x|y|z|location)\}/i;
    const sidOf = (pl) => String((pl && (pl.SteamID || pl.steamId || pl.steamid || pl.steam_id || pl.user_id)) || '');
    const nmOf = (pl) => (pl && (pl.PlayerName || pl.name || pl.playerName)) || '';
    function playerName(steamId, fallback) {
      try {
        const list = host.players.online() || [];
        const p = (Array.isArray(list) ? list : []).find((pl) => sidOf(pl) === String(steamId));
        if (p) return nmOf(p) || fallback || '';
      } catch { /* ignore */ }
      return fallback || '';
    }
    // What the game calls this thing, through the manager's one item resolver (never a second prefix
    // strip here). A code it cannot place comes back as itself.
    function prettyCode(code) {
      const c = String(code || '').trim();
      if (!c) return '';
      try { if (host.items && typeof host.items.name === 'function') return host.items.name(c) || c; }
      catch { /* the code itself, below */ }
      return c;
    }
    // minutes → "3d 4h" / "5h 20m" / "12m"; English units when there is no reader (an admin command).
    const fmtDuration = (mins, lang) => {
      mins = Math.max(0, Math.floor(Number(mins) || 0));
      const w = lang ? wordsFor(lang) : GAME_EN;
      const d = Math.floor(mins / 1440), hh = Math.floor((mins % 1440) / 60), mm = mins % 60;
      return d ? fill(w.dh, { d, h: hh }) : hh ? fill(w.hm, { h: hh, m: mm }) : fill(w.m, { m: mm });
    };
    // A language code as `Intl` spells it, for {date} and {time}.
    const intlTag = (lang) => (lang ? String(lang).replace(/-([a-z]{2})$/, (m, r) => '-' + r.toUpperCase()) : undefined);
    const dateIn = (d, lang, time) => {
      try { return time ? d.toLocaleTimeString(intlTag(lang)) : d.toLocaleDateString(intlTag(lang)); }
      catch { return time ? d.toLocaleTimeString() : d.toLocaleDateString(); }
    };

    // SECURITY: a player's name and chat args go into admin commands, so a `#` or a newline could run
    // a second command. Names lose those; args keep only a safe code/number charset.
    const safeName = (s) => String(s == null ? '' : s).replace(/[\r\n\t\0]/g, '').replace(/#/g, '').replace(/\s+/g, ' ').trim().slice(0, 48) || 'player';
    const safeArg = (s) => String(s == null ? '' : s).replace(/[^\w .\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 48);
    const safeSid = (s) => (/^\d{17}$/.test(String(s || '')) ? String(s) : '');

    // Token substitution; a lookup runs only when the template uses it. `extra` freezes values (the
    // position at command time); `extra.lang` is the reader's language, not a token.
    function subst(tpl, name, steamId, ctx, extra) {
      tpl = String(tpl || '');
      const now = new Date();
      const lang = (extra && extra.lang) || null;
      const map = {
        player: safeName(name), name: safeName(name), steamid: safeSid(steamId),
        channel: (ctx && ctx.channel) || '', args: safeArg((ctx && ctx.argString) || ''),
        server: sharedValue('serverName') || serverName(), date: dateIn(now, lang, false), time: dateIn(now, lang, true),
        // The chat prefix, so "type {prefix}daily" stays right when an owner changes it.
        prefix: chatPrefix(),
      };
      // The vote link, the first vote kit's command and the vote kits' names.
      if (/\{(votelink|rewardcmd|rewards)\}/i.test(tpl)) Object.assign(map, voteVars());
      if (/\{(online|maxplayers)\}/i.test(tpl)) {
        refreshMax();
        let on = sharedValue('online') || onlineCount();
        // The welcome line greets a player who is in the game: the count includes them, also when
        // their join has not reached the player list yet.
        if (ctx && ctx.joined && on != null && Number.isFinite(Number(on))) {
          let listed = false;
          try { listed = (host.players.online() || []).some((pl) => sidOf(pl) === String(steamId)); } catch { listed = false; }
          on = Math.max(1, Number(on) + (listed ? 0 : 1));
        }
        const max = sharedValue('max') || shared._maxPlayers;
        map.online = on != null ? on : '?'; map.maxplayers = max != null ? max : '?';
      }
      // The connect address and the manager's version, as the manager's own notices print them.
      if (/\{(address|managerversion)\}/i.test(tpl)) {
        let inf = {};
        try { inf = host.server.info() || {}; } catch { inf = {}; }
        map.address = sharedValue('serverAddress') || (inf.publicIP && inf.connectPort != null ? `${inf.publicIP}:${inf.connectPort}` : UNKNOWN_TOKEN);
        map.managerversion = sharedValue('managerVersion') || (inf.version ? `v${inf.version}` : UNKNOWN_TOKEN);
      }
      // Display only, from the save: every gate and charge goes through `balanceOf`, which asks the
      // game first. {money} = {bank} = the bank account; {cash} is a legacy column, usually NULL.
      // A source that did not answer is `?`, never 0.
      const known = (v) => { const n = num(v); return n == null ? UNKNOWN_TOKEN : n; };
      if (/\{(money|bank|cash|gold)\}/i.test(tpl)) { const f = host.players.finances(steamId); map.money = known(f && f.bank); map.bank = map.money; map.cash = known(f && f.cash); map.gold = known(f && f.gold); }
      if (/\{(fame|kills|deaths|kd|pvpkills|headshots|zombiekills|animalkills|longestkill|distance|lockspicked|fishcaught|playtime|survived)\}/i.test(tpl)
          && !host.players.stats(steamId)) {
        // The whole stat sheet could not be read. Every one of these is unknown, not zero.
        for (const k of ['fame', 'kills', 'deaths', 'kd', 'pvpkills', 'headshots', 'zombiekills', 'animalkills', 'longestkill', 'distance', 'lockspicked', 'fishcaught', 'playtime', 'survived']) map[k] = UNKNOWN_TOKEN;
      } else if (/\{(fame|kills|deaths|kd|pvpkills|headshots|zombiekills|animalkills|longestkill|distance|lockspicked|fishcaught|playtime|survived)\}/i.test(tpl)) {
        // A sheet that was read: a blank column is nothing recorded yet, a real 0.
        const s = host.players.stats(steamId) || {};
        map.fame = s.FamePoints || 0; map.kills = s.Kills || 0; map.deaths = s.Deaths || 0; map.pvpkills = s.PvpKills || 0;
        map.headshots = s.Headshots || 0; map.zombiekills = s.ZombieKills || 0; map.animalkills = s.AnimalKills || 0;
        map.longestkill = Math.round(s.LongestKill || 0); map.distance = Math.round(s.Distance || 0); map.lockspicked = s.LocksPicked || 0; map.fishcaught = s.FishCaught || 0;
        map.kd = Number(s.Deaths) > 0 ? (Number(s.Kills || 0) / Number(s.Deaths)).toFixed(2) : String(s.Kills || 0);
        map.playtime = fmtDuration(s.PlayTime || 0, lang); map.survived = fmtDuration(s.MinutesSurvived || 0, lang);
      }
      // The squad name is `q.name` (lowercase); `memberCount` is the size.
      if (/\{(squad|squadsize)\}/i.test(tpl)) { const q = host.players.squad(steamId) || {}; map.squad = q.name || ''; map.squadsize = q.memberCount || ''; }
      if (/\{(strength|constitution|dexterity|intelligence)\}/i.test(tpl)) { const at = (host.players.skills(steamId) || {}).attributes || {}; map.strength = at.strength != null ? at.strength : ''; map.constitution = at.constitution != null ? at.constitution : ''; map.dexterity = at.dexterity != null ? at.dexterity : ''; map.intelligence = at.intelligence != null ? at.intelligence : ''; }
      // No position is `?`; an action naming one is skipped before this (`runActions`).
      if (/\{(x|y|z|location)\}/i.test(tpl)) {
        const l = (extra && extra.loc) || playerLoc(steamId);
        const has = !!(l && num(l.x) != null && num(l.y) != null);
        map.x = has ? Math.round(num(l.x)) : UNKNOWN_TOKEN; map.y = has ? Math.round(num(l.y)) : UNKNOWN_TOKEN;
        map.z = (has && num(l.z) != null) ? Math.round(num(l.z)) : UNKNOWN_TOKEN;
        map.location = has ? `${map.x}, ${map.y}` : UNKNOWN_TOKEN;
      }
      if (/\{saved_[xyz]\}/i.test(tpl)) {
        const sp = ledger.get('pos:' + steamId, null);
        const has = !!(sp && num(sp.x) != null && num(sp.y) != null && num(sp.z) != null);
        map.saved_x = has ? Math.round(num(sp.x)) : UNKNOWN_TOKEN; map.saved_y = has ? Math.round(num(sp.y)) : UNKNOWN_TOKEN; map.saved_z = has ? Math.round(num(sp.z)) : UNKNOWN_TOKEN;
      }
      if (extra) for (const k of Object.keys(extra)) if (k !== 'loc' && k !== 'lang' && extra[k] != null) map[k.toLowerCase()] = extra[k];
      let out = tpl.replace(/\{arg(\d+)\}/gi, (_, n) => safeArg((ctx && ctx.args && ctx.args[Number(n) - 1]) || ''));
      out = out.replace(/\{(\w+)\}/g, (m, k) => { const key = k.toLowerCase(); return (key in map) ? String(map[key]) : m; });
      return out;
    }

    // ── tokens the running game answers ──────────────────────────────────────
    // Read at send time from the running game, else the save, only when the template names them.
    // A value nobody could read is `?`, never a number: 0 and midnight are real answers.
    const UNKNOWN_TOKEN = '?';
    const LIVE_TOKENS = /\{(ping|health|sector|gametime|temperature|nextrestart|restartin|money|bank|gold|fame)\}/i;
    const usesTok = (tpl, names) => new RegExp('\\{(' + names + ')\\}', 'i').test(tpl);
    const num = (v) => { if (v == null || v === '' || typeof v === 'boolean') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
    // A game hour (0..24, fractional) as "14:05".
    const hhmmOfHour = (h) => { const m = Math.floor(h * 60 + 1e-6) % 1440; return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`; };
    async function worldNow() {
      if (Date.now() - shared.worldAt < GAME_CLOCK_MS) return shared.worldWas;
      let w = null;
      try {
        const f = host.bridge && host.bridge.world;
        if (typeof f === 'function') w = await Promise.resolve(f.call(host.bridge)).catch(() => null);
      } catch { w = null; }
      shared.worldWas = (w && typeof w === 'object') ? w : null;
      shared.worldAt = Date.now();
      return shared.worldWas;
    }
    // The live tokens a template names, each a plain string made here, so safe in an admin command.
    // {ping} is the replicated ping times four (UE compresses it); {health} is the HUD ratio in percent;
    // {sector}, {gametime}, {temperature}, {nextrestart}, {restartin}; {money} {bank} {gold} {fame}
    // when the game sends them, else the saved figure in `subst`.
    async function liveTokens(tpl, steamId, extra) {
      tpl = String(tpl || '');
      const out = {};
      if (!LIVE_TOKENS.test(tpl)) return out;
      let live = null;
      if (steamId && usesTok(tpl, 'ping|health|sector|money|bank|gold|fame')) {
        try { const p = await host.players.live(steamId); if (p && p.source === 'live') live = p; } catch { live = null; }
      }
      if (usesTok(tpl, 'ping')) {
        const raw = live ? num(live.ping) : null;
        out.ping = (raw != null && raw >= 0 && raw <= 255) ? String(Math.round(raw * 4)) : UNKNOWN_TOKEN;
      }
      if (usesTok(tpl, 'health')) {
        const r = live ? num(live.health) : null;
        out.health = (r != null && r >= 0 && r <= 1.05) ? String(Math.round(Math.min(1, r) * 100)) : UNKNOWN_TOKEN;
      }
      if (live) {
        const money = num(live.money), gold = num(live.gold);
        if (money != null) { out.money = String(money); out.bank = String(money); }
        if (gold != null) out.gold = String(gold);
        const fame = num(live.fameRounded) != null ? num(live.fameRounded) : num(live.fame);
        if (fame != null) out.fame = String(Math.round(fame));
      }
      if (usesTok(tpl, 'sector')) {
        let at = (extra && extra.loc) || null;
        if (!at && live && num(live.x) != null && num(live.y) != null) at = { x: num(live.x), y: num(live.y) };
        if (!at && steamId) at = playerLoc(steamId);
        let s = null;
        if (at && num(at.x) != null && num(at.y) != null) {
          try { s = await host.map.sector(num(at.x), num(at.y)); } catch { s = null; }
        }
        const clean = typeof s === 'string' ? s.replace(/[^\w\-]/g, '').slice(0, 8) : '';
        out.sector = clean || UNKNOWN_TOKEN;
      }
      if (usesTok(tpl, 'gametime')) {
        let v = null;
        try { const c = await gameClock(); if (c && !c.unknown && Number.isFinite(c.hour)) v = hhmmOfHour(c.hour); } catch { v = null; }
        if (!v) {
          try { const g = host.stats.gameTime(); if (g && g.Success && /^\d{2}:\d{2}$/.test(String(g.FormattedTime))) v = String(g.FormattedTime); } catch { v = null; }
        }
        out.gametime = v || UNKNOWN_TOKEN;
      }
      if (usesTok(tpl, 'temperature')) {
        let t = null;
        try { const w = await worldNow(); t = w ? num(w.airTemp) : null; } catch { t = null; }
        if (t == null || t < -80 || t > 80) {
          try { const s = host.stats.weather(); t = (s && s.Success) ? num(s.AirTemperature) : null; } catch { t = null; }
        }
        out.temperature = (t != null && t >= -80 && t <= 80) ? String(Math.round(t * 10) / 10) : UNKNOWN_TOKEN;
      }
      if (usesTok(tpl, 'nextrestart|restartin')) {
        let at = null;
        try { at = num((host.server.info() || {}).nextRestartUnix); } catch { at = null; }
        const ms = at != null ? at * 1000 - Date.now() : null;
        const ok = ms != null && ms > 0;
        const d = ok ? new Date(at * 1000) : null;
        out.nextrestart = ok ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : UNKNOWN_TOKEN;
        out.restartin = ok ? fmtDuration(Math.ceil(ms / 60000), extra && extra.lang) : UNKNOWN_TOKEN;
      }
      return out;
    }
    // `subst` with the live tokens first; `lang` is the reader's, absent for an admin command.
    async function substLive(tpl, name, steamId, ctx, extra, lang) {
      if (lang) extra = Object.assign({}, extra || {}, { lang });
      let got = {};
      try { got = await liveTokens(tpl, steamId, extra); } catch { got = {}; }
      return subst(tpl, name, steamId, ctx, Object.assign({}, got, extra || {}));
    }

    // The server's name as {server} prints it, for a line built without `subst`.
    const serverLabel = () => sharedValue('serverName') || serverName();

    return {
      nmOf, playerLoc, playerLocNow, playerName, prettyCode, serverLabel, sidOf, substLive, USES_POS,
    };
  },
};
