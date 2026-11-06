/**
 * The view's interest cut: where it was made (focus, the spine's remembered
 * end, the focus's depth), the levels it gave each node, and what each
 * folded node hides, for the haze. See `interestLevels`.
 */

import { fitVolume, hiddenLevels, terminalsAt, interestLevels, type InterestOptions } from '../model/interest.js';
import type { Ordering } from '../model/order.js';
import type { Tree } from '../model/tree.js';
import type { Memory } from '../nav/memory.js';
import { lensGain, type Lens } from './lens.js';

/** Whether these options cut at all: a volume above -Infinity, or one fitted to the view or to a count of leaves. */
export function cutting(interest: InterestOptions | undefined): interest is InterestOptions {
  const v = interest?.volume;
  return !!interest?.fit || (interest?.leaves ?? Infinity) < Infinity || (v !== undefined && v > -Infinity);
}

export class InterestCut {
  private focus = -1;
  private spine = -1;
  private depth: number | undefined;
  private keep: readonly number[] = [];
  private stale = false;
  private holding = false;
  private lastFit = Infinity;
  /** The volume the last cut used: as set, or fitted to the room. */
  volume = -Infinity;
  /** The room, in slots, the last fitted cut had. */
  room = Infinity;
  /** The slots a fitted cut would take at its volume floor, uncapped: what its natural size would be. */
  floorSlots = 0;
  private levels: Float64Array | null = null;
  /** What each folded node hides, in dB, for the haze; null with no cut. */
  haze: Float64Array | null = null;

  /**
   * Cut around this focus, spine end and depth (along the whole tree's
   * distances, when the focus is partway up a branch), keeping the nodes in
   * `keep`, from now on. False if that's where the cut already is.
   */
  aim(focus: number, spine: number, depth: number | undefined, keep: readonly number[] = []): boolean {
    if (this.stale) this.stale = false;
    else if (focus === this.focus && spine === this.spine && depth === this.depth && keep.length === this.keep.length && keep.every((k, i) => k === this.keep[i])) return false;
    this.focus = focus;
    this.spine = spine;
    this.depth = depth;
    this.keep = keep;
    return true;
  }

  /** Cut again on the next aim, wherever it is: the room has changed, or a hold ended. */
  invalidate(): void {
    this.stale = true;
  }

  /**
   * While held (the pointer is over the view), a fitted volume only falls:
   * more detail where it fits, nothing folded away. Letting go leaves the cut
   * as it is, until something else moves it: a move, a new room.
   */
  hold(on: boolean): void {
    this.holding = on;
  }

  /**
   * The prune for `simplify`: nodes below the volume, as well as whatever
   * `own` prunes. Around the subtree `root` (or the tree's) until aimed.
   * With `fit`, the volume is raised until the shown tree has at most `room`
   * terminals; with `leaves`, at most that many. The hold applies to the room
   * alone: a count is the same wherever the pointer is. Undefined with no cut, leaving `own` alone.
   */
  prune<T>(ordering: Ordering<T>, interest: InterestOptions | undefined, lens: Lens | undefined, root: number | undefined, own?: (i: number) => boolean, room = Infinity): ((i: number) => boolean) | undefined {
    if (!cutting(interest)) {
      this.levels = null;
      this.volume = -Infinity;
      return undefined;
    }
    const tree = ordering.tree, focus = this.focus >= 0 && this.focus < tree.size ? this.focus : (root ?? tree.root);
    const spine = this.spine >= 0 && this.spine < tree.size ? this.spine : focus, gain = lensGain(ordering, focus, lens, spine, this.depth);
    const levels = (this.levels = interestLevels(ordering, focus, { ...interest, spine, keep: this.keep, ...(gain ? { gain } : {}) }));
    let volume = interest.volume;
    if (interest.fit) {
      const fitted = fitVolume(tree, levels, volume, room, root ?? tree.root, own);
      volume = this.holding ? Math.min(fitted, this.lastFit) : fitted;
      this.lastFit = volume;
      this.room = room;
      this.floorSlots = terminalsAt(tree, levels, interest.volume, root ?? tree.root, own);
    }
    const leaves = interest.leaves ?? Infinity;
    if (leaves < Infinity) volume = Math.max(volume, fitVolume(tree, levels, interest.volume, leaves, root ?? tree.root, own));
    this.volume = volume;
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
