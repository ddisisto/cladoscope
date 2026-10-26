import { describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { orderTree } from '../../src/model/order.js';
import { pruneShort, simplify, type SimplifyOptions } from '../../src/model/simplify.js';
import { Navigator, type SidewaysMode } from '../../src/nav/navigator.js';
import { Tree } from '../../src/model/tree.js';
import { SHAPES, generate, rng } from '../fixtures/generators.js';

interface N {
  k: string;
  len?: number;
  children?: N[];
}
// Distances in brackets.
// r ─┬ a:1 [1] ─┬ a1:1 [2]
//    │          └ a2:2 [3]
//    ├ b:2 [2]
//    └ c:1 [1] ─┬ c1:0.5 [1.5]
//               ├ c2:1 [2] ─┬ c2x:1 [3]
//               │           └ c2y:1 [3]
//               └ c3:2 [3]
const data: N = {
  k: 'r',
  children: [
    { k: 'a', children: [{ k: 'a1' }, { k: 'a2', len: 2 }] },
    { k: 'b', len: 2 },
    { k: 'c', children: [{ k: 'c1', len: 0.5 }, { k: 'c2', children: [{ k: 'c2x' }, { k: 'c2y' }] }, { k: 'c3', len: 2 }] },
  ],
};
function setup(opts: SimplifyOptions = {}, sideways: SidewaysMode = 'cut') {
  const t = fromHierarchy<N>(data, { key: (d) => d.k, length: (d) => d.len });
  const s = simplify(orderTree(t, 'insertion'), opts);
  const nav = new Navigator(s, { sideways });
  const ix = (k: string) => t.indexOf(k);
  const key = (i: number) => (i < 0 ? null : t.key(i));
  const state = () => ({ focus: key(nav.focus), spine: key(nav.spine), prev: key(nav.prev), next: key(nav.next) });
  return { t, s, nav, ix, key, state };
}

describe('Navigator on a small tree', () => {
  it('starts at the root with nothing chosen, sideways moves either side of the middle gap', () => {
    const { nav, state, key } = setup();
    expect(state()).toEqual({ focus: 'r', spine: 'r', prev: 'a', next: 'b' });
    expect(nav.cutBelow).toBe(true);
    expect(key(nav.remembered(nav.focus))).toBe(null);
    // Down chooses the biggest child, and only that one level.
    expect(key(nav.childTarget)).toBe('c');
    nav.toChild();
    expect(state()).toEqual({ focus: 'c', spine: 'c', prev: 'c1', next: 'c2' });
    expect(key(nav.remembered(0))).toBe('c');
  });

  it('remembers the last spine inside each node, through simplification changes', () => {
    const { t, nav, ix, key } = setup();
    const mem = (...ks: string[]) => ks.map((k) => key(nav.remembered(ix(k))));
    nav.setSpine(ix('c2x'));
    expect(mem('r', 'c', 'c2', 'a')).toEqual(['c2x', 'c2x', 'c2x', null]);
    nav.setSpine(ix('c3'));
    nav.setSpine(ix('a1'));
    expect(mem('r', 'c', 'c2', 'a')).toEqual(['a1', 'c3', 'c2x', 'a1']);
    // Collapsing c2 makes it the terminal its memory leads to; a different tree forgets.
    nav.setSpine(ix('c2y'));
    nav.setSpine(ix('b'));
    nav.update(simplify(orderTree(t, 'insertion'), { collapsed: [ix('c2')] }));
    expect(mem('r', 'c', 'a')).toEqual(['b', 'c2', 'a1']);
    const other = fromHierarchy<N>(data, { key: (d) => d.k, length: (d) => d.len });
    nav.update(simplify(orderTree(other, 'insertion')));
    expect(nav.remembered(other.indexOf('a'))).toBe(-1);
  });

  it('moves down the spine and sideways along the depth line below the fork', () => {
    const { nav, state, key } = setup();
    expect(nav.toChild()).toBe(true);
    expect(state()).toEqual({ focus: 'c', spine: 'c', prev: 'c1', next: 'c2' });
    // the line just below c crosses a's children and b as well as c's children
    expect(nav.levelNodes().map(key)).toEqual(['a1', 'a2', 'b', 'c1', 'c2', 'c3']);

    expect(nav.toPrev()).toBe(true);
    expect(state()).toEqual({ focus: 'c1', spine: 'c1', prev: 'b', next: 'c2' });
    // sideways moves land on the line, so partway up the branch
    expect(nav.midBranch).toBe(true);
    nav.toPrev();
    nav.toPrev();
    expect(state()).toEqual({ focus: 'a2', spine: 'a2', prev: 'a1', next: 'b' });
    expect(nav.toPrev()).toBe(true);
    expect(nav.toPrev()).toBe(false);
  });

  it('goes from partway up a branch to its node, then sideways at the node\'s depth', () => {
    const { nav, state, ix, key } = setup();
    nav.focusOn(ix('a2'), { at: 1.5 });
    expect(nav.midBranch).toBe(true);
    expect(nav.childTarget).toBe(ix('a2'));
    expect(nav.cutDistance).toBe(1.5);
    nav.toChild();
    expect(nav.midBranch).toBe(false);
    expect(nav.levelNodes().map(key)).toEqual(['a2', 'c2x', 'c2y', 'c3']);
    expect(state()).toEqual({ focus: 'a2', spine: 'a2', prev: null, next: 'c2x' });
    expect(nav.childTarget).toBe(-1);
    expect(nav.toChild()).toBe(false);
  });

  it('remembers the last spine through each node', () => {
    const { nav, ix, key } = setup();
    nav.focusOn(ix('c2y'));
    nav.focusOn(ix('a2'));
    nav.toRoot();
    expect(key(nav.spine)).toBe('a2');
    nav.focusOn(ix('c'));
    expect(key(nav.spine)).toBe('c2y');
  });

  it('steps by effective depth in depth mode', () => {
    const { nav, key, state } = setup({}, 'depth');
    nav.toChild();
    expect(nav.level).toBe(2);
    expect(nav.levelNodes().map(key)).toEqual(['a1', 'a2', 'c1', 'c2', 'c3']);
    nav.toPrev();
    expect(state()).toEqual({ focus: 'c1', spine: 'c1', prev: 'a2', next: 'c2' });
    expect(nav.midBranch).toBe(false);
    nav.setSideways('cut');
    expect(nav.sideways).toBe('cut');
    expect(key(nav.prev)).toBe('b');
  });

  it('treats a comb head as one multi-way fork', () => {
    const { nav, state, key, ix } = setup({ combs: [{ head: 0, bottom: 1 }] });
    expect(nav.levelNodes().map(key)).toEqual(['a1', 'a2', 'b', 'c1', 'c2', 'c3']);
    expect(state()).toEqual({ focus: 'r', spine: 'r', prev: 'b', next: 'c1' });
    nav.toChild();
    expect(key(nav.focus)).toBe('c2');
    expect(key(nav.parentTarget)).toBe('r');
    // absorbed forks resolve to their comb head
    nav.focusOn(ix('a'));
    expect(key(nav.focus)).toBe('r');
  });

  it('places sideways markers on the depth line', () => {
    const { nav, ix } = setup();
    nav.toChild();
    expect(nav.sidewaysDistance(ix('c1'))).toBeCloseTo(1, 6);
    expect(nav.sidewaysDistance(ix('c1'))).toBeGreaterThan(1);
  });

  it('keeps focus and spine on visible nodes when the simplification changes', () => {
    const { t, nav, ix, key } = setup();
    nav.focusOn(ix('c2x'));
    nav.toParent();
    expect(key(nav.focus)).toBe('c2');
    // Pruned away, the spine ends at the nearest node left, choosing nothing below it.
    nav.update(simplify(orderTree(t, 'insertion'), { prune: (i) => i === ix('c2') }));
    expect(key(nav.focus)).toBe('c');
    expect(key(nav.spine)).toBe('c');
    nav.update(simplify(orderTree(t, 'insertion'), { collapsed: [ix('c')] }));
    expect(key(nav.focus)).toBe('c');
    expect(key(nav.spine)).toBe('c');
    // Expanded again, it follows the memory back down.
    nav.update(simplify(orderTree(t, 'insertion')));
    expect(key(nav.spine)).toBe('c2x');
  });

  it('returns to the remembered path when pruning is undone', () => {
    const { t, nav, ix, key } = setup();
    nav.focusOn(ix('c2y'));
    nav.focusOn(ix('a1'));
    // prune c2's children: c2 becomes a terminal and the remembered spine through c is hidden
    nav.update(simplify(orderTree(t, 'insertion'), { prune: (i) => t.parent(i) === ix('c2') }));
    nav.focusOn(ix('c'));
    expect(key(nav.spine)).toBe('c2');
    nav.update(simplify(orderTree(t, 'insertion')));
    nav.toRoot();
    nav.focusOn(ix('c'));
    expect(key(nav.spine)).toBe('c2y');
  });

  it('follows the spine down when the tree grows under it', () => {
    const { t, nav, ix, key } = setup();
    nav.focusOn(ix('b'));
    t.add('b1', 'b');
    t.add('b2', 'b', { length: 2 });
    nav.update(simplify(orderTree(t, 'insertion')));
    expect(key(nav.focus)).toBe('b');
    expect(key(nav.spine)).toBe('b');
    expect(nav.setSpine(t.indexOf('b2'))).toBe(true);
    expect(key(nav.spine)).toBe('b2');
    expect(key(nav.focus)).toBe('b');
  });

  it('moves the focus up when the new spine lies outside it', () => {
    const { nav, ix, key } = setup();
    nav.focusOn(ix('c2'), { at: 1.5 });
    nav.setSpine(ix('c3'));
    expect(key(nav.focus)).toBe('c');
    expect(nav.setSpine(ix('c'))).toBe(true);
    expect(key(nav.spine)).toBe('c');
    expect(() => nav.setSpine(99)).toThrow(/navigable node/);
    expect(() => nav.focusOn(ix('c'), { spine: ix('a1') })).toThrow(/not a navigable node inside/);
  });

  it('ignores a focus point outside the branch', () => {
    const { nav, ix } = setup();
    nav.focusOn(ix('a2'), { at: 0.5 });
    expect(nav.focusDistance).toBe(3);
    nav.focusOn(ix('a2'), { at: 9 });
    expect(nav.focusDistance).toBe(3);
  });

  it('starts over on a different tree, and handles an empty one', () => {
    const { nav } = setup();
    const other = new Tree<N>();
    nav.update(simplify(orderTree(other)));
    expect([nav.focus, nav.spine, nav.prev, nav.next]).toEqual([-1, -1, -1, -1]);
    expect(nav.toRoot()).toBe(false);
    other.add('x', null);
    other.add('y', 'x');
    nav.update(simplify(orderTree(other)));
    expect(nav.focus).toBe(0);
    expect(nav.spine).toBe(0);
  });

  it('copes with a fork whose spine path is all zero-length', () => {
    const t = fromHierarchy<N>(
      { k: 'r', children: [{ k: 'x', len: 0, children: [{ k: 'x1', len: 0 }, { k: 'x2', len: 0 }] }, { k: 'y' }] },
      { key: (d) => d.k, length: (d) => d.len },
    );
    const nav = new Navigator(simplify(orderTree(t, 'insertion')));
    nav.focusOn(t.indexOf('x'));
    expect(nav.cutBelow).toBe(false);
    expect(nav.spine).toBe(t.indexOf('x'));
  });
});

describe('Navigator random walks on fixtures', () => {
  const cases = SHAPES.flatMap((shape) => (['cut', 'depth'] as const).map((mode) => [shape, mode] as const));

  it.each(cases)('%s, %s', (shape, mode) => {
    const t = generate(shape, 150, 51);
    const s = simplify(orderTree(t), { prune: pruneShort(t, 0.01 * t.maxDistance), snap: 0.08 * t.maxDistance });
    const nav = new Navigator(s, { sideways: mode });
    const ord = s.ordering, r = rng(shape.length * 3 + (mode === 'cut' ? 0 : 1));
    const nodes = Array.from({ length: t.size }, (_, i) => i);

    const check = () => {
      const f = nav.focus, sp = nav.spine;
      expect(s.navigable(f)).toBe(true);
      expect(s.navigable(sp)).toBe(true);
      expect(ord.contains(f, sp)).toBe(true);
      const p = s.effParent[f]!;
      // Depth positions, which snapping moves; a snapped fork can sit level with its parent.
      expect(nav.focusDistance).toBeLessThanOrEqual(s.y[f]!);
      if (p >= 0 && s.y[f]! > s.y[p]!) expect(nav.focusDistance).toBeGreaterThan(s.y[p]!);
      const list = nav.levelNodes(), i = list.findIndex((m) => ord.contains(m, sp));
      if (i >= 0) {
        expect(nav.prev).toBe(i > 0 ? list[i - 1] : -1);
        expect(nav.next).toBe(i < list.length - 1 ? list[i + 1] : -1);
      } else {
        // A spine ending above the level sits in the middle gap of the level nodes inside it.
        const inside = list.filter((m) => ord.contains(sp, m));
        expect(inside.length).toBeGreaterThan(0);
        const g = list.indexOf(inside[0]!) + (inside.length >> 1);
        expect(nav.prev).toBe(g > 0 ? list[g - 1] : -1);
        expect(nav.next).toBe(g < list.length ? list[g] : -1);
      }
      // the level is an antichain: no member contains another
      for (let k = 1; k < list.length; k++) expect(ord.prePos[list[k]!]!).toBeGreaterThanOrEqual(ord.preEnd[list[k - 1]!]!);
    };

    for (let step = 0; step < 150; step++) {
      const m = r();
      if (m < 0.2) nav.toParent();
      else if (m < 0.45) nav.toChild();
      else if (m < 0.65) nav.toPrev();
      else if (m < 0.85) nav.toNext();
      else {
        const n = nodes[Math.floor(r() * nodes.length)]!;
        nav.focusOn(n, { at: t.distance(n) - r() * t.length(n) });
      }
      check();
      // child then parent comes back to the same node
      if (step % 10 === 0 && !nav.midBranch && nav.childTarget >= 0) {
        const f = nav.focus;
        nav.toChild();
        nav.toParent();
        expect(nav.focus).toBe(f);
      }
    }

    // walking sideways visits the whole level in order, both ways
    // From a gap, step onto the level first.
    if (!nav.levelNodes().some((m) => ord.contains(m, nav.spine))) nav.toNext();
    const list = nav.levelNodes(), start = list.findIndex((m) => ord.contains(m, nav.spine));
    const seen = [list[start]];
    while (nav.toNext()) seen.push(nav.focus);
    expect(seen).toEqual(list.slice(start));
    expect(nav.levelNodes()).toEqual(list);
    const back = [nav.focus];
    while (nav.toPrev()) back.push(nav.focus);
    expect(back).toEqual(list.slice().reverse());
  });
});
