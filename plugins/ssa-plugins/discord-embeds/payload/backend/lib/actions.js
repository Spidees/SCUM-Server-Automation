'use strict';

// Discord Embeds styler: what a button or a menu choice on a custom embed does, and who may use it.

module.exports = {
  make(host, deps) {
    const {
      EPHEMERAL, S, clean, discordLang, loadCustom, loadStyles, record, reply, replyText, resolveTpl, tokenMapForTemplate,
    } = deps;

    // ── component actions: a custom-embed button or menu choice runs a command or replies ────────
    // One dispatcher across all custom embeds. In-game commands go through host.server.command, and who
    // may press is decided by `actionGate` (role, cooldown, in-flight), not by the bridge's licence.
    // SELECT MENUS are handled as well as buttons: an action keyed MENU_ID::OPTION_VALUE is one option's,
    // a bare MENU_ID is the fallback for any choice, and {picked} carries the option.
    /** The custom ids a message built from `model` really carries, the defaults `btn_<n>` / `select_<n>` included. */
    function idsOf(model) {
      const out = { buttons: new Set(), menus: new Set() };
      if (!model || typeof model !== 'object') return out;
      const own = (c) => String(clean(c && c.custom_id) || clean(c && c.customId) || '');
      (Array.isArray(model.buttons) ? model.buttons : []).forEach((b, i) => {
        if (!b) return;
        const style = b.style || (b.url ? 5 : 1);
        if (String(style) === '5') return;
        out.buttons.add((own(b) || ('btn_' + i)).slice(0, 100));
      });
      (Array.isArray(model.selects) ? model.selects : []).forEach((s, i) => {
        if (!s) return;
        out.menus.add(own(s) || ('select_' + i));
      });
      return out;
    }
    /** Every message model this plugin puts buttons or menus on: live, restyled, sent, booked. */
    function ourModels() {
      const list = [];
      for (const ce of loadCustom()) if (ce && ce.model) list.push({ model: ce.model, actions: ce.actions });
      const styles = loadStyles();
      for (const key of Object.keys(styles)) if (styles[key] && styles[key].model) list.push({ model: styles[key].model, actions: styles[key].actions });
      // Messages sent or booked from the Embeds screen have no click actions, but a click on one of
      // their buttons is still OURS to answer: unanswered, Discord shows "This interaction failed".
      try { for (const h of (host.store.get('history', []) || [])) if (h && h.data) list.push({ model: { buttons: h.data.buttons, selects: h.data.selects } }); } catch (e) { /* list optional */ }
      try { for (const s of (host.store.get('scheduled', []) || [])) if (s && s.data) list.push({ model: { buttons: s.data.buttons, selects: s.data.selects } }); } catch (e) { /* list optional */ }
      return list;
    }
    /**
     * Did THIS plugin put that button (or menu) on a message?
     *
     * Only then should it answer. Another plugin's buttons and menus travel through the same
     * interaction handler, and replying to those would steal the interaction from its real owner.
     *
     * ⚠ THE MENU HALF HAD NO SUCH TEST. A pick in ANY select menu whose option had no action here was
     * answered "Nothing is set up for that choice yet": Chat Commands & Kits' kit menu, Vehicle
     * Rental's vehicle menu, the manager's own menus. Whichever handler answered first won and the
     * other got "already acknowledged", so installing this plugin broke the other plugins' menus.
     */
    function ownsComponent(cid, kind) {
      const id = String(cid || '');
      if (!id) return false;
      for (const m of ourModels()) {
        if (m.actions && (m.actions[id] || (kind === 'menus' && Object.keys(m.actions).some((k) => k.indexOf(id + '::') === 0)))) return true;
        if (idsOf(m.model)[kind].has(id)) return true;
      }
      return false;
    }
    const ownsButton = (cid) => ownsComponent(cid, 'buttons');
    const ownsMenu = (cid) => ownsComponent(cid, 'menus');
    /** What the owner called the clicked control, for the activity log. */
    function labelOf(cid, picked) {
      const id = String(cid || '');
      for (const m of ourModels()) {
        const md = m.model || {};
        const b = (Array.isArray(md.buttons) ? md.buttons : []).find((x, i) => x && (String(clean(x.custom_id) || clean(x.customId) || ('btn_' + i)) === id));
        if (b) return String(b.label || id);
        const sl = (Array.isArray(md.selects) ? md.selects : []).find((x, i) => x && (String(clean(x.custom_id) || clean(x.customId) || ('select_' + i)) === id));
        if (sl) {
          const o = picked ? (sl.options || []).find((x, oi) => x && String(clean(x.value) || ('opt_' + oi)) === String(picked)) : null;
          return String((o && o.label) || sl.placeholder || id);
        }
      }
      return id;
    }

    /**
     * The action for a clicked component, wherever its button lives.
     *
     * Custom live embeds AND the manager's own styled embeds. The editor has always let an owner put
     * a button on a built-in embed — it saved it, previewed it and delivered it — and only custom
     * embeds had anywhere to store what the button DOES. So every button on a built-in embed was
     * unwireable by construction: the best it could ever answer was "nothing is set up for that
     * button yet", for ever, with no way to set anything up. A control that cannot be connected
     * should not be offered; connecting it is the better half of that choice.
     */
    function findAction(key) {
      for (const ce of loadCustom()) { if (ce.actions && ce.actions[key] && ce.actions[key].type) return ce.actions[key]; }
      const styles = loadStyles();
      for (const kind of Object.keys(styles)) {
        const a = styles[kind] && styles[kind].actions;
        if (a && a[key] && a[key].type) return a[key];
      }
      return null;
    }
    /**
     * Who may use this control, and how often. An in-game command runs for WHOEVER clicks; the role and
     * cooldown limits are OPTIONAL and off by default, so buttons owners already set up keep working.
     * The in-flight lock is not optional: a double-click must never run a spawn command twice.
     */
    const actionBusy = new Set();      // "user:key" while one is running
    const actionLast = new Map();      // "user:key" → when it last ran
    function actionGate(i, act, key) {
      const uid = String((i.user && i.user.id) || '');
      const slot = uid + ':' + key;

      const roleId = String(act.roleId || '').trim();
      if (roleId) {
        // `i.member.roles` is a GuildMemberRoleManager in a guild and a plain id array over the
        // gateway's raw shape; accept both rather than trusting one.
        const r = i.member && i.member.roles;
        const has = r && (
          (r.cache && r.cache.has && r.cache.has(roleId))
          || (Array.isArray(r) && r.indexOf(roleId) >= 0)
          || (typeof r.has === 'function' && r.has(roleId))
        );
        if (!has) return { ok: false, code: 'noRole', why: reply(discordLang(i), 'noRole') };
      }

      if (actionBusy.has(slot)) return { ok: false, code: 'busy', why: reply(discordLang(i), 'busy') };

      const cd = Math.max(0, Number(act.cooldownSec) || 0);
      if (cd) {
        const last = actionLast.get(slot) || 0;
        const left = Math.ceil((last + cd * 1000 - Date.now()) / 1000);
        if (left > 0) return { ok: false, code: 'cooldown', why: reply(discordLang(i), 'cooldown', { left }) };
      }
      return { ok: true, slot };
    }

    async function runAction(i, act, extra, key) {
      const m = Object.assign({}, tokenMapForTemplate(act.value || ''), extra || {});
      const lang = discordLang(i);
      if (act.type === 'command') {
        const gate = actionGate(i, act, key || act.value || 'action');
        if (!gate.ok) { try { await i.reply({ content: gate.why, ...EPHEMERAL }); } catch (e) { /* already answered */ } return { code: gate.code }; }
        actionBusy.add(gate.slot);
        let ok = false;
        let confirmed = true;
        let answered = false;
        try {
          // Inside the try, so the `finally` below frees the slot whatever happens. A reply that
          // threw out here (an expired interaction, a Discord hiccup) used to leave the slot in
          // `actionBusy` for the life of the process: that button answered "already running" to
          // that player for ever.
          await i.reply({ content: reply(lang, 'running'), ...EPHEMERAL });
          answered = true;
          const r = await host.server.command(resolveTpl(act.value || '', m));
          ok = !(r && r.ok === false);
          // Manager 5.x forwards the bridge's own `confirmed` flag, and it is the difference between
          // two answers this used to print identically. With NOBODY online and the owner's
          // `allowNoExecutor` switched on, the bridge hands the command to the game's static entry
          // point, which returns void — so `ok` means "handed over" and nothing else: not accepted,
          // not even recognised. Saying "✅ Done." there is the one thing an admin cannot check.
          // The field is ABSENT on every executor-backed call, and absent is a real confirmation, so
          // only an explicit `false` changes the wording — this stays right on an older manager.
          if (r && r.confirmed === false) confirmed = false;
        } catch { ok = false; }
        finally { actionBusy.delete(gate.slot); }
        // The interaction could not be answered at all, so nothing ran and nobody can be told.
        if (!answered) return { code: 'unanswered' };
        // The cooldown starts when the command SUCCEEDED. A failed bridge call should not lock
        // someone out for a minute over something that never happened. An UNCONFIRMED one DOES start
        // it: it may well have run, and the whole reason the lock exists is that a second click on a
        // spawn button means a second item.
        if (ok) actionLast.set(gate.slot, Date.now());
        const said = !ok
          ? reply(lang, 'failed')
          : (confirmed
            ? reply(lang, 'done')
            : reply(lang, 'unconfirmed'));
        try { await i.editReply({ content: said }); } catch {}
        return { code: !ok ? 'failed' : (confirmed ? 'done' : 'unconfirmed') };
      } else if (act.type === 'message') {
        // The flag, not the deprecated `ephemeral:` option — every other reply here already uses it,
        // and discord.js logs a deprecation warning per call for the old one. There is no UI for
        // `act.ephemeral`, so this reply was always private anyway.
        // Private to the clicker, so it is the owner's text in THEIR language when there is one.
        const own = replyText(act, lang);
        const mm = own === (act.value || '') ? m : Object.assign({}, tokenMapForTemplate(own), extra || {});
        await i.reply({ content: resolveTpl(own || '…', mm) || '…', ...EPHEMERAL });
        return { code: 'replied' };
      } else if (act.type === 'announce') {
        // This one WRITES TO A CHANNEL everyone can read, so it takes the same gate as a command.
        // A "message" action only answers the person who clicked and needs no protection.
        const gate = actionGate(i, act, key || act.value || 'announce');
        if (!gate.ok) { try { await i.reply({ content: gate.why, ...EPHEMERAL }); } catch (e) { /* already answered */ } return { code: gate.code }; }
        // Only a post that really went out answers "Sent" and starts the cooldown. A channel the bot
        // cannot see, or a send Discord refused, used to answer "✅ Sent." anyway and lock the player
        // out for the cooldown over a message nobody ever saw.
        let sent = false;
        actionBusy.add(gate.slot);
        try {
          const ch = await host.discord.channel(act.channelId || i.channelId);
          if (ch && typeof ch.send === 'function') {
            const msg = await ch.send(resolveTpl(act.value || '', m) || '…');
            sent = !!msg;
          }
        } catch (e) { sent = false; }
        finally { actionBusy.delete(gate.slot); }
        if (sent) actionLast.set(gate.slot, Date.now());
        await i.reply({ content: sent ? reply(lang, 'sent') : reply(lang, 'notSent'), ...EPHEMERAL });
        return { code: sent ? 'sent' : 'notSent' };
      }
      return { code: 'noAction' };
    }
    /**
     * "Nothing is set up for that" — said only when nobody else has answered.
     *
     * A control of ours with no action may still be meant for another plugin: the editor's own
     * Custom id box says "another plugin handles this id". So this waits a moment and answers only an
     * interaction nobody has replied to or deferred, which is the one Discord would otherwise turn
     * into "This interaction failed" after three seconds.
     */
    const GRACE_MS = 1200;
    function answerIfNobodyDid(i, key, onDone) {
      setTimeout(async () => {
        try {
          if (i.replied || i.deferred) return;
          await i.reply({ content: reply(discordLang(i), key), ...EPHEMERAL });
          if (onDone) onDone();
        } catch (e) { /* somebody answered in the meantime */ }
      }, GRACE_MS);
    }
    const who = (i) => {
      const u = i && i.user;
      return u ? String(u.globalName || u.username || u.tag || u.id || '') : '';
    };
    const noteClick = (i, cid, out, act, picked) => record({
      kind: 'click', ok: ['done', 'sent', 'replied'].indexOf(out) >= 0,
      code: out, title: labelOf(cid, picked), what: act ? act.type : '', key: String(cid || ''),
      who: who(i), userId: String((i && i.user && i.user.id) || ''), channelId: String((i && i.channelId) || ''),
    });
    host.discord.onInteraction(async (i) => {
      try {
        const isBtn = !!(i.isButton && i.isButton());
        const isSel = !!(i.isStringSelectMenu && i.isStringSelectMenu());
        if (!isBtn && !isSel) return;
        const cid = i.customId;
        const actionsOn = S().enabled !== false && S().clickActions.enabled;
        if (isBtn) {
          const act = findAction(cid);
          // The custom id is the key: a cooldown belongs to THAT button, not to every button an
          // owner has configured.
          if (act) {
            // The master switch: a button that does something answers that it is paused, rather
            // than running or going silent.
            if (!actionsOn) {
              try { await i.reply({ content: reply(discordLang(i), 'actionsOff'), ...EPHEMERAL }); } catch (e) { /* already answered */ }
              noteClick(i, cid, 'actionsOff', act);
              return;
            }
            const r = await runAction(i, act, null, cid);
            noteClick(i, cid, (r && r.code) || 'done', act);
            return;
          }
          // No action configured. Returning silently leaves Discord showing the player "This
          // interaction failed" three seconds later, which reads as the server being broken.
          if (!ownsButton(cid)) return;          // not ours — leave it for whoever put it there
          answerIfNobodyDid(i, actionsOn ? 'noButton' : 'actionsOff', () => noteClick(i, cid, 'noAction', null));
          return;
        }
        const picked = (Array.isArray(i.values) ? i.values : []).filter(Boolean);
        // One action per chosen option; the fallback covers "any choice from this menu".
        let ran = false;
        for (const v of picked) {
          const key = findAction(cid + '::' + v) ? (cid + '::' + v) : cid;
          const act = findAction(key);
          if (!act) continue;
          if (!actionsOn) {
            try { await i.reply({ content: reply(discordLang(i), 'actionsOff'), ...EPHEMERAL }); } catch (e) { /* already answered */ }
            noteClick(i, cid, 'actionsOff', act, v);
            return;
          }
          const r = await runAction(i, act, { picked: v, pickedList: picked.join(', ') }, key);
          noteClick(i, cid, (r && r.code) || 'done', act, v);
          ran = true;
          break;                       // Discord allows exactly one reply per interaction
        }
        // A menu of OURS whose chosen option has no action still has to be answered, or the player is
        // left looking at "This interaction failed". Somebody else's menu is left to its owner.
        if (!ran && ownsMenu(cid)) answerIfNobodyDid(i, actionsOn ? 'noChoice' : 'actionsOff', () => noteClick(i, cid, 'noAction', null, picked[0]));
      } catch (e) { try { if (i && !i.replied && i.reply) await i.reply({ content: reply(discordLang(i), 'error'), ...EPHEMERAL }); } catch {} }
    });
  },
};
