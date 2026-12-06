'use strict';

// Better Squads: every line in its reader's language, and the templates they are filled from.

module.exports = {
  make(host, deps) {
    const { COMPASS, DEFAULTS } = deps;

    // ── languages ────────────────────────────────────────────────────────────
    // Every line goes out in the language its READER chose (/lang in game, the Field Console or
    // Discord), else the server's. The owner writes each text once per language in the panel
    // (`message` + `messageI18n`, `help` + `helpI18n`); a text still reading as shipped, with no
    // language written for it, goes out in this plugin's own translation, so a fresh install already
    // speaks every language. A manager without `host.i18n` sends the owner's text, exactly as before.
    //
    // Lines are filled HERE, per language, with this plugin's own `fill()`: a value can itself depend
    // on the language (the compass word, "your squad"), and handing the host a LocText whose
    // variants are already filled keeps the bracket rules exactly what owners have been writing to.
    function langOf(sid) {
      if (!host.i18n) return '';
      return host.i18n.playerLang(String(sid || ''));
    }
    function serverLang() {
      if (!host.i18n) return '';
      return host.i18n.serverLang();
    }
    const cleanI18n = (m) => {
      const out = {};
      if (!m || typeof m !== 'object' || Array.isArray(m)) return out;
      for (const k of Object.keys(m)) {
        const code = String(k).toLowerCase();
        if (/^[a-z]{2}(?:-[a-z]{2})?$/.test(code) && typeof m[k] === 'string' && m[k].trim()) out[code] = m[k];
      }
      return out;
    };
    /** The plugin's own translation of a shipped text, from its locale files; null when there is none. */
    function shippedText(key, lang) {
      if (!host.i18n) return null;
      switch (key) {
        case 'events.join': return host.i18n.t('pl.better-squads.default.events.join', '{player} just connected.', lang);
        case 'events.leave': return host.i18n.t('pl.better-squads.default.events.leave', '{player} went offline.', lang);
        case 'events.death': return host.i18n.t('pl.better-squads.default.events.death', '{player} was killed by {killer}[ in {sector}] — {weapon}[, {shotdistance} m].[ {distance} m {direction} of you.]', lang);
        case 'events.suicide': return host.i18n.t('pl.better-squads.default.events.suicide', '{player} died[ in {sector}].', lang);
        case 'events.causeDeath': return host.i18n.t('pl.better-squads.default.events.causeDeath', '{player} died[ in {sector}][ — {cause}].[ {distance} m {direction} of you.]', lang);
        case 'events.kill': return host.i18n.t('pl.better-squads.default.events.kill', '{player} killed {victim}[ in {sector}] — {weapon}[, {shotdistance} m].', lang);
        case 'events.raid': return host.i18n.t('pl.better-squads.default.events.raid', 'Base under attack — {object}.[ {sector}.][ {distance} m {direction} of you.]', lang);
        case 'events.squadJoin': return host.i18n.t('pl.better-squads.default.events.squadJoin', '{player} joined the squad.', lang);
        case 'events.squadLeave': return host.i18n.t('pl.better-squads.default.events.squadLeave', '{player} left the squad.', lang);
        case 'texts.rosterHeader': return host.i18n.t('pl.better-squads.default.texts.rosterHeader', '{squad} — {squadonline}/{squadsize} online', lang);
        case 'texts.rosterLine': return host.i18n.t('pl.better-squads.default.texts.rosterLine', '  {player}[ — {sector}][, {distance} m {direction}]', lang);
        case 'texts.rosterEmpty': return host.i18n.t('pl.better-squads.default.texts.rosterEmpty', 'Nobody else from {squad} is online.', lang);
        case 'texts.notInSquad': return host.i18n.t('pl.better-squads.default.texts.notInSquad', 'You are not in a squad.', lang);
        case 'texts.squadUnknown': return host.i18n.t('pl.better-squads.default.texts.squadUnknown', 'I can’t read the server’s squad list right now — try again in a minute.', lang);
        case 'texts.help': return host.i18n.t('pl.better-squads.default.texts.help', 'Squad commands: {list}', lang);
        case 'texts.mutedOn': return host.i18n.t('pl.better-squads.default.texts.mutedOn', 'Squad alerts are OFF for you. Use {root} {on} to turn them back on.', lang);
        case 'texts.mutedOff': return host.i18n.t('pl.better-squads.default.texts.mutedOff', 'Squad alerts are ON for you.', lang);
        case 'texts.muteUsage': return host.i18n.t('pl.better-squads.default.texts.muteUsage', 'Use: {root} {mute} <{events}|all|none>. Currently muted: {muted}', lang);
        case 'texts.muteSet': return host.i18n.t('pl.better-squads.default.texts.muteSet', 'Muted: {muted}', lang);
        case 'texts.muteUnknown': return host.i18n.t('pl.better-squads.default.texts.muteUnknown', "Didn't recognise: {unknown}. Try {events}, all or none.", lang);
        case 'texts.sendFailed': return host.i18n.t('pl.better-squads.default.texts.sendFailed', 'Could not reach your squad just now — try again in a moment.', lang);
        case 'texts.here': return host.i18n.t('pl.better-squads.default.texts.here', '{player} is[ at {sector}] — rally up.', lang);
        case 'texts.hereOk': return host.i18n.t('pl.better-squads.default.texts.hereOk', 'Told the squad where you are.', lang);
        case 'texts.msgUsage': return host.i18n.t('pl.better-squads.default.texts.msgUsage', 'Use: {root} {msg} <your message>', lang);
        case 'texts.msgLine': return host.i18n.t('pl.better-squads.default.texts.msgLine', '{player}: {text}', lang);
        case 'texts.msgOk': return host.i18n.t('pl.better-squads.default.texts.msgOk', 'Sent to {count} squadmate(s).', lang);
        case 'texts.base': return host.i18n.t('pl.better-squads.default.texts.base', 'Your base is[ in {sector}][, {distance} m {direction} away].', lang);
        case 'texts.baseNone': return host.i18n.t('pl.better-squads.default.texts.baseNone', 'No squad base found on the map.', lang);
        case 'texts.info': return host.i18n.t('pl.better-squads.default.texts.info', '{squad} — {squadonline}/{squadsize} online, score {score}.', lang);
        case 'texts.infoMotd': return host.i18n.t('pl.better-squads.default.texts.infoMotd', 'MOTD: {motd}', lang);
        case 'texts.nobodyOnline': return host.i18n.t('pl.better-squads.default.texts.nobodyOnline', 'Nobody else from the squad is online.', lang);
        case 'texts.mutedNone': return host.i18n.t('pl.better-squads.default.texts.mutedNone', 'none', lang);
        case 'texts.squadNoName': return host.i18n.t('pl.better-squads.default.texts.squadNoName', 'your squad', lang);
        case 'texts.unknownObject': return host.i18n.t('pl.better-squads.default.texts.unknownObject', 'something', lang);
        case 'texts.testLine': return host.i18n.t('pl.better-squads.default.texts.testLine', '[{squad}] Better Squads test — if you can read this, it works.', lang);
        default: return null;
      }
    }
    /** A compass point as the reader writes it. `i` is 0..7 from north, clockwise; -1 is none. */
    function compassWord(i, lang) {
      if (!(i >= 0 && i < 8)) return '';
      if (!host.i18n) return COMPASS[i];
      switch (i) {
        case 0: return host.i18n.t('pl.better-squads.game.compass.n', 'N', lang);
        case 1: return host.i18n.t('pl.better-squads.game.compass.ne', 'NE', lang);
        case 2: return host.i18n.t('pl.better-squads.game.compass.e', 'E', lang);
        case 3: return host.i18n.t('pl.better-squads.game.compass.se', 'SE', lang);
        case 4: return host.i18n.t('pl.better-squads.game.compass.s', 'S', lang);
        case 5: return host.i18n.t('pl.better-squads.game.compass.sw', 'SW', lang);
        case 6: return host.i18n.t('pl.better-squads.game.compass.w', 'W', lang);
        default: return host.i18n.t('pl.better-squads.game.compass.nw', 'NW', lang);
      }
    }
    /**
     * A cause of death in one language, or '' for a token this build has no word for.
     *
     * The tokens are the manager's (the SSA Bridge's death record, and `mine` / `trap` from the
     * game's trap line). A token with no word is never printed: a raw token in a squad's chat is a
     * worse line than one that says only that they died, which is what an empty `{cause}` reads as.
     */
    // A host with no `host.i18n` reads every word in English; named `host` so each call below is the
    // literal `host.i18n.t('pl.…', 'English')` the locale check reads.
    const wordHost = host.i18n ? host : { i18n: { t: (k, en) => en } };
    function causeWord(token, lang) { return causeWordIn(wordHost, token, lang || undefined); }
    function causeWordIn(host, token, lang) {
      if (!token || !host.i18n) return '';
      switch (String(token)) {
        case 'bleeding': return host.i18n.t('pl.better-squads.cause.bleeding', 'blood loss', lang);
        case 'hypothermia': return host.i18n.t('pl.better-squads.cause.hypothermia', 'the cold', lang);
        case 'hyperthermia': return host.i18n.t('pl.better-squads.cause.hyperthermia', 'the heat', lang);
        case 'dehydration': return host.i18n.t('pl.better-squads.cause.dehydration', 'thirst', lang);
        case 'starvation': return host.i18n.t('pl.better-squads.cause.starvation', 'hunger', lang);
        case 'radiation': return host.i18n.t('pl.better-squads.cause.radiation', 'radiation', lang);
        case 'suffocation': return host.i18n.t('pl.better-squads.cause.suffocation', 'suffocation', lang);
        case 'poisoning': return host.i18n.t('pl.better-squads.cause.poisoning', 'poisoning', lang);
        case 'burns': return host.i18n.t('pl.better-squads.cause.burns', 'burns', lang);
        case 'infection': return host.i18n.t('pl.better-squads.cause.infection', 'infection', lang);
        case 'fall': return host.i18n.t('pl.better-squads.cause.fall', 'a fall', lang);
        case 'drowning': return host.i18n.t('pl.better-squads.cause.drowning', 'drowning', lang);
        case 'explosion': return host.i18n.t('pl.better-squads.cause.explosion', 'an explosion', lang);
        case 'environment': return host.i18n.t('pl.better-squads.cause.environment', 'the environment', lang);
        case 'weapon': return host.i18n.t('pl.better-squads.cause.weapon', 'a weapon', lang);
        case 'condition': return host.i18n.t('pl.better-squads.cause.condition', 'an illness', lang);
        case 'mine': return host.i18n.t('pl.better-squads.cause.mine', 'a mine', lang);
        case 'trap': return host.i18n.t('pl.better-squads.cause.trap', 'a trap', lang);
        default: return '';
      }
    }
    /** `{ value, map, shipped }` for an `events.<kind>` or `texts.<name>` slot. */
    function slot(c, key) {
      const [grp, name] = String(key).split('.');
      if (grp === 'events') {
        const e = c.events[name] || {};
        return { value: e.message, map: e.messageI18n, shipped: (DEFAULTS.events[name] || {}).message };
      }
      const t = c.commands.texts || {};
      return { value: t[name], map: t[`${name}I18n`], shipped: DEFAULTS.commands.texts[name] };
    }
    /** The template one reader gets: their language's variant, the shipped translation, or the text. */
    function textIn(c, key, lang) {
      const s = slot(c, key);
      // The admin's test line is the one text that falls back when left blank: a test that sends
      // nothing proves nothing.
      const blankTest = key === 'texts.testLine' && !String(s.value == null ? '' : s.value).trim();
      const value = String(s.value == null || blankTest ? (blankTest ? s.shipped : '') : s.value);
      if (!host.i18n || !lang) return value;
      const map = cleanI18n(s.map);
      // Per language: the owner's own line, else the plugin's translation while the text is still
      // the shipped one, else the owner's text. A language left empty keeps its built-in line even
      // when another language has one, which is what the language editor shows for that tab.
      if (lang !== host.i18n.serverLang() && map[lang]) return map[lang];
      if (value === s.shipped) return shippedText(key, lang) || value;
      return value;
    }
    /** Every template one slot can produce, for tests that ask "does this line use {x}". */
    function templates(c, key) {
      const s = slot(c, key);
      return [String(s.value == null ? '' : s.value)].concat(Object.values(cleanI18n(s.map)))
        .concat(host.i18n && s.value === s.shipped ? [shippedText(key, serverLang()) || ''] : []);
    }
    // A var may be a function of the reader's language — a word, not a value.
    const varsIn = (vars, lang) => {
      const o = {};
      for (const k of Object.keys(vars || {})) { const v = vars[k]; o[k] = typeof v === 'function' ? v(lang) : v; }
      return o;
    };
    const say = (c, key, vars, lang) => fill(textIn(c, key, lang), varsIn(vars, lang));
    /**
     * One slot filled for these readers: `{ text, i18n }`, `text` in the server's language and one
     * variant per other language among `langs`. Handed to the host as a LocText, each reader gets
     * theirs; on an older manager only `text` is sent.
     */
    function linesFor(c, key, vars, langs) {
      const srv = serverLang();
      const out = { text: say(c, key, vars, srv), i18n: {} };
      if (!host.i18n) return out;
      for (const l of new Set(langs || [])) {
        if (!l || l === srv) continue;
        out.i18n[l] = say(c, key, vars, l) || out.text;
      }
      return out;
    }
    /** Two lines read as one sentence, per language. */
    function joined(a, b) {
      const out = { text: `${a.text} ${b.text}`.trim(), i18n: {} };
      for (const l of new Set(Object.keys(a.i18n).concat(Object.keys(b.i18n)))) {
        out.i18n[l] = `${a.i18n[l] || a.text} ${b.i18n[l] || b.text}`.trim();
      }
      return out;
    }

    // ── templating ───────────────────────────────────────────────────────────
    // Two problems with templates: a token can have no value, and the words around it then read as
    // debris ("killed in — AK", "m of you"). So:
    //   [ ... ]  an OPTIONAL segment. If any token inside it is empty the whole segment disappears,
    //            which is how a message drops "in {sector}" cleanly when there is no calibration.
    //   then a tidy pass collapses the gaps, separators and stray punctuation that are left.
    function fill(tpl, vars) {
      const val = (k) => {
        const v = vars[String(k).toLowerCase()];
        return v == null || v === '' ? '' : String(v);
      };
      return String(tpl || '')
        .replace(/\[([^[\]]*)\]/g, (m, inner) => {
          const toks = inner.match(/\{(\w+)\}/g) || [];
          return toks.some((t) => val(t.slice(1, -1)) === '') ? '' : inner;
        })
        .replace(/\{(\w+)\}/g, (m, k) => val(k))
        .replace(/\s{2,}/g, ' ')
        .replace(/([,;:—–-])\s*(?=[,;:—–.!?])/g, '')
        .replace(/\s+([,.!?;:])/g, '$1')
        .replace(/^[\s,;:—–]+/, '')
        .replace(/[\s,;:—–-]+$/, '')
        .trim();
    }

    return { causeWord, cleanI18n, compassWord, joined, langOf, linesFor, say, shippedText, templates };
  },
};
