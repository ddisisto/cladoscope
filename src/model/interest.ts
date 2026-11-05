/**
 * Degree of interest: how much each node matters from where the focus is,
 * in decibels, so a cut by one threshold (a volume) can fold away detail far
 * from the focus and keep it near.
 *
 * A node's level is its branch length on a log scale, 6 dB down for each
 * halving from the longest branch (so a branch a quarter as long is 12 dB
 * down), less `falloff` decibels for every fork between it and the path,
 * plus any `gain` (normally the room a lens gives it, see `lensGain`). With
 * lengths in powers of two, levels fall on whole steps of 6 dB. The path from
 * the root through the focus to the spine's end is always kept, so the
 * current choice shows at a glance, and so are the nearest siblings either
 * side of the focus and of the spine's end, so there is always a step to
 * take.
 */

import type { Ordering } from './order.js';
import type { Tree } from './tree.js';

export interface InterestOptions {
  /** Threshold in dB: nodes below it are cut. 0 keeps only full-length branches near the path; lower keeps more. */
  volume: number;
  /** Decibels lost per fork between a node and the focus's path. Defaults to 6. */
  falloff?: number;
  /**
   * Raise the volume until the shown tree fits its view at a readable
   * scale; `volume` is then the most detail allowed. See `fitVolume`.
   */
  fit?: boolean;
  /**
   * Raise the volume until at most this many tips show (Infinity, or left out, for no limit); with
   * `fit` too, whichever leaves fewer. The kept nodes always show, so a small count can be passed.
   */
  leaves?: number;
}

const DEFAULT_FALLOFF = 6;

/**
 * Every node's level in dB from `focus`, with the spine ending at `spine`
 * (inside the focus; the focus itself if left out): Infinity for the kept
 * nodes (the path, and the nearest siblings of the focus and the spine's
 * end, and any in `keep`, with their paths); a zero-length branch takes
 * its fork's level.
 */
export function interestLevels<T>(ordering: Ordering<T>, focus: number, opts: { spine?: number; falloff?: number; gain?: (i: number) => number; keep?: ArrayLike<number> } = {}): Float64Array {
  const tree = ordering.tree, n = tree.size, out = new Float64Array(n), falloff = opts.falloff ?? DEFAULT_FALLOFF, gain = opts.gain;
  if (!n) return out;
  let unit = 0;
  for (let i = 0; i < n; i++) if (i !== tree.root) unit = Math.max(unit, tree.length(i));
  const onPath = new Uint8Array(n), kept = new Uint8Array(n);
  const neighbours = (i: number) => {
    const p = tree.parent(i);
    if (p < 0) return;
    const sibs = ordering.children(p), k = sibs.indexOf(i);
    if (k > 0) kept[sibs[k - 1]!] = 1;
    if (k + 1 < sibs.length) kept[sibs[k + 1]!] = 1;
  };
  if (focus >= 0 && focus < n) {
    const sp = opts.spine !== undefined && opts.spine >= 0 && opts.spine < n && ordering.contains(focus, opts.spine) ? opts.spine : focus;
    for (let a = sp; a >= 0; a = tree.parent(a)) onPath[a] = kept[a] = 1;
    neighbours(focus);
    neighbours(sp);
  }
  // Nodes kept besides (normally where navigation's next steps go), with the path down to them.
  if (opts.keep) for (let j = 0; j < opts.keep.length; j++) for (let a = opts.keep[j]!; a >= 0 && a < n && !kept[a]; a = tree.parent(a)) kept[a] = 1;
  // Forks between each node and the path; parents come before their children.
  const away = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const p = tree.parent(i);
    if (p < 0 || kept[i]) {
      out[i] = Infinity;
      continue;
    }
    away[i] = onPath[p] ? 0 : away[p]! + 1;
    const len = tree.length(i);
    // A zero-length branch adds nothing past its fork, so it shows wherever the fork does.
    if (len === 0) {
      out[i] = out[p]!;
      continue;
    }
    out[i] = unit > 0 ? 6 * Math.log2(len / unit) - falloff * away[i]! + (gain ? gain(i) : 0) : -Infinity;
  }
  return out;
}

/**
 * The lowest volume, at least `floor`, at which a cut by `levels` leaves at
 * most `room` terminals in the subtree of `root`; Infinity when even the
 * kept nodes leave more. A cut hides whole subtrees, so a node shows while
 * every node on its path is at the volume or above, and it's a terminal when
 * none of its children shows; the count only grows as the volume falls.
 * `pruned` marks nodes cut whatever the volume.
 */
