/** Lenses: the stretches the view applies to each axis around the focus. */

import type { Layout } from '../layout/spine.js';
import { cladeWarp, fisheyeWarp, IDENTITY, ringFisheyeWarp, type Warp } from '../layout/warp.js';
import type { Ordering } from '../model/order.js';
import type { Simplified } from '../model/simplify.js';

export interface Lens {
  /**
   * Magnification along the depth axis. 1 or left out is off, about 2 to 6
   * is normal, and very large values give the focus nearly the whole axis.
   */
  depth?: number;
  /** Magnification along the leaf axis, as for `depth`. */
  leaf?: number;
  /**
   * `clade` (the default) magnifies the focus's clade, and each clade
   * further out on its path to the root by `depth` (or `leaf`) times less,
   * so the steps fall on real forks and slot edges. `smooth` is a fisheye
   * with the magnification at its centre and no steps; on a bent shape it
   * reaches round across the seam, so a closed circle's ends are neighbours.
   */
  shape?: 'clade' | 'smooth';
  /**
   * Where a `smooth` lens is centred: the focus point (the default), or the
   * pointer while it is over the view, as a hover magnifier. The point under
   * the pointer stays under it.
   */
  centre?: 'focus' | 'pointer';
}

export interface LensWarps {
  u: Warp;
  v: Warp;
}

export const NO_LENS: LensWarps = { u: IDENTITY, v: IDENTITY };

/**
 * The clades on the path from `focus` to the root, innermost first, as
 * spans of each axis: in depth from the clade's parent to its deepest tip,
 * and along the leaf axis across its slots.
 */
export function cladeSpans<T>(s: Simplified<T>, layout: Layout<T>, focus: number): { depth: Array<[number, number]>; leaf: Array<[number, number]> } {
  const depth: Array<[number, number]> = [], leaf: Array<[number, number]> = [];
  const n = s.terminals.length;
  for (let c = focus; c >= 0; c = s.effParent[c]!) {
    const p = s.effParent[c]!, hi = s.termHi[c]!;
    depth.push([p >= 0 ? s.y[p]! : 0, s.visDeepest[c]!]);
    leaf.push([layout.slotStart[s.termLo[c]!]!, hi + 1 < n ? layout.slotStart[hi + 1]! : layout.width]);
  }
  return { depth, leaf };
}

/**
 * The stretches for a lens: over slot positions 0 to the layout's width,
 * and distances 0 to `depthExtent`. A `smooth` lens is centred on `at`
 * (slot position and distance), normally the focus point. On a shape bent
 * by `bend`, with `seamGap` slots where its ends meet, a `smooth` lens
 * reaches round across the seam, as far as the shape is bent.
 */
export function lensWarps<T>(s: Simplified<T>, layout: Layout<T>, focus: number, at: readonly [number, number], lens: Lens | undefined, depthExtent: number, bend = 0, seamGap = 1): LensWarps {
  const leaf = lens?.leaf ?? 1, depth = lens?.depth ?? 1;
  if (!lens || focus < 0 || (!(leaf > 1) && !(depth > 1))) return NO_LENS;
  if (lens.shape === 'smooth') {
    return { u: ringFisheyeWarp(0, layout.width, at[0], leaf, layout.width + seamGap, bend), v: fisheyeWarp(0, depthExtent, at[1], depth) };
  }
  const spans = cladeSpans(s, layout, focus);
  return { u: cladeWarp(0, layout.width, spans.leaf, leaf), v: cladeWarp(0, depthExtent, spans.depth, depth) };
}

/**
 * The room a lens gives each node, as a gain in dB for `interestLevels`: 6
 * dB for each doubling of its magnification on each axis, rounded to whole
 * steps of 6 dB, so a cut follows the lens in steps. Laid over the whole
 * tree (slots by leaf, distances from the root) rather than the shown one,
 * so cutting can't change it. A smooth lens centres across the axis on
 * `centre` (normally the spine's end, where the view puts it), and along it
 * on `depth`, a distance from the root (the focus's own, unless it sits
 * partway up its branch). Undefined without a lens.
 */
export function lensGain<T>(ordering: Ordering<T>, focus: number, lens: Lens | undefined, centre = focus, depth?: number): ((i: number) => number) | undefined {
  const leaf = lens?.leaf ?? 1, deep = lens?.depth ?? 1, t = ordering.tree;
  if (!lens || focus < 0 || focus >= t.size || (!(leaf > 1) && !(deep > 1))) return undefined;
  const width = ordering.leaves.length, extent = Math.max(t.maxDistance, 1e-9);
  const at = (i: number) => (ordering.leafLo[i]! + ordering.leafHi[i]! + 1) / 2;
  const mid = (i: number) => (t.distance(i) + (t.parent(i) >= 0 ? t.distance(t.parent(i)) : 0)) / 2;
  let u: Warp, v: Warp;
  if (lens.shape === 'smooth') {
    u = fisheyeWarp(0, width, at(centre >= 0 && centre < t.size ? centre : focus), leaf);
    v = fisheyeWarp(0, extent, depth ?? t.distance(focus), deep);
  } else {
    const across: Array<[number, number]> = [], down: Array<[number, number]> = [];
    for (let c = focus; c >= 0; c = t.parent(c)) {
      const p = t.parent(c);
      across.push([ordering.leafLo[c]!, ordering.leafHi[c]! + 1]);
      down.push([p >= 0 ? t.distance(p) : 0, t.deepest(c)]);
    }
    u = cladeWarp(0, width, across, leaf);
    v = cladeWarp(0, extent, down, deep);
  }
  return (i) => 6 * Math.round(Math.log2(u.slope(at(i))) + Math.log2(v.slope(mid(i)))) || 0;
}
