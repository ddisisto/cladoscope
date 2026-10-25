import { describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { orderTree, type Ordering, type SiblingOrder } from '../../src/model/order.js';
import { Tree } from '../../src/model/tree.js';
import { SHAPES, generate } from '../fixtures/generators.js';

interface N {
  k: string;
  len?: number;
  children?: N[];
}
// r ─┬ a (len 1) ── a1 (len 1)          deepest 2, 1 leaf
//    ├ b (len 3)                        deepest 3, 1 leaf
//    └ c (len 1) ─┬ c1, c2, c3 (len 0.5) deepest 1.5, 3 leaves
const small = fromHierarchy<N>(
  {
    k: 'r',
    children: [
      { k: 'a', children: [{ k: 'a1' }] },
      { k: 'b', len: 3 },
      { k: 'c', children: [{ k: 'c1', len: 0.5 }, { k: 'c2', len: 0.5 }, { k: 'c3', len: 0.5 }] },
    ],
  },
  { key: (d) => d.k, length: (d) => d.len },
);
const keys = (o: Ordering<N>, arr: ArrayLike<number>) => Array.from(arr, (i) => o.tree.key(i));

describe('orderTree on a small tree', () => {
  it.each([
    ['insertion', ['a', 'b', 'c'], ['a1', 'b', 'c1', 'c2', 'c3']],
    ['deepest-first', ['b', 'a', 'c'], ['b', 'a1', 'c1', 'c2', 'c3']],
    ['deepest-last', ['c', 'a', 'b'], ['c1', 'c2', 'c3', 'a1', 'b']],
    ['largest-first', ['c', 'a', 'b'], ['c1', 'c2', 'c3', 'a1', 'b']],
  ] as const)('%s', (order, rootKids, leaves) => {
    const o = orderTree(small, order);
    expect(keys(o, o.children(small.root))).toEqual(rootKids);
    expect(keys(o, o.leaves)).toEqual(leaves);
  });

  it('gives leaf intervals and pre-order ranges', () => {
    const o = orderTree(small, 'insertion');
    expect(keys(o, o.pre)).toEqual(['r', 'a', 'a1', 'b', 'c', 'c1', 'c2', 'c3']);
    const c = small.indexOf('c');
    expect([o.leafLo[c], o.leafHi[c]]).toEqual([2, 4]);
    expect(keys(o, o.pre.subarray(o.prePos[c]!, o.preEnd[c]!))).toEqual(['c', 'c1', 'c2', 'c3']);
    expect(o.contains(c, small.indexOf('c2'))).toBe(true);
    expect(o.contains(c, c)).toBe(true);
    expect(o.contains(c, small.indexOf('b'))).toBe(false);
    expect(o.contains(small.indexOf('c2'), c)).toBe(false);
  });

  it('takes a custom comparator, with ties in insertion order', () => {
    const byKeyDesc = (a: number, b: number, t: Tree<N>) => (t.key(b) as string).localeCompare(t.key(a) as string);
    expect(keys(orderTree(small, byKeyDesc), orderTree(small, byKeyDesc).children(small.root))).toEqual(['c', 'b', 'a']);
    const allEqual = () => 0;
    const o = orderTree(small, allEqual);
    expect(keys(o, o.children(small.indexOf('c')))).toEqual(['c1', 'c2', 'c3']);
  });

  it('handles empty and single-node trees', () => {
    const empty = orderTree(new Tree());
    expect(empty.pre.length).toBe(0);
    expect(empty.leaves.length).toBe(0);
    const one = new Tree();
    one.add('x', null);
    const o = orderTree(one);
    expect(Array.from(o.leaves)).toEqual([0]);
    expect([o.leafLo[0], o.leafHi[0], o.preEnd[0]]).toEqual([0, 0, 1]);
  });
});

describe('orderTree invariants on fixtures', () => {
  const orders: SiblingOrder[] = ['insertion', 'deepest-first', 'deepest-last', 'largest-first'];
  const cases = SHAPES.flatMap((s) => orders.map((o) => [s, o] as const));

  it.each(cases)('%s / %s', (shape, order) => {
    const t = generate(shape, 300, 4);
    const o = orderTree(t, order as SiblingOrder<unknown>);
    const n = t.size;

    // pre is a permutation with every parent before its children
    expect(new Set(o.pre).size).toBe(n);
    for (let i = 1; i < n; i++) expect(o.prePos[t.parent(i)]!).toBeLessThan(o.prePos[i]!);

    // every ancestor's pre-order range covers the node; range lengths equal subtree sizes, so the ranges are exact
    for (let i = 0; i < n; i++) {
      expect(o.preEnd[i]! - o.prePos[i]!).toBe(t.subtreeSize(i));
      for (let a = t.parent(i); a >= 0; a = t.parent(a)) expect(o.contains(a, i)).toBe(true);
    }

    // leaves are the pre-order leaves, and each node's leaf interval holds exactly its leaves
    expect(Array.from(o.leaves)).toEqual(Array.from(o.pre).filter((i) => t.isLeaf(i)));
    for (let i = 0; i < n; i++) {
      expect(o.leafHi[i]! - o.leafLo[i]! + 1).toBe(t.leafCount(i));
      if (t.isLeaf(i)) for (let a = t.parent(i); a >= 0; a = t.parent(a)) {
        expect(o.leafLo[a]!).toBeLessThanOrEqual(o.leafLo[i]!);
        expect(o.leafHi[a]!).toBeGreaterThanOrEqual(o.leafLo[i]!);
      }
    }

    // ordered children are a permutation of the tree's children, sorted, with ties in insertion order
    const cmp = {
      insertion: () => 0,
      'deepest-first': (a: number, b: number) => t.deepest(b) - t.deepest(a),
      'deepest-last': (a: number, b: number) => t.deepest(a) - t.deepest(b),
      'largest-first': (a: number, b: number) => t.leafCount(b) - t.leafCount(a),
    }[order as string]!;
    for (let i = 0; i < n; i++) {
      const ks = Array.from(o.children(i)), ins = t.children(i);
      expect([...ks].sort((a, b) => a - b)).toEqual([...ins].sort((a, b) => a - b));
      for (let j = 1; j < ks.length; j++) {
        const c = cmp(ks[j - 1]!, ks[j]!);
        expect(c).toBeLessThanOrEqual(0);
        if (c === 0) expect(ins.indexOf(ks[j - 1]!)).toBeLessThan(ins.indexOf(ks[j]!));
      }
    }
  });
});

describe('orderTree reuse', () => {
  it('reuses an ordering until the tree or the order changes', () => {
    const t = generate('nary', 50, 1);
    const o1 = orderTree(t, 'insertion');
    expect(orderTree(t, 'insertion', o1)).toBe(o1);
    expect(orderTree(t, 'largest-first', o1)).not.toBe(o1);
    t.add('extra', t.key(t.root));
    expect(o1.current).toBe(false);
    const o2 = orderTree(t, 'insertion', o1);
    expect(o2).not.toBe(o1);
    expect(o2.current).toBe(true);
    expect(o2.tree.key(o2.leaves[o2.leaves.length - 1]!)).toBe('extra');
  });

  it('keeps insertion order stable as a live tree grows', () => {
    const t = new Tree();
    t.add('r', null);
    t.add('a', 'r');
    t.add('b', 'r');
    let o = orderTree(t, 'insertion');
    const before = keys(o as Ordering<N>, o.leaves);
    t.add('b1', 'b', { length: 10 });
    o = orderTree(t, 'insertion', o);
    expect(keys(o as Ordering<N>, o.leaves)).toEqual([before[0], 'b1']);
    // deepest-first would have moved b's subtree in front of a
    const d = orderTree(t, 'deepest-first');
    expect(keys(d as Ordering<N>, d.leaves)).toEqual(['b1', 'a']);
  });

  it('orders 10k leaves quickly', () => {
    const t = generate('comb', 10_000, 1);
    const start = performance.now();
    orderTree(t, 'deepest-first');
    expect(performance.now() - start).toBeLessThan(200);
  });
});
