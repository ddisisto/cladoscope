/** Small pure helpers for the view: axis ticks and clade colouring. */

import type { Ordering } from '../model/order.js';

/** A round step (1, 2 or 5 times a power of ten) near `x`. */
export function niceStep(x: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(x))), m = x / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

/**
 * Tick values from `lo` to `hi` spaced about `minGapPx` apart at `pxPerUnit`,
 * with the digits each label needs.
 */
export function depthTicks(lo: number, hi: number, pxPerUnit: number, minGapPx = 52): { values: number[]; digits: number } {
  if (!(hi > lo) || !(pxPerUnit > 0)) return { values: [], digits: 0 };
  const step = niceStep(minGapPx / pxPerUnit);
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const values: number[] = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) values.push(+(k * step).toFixed(digits));
  return { values, digits };
}

/**
 * Depth lines and labels for a fixed grid spacing: lines on multiples of the
 * spacing, thinned to every 2nd, 5th, 10th... line until they are at least
 * `minLineGapPx` apart, and labels on a subset of those at least
 * `minLabelGapPx` apart. Values are exact multiples of the spacing.
 */
export function gridTicks(lo: number, hi: number, spacing: number, pxPerUnit: number, minLineGapPx = 8, minLabelGapPx = 52): { lines: number[]; labels: number[]; format: (v: number) => string } {
  const format = (v: number) => String(+v.toFixed(Math.max(0, Math.min(6, Math.ceil(-Math.log10(spacing)) + 2))));
  if (!(hi > lo) || !(spacing > 0) || !(pxPerUnit > 0)) return { lines: [], labels: [], format };
  // Smallest of 1, 2, 5, 10, 20, 50... lines per step that is at least `gap` pixels.
  const every = (gap: number, base = 1) => {
    for (let m = 1; ; m *= 10) for (const k of [1, 2, 5]) if (base * k * m * spacing * pxPerUnit >= gap || k * m > 1e9) return base * k * m;
  };
  const line = every(minLineGapPx), label = every(minLabelGapPx, line);
  const lines: number[] = [], labels: number[] = [];
  // `+ 0` turns the -0 from ceil of a tiny negative into 0.
  for (let k = Math.ceil(lo / spacing - 1e-9) + 0; k * spacing <= hi + spacing * 1e-9; k++) {
    if (k % line === 0) lines.push(k * spacing);
    if (k % label === 0) labels.push(k * spacing);
  }
  return { lines, labels, format };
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
