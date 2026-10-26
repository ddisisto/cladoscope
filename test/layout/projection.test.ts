import { describe, expect, it } from 'vitest';
import { cladeWarp, fisheyeWarp } from '../../src/layout/warp.js';
import { Projection, circleDepthScale, type Orientation, type ProjectionParams } from '../../src/layout/projection.js';

const base: ProjectionParams = { slotScale: 10, depthScale: 50, width: 40, depth: 4, centre: 12.5, originX: 300, originY: 100 };
const ORIENTS: Orientation[] = ['down', 'up', 'right', 'left'];
// Screen direction of growing depth for each orientation.
const DEPTH_DIR: Record<Orientation, [number, number]> = { down: [0, 1], up: [0, -1], right: [1, 0], left: [-1, 0] };
const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

describe('Projection', () => {
  it.each([
    ['down', [320, 250]],
    ['up', [320, -50]],
    ['right', [450, 120]],
    ['left', [150, 120]],
  ] as const)('maps the strip linearly, %s', (orientation, expected) => {
    const p = new Projection({ ...base, orientation });
    expect(p.point(14.5, 3)).toEqual(expected);
    expect(p.point(12.5, 0)).toEqual([300, 100]);
    expect(p.steps(0, 40)).toBe(1);
    expect(p.outward(3)).toEqual(DEPTH_DIR[orientation]);
    expect(p.tipRadius).toBe(Infinity);
  });

  const bends = [0, 1e-7, 0.05, 0.3, 0.7, 1];

  it.each(ORIENTS.flatMap((o) => bends.map((b) => [o, b] as const)))('%s, bend %s: keeps the centre column straight and depth exact', (orientation, bend) => {
    const p = new Projection({ ...base, orientation, bend, depthScale: 20 });
    const [dx, dy] = DEPTH_DIR[orientation];
    for (const v of [0, 0.5, 2, 4, 5]) {
      const q = p.point(base.centre, v);
      expect(q[0]).toBeCloseTo(300 + dx * v * 20, 9);
      expect(q[1]).toBeCloseTo(100 + dy * v * 20, 9);
    }
    // every column is a straight line along which distance keeps its scale
    for (const u of [0, 7.3, 30, 40]) {
      const a = p.point(u, 0.5), b = p.point(u, 2.5), c = p.point(u, 4);
      expect(dist(a, b)).toBeCloseTo(40, 6);
      expect(dist(a, c)).toBeCloseTo(dist(a, b) + dist(b, c), 6);
      const o = p.outward(u);
      expect((b[0] - a[0]) / 40).toBeCloseTo(o[0], 9);
      expect((b[1] - a[1]) / 40).toBeCloseTo(o[1], 9);
    }
  });

  it.each(bends)('bend %s: arc length is exact at the reference depth', (bend) => {
    const p = new Projection({ ...base, bend, depthScale: 20 });
    for (const u of [0, 12.5, 25, 39.99]) expect(dist(p.point(u, 4), p.point(u + 1e-4, 4)) / 1e-4).toBeCloseTo(10, 4);
  });

  it('bends continuously from the strip', () => {
    const flat = new Projection(base), slight = new Projection({ ...base, bend: 1e-7 });
    for (const [u, v] of [[0, 0], [40, 4], [20, 1.5]] as const) expect(dist(flat.point(u, v), slight.point(u, v))).toBeLessThan(1e-3);
  });

  it('closes into a circle at bend 1', () => {
    const depthScale = circleDepthScale(base.slotScale, base.width, base.depth);
    const p = new Projection({ ...base, bend: 1, depthScale });
    expect(p.valid).toBe(true);
    expect(p.rootRadius / p.tipRadius).toBeCloseTo(0.06, 12);
    // the circle's centre sits above the root by the root radius
    const c: [number, number] = [300, 100 - p.rootRadius];
    for (const u of [0, 5, 12.5, 33]) {
      expect(dist(p.point(u, base.depth), c)).toBeCloseTo(p.tipRadius, 9);
      expect(dist(p.point(u, 0), c)).toBeCloseTo(p.rootRadius, 9);
    }
    // going all the way round, slots plus the seam gap, comes back to the start
    const once = base.width + 1;
    expect(dist(p.point(base.centre + once, 2), p.point(base.centre, 2))).toBeLessThan(1e-9);
    expect(dist(p.point(base.centre + once / 2, 2), p.point(base.centre - once / 2, 2))).toBeLessThan(1e-9);
    // half way round from the spine is straight up past the centre
    expect(p.point(base.centre + once / 2, base.depth)[1]).toBeCloseTo(c[1] - p.tipRadius, 9);
  });

  it('samples bent constant-depth lines finely enough', () => {
    const p = new Projection({ ...base, bend: 1, depthScale: 1 });
    expect(p.steps(0, base.width + 1)).toBe(Math.ceil((2 * Math.PI) / 0.04));
    expect(p.steps(3, 3)).toBe(1);
    expect(p.steps(5, 4)).toBe(p.steps(4, 5));
  });

  it('reports when the depth scale folds the shape over its centre', () => {
    expect(new Projection({ ...base, bend: 1, depthScale: 1000 }).valid).toBe(false);
    expect(new Projection({ ...base, bend: 0.2, depthScale: 1000 }).valid).toBe(false);
    expect(new Projection({ ...base, bend: 0.01, depthScale: 1000 }).valid).toBe(true);
    expect(new Projection({ ...base, depthScale: 1e9 }).valid).toBe(true);
  });

  it('rejects a bend outside 0 to 1', () => {
    expect(() => new Projection({ ...base, bend: 1.1 })).toThrow(/between 0 and 1/);
    expect(() => new Projection({ ...base, bend: -0.1 })).toThrow(/between 0 and 1/);
    expect(() => new Projection({ ...base, bend: NaN })).toThrow(/between 0 and 1/);
  });
});

