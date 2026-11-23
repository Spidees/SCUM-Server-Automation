'use strict';

// More Chat Messages: kills, joins and leaves, and raids, announced from the manager's own events.

function make(host, deps, shared) {
  const { live, skip, say, coord } = deps;

  // ── the three that arrive as events ───────────────────────────────────────────────────────────

  /**
   * A world ACTOR's name, through the manager's one resolver: the kill event carries a player's
   * name or a raw spawn class, and `host.items.actorName()` turns a class into a name.
   */
  const actorName = (n) => {
    if (!n) return '';
    try {
      const v = (host.items && typeof host.items.actorName === 'function') ? host.items.actorName(n) : n;
      return v ? String(v) : String(n);
    } catch { return String(n); }
  };

  /** An item CODE's display name, in the bot's language. `items.js` is the only resolver. */
  const itemName = (code) => {
    if (!code) return '';
    try {
      const v = (host.items && typeof host.items.name === 'function') ? host.items.name(code) : code;
      return v ? String(v) : String(code);
    } catch { return String(code); }
  };

  /**
   * Which of the manager's kill-feed KINDS one event is, read off the payload, never off the log.
   * A death inside a game event is its own kind; `npc_kill` (a sentry destroyed) is not announced.
   */
  function killKind(e) {
    if (!e || typeof e !== 'object') return null;
    if (e.isGameEvent === true || e.inGameEvent === true) return 'event';
    if (e.type === 'suicide') return 'suicide';
    if (e.type === 'npc_death') return 'npc';
    if (e.type === 'death') return 'cause';
    if (e.type === 'kill') return 'pvp';
    if (e.type === 'npc_kill') return null;
    // A shape this build has not met: a killer name makes it a kill, as it always was here.
    return e.killerName || e.victimName ? 'pvp' : null;
  }
  const KIND_SWITCH = { pvp: 'announcePvp', npc: 'announceNpc', cause: 'announceCause', suicide: 'announceSuicide', event: 'announceEvent' };
  // The message each kind says, so a refusal in the activity log names the line it did not send.
  const KIND_FIELD = { pvp: 'message', npc: 'npcMessage', cause: 'causeMessage', suicide: 'selfMessage', event: 'eventMessage' };

  /**
   * A cause of death in one language, or '' for a token this build has no word for: a raw token
   * is a worse line than the no-killer one an empty cause falls back to.
   */
  // A host with no `host.i18n` reads every word in English; named `host` so each call below is the
  // literal `host.i18n.t('pl.…', 'English')` the locale check reads.
  const wordHost = host.i18n ? host : { i18n: { t: (k, en) => en } };
  function causeWord(token, lang) { return causeWordIn(wordHost, token, lang || undefined); }
  function causeWordIn(host, token, lang) {
    if (!token || !host.i18n) return '';
    switch (String(token)) {
      case 'bleeding': return host.i18n.t('pl.more-chat-messages.cause.bleeding', 'blood loss', lang);
      case 'hypothermia': return host.i18n.t('pl.more-chat-messages.cause.hypothermia', 'the cold', lang);
      case 'hyperthermia': return host.i18n.t('pl.more-chat-messages.cause.hyperthermia', 'the heat', lang);
      case 'dehydration': return host.i18n.t('pl.more-chat-messages.cause.dehydration', 'thirst', lang);
      case 'starvation': return host.i18n.t('pl.more-chat-messages.cause.starvation', 'hunger', lang);
      case 'radiation': return host.i18n.t('pl.more-chat-messages.cause.radiation', 'radiation', lang);
      case 'suffocation': return host.i18n.t('pl.more-chat-messages.cause.suffocation', 'suffocation', lang);
      case 'poisoning': return host.i18n.t('pl.more-chat-messages.cause.poisoning', 'poisoning', lang);
      case 'burns': return host.i18n.t('pl.more-chat-messages.cause.burns', 'burns', lang);
      case 'infection': return host.i18n.t('pl.more-chat-messages.cause.infection', 'infection', lang);
      case 'fall': return host.i18n.t('pl.more-chat-messages.cause.fall', 'a fall', lang);
      case 'drowning': return host.i18n.t('pl.more-chat-messages.cause.drowning', 'drowning', lang);
      case 'explosion': return host.i18n.t('pl.more-chat-messages.cause.explosion', 'an explosion', lang);
      case 'environment': return host.i18n.t('pl.more-chat-messages.cause.environment', 'the environment', lang);
      case 'weapon': return host.i18n.t('pl.more-chat-messages.cause.weapon', 'a weapon', lang);
      case 'condition': return host.i18n.t('pl.more-chat-messages.cause.condition', 'an illness', lang);
      case 'mine': return host.i18n.t('pl.more-chat-messages.cause.mine', 'a mine', lang);
      case 'trap': return host.i18n.t('pl.more-chat-messages.cause.trap', 'a trap', lang);
      default: return '';
    }
  }

  /** What kind of thing killed somebody, in one language: the manager's `killerKind`. */
  function killerKindWord(kind, lang) { return killerKindIn(wordHost, kind, lang || undefined); }
  function killerKindIn(host, kind, lang) {
    if (!host.i18n) return '';
    switch (String(kind || '')) {
      case 'puppet': return host.i18n.t('pl.more-chat-messages.killer.puppet', 'a puppet', lang);
      case 'animal': return host.i18n.t('pl.more-chat-messages.killer.animal', 'an animal', lang);
      case 'npc': return host.i18n.t('pl.more-chat-messages.killer.npc', 'an armed NPC', lang);
      case 'sentry': return host.i18n.t('pl.more-chat-messages.killer.sentry', 'a sentry', lang);
      case 'drone': return host.i18n.t('pl.more-chat-messages.killer.drone', 'a drone', lang);
      default: return '';
    }
  }

  async function onKill(e) {
    const s = shared.cfg.kills;
    if (!s.enabled || !e || !live()) return;
    const kind = killKind(e);
    if (!kind) return;
    // By KEY PRESENCE through merge(): `false` is an owner's choice, absent takes the default.
    if (s[KIND_SWITCH[kind]] !== true) { skip('kill', s, KIND_FIELD[kind], 'off'); return; }

    // A suicide is its own event shape: no `victimName` or `killerName`, but a `location`.
    if (kind === 'suicide') {
      const sector = await sectorAt(e.location);
      say('kill', s, 'selfMessage', { killer: '', victim: actorName(e.playerName || e.victimName), weapon: '', distance: '', sector });
      return;
    }

    // A death nobody caused names a cause, said as a word in the reader's language, never a token.
    if (kind === 'cause') {
      const sector = await sectorAt(e.location);
      const victim = actorName(e.victimName);
      // The manager names the victim from the save before it emits; a death it could not name is a
      // line that says "died" about nobody, so it stays quiet.
      if (!victim) { skip('kill', s, 'causeMessage', 'noname'); return; }
      if (!causeWord(e.cause, null)) {
        if (s.announceNoKiller !== true) { skip('kill', s, 'messageNoKiller', 'off'); return; }
        say('kill', s, 'messageNoKiller', { killer: '', victim, weapon: itemName(e.weaponName), distance: '', sector });
        return;
      }
      say('kill', s, 'causeMessage', (lang) => ({ victim, cause: causeWord(e.cause, lang), sector }));
      return;
    }

    const dist = Number(e.distance);
    if (Number.isFinite(dist) && Number(s.minDistance) > 0 && dist < Number(s.minDistance)) {
      // The distance rides along so the activity log can say how short it was.
      skip('kill', s, 'message', 'short', Math.round(dist));
      return;
    }
    const base = {
      killer: actorName(e.killerName),
      victim: actorName(e.victimName || e.playerName),
      // `weaponName` is the weapon's item code; `weaponType` is only the damage class.
      weapon: itemName(e.weaponName),
      // `undefined` from the manager means no distance (a killer not in the world): blank, never 0.
      distance: coord(e.distance),
      // The kill event carries no position this plugin can use (only a formatted sentence), so a
      // kill line has no {sector}.
      sector: '',
    };

    if (kind === 'event') {
      // An event suicide names the same person twice; the line still says who died.
      if (!base.killer) base.killer = base.victim;
      say('kill', s, 'eventMessage', base);
      return;
    }

    if (kind === 'npc') {
      // The guard's class, through the one resolver ("Guard (Lvl 2)"); the kind of thing it was in
      // the reader's language. A record that named a kind and no class still names something.
      say('kill', s, 'npcMessage', (lang) => {
        const kk = killerKindWord(e.killerKind, lang);
        return Object.assign({}, base, { killer: base.killer || kk, killerKind: kk });
      });
      return;
    }

    // `killer === victim` is not a suicide test: the game's fallbacks ("Unknown", "NPC") match each
    // other, and the manager emits `type: 'suicide'` itself. `messageNoKiller` fires only on a
    // truly empty killer name; a literal "Unknown" is a name here.
    if (!base.killer && s.announceNoKiller !== true) skip('kill', s, 'messageNoKiller', 'off');
    else if (!base.killer) say('kill', s, 'messageNoKiller', base);
    else say('kill', s, 'message', base);
  }
  // The listener stays synchronous: `host.events.on` wraps a throw, and an async listener that
  // rejects is not a throw it can catch.
  host.events.on('kill', (e) => { onKill(e).catch(() => {}); });

  /**
   * The squad a player is in, as a name, or `''` (solo, or the save could not say): an empty
   * placeholder disappears from the sentence, and an owner who wants words writes them in.
   */
  const squadOf = (steamId) => {
    if (!steamId) return '';
    const s = host.players.squad(String(steamId));
    return (s && (s.Name || s.name)) ? String(s.Name || s.name) : '';
  };

  /**
   * The sector of a position, through the host's map calibration, or `''` on a server that has
   * none: a sector guessed from a built-in map would be worse than no sector.
   */
  const sectorAt = async (loc) => {
    if (!loc || !Number.isFinite(Number(loc.x)) || !Number.isFinite(Number(loc.y))) return '';
    try { return (await host.map.sector(Number(loc.x), Number(loc.y))) || ''; }
    catch { return ''; }
  };

  const onLoginLine = async (kind, section, e) => {
    if (!section.enabled || !e || !live()) return;
    const steamId = (e && e.steamId) || '';
    const name = (e && (e.playerName || e.name)) || '';
    // A login with no name is not a line: a sentence with a hole where its subject belongs is
    // refused, with the reason.
    if (!String(name).trim()) { skip(kind, section, 'message', 'noname'); return; }
    say(kind, section, 'message', {
      name,
      steamId,
      squad: squadOf(steamId),
      sector: await sectorAt(e && e.location),
    });
  };

  // The listener itself stays synchronous -- `host.events.on` wraps a throw, and an async listener
  // that rejects is not a throw it can catch. The promise is handled here instead.
  host.events.on('player:join', (e) => { onLoginLine('join', shared.cfg.joins, e).catch(() => {}); });
  host.events.on('player:leave', (e) => { onLoginLine('leave', shared.cfg.leaves, e).catch(() => {}); });

  /**
   * What a raid alert was ABOUT, as a name: the owner's own label first (it says WHICH of theirs
   * was hit), then the resolved name, then the class through the one resolver.
   */
  const raidObject = (o) => {
    if (!o || typeof o !== 'object') return '';
    if (o.customName) return String(o.customName);
    if (o.name) return String(o.name);
    return o.class ? itemName(o.class) : '';
  };

  // `raid:alert` is every owner alert, and only one of them is a base under attack: `subType:
  // 'attack'` says so. An older manager sends no `subType`; there the attack is the `raid` alert
  // that names an `object`. The sector comes from `location`, the thing hit from `object`.
  const isAttack = (e) => {
    if (!e || typeof e !== 'object') return false;
    if (Object.prototype.hasOwnProperty.call(e, 'subType')) return e.subType === 'attack';
    return e.type === 'raid' && !!e.object;
  };
  const onRaid = async (e) => {
    const s = shared.cfg.raids;
    if (!s.enabled || !isAttack(e)) return;
    if (!live()) return;
    const vars = {
      owner: e.ownerName || e.owner || '',
      sector: await sectorAt(e.location),
      element: raidObject(e.object),
      // The owner's squad, so "{squad}'s base is under attack" reads the way a server talks about a
      // raid. Empty for a solo owner and empty when the save cannot be read -- see `squadOf`.
      squad: squadOf(e.ownerSteamId || e.steamId || ''),
    };
    say('raid', s, s.includeOwner && vars.owner ? 'ownerMessage' : 'message', vars);
  };
  host.events.on('raid:alert', (e) => { onRaid(e).catch(() => {}); });

  return { sectorAt };
}

module.exports = { make };
