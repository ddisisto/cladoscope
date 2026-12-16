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
import { BRANCH } from '../../src/view/place.js';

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
  level: { opts: { orientation: 'down', draw: { turn: { tips: 'level' }, fit: 'fixed' }, label: (i) => `${i}\nline` } },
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

describe('a label’s own style', () => {
  // The right scene, one tip and one fork styled; the boxes, the fonts drawn in, and the room left past the tips.
  async function styled(style?: CladoscopeOptions<GenNode>['labelStyle']) {
    const fonts = new Map<string, string>();
    const v = makeView(tree, { order: 'insertion', duration: 0, orientation: 'right', draw: { fit: 'fixed' }, label: (i) => `n${i}`, ...(style ? { labelStyle: style } : {}) });
    const ctx = (v.view as unknown as { ctx: CanvasRenderingContext2D }).ctx;
    ctx.fillText = function (this: CanvasRenderingContext2D, t: string) {
      fonts.set(t, String(this.font));
    };
    v.view.focusOn(deep);
    await settle();
    (v.view as unknown as { kick(): void }).kick();
    vi.advanceTimersByTime(16);
    const bs = (v.view as unknown as { labelBoxes: LabelBox[] }).labelBoxes.map((b) => ({ ...b }));
    const end = v.view.lane(deep)!.end;
    return { bs, fonts, end, reach: (v.view as unknown as { labelReach(): number }).labelReach() };
  }

  it('sizes and weights a node’s labels, its gaps and room with them', async () => {
    const plain = await styled();
    // The run's end, which always shows, and the fork with the most room beside its branch.
    const tip = plain.bs.find((b) => b.node === deep)!, fork = plain.bs.find((b) => b.node === 1)!;
    const big = await styled((i) => (i === tip.node ? { size: 2, weight: 800 } : i === fork.node ? { size: 1.5 } : null));
    const at = (bs: LabelBox[], n: number) => bs.find((b) => b.node === n)!;
    // Twice the tip label: its box, and its gap past the tip, 7 px in em, so 14.
    const t0 = at(plain.bs, tip.node), t1 = at(big.bs, tip.node);
    expect([t1.y1 - t1.y0, t1.x1 - t1.x0]).toEqual([26, 2 * (t0.x1 - t0.x0)]);
    expect(Math.hypot(t0.x - plain.end[0], t0.y - plain.end[1])).toBeCloseTo(7, 1);
    expect(Math.hypot(t1.x - big.end[0], t1.y - big.end[1])).toBeCloseTo(14, 1);
    expect(big.fonts.get(`n${tip.node}`)).toMatch(/^800 22px /);
    expect(plain.fonts.get(`n${tip.node}`)).toMatch(/^600 11px /);
    // The fork's branch label half again as large.
    const f1 = at(big.bs, fork.node);
    expect(f1.y1 - f1.y0).toBe(16.5);
    expect(big.fonts.get(`n${fork.node}`)).toMatch(/^16\.5px /);
    // Every other label the same size.
    for (const b of plain.bs) if (b.node !== tip.node && b.node !== fork.node) expect(at(big.bs, b.node).y1 - at(big.bs, b.node).y0).toBe(b.y1 - b.y0);
    // Room past the tips for the larger label: twice its own reach, gap and all, and the margin's 6 px.
    expect(big.reach).toBe(Math.min(2 * (7 + t0.x1 - t0.x0) + 6, 200));
  });
});

describe('a folded fork’s label', () => {
  it('shows once, at its tip, never again on its line as a branch label', async () => {
    const v = makeView(tree, { order: 'insertion', duration: 0, orientation: 'right', interest: { volume: -12 }, label: (i) => `n${i}` });
    v.view.focusOn(deep);
    await settle();
    (v.view as unknown as { kick(): void }).kick();
    vi.advanceTimersByTime(16);
    const bs = (v.view as unknown as { labelBoxes: LabelBox[] }).labelBoxes;
    const folded = bs.filter((b) => !tree.isLeaf(b.node) && bs.some((o) => o !== b && o.node === b.node));
    // Some folded forks are labelled at all, so the test reaches them.
    expect(bs.some((b) => !tree.isLeaf(b.node) && b.y1 - b.y0 === 13)).toBe(true);
    expect(folded.map((b) => b.node)).toEqual([]);
  });
});

