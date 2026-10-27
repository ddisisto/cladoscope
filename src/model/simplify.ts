/**
 * The hiding pipeline. Simplification never moves a tip from its true depth;
 * it only decides what is drawn and navigable:
 *
 * 1. Prune: a predicate per node. Once a node is pruned, so is everything below it.
 * 2. Collapse: nodes whose subtrees are hidden on request, each shown as a terminal.
 * 3. Combs: below a head, the forks down to a bottom distance are absorbed, and
 *    every lineage crossing out of that window becomes a tooth of the comb. The
 *    head then acts as one multi-way fork.
 *
 * All three feed one effective structure (parent, children, depth, terminals)
 * that layout and navigation use without caring why a node is hidden. Combs
 * never hide a lineage, so the terminals are the same with or without them.
 */

import type { Ordering } from './order.js';
import type { Tree } from './tree.js';

/** A comb requested by the consumer. `bottom` is a distance from the tree's root, below the head. */
export interface CombSpec {
  head: number;
  bottom: number;
}

export interface Comb {
  head: number;
  /** Where the head is drawn and navigated, from `Simplified.root`: its own distance, or the grid line above it when snapped. */
  top: number;
  /** The requested bottom, from `Simplified.root`, raised to the deepest tooth if that is shallower. */
  bottom: number;
  /** The comb's effective children, in display order. */
  teeth: number[];
  /** Forks masked inside the window. */
  absorbed: number[];
  /** The consumer's spec, or null for an automatic comb. */
  spec: CombSpec | null;
}

export interface DroppedComb {
  spec: CombSpec;
  reason: string;
}

export interface SimplifyOptions {
  /**
   * Show only this node's subtree: everything outside it is hidden, and
   * depths (`y`, `visDeepest`, comb tops and bottoms, the snap grid) are
   * measured from it. Defaults to the tree's root.
   */
  root?: number;
  /** Return true to prune node i and its subtree. Never called for the root, which is never pruned. */
  prune?: (i: number) => boolean;
  /** Nodes whose subtrees to hide, each shown as a terminal. Leaves have nothing to hide and are ignored. */
  collapsed?: Iterable<number>;
  /** Consumer combs. They must not overlap: see `overlap`. */
  combs?: readonly CombSpec[];
  /**
   * Snap forks to a grid of this spacing from the root. Each fork with two or
   * more visible children moves up to the grid line above it, and the forks
   * below it down to the next line fold into it, so every lineage branches at
   * most once per grid cell. Tips stay at their true distance. Built from
   * combs, so it stops at consumer comb heads. Off when 0 or left out.
   */
  snap?: number;
  /**
   * Two combs overlap when they share a head or one's head lies inside the
   * other's window (below its head, down to and including its bottom).
   * `error` (the default) throws. `drop` keeps combs in list order, drops any
   * that overlap one already kept, and warns.
   */
  overlap?: 'error' | 'drop';
  /** Receives warnings about dropped combs. Defaults to console.warn. */
  warn?: (message: string) => void;
}

export class Simplified<T = unknown> {
  readonly tree: Tree<T>;
  /** The node shown as the root: the tree's root, or the `root` option. */
  readonly root: number;
  /** Pruned, below a collapsed node, or outside the root's subtree. */
  readonly hidden: Uint8Array;
  /** Visible nodes that are collapsed: their children are hidden. */
  readonly collapsed: Uint8Array;
  /** Forks masked inside a comb. Not navigable. */
  readonly absorbed: Uint8Array;
  /** For comb heads and absorbed nodes, the index of their comb in `combs`; otherwise -1. */
  readonly combOf: Int32Array;
  readonly combs: Comb[];
  /** Consumer combs dropped with `overlap: 'drop'` or for an invalid bottom. */
  readonly droppedCombs: DroppedComb[];
  /** Consumer combs that are valid but have no effect: their head is hidden or collapsed, or the window holds no forks. */
  readonly inactiveCombs: CombSpec[];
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
  /**
   * Where each node sits along the depth axis, for drawing and navigation:
   * its distance from `root`, except a snapped fork, which sits on its grid
   * line.
   */
  readonly y: Float64Array;
  /** Distance from `root` of the deepest terminal below each navigable node. */
  readonly visDeepest: Float64Array;
  /** Number of real leaves still visible. */
  readonly visibleLeafCount: number;
  private readonly kids: number[][];
  private readonly visLeaves: Int32Array;

