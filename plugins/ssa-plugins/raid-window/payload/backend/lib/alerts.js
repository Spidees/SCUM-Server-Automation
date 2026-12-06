'use strict';

// Raid Window: the manager's own base attack alerts, which may keep an open raid window going.

module.exports = {
  make(host, deps) {
    const { now0, cfg, raids, isOpen, persistRaids, dbReadable, FLAG_ASSET_LIKE, idList } = deps;

    /**
     * Is this alert a base being DAMAGED? Only that may keep a raid going.
     *
     * `raid:alert` also carries stolen cars, opened chests, picked locks and every protection status
     * change, and letting those count kept a raid "going" because somebody's car was taken. Since
     * the manager sends `subType`, an attack is `type: 'raid', subType: 'attack'`. An older manager
     * sends no `subType`, and there the attack is the one `raid` alert that names an `object` — the
     * protection status alerts name none.
     */
    function isAttackAlert(e) {
      if (!e || e.type !== 'raid') return false;
      if (e.subType === 'attack') return true;
      if (e.subType != null) return false;
      const o = e.object;
      if (!o || typeof o !== 'object') return false;
      return o.kind == null || o.kind === 'structure';
    }

    const ALERT_NEAR_CM = 5000;     // the manager's own window for "the base this destruction belongs to"
    /**
     * Which bases an attack alert is about.
     *
     * By WHERE it happened first: the alert carries the position of the destroyed part, and the
     * nearest surviving element of a base within 50 m is that base's (the manager measured no two
     * bases' elements inside that window). Only when there is no position, or nothing near it, the
     * OWNER is used — and the owner of a base is the owner of its FLAG element, never
     * `base.owner_user_profile_id`, which is the founder and names the wrong player on many bases.
     * `null` means the save could not be read.
     */
    function basesForAlert(e) {
      if (!dbReadable()) return null;
      const loc = e && e.location;
      const x = loc ? Number(loc.x) : NaN, y = loc ? Number(loc.y) : NaN, z = loc ? Number(loc.z) : NaN;
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        let near = null;
        try {
          near = host.db.scum.get(
            'SELECT base_id AS baseId, ((location_x - ?) * (location_x - ?) + (location_y - ?) * (location_y - ?)'
            + ' + (location_z - ?) * (location_z - ?)) AS d2 FROM base_element'
            + ' WHERE location_x BETWEEN ? AND ? AND location_y BETWEEN ? AND ? ORDER BY d2 ASC LIMIT 1',
            x, x, y, y, z, z, x - ALERT_NEAR_CM, x + ALERT_NEAR_CM, y - ALERT_NEAR_CM, y + ALERT_NEAR_CM);
        } catch (err) { near = null; }
        const id = near ? Number(near.baseId) : NaN;
        if (Number.isFinite(id) && id > 0 && Math.sqrt(Number(near.d2)) <= ALERT_NEAR_CM) return [id];
      }
      const sid = e && e.ownerSteamId ? String(e.ownerSteamId) : null;
      if (!sid) return [];
      let owned;
      try {
        owned = host.db.scum.all(
          'SELECT DISTINCT be.base_id AS id FROM base_element be'
          + ' JOIN user_profile up ON up.id = be.owner_profile_id'
          + ' WHERE up.user_id = ? AND be.asset LIKE ?',
          sid, FLAG_ASSET_LIKE);
      } catch (err) { return null; }
      return Array.isArray(owned) ? idList(owned.map((r) => r && r.id)) : null;
    }

    // The manager's own base attack alerts. They may only ever EXTEND a window this plugin already
    // opened on the bridge's evidence — never start one.
    host.events.on('raid:alert', (e) => {
      try {
        if (!isAttackAlert(e)) return;
        // Nothing open means nothing an alert may touch, so the database is not asked.
        if (!Object.keys(raids).some((k) => isOpen(raids[k]))) return;
        const c = cfg();
        if (!c.enabled || !c.useOwnerAlerts) return;
        const bases = basesForAlert(e);
        if (!Array.isArray(bases) || !bases.length) return;
        const now = now0();
        let touched = 0;
        for (const id of bases) {
          const r = raids[id];
          if (!r || !isOpen(r)) continue;           // never opens one, only keeps one alive
          if (now > r.lastHitAt) { r.lastHitAt = now; touched++; }
        }
        if (touched) persistRaids();
      } catch (err) { /* an event handler never rejects */ }
    });
  },
};
