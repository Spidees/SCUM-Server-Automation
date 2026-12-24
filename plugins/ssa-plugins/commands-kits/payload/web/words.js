/* Chat Commands & Kits — admin UI, the label tables: what each system message is called, the token
 * palettes and which tokens each message is filled with. Functions rather than constants, because a
 * plugin's locale data is merged only after every plugin script has run. plugin.js loads this file. */
(function () {
  'use strict';
  var T = SSA.t;

  // Labels only: the fields come from the backend's defaults (`META.defaultMessages`); an unnamed key is humanised.
  function msgLabels() {
    return {
      cooldown: T('pl.commands-kits.msglabel.cooldown', 'Cooldown not elapsed'),
      alreadyClaimed: T('pl.commands-kits.msglabel.alreadyClaimed', 'Already claimed (one-time)'),
      groupLocked: T('pl.commands-kits.msglabel.groupLocked', 'Locked by an exclusive group'),
      maxClaims: T('pl.commands-kits.msglabel.maxClaims', 'Claim limit reached'),
      notAllowed: T('pl.commands-kits.msglabel.notAllowed', 'Player not allowed'),
      insufficient: T('pl.commands-kits.msglabel.insufficient', "Can't afford it"),
      notInGame: T('pl.commands-kits.msglabel.notInGame', 'Not fully spawned in'),
      inflight: T('pl.commands-kits.msglabel.inflight', 'Already on its way'),
      spawnFailed: T('pl.commands-kits.msglabel.spawnFailed', 'Delivery / spawn failed'),
      notLinked: T('pl.commands-kits.msglabel.notLinked', 'Account not linked to Discord'),
      emptyKit: T('pl.commands-kits.msglabel.emptyKit', 'Kit has nothing in it yet'),
      closed: T('pl.commands-kits.msglabel.closed', 'Outside its time window'),
      // Two windows, two lines, and they must stay two when this is translated: one is the clock on
      // the player's wall and the other is the hour it is inside the game, which on a server running
      // at eight game hours to the real one are nothing like each other.
      closedGame: T('pl.commands-kits.msglabel.closedGame', 'Outside its in-game time window'),
      partial: T('pl.commands-kits.msglabel.partial', 'Part of the kit did not arrive'),
      // The charge has THREE outcomes, so the sentence about it does too. Keep them apart when you
      // translate: one says the money definitely moved, one says it definitely did not, and one says
      // nobody can tell — and a player reading the wrong one goes to an admin for the wrong thing.
      partialUnpaid: T('pl.commands-kits.msglabel.partialUnpaid', 'Part did not arrive AND the payment was refused'),
      partialUnknown: T('pl.commands-kits.msglabel.partialUnknown', 'Part did not arrive AND the payment is unconfirmed'),
      spawnRefused: T('pl.commands-kits.msglabel.spawnRefused', 'The game refused the spawn (stale code)'),
      listCut: T('pl.commands-kits.msglabel.listCut', 'The list of who is online was cut'),
      // The words that go INSIDE the sentences above.
      poolMoney: T('pl.commands-kits.msglabel.poolMoney', '{pool} for a money price'),
      poolGold: T('pl.commands-kits.msglabel.poolGold', '{pool} for a gold price'),
      poolFame: T('pl.commands-kits.msglabel.poolFame', '{pool} for a fame price'),
      asofSave: T('pl.commands-kits.msglabel.asofSave', '{asof} when only the last save could answer'),
      curMoney: T('pl.commands-kits.msglabel.curMoney', '{currency} for money'),
      curGold: T('pl.commands-kits.msglabel.curGold', '{currency} for gold'),
      curFame: T('pl.commands-kits.msglabel.curFame', '{currency} for fame'),
      curFree: T('pl.commands-kits.msglabel.curFree', '{currency} for free'),
      windowGame: T('pl.commands-kits.msglabel.windowGame', '{window} for an in-game window'),
      windowGameSpeed: T('pl.commands-kits.msglabel.windowGameSpeed', '{speed} inside that line'),
      windowNeedsUpdate: T('pl.commands-kits.msglabel.windowNeedsUpdate', '{window} when the manager is too old'),
      // The Discord claim panel.
      discordLink: T('pl.commands-kits.msglabel.discordLink', 'Account not linked'),
      discordNone: T('pl.commands-kits.msglabel.discordNone', 'No kit can be claimed from Discord'),
      discordPick: T('pl.commands-kits.msglabel.discordPick', 'Text above the kit menu'),
      discordChoose: T('pl.commands-kits.msglabel.discordChoose', 'Kit menu placeholder'),
      discordFree: T('pl.commands-kits.msglabel.discordFree', 'Price of a free kit'),
      discordStale: T('pl.commands-kits.msglabel.discordStale', 'The kit list changed'),
      discordOffline: T('pl.commands-kits.msglabel.discordOffline', 'Player not in game'),
      discordDelivering: T('pl.commands-kits.msglabel.discordDelivering', 'Delivery in progress'),
      discordDone: T('pl.commands-kits.msglabel.discordDone', 'Kit delivered'),
      discordFailed: T('pl.commands-kits.msglabel.discordFailed', 'Claim failed'),
      discordError: T('pl.commands-kits.msglabel.discordError', 'Something went wrong'),
      discordNotAllowed: T('pl.commands-kits.msglabel.discordNotAllowed', 'Menu: player not allowed'),
      discordGroupLocked: T('pl.commands-kits.msglabel.discordGroupLocked', 'Menu: locked by a group'),
      discordMaxClaims: T('pl.commands-kits.msglabel.discordMaxClaims', 'Menu: claim limit reached'),
      discordCooldown: T('pl.commands-kits.msglabel.discordCooldown', 'Menu: on cooldown'),
      discordAlreadyClaimed: T('pl.commands-kits.msglabel.discordAlreadyClaimed', 'Menu: already claimed'),
      discordNotLinked: T('pl.commands-kits.msglabel.discordNotLinked', 'Menu: linked players only'),
      discordInflight: T('pl.commands-kits.msglabel.discordInflight', 'Menu: already on its way'),
      discordClosed: T('pl.commands-kits.msglabel.discordClosed', 'Menu: outside its time window'),
      discordClosedGame: T('pl.commands-kits.msglabel.discordClosedGame', 'Menu: outside its in-game window'),
      discordUnavailable: T('pl.commands-kits.msglabel.discordUnavailable', 'Menu: any other reason'),
      voteNeeded: T('pl.commands-kits.msglabel.voteNeeded', 'Has not voted yet'),
      voteTaken: T('pl.commands-kits.msglabel.voteTaken', 'Already took the reward for this vote'),
      voteUnreachable: T('pl.commands-kits.msglabel.voteUnreachable', 'scumsa.com could not be asked'),
      voteOff: T('pl.commands-kits.msglabel.voteOff', 'Vote rewards not set up'),
    };
  }
  function msgLabel(key) {
    var labels = msgLabels();
    if (labels[key]) return labels[key];
    var s = String(key).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  // Token palette, grouped — [token, what it shows] so the button can explain itself on hover.
  // Click to insert into the last-focused text field. The TOKEN is never translated: it is written
  // into the owner's own message and read back by the backend. Only the explanation beside it is.
  function tokenGroups() {
    return [
      [T('pl.commands-kits.tokgrp.player', 'Player'), [
        ['{player}', T('pl.commands-kits.tok.player', 'The player’s in-game name')],
        ['{steamid}', T('pl.commands-kits.tok.steamid', 'Their 17-digit SteamID')],
        ['{squad}', T('pl.commands-kits.tok.squad', 'Their squad’s name')],
        ['{squadsize}', T('pl.commands-kits.tok.squadsize', 'Number of members in their squad')],
        ['{ping}', T('pl.commands-kits.tok.ping', 'Their ping')],
        ['{health}', T('pl.commands-kits.tok.health', 'Their health, in percent')],
        ['{sector}', T('pl.commands-kits.tok.sector', 'The map sector they are in, like B2')],
      ]],
      [T('pl.commands-kits.tokgrp.server', 'Server'), [
        ['{server}', T('pl.commands-kits.tok.server', 'The server’s name')],
        ['{online}', T('pl.commands-kits.tok.online', 'Players online right now')],
        ['{maxplayers}', T('pl.commands-kits.tok.maxplayers', 'Server slot limit')],
        ['{date}', T('pl.commands-kits.tok.date', 'Today’s date')],
        ['{time}', T('pl.commands-kits.tok.time', 'Current time')],
        ['{gametime}', T('pl.commands-kits.tok.gametime', 'The time of day in game')],
        ['{temperature}', T('pl.commands-kits.tok.temperature', 'Air temperature in game, in °C')],
        ['{nextrestart}', T('pl.commands-kits.tok.nextrestart', 'Time of the next scheduled restart')],
        ['{restartin}', T('pl.commands-kits.tok.restartin', 'Time left until that restart')],
        ['{address}', T('pl.commands-kits.tok.address', 'The address players connect to')],
        ['{managerversion}', T('pl.commands-kits.tok.managerversion', 'The manager’s version')],
      ]],
      [T('pl.commands-kits.tokgrp.money', 'Money'), [
        ['{money}', T('pl.commands-kits.tok.money', 'Bank account balance — the pool a cost is taken from')],
        ['{cash}', T('pl.commands-kits.tok.cash', 'Cash on hand — a legacy field the game leaves empty on current builds')],
        ['{gold}', T('pl.commands-kits.tok.gold', 'Gold balance')],
      ]],
      [T('pl.commands-kits.tokgrp.stats', 'Stats'), [
        ['{fame}', T('pl.commands-kits.tok.fame', 'Fame points')],
        ['{kills}', T('pl.commands-kits.tok.kills', 'Total kills')],
        ['{deaths}', T('pl.commands-kits.tok.deaths', 'Total deaths')],
        ['{kd}', T('pl.commands-kits.tok.kd', 'Kill / death ratio')],
        ['{pvpkills}', T('pl.commands-kits.tok.pvpkills', 'Players killed (PvP)')],
        ['{headshots}', T('pl.commands-kits.tok.headshots', 'Headshot kills')],
        ['{zombiekills}', T('pl.commands-kits.tok.zombiekills', 'Puppets killed')],
        ['{animalkills}', T('pl.commands-kits.tok.animalkills', 'Animals killed')],
        ['{longestkill}', T('pl.commands-kits.tok.longestkill', 'Longest kill, in metres')],
        ['{lockspicked}', T('pl.commands-kits.tok.lockspicked', 'Locks picked')],
        ['{fishcaught}', T('pl.commands-kits.tok.fishcaught', 'Fish caught')],
        ['{distance}', T('pl.commands-kits.tok.distance', 'Distance travelled, in metres')],
        ['{playtime}', T('pl.commands-kits.tok.playtime', 'Total time played (e.g. 3d 4h)')],
        ['{survived}', T('pl.commands-kits.tok.survived', 'Longest time survived')],
      ]],
      [T('pl.commands-kits.tokgrp.attributes', 'Attributes'), [
        ['{strength}', T('pl.commands-kits.tok.strength', 'Strength attribute')],
        ['{constitution}', T('pl.commands-kits.tok.constitution', 'Constitution attribute')],
        ['{dexterity}', T('pl.commands-kits.tok.dexterity', 'Dexterity attribute')],
        ['{intelligence}', T('pl.commands-kits.tok.intelligence', 'Intelligence attribute')],
      ]],
      [T('pl.commands-kits.tokgrp.position', 'Position'), [
        ['{location}', T('pl.commands-kits.tok.location', 'Current position as “X, Y”')],
        ['{x}', T('pl.commands-kits.tok.x', 'Current X coordinate')],
        ['{y}', T('pl.commands-kits.tok.y', 'Current Y coordinate')],
        ['{z}', T('pl.commands-kits.tok.z', 'Current Z coordinate')],
        ['{saved_x}', T('pl.commands-kits.tok.savedx', 'Saved X (needs “Remember position”)')],
        ['{saved_y}', T('pl.commands-kits.tok.savedy', 'Saved Y coordinate')],
        ['{saved_z}', T('pl.commands-kits.tok.savedz', 'Saved Z coordinate')],
      ]],
      [T('pl.commands-kits.tokgrp.args', 'Command args'), [
        ['{args}', T('pl.commands-kits.tok.args', 'Everything the player typed after the command')],
        ['{arg1}', T('pl.commands-kits.tok.arg1', 'The first word after the command')],
        ['{channel}', T('pl.commands-kits.tok.channel', 'The chat channel they used')],
        ['{prefix}', T('pl.commands-kits.tok.prefix', 'The command prefix players type, like /')],
      ]],
      [T('pl.commands-kits.tokgrp.vote', 'Vote'), [
        ['{votelink}', T('pl.commands-kits.tok.votelink', 'The address players vote for this server at')],
        ['{rewardcmd}', T('pl.commands-kits.tok.rewardcmd', 'The command of the vote reward kit, without the prefix')],
        ['{rewards}', T('pl.commands-kits.tok.rewards', 'The names of the vote reward kits')],
      ]],
    ];
  }
  // What this reward costs, so a paid kit can say so on the way OUT rather than only in the refusal
  // read by somebody who cannot afford it. Offered on the Commands and Kits screens, where a price
  // exists; the welcome message belongs to no kit, so it is not offered there.
  function costTokens() {
    return [
      ['{pack}', T('pl.commands-kits.tok.pack', 'The name of this kit / command')],
      ['{cost}', T('pl.commands-kits.tok.cost', 'What it costs')],
      ['{currency}', T('pl.commands-kits.tok.currency', 'money, gold or fame')],
    ];
  }
  // The four the in-game window line is built from.
  function windowTokens() {
    return [
      ['{from}', T('pl.commands-kits.mtok.from', 'The in-game hour the window opens')],
      ['{to}', T('pl.commands-kits.mtok.to', 'The in-game hour it closes')],
      ['{now}', T('pl.commands-kits.mtok.now', 'The time in game right now')],
      ['{speed}', T('pl.commands-kits.mtok.speed', 'How many game hours pass per real hour')],
    ];
  }
  // Which tokens each system message is filled with, for its editor's chips.
  var MSG_TOKENS = {
    cooldown: ['{pack}', '{left}', '{h}'],
    insufficient: ['{pack}', '{cost}', '{currency}', '{pool}', '{have}', '{asof}'],
    partial: ['{pack}', '{missing}'], partialUnpaid: ['{pack}', '{missing}'], partialUnknown: ['{pack}', '{missing}'],
    closed: ['{pack}', '{window}'], closedGame: ['{pack}', '{window}'],
    notInGame: ['{player}'],
    windowGame: ['{from}', '{to}', '{now}', '{speed}'], windowGameSpeed: ['{speed}'],
    poolMoney: [], poolGold: [], poolFame: [], asofSave: [], curMoney: [], curGold: [], curFame: [], curFree: [], windowNeedsUpdate: [],
    // The Discord claim panel. Most of these are sent as written; the menu reasons are filled with
    // the kit's name and its wait, and the delivery line with the kit's name.
    discordLink: [], discordNone: [], discordPick: [], discordChoose: [], discordFree: [], discordStale: [],
    discordOffline: [], discordDelivering: [], discordFailed: [], discordError: [],
    discordDone: ['{pack}'], discordCooldown: ['{left}', '{h}', '{pack}'],
    discordClosed: ['{window}', '{pack}'], discordClosedGame: ['{window}', '{pack}'],
    voteNeeded: ['{votelink}', '{prefix}', '{cmd}', '{server}'], voteTaken: ['{left}', '{votelink}'], voteUnreachable: [], voteOff: [],
  };
  // A message, its kit and the player — the tokens a kit's or a command's reply is most often written with.
  var REPLY_TOKENS = ['{player}', '{pack}', '{cost}', '{currency}', '{server}', '{online}', '{maxplayers}', '{votelink}', '{rewardcmd}'];
  var WELCOME_TOKENS = ['{player}', '{server}', '{online}', '{maxplayers}', '{prefix}', '{sector}', '{ping}', '{votelink}', '{rewardcmd}'];
  function msgTokens() {
    return [
      ['{pack}', T('pl.commands-kits.mtok.pack', 'The reward / command this message is about')],
      ['{cmd}', T('pl.commands-kits.mtok.cmd', 'The command that was typed')],
      ['{h}', T('pl.commands-kits.mtok.h', 'Hours left on the cooldown, rounded up')],
      ['{left}', T('pl.commands-kits.mtok.left', 'How long is left, in words — “25m”, “3h 10m”')],
      ['{cost}', T('pl.commands-kits.mtok.cost', 'The cost amount')],
      ['{currency}', T('pl.commands-kits.mtok.currency', 'The cost currency (money / gold / fame)')],
      ['{have}', T('pl.commands-kits.mtok.have', 'What they actually have — “Can’t afford it” only')],
      ['{pool}', T('pl.commands-kits.mtok.pool', 'Which balance that is — “Can’t afford it” only')],
      ['{asof}', T('pl.commands-kits.mtok.asof', 'Says so when only the last save could answer — “Can’t afford it” only')],
      ['{window}', T('pl.commands-kits.mtok.window', 'When it is available again — “Outside its time window” only')],
      ['{missing}', T('pl.commands-kits.mtok.missing', 'What did not arrive — “Part of the kit did not arrive” only')],
    ];
  }

  window.CKWords = {
    msgLabels: msgLabels, msgLabel: msgLabel, tokenGroups: tokenGroups, costTokens: costTokens,
    windowTokens: windowTokens, msgTokens: msgTokens,
    MSG_TOKENS: MSG_TOKENS, REPLY_TOKENS: REPLY_TOKENS, WELCOME_TOKENS: WELCOME_TOKENS,
  };
})();