describe('label sizes from a level', () => {
  // A menu of five values at lengths 1, 1, 1, 2^1.5 and 2^-1.5, and a fork of three; each node's tip label's height.
  type D = { name: string; length?: number; children?: D[] };
  const menu = fromHierarchy<D>(
    { name: 'r', children: [{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'long', length: Math.pow(2, 1.5) }, { name: 'short', length: Math.pow(2, -1.5) }, { name: 'f', children: [{ name: 'f1' }, { name: 'f2' }, { name: 'f3' }] }] },
    { key: (d) => d.name, length: (d) => d.length },
  );
  async function heights(opts: Partial<CladoscopeOptions<D>>) {
    const { view } = makeView(menu, { orientation: 'right', duration: 0, label: (i) => String(menu.key(i)), draw: { fit: 'fixed', ...opts.draw }, ...opts }, { width: 400, height: 400 });
    await settle();
    (view as unknown as { kick(): void }).kick();
    vi.advanceTimersByTime(16);
    const h: Record<string, number> = {};
    for (const b of (view as unknown as { labelBoxes: LabelBox[] }).labelBoxes) h[String(menu.key(b.node))] ??= b.y1 - b.y0;
    return h;
  }
  const up = 13 * (1 + 2.5 / 10.5), down = 13 * (1 - 2.5 / 10.5);

  it('sizes by length against the median, a tier each way, and leaves the rest as they were', async () => {
    const h = await heights({ draw: { labelSize: 'length' } });
    expect([h.a, h.long, h.short, h.f1]).toEqual([13, up, down, 13]);
    expect(await heights({})).toMatchObject({ a: 13, long: 13, short: 13 });
  });

  it('sizes by tips below, and by a level from labelLevel; a size from labelStyle wins', async () => {
    // The fork of three tips is louder than the single tips (median 1): 9.5 dB, a tier up. Its branch label is 11 px.
    expect((await heights({ draw: { labelSize: 'tips' } })).f).toBeCloseTo(11 * (1 + 2.5 / 10.5));
    const h = await heights({ draw: { labelSize: 'level' }, labelLevel: (i) => (menu.key(i) === 'b' || menu.key(i) === 'c' ? 100 : 1), labelStyle: (i) => (menu.key(i) === 'c' ? { size: 1 } : null) });
    expect([h.a, h.b, h.c]).toEqual([13, 13 * (18 / 10.5), 13]);
  });
});

describe('a placement from labelStyle', () => {
  it('hangs a tip label where it says, and a branch label on the side it says', async () => {
    const tipOf = (bs: LabelBox[], n: number) => bs.find((b) => b.node === n)!;
    const plain = await boxes(SCENES.right!.opts);
    // The run's end, and fork 1's branch label, on its roomier, lower side by default.
    const fork = tipOf(plain, 1);
    const half = { along: 0.5, gap: 0, across: 'higher', off: 1 } as const;
    const placed = await boxes({ ...SCENES.right!.opts, labelStyle: (i) => (i === deep ? { placement: half } : i === 1 ? { placement: { ...BRANCH, across: 'higher' } } : null) });
    const v = makeView(tree, { order: 'insertion', duration: 0, orientation: 'right', label: (i) => `n${i}`, draw: { fit: 'fixed' } });
    v.view.focusOn(deep);
    await settle();
    const lane = v.view.lane(deep)!;
    // Halfway along the run's end's branch (right: along x), beside it towards higher slots (down), 1 em (11 px) off.
    const t = tipOf(placed, deep);
    expect(t.x).toBeCloseTo((lane.start[0] + lane.end[0]) / 2, 0);
    expect(t.y - lane.start[1]).toBeCloseTo(11, 0);
    // Fork 1's branch label crosses its line to the other side.
    const f = tipOf(placed, 1);
    expect(Math.sign(f.y - v.view.lane(1)!.start[1])).toBe(-Math.sign(fork.y - v.view.lane(1)!.start[1]));
  });
});

