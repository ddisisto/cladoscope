import { describe, expect, it } from 'vitest';
import { Projection } from '../../src/layout/projection.js';
import { placeAt, type Placement } from '../../src/view/place.js';

const P = new Projection({ slotScale: 20, depthScale: 50, width: 4, depth: 4, centre: 2, originX: 100, originY: 10 });
const u = 1.5;
const on = (along: number, gap = 0): Placement => ({ along, gap, across: 'on', off: 0 });
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);
// Pixels towards lower slots from p to q.
const lowerward = (p: readonly number[], q: readonly number[]) => {
  const a = P.point(u, 1), b = P.point(u - 1, 1), n = dist(a, b);
  return ((q[0]! - p[0]!) * (b[0] - a[0]) + (q[1]! - p[1]!) * (b[1] - a[1])) / n;
};

describe('placeAt', () => {
  it('hangs a label from a fraction of its branch in depth, its gap in em', () => {
    const s = placeAt(P, u, 1, 3, on(0.5, 0.5), 12);
    expect(dist([s.x, s.y], P.point(u, 2))).toBeLessThan(1e-9);
    expect(s.gap).toBe(6);
    expect([s.towards, s.side]).toEqual([0, [0, 0]]);
    // Outward is along the branch, from the fork to the node.
    const a = P.point(u, 1), b = P.point(u, 3);
    expect(dist(s.out, [(b[0] - a[0]) / dist(a, b), (b[1] - a[1]) / dist(a, b)])).toBeLessThan(1e-9);
  });

  it('puts a label beside its line, the off in em to the text’s middle', () => {
    const at = P.point(u, 1);
    const lo = placeAt(P, u, 1, 3, { along: 0, gap: 0, across: 'lower', off: 1 }, 10);
    expect([lo.towards, lowerward(at, [lo.x, lo.y])]).toEqual([-1, 10]);
    const hi = placeAt(P, u, 1, 3, { along: 0, gap: 0, across: 'higher', off: 1 }, 10);
    expect([hi.towards, lowerward(at, [hi.x, hi.y])]).toEqual([1, -10]);
  });

  it('takes the lower side when there’s room for the text there, else the higher, or the roomier with anyRoom', () => {
    const roomier: Placement = { along: 0, gap: 0, across: 'roomier', off: 1 };
    expect(placeAt(P, u, 1, 3, roomier, 11, 15, 0).towards).toBe(-1);
    expect(placeAt(P, u, 1, 3, roomier, 11, 14, 40).towards).toBe(1);
    expect(placeAt(P, u, 1, 3, roomier, 11, 10, 8, true).towards).toBe(-1);
    expect(placeAt(P, u, 1, 3, roomier, 11, 8, 10, true).towards).toBe(1);
  });

  it('places a label at a fraction of its lane’s width, 0 its lower edge and 1 its higher', () => {
    const at = P.point(u, 1), across = (f: number) => {
      const s = placeAt(P, u, 1, 3, { along: 0, gap: 0, across: f, off: 0 }, 10, 12, 8);
      return lowerward(at, [s.x, s.y]);
    };
    expect(across(0)).toBeCloseTo(12);
    expect(across(1)).toBeCloseTo(-8);
    expect(across(0.6)).toBeCloseTo(0);
  });
});
