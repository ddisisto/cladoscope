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
