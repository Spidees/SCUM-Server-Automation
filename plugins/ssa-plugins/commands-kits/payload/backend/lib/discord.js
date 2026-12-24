'use strict';

// Commands & Kits: the kit panel in Discord and its buttons.

module.exports = {
  make(host, deps, shared) {
    const {
      blockReason, cfg, claimPack, cooldownLeftH, cooldownLeftMs, curWord, dmLine, fill, fmtLeft, gameClock,
      gameWindowOf, gameWindowWhy, isPaid, langOf, msgText, packId, playerName, replyChannelFor, serverLang, sidOf,
      votes, windowWhy,
    } = deps;

    // ── Discord panel: claim a kit from Discord, exactly as if typed in game ──────
    //
    // One message in a channel with a button; the button opens a private menu of the packs that
    // player can actually claim right now, and picking one runs `claimPack` — the SAME entry point
    // the in-game command uses. Nothing here re-implements a rule: allow/deny, group locks, claim
    // limits, cooldowns, price and the per-player lock all apply because they live behind that one
    // call. A parallel Discord flow would eventually hand out a kit chat would have refused.
    const D_OPEN = 'ck:open', D_PICK = 'ck:pick', D_VOTE = 'ck:vote';
    // Every reply here is private to whoever clicked. discord.js deprecated the `ephemeral: true`
    // option in favour of the flag; 64 is its fixed value in Discord's API, used as the fallback so
    // an older discord.js still gets a private reply rather than a public one.
    const EPHEMERAL = (() => {
      try { return { flags: host.discord.js.MessageFlags.Ephemeral }; } catch { return { flags: 64 }; }
    })();

    /** A short fingerprint of WHAT an option meant when the menu was drawn. */
    function sigOf(s) {
      let h = 5381; const str = String(s);
      for (let k = 0; k < str.length; k++) h = ((h * 33) ^ str.charCodeAt(k)) >>> 0;
      return h.toString(36);
    }
    const packSig = (pack, id) => sigOf(id + '|' + (pack && pack.name) + '|' + ((pack && pack.cost && pack.cost.amount) || 0) + '|' + ((pack && pack.cost && pack.cost.currency) || ''));
    // The owner's sentence (Messages → Discord claim panel), read when it is sent.
    const D_STALE = (lang) => msgText('discordStale', lang);
    /**
     * The language ONE Discord user reads the kit menu in. A linked player has a language of their own
     * (`/lang`, the Field Console); somebody not linked yet has only the language their Discord client
     * runs in, which discord.js hands over as `interaction.locale` ("cs", "pt-BR", "zh-TW"). Mapped onto
     * the languages this server's players may choose, else the server's own. `null` on a manager with no
     * `host.i18n`, which then reads exactly the one text it always did.
     */
    function discordLang(i, steamId) {
      if (!host.i18n) return null;
      if (steamId) { const l = langOf(steamId); if (l) return l; }
      const loc = String((i && i.locale) || '').toLowerCase().replace(/_/g, '-');
      if (loc) {
        let codes = [];
        try { codes = (host.i18n.languages() || []).map((x) => String(x.code).toLowerCase()); } catch { codes = []; }
        const base = loc.split('-')[0];
        const hit = codes.includes(loc) ? loc : (loc === 'zh-cn' && codes.includes('zh')) ? 'zh' : (codes.includes(base) ? base : null);
        if (hit) return hit;
      }
      return serverLang();
    }

    /** Packs an owner has made claimable from Discord (or, for the vote panel, the vote kits), with their list positions. */
    function discordPacks(c, kind) {
      const fits = kind === 'vote' ? votes.isVoteKit : (pack) => pack && pack.enabled !== false && pack.discord === true;
      return (Array.isArray(c.packs) ? c.packs : [])
        .map((pack, i) => ({ pack, i }))
        .filter(({ pack }) => fits(pack));
    }

    // ── a panel's look, and editing a posted panel in place ───────────────────────
    /** The owner's colour, picture and thumbnail on a panel's embed; an unset field leaves today's look. */
    function look(e, p, color) {
      const hex = /^#?([0-9a-f]{6})$/i.exec(String((p && p.color) || '').trim());
      e.setColor(hex ? parseInt(hex[1], 16) : color);
      const pic = (u) => { const s = String(u || '').trim(); return s ? host.discord.imageUrl(s) : null; };
      try { const im = pic(p && p.image); if (im) e.setImage(im); } catch { /* a picture Discord would refuse is left off */ }
      try { const th = pic(p && p.thumbnail); if (th) e.setThumbnail(th); } catch { /* likewise */ }
      return e;
    }
    /**
     * Edit the panel posted last; false when it is gone or the bot cannot read the channel's history,
     * and the caller posts a new one. An edit skips the send-time branding, so the footer is set here.
     */
    async function editKept(kept, embed, components) {
      if (!kept || !kept.channelId || !kept.messageId) return false;
      try {
        const ch = await host.discord.channel(kept.channelId);
        if (!ch || !ch.messages || typeof ch.messages.fetch !== 'function') return false;
        const m = await ch.messages.fetch(kept.messageId);
        if (!m || typeof m.edit !== 'function') return false;
        const b = host.discord.branding();
        if (b && b.text) embed.setFooter(Object.assign({ text: String(b.text) }, typeof b.iconURL === 'string' && /^https?:\/\//i.test(b.iconURL) ? { iconURL: b.iconURL } : {}));
        embed.setTimestamp(new Date());
        await m.edit(host.discord.attachUploads({ embeds: [embed], components, attachments: [] }));
        return true;
      } catch (e) {
        host.logger.debug(`panel edit: ${e && e.message}`);
        return false;
      }
    }
    const keptOf = (k) => { try { const v = host.store.get(k, null); return v && typeof v === 'object' ? v : null; } catch { return null; } };
    const keep = (k, v) => { try { host.store.set(k, v); } catch { /* the next post is a new message */ } };
    const priceText = (pack, lang) => (isPaid(pack.cost)
      ? `${Math.abs(Number(pack.cost.amount) || 0)} ${curWord(pack.cost.currency, lang)}`
      : msgText('discordFree', lang));

    // A manager with plugin feeds lists the panel under Settings, Discord, Plugin feeds. A channel picked
    // there wins; with none picked (or an older manager) the panel posts to this tab's channel as before.
    // The feed's button is `commands-kits:open` and survives a restart; `ck:open` keeps old panels working.
    const panelFeed = (() => {
      if (typeof host.discord.feed !== 'function') return null;
      try {
        const f = host.discord.feed({ id: 'claim-panel', label: 'Kit claim panel', describe: 'The kit claim panel with its button.' });
        return f && f.ok && typeof f.send === 'function' && typeof f.onButton === 'function' ? f : null;
      } catch { return null; }
    })();

    async function postPanel(channelId) {
      const c = cfg();
      const d = c.discord || {};
      const feedChannel = panelFeed ? panelFeed.channel() : null;
      const chId = String(channelId || d.channelId || '');
      if (c.enabled === false) return { ok: false, code: 'off', error: 'the plugin is switched off' };
      if (!chId && !feedChannel) return { ok: false, code: 'noChannel', error: 'no channel is set for the Discord panel' };
      if (!discordPacks(c).length) return { ok: false, code: 'noKits', error: 'no kit is marked "claimable from Discord" yet' };
      const B = host.discord.js;
      // Clamped. These come straight from owner config, and discord.js validates at the SETTER — an
      // over-long title throws here, gets caught by the route wrapper and surfaces as a raw
      // shapeshift error. Worse, the same failure at send time makes `discord.send` return false,
      // and the panel then reports "the bot could not post there (missing channel or permission)",
      // which sends the owner to fix a permission that was never the problem.
      const cut = (s, n) => (typeof s === 'string' && s.length > n ? s.slice(0, n - 1) + '…' : s);
      const e = look(host.discord.embed()
        .setTitle(cut(d.title || claimDefault(), 256))
        .setDescription(cut(d.description || CLAIM_TEXT, 4096)), d, 0xff6a1a);
      const label = String(d.buttonLabel || claimDefault()).slice(0, 80);
      // The panel posted last is edited in place when it is in the same channel; a panel from before
      // this version has no known id and stays as it is until the owner posts once.
      const kept = keptOf('claimPanelMsg');
      if (feedChannel) {
        const buttons = [{ id: 'open', label, style: 'success' }];
        if (kept && kept.via === 'feed' && kept.channelId === feedChannel && typeof panelFeed.edit === 'function') {
          const ed = await panelFeed.edit(kept.messageId, { embed: e, buttons });
          if (ed && ed.ok) return { ok: true, via: 'feed', channelId: feedChannel, id: kept.messageId, edited: true };
        }
        const sent = await panelFeed.send({ embed: e, buttons });
        if (sent && sent.ok) {
          keep('claimPanelMsg', { via: 'feed', channelId: feedChannel, messageId: String(sent.id || ''), at: Date.now() });
          return { ok: true, via: 'feed', channelId: feedChannel, id: sent.id, reposted: !!(kept && kept.channelId === feedChannel) };
        }
        // A refusal (rate limit, bot off) is said as it is; only a feed with no channel falls back.
        if (!sent || sent.code !== 'off') return { ok: false, code: 'postFailed', error: (sent && sent.reason) || 'the bot could not post the panel' };
        if (!chId) return { ok: false, code: 'noChannel', error: 'no channel is set for the Discord panel' };
      }
      const row = host.discord.row(
        new B.ButtonBuilder().setCustomId(D_OPEN).setLabel(label).setStyle(B.ButtonStyle.Success),
      );
      const same = kept && kept.via === 'channel' && kept.channelId === chId;
      if (same && await editKept(kept, e, [row])) return { ok: true, via: 'channel', channelId: chId, id: kept.messageId, edited: true };
      const msg = await host.discord.send(chId, { embeds: [e], components: [row] });
      // `host.discord.send` RETURNS false rather than throwing, so "nothing happened" has to be
      // checked for — the panel would otherwise report a post that never existed.
      if (!msg) return { ok: false, code: 'postFailed', error: 'the bot could not post there (missing channel or permission)' };
      keep('claimPanelMsg', { via: 'channel', channelId: chId, messageId: String(msg.id || ''), at: Date.now() });
      return { ok: true, via: 'channel', channelId: chId, id: msg.id || null, reposted: !!same };
    }
    const CLAIM_TEXT = 'Click below to claim a kit. It is delivered in game, exactly as if you had typed the command yourself.';

    host.discord.onInteraction(async (i) => {
      const isBtn = !!(i && i.isButton && i.isButton());
      const isSel = !!(i && i.isStringSelectMenu && i.isStringSelectMenu());
      if (isBtn && i.customId === D_OPEN) return await answer(i, true);   // a panel posted before plugin feeds
      if (isBtn && i.customId === D_VOTE) return await answer(i, true, 'vote');   // the vote panel's Claim reward
      if (isSel && i.customId === D_PICK) return await answer(i, false);
    });
    if (panelFeed) panelFeed.onButton('open', (i) => answer(i, true));
    // A manager with feed select menus routes the private menu as `commands-kits:pick`; an older one,
    // and a menu opened before an update, still carries `ck:pick` and is answered above.
    const pickFeed = panelFeed && typeof panelFeed.onSelect === 'function' ? panelFeed : null;
    if (pickFeed) pickFeed.onSelect('pick', (i) => answer(i, false));
    const pickId = pickFeed ? 'commands-kits:pick' : D_PICK;

    /** One press on a panel's button (`isBtn`; `kind` 'vote' for the vote panel) or one pick from its private menu. */
    async function answer(i, isBtn, kind) {
      // Every branch below `await`s before returning. `return somePromise()` inside a try does
      // NOT route its rejection through the catch — the function returns first and the rejection
      // escapes unhandled, which made the error handler at the bottom unreachable. The player then
      // saw Discord's own "This interaction failed" instead of the message written for them.
      try {
        const c = cfg();
        // Switched off: the press is answered, with the line that says no kit can be claimed now.
        if (c.enabled === false) return await i.reply({ content: msgText('discordNone', discordLang(i)), ...EPHEMERAL });
        const prof = host.players.linked(i.user.id);
        if (!prof || !prof.steamId) {
          return await i.reply({ content: msgText('discordLink', discordLang(i)), ...EPHEMERAL });
        }
        const steamId = String(prof.steamId);
        // From here on the clicker is a known player, and every line below is in their language.
        const lang = discordLang(i, steamId);
        const playerName = prof.name || prof.playerName || prof.discordUsername || '';

        if (isBtn) {
          const list = discordPacks(c, kind);
          if (!list.length) return await i.reply({ content: msgText('discordNone', lang), ...EPHEMERAL });
          // One vote kit needs no menu: the press is the claim, through the same checks as a pick.
          if (kind === 'vote' && list.length === 1) {
            return await give(i, true, list[0].pack, list[0].i, steamId, playerName, lang);
          }
          const B = host.discord.js;
          // Show WHY a kit cannot be taken rather than hiding it: "the button does nothing" is the
          // complaint an owner gets, and a greyed-out reason answers it before they ask.
          // One reading for the whole menu, and only if a kit on it really has a game window: the
          // menu is drawn in one go, so twenty-five kits must not be twenty-five bridge calls.
          const clock = list.some(({ pack }) => gameWindowOf(pack).on) ? await gameClock() : null;
          const opts = list.slice(0, 25).map(({ pack, i: idx }) => {
            const id = packId(pack, idx);
            const block = blockReason(pack, id, steamId, false, clock);
            // ⚠ **THE FALLBACK USED TO BE THE KEY ITSELF.** `closed`, `notLinked` and `inflight` were
            // never in this table, so a kit out of hours described itself to a player in a Discord
            // menu as the word "closed" — a raw internal name on a screen, which is the same defect
            // this project has one resolver to stop everywhere else. Every reason `blockReason` can
            // return is named here now, and the fallback is a sentence rather than a token.
            const why = block ? fill(msgText({
              notAllowed: 'discordNotAllowed', groupLocked: 'discordGroupLocked', maxClaims: 'discordMaxClaims',
              cooldown: 'discordCooldown', alreadyClaimed: 'discordAlreadyClaimed', notLinked: 'discordNotLinked',
              inflight: 'discordInflight',
              // Both windows get the short form here — a dropdown row is a hundred characters and
              // the full sentence does not fit — but they are still two different reasons, and the
              // one that says "in game" is the one a player must not read as their own evening.
              closed: 'discordClosed', closedGame: 'discordClosedGame',
            }[block] || 'discordUnavailable', lang), {
              left: fmtLeft(cooldownLeftMs(id, pack.cooldownHours, steamId), lang),
              h: cooldownLeftH(id, pack.cooldownHours, steamId),
              window: block === 'closedGame' ? gameWindowWhy(pack, clock, lang) : windowWhy(pack, lang),
              pack: pack.name || id,
            }) : priceText(pack, lang);
            return {
              label: String(pack.name || id).slice(0, 100),
              description: String(why).slice(0, 100),
              value: (idx + '.' + packSig(pack, id)).slice(0, 100),
            };
          });
          const menu = new B.StringSelectMenuBuilder().setCustomId(pickId).setPlaceholder(String(msgText('discordChoose', lang)).slice(0, 150)).addOptions(opts);
          return await i.reply({ content: msgText('discordPick', lang), components: [host.discord.row(menu)], ...EPHEMERAL });
        }

        // A choice. The value carries which pack it MEANT, not just where it sat — an owner editing
        // the kit list while someone has a menu open must not hand them a different kit at a
        // different price.
        const raw = String((i.values || [])[0] || '');
        const dot = raw.indexOf('.');
        const idx = Number(dot < 0 ? raw : raw.slice(0, dot));
        const sig = dot < 0 ? '' : raw.slice(dot + 1);
        const pack = (Array.isArray(c.packs) ? c.packs : [])[idx];
        const id = pack ? packId(pack, idx) : '';
        if (!pack || (pack.discord !== true && !votes.isVoteKit(pack)) || (sig && packSig(pack, id) !== sig)) {
          return await i.update({ content: D_STALE(lang), components: [] });
        }
        await give(i, false, pack, idx, steamId, playerName, lang);
      } catch (e) {
        host.logger.error('discord interaction: ' + e.message);
        try { if (i && !i.replied && i.reply) await i.reply({ content: msgText('discordError', i ? discordLang(i) : null), ...EPHEMERAL }); } catch (x) { /* nothing left to say */ }
      }
    }

    /** Deliver one kit to the clicker: a fresh private reply on a button (`fresh`), the menu rewritten on a pick. */
    async function give(i, fresh, pack, idx, steamId, playerName, lang) {
      const id = packId(pack, idx);
      const say = (content) => (fresh ? i.reply({ content, ...EPHEMERAL }) : i.update({ content, components: [] }));
      // Items are spawned onto the player, so they have to BE there. Saying so beats a kit that
      // silently lands nowhere.
      const online = (() => { try { return (host.players.online() || []).some((p) => String(sidOf(p)) === steamId); } catch { return null; } })();
      if (online === false) return await say(msgText('discordOffline', lang));

      await say(msgText('discordDelivering', lang));
      const out = await claimPack(steamId, playerName, pack, idx, pack.command || '', null);
      const said = out.ok
        ? fill(msgText('discordDone', lang), { pack: pack.name || id })
        : (out.message || msgText('discordFailed', lang));
      // Discord's edit window is FIFTEEN MINUTES, and delivery can outlast it: every item goes
      // through one global, throttled, retried spawn queue, and under a bridge outage on a busy
      // server the queue alone takes longer than that. When the edit is refused the player's
      // private message reads "⏳ Delivering…" for ever — they cannot tell whether they got the
      // kit, and the claim HAS been recorded, so retrying is refused too.
      //
      // They are in game, which is where the kit landed. Say it there instead of swallowing it.
      try { await i.editReply({ content: said }); }
      catch (e) {
        host.logger.warn(`Discord reply to ${playerName || steamId} expired; telling them in game instead`);
        try { await dmLine(steamId, said, { channel: replyChannelFor(pack) }); } catch (x) { /* nothing left to try */ }
      }
    }

    // ── admin API ─────────────────────────────────────────────────────────────────
    host.routes.post('/post-panel', async (req, res) => {
      // Wrapped: the host catches a SYNC throw, but an async one escapes as an unhandled rejection
      // and the browser never gets an answer at all — the panel sits on "Posting…" for ever.
      try {
        const out = await postPanel((req.body || {}).channelId);
        res.json(out);
      } catch (e) { res.json({ ok: false, error: e.message }); }
    });
    host.routes.get('/discord-channels', async (req, res) => {
      // A manager with host.discord.guild hands over the list as plain data; an older one gets the client.
      const gl = host.discord.guild;
      if (gl && typeof gl.channels === 'function') {
        try {
          const r = await gl.channels({ types: [0] });
          return res.json((r && r.ok ? r.channels : []).map((c) => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name)));
        } catch (e) { return res.json([]); }
      }
      const cl = host.discord.client();
      if (!cl) return res.json([]);
      try {
        const g = cl.guilds.cache.first(); if (!g) return res.json([]);
        const all = await g.channels.fetch();
        const out = [];
        all.forEach((ch) => { if (ch && ch.type === 0) out.push({ id: ch.id, name: ch.name }); });
        out.sort((a, b) => a.name.localeCompare(b.name));
        res.json(out);
      } catch (e) { res.json([]); }
    });
    // The claim panel is one message everybody in the channel reads, so a blank title or button gets
    // the built-in words in the SERVER's language, the language the bot speaks in that channel.
    function claimDefault() {
      try { if (host.i18n && typeof host.i18n.t === 'function') return host.i18n.t('pl.commands-kits.default.dc.claim', '🎁 Claim a kit'); }
      catch { /* English below */ }
      return '🎁 Claim a kit';
    }

    return {
      claimDefault, CLAIM_TEXT, D_VOTE, editKept, keep, keptOf, look,
    };
  },
};
