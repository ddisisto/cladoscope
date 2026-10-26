/** Small pure helpers for the view: axis ticks and clade colouring. */

import type { Ordering } from '../model/order.js';

/** A round step (1, 2 or 5 times a power of ten) near `x`. */
export function niceStep(x: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(x))), m = x / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

/** Step `j` of the ladder base × 1, 2, 5, 10, 20, 50... */
const rung = (base: number, j: number) => base * [1, 2, 5][j % 3]! * Math.pow(10, Math.floor(j / 3));

/**
 * Ticks at integer multiples k of `unit` from `lo` to `hi`, spaced by the
 * local scale: from each tick, the next is the first multiple of the smallest
 * ladder step (`base` × 1, 2, 5, 10...) that lands at least `gap` pixels
 * further on, measured with `at` (screen position along the axis). With a
 * linear `at` this is evenly spaced; through a lens it is finer where the
 * axis is magnified. Returns the multiples k and the smallest step used.
 */
function walkTicks(lo: number, hi: number, unit: number, base: number, at: (v: number) => number, gap: number): { ks: number[]; finest: number } {
  const ks: number[] = [], end = hi / unit + 1e-9;
  let finest = Infinity;
  // The next multiple after k with room, or null if none fits before the end.
  const next = (k: number, first: boolean) => {
    for (let j = 0; j < 60; j++) {
      const m = rung(base, j), n = first ? Math.ceil(k / m - 1e-9) * m : (Math.floor(k / m + 1e-9) + 1) * m;
      if (n > end) return null;
      // The first tick only needs room after it.
      const from = first ? n : k, to = first ? n + m : n;
      if (Math.abs(at(to * unit) - at(from * unit)) >= gap - 1e-6 || (first && to > end)) {
        finest = Math.min(finest, m);
        return n;
      }
    }
    return null;
  };
  // `+ 0` turns the -0 from rounding a tiny negative into 0.
  for (let k = next(lo / unit, true); k !== null; k = next(k, false)) ks.push(k + 0);
  return { ks, finest };
}

/**
 * Tick values from `lo` to `hi` spaced about `minGapPx` apart at `pxPerUnit`,
 * with the digits each label needs. Through a lens, pass `at` (screen
 * position along the axis) and the largest pixels per unit as `pxPerUnit`:
 * ticks then thin by the local scale.
 */
export function depthTicks(lo: number, hi: number, pxPerUnit: number, minGapPx = 52, at?: (v: number) => number): { values: number[]; digits: number } {
  if (!(hi > lo) || !(pxPerUnit > 0)) return { values: [], digits: 0 };
  const step = niceStep(minGapPx / pxPerUnit), unit = Math.pow(10, Math.floor(Math.log10(step) + 1e-9));
  // The round step can be a little under the gap; keep its spacing where the scale is largest.
  const gap = Math.min(minGapPx, step * pxPerUnit);
  const { ks, finest } = walkTicks(lo, hi, unit, Math.round(step / unit), at ?? ((v) => v * pxPerUnit), gap);
  const digits = Math.max(0, -Math.floor(Math.log10(Number.isFinite(finest) ? finest * unit : step) + 1e-9));
  return { values: ks.map((k) => +(k * unit).toFixed(digits)), digits };
}

/**
 * Depth lines and labels for a fixed grid spacing: lines on multiples of the
 * spacing, thinned to every 2nd, 5th, 10th... line until they are at least
 * `minLineGapPx` apart, and labels on a subset of those at least
 * `minLabelGapPx` apart. Values are exact multiples of the spacing. Through
 * a lens, pass `at` as for `depthTicks`.
 */
export function gridTicks(lo: number, hi: number, spacing: number, pxPerUnit: number, minLineGapPx = 8, minLabelGapPx = 52, at?: (v: number) => number): { lines: number[]; labels: number[]; format: (v: number) => string } {
  const format = (v: number) => String(+v.toFixed(Math.max(0, Math.min(6, Math.ceil(-Math.log10(spacing)) + 2))));
  if (!(hi > lo) || !(spacing > 0) || !(pxPerUnit > 0)) return { lines: [], labels: [], format };
  const pos = at ?? ((v: number) => v * pxPerUnit);
  // Labels step through multiples of the finest line step anywhere, so where the scale is even they fall on lines.
  let base = 1;
  for (let j = 0; j < 60 && rung(1, j) * spacing * pxPerUnit < minLineGapPx; j++) base = rung(1, j + 1);
  const lines = walkTicks(lo, hi, spacing, 1, pos, minLineGapPx).ks, labels = walkTicks(lo, hi, spacing, base, pos, minLabelGapPx).ks;
  // Through a lens a label can fall between lines; give it one.
  const all = new Set(lines);
  for (const k of labels) all.add(k);
  return { lines: [...all].sort((a, b) => a - b).map((k) => k * spacing), labels: labels.map((k) => k * spacing), format };
}

/**
 * Colour groups for the biggest clades: start from the root and keep
 * splitting the clade with the most leaves into its children, while that
 * gives no more than `max` groups. Returns a group index per node, -1 for
 * the backbone above the groups.
 */
export function topClades<T>(ordering: Ordering<T>, max = 8): Int16Array {
  const t = ordering.tree, out = new Int16Array(t.size).fill(-1);
  if (!t.size) return out;
  let groups = [t.root];
  for (;;) {
    let best = -1;
    for (let k = 0; k < groups.length; k++) {
      const g = groups[k]!;
      if (!t.isLeaf(g) && (best < 0 || t.leafCount(g) > t.leafCount(groups[best]!))) best = k;
    }
    if (best < 0) break;
    const kids = Array.from(ordering.children(groups[best]!));
    if (groups.length - 1 + kids.length > max) break;
    groups = [...groups.slice(0, best), ...kids, ...groups.slice(best + 1)];
  }
  if (groups.length < 2) return out;
  groups.forEach((g, k) => {
    for (let p = ordering.prePos[g]!; p < ordering.preEnd[g]!; p++) out[ordering.pre[p]!] = k;
  });
  return out;
}
