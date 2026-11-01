/**
 * The tree store: nodes with any number of children, branch lengths, and
 * subtree totals, built to grow one node at a time.
 *
 * Nodes are addressed internally by a dense index assigned in insertion order.
 * A parent must exist before its children, so a parent's index is always
 * lower than its children's: a forward loop over indices visits parents first
 * and a reverse loop is a valid bottom-up pass. The subtree totals rely on this.
 */

export type NodeKey = string | number;

export interface NodeInit<T> {
  /**
   * Branch length from the parent. Defaults to 1. The root's is its stem, leading into it from
   * outside the tree: kept, but distances are measured from the root, which sits at 0.
   */
  length?: number;
  datum?: T;
}

export class Tree<T = unknown> {
  private readonly keys: NodeKey[] = [];
  private readonly data: (T | undefined)[] = [];
  private readonly index = new Map<NodeKey, number>();
  private readonly par: number[] = [];
  private readonly kids: number[][] = [];
  private readonly len: number[] = [];
  private readonly dist: number[] = [];
  private readonly dep: number[] = [];

  // Subtree totals. Each new node starts with its own values; additions not yet
  // propagated to ancestors wait in `pending`.
  private readonly sub: number[] = [];
  private readonly leaves: number[] = [];
  private readonly deep: number[] = [];
  private pending: number[] = [];
  private pendingLeafDelta: number[] = [];
  private pendingDepthSum = 0;

  private ver = 0;

  /** Number of nodes. */
  get size(): number {
    return this.keys.length;
  }

  /** Index of the root, or -1 for an empty tree. */
  get root(): number {
    return this.keys.length ? 0 : -1;
  }

  /** Increments on every change, so views can tell when to re-layout. */
  get version(): number {
    return this.ver;
  }

  /**
   * Add a node under `parent` (a key), or as the root when `parent` is null.
   * Returns the new node's index.
   */
  add(key: NodeKey, parent: NodeKey | null, init: NodeInit<T> = {}): number {
    if (this.index.has(key)) throw new Error(`Duplicate node key: ${String(key)}`);
    let p = -1;
    if (parent === null) {
      if (this.keys.length) throw new Error('Tree already has a root');
    } else {
      p = this.index.get(parent) ?? -1;
      if (p < 0) throw new Error(`Unknown parent key: ${String(parent)}`);
    }
    const length = init.length ?? 1;
    if (!(length >= 0) || !Number.isFinite(length)) {
      throw new Error(`Branch length must be finite and non-negative, got ${length} for ${String(key)}`);
    }

    const i = this.keys.length;
    this.keys.push(key);
    this.data.push(init.datum);
    this.index.set(key, i);
    this.par.push(p);
    this.kids.push([]);
    this.len.push(length);
    const d = p < 0 ? 0 : this.dist[p]! + length;
    const depth = p < 0 ? 0 : this.dep[p]! + 1;
    this.dist.push(d);
    this.dep.push(depth);
    this.sub.push(1);
    this.leaves.push(1);
    this.deep.push(d);

    if (p >= 0) {
      const siblings = this.kids[p]!;
      // A parent's first child replaces it as a leaf, so leaf counts above don't change.
      this.pending.push(i);
      this.pendingLeafDelta.push(siblings.length ? 1 : 0);
      this.pendingDepthSum += depth;
      siblings.push(i);
    }
    this.ver++;
    return i;
  }

  has(key: NodeKey): boolean {
    return this.index.has(key);
  }

  /** Index of the node with this key, or -1. */
  indexOf(key: NodeKey): number {
    return this.index.get(key) ?? -1;
  }

  key(i: number): NodeKey {
    return this.keys[i]!;
  }

  datum(i: number): T | undefined {
    return this.data[i];
  }

  /** Parent index, or -1 for the root. */
  parent(i: number): number {
    return this.par[i]!;
  }

  /** Children in insertion order. Display order is decided separately. */
  children(i: number): readonly number[] {
    return this.kids[i]!;
  }

  isLeaf(i: number): boolean {
    return this.kids[i]!.length === 0;
  }

  /** Branch length from the parent. */
  length(i: number): number {
    return this.len[i]!;
  }

  /** Distance from the root: the sum of branch lengths along the path. */
  distance(i: number): number {
    return this.dist[i]!;
  }

  /** Number of edges from the root. */
  depth(i: number): number {
    return this.dep[i]!;
  }

  /** Number of nodes in the subtree, including i. */
  subtreeSize(i: number): number {
    this.settle();
    return this.sub[i]!;
  }

  /** Number of leaves in the subtree. */
  leafCount(i: number): number {
    this.settle();
    return this.leaves[i]!;
  }

  /** Distance from the root of the deepest tip in the subtree. */
  deepest(i: number): number {
    this.settle();
    return this.deep[i]!;
  }

  /** Distance from the root of the deepest tip in the tree, or 0 for an empty tree. */
  get maxDistance(): number {
    return this.keys.length ? this.deepest(0) : 0;
  }

  // Bring subtree totals up to date, by walking up from each new node or by one
  // bottom-up pass over the whole tree, whichever is cheaper.
  private settle(): void {
    const n = this.pending.length;
    if (!n) return;
    if (this.pendingDepthSum < this.keys.length) {
      for (let k = 0; k < n; k++) {
        const i = this.pending[k]!, dl = this.pendingLeafDelta[k]!, d = this.dist[i]!;
        for (let a = this.par[i]!; a >= 0; a = this.par[a]!) {
          this.sub[a]!++;
          this.leaves[a]! += dl;
          if (this.deep[a]! < d) this.deep[a] = d;
        }
      }
    } else {
      const size = this.keys.length;
      for (let i = 0; i < size; i++) {
        this.sub[i] = 1;
        this.leaves[i] = this.kids[i]!.length ? 0 : 1;
        this.deep[i] = this.dist[i]!;
      }
      for (let i = size - 1; i > 0; i--) {
        const p = this.par[i]!;
        this.sub[p]! += this.sub[i]!;
        this.leaves[p]! += this.leaves[i]!;
        if (this.deep[p]! < this.deep[i]!) this.deep[p] = this.deep[i]!;
      }
    }
    this.pending = [];
    this.pendingLeafDelta = [];
    this.pendingDepthSum = 0;
  }
}
