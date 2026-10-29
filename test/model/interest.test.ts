import { describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { orderTree } from '../../src/model/order.js';
import { simplify } from '../../src/model/simplify.js';
import { hiddenLevels, interestLevels, interestPrune } from '../../src/model/interest.js';

interface N {
  k: string;
  len?: number;
  children?: N[];
}
// r ─┬ a:1 ─┬ a1:1 ─┬ a1x:0.25
//    │      │       └ a1y:0.25
//    │      └ a2:0.25
//    └ b:1 ─┬ b1:1
//           └ b2:0.25 ── b2x:0.0625
const tree = fromHierarchy<N>(
  {
    k: 'r',
    children: [
      { k: 'a', children: [{ k: 'a1', children: [{ k: 'a1x', len: 0.25 }, { k: 'a1y', len: 0.25 }] }, { k: 'a2', len: 0.25 }] },
      { k: 'b', children: [{ k: 'b1' }, { k: 'b2', len: 0.25, children: [{ k: 'b2x', len: 0.0625 }] }] },
    ],
  },
  { key: (d) => d.k, length: (d) => d.len ?? 1 },
);
const ix = (k: string) => tree.indexOf(k);

describe('interestLevels', () => {
  it('is length in dB less the falloff per fork from the path, keeping the path and the focus children', () => {
    const L = interestLevels(tree, ix('a'));
    for (const k of ['r', 'a', 'a1', 'a2']) expect(L[ix(k)]).toBe(Infinity);
    // b hangs off the path: no falloff. Its children are one fork away.
    expect(L[ix('b')]).toBeCloseTo(0, 12);
    expect(L[ix('b1')]).toBeCloseTo(-6, 12);
    expect(L[ix('b2')]).toBeCloseTo(20 * Math.log10(0.25) - 6, 12);
    expect(L[ix('b2x')]).toBeCloseTo(20 * Math.log10(0.0625) - 12, 12);
    // Below the focus, its children are kept, and theirs are one fork away.
    expect(L[ix('a1x')]).toBeCloseTo(20 * Math.log10(0.25) - 6, 12);
    expect(interestLevels(tree, ix('a'), { falloff: 3 })[ix('b1')]).toBeCloseTo(-3, 12);
  });

  it('cuts by volume, so a fork whose children are all cut folds', () => {
    const at = (focus: string, volume: number) => simplify(orderTree(tree), { prune: interestPrune(tree, ix(focus), { volume }) });
    let s = at('r', -6);
    expect([s.hidden[ix('a1')], s.hidden[ix('b1')], s.hidden[ix('a2')], s.hidden[ix('a1x')]]).toEqual([0, 0, 1, 1]);
    expect(s.terminal[ix('a1')]).toBe(1);
    // Entering a1 opens it.
    s = at('a1', -6);
    expect([s.hidden[ix('a1x')], s.hidden[ix('a2')]]).toEqual([0, 1]);
    // Louder keeps more.
    s = at('r', -40);
    expect(s.hidden.every((h) => h === 0)).toBe(true);
  });
});

describe('hiddenLevels', () => {
  it('sums what is hidden below each node as power', () => {
    const L = interestLevels(tree, ix('r')), s = simplify(orderTree(tree), { prune: interestPrune(tree, ix('r'), { volume: -6 }) });
    const H = hiddenLevels(tree, L, s.hidden);
    // a1 hides two quarter-length nodes two forks away (-24 dB each): together 3 dB louder.
    expect(H[ix('a1')]).toBeCloseTo(20 * Math.log10(0.25) - 12 + 10 * Math.log10(2), 9);
    expect(H[ix('b1')]).toBe(-Infinity);
    // a holds a1's and a2's hidden nodes; hidden nodes themselves report nothing.
    expect(H[ix('a')]).toBeGreaterThan(H[ix('a1')]!);
    expect(H[ix('a2')]).toBe(-Infinity);
  });
});
