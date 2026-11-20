import { beforeEach, describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { Cladoscope } from '../../src/view/cladoscope.js';
import { Page } from '../../src/ui/page.js';
import { popOut } from '../../src/ui/templates.js';
import { paneSpecs, panes, titleSize, type Pane } from '../../src/ui/panes.js';
import { FakeElement, pointer, settle, useFakeDom } from '../view/dom.js';

beforeEach(useFakeDom);

type Node = { name: string; children?: Node[] };
const tree = () => fromHierarchy<Node>({ name: 'r', children: [{ name: 'a', children: [{ name: 'a1' }, { name: 'a2' }] }, { name: 'b' }] }, { key: (d) => d.name });

// A root with four forks of eight leaves each: a natural height several times its minimum, and
// fitted, less of it shown in less room.
const broad = () => fromHierarchy<Node>({ name: 'r', children: [0, 1, 2, 3].map((f) => ({ name: `f${f}`, children: [0, 1, 2, 3, 4, 5, 6, 7].map((l) => ({ name: `f${f}l${l}` })) })) }, { key: (d) => d.name });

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

  it('fold no element the page holds', () => {
    const { p, page, views, state } = setup(200);
    page.hold(views.z!);
    p.layout();
    expect(state()).toBe('open folded open');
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

  // A flat tree of n leaves, opening rightwards at natural size: its natural height grows with n.
  const wide = (n: number) => fromHierarchy<Node>({ name: 'r', children: Array.from({ length: n }, (_, i) => ({ name: `c${i}` })) }, { key: (d) => d.name });
  const sizedView = (host: HTMLElement, id: string, n = 30) => new Cladoscope(host, wide(n), { title: id, size: 'natural', orientation: 'right' });
  const hostOf = (container: FakeElement, i: number) => (container.children[0] as FakeElement).children[i]!.children[0] as FakeElement;

  it('size a view by its length and its pane’s volume, between its minimum and natural height', () => {
    const make = (length: number, volume = 0) => {
      const container = new FakeElement({ width: 300, height: 2000 });
      let view!: Cladoscope<Node>;
      const p = panes(container as unknown as HTMLElement, { layout: 'column', volume, children: [{ id: 'x', length, min: 40, make: (host) => (view = sizedView(host, 'x')) }] });
      // Measured once the view has settled.
      p.layout();
      return { p, n: view.naturalHeight, cap: () => hostOf(container, 0).style.maxHeight };
    };
    const full = make(1);
    expect(full.n).toBeGreaterThan(400);
    expect(full.cap()).toBe(`${full.n}px`);
    const half = make(0.5);
    expect(half.cap()).toBe(`${half.n / 2}px`);
    // Each 6 dB lower doubles it, up to its natural height.
    for (const m of [make(0.5, -6), make(1, -6)]) expect(m.cap()).toBe(`${m.n}px`);
    expect(make(2 ** -6).cap()).toBe('40px');
    // Growth steps double it too; one past its natural height changes nothing.
    expect(half.p.grow('x', 1)).toBe(true);
    expect([half.cap(), half.p.growth('x')]).toEqual([`${half.n}px`, 1]);
    expect(half.p.grow('x', 1)).toBe(false);
    expect(half.p.back()).toBe(true);
    expect(half.cap()).toBe(`${half.n / 2}px`);
  });

  it('shrink a view towards its minimum before anything folds', () => {
    const container = new FakeElement({ width: 300, height: 300 });
    const p = panes(container as unknown as HTMLElement, { layout: 'column', children: [
      { id: 'x', length: 1, min: 40, make: (host) => sizedView(host, 'x') },
      { id: 'y', size: 'fill', min: 80, make: (host) => new Cladoscope(host, tree(), { title: 'y' }) },
    ] });
    expect([p.folded('x'), p.folded('y'), hostOf(container, 0).style.maxHeight]).toEqual([false, false, '220px']);
  });

  it('give a flex view what the column leaves, and fold others only once it’s at its minimum', () => {
    const make = (height: number) => {
      const page = new Page(), container = new FakeElement({ width: 300, height }), views: Cladoscope<Node>[] = [];
      const element = (id: string, more: object) => ({ id, min: 80, ...more, make: (host: HTMLElement) => views[views.push(new Cladoscope(host, tree(), { title: id })) - 1]! });
      const p = panes(container as unknown as HTMLElement, { layout: 'column', children: [{ id: 'menu', min: 80, length: 0, make: (host) => views[views.push(sizedView(host, 'menu')) - 1]! }, element('x', { size: 'fill' }), element('y', { size: 'fill' })] }, { page });
      page.add(views[1]!);
      p.layout();
      return { p, cap: () => hostOf(container, 0).style.maxHeight };
    };
    expect(make(400).cap()).toBe('240px');
    const short = make(230);
    // 80 × 3 doesn't fit: the menu is already at its minimum, so it folds first, and the rest fit.
    expect([short.p.folded('menu'), short.p.folded('y')]).toEqual([true, false]);
  });

  it('let a flex view hold its room as its tree shrinks, giving it back only when others need it', () => {
    const container = new FakeElement({ width: 300, height: 1000 });
    let view!: Cladoscope<Node>;
    const p = panes(container as unknown as HTMLElement, { layout: 'column', children: [
      { id: 'menu', min: 80, length: 0, make: (host) => (view = sizedView(host, 'menu')) },
      { id: 'x', size: 'fill', min: 80, make: (host) => new Cladoscope(host, tree(), { title: 'x' }) },
    ] });
    const n = view.naturalHeight, cap = () => hostOf(container, 0).style.maxHeight;
    expect(cap()).toBe(`${n}px`);
    Object.defineProperty(view, 'naturalHeight', { value: 100 });
    p.layout();
    expect(cap()).toBe(`${n}px`);
    (container.children[0] as FakeElement).style.height = '400px';
    p.layout();
    expect(cap()).toBe('320px');
  });

  it('lay out again when a view’s natural height changes in use, and settle there', async () => {
    const container = new FakeElement({ width: 300, height: 2000 });
    let view!: Cladoscope<Node>;
    panes(container as unknown as HTMLElement, { layout: 'column', children: [{ id: 'x', length: 1, min: 40, make: (host) => (view = sizedView(host, 'x')) }] });
    await settle();
    const cap = () => hostOf(container, 0).style.maxHeight, before = view.naturalHeight;
    expect(cap()).toBe(`${before}px`);
    // A larger slot: a taller natural height, which the page sees without a resize.
    view.setOptions({ slot: 40 });
    await settle();
    expect(view.naturalHeight).toBeGreaterThan(before * 1.5);
    expect(cap()).toBe(`${view.naturalHeight}px`);
    // The layout that followed resized the view, and that doesn't report again.
    let reports = 0;
    view.on('naturalheight', () => reports++);
    await settle();
    expect(reports).toBe(0);
  });

  it('grow a held view over its neighbours, and lay out once the pointer has left the column', async () => {
    const container = new FakeElement({ width: 300, height: 2000 });
    let x!: Cladoscope<Node>;
    panes(container as unknown as HTMLElement, { layout: 'column', children: [
      { id: 'x', length: 1, min: 40, make: (host) => (x = sizedView(host, 'x')) },
      { id: 'y', length: 1, min: 40, make: (host) => sizedView(host, 'y', 10) },
    ] });
    await settle();
    const col = container.children[0] as FakeElement, bx = col.children[0] as FakeElement, by = col.children[1] as FakeElement;
    const cap = (i: number) => hostOf(container, i).style.maxHeight, rest = [cap(0), cap(1)];
    bx.dispatch('pointerenter');
    x.setOptions({ slot: 40 });
    await settle();
    // Held: over the page, down to the viewport's edge (800 in the fake), and nothing else moves.
    expect([bx.hasAttribute('data-lifted'), cap(0), cap(1)]).toEqual([true, '792px', rest[1]]);
    // Let go onto its neighbour: it drops back into its place, and the layout waits.
    bx.dispatch('pointerleave');
    by.dispatch('pointerenter');
    await settle();
    expect([bx.hasAttribute('data-lifted'), cap(0), cap(1)]).toEqual([false, rest[0], rest[1]]);
    // Off the column: the page lays out from the new natural height.
    by.dispatch('pointerleave');
    await settle();
    expect(cap(0)).toBe(`${x.naturalHeight}px`);
  });

  it('show a folded view’s title where it lies on its stem, and unfold it from there', async () => {
    const container = new FakeElement({ width: 300, height: 400 });
    let view!: Cladoscope<Node>;
    const p = panes(container as unknown as HTMLElement, { layout: 'column', children: [
      { id: 'x', size: 'fill', min: 80, make: (host) => (view = new Cladoscope(host, tree(), { title: 'x', orientation: 'right' })) },
    ] });
    p.fold('x', true);
    await settle();
    // The root's stem runs across the middle: the content is lifted so its line sits in the row.
    const lift = Math.round(view.titleY - 8 - 10.5 / 2);
    expect(lift).toBeGreaterThan(20);
    expect(hostOf(container, 0).style.top).toBe(`${-lift}px`);
    pointer.click(view.canvas as unknown as FakeElement, [30, view.titleY]);
    await settle();
    expect([p.folded('x'), hostOf(container, 0).style.top]).toEqual([false, '']);
  });

  it('lift a folded view in a revealing pop-out by where its canvas sits, so its title shows in the row', async () => {
    const container = new FakeElement({ width: 300, height: 400 });
    let view!: Cladoscope<Node>;
    panes(container as unknown as HTMLElement, { layout: 'row', children: [
      { id: 'x', make: (host) => (view = popOut(host, (h) => new Cladoscope(h, tree(), { title: 'x', orientation: 'right' }), { mode: 'reveal' }).view) },
    ] }).fold('x', true);
    await settle();
    // The canvas sits two slots up in its slot: the title's line lands in the folded row all the same.
    const canvas = view.canvas as unknown as FakeElement, box = container.children[0]!.children[0] as FakeElement;
    expect(canvas.getBoundingClientRect().top).toBeLessThan(-100);
    expect(canvas.getBoundingClientRect().top + view.titleY - box.getBoundingClientRect().top).toBeCloseTo(8 + 10.5 / 2, 0);
  });

  it("keep a popped-up element its width, so a row's neighbour stays put under the pointer", async () => {
    const container = new FakeElement({ width: 300, height: 400 });
    const p = panes(container as unknown as HTMLElement, { layout: 'row', children: [
      { id: 'x', make: (host) => new Cladoscope(host, tree(), { title: 'x' }) },
      { id: 'y', html: new FakeElement() as unknown as HTMLElement },
    ] });
    p.fold('x', true);
    const box = container.children[0]!.children[0] as FakeElement;
    box.dispatch('pointerenter');
    await settle();
    expect([box.getAttribute('data-state'), box.style.width]).toEqual(['peek', `${box.offsetWidth}px`]);
    box.dispatch('pointerleave');
    expect([box.getAttribute('data-state'), box.style.width]).toEqual(['folded', '']);
  });

  it('lift a view folded as its column shrinks by where its title settles at its size as folded', async () => {
    const container = new FakeElement({ width: 300, height: 400 });
    let view!: Cladoscope<Node>;
    const p = panes(container as unknown as HTMLElement, { layout: 'column', children: [
      { id: 'x', make: (host) => (view = new Cladoscope(host, tree(), { title: 'x', orientation: 'right' })) },
    ] });
    await settle();
    // Too short for it now: it folds before it has measured its new size, and refits as it folds.
    (container.children[0] as FakeElement).style.height = '60px';
    p.layout();
    expect(p.folded('x')).toBe(true);
    // Then the browser's resize observer, which the fake DOM leaves out, shows it its size.
    view.resize();
    await settle();
    const canvas = view.canvas as unknown as FakeElement, box = container.children[0]!.children[0] as FakeElement;
    expect(canvas.getBoundingClientRect().top + view.titleY - box.getBoundingClientRect().top).toBeCloseTo(8 + 10.5 / 2, 0);
  });

  it('give an open view the page doesn’t size its minimum in a column, and none folded', () => {
    const container = new FakeElement({ width: 300, height: 400 });
    const p = panes(container as unknown as HTMLElement, { layout: 'column', children: [
      { id: 'x', min: 62, make: (host) => new Cladoscope(host, tree(), { title: 'x' }) },
    ] });
    const box = container.children[0]!.children[0] as FakeElement;
    expect(box.style.minHeight).toBe('62px');
    p.fold('x', true);
    expect(box.style.minHeight).toBe('');
  });

  it('grow a short element held at its minimum at the first step, and shrink it back', () => {
    const container = new FakeElement({ width: 300, height: 400 });
    let view!: Cladoscope<Node>;
    const p = panes(container as unknown as HTMLElement, { layout: 'column', children: [
      { id: 'x', length: 1 / 32, make: (host) => (view = new Cladoscope(host, broad(), { title: 'x', orientation: 'right', size: 'natural', interest: { volume: -60, fit: true } })) },
    ] });
    // The browser's resize observer, which the fake DOM leaves out: the view fits its first cap.
    view.resize();
    const host = container.children[0]!.children[0]!.children[0] as FakeElement, before = host.offsetHeight;
    expect(p.grow('x', 1)).toBe(true);
    expect(p.growth('x')).toBeGreaterThan(1);
    expect(host.offsetHeight).toBeGreaterThan(before);
    expect(p.grow('x', -1)).toBe(true);
    expect(p.grow('x', -1)).toBe(true);
    expect(p.folded('x')).toBe(true);
  });

  it('scale a view’s stem by its element’s length, as its title', () => {
    const container = new FakeElement({ width: 300, height: 400 });
    const views: Cladoscope<Node>[] = [];
    const element = (id: string, length: number) => ({ id, length, make: (host: HTMLElement) => (views.push(new Cladoscope(host, tree(), { title: id, orientation: 'right' })), views.at(-1)!) });
    panes(container as unknown as HTMLElement, { layout: 'column', children: [element('x', 1), element('y', 2 ** -1.5), element('z', 0)] });
    expect(views.map((v) => [v.options.stemScale, v.options.titleSize])).toEqual([[undefined, undefined], [2 ** -1.5, 8], [0, 8]]);
  });

  it('grow a folded element open, folding another, and step back', () => {
    const { p, state } = setup(200);
    expect(state()).toBe('open open folded');
    expect(p.grow('z', 1)).toBe(true);
    expect(state()).toBe('open folded open');
    // At its minimum, a step up folds it.
    expect(p.grow('x', -1)).toBe(true);
    expect(state()).toBe('folded open open');
    expect(p.back()).toBe(true);
    expect(p.back()).toBe(true);
    expect(state()).toBe('open open folded');
    expect(p.back()).toBe(false);
  });

  it('report each element as it folds, unfolds and grows, once per change, however it came about', () => {
    const { p, page, views } = setup(200), log: string[] = [];
    p.on('change', (e) => log.push(`${e.id} ${e.state} ${e.growth}`));
    p.grow('z', 1);
    page.activate(views.z!);
    p.layout();
    p.layout();
    p.fold('y', true);
    expect(log).toEqual(['z open 0', 'y folded 0', 'x folded 0', 'y open 0', 'y folded 0', 'x open 0']);
    const sized = panes(new FakeElement({ width: 300, height: 800 }) as unknown as HTMLElement, { layout: 'column', children: [
      { id: 's', length: 1 / 4, make: (host) => new Cladoscope(host, broad(), { title: 's', size: 'natural', orientation: 'right' }) },
    ] });
    const grown: number[] = [];
    sized.on('change', (e) => grown.push(e.growth));
    sized.grow('s', 1);
    expect(grown).toEqual([sized.growth('s')]);
    expect(grown[0]).toBeGreaterThan(0);
  });

  it('grow a view from the wheel over its title', () => {
    const { views, state } = setup(200);
    const z = views.z!.canvas as unknown as FakeElement;
    // It engages z too, so x, now furthest, folds in its place.
    z.dispatch('wheel', { deltaY: 50, deltaX: 0, deltaMode: 0, clientX: 12, clientY: 12 });
    expect(state()).toBe('folded open open');
  });

  it('hand back the page as a tree of the description’s own objects, keyed by id and path', () => {
    const html = (id: string) => ({ id, html: new FakeElement() as unknown as HTMLElement });
    const inner: Pane = { layout: 'row', length: 0.5, children: [html('b'), { ...html('c'), length: 0 }] };
    const root: Pane = { layout: 'column', children: [html('a'), inner] };
    const t = panes(new FakeElement({ width: 300, height: 200 }) as unknown as HTMLElement, root).tree;
    expect(t.datum(t.root)).toBe(root);
    expect(t.datum(t.indexOf('pane/1'))).toBe(inner);
    expect(t.datum(t.indexOf('b'))).toBe(inner.children[0]);
    expect(['a', 'pane/1', 'b', 'c'].map((k) => t.parent(t.indexOf(k)))).toEqual([t.root, t.root, t.indexOf('pane/1'), t.indexOf('pane/1')]);
    expect(['a', 'pane/1', 'c'].map((k) => t.length(t.indexOf(k)))).toEqual([1, 0.5, 0]);
  });

  it('size titles by length tier', () => {
    expect([1, 2 ** 1.5, 2 ** -1.5, 1.3, 1000, 0.001].map(titleSize)).toEqual([10.5, 13, 8, 10.5, 18, 8]);
  });

  it('pass their specs down, outermost first', () => {
    const root: Pane = { layout: 'row', spec: 'outer', children: [{ layout: 'column', spec: 'inner', children: [{ id: 'e', html: null as unknown as HTMLElement }] }, { id: 'f', html: null as unknown as HTMLElement }] };
    expect([paneSpecs(root, 'e'), paneSpecs(root, 'f'), paneSpecs(root, 'nope')]).toEqual([['outer', 'inner'], ['outer'], []]);
  });
});
