// Where every kind of label is drawn, pinned before placement is rebuilt (labels.md, build step 4):
// each scene's label boxes as recorded for hit-testing, against a fixture captured from the
// drawing as it was (to capture afresh, print JSON.stringify(got) and rewrite placement.fixture.ts).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cladoscope, CladoscopeOptions } from '../../src/view/cladoscope.js';
import type { LabelBox } from '../../src/view/render.js';
import { fromHierarchy } from '../../src/model/build.js';
import { generate, type GenNode } from '../fixtures/generators.js';
import { makeView, onBranch, pointer, settle, useFakeDom, type FakeElement } from './dom.js';
import { PINNED } from './placement.fixture.js';

beforeEach(useFakeDom);

const tree = generate('bd', 24, 3);
type Opts = Partial<CladoscopeOptions<GenNode>>;
type Made = { view: Cladoscope<GenNode>; canvas: FakeElement };

// Each scene: options, and what to do once settled (the focus somewhere deep, so there's a run's end and a spine).
const ancestors = (i: number): number => (tree.parent(i) < 0 ? 0 : 1 + ancestors(tree.parent(i)));
let deep = 0;
for (let i = 0; i < tree.size; i++) if (ancestors(i) > ancestors(deep)) deep = i;
const SCENES: Record<string, { opts: Opts; then?: (v: Made) => void }> = {
  // The tree set's places, fixed so nothing gives way (as before the camera set, where they fit).
  right: { opts: { orientation: 'right', draw: { fit: 'fixed' } } },
  down: { opts: { orientation: 'down', draw: { fit: 'fixed' } } },
  level: { opts: { orientation: 'down', draw: { upright: true, fit: 'fixed' }, label: (i) => `${i}\nline` } },
  bent: { opts: { bend: 0.5, draw: { fit: 'fixed' } } },
  band: { opts: { orientation: 'right', spineWidth: 60, draw: { fit: 'fixed' } } },
  // Auto: branch labels with no room beside the line on it, long ones wrapped where there's room across.
  auto: { opts: { orientation: 'right', label: (i) => (i === 1 || i === 17 ? `fork ${i} with a name too long for its branch` : `n${i}`) } },
  // Over their branches, ending short of their tips, where they fit between the fork and the tip.
  compact: { opts: { orientation: 'right', draw: { fit: 'compact' } } },
  // Labels wider than the room the fit leaves past the tips (half the view), pulled back over their branches.
  edge: { opts: { orientation: 'right', label: (i) => `n${i} ${'x'.repeat(i % 3 ? 70 : 4)}` } },
  // A fork with no branch label shows its trail label beside its branch, halfway along.
  trail: {
    opts: { orientation: 'right', trails: 1000, draw: { labels: 'tips', fit: 'fixed' } },
    then: ({ view, canvas }) => pointer.move(canvas, onBranch(view, tree.parent(deep))),
  },
};

// A box's corners on the canvas.
function corners(b: LabelBox): [number, number][] {
  const cos = Math.cos(b.angle), sin = Math.sin(b.angle);
  return ([[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]] as const).map(([u, v]) => [b.x + u * cos - v * sin, b.y + u * sin + v * cos]);
}

async function boxes(opts: Opts, then?: (v: Made) => void): Promise<LabelBox[]> {
  const v = makeView(tree, { order: 'insertion', duration: 0, label: (i) => `n${i}`, ...opts });
  v.view.focusOn(deep);
  await settle();
  then?.(v);
  (v.view as unknown as { kick(): void }).kick();
  vi.advanceTimersByTime(16);
  return (v.view as unknown as { labelBoxes: LabelBox[] }).labelBoxes.map((b) => ({ ...b }));
}

describe('label placement, pinned', () => {
  it('draws every kind of label where it was', async () => {
    const got: Record<string, LabelBox[]> = {};
    for (const [name, s] of Object.entries(SCENES)) got[name] = await boxes(s.opts, s.then);
    const want = PINNED;
    for (const name of Object.keys(SCENES)) {
      const g = got[name]!, w = want[name]!;
      expect(g.length, name).toBe(w.length);
      expect(g.length, name).toBeGreaterThan(0);
      g.forEach((b, k) => {
        const a = w[k]!, where = `${name} #${k} (node ${a.node})`;
        expect(b.node, where).toBe(a.node);
        // The same rectangle on the canvas, however it's framed: each corner within half a pixel of
        // one of the pinned box's (gaps in em may move a label by a fraction of one).
        const want = corners(a);
        for (const [x, y] of corners(b)) expect(Math.min(...want.map(([u, v]) => Math.hypot(x - u, y - v))), where).toBeLessThanOrEqual(0.5);
      });
    }
  });
});

describe('the band label, as the fit gives way', () => {
  // The band scene panned along depth, so the band runs off the canvas's left edge: the band's
  // label (as tall as the band allows), where auto centres it in what shows and fixed halfway along the whole.
  const panned = (fit: 'auto' | 'fixed') =>
    boxes({ ...SCENES.band!.opts, draw: { fit } }, ({ canvas }) => {
      canvas.dispatch('pointerdown', { clientX: 200, clientY: 150, pointerId: 1, button: 0 });
      canvas.dispatch('pointermove', { clientX: 20, clientY: 150, pointerId: 1, button: 0 });
      canvas.dispatch('pointerup', { clientX: 20, clientY: 150, pointerId: 1, button: 0 });
      vi.advanceTimersByTime(3000);
    }).then((bs) => bs.filter((b) => b.y1 - b.y0 > 20));

  it('centres in the part on the canvas with auto, and halfway along the whole with fixed', async () => {
    const auto = await panned('auto'), fixed = await panned('fixed');
    const x = (bs: LabelBox[], node: number) => bs.find((b) => b.node === node)?.x;
    // A band mostly off the canvas: fixed's label off with it, auto's dropped, too little showing.
    const gone = fixed.find((b) => b.x < 0)!;
    expect(gone).toBeDefined();
    expect(x(auto, gone.node)).toBeUndefined();
    // One running off the edge: auto's centred in what shows, on from fixed's.
    const cut = fixed.find((b) => b.x > 0 && x(auto, b.node)! > b.x + 3);
    expect(cut, 'a band label centred in what shows').toBeDefined();
  });
});

describe('a tip label, as the fit gives way', () => {
  // Three tips, each lane a third of the view across: a long name in words, wider than the view.
  const three = fromHierarchy({ name: 'r', children: [{ name: 'a' }, { name: 'b', children: [{ name: 'b1' }, { name: 'b2' }] }] }, { key: (d) => d.name });
  const long = 'a name in many words, far too long for the view it is in';
  async function label(fit: 'auto' | 'fixed') {
    const { view } = makeView(three, { orientation: 'right', duration: 0, draw: { fit }, label: (i) => (three.key(i) === 'a' ? long : String(three.key(i))) });
    await settle();
    (view as unknown as { kick(): void }).kick();
    vi.advanceTimersByTime(16);
    return (view as unknown as { labelBoxes: LabelBox[] }).labelBoxes.find((b) => b.node === three.indexOf('a'))!;
  }

  it('wraps onto lines with auto where its lane has room across, and is cut short on one with fixed', async () => {
    const auto = await label('auto'), fixed = await label('fixed');
    expect(auto.y1 - auto.y0).toBeGreaterThan(2 * 13 - 1);
    expect(fixed.y1 - fixed.y0).toBe(13);
    // Both inside the 400 px canvas.
    for (const b of [auto, fixed]) expect(b.x + b.x1).toBeLessThanOrEqual(400);
  });
});
