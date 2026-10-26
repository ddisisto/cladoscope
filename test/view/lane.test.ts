import { describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { orderTree } from '../../src/model/order.js';
import { simplify } from '../../src/model/simplify.js';
import { layoutSpine } from '../../src/layout/spine.js';
import { Projection } from '../../src/layout/projection.js';
import { laneOf } from '../../src/view/lane.js';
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
});
