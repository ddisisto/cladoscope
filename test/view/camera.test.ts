import { describe, expect, it } from 'vitest';
import { fillSpine, fitAll, fitRegion, lerpCamera, maxRatio, projectionFor, spineAnchored, zoomAbout, zoomOutFor, type Frame, type Shape } from '../../src/view/camera.js';
import { depthTicks, gridTicks, niceStep, topClades } from '../../src/view/helpers.js';
import { orderTree } from '../../src/model/order.js';
import { generate } from '../fixtures/generators.js';
import { cladeWarp, fisheyeWarp } from '../../src/layout/warp.js';
import type { Orientation } from '../../src/layout/projection.js';

const frame: Frame = { left: 50, top: 30, width: 600, height: 400 };
const shape = (o: Partial<Shape> = {}): Shape => ({ orientation: 'down', bend: 0, width: 120, depth: 3, centre: 40.5, ...o });

// Screen bounding box of the whole layout under a camera.
function screenBox(s: Shape, cam = fitAll(frame, s)) {
  const p = projectionFor(cam, s);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let k = 0; k <= 400; k++) {
    for (const v of [0, s.depth]) {
      const [x, y] = p.point((s.width * k) / 400, v);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  return { x0, x1, y0, y1, p };
}

describe('fitAll', () => {
  it.each(['down', 'up', 'right', 'left'] as Orientation[])('fills the frame on both axes for a strip, %s', (orientation) => {
    const b = screenBox(shape({ orientation }));
    expect(b.x0).toBeCloseTo(50, 6);
    expect(b.x1).toBeCloseTo(650, 6);
    expect(b.y0).toBeCloseTo(30, 6);
    expect(b.y1).toBeCloseTo(430, 6);
  });

  it.each([0.25, 0.5, 0.75, 1])('fits a bent shape inside the frame without folding, bend %s', (bend) => {
    for (const orientation of ['down', 'right'] as Orientation[]) {
      const b = screenBox(shape({ bend, orientation }));
      expect(b.p.valid).toBe(true);
      expect(b.x0).toBeGreaterThanOrEqual(50 - 1e-6);
      expect(b.x1).toBeLessThanOrEqual(650 + 1e-6);
      expect(b.y0).toBeGreaterThanOrEqual(30 - 1e-6);
      expect(b.y1).toBeLessThanOrEqual(430 + 1e-6);
      // touches the frame on at least one axis
      expect(Math.max(b.x1 - b.x0 - 600, b.y1 - b.y0 - 400)).toBeCloseTo(0, 1);
    }
  });

  it('makes a round circle with a hole at bend 1', () => {
    const s = shape({ bend: 1 }), p = projectionFor(fitAll(frame, s), s);
    expect(p.rootRadius / p.tipRadius).toBeCloseTo(0.06, 9);
    expect(2 * p.tipRadius).toBeCloseTo(400, 4);
  });

  it('keeps the spine column at its strip position when straight, whatever the centre', () => {
    const a = projectionFor(fitAll(frame, shape()), shape({ centre: 10 }));
    const b = projectionFor(fitAll(frame, shape()), shape({ centre: 100 }));
    expect(a.point(37, 1)).toEqual(b.point(37, 1));
  });

  it('turns a closed circle to put the spine at the same spoke', () => {
    const cam = fitAll(frame, shape({ bend: 1 }));
    const a = projectionFor(cam, shape({ bend: 1, centre: 10 })).point(10, 3);
    const b = projectionFor(cam, shape({ bend: 1, centre: 100 })).point(100, 3);
    expect(a[0]).toBeCloseTo(b[0], 9);
    expect(a[1]).toBeCloseTo(b[1], 9);
  });
});

describe('spine anchor', () => {
  const spineAt = 0.5;
  const fit = (s: Shape, at = spineAt) => fitAll(frame, s, { spineAt: at });
  // Screen position of the spine column at distance v.
  const spinePoint = (s: Shape, cam = fit(s), v = 0) => projectionFor(cam, s, 'spine').point(s.centre, v);

  it.each(['down', 'up', 'right', 'left'] as Orientation[])('keeps the spine at the frame centre for every bend and spine, %s', (orientation) => {
    for (const bend of [0, 0.3, 0.7, 1]) {
      for (const centre of [0.5, 40.5, 119.5]) {
        const s = shape({ orientation, bend, centre }), [x, y] = spinePoint(s);
        const vertical = orientation === 'down' || orientation === 'up';
        expect(vertical ? x : y).toBeCloseTo(vertical ? 350 : 230, 9);
      }
    }
  });

  it('places the spine at the given fraction', () => {
    const [x] = spinePoint(shape({ centre: 10 }), fit(shape({ centre: 10 }), 0.3));
    expect(x).toBeCloseTo(50 + 0.3 * 600, 9);
  });

  it('does not change the scale or position when the spine moves', () => {
    for (const bend of [0, 0.4, 1]) {
      const a = fit(shape({ bend, centre: 3.5 })), b = fit(shape({ bend, centre: 90.5 }));
      expect(a).toEqual(b);
    }
  });

  it('fits the depth exactly and the whole width to the frame width, in a strip', () => {
    const s = shape({ centre: 30.5 }), cam = fit(s), p = projectionFor(cam, s, 'spine');
    expect(cam.slotScale).toBeCloseTo(600 / 120, 9);
    expect(p.point(30.5, 0)[1]).toBeCloseTo(30, 9);
    expect(p.point(30.5, 3)[1]).toBeCloseTo(430, 9);
  });

  it('fits a whole closed circle with the spine in the middle', () => {
    const s = shape({ bend: 1, centre: 77.5 }), p = projectionFor(fit(s), s, 'spine');
    // the seam gap faces away from a spine in the middle, so the circle's box is a hair short of round
    expect(2 * p.tipRadius).toBeCloseTo(400, 0);
    // the circle's centre sits on the spine's line, in the middle of the frame
    const [x, y] = p.point(s.centre, 0), [, yt] = p.point(s.centre, s.depth);
    expect(x).toBeCloseTo(350, 9);
    expect(y - p.rootRadius).toBeCloseTo(230, 0);
    expect(yt - (y - p.rootRadius)).toBeCloseTo(p.tipRadius, 9);
  });

  it('fits a region with the spine held in place, on either side', () => {
    for (const bend of [0, 0.5]) {
      const s = shape({ bend, centre: 15 }), region = { u0: 10, u1: 30, v0: 1, v1: 2 };
      const cam = fitRegion(frame, s, region, { spineAt: 0.5 }), p = projectionFor(cam, s, 'spine');
      expect(p.point(15, 1.5)[0]).toBeCloseTo(350, 9);
      // the far side (15 slots right of the spine) reaches the frame edge; the near side fits
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let k = 0; k <= 200; k++) {
        for (const v of [1, 2]) {
          const [x, y] = p.point(10 + (20 * k) / 200, v);
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
      }
      expect(x0).toBeGreaterThanOrEqual(50 - 1e-6);
      expect(x1).toBeLessThanOrEqual(650 + 1e-6);
      expect(y0).toBeGreaterThanOrEqual(30 - 1e-6);
      expect(y1).toBeLessThanOrEqual(430 + 1e-6);
      // something binds: an edge of the frame along the leaf axis, or its full depth
      expect(Math.min(650 - x1, x0 - 50, 400 - (y1 - y0))).toBeCloseTo(0, 4);
      if (bend === 0) {
        expect(y0).toBeCloseTo(30, 9);
        expect(y1).toBeCloseTo(430, 9);
      }
    }
  });
});

describe('fill anchor', () => {
  // Leaf-axis screen extent of a strip under a spine-anchored camera.
  const extent = (s: Shape, cam: ReturnType<typeof fitAll>) => {
    const p = projectionFor(cam, s, 'fill'), [a] = p.point(0, 0), [b] = p.point(s.width, 0);
    return [Math.min(a, b), Math.max(a, b)] as const;
  };
  const cam = (k: number) => ({ slotScale: k, depthScale: 100, x: 0, y: 30 });

  it('keeps the spine in the middle, moving out near the ends so the strip covers the frame', () => {
    // 1200px of strip in a 600px frame from 50 to 650, with its middle at 350.
    const at = (centre: number) => fillSpine(cam(10), frame, shape({ centre })).x;
    expect([at(60), at(5), at(118)]).toEqual([350, 100, 630]);
    expect(extent(shape({ centre: 5 }), fillSpine(cam(10), frame, shape({ centre: 5 })))).toEqual([50, 1250]);
    expect(extent(shape({ centre: 118 }), fillSpine(cam(10), frame, shape({ centre: 118 })))[1]).toBe(650);
  });

  it('keeps a strip that fits still, centred in the frame', () => {
    for (const k of [5, 2])
      for (const centre of [0.5, 40, 119.5]) {
        const [lo, hi] = extent(shape({ centre }), fillSpine(cam(k), frame, shape({ centre })));
        expect(lo + hi).toBeCloseTo(700, 9);
      }
    // A free fit of the whole strip, anchored at the spine, already fills the frame exactly.
    for (const centre of [3, 60, 117]) {
      const s = shape({ centre }), c = spineAnchored(fitAll(frame, s), s);
      expect(fillSpine(c, frame, s).x).toBeCloseTo(c.x, 9);
    }
  });

  it('works along the y axis, and widens the strip by the spine band', () => {
    const s = shape({ orientation: 'right', centre: 5 });
    expect(fillSpine(cam(10), frame, s).y).toBe(80);
    expect(fillSpine(cam(10), frame, shape({ centre: 5, spineGap: 40 })).x).toBe(120);
  });
});

describe('fitRegion and projectionFor', () => {
  it('fits a sub-region of a strip to the frame', () => {
    const s = shape(), cam = fitRegion(frame, s, { u0: 10, u1: 20, v0: 1, v1: 2 }), p = projectionFor(cam, s);
    expect(p.point(10, 1)).toEqual([50, 30]);
    const q = p.point(20, 2);
    expect(q[0]).toBeCloseTo(650, 9);
    expect(q[1]).toBeCloseTo(430, 9);
  });

  it('keeps a requested ratio when bent', () => {
    const s = shape({ bend: 0.5 }), cam = fitRegion(frame, s, { u0: 10, u1: 20, v0: 1, v1: 2 }, { ratio: 0.3 });
    expect(cam.depthScale / cam.slotScale).toBeCloseTo(0.3, 12);
  });

  it('limits the depth scale so a camera cannot fold the shape', () => {
    const s = shape({ bend: 1 });
    const p = projectionFor({ slotScale: 5, depthScale: 1e6, x: 0, y: 0 }, s);
    expect(p.valid).toBe(true);
    expect(maxRatio(shape())).toBe(Infinity);
  });

  it('fits a region through lens stretches, and fits everything the same as without them', () => {
    const warpU = fisheyeWarp(0, 120, 60, 4), warpV = fisheyeWarp(0, 3, 1, 2), s = shape({ warpU, warpV });
    const cam = fitRegion(frame, s, { u0: 55, u1: 65, v0: 0.5, v1: 1.5 }), p = projectionFor(cam, s);
    const a = p.point(55, 0.5), b = p.point(65, 1.5);
    expect(a[0]).toBeCloseTo(50, 9);
    expect(a[1]).toBeCloseTo(30, 9);
    expect(b[0]).toBeCloseTo(650, 9);
    expect(b[1]).toBeCloseTo(430, 9);
    for (const bend of [0, 1]) {
      for (const spineAt of [undefined, 0.5]) {
        const opts = spineAt === undefined ? {} : { spineAt };
        expect(fitAll(frame, shape({ bend, warpU, warpV }), opts)).toEqual(fitAll(frame, shape({ bend, centre: warpU.map(40.5) }), opts));
      }
    }
  });

  it('fits beside a spine band', () => {
    for (const bend of [0, 1]) {
      for (const spineAt of [undefined, 0.5]) {
        const opts = spineAt === undefined ? {} : { spineAt }, s = shape({ bend, spineGap: 100 });
        const narrow = { ...frame, left: frame.left + 50, width: frame.width - 100 };
        expect(fitAll(frame, s, opts)).toEqual(fitAll(narrow, shape({ bend }), opts));
      }
    }
  });

  it('interpolates cameras', () => {
    expect(lerpCamera({ slotScale: 1, depthScale: 2, x: 0, y: 10 }, { slotScale: 3, depthScale: 4, x: 10, y: 20 }, 0.5)).toEqual({ slotScale: 2, depthScale: 3, x: 5, y: 15 });
  });
});

describe('helpers', () => {
  it('picks nice steps', () => {
    expect([0.013, 0.03, 0.06, 0.9, 2.4, 40].map(niceStep)).toEqual([0.01, 0.02, 0.05, 1, 2, 50]);
  });

  it('spaces ticks by pixels', () => {
    expect(depthTicks(0, 1, 260)).toEqual({ values: [0, 0.2, 0.4, 0.6, 0.8, 1], digits: 1 });
    expect(depthTicks(0.31, 0.5, 1000).values.map((v) => +v.toFixed(3))).toEqual([0.35, 0.4, 0.45, 0.5]);
    expect(depthTicks(1, 1, 100).values).toEqual([]);
  });

  it('puts grid lines and labels on multiples of the spacing, thinned by pixels', () => {
    // 0.25 apart at 100 px per unit: lines every 25 px, labels every 2nd line (50 px is under 52, so every 5th).
    let g = gridTicks(0, 2, 0.25, 100);
    expect(g.lines).toEqual([0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]);
    expect(g.labels).toEqual([0, 1.25]);
    // At 10 px per unit, lines 2.5 px apart thin to every 5th step (12.5 px), labels to every 25th (62.5 px).
    g = gridTicks(0, 20, 0.25, 10);
    expect(g.lines.slice(0, 3)).toEqual([0, 1.25, 2.5]);
    expect(g.labels).toEqual([0, 6.25, 12.5, 18.75]);
    expect(g.format(3 * 0.819)).toBe('2.457');
    expect(gridTicks(0, 1, 0, 100).lines).toEqual([]);
  });

  it('thins ticks by the local scale through a lens', () => {
    const w = cladeWarp(0, 10, [[4, 5], [1, 8]], 8), at = (v: number) => w.map(v) * 60;
    const gaps = (vs: number[]) => vs.slice(1).map((v, i) => at(v) - at(vs[i]!));
    const inBand = (vs: number[]) => vs.filter((v) => v > 4 && v < 5).length;
    const d = depthTicks(0, 10, 60, 52, w);
    expect(Math.min(...gaps(d.values))).toBeGreaterThanOrEqual(26);
    expect(inBand(d.values)).toBeGreaterThan(3);
    expect(d.values).toContain(10);
    expect(d.digits).toBe(1);
    const g = gridTicks(0, 10, 0.05, 60, 8, 52, w);
    expect(Math.min(...gaps(g.labels))).toBeGreaterThanOrEqual(26);
    // The band is magnified 8 times as much as its surroundings, so its lines are several times denser.
    expect(inBand(g.lines)).toBeGreaterThan(4 * g.lines.filter((v) => v > 2 && v < 3).length);
    for (const v of g.labels) expect(g.lines).toContain(v);
    // A band squeezed between two coarse ticks still gets its own.
    const narrow = cladeWarp(0, 10, [[1, 2], [0.5, 4]], 30);
    expect(depthTicks(0, 10, 30, 52, narrow).values.filter((v) => v > 1 && v < 2).length).toBeGreaterThan(3);
  });

  it('colours the biggest clades and leaves the backbone uncoloured', () => {
    const t = generate('bd', 300, 2), ord = orderTree(t);
    const c = topClades(ord);
    const groups = new Set(c);
    expect(c[t.root]).toBe(-1);
    expect(groups.size).toBeGreaterThan(4);
    expect(Math.max(...c)).toBeLessThan(8);
    // every node in a group has its parent in the same group or on the backbone
    for (let i = 0; i < t.size; i++) if (c[i]! >= 0 && t.parent(i) >= 0) expect([c[i], -1]).toContain(c[t.parent(i)]);
  });

  it('does not split a node with too many children', () => {
    const t = generate('flat', 400, 1), c = topClades(orderTree(t));
    expect(new Set(c)).toEqual(new Set([-1]));
  });
});

describe('zooming out on the way', () => {
  const frame = { left: 10, top: 20, width: 200, height: 100 };

  it('zooms about a point that stays put', () => {
    const cam = { slotScale: 4, depthScale: 2, x: 50, y: 70 }, z = zoomAbout(cam, 110, 70, 0.5);
    expect(z).toEqual({ slotScale: 2, depthScale: 1, x: 80, y: 70 });
  });

  it('needs no zoom for a point in the frame, and just enough to bring one in', () => {
    expect(zoomOutFor(frame, 110, 70)).toBe(1);
    expect(zoomOutFor(frame, 200, 110)).toBe(1);
    // 900 px right of the centre, with 90 px of half-frame usable: a tenth.
    expect(zoomOutFor(frame, 1010, 70)).toBeCloseTo(0.1, 12);
    // Off on both axes: the tighter one wins.
    expect(zoomOutFor(frame, 290, 520)).toBeCloseTo(45 / 450, 12);
    const m = zoomOutFor(frame, -400, 70);
    expect(Math.abs(110 + (-400 - 110) * m - 110)).toBeCloseTo(90, 9);
  });
});