describe('pointing at a label', () => {
  const draw = async (v: Made) => {
    (v.view as unknown as { kick(): void }).kick();
    vi.advanceTimersByTime(16);
    return (v.view as unknown as { labelBoxes: LabelBox[] }).labelBoxes.map((b) => ({ ...b }));
  };
  // A box's middle on the canvas.
  const middle = (b: LabelBox): [number, number] => {
    const u = (b.x0 + b.x1) / 2, w = (b.y0 + b.y1) / 2, cos = Math.cos(b.angle), sin = Math.sin(b.angle);
    return [b.x + u * cos - w * sin, b.y + u * sin + w * cos];
  };

  it('redraws a branch label on its line where it is, compact, not beside it as well', async () => {
    const v = makeView(tree, { order: 'insertion', duration: 0, orientation: 'right', trails: 1000, label: (i) => `n${i}`, draw: { fit: 'compact' } });
    v.view.focusOn(deep);
    await settle();
    // A fork whose branch label sits on its line.
    const before = await draw(v), lanes = (i: number) => v.view.lane(i)!;
    const on = before.find((b) => !tree.isLeaf(b.node) && Math.abs(middle(b)[1] - lanes(b.node).start[1]) < 1)!;
    expect(on).toBeDefined();
    pointer.move(v.canvas, middle(on));
    const after = (await draw(v)).filter((b) => b.node === on.node);
    // Its label and the trail's over it, in one place.
    expect(after.length).toBe(2);
    expect(after[1]!.x).toBeCloseTo(after[0]!.x, 3);
    expect(after[1]!.y).toBeCloseTo(after[0]!.y, 3);
  });

  it('lands at the pointer’s depth along the label’s branch, with midBranch', async () => {
    const v = makeView(tree, { order: 'insertion', duration: 0, orientation: 'right', midBranch: true, label: (i) => `n${i}`, draw: { fit: 'fixed' } });
    await settle();
    // Fork 1's branch label, beside its long branch, clicked at its far end.
    const b = (await draw(v)).find((b) => b.node === 1)!, [, y] = middle(b);
    pointer.click(v.canvas, [b.x + b.x1 - 1, y]);
    const fork = tree.parent(1);
    expect(v.view.focus).toBe(1);
    // Past where the label starts, short of the node.
    expect(v.view.navigator.focusDistance).toBeGreaterThan(tree.distance(fork) + 0.1 * tree.length(1));
    expect(v.view.navigator.focusDistance).toBeLessThan(tree.distance(1));
  });
});

describe('label sizes from the data', () => {
  it('keep a node’s size as the interest cut moves', async () => {
    const v = makeView(tree, { order: 'insertion', duration: 0, orientation: 'right', interest: { volume: -12 }, label: (i) => `n${i}`, draw: { labelSize: 'length' } });
    await settle();
    const size = (i: number) => (v.view as unknown as { styleOf(i: number): { size?: number } | null }).styleOf(i)?.size ?? 1;
    const all = () => Array.from({ length: tree.size }, (_, i) => size(i));
    const was = all();
    v.view.focusOn(deep);
    await settle();
    expect(all()).toEqual(was);
  });
});

describe('pointing at a wrapped branch label', () => {
  it('redraws it wrapped, over itself', async () => {
    const v = makeView(tree, { ...SCENES.auto!.opts, order: 'insertion', duration: 0, trails: 1000 } as Opts);
    v.view.focusOn(deep);
    await settle();
    const draw = () => {
      (v.view as unknown as { kick(): void }).kick();
      vi.advanceTimersByTime(16);
      return (v.view as unknown as { labelBoxes: LabelBox[] }).labelBoxes.map((b) => ({ ...b }));
    };
    // Fork 1's name, wrapped onto two lines beside its branch.
    const label = draw().find((b) => b.node === 1)!;
    expect(label.y1 - label.y0).toBeGreaterThan(20);
    pointer.move(v.canvas, [label.x + 4, label.y]);
    const both = draw().filter((b) => b.node === 1);
    expect(both.length).toBe(2);
    expect(both[1]).toEqual(both[0]);
  });
});

