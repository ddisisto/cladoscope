import { describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { orderTree } from '../../src/model/order.js';
import { simplify } from '../../src/model/simplify.js';
import { layoutSpine } from '../../src/layout/spine.js';
import { Projection, circleDepthScale, type Orientation } from '../../src/layout/projection.js';
import { cladeWarp, fisheyeWarp } from '../../src/layout/warp.js';
import { hitTest } from '../../src/view/hit.js';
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
  { name: 'r', children: [{ name: 'a', length: 1, children: [{ name: 'b', length: 2 }, { name: 'c', length: 1 }] }, { name: 'd', length: 2 }] },
  { key: (n) => n.name, length: (n) => n.length ?? 1 },
);
const ix = (k: string) => tree.indexOf(k);
const s = simplify(orderTree(tree, 'insertion'));
const layout = layoutSpine(s, { spine: ix('b') });

function projection(orientation: Orientation, bend: number) {
  return new Projection({ orientation, bend, slotScale: 60, depthScale: bend ? 0.9 * circleDepthScale(60, layout.width, 3) / bend : 80, width: layout.width, depth: 3, centre: layout.x[ix('b')]!, originX: 200, originY: 50 });
}

describe('hitTest', () => {
  for (const orientation of ['down', 'up', 'right', 'left'] as Orientation[]) {
    for (const bend of [0, 0.5, 1]) {
      it(`finds branches and fork bars, ${orientation} bend ${bend}`, () => {
        const P = projection(orientation, bend);
        const at = (k: string, v: number) => P.point(layout.x[ix(k)]!, v);
        // Middle of d's branch.
        let [x, y] = at('d', 1);
        expect(P.valid).toBe(true);
        let hit = hitTest(s, layout.x, P, x, y)!;
        expect(hit.node).toBe(ix('d'));
        expect(hit.at).toBeCloseTo(1, 9);
        // A few pixels off c's branch, near its end: snaps to c itself.
        [x, y] = at('c', 1.95);
        hit = hitTest(s, layout.x, P, x + 3, y)!;
        expect(hit.node).toBe(ix('c'));
        expect(hit.at).toBe(2);
        // a's fork bar, halfway between b and c.
        [x, y] = P.point((layout.x[ix('b')]! + layout.x[ix('c')]!) / 2, 1);
        hit = hitTest(s, layout.x, P, x, y)!;
        expect(hit.node).toBe(ix('a'));
        expect(hit.at).toBe(1);
        // Nothing far away.
        expect(hitTest(s, layout.x, P, x + 5000, y + 5000)).toBeNull();
      });
    }
  }

  it('hits through lens stretches', () => {
    for (const bend of [0, 1]) {
      const base = projection('down', bend), sh = { orientation: 'down' as const, bend, slotScale: 60, depthScale: base.depthScale, width: layout.width, depth: 3, centre: layout.x[ix('b')]!, originX: 200, originY: 50 };
      const P = new Projection({ ...sh, warpU: fisheyeWarp(0, layout.width, layout.x[ix('c')]!, 4), warpV: cladeWarp(0, 3, [[1, 2]], 3) });
      // c's branch, a third of the way down; it runs from depth 1 to 2.
      const [x, y] = P.point(layout.x[ix('c')]!, 1.3), [ox, oy] = P.outward(layout.x[ix('c')]!);
      // Two pixels off the branch, square to it.
      const hit = hitTest(s, layout.x, P, x - 2 * oy, y + 2 * ox)!;
      expect(hit.node).toBe(ix('c'));
      // Bent, the offset point sits on a slightly wider ring.
      expect(hit.at).toBeCloseTo(1.3, bend ? 1 : 6);
      expect(hit.distance).toBeCloseTo(2, bend ? 1 : 6);
    }
  });

  it('hits the spine anywhere across an open band', () => {
    const base = projection('down', 0), P = new Projection({ orientation: 'down', bend: 0, slotScale: 60, depthScale: base.depthScale, width: layout.width, depth: 3, centre: layout.x[ix('b')]!, originX: 200, originY: 50, spineGap: 40 });
    const [x, y] = P.point(layout.x[ix('b')]!, 2);
    const hit = hitTest(s, layout.x, P, x + 18, y)!;
    expect(hit.node).toBe(ix('b'));
    expect(hit.distance).toBe(0);
    // c sits beside the band, moved 20 px away with its side.
    const [cx, cy] = P.point(layout.x[ix('c')]!, 1.5);
    expect(hitTest(s, layout.x, P, cx, cy)!.node).toBe(ix('c'));
  });

  it('hits every branch at its middle, on a generated tree', () => {
    const t = generate('bd', 300, 4), ss = simplify(orderTree(t)), l = layoutSpine(ss, { spine: ss.terminals[100]! });
    for (const bend of [0, 0.6, 1]) {
      const ds = bend ? (0.9 * circleDepthScale(3, l.width, t.maxDistance)) / bend : 40;
      const P = new Projection({ bend, slotScale: 3, depthScale: ds, width: l.width, depth: t.maxDistance, centre: l.x[l.spine]!, originX: 500, originY: 20 });
      expect(P.valid).toBe(true);
      for (let i = 1; i < t.size; i++) {
        const v = (t.distance(t.parent(i)) + t.distance(i)) / 2;
        // Branches shorter than the snap distance resolve to the node's end instead.
        if ((t.distance(i) - v) * ds < 8) continue;
        const [x, y] = P.point(l.x[i]!, v), hit = hitTest(ss, l.x, P, x, y)!;
        expect(hit.distance).toBeLessThan(1e-6);
        expect(hit.node).toBe(i);
        expect(hit.at).toBeCloseTo(v, 6);
      }
    }
  });
});
