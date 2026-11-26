/**
 * Where a label wants to be in its node's lane: the tree set of placement (see labels.md). Gaps
 * are in em, the label's font size, being typographic; points along a branch are fractions of
 * it in depth, belonging to the structure; places the layout defines are anchors. How a label
 * gives way where that place has no room on screen (squash, centring in what shows) is the
 * camera set's, applied over it.
 */

import type { Projection } from '../layout/projection.js';

export interface Placement {
  /** Along the branch, as a fraction of it in depth: 0 at the fork, 1 at the node. */
  along: number;
  /** Then on outward, in em: past the node for a tip label, on from the fork for a branch label. */
  gap: number;
  /**
   * Across: on the line; beside it towards `lower` or `higher` slots; `roomier`, the lower side
   * where there's room for the text there, else the higher; or a fraction of the lane's width,
   * 0 at its lower edge, 1 at its higher.
   */
  across: 'on' | 'lower' | 'higher' | 'roomier' | number;
  /** Beside the line: from it to the text's middle, in em. */
  off: number;
}

/** A tip label: just past the node, on its line. Its gap, 7 px in the run's end's bold 11 px. */
export const TIP: Placement = { along: 1, gap: 7 / 11, across: 'on', off: 0 };
/** A branch label: just on from the fork, beside the line on the side with room. */
export const BRANCH: Placement = { along: 0, gap: 4 / 11, across: 'roomier', off: 0.77 };
/** A branch label on its line, where neither side has room beside it (see `draw.fit`). */
export const ON: Placement = { ...BRANCH, across: 'on', off: 0 };
/** A fork's trail label where it has no branch label: beside its branch halfway along. */
export const BESIDE: Placement = { along: 0.5, gap: 0, across: 'lower', off: 0.77 };

/** Room on the lower side, in em, that `roomier` needs to put text there. */
const ROOM = 15 / 11;

/** Where a placement puts a label, on the canvas. */
export interface Spot {
  /** The point on the branch the label hangs from, the gap not yet added. */
  x: number;
  y: number;
  /** Unit vectors: outward along the branch, and across to the side the label is on (zero on the line). */
  out: [number, number];
  side: [number, number];
  /** The gap along, in pixels: the text starts this far outward from the point. */
  gap: number;
  /** Which side it went to beside the line: -1 lower, 1 higher, 0 on it. */
  towards: -1 | 0 | 1;
}

/**
 * Where `pl` puts node `i`'s label, in font `size` px, on the branch at slot position `u` from
 * depth `v0` (its fork) to `v1` (the node, or on to where its lane reaches). `before` and `after`
 * are the lane's room across, towards lower and higher slots; with `anyRoom`, `roomier` takes
 * whichever side has more rather than needing room for the text (a trail's label, shown whatever
 * the room).
 */
export function placeAt(P: Projection, u: number, v0: number, v1: number, pl: Placement, size: number, before = 0, after = 0, anyRoom = false): Spot {
  const v = v0 + (v1 - v0) * pl.along, at = P.point(u, v), out = P.outward(u);
  let towards: -1 | 0 | 1 = 0, off = pl.off * size;
  if (pl.across === 'lower' || pl.across === 'higher') towards = pl.across === 'lower' ? -1 : 1;
  else if (pl.across === 'roomier') towards = before >= ROOM * size || (anyRoom && before >= after) ? -1 : 1;
  else if (typeof pl.across === 'number') {
    // From the line to the fraction across the lane: towards lower slots by the room before it, less the fraction of the whole.
    const t = before - pl.across * (before + after);
    towards = t > 0 ? -1 : t < 0 ? 1 : 0;
    off = Math.abs(t);
  }
  const lower = towards ? sideOf(P, u, v, at) : ([0, 0] as [number, number]);
  const side: [number, number] = towards < 0 ? lower : [-lower[0], -lower[1]];
  return { x: at[0] + side[0] * off, y: at[1] + side[1] * off, out: [out[0], out[1]], side: towards ? side : [0, 0], gap: pl.gap * size, towards };
}

/** Unit vector on screen towards lower slots, at a point of a branch. */
export function sideOf(P: Projection, u: number, v: number, at: readonly [number, number]): [number, number] {
  const o = P.outward(u);
  // Square to the branch: the outward vector turned a quarter, towards where u decreases.
  const a: [number, number] = [-o[1], o[0]], b = P.point(u - 1e-3, v);
  return (b[0] - at[0]) * a[0] + (b[1] - at[1]) * a[1] >= 0 ? a : [-a[0], -a[1]];
}
