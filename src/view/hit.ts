/** Finding the branch or fork bar under a screen point. */

import type { Projection } from '../layout/projection.js';
import type { Simplified } from '../model/simplify.js';

export interface Hit {
  /** The navigable node whose branch or fork bar was hit. */
  node: number;
  /** Depth along the node's branch (see `Simplified.y`): the node's own depth for its fork bar or near its end. */
  at: number;
  /** Pixels from the point to the hit. */
  distance: number;
}

/**
 * The nearest branch or fork bar within `tolerance` pixels of a screen point,
 * or null. Works in the projection's stretched layout space, so each node
 * costs a few arithmetic steps; fine for tens of thousands of nodes per
 * pointer move.
 */
export function hitTest<T>(s: Simplified<T>, x: ArrayLike<number>, P: Projection, px: number, py: number, tolerance = 6): Hit | null {
  const t = s.tree;
  if (!t.size) return null;
  const [u, v] = P.invertWarped(px, py);
  const ds = P.depthScale, wu = P.warpU, wv = P.warpV;
  // A closed circle reaches slot positions a whole turn away too.
  const turn = P.anglePerSlot > 0 ? (2 * Math.PI) / P.anglePerSlot : 0;
  const us = turn > 0 ? [u, u - turn, u + turn] : [u];
  // Pixels between u and a, along the depth arc at distance w.
  const across = (a: number, w: number) => {
    let best = Infinity;
    for (const c of us) best = Math.min(best, Math.abs(c - a));
    return best * P.slotPixelsWarped(w);
  };

  let hit = -1, at = 0, best = tolerance;
  for (let i = 0; i < t.size; i++) {
    if (!s.navigable(i)) continue;
    const y = wv.map(s.y[i]!), ep = s.effParent[i]!;
    if (ep >= 0) {
      const top = wv.map(s.y[ep]!), w = Math.min(Math.max(v, top), y);
      const d = Math.hypot(across(wu.map(x[i]!), w), (v - w) * ds);
      if (d < best) {
        best = d;
        hit = i;
        // Snap to the node when close to its end, so clicks land on the node itself.
        at = (y - w) * ds < 8 ? s.y[i]! : Math.min(Math.max(wv.unmap(w), s.y[ep]!), s.y[i]!);
      }
    }
    const ks = s.effChildren(i);
    if (ks.length > 1) {
      let u0 = Infinity, u1 = -Infinity;
      for (const k of ks) {
        u0 = Math.min(u0, x[k]!);
        u1 = Math.max(u1, x[k]!);
      }
      u0 = wu.map(u0);
      u1 = wu.map(u1);
      let along = Infinity;
      for (const c of us) along = Math.min(along, c < u0 ? u0 - c : c > u1 ? c - u1 : 0);
      const d = Math.hypot(along * P.slotPixelsWarped(y), (v - y) * ds);
      if (d < best) {
        best = d;
        hit = i;
        at = s.y[i]!;
      }
    }
  }
  return hit < 0 ? null : { node: hit, at, distance: best };
}
