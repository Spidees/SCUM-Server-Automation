/* Loot Zones — admin tab, the words: sentences the backend sent as codes, counted nouns and the labels every screen shares.
 * plugin.js loads this file beside itself and links it once: the names below are its own functions
 * and those of the other files, the same objects; `env.<name>` is a variable plugin.js owns. */
(function () {
  'use strict';
  var env;
  var T = SSA.t;
  var bridgeLabel, bridgeWhere, h;
  /**
   * ── A SENTENCE THE BACKEND SENT AS A CODE ─────────────────────────────────────────────────────
   *
   * The patrol's refusals and the spawn-plan answers travel as English text with `{ code, vars }`
   * beside them (see `coded()` in the backend). A code this page knows is rendered here, in the
   * reader's language and with every control it names built from the panel's own keys and the
   * bridge's own captions; one it does not know falls back to the backend's English, word for word.
   */
  function codedText(c, fallback) {
    if (!c || !c.code) return fallback;
    var v = c.vars || {};
    var n = Number(v.n) || 0;
    var why = v.why == null ? '' : String(v.why);
    var liveOn = bridgeLabel('live', 'enabled', 'Read live player data');
    var liveWhere = bridgeLabel('live', 'where', 'Position, facing and speed');
    switch (c.code) {
      case 'no_bridge_answer':
        return T('pl.loot-zones.c.noBridge', 'The bridge did not answer: not deployed, not running, or too old.');
      case 'bridge_silent':
        return T('pl.loot-zones.c.bridgeSilent', 'The bridge is not answering. Check it is installed, running and switched on.');
      case 'server_stopped':
        return T('pl.loot-zones.c.serverStopped', 'The game server is not running, so the bridge cannot be asked. Start the server.');
      case 'unserved':
        return T('pl.loot-zones.c.unserved', 'The bridge waits for a scumsa.com account and serves nothing yet.');
      case 'protocol':
        return T('pl.loot-zones.c.protocol', 'This SSA Bridge is too old for this manager. Update the bridge.');
      case 'module_missing':
        return T('pl.loot-zones.c.moduleMissing', 'This SSA Bridge has no module "{module}". Update the bridge.', { module: v.module || '' });
      case 'module_off':
        return T('pl.loot-zones.c.moduleOff', 'The bridge module "{module}" is switched off, so this cannot be read. Turn it on under {where}.',
          { module: v.module || '', where: bridgeWhere() });
      case 'module_refused':
        return T('pl.loot-zones.c.moduleRefused', 'The bridge module "{module}" refused this read. See the manager log for why.',
          { module: v.module || '' });
      case 'zones_not_known':
        return T('pl.loot-zones.c.zonesNotKnown',
          // The game hands its zone list over only through a player, so the drawing waits for one.
          'The game has not sent its zone list yet. Loot is live; the rectangle appears when a player joins.');
      case 'no_prefix':
        return T('pl.loot-zones.c.noPrefix', 'The zone name prefix is empty. Fill it in where this tab sets up the rectangle.');
      case 'old_manager':
        return T('pl.loot-zones.c.oldManager',
          'This manager is older than the spawn-plan reading. Update the manager to {version} or newer for this part.',
          { version: v.version || '5.20.0' });
      case 'players_unknown':
        return T('pl.loot-zones.c.playersUnknown',
          'Player positions are unknown, so nothing was done. Turn on "{a}" and "{b}" under {where}.',
          { a: liveOn, b: liveWhere, where: bridgeWhere() });
      case 'no_positions':
        return T('pl.loot-zones.c.noPositions',
          'No guard sent: player positions are unknown. Turn on "{a}" and "{b}" under {where}.',
          { a: liveOn, b: liveWhere, where: bridgeWhere() });
      case 'not_removed':
        return T('pl.loot-zones.c.notRemoved', '{kind}: not removed. Turn on "{switch}" under {where}.', {
          kind: v.kind || '',
          'switch': v.key ? bridgeLabel('despawn', v.key, v.label || v.key) : (v.label || ''),
          where: bridgeWhere(),
        });
      case 'loose':
        return T('pl.loot-zones.c.loose', 'Guards outside the zone not taken back yet: {n}. {why}', { n: n, why: why });
      case 'stuck':
        return T('pl.loot-zones.c.stuck', 'Guards that walked out and could not be removed: {n}. {why} Retried next round.',
          { n: n, why: why });
      case 'spots_dropped':
        return T('pl.loot-zones.c.spotsDropped', 'Guard places left out, no room to stand within 30 m: {n} ({why}). Retried later.',
          { n: n, why: why });
      case 'ground_why':
        return T('pl.loot-zones.c.groundWhy', 'Some guard places could not be settled on the ground this round: {why}',
          { why: why });
      case 'half_typed':
        return T('pl.loot-zones.c.halfTyped', 'Named points missing a number, skipped: {n}. Fill all three, or remove the point.',
          { n: n });
      case 'more_unused':
        return T('pl.loot-zones.c.moreUnused', 'More named points unused: {n}. Press "Check this spot" on each in its guard.',
          { n: n });
      case 'pool_why':
        return T('pl.loot-zones.c.poolWhy', 'This zone is still finding places; the last check failed: {why} Retrying in seconds.',
          { why: why });
      case 'pool_rest':
        return T('pl.loot-zones.c.poolRest',
          'This zone is running out of places of its own. Name points on a guard\'s row, or move the rectangle.');
      case 'no_guard_chosen':
        return T('pl.loot-zones.c.noGuardChosen', 'No guard has been chosen yet, so the places stand empty.');
      case 'window_blind':
        return T('pl.loot-zones.c.windowBlind',
          '"{guard}" has game hours {from} to {to} that are NOT applied: {why} Guards are sent as if none were set.',
          { guard: v.guard || '', from: v.from || '', to: v.to || '', why: why });
      case 'window_closed':
        return T('pl.loot-zones.c.windowClosed', '"{guard}" is outside its game hours ({from} to {to}; now {now}).',
          { guard: v.guard || '', from: v.from || '', to: v.to || '', now: v.now || '' })
          + (v.minutes != null
            ? ' ' + T('pl.loot-zones.c.gameHour', 'A game hour is {n} real minutes.', { n: v.minutes }) : '');
      case 'cooldown':
        return T('pl.loot-zones.c.cooldown', 'No guard sent this round: cooldown, {n} s left.', { n: n });
      case 'post_unchecked':
        return T('pl.loot-zones.c.postUnchecked', 'A place could not be checked: {why}', { why: why });
      case 'spot_removed':
        return T('pl.loot-zones.c.spotRemoved',
          'The game kept removing guards at one spot, so it rests. Move the rectangle or add guard places.');
      case 'post_never_kept':
        return T('pl.loot-zones.c.postNeverKept',
          'A place never kept a guard, so it rests. Widen the search height or name the point yourself.');
      case 'wait_move':
        return T('pl.loot-zones.c.waitMove', 'Places waiting for a spot away from where the last guard fell: {n}.', { n: n });
      case 'resting':
        return T('pl.loot-zones.c.resting', 'Places resting after the game refused a guard: {n}. If it repeats, move the rectangle.',
          { n: n });
      case 'need_player_near':
        return T('pl.loot-zones.c.needPlayerNear',
          'No guard sent: guards need a player within 150 m. Places further than that from everybody: {n}.', { n: n });
      case 'surface_wait':
        return T('pl.loot-zones.c.surfaceWait', 'Surface places waiting while nearby players are underground: {n}.', { n: n });
      case 'near_player':
        return T('pl.loot-zones.c.nearPlayer', 'Places left empty because a player is near: {n}. They fill once clear.', { n: n });
      case 'unplaced':
        return why
          ? T('pl.loot-zones.c.unplacedWhy', 'Places not settled on the ground yet, so nothing is sent: {n}. The last check failed: {why}',
            { n: n, why: why })
          : T('pl.loot-zones.c.unplaced', 'Places not settled on the ground yet, so nothing is sent: {n}. They settle within a minute or so.',
            { n: n });
      case 'over_want':
        return T('pl.loot-zones.c.overWant', 'Places left empty because that guard\'s number is reached: {n}. Raise it, or add a guard with no number.',
          { n: n });
      case 'spare':
        return T('pl.loot-zones.c.spare', 'Places with no guard: {n}. Raise a guard\'s number, add one with no number, or lower "{max}".',
          { n: n, max: labMaxPosts() });
      case 'census_unknown':
        return T('pl.loot-zones.c.censusUnknown', 'Guards could not be counted across the zone ({why}); each place was checked instead.',
          { why: why });
      case 'prefix_empty':
        return T('pl.loot-zones.c.prefixEmpty',
          'Nothing was saved: the zone name prefix cannot be empty. It is how this plugin tells its zones from yours.');
      case 'plugin_off':
        return T('pl.loot-zones.c.pluginOffTop', 'Loot Zones is switched off. Turn on "{control}" at the top of this page first.', { control: labMasterOn() });
      // A loot set or a zone's area that cannot be used. The set is named; the zone is the row's own.
      case 'set_no_root':
        return T('pl.loot-zones.c.setNoRoot', 'This manager gives the plugin no data folder to read loot sets from.');
      case 'set_none':
        return T('pl.loot-zones.zone.noSet', 'No loot set chosen yet, so this zone cannot be switched on.');
      case 'set_bad_name':
        return T('pl.loot-zones.c.setBadName', 'The loot set "{set}" is not a plain folder name. Rename the folder and pick it again.', { set: v.set || '' });
      case 'set_unreadable':
        return T('pl.loot-zones.c.setUnreadable', 'The Zones.json of the loot set "{set}" could not be read ({detail}), so the set cannot be used.', { set: v.set || '', detail: v.detail || '' });
      case 'set_not_json':
        return T('pl.loot-zones.c.setNotJson', 'The Zones.json of the loot set "{set}" is not valid JSON ({detail}).', { set: v.set || '', detail: v.detail || '' });
      case 'set_no_rect':
        return T('pl.loot-zones.c.setNoRect', 'The Zones.json of the loot set "{set}" holds no rectangle.', { set: v.set || '' });
      case 'set_bad_corner':
        return T('pl.loot-zones.c.setBadCorner', 'A rectangle in the Zones.json of the loot set "{set}" has corners that cannot be read.', { set: v.set || '' });
      case 'area_no_centre':
        return T('pl.loot-zones.c.areaNoCentre', 'The zone centre needs two numbers, in centimetres, or use the loot set\'s own area.');
      case 'area_off_map':
        return T('pl.loot-zones.c.areaOffMap', 'The zone centre {x}, {y} is off the map. Stand at the middle of the zone and take your position.', { x: v.x, y: v.y });
      case 'area_no_radius':
        return T('pl.loot-zones.c.areaNoRadius', 'The circle has no radius. Fill the radius in, in centimetres.');
      case 'area_radius_wide':
        return T('pl.loot-zones.c.areaRadiusWide', 'A radius of {m} m is wider than the island. The radius is in centimetres: 1 km is 100000.', { m: v.m });
      case 'area_no_size':
        return T('pl.loot-zones.c.areaNoSize', 'Both rectangle sizes are needed: half the span, in centimetres (400 m across is 20000).');
      case 'area_too_large':
        return T('pl.loot-zones.c.areaTooLarge', '{w} by {h} m is larger than the island. Each size is half the span in centimetres: 400 m is 20000.', { w: v.w, h: v.h });
      case 'area_none':
        return T('pl.loot-zones.c.areaNone', 'The zone has no area yet.');
      case 'places_unreadable':
        return T('pl.loot-zones.c.placesUnreadable', 'The plugin\'s {file} could not be read ({detail}).', { file: 'sentry-places.json', detail: v.detail || '' });
      case 'config_unreadable':
        return T('pl.loot-zones.c.configUnreadable',
          'Nothing was saved: the plugin\'s config.json could not be read. Try again; if it repeats, check nothing holds it open.');
      default:
        return fallback;
    }
  }
  /** One refusal off a patrol row, translated when the row carried its code. */
  function refusalText(pat, s) {
    var c = pat && pat.refusalCodes ? pat.refusalCodes[s] : null;
    return codedText(c, String(s == null ? '' : s));
  }
  /**
   * A COUNT AND ITS NOUN TRAVEL TOGETHER, ALWAYS.
   *
   * `n + ' ' + (n === 1 ? 'place' : 'places')` is a translated word glued to a number, which is the
   * one shape that cannot survive a language whose plural does not work that way — and it was the
   * commonest shape on this page. Each of these is one whole phrase per form, written literally at
   * its own key, so a translator sees the number in the sentence it belongs to.
   */
  function nPlaces(n) {
    return n === 1 ? T('pl.loot-zones.n.place.one', '{n} place', { n: n })
      : T('pl.loot-zones.n.place.many', '{n} places', { n: n });
  }
  function nGuards(n) {
    return n === 1 ? T('pl.loot-zones.n.guard.one', '{n} guard', { n: n })
      : T('pl.loot-zones.n.guard.many', '{n} guards', { n: n });
  }
  function nMinutes(n) {
    return n === 1 ? T('pl.loot-zones.n.minute.one', '{n} minute', { n: n })
      : T('pl.loot-zones.n.minute.many', '{n} minutes', { n: n });
  }
  function nSeconds(n) {
    return n === 1 ? T('pl.loot-zones.n.second.one', '{n} second', { n: n })
      : T('pl.loot-zones.n.second.many', '{n} seconds', { n: n });
  }
  function nHours(n) {
    return n === 1 ? T('pl.loot-zones.n.hour.one', '{n} hour', { n: n })
      : T('pl.loot-zones.n.hour.many', '{n} hours', { n: n });
  }
  function nDays(n) {
    return n === 1 ? T('pl.loot-zones.n.day.one', '{n} day', { n: n })
      : T('pl.loot-zones.n.day.many', '{n} days', { n: n });
  }
  /** A SPAWN PLAN is the game's own word for it on this page: one plan is shared by many places. */
  function nPlans(n) {
    return n === 1 ? T('pl.loot-zones.n.plan.one', '{n} spawn plan', { n: n })
      : T('pl.loot-zones.n.plan.many', '{n} spawn plans', { n: n });
  }
  function nElsewhere(n) {
    return n === 1 ? T('pl.loot-zones.n.elsewhere.one', '{n} other place', { n: n })
      : T('pl.loot-zones.n.elsewhere.many', '{n} other places', { n: n });
  }
  /** A place the OWNER named, which is a different thing from a place the zone laid out. */
  function nPoints(n) {
    return n === 1 ? T('pl.loot-zones.n.point.one', '{n} point', { n: n })
      : T('pl.loot-zones.n.point.many', '{n} points', { n: n });
  }
  /** What a roll of a plan MAKES, which is the half the chance never decides. */
  function nCharacters(n) {
    return n === 1 ? T('pl.loot-zones.n.character.one', '{n} character', { n: n })
      : T('pl.loot-zones.n.character.many', '{n} characters', { n: n });
  }
  /**
   * The same count carrying its VERB, because the sentence it finishes is about a state rather than
   * about a number: "{n} changed right now" needs *is* or *are*, and a language that agrees the verb
   * with the noun cannot be given the two halves separately.
   */
  function nPlansChanged(n) {
    return n === 1 ? T('pl.loot-zones.n.planChanged.one', '{n} spawn plan is', { n: n })
      : T('pl.loot-zones.n.planChanged.many', '{n} spawn plans are', { n: n });
  }
  /** The labels this page quotes at itself, each read from the ONE key that also draws the control. */
  function labSentriesOut() { return T('pl.loot-zones.set.sentriesOut', 'Keep sentries out'); }
  function labZombiesOut() { return T('pl.loot-zones.set.zombiesOut', 'Keep zombies out'); }
  function labMaxGuards() { return T('pl.loot-zones.set.maxGuards', 'Guards at the same time'); }
  function labCooldown() { return T('pl.loot-zones.set.cooldown', 'A new guard at most every'); }
  function labOwnPosts() { return T('pl.loot-zones.set.ownPosts', 'Places spread over the zone'); }
  function labMaxPosts() { return T('pl.loot-zones.set.maxPosts', 'At most this many places'); }
  function labTechnical() { return T('pl.loot-zones.more.technical', 'Technical settings'); }
  function labPerGuard() { return T('pl.loot-zones.ovr.only', 'Only for this guard'); }
  function labMasterOn() { return T('pl.loot-zones.set.masterOn', 'Loot Zones'); }
  function labReloadOnSwitch() { return T('pl.loot-zones.set.reloadOnSwitch', 'Reload loot after a switch'); }
  function labConfigMode() { return T('pl.loot-zones.set.configMode', 'Colour and visibility'); }
  function labSave() { return T('pl.loot-zones.save', 'Save'); }
  function labDiscard() { return T('pl.loot-zones.discard', 'Discard changes'); }
  function labWhatIsIn() { return T('pl.loot-zones.zone.whatIsIn', 'What is in this zone?'); }
  function labReconcile() { return T('pl.loot-zones.act.reconcile', 'Check against the game'); }
  function labActivityMode() { return T('pl.loot-zones.set.activityMode', 'Spawning in this zone'); }
  function cardActivity() { return T('pl.loot-zones.card.activity', 'How busy the zone is'); }
  function cardBridge() { return T('pl.loot-zones.card.bridge', 'Bridge'); }
  function cardActions() { return T('pl.loot-zones.card.actions', 'Actions'); }
  function cardRotation() { return T('pl.loot-zones.card.rotation', 'How zones are chosen'); }
  function cardRectangle() { return T('pl.loot-zones.card.rectangle', 'The rectangle players see'); }
  function optRestart() { return T('pl.loot-zones.rot.restart', 'One zone per server restart'); }

  /**
   * ── A ZONE'S NAME AND A VARIANT'S LABEL IN THE READER'S LANGUAGE ───────────────────────────────
   *
   * Zones made from loot sets are named by the plugin ("A0_SmallPort" -> "A0 Small Port") and their
   * variants carry the preset's English label. Both are stored as the owner's values and both stay
   * as stored; while one still equals what the plugin wrote, the page shows it through the locale.
   * A name or label the owner typed is shown as typed. Place words that are town names stay as they are.
   */
  var PLACE_T = {
    SmallPort: function () { return T('pl.loot-zones.where.SmallPort', 'Small Port'); },
    AbandonedBunker: function () { return T('pl.loot-zones.where.AbandonedBunker', 'Abandoned Bunker'); },
    FishFactory: function () { return T('pl.loot-zones.where.FishFactory', 'Fish Factory'); },
    CheeseFactory: function () { return T('pl.loot-zones.where.CheeseFactory', 'Cheese Factory'); },
    Killbox: function () { return T('pl.loot-zones.where.Killbox', 'Killbox'); },
    TisnoPort: function () { return T('pl.loot-zones.where.TisnoPort', 'Tisno Port'); },
    StoneMine: function () { return T('pl.loot-zones.where.StoneMine', 'Stone Mine'); },
    MilitaryHarbour: function () { return T('pl.loot-zones.where.MilitaryHarbour', 'Military Harbour'); },
    BrickFactory: function () { return T('pl.loot-zones.where.BrickFactory', 'Brick Factory'); },
    Hospital: function () { return T('pl.loot-zones.where.Hospital', 'Hospital'); },
    Junkyard: function () { return T('pl.loot-zones.where.Junkyard', 'Junkyard'); },
    Factory: function () { return T('pl.loot-zones.where.Factory', 'Factory'); },
    Airport: function () { return T('pl.loot-zones.where.Airport', 'Airport'); },
    CastleRuins: function () { return T('pl.loot-zones.where.CastleRuins', 'Castle Ruins'); },
    MilitaryBase: function () { return T('pl.loot-zones.where.MilitaryBase', 'Military Base'); },
    Refinery: function () { return T('pl.loot-zones.where.Refinery', 'Refinery'); },
    AbandonedCity: function () { return T('pl.loot-zones.where.AbandonedCity', 'Abandoned City'); },
    NuclearPlant: function () { return T('pl.loot-zones.where.NuclearPlant', 'Nuclear Plant'); },
    Observatory: function () { return T('pl.loot-zones.where.Observatory', 'Observatory'); },
    PowerPlant: function () { return T('pl.loot-zones.where.PowerPlant', 'Power Plant'); },
    RadioStation: function () { return T('pl.loot-zones.where.RadioStation', 'Radio Station'); },
    MilitaryPolygon: function () { return T('pl.loot-zones.where.MilitaryPolygon', 'Military Training Ground'); },
    Sanitarium: function () { return T('pl.loot-zones.where.Sanitarium', 'Sanitarium'); },
    MilitaryBarracks: function () { return T('pl.loot-zones.where.MilitaryBarracks', 'Military Barracks'); },
    RadarStation: function () { return T('pl.loot-zones.where.RadarStation', 'Radar Station'); },
    Castle: function () { return T('pl.loot-zones.where.Castle', 'Castle'); },
    CoalMineEntrance: function () { return T('pl.loot-zones.where.CoalMineEntrance', 'Coal Mine Entrance'); },
    SawMill: function () { return T('pl.loot-zones.where.SawMill', 'Saw Mill'); },
    AirportZeljava: function () { return T('pl.loot-zones.where.AirportZeljava', 'Zeljava Airport'); },
    ZeljavaMilitary: function () { return T('pl.loot-zones.where.ZeljavaMilitary', 'Zeljava Military Area'); },
    Trainyard: function () { return T('pl.loot-zones.where.Trainyard', 'Trainyard'); },
    WeaponsFactory: function () { return T('pl.loot-zones.where.WeaponsFactory', 'Weapons Factory'); },
    Saltworks: function () { return T('pl.loot-zones.where.Saltworks', 'Saltworks'); },
    MotocrossTrack: function () { return T('pl.loot-zones.where.MotocrossTrack', 'Motocross Track'); },
    SmallShipyard: function () { return T('pl.loot-zones.where.SmallShipyard', 'Small Shipyard'); },
  };
  /** "A0_SmallPort" -> "A0 Small Port": the backend's own rule for the name it gives a zone. */
  function spokenName(n) {
    return String(n || '').replace(/_/g, ' ').replace(/([a-z])([A-Z0-9])/g, '$1 $2')
      .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
  }
  /** A loot set's folder name as a place: sector, then the place words through the locale. */
  function setPlaceName(set) {
    var s = String(set || '');
    var m = /^([A-Z]\d)_([A-Za-z]+?)(\d*)$/.exec(s);
    if (!m) return spokenName(s);
    var place = PLACE_T[m[2]] ? PLACE_T[m[2]]() : spokenName(m[2]);
    return m[1] + ' ' + place + (m[3] ? ' ' + m[3] : '');
  }
  /** What the page calls a zone: its own name, through the locale while it is the one the plugin gave it. */
  function zoneName(z) {
    if (!z) return '';
    var name = String(z.name || '').trim();
    if (!name) return z.set ? setPlaceName(z.set) : '';
    var auto = spokenName(z.set);
    if (!auto) return name;
    if (name === auto) return setPlaceName(z.set);
    var tail = name.slice(auto.length);
    return name.indexOf(auto) === 0 && /^ \d+$/.test(tail) ? setPlaceName(z.set) + tail : name;
  }
  /** A zone named in a sentence the backend sent: the zone of that name if the page holds it. */
  function shownName(name) {
    var zs = (env && env.state && env.state.cfg && env.state.cfg.zones) || [];
    var n = String(name == null ? '' : name).trim();
    for (var i = 0; i < zs.length; i++) if (zs[i] && String(zs[i].name || '').trim() === n) return zoneName(zs[i]);
    return n;
  }
  // The preset labels the plugin writes, and the ones its first generator wrote, keyed by their English.
  var PRESET_EN = {
    'NPC guards (level 4-5), no zombies': function () { return T('pl.loot-zones.preset.npc_nozombies', 'NPC guards (level 4-5), no zombies'); },
    'NPC guards (level 4-5) among the zombies': function () { return T('pl.loot-zones.preset.npc', 'NPC guards (level 4-5) among the zombies'); },
    'Razors': function () { return T('pl.loot-zones.preset.razors', 'Razors'); },
    'A horde': function () { return T('pl.loot-zones.preset.zombies', 'A horde'); },
    'Only the sentries, no zombies': function () { return T('pl.loot-zones.preset.sentries_nozombies', 'Only the sentries, no zombies'); },
    'Clean PvP: no sentries, no zombies, no guards': function () { return T('pl.loot-zones.preset.pvp_clean', 'Clean PvP: no sentries, no zombies, no guards'); },
    'NPC guards by day, Razors at night': function () { return T('pl.loot-zones.preset.day_npc_night_razors', 'NPC guards by day, Razors at night'); },
    'Quiet by day, Razors at night': function () { return T('pl.loot-zones.preset.night_razors', 'Quiet by day, Razors at night'); },
    // The first generator's wording of the same three presets: shown as today's preset.
    'Guards (lvl 4-5), no zombies': function () { return T('pl.loot-zones.preset.npc_nozombies', 'NPC guards (level 4-5), no zombies'); },
    'Guards (lvl 4-5) among the zombies': function () { return T('pl.loot-zones.preset.npc', 'NPC guards (level 4-5) among the zombies'); },
    'Guards by day, Razors at night': function () { return T('pl.loot-zones.preset.day_npc_night_razors', 'NPC guards by day, Razors at night'); },
  };
  /** A variant's label: through the locale while it is a preset's own (with its "sentries" ending and number). */
  function variantName(label) {
    var s = String(label == null ? '' : label);
    var m = /^(.*?)(, sentries (out|stay))?( \(\d+\))?$/.exec(s);
    if (!m || !PRESET_EN[m[1]]) return s;
    var base = PRESET_EN[m[1]]();
    if (m[3] === 'out') base = T('pl.loot-zones.preset.sentriesOut', '{label}, sentries out', { label: base });
    else if (m[3] === 'stay') base = T('pl.loot-zones.preset.sentriesStay', '{label}, sentries stay', { label: base });
    return base + (m[4] || '');
  }

  /**
   * "(12 min ago)" is the only text on this tab that changes while nothing happens. Written into
   * the card as plain text, it made every poll that crossed a minute draw a DIFFERENT page, so
   * `render({ ifChanged })` threw the whole tab away and drew it again: open dropdowns shut and every
   * card repainted, once a minute, on a page where nothing had moved. So it becomes a `.lz-ago`
   * span, which `render()` leaves out of the comparison and updates in place.
   */
  var AGO_MARK = '\uE000';
  function withAgo(text, shown) {
    var s = String(text);
    if (shown == null || s.indexOf(AGO_MARK) < 0) return s;
    var out = [];
    s.split(AGO_MARK).forEach(function (part, i) {
      if (i) out.push(h('span', { class: 'lz-ago' }, String(shown)));
      if (part) out.push(part);
    });
    return out;
  }
  function withoutAgo(html) {
    return String(html).replace(/(<span class="lz-ago">)[^<]*(<\/span>)/g, '$1$2');
  }

  (window.LZParts = window.LZParts || {}).text = {
    give: function (env) {
      env.AGO_MARK = AGO_MARK; env.cardActions = cardActions; env.cardActivity = cardActivity;
      env.cardBridge = cardBridge; env.cardRectangle = cardRectangle; env.cardRotation = cardRotation;
      env.codedText = codedText; env.labActivityMode = labActivityMode; env.labConfigMode = labConfigMode;
      env.labCooldown = labCooldown; env.labDiscard = labDiscard; env.labMasterOn = labMasterOn;
      env.labMaxGuards = labMaxGuards; env.labMaxPosts = labMaxPosts; env.labOwnPosts = labOwnPosts;
      env.labPerGuard = labPerGuard; env.labReconcile = labReconcile; env.labReloadOnSwitch = labReloadOnSwitch;
      env.labSave = labSave; env.labSentriesOut = labSentriesOut; env.labTechnical = labTechnical;
      env.labWhatIsIn = labWhatIsIn; env.labZombiesOut = labZombiesOut; env.nCharacters = nCharacters;
      env.nDays = nDays; env.nElsewhere = nElsewhere; env.nGuards = nGuards; env.nHours = nHours;
      env.nMinutes = nMinutes; env.nPlaces = nPlaces; env.nPlans = nPlans; env.nPlansChanged = nPlansChanged;
      env.nPoints = nPoints; env.nSeconds = nSeconds; env.optRestart = optRestart; env.refusalText = refusalText;
      env.withAgo = withAgo; env.withoutAgo = withoutAgo;
      env.zoneName = zoneName; env.shownName = shownName; env.setPlaceName = setPlaceName; env.variantName = variantName;
    },
    take: function (e) {
      env = e; bridgeLabel = env.bridgeLabel; bridgeWhere = env.bridgeWhere; h = env.h;
    },
  };
})();
