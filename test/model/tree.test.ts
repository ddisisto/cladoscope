import { describe, expect, it } from 'vitest';
import { Tree } from '../../src/model/tree.js';

// Small seeded RNG so failures reproduce. The full generators arrive with the fixtures.
function rng(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Reference subtree totals computed recursively from the children lists.
function reference(t: Tree) {
  const sub: number[] = [], leaves: number[] = [], deep: number[] = [];
  const visit = (i: number): void => {
    const ks = t.children(i);
    sub[i] = 1;
    leaves[i] = ks.length ? 0 : 1;
    deep[i] = t.distance(i);
    for (const k of ks) {
      visit(k);
      sub[i]! += sub[k]!;
      leaves[i]! += leaves[k]!;
      deep[i] = Math.max(deep[i]!, deep[k]!);
    }
  };
  if (t.size) visit(t.root);
  return { sub, leaves, deep };
}

function expectTotals(t: Tree) {
  const r = reference(t);
  for (let i = 0; i < t.size; i++) {
    expect(t.subtreeSize(i), `subtreeSize(${i})`).toBe(r.sub[i]);
    expect(t.leafCount(i), `leafCount(${i})`).toBe(r.leaves[i]);
    expect(t.deepest(i), `deepest(${i})`).toBeCloseTo(r.deep[i]!, 12);
  }
}

// Random tree with any number of children per node, growing at random existing nodes.
function grow(t: Tree, n: number, seed: number, onAdd?: () => void) {
  const r = rng(seed);
  t.add('n0', null);
  for (let i = 1; i < n; i++) {
    // Bias towards recent nodes so the tree gets deep as well as wide.
    const p = r() < 0.6 ? Math.max(0, t.size - 1 - Math.floor(r() * 4)) : Math.floor(r() * t.size);
    t.add('n' + i, t.key(p), { length: r() < 0.1 ? 0 : r() * 2 });
    onAdd?.();
  }
}

describe('Tree', () => {
  it('starts empty', () => {
    const t = new Tree();
    expect(t.size).toBe(0);
    expect(t.root).toBe(-1);
    expect(t.maxDistance).toBe(0);
  });

  it('stores structure, lengths, distances and depths', () => {
    const t = new Tree<string>();
    t.add('r', null, { datum: 'root', length: 5 });
    t.add('a', 'r', { length: 2 });
    t.add('b', 'r');
    t.add('c', 'a', { length: 0.5, datum: 'cee' });

    const [r, a, b, c] = ['r', 'a', 'b', 'c'].map((k) => t.indexOf(k)) as [number, number, number, number];
    expect(t.root).toBe(r);
    expect(t.parent(r)).toBe(-1);
    expect(t.parent(c)).toBe(a);
    expect(t.children(r)).toEqual([a, b]);
    expect(t.isLeaf(b)).toBe(true);
    expect(t.isLeaf(a)).toBe(false);
    expect(t.length(r)).toBe(0);
    expect(t.length(b)).toBe(1);
    expect(t.distance(c)).toBe(2.5);
    expect(t.depth(c)).toBe(2);
    expect(t.datum(r)).toBe('root');
    expect(t.datum(c)).toBe('cee');
    expect(t.datum(b)).toBeUndefined();
    expect(t.key(c)).toBe('c');
    expect(t.indexOf('nope')).toBe(-1);
  });

  it('counts subtrees with more than two children', () => {
    const t = new Tree();
    t.add(0, null);
    for (let i = 1; i <= 5; i++) t.add(i, 0, { length: i });
    t.add(6, 3, { length: 10 });
    expect(t.subtreeSize(0)).toBe(7);
    expect(t.leafCount(0)).toBe(5);
    expect(t.deepest(0)).toBe(13);
    expect(t.maxDistance).toBe(13);
    expect(t.leafCount(3)).toBe(1);
  });

  it('treats numeric and string keys as distinct', () => {
    const t = new Tree();
    t.add(1, null);
    t.add('1', 1);
    expect(t.size).toBe(2);
    expect(t.parent(t.indexOf('1'))).toBe(t.indexOf(1));
  });

  it('bumps the version on every add', () => {
    const t = new Tree();
    const v0 = t.version;
    t.add('r', null);
    t.add('a', 'r');
    expect(t.version).toBe(v0 + 2);
  });

  it('rejects invalid additions', () => {
    const t = new Tree();
    expect(() => t.add('x', 'missing')).toThrow(/Unknown parent/);
    t.add('r', null);
    expect(() => t.add('r2', null)).toThrow(/already has a root/);
    expect(() => t.add('r', 'r')).toThrow(/Duplicate/);
    expect(() => t.add('a', 'r', { length: -1 })).toThrow(/non-negative/);
    expect(() => t.add('a', 'r', { length: NaN })).toThrow(/non-negative/);
    expect(() => t.add('a', 'r', { length: Infinity })).toThrow(/non-negative/);
    expect(t.size).toBe(1);
  });

  it('keeps totals right when read after every addition', () => {
    for (const seed of [1, 2, 3]) {
      const t = new Tree();
      grow(t, 300, seed, () => {
        t.leafCount(0);
      });
      expectTotals(t);
    }
  });

  it('keeps totals right after a bulk build', () => {
    for (const seed of [4, 5, 6]) {
      const t = new Tree();
      grow(t, 2000, seed);
      expectTotals(t);
    }
  });

  it('keeps totals right across mixed growth and reads', () => {
    const t = new Tree();
    grow(t, 500, 7);
    expectTotals(t);
    const r = rng(8);
    for (let i = 0; i < 200; i++) {
      t.add('m' + i, t.key(Math.floor(r() * t.size)), { length: r() });
      if (i % 37 === 0) expectTotals(t);
    }
    expectTotals(t);
  });

  it('builds a very deep chain without walking every ancestor per node', () => {
    const t = new Tree();
    const n = 50_000;
    t.add(0, null);
    for (let i = 1; i < n; i++) t.add(i, i - 1);
    const start = performance.now();
    expect(t.leafCount(0)).toBe(1);
    expect(t.subtreeSize(0)).toBe(n);
    expect(t.deepest(0)).toBe(n - 1);
    expect(performance.now() - start).toBeLessThan(200);
  });
});
