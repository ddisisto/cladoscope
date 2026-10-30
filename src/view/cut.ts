/**
 * The view's interest cut: where it was made (focus, the spine's remembered
 * end, the focus's depth), the levels it gave each node, and what each
 * folded node hides, for the haze. See `interestLevels`.
 */

import { hiddenLevels, interestLevels, type InterestOptions } from '../model/interest.js';
import type { Ordering } from '../model/order.js';
import type { Tree } from '../model/tree.js';
import type { Memory } from '../nav/memory.js';
import { lensGain, type Lens } from './lens.js';

/** Whether these options cut at all. */
export function cutting(interest: InterestOptions | undefined): interest is InterestOptions {
  const v = interest?.volume;
  return v !== undefined && v > -Infinity;
}

export class InterestCut {
  private focus = -1;
  private spine = -1;
  private depth: number | undefined;
  private keep: readonly number[] = [];
  private levels: Float64Array | null = null;
  /** What each folded node hides, in dB, for the haze; null with no cut. */
  haze: Float64Array | null = null;

  /**
   * Cut around this focus, spine end and depth (along the whole tree's
   * distances, when the focus is partway up a branch), keeping the nodes in
   * `keep`, from now on. False if that's where the cut already is.
   */
  aim(focus: number, spine: number, depth: number | undefined, keep: readonly number[] = []): boolean {
    if (focus === this.focus && spine === this.spine && depth === this.depth && keep.length === this.keep.length && keep.every((k, i) => k === this.keep[i])) return false;
    this.focus = focus;
    this.spine = spine;
    this.depth = depth;
    this.keep = keep;
    return true;
  }

  /**
   * The prune for `simplify`: nodes below the volume, as well as whatever
   * `own` prunes. Around the subtree `root` (or the tree's) until aimed.
   * Undefined with no cut, leaving `own` alone.
   */
  prune<T>(ordering: Ordering<T>, interest: InterestOptions | undefined, lens: Lens | undefined, root: number | undefined, own?: (i: number) => boolean): ((i: number) => boolean) | undefined {
    if (!cutting(interest)) {
      this.levels = null;
      return undefined;
    }
    const tree = ordering.tree, focus = this.focus >= 0 && this.focus < tree.size ? this.focus : (root ?? tree.root);
    const spine = this.spine >= 0 && this.spine < tree.size ? this.spine : focus, gain = lensGain(ordering, focus, lens, spine, this.depth);
    const levels = (this.levels = interestLevels(ordering, focus, { ...interest, spine, keep: this.keep, ...(gain ? { gain } : {}) })), volume = interest.volume;
    return own ? (i) => own(i) || levels[i]! < volume : (i) => levels[i]! < volume;
  }

  /** Measure what the cut hides below each shown node. */
  measure<T>(tree: Tree<T>, hidden: ArrayLike<number>): void {
    this.haze = this.levels ? hiddenLevels(tree, this.levels, hidden) : null;
  }
}

/**
 * Where the memory leads down from node n in the whole tree, shown or not:
 * the cut keeps that path, so a choice made elsewhere, or before a cut hid
 * it, still shows.
 */
export function memoryEnd<T>(ordering: Ordering<T>, memory: Memory | undefined, n: number): number {
  const t = ordering.tree;
  if (!memory || n < 0 || n >= t.size) return n;
  for (let m = n; ; ) {
    const k = memory.get(t.key(m)), next = k === undefined ? -1 : t.indexOf(k);
    if (next < 0 || next === m || !ordering.contains(m, next)) return m;
    m = next;
  }
}
