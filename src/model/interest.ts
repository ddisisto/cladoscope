/**
 * Degree of interest: how much each node matters from where the focus is,
 * in decibels, so a cut by one threshold (a volume) can fold away detail far
 * from the focus and keep it near.
 *
 * A node's level is its branch length on a log scale, 6 dB down for each
 * halving from the longest branch (so a branch a quarter as long is 12 dB
 * down), less `falloff` decibels for every fork between it and the focus's
 * path. With lengths in powers of two, levels fall on whole steps of 6 dB.
 * The path from the root to the focus, the focus's children and its
 * siblings are always kept, so whatever the focus enters opens, and it can
 * always step to its neighbours.
 */

import type { Tree } from './tree.js';

export interface InterestOptions {
  /** Threshold in dB: nodes below it are cut. 0 keeps only full-length branches near the path; lower keeps more. */
  volume: number;
  /** Decibels lost per fork between a node and the focus's path. Defaults to 6. */
  falloff?: number;
}

const DEFAULT_FALLOFF = 6;

/**
 * Every node's level in dB from `focus`: Infinity for the kept nodes (the
 * focus's path, children and siblings), -Infinity for zero-length branches.
 */
export function interestLevels<T>(tree: Tree<T>, focus: number, opts: { falloff?: number } = {}): Float64Array {
  const n = tree.size, out = new Float64Array(n), falloff = opts.falloff ?? DEFAULT_FALLOFF;
  if (!n) return out;
  let unit = 0;
  for (let i = 0; i < n; i++) if (i !== tree.root) unit = Math.max(unit, tree.length(i));
  const onPath = new Uint8Array(n);
  if (focus >= 0 && focus < n) for (let a = focus; a >= 0; a = tree.parent(a)) onPath[a] = 1;
  const above = focus >= 0 && focus < n ? tree.parent(focus) : -1;
  // Forks between each node and the path; parents come before their children.
  const away = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const p = tree.parent(i);
    if (p < 0 || onPath[i] || p === focus || (above >= 0 && p === above)) {
      out[i] = Infinity;
      continue;
    }
    away[i] = onPath[p] ? 0 : away[p]! + 1;
    const len = tree.length(i);
    out[i] = unit > 0 && len > 0 ? 6 * Math.log2(len / unit) - falloff * away[i]! : -Infinity;
  }
  return out;
}

/** The `prune` predicate for a cut at `volume` around `focus` (see `SimplifyOptions.prune`). */
export function interestPrune<T>(tree: Tree<T>, focus: number, opts: InterestOptions): (i: number) => boolean {
  const levels = interestLevels(tree, focus, opts);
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
