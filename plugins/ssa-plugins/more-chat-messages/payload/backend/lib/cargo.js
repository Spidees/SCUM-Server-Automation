'use strict';

// More Chat Messages: cargo drops, read from the SSA Bridge and followed crate by crate.

function make(host, deps, shared) {
  const { coord, fill, pointsOf, sectorAt } = deps;

  /** A crate's sector and position for a sentence. */
  const cargoVars = async (c, said) => {
    // The first position the row published: a sentence wants a place, not a provenance.
    const p = pointsOf(c)[0] || [];
    const sector = await sectorAt({ x: p[0], y: p[1] });
    // Kept on the crate, so the Activity screen can say where a drop it is following is.
    if (said && sector) said.sector = sector;
    return {
      sector,
      x: coord(p[0]),
      y: coord(p[1]),
    };
  };

  // ── one crate is one crate, and the payload carries no id to say so ──────────────────────────
  //
  // Identity is PROXIMITY, not a string: a row belongs to a crate already followed when the two
  // share a published position within `MATCH_CM` (25 m), paired one-to-one and nearest-first, and
  // a crate remembers up to `MAX_POINTS` positions, so a reading that flips between its two
  // sources still matches. Two drops within 25 m with one missing from a reply can cost one missed
  // line, never a repeated one. An admin re-aiming a falling crate costs one "gone" and one "landed".
  const MATCH_CM = 2500;
  const MATCH_CM2 = MATCH_CM * MATCH_CM;
  /** How many distinct positions one crate is remembered by. Two sources plus room to move. */
  const MAX_POINTS = 4;

  /** Smallest squared distance between any point of `a` and any of `b`, or `null` if either is empty. */
  const closeness = (a, b) => {
    let best = null;
    for (const p of a) {
      for (const q of b) {
        const dx = p[0] - q[0];
        const dy = p[1] - q[1];
        const d = dx * dx + dy * dy;
        if (best === null || d < best) best = d;
      }
    }
    return best;
  };

  /** The points a crate is remembered by: this reading's, then the older ones it does not repeat. */
  const rememberPoints = (fresh, old) => {
    const out = fresh.slice();
    for (const p of (old || [])) {
      if (out.length >= MAX_POINTS) break;
      if (out.some((q) => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 <= MATCH_CM2)) continue;
      out.push(p);
    }
    return out;
  };

  /**
   * Pair this poll's rows against the crates already followed: greedy, closest first, one-to-one.
   * `tOf[i]` is the row bound to tracked crate `i` and `rOf[j]` the crate bound to row `j` (or -1).
   */
  const pairUp = (tracked, rows) => {
    const tOf = new Array(tracked.length).fill(-1);
    const rOf = new Array(rows.length).fill(-1);
    const cand = [];
    for (let i = 0; i < tracked.length; i++) {
      for (let j = 0; j < rows.length; j++) {
        // A class is the one thing about a crate that cannot drift, so it is a hard gate rather
        // than part of the distance: a `BP_Cargo_C` is never the `BP_DropZoneCargo_C` beside it,
        // however close they land.
        if (tracked[i].cls !== rows[j].cls) continue;
        const d = closeness(tracked[i].points, rows[j].points);
        if (d === null || d > MATCH_CM2) continue;
        cand.push([d, i, j]);
      }
    }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, i, j] of cand) {
      if (tOf[i] >= 0 || rOf[j] >= 0) continue;
      tOf[i] = j;
      rOf[j] = i;
    }
    return { tOf, rOf };
  };

  // ── a crate has a life, and it only goes forward ─────────────────────────────────────────────
  //
  // `air` until it lands, `down` from the first `landed:true`, then gone; each line at most once
  // per crate. "Gone" needs `GONE_POLLS` complete readings in a row without the crate (about
  // twenty seconds): one reply that missed it says nothing.
  const GONE_POLLS = 4;

  /**
   * A crate that has blown up stays in the list for minutes: landed, flare out and no live position
   * for `END_READINGS` readings in a row is the explosion. One reading alone is not.
   */
  const END_READINGS = 2;
  const blownUp = (row) => !!row && row.landed === true && row.flare === false
    && !Number.isFinite(Number(row.actorX)) && row.positionKnown !== false;

  /** `air`, `down`, or the previous phase when this reading does not say. Never back from `down`. */
  const phaseOf = (row, prev) => {
    if (prev === 'down') return 'down';
    if (row && row.landed === true) return 'down';
    if (row && row.landed === false) return 'air';
    return prev || null;
  };

  /**
   * A crate still in the air that matched nothing, and a row of its class that matched nothing,
   * are the same crate: an admin can re-aim a falling crate anywhere. A crate already down never
   * moves, so a new drop beside a landed one is still news.
   */
  const adoptMoved = (tracked, rows, tOf, rOf) => {
    const cand = [];
    for (let i = 0; i < tracked.length; i++) {
      if (tOf[i] >= 0 || tracked[i].phase === 'down') continue;
      for (let j = 0; j < rows.length; j++) {
        if (rOf[j] >= 0 || tracked[i].cls !== rows[j].cls) continue;
        cand.push([closeness(tracked[i].points, rows[j].points), i, j]);
      }
    }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, i, j] of cand) {
      if (tOf[i] >= 0 || rOf[j] >= 0) continue;
      tOf[i] = j;
      rOf[j] = i;
    }
  };

  return { cargoVars, rememberPoints, pairUp, GONE_POLLS, END_READINGS, blownUp, phaseOf, adoptMoved };
}

module.exports = { make };
