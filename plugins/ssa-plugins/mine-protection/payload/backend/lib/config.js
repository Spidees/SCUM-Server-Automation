'use strict';

// Mine Protection's settings: the trap catalog, the defaults, and how a stored or posted config is read.

/** Store version 1: `seen` became `handled` (+ `seeded`), `warned` became `offenses` (one each, already warned). */
function pre14Keys(d) {
  if (d.handled == null && Array.isArray(d.seen)) { d.handled = d.seen.map(String); d.seeded = true; }
  if (d.offenses == null && Array.isArray(d.warned)) { d.offenses = {}; for (const sid of d.warned) d.offenses[String(sid)] = 1; }
}

// ── the mine/trap catalog (mirrors the manager's live-map TRAP_CLASSES, keyed by the stable `type`) ──
// `type` matches host.map.world().traps[].type (the class with the _ES suffix stripped, C4 folded).
// `code` is a representative item code used only to fetch a display name + icon for the picker UI.
const TRAP_CATALOG = [
  { type: 'ImprovisedMine',     code: 'ImprovisedMine_ES',     explosive: true },
  { type: 'Mine_01',            code: 'Mine_01_ES',            explosive: true },
  { type: 'Mine_02',            code: 'Mine_02_ES',            explosive: true },
  { type: 'ImprovisedClaymore', code: 'ImprovisedClaymore_ES', explosive: true },
  { type: 'Claymore',           code: 'Claymore_ES',           explosive: true },
  { type: 'PressureCookerBomb', code: 'PressureCookerBomb_ES', explosive: true },
  { type: 'PipeBomb',           code: 'PipeBomb_ES',           explosive: true },
  { type: 'PromTrap',           code: 'PromTrap_ES',           explosive: true },
  { type: 'CartridgeTrap',      code: 'CartridgeTrap_ES',      explosive: false },
  { type: 'StakePitTrap',       code: 'StakePitTrap_ES',       explosive: false },
  { type: 'BarbedSpikeTrap',    code: 'BarbedSpikeTrap_ES',    explosive: false },
  { type: 'FlareTrap',          code: 'FlareTrap_ES',          explosive: false },
  { type: 'SilentAlarm',        code: 'SilentAlarm_ES',        explosive: false },
  { type: 'C4',                 code: 'C4_Pack_ES',            explosive: true },
];
const KNOWN_TYPES = new Set(TRAP_CATALOG.map((t) => t.type));
// Default watch list: the explosive traps that grief players in the open (C4 is a raiding tool placed
// outside flags by design, so it's NOT watched by default — the admin can add it).
const DEFAULT_TYPES = ['ImprovisedMine', 'Mine_01', 'Mine_02', 'ImprovisedClaymore', 'Claymore', 'PressureCookerBomb', 'PipeBomb', 'PromTrap'];

const DEFAULTS = {
  enabled: true,
  pollSeconds: 6,
  marginMeters: 0,                    // extra tolerance around the real flag rectangle (0 = exact flag area)
  watchedTypes: DEFAULT_TYPES.slice(),
  action: 'teleport_to_mine',         // 'teleport_to_mine' | 'warn'
  warningsBeforeAction: 1,            // chat warnings per player before the action kicks in (0 = act at once)
  requireOnline: true,               // only act while the placer is online (needed to teleport them)
  exemptSteamIds: [],
  channel: 'local',                  // in-game chat channel the warn/penalty message shows in for the offender
  message: 'Arming a mine outside your own or your squad\'s flag area is not allowed. Enjoy your own trap.',
  warnMessage: 'Warning: arm mines only inside your own or your squad\'s flag area. The next one takes you with it.',
  // The same two lines per player language (code -> text). Empty means every player reads the text
  // above, or, while that is still the shipped English, the plugin's own translation of it.
  messageI18n: {},
  warnMessageI18n: {},
  // ── the mines a fallen flag leaves behind ──
  // OFF as shipped, so every config written before this existed behaves exactly as it did.
  fallenFlagCleanup: false,
  fallenFlagDelayMinutes: 10,         // a new flag in the area before this keeps the mines
  fallenFlagGraceMinutes: 120,        // how long removal keeps trying after the delay
  fallenFlagTypes: 'all',             // 'all' | 'watched' (only the watched types above)
  fallenFlagCancelBy: 'owner',        // 'owner' (the same owner or their squad) | 'any' (any new flag)
  fallenFlagWake: true,               // ask the bridge's "Work far from players" to load an empty area
  fallenFlagAlert: true,              // an owner alert (Discord + panel) when mines are removed
  fallenFlagAnnounce: false,          // a line in game chat when mines are removed
  fallenFlagMessage: 'The mines left in a fallen flag\'s area have been removed.',
  fallenFlagMessageI18n: {},
  // ── 1.10.0 ──
  // The punishment on its own switch, so an owner can run only the clean-up. `enabled` stays the
  // master switch for the whole plugin, exactly as before.
  punishEnabled: true,
  // ── mines that sit inside NO standing flag area (whatever the reason: the flag fell before this
  // plugin ever saw it, the base was wiped, the mine was armed outside every flag) ──
  // OFF as shipped, like the fallen-flag switch: it removes things from the world.
  orphanCleanup: false,
  orphanTypes: 'watched',             // 'watched' | 'all'
  orphanGraceMinutes: 60,             // how long a mine must be outside every flag before it goes
  orphanOfflineOnly: true,            // never while its placer is online (an unknown placer is not online)
  orphanAlert: true,
  orphanAnnounce: false,
  orphanMessage: 'Mines left outside every flag area have been removed.',
  orphanMessageI18n: {},
  // How long an orphan or manual removal keeps trying (the area has to be loaded to remove a mine).
  removeTryMinutes: 120,
  // Mines sent to the game per removal step, in every kind of removal (1 = one at a time, as before 1.10.3).
  removeBatch: 5,
  // Mines the owner chose to keep: never removed by the orphan clean-up.
  keepMineIds: [],
};
// Channels a targeted DM can be delivered to for one player.
const CHANNELS = ['local', 'global', 'squad', 'admin', 'server'];

