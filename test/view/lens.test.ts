import { describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { orderTree } from '../../src/model/order.js';
import { simplify } from '../../src/model/simplify.js';
import { layoutSpine } from '../../src/layout/spine.js';
import { IDENTITY } from '../../src/layout/warp.js';
import { cladeSpans, lensWarps, NO_LENS } from '../../src/view/lens.js';

interface N {
  name: string;
  length?: number;
  children?: N[];
}
//      r
//    /   \\
//   a     d
//  / \\
// b   c
const tree = fromHierarchy<N>(
  { name: 'r', children: [{ name: 'a', length: 1, children: [{ name: 'b', length: 2 }, { name: 'c', length: 1 }] }, { name: 'd', length: 4 }] },
  { key: (n) => n.name, length: (n) => n.length ?? 1 },
);
const ix = (k: string) => tree.indexOf(k);
const s = simplify(orderTree(tree, 'insertion'));
const layout = layoutSpine(s, { spine: ix('b') });

describe('cladeSpans', () => {
  it('lists the clades from the focus out to the root, on both axes', () => {
    const { depth, leaf } = cladeSpans(s, layout, ix('c'));
    expect(depth).toEqual([[1, 2], [0, 3], [0, 4]]);
    expect(leaf).toEqual([[1, 2], [0, 2], [0, 3]]);
  });
});

describe('lensWarps', () => {
  it('is off without a lens or at magnification 1', () => {
    expect(lensWarps(s, layout, ix('c'), [1.5, 2], undefined, 4)).toBe(NO_LENS);
    expect(lensWarps(s, layout, ix('c'), [1.5, 2], { depth: 1, leaf: 1 }, 4)).toBe(NO_LENS);
  });

  it('magnifies the focus clade by the ratio per level', () => {
    const w = lensWarps(s, layout, ix('c'), [1.5, 2], { depth: 3, leaf: 2 }, 4);
    expect(w.v.slope(1.5) / w.v.slope(2.5)).toBeCloseTo(3);
    expect(w.v.slope(2.5) / w.v.slope(3.5)).toBeCloseTo(3);
    expect(w.u.slope(1.5) / w.u.slope(0.5)).toBeCloseTo(2);
    expect(w.u.slope(0.5) / w.u.slope(2.5)).toBeCloseTo(2);
    expect(w.v.map(4)).toBeCloseTo(4, 12);
    expect(w.u.map(3)).toBeCloseTo(3, 12);
  });

  it('centres a smooth lens on the given point, axis by axis', () => {
    const w = lensWarps(s, layout, ix('c'), [1.5, 2], { shape: 'smooth', depth: 4 }, 4);
    expect(w.u).toBe(IDENTITY);
    expect(w.v.map(2)).toBeCloseTo(2, 12);
    expect(w.v.slope(2.01)).toBeGreaterThan(3);
  });
});
