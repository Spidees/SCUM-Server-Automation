'use strict';

// Mine Protection: the lines a player reads, in their own language, and the shipped text the
// language editor shows for each one.

module.exports = {
  make(host, deps) {
    const { DEFAULTS, cleanI18n } = deps;

    // ── what the offender reads, in their own language ──────────────────────────────────────
    // A player picks their language with /lang in game, on the Field Console or on Discord; the
    // manager delivers each one the variant written for it, else the text in the server's language.
    // While a text is still the shipped English and no language has been written, the plugin's own
    // translation goes out instead, so a fresh install already speaks every language. A manager
    // without `host.i18n` gets the plain text, exactly as before.
    function shippedText(field, lang) {
      if (!host.i18n) return null;
      if (field === 'warnMessage') return host.i18n.t('pl.mine-protection.default.warnMessage', 'Warning: arm mines only inside your own or your squad\'s flag area. The next one takes you with it.', lang);
      if (field === 'fallenFlagMessage') return host.i18n.t('pl.mine-protection.default.fallenFlagMessage', 'The mines left in a fallen flag\'s area have been removed.', lang);
      if (field === 'orphanMessage') return host.i18n.t('pl.mine-protection.default.orphanMessage', 'Mines left outside every flag area have been removed.', lang);
      return host.i18n.t('pl.mine-protection.default.message', 'Arming a mine outside your own or your squad\'s flag area is not allowed. Enjoy your own trap.', lang);
    }
    // Per language: the owner's own line, else the plugin's translation while the text is still the
    // shipped one, else the owner's text. A language the owner left empty keeps its built-in line
    // even when another language has one, which is what the language editor shows for that tab.
    function playerText(c, field) {
      const value = String(c[field] || DEFAULTS[field]);
      const map = cleanI18n(c[field + 'I18n']);
      if (!host.i18n) return { text: value, i18n: map };
      const shipped = value === DEFAULTS[field];
      const srv = host.i18n.serverLang();
      const i18n = {};
      for (const l of host.i18n.languages()) {
        if (!l || !l.code || l.code === srv) continue;
        i18n[l.code] = map[l.code] || (shipped ? shippedText(field, l.code) : value);
      }
      return { text: shipped ? shippedText(field, srv) : value, i18n };
    }
    /** The shipped lines in every player language, for the language editor's built-in text. */
    function textDefaults() {
      const fields = ['message', 'warnMessage', 'fallenFlagMessage', 'orphanMessage'];
      const english = {};
      for (const f of fields) english[f] = DEFAULTS[f];
      const byLang = {};
      if (host.i18n && typeof host.i18n.languages === 'function') {
        for (const l of host.i18n.languages()) {
          if (!l || !l.code) continue;
          byLang[l.code] = {};
          for (const f of fields) byLang[l.code][f] = shippedText(f, l.code);
        }
      }
      return { english, byLang };
    }

    return { playerText, textDefaults };
  },
};
