'use strict';

// Discord Embeds styler: the tokens each embed kind offers, the per-kind catalogs, the embed kinds, turning a
// captured embed back into a template, and the manager's token registry (host.data) behind them.

module.exports = {
  make(host) {
    // ── token helpers ───────────────────────────────────────────────────────────
    function locText(ctx) {
      const loc = ctx.location || (ctx.locationX != null ? { x: ctx.locationX, y: ctx.locationY, z: ctx.locationZ } : null);
      if (loc && loc.x != null && loc.y != null) return `X=${Math.round(loc.x)} Y=${Math.round(loc.y)} Z=${Math.round(loc.z || 0)}`;
      return ctx.locationText || null;
    }
    function enrich(sid, out) {
      if (!sid) return;
      try { const sq = host.players.squad(sid); if (sq) { out.squad = sq.name || sq.squadName || sq.squad || null; out.squadSize = sq.memberCount != null ? sq.memberCount : (Array.isArray(sq.members) ? sq.members.length : null); } } catch { /* optional */ }
      try {
        const st = host.players.stats(sid);
        if (st) {
          // Every stat field becomes {stat_<Field>} (Kills, Deaths, Headshots, FamePoints, LongestKill, …).
          for (const k of Object.keys(st)) { const v = st[k]; if (typeof v === 'number' || typeof v === 'string') out['stat_' + k] = String(v); }
          out.fame = out.stat_FamePoints != null ? out.stat_FamePoints : (st.fame != null ? st.fame : st.famePoints);
          out.money = out.stat_Money != null ? out.stat_Money : (st.money != null ? st.money : st.account);
          out.playerKills = out.stat_Kills != null ? out.stat_Kills : st.kills;
          out.playerDeaths = out.stat_Deaths != null ? out.stat_Deaths : st.deaths;
        }
      } catch { /* optional */ }
    }
    // Every scalar property of the ctx becomes a token, plus a readable location.
    // Flattened exactly the way the manager's own `tokensFrom()` flattens a context when it OFFERS
    // the tokens: scalars at the top level, plus one level inside an object as `parent.child`.
    //
    // The two have to agree. They did not: the manager offered {location.x}, {location.y} and
    // {location.z} in the picker, the editor let you insert them, and nothing here ever produced a
    // value for them — so they were sent to Discord as the literal text "{location.x}".
    function base(ctx) {
      const m = {};
      const scalar = (v) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
      for (const k of Object.keys(ctx || {})) {
        const v = ctx[k];
        if (v == null) continue;
        if (scalar(v)) { m[k] = String(v); continue; }
        if (typeof v === 'object' && !Array.isArray(v)) {
          for (const k2 of Object.keys(v)) { const v2 = v[k2]; if (v2 != null && scalar(v2)) m[`${k}.${k2}`] = String(v2); }
        }
      }
      // `{location}` stays the readable one-line form; the dotted ones are the raw coordinates.
      const lt = locText(ctx); if (lt) m.location = lt;
      return m;
    }
    const itemName = (code) => (code ? (host.items.name(code) || String(code)) : null);
    /**
     * A KILLER or a VICTIM, which is not an item code and must not be resolved as one: a kill carries a
     * player's name or a spawn class with its instance number (`BP_Guard_Lvl_5_C_2146943462`).
     * `items.actorName()` tells the two apart, the same rule the built-in kill feed uses; a host without
     * it (older than 5.3.0, or a mock) keeps the raw value. A player name comes back untouched.
     */
    const actorName = (n) => {
      const s = (n == null || n === '') ? '' : String(n);
      if (!s) return s;
      try {
        if (host.items && typeof host.items.actorName === 'function') return host.items.actorName(s) || s;
      } catch (e) { /* a resolver that threw must not lose the name */ }
      return s;
    };
    /**
     * The OTHER fields of a kill that can name an actor. An NPC death carries the killer's class a
     * second time as `causeBy` (`BP_Guard_Lvl_2_C_2147320439`), and a suicide carries the victim as
     * `playerName`; both are offered as tokens and both went out raw while `{killerName}` beside them
     * read "Guard (Lvl 2)". A player's name comes back from the resolver untouched.
     */
    function actorTokens(c, m) {
      if (c.causeBy) m.causeBy = actorName(c.causeBy);
      if (c.playerName) m.playerName = actorName(c.playerName);
    }
    function topPlayer() {
      try {
        // `host.leaderboards.all()` answers `{ key: { label, data: [...] } }`, never `{ key: [...] }`.
        // Reading it as an array meant this always returned nothing — and because event data wins
        // over the global catalog in `tokenMapFor`, that nothing OVERWROTE the manager's own correct
        // value. `{topPlayer}` on a styled Server Status read "-" for everyone who turned styling on.
        // Both shapes are accepted so an older manager keeps working.
        const all = host.leaderboards.all(1) || {};
        const cat = Object.keys(all)[0];
        const bucket = cat ? all[cat] : null;
        const rows = Array.isArray(bucket) ? bucket : (bucket && Array.isArray(bucket.data) ? bucket.data : null);
        const row = rows && rows[0];
        if (row) return { name: row.Name || row.name || row.playerName || null, score: row.FormattedValue != null ? row.FormattedValue : (row.value != null ? row.value : null) };
      } catch { /* optional */ }
      return {};
    }
    function lbCategories() {
      try {
        return (host.leaderboards.categories() || []).map((c) => (typeof c === 'string' ? { key: c, label: c } : { key: c.key, label: c.label || c.name || c.key, emoji: c.emoji })).filter((c) => c.key);
      } catch { return []; }
    }

    const T = (t, label, sample) => ({ t: t, label: label, sample: sample });
    const T2 = (t, label, sample, group) => ({ t: t, label: label, sample: sample, group: group });
    const F = (name, token, inline) => ({ name: name, value: '{' + token + '}', inline: inline !== false });
    const TOK = {
      playerName: T('playerName', 'Player name', 'Survivor'), steamId: T('steamId', 'Steam ID', '76561198000000000'),
      playerId: T('playerId', 'Player ID', '12'), location: T('location', 'Location (X Y Z)', 'X=-177569 Y=-161794 Z=1200'),
      squad: T('squad', 'Squad name', 'Wolves'), squadSize: T('squadSize', 'Squad size', '5'),
      fame: T('fame', 'Fame points', '18420'), money: T('money', 'Bank balance', '9500'),
      playerKills: T('playerKills', 'Player total kills', '142'), playerDeaths: T('playerDeaths', 'Player total deaths', '37'),
    };

    // ── per-kind catalogs (feeds are event-driven; live embeds use the ctx the manager now passes) ──
    const CATALOG = {
      login: {
        tokens: [TOK.playerName, TOK.playerId, TOK.steamId, T('ipAddress', 'IP address', '192.0.2.10'), T('isDrone', 'Drone mode', 'false'), TOK.location, TOK.squad, TOK.squadSize, TOK.fame, TOK.money],
        player: true,
        defaults: [F('👤 Player', 'playerName'), F('🆔 Player ID', 'playerId'), F('🎮 Steam ID', 'steamId'), F('🌐 IP', 'ipAddress'), F('📍 Location', 'location', false)],
        resolve: (c) => { const m = base(c); enrich(c.steamId, m); return m; },
      },
      kill: {
        tokens: [T('killerName', 'Killer name', 'Survivor'), T('victimName', 'Victim name', 'Bandit'), T('weapon', 'Weapon (name)', 'M16A4'), T('weaponImage', 'Weapon image URL', 'https://…/Weapon_M16A4__vicinity.png'), T('weaponType', 'Weapon type', 'ranged'), T('distance', 'Distance', '134 m'), T('killerSteamId', 'Killer Steam ID', '76561198000000000'), T('victimSteamId', 'Victim Steam ID', '76561198999999999'), TOK.location, T('squad', "Killer's squad", 'Wolves'), T('fame', "Killer's fame", '18420'), TOK.playerName, TOK.steamId],
        defaults: [F('🔪 Killer', 'killerName'), F('💀 Victim', 'victimName'), F('🔫 Weapon', 'weapon'), F('📏 Distance', 'distance'), F('📍 Location', 'location', false)],
        resolve: (c) => { const m = base(c); if (c.killerName) m.killerName = actorName(c.killerName); if (c.victimName) m.victimName = actorName(c.victimName); if (c.weaponName) { m.weapon = itemName(c.weaponName); m.weaponImage = host.items.image(c.weaponName, 'vicinity') || ''; } if (c.distance != null) m.distance = `${c.distance} m`; actorTokens(c, m); enrich(c.killerSteamId || c.steamId, m); return m; },
      },
      eventkill: {
        tokens: [T('killerName', 'Killer name', 'Survivor'), T('victimName', 'Victim name', 'Bandit'), T('weapon', 'Weapon (name)', 'M16A4'), T('weaponImage', 'Weapon image URL', 'https://…/Weapon_M16A4__vicinity.png'), T('distance', 'Distance', '134 m'), T('killerSteamId', 'Killer Steam ID', '76561198000000000'), T('victimSteamId', 'Victim Steam ID', '76561198999999999'), TOK.location],
        defaults: [F('🔪 Killer', 'killerName'), F('💀 Victim', 'victimName'), F('🔫 Weapon', 'weapon'), F('📏 Distance', 'distance'), F('📍 Location', 'location', false)],
        resolve: (c) => { const m = base(c); if (c.killerName) m.killerName = actorName(c.killerName); if (c.victimName) m.victimName = actorName(c.victimName); if (c.weaponName) { m.weapon = itemName(c.weaponName); m.weaponImage = host.items.image(c.weaponName, 'vicinity') || ''; } if (c.distance != null) m.distance = `${c.distance} m`; actorTokens(c, m); enrich(c.killerSteamId, m); return m; },
      },
      economy: {
        tokens: [TOK.playerName, TOK.steamId, T('type', 'Activity type', 'sell'), T('item', 'Item (name)', 'Bandage'), T('itemImage', 'Item image URL', 'https://…/Bandage.png'), T('itemsList', 'Items (list)', 'Bandage x3 — 500\n7.62mm x60 — 1200'), T('quantity', 'Quantity', '3'), T('amount', 'Amount', '1500'), T('unitPrice', 'Price / item', '500'), T('totalAmount', 'Total credits', '4500'), T('health', 'Item condition', '87'), T('trader', 'Trader', 'Armory (A1)'), T('cardType', 'Card type', 'Gold'), T('beforeCash', 'Cash before', '2000'), T('afterCash', 'Cash after', '500'), T('beforeAccount', 'Account before', '8000'), T('afterAccount', 'Account after', '9500'), T('beforeGold', 'Gold before', '30'), T('afterGold', 'Gold after', '35'), T('beforeTraderFunds', 'Trader funds before', '50000'), T('afterTraderFunds', 'Trader funds after', '48500'), TOK.squad],
        defaults: [F('👤 Player', 'playerName'), F('🎮 Steam ID', 'steamId'), F('📦 Item', 'item'), F('💵 Amount', 'amount')],
        resolve: (c) => { const m = base(c); if (c.item || c.code) { m.item = itemName(c.code || c.item); m.itemImage = host.items.image(c.code || c.item) || ''; } if (Array.isArray(c.items) && c.items.length) m.itemsList = c.items.map((it) => (itemName(it.item || it.Item || it.code) || '?') + ' x' + (it.quantity || 1) + (it.amount != null ? ' — ' + it.amount : (it.Amount != null ? ' — ' + it.Amount : ''))).join('\n'); enrich(c.steamId, m); return m; },
      },
      chest: {
        tokens: [TOK.playerName, TOK.playerId, TOK.steamId, T('entityId', 'Entity ID', '844213'), T('action', 'Action', 'Claimed'), TOK.location, TOK.squad],
        defaults: [F('👤 Player', 'playerName'), F('🆔 Player ID', 'playerId'), F('🎮 Steam ID', 'steamId'), F('🆔 Entity ID', 'entityId'), F('📍 Location', 'location', false)],
        resolve: (c) => { const m = base(c); enrich(c.steamId, m); return m; },
      },
      raid: {
        tokens: [T('flagId', 'Flag ID', '5521'), T('ownerId', 'Owner ID', '12'), T('eventType', 'Event type', 'ProtectionActivated'), T('duration', 'Duration (s)', '7200'), T('startDelay', 'Starts in (s)', '600'), T('userId', 'Triggered by', '9'), T('reason', 'Reason', 'Owner offline'), TOK.location],
        defaults: [F('🚩 Flag ID', 'flagId'), F('👑 Owner ID', 'ownerId'), F('📍 Location', 'location', false)],
        resolve: (c) => base(c),
      },
      admin: {
        tokens: [T('adminName', 'Admin name', 'Spidees'), T('type', 'Action type', 'teleport'), TOK.playerId, TOK.steamId, T('command', 'Command', '#Teleport 100 200 300')],
        defaults: [F('🛡️ Admin', 'adminName'), F('🆔 Player ID', 'playerId'), F('🎮 Steam ID', 'steamId'), F('⌨️ Command', 'command', false)],
        resolve: (c) => base(c),
      },
      fame: {
        tokens: [TOK.playerName, TOK.steamId, T('amount', 'Amount', '+250'), T('type', 'Type', 'kill'), T('action', 'Action', 'Kill'), T('reason', 'Reason', 'PvP kill'), TOK.squad],
        defaults: [F('👤 Player', 'playerName'), F('🎮 Steam ID', 'steamId'), F('💵 Amount', 'amount'), F('⚡ Action', 'action')],
        resolve: (c) => { const m = base(c); enrich(c.steamId, m); return m; },
      },
      quest: {
        tokens: [TOK.playerName, TOK.steamId, T('questName', 'Quest name', 'Hunt the Boars'), T('questId', 'Quest ID', 'Q_12'), T('tier', 'Tier', '2'), T('action', 'Action', 'completed'), TOK.location],
        defaults: [F('👤 Player', 'playerName'), F('🎮 Steam ID', 'steamId'), F('📜 Quest', 'questName'), F('📍 Location', 'location', false)],
        resolve: (c) => { const m = base(c); m.questName = c.displayQuestName || c.questName; enrich(c.steamId, m); return m; },
      },
      vehicle: {
        tokens: [T('vehicleName', 'Vehicle name', 'Laika'), T('vehicleId', 'Vehicle ID', '77213'), T('ownerName', 'Owner name', 'Survivor'), T('ownerSteamId', 'Owner Steam ID', '76561198000000000'), T('ownerPlayerId', 'Owner Player ID', '12'), T('eventType', 'Event type', 'Destroyed'), TOK.location],
        defaults: [F('🚗 Vehicle', 'vehicleName'), F('🆔 Vehicle ID', 'vehicleId'), F('👑 Owner', 'ownerName'), F('📍 Location', 'location', false)],
        resolve: (c) => base(c),
      },
      violation: {
        tokens: [TOK.playerName, TOK.playerId, TOK.steamId, T('type', 'Type', 'BAN'), T('violationType', 'Violation type', 'AmmoCountMismatch'), T('action', 'Action', 'Kicked'), T('reason', 'Reason', 'Ammo count mismatch'), T('weapon', 'Weapon', 'AK-47'), T('distance', 'Distance', '54 m'), TOK.location],
        defaults: [F('👤 Player', 'playerName'), F('🆔 Player ID', 'playerId'), F('🎮 Steam ID', 'steamId'), F('📝 Reason', 'reason', false)],
        resolve: (c) => { const m = base(c); if (c.distance != null) m.distance = `${c.distance} m`; enrich(c.steamId, m); return m; },
      },
      gameplay: {
        tokens: [TOK.playerName, TOK.steamId, T('type', 'Event type', 'lockpicking'), T('success', 'Success', 'true'), T('source', 'Source', 'PLAYER'), TOK.location],
        defaults: [],
        resolve: (c) => { const m = base(c); enrich(c.steamId, m); return m; },
      },
      // ── live embeds — the manager now passes their full display data as ctx ──
      status: {
        title: '🛰️ Server Status',
        tokens: [
          T('statusText', 'Server state', 'Online'), T('onlinePlayers', 'Online players', '24'), T('maxPlayers', 'Max players', '64'), T('onlineMax', 'Online / max', '24 / 64'),
          T('fps', 'Server FPS', '58'), T('serverAddress', 'Server address', '203.0.113.5:7044'), T('nextRestart', 'Next restart', 'in 3 hours'),
          T('gameTime', 'In-game time', '14:32'), T('temperature', 'Temperature', '18°C'), T('totalPlayers', 'Registered players', '1043'),
          T('activeSquads', 'Active squads', '37'), T('topPlayer', 'Top player (name)', 'Survivor'), T('topPlayerScore', 'Top player score', '142 kills'),
        ],
        defaults: [F('🌎 Status', 'statusText'), F('👥 Online', 'onlineMax'), F('📡 Address', 'serverAddress'), F('🔄 Next restart', 'nextRestart'), F('🎮 FPS', 'fps'), F('🕗 Game time', 'gameTime'), F('🌡️ Temperature', 'temperature'), F('🚩 Active squads', 'activeSquads'), F('🏆 Top player', 'topPlayer')],
        resolve: (c) => {
          const m = base(c); const tp = topPlayer();
          m.onlineMax = `${c.onlinePlayers != null ? c.onlinePlayers : '-'} / ${c.maxPlayers != null ? c.maxPlayers : '-'}`;
          m.topPlayer = tp.name || '-'; m.topPlayerScore = tp.score != null ? String(tp.score) : '-';
          return m;
        },
      },
      players: {
        title: '👥 Online Players',
        tokens: [T('count', 'Online count', '24'), T('max', 'Max players', '64'), T('onlineMax', 'Online / max', '24 / 64'), T('list', 'Numbered player list', '`01.` Survivor\n`02.` Bandit\n`03.` Wolf\n`04.` Nomad'), T('namesCsv', 'Names (comma list)', 'Survivor, Bandit, Wolf')],
        description: '{list}',
        defaults: [],
        resolve: (c) => { const m = base(c); m.onlineMax = `${c.count != null ? c.count : '-'} / ${c.max != null ? c.max : '-'}`; return m; },
      },
      bunker: {
        title: '🚪 Bunker Status',
        tokens: [T('activeCount', 'Open bunkers', '2'), T('lockedCount', 'Locked bunkers', '6'), T('activeSectors', 'Open sectors', 'A1, C3'), T('lockedSectors', 'Locked sectors', 'B2, D4'), T('activeList', 'Open list (all)', '🟢 `A1` — open since 2h ago\n🟢 `C3` — open since 40m ago'), T('lockedList', 'Locked list (all)', '🔒 `B2` — opens in 1h\n🔒 `D4` — opens in 3h\n🔒 `Z0` — locked')],
        defaults: [F('🟢 Open', 'activeList', false), F('🔒 Locked', 'lockedList', false)],
        resolve: (c) => base(c),
      },
      leaderboard: {
        title: '🏆 Leaderboard',
        dynamic: true,   // tokens/defaults built per request from the live categories
        resolve: (c) => {
          const m = base(c);   // weekly, scope
          for (const cat of (c.categories || [])) { if (cat && cat.key) { m['lb_' + cat.key] = cat.value; m['lb_' + cat.key + '_top'] = cat.top || '-'; } }
          return m;
        },
      },
    };

    // The kill / event-kill feeds ship in two flavours: an admin feed (with Steam IDs) and a
    // player-facing feed (no IDs). The manager tags them as separate kinds so each is styled on its own.
    CATALOG.kill_public = CATALOG.kill;
    CATALOG.eventkill_public = CATALOG.eventkill;

    const KIND_META = [
      { key: 'kill', label: 'Player Kill (admin)', group: 'feeds' }, { key: 'kill_public', label: 'Player Kill (public)', group: 'feeds' },
      { key: 'eventkill', label: 'Event Kill (admin)', group: 'feeds' }, { key: 'eventkill_public', label: 'Event Kill (public)', group: 'feeds' },
      { key: 'economy', label: 'Economy', group: 'feeds' }, { key: 'chest', label: 'Chest', group: 'feeds' },
      { key: 'raid', label: 'Raid Protection', group: 'feeds' }, { key: 'login', label: 'Login / Logout', group: 'feeds' },
      { key: 'admin', label: 'Admin', group: 'feeds' }, { key: 'gameplay', label: 'Gameplay', group: 'feeds' },
      { key: 'fame', label: 'Fame Points', group: 'feeds' }, { key: 'quest', label: 'Quest', group: 'feeds' },
      { key: 'vehicle', label: 'Vehicle', group: 'feeds' }, { key: 'violation', label: 'Violation', group: 'feeds' },
      { key: 'status', label: 'Server Status', group: 'live' }, { key: 'leaderboard', label: 'Leaderboard', group: 'live' },
      { key: 'players', label: 'Players', group: 'live' }, { key: 'bunker', label: 'Bunkers', group: 'live' },
    ];

    // ── what the manager's embeds REALLY look like ──────────────────────────────
    // The manager can hand over the actual shape of every embed it sends — the last one it really
    // sent, or one built by its own builder. That is the only description that is translated like
    // the real thing, carries the conditional fields, and formats values the way they go out
    // ("2.0 hours", not 7200). Anything written here instead would be an English-only copy that
    // drifts the moment a builder changes, so the manager wins wherever it can answer.
    function realKinds() {
      try {
        if (!host.discord || typeof host.discord.embedKinds !== 'function') return null;   // older manager
        const list = host.discord.embedKinds();
        return Array.isArray(list) && list.length ? list : null;
      } catch (e) { host.logger.debug('embedKinds unavailable: ' + e.message); return null; }
    }

    // ── turning a captured embed back into an editable template ─────────────────────────────────
    // A sample is what the manager SENT ("43/64 online"); the owner edits the template behind it
    // ("{online}/{max} online"). Every token value found anywhere in the text is substituted, longest
    // first and only on a boundary, so "43" is not pulled out of "1435"; replaced text is frozen, so one
    // token's name is never eaten by another token's value.

    const RX_ESC = /[.*+?^${}()|[\]\\]/g;
    /**
     * Candidates worth reverse-mapping, most specific first.
     *
     * A ONE-CHARACTER value is never a candidate, and that is measured rather than assumed. Across
     * the manager's own embeds the single characters are `playerId` = "1", `tier` = "2" and
     * `nextRestart` = "-". Substituting those turns a Steam id into
     * "7656{playerId}{playerId}98000000000", an IP address into "{playerId}92.0.2.{playerId}0", and a
     * restart clock of `-:7044` into `{nextRestart}:7044`. Two characters and up are safe because of
     * the boundary check below; one character is inside almost every string there is.
     */
    /** Every token with a value, for EXACT matches — no length rule applies to those. */
    function exactCandidates(tokens) {
      const seen = new Set();
      const out = [];
      (tokens || []).forEach((tk, i) => {
        if (!tk || !tk.t) return;
        const v = tk.value == null ? '' : String(tk.value);
        if (!v.trim()) return;
        if (seen.has(v)) return;
        seen.add(v);
        out.push({ t: tk.t, v, order: i, dotted: tk.t.indexOf('.') >= 0 ? 1 : 0 });
      });
      out.sort((a, b) => (a.dotted - b.dotted) || (a.order - b.order));
      return out;
    }

    function tokenCandidates(tokens) {
      const seen = new Set();
      const out = [];
      (tokens || []).forEach((tk, i) => {
        if (!tk || !tk.t) return;
        const v = tk.value == null ? '' : String(tk.value);
        // Not even a single digit. The boundary check below only guards against letters and digits
        // on either side, and real data is full of digits separated by punctuation: "192.0.2.10"
        // becomes "192.{fps}.{tier}.10", "A: 20.3" becomes "A: 20.{quantity}". A one-character
        // value is left alone and the owner can write the token in themselves if they want it.
        if (v.trim().length < 2) return;
        const key = v + ' ' + tk.t;
        if (seen.has(key)) return;
        seen.add(key);
        // Several tokens routinely carry the SAME value: every feed offers both `location.x` and
        // `locationX`, a kill offers `killerName` and `playerName`. Whichever is chosen the owner
        // sees one of them, so it has to be the same one every time, and the readable one.
        out.push({ t: tk.t, v, order: i, dotted: tk.t.indexOf('.') >= 0 ? 1 : 0 });
      });
      out.sort((a, b) => (b.v.length - a.v.length)        // longest value wins: "43/64" over "43"
        || (a.dotted - b.dotted)                          // plain name over the dotted alias
        || (a.order - b.order));                          // then the manager's own order
      return out;
    }

    /**
     * One string, with every recognised value replaced by its {token}.
     *
     * `whole` restricts it to an exact match of the ENTIRE string. That is the rule for titles and
     * field names, because those are the manager's own labels rather than data — and every false
     * positive the real embeds produce lives exactly there: "Admin Action" against `adminName` =
     * "Admin", "Player Kicked" against `action` = "Kicked", "Scheduled Restart" against `reason` =
     * "Scheduled". Field VALUES and the description are data, so they get the substring rule, and
     * "134 m", "Bandage x3" and "restart in **15 minutes**" become templates as they should.
     */
    function tokenizeText(text, cands, whole, exacts) {
      if (text == null) return text;
      // A value that IS the token, character for character, is always safe to replace — the length
      // rule exists to stop a short value being found INSIDE something else, and there is no inside
      // here. Without this a field whose whole text is "1" stayed a literal 1 in every login, chest,
      // raid, admin, quest, vehicle and violation embed.
      const whole1 = (exacts || []).find((c) => c.v === String(text).trim());
      if (whole1) return '{' + whole1.t + '}';
      if (whole) {
        const exact = String(text);
        const hit = cands.find((c) => c.v === exact);
        if (hit) return '{' + hit.t + '}';
        // A label can still carry a NUMBER — "Server Status 43/64" is a label with data in it. Every
        // false positive the real embeds produce is a plain alphabetic word coinciding with a label
        // ("Admin", "Kicked", "Scheduled", "destroyed", "attack"), and none of them contains a digit.
        // So inside a label, substitute only values that do.
        const numeric = cands.filter((c) => /[0-9]/.test(c.v));
        return numeric.length ? tokenizeText(exact, numeric, false, exacts) : exact;
      }
      let segs = [{ s: String(text), frozen: false }];
      if (!segs[0].s) return segs[0].s;
      for (const c of cands) {
        const rx = new RegExp('(^|[^A-Za-z0-9_])(' + c.v.replace(RX_ESC, '\\$&') + ')(?![A-Za-z0-9_])', 'g');
        const next = [];
        for (const seg of segs) {
          if (seg.frozen || seg.s.indexOf(c.v) < 0) { next.push(seg); continue; }
          let last = 0; let m; let any = false;
          rx.lastIndex = 0;
          while ((m = rx.exec(seg.s))) {
            any = true;
            const start = m.index + m[1].length;
            if (start > last) next.push({ s: seg.s.slice(last, start), frozen: false });
            next.push({ s: '{' + c.t + '}', frozen: true });   // never matched again
            last = start + m[2].length;
            rx.lastIndex = last;
          }
          if (!any) { next.push(seg); continue; }
          if (last < seg.s.length) next.push({ s: seg.s.slice(last), frozen: false });
        }
        segs = next;
      }
      return segs.map((x) => x.s).join('');
    }

    /**
     * The whole editable template for one kind — title, its link, description, author and every
     * field, all tokenized. The footer is deliberately absent: the manager stamps its branding on
     * every embed as it sends, so a footer stored here would only be a stale duplicate.
     */
    function templateFromSample(sample, tokens) {
      if (!sample) return null;
      const cands = tokenCandidates(tokens);
      const exacts = exactCandidates(tokens);
      const DATA = (x) => tokenizeText(x, cands, false, exacts);   // field values, description: data
      const LABEL = (x) => tokenizeText(x, cands, true, exacts);   // title, field names: labels
      const out = {
        title: LABEL(sample.title || ''),
        url: sample.url || '',                          // a URL is not prose; leave it alone
        description: DATA(sample.description || ''),
        fields: (Array.isArray(sample.fields) ? sample.fields : []).map((f) => ({
          name: LABEL(String(f.name == null ? '' : f.name)),
          value: DATA(String(f.value == null ? '' : f.value)),
          inline: !!f.inline,
        })),
      };
      if (sample.author && sample.author.name) {
        out.author = { name: LABEL(sample.author.name), url: sample.author.url || '', icon_url: sample.author.icon_url || '' };
      }
      if (sample.thumbnail && sample.thumbnail.url) out.thumbnail = { url: sample.thumbnail.url };
      if (sample.image && sample.image.url) out.image = { url: sample.image.url };
      if (typeof sample.color === 'number') out.color = '#' + sample.color.toString(16).padStart(6, '0');
      return out;
    }

    // The token group for an embed's OWN tokens. An id rather than the words "This embed", which the
    // picker drew as a chip in English in every language; the panel names it.
    const EMBED_GROUP = '@embed';
    /** Kinds as the UI needs them, sourced from the manager. */
    function kindsFromManager(list) {
      // The group is sent as its ID and the panel names it in the reader's language
      // (`pl.discord-embeds.group.<id>`); an English label here was drawn untranslated.
      // The registry is read once per answer, not once per kind (82 kinds made /config take 1.4 s).
      const registry = globalTokenCatalog();
      return list.map((k) => {
        const own = (k.tokens || []).map((tk) => ({ t: tk.t, label: tk.label || tk.t, sample: tk.value, group: EMBED_GROUP }));
        const seen = {}; own.forEach((tk) => { seen[tk.t] = 1; });
        // The manager's registry already carries the whole {stat_*} set, so there is nothing to
        // prepend here — a local copy would only shadow it with the same names.
        const extra = registry.filter((tk) => { if (seen[tk.t]) return false; seen[tk.t] = 1; return true; });
        // Reverse-mapped from THIS embed's own tokens only. The global catalog is not used here on
        // purpose: a server-wide value that happens to coincide with a word in the text would turn
        // that word into a token that means something else entirely.
        const tpl = templateFromSample(k.sample, k.tokens);
        return {
          key: k.key,
          label: k.label, labelKey: k.labelKey || null, labelVars: k.labelVars || null,   // the panel names it in the admin's language
          group: k.group,
          live: !!k.live,                       // shape came from an embed the manager really sent
          seenAt: k.at || null,
          tokens: own.concat(extra),
          // The WHOLE tokenized layout — title, description, author, fields. The editor seeds from
          // this. `defaults`, `title` and `description` stay alongside it under their old names, all
          // taken from the same template so the two can never disagree.
          template: tpl,
          defaults: (tpl && tpl.fields) || [],
          sample: k.sample || null,             // the real embed, for the preview
          // Tokenized too. These used to be handed over raw, so picking a built-in embed loaded the
          // literal text the manager last sent — "43/64" instead of "{online}/{max}" — and saving it
          // froze that moment into the embed for good.
          description: (tpl && tpl.description) || null,
          title: (tpl && tpl.title) || null,
          styleOnly: false,
        };
      });
    }

    // Build the serialisable kind list for the UI (leaderboard is expanded from live categories).
    function kindsForConfig() {
      const real = realKinds();
      if (real) return kindsFromManager(real);
      // Fallback for a manager without the introspection API: the local descriptions below. Less
      // accurate by construction — kept only so the tab still works rather than going blank.
      const registry = globalTokenCatalog();
      return KIND_META.map((k) => {
        const c = CATALOG[k.key] || {};
        let tokens = c.tokens || [];
        let defaults = c.defaults || [];
        if (c.dynamic && k.key === 'leaderboard') {
          const cats = lbCategories();
          tokens = [T('scope', 'Scope (Weekly / All-time)', 'All-time')];
          defaults = [];
          for (const cat of cats) {
            tokens.push(T('lb_' + cat.key, (cat.label || cat.key) + ' — top 5', '`1.` Survivor — 142\n`2.` Bandit — 98\n`3.` Wolf — 76\n`4.` Nomad — 51\n`5.` Rex — 33'));
            tokens.push(T('lb_' + cat.key + '_top', (cat.label || cat.key) + ' — #1', 'Survivor'));
            defaults.push(F((cat.emoji ? cat.emoji + ' ' : '') + (cat.label || cat.key), 'lb_' + cat.key, false));
          }
        }
        // This embed's own event tokens (grouped) + the full global data set, so anything is insertable.
        const evtToks = (tokens || []).map((tk) => Object.assign({}, tk, { group: tk.group || EMBED_GROUP }));
        const seen = {}; evtToks.forEach((tk) => { seen[tk.t] = 1; });
        // The per-player stat set ({stat_*}) comes from the manager's registry along with
        // everything else, so every kind gets it without a list here.
        const extra = registry;
        const allToks = evtToks.concat(extra.filter((tk) => { if (seen[tk.t]) return false; seen[tk.t] = 1; return true; }));
        return { key: k.key, label: k.label, group: k.group, tokens: allToks, defaults: defaults, description: c.description || null, title: c.title || null, styleOnly: false };
      });
    }

    // Short cache so a burst of feed embeds (e.g. many kills) doesn't re-query the DB each time.
    let _gm = null; let _gmAt = 0;
    /**
     * Token name → current value.
     *
     * Prefers the manager's registry (host.data), which is the same set the picker lists, so a
     * token that appears in the picker always resolves.
     * fallback for a manager that predates it — it resolves fewer names, which is precisely the
     * drift this replaced.
     */
    function globalMapCached() {
      const now = Date.now();
      if (_gm && (now - _gmAt) < 5000) return _gm;
      const m = {};
      try {
        for (const t of host.data.catalog({})) { if (!t.parametric) m[t.key] = t.value; }
      } catch (e) {
        host.logger.error('host.data is unavailable — tokens cannot resolve: ' + e.message);
      }
      _gm = m;
      _gmAt = now;
      return _gm;
    }
    /**
     * Every token the MANAGER knows about, with its current value.
     *
     * This used to be a hand-written list of ~50 names with invented sample text, kept in step with
     * a second hand-written function that resolved them — two lists, in this plugin, that any other
     * plugin wanting the same data would have had to copy. The manager now owns one registry
     * (host.data), so a token is declared once, the value shown in the picker is the real current
     * one, and anything a plugin publishes shows up here too.
     */
    function globalTokenCatalog() {
      try {
        return host.data.catalog({})
          .map((t) => ({ t: t.key, label: t.label, sample: t.value, group: t.group, live: t.live !== false }));
      } catch (e) {
        // No local copy to fall back to, on purpose: a second list is what this replaced, and a
        // silent half-catalog is worse than an empty one that says why.
        host.logger.error('host.data is unavailable — this plugin needs a manager that provides it: ' + e.message);
        return [];
      }
    }

    return { CATALOG, KIND_META, T, base, globalMapCached, globalTokenCatalog, kindsForConfig, realKinds };
  },
};