  constructor(readonly ordering: Ordering<T>, opts: SimplifyOptions = {}) {
    const tree = (this.tree = ordering.tree);
    const n = tree.size, pre = ordering.pre;
    const root = opts.root ?? tree.root;
    if (n && !(Number.isInteger(root) && root >= 0 && root < n)) throw new Error(`root: no node at index ${root}`);
    this.root = root;
    const o = n ? tree.distance(root) : 0;

    const req = new Uint8Array(n);
    for (const i of opts.collapsed ?? []) if (i >= 0 && i < n && !tree.isLeaf(i)) req[i] = 1;
    const prune = opts.prune;
    this.hidden = new Uint8Array(n);
    this.collapsed = new Uint8Array(n);
    for (let k = 0; k < n; k++) {
      const i = pre[k]!, p = tree.parent(i);
      if (!ordering.contains(root, i)) this.hidden[i] = 1;
      else if (i !== root && (this.hidden[p] || this.collapsed[p] || (prune?.(i) ?? false))) this.hidden[i] = 1;
      else if (req[i]) this.collapsed[i] = 1;
    }

    this.absorbed = new Uint8Array(n);
    this.combOf = new Int32Array(n).fill(-1);
    this.combs = [];
    this.droppedCombs = [];
    this.inactiveCombs = [];
    const specs = this.validCombs(opts);
    const snap = opts.snap !== undefined && opts.snap > 0 ? opts.snap : 0;
    if (n && (specs.length || snap)) this.buildCombs(specs, snap, o);

    // Effective structure, in display order.
    this.effParent = new Int32Array(n).fill(-1);
    this.effDepth = new Int32Array(n);
    this.kids = Array.from({ length: n }, () => []);
    const navigable = (i: number) => !this.hidden[i] && !this.absorbed[i];
    for (let k = 0; k < n; k++) {
      const i = pre[k]!;
      if (i === root || !navigable(i)) continue;
      let p = tree.parent(i);
      while (this.absorbed[p]) p = tree.parent(p);
      this.effParent[i] = p;
      this.effDepth[i] = this.effDepth[p]! + 1;
      this.kids[p]!.push(i);
    }

    // Depth positions. A snapped head never rises above its effective parent,
    // which can sit inside the same grid cell when it has a single child.
    this.y = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const i = pre[k]!, comb = this.combAt(i);
      this.y[i] = tree.distance(i) - o;
      if (!comb || comb.top === this.y[i]) continue;
      const p = this.effParent[i]!;
      comb.top = Math.max(comb.top, p >= 0 ? this.y[p]! : 0);
      this.y[i] = comb.top;
    }
    for (let k = 0; k < n; k++) {
      const i = pre[k]!;
      if (this.absorbed[i]) this.y[i] = this.combs[this.combOf[i]!]!.top;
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
      this.visDeepest[i] = tree.distance(i) - o;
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
    this.visibleLeafCount = n ? this.visLeaves[root]! : 0;
  }

  // Check consumer combs against each other, in list order.
  private validCombs(opts: SimplifyOptions): CombSpec[] {
    const { tree, ordering } = this, n = tree.size;
    const kept: CombSpec[] = [];
    const inside = (c: CombSpec, x: number) => x !== c.head && ordering.contains(c.head, x) && tree.distance(x) <= c.bottom;
    const name = (c: CombSpec, k: number) => `comb ${k} (head ${String(tree.key(c.head))})`;
    (opts.combs ?? []).forEach((c, k) => {
      if (!Number.isInteger(c.head) || c.head < 0 || c.head >= n) throw new Error(`comb ${k}: no node at index ${c.head}`);
      let reason: string | null = null;
      if (!(c.bottom > tree.distance(c.head))) reason = `bottom ${c.bottom} is not below the head at ${tree.distance(c.head)}`;
      for (let j = 0; j < kept.length && !reason; j++) {
        const a = kept[j]!, other = name(a, (opts.combs ?? []).indexOf(a));
        if (a.head === c.head) reason = `has the same head as ${other}`;
        else if (inside(a, c.head)) reason = `has its head inside ${other}`;
        else if (inside(c, a.head)) reason = `contains the head of ${other}`;
      }
      if (!reason) {
        kept.push(c);
        return;
      }
      const message = `${name(c, k)} ${reason}`;
      if ((opts.overlap ?? 'error') === 'error') throw new Error(message);
      this.droppedCombs.push({ spec: c, reason });
      (opts.warn ?? console.warn)(`cladoscope: dropped ${message}`);
    });
    return kept;
  }

