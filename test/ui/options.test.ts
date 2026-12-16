import { describe, expect, it } from 'vitest';
import { Memory } from '../../src/nav/memory.js';
import { bindOptions, optionDefaults, optionEntries, optionsHierarchy, optionsTree, pruneSettings, readOptions } from '../../src/ui/options.js';
import type { CladoscopeOptions } from '../../src/view/cladoscope.js';
import { Tree } from '../../src/model/tree.js';

describe('options tree', () => {
  it('groups settings of value leaves under path keys', () => {
    const t = optionsTree('main');
    const root = optionsHierarchy('main');
    expect(root.children!.map((g) => g.key)).toEqual(['main/layout', 'main/camera', 'main/navigation', 'main/input', 'main/lens', 'main/interest', 'main/draw', 'main/grid', 'main/appearance']);
    const lines = t.datum(t.indexOf('main/draw/lines'))!;
    expect([lines.option, lines.control, lines.children!.map((c) => c.key)]).toEqual(['draw.lines', 'radio', ['main/draw/lines/branches', 'main/draw/lines/gutter', 'main/draw/lines/none']]);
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

  it('sets dense values apart by length: coarse steps long, finer ones shorter', () => {
    const t = optionsTree('main'), bend = t.indexOf('main/layout/bend'), kids = t.children(bend);
    expect(kids.length).toBe(101);
    const len = (v: string) => t.length(t.indexOf(`main/layout/bend/${v}`));
    expect([len('0'), len('1'), len('0.25'), len('0.5'), len('0.05'), len('0.35'), len('0.01'), len('0.37')]).toEqual([1, 1, 2 ** -1.5, 2 ** -1.5, 2 ** -3, 2 ** -3, 2 ** -4.5, 2 ** -4.5].map((l) => expect.closeTo(l, 12)));
    expect([t.datum(kids[0]!)!.label, t.datum(kids[100]!)!.label, t.datum(kids[35]!)!.label]).toEqual(['flat', 'circle', '0.35']);
    const lengths = (setting: string) => t.children(t.indexOf(setting)).map((c) => [t.datum(c)!.value, t.length(c)]);
    expect(lengths('main/layout/spineWidth').filter(([, l]) => l === 1).map(([v]) => v)).toEqual([0, 80, 160, 240, 320]);
    const L = 2 ** -1.5;
    expect(lengths('main/lens/leaf').map(([, l]) => l)).toEqual([1, L * L, L, 1, L * L, L, 1, L * L, L, 1, L, 1].map((l) => expect.closeTo(l, 12)));
    expect(lengths('main/grid/grid').filter(([, l]) => (l as number) < L * L - 1e-9).map(([v]) => v)).toEqual([0.01]);
    // Volume: whole 12 dB steps longest, then 6, then 3.
    expect(lengths('main/interest/volume').filter(([, l]) => l === 1).map(([v]) => v)).toEqual([-Infinity, -96, -84, -72, -60, -48, -36, -24, -12, 0]);
    // Orientation in the order the values point, the rarely wanted left and up of no length.
    expect(lengths('main/layout/orientation')).toEqual([['left', 0], ['right', 1], ['up', 0], ['down', 1]].map(([v, l]) => [v, expect.closeTo(l as number, 12)]));
    // Settings without steps keep unit lengths.
    expect(t.children(t.indexOf('main/draw/lines')).map((c) => t.length(c))).toEqual([1, 1, 1]);
  });

  it('reads the defaults back as the documented options', () => {
    const t = optionsTree(), m = new Memory(optionDefaults(t));
    expect(readOptions(t, m)).toEqual({
      orientation: 'down', depthAxis: 'linear', size: 'container', slot: 20, straight: true, bend: 0, spineWidth: 0, order: 'deepest-first',
      anchor: 'spine', follow: true, pan: true, panAcross: false,
      midBranch: false, nearest: false, wrap: false, sideways: 'cut', trace: true, ghost: false, activate: false, wheel: 'scroll',
      lens: { depth: 1, leaf: 1, shape: 'clade', centre: 'focus' },
      interest: { volume: -Infinity, fit: false, leaves: Infinity },
      draw: { lines: 'branches', lanes: 'none', reach: 'full', axis: true, cut: true, markers: true, labels: 'both', turn: { tips: 'along', branches: 'along' }, rollUp: true, fit: 'auto', labelSize: 'off', weight: 1 },
      grid: 0, snap: false, scheme: 'auto', colourClades: true, trails: 0, keyboard: true, keys: 'arrows', pointer: true,
    });
    // An empty memory reads the same.
    expect(readOptions(t, new Memory())).toEqual(readOptions(t, m));
  });

  it('reads chosen leaves, scales distances, and ignores entries that lead nowhere', () => {
    const t = optionsTree('v'), m = new Memory(optionDefaults(t));
    m.restore([['v/layout/bend', 'v/layout/bend/0.35'], ['v/draw/lines', 'v/draw/lines/gutter'], ['v/grid/grid', 'v/grid/grid/0.1'], ['v/navigation/wrap', 'v/navigation/wrap/true'], ['v/draw/labels/fit', 'v/draw/labels/fit/compact'], ['v/draw/margins', 'v/draw/margins/squash']]);
    const o = readOptions(t, m, { depth: 20 });
    expect([o.bend, o.draw?.lines, o.grid, o.wrap, o.draw?.fit]).toEqual([0.35, 'gutter', 2, true, 'compact']);
    m.restore([['v/layout/orientation', 'v/draw/lines/none'], ['v/layout/anchor', 'nowhere']]);
    expect([readOptions(t, m).orientation, readOptions(t, m).anchor]).toEqual(['down', 'spine']);
  });

  it('turns options back into the entries that choose them, as readOptions reads them', () => {
    const t = optionsTree('v');
    const look = { bend: 0.35, grid: 2, wrap: true, interest: { volume: -Infinity }, draw: { lines: 'gutter', fit: 'compact' }, lens: { depth: 1.5 } } as const;
    const m = new Memory(optionDefaults(t));
    m.restore(optionEntries(t, look, { depth: 20 }));
    expect(readOptions(t, m, { depth: 20 })).toMatchObject(look);
    // Only what's given; a slider between steps takes the nearest; what no setting offers, nothing.
    expect(optionEntries(t, { trails: 130, orientation: 'sideways' as never, title: 'x', interest: { volume: -7.4 } })).toEqual([['v/interest/volume', 'v/interest/volume/-6'], ['v/appearance/trails', 'v/appearance/trails/125']]);
  });

  it('prunes an options tree to the settings given, their values and the groups leading to them', () => {
    const t = optionsTree('v'), cut = pruneSettings(t, ['v/layout/bend', 'v/draw/lines', 'v/nowhere', 'v/layout']);
    const shown = (k: string) => !cut(t.indexOf(k));
    expect(['v/layout', 'v/layout/bend', 'v/layout/bend/0.35', 'v/draw', 'v/draw/lines/gutter'].every(shown)).toBe(true);
    expect(['v/layout/orientation', 'v/layout/orientation/up', 'v/draw/axis', 'v/camera'].some(shown)).toBe(false);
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
    m.set('v/layout/bend', 'v/layout/bend/0.5');
    expect(calls[1]).toEqual({ bend: 0.5 });
    // Choices that change nothing, and navigation memory, apply nothing.
    m.set('v/layout', 'v/layout/bend/0.5');
    expect(calls.length).toBe(2);
    m.set('v/grid/grid', 'v/grid/grid/0.1');
    expect(calls[2]).toEqual({ grid: 1 });
    b.stop();
    m.set('v/layout/bend', 'v/layout/bend/1');
    expect(calls.length).toBe(3);
  });
});
