import { expect } from 'vitest';
import type { Tree } from '../../src/model/tree.js';

// Subtree totals computed naively from the children lists, as a reference for the store's lazy totals.
export function referenceTotals(t: Tree<unknown>) {
  const n = t.size;
  const sub: number[] = new Array(n).fill(1);
  const leaves: number[] = [];
  const deep: number[] = [];
  for (let i = 0; i < n; i++) {
    leaves[i] = t.isLeaf(i) ? 1 : 0;
    deep[i] = t.distance(i);
  }
  // Walk every node's ancestor chain: O(n·depth), but obviously right.
  for (let i = 0; i < n; i++) {
    for (let a = t.parent(i); a >= 0; a = t.parent(a)) {
      sub[a]!++;
      if (t.isLeaf(i)) leaves[a]!++;
      deep[a] = Math.max(deep[a]!, deep[i]!);
    }
  }
  return { sub, leaves, deep };
}

export function expectTotals(t: Tree<unknown>) {
  const r = referenceTotals(t);
  for (let i = 0; i < t.size; i++) {
    expect(t.subtreeSize(i), `subtreeSize(${i})`).toBe(r.sub[i]);
    expect(t.leafCount(i), `leafCount(${i})`).toBe(r.leaves[i]);
    expect(t.deepest(i), `deepest(${i})`).toBeCloseTo(r.deep[i]!, 12);
  }
}
