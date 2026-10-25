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

describe('combs on a small tree', () => {
  // Distances: a 1, a1 1.2, a2 4, b 0.5, c 1, c1–c3 1.1.
  const ord = orderTree(small, 'insertion');
  const r = small.root;

  it('absorbs the forks in the window and turns every lineage leaving it into a tooth', () => {
    const s = simplify(ord, { combs: [{ head: r, bottom: 1 }] });
    expect(s.combs).toHaveLength(1);
    const c = s.combAt(r)!;
    expect(names(s, c.teeth)).toEqual(['a1', 'a2', 'b', 'c1', 'c2', 'c3']);
    expect(names(s, c.absorbed).sort()).toEqual(['a', 'c']);
    expect(c.bottom).toBe(1);
    expect(names(s, s.effChildren(r))).toEqual(names(s, c.teeth));
    expect(s.effParent[ix('c2')]).toBe(r);
    expect(s.effDepth[ix('c2')]).toBe(1);
    expect(s.navigable(ix('a'))).toBe(false);
    expect(s.navNode(ix('a'))).toBe(r);
    expect(s.combOf[ix('c')]).toBe(0);
    expect(names(s, s.terminals)).toEqual(['a1', 'a2', 'b', 'c1', 'c2', 'c3']);
  });

  it('generates anchored and grid combs', () => {
    expect(simplify(ord, { autoCombs: { window: 1 } }).combAt(r)).not.toBeNull();
    expect(simplify(ord, { autoCombs: { window: 0.9 } }).combs).toHaveLength(0);
    // Grid windows end on multiples of the window from the root: 0.6 at the root, 1.2 at a.
    expect(simplify(ord, { autoCombs: { window: 0.6, mode: 'grid' } }).combs).toHaveLength(0);
    expect(simplify(ord, { autoCombs: { window: 1.5, mode: 'grid' } }).combAt(r)!.absorbed).toHaveLength(2);
  });

  it('reports combs that have no effect as inactive', () => {
    const narrow = { head: r, bottom: 0.9 };
    expect(simplify(ord, { combs: [narrow] }).inactiveCombs).toEqual([narrow]);
    const underCollapse = { head: ix('a'), bottom: 2 };
    expect(simplify(ord, { combs: [underCollapse], collapsed: [r] }).inactiveCombs).toEqual([underCollapse]);
    const pruned = { head: ix('a'), bottom: 2 };
    expect(simplify(ord, { combs: [pruned], prune: (i) => i === ix('a') }).inactiveCombs).toEqual([pruned]);
  });

  it.each([
    [[{ head: 0, bottom: 1 }, { head: 0, bottom: 2 }], /comb 1 \(head r\) has the same head as comb 0/],
    [[{ head: 0, bottom: 1 }, { head: 1, bottom: 2 }], /comb 1 \(head a\) has its head inside comb 0/],
    [[{ head: 1, bottom: 2 }, { head: 0, bottom: 1 }], /comb 1 \(head r\) contains the head of comb 0/],
    [[{ head: 1, bottom: 0.5 }], /bottom 0.5 is not below the head at 1/],
    [[{ head: 1, bottom: NaN }], /bottom NaN is not below/],
  ])('rejects overlapping or invalid combs %#', (combs, err) => {
    expect(() => simplify(ord, { combs })).toThrow(err);
  });

  it('allows a comb whose head is just below another comb\'s bottom', () => {
    expect(() => simplify(ord, { combs: [{ head: r, bottom: 0.99 }, { head: ix('a'), bottom: 2 }] })).not.toThrow();
  });

  it('drops overlapping combs in list order with a warning when asked', () => {
    const warnings: string[] = [];
    const combs = [{ head: r, bottom: 1 }, { head: ix('a'), bottom: 2 }, { head: ix('c'), bottom: 3 }, { head: ix('b'), bottom: 0.1 }];
    const s = simplify(ord, { combs, overlap: 'drop', warn: (m) => warnings.push(m) });
    expect(s.combs.map((c) => c.spec)).toEqual([combs[0]]);
    expect(s.droppedCombs.map((d) => d.spec)).toEqual(combs.slice(1));
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toMatch(/^cladoscope: dropped comb 1 \(head a\) has its head inside comb 0/);
  });

  it('rejects a head that is not a node, even when dropping', () => {
    expect(() => simplify(ord, { combs: [{ head: 99, bottom: 1 }], overlap: 'drop' })).toThrow(/no node at index 99/);
  });
});

