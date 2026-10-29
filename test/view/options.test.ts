import { describe, expect, it } from 'vitest';
import { Memory } from '../../src/nav/memory.js';
import { bindOptions, optionDefaults, optionsHierarchy, optionsTree, readOptions } from '../../src/view/options.js';
import type { CladoscopeOptions } from '../../src/view/cladoscope.js';
import { Tree } from '../../src/model/tree.js';

describe('options tree', () => {
  it('groups settings of value leaves under path keys', () => {
    const t = optionsTree('main');
    const root = optionsHierarchy('main');
    expect(root.children!.map((g) => g.key)).toEqual(['main/layout', 'main/camera', 'main/navigation', 'main/lens', 'main/interest', 'main/draw', 'main/grid', 'main/appearance', 'main/input']);
    const lines = t.datum(t.indexOf('main/draw/lines'))!;
    expect([lines.option, lines.control, lines.children!.map((c) => c.key)]).toEqual(['draw.lines', 'radio', ['main/draw/lines/branches', 'main/draw/lines/gutter', 'main/draw/lines/none']]);
    expect(t.datum(t.indexOf('main/layout/spineWidth/0'))!.label).toBe('line');
    // Every setting is a fork of values with exactly one default below it; everything above is a group.
    const below = (i: number): number[] => t.children(i).flatMap((c) => [c, ...below(c)]);
    for (let i = 0; i < t.size; i++) {
      const d = t.datum(i)!;
      if (d.option) {
        expect(below(i).every((c) => t.datum(c)!.value !== undefined && !t.datum(c)!.option)).toBe(true);
        expect(below(i).filter((c) => t.datum(c)!.default).length).toBe(1);
      } else if (d.value === undefined && !t.isLeaf(i)) expect(t.children(i).every((c) => !t.isLeaf(c))).toBe(true);
    }
  });

  it('nests dense settings into levels of shorter branches, each value repeating among its children', () => {
    const t = optionsTree('main'), bend = t.indexOf('main/layout/bend');
    const labels = (i: number) => t.children(i).map((c) => t.datum(c)!.label);
    expect(labels(bend)).toEqual(['flat', 'circle']);
    const flat = t.children(bend)[0]!;
    expect(t.children(flat).map((c) => t.datum(c)!.value)).toEqual([0, 0.25, 0.5]);
    const quarter = t.indexOf('main/layout/bend/0/0.25');
    expect(t.children(quarter).map((c) => t.datum(c)!.value)).toEqual([0.15, 0.2, 0.25, 0.3, 0.35]);
    expect(t.children(t.indexOf('main/layout/bend/0/0.25/0.35')).map((c) => t.datum(c)!.value)).toEqual([0.33, 0.34, 0.35, 0.36, 0.37]);
    expect([t.length(flat), t.length(quarter), t.length(t.indexOf('main/layout/bend/0/0.25/0.35/0.36'))]).toEqual([1, 0.25, 0.0625 * 0.25]);
    // Every value from 0 to 1 in hundredths, once each at the finest level.
    const finest: number[] = [];
    for (let i = 0; i < t.size; i++) if (t.isLeaf(i) && t.key(i).toString().startsWith('main/layout/bend/')) finest.push(t.datum(i)!.value as number);
    expect(finest.length).toBe(101);
    expect(new Set(finest.map((v) => Math.round(v * 100))).size).toBe(101);
  });

  it('reads the defaults back as the documented options', () => {
    const t = optionsTree(), m = new Memory(optionDefaults(t));
    expect(readOptions(t, m)).toEqual({
      orientation: 'down', bend: 0, spineWidth: 0, order: 'deepest-first',
      anchor: 'spine', follow: true, pan: true, panAcross: false,
      midBranch: false, wrap: false, sideways: 'cut', trace: true, ghost: false, wheel: 'scroll',
      lens: { depth: 1, leaf: 1, shape: 'clade', centre: 'focus' },
      interest: { volume: -Infinity },
      draw: { lines: 'branches', lanes: 'none', reach: 'full', axis: true, cut: true, markers: true, tipLabels: true, margins: true },
      grid: 0, snap: false, scheme: 'auto', colourClades: true, keyboard: true, pointer: true,
    });
    // An empty memory reads the same.
    expect(readOptions(t, new Memory())).toEqual(readOptions(t, m));
  });

  it('reads chosen leaves, scales distances, and ignores entries that lead nowhere', () => {
    const t = optionsTree('v'), m = new Memory(optionDefaults(t));
    m.restore([['v/layout/bend', 'v/layout/bend/0/0.25/0.35/0.35'], ['v/draw/lines', 'v/draw/lines/gutter'], ['v/grid/grid', 'v/grid/grid/0.1'], ['v/navigation/wrap', 'v/navigation/wrap/true']]);
    const o = readOptions(t, m, { depth: 20 });
    expect([o.bend, o.draw?.lines, o.grid, o.wrap]).toEqual([0.35, 'gutter', 2, true]);
    m.restore([['v/layout/orientation', 'v/draw/lines/none'], ['v/layout/anchor', 'nowhere']]);
    expect([readOptions(t, m).orientation, readOptions(t, m).anchor]).toEqual(['down', 'spine']);
    // A coarser value, as when the finer ones were folded away when chosen.
    m.set('v/layout/bend', 'v/layout/bend/1');
    expect(readOptions(t, m).bend).toBe(1);
    m.set('v/layout/bend', 'v/layout/bend/0/0.5');
    expect(readOptions(t, m).bend).toBe(0.5);
  });

  it('binds a view to the memory, passing only what changed', () => {
    const t = optionsTree('v'), m = new Memory(optionDefaults(t)), calls: Partial<CladoscopeOptions<unknown>>[] = [];
    const data = new Tree();
    data.add('r', null);
    data.add('x', 'r', { length: 10 });
    const view = {
      options: { orientation: 'down', bend: 0 } as CladoscopeOptions<unknown>,
      tree: data,
      setOptions(o: Partial<CladoscopeOptions<unknown>>) {
        calls.push(o);
        this.options = { ...this.options, ...o };
      },
    };
    const b = bindOptions(view, t, m);
    // The first call sets everything the view doesn't have yet, but not what it already has.
    expect(calls.length).toBe(1);
    expect('orientation' in calls[0]! || 'bend' in calls[0]!).toBe(false);
    expect(calls[0]!.order).toBe('deepest-first');
    m.set('v/layout/bend', 'v/layout/bend/0/0.5');
    expect(calls[1]).toEqual({ bend: 0.5 });
    // Choices that change nothing, and navigation memory, apply nothing.
    m.set('v/layout', 'v/layout/bend/0/0.5');
    expect(calls.length).toBe(2);
    m.set('v/grid/grid', 'v/grid/grid/0.1');
    expect(calls[2]).toEqual({ grid: 1 });
    b.stop();
    m.set('v/layout/bend', 'v/layout/bend/1/1');
    expect(calls.length).toBe(3);
  });
});
