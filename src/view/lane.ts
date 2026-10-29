/** Lanes: the rectangle of layout space each node's branch owns, and its room on screen. */

import type { Projection } from '../layout/projection.js';
import type { Simplified } from '../model/simplify.js';

export interface Lane {
  node: number;
  /** Slot positions across the lane: the node's slots. */
  u0: number;
  u1: number;
  /** Depths along it: from the parent's fork to the node (or on to `reach`, for a terminal). */
  v0: number;
  v1: number;
  /** Slot position of the branch line inside the lane. */
  x: number;
  /** Screen points where the branch starts (at the parent's fork) and ends (at the node, even when the lane reaches further). */
  start: [number, number];
  end: [number, number];
  /** Pixels along the lane, from the parent's fork to `v1`. */
  along: number;
  /**
   * Pixels across the lane on each side of the line, towards lower and
   * higher slots, at the branch's start (its narrowest point when bent).
   */
  before: number;
  after: number;
}

/**
 * The lane of node `i` under a projection, or null for the root, hidden and
 * absorbed nodes. Lanes tile the plane: a node's slots belong to no other
 * branch between its parent's depth and its own. `slotStart` and `width`
 * are the layout's. With `reach`, a terminal's lane runs on to that depth
 * (normally the deepest tip), as in an icicle plot.
 */
export function laneOf<T>(s: Simplified<T>, x: ArrayLike<number>, slotStart: ArrayLike<number>, width: number, P: Projection, i: number, reach?: number): Lane | null {
  const ep = s.effParent[i] ?? -1;
  if (ep < 0 || !s.navigable(i)) return null;
  const hi = s.termHi[i]! + 1, n = s.terminals.length;
  const u0 = slotStart[s.termLo[i]!]!, u1 = hi < n ? slotStart[hi]! : width;
  const v0 = s.y[ep]!, v1 = reach !== undefined && s.terminal[i] ? Math.max(reach, s.y[i]!) : s.y[i]!, xi = x[i]!, wu = P.warpU, wv = P.warpV;
  const px = P.slotPixelsWarped(wv.map(v0));
  return {
    node: i,
    u0,
    u1,
    v0,
    v1,
    x: xi,
    start: P.point(xi, v0),
    end: P.point(xi, s.y[i]!),
    along: (wv.map(v1) - wv.map(v0)) * P.depthScale,
    // The spine band adds its own width to the spine's lanes.
    before: (wu.map(xi) - wu.map(u0)) * px + (P.spineGap && wu.map(xi) === P.centreWarped ? P.spineGap / 2 : 0),
    after: (wu.map(u1) - wu.map(xi)) * px + (P.spineGap && wu.map(xi) === P.centreWarped ? P.spineGap / 2 : 0),
  };
}

/**
 * The node whose lane holds a screen point, and the depth there, or null
 * outside every lane. With `reach`, terminals' lanes run on to that depth.
 * Finds the terminal's slot, then walks up its ancestors to the depth.
 * With `nearest`, a point outside every lane picks the nearest branch that
 * crosses its depth (within the deepest tip), so there is always a pick.
 */
export function laneAt<T>(s: Simplified<T>, slotStart: ArrayLike<number>, width: number, P: Projection, px: number, py: number, reach?: number, nearest = false): { node: number; at: number } | null {
  const n = s.terminals.length;
  if (!n) return null;
  let [u, v] = P.invertWarped(px, py);
  // A closed circle reaches slot positions a whole turn away too. The turn is in stretched units, so wrap before unstretching.
  const first = P.warpU.map(0), last = P.warpU.map(width);
  if (P.anglePerSlot > 0 && (u < first || u > last)) {
    // Only where that lands on the tree: past the end of an open arc, the point stays nearest its own end.
    const turn = (2 * Math.PI) / P.anglePerSlot, w = u < first ? u + turn : u - turn;
    if (w >= first && w <= last) u = w;
  }
  u = P.warpU.unmap(u);
  v = P.warpV.unmap(v);
  const endOf = (k: number) => (reach !== undefined ? Math.max(reach, s.y[s.terminals[k]!]!) : s.y[s.terminals[k]!]!);
  if (nearest) {
    let deepest = 0;
    for (let k = 0; k < n; k++) deepest = Math.max(deepest, endOf(k));
    u = Math.min(Math.max(u, 0), width);
    v = Math.min(Math.max(v, 1e-9 * deepest), deepest);
  }
  if (!(u >= 0 && u <= width) || !(v >= 0)) return null;
  // The last slot starting at or before u.
  let lo = 0, hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (slotStart[mid]! <= u) lo = mid;
    else hi = mid - 1;
  }
  if (nearest && v > endOf(lo)) {
    // The nearest slot whose lane reaches the depth.
    let best = Infinity;
    for (let k = 0; k < n; k++) {
      if (endOf(k) < v) continue;
      const gap = k < lo ? u - (slotStart[k + 1] ?? width) : slotStart[k]! - u;
      if (gap < best) [best, hi] = [gap, k];
    }
    lo = hi;
  }
  let node = s.terminals[lo]!;
  if (v > endOf(lo)) return null;
  for (let p = s.effParent[node]!; p >= 0 && v < s.y[p]!; p = s.effParent[node]!) node = p;
  if (s.effParent[node]! < 0) return null;
  return { node, at: Math.min(v, s.y[node]!) };
}