describe('comb invariants on fixtures', () => {
  const cases = SHAPES.flatMap((shape) =>
    [
      { window: 0.05, mode: 'anchored' as const },
      { window: 0.2, mode: 'anchored' as const },
      { window: 0.1, mode: 'grid' as const },
    ].map((auto) => [shape, auto] as const),
  );

  it.each(cases)('%s, %o', (shape, auto) => {
    const t = generate(shape, 300, 33);
    const ord = orderTree(t, 'deepest-first');
    const prune = pruneShort(t, 0.02 * t.maxDistance);
    const autoCombs = { window: auto.window * t.maxDistance, mode: auto.mode };
    // A few consumer combs at random forks; overlapping ones get dropped.
    const r = rng(shape.length * 7 + auto.window * 1000);
    const forks = Array.from({ length: t.size }, (_, i) => i).filter((i) => t.children(i).length > 1);
    const combs = Array.from({ length: 4 }, () => {
      const head = forks[Math.floor(r() * forks.length)]!;
      return { head, bottom: t.distance(head) + r() * 0.3 * t.maxDistance + 1e-9 };
    });

    const plain = simplify(ord, { prune });
    const s = simplify(ord, { prune, autoCombs, combs, overlap: 'drop', warn: () => {} });

    // combs never hide a lineage
    expect(Array.from(s.terminals)).toEqual(Array.from(plain.terminals));
    expect(s.visibleLeafCount).toBe(plain.visibleLeafCount);

    const consumerHeads = new Set(s.combs.filter((c) => c.spec).map((c) => c.head));
    for (const c of s.combs) {
      expect(Array.from(s.effChildren(c.head))).toEqual(c.teeth);
      const limit = c.spec ? c.spec.bottom : Infinity;
      for (const a of c.absorbed) {
        expect(s.hidden[a]).toBe(0);
        expect(s.navigable(a)).toBe(false);
        expect(ord.contains(c.head, a) && a !== c.head).toBe(true);
        expect(t.distance(a)).toBeLessThanOrEqual(Math.min(limit, c.bottom));
        expect(consumerHeads.has(a)).toBe(false);
        expect(s.navNode(a)).toBe(c.head);
      }
    }
    for (const spec of combs) {
      if (s.droppedCombs.some((d) => d.spec === spec) || s.inactiveCombs.includes(spec)) continue;
      expect(s.combAt(spec.head)?.spec).toBe(spec);
    }

    // effective structure stays a tree over navigable nodes
    for (let i = 0; i < t.size; i++) {
      if (!s.navigable(i) || i === t.root) continue;
      const p = s.effParent[i]!;
      expect(s.navigable(p)).toBe(true);
      expect(s.effDepth[i]).toBe(s.effDepth[p]! + 1);
      expect(ord.contains(p, i)).toBe(true);
    }
  });

  it.each(SHAPES)('%s: automatic combs are a valid consumer set that reproduces itself', (shape) => {
    const t = generate(shape, 300, 34);
    const ord = orderTree(t);
    const auto = simplify(ord, { autoCombs: { window: 0.15 * t.maxDistance } });
    const specs = auto.combs.map((c) => ({ head: c.head, bottom: c.bottom }));
    const again = simplify(ord, { combs: specs });
    expect(again.inactiveCombs).toEqual([]);
    expect(again.combs.map((c) => [c.head, c.teeth, [...c.absorbed].sort()])).toEqual(auto.combs.map((c) => [c.head, c.teeth, [...c.absorbed].sort()]));
  });

  it('combs 10k leaves quickly', () => {
    const t = generate('bd', 10_000, 1);
    const ord = orderTree(t);
    const start = performance.now();
    simplify(ord, { prune: pruneShort(t, 0.01 * t.maxDistance), autoCombs: { window: 0.05 * t.maxDistance } });
    expect(performance.now() - start).toBeLessThan(300);
  });
});
