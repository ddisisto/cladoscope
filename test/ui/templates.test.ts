import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Memory } from '../../src/nav/memory.js';
import { dial, navList, popOut, type PopOut, type PopOutOptions } from '../../src/ui/templates.js';
import type { OptionNode } from '../../src/ui/options.js';
import { Page } from '../../src/ui/page.js';
import { optionDefaults, optionsTree } from '../../src/ui/options.js';
import { FakeElement, settle, useFakeDom } from '../view/dom.js';

beforeEach(useFakeDom);

const options = optionsTree('v');
const ix = (k: string) => options.indexOf(k);

describe('navList', () => {
  it('shows an options tree as a menu that writes the settings', () => {
    const settings = new Memory(optionDefaults(options));
    const view = navList(new FakeElement() as unknown as HTMLElement, options, { memory: settings, order: 'insertion' });
    view.focusOn(ix('v/layout/bend/0.5'));
    expect(settings.get('v/layout/bend')).toBe('v/layout/bend/0.5');
  });
});

describe('dial', () => {
  // The bend setting with the demo's look, and smooth lenses on both axes and an interest cut,
  // which re-centre on the focus and so would move the picture if engaging moved it far.
  const look = {
    order: 'insertion' as const,
    orientation: 'right' as const,
    depthAxis: 'log' as const,
    spineWidth: 20,
    midBranch: true,
    ghost: true,
    nearest: true,
    trace: false,
    follow: false,
    lens: { leaf: 1.5, depth: 4, shape: 'smooth' as const },
    interest: { volume: -12 },
  };
  const make = () => {
    const settings = new Memory(optionDefaults(options)), frame = new FakeElement({ width: 150, height: 60 });
    const d = dial(frame as unknown as HTMLElement, options, { ...look, root: 'v/layout/bend', memory: settings });
    return { d, settings, frame, canvas: d.view.canvas as unknown as FakeElement, host: () => d.view.container as unknown as FakeElement };
  };

  it('turns under its window: several times its height, centred on it and clipped to it', () => {
    const { d } = make(), hs = d.view.container.style;
    expect([hs.top, hs.height]).toEqual(['-120px', '300px']);
    expect(hs.clipPath).toBe('inset(120px 0 round 0px)');
    d.open();
    expect(hs.clipPath).toBe('inset(-16px)');
  });

  it("engages just past the fork, where every value crosses, so nothing moves; and stays there on leaving", async () => {
    const { d, canvas } = make(), view = d.view;
    await settle();
    const s = view.simplified, kids = s.tree.children(s.root);
    expect(view.focus).toBe(s.root);
    // Where each value's branch is drawn, or null if it's cut: the same before and after.
    const drawn = () => kids.map((i) => view.lane(i)).map((l) => l && [...l.start, ...l.end].map((v) => Math.round(v * 1000) / 1000));
    const before = drawn();
    expect(before.filter(Boolean).length).toBeGreaterThan(3);
    canvas.dispatch('pointerenter');
    expect(view.focus).toBe(view.spine);
    await settle();
    expect(drawn()).toEqual(before);
    canvas.dispatch('pointerleave');
    expect(view.focus).toBe(view.spine);
  });

  it('engages again where along the branch it was left', async () => {
    const { d, canvas } = make(), view = d.view;
    canvas.dispatch('pointerenter');
    const s = view.simplified, sp = view.spine, mid = (s.y[s.root]! + s.y[sp]!) / 2;
    view.focusOn(sp, { at: mid });
    canvas.dispatch('pointerleave');
    canvas.dispatch('pointerenter');
    expect(view.navigator.focusDistance).toBeCloseTo(mid, 9);
  });

  it('follows a choice made elsewhere while idle, its focus on the value', async () => {
    const { d, settings, canvas } = make();
    settings.set('v/layout/bend', 'v/layout/bend/1');
    await settle();
    expect(d.view.spine).toBe(ix('v/layout/bend/1'));
    canvas.dispatch('pointerenter');
    canvas.dispatch('pointerleave');
    settings.set('v/layout/bend', 'v/layout/bend/0.5');
    await settle();
    expect([d.view.spine, d.view.focus]).toEqual([ix('v/layout/bend/0.5'), ix('v/layout/bend/0.5')]);
  });

  it('opens out when its value moves, and closes after a moment unless the pointer is on it', async () => {
    const { d, settings, canvas } = make(), hs = d.view.container.style;
    settings.set('v/layout/bend', 'v/layout/bend/1');
    await Promise.resolve();
    expect(hs.clipPath).toBe('inset(-16px)');
    vi.advanceTimersByTime(800);
    expect(hs.clipPath).toBe('inset(120px 0 round 0px)');
    canvas.dispatch('pointerenter');
    d.view.focusOn(ix('v/layout/bend/0.5'));
    vi.advanceTimersByTime(800);
    expect(hs.clipPath).toBe('inset(-16px)');
    canvas.dispatch('pointerleave');
    expect(hs.clipPath).toBe('inset(120px 0 round 0px)');
  });

  it('on a page, engages and goes idle with the page rather than the pointer', async () => {
    const settings = new Memory(optionDefaults(options)), page = new Page();
    const other = navList(new FakeElement() as unknown as HTMLElement, options, { memory: settings });
    page.add(other);
    const d = dial(new FakeElement({ width: 150, height: 60 }) as unknown as HTMLElement, options, { ...look, root: 'v/layout/bend', memory: settings, page });
    const view = d.view, canvas = view.canvas as unknown as FakeElement, root = view.simplified.root;
    expect([view.active, view.focus]).toEqual([false, root]);
    canvas.dispatch('pointerenter');
    expect([view.active, view.focus]).toEqual([true, view.spine]);
    // Leaving isn't engaging anything else.
    canvas.dispatch('pointerleave');
    expect(view.focus).toBe(view.spine);
    (other.canvas as unknown as FakeElement).dispatch('pointerenter');
    expect([view.active, view.focus]).toEqual([false, view.spine]);
  });

  it('leaves its window as it found it on destroy', () => {
    const { d, frame } = make();
    expect(frame.childCount).toBe(1);
    d.destroy();
    expect(frame.childCount).toBe(0);
  });
});

