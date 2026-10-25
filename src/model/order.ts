/**
 * Display order: how siblings are arranged, and the pre-order and leaf order
 * that follow from it. The tree keeps children in insertion order; an
 * Ordering is a separate snapshot for one tree version and one sibling order.
 */

import type { Tree } from './tree.js';

/** Compares two sibling node indices. Ties keep insertion order. */
export type SiblingComparator<T = unknown> = (a: number, b: number, tree: Tree<T>) => number;

/**
 * - `deepest-first`: the sibling with the deepest tip first (the POC default).
 * - `deepest-last`: the reverse.
 * - `largest-first`: the sibling with the most leaves first.
 * - `insertion`: insertion order. Stable as the tree grows, which suits live data.
 */
export type SiblingOrder<T = unknown> = 'deepest-first' | 'deepest-last' | 'largest-first' | 'insertion' | SiblingComparator<T>;

function comparator<T>(order: SiblingOrder<T>, tree: Tree<T>): ((a: number, b: number) => number) | null {
  switch (order) {
    case 'insertion':
      return null;
    case 'deepest-first':
      return (a, b) => tree.deepest(b) - tree.deepest(a);
    case 'deepest-last':
      return (a, b) => tree.deepest(a) - tree.deepest(b);
    case 'largest-first':
      return (a, b) => tree.leafCount(b) - tree.leafCount(a);
    default:
      return (a, b) => order(a, b, tree);
  }
}

export class Ordering<T = unknown> {
  /** The tree version this ordering was computed for. */
  readonly version: number;
  /** Node indices in pre-order. */
  readonly pre: Int32Array;
  /** Each node's position in `pre`. */
  readonly prePos: Int32Array;
  /** One past the last pre-order position of each node's subtree: the subtree is `pre[prePos[i] .. preEnd[i])`. */
  readonly preEnd: Int32Array;
  /** Leaf node indices, in display order. */
  readonly leaves: Int32Array;
  /** First and last position in `leaves` of each node's leaves. A leaf's own position is `leafLo[i]`. */
  readonly leafLo: Int32Array;
  readonly leafHi: Int32Array;
  // Ordered children, stored flat: node i's children are kidList[kidStart[i] .. kidStart[i+1]).
  private readonly kidStart: Int32Array;
  private readonly kidList: Int32Array;

  constructor(
    readonly tree: Tree<T>,
    readonly order: SiblingOrder<T>,
  ) {
    const n = tree.size;
    this.version = tree.version;
    this.kidStart = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) this.kidStart[i + 1] = this.kidStart[i]! + tree.children(i).length;
    this.kidList = new Int32Array(Math.max(n - 1, 0));
    const cmp = comparator(order, tree);
    for (let i = 0; i < n; i++) {
      const ks = tree.children(i), at = this.kidStart[i]!;
      // Array.prototype.sort is stable, so ties keep insertion order.
      this.kidList.set(cmp && ks.length > 1 ? ks.slice().sort(cmp) : ks, at);
    }

    this.pre = new Int32Array(n);
    this.prePos = new Int32Array(n);
    this.preEnd = new Int32Array(n);
    const leaves: number[] = [];
    if (n) {
      const stack = [tree.root];
      let k = 0;
      while (stack.length) {
        const i = stack.pop()!;
        this.pre[k] = i;
        this.prePos[i] = k++;
        const s = this.kidStart[i]!, e = this.kidStart[i + 1]!;
        if (s === e) leaves.push(i);
        for (let j = e - 1; j >= s; j--) stack.push(this.kidList[j]!);
      }
      for (let i = 0; i < n; i++) this.preEnd[i] = this.prePos[i]! + tree.subtreeSize(i);
    }
    this.leaves = Int32Array.from(leaves);

    this.leafLo = new Int32Array(n);
    this.leafHi = new Int32Array(n);
    leaves.forEach((i, pos) => {
      this.leafLo[i] = this.leafHi[i] = pos;
    });
    for (let k = n - 1; k >= 0; k--) {
      const i = this.pre[k]!, s = this.kidStart[i]!, e = this.kidStart[i + 1]!;
      if (s === e) continue;
      this.leafLo[i] = this.leafLo[this.kidList[s]!]!;
      this.leafHi[i] = this.leafHi[this.kidList[e - 1]!]!;
    }
  }

  /** Whether this ordering still matches the tree. */
  get current(): boolean {
    return this.version === this.tree.version;
  }

  /** Children of node i, in display order. */
  children(i: number): Int32Array {
    return this.kidList.subarray(this.kidStart[i]!, this.kidStart[i + 1]!);
  }

  /** Whether `b` is `a` or one of its descendants. */
  contains(a: number, b: number): boolean {
    const p = this.prePos[b]!;
    return this.prePos[a]! <= p && p < this.preEnd[a]!;
  }
}

/**
 * The ordering for a tree, reusing `prev` if it still matches the tree's
 * version and the same sibling order. A custom comparator is matched by
 * identity, so keep the same function between calls to benefit from reuse.
 */
export function orderTree<T>(tree: Tree<T>, order: SiblingOrder<T> = 'deepest-first', prev?: Ordering<T>): Ordering<T> {
  if (prev && prev.tree === tree && prev.order === order && prev.current) return prev;
  return new Ordering(tree, order);
}
