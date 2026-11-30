import { describe, expect, it } from 'vitest';
import { labelSizes, tierSize } from '../../src/view/labelsize.js';

describe('labelSizes', () => {
  it('reads each number against the median, sizing by tiers of 2^1.5, within limits', () => {
    // Median 1: 2^1.5 is a tier up, 2^-1.5 a tier down, 2 rounds to a tier up (6 dB of 9), 1.2 to none.
    const s = labelSizes([1, 1, 1, Math.pow(2, 1.5), Math.pow(2, -1.5), 2, 1.2, 1000, 0.001], () => true);
    const tier = 2.5 / 10.5;
    expect([...s].map((v) => +v.toFixed(4))).toEqual([1, 1, 1, 1 + tier, 1 - tier, 1 + tier, 1, 18 / 10.5, 8 / 10.5].map((v) => +v.toFixed(4)));
  });

  it('keeps the usual size where a node has no level, and counts only the nodes asked', () => {
    // Zero (an action), negative and NaN: no level. The median of the counted alone (4), so 4 is usual.
    const s = labelSizes([0, -1, NaN, 4, 4, 1], (i) => i !== 5);
    expect([...s.slice(0, 5)]).toEqual([1, 1, 1, 1, 1]);
    expect(s[5]).toBeCloseTo(tierSize(-12));
  });

  it('takes the geometric middle of an even count', () => {
    // Median of 1 and 4 is 2, so 2 is usual and 4 a tier up (6 dB rounds to one).
    expect([...labelSizes([1, 4, 2], (i) => i < 2)].map((v) => +v.toFixed(4))).toEqual([1 - 2.5 / 10.5, 1 + 2.5 / 10.5, 1].map((v) => +v.toFixed(4)));
  });
});
