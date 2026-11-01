import { describe, expect, it } from 'vitest';
import { optionsTree } from '../src/ui/options.js';
import { DEFAULTS } from '../demo/defaults.js';

describe("the demo's defaults", () => {
  it('each choose a value of their own setting', () => {
    const trees = new Map(['main', 'panel', 'dial'].map((p) => [p, optionsTree(p)]));
    const bad = DEFAULTS.filter(([k, v]) => {
      // The dataset's recipe is built in the demo itself: its values are children of their setting by key.
      if (k.startsWith('dataset/')) return !(v.startsWith(k + '/') && !v.slice(k.length + 1).includes('/'));
      const t = trees.get(k.split('/')[0]!);
      return !t || t.indexOf(k) < 0 || t.indexOf(v) < 0 || t.parent(t.indexOf(v)) !== t.indexOf(k);
    });
    expect(bad).toEqual([]);
  });
});