// Accept older stored configs: `classes` (class-name prefixes) → `watchedTypes`; `warnFirst` bool →
// `warningsBeforeAction`. Always returns a clean, validated config.
function normalizeConfig(raw) {
  const c = Object.assign({}, DEFAULTS, raw || {});
  const r = (raw && typeof raw === 'object') ? raw : {};
  // ⚠ WHICH LIST THE OWNER WROTE IS A QUESTION ABOUT `raw`, NEVER ABOUT `c`: the merge above has
  // already put the shipped eight under `c.watchedTypes`. Asked of `c`, two things broke at once:
  // - `[]` (the picker's "Clear") is an owner who chose to watch NOTHING; handed the eight back, the
  //   plugin went on punishing every type while that owner's screen read "Watched 0". Key presence,
  //   never truthiness, the same rule as every other list here.
  // - the `classes` migration never ran for an old `classes`-only config (DEFAULTS always supplies
  //   an array), so upgrading silently replaced the owner's chosen subset with all eight.
  if (Array.isArray(r.watchedTypes)) {
    c.watchedTypes = r.watchedTypes;
  } else if (Array.isArray(r.classes)) {
    const picked = new Set();
    for (const pref of r.classes) {
      const p = String(pref || '');
      for (const t of TRAP_CATALOG) if (t.type === p || t.type.indexOf(p) === 0 || t.code.indexOf(p) === 0) picked.add(t.type);
    }
    c.watchedTypes = picked.size ? [...picked] : DEFAULT_TYPES.slice();
  } else {
    c.watchedTypes = DEFAULT_TYPES.slice();
  }
  if (raw && raw.warnFirst != null && raw.warningsBeforeAction == null) c.warningsBeforeAction = raw.warnFirst ? 1 : 0;
  // A list that NAMED types and lost all of them to the filter is a config this build cannot read —
  // a type renamed under an owner — which is not the same as an empty one and is the only case the
  // old fallback was really for. An empty list stays empty.
  const named = c.watchedTypes.length;
  c.watchedTypes = c.watchedTypes.map(String).filter((t) => KNOWN_TYPES.has(t));
  if (named && !c.watchedTypes.length) c.watchedTypes = DEFAULT_TYPES.slice();
  // `Number(x) || 6` turns a deliberate 0 into 6, because 0 is falsy — so an owner asking for the
  // fastest scan silently got the slowest default instead of the 2s floor this line already means
  // to give them. Validate explicitly, the same way the joinDelaySeconds bug elsewhere was fixed.
  c.pollSeconds = Math.max(2, Math.min(120, Number.isFinite(Number(c.pollSeconds)) ? Number(c.pollSeconds) : 6));
  c.marginMeters = Math.max(0, Number(c.marginMeters) || 0);
  // An unreadable value falls back to the DEFAULT, never to 0: `parseInt('x') || 0` read garbage as
  // "act at once", which is the harshest setting there is.
  const warnN = parseInt(c.warningsBeforeAction, 10);
  c.warningsBeforeAction = Math.max(0, Math.min(10, Number.isFinite(warnN) ? warnN : DEFAULTS.warningsBeforeAction));
  c.action = c.action === 'warn' ? 'warn' : 'teleport_to_mine';
  c.enabled = c.enabled !== false;
  c.requireOnline = c.requireOnline !== false;
  c.exemptSteamIds = (Array.isArray(c.exemptSteamIds) ? c.exemptSteamIds : []).map((s) => String(s).trim()).filter(Boolean);
  c.channel = CHANNELS.indexOf(c.channel) >= 0 ? c.channel : 'local';
  c.message = String(c.message || DEFAULTS.message);
  c.warnMessage = String(c.warnMessage || DEFAULTS.warnMessage);
  c.messageI18n = cleanI18n(r.messageI18n);
  c.warnMessageI18n = cleanI18n(r.warnMessageI18n);
  // Fallen flags. Only an explicit `true` switches removal on: it is irreversible, and a config that
  // never named the key is an owner who never chose it. Numbers are validated, never `|| default`,
  // and an unreadable one falls back to the DEFAULT rather than to a bound.
  c.fallenFlagCleanup = r.fallenFlagCleanup === true;
  c.fallenFlagDelayMinutes = boundedNumber(r.fallenFlagDelayMinutes, 1, 1440, DEFAULTS.fallenFlagDelayMinutes);
  c.fallenFlagGraceMinutes = boundedNumber(r.fallenFlagGraceMinutes, 5, 10080, DEFAULTS.fallenFlagGraceMinutes);
  c.fallenFlagTypes = c.fallenFlagTypes === 'watched' ? 'watched' : 'all';
  c.fallenFlagCancelBy = c.fallenFlagCancelBy === 'any' ? 'any' : 'owner';
  c.fallenFlagWake = c.fallenFlagWake !== false;
  c.fallenFlagAlert = c.fallenFlagAlert !== false;
  c.fallenFlagAnnounce = c.fallenFlagAnnounce === true;
  c.fallenFlagMessage = String(c.fallenFlagMessage || DEFAULTS.fallenFlagMessage);
  c.fallenFlagMessageI18n = cleanI18n(r.fallenFlagMessageI18n);
  c.punishEnabled = c.punishEnabled !== false;
  // Orphans. The same rule as the fallen flags: only an explicit `true` removes anything.
  c.orphanCleanup = r.orphanCleanup === true;
  c.orphanTypes = c.orphanTypes === 'all' ? 'all' : 'watched';
  c.orphanGraceMinutes = boundedNumber(r.orphanGraceMinutes, 1, 10080, DEFAULTS.orphanGraceMinutes);
  c.orphanOfflineOnly = c.orphanOfflineOnly !== false;
  c.orphanAlert = c.orphanAlert !== false;
  c.orphanAnnounce = c.orphanAnnounce === true;
  c.orphanMessage = String(c.orphanMessage || DEFAULTS.orphanMessage);
  c.orphanMessageI18n = cleanI18n(r.orphanMessageI18n);
  c.removeTryMinutes = boundedNumber(r.removeTryMinutes, 5, 10080, DEFAULTS.removeTryMinutes);
  c.removeBatch = Math.floor(boundedNumber(r.removeBatch, 1, 20, DEFAULTS.removeBatch));
  c.keepMineIds = [...new Set((Array.isArray(r.keepMineIds) ? r.keepMineIds : [])
    .map((s) => String(s).trim()).filter((s) => /^[\w-]{1,40}$/.test(s)))].slice(0, 5000);
  return c;
}

