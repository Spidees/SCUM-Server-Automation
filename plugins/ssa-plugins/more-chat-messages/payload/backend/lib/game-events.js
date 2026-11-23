'use strict';

// More Chat Messages: the competitive game events, read from the SSA Bridge and diffed poll by poll.

function make(host, deps, shared) {
  const { log, say, skip, coord, sectorAt } = deps;

  /**
   * Who signed up, from the bridge's event ledger (`host.bridge.eventLedger()`): each event's
   * `players` is filled from the ledger's open run for it, in the shape `worldEvents()` used.
   * Only while the ledger is watching; without one the list is left as it came.
   */
  async function namesFromLedger(events) {
    if (!host.bridge || typeof host.bridge.eventLedger !== 'function') return;
    let led = null;
    try { led = await host.bridge.eventLedger(); } catch { led = null; }
    if (!led || !Array.isArray(led.runs) || !led.coverSince) return;
    const open = new Map();
    for (const r of led.runs) if (r && r.id && r.phase !== 'ended') open.set(String(r.id), r);
    for (const e of events) {
      if (!e || !e.id) continue;   // a bridge older than 2.41.0 names no event: leave it as it came
      const r = open.get(String(e.id));
      e.players = r && Array.isArray(r.participants)
        ? r.participants.filter((p) => p && !p.removed).map((p) => {
          const o = {};
          if (p.steamId) o.id = String(p.steamId);
          if (p.name) o.name = String(p.name);
          if (typeof p.team === 'number') o.team = p.team;
          if (p.state) o.state = String(p.state);
          return o;
        })
        : [];
    }
  }
  // Which events have already reported a participant the game had not named yet — once per run,
  // because the poll repeats every few seconds.
  const namelessSaid = new Set();
  // Per event, the participants who signed up before the game had a name for them, by id -- so the
  // poll where the name arrives still announces them. See `eventPass`.
  const namelessWaiting = new Map();

  // Which events have already had their "sign-ups are open" line this cycle. Cleared for an
  // event the moment it is seen RUNNING, which is the only unambiguous end of a sign-up phase.
  const openSaid = new Set();

  /**
   * Which location each row of the event list is, as `[key, row]` pairs. `class` is a KIND of event
   * shared by every location of that kind, so a location is its class plus `locationName`, and a
   * pair at one place (one above the other) is remembered in `twins` and keyed by height as well.
   * A row with no `locationName` is left out; `eventPass` carries its last state.
   */
  const twins = new Set();
  function eventRows(list) {
    const place = (e) => `${e.class}|${e.locationName}`;
    const counts = new Map();
    for (const e of list) {
      if (e && e.class && e.locationName) counts.set(place(e), (counts.get(place(e)) || 0) + 1);
    }
    for (const [k, n] of counts) if (n > 1) twins.add(k);
    const out = [];
    const seen = new Set();
    for (const e of list) {
      if (!e || !e.class || !e.locationName) continue;
      let key = place(e);
      if (twins.has(key)) {
        if (typeof e.z !== 'number' || !Number.isFinite(e.z)) continue;
        key += `|${Math.round(e.z / 100)}`;
      }
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([key, e]);
    }
    return out;
  }

  /**
   * One reading of the bridge's competitive-event list, diffed against the previous poll.
   *
   * `state` is never the trigger: it reads "announced" on every idle location. `running` is the
   * decidable fact. An event whose `name` has not resolved is skipped, never announced by class.
   */
  async function eventPass(list, last, quiet) {
    const s = shared.cfg.events;
    if (!s.enabled || !Array.isArray(list)) return last;
    // Nobody online: the reading was made only to take a baseline, so one that exists is kept as it
    // is -- a sign-up nobody could hear about is still news to the first player who logs in.
    if (quiet && last) return last;
    const now = new Map(eventRows(list));
    if (!last) return now;                        // baseline: never announce the first reading

    const varsOf = async (e, extra) => Object.assign({
      event: e.name || '',
      location: e.locationName || '',
      sector: await sectorAt(e),
      registered: Number.isFinite(Number(e.registered)) ? Number(e.registered) : '',
      participants: Number.isFinite(Number(e.participants)) ? Number(e.participants) : '',
      teams: Number.isFinite(Number(e.teams)) ? Number(e.teams) : '',
      x: coord(e.x),
      y: coord(e.y),
    }, extra || {});

    for (const [id, e] of now) {
      const was = last.get(id);
      // No name yet: say nothing this poll and keep the last NAMED reading as the state, so a start
      // during that poll is not compared away before there are words to say it with.
      if (!e.name) { if (was) now.set(id, was); continue; }
      // Absent is not false: the bridge omits `running` when it could not read it, and an omitted
      // count is not zero people.
      const runKnown = typeof e.running === 'boolean';
      // `typeof`, not `Number()`: `Number(null)` is 0, and a null would then read as nobody signed
      // up rather than as a count that did not arrive.
      const regKnown = typeof e.registered === 'number' && Number.isFinite(e.registered);
      const reg = regKnown ? Number(e.registered) : 0;
      const run = e.running === true;

      // Whether the bridge answers the participant question at all, whatever the owner's switch.
      if (Array.isArray(e.players)) shared.eventPlayersSeen = true;

      if (!was) {
        // A location first met mid-session is not news: it may have been filling for minutes.
        if (reg > 0 || run) openSaid.add(id);
        continue;
      }

      // The previous reading has a known-ness too: a gap remembered from it is not "nobody", and a
      // comparison against it is skipped below.
      const wasRegKnown = typeof was.registered === 'number' && Number.isFinite(was.registered);
      const wasRunKnown = typeof was.running === 'boolean';
      const wasReg = wasRegKnown ? Number(was.registered) : 0;
      const wasRun = was.running === true;

      // Sign-ups open on an INCREASE, once per cycle: whether the game clears the list between rounds
      // is not known, and an increase is right either way; `openSaid` stops the repeat. One line per
      // person, read out of `players` and nothing else (absent means the question was not asked).
      // The previous `players` is compared only when it really was a list, so a failed read does
      // not announce everybody in the event again.
      const wasPlayers = Array.isArray(was.players) ? was.players : null;
      if (s.announceJoin && Array.isArray(e.players) && wasPlayers) {
        const before = new Set(wasPlayers
          .map((p) => String((p && (p.id || p.name)) || '')));
        // A name that arrives a poll late is still that person's join: a nameless participant waits
        // by id in `namelessWaiting`.
        const pend = namelessWaiting.get(id) || new Set();
        const present = new Set();
        for (const p of e.players) {
          const key = String((p && (p.id || p.name)) || '');
          if (key) present.add(key);
          const waiting = pend.has(key);
          if (!key || (before.has(key) && !waiting)) continue;
          // A participant with no name cannot be read out in chat, but the owner is told once per
          // event per run, at warn, so a silent feed is not mistaken for a broken one.
          if (!p.name) {
            pend.add(key);
            if (!namelessSaid.has(id)) {
              namelessSaid.add(id);
              // The sign-up count still moves, so "how many are signed up" works; the player is
              // announced as soon as the game names them. Nothing is wrong with the switches.
              log.warn(`[more-chat-messages] a sign-up for "${e.name || id}" has no player name yet; `
                + 'it is announced once it has one.');
            }
            continue;
          }
          pend.delete(key);
          say('event', s, 'joinMessage', await varsOf(e, { player: p.name }));
        }
        // Somebody who left before the game named them is nobody to announce later.
        for (const k of [...pend]) if (!present.has(k)) pend.delete(k);
        if (pend.size) namelessWaiting.set(id, pend); else namelessWaiting.delete(id);
      }

      // Carry every unknown field forward (`players`, `running`, `registered`): a gap remembered AS
      // a state makes the next complete reading a comparison against nothing.
      if (!Array.isArray(e.players) && wasPlayers) {
        now.set(id, Object.assign({}, e, { players: wasPlayers }));
      }
      if (!runKnown || !regKnown) {
        now.set(id, Object.assign({}, now.get(id), {
          running: runKnown ? e.running : was.running,
          registered: regKnown ? e.registered : was.registered,
        }));
        continue;
      }

      // ...and a complete reading compared against one with a gap is not a comparison: it is the
      // baseline instead.
      if (!wasRunKnown || !wasRegKnown) {
        if (reg > 0 || run) openSaid.add(id);
        continue;
      }

      const ended = !run && wasRun;
      if (ended) openSaid.delete(id);
      if (s.announceOpen && !run && !ended && reg > wasReg && !openSaid.has(id)) {
        openSaid.add(id);
        say('event', s, 'openMessage', await varsOf(e));
      } else if (s.announceCount && reg !== wasReg && reg > 0 && !run) {
        say('event', s, 'countMessage', await varsOf(e));
      }

      if (s.announceStart && run && !wasRun) say('event', s, 'startMessage', await varsOf(e));
      else if (s.announceEnd && !run && wasRun) say('event', s, 'endMessage', await varsOf(e));
      else if (run && !wasRun) skip('event', s, 'startMessage', 'off', e.name);
      else if (!run && wasRun) skip('event', s, 'endMessage', 'off', e.name);
    }
    // A location this reply did not name has not gone away (the locations are placed in the
    // level), so its last state is kept.
    for (const [id, was] of last) if (!now.has(id)) now.set(id, was);
    return now;
  }

  return { namesFromLedger, namelessSaid, namelessWaiting, openSaid, eventPass };
}

module.exports = { make };
