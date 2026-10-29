/**
 * Lens stretches: monotone maps of one axis onto itself that keep both ends
 * of a range fixed, so the axis keeps its total extent while some parts grow
 * and others shrink. Outside the range a stretch is the identity. A ring
 * stretch (see `ringFisheyeWarp`) may also turn the range, moving both ends
 * by the same amount; outside it, everything moves with the nearer end.
 *
 * Every stretch here is piecewise linear, which makes the inverse and the
 * local magnification (slope) exact and cheap, and lets two stretches blend
 * into a third for animation.
 */

export interface Warp {
  /** Stretched position of `v`. */
  map(v: number): number;
  /** The position that stretches to `w`: the inverse of `map`. */
  unmap(w: number): number;
  /** Local magnification at `v`: stretched length per unit length. */
  slope(v: number): number;
  /** Largest slope anywhere. */
  readonly maxSlope: number;
}

/** The stretch that changes nothing. */
export const IDENTITY: Warp = {
  map: (v) => v,
  unmap: (w) => w,
  slope: () => 1,
  maxSlope: 1,
};

/** Smallest weight of a step, relative to the largest, so every step keeps some length and `unmap` stays defined. */
const MIN_WEIGHT = 1e-12;

/** A stretch through knots (xs[i], ys[i]), both increasing, linear between them and moved with the nearer end knot outside. */
export class PiecewiseWarp implements Warp {
  readonly maxSlope: number;

  constructor(
    readonly xs: Float64Array,
    readonly ys: Float64Array,
  ) {
    const n = xs.length;
    if (n < 2 || ys.length !== n) throw new Error('A stretch needs at least two knots, with one output per input');
    let most = 1;
    for (let i = 1; i < n; i++) {
      const dx = xs[i]! - xs[i - 1]!, dy = ys[i]! - ys[i - 1]!;
      if (!(dx > 0) || !(dy >= 0)) throw new Error(`Stretch knots must increase, at knot ${i}`);
      most = Math.max(most, dy / dx);
    }
    this.maxSlope = most;
  }

