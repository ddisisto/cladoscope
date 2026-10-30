import { describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { orderTree } from '../../src/model/order.js';
import { simplify } from '../../src/model/simplify.js';
import { fitVolume, hiddenLevels, interestLevels, interestPrune } from '../../src/model/interest.js';
import { SHAPES, generate } from '../fixtures/generators.js';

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
const ord = orderTree(tree, 'insertion');

describe('interestLevels', () => {
  it('is length in dB less the falloff per fork from the path, keeping the path and the nearest siblings', () => {
    const L = interestLevels(ord, ix('a'));
    for (const k of ['r', 'a', 'b']) expect(L[ix(k)]).toBe(Infinity);
    // The focus's children are cut by level like anything else.
    expect([L[ix('a1')], L[ix('a2')]]).toEqual([0, -12]);
    // b's children are one fork away from the path.
    expect(L[ix('b1')]).toBeCloseTo(-6, 12);
    expect(L[ix('b2')]).toBeCloseTo(-12 - 6, 12);
    expect(L[ix('b2x')]).toBeCloseTo(-24 - 12, 12);
    // Below the focus, its children are kept, and theirs are one fork away.
    expect(L[ix('a1x')]).toBeCloseTo(-12 - 6, 12);
    // The path runs on to the spine's end, which is kept with its neighbours.
    const S = interestLevels(ord, ix('a'), { spine: ix('a1x') });
    for (const k of ['a1', 'a1x', 'a1y']) expect(S[ix(k)]).toBe(Infinity);
    expect(S[ix('a2')]).toBe(-12);
    expect(interestLevels(ord, ix('a'), { falloff: 3 })[ix('b1')]).toBeCloseTo(-3, 12);
  });

  it('cuts by volume, so a fork whose children are all cut folds', () => {
    const at = (focus: string, volume: number) => simplify(ord, { prune: interestPrune(ord, ix(focus), { volume }) });
    let s = at('r', -6);
    expect([s.hidden[ix('a1')], s.hidden[ix('b1')], s.hidden[ix('a2')], s.hidden[ix('a1x')]]).toEqual([0, 0, 1, 1]);
    expect(s.terminal[ix('a1')]).toBe(1);
    // At a1, its sibling a2 stays to step to; its own short children open only louder; b's are further off.
    s = at('a1', -6);
    expect([s.hidden[ix('a1x')], s.hidden[ix('a2')], s.hidden[ix('b2')]]).toEqual([1, 0, 1]);
    expect(at('a1', -12).hidden[ix('a1x')]).toBe(0);
    // Louder keeps more.
    s = at('r', -40);
    expect(s.hidden.every((h) => h === 0)).toBe(true);
  });
});

describe('zero-length branches', () => {
  it('take their fork\'s level, showing wherever it does', () => {
    // r ─┬ a:1
    //    ├ b:0.25 ─┬ x:0
    //    │         └ y:0
    //    └ c:1 ─── z:1
    const t = fromHierarchy<N>(
      { k: 'r', children: [{ k: 'a' }, { k: 'b', len: 0.25, children: [{ k: 'x', len: 0 }, { k: 'y', len: 0 }] }, { k: 'c', children: [{ k: 'z' }] }] },
      { key: (d) => d.k, length: (d) => d.len ?? 1 },
    );
    const o = orderTree(t, 'insertion'), at = (k: string) => t.indexOf(k);
    const away = interestLevels(o, at('z'), { falloff: 6 });
    expect(away[at('b')]).toBe(-12);
    expect([away[at('x')], away[at('y')]]).toEqual([-12, -12]);
    // On the path, its fork is always kept, and so are they.
    const there = interestLevels(o, at('b'), { falloff: 6 });
    expect([there[at('x')], there[at('y')]]).toEqual([Infinity, Infinity]);
  });
});

describe('hiddenLevels', () => {
  it('sums what is hidden below each node as power', () => {
    const L = interestLevels(ord, ix('r')), s = simplify(ord, { prune: interestPrune(ord, ix('r'), { volume: -6 }) });
    const H = hiddenLevels(tree, L, s.hidden);
    // a1 hides two quarter-length nodes two forks away (-24 dB each): together 3 dB louder.
    expect(H[ix('a1')]).toBeCloseTo(-12 - 12 + 10 * Math.log10(2), 9);
    expect(H[ix('b1')]).toBe(-Infinity);
    // a holds a1's and a2's hidden nodes; hidden nodes themselves report nothing.
    expect(H[ix('a')]).toBeGreaterThan(H[ix('a1')]!);
    expect(H[ix('a2')]).toBe(-Infinity);
  });
});

describe('a dense fork', () => {
  // One fork of 21 values, 0 to 20: every fourth full length, every other a quarter, the rest a sixteenth.
  const dial = fromHierarchy<N>(
    { k: 'd', children: Array.from({ length: 21 }, (_, v) => ({ k: `v${v}`, len: v % 4 === 0 ? 1 : v % 2 === 0 ? 0.25 : 0.0625 })) },
    { key: (d) => d.k, length: (d) => d.len ?? 1 },
  );
  const o = orderTree(dial, 'insertion'), shown = (focus: number, volume: number, gain?: (i: number) => number) => {
    const L = interestLevels(o, dial.indexOf(`v${focus}`), gain ? { gain } : {});
    return dial.children(dial.root).filter((c) => L[c]! >= volume).map((c) => String(dial.key(c)).slice(1)).join(' ');
  };

  it('shows the coarse steps, the focus and its nearest neighbours only', () => {
    expect(shown(9, -6)).toBe('0 4 8 9 10 12 16 20');
    expect(shown(9, -12)).toBe('0 2 4 6 8 9 10 12 14 16 18 20');
  });

  it('shows finer steps where a gain lifts them', () => {
    const near = (i: number) => (Math.abs(+String(dial.key(i)).slice(1) - 9) <= 2 ? 12 : 0);
    expect(shown(9, -12, near)).toBe('0 2 4 6 7 8 9 10 11 12 14 16 18 20');
  });
});


describe('fitting the volume', () => {
  it('finds the lowest volume whose cut leaves at most the room in terminals', () => {
    for (const shape of SHAPES) {
      const t = generate(shape, 150, 5), ord = orderTree(t, 'insertion');
      const focus = t.size >> 1, levels = interestLevels(ord, focus);
      const cut = (v: number) => simplify(ord, { prune: (i) => levels[i]! < v });
      const terminals = (v: number) => cut(v).terminals.length;
      const candidates = [...new Set(Array.from(levels).filter(Number.isFinite))].sort((a, b) => a - b);
      for (const room of [1, 5, 20, 60, 1000]) {
        for (const floor of [-Infinity, -24]) {
          const v = fitVolume(t, levels, floor, room);
          if (v === Infinity) {
            // Even the kept nodes leave more: every finite volume does too.
            expect(candidates.filter((c) => c >= floor).every((c) => terminals(c) > room)).toBe(true);
            continue;
          }
          expect(v).toBeGreaterThanOrEqual(floor);
          expect(terminals(v)).toBeLessThanOrEqual(room);
          // Nothing lower fits: the highest candidate below it, or the floor, leaves too many, or cuts the same.
          const lower = candidates.filter((c) => c < v && c >= floor).pop() ?? (v > floor ? floor : undefined);
          if (lower !== undefined && terminals(lower) <= room) expect(Array.from(cut(lower).hidden)).toEqual(Array.from(cut(v).hidden));
        }
      }
    }
  });
});
