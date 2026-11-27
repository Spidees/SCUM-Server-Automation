'use strict';
// Admin alerts. On a manager with `host.notify.kind` and `host.timeline.add`, each alert is a notification
// kind of this plugin's own, which the owner routes or mutes on Settings -> Notifications, plus a row on the
// Events timeline. On an older manager it is `admin.alert`, as before, which reaches both.

const KINDS = new WeakMap();   // host -> { kind id -> the registered kind }

/** Registers the plugin's kinds once at load (`specs`: `[{ id, title, describe? }]`); answers the ids registered. */
function register(host, specs) {
  const kinds = {};
  try {
    if (host.notify && typeof host.notify.kind === 'function' && host.timeline && typeof host.timeline.add === 'function') {
      for (const s of specs) { const k = host.notify.kind(s); if (k && k.ok) kinds[s.id] = k; }
    }
  } catch (e) { /* an older manager: admin.alert below */ }
  KINDS.set(host, kinds);
  return Object.keys(kinds);
}

/** One alert; answers `'kind'` when it went out as the plugin's own kind and `'alert'` when as admin.alert. */
function send(host, id, message, severity) {
  const k = (KINDS.get(host) || {})[id];
  if (k) {
    try { k.send({ description: message }); } catch (e) { /* the bus is down */ }
    try {
      if (host.timeline && typeof host.timeline.add === 'function') host.timeline.add({ severity: severity === 'warning' ? 'warn' : 'info', message });
    } catch (e) { /* timeline optional */ }
    return 'kind';
  }
  try { host.notify('admin.alert', { message, severity }); } catch (e) { /* alerts are optional */ }
  return 'alert';
}

module.exports = { register, send };
