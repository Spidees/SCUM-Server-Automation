'use strict';

// Raid Window: where the settings are kept and read. The owner's config.json through `host.config`,
// with a copy an earlier version kept in the plugin store moved into it once.

module.exports = {
  make(host, deps) {
    const { now0, normalizeConfig, overlayConfig, sameConfig, CONFIG_TTL_MS } = deps;

    // ── configuration ────────────────────────────────────────────────────────────────────────────
    //
    // `config.json` is the owner's copy, read through `host.config` — the same file the plugin card's
    // Config button edits. Version 1.0.0 kept the tab's settings in the plugin store instead, where
    // the card could not see them and the shipped `config.json` was read by nothing at all. A store
    // copy found on boot is moved into the file once, and only dropped after the file has been read
    // back holding it. On a manager where the config file cannot be written, the store copy stays
    // and keeps winning, so nothing an owner saved is ever lost in the move.
    const hasConfigApi = !!(host.config && typeof host.config.get === 'function' && typeof host.config.set === 'function');
    const fileConfig = () => {
      if (!hasConfigApi) return {};
      try { const v = host.config.get(); return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {}; } catch (e) { return {}; }
    };
    let legacy = (() => {
      try { const v = host.store.get('config', null); return (v && typeof v === 'object' && !Array.isArray(v)) ? v : null; } catch (e) { return null; }
    })();
    let cfgCache = null, cfgAt = 0;
    const invalidate = () => { cfgCache = null; cfgAt = 0; };
    const rawConfig = () => (legacy ? overlayConfig(fileConfig(), legacy) : fileConfig());
    /**
     * The settings in force. Cached, because a one-second heartbeat asks for them and the answer is a
     * file read: a save and the manager's own change event drop the cache at once, and an edit made
     * on the plugin card (which raises no event) is picked up within a quarter of a minute.
     */
    function cfg() {
      if (!cfgCache || now0() - cfgAt >= CONFIG_TTL_MS || now0() < cfgAt) {
        cfgCache = normalizeConfig(rawConfig());
        cfgAt = now0();
      }
      return cfgCache;
    }
    function dropLegacy() {
      try {
        if (typeof host.store.delete === 'function') host.store.delete('config');
        else host.store.set('config', null);
      } catch (e) { /* the file already holds it; a stale copy that still equals it is harmless */ }
      legacy = null;
    }
    /** Store a whole normalized config. Returns where it landed: 'config' or 'store'. */
    function writeConfig(next) {
      if (hasConfigApi) {
        try {
          host.config.set(next);
          if (sameConfig(normalizeConfig(fileConfig()), next)) {
            if (legacy) dropLegacy();
            invalidate();
            return 'config';
          }
        } catch (e) { /* this manager cannot write the file; the store below keeps the save */ }
      }
      host.store.set('config', next);
      legacy = next;
      invalidate();
      return 'store';
    }
    if (legacy) {
      const where = writeConfig(normalizeConfig(overlayConfig(fileConfig(), legacy)));
      host.logger.info(where === 'config'
        ? 'moved the settings saved by an earlier version into config.json'
        : 'kept the settings saved by an earlier version in the plugin store, because config.json could not be written');
    }
    if (hasConfigApi && typeof host.config.onChange === 'function') {
      try { host.config.onChange(() => invalidate()); } catch (e) { /* the TTL still picks it up */ }
    }

    return { rawConfig, cfg, writeConfig };
  },
};
