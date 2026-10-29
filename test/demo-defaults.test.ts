import { describe, expect, it } from 'vitest';
import { optionsTree } from '../src/view/options.js';
import { DEFAULTS } from '../demo/defaults.js';

describe("the demo's defaults", () => {
  it('each choose a value of their own setting', () => {
    const trees = new Map(['main', 'panel', 'dial'].map((p) => [p, optionsTree(p)]));
    const bad = DEFAULTS.filter(([k, v]) => {
      const t = trees.get(k.split('/')[0]!);
      return !t || t.indexOf(k) < 0 || t.indexOf(v) < 0 || t.parent(t.indexOf(v)) !== t.indexOf(k);
    });
    expect(bad).toEqual([]);
  });
});
