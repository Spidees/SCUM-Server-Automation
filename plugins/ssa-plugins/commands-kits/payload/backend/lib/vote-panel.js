'use strict';

// Commands & Kits: the vote panel in Discord. One message with a Vote link button to the server's
// page on scumsa.com and, while a vote kit exists, a Claim reward button that runs the same claim
// as the kit panel. It is posted with a plain send, because a feed's buttons cannot be links.

module.exports = {
  make(host, deps, shared) {
    const { cfg, chatPrefix, claimDefault, CLAIM_TEXT, D_VOTE, editKept, fill, keep, keptOf, look, serverLabel, votes } = deps;

    const REFRESH_MS = 30 * 60 * 1000;
    const KEY = 'votePanelMsg';
    const panelCfg = () => {
      const v = cfg().vote;
      const p = v && typeof v === 'object' && v.panel;
      return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
    };
    // The built-in words, in the server's language: the panel is one message everybody reads. Read
    // through `ENGLISH` when the manager has no translator or it throws.
    const ENGLISH = { i18n: { t: (key, english) => english } };
    const words = (host) => ({
      title: host.i18n.t('pl.commands-kits.default.vote.title', '🗳️ Vote for {server}'),
      description: host.i18n.t('pl.commands-kits.default.vote.description', 'Every vote helps {server} climb the server list on scumsa.com.'),
      reward: host.i18n.t('pl.commands-kits.default.vote.reward', 'Reward: {rewards}. After voting, press Claim reward or type {prefix}{rewardcmd} in game.'),
      voteLabel: host.i18n.t('pl.commands-kits.default.vote.voteLabel', '🗳️ Vote'),
      claimLabel: host.i18n.t('pl.commands-kits.default.vote.claimLabel', '🎁 Claim reward'),
      countName: host.i18n.t('pl.commands-kits.default.vote.countName', 'This month'),
      countValue: host.i18n.t('pl.commands-kits.default.vote.countValue', 'Votes: {votes} · Rank: #{rank}'),
      countNoRank: host.i18n.t('pl.commands-kits.default.vote.countNoRank', 'Votes: {votes}'),
    });
    function defaults() {
      try { if (host.i18n && typeof host.i18n.t === 'function') return words(host); } catch { /* English below */ }
      return words(ENGLISH);
    }
    const cut = (s, n) => { const x = String(s == null ? '' : s); return x.length > n ? x.slice(0, n - 1) + '…' : x; };
    const linkUrl = (link) => { try { const u = new URL('https://' + link); return /^https:$/.test(u.protocol) ? u.href : null; } catch { return null; } };

    /** The embed and its buttons, or a refusal; `count` is this month's reading or null. */
    function build(count) {
      const p = panelCfg();
      const D = defaults();
      const li = votes.linkInfo();
      if (!li.link) return { ok: false, code: 'noLink', error: 'there is no vote link yet: test the vote key or type your own address' };
      const url = linkUrl(li.link);
      if (!url) return { ok: false, code: 'badLink', error: 'the vote link is not a web address' };
      const kits = votes.votePacks();
      const vars = Object.assign({ server: serverLabel() || 'the server', prefix: chatPrefix() }, votes.tokenVars());
      const own = String(p.description || '').trim();
      const text = own || (D.description + (kits.length ? '\n\n' + D.reward : ''));
      const e = look(host.discord.embed()
        .setTitle(cut(fill(String(p.title || '').trim() || D.title, vars), 256))
        .setDescription(cut(fill(text, vars), 4096)), p, 0x2ecc71);
      if (p.showCount !== false && count && count.votes != null) {
        const v = count.rank != null ? D.countValue : D.countNoRank;
        e.addFields({ name: cut(D.countName, 256), value: cut(fill(v, { votes: count.votes, rank: count.rank }), 1024) });
      }
      const B = host.discord.js;
      const buttons = [host.discord.button({ url, style: B.ButtonStyle.Link, label: cut(String(p.voteLabel || '').trim() || D.voteLabel, 80) })];
      if (p.claimButton !== false && kits.length) {
        buttons.push(host.discord.button({ id: D_VOTE, style: B.ButtonStyle.Success, label: cut(String(p.claimLabel || '').trim() || D.claimLabel, 80) }));
      }
      return { ok: true, embed: e, components: [host.discord.row(buttons)] };
    }
    async function monthNow(force) {
      if (panelCfg().showCount === false) return null;
      try { return await votes.month(force); } catch { return null; }
    }

    /** Post the vote panel, or edit the one posted last in the same channel. */
    async function post(channelId) {
      if (cfg().enabled === false) return { ok: false, code: 'off', error: 'the plugin is switched off' };
      const chId = String(channelId || panelCfg().channelId || '');
      if (!chId) return { ok: false, code: 'noChannel', error: 'no channel is set for the vote panel' };
      const b = build(await monthNow(false));
      if (!b.ok) return b;
      const kept = keptOf(KEY);
      const same = !!(kept && kept.channelId === chId);
      if (same && await editKept(kept, b.embed, b.components)) {
        keep(KEY, Object.assign({}, kept, { at: Date.now(), stale: false }));
        return { ok: true, channelId: chId, id: kept.messageId, edited: true };
      }
      const msg = await host.discord.send(chId, { embeds: [b.embed], components: b.components });
      if (!msg) return { ok: false, code: 'postFailed', error: 'the bot could not post there (missing channel or permission)' };
      keep(KEY, { channelId: chId, messageId: String(msg.id || ''), at: Date.now() });
      return { ok: true, channelId: chId, id: msg.id || null, reposted: same };
    }

    // Every 30 minutes the posted panel's count is brought up to date. The manager's own reading needs
    // no site call; without it, one call every 30 minutes at most. A panel that cannot be edited any
    // more is left alone until the owner posts again.
    let refreshing = false;
    host.schedule.every(REFRESH_MS, async () => {
      if (refreshing || cfg().enabled === false) return;
      const kept = keptOf(KEY);
      if (!kept || kept.stale || panelCfg().showCount === false) return;
      if (typeof host.discord.ready === 'function' && !host.discord.ready()) return;
      refreshing = true;
      try {
        const b = build(await monthNow(false));
        if (!b.ok) return;
        if (!(await editKept(kept, b.embed, b.components))) keep(KEY, Object.assign({}, kept, { stale: true }));
      } catch (e) { host.logger.debug(`vote panel refresh: ${e && e.message}`); } finally { refreshing = false; }
    });

    // ── admin API ─────────────────────────────────────────────────────────────
    host.routes.post('/vote/post-panel', async (req, res) => {
      try { res.json(await post((req.body || {}).channelId)); } catch (e) { res.json({ ok: false, code: 'postFailed', error: e.message }); }
    });
    // What the tab's two previews need: the bot's footer, the server's name, the built-in words and
    // where each panel was posted last.
    host.routes.get('/panels', (req, res) => {
      let brand = null;
      try { brand = host.discord.branding(); } catch { brand = null; }
      const at = (k) => { const v = keptOf(k); return v ? { channelId: v.channelId || null, at: v.at || null, stale: !!v.stale } : null; };
      res.json({
        branding: brand && brand.text ? { text: String(brand.text), icon: typeof brand.iconURL === 'string' && /^https?:\/\//i.test(brand.iconURL) ? brand.iconURL : null } : null,
        server: serverLabel() || '',
        claim: { title: claimDefault(), button: claimDefault(), description: CLAIM_TEXT, posted: at('claimPanelMsg') },
        vote: Object.assign(defaults(), { posted: at(KEY) }),
      });
    });

    return { post };
  },
};
