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
