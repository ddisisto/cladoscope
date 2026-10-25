/**
 * Builders that turn existing data into a Tree. Each node's datum is the
 * original object or row. Both builders iterate rather than recurse, so very
 * deep trees don't overflow the stack.
 */

import { Tree, type NodeKey } from './tree.js';

export interface HierarchyAccessors<D> {
  /** Children of a node. Defaults to `d.children`; null or undefined means a leaf. */
  children?: (d: D) => Iterable<D> | null | undefined;
  /** Key for a node. Defaults to the insertion index, so `tree.key(i) === i`. */
  key?: (d: D) => NodeKey;
  /** Branch length from the parent. Defaults to 1; null or undefined also means 1. */
  length?: (d: D) => number | null | undefined;
}

const defaultChildren = (d: unknown): Iterable<unknown> | null | undefined =>
  (d as { children?: Iterable<unknown> | null } | null)?.children;

/** Build a tree from nested objects, adding nodes in pre-order. */
export function fromHierarchy<D>(root: D, acc: HierarchyAccessors<D> = {}): Tree<D> {
  const children = acc.children ?? (defaultChildren as (d: D) => Iterable<D> | null | undefined);
  const keyOf = acc.key;
  const lengthOf = acc.length;
  const tree = new Tree<D>();
  // Guards against an object graph that reuses a node, which would otherwise loop forever.
  const seen = new Set<unknown>();

  const stack: { d: D; parent: NodeKey | null }[] = [{ d: root, parent: null }];
  while (stack.length) {
    const { d, parent } = stack.pop()!;
    if (d !== null && typeof d === 'object') {
      if (seen.has(d)) throw new Error('A node appears more than once in the hierarchy');
      seen.add(d);
    }
    const key = keyOf ? keyOf(d) : tree.size;
    const length = lengthOf?.(d) ?? 1;
    tree.add(key, parent, { length, datum: d });
    const ks = children(d);
    if (!ks) continue;
    // Push in reverse so siblings are added in their original order.
    const list = Array.from(ks);
    for (let k = list.length - 1; k >= 0; k--) stack.push({ d: list[k]!, parent: key });
  }
  return tree;
}

export interface RowAccessors<R> {
  /** Key for a row. Defaults to `r.id`. */
  key?: (r: R) => NodeKey;
  /**
   * Parent key for a row. Defaults to `r.parentId`. Null, undefined or the empty
   * string marks the root, as in d3's `stratify`, so CSV data works as-is.
   */
  parent?: (r: R) => NodeKey | null | undefined;
  /** Branch length from the parent. Defaults to 1; null or undefined also means 1. */
  length?: (r: R) => number | null | undefined;
}

const defaultKey = (r: unknown): NodeKey => (r as { id: NodeKey }).id;
const defaultParent = (r: unknown): NodeKey | null | undefined => (r as { parentId?: NodeKey | null }).parentId;

/**
 * Build a tree from flat rows that name their parent. Rows can come in any
 * order. Siblings keep the order their rows appear in.
 */
export function fromRows<R>(rows: Iterable<R>, acc: RowAccessors<R> = {}): Tree<R> {
  const keyOf = acc.key ?? defaultKey;
  const parentOf = acc.parent ?? defaultParent;
  const lengthOf = acc.length;

  const byKey = new Map<NodeKey, R>();
  const kids = new Map<NodeKey, NodeKey[]>();
  const roots: NodeKey[] = [];
  for (const r of rows) {
    const key = keyOf(r);
    if (byKey.has(key)) throw new Error(`Duplicate node key: ${String(key)}`);
    byKey.set(key, r);
    const p = parentOf(r);
    if (p == null || p === '') {
      roots.push(key);
      continue;
    }
    const list = kids.get(p);
    if (list) list.push(key);
    else kids.set(p, [key]);
  }

  for (const p of kids.keys()) {
    if (!byKey.has(p)) throw new Error(`Unknown parent key: ${String(p)}`);
  }
  if (roots.length !== 1) {
    throw new Error(roots.length ? `Expected one root, found ${roots.length}: ${roots.slice(0, 5).map(String).join(', ')}` : 'No root row: every row names a parent');
  }

  const tree = new Tree<R>();
  const stack: [NodeKey, NodeKey | null][] = [[roots[0]!, null]];
  while (stack.length) {
    const [key, parent] = stack.pop()!;
    const r = byKey.get(key)!;
    tree.add(key, parent, { length: lengthOf?.(r) ?? 1, datum: r });
    const list = kids.get(key);
    if (list) for (let k = list.length - 1; k >= 0; k--) stack.push([list[k]!, key]);
  }
  // With one root and every parent present, a row the walk never reached sits on a cycle.
  if (tree.size !== byKey.size) {
    const stray = [...byKey.keys()].filter((k) => !tree.has(k));
    throw new Error(`Rows form a cycle and never reach the root: ${stray.slice(0, 5).map(String).join(', ')}`);
  }
  return tree;
}