describe('the label pointed at, with the ghost', () => {
  it('follows the pointer along its branch, painted only there, its target left in its place', async () => {
    const v = makeView(tree, { order: 'insertion', duration: 0, orientation: 'right', ghost: true, label: (i) => `n${i}`, draw: { fit: 'fixed' } });
    await settle();
    // Each text painted, from where its label was translated to, and how strongly.
    const ctx = (v.view as unknown as { ctx: Record<string, unknown> }).ctx;
    let painted: { text: string; x: number; y: number; alpha: number }[] = [], at = [0, 0];
    ctx.translate = (x: number, y: number) => (at = [x, y]);
    ctx.fillText = (text: string) => painted.push({ text, x: at[0]!, y: at[1]!, alpha: ctx.globalAlpha as number });
    const draw = () => {
      painted = [];
      (v.view as unknown as { kick(): void }).kick();
      vi.advanceTimersByTime(16);
      return (v.view as unknown as { labelBoxes: LabelBox[] }).labelBoxes.map((b) => ({ ...b }));
    };
    // Fork 1's branch label, from its fork; pointed at on its line, most of the way to its node.
    const box = draw().find((b) => b.node === 1)!, lane = v.view.lane(1)!;
    const p: [number, number] = [lane.start[0] + 0.8 * (lane.end[0] - lane.start[0]), lane.start[1]];
    pointer.move(v.canvas, p);
    const boxes = draw(), shown = painted.filter((t) => t.text === 'n1' && t.alpha !== 0);
    expect(shown.length).toBe(1);
    // Just past the pointer, beside the line, not back at the fork.
    expect(Math.hypot(shown[0]!.x - p[0], shown[0]!.y - p[1])).toBeLessThan(15);
    expect(boxes.filter((b) => b.node === 1)).toEqual([box]);
  });
});

describe('turned labels', () => {
  async function drawn(opts: Opts) {
    const v = makeView(tree, { order: 'insertion', duration: 0, label: (i) => `n${i}`, ...opts });
    v.view.focusOn(deep);
    await settle();
    (v.view as unknown as { kick(): void }).kick();
    vi.advanceTimersByTime(16);
    return { v, bs: (v.view as unknown as { labelBoxes: LabelBox[] }).labelBoxes.map((b) => ({ ...b })) };
  }

  it('puts a branch label across, just before its children’s bar and centred on it, a heading over them', async () => {
    const { v, bs } = await drawn({ orientation: 'down', draw: { turn: { branches: 'across' } } });
    const forks = bs.filter((b) => !tree.isLeaf(b.node) && Math.abs(b.angle) < 1e-9);
    expect(forks.length).toBeGreaterThan(2);
    for (const b of forks) {
      const bar = v.view.lane(b.node)!.end[1], xs = tree.children(b.node).map((k) => v.view.lane(k)!.start[0]);
      // Above the bar, ending the gap short of it, and over the span of its children.
      expect(bar - (b.y + b.y1)).toBeCloseTo(4, 6);
      expect(b.x).toBeGreaterThanOrEqual(Math.min(...xs) - 1e-6);
      expect(b.x).toBeLessThanOrEqual(Math.max(...xs) + 1e-6);
    }
  });

  it('turns tip labels across their branches, standing past the tip, centred on the line', async () => {
    const row = fromHierarchy<{ name: string; children?: { name: string }[] }>({ name: 'r', children: ['a', 'b', 'c', 'd'].map((name) => ({ name })) }, { key: (d) => d.name });
    const { view } = makeView(row, { orientation: 'right', duration: 0, label: (i) => String(row.key(i)), draw: { turn: { tips: 'across' }, fit: 'fixed' } }, { width: 400, height: 400 });
    await settle();
    (view as unknown as { kick(): void }).kick();
    vi.advanceTimersByTime(16);
    const tips = (view as unknown as { labelBoxes: LabelBox[] }).labelBoxes.filter((b) => row.isLeaf(b.node));
    expect(tips.length).toBe(4);
    for (const b of tips) {
      const end = view.lane(b.node)!.end;
      expect(b.angle).toBeCloseTo(Math.PI / 2, 9);
      // Centred on the line, the text's height past the tip after its gap.
      expect(b.y).toBeCloseTo(end[1], 6);
      expect(b.x - end[0]).toBeGreaterThan(7);
    }
  });
});
