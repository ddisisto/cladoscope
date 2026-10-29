import { describe, expect, it } from 'vitest';
import { blendWarps, cladeWarp, composeWarps, fisheyeWarp, IDENTITY, logWarp, PiecewiseWarp, ringFisheyeWarp, stepWarp, type Warp } from '../../src/layout/warp.js';

// Check a stretch over lo..hi: ends fixed, increasing, inverse exact, slope matching differences.
function checkWarp(w: Warp, lo: number, hi: number) {
  expect(w.map(lo)).toBeCloseTo(lo, 9);
  expect(w.map(hi)).toBeCloseTo(hi, 9);
  let prev = -Infinity, most = 0;
  for (let k = 0; k <= 400; k++) {
    const v = lo + ((hi - lo) * k) / 400, m = w.map(v);
    expect(m).toBeGreaterThanOrEqual(prev - 1e-12);
    // Exact where the slope is reasonable; in a squeezed sliver, exact once stretched again.
    if (w.slope(v) > 1e-3) expect(w.unmap(m)).toBeCloseTo(v, 6);
    expect(w.map(w.unmap(m))).toBeCloseTo(m, 9);
    prev = m;
    most = Math.max(most, w.slope(v));
  }
  expect(most).toBeLessThanOrEqual(w.maxSlope + 1e-9);
  // Identity outside the range.
  expect(w.map(lo - 3)).toBeCloseTo(lo - 3, 9);
  expect(w.map(hi + 3)).toBeCloseTo(hi + 3, 9);
  expect(w.slope(hi + 3)).toBe(1);
}

describe('PiecewiseWarp', () => {
  it('maps, inverts and measures slope', () => {
    const w = new PiecewiseWarp(Float64Array.from([0, 1, 4]), Float64Array.from([0, 3, 4]));
    expect(w.map(0.5)).toBe(1.5);
    expect(w.map(2.5)).toBe(3.5);
    expect(w.unmap(3.5)).toBe(2.5);
    expect(w.slope(0.5)).toBe(3);
    expect(w.slope(2)).toBeCloseTo(1 / 3);
    expect(w.maxSlope).toBe(3);
    checkWarp(w, 0, 4);
  });

  it('rejects knots that go backwards, and moves with its ends outside them', () => {
    const shifted = new PiecewiseWarp(Float64Array.from([0, 4]), Float64Array.from([1, 5]));
    expect([shifted.map(-1), shifted.map(6), shifted.unmap(7)]).toEqual([0, 7, 6]);
    expect(() => new PiecewiseWarp(Float64Array.from([0, 2, 1, 4]), Float64Array.from([0, 1, 2, 4]))).toThrow(/increase/);
  });
});

describe('stepWarp', () => {
  it('magnifies each interval by its weight, keeping the total length', () => {
    const w = stepWarp([0, 2, 3, 10], [1, 4, 1]);
    // Weighted length 2 + 4 + 7 = 13 over 10 units, so slopes are 10/13 and 40/13.
    expect(w.slope(1)).toBeCloseTo(10 / 13);
    expect(w.slope(2.5)).toBeCloseTo(40 / 13);
    expect(w.map(2)).toBeCloseTo(20 / 13);
    expect(w.map(3)).toBeCloseTo(60 / 13);
    checkWarp(w, 0, 10);
  });

  it('keeps a sliver of every interval, even at weight 0', () => {
    const w = stepWarp([0, 1, 2], [0, 1]);
    expect(w.map(1)).toBeGreaterThan(0);
    expect(w.map(1)).toBeLessThan(1e-9);
    expect(w.unmap(w.map(0.5))).toBeCloseTo(0.5, 6);
  });
});

describe('cladeWarp', () => {
  it('steps down by the ratio at each span end', () => {
    // Focus span 4..5 inside 2..8 inside the whole 0..10.
    const w = cladeWarp(0, 10, [[4, 5], [2, 8]], 2);
    expect(w.slope(4.5) / w.slope(3)).toBeCloseTo(2);
    expect(w.slope(3) / w.slope(1)).toBeCloseTo(2);
    expect(w.slope(6) / w.slope(9)).toBeCloseTo(2);
    checkWarp(w, 0, 10);
  });

  it('is the identity at ratio 1', () => {
    expect(cladeWarp(0, 10, [[4, 5]], 1)).toBe(IDENTITY);
  });

  it('gives the focus nearly everything at a huge ratio', () => {
    const w = cladeWarp(0, 10, [[4, 5], [2, 8]], 1e9);
    expect(w.map(5) - w.map(4)).toBeGreaterThan(9.99);
    checkWarp(w, 0, 10);
  });
});

