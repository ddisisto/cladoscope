import { beforeEach, describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { Page } from '../../src/ui/page.js';
import { floatingFrame, grip } from '../../src/ui/frame.js';
import { Cladoscope } from '../../src/view/cladoscope.js';
import { FakeElement, settle, useFakeDom } from '../view/dom.js';

beforeEach(useFakeDom);

const el = (w = 200, h = 100) => new FakeElement({ width: w, height: h });
const gripOf = (e: FakeElement) => e.children.find((c) => c.hasAttribute('data-grip'))!;
const press = (g: FakeElement, moves: [number, number][] = []) => {
  g.dispatch('pointerdown', { clientX: 0, clientY: 0, pointerId: 1 });
  for (const [x, y] of moves) g.dispatch('pointermove', { clientX: x, clientY: y, pointerId: 1 });
  g.dispatch('pointerup', { pointerId: 1, clientX: 0, clientY: 0 });
};

describe('grip', () => {
  it('opens on a click or a right-click, and moves on a drag without opening', () => {
    const target = el(), log: string[] = [];
    grip(target as unknown as HTMLElement, { open: () => log.push('open'), move: (dx, dy) => log.push(`move ${dx} ${dy}`) });
    const g = gripOf(target);
    press(g);
    press(g, [[2, 1], [10, 5], [12, 5]]);
    expect(target.dispatch('contextmenu')).toBe(true);
    expect(log).toEqual(['open', 'move 10 5', 'move 2 0', 'open']);
  });

  it('can go without its handle, or leave the right-click to the element', () => {
    const quiet = el(), data = el(), log: string[] = [];
    grip(quiet as unknown as HTMLElement, { open: () => log.push('quiet'), handle: false });
    grip(data as unknown as HTMLElement, { open: () => log.push('data'), rightClick: false });
    expect([quiet.children.length, data.children.length]).toEqual([0, 1]);
    expect([quiet.dispatch('contextmenu'), data.dispatch('contextmenu')]).toEqual([true, false]);
    press(gripOf(data));
    expect(log).toEqual(['quiet', 'data']);
  });

  it('inside another, takes the right-click for itself', () => {
    const outer = el(), inner = el(), log: string[] = [];
    outer.appendChild(inner);
    grip(outer as unknown as HTMLElement, { open: () => log.push('outer') });
    grip(inner as unknown as HTMLElement, { open: () => log.push('inner'), handle: false });
    inner.dispatch('contextmenu', { bubbles: true });
    expect(log).toEqual(['inner']);
  });

  it('opens on any press where nothing moves', () => {
    const target = el(), log: string[] = [];
    grip(target as unknown as HTMLElement, { open: () => log.push('open') });
    press(gripOf(target), [[30, 30]]);
    expect(log).toEqual(['open']);
  });
});

describe('floatingFrame', () => {
  type N = { name: string; children?: N[] };
  const tree = () => fromHierarchy<N>({ name: 'r', children: [{ name: 'a' }, { name: 'b' }] }, { key: (d) => d.name });
  const make = () => {
    const page = new Page(), container = el(1000, 800), target = el(), other = el();
    const view = new Cladoscope(target as unknown as HTMLElement, tree(), {}), inside = { view: undefined as Cladoscope<N> | undefined };
    const f = floatingFrame(container as unknown as HTMLElement, (body) => (inside.view = new Cladoscope(body, tree(), {})), { page });
    page.add(view);
    page.add(inside.view!);
    return { page, container, target, other, view, inside: inside.view!, f, doc: document as unknown as FakeElement };
  };

  it('opens beside its target, marking it, and holds its view while another is engaged', async () => {
    const { page, container, target, view, inside, f } = make();
    f.open(target as unknown as HTMLElement, { view });
    expect([f.isOpen, target.hasAttribute('data-frame-target'), container.hasAttribute('data-frame-open')]).toEqual([true, true, true]);
    expect(f.box.style.left).toBe(`${200 + 8}px`);
    page.activate(inside);
    expect([view.active, inside.active]).toEqual([true, true]);
    f.close();
    expect([view.active, target.hasAttribute('data-frame-target'), container.hasAttribute('data-frame-open')]).toEqual([false, false, false]);
    await settle();
  });

  it('closes on a press or focus anywhere but itself and its target, unless pinned, and on Esc', () => {
    const { target, other, view, f, doc } = make();
    const box = f.box as unknown as FakeElement;
    f.open(target as unknown as HTMLElement, { view });
    doc.dispatch('pointerdown', { target: box.children[0] });
    doc.dispatch('focusin', { target });
    expect(f.isOpen).toBe(true);
    f.pinned = true;
    doc.dispatch('pointerdown', { target: other });
    expect(f.isOpen).toBe(true);
    doc.dispatch('keydown', { key: 'Escape' });
    expect(f.isOpen).toBe(false);
    f.pinned = false;
    f.open(target as unknown as HTMLElement, { view });
    doc.dispatch('focusin', { target: other });
    expect(f.isOpen).toBe(false);
  });

  it('as a menu, closes on a press or wheel on its target too, and opened last, draws on top', () => {
    const { target, f, doc } = make(), menu = floatingFrame(el(1000, 800) as unknown as HTMLElement, () => {}, { dismiss: 'outside' });
    f.open(target as unknown as HTMLElement);
    menu.open(target as unknown as HTMLElement, { at: { x: 10, y: 10 } });
    expect(Number(menu.box.style.zIndex)).toBeGreaterThan(Number(f.box.style.zIndex));
    doc.dispatch('wheel', { target });
    expect([menu.isOpen, f.isOpen]).toEqual([false, true]);
    // The editor still needs its marks.
    expect([target.hasAttribute('data-frame-target'), (f.box as unknown as FakeElement).hasAttribute('data-frame-target')]).toEqual([true, false]);
    menu.open(target as unknown as HTMLElement, { at: { x: 10, y: 10 } });
    doc.dispatch('pointerdown', { target });
    expect([menu.isOpen, f.isOpen]).toEqual([false, true]);
  });

  it('closes only the frame opened last on Esc', () => {
    const { target, f, doc } = make(), other = floatingFrame(el(1000, 800) as unknown as HTMLElement, () => {});
    f.open(target as unknown as HTMLElement);
    other.open(f.box);
    doc.dispatch('keydown', { key: 'Escape' });
    expect([f.isOpen, other.isOpen]).toEqual([true, false]);
    doc.dispatch('keydown', { key: 'Escape' });
    expect(f.isOpen).toBe(false);
  });

  it('stays open on a press in a frame opened after it, as an editor over the menu it edits', () => {
    const { target, other, f, doc } = make(), over = floatingFrame(el(1000, 800) as unknown as HTMLElement, () => {}, { dismiss: 'outside' });
    const menu = floatingFrame(el(1000, 800) as unknown as HTMLElement, () => {}, { dismiss: 'outside' });
    menu.open(target as unknown as HTMLElement, { at: { x: 10, y: 10 } });
    over.open(menu.box);
    doc.dispatch('pointerdown', { target: (over.box as unknown as FakeElement).children[0] });
    expect([menu.isOpen, over.isOpen]).toEqual([true, true]);
    // Not the other way round: a press in the menu closes what was opened over it.
    doc.dispatch('pointerdown', { target: (menu.box as unknown as FakeElement).children[0] });
    expect([menu.isOpen, over.isOpen]).toEqual([true, false]);
    f.open(target as unknown as HTMLElement);
    doc.dispatch('pointerdown', { target: other });
    expect([menu.isOpen, f.isOpen]).toEqual([false, false]);
  });

  it('as a menu: no grip, opened at a point, sized by its content', () => {
    // The fake DOM sizes a box without a height of its own as its parent: a short one.
    const container = el(1000, 100), target = el();
    const f = floatingFrame(container as unknown as HTMLElement, () => {}, { movable: false, resizable: false, height: 'auto', width: 160 });
    const box = f.box as unknown as FakeElement;
    expect(box.children.some((c) => c.hasAttribute('data-grip'))).toBe(false);
    f.open(target as unknown as HTMLElement, { at: { x: 300, y: 120 } });
    expect([f.box.style.left, f.box.style.top, f.box.style.height ?? '', f.box.style.resize]).toEqual(['300px', '120px', '', 'none']);
  });

  it('stays where it was moved to as it retargets, holding the new target instead', () => {
    const { page, target, other, view, f } = make();
    const otherView = new Cladoscope(other as unknown as HTMLElement, tree(), {});
    page.add(otherView);
    f.open(target as unknown as HTMLElement, { view });
    f.moveBy(300, 200);
    const at = [f.box.style.left, f.box.style.top];
    f.open(other as unknown as HTMLElement, { view: otherView });
    expect([f.box.style.left, f.box.style.top]).toEqual(at);
    expect([target.hasAttribute('data-frame-target'), other.hasAttribute('data-frame-target')]).toEqual([false, true]);
    page.activate(otherView);
    page.activate(view);
    expect(otherView.active).toBe(true);
    page.activate(otherView);
    expect(view.active).toBe(false);
    // Retargeted to itself, as an editor editing its own panel, it stays where it is.
    f.moveBy(-300, -200);
    const here = [f.box.style.left, f.box.style.top];
    f.open(f.box);
    expect([f.box.style.left, f.box.style.top]).toEqual(here);
    // Left over its new target, it goes beside it instead.
    f.moveBy(-1000, -1000);
    f.open(target as unknown as HTMLElement, { view });
    expect(f.box.style.left).toBe(`${200 + 8}px`);
  });
});
