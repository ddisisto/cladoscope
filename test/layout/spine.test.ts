import { describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { orderTree } from '../../src/model/order.js';
import { pruneShort, simplify, type Simplified } from '../../src/model/simplify.js';
import { layoutSpine, type Layout } from '../../src/layout/spine.js';
import { BINARY_SHAPES, SHAPES, generate, rng } from '../fixtures/generators.js';

interface N {
  k: string;
  len?: number;
  children?: N[];
}
// r ─┬ a ─┬ a1
//    │    └ a2
//    ├ b
//    └ c ─┬ c1
//         ├ c2
//         └ c3
const small = fromHierarchy<N>(
  {
    k: 'r',
    children: [
      { k: 'a', children: [{ k: 'a1' }, { k: 'a2' }] },
      { k: 'b' },
      { k: 'c', children: [{ k: 'c1' }, { k: 'c2' }, { k: 'c3' }] },
    ],
  },
  { key: (d) => d.k },
);
const ix = (k: string) => small.indexOf(k);
const sm = simplify(orderTree(small, 'insertion'));
const xs = (l: Layout<N>, keys: string[]) => keys.map((k) => l.x[ix(k)]);

describe('layoutSpine on a small tree', () => {
  it('centres slots and places forks midway across their children', () => {
    const l = layoutSpine(sm);
    expect(l.width).toBe(6);
    expect(Array.from(l.slotStart)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(xs(l, ['a1', 'a2', 'b', 'c1', 'c2', 'c3'])).toEqual([0.5, 1.5, 2.5, 3.5, 4.5, 5.5]);
    expect(xs(l, ['a', 'c', 'r'])).toEqual([1, 4.5, 2.75]);
    expect(l.spine).toBe(-1);
  });

  it('pulls the spine straight', () => {
    const l = layoutSpine(sm, { spine: ix('c3') });
    expect(xs(l, ['r', 'c', 'c3'])).toEqual([5.5, 5.5, 5.5]);
    expect(xs(l, ['a'])).toEqual([1]);
    expect(Array.from(l.onSpine)).toEqual(['r', 'a', 'a1', 'a2', 'b', 'c', 'c1', 'c2', 'c3'].map((k) => (['r', 'c', 'c3'].includes(k) ? 1 : 0)));
  });

  it('uses slot widths', () => {
    const l = layoutSpine(sm, { spine: ix('b'), slotWidth: (i) => (i === ix('b') ? 4 : 1) });
    expect(l.width).toBe(9);
    expect(xs(l, ['a2', 'b', 'c1', 'r'])).toEqual([1.5, 4, 6.5, 4]);
    expect(l.slotStart[3]).toBe(6);
  });

  it('folds hidden nodes into their visible ancestor', () => {
    const s = simplify(orderTree(small, 'insertion'), { collapsed: [ix('c')] });
    const l = layoutSpine(s);
    expect(xs(l, ['c', 'c1', 'c3'])).toEqual([3.5, 3.5, 3.5]);
  });

  it('places nodes on their remembered terminals, and the rest midway', () => {
    // a remembers a2 and c remembers c1; r has no memory but is on the spine.
    const memory = new Map([[ix('a'), ix('a2')], [ix('c'), ix('c1')]]);
    const remembered = (i: number) => memory.get(i) ?? -1;
    expect(xs(layoutSpine(sm, { spine: ix('b'), remembered }), ['r', 'a', 'c'])).toEqual([2.5, 1.5, 3.5]);
    expect(xs(layoutSpine(sm, { remembered }), ['r', 'a', 'c'])).toEqual([2.5, 1.5, 3.5]);
    expect(xs(layoutSpine(sm, { place: 'edge', remembered }), ['r', 'a', 'c'])).toEqual([1, 1, 3]);
    // A memory outside the node, or not a terminal, is ignored.
    memory.set(ix('a'), ix('c2')).set(ix('c'), ix('c'));
    expect(xs(layoutSpine(sm, { remembered }), ['a', 'c'])).toEqual([1, 4.5]);
  });

  it('places nodes at the lower edge of their slots', () => {
    const l = layoutSpine(sm, { place: 'edge' });
    expect(xs(l, ['a1', 'a2', 'b', 'c1', 'c2', 'c3'])).toEqual([0, 1, 2, 3, 4, 5]);
    expect(xs(l, ['a', 'c', 'r'])).toEqual([0, 3, 0]);
    const sp = layoutSpine(sm, { place: 'edge', spine: ix('c2') });
    expect(xs(sp, ['r', 'c', 'c2', 'a'])).toEqual([4, 4, 4, 0]);
  });

  it('ends the spine at a fork in the middle gap between its children', () => {
    // c's children sit at 3.5, 4.5 and 5.5: c moves off c2 to between c1 and c2, and pulls r with it.
    expect(xs(layoutSpine(sm, { spine: ix('c') }), ['r', 'c', 'c2'])).toEqual([4, 4, 4.5]);
    // A fork a run stops at does the same; with two children the gap is the middle anyway.
    const remembered = (i: number) => (i === ix('r') ? ix('c') : -1);
    expect(xs(layoutSpine(sm, { remembered }), ['r', 'c'])).toEqual([4, 4]);
    expect(xs(layoutSpine(sm, { spine: ix('a') }), ['r', 'a'])).toEqual([1, 1]);
  });

  it('rejects a spine that is not navigable, and bad widths', () => {
    const s = simplify(orderTree(small, 'insertion'), { collapsed: [ix('c')] });
    expect(() => layoutSpine(s, { spine: ix('c1') })).toThrow(/navigable node/);
    expect(() => layoutSpine(sm, { slotWidth: () => -1 })).toThrow(/non-negative/);
    expect(() => layoutSpine(sm, { slotWidth: () => NaN })).toThrow(/non-negative/);
  });
});

// Every drawn segment of the effective structure: a vertical edge per navigable
// node and a bar across each fork's children, in (slot, distance) space.
function segments<T>(s: Simplified<T>, l: Layout<T>) {
  const t = s.tree, V: [number, number, number, number][] = [], B: [number, number, number, number][] = [];
  for (let i = 0; i < t.size; i++) {
    if (!s.navigable(i)) continue;
    const p = s.effParent[i]!;
    if (p >= 0) V.push([l.x[i]!, t.distance(p), t.distance(i), i]);
    const ks = s.effChildren(i);
    if (ks.length > 1) {
      let lo = Infinity, hi = -Infinity;
      for (const c of ks) {
        lo = Math.min(lo, l.x[c]!);
        hi = Math.max(hi, l.x[c]!);
      }
      expect(lo <= l.x[i]! && l.x[i]! <= hi, `fork ${i} lies on its bar`).toBe(true);
      B.push([lo, hi, t.distance(i), i]);
    }
  }
  return { V, B };
}

const e = 1e-9;
function crossings<T>(s: Simplified<T>, l: Layout<T>, overlaps: boolean): string[] {
  const { V, B } = segments(s, l), bad: string[] = [];
  for (const [x, y0, y1, i] of V)
    for (const [x0, x1, y, j] of B) if (x0 + e < x && x < x1 - e && y0 + e < y && y < y1 - e) bad.push(`edge ${i} crosses bar ${j}`);
  if (overlaps) {
    for (let a = 0; a < V.length; a++)
      for (let b = a + 1; b < V.length; b++) {
        const [xa, a0, a1, i] = V[a]!, [xb, b0, b1, j] = V[b]!;
        if (Math.abs(xa - xb) < e && Math.max(a0, b0) + e < Math.min(a1, b1)) bad.push(`edges ${i} and ${j} overlap`);
      }
    for (let a = 0; a < B.length; a++)
      for (let b = a + 1; b < B.length; b++) {
        const [a0, a1, ya, i] = B[a]!, [b0, b1, yb, j] = B[b]!;
        if (Math.abs(ya - yb) < e && Math.max(a0, b0) + e < Math.min(a1, b1)) bad.push(`bars ${i} and ${j} overlap`);
      }
  }
  return bad;
}

describe('layoutSpine invariants on fixtures', () => {
  const configs = [
    { name: 'plain' },
    { name: 'pruned', cut: 0.03 },
    { name: 'combed', cut: 0.01, comb: 0.1 },
  ];
  const cases = SHAPES.flatMap((shape) => configs.map((c) => [shape, c.name, c] as const));

  it.each(cases)('%s, %s: spine straight, nodes inside their spans, nothing crosses', (shape, _name, cfg) => {
    const t = generate(shape, 120, 41);
    const ord = orderTree(t, 'deepest-first');
    const s = simplify(ord, {
      ...(cfg.cut ? { prune: pruneShort(t, cfg.cut * t.maxDistance) } : {}),
      ...(cfg.comb ? { snap: cfg.comb * t.maxDistance } : {}),
    });
    const r = rng(shape.length + (cfg.cut ?? 0) * 1e4);
    // Zero-length branches can make bars at one depth touch; that is merging, not crossing.
    const strict = BINARY_SHAPES.includes(shape);
    for (let trial = 0; trial < 4; trial++) {
      const spine = trial === 0 ? -1 : s.terminals[Math.floor(r() * s.terminals.length)]!;
      const widths = trial === 3 ? (i: number) => (i === spine ? 6 : 0.5 + r()) : undefined;
      const l = layoutSpine(s, { ...(spine >= 0 ? { spine } : {}), ...(widths ? { slotWidth: widths } : {}) });

      for (let a = spine; a >= 0; a = t.parent(a)) expect(l.x[a]).toBe(l.x[spine]);
      for (let i = 0; i < t.size; i++) {
        if (!s.navigable(i)) continue;
        const lo = l.slotStart[s.termLo[i]!]!, hiK = s.termHi[i]! + 1;
        const hi = hiK < s.terminals.length ? l.slotStart[hiK]! : l.width;
        expect(l.x[i]! >= lo && l.x[i]! <= hi, `node ${i} inside its span`).toBe(true);
      }
      expect(crossings(s, l, strict)).toEqual([]);

      // Remembered terminals anywhere keep every guarantee, and each one runs straight up to its node.
      const remembered = (i: number) => (i * 7919) % 3 ? s.terminals[(i * 104729) % s.terminals.length]! : -1;
      const k = layoutSpine(s, { ...(spine >= 0 ? { spine } : {}), remembered });
      expect(crossings(s, layoutSpine(s, { ...(spine >= 0 ? { spine } : {}), place: 'edge' }), strict)).toEqual([]);
      for (let a = spine; a >= 0; a = t.parent(a)) expect(k.x[a]).toBe(k.x[spine]);
      expect(crossings(s, k, strict)).toEqual([]);
      // So does a spine ending at a fork, with remembered runs stopping at forks too.
      const forks = Array.from({ length: t.size }, (_, i) => i).filter((i) => s.navigable(i) && !s.terminal[i]);
      if (forks.length) {
        const end = forks[Math.floor(r() * forks.length)]!;
        const stopsAt = (i: number) => (i % 2 ? forks.find((f) => f !== i && s.ordering.contains(i, f)) ?? -1 : -1);
        const e = layoutSpine(s, { spine: end, remembered: stopsAt });
        for (let a = end; a >= 0; a = t.parent(a)) expect(e.x[a]).toBe(e.x[end]);
        expect(crossings(s, e, strict)).toEqual([]);
        // A subtree view, rooted at the fork, keeps them all as well.
        const sub = simplify(ord, { ...(cfg.cut ? { prune: pruneShort(t, cfg.cut * t.maxDistance) } : {}), ...(cfg.comb ? { snap: cfg.comb * t.maxDistance } : {}), root: end });
        const tip = sub.terminals[Math.floor(r() * sub.terminals.length)]!, l = layoutSpine(sub, { spine: tip, remembered: stopsAt });
        for (let a = tip; a !== end; a = t.parent(a)) expect(l.x[a]).toBe(l.x[tip]);
        expect(l.x[end]).toBe(l.x[tip]);
        expect(l.width).toBeCloseTo(sub.terminals.length, 9);
        expect(crossings(sub, l, strict)).toEqual([]);
      }
    }
  });

  it('lays out 10k leaves quickly', () => {
    const t = generate('bd', 10_000, 1);
    const s = simplify(orderTree(t));
    const start = performance.now();
    layoutSpine(s, { spine: s.terminals[1234]! });
    expect(performance.now() - start).toBeLessThan(100);
  });
});