  // Index of the segment holding v: the last knot at or before it, within 0..n-2.
  private static seg(a: Float64Array, v: number): number {
    let lo = 0, hi = a.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (a[mid]! <= v) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  map(v: number): number {
    const { xs, ys } = this, n = xs.length;
    if (v <= xs[0]!) return v - xs[0]! + ys[0]!;
    if (v >= xs[n - 1]!) return v - xs[n - 1]! + ys[n - 1]!;
    const i = PiecewiseWarp.seg(xs, v), x0 = xs[i]!, x1 = xs[i + 1]!;
    return ys[i]! + ((v - x0) * (ys[i + 1]! - ys[i]!)) / (x1 - x0);
  }

  unmap(w: number): number {
    const { xs, ys } = this, n = xs.length;
    if (w <= ys[0]!) return w - ys[0]! + xs[0]!;
    if (w >= ys[n - 1]!) return w - ys[n - 1]! + xs[n - 1]!;
    const i = PiecewiseWarp.seg(ys, w), y0 = ys[i]!, y1 = ys[i + 1]!;
    return y1 > y0 ? xs[i]! + ((w - y0) * (xs[i + 1]! - xs[i]!)) / (y1 - y0) : xs[i]!;
  }

  slope(v: number): number {
    const { xs, ys } = this, n = xs.length;
    if (v < xs[0]! || v > xs[n - 1]!) return 1;
    const i = PiecewiseWarp.seg(xs, v);
    return (ys[i + 1]! - ys[i]!) / (xs[i + 1]! - xs[i]!);
  }
}

/**
 * A stretch from `bounds[0]` to `bounds[n]` where each interval
 * `bounds[i]..bounds[i+1]` is magnified in proportion to `weights[i]`,
 * scaled so the whole range keeps its length.
 */
export function stepWarp(bounds: ArrayLike<number>, weights: ArrayLike<number>): Warp {
  const n = bounds.length - 1;
  if (n < 1 || weights.length !== n) throw new Error('A step stretch needs one weight per interval');
  let top = 0;
  for (let i = 0; i < n; i++) top = Math.max(top, weights[i]!);
  if (!(top > 0)) return IDENTITY;
  const w = Array.from({ length: n }, (_, i) => Math.max(weights[i]! / top, MIN_WEIGHT));
  let total = 0;
  for (let i = 0; i < n; i++) total += w[i]! * (bounds[i + 1]! - bounds[i]!);
  const lo = bounds[0]!, hi = bounds[n]!;
  if (!(hi > lo) || !(total > 0)) return IDENTITY;
  const xs = new Float64Array(n + 1), ys = new Float64Array(n + 1), k = (hi - lo) / total;
  xs[0] = ys[0] = lo;
  for (let i = 0; i < n; i++) {
    xs[i + 1] = bounds[i + 1]!;
    ys[i + 1] = ys[i]! + w[i]! * (bounds[i + 1]! - bounds[i]!) * k;
  }
  ys[n] = hi;
  return new PiecewiseWarp(xs, ys);
}

/**
 * The `clade` lens: nested spans from the innermost (the focus) outwards,
 * each a [start, end] range of the axis. A point's level is the index of the
 * innermost span holding it, or the span count if none does, and it is
 * magnified by `ratio` less per level. Steps fall only at span ends.
 * A `ratio` of 1 or less is the identity.
 */
export function cladeWarp(lo: number, hi: number, spans: ReadonlyArray<readonly [number, number]>, ratio: number): Warp {
  if (!(ratio > 1) || !(hi > lo)) return IDENTITY;
  const cuts = new Set<number>([lo, hi]);
  for (const [a, b] of spans) {
    if (a > lo && a < hi) cuts.add(a);
    if (b > lo && b < hi) cuts.add(b);
  }
  const bounds = [...cuts].sort((a, b) => a - b), weights: number[] = [];
  for (let i = 0; i + 1 < bounds.length; i++) {
    const mid = (bounds[i]! + bounds[i + 1]!) / 2;
    let level = spans.findIndex(([a, b]) => mid >= a && mid <= b);
    if (level < 0) level = spans.length;
    weights.push(Math.pow(ratio, -level));
  }
  return stepWarp(bounds, weights);
}

/**
 * The `smooth` lens: a Sarkar–Brown fisheye on `lo..hi` around `centre`,
 * magnifying `magnification` times at the centre and less and less towards
 * the ends, with no steps. The centre stays where it is. Sampled into
 * `samples` pieces each side, evenly spaced in the stretched result.
 * A magnification of 1 or less is the identity.
 */
export function fisheyeWarp(lo: number, hi: number, centre: number, magnification: number, samples = 32): Warp {
  if (!(magnification > 1) || !(hi > lo)) return IDENTITY;
  const c = Math.min(hi, Math.max(lo, centre)), d = magnification - 1;
  const xs: number[] = [], ys: number[] = [];
  // Distorted fraction g = (d+1)t / (dt+1) of each side, inverted: t = g / (d+1 − dg).
  const side = (length: number, sign: number) => {
    const out: Array<[number, number]> = [];
    for (let j = 1; j <= samples; j++) {
      const g = j / samples, t = g / (d + 1 - d * g);
      out.push([c + sign * t * length, c + sign * g * length]);
    }
    return out;
  };
  const left = c > lo ? side(c - lo, -1).reverse() : [];
  const right = hi > c ? side(hi - c, 1) : [];
  for (const [x, y] of left) xs.push(x), ys.push(y);
  xs.push(c), ys.push(c);
  for (const [x, y] of right) xs.push(x), ys.push(y);
  // Pin the ends exactly, against rounding.
  xs[0] = ys[0] = lo;
  xs[xs.length - 1] = ys[ys.length - 1] = hi;
  return new PiecewiseWarp(Float64Array.from(xs), Float64Array.from(ys));
}

/**
 * The `smooth` lens on a bent shape, where `lo..hi` is part of a ring of
 * `period` units: the fisheye measures distance from `centre` round the ring
 * either way, so it reaches across where the ends meet, turning the range
 * as needed. `round` blends from the plain fisheye at 0 to the ring's at 1
 * (normally the shape's bend); the ring's is exact over a turn either side.
 */
export function ringFisheyeWarp(lo: number, hi: number, centre: number, magnification: number, period: number, round: number, samples = 32): Warp {
  const open = fisheyeWarp(lo, hi, centre, magnification, samples);
  if (open === IDENTITY || !(round > 0) || !(period >= hi - lo)) return open;
  const c = Math.min(hi, Math.max(lo, centre)), start = c - period / 2;
  const ring = fisheyeWarp(start, start + period, c, magnification, samples) as PiecewiseWarp;
  // The ring's fisheye repeats every period, whole turns away.
  const turned = (u: number) => {
    const k = Math.floor((u - start) / period);
    return ring.map(u - k * period) + k * period;
  };
  const t = Math.min(1, round), knots = [lo, hi, ...(open as PiecewiseWarp).xs];
  for (let k = -1; k <= 1; k++) for (const x of ring.xs) knots.push(x + k * period);
  knots.sort((a, b) => a - b);
  const xs: number[] = [];
  for (const x of knots) if (!xs.length || x - xs[xs.length - 1]! > 1e-9 * (1 + Math.abs(x))) xs.push(x);
  const ys = xs.map((x) => (1 - t) * open.map(x) + t * turned(x));
  return new PiecewiseWarp(Float64Array.from(xs), Float64Array.from(ys));
}

/**
 * A logarithmic stretch of [0, hi] onto itself: lengths near 0 grow and long
 * ones shrink, so a branch `scale` long gets as much room as the doubling
 * after it. Outside the range it moves nothing, like the other stretches.
 */
export function logWarp(hi: number, scale: number): Warp {
  const k = hi / Math.log1p(hi / scale), inside = (v: number) => v >= 0 && v <= hi;
  return {
    map: (v) => (inside(v) ? k * Math.log1p(v / scale) : v),
    unmap: (w) => (inside(w) ? scale * Math.expm1(w / k) : w),
    slope: (v) => (inside(v) ? k / (scale + v) : 1),
    maxSlope: Math.max(k / scale, 1),
  };
}

/** `outer` applied after `inner`. */
export function composeWarps(outer: Warp, inner: Warp): Warp {
  if (outer === IDENTITY) return inner;
  if (inner === IDENTITY) return outer;
  return {
    map: (v) => outer.map(inner.map(v)),
    unmap: (w) => inner.unmap(outer.unmap(w)),
    slope: (v) => outer.slope(inner.map(v)) * inner.slope(v),
    maxSlope: outer.maxSlope * inner.maxSlope,
  };
}

/** The stretch partway (`t` from 0 to 1) from `a` to `b`: each point moves straight from where `a` puts it to where `b` does. */
export function blendWarps(a: Warp, b: Warp, t: number): Warp {
  if (t <= 0 || a === b) return a;
  if (t >= 1) return b;
  const knots = new Set<number>();
  for (const w of [a, b]) if (w instanceof PiecewiseWarp) for (const x of w.xs) knots.add(x);
  if (!knots.size) return IDENTITY;
  const xs = Float64Array.from([...knots].sort((p, q) => p - q));
  const ys = xs.map((x) => (1 - t) * a.map(x) + t * b.map(x));
  return new PiecewiseWarp(xs, ys);
}