describe('Projection.invert', () => {
  it.each(ORIENTS)('undoes point at every bend, %s', (orientation) => {
    for (const bend of [0, 1e-7, 0.3, 0.8, 1]) {
      const P = new Projection({ ...base, orientation, bend, depthScale: bend ? circleDepthScale(10, 40, 4) * 0.9 : 50 });
      for (const u of [0, 5.25, 12.5, 30, 40]) {
        for (const v of [0, 1.3, 4]) {
          const [x, y] = P.point(u, v), [iu, iv] = P.invert(x, y);
          const turn = P.anglePerSlot > 0 ? (2 * Math.PI) / P.anglePerSlot : 0;
          // A closed circle can return the same column a whole turn away.
          const du = turn ? Math.min(Math.abs(iu - u), Math.abs(iu - u - turn), Math.abs(iu - u + turn)) : Math.abs(iu - u);
          expect(du).toBeLessThan(1e-6);
          expect(iv).toBeCloseTo(v, 6);
        }
      }
    }
  });

  it('reports the room a slot has at each depth', () => {
    const strip = new Projection(base);
    expect(strip.slotPixelsWarped(3)).toBe(10);
    const P = new Projection({ ...base, bend: 1, depthScale: circleDepthScale(10, 40, 4) });
    expect(P.slotPixelsWarped(4)).toBeCloseTo(10, 9);
    expect(P.slotPixelsWarped(0)).toBeCloseTo(10 * (P.rootRadius / P.tipRadius), 9);
  });

  it('applies lens stretches before projecting, and inverts through them', () => {
    const warpU = fisheyeWarp(0, 40, 20, 3), warpV = cladeWarp(0, 4, [[1, 2]], 2);
    for (const bend of [0, 0.6, 1]) {
      const plain = new Projection({ ...base, bend, depthScale: bend ? circleDepthScale(10, 40, 4) : 50 });
      const P = new Projection({ ...base, bend, depthScale: bend ? circleDepthScale(10, 40, 4) : 50, warpU, warpV });
      // The straight column is where the stretch puts the centre.
      const plainAtCentre = new Projection({ ...base, bend, depthScale: bend ? circleDepthScale(10, 40, 4) : 50, centre: warpU.map(base.centre) });
      for (const [u, v] of [[3, 0.5], [12.5, 1.5], [21, 3.2]] as const) {
        expect(P.point(u, v)).toEqual(P.pointWarped(warpU.map(u), warpV.map(v)));
        const q = plainAtCentre.point(warpU.map(u), warpV.map(v)), r = P.point(u, v);
        expect(r[0]).toBeCloseTo(q[0], 9);
        expect(r[1]).toBeCloseTo(q[1], 9);
        const [iu, iv] = P.invert(r[0], r[1]);
        expect(iu).toBeCloseTo(u, 6);
        expect(iv).toBeCloseTo(v, 6);
      }
      expect(P.steps(18, 22)).toBeGreaterThanOrEqual(plain.steps(18, 22));
    }
  });

  it('opens a band of constant width along the centre column, and inverts across it', () => {
    for (const bend of [0, 0.6, 1]) {
      for (const orientation of ['down', 'right'] as const) {
        const params = { ...base, orientation, bend, depthScale: bend ? circleDepthScale(10, 40, 4) : 50 };
        const plain = new Projection(params), P = new Projection({ ...params, spineGap: 30 });
        // The centre column doesn't move; each side moves 15 px away from it, square to the column.
        expect(P.point(12.5, 2)).toEqual(plain.point(12.5, 2));
        const [lx, ly] = orientation === 'down' ? [1, 0] : [0, 1];
        for (const [u, side] of [[5, -1], [20, 1]] as const) {
          const q = plain.point(u, 1.5), r = P.point(u, 1.5);
          expect(r[0] - q[0]).toBeCloseTo(side * 15 * lx, 9);
          expect(r[1] - q[1]).toBeCloseTo(side * 15 * ly, 9);
          const [iu, iv] = P.invert(r[0], r[1]);
          expect(iu).toBeCloseTo(u, 6);
          expect(iv).toBeCloseTo(1.5, 6);
        }
        // Anywhere across the band is on the centre column.
        const m = P.point(12.5, 3);
        const [cu, cv] = P.invert(m[0] + 10 * lx, m[1] + 10 * ly);
        expect(cu).toBe(12.5);
        expect(cv).toBeCloseTo(3, 6);
      }
    }
  });
});
