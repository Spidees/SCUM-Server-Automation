'use strict';

// Discord Embeds styler: the custom live embeds, each one message kept up to date in its channel.

module.exports = {
  make(host, deps) {
    const {
      S, SH, botUp, editor, fitLimits, forget, held, record, resolveModel, tokenMapForTemplate,
    } = deps;

    // ── Custom live embeds ──────────────────────────────────────────────────────
    // Design your own embed, point it at a channel + refresh interval, and the plugin keeps ONE
    // message there up to date (edits it in place) with live server data — just like the built-in
    // status embed. Tokens resolve from a GLOBAL data map (all sources), so you can put anything in.

    const loadCustom = () => held('custom', []);
    const lastPost = {};
    // The last failure logged per embed: a refresh that fails the same way every interval logs it once.
    const failSaid = {};
    // What each custom embed last put in Discord: `{ sig, channelId, msgId, msg, at }`. A refresh
    // whose message would come out byte-identical is not sent — every check used to fetch the message
    // and edit it regardless, two Discord calls per embed per interval for a message that had not
    // changed. The Message object is kept too, so a changed payload is one call rather than two;
    // an edit through it that fails falls back to fetching by id, then to posting a new one, exactly
    // as before. A message somebody deletes in Discord is forgotten on the bot's delete event, and an
    // unchanged message is still re-edited every ten minutes, which catches a delete that was missed
    // (the bot offline at the time).
    const lastSent = {};
    // How long an unchanged message goes before it is re-edited anyway. A setting (minutes) now.
    const reverifyMs = () => Math.max(1, Number(S().liveEmbeds.reverifyMinutes) || 10) * 60000;
    /**
     * What each custom live embed last did, for the Activity screen: when, whether it worked, why
     * not, and the message it keeps updated. Every refresh that reached Discord moves it; a refresh
     * skipped because nothing changed does not.
     *
     * The activity LOG gets a line only when the outcome CHANGES (the first post, a new post after
     * the message was deleted, the first failure, the recovery, a different failure). An embed that
     * edits itself every minute would otherwise fill the log with "updated" and push every send
     * and click out of it.
     */
    const liveState = {};
    function noteLive(ce, out, how) {
      const prev = liveState[ce.id] || null;
      const now = { at: Date.now(), ok: out.ok === true, code: out.code || '', why: out.why || '', how: how || '',
        messageId: (out.messageId || (prev && prev.messageId) || ''), lastOkAt: out.ok === true ? Date.now() : (prev ? prev.lastOkAt : 0) };
      liveState[ce.id] = now;
      const changed = !prev || prev.ok !== now.ok || (!now.ok && prev.code !== now.code) || how === 'posted' || how === 'reposted';
      if (!changed) return;
      record({ kind: 'live', ok: now.ok, code: now.ok ? how : now.code, why: now.why, title: ce.name || ce.id,
        channelId: String(ce.channelId || ''), messageId: now.messageId, liveId: ce.id });
    }
    SH.liveStatus = () => loadCustom().map((ce) => {
      const st = liveState[ce.id] || {};
      const ids = held('customMsg', {});
      return {
        id: ce.id, name: ce.name || '', channelId: ce.channelId || '', enabled: ce.enabled !== false,
        intervalSec: Math.max(15, Number(ce.intervalSec) || S().liveEmbeds.defaultIntervalSec || 60),
        lastAt: st.at || null, lastOkAt: st.lastOkAt || null, ok: st.at ? st.ok : null,
        code: st.code || '', why: st.why || '', messageId: ids[ce.id] || st.messageId || '',
      };
    });
    // A message deleted in Discord should come back on its next refresh, not ten minutes later, so a
    // delete drops what was remembered about it. A live message is posted once and edited across
    // restarts: a manager with `host.discord.watch` watches it and reports its delete, also one made
    // while it was down; an older one gets a listener on the bot itself, taken off on unload.
    let deleteWatch = null;
    const watching = new Set();
    const canWatch = () => !!(host.discord && typeof host.discord.watch === 'object' && host.discord.watch
      && typeof host.discord.watch.message === 'function' && host.events && typeof host.events.on === 'function');
    const dropSent = (id) => { for (const k of Object.keys(lastSent)) if (lastSent[k] && lastSent[k].msgId === id) delete lastSent[k]; };
    // Watch the message a live embed keeps, once per message per run; a repost lets the old one go.
    const KEEP = new Set(['too_many', 'not_bot', 'bad_id', 'bad_tag', 'no_message']);   // asking again changes nothing
    function watchLive(ce, msgId, oldId) {
      if (!canWatch() || !msgId) return;
      const w = host.discord.watch;
      if (oldId && oldId !== msgId) { watching.delete(oldId); try { Promise.resolve(w.unwatch(oldId)).catch(() => {}); } catch (e) { /* gone */ } }
      if (watching.has(msgId)) return;
      watching.add(msgId);
      const tag = ('live:' + ce.id).replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 64);
      Promise.resolve().then(() => w.message({ channelId: String(ce.channelId), messageId: msgId, tag }))
        .then((r) => { if (!r || (r.ok !== true && !KEEP.has(r.code))) watching.delete(msgId); }, () => watching.delete(msgId));
    }
    function watchDeletes() {
      if (deleteWatch) return;
      try {
        if (canWatch()) {
          deleteWatch = (e) => {
            if (!e || e.watched !== true || e.messageId == null) return;
            watching.delete(String(e.messageId));
            dropSent(String(e.messageId));
          };
          host.events.on('discord:messageDeleted', deleteWatch);
          return;
        }
        const client = host.discord && typeof host.discord.client === 'function' ? host.discord.client() : null;
        if (!client || typeof client.on !== 'function') return;
        deleteWatch = (msg) => {
          const id = msg && msg.id != null ? String(msg.id) : '';
          if (id) dropSent(id);
        };
        client.on('messageDelete', deleteWatch);
        if (typeof host.onUnload === 'function') {
          host.onUnload(() => { try { (client.off || client.removeListener).call(client, 'messageDelete', deleteWatch); } catch (e) { /* client gone */ } });
        }
      } catch (e) { deleteWatch = null; }
    }
    function payloadSig(channelId, payload) {
      try {
        return require('crypto').createHash('sha1').update(String(channelId) + '\n' + JSON.stringify(payload)).digest('hex');
      } catch (e) { return null; }       // nothing to compare against → always send
    }
    async function refreshCustom(ce, force) {
      // Each silent exit names itself. "Nothing happened" was the same answer for six different
      // reasons, and the panel printed the cheerful one for all of them.
      // A `code` for the panel to translate; `why` stays as the English for an older panel.
      if (!ce || !ce.model) return { ok: false, code: 'embed_empty', why: 'that embed has nothing in it yet' };
      if (!ce.channelId) return { ok: false, code: 'no_channel', why: 'no channel is set for this embed' };
      if (ce.enabled === false) return { ok: false, code: 'embed_off', why: 'this embed is switched off' };
      if (!editor) return { ok: false, code: 'no_editor', why: 'the editor half of the plugin is not loaded' };
      const interval = Math.max(15, Number(ce.intervalSec) || S().liveEmbeds.defaultIntervalSec || 60) * 1000;
      if (!force && lastPost[ce.id] && (Date.now() - lastPost[ce.id]) < interval) return { ok: true, skipped: true };
      lastPost[ce.id] = Date.now();
      const out = await refreshInner(ce, force);
      if (out && !out.skipped) noteLive(ce, out, out.how);
      return out;
    }
    async function refreshInner(ce, force) {
      try {
        const m = fitLimits(resolveModel(ce.model, tokenMapForTemplate(ce.model)));
        const e = editor.apiEmbed(m);
        // An answer, never `undefined`: `/custom/post` read anything that was not `ok: false` as
        // posted, so a model the editor could not turn into an embed said "Posted" for nothing.
        if (!e) return { ok: false, code: 'not_built', why: 'the embed could not be built from what is in it' };
        const embed = host.discord.js.EmbedBuilder.from(e);
        const payload = { embeds: [embed] };

        // Everything the editor let the owner build, not just the first embed and its buttons.
        // Select menus, the text above the embed and extra embeds were all offered, saved, drawn in
        // the preview — and never sent, because this refresh only ever looked at `buttons`.
        //
        // `content` and `components` are set UNCONDITIONALLY: this edits a message in place, and an
        // edit leaves out whatever the payload leaves out. Sending them only when non-empty meant
        // deleting the last button, or clearing the text, changed nothing in Discord.
        payload.content = (typeof m.content === 'string') ? m.content : '';
        payload.components = editor.components
          ? editor.components(m.buttons || [], m.selects || [])
          : [];
        // Discord takes ten embeds per message; ours is the first.
        (Array.isArray(m.extraEmbeds) ? m.extraEmbeds : []).slice(0, 9).forEach((x) => {
          const ex = editor.apiEmbed(x);
          if (ex) payload.embeds.push(host.discord.js.EmbedBuilder.from(ex));
        });
        watchDeletes();
        // An uploaded picture travels WITH the message; see `host.discord.attachUploads` (absent on an older manager).
        if (typeof host.discord.attachUploads === 'function') host.discord.attachUploads(payload);
        const sig = payloadSig(ce.channelId, payload);
        const ids = held('customMsg', {});
        const prev = lastSent[ce.id];
        const same = !!(prev && sig && prev.sig === sig && prev.channelId === ce.channelId && ids[ce.id] && prev.msgId === ids[ce.id]);
        if (!force && same && (Date.now() - prev.at) < reverifyMs()) return { ok: true, skipped: true, unchanged: true };
        const remember = (msg, oldId) => {
          lastSent[ce.id] = { sig, channelId: ce.channelId, msgId: String(msg.id), msg, at: Date.now() };
          delete failSaid[ce.id];
          watchLive(ce, String(msg.id), oldId);
        };
        // The kept Message belongs to the channel it was posted in. A changed channel must not edit
        // the old one — it has to reach the fetch below, which fails in the new channel and reposts.
        if (ids[ce.id] && prev && prev.msg && prev.channelId === ce.channelId && prev.msgId === ids[ce.id]) {
          try { await prev.msg.edit(payload); remember(prev.msg); return { ok: true, how: 'updated', messageId: String(prev.msg.id) }; }
          catch { delete lastSent[ce.id]; /* stale object or deleted message → fetch by id below */ }
        }
        const ch = await host.discord.channel(ce.channelId);
        // Say which of the several silent exits happened. The panel used to print
        // "Posted ✓ — keeps updating" for a missing channel, a disabled embed, a bot that cannot see
        // the channel, and a missing editor service alike.
        //
        // And a bot that is not connected at all is not a channel problem: `host.discord.channel()`
        // answers null for both, and "the bot cannot see that channel" sent an owner to check a
        // channel that was fine while the bot was offline.
        if (!ch || !ch.send) {
          return botUp() ? { ok: false, code: 'channel_not_found', why: 'the bot cannot see that channel' }
            : { ok: false, code: 'bot_offline', why: 'the Discord bot is not connected' };
        }
        const hadMsg = !!ids[ce.id];
        const oldId = hadMsg ? String(ids[ce.id]) : '';
        if (ids[ce.id]) {
          // An edit that WORKED has to say so. Returning nothing here made the panel report every
          // successful refresh of an existing message as a failure — which is every refresh after
          // the first one.
          try { const msg = await ch.messages.fetch(ids[ce.id]); await msg.edit(payload); remember(msg); return { ok: true, how: 'updated', messageId: String(msg.id) }; }
          catch { /* message deleted → repost below */ }
        }
        const sent = await ch.send(payload);
        if (sent && sent.id) { ids[ce.id] = sent.id; host.store.set('customMsg', ids); forget('customMsg'); remember(sent, oldId); }
        return { ok: true, how: hadMsg ? 'reposted' : 'posted', messageId: sent && sent.id ? String(sent.id) : '' };
      } catch (err) {
        const said = String(err.message || '');
        if (failSaid[ce.id] !== said) { failSaid[ce.id] = said; host.logger.warn(`custom embed "${ce.id}" failed: ${said}`); }
        return { ok: false, code: 'post_failed', detail: String(err.message || ''), why: err.message };
      }
    }
    // The master switch stops the loop; every embed keeps its settings and its message in Discord
    // stays as it last was. A loop that is still busy with the previous round is not started again.
    let liveBusy = false;
    host.schedule.every(15000, async () => {
      if (S().enabled === false || !S().liveEmbeds.enabled || liveBusy) return;
      liveBusy = true;
      try { for (const ce of loadCustom()) { try { await refreshCustom(ce, false); } catch (e) { /* refreshCustom answers, never throws */ } } }
      finally { liveBusy = false; }
    });

    return { lastSent, loadCustom, refreshCustom };
  },
};
