/** Small pure helpers for the view: axis ticks and clade colouring. */

import { PiecewiseWarp, type Warp } from '../layout/warp.js';
import type { Ordering } from '../model/order.js';

/** A round step (1, 2 or 5 times a power of ten) near `x`. */
export function niceStep(x: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(x))), m = x / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

/** Step `j` of the ladder base × 1, 2, 5, 10, 20, 50... */
const rung = (base: number, j: number) => base * [1, 2, 5][j % 3]! * Math.pow(10, Math.floor(j / 3));

/** How round a multiple k is: the largest of 1, 2, 5, 10, 20... that divides it. */
function roundness(k: number): number {
  if (k === 0) return Infinity;
  let best = 1;
  for (let j = 1; j < 60; j++) {
    const m = rung(1, j);
    if (m > Math.abs(k)) break;
    if (k % m === 0) best = m;
  }
  return best;
}

/**
 * Ticks at integer multiples k of `unit` from `lo` to `hi`. Through a lens,
 * the stretch is linear between its knots, so each piece gets its own step
 * from `stepAt` (in units, given the local pixels per unit); where two pieces
 * meet, a tick closer than `minGapPx` / 2 to the last one gives way to the
 * rounder of the two. Without a lens this is one evenly spaced run.
 */
function piecewiseTicks(lo: number, hi: number, unit: number, pxPerUnit: number, stepAt: (px: number) => number, minGapPx: number, warp?: Warp): number[] {
  const cuts = [lo];
  if (warp instanceof PiecewiseWarp) for (const x of warp.xs) if (x > lo && x < hi) cuts.push(x);
  cuts.push(hi);
  const ks: number[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i]!, b = cuts[i + 1]!, m = stepAt(pxPerUnit * (warp ? warp.slope((a + b) / 2) : 1));
    // `+ 0` turns the -0 from ceil of a tiny negative into 0.
    for (let k = Math.ceil(a / unit / m - 1e-9) * m + 0; k * unit <= b + unit * 1e-9; k += m) if (ks[ks.length - 1] !== k) ks.push(k);
  }
  if (!warp) return ks;
  ks.sort((p, q) => p - q);
  const at = (k: number) => warp.map(k * unit) * pxPerUnit, out: number[] = [];
  for (const k of ks) {
    const last = out[out.length - 1];
    if (last === k) continue;
    if (last !== undefined && Math.abs(at(k) - at(last)) < minGapPx / 2) {
      if (roundness(k) > roundness(last)) out[out.length - 1] = k;
    } else out.push(k);
  }
  return out;
}

/**
 * Tick values from `lo` to `hi` spaced about `minGapPx` apart at `pxPerUnit`,
 * with the digits each label needs. Through a lens (`warp`), ticks follow
 * the local scale, so a magnified stretch gets finer ones.
 */
export function depthTicks(lo: number, hi: number, pxPerUnit: number, minGapPx = 52, warp?: Warp): { values: number[]; digits: number } {
  if (!(hi > lo) || !(pxPerUnit > 0)) return { values: [], digits: 0 };
  const finest = niceStep(minGapPx / (pxPerUnit * (warp?.maxSlope ?? 1)));
  const unit = Math.pow(10, Math.floor(Math.log10(finest) + 1e-9));
  const digits = Math.max(0, -Math.floor(Math.log10(finest) + 1e-9));
  const ks = piecewiseTicks(lo, hi, unit, pxPerUnit, (px) => Math.max(1, Math.round(niceStep(minGapPx / px) / unit)), minGapPx, warp);
  return { values: ks.map((k) => +(k * unit).toFixed(digits)), digits };
}

/**
 * Depth lines and labels for a fixed grid spacing: lines on multiples of the
 * spacing, thinned to every 2nd, 5th, 10th... line until they are at least
 * `minLineGapPx` apart, and labels on a subset of those at least
 * `minLabelGapPx` apart. Values are exact multiples of the spacing. Through
 * a lens (`warp`), both follow the local scale.
 */
export function gridTicks(lo: number, hi: number, spacing: number, pxPerUnit: number, minLineGapPx = 8, minLabelGapPx = 52, warp?: Warp): { lines: number[]; labels: number[]; format: (v: number) => string } {
  const format = (v: number) => String(+v.toFixed(Math.max(0, Math.min(6, Math.ceil(-Math.log10(spacing)) + 2))));
  if (!(hi > lo) || !(spacing > 0) || !(pxPerUnit > 0)) return { lines: [], labels: [], format };
  // Smallest of 1, 2, 5, 10, 20, 50... lines per step that is at least `gap` pixels at `px` per unit.
  const every = (gap: number, px: number, base = 1) => {
    for (let j = 0; ; j++) if (rung(base, j) * spacing * px >= gap || j > 60) return rung(base, j);
  };
  const lines = piecewiseTicks(lo, hi, spacing, pxPerUnit, (px) => every(minLineGapPx, px), minLineGapPx, warp);
  const labels = piecewiseTicks(lo, hi, spacing, pxPerUnit, (px) => every(minLabelGapPx, px, every(minLineGapPx, px)), minLabelGapPx, warp);
  // Where pieces meet a label can miss the lines; give it one.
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
