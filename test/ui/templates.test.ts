import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Memory } from '../../src/nav/memory.js';
import { dial, navList } from '../../src/ui/templates.js';
import { optionDefaults, optionsTree } from '../../src/ui/options.js';
import { FakeElement, settle, useFakeDom } from '../view/dom.js';

beforeEach(useFakeDom);

const options = optionsTree('v');
const ix = (k: string) => options.indexOf(k);

describe('navList', () => {
  it('shows an options tree as a menu that writes the settings', () => {
    const settings = new Memory(optionDefaults(options));
    const view = navList(new FakeElement() as unknown as HTMLElement, options, settings, { order: 'insertion' });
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
    const d = dial(frame as unknown as HTMLElement, options, 'v/layout/bend', settings, look);
    return { d, settings, frame, canvas: d.view.canvas as unknown as FakeElement, host: () => d.view.container as unknown as FakeElement };
  };

  it('turns under its window: several times its height, centred on it and clipped to it', () => {
    const { d } = make(), hs = d.view.container.style;
    expect([hs.top, hs.height]).toEqual(['-120px', '300px']);
    expect(hs.clipPath).toBe('inset(120px 0 round 0px)');
    d.open();
    expect(hs.clipPath).toBe('inset(0 round 0px)');
  });

  it("engages just past the fork, where every value crosses, so nothing moves; and parks on leaving", async () => {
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
    expect(view.focus).toBe(s.root);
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

  it('follows a choice made elsewhere while parked', async () => {
    const { d, settings } = make();
    settings.set('v/layout/bend', 'v/layout/bend/1');
    await settle();
    expect(d.view.spine).toBe(ix('v/layout/bend/1'));
  });

  it('opens out when its value moves, and closes after a moment unless the pointer is on it', async () => {
    const { d, settings, canvas } = make(), hs = d.view.container.style;
    settings.set('v/layout/bend', 'v/layout/bend/1');
    await Promise.resolve();
    expect(hs.clipPath).toBe('inset(0 round 0px)');
    vi.advanceTimersByTime(800);
    expect(hs.clipPath).toBe('inset(120px 0 round 0px)');
    canvas.dispatch('pointerenter');
    d.view.focusOn(ix('v/layout/bend/0.5'));
    vi.advanceTimersByTime(800);
    expect(hs.clipPath).toBe('inset(0 round 0px)');
    canvas.dispatch('pointerleave');
    expect(hs.clipPath).toBe('inset(120px 0 round 0px)');
  });

  it('leaves its window as it found it on destroy', () => {
    const { d, frame } = make();
    expect(frame.childCount).toBe(1);
    d.destroy();
    expect(frame.childCount).toBe(0);
  });
});
