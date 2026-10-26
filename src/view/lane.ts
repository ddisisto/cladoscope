/** Lanes: the rectangle of layout space each node's branch owns, and its room on screen. */

import type { Projection } from '../layout/projection.js';
import type { Simplified } from '../model/simplify.js';

export interface Lane {
  node: number;
  /** Slot positions across the lane: the node's slots. */
  u0: number;
  u1: number;
  /** Depths along it: from the parent's fork to the node. */
  v0: number;
  v1: number;
  /** Slot position of the branch line inside the lane. */
  x: number;
  /** Screen points where the branch starts (at the parent's fork) and ends (at the node). */
  start: [number, number];
  end: [number, number];
  /** Pixels along the branch. */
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
 * are the layout's.
 */
export function laneOf<T>(s: Simplified<T>, x: ArrayLike<number>, slotStart: ArrayLike<number>, width: number, P: Projection, i: number): Lane | null {
  const ep = s.effParent[i] ?? -1;
  if (ep < 0 || !s.navigable(i)) return null;
  const hi = s.termHi[i]! + 1, n = s.terminals.length;
  const u0 = slotStart[s.termLo[i]!]!, u1 = hi < n ? slotStart[hi]! : width;
  const v0 = s.y[ep]!, v1 = s.y[i]!, xi = x[i]!, wu = P.warpU, wv = P.warpV;
  const px = P.slotPixelsWarped(wv.map(v0));
  return {
    node: i,
    u0,
    u1,
    v0,
    v1,
    x: xi,
    start: P.point(xi, v0),
    end: P.point(xi, v1),
    along: (wv.map(v1) - wv.map(v0)) * P.depthScale,
    // The spine band adds its own width to the spine's lanes.
    before: (wu.map(xi) - wu.map(u0)) * px + (P.spineGap && wu.map(xi) === P.centreWarped ? P.spineGap / 2 : 0),
    after: (wu.map(u1) - wu.map(xi)) * px + (P.spineGap && wu.map(xi) === P.centreWarped ? P.spineGap / 2 : 0),
  };
}
