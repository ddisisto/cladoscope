import { describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { orderTree } from '../../src/model/order.js';
import { simplify } from '../../src/model/simplify.js';
import { layoutSpine } from '../../src/layout/spine.js';
import { IDENTITY } from '../../src/layout/warp.js';
import { cladeSpans, lensGain, lensWarps, NO_LENS } from '../../src/view/lens.js';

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

describe('lensGain', () => {
  const flat = fromHierarchy<N>({ name: 'd', children: Array.from({ length: 41 }, (_, v) => ({ name: `v${v}` })) }, { key: (d) => d.name });
  const o = orderTree(flat, 'insertion'), v = (k: number) => flat.indexOf(`v${k}`);

  it('is nothing without a lens', () => {
    expect(lensGain(o, v(20), undefined)).toBeUndefined();
    expect(lensGain(o, v(20), { leaf: 1 })).toBeUndefined();
  });

  it('gives a smooth lens whole 6 dB steps, falling away from the focus', () => {
    const g = lensGain(o, v(20), { leaf: 8, shape: 'smooth' })!, at = [20, 21, 24, 30, 40].map((k) => g(v(k)));
    for (const x of at) expect(Math.abs(x % 6)).toBe(0);
    expect(at[0]).toBe(18);
    for (let k = 1; k < at.length; k++) expect(at[k]).toBeLessThanOrEqual(at[k - 1]!);
    expect(at[4]).toBeLessThan(0);
  });

  it('centres a smooth depth lens on the depth given, partway up the focus branch', () => {
    const deep = fromHierarchy<N>({ name: 'r', children: [{ name: 'a', length: 1 }, { name: 'b', length: 1 / 64 }] }, { key: (d) => d.name, length: (d) => d.length ?? 1 });
    const od = orderTree(deep, 'insertion'), a = deep.indexOf('a'), b = deep.indexOf('b');
    const atTip = lensGain(od, a, { depth: 16, shape: 'smooth' })!, nearFork = lensGain(od, a, { depth: 16, shape: 'smooth' }, a, 1 / 64)!;
    expect(nearFork(b)).toBeGreaterThan(atTip(b));
  });

  it('gives a clade lens a step per clade level', () => {
    const g = lensGain(o, v(20), { leaf: 4 })!;
    // The focus's own slot, then everything else in the root's clade, 12 dB less per level.
    expect(g(v(20)) - g(v(3))).toBe(12);
    expect(g(v(3))).toBe(g(v(39)));
  });
});