/** A number inside [min, max], or `dflt` when the value is not a number at all. */
function boundedNumber(v, min, max, dflt) {
  const n = (v === null || v === undefined || v === '') ? NaN : Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : dflt;
}

/** A per-language map as it is stored: a language code to a text that is not blank. */
function cleanI18n(m) {
  const out = {};
  if (!m || typeof m !== 'object' || Array.isArray(m)) return out;
  for (const k of Object.keys(m)) {
    const code = String(k).toLowerCase();
    if (/^[a-z]{2}(?:-[a-z]{2})?$/.test(code) && typeof m[k] === 'string' && m[k].trim()) out[code] = m[k];
  }
  return out;
}

/**
 * A caller's body laid over what is already STORED, one level deep.
 *
 * ⚠ **A SETTING NOBODY SENT IS NOT A SETTING TO RESET.** `normalizeConfig` builds from DEFAULTS,
 * which is what makes reading an older version's config safe — and it means a body naming ONE key
 * replaces every other setting with the shipped default. An owner's exemption list, their watched
 * types, their warning text and their scan interval, gone on a partial save that answers `ok`. The
 * panel POSTs the whole object so nothing has done it yet; a script or a future screen would.
 *
 * By KEY PRESENCE, never truthiness: `"exemptSteamIds": []` is an owner who cleared the list and
 * must stay cleared; an absent key has never been sent. An ARRAY replaces rather than merging.
 */
function overlayConfig(stored, body) {
  const out = Object.assign({}, (stored && typeof stored === 'object') ? stored : {});
  if (!body || typeof body !== 'object') return out;
  for (const k of Object.keys(body)) {
    const b = body[k]; const cur = out[k];
    // A per-language map is sent WHOLE and replaces what is stored: merged, a language the owner
    // cleared would come back from the stored copy.
    if (/I18n$/.test(k)) out[k] = b;
    else if (b && typeof b === 'object' && !Array.isArray(b)
        && cur && typeof cur === 'object' && !Array.isArray(cur)) out[k] = Object.assign({}, cur, b);
    else out[k] = b;
  }
  return out;
}

module.exports = {
  pre14Keys, TRAP_CATALOG, DEFAULT_TYPES, DEFAULTS,
  normalizeConfig, cleanI18n, overlayConfig,
};
