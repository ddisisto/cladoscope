import { describe, expect, it } from 'vitest';
import { fitAll, fitRegion, lerpCamera, maxRatio, projectionFor, type Frame, type Shape } from '../../src/view/camera.js';
import { depthTicks, niceStep, topClades } from '../../src/view/helpers.js';
import { orderTree } from '../../src/model/order.js';
import { generate } from '../fixtures/generators.js';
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

describe('fitRegion and projectionFor', () => {
  it('fits a sub-region of a strip to the frame', () => {
    const s = shape(), cam = fitRegion(frame, s, { u0: 10, u1: 20, v0: 1, v1: 2 }), p = projectionFor(cam, s);
    expect(p.point(10, 1)).toEqual([50, 30]);
    const q = p.point(20, 2);
    expect(q[0]).toBeCloseTo(650, 9);
    expect(q[1]).toBeCloseTo(430, 9);
  });

  it('keeps a requested ratio when bent', () => {
    const s = shape({ bend: 0.5 }), cam = fitRegion(frame, s, { u0: 10, u1: 20, v0: 1, v1: 2 }, 0.3);
    expect(cam.depthScale / cam.slotScale).toBeCloseTo(0.3, 12);
  });

  it('limits the depth scale so a camera cannot fold the shape', () => {
    const s = shape({ bend: 1 });
    const p = projectionFor({ slotScale: 5, depthScale: 1e6, x: 0, y: 0 }, s);
    expect(p.valid).toBe(true);
    expect(maxRatio(shape())).toBe(Infinity);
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
