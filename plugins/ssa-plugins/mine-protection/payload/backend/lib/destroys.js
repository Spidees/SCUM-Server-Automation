'use strict';

// Mine Protection: one destroy of a placed mine, sent the way the bridge's items module asks for it.
//
// A mine can carry something of its own (its charge reads as a few grams of contents), and the items
// module refuses to destroy an item with contents until the caller confirms that they go too
// (`confirm_needed`, the `destroy:CONFIRM:eid:<id>` form). A mine this plugin has decided to remove is
// removed with whatever it holds, so that refusal is answered once with the confirmed form and
// remembered for the mine. Any other refusal about the mine itself is remembered per mine, across
// jobs, and holds it back for a growing while, logged once per mine and reason. A refusal about the
// module (its switch is off) is not the mine's and is left to the job, as before.

const HOLD_MS = [60000, 5 * 60000, 15 * 60000, 60 * 60000, 3 * 3600000, 6 * 3600000];
const REMEMBER = 2000;                 // mines remembered (confirmed form, refusals); oldest go first

const needsConfirm = (r) => !!r && r.ok !== true && r.code === 'refused'
  && (r.reasonCode === 'confirm_needed' || /confirm to delete/i.test(String(r.reason || '')));
const aboutModule = (r) => r.reasonCode === 'switched_off' || /switched off/i.test(String(r.reason || ''));

function remember(map, key, value) {
  if (!map.has(key) && map.size >= REMEMBER) map.delete(map.keys().next().value);
  map.set(key, value);
}

module.exports = {
  HOLD_MS,
  needsConfirm,
  /** `whyOf(reply)` words a refusal the way the job's own notes do. */
  make(host, whyOf) {
    const confirmIds = new Map();      // entity id -> true: this mine needs the confirmed form
    const refused = new Map();         // entity id -> { n, until, why }

    /** Destroy one mine; `m` is the job's record of it, `label` the job's name in the log. */
    async function send(id, m, now, label) {
      const key = String(id);
      const confirmed = m.confirm === true || confirmIds.has(key);
      let r = await host.bridge.destroyItem(`${confirmed ? 'CONFIRM:' : ''}eid:${key}`);
      if (!confirmed && needsConfirm(r)) {
        m.confirm = true;
        remember(confirmIds, key, true);
        host.logger.info(`${label}: mine #${key} holds contents of its own; removing it with them, as the bridge asks`);
        r = await host.bridge.destroyItem(`CONFIRM:eid:${key}`);
      }
      if (r && r.ok) { refused.delete(key); return r; }
      if (r && r.code === 'refused' && !aboutModule(r)) {
        const was = refused.get(key);
        const n = (was ? was.n : 0) + 1;
        const why = String((whyOf && whyOf(r)) || r.reason || r.reasonCode || 'refused');
        const wait = HOLD_MS[Math.min(n, HOLD_MS.length) - 1];
        remember(refused, key, { n, until: now + wait, why });
        if (!was || was.why !== why) {
          host.logger.warn(`${label}: a mine could not be removed: ${why}. Mine #${key} is asked again in ${Math.round(wait / 60000)} min, then less often, never on every pass.`);
        }
      }
      return r;
    }

    /** True while a refused mine is held back: it is neither sent nor queued in a new job. */
    const held = (id, now) => { const e = refused.get(String(id)); return !!e && now < e.until; };
    /** When a held mine may be asked again, or 0. */
    const heldUntil = (id) => { const e = refused.get(String(id)); return e ? e.until : 0; };

    return { send, held, heldUntil };
  },
};
