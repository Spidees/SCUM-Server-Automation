'use strict';

/**
 * Site Blocks Example: the backend half.
 *
 * It does one thing: it hands the Field Console the event spot the owner set on the plugin's settings form, on a
 * PUBLIC route, so the map layer in fc/plugin.js can draw it. Everything a visitor reads goes through a route like
 * this one; the frontend never sees the plugin's config file.
 */

// The defaults live here, and payload/config.json is the owner's copy of them. Merge by key presence, so a value
// the owner cleared stays cleared.
const DEFAULTS = { eventName: 'Weekend convoy', eventX: 0, eventY: 0, eventRadius: 500, showOnMap: true };
const withDefaults = (c) => {
  const out = { ...DEFAULTS };
  for (const k of Object.keys(c || {})) out[k] = c[k];
  return out;
};
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

module.exports = {
  /** @param {import('../../../ssa-plugin-sdk').Host} host */
  async register(host) {
    let cfg = withDefaults(host.config.get());
    host.config.onChange((next) => { cfg = withDefaults(next); });

    // GET /api/plugin-public/site-blocks-example/event
    // The position is in world centimetres, the way the map takes it; the radius is in metres on the form.
    host.routes.public.get('/event', (req, res) => {
      if (cfg.showOnMap === false) return res.json({ shown: false });
      res.json({
        shown: true,
        name: String(cfg.eventName || '').slice(0, 80),
        x: num(cfg.eventX, 0),
        y: num(cfg.eventY, 0),
        radius: Math.max(10, Math.min(num(cfg.eventRadius, 500), 5000)),
      });
    });
  },
};
