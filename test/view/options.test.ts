import { describe, expect, it } from 'vitest';
import { Memory } from '../../src/nav/memory.js';
import { optionDefaults, optionsHierarchy, optionsTree, readOptions } from '../../src/view/options.js';

describe('options tree', () => {
  it('groups settings of value leaves under path keys', () => {
    const t = optionsTree('main');
    const root = optionsHierarchy('main');
    expect(root.children!.map((g) => g.key)).toEqual(['main/layout', 'main/navigation', 'main/lens', 'main/draw', 'main/grid', 'main/appearance', 'main/input']);
    const lines = t.datum(t.indexOf('main/draw/lines'))!;
    expect([lines.option, lines.control, lines.children!.map((c) => c.key)]).toEqual(['draw.lines', 'radio', ['main/draw/lines/branches', 'main/draw/lines/gutter', 'main/draw/lines/none']]);
    expect(t.datum(t.indexOf('main/layout/bend'))!.children!.length).toBe(21);
    expect(t.datum(t.indexOf('main/layout/spineWidth/0'))!.label).toBe('line');
    // Every setting is a fork of leaves with exactly one default; everything above is a group.
    for (let i = 0; i < t.size; i++) {
      const d = t.datum(i)!;
      if (d.option) {
        expect(t.children(i).every((c) => t.isLeaf(c) && t.datum(c)!.value !== undefined)).toBe(true);
        expect(t.children(i).filter((c) => t.datum(c)!.default).length).toBe(1);
      } else if (!t.isLeaf(i)) expect(t.children(i).every((c) => !t.isLeaf(c))).toBe(true);
    }
  });

  it('reads the defaults back as the documented options', () => {
    const t = optionsTree(), m = new Memory(optionDefaults(t));
    expect(readOptions(t, m)).toEqual({
      orientation: 'down', bend: 0, anchor: 'spine', spineAt: 0.5, spineWidth: 0, order: 'deepest-first',
      midBranch: false, wrap: false, sideways: 'cut', trace: true, wheel: 'scroll', panAcross: false,
      lens: { depth: 1, leaf: 1, shape: 'clade', centre: 'focus' },
      draw: { lines: 'branches', lanes: 'none', reach: 'full', axis: true, cut: true, markers: true, tipLabels: true, margins: true },
      grid: 0, snap: false, scheme: 'auto', colourClades: true, keyboard: true, pointer: true,
    });
    // An empty memory reads the same.
    expect(readOptions(t, new Memory())).toEqual(readOptions(t, m));
  });

  it('reads chosen leaves, scales distances, and ignores entries that lead nowhere', () => {
    const t = optionsTree('v'), m = new Memory(optionDefaults(t));
    m.restore([['v/layout/bend', 'v/layout/bend/0.35'], ['v/draw/lines', 'v/draw/lines/gutter'], ['v/grid/grid', 'v/grid/grid/0.1'], ['v/navigation/wrap', 'v/navigation/wrap/true']]);
    const o = readOptions(t, m, { depth: 20 });
    expect([o.bend, o.draw?.lines, o.grid, o.wrap]).toEqual([0.35, 'gutter', 2, true]);
    m.restore([['v/layout/orientation', 'v/draw/lines/none'], ['v/layout/anchor', 'nowhere']]);
    expect([readOptions(t, m).orientation, readOptions(t, m).anchor]).toEqual(['down', 'spine']);
  });
});
