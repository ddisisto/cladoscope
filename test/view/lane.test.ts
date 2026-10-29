import { describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { orderTree } from '../../src/model/order.js';
import { simplify } from '../../src/model/simplify.js';
import { layoutSpine } from '../../src/layout/spine.js';
import { Projection, circleDepthScale } from '../../src/layout/projection.js';
import { laneAt, laneOf } from '../../src/view/lane.js';
import { fisheyeWarp, ringFisheyeWarp } from '../../src/layout/warp.js';
import { generate } from '../fixtures/generators.js';

interface N {
  name: string;
  length?: number;
  children?: N[];
}
//      r
//    /   \\
//   a     d
//  / \\
// b   c
const tree = fromHierarchy<N>(
  { name: 'r', children: [{ name: 'a', length: 1, children: [{ name: 'b', length: 2 }, { name: 'c', length: 1 }] }, { name: 'd', length: 4 }] },
  { key: (n) => n.name, length: (n) => n.length ?? 1 },
);
const ix = (k: string) => tree.indexOf(k);
const s = simplify(orderTree(tree, 'insertion'));
const layout = layoutSpine(s, { spine: ix('b') });
const params = { slotScale: 20, depthScale: 50, width: layout.width, depth: 4, centre: layout.x[ix('b')]!, originX: 100, originY: 10 };

describe('laneOf', () => {
  it("gives each branch its slots and its depth span, with room either side of the line", () => {
    const P = new Projection(params), lane = (k: string) => laneOf(s, layout.x, layout.slotStart, layout.width, P, ix(k))!;
    expect(laneOf(s, layout.x, layout.slotStart, layout.width, P, ix('r'))).toBeNull();
    const a = lane('a');
    expect([a.u0, a.u1, a.v0, a.v1, a.x]).toEqual([0, 2, 0, 1, 0.5]);
    expect(a.along).toBe(50);
    expect([a.before, a.after]).toEqual([10, 30]);
    expect(a.start).toEqual(P.point(0.5, 0));
    expect(a.end).toEqual(P.point(0.5, 1));
    const c = lane('c');
    expect([c.u0, c.u1, c.v0, c.v1, c.before, c.after]).toEqual([1, 2, 1, 2, 10, 10]);
  });

  it('adds half the spine band either side of a spine lane', () => {
    const P = new Projection({ ...params, spineGap: 30 });
    const b = laneOf(s, layout.x, layout.slotStart, layout.width, P, ix('b'))!, d = laneOf(s, layout.x, layout.slotStart, layout.width, P, ix('d'))!;
    expect([b.before, b.after]).toEqual([25, 25]);
    expect([d.before, d.after]).toEqual([10, 10]);
  });

  it('tiles the plane: lanes at overlapping depths never share slots', () => {
    const t = generate('bd', 80, 3), ss = simplify(orderTree(t)), l = layoutSpine(ss, { spine: ss.terminals[20]! });
    const P = new Projection({ ...params, width: l.width, centre: l.x[ss.terminals[20]!]! });
    const lanes = Array.from({ length: t.size }, (_, i) => laneOf(ss, l.x, l.slotStart, l.width, P, i)).filter((x) => x !== null);
    for (const p of lanes) {
      expect(p.x >= p.u0 && p.x <= p.u1).toBe(true);
      for (const q of lanes) {
        if (p === q) continue;
        const depths = Math.min(p.v1, q.v1) - Math.max(p.v0, q.v0), slots = Math.min(p.u1, q.u1) - Math.max(p.u0, q.u0);
        expect(depths > 1e-9 && slots > 1e-9, `lanes ${p.node} and ${q.node} overlap`).toBe(false);
      }
    }
  });

  it('runs tip lanes on to a reach depth', () => {
    const P = new Projection(params), c = laneOf(s, layout.x, layout.slotStart, layout.width, P, ix('c'), 4)!;
    expect([c.v0, c.v1, c.along]).toEqual([1, 4, 150]);
    expect(c.end).toEqual(P.point(layout.x[ix('c')]!, 2));
    // Internal lanes don't change.
    expect(laneOf(s, layout.x, layout.slotStart, layout.width, P, ix('a'), 4)!.v1).toBe(1);
  });
});

describe('laneAt', () => {
  for (const bend of [0, 1]) {
    it(`finds the lane holding a point, bend ${bend}`, () => {
      const P = new Projection({ ...params, bend, depthScale: bend ? circleDepthScale(20, layout.width, 4) : 50, spineGap: 20 });
      expect(P.valid).toBe(true);
      const at = (u: number, v: number, reach?: number) => {
        const [px, py] = P.point(u, v);
        return laneAt(s, layout.slotStart, layout.width, P, px, py, reach);
      };
      expect(at(1.5, 1.5)!.node).toBe(ix('c'));
      expect(at(1.5, 1.5)!.at).toBeCloseTo(1.5, 9);
      expect(at(1.2, 0.4)!.node).toBe(ix('a'));
      expect(at(2.5, 3)!.node).toBe(ix('d'));
      // Past c's tip: empty, unless tips reach further.
      expect(at(1.5, 2.5)).toBeNull();
      expect(at(1.5, 2.5, 4)!.node).toBe(ix('c'));
      expect(at(1.5, 2.5, 4)!.at).toBe(2);
      // Picking the nearest: the nearest branch crossing that depth, within the deepest tip.
      const near = (u: number, v: number) => {
        const [px, py] = P.point(u, v);
        return laneAt(s, layout.slotStart, layout.width, P, px, py, undefined, true);
      };
      expect(near(1.2, 2.5)!.node).toBe(ix('b'));
      expect(near(1.2, 2.5)!.at).toBeCloseTo(2.5, 9);
      expect(near(1.8, 3.5)!.node).toBe(ix('d'));
      expect(near(2.5, 9)!.node).toBe(ix('d'));
      expect(near(2.5, 9)!.at).toBeCloseTo(4, 9);
      // The spine band belongs to the spine's lanes.
      const [bx, by] = P.point(layout.x[ix('b')]!, 2);
      expect(laneAt(s, layout.slotStart, layout.width, P, bx + 8, by)!.node).toBe(ix('b'));
    });
  }

  it('finds lanes a whole turn away through a lens', () => {
    // A closed circle with the spine at the first tip, so half the lanes are reached round the back.
    const t = generate('bd', 60, 3), ss = simplify(orderTree(t)), l = layoutSpine(ss, { spine: ss.terminals[0]! });
    const depth = t.maxDistance, centre = l.x[ss.terminals[0]!]!;
    const warps = [centre, l.width / 2, l.width - 0.5].flatMap((at) => [fisheyeWarp(0, l.width, at, 6), ringFisheyeWarp(0, l.width, at, 6, l.width + 1, 1)]);
    for (const warpU of warps) {
      const P = new Projection({ slotScale: 12, depthScale: circleDepthScale(12, l.width, depth), width: l.width, depth, centre, originX: 0, originY: 0, bend: 1, warpU });
      ss.terminals.forEach((tip, k) => {
        const u = (l.slotStart[k]! + (k + 1 < ss.terminals.length ? l.slotStart[k + 1]! : l.width)) / 2;
        const [px, py] = P.point(u, ss.y[tip]! * 0.999);
        expect(laneAt(ss, l.slotStart, l.width, P, px, py)?.node).toBe(tip);
      });
    }
  });
});
