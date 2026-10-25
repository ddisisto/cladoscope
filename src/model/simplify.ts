/**
 * The hiding pipeline. Simplification never moves a tip from its true depth;
 * it only decides what is drawn and navigable:
 *
 * 1. Prune: a predicate per node. Once a node is pruned, so is everything below it.
 * 2. Collapse: nodes whose subtrees are hidden on request, each shown as a terminal.
 *
 * Both feed one effective structure (parent, children, depth, terminals) that
 * layout and navigation use without caring why a node is hidden.
 */

import type { Ordering } from './order.js';
import type { Tree } from './tree.js';

export interface SimplifyOptions {
  /** Return true to prune node i and its subtree. Never called for the root, which is never pruned. */
  prune?: (i: number) => boolean;
  /** Nodes whose subtrees to hide, each shown as a terminal. Leaves have nothing to hide and are ignored. */
  collapsed?: Iterable<number>;
}

export class Simplified<T = unknown> {
  readonly tree: Tree<T>;
  /** Pruned, or below a collapsed node. */
  readonly hidden: Uint8Array;
  /** Visible nodes that are collapsed: their children are hidden. */
  readonly collapsed: Uint8Array;
  /** Nearest navigable ancestor, or -1 for the root and for nodes that aren't navigable. */
  readonly effParent: Int32Array;
  /** Number of edges from the root in the effective structure. */
  readonly effDepth: Int32Array;
  /** Navigable nodes with no navigable children: real leaves, pruned forks and collapsed nodes. */
  readonly terminal: Uint8Array;
  /** Terminal node indices, in display order. */
  readonly terminals: Int32Array;
  /** First and last position in `terminals` of each navigable node's terminals. */
  readonly termLo: Int32Array;
  readonly termHi: Int32Array;
  /** Distance from the root of the deepest terminal below each navigable node. */
  readonly visDeepest: Float64Array;
  /** Number of real leaves still visible. */
  readonly visibleLeafCount: number;
  private readonly kids: number[][];
  private readonly visLeaves: Int32Array;

  constructor(readonly ordering: Ordering<T>, opts: SimplifyOptions = {}) {
    const tree = (this.tree = ordering.tree);
    const n = tree.size, pre = ordering.pre;

    const req = new Uint8Array(n);
    for (const i of opts.collapsed ?? []) if (i >= 0 && i < n && !tree.isLeaf(i)) req[i] = 1;
    const prune = opts.prune;
    this.hidden = new Uint8Array(n);
    this.collapsed = new Uint8Array(n);
    for (let k = 0; k < n; k++) {
      const i = pre[k]!, p = tree.parent(i);
      if (p >= 0 && (this.hidden[p] || this.collapsed[p] || (prune?.(i) ?? false))) this.hidden[i] = 1;
      else if (req[i]) this.collapsed[i] = 1;
    }

    // Effective structure, in display order.
    this.effParent = new Int32Array(n).fill(-1);
    this.effDepth = new Int32Array(n);
    this.kids = Array.from({ length: n }, () => []);
    const navigable = (i: number) => !this.hidden[i];
    for (let k = 1; k < n; k++) {
      const i = pre[k]!;
      if (!navigable(i)) continue;
      const p = tree.parent(i);
      this.effParent[i] = p;
      this.effDepth[i] = this.effDepth[p]! + 1;
      this.kids[p]!.push(i);
    }

    this.terminal = new Uint8Array(n);
    const terms: number[] = [];
    for (let k = 0; k < n; k++) {
      const i = pre[k]!;
      if (navigable(i) && !this.kids[i]!.length) {
        this.terminal[i] = 1;
        terms.push(i);
      }
    }
    this.terminals = Int32Array.from(terms);

    this.termLo = new Int32Array(n);
    this.termHi = new Int32Array(n);
    this.visDeepest = new Float64Array(n);
    this.visLeaves = new Int32Array(n);
    terms.forEach((i, pos) => {
      this.termLo[i] = this.termHi[i] = pos;
      this.visDeepest[i] = tree.distance(i);
      this.visLeaves[i] = tree.isLeaf(i) ? 1 : 0;
    });
    for (let k = n - 1; k >= 0; k--) {
      const i = pre[k]!, ks = this.kids[i]!;
      if (!ks.length) continue;
      this.termLo[i] = this.termLo[ks[0]!]!;
      this.termHi[i] = this.termHi[ks[ks.length - 1]!]!;
      let deep = -Infinity, leaves = 0;
      for (const c of ks) {
        if (this.visDeepest[c]! > deep) deep = this.visDeepest[c]!;
        leaves += this.visLeaves[c]!;
      }
      this.visDeepest[i] = deep;
      this.visLeaves[i] = leaves;
    }
    this.visibleLeafCount = n ? this.visLeaves[tree.root]! : 0;
  }

  /** Whether node i can be focused and drawn. */
  navigable(i: number): boolean {
    return !this.hidden[i];
  }

  /** Navigable children of node i, in display order. */
  effChildren(i: number): readonly number[] {
    return this.kids[i]!;
  }

  /** Number of terminals below a navigable node (1 for a terminal). */
  termCount(i: number): number {
    return this.termHi[i]! - this.termLo[i]! + 1;
  }

  /** Real leaves below a navigable node that are hidden by pruning or collapsing. */
  hiddenLeaves(i: number): number {
    return this.tree.leafCount(i) - this.visLeaves[i]!;
  }

  /** Nearest navigable node at or above i. */
  navNode(i: number): number {
    while (this.hidden[i]) i = this.tree.parent(i);
    return i;
  }
}

export function simplify<T>(ordering: Ordering<T>, opts: SimplifyOptions = {}): Simplified<T> {
  return new Simplified(ordering, opts);
}

/**
 * Prune branches shorter than `minLength`: a node goes when the longest path
 * from its parent's fork down to a tip in its subtree is under `minLength`.
 * This is the POC's cut point.
 */
export function pruneShort(tree: Tree<unknown>, minLength: number): (i: number) => boolean {
  return (i) => tree.deepest(i) - tree.distance(tree.parent(i)) < minLength;
}

/**
 * Compute a value for every node from its children's values, bottom-up, for
 * building prune predicates on any subtree measure. `fn` sees a leaf with an
 * empty `childValues`. Returns values indexed by node.
 */
export function reduceSubtrees<A>(tree: Tree<unknown>, fn: (i: number, childValues: readonly A[]) => A): A[] {
  const n = tree.size, out = new Array<A>(n);
  // A parent's index is always below its children's, so a reverse loop is bottom-up.
  for (let i = n - 1; i >= 0; i--) out[i] = fn(i, tree.children(i).map((c) => out[c]!));
  return out;
}