  // Walk down from the root, absorbing the forks inside each comb's window.
  // Distances here are from the root, which sits at distance o in the tree.
  private buildCombs(specs: CombSpec[], snap: number, o: number): void {
    const { tree, ordering, hidden } = this, dist = (i: number) => tree.distance(i) - o;
    const at = new Map<number, CombSpec>();
    for (const c of specs) at.set(c.head, c);
    const visibleKids = (i: number) => Array.from(ordering.children(i)).filter((c) => !hidden[c]);
    const used = new Set<CombSpec>();

    const stack = [this.root];
    while (stack.length) {
      const h = stack.pop()!, ks = visibleKids(h);
      if (!ks.length) continue;
      // Fold the forks below h down to bottom; the rest are its teeth.
      const fold = (bottom: number) => {
        const teeth: number[] = [], absorbed: number[] = [], queue = ks.slice();
        while (queue.length) {
          const c = queue.pop()!, ck = visibleKids(c);
          // A consumer comb head is never absorbed, so snapping stops there.
          if (ck.length && dist(c) <= bottom && !at.has(c)) {
            absorbed.push(c);
            queue.push(...ck);
          } else teeth.push(c);
        }
        return { teeth, absorbed };
      };
      const d = dist(h);
      let spec = at.get(h) ?? null, top = d, bottom = 0, folded: ReturnType<typeof fold> | null = null;
      if (spec) {
        bottom = spec.bottom - o;
        folded = fold(bottom);
        // A consumer comb that folds nothing has no effect, so snapping applies as if it weren't there.
        if (!folded.absorbed.length) spec = folded = null;
      }
      if (!folded) {
        if (!snap || ks.length < 2) {
          stack.push(...ks);
          continue;
        }
        // A snapped fork is a comb even when it folds nothing, so that it moves to its grid line.
        const cell = Math.floor(d / snap + 1e-9);
        top = Math.min(d, cell * snap);
        bottom = (cell + 1) * snap;
        folded = fold(bottom);
      }
      const { teeth, absorbed } = folded;
      if (spec) used.add(spec);
      teeth.sort((a, b) => ordering.prePos[a]! - ordering.prePos[b]!);
      let deep = -Infinity;
      for (const t of teeth) deep = Math.max(deep, dist(t));
      const ci = this.combs.length;
      this.combs.push({ head: h, top, bottom: Math.min(bottom, deep), teeth, absorbed, spec });
      this.combOf[h] = ci;
      for (const a of absorbed) {
        this.absorbed[a] = 1;
        this.combOf[a] = ci;
      }
      stack.push(...teeth);
    }
    for (const c of specs) if (!used.has(c)) this.inactiveCombs.push(c);
  }

  /** Whether node i can be focused and drawn. */
  navigable(i: number): boolean {
    return !this.hidden[i] && !this.absorbed[i];
  }

  /** The comb headed by node i, if any. */
  combAt(i: number): Comb | null {
    const ci = this.combOf[i]!;
    return ci >= 0 && this.combs[ci]!.head === i ? this.combs[ci]! : null;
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

  /**
   * Nearest navigable node at or above i: a hidden node maps to its visible
   * ancestor, an absorbed one to its comb's head, and one outside the root's
   * subtree to the root.
   */
  navNode(i: number): number {
    if (!this.ordering.contains(this.root, i)) return this.root;
    while (this.hidden[i]) i = this.tree.parent(i);
    if (this.absorbed[i]) i = this.combs[this.combOf[i]!]!.head;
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
