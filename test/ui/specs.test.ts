import { describe, expect, it } from 'vitest';
import { Memory } from '../../src/nav/memory.js';
import { optionsTree, readOptions } from '../../src/ui/options.js';
import { Specs, bindSpec, type Spec } from '../../src/ui/specs.js';

const SPECS: Spec[] = [
  { key: 'quiet', label: 'Quiet', settings: [['draw/axis', 'false'], ['draw/weight', '2']] },
  { key: 'lensy', label: 'Lensy', base: 'quiet', settings: [['lens/depth', '2'], ['draw/weight', '3']] },
  { key: 'loop-a', label: 'A', base: 'loop-b', settings: [['draw/axis', 'false']] },
  { key: 'loop-b', label: 'B', base: 'loop-a', settings: [['draw/cut', 'false']] },
];
const setup = (spec = 'quiet') => {
  const specs = new Specs(SPECS), tree = optionsTree('el', { specs: specs.list, spec }), memory = new Memory();
  return { specs, tree, memory, binding: bindSpec(tree, memory, specs) };
};

describe('specs', () => {
  it('resolve a spec over its bases, stopping at a loop', () => {
    const specs = new Specs(SPECS);
    expect([...specs.resolve('lensy')]).toEqual([['draw/axis', 'false'], ['draw/weight', '3'], ['lens/depth', '2']]);
    expect([...specs.resolve('loop-a')]).toEqual([['draw/cut', 'false'], ['draw/axis', 'false']]);
    expect(specs.resolve('missing').size).toBe(0);
  });

  it('put the spec choice first in the options tree, as a fork with a default', () => {
    const { tree } = setup('lensy'), fork = tree.indexOf('el/spec');
    expect(tree.children(tree.root)[0]).toBe(fork);
    expect(tree.children(fork).filter((c) => tree.datum(c)!.default).map((c) => tree.key(c))).toEqual(['el/spec/lensy']);
  });

  it('give an element its spec over its defaults, with nothing to save', () => {
    const { tree, memory, binding } = setup('lensy');
    expect(readOptions(tree, memory)).toMatchObject({ draw: { axis: false, weight: 3, cut: true }, lens: { depth: 2 } });
    expect(binding.changes()).toEqual([]);
  });

  it('keep local changes over another spec, dropping the old spec’s settings', () => {
    const { tree, memory, binding } = setup('lensy');
    memory.set('el/draw/cut', 'el/draw/cut/false');
    memory.set('el/spec', 'el/spec/quiet');
    expect(binding.spec).toBe('quiet');
    expect(readOptions(tree, memory)).toMatchObject({ draw: { axis: false, weight: 2, cut: false }, lens: { depth: 1 } });
    expect(binding.changes()).toEqual([['el/spec', 'el/spec/quiet'], ['el/draw/cut', 'el/draw/cut/false']]);
  });

  it('count a setting changed back to its spec’s value as no change', () => {
    const { memory, binding } = setup();
    memory.set('el/draw/weight', 'el/draw/weight/1');
    expect(binding.changes()).toEqual([['el/draw/weight', 'el/draw/weight/1']]);
    memory.set('el/draw/weight', 'el/draw/weight/2');
    expect(binding.changes()).toEqual([]);
  });

  it('follow a redefined spec, except where changed locally', () => {
    const { specs, tree, memory } = setup('lensy');
    memory.set('el/lens/depth', 'el/lens/depth/4');
    specs.define({ key: 'quiet', label: 'Quiet', settings: [['draw/axis', 'false'], ['draw/markers', 'false']] });
    expect(readOptions(tree, memory)).toMatchObject({ draw: { markers: false, weight: 3 }, lens: { depth: 4 } });
  });

  it('load saved changes, spec and all, and reset with none', () => {
    const { tree, memory, binding } = setup();
    memory.set('el/draw/cut', 'el/draw/cut/false');
    binding.load([['el/spec', 'el/spec/lensy'], ['el/draw/weight', 'el/draw/weight/1'], ['el/nope', 'el/nope/1']]);
    expect(readOptions(tree, memory)).toMatchObject({ draw: { weight: 1, cut: true }, lens: { depth: 2 } });
    binding.load([]);
    expect(binding.spec).toBe('quiet');
    expect(readOptions(tree, memory)).toMatchObject({ draw: { weight: 2 }, lens: { depth: 1 } });
    expect(binding.changes()).toEqual([]);
  });

  it('load past a view’s lock, as a reset or another tab’s save is the user’s own', () => {
    const { tree, memory, binding } = setup();
    memory.lock(['el/draw/weight'], {});
    binding.load([['el/draw/weight', 'el/draw/weight/1']]);
    expect(readOptions(tree, memory).draw?.weight).toBe(1);
  });
});

describe('pane specs', () => {
  it('sit between the defaults and the element’s own spec', () => {
    const specs = new Specs([...SPECS, { key: 'pane', label: 'Pane', settings: [['draw/weight', '1.5'], ['draw/markers', 'false']] }]);
    const tree = optionsTree('el', { specs: specs.list, spec: 'quiet' }), memory = new Memory();
    bindSpec(tree, memory, specs, { under: ['pane'] });
    expect(readOptions(tree, memory)).toMatchObject({ draw: { markers: false, weight: 2, axis: false } });
  });
});