export function fitVolume<T>(tree: Tree<T>, levels: Float64Array, floor: number, room: number, root = tree.root, pruned?: (i: number) => boolean): number {
  if (!tree.size || !(room < Infinity)) return floor;
  const { shows, terminals } = counter(tree, levels, root, pruned);
  if (terminals(floor) <= room) return floor;
  // The count changes only where a node starts or stops showing; try those above the floor, lowest first.
  for (let k = 0; k < shows.length; k++) {
    const v = shows[k]!;
    if (v > floor && (k === 0 || v !== shows[k - 1]) && Number.isFinite(v) && terminals(v) <= room) return v;
  }
  return Infinity;
}

/** The terminals a cut by `levels` at `volume` leaves in the subtree of `root` (see `fitVolume`). */
export function terminalsAt<T>(tree: Tree<T>, levels: Float64Array, volume: number, root = tree.root, pruned?: (i: number) => boolean): number {
  return tree.size ? counter(tree, levels, root, pruned).terminals(volume) : 0;
}

function counter<T>(tree: Tree<T>, levels: Float64Array, root: number, pruned?: (i: number) => boolean) {
  const n = tree.size;
  // Each node shows down to the lowest level on its path (eff), and is a terminal above its highest child's (top).
  const eff = new Float64Array(n), top = new Float64Array(n).fill(-Infinity), inside = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p = tree.parent(i);
    inside[i] = i === root || (p >= 0 && inside[p] === 1) ? 1 : 0;
    if (!inside[i]) continue;
    const own = pruned?.(i) ? -Infinity : i === root ? Infinity : levels[i]!;
    eff[i] = i === root ? own : Math.min(own, eff[p]!);
  }
  // Children come after their parents, so a backward pass finds each node's highest child.
  for (let i = n - 1; i >= 0; i--) {
    const p = tree.parent(i);
    if (inside[i] && i !== root && p >= 0) top[p] = Math.max(top[p]!, eff[i]!);
  }
  const shows: number[] = [], above: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!inside[i]) continue;
    shows.push(eff[i]!);
    above.push(top[i]!);
  }
  shows.sort((a, b) => a - b);
  above.sort((a, b) => a - b);
  // How many values in a sorted list are at least v.
  const atLeast = (xs: number[], v: number) => {
    let lo = 0, hi = xs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (xs[mid]! < v) lo = mid + 1;
      else hi = mid;
    }
    return xs.length - lo;
  };
  // A leaf's highest child is -Infinity, below any volume, even one of -Infinity.
  const terminals = (v: number) => {
    const w = Math.max(v, -Number.MAX_VALUE);
    return atLeast(shows, w) - atLeast(above, w);
  };
  return { shows, terminals };
}

/** The `prune` predicate for a cut at `volume` around `focus` (see `SimplifyOptions.prune`). */
export function interestPrune<T>(ordering: Ordering<T>, focus: number, opts: InterestOptions & { spine?: number; gain?: (i: number) => number; keep?: ArrayLike<number> }): (i: number) => boolean {
  const levels = interestLevels(ordering, focus, opts);
  return (i) => levels[i]! < opts.volume;
}

/**
 * What a cut hides below each node, as one level in dB: the hidden nodes'
 * power (10^(level/10)) summed and turned back into decibels, so many faint
 * nodes add up to a loud one. -Infinity where nothing is hidden. `hidden`
 * marks the cut nodes (normally `Simplified.hidden`).
 */
export function hiddenLevels<T>(tree: Tree<T>, levels: Float64Array, hidden: ArrayLike<number>): Float64Array {
  const n = tree.size, power = new Float64Array(n), out = new Float64Array(n).fill(-Infinity);
  // Children come after their parents, so a backward pass sums each subtree.
  for (let i = n - 1; i >= 0; i--) {
    if (hidden[i] && Number.isFinite(levels[i]!)) power[i] = power[i]! + Math.pow(10, levels[i]! / 10);
    const p = tree.parent(i);
    if (p >= 0) power[p] = power[p]! + power[i]!;
  }
  for (let i = 0; i < n; i++) if (!hidden[i] && power[i]! > 0) out[i] = 10 * Math.log10(power[i]!);
  return out;
}
