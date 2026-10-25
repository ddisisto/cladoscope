import { describe, expect, it } from 'vitest';
import { Tree } from '../../src/model/tree.js';
import { BINARY_SHAPES, SHAPES, generate, generateData } from './generators.js';
import { expectTotals } from './reference.js';

function forks(t: Tree<unknown>) {
  const counts = new Map<number, number>();
  let zero = 0;
  for (let i = 0; i < t.size; i++) {
    const k = t.children(i).length;
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
    if (i !== t.root && t.length(i) === 0) zero++;
  }
  return { counts, zero };
}

describe('generators', () => {
  it.each(SHAPES)('%s gives exactly the requested number of leaves', (shape) => {
    for (const n of [2, 3, 17, 500]) expect(generate(shape, n, 3).leafCount(0)).toBe(n);
  });

  it.each(SHAPES)('%s is deterministic for a seed', (shape) => {
    expect(generateData(shape, 200, 5)).toEqual(generateData(shape, 200, 5));
    expect(generateData(shape, 200, 5)).not.toEqual(generateData(shape, 200, 6));
  });

  it.each(BINARY_SHAPES)('%s has only two-child forks and positive lengths', (shape) => {
    const { counts, zero } = forks(generate(shape, 300, 2));
    expect([...counts.keys()]).toEqual([2]);
    expect(zero).toBe(0);
  });

  it('nary has wide forks, single-child nodes and zero-length branches', () => {
    const { counts, zero } = forks(generate('nary', 500, 1));
    expect(counts.get(1)).toBeGreaterThan(0);
    expect(Math.max(...counts.keys())).toBeGreaterThan(2);
    expect(zero).toBeGreaterThan(0);
  });

  it('chains is mostly single-child runs', () => {
    const { counts } = forks(generate('chains', 300, 1));
    const total = [...counts.values()].reduce((a, b) => a + b, 0);
    expect(counts.get(1)! / total).toBeGreaterThan(0.6);
  });

  it('flat has very wide forks', () => {
    expect(Math.max(...forks(generate('flat', 2000, 1)).counts.keys())).toBeGreaterThanOrEqual(30);
  });

  // Rebuild each fixture one node at a time, reading totals as it grows, and
  // check against both the bulk build and the naive reference.
  it.each(SHAPES)('%s grown node by node matches the bulk build', (shape) => {
    const bulk = generate(shape, 400, 9);
    const live = new Tree();
    for (let i = 0; i < bulk.size; i++) {
      const p = bulk.parent(i);
      live.add(bulk.key(i), p < 0 ? null : bulk.key(p), { length: bulk.length(i) });
      if (i % 3 === 0) live.deepest(0);
    }
    expectTotals(live);
    for (let i = 0; i < bulk.size; i++) {
      expect(live.subtreeSize(i)).toBe(bulk.subtreeSize(i));
      expect(live.leafCount(i)).toBe(bulk.leafCount(i));
      expect(live.deepest(i)).toBe(bulk.deepest(i));
    }
  });

  it('builds the POC maximum of 10k leaves quickly for every shape', () => {
    for (const shape of SHAPES) {
      const start = performance.now();
      const t = generate(shape, 10_000, 1);
      expect(t.leafCount(0)).toBe(10_000);
      expect(performance.now() - start, shape).toBeLessThan(500);
    }
  });
});