describe('popOut', () => {
  // The options tree as a nav list at its natural height, with a fitted volume: a slot capped at
  // 100 px at rest, opening to 400 on use.
  const make = (opts: PopOutOptions = { cap: 400, opens: 'use' }) => {
    const settings = new Memory(optionDefaults(options)), slot = new FakeElement({ width: 200, height: 100 });
    slot.style.maxHeight = '100px';
    const p = popOut(slot as unknown as HTMLElement, (host) => navList(host, options, { memory: settings, order: 'insertion', orientation: 'right', size: 'natural', interest: { volume: -Infinity, fit: true } }), opts);
    const host = p.view.container as unknown as FakeElement;
    return { p, settings, slot, host, canvas: p.view.canvas as unknown as FakeElement };
  };
  const shown = (p: PopOut<OptionNode>) => p.view.simplified.termCount(p.view.simplified.root);

  it('grows on a click, not the pointer arriving, showing more, and blends back at rest', async () => {
    const { p, host, canvas } = make();
    await settle();
    expect(host.style.maxHeight).toBe('100px');
    expect(host.hasAttribute('data-popout')).toBe(true);
    const before = shown(p);
    canvas.dispatch('pointerenter');
    canvas.dispatch('focusin', { bubbles: true });
    expect(p.isOpen).toBe(false);
    canvas.dispatch('pointerup', { bubbles: true });
    expect(p.isOpen).toBe(true);
    expect(host.style.maxHeight).toBe('400px');
    await settle();
    expect(shown(p)).toBeGreaterThan(before);
    canvas.dispatch('pointerleave');
    expect(p.isOpen).toBe(false);
    expect(host.style.maxHeight).toBe('100px');
    await settle();
    expect(shown(p)).toBe(before);
  });

  it('closes on Esc and on a press outside, but not on a touch leaving', () => {
    const { p, canvas } = make();
    canvas.dispatch('wheel', { bubbles: true });
    expect(p.isOpen).toBe(true);
    canvas.dispatch('keydown', { key: 'Escape', bubbles: true });
    expect(p.isOpen).toBe(false);
    canvas.dispatch('pointerenter', { pointerType: 'touch' });
    canvas.dispatch('pointerup', { pointerType: 'touch', bubbles: true });
    canvas.dispatch('pointerleave', { pointerType: 'touch' });
    expect(p.isOpen).toBe(true);
    canvas.dispatch('pointerdown', { pointerType: 'touch' });
    expect(p.isOpen).toBe(true);
    (document as unknown as FakeElement).dispatch('pointerdown', { target: new FakeElement() });
    expect(p.isOpen).toBe(false);
  });

  it('opens to twice its resting cap unless told otherwise, and on keyboard focus', () => {
    const { p, host, canvas } = make({ opens: 'use' });
    canvas.dispatch('focusin', { bubbles: true });
    expect(p.isOpen).toBe(true);
    expect(host.style.maxHeight).toBe('200px');
  });

  it('by default opens only when the spine or a proposal moves across threads', () => {
    const { p, canvas } = make({ cap: 400 });
    const v = p.view, s = v.simplified;
    canvas.dispatch('pointerenter');
    canvas.dispatch('focusin', { bubbles: true });
    canvas.dispatch('pointerup', { bubbles: true });
    canvas.dispatch('wheel', { bubbles: true });
    // Setting the depth along the spine moves nothing across.
    v.focusOn(s.effParent[v.spine]!);
    expect(p.isOpen).toBe(false);
    v.move('next');
    expect(v.navigator.proposal).toBeGreaterThanOrEqual(0);
    expect(p.isOpen).toBe(true);
  });

  it('opens for a moment after a change made elsewhere', async () => {
    const { p, settings } = make();
    navList(new FakeElement() as unknown as HTMLElement, options, { memory: settings }).focusOn(ix('v/layout/bend/1'));
    await Promise.resolve();
    expect(p.isOpen).toBe(true);
    vi.advanceTimersByTime(800);
    expect(p.isOpen).toBe(false);
  });

  it('closes after a change made elsewhere though a click left it focused', async () => {
    const { p, settings, canvas } = make({ cap: 400 });
    // Clicked, and left: the canvas keeps the keyboard focus.
    canvas.dispatch('pointerenter');
    canvas.dispatch('focusin', { bubbles: true });
    canvas.dispatch('pointerleave');
    navList(new FakeElement() as unknown as HTMLElement, options, { memory: settings }).focusOn(ix('v/layout/bend/1'));
    await Promise.resolve();
    expect(p.isOpen).toBe(true);
    vi.advanceTimersByTime(800);
    expect(p.isOpen).toBe(false);
  });

  it('leaves its slot as it found it on destroy', () => {
    const { p, slot } = make();
    p.destroy();
    expect(slot.childCount).toBe(0);
    expect(slot.style.height ?? '').toBe('');
  });
});