describe('fisheyeWarp', () => {
  it('magnifies most at the centre and keeps the centre still', () => {
    const w = fisheyeWarp(0, 10, 3, 4);
    expect(w.map(3)).toBeCloseTo(3, 12);
    expect(w.slope(3.01)).toBeGreaterThan(3.5);
    expect(w.slope(9.9)).toBeLessThan(0.5);
    expect(w.maxSlope).toBeLessThanOrEqual(4);
    checkWarp(w, 0, 10);
  });

  it('works with the centre at an end, and is the identity at magnification 1', () => {
    checkWarp(fisheyeWarp(0, 10, 0, 3), 0, 10);
    checkWarp(fisheyeWarp(0, 10, 10, 3), 0, 10);
    expect(fisheyeWarp(0, 10, 4, 1)).toBe(IDENTITY);
  });
});

describe('ringFisheyeWarp', () => {
  // A range of 10 on a ring of 11: one empty unit where the ends meet.
  const L = 11;

  it('is the plain fisheye unbent', () => {
    expect(ringFisheyeWarp(0, 10, 3, 4, L, 0)).toEqual(fisheyeWarp(0, 10, 3, 4));
    expect(ringFisheyeWarp(0, 10, 3, 1, L, 1)).toBe(IDENTITY);
  });

  it('measures round the ring when closed, either way from the centre', () => {
    for (const c of [0.5, 5, 9.7]) {
      const w = ringFisheyeWarp(0, 10, c, 4, L, 1);
      expect(w.map(c)).toBeCloseTo(c, 9);
      // Whole turns apart stay whole turns apart, and both sides of the centre match, across the seam too.
      for (const d of [0.3, 1, 2.5, 5]) {
        expect(w.map(c + d) - c).toBeCloseTo(c - w.map(c - d), 9);
        expect(w.map(c + d + L) - w.map(c + d)).toBeCloseTo(L, 9);
        expect(w.map(c - d - L)).toBeCloseTo(w.map(c - d) - L, 9);
      }
      expect(w.slope(c + 0.01)).toBeGreaterThan(3.5);
      expect(w.slope(c - 0.01)).toBeGreaterThan(3.5);
      expect(w.map(c + L / 2) - w.map(c - L / 2)).toBeCloseTo(L, 9);
    }
  });

  it('blends between the two, increasing and invertible', () => {
    for (const round of [0.3, 0.7, 1]) {
      const w = ringFisheyeWarp(0, 10, 0.5, 6, L, round);
      let prev = -Infinity;
      for (let k = 0; k <= 400; k++) {
        const v = -L + (3 * L * k) / 400, m = w.map(v);
        expect(m).toBeGreaterThan(prev);
        expect(w.unmap(m)).toBeCloseTo(v, 6);
        prev = m;
      }
    }
    const a = fisheyeWarp(0, 10, 0.5, 6), b = ringFisheyeWarp(0, 10, 0.5, 6, L, 1), h = ringFisheyeWarp(0, 10, 0.5, 6, L, 0.25);
    for (const v of [0.2, 3, 9.5]) expect(h.map(v)).toBeCloseTo(0.75 * a.map(v) + 0.25 * b.map(v), 9);
  });
});

describe('blendWarps', () => {
  it('moves each point straight between the two stretches', () => {
    const a = fisheyeWarp(0, 10, 2, 3), b = cladeWarp(0, 10, [[6, 7]], 3);
    const h = blendWarps(a, b, 0.25);
    for (const v of [0.5, 2, 6.5, 9]) expect(h.map(v)).toBeCloseTo(0.75 * a.map(v) + 0.25 * b.map(v), 9);
    checkWarp(h, 0, 10);
    expect(blendWarps(a, b, 0)).toBe(a);
    expect(blendWarps(a, b, 1)).toBe(b);
  });

  it('blends with the identity, and across different ranges', () => {
    const b = fisheyeWarp(0, 10, 5, 3), h = blendWarps(IDENTITY, b, 0.5);
    expect(h.map(4)).toBeCloseTo((4 + b.map(4)) / 2, 9);
    checkWarp(blendWarps(fisheyeWarp(0, 8, 2, 3), b, 0.5), 0, 10);
  });
});

describe('logWarp', () => {
  it('gives the shortest branch as much room as each doubling after it', () => {
    const w = logWarp(1, 1 / 32);
    checkWarp(w, 0, 1);
    // 0 → s, s → 3s, 3s → 7s: equal room.
    const s = 1 / 32, a = w.map(s), b = w.map(3 * s) - a, c = w.map(7 * s) - w.map(3 * s);
    expect(b).toBeCloseTo(a, 9);
    expect(c).toBeCloseTo(a, 9);
  });

  it('composes over a lens', () => {
    const lens = fisheyeWarp(0, 1, 0.5, 3), w = composeWarps(logWarp(1, 0.05), lens);
    checkWarp(w, 0, 1);
    expect(composeWarps(IDENTITY, lens)).toBe(lens);
  });
});
