/**
 * Label sizes from a level per node (see labels.md, Per-node style): each node's number read in
 * dB against the median of the labelled nodes' (6 dB per halving, as the interest cut's levels
 * are), then sized in tiers 9 dB (2^1.5) apart, as a title's size follows its element's length.
 * A few distinct sizes read as hierarchy where continuous ones read as noise.
 */

/** dB per tier: a factor of 2^1.5, as the options tree's dense values and titles step. */
const TIER_DB = 9;
/** Size gained or lost a tier, as a multiple of the usual: a title's 2.5 px on 10.5. */
const TIER_SIZE = 2.5 / 10.5;
/** The smallest and largest sizes, as multiples: a title's 8 and 18 px on 10.5. */
const MIN_SIZE = 8 / 10.5;
const MAX_SIZE = 18 / 10.5;

/** A number's level in dB against a reference: 6 dB per halving. */
export const levelDb = (value: number, reference: number) => 20 * Math.log10(value / reference);

/** The size, as a multiple of the usual, for a level in dB. */
export function tierSize(db: number): number {
  return Math.max(MIN_SIZE, Math.min(MAX_SIZE, 1 + TIER_SIZE * Math.round(db / TIER_DB)));
}

/**
 * Each node's label size from its number in `values`, against the median of those of the nodes
 * `counted` takes. A number of zero or less, or not finite, has no level: the usual size (an
 * action's zero length, a node the source says nothing about).
 */
export function labelSizes(values: ArrayLike<number>, counted: (i: number) => boolean): Float64Array {
  const n = values.length, out = new Float64Array(n).fill(1), seen: number[] = [];
  for (let i = 0; i < n; i++) if (counted(i) && values[i]! > 0 && Number.isFinite(values[i]!)) seen.push(values[i]!);
  if (!seen.length) return out;
  seen.sort((a, b) => a - b);
  const m = seen.length >> 1, median = seen.length % 2 ? seen[m]! : Math.sqrt(seen[m - 1]! * seen[m]!);
  for (let i = 0; i < n; i++) {
    const v = values[i]!;
    if (v > 0 && Number.isFinite(v)) out[i] = tierSize(levelDb(v, median));
  }
  return out;
}
