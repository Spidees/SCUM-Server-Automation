'use strict';

// Commands & Kits: vote rewards. A kit marked `requireVote` is given only to a player whose vote on
// scumsa.com has not been rewarded yet; the site keeps that per Steam ID and this file asks it.
// The API key is read from the manager's credential store on each call and is never logged,
// stored in the config or sent to the browser. Only the Steam ID of the player who asked is sent.

module.exports = {
  make(host, deps, shared) {
    const { adminAlert, cfg, chatPrefix, fmtLeft, inFlight, ledger } = deps;

    const DEFAULT_SITE = 'https://scumsa.com';
    const UNKNOWN = '?';
    const TIMEOUT_MS = 5000;
    const CALLS_PER_MIN = 60;          // a soft cap per key, half of what the site allows
    const SAME_VOTE_MS = 120000;       // the site's vote time drifts by a second between answers
    const RETRY_MS = 5 * 60 * 1000;
    const MONTH_MS = 30 * 60 * 1000;
    const KEY_ALERT_MS = 60 * 60 * 1000;

    const voteCfg = () => { const v = cfg().vote; return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {}; };
    // The site base. Plain http is accepted only on this machine, so the key never crosses a network in clear.
    function site() {
      const s = String(voteCfg().site || '').trim().replace(/\/+$/, '');
      if (/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(s)) return s;
      if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(s)) return s;
      return DEFAULT_SITE;
    }
    const hasCreds = () => !!(host.credentials && typeof host.credentials.get === 'function');
    function keyOf() {
      if (!hasCreds()) return null;
      try { const k = host.credentials.get('voteApiKey'); return (typeof k === 'string' && k.trim()) ? k.trim() : null; } catch { return null; }
    }

    // ── the link players are given ────────────────────────────────────────────
    // Shown without the scheme ("scumsa.com/v/K7M2"), short enough for a chat line.
    const bare = (u) => String(u || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const SAFE_LINK = /^[a-z0-9.-]+(:\d+)?(\/[\w.~%/#?=&+-]*)?$/i;
    function managerVote() {
      if (!host.server || typeof host.server.vote !== 'function') return null;
      try { const v = host.server.vote(); return (v && typeof v === 'object') ? v : null; } catch { return null; }
    }
    /** The link and where it came from: the owner's own, the manager's, or the last one the key's answers carried. */
    function linkInfo(skipOwn) {
      const own = skipOwn ? '' : bare(voteCfg().link);
      if (own) return { link: own, source: 'own' };
      const m = managerVote();
      if (m && SAFE_LINK.test(bare(m.link))) return { link: bare(m.link), source: 'manager' };
      let kept = '';
      try { kept = bare(host.store.get('votelink', '')); } catch { kept = ''; }
      if (kept) return { link: kept, source: 'key' };
      return { link: null, source: null };
    }
    function remember(body) {
      const l = body && typeof body.link === 'string' ? bare(body.link) : '';
      if (!l || !SAFE_LINK.test(l)) return;
      try { if (bare(host.store.get('votelink', '')) !== l) host.store.set('votelink', l); } catch { /* the next answer carries it again */ }
    }
    // An enabled kit that needs a vote and has a command to type.
    const isVoteKit = (p) => !!(p && p.requireVote === true && p.enabled !== false
      && p.trigger === 'command' && String(p.command || '').replace(/^\/+/, '').trim());
    function votePacks() {
      const c = cfg();
      return (Array.isArray(c.packs) ? c.packs : []).filter(isVoteKit);
    }
    /** {votelink} {rewardcmd} {rewards}; `?` when there is nothing to name, as every unknown token. */
    function tokenVars() {
      const kits = votePacks();
      return {
        votelink: linkInfo().link || UNKNOWN,
        rewardcmd: kits.length ? String(kits[0].command).replace(/^\/+/, '').trim() : UNKNOWN,
        rewards: kits.length ? kits.map((p) => p.name || p.command).join(', ') : UNKNOWN,
      };
    }

    // ── the site ──────────────────────────────────────────────────────────────
    let callTimes = [];
    let keyState = { state: 'unknown', at: 0, http: null };
    let lastKeyAlert = 0;
    function keyRejected(http) {
      keyState = { state: 'rejected', at: Date.now(), http };
      if (Date.now() - lastKeyAlert < KEY_ALERT_MS) return;
      lastKeyAlert = Date.now();
      host.logger.warn(`scumsa.com refused the vote API key (HTTP ${http}); vote kits answer "not set up" until it is replaced.`);
      adminAlert('vote-key', `Commands & Kits: scumsa.com refused the vote API key (HTTP ${http}). Vote rewards are off until a working key is saved in the plugin's settings.`);
    }
    /** One call to the owner vote API: `{ http, body }`, or `{ err }` (nokey, busy, net). */
    async function apiCall(action, params, method) {
      const key = keyOf();
      if (!key) return { err: 'nokey' };
      const now = Date.now();
      callTimes = callTimes.filter((t) => now - t < 60000);
      if (callTimes.length >= CALLS_PER_MIN) return { err: 'busy' };
      callTimes.push(now);
      const post = method === 'POST';
      const qs = new URLSearchParams(Object.assign({ action }, post ? {} : params)).toString();
      try {
        const r = await fetch(`${site()}/servers/api.php?${qs}`, {
          method: post ? 'POST' : 'GET',
          headers: Object.assign({ 'X-API-Key': key, Accept: 'application/json' }, post ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
          body: post ? new URLSearchParams(params).toString() : undefined,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        let body = null;
        try { body = await r.json(); } catch { body = null; }
        if (r.status === 401 || r.status === 403) keyRejected(r.status);
        else if (r.status === 200) { keyState = { state: 'ok', at: Date.now(), http: 200 }; remember(body); }
        return { http: r.status, body };
      } catch { return { err: 'net' }; }
    }

    // ── vote_check, cached per player ─────────────────────────────────────────
    // Not voted: 10 s, so a player who has just voted waits seconds at most. Rewarded: until the next
    // vote is possible, at most 5 min. An error: 15 s. Voted and not rewarded is never cached.
    const cache = new Map();
    const keep = (b) => ({ status: b.status, votedAt: b.votedAt || null, nextVoteSeconds: Math.max(0, Number(b.nextVoteSeconds) || 0), cooldownHours: Number(b.cooldownHours) || 0 });
    function cacheFor(sid, entry) {
      let ttl = 0;
      if (entry.err || entry.http !== 200) ttl = entry.err === 'nokey' ? 0 : 15000;
      else if (entry.body.status === 0) ttl = 10000;
      else if (entry.body.status === 2) ttl = Math.min(entry.body.nextVoteSeconds, 300) * 1000;
      if (ttl > 0) cache.set(sid, Object.assign({ at: Date.now(), ttl }, entry)); else cache.delete(sid);
    }
    async function check(sid) {
      const c = cache.get(sid);
      if (c && Date.now() - c.at < c.ttl) return c;
      const r = await apiCall('vote_check', { steamid: sid }, 'GET');
      const entry = (r.http === 200 && r.body && r.body.ok === true) ? { http: 200, body: keep(r.body) } : { http: r.http || null, err: r.err || null };
      cacheFor(sid, entry);
      return entry;
    }
    /** The last answer for this player while it is fresh, for `/help`; never a site call. */
    function cached(sid) {
      const c = cache.get(String(sid || ''));
      return (c && c.body && Date.now() - c.at < c.ttl) ? Object.assign({ at: c.at }, c.body) : null;
    }
    const sameVote = (a, b) => { const x = Date.parse(a), y = Date.parse(b); return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) <= SAME_VOTE_MS; };

    /**
     * May this player take a vote kit now? Holds the player's vote lock when it answers `ok`, so one
     * vote pays one kit even when two vote kits are typed at once; `release(g)` lets it go.
     */
    async function gate(steamId, lang) {
      const sid = String(steamId || '');
      if (!keyOf()) return { ok: false, reason: 'voteOff', vars: {} };
      const lockKey = 'v:' + sid;
      if (inFlight.has(lockKey)) return { ok: false, reason: 'inflight', vars: {} };
      inFlight.add(lockKey);
      let out = null;
      try {
        const r = await check(sid);
        if (r.err === 'nokey') out = { ok: false, reason: 'voteOff', vars: {} };
        else if (r.http === 401 || r.http === 403) out = { ok: false, reason: 'voteOff', vars: {} };
        else if (r.err || r.http !== 200) out = { ok: false, reason: 'voteUnreachable', vars: {} };
        else {
          const b = r.body;
          const vars = { left: fmtLeft(b.nextVoteSeconds * 1000, lang) };
          if (b.status === 1) {
            // A reward this plugin gave for this same vote whose claim has not reached the site yet.
            const e = ledger.get('vote:' + sid, null);
            if (e && sameVote(e.votedAt, b.votedAt)) {
              if (!e.marked) await postClaim(sid, e);
              out = { ok: false, reason: 'voteTaken', vars };
            } else out = { ok: true, votedAt: b.votedAt, cooldownHours: b.cooldownHours, lockKey };
          } else if (b.status === 2) out = { ok: false, reason: 'voteTaken', vars };
          else out = { ok: false, reason: 'voteNeeded', vars: {} };
        }
        return out;
      } finally { if (!out || !out.ok) inFlight.delete(lockKey); }
    }
    function release(g) { if (g && g.ok && g.lockKey) inFlight.delete(g.lockKey); }

    // ── marking the vote rewarded ─────────────────────────────────────────────
    // The ledger entry is written before the site is told, so a claim lost on the way is retried
    // and the same vote is refused here meanwhile. `twice`: something else on the same key won the claim.
    async function postClaim(sid, e) {
      const k = 'vote:' + sid;
      const r = await apiCall('vote_claim', { steamid: sid }, 'POST');
      const b = r.http === 200 && r.body && r.body.ok === true ? r.body : null;
      if (b && b.status === 2) {
        ledger.set({ [k]: Object.assign({}, e, { marked: true }) });
        cacheFor(sid, { http: 200, body: keep(b) });
        if (b.alreadyClaimed) {
          host.logger.warn(`the vote of ${sid} was already marked rewarded on scumsa.com by something else using the same key; this plugin gave its reward too.`);
          return { marked: true, twice: true };
        }
        return { marked: true, twice: false };
      }
      if (b && b.status === 0) {
        // The vote is gone (voided on the site): nothing left to mark.
        ledger.set({ [k]: Object.assign({}, e, { marked: true, gone: true }) });
        host.logger.warn(`the vote ${sid} was rewarded for is no longer on scumsa.com; nothing to mark.`);
        return { marked: false, twice: false };
      }
      host.logger.info(`could not mark the vote of ${sid} as rewarded on scumsa.com yet (${r.err || 'HTTP ' + r.http}); retrying every 5 minutes.`);
      return { marked: false, twice: false, pending: true };
    }
    /** After a vote kit was delivered: record it and tell the site. */
    async function claim(steamId, g) {
      const sid = String(steamId || '');
      const e = { votedAt: g.votedAt, at: Date.now(), marked: false, cooldownHours: g.cooldownHours };
      ledger.set({ ['vote:' + sid]: e });
      try { return await postClaim(sid, e); } catch { return { marked: false, twice: false, pending: true }; }
    }
    // Every 5 minutes: claims that did not reach the site, while their vote is still the current one,
    // and the entries whose vote window is over.
    let retrying = false;
    async function retryPending() {
      if (retrying) return;
      retrying = true;
      try {
        const now = Date.now();
        const all = ledger.entries();
        const over = [];
        for (const k of Object.keys(all)) {
          if (!k.startsWith('vote:')) continue;
          const e = all[k] || {};
          const sid = k.slice(5);
          const winMs = Math.max(1, Number(e.cooldownHours) || 24) * 3600000;
          if (now - (Date.parse(e.votedAt) || Number(e.at) || 0) > winMs) { over.push(k); continue; }
          if (e.marked || inFlight.has('v:' + sid)) continue;
          inFlight.add('v:' + sid);
          try {
            const r = await apiCall('vote_check', { steamid: sid }, 'GET');
            const b = r.http === 200 && r.body && r.body.ok === true ? r.body : null;
            if (!b) continue;
            if (b.status === 1 && sameVote(b.votedAt, e.votedAt)) await postClaim(sid, e);
            else if (b.status === 2 && sameVote(b.votedAt, e.votedAt)) ledger.set({ [k]: Object.assign({}, e, { marked: true }) });
            else over.push(k);
          } finally { inFlight.delete('v:' + sid); }
        }
        if (over.length) ledger.drop((k) => over.includes(k));
      } catch (err) { host.logger.debug(`vote retry: ${err && err.message}`); } finally { retrying = false; }
    }
    // Switched off: a pending reward waits in the ledger and is delivered once the plugin is on again.
    host.schedule.every(RETRY_MS, () => { if (cfg().enabled === false) return; retryPending().catch(() => {}); });

    // ── for the tab and the vote panel ────────────────────────────────────────
    let monthWas = null;   // { at, v: { key, votes, rank } }
    /** Votes this month and the server's rank: the manager's own reading first, else the key, every 30 minutes. */
    // The month's count from the manager's getter, which needs no site call; null when it has none.
    function managerMonth() {
      const m = managerVote();
      return (m && (m.votes != null || m.rank != null)) ? { key: m.month || null, votes: m.votes, rank: m.rank, source: 'manager' } : null;
    }
    async function month(force) {
      const mm = managerMonth();
      if (mm) return mm;
      if (!force && monthWas && Date.now() - monthWas.at < MONTH_MS) return monthWas.v;
      const r = await info();
      if (r.ok && r.month) monthWas = { at: Date.now(), v: Object.assign({ source: 'key' }, r.month) };
      return monthWas ? monthWas.v : null;
    }
    /** `vote_info`, else `votes?limit=1` on a site without it: who the key belongs to and the month. */
    async function info() {
      if (!hasCreds()) return { ok: false, error: 'no-credentials' };
      if (!keyOf()) return { ok: false, error: 'no-key' };
      let r = await apiCall('vote_info', {}, 'GET');
      let via = 'vote_info';
      const fail = (x) => (x.err ? (x.err === 'busy' ? 'rate' : 'net') : (x.http === 401 || x.http === 403) ? 'key' : x.http === 429 ? 'rate' : 'site');
      if (!r.err && r.http !== 401 && r.http !== 403 && r.http !== 429 && !(r.http === 200 && r.body && r.body.ok === true)) {
        r = await apiCall('votes', { limit: 1 }, 'GET');
        via = 'votes';
      }
      if (!(r.http === 200 && r.body && r.body.ok === true)) return { ok: false, error: fail(r), http: r.http || null };
      const b = r.body;
      const mo = b.month && typeof b.month === 'object' ? { key: b.month.key || null, votes: Number(b.month.votes) || 0, rank: b.month.rank != null ? Number(b.month.rank) : null } : null;
      if (mo) monthWas = { at: Date.now(), v: Object.assign({ source: 'key' }, mo) };
      const srv = b.server && typeof b.server === 'object' ? { name: String(b.server.name || ''), addr: String(b.server.addr || '') } : null;
      return { ok: true, via, server: srv, month: mo, cooldownHours: b.cooldownHours != null ? Number(b.cooldownHours) : null };
    }
    function state() {
      const li = linkInfo(), base = linkInfo(true);
      const pending = Object.keys(ledger.entries()).filter((k) => k.startsWith('vote:') && !ledger.get(k, {}).marked).length;
      const mo = managerMonth() || (monthWas ? monthWas.v : null);
      return {
        credentials: hasCreds(), keySet: !!keyOf(), key: keyState.state, keyAt: keyState.at || null, keyHttp: keyState.http,
        link: li.link, linkSource: li.source, own: bare(voteCfg().link), managerLink: !!managerVote(),
        baseLink: base.link, baseSource: base.source,
        kits: votePacks().map((p) => ({ name: p.name || '', command: String(p.command).replace(/^\/+/, '').trim() })),
        prefix: chatPrefix(), month: mo, pending,
      };
    }

    return { cached, claim, gate, info, isVoteKit, linkInfo, month, release, state, tokenVars, votePacks };
  },
};
