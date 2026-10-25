import { describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { orderTree } from '../../src/model/order.js';
import { pruneShort, reduceSubtrees, simplify, type Simplified } from '../../src/model/simplify.js';
import { Tree } from '../../src/model/tree.js';
import { SHAPES, generate, rng } from '../fixtures/generators.js';

interface N {
  k: string;
  len?: number;
  children?: N[];
}
// r ─┬ a:1 ─┬ a1:0.2
//    │      └ a2:3
//    ├ b:0.5
//    └ c:1 ─┬ c1:0.1
//           ├ c2:0.1
//           └ c3:0.1
const small = fromHierarchy<N>(
  {
    k: 'r',
    children: [
      { k: 'a', children: [{ k: 'a1', len: 0.2 }, { k: 'a2', len: 3 }] },
      { k: 'b', len: 0.5 },
      { k: 'c', children: [{ k: 'c1', len: 0.1 }, { k: 'c2', len: 0.1 }, { k: 'c3', len: 0.1 }] },
    ],
  },
  { key: (d) => d.k, length: (d) => d.len },
);
const ix = (k: string) => small.indexOf(k);
const names = (s: Simplified<N>, arr: ArrayLike<number>) => Array.from(arr, (i) => s.tree.key(i));

describe('simplify on a small tree', () => {
  const ord = orderTree(small, 'insertion');

  it('leaves everything visible by default', () => {
    const s = simplify(ord);
    expect(names(s, s.terminals)).toEqual(['a1', 'a2', 'b', 'c1', 'c2', 'c3']);
    expect(s.visibleLeafCount).toBe(6);
    expect(s.effParent[ix('a1')]).toBe(ix('a'));
    expect(s.effDepth[ix('c2')]).toBe(2);
    expect(s.visDeepest[small.root]).toBe(4);
    expect(s.hiddenLeaves(small.root)).toBe(0);
  });

  it('prunes short branches as the POC cut point does', () => {
    // Longest path from each node's parent fork to a tip: a1 0.2, a2 3, b 0.5, c 1.1, c1–c3 0.1.
    const s = simplify(ord, { prune: pruneShort(small, 0.3) });
    expect(names(s, s.terminals)).toEqual(['a2', 'b', 'c']);
    expect(s.hidden[ix('c1')]).toBe(1);
    expect(s.terminal[ix('c')]).toBe(1);
    expect(s.hiddenLeaves(ix('c'))).toBe(3);
    expect(s.hiddenLeaves(small.root)).toBe(4);
    expect(s.visibleLeafCount).toBe(2);
    expect(s.navNode(ix('c3'))).toBe(ix('c'));
    expect(s.visDeepest[ix('a')]).toBe(4);
  });

  it('collapses requested nodes into terminals and ignores leaves', () => {
    const s = simplify(ord, { collapsed: [ix('a'), ix('b')] });
    expect(names(s, s.terminals)).toEqual(['a', 'b', 'c1', 'c2', 'c3']);
    expect(s.collapsed[ix('a')]).toBe(1);
    expect(s.collapsed[ix('b')]).toBe(0);
    expect(s.hidden[ix('a2')]).toBe(1);
    expect(s.visDeepest[ix('a')]).toBe(1);
    expect(s.hiddenLeaves(ix('a'))).toBe(2);
    expect([s.termLo[small.root], s.termHi[small.root]]).toEqual([0, 4]);
  });

  it('does not mark a collapsed node inside a pruned subtree as collapsed', () => {
    const s = simplify(ord, { prune: (i) => i === ix('c'), collapsed: [ix('c')] });
    expect(s.hidden[ix('c')]).toBe(1);
    expect(s.collapsed[ix('c')]).toBe(0);
  });

  it('can collapse the root to a single terminal', () => {
    const s = simplify(ord, { collapsed: [small.root] });
    expect(names(s, s.terminals)).toEqual(['r']);
    expect(s.hiddenLeaves(small.root)).toBe(6);
  });

  it('handles an empty tree', () => {
    const s = simplify(orderTree(new Tree()));
    expect(s.terminals.length).toBe(0);
    expect(s.visibleLeafCount).toBe(0);
  });
});

describe('simplify invariants on fixtures', () => {
  const cases = SHAPES.flatMap((shape) => [0, 0.01, 0.1, 0.3].map((cut) => [shape, cut] as const));

  it.each(cases)('%s, cut %s, random collapses', (shape, cut) => {
    const t = generate(shape, 300, 21);
    const ord = orderTree(t, 'deepest-first');
    const r = rng(shape.length * 1000 + cut * 100);
    const collapsed = Array.from({ length: 6 }, () => Math.floor(r() * t.size));
    const minLen = cut * t.maxDistance;
    const s = simplify(ord, { prune: pruneShort(t, minLen), collapsed });
    const n = t.size;

    for (let i = 0; i < n; i++) {
      const p = t.parent(i);
      // hiding passes down; the root is never hidden
      if (p >= 0 && (s.hidden[p] || s.collapsed[p])) expect(s.hidden[i]).toBe(1);
      if (p < 0) expect(s.hidden[i]).toBe(0);
      // exactly the visible branches that are long enough survive the cut
      if (p >= 0 && !s.hidden[p] && !s.collapsed[p]) expect(s.hidden[i]).toBe(t.deepest(i) - t.distance(p) < minLen ? 1 : 0);
      if (s.hidden[i]) continue;

      // with no combs, the effective parent is the real parent
      expect(s.effParent[i]).toBe(p);
      const ks = s.effChildren(i);
      expect(s.terminal[i]).toBe(ks.length ? 0 : 1);
      if (s.collapsed[i]) expect(ks.length).toBe(0);

      // terminal interval holds exactly the terminals below i
      const below = Array.from(s.terminals).filter((x) => ord.contains(i, x));
      expect(Array.from(s.terminals.subarray(s.termLo[i]!, s.termHi[i]! + 1))).toEqual(below);
      expect(s.termCount(i)).toBe(below.length);
      expect(s.visDeepest[i]).toBe(Math.max(...below.map((x) => t.distance(x))));

      // hidden leaves are the real leaves below i that aren't visible
      let hiddenLeaves = 0;
      for (let k = ord.prePos[i]!; k < ord.preEnd[i]!; k++) {
        const x = ord.pre[k]!;
        if (t.isLeaf(x) && s.hidden[x]) hiddenLeaves++;
      }
      expect(s.hiddenLeaves(i)).toBe(hiddenLeaves);
    }
    expect(s.visibleLeafCount).toBe(Array.from(s.terminals).filter((x) => t.isLeaf(x)).length);
  });

  it('simplifies 10k leaves quickly', () => {
    const t = generate('bd', 10_000, 1);
    const ord = orderTree(t);
    const start = performance.now();
    simplify(ord, { prune: pruneShort(t, 0.05 * t.maxDistance) });
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe('reduceSubtrees', () => {
  it('computes subtree measures bottom-up', () => {
    const t = generate('nary', 200, 3);
    const leaves = reduceSubtrees<number>(t, (_, kids) => (kids.length ? kids.reduce((a, b) => a + b, 0) : 1));
    for (let i = 0; i < t.size; i++) expect(leaves[i]).toBe(t.leafCount(i));
  });

  it('handles a 100k-deep chain', () => {
    const t = new Tree();
    t.add(0, null);
    for (let i = 1; i < 100_000; i++) t.add(i, i - 1);
    const height = reduceSubtrees<number>(t, (_, kids) => (kids.length ? kids[0]! + 1 : 0));
    expect(height[0]).toBe(99_999);
  });
});
