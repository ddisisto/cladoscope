import { describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { orderTree } from '../../src/model/order.js';
import { pruneShort, simplify, type SimplifyOptions } from '../../src/model/simplify.js';
import { Navigator, type SidewaysMode } from '../../src/nav/navigator.js';
import { Tree, type NodeKey } from '../../src/model/tree.js';
import { Memory } from '../../src/nav/memory.js';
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
function setup(opts: SimplifyOptions = {}, sideways: SidewaysMode = 'cut', midBranch = true) {
  const t = fromHierarchy<N>(data, { key: (d) => d.k, length: (d) => d.len });
  const s = simplify(orderTree(t, 'insertion'), opts);
  const nav = new Navigator(s, { sideways, midBranch });
  const ix = (k: string) => t.indexOf(k);
  const key = (i: number) => (i < 0 ? null : t.key(i));
  const state = () => ({ focus: key(nav.focus), spine: key(nav.run), prev: key(nav.prev), next: key(nav.next) });
  return { t, s, nav, ix, key, state };
}

describe('Navigator on a small tree', () => {
  it('starts at the root with nothing chosen, and proposes children sideways before going down', () => {
    const { nav, state, key, ix } = setup();
    expect(state()).toEqual({ focus: 'r', spine: 'r', prev: 'a', next: 'b' });
    expect(nav.cutBelow).toBe(true);
    // Down needs a proposal first.
    expect(nav.childTarget).toBe(-1);
    expect(nav.toChild()).toBe(false);
    // Sideways proposes without moving; the spine stops at the focus. Back the other way is the fork, unproposed.
    expect(nav.toNext()).toBe(true);
    expect({ ...state(), proposal: key(nav.proposal) }).toEqual({ focus: 'r', spine: 'r', prev: 'r', next: 'c', proposal: 'b' });
    nav.toNext();
    expect(nav.toNext()).toBe(false);
    expect(key(nav.childTarget)).toBe('c');
    // Down accepts it, one level.
    nav.toChild();
    expect(state()).toEqual({ focus: 'c', spine: 'c', prev: 'c1', next: 'c2' });
    expect(key(nav.remembered(ix('r')))).toBe('c');
    // A proposal left by going up is dropped, and was never remembered.
    nav.toNext();
    expect(key(nav.run)).toBe('c');
    nav.toParent();
    expect({ ...state(), proposal: key(nav.proposal) }).toEqual({ focus: 'r', spine: 'c', prev: 'b', next: null, proposal: null });
    expect(nav.remembered(ix('c'))).toBe(-1);
    // Back at a chosen fork, down follows the spine, and a new proposal moves the spine's end up to the focus.
    expect(key(nav.childTarget)).toBe('c');
    nav.toPrev();
    expect(key(nav.run)).toBe('r');
    expect(key(nav.childTarget)).toBe('b');
  });

  it('remembers the last spine inside each node, through simplification changes', () => {
    const { t, nav, ix, key } = setup();
    const mem = (...ks: string[]) => ks.map((k) => key(nav.remembered(ix(k))));
    nav.remember(ix('c2x'));
    expect(mem('r', 'c', 'c2', 'a')).toEqual(['c2x', 'c2x', 'c2x', null]);
    nav.remember(ix('c3'));
    nav.remember(ix('a1'));
    expect(mem('r', 'c', 'c2', 'a')).toEqual(['a1', 'c3', 'c2x', 'a1']);
    // Collapsing c2 makes it the terminal its memory leads to; a different tree forgets.
    nav.remember(ix('c2y'));
    nav.remember(ix('b'));
    nav.update(simplify(orderTree(t, 'insertion'), { collapsed: [ix('c2')] }));
    expect(mem('r', 'c', 'a')).toEqual(['b', 'c2', 'a1']);
    const other = fromHierarchy<N>(data, { key: (d) => d.k, length: (d) => d.len });
    nav.update(simplify(orderTree(other, 'insertion')));
    expect(nav.remembered(other.indexOf('a'))).toBe(-1);
  });

  it('keeps a given memory by node key, across new trees, seeds and snapshots', () => {
    const memory = new Memory();
    const events: NodeKey[][] = [];
    memory.on('change', (e) => events.push(e.keys));
    const build = () => fromHierarchy<N>(data, { key: (d) => d.k, length: (d) => d.len });
    const t = build(), nav = new Navigator(simplify(orderTree(t, 'insertion')), { memory });
    expect(nav.memory).toBe(memory);
    // One spine change writes every ancestor, in one event.
    nav.remember(t.indexOf('c2x'));
    expect(events).toEqual([['c2', 'c', 'r']]);
    expect(memory.get('r')).toBe('c2x');
    nav.remember(t.indexOf('c3'));
    expect(events[1]).toEqual(['c', 'r']);
    // A new tree object with the same keys starts at the root, with the spine where the memory leads.
    const other = build();
    nav.update(simplify(orderTree(other, 'insertion')));
    expect([nav.focus, other.key(nav.run), other.key(nav.remembered(other.indexOf('c2')))]).toEqual([other.root, 'c3', 'c2x']);

    // Defaults seed only what is unset; a snapshot applies over them. Unknown keys are ignored.
    const settings = new Memory();
    expect(settings.seed([['c', 'c1'], ['c2', 'c2y'], ['zz', 'a1']])).toBe(true);
    expect(settings.seed([['c', 'c3'], ['a', 'a2']])).toBe(true);
    expect(settings.snapshot()).toEqual([['c', 'c1'], ['c2', 'c2y'], ['zz', 'a1'], ['a', 'a2']]);
    settings.restore(JSON.parse(JSON.stringify(memory.snapshot())));
    expect([settings.get('c'), settings.get('a'), settings.get('zz')]).toEqual(['c3', 'a2', 'a1']);
    expect(settings.restore(memory.snapshot())).toBe(false);
    // Swapping the memory in keeps the focus and leads the spine down from it.
    nav.focusOn(other.indexOf('a'));
    nav.update(nav.simplified, { memory: settings });
    expect(other.key(nav.run)).toBe('a2');
    expect(other.key(nav.remembered(other.root))).toBe('a2');
    // The old memory is no longer written, and a given memory survives a new tree.
    nav.remember(other.indexOf('a1'));
    expect(memory.get('a')).toBeUndefined();
    nav.update(simplify(orderTree(build(), 'insertion')));
    expect(settings.get('a')).toBe('a1');
    expect(settings.clear()).toBe(true);
    expect(settings.size).toBe(0);
  });

  it('follows choices made elsewhere in a shared memory: below the focus the run moves, above it the focus goes up past the break', () => {
    const memory = new Memory(), t = fromHierarchy<N>(data, { key: (d) => d.k, length: (d) => d.len });
    const s = simplify(orderTree(t, 'insertion')), a = new Navigator(s, { memory }), b = new Navigator(s, { memory });
    const ix = (k: string) => t.indexOf(k), key = (i: number) => (i < 0 ? null : t.key(i));
    const changes: { keys: NodeKey[]; source?: unknown }[] = [];
    memory.on('change', (e) => changes.push(e));
    // Each navigator names itself as the source of its writes.
    a.remember(ix('c2x'));
    expect(changes[0]!.source).toBe(a);
    // b sits at the root: the change is below its focus, so its run follows and the focus stays.
    expect(b.sync()).toBe(true);
    expect([key(b.focus), key(b.run)]).toEqual(['r', 'c2x']);
    expect(b.sync()).toBe(false);
    // Writing the same ends again changes nothing, so a sync never echoes.
    expect(changes.length).toBe(1);
    // A choice elsewhere that leaves b's spine whole leaves it be.
    b.focusOn(ix('c'));
    b.toPrev();
    expect(key(b.proposal)).toBe('c1');
    a.remember(ix('c3'));
    // Below the focus: the run follows, and the proposal goes.
    expect(b.sync()).toBe(true);
    expect([key(b.focus), key(b.run), b.proposal, key(b.childTarget)]).toEqual(['c', 'c3', -1, 'c3']);
    // A choice beside the focus breaks the spine: b goes up to where the paths part.
    b.focusOn(ix('c2x'));
    a.focusOn(ix('c2y'));
    expect(b.sync()).toBe(true);
    expect([key(b.focus), key(b.run)]).toEqual(['c2', 'c2y']);
    b.focusOn(ix('c2x'));
    a.focusOn(ix('a1'));
    expect(b.sync()).toBe(true);
    expect([key(b.focus), key(b.run)]).toEqual(['r', 'a1']);
    // A restored snapshot is a change from no navigator, followed the same way.
    b.focusOn(ix('c2x'));
    memory.restore([['c2', 'c2y']]);
    expect(changes[changes.length - 1]!.source).toBeUndefined();
    expect(b.sync()).toBe(true);
    expect([key(b.focus), key(b.run)]).toEqual(['c2', 'c2y']);
  });

  it('writes the memory as the focus arrives past the run, and not going up or down along it', () => {
    const memory = new Memory(), t = fromHierarchy<N>(data, { key: (d) => d.k, length: (d) => d.len });
    const nav = new Navigator(simplify(orderTree(t, 'insertion')), { memory }), ix = (k: string) => t.indexOf(k);
    let writes = 0;
    memory.on('change', () => writes++);
    nav.focusOn(ix('c2'));
    expect([writes, memory.get('r'), memory.get('c')]).toEqual([1, 'c2', 'c2']);
    nav.toParent();
    nav.toParent();
    expect(writes).toBe(1);
    nav.toChild();
    nav.toChild();
    expect([writes, t.key(nav.focus)]).toEqual([1, 'c2']);
    // Past the run's end: written at once.
    nav.toNext();
    nav.toChild();
    expect([writes, memory.get('r'), memory.get('c2')]).toEqual([2, 'c2y', 'c2y']);
  });

  it('without a memory, keeps only the run it came up, until a sideways move replaces it', () => {
    const t = fromHierarchy<N>(data, { key: (d) => d.k, length: (d) => d.len }), shared = new Memory([['r', 'a2'], ['a', 'a2']]);
    const nav = new Navigator(simplify(orderTree(t, 'insertion')), { memory: false }), ix = (k: string) => t.indexOf(k), key = (i: number) => (i < 0 ? null : t.key(i));
    expect([nav.remembers, key(nav.run)]).toEqual([false, 'r']);
    nav.focusOn(ix('c2x'));
    nav.toRoot();
    // Up leaves the run come up below, and down follows it.
    expect(key(nav.run)).toBe('c2x');
    nav.toChild();
    expect([key(nav.focus), key(nav.run)]).toEqual(['c', 'c2x']);
    // Sideways replaces it, and a move elsewhere leaves nothing behind there.
    nav.toNext();
    expect([key(nav.proposal), key(nav.run)]).toEqual(['c3', 'c']);
    nav.toPrev();
    // Retracing restores the state exactly, the run included.
    expect([nav.proposal, key(nav.run)]).toEqual([-1, 'c2x']);
    // Up from the proposal, the run is only the path come up.
    nav.toNext();
    nav.toParent();
    expect(key(nav.run)).toBe('c');
    nav.focusOn(ix('a1'));
    nav.focusOn(ix('c'));
    expect(key(nav.run)).toBe('c');
    // A memory given later is read from then on.
    nav.update(nav.simplified, { memory: shared });
    nav.toRoot();
    expect([nav.remembers, key(nav.run)]).toEqual([true, 'a2']);
  });

  it('keeps the focus inside a subtree view, whose choices reach a view of the whole', () => {
    const memory = new Memory(), t = fromHierarchy<N>(data, { key: (d) => d.k, length: (d) => d.len });
    const ord = orderTree(t, 'insertion'), ix = (k: string) => t.indexOf(k), key = (i: number) => (i < 0 ? null : t.key(i));
    const whole = new Navigator(simplify(ord), { memory }), sub = new Navigator(simplify(ord, { root: ix('c') }), { memory, wrap: true });
    expect([key(sub.focus), key(sub.run), sub.parentTarget]).toEqual(['c', 'c', -1]);
    // Nothing outside is reachable: up stops, a focus outside lands on the root, and wrap stays among its children.
    expect(sub.toParent()).toBe(false);
    sub.focusOn(ix('a1'));
    expect(key(sub.focus)).toBe('c');
    sub.focusOn(ix('c3'));
    expect([key(sub.prev), key(sub.next)]).toEqual(['c2', 'c1']);
    expect(sub.toRoot()).toBe(true);
    expect(key(sub.focus)).toBe('c');
    // The choice was written above the subtree too, so the whole view at its root follows it.
    expect([memory.get('r'), memory.get('c')]).toEqual(['c3', 'c3']);
    expect(whole.sync()).toBe(true);
    expect([key(whole.focus), key(whole.run)]).toEqual(['r', 'c3']);
  });

  it('walks sideways along the depth line from a terminal, through forks on it', () => {
    const { nav, state, key, ix } = setup();
    nav.focusOn(ix('b'));
    expect(nav.levelNodes().map(key)).toEqual(['a1', 'a2', 'b', 'c2', 'c3']);
    // c2 sits on the line: the walk lands on it and carries on.
    nav.toNext();
    expect(state()).toEqual({ focus: 'c2', spine: 'c2', prev: 'b', next: 'c3' });
    expect(key(nav.childTarget)).toBe('c2');
    nav.toNext();
    expect(state()).toEqual({ focus: 'c3', spine: 'c3', prev: 'c2', next: null });
    nav.toPrev();
    // Down lands on the fork itself, and from there sideways proposes its children.
    nav.toChild();
    expect(state()).toEqual({ focus: 'c2', spine: 'c2', prev: 'c2x', next: 'c2y' });
    expect(nav.childTarget).toBe(-1);
    nav.focusOn(ix('c1'));
    expect(nav.toPrev()).toBe(true);
    // sideways moves land on the line, so partway up the branch
    expect(state()).toEqual({ focus: 'b', spine: 'b', prev: 'a2', next: 'c1' });
    expect(nav.midBranch).toBe(true);
  });

  it('ends a run of sideways moves when up or down has nowhere to go', () => {
    const { nav, state, ix } = setup({}, 'cut', false);
    nav.focusOn(ix('b'));
    nav.toNext();
    expect(state()).toEqual({ focus: 'c', spine: 'c', prev: 'b', next: 'c1' });
    // Down from a fork with nothing proposed goes nowhere; the way back is now the next fork, not the run.
    expect(nav.toChild()).toBe(false);
    expect(nav.cancelRun()).toBe(true);
    expect(state()).toEqual({ focus: 'c', spine: 'c', prev: 'a', next: 'c1' });
    expect(nav.cancelRun()).toBe(false);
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
    expect(key(nav.run)).toBe('a2');
    nav.focusOn(ix('c'));
    expect(key(nav.run)).toBe('c2y');
  });

  it('lands only on nodes without midBranch, and steps between siblings at a terminal', () => {
    const { nav, state, ix } = setup({}, 'cut', false);
    nav.focusOn(ix('a2'), { at: 1.5 });
    expect(nav.midBranch).toBe(false);
    expect(nav.focusDistance).toBe(3);
    // Past the last sibling, on to the next fork.
    expect(state()).toEqual({ focus: 'a2', spine: 'a2', prev: 'a1', next: 'c' });
    nav.toPrev();
    expect(state()).toEqual({ focus: 'a1', spine: 'a1', prev: null, next: 'a2' });
    expect(nav.toPrev()).toBe(false);
    // A fork among the siblings is a sibling like any other; arriving moving right, its proposals start from its first child.
    nav.focusOn(ix('c1'));
    nav.toNext();
    expect(state()).toEqual({ focus: 'c2', spine: 'c2', prev: 'c1', next: 'c2x' });
    // Turning midBranch on and off moves the focus to its node.
    nav.setMidBranch(true);
    nav.focusOn(ix('b'), { at: 1 });
    expect(nav.midBranch).toBe(true);
    nav.setMidBranch(false);
    expect(nav.focusDistance).toBe(2);
  });

  it('moves on past the ends to the next fork, entering from the side it came', () => {
    const { nav, state, key, ix } = setup({}, 'cut', false);
    nav.focusOn(ix('a'));
    nav.toNext();
    expect({ ...state(), proposal: key(nav.proposal) }).toEqual({ focus: 'a', spine: 'a', prev: 'a', next: 'c', proposal: 'a2' });
    // b is a leaf, so the move skips it, and c's proposals start from its first child.
    nav.toNext();
    expect({ ...state(), proposal: key(nav.proposal) }).toEqual({ focus: 'c', spine: 'c', prev: 'a', next: 'c1', proposal: null });
    expect(key(nav.remembered(ix('r')))).toBe('c');
    for (const k of ['c1', 'c2', 'c3']) {
      nav.toNext();
      expect(key(nav.proposal)).toBe(k);
    }
    expect(nav.toNext()).toBe(false);
    // Left retraces the run exactly, back to a with nothing proposed.
    for (let k = 0; k < 5; k++) nav.toPrev();
    expect({ ...state(), proposal: key(nav.proposal) }).toEqual({ focus: 'a', spine: 'a', prev: 'a1', next: 'a2', proposal: null });
    expect(nav.toPrev()).toBe(true);
    expect(key(nav.proposal)).toBe('a1');
    // A fresh run moving left enters a from its last child; from c2y, up and on past c3 there is nothing.
    nav.focusOn(ix('c'));
    nav.toPrev();
    nav.toPrev();
    expect({ ...state(), proposal: key(nav.proposal) }).toEqual({ focus: 'a', spine: 'a', prev: 'a2', next: 'c', proposal: null });
    nav.focusOn(ix('c2y'));
    expect([key(nav.prev), key(nav.next)]).toEqual(['c2x', null]);
  });

  it('wraps round among the root\'s children', () => {
    const { nav, key, ix } = setup({}, 'cut', false);
    nav.setWrap(true);
    nav.focusOn(ix('c3'));
    expect(key(nav.next)).toBe('a');
    nav.focusOn(ix('a'));
    nav.toPrev();
    nav.toPrev();
    expect(key(nav.focus)).toBe('c');
    // A terminal under the root steps through its siblings round the circle, as a dial does.
    nav.focusOn(ix('b'));
    expect([key(nav.prev), key(nav.next)]).toEqual(['a', 'c']);
  });

  it('steps by effective depth in depth mode', () => {
    const { nav, key, state, ix } = setup({}, 'depth');
    nav.focusOn(ix('c1'));
    expect(nav.level).toBe(2);
    expect(nav.levelNodes().map(key)).toEqual(['a1', 'a2', 'c1', 'c2', 'c3']);
    nav.toPrev();
    expect(state()).toEqual({ focus: 'a2', spine: 'a2', prev: 'a1', next: 'c1' });
    expect(nav.midBranch).toBe(false);
    nav.setSideways('cut');
    expect(nav.sideways).toBe('cut');
    expect(key(nav.next)).toBe('c2x');
  });

  it('treats a comb head as one multi-way fork', () => {
    const { nav, state, key, ix } = setup({ combs: [{ head: 0, bottom: 1 }] });
    expect(nav.levelNodes().map(key)).toEqual(['a1', 'a2', 'b', 'c1', 'c2', 'c3']);
    expect(state()).toEqual({ focus: 'r', spine: 'r', prev: 'b', next: 'c1' });
    nav.toNext();
    nav.toNext();
    nav.toChild();
    expect(key(nav.focus)).toBe('c2');
    expect(key(nav.parentTarget)).toBe('r');
    // absorbed forks resolve to their comb head
    nav.focusOn(ix('a'));
    expect(key(nav.focus)).toBe('r');
  });

  it('places sideways markers on the depth line', () => {
    const { nav, ix } = setup();
    nav.focusOn(ix('c'));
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
    expect(key(nav.run)).toBe('c');
    nav.update(simplify(orderTree(t, 'insertion'), { collapsed: [ix('c')] }));
    expect(key(nav.focus)).toBe('c');
    expect(key(nav.run)).toBe('c');
    // Expanded again, it follows the memory back down.
    nav.update(simplify(orderTree(t, 'insertion')));
    expect(key(nav.run)).toBe('c2x');
  });

  it('returns to the remembered path when pruning is undone', () => {
    const { t, nav, ix, key } = setup();
    nav.focusOn(ix('c2y'));
    nav.focusOn(ix('a1'));
    // prune c2's children: c2 becomes a terminal and the remembered spine through c is hidden
    nav.update(simplify(orderTree(t, 'insertion'), { prune: (i) => t.parent(i) === ix('c2') }));
    nav.focusOn(ix('c'));
    expect(key(nav.run)).toBe('c2');
    nav.update(simplify(orderTree(t, 'insertion')));
    nav.toRoot();
    nav.focusOn(ix('c'));
    expect(key(nav.run)).toBe('c2y');
  });

  it('follows the spine down when the tree grows under it', () => {
    const { t, nav, ix, key } = setup();
    nav.focusOn(ix('b'));
    t.add('b1', 'b');
    t.add('b2', 'b', { length: 2 });
    nav.update(simplify(orderTree(t, 'insertion')));
    expect(key(nav.focus)).toBe('b');
    expect(key(nav.run)).toBe('b');
    expect(nav.remember(t.indexOf('b2'))).toBe(true);
    expect(key(nav.run)).toBe('b2');
    expect(key(nav.focus)).toBe('b');
  });

  it('moves the focus up when the run remembered lies outside it', () => {
    const { nav, ix, key } = setup();
    nav.focusOn(ix('c2'), { at: 1.5 });
    nav.remember(ix('c3'));
    expect(key(nav.focus)).toBe('c');
    expect(nav.remember(ix('c'))).toBe(true);
    expect(key(nav.run)).toBe('c');
    expect(() => nav.remember(99)).toThrow(/navigable node/);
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
    expect([nav.focus, nav.run, nav.prev, nav.next]).toEqual([-1, -1, -1, -1]);
    expect(nav.toRoot()).toBe(false);
    other.add('x', null);
    other.add('y', 'x');
    nav.update(simplify(orderTree(other)));
    expect(nav.focus).toBe(0);
    expect(nav.run).toBe(0);
  });

  it('proposes the children of a fork whose children are all zero-length', () => {
    const t = fromHierarchy<N>(
      { k: 'r', children: [{ k: 'x', len: 0, children: [{ k: 'x1', len: 0 }, { k: 'x2', len: 0 }] }, { k: 'y' }] },
      { key: (d) => d.k, length: (d) => d.len },
    );
    const nav = new Navigator(simplify(orderTree(t, 'insertion')));
    nav.focusOn(t.indexOf('x'));
    expect([nav.run, nav.prev, nav.next]).toEqual(['x', 'x1', 'x2'].map((k) => t.indexOf(k)));
    nav.toNext();
    nav.toChild();
    expect(nav.focus).toBe(t.indexOf('x2'));
  });
});

describe('Navigator random walks on fixtures', () => {
  const cases = SHAPES.flatMap((shape) => (['cut', 'depth', 'nodes', 'subtree'] as const).map((mode) => [shape, mode] as const));

  it.each(cases)('%s, %s', (shape, how) => {
    const mode = how === 'depth' ? 'depth' : 'cut', mid = how === 'cut' || how === 'depth';
    const t = generate(shape, 150, 51);
    const opts = { prune: pruneShort(t, 0.01 * t.maxDistance), snap: 0.08 * t.maxDistance };
    // A subtree view: the largest fork below the root.
    const whole = simplify(orderTree(t), opts);
    const forks = Array.from({ length: t.size }, (_, i) => i).filter((i) => i !== t.root && whole.navigable(i) && !whole.terminal[i]);
    const root = how === 'subtree' && forks.length ? forks.sort((a, b) => whole.termCount(b) - whole.termCount(a))[0]! : t.root;
    const s = simplify(orderTree(t), { ...opts, root });
    const nav = new Navigator(s, { sideways: mode, midBranch: mid });
    const ord = s.ordering, r = rng(shape.length * 3 + (how === 'cut' ? 0 : how === 'depth' ? 1 : 2));
    const nodes = Array.from({ length: t.size }, (_, i) => i);

    // Past the ends, sideways moves go on to a fork outside the focus, that way in display order.
    const beyond = (n: number, f: number, d: number) =>
      n === -1 || (!s.terminal[n] && (d < 0 ? ord.preEnd[n]! <= ord.prePos[f]! : ord.prePos[n]! >= ord.preEnd[f]!));
    // The run of sideways moves so far, by direction: the opposite way retraces it instead.
    let run: number[] = [];
    const snap = () => [nav.focus, nav.focusDistance, nav.run, nav.proposal, nav.prev, nav.next, nav.cutDistance].join();
    const sideways = (d: number) => {
      const before = snap();
      if (!(d < 0 ? nav.toPrev() : nav.toNext())) return;
      if (run[run.length - 1] === -d) run.pop();
      else {
        run.push(d);
        // Retracing at once comes back exactly, and the move can be made again.
        if (r() < 0.3) {
          const after = snap();
          expect(d < 0 ? nav.toNext() : nav.toPrev()).toBe(true);
          expect(snap()).toBe(before);
          d < 0 ? nav.toPrev() : nav.toNext();
          expect(snap()).toBe(after);
        }
      }
    };
    const check = () => {
      const f = nav.focus, sp = nav.run, back = run[run.length - 1] ?? 0;
      // Within a run, the way back is the last move's start, checked when retracing.
      const prevOk = (want: boolean) => back > 0 || expect(want).toBe(true);
      const prevIs = (n: number | undefined) => back > 0 || expect(nav.prev).toBe(n);
      const nextIs = (n: number | undefined) => back < 0 || expect(nav.next).toBe(n);
      const nextOk = (want: boolean) => back < 0 || expect(want).toBe(true);
      expect(s.navigable(f)).toBe(true);
      expect(s.navigable(sp)).toBe(true);
      expect(ord.contains(f, sp)).toBe(true);
      // The focus never leaves the subtree, and the memory above it leads into it.
      expect(ord.contains(root, f)).toBe(true);
      const above = nav.remembered(t.root);
      if (above >= 0) expect(ord.contains(root, above)).toBe(true);
      const p = s.effParent[f]!;
      // Depth positions, which snapping moves; a snapped fork can sit level with its parent.
      expect(nav.focusDistance).toBeLessThanOrEqual(s.y[f]!);
      if (p >= 0 && s.y[f]! > s.y[p]!) expect(nav.focusDistance).toBeGreaterThan(s.y[p]!);
      const pr = nav.proposal;
      if (!nav.midBranch && !s.terminal[f] && nav.childTarget !== f) {
        // At a fork: sideways proposes the children either side of the proposal, the spine's child, or the middle gap.
        const ks = s.effChildren(f), cur = pr >= 0 ? pr : (ks.find((c) => ord.contains(c, sp)) ?? -1), k = ks.indexOf(cur);
        if (pr >= 0) expect(s.effParent[pr]).toBe(f);
        expect(nav.childTarget).toBe(cur);
        const lo = k >= 0 ? k - 1 : ks.indexOf(nav.prev), hi = k >= 0 ? k + 1 : lo + 1;
        if (lo >= 0) prevIs(ks[lo]);
        else prevOk(beyond(nav.prev, f, -1));
        if (hi < ks.length) nextIs(ks[hi]);
        else nextOk(beyond(nav.next, f, 1));
      } else if (!mid) {
        // Discrete: always at a node, stepping between a terminal's siblings.
        expect(pr).toBe(-1);
        expect(nav.focusDistance).toBe(s.y[f]);
        const q = s.effParent[f]!, ks = q >= 0 ? s.effChildren(q) : [], k = ks.indexOf(f);
        if (k > 0) prevIs(ks[k - 1]);
        else prevOk(beyond(nav.prev, f, -1));
        if (k < ks.length - 1) nextIs(ks[k + 1]);
        else nextOk(beyond(nav.next, f, 1));
      } else {
        expect(pr).toBe(-1);
        const level = nav.levelNodes(), i = level.findIndex((m) => ord.contains(m, sp));
        expect(i).toBeGreaterThanOrEqual(0);
        prevIs(i > 0 ? level[i - 1] : -1);
        nextIs(i < level.length - 1 ? level[i + 1] : -1);
      }
      // the level is an antichain: no member contains another
      const list = nav.levelNodes();
      for (let k = 1; k < list.length; k++) expect(ord.prePos[list[k]!]!).toBeGreaterThanOrEqual(ord.preEnd[list[k - 1]!]!);
    };

    for (let step = 0; step < 150; step++) {
      const m = r();
      if (m < 0.2) {
        if (nav.toParent()) run = [];
      } else if (m < 0.45) {
        if (nav.toChild()) run = [];
      } else if (m < 0.65) sideways(-1);
      else if (m < 0.85) sideways(1);
      else {
        const n = nodes[Math.floor(r() * nodes.length)]!;
        nav.focusOn(n, { at: t.distance(n) - r() * t.length(n) });
        run = [];
      }
      check();
      // child then parent comes back to the same node
      if (step % 10 === 0 && !nav.midBranch && nav.childTarget >= 0 && nav.childTarget !== nav.focus) {
        const f = nav.focus;
        nav.toChild();
        nav.toParent();
        expect(nav.focus).toBe(f);
        run = [];
      }
    }

    // walking sideways visits the whole level in order, both ways
    // From a terminal, the walk crosses forks on its line too.
    nav.focusOn(s.terminals[Math.floor(r() * s.terminals.length)]!);
    if (!mid) return;
    const list = nav.levelNodes(), start = list.findIndex((m) => ord.contains(m, nav.run));
    const seen = [list[start]];
    while (nav.toNext()) seen.push(nav.focus);
    expect(seen).toEqual(list.slice(start));
    expect(nav.levelNodes()).toEqual(list);
    const back = [nav.focus];
    while (nav.toPrev()) back.push(nav.focus);
    expect(back).toEqual(list.slice().reverse());
  });
});

describe('spineFor', () => {
  it('predicts the spine a focus move would give, without remembering anything', () => {
    const t = generate('bd', 120, 9), s = simplify(orderTree(t)), r = rng(4);
    const nav = new Navigator(s);
    for (let k = 0; k < 300; k++) {
      const n = Math.floor(r() * t.size);
      if (!s.navigable(n)) continue;
      const before = nav.memory.snapshot(), predicted = nav.runFor(n);
      expect(nav.memory.snapshot()).toEqual(before);
      nav.focusOn(n);
      expect(nav.run).toBe(predicted);
    }
    expect(nav.runFor(-1)).toBe(-1);
  });
});

describe('update after a cut', () => {
  it('follows the memory back down when what it leads to is shown again', () => {
    const t = generate('bd', 40, 3), ord = orderTree(t), full = simplify(ord);
    const nav = new Navigator(full), deep = full.terminals[7]!;
    nav.focusOn(deep);
    nav.toRoot();
    const top = t.children(t.root).find((c) => ord.contains(c, deep))!;
    // Hide only the child of top that leads to the remembered end: top stays a fork.
    const cut = simplify(ord, { prune: (i) => t.parent(i) === top && ord.contains(i, deep) });
    expect(cut.terminal[top]).toBe(0);
    nav.update(cut);
    expect(nav.run).toBe(top);
    nav.update(simplify(ord));
    expect(nav.run).toBe(deep);
  });
});

describe('memoryPath', () => {
  it('follows the memory below a node through hidden nodes to where it stops', () => {
    const { t, nav, ix, key } = setup();
    nav.focusOn(ix('c2y'));
    const path = (k: string) => nav.memoryPath(ix(k)).map(key);
    expect(path('r')).toEqual(['c', 'c2', 'c2y']);
    expect(path('c')).toEqual(['c2', 'c2y']);
    // Nothing remembered inside, or a leaf.
    expect(path('a')).toEqual([]);
    expect(path('c2y')).toEqual([]);
    // Hidden by a cut, the path is the same: it's read from the whole tree.
    const cut = simplify(orderTree(t, 'insertion'), { prune: (i) => i === ix('c2') || i === ix('c2x') || i === ix('c2y') });
    const nav2 = new Navigator(cut, { memory: nav.memory });
    expect(nav2.memoryPath(ix('c')).map(key)).toEqual(['c2', 'c2y']);
  });
});
