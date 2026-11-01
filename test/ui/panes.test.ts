import { beforeEach, describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { Cladoscope } from '../../src/view/cladoscope.js';
import { Page } from '../../src/ui/page.js';
import { paneSpecs, panes, titleSize, type Pane } from '../../src/ui/panes.js';
import { FakeElement, pointer, settle, useFakeDom } from '../view/dom.js';

beforeEach(useFakeDom);

type Node = { name: string; children?: Node[] };
const tree = () => fromHierarchy<Node>({ name: 'r', children: [{ name: 'a', children: [{ name: 'a1' }, { name: 'a2' }] }, { name: 'b' }] }, { key: (d) => d.name });

// A column of three views at least 80 px each, filling a box of the given height.
const setup = (height: number) => {
  const page = new Page(), views: Record<string, Cladoscope<Node>> = {};
  const element = (id: string) => ({
    id, size: 'fill' as const, min: 80,
    make: (host: HTMLElement) => (views[id] = new Cladoscope(host, tree(), { label: (i, t) => t.datum(i)!.name, title: id })),
  });
  const container = new FakeElement({ width: 300, height });
  const p = panes(container as unknown as HTMLElement, { layout: 'column', children: [element('x'), element('y'), element('z')] }, { page });
  for (const id of ['x', 'y', 'z']) page.add(views[id]!);
  p.layout();
  const state = () => ['x', 'y', 'z'].map((id) => (p.folded(id) ? 'folded' : 'open')).join(' ');
  return { p, page, views, container, state };
};

describe('panes', () => {
  it('fold elements furthest from the active one first, until the rest fit, and unfold them with room', () => {
    const { p, page, views, container, state } = setup(200);
    // x is active: z, furthest, folds; 80 + 80 + 26 fits.
    expect(state()).toBe('open open folded');
    expect(views.z!.folded).toBe(true);
    page.activate(views.z!);
    p.layout();
    expect(state()).toBe('folded open open');
    (container.children[0] as FakeElement).style.height = '300px';
    p.layout();
    expect(state()).toBe('open open open');
  });

  it('fold an element from its label once its focus is there, and unfold it from its folded label', async () => {
    const { views, state } = setup(400);
    const x = views.x!, canvas = x.canvas as unknown as FakeElement;
    x.focusOn(x.tree.indexOf('a1'));
    await settle();
    // The first press brings the focus to the label; the second folds it.
    pointer.click(canvas, [12, 12]);
    await settle();
    expect([x.focus, state()]).toEqual([x.simplified.root, 'open open open']);
    pointer.click(canvas, [12, 12]);
    await settle();
    expect(state()).toBe('folded open open');
    // Folded, it stays so with room to spare, and its label unfolds it.
    pointer.click(canvas, [12, 12]);
    await settle();
    expect(state()).toBe('open open open');
  });

  it('fold the shortest first, whatever its distance', () => {
    const page = new Page(), container = new FakeElement({ width: 300, height: 200 }), views: Cladoscope<Node>[] = [];
    const element = (id: string, length: number) => ({ id, length, size: 'fill' as const, min: 80, make: (host: HTMLElement) => views[views.push(new Cladoscope(host, tree(), { title: id })) - 1]! });
    // A long element far from the active one outlasts a short one beside it.
    const p = panes(container as unknown as HTMLElement, { layout: 'column', children: [element('x', 1), element('y', 0.5), element('z', 2)] }, { page });
    page.add(views[0]!);
    p.layout();
    expect(['x', 'y', 'z'].map((id) => p.folded(id))).toEqual([false, true, false]);
  });

  it('give a view that takes the room it’s left what the column leaves, and fold others only once it’s at its minimum', () => {
    const make = (height: number) => {
      const page = new Page(), container = new FakeElement({ width: 300, height }), views: Cladoscope<Node>[] = [];
      const element = (id: string, more: object) => ({ id, min: 80, ...more, make: (host: HTMLElement) => views[views.push(new Cladoscope(host, tree(), { title: id })) - 1]! });
      const p = panes(container as unknown as HTMLElement, { layout: 'column', children: [element('menu', { cap: 'room' }), element('x', { size: 'fill' }), element('y', { size: 'fill' })] }, { page });
      page.add(views[1]!);
      p.layout();
      const host = (container.children[0] as FakeElement).children[0]!.children[0] as FakeElement;
      return { p, cap: () => host.style.maxHeight };
    };
    expect(make(400).cap()).toBe('240px');
    const short = make(230);
    // 80 × 3 doesn't fit: the menu is already at its minimum, so y, as far from x as it and later, folds, and the menu takes what's left.
    expect([short.cap(), short.p.folded('menu'), short.p.folded('y')]).toEqual([`${80 + 230 - 80 - 80 - 26}px`, false, true]);
  });

  it('size titles by length tier', () => {
    expect([1, 2 ** 1.5, 2 ** -1.5, 1.3, 1000, 0.001].map(titleSize)).toEqual([10.5, 13, 8, 10.5, 18, 8]);
  });

  it('pass their specs down, outermost first', () => {
    const root: Pane = { layout: 'row', spec: 'outer', children: [{ layout: 'column', spec: 'inner', children: [{ id: 'e', html: null as unknown as HTMLElement }] }, { id: 'f', html: null as unknown as HTMLElement }] };
    expect([paneSpecs(root, 'e'), paneSpecs(root, 'f'), paneSpecs(root, 'nope')]).toEqual([['outer', 'inner'], ['outer'], []]);
  });
});
