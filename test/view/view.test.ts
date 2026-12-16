// The view as a whole, through its public API and the canvas's events: what it emits, what
// clicks and hover pick, the ghost, the interest cut, shared memory and bound options. These pin
// its behaviour for refactoring; the pipeline stages it composes are tested on their own.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { Memory } from '../../src/nav/memory.js';
import { bindOptions, optionDefaults, optionsTree } from '../../src/ui/options.js';
import { Page } from '../../src/ui/page.js';
import type { CladoscopeEvents, CladoscopeOptions } from '../../src/view/cladoscope.js';
import type { LabelLayout } from '../../src/view/label.js';
import { generate } from '../fixtures/generators.js';
import { makeView, onBranch, pointer, settle, useFakeDom, type FakeElement } from './dom.js';

beforeEach(useFakeDom);

interface N {
  name: string;
  length?: number;
  children?: N[];
}
//        r
//      /   \
//     a     d (3)
//    / \
// b (2) c
const tree = fromHierarchy<N>(
  { name: 'r', children: [{ name: 'a', children: [{ name: 'b', length: 2 }, { name: 'c' }] }, { name: 'd', length: 3 }] },
  { key: (n) => n.name, length: (n) => n.length ?? 1 },
);
const ix = (k: string) => tree.indexOf(k);
const key = (i: number) => (i < 0 ? null : tree.key(i));

// Every event the view emits, in order, with node indices as keys.
function record(view: { on<K extends keyof CladoscopeEvents>(type: K, fn: (e: CladoscopeEvents[K]) => void): () => void }) {
  const log: string[] = [];
  view.on('focuschange', (e) => log.push(`focus ${key(e.focus)} from ${key(e.previous)}`));
  view.on('proposalchange', (e) => log.push(`proposal ${key(e.proposal)}`));
  view.on('change', (e) => log.push(`change ${key(e.focus)} ${key(e.run)}`));
  return log;
}

describe('events', () => {
  it('reports each move once, focus and proposal before change, and nothing for a move that goes nowhere', async () => {
    const { view } = makeView(tree, { order: 'insertion' });
    const log = record(view);
    expect(view.move('next')).toBe(true);
    // A proposal moves the run too.
    expect(log).toEqual(['proposal d', 'change r d']);
    log.length = 0;
    view.move('child');
    expect(log).toEqual(['focus d from r', 'proposal null', 'change d d']);
    log.length = 0;
    view.focusOn(ix('b'));
    expect(log).toEqual(['focus b from d', 'change b b']);
    log.length = 0;
    expect(view.move('child')).toBe(false);
    expect(view.focusOn(ix('b'))).toBe(false);
    view.setOptions({ bend: 0.5 });
    await settle();
    expect(log).toEqual([]);
  });

  it('reports a move along a branch as a focus change, with its depth', () => {
    const { view } = makeView(tree, { order: 'insertion', midBranch: true });
    const at: number[] = [];
    view.on('focuschange', (e) => at.push(e.at));
    view.focusOn(ix('d'), { at: 1.5 });
    view.focusOn(ix('d'), { at: 2 });
    expect(at).toEqual([1.5, 2]);
  });

  it('stops listening when asked, and on destroy, which also leaves the container and the memory', () => {
    const memory = new Memory();
    const { view, host, canvas } = makeView(tree, { memory });
    const seen: number[] = [];
    const off = view.on('focuschange', (e) => seen.push(e.focus));
    view.focusOn(ix('a'));
    off();
    view.focusOn(ix('d'));
    expect(seen).toEqual([ix('a')]);
    expect(host.childCount).toBe(1);
    view.destroy();
    expect(host.childCount).toBe(0);
    expect(canvas.listenerCount()).toBe(0);
    // A change to the memory no longer reaches it.
    expect(() => memory.set('r', 'b')).not.toThrow();
  });
});

describe('pointer', () => {
  it('focuses the branch clicked, and reports what the pointer is over', async () => {
    const { view, canvas } = makeView(tree, { order: 'insertion' });
    await settle();
    const hovered: unknown[] = [];
    view.on('hover', (e) => hovered.push(key(e.node)));
    pointer.move(canvas, onBranch(view, ix('d')));
    pointer.move(canvas, onBranch(view, ix('d')));
    pointer.leave(canvas);
    expect(hovered).toEqual(['d', null]);
    pointer.click(canvas, onBranch(view, ix('b')));
    expect([key(view.focus), key(view.run)]).toEqual(['b', 'b']);
  });

  it('lands on a node clicked on its label, over the nearest branch', async () => {
    // c's tip stops short of b's and d's either side: past it, the nearest branch at that depth is theirs.
    const { view, canvas } = makeView(tree, { order: 'insertion', orientation: 'right', nearest: true, label: (i) => `label of ${key(i)}` });
    await settle();
    const tip = view.lane(ix('c'))!.end;
    pointer.click(canvas, [tip[0] + 7 + 30, tip[1] + 2]);
    expect(key(view.focus)).toBe('c');
    // Below the label's line, past its text, the nearest branch as before.
    view.focusOn(ix('r'));
    pointer.click(canvas, [tip[0] + 7 + 30, tip[1] + 14]);
    expect(key(view.focus)).not.toBe('c');
  });

  it("labels forks' branches by default with their own labels, and draws only what draw.labels shows", async () => {
    const drawnWith = async (opts: Partial<CladoscopeOptions<N>>) => {
      const { view } = makeView(tree, { order: 'insertion', label: (i) => String(key(i)), ...opts });
      await settle();
      const haloed: string[] = [];
      (view as unknown as { ctx: { strokeText: (t: string) => void } }).ctx.strokeText = (t) => haloed.push(t);
      (view as unknown as { kick(): void }).kick();
      vi.advanceTimersByTime(16);
      return haloed.sort();
    };
    const tips = await drawnWith({ draw: { labels: 'tips' } });
    const both = await drawnWith({});
    const forks = both.filter((t) => !tips.includes(t));
    expect(forks.length).toBeGreaterThan(0);
    expect(forks.every((k) => !tree.isLeaf(ix(k)))).toBe(true);
    expect(await drawnWith({ draw: { labels: 'branches' } })).toEqual(forks);
    expect(await drawnWith({ draw: { labels: 'none' } })).toEqual([]);
    // A callback's own text over the default.
    expect(await drawnWith({ branchLabel: (i) => (tree.isLeaf(i) ? null : `<${key(i)}>`), draw: { labels: 'branches' } })).toEqual(forks.map((k) => `<${k}>`).sort());
  });

  it('leaves a trail of labels where it passes, held while pointed at, then fading', async () => {
    const { view, canvas } = makeView(tree, { order: 'insertion', trails: 250, label: (i) => String(key(i)), draw: { labels: 'tips' } });
    await settle();
    // Every label is haloed, and trail labels are drawn after the rest: what a frame draws past
    // the tip labels drawn with nothing pointed at.
    const haloed: string[] = [];
    (view as unknown as { ctx: { strokeText: (t: string) => void } }).ctx.strokeText = (t) => haloed.push(t);
    const frame = () => {
      haloed.length = 0;
      vi.advanceTimersByTime(16);
      return [...haloed];
    };
    (view as unknown as { kick(): void }).kick();
    const tips = frame().length;
    expect(tips).toBe(3);
    const drawn = () => frame().slice(tips);
    pointer.move(canvas, onBranch(view, ix('d')));
    pointer.move(canvas, onBranch(view, ix('b')));
    expect(drawn()).toEqual(['d', 'b']);
    // Still pointed at, b stays; d fades out, and frames stop once it has gone.
    vi.advanceTimersByTime(300);
    expect(frame()).toEqual([]);
    view.setOptions({ bend: 0 });
    expect(drawn()).toEqual(['b']);
    pointer.leave(canvas);
    vi.advanceTimersByTime(300);
    expect(drawn()).toEqual([]);
  });

  describe('dragging the focus', () => {
    const at = (c: FakeElement, type: string, [x, y]: readonly [number, number]) => c.dispatch(type, { clientX: x, clientY: y, pointerId: 1, button: 0 });
    async function start() {
      const { view, canvas } = makeView(tree, { order: 'insertion', midBranch: true });
      view.focusOn(ix('c'));
      await settle();
      const ghost = () => key((view as unknown as { ghostEnd: number }).ghostEnd);
      const state = () => [key(view.focus), key(view.run), ghost()];
      // The focus ring is at c's own end.
      at(canvas, 'pointerdown', view.lane(ix('c'))!.end);
      return { view, canvas, state };
    }

    it('moves along the spine, ghosts another thread, and commits on release', async () => {
      const { view, canvas, state } = await start();
      at(canvas, 'pointermove', onBranch(view, ix('a')));
      expect(state()).toEqual(['a', 'c', null]);
      expect(view.navigator.focusDistance).toBeCloseTo(0.5, 1);
      // Off the spine the focus waits where it began, and the ghost shows where a release goes.
      at(canvas, 'pointermove', onBranch(view, ix('b')));
      expect(state()).toEqual(['c', 'c', 'b']);
      at(canvas, 'pointerup', onBranch(view, ix('b')));
      expect(state()).toEqual(['b', 'b', null]);
    });

    it('lifts the focus to a press held still, with the ghost, then drags it from there', async () => {
      const { view, canvas, state } = await start();
      at(canvas, 'pointerup', view.lane(ix('c'))!.end);
      // A press on another thread, held: nothing until the hold, then the ghost there.
      at(canvas, 'pointerdown', onBranch(view, ix('b')));
      vi.advanceTimersByTime(300);
      expect(state()).toEqual(['c', 'c', null]);
      vi.advanceTimersByTime(150);
      expect(state()).toEqual(['c', 'c', 'b']);
      // Dragged from there back onto the spine, the focus moves along it; released, it stays.
      at(canvas, 'pointermove', onBranch(view, ix('a')));
      expect(state()).toEqual(['a', 'c', null]);
      at(canvas, 'pointerup', onBranch(view, ix('a')));
      expect(state()).toEqual(['a', 'c', null]);
      // A press that moves on before the hold is a pan, as before.
      const [x, y] = onBranch(view, ix('b'));
      at(canvas, 'pointerdown', [x, y]);
      at(canvas, 'pointermove', [x + 30, y + 30]);
      vi.advanceTimersByTime(500);
      at(canvas, 'pointerup', [x + 30, y + 30]);
      expect(state()).toEqual(['a', 'c', null]);
    });

    it('cancels on leaving the box, or Esc, and the release then does nothing', async () => {
      for (const cancel of ['leave', 'esc']) {
        const { view, canvas, state } = await start();
        at(canvas, 'pointermove', onBranch(view, ix('a')));
        at(canvas, 'pointermove', onBranch(view, ix('b')));
        if (cancel === 'leave') at(canvas, 'pointermove', [-20, 50]);
        else canvas.dispatch('keydown', { key: 'Escape' });
        expect(state()).toEqual(['c', 'c', null]);
        at(canvas, 'pointermove', onBranch(view, ix('b')));
        at(canvas, 'pointerup', onBranch(view, ix('b')));
        expect(state()).toEqual(['c', 'c', null]);
      }
    });
  });

  it('steps on a touch swipe with the wheel navigating, a step per slot of travel, the finger dragging the tree', async () => {
    const { view, canvas } = makeView(tree, { order: 'insertion', wheel: 'navigate' });
    await settle();
    // Neighbouring leaves are a slot apart.
    const slot = Math.abs(view.lane(ix('c'))!.end[0] - view.lane(ix('b'))!.end[0]);
    // The finger drifts upwards as it goes, 8 px for every 10 across: more than a slot's worth by
    // the end, which would step down a level if the swipe didn't keep to the axis it started along.
    let y = 150;
    const touch = (type: string, x: number) => canvas.dispatch(type, { clientX: x, clientY: y, pointerId: 2, button: 0, pointerType: 'touch' });
    const swipe = (from: number, to: number) => {
      for (let x = from; Math.sign(to - from) * (to - x) >= 0; x += Math.sign(to - from) * 10) {
        touch('pointermove', x);
        y -= 8;
      }
    };
    touch('pointerdown', 380);
    // The finger moves left, pulling later children in: a slot's worth steps once, as the wheel turning down would.
    swipe(380, 380 - slot * 0.8);
    expect(view.navigator.proposal).toBe(-1);
    swipe(380 - slot * 0.8, 380 - slot * 1.5);
    expect(key(view.navigator.proposal)).toBe('d');
    // Back the other way, a slot's worth retraces it.
    swipe(380 - slot * 1.5, 380 - slot * 0.4);
    expect(view.navigator.proposal).toBe(-1);
    touch('pointerup', 0);
    expect(key(view.focus)).toBe('r');
  });

  it("doesn't click at the end of a drag, and pans instead", async () => {
    const { view, canvas } = makeView(tree, { order: 'insertion' });
    await settle();
    const [x, y] = onBranch(view, ix('d'));
    canvas.dispatch('pointerdown', { clientX: x, clientY: y, pointerId: 1, button: 0 });
    canvas.dispatch('pointermove', { clientX: x + 30, clientY: y + 30, pointerId: 1, button: 0 });
    canvas.dispatch('pointerup', { clientX: x + 30, clientY: y + 30, pointerId: 1, button: 0 });
    expect(key(view.focus)).toBe('r');
  });

  it('with midBranch, a click partway up a branch puts the focus there', async () => {
    const { view, canvas } = makeView(tree, { order: 'insertion', midBranch: true });
    await settle();
    pointer.click(canvas, onBranch(view, ix('d')));
    expect(key(view.focus)).toBe('d');
    expect(view.navigator.focusDistance).toBeCloseTo(1.5, 1);
  });

  it('picks nothing off the tree, unless picking the nearest branch', async () => {
    const off = makeView(tree, { order: 'insertion' }), near = makeView(tree, { order: 'insertion', nearest: true });
    await settle();
    // Beside d's branch, far from any line, at its depth.
    const [x, y] = onBranch(off.view, ix('d'));
    const beside: [number, number] = [x + 25, y];
    pointer.click(off.canvas, beside);
    pointer.click(near.canvas, beside);
    expect(key(off.view.focus)).toBe('r');
    expect(key(near.view.focus)).toBe('d');
  });
});

describe('keys and wheel', () => {
  const key$ = (c: FakeElement, k: string, mods = {}) => c.dispatch('keydown', { key: k, ...mods });

  it('move with the arrow keys as the orientation lays the tree out', () => {
    const { view, canvas } = makeView(tree, { order: 'insertion', orientation: 'right' });
    // Depth grows rightwards: right goes down a level, down proposes the next child.
    expect(key$(canvas, 'ArrowDown')).toBe(true);
    key$(canvas, 'ArrowRight');
    expect(key(view.focus)).toBe('d');
    key$(canvas, 'ArrowLeft');
    expect(key(view.focus)).toBe('r');
    // Modified keys are left to the page.
    expect(key$(canvas, 'ArrowRight', { ctrlKey: true })).toBe(false);
    expect(key(view.focus)).toBe('r');
  });

  it('takes W, A, S and D as the arrows with keys: wasd, and Enter or Space as down', () => {
    const { view, canvas } = makeView(tree, { order: 'insertion', orientation: 'right' });
    expect(key$(canvas, 's')).toBe(false);
    view.setOptions({ keys: 'wasd' });
    key$(canvas, 'S');
    key$(canvas, 'd');
    expect(key(view.focus)).toBe('d');
    // Down follows the spine back from the root, by Space or Enter.
    for (const k of [' ', 'Enter']) {
      key$(canvas, 'a');
      expect(key(view.focus)).toBe('r');
      key$(canvas, k);
      expect(key(view.focus)).toBe('d');
    }
  });

  it('zooms with the wheel in zoom mode, as Ctrl+wheel does in any', async () => {
    const pitch = (v: { lane(i: number): { end: readonly [number, number] } | null }) => Math.abs(v.lane(ix('c'))!.end[0] - v.lane(ix('b'))!.end[0]);
    for (const [opts, mods] of [[{ wheel: 'zoom' as const }, {}], [{}, { ctrlKey: true }]] as const) {
      const { view, canvas } = makeView(tree, { order: 'insertion', duration: 0, ...opts });
      await settle();
      const before = pitch(view);
      canvas.dispatch('wheel', { deltaY: -50, deltaX: 0, deltaMode: 0, clientX: 200, clientY: 150, ...mods });
      await settle();
      expect(pitch(view)).toBeGreaterThan(before * 1.2);
      expect(key(view.focus)).toBe('r');
    }
  });

  it('steps through the tree with the wheel, gathering small travel into whole steps', () => {
    const { view, canvas } = makeView(tree, { order: 'insertion', wheel: 'navigate' });
    const wheel = (deltaY: number, mods = {}) => canvas.dispatch('wheel', { deltaY, deltaX: 0, deltaMode: 0, ...mods });
    wheel(30, { shiftKey: true });
    expect(view.navigator.proposal).toBe(-1);
    wheel(30, { shiftKey: true });
    expect(key(view.navigator.proposal)).toBe('d');
    wheel(60);
    expect(key(view.focus)).toBe('d');
    // Turning back answers at once, without first undoing travel the other way.
    wheel(20);
    wheel(-50);
    expect(key(view.focus)).toBe('r');
    // A pause forgets partial travel.
    wheel(30);
    vi.advanceTimersByTime(300);
    wheel(30);
    expect(key(view.focus)).toBe('r');
    wheel(30);
    expect(key(view.focus)).toBe('d');
  });
});

describe('activate', () => {
  //        r
  //      /   \
  //    go     d
  //   /  \
  //  x:0  y:0
  const actions = fromHierarchy<N>(
    { name: 'r', children: [{ name: 'go', children: [{ name: 'x', length: 0 }, { name: 'y', length: 0 }] }, { name: 'd' }] },
    { key: (n) => n.name, length: (n) => n.length ?? 1 },
  );
  const at = (k: string) => actions.indexOf(k), name = (i: number) => (i < 0 ? null : actions.key(i));
  const make = (options = {}) => {
    const v = makeView(actions, { order: 'insertion', activate: true, ...options });
    const ran: unknown[] = [];
    v.view.on('activate', (e) => ran.push(name(e.node)));
    return { ...v, ran };
  };

  it('draws labels upright below a downward row, a natural height making room for their lines', async () => {
    const row = fromHierarchy<N>({ name: 'p', children: [{ name: 'a', length: 0 }, { name: 'b', length: 0 }, { name: 'c', length: 0 }] }, { key: (n) => n.name, length: (n) => n.length ?? 1 });
    const label = (i: number) => `${row.key(i)}\nrun`;
    const make = (upright: boolean) => makeView(row, { orientation: 'down', order: 'insertion', activate: true, size: 'natural', duration: 0, draw: { axis: false, turn: { tips: upright ? 'level' : 'along' } }, label });
    const { host } = make(true);
    await settle();
    // Two lines of 13 px, 7 px out from the tips and 6 px to spare, under the top margin: no depth to show.
    expect(host.style.height).toBe(`${30 + 7 + 26 + 6}px`);
    // Along depth instead, the widest line's width.
    const along = make(false);
    await settle();
    expect(along.host.style.height).not.toBe(host.style.height);
  });

  it('runs a zero-length leaf clicked anywhere on its label, in the look of lanes outlined at full reach', async () => {
    // A row of actions has no depth: its labels are all margin, which its lanes run on through.
    const row = fromHierarchy<N>({ name: 'p', children: [{ name: 'a', length: 0 }, { name: 'bb', length: 0 }, { name: 'c', length: 0 }] }, { key: (n) => n.name, length: (n) => n.length ?? 1 });
    const label = (i: number) => `${row.key(i)} label`;
    const { view, canvas } = makeView(row, { orientation: 'down', order: 'insertion', activate: true, size: 'natural', duration: 0, draw: { axis: false, lanes: 'outline', reach: 'full' }, label });
    const ran: unknown[] = [];
    view.on('activate', (e) => ran.push(row.key(e.node)));
    await settle();
    const [x, y] = onBranch(view, row.indexOf('bb'));
    // Past the tip, where the label is, not on the tip itself; and the neighbour's the same way.
    pointer.click(canvas, [x + 3, y + 12]);
    expect([row.key(view.focus), ran]).toEqual(['p', ['bb']]);
    const [xc, yc] = onBranch(view, row.indexOf('c'));
    pointer.click(canvas, [xc - 3, yc + 12]);
    expect([row.key(view.focus), ran]).toEqual(['p', ['bb', 'c']]);
  });

  it("lands on a fork clicked on its ring, though its actions' lanes start under it", async () => {
    const { view, canvas, ran } = make({ orientation: 'right', draw: { lanes: 'outline' } });
    await settle();
    const lane = view.lane(at('x'))!, [fx, fy] = view.lane(at('go'))!.end;
    // Just past the fork, a little towards x: in x's lane, and on the fork's ring.
    const [px, py] = [fx + 5, fy + Math.sign(lane.end[1] - fy) * 3];
    expect(view.lane(at('x'))!.v1).toBeGreaterThan(view.lane(at('x'))!.v0);
    pointer.click(canvas, [px, py]);
    expect([name(view.focus), ran]).toEqual(['go', []]);
    // Further out in the lane, the action runs.
    pointer.click(canvas, [fx + 12, lane.end[1]]);
    expect([name(view.focus), ran]).toEqual(['go', ['x']]);
  });

  it('steps through actions with the wheel, proposing each sideways and running one on down', () => {
    const { view, canvas, ran } = make({ wheel: 'navigate' });
    const wheel = (deltaY: number, mods = {}) => canvas.dispatch('wheel', { deltaY, deltaX: 0, deltaMode: 0, ...mods });
    view.focusOn(at('go'));
    // One way from the fork proposes one action, the other way (from the fork again) the other.
    const seen = new Set<unknown>();
    for (const d of [60, -60]) {
      view.focusOn(at('go'));
      wheel(d, { shiftKey: true });
      seen.add(name(view.proposal));
    }
    expect(seen).toEqual(new Set(['x', 'y']));
    const proposed = name(view.proposal);
    wheel(60);
    expect([name(view.focus), name(view.run), ran]).toEqual(['go', proposed, [proposed]]);
  });

  it('runs a zero-length leaf on down, keeping the focus at its fork and the spine on the leaf', () => {
    const { view, ran } = make();
    view.focusOn(at('go'));
    view.move('next');
    expect(view.move('child')).toBe(true);
    expect([name(view.focus), name(view.run), ran]).toEqual(['go', 'y', ['y']]);
    // Down again follows the spine to the same leaf, and runs it again.
    view.move('child');
    expect([name(view.focus), ran]).toEqual(['go', ['y', 'y']]);
  });

  it('runs a leaf from the leaf itself, where down has nowhere to go', () => {
    const { view, ran } = make();
    view.focusOn(at('d'));
    expect(view.move('child')).toBe(true);
    expect([name(view.focus), ran]).toEqual(['d', ['d']]);
  });

  it('runs a zero-length leaf on a click', async () => {
    const { view, canvas, ran } = make({ nearest: true, orientation: 'right' });
    view.focusOn(at('go'));
    await settle();
    const l = view.lane(at('y'))!;
    pointer.click(canvas, [l.end[0], l.end[1]]);
    expect([name(view.focus), name(view.run), ran]).toEqual(['go', 'y', ['y']]);
  });

  it('runs any leaf as the focus arrives on it, by down or a click, with arrive, and never sideways', async () => {
    const { view, canvas, ran } = make({ activate: 'arrive', nearest: true, orientation: 'right' });
    view.move('next');
    view.move('next');
    expect(ran).toEqual([]);
    view.move('child');
    expect([name(view.focus), ran]).toEqual(['d', ['d']]);
    view.focusOn(at('r'));
    await settle();
    const [x, y] = onBranch(view, at('d'));
    pointer.click(canvas, [x, y]);
    expect([name(view.focus), ran]).toEqual(['d', ['d', 'd']]);
    // Sideways from leaf to leaf runs nothing.
    const row = fromHierarchy<N>({ name: 'p', children: [{ name: 'a' }, { name: 'b' }] }, { key: (n) => n.name });
    const list = makeView(row, { order: 'insertion', activate: 'arrive' }).view, listRan: unknown[] = [];
    list.on('activate', (e) => listRan.push(e.node));
    list.focusOn(row.indexOf('a'));
    list.move('next');
    expect([row.key(list.focus), listRan]).toEqual(['b', []]);
  });

  it('does nothing of the kind when off: down lands on the leaf, and focusing never runs', () => {
    const { view, ran } = make({ activate: false });
    view.focusOn(at('go'));
    view.move('next');
    view.move('child');
    expect([name(view.focus), ran]).toEqual(['y', []]);
    const on = make();
    on.view.focusOn(at('x'));
    expect(on.ran).toEqual([]);
  });
});

describe('straight', () => {
  it("off, holds the tree still whatever the focus, and lines up the focus's own branch", async () => {
    const { view } = makeView(tree, { order: 'insertion', straight: false, trace: true });
    await settle();
    const plain = Array.from(view.layout.x);
    view.focusOn(ix('b'));
    await settle();
    expect(Array.from(view.layout.x)).toEqual(plain);
    // a still sits between b and c, b off the column it would make straightened.
    expect(view.layout.x[ix('a')]).not.toBe(view.layout.x[ix('b')]);
    const sc = (v: object) => (v as { scTo: { centre: number } }).scTo.centre;
    expect(sc(view)).toBe(view.layout.x[ix('b')]);
    view.move('parent');
    await settle();
    expect(sc(view)).toBe(view.layout.x[ix('a')]);
  });
});

describe('colour clades', () => {
  it('set at runtime, colours the clades or clears them at once', async () => {
    const { view } = makeView(tree);
    const clades = () => Array.from((view as unknown as { clades: Int16Array }).clades);
    await settle();
    expect(clades().some((k) => k >= 0)).toBe(true);
    view.setOptions({ colourClades: false });
    expect(clades().every((k) => k === -1)).toBe(true);
    view.setOptions({ colourClades: true });
    expect(clades().some((k) => k >= 0)).toBe(true);
  });
});

describe('ghost', () => {
  it('lays out the spine a click would make, without choosing it, and drops it when the pointer leaves', async () => {
    const memory = new Memory();
    const { view, canvas } = makeView(tree, { order: 'insertion', ghost: true, memory });
    await settle();
    const log = record(view), before = memory.snapshot();
    pointer.move(canvas, onBranch(view, ix('d')));
    expect(view.layout.spine).toBe(ix('d'));
    expect(view.run).toBe(ix('r'));
    expect(memory.snapshot()).toEqual(before);
    expect(log).toEqual([]);
    pointer.leave(canvas);
    expect(view.layout.spine).toBe(ix('r'));
  });

  it('rings where a click would put the focus: partway up a branch along branches, else at the node', async () => {
    const hoverAt = (v: object) => (v as { hoverAt: number }).hoverAt;
    for (const midBranch of [true, false]) {
      const { view, canvas } = makeView(tree, { order: 'insertion', midBranch });
      await settle();
      const at = onBranch(view, ix('d'));
      pointer.move(canvas, at);
      const ringed = hoverAt(view);
      // d's branch runs from depth 0 to 3: halfway along it, or at its tip.
      expect(ringed).toBeCloseTo(midBranch ? 1.5 : 3, 6);
      pointer.click(canvas, at);
      expect([key(view.focus), view.navigator.focusDistance]).toEqual(['d', ringed]);
    }
  });

  it('keeps the live spine straight from where the two part, without trace too', async () => {
    const { view, canvas } = makeView(tree, { order: 'insertion', ghost: true, trace: false });
    view.focusOn(ix('b'));
    await settle();
    pointer.move(canvas, onBranch(view, ix('d')));
    expect(view.layout.spine).toBe(ix('d'));
    // a, below where they part at the root, sits over b rather than between b and c.
    expect(view.layout.x[ix('a')]).toBe(view.layout.x[ix('b')]);
  });

  it('without trace, ends the ghost at the node pointed at, which stays where it rests, whatever was visited below it', async () => {
    const { view, canvas } = makeView(tree, { order: 'insertion', ghost: true, trace: false });
    // b was visited, and nothing remembers it once the focus moves on to d.
    view.focusOn(ix('b'));
    view.focusOn(ix('d'));
    await settle();
    const rest = view.layout.x[ix('a')];
    pointer.move(canvas, onBranch(view, ix('a')));
    // Nothing below a to run on to: the ghost ends there, and a stays put.
    expect((view as unknown as { ghostEnd: number }).ghostEnd).toBe(ix('a'));
    expect(view.layout.x[ix('a')]).toBe(rest);
  });

  it('becomes the spine on a click, keeping the layout it showed; only the camera follows', async () => {
    const { view, canvas } = makeView(tree, { order: 'insertion', ghost: true });
    await settle();
    pointer.move(canvas, onBranch(view, ix('b')));
    await settle();
    const ghosted = Array.from(view.layout.x);
    pointer.click(canvas, onBranch(view, ix('b')));
    await settle();
    expect(view.run).toBe(ix('b'));
    expect(Array.from(view.layout.x)).toEqual(ghosted);
  });

  it('waits for a move to land before showing, then looks under the pointer again by itself', async () => {
    // A still picture, so d's branch stays where it is as the spine moves.
    const { view, canvas } = makeView(tree, { order: 'insertion', ghost: true, anchor: 'still' });
    await settle();
    const at = onBranch(view, ix('d'));
    view.focusOn(ix('a'));
    pointer.move(canvas, at);
    expect(view.layout.spine).toBe(view.run);
    await settle();
    expect(view.layout.spine).toBe(ix('d'));
    expect(view.run).toBe(ix('a'));
  });
});

describe('interest cut', () => {
  const big = generate('bd', 300, 3);

  // The cut keeps the path from the root through the focus to the run's end, and the
  // nearest siblings of the focus and the end (the run's).
  function expectKept(view: { focus: number; run: number; simplified: { hidden: ArrayLike<boolean | number>; effParent: ArrayLike<number> } }) {
    const s = view.simplified, shown = (i: number) => !s.hidden[i];
    for (let i = view.run; i >= 0; i = big.parent(i)) expect(shown(i)).toBe(true);
    for (let i = view.focus; i >= 0; i = big.parent(i)) expect(shown(i)).toBe(true);
  }

  it('folds detail away, and cuts again around each new focus', async () => {
    const { view } = makeView(big, { interest: { volume: -18 }, wrap: true });
    await settle();
    const hiddenCount = () => Array.from(view.simplified.hidden).filter(Boolean).length;
    expect(hiddenCount()).toBeGreaterThan(0);
    const first = Array.from(view.simplified.hidden);
    for (let k = 0; k < 6; k++) {
      view.move('next');
      view.move('child');
      expectKept(view);
    }
    expect(Array.from(view.simplified.hidden)).not.toEqual(first);
    view.setOptions({ interest: { volume: -Infinity } });
    expect(hiddenCount()).toBe(0);
  });

  // Seeded presses, mostly sideways, so runs build up and retrace.
  function presses(count: number, seed: number) {
    const dirs = ['prev', 'next', 'prev', 'next', 'prev', 'next', 'child', 'parent'] as const, out: (typeof dirs)[number][] = [];
    for (let k = 0, x = seed; k < count; k++) {
      x = (x * 1103515245 + 12345) % 2 ** 31;
      out.push(dirs[x % dirs.length]!);
    }
    return out;
  }

  it('leaves every step where it would be without the cut', async () => {
    const configs = [{}, { wrap: true }, { midBranch: true }, { midBranch: true, sideways: 'depth' as const }, { midBranch: true, wrap: true }];
    for (const [c, opts] of configs.entries()) {
      const plain = makeView(big, { ...opts, duration: 0 }).view, cut = makeView(big, { ...opts, duration: 0, interest: { volume: -18 } }).view;
      await settle();
      let differs = false;
      for (const d of presses(400, c + 1)) {
        expect([cut.move(d), d]).toEqual([plain.move(d), d]);
        const at = (v: typeof plain) => [v.focus, v.run, v.navigator.proposal, v.navigator.focusDistance, v.navigator.cutDistance];
        expect(at(cut)).toEqual(at(plain));
        differs ||= cut.simplified.hidden.some(Boolean);
      }
      // The cut was cutting all along.
      expect(differs).toBe(true);
      // And a run of sideways moves retraces exactly.
      const start = [cut.focus, cut.run, cut.navigator.proposal];
      const moved = presses(12, c + 7).map(() => cut.move('next'));
      for (const m of moved.reverse()) if (m) cut.move('prev');
      expect([cut.focus, cut.run, cut.navigator.proposal]).toEqual(start);
    }
  });

  it('retraces sideways runs past forks that remember a choice', async () => {
    const options = optionsTree('v'), settings = new Memory(optionDefaults(options));
    const { view } = makeView(options, { memory: settings, order: 'insertion', orientation: 'right', interest: { volume: -6 }, lens: { depth: 2.5, leaf: 1.25 }, duration: 0 });
    await settle();
    view.focusOn(options.indexOf('v/navigation/wrap'));
    const at = () => [view.focus, view.run, view.navigator.proposal];
    // Focusing a setting folded away leads the spine down to its value.
    expect(view.run).toBe(options.indexOf('v/navigation/wrap/false'));
    // From one group across the next ones, then back: each step back restores the state before the step out.
    view.focusOn(options.indexOf('v/camera'));
    const states = [at()];
    for (let k = 0; k < 8; k++) {
      expect(view.move('next')).toBe(true);
      states.push(at());
    }
    for (let k = 7; k >= 0; k--) {
      view.move('prev');
      expect(at()).toEqual(states[k]);
    }
  });

  it('fits the volume to the view: the most detail that fits at 20 px a slot', async () => {
    const plot = (h: number) => h - 36 - 14, shown = (v: { simplified: { terminals: ArrayLike<number> } }) => v.simplified.terminals.length;
    const small = makeView(big, { orientation: 'right', duration: 0, interest: { volume: -Infinity, fit: true } }, { width: 400, height: 300 }).view;
    const tall = makeView(big, { orientation: 'right', duration: 0, interest: { volume: -Infinity, fit: true } }, { width: 400, height: 900 }).view;
    await settle();
    expect(shown(small) * 20).toBeLessThanOrEqual(plot(300));
    expect(shown(tall) * 20).toBeLessThanOrEqual(plot(900));
    expect(shown(tall)).toBeGreaterThan(shown(small));
    expect(small.fittedVolume).toBeGreaterThan(tall.fittedVolume);
    // The set volume is a floor.
    small.setOptions({ interest: { volume: 0, fit: true } });
    expect(small.fittedVolume).toBeGreaterThanOrEqual(0);
  });

  it('takes its slot from the option: a fit keeps fewer leaves at a larger one, a natural height grows with it', async () => {
    const plot = (h: number) => h - 36 - 14, shown = (v: { simplified: { terminals: ArrayLike<number> } }) => v.simplified.terminals.length;
    const fit = makeView(big, { orientation: 'right', duration: 0, interest: { volume: -Infinity, fit: true } }, { width: 400, height: 900 }).view;
    await settle();
    const at20 = shown(fit);
    fit.setOptions({ slot: 40 });
    await settle();
    expect(shown(fit) * 40).toBeLessThanOrEqual(plot(900));
    expect(shown(fit)).toBeLessThan(at20);
    const row = fromHierarchy<N>({ name: 'p', children: ['a', 'b', 'c'].map((name) => ({ name })) }, { key: (n) => n.name });
    const natural = makeView(row, { orientation: 'right', size: 'natural', duration: 0 }).view, h20 = natural.naturalHeight;
    natural.setOptions({ slot: 40 });
    expect(natural.naturalHeight - h20).toBe(3 * 20);
  });

  it('with follow fit, fits the focus after every move, from a fitted whole tree too', async () => {
    // Both start fitted to the whole tree; the plain one fits by hand, as F would.
    const cam = (v: object) => (v as { camTo: unknown }).camTo;
    const fitting = makeView(big, { duration: 0, follow: 'fit' }).view, plain = makeView(big, { duration: 0, follow: false }).view;
    await settle();
    for (const d of ['next', 'child', 'next', 'child', 'parent', 'next'] as const) {
      fitting.move(d);
      plain.move(d);
      plain.fitFocus();
      expect(cam(fitting)).toEqual(cam(plain));
    }
  });

  it('cuts to a count of leaves, wherever the camera is and wherever the pointer is', async () => {
    const shown = (v: { simplified: { terminals: ArrayLike<number> } }) => v.simplified.terminals.length;
    const { view, canvas } = makeView(big, { orientation: 'right', duration: 0, interest: { volume: -Infinity, leaves: 20 } }, { width: 400, height: 900 });
    await settle();
    expect(shown(view)).toBeLessThanOrEqual(20);
    expect(shown(view)).toBeGreaterThan(10);
    // Pointed at, moves still keep to the count, rather than only adding detail.
    pointer.move(canvas, [200, 100]);
    for (const d of ['next', 'child', 'next', 'child', 'parent', 'parent', 'next', 'child'] as const) {
      view.move(d);
      expect(shown(view)).toBeLessThanOrEqual(20);
    }
    view.setOptions({ interest: { volume: -Infinity, leaves: 100 } });
    expect(shown(view)).toBeGreaterThan(50);
  });

  it('fits a natural height to its cap, holds while pointed at, and stays as left', async () => {
    const opts = { orientation: 'right' as const, size: 'natural' as const, duration: 0, wrap: true, interest: { volume: -Infinity, fit: true } };
    const { view, canvas } = makeView(big, opts, undefined, { maxHeight: '250px' });
    await settle();
    expect(view.simplified.terminals.length * 20).toBeLessThanOrEqual(250 - 36 - 14);
    expect(view.simplified.terminals.length).toBeGreaterThan(3);
    // While pointed at, moves only lower the volume; leaving keeps it, and the next move fits afresh, as in a view never pointed at.
    const other = makeView(big, opts, undefined, { maxHeight: '250px' }).view;
    pointer.move(canvas, [200, 100]);
    let held = view.fittedVolume;
    for (const d of ['next', 'next', 'child', 'next', 'parent', 'prev', 'child'] as const) {
      view.move(d);
      other.move(d);
      expect(view.fittedVolume).toBeLessThanOrEqual(held);
      held = view.fittedVolume;
    }
    pointer.leave(canvas);
    await settle();
    expect(view.fittedVolume).toBe(held);
    expect(held).toBeLessThan(other.fittedVolume);
    view.move('parent');
    other.move('parent');
    expect(view.fittedVolume).toBe(other.fittedVolume);
  });

  it('cuts around a folded node to focus it', async () => {
    const { view } = makeView(big, { interest: { volume: -12 } });
    await settle();
    const folded = Array.from(view.simplified.hidden).findIndex((h, i) => h && big.isLeaf(i));
    expect(folded).toBeGreaterThan(0);
    expect(view.focusOn(folded)).toBe(true);
    expect(view.focus).toBe(folded);
    expectKept(view);
  });

  it('follows a choice made elsewhere in the memory', async () => {
    const memory = new Memory();
    const { view } = makeView(big, { interest: { volume: -12 }, memory });
    await settle();
    const folded = Array.from(view.simplified.hidden).findIndex((h, i) => h && big.isLeaf(i));
    // Another view chooses the folded leaf, all the way down from the root.
    const keys = [];
    for (let i = folded, p = big.parent(i); p >= 0; i = p, p = big.parent(p)) keys.push([big.key(p), big.key(folded)] as const);
    memory.restore(keys);
    await settle();
    expect(view.run).toBe(folded);
    expectKept(view);
  });
});

describe('shared memory', () => {
  it("follows another view's choices inside its focus, once, keeping its focus", async () => {
    const memory = new Memory();
    const one = makeView(tree, { order: 'insertion', memory }), two = makeView(tree, { order: 'insertion', memory });
    await settle();
    const log = record(two.view);
    one.view.focusOn(ix('c'));
    // Applied together after the change, not one entry at a time.
    expect(two.view.run).toBe(ix('r'));
    await settle();
    expect([key(two.view.focus), key(two.view.run)]).toEqual(['r', 'c']);
    expect(log).toEqual(['change r c']);
  });

  it('reaches a view of the whole from a subtree view', async () => {
    const memory = new Memory();
    const whole = makeView(tree, { order: 'insertion', memory }), sub = makeView(tree, { order: 'insertion', memory, root: 'a' });
    await settle();
    expect(key(sub.view.focus)).toBe('a');
    sub.view.focusOn(ix('b'));
    sub.view.move('root');
    expect(key(sub.view.focus)).toBe('a');
    await settle();
    expect(key(whole.view.run)).toBe('b');
  });
});

describe('one focus', () => {
  async function two(options: CladoscopeOptions<N> = {}) {
    const memory = new Memory(), page = new Page();
    const one = makeView(tree, { order: 'insertion', memory }), other = makeView(tree, { order: 'insertion', memory, midBranch: true, ...options });
    page.add(one.view);
    page.add(other.view);
    await settle();
    return { page, one, other };
  }

  it('makes the view last engaged active, and every other idle', async () => {
    const { page, one, other } = await two();
    expect([one.view.active, other.view.active]).toEqual([true, false]);
    other.canvas.dispatch('pointerenter');
    expect([one.view.active, other.view.active, page.active === other.view]).toEqual([false, true, true]);
    one.canvas.dispatch('keydown', { key: 'ArrowRight' });
    expect([one.view.active, other.view.active]).toEqual([true, false]);
    page.remove(other.view);
    expect(other.view.active).toBe(true);
  });

  it('splits the keys\' view and the pointer\'s while they differ, until the pointer, a key or a click settles it', async () => {
    const { page, one, other } = await two(), doc = document as unknown as FakeElement;
    const keysIn = (c: FakeElement) => doc.dispatch('focusin', { target: c });
    const split = () => [one.view.split, other.view.split];
    keysIn(one.canvas);
    expect(split()).toEqual([false, false]);
    other.canvas.dispatch('pointerenter');
    expect([...split(), other.view.active, page.keyboard === one.view]).toEqual([true, true, true, true]);
    one.canvas.dispatch('pointerenter');
    expect(split()).toEqual([false, false]);
    other.canvas.dispatch('pointerenter');
    one.canvas.dispatch('keydown', { key: 'ArrowRight' });
    expect([...split(), one.view.active]).toEqual([false, false, true]);
    other.canvas.dispatch('pointerenter');
    keysIn(other.canvas);
    expect(split()).toEqual([false, false]);
    // Keys going nowhere split nothing.
    one.canvas.dispatch('pointerenter');
    doc.dispatch('focusout', { target: other.canvas, relatedTarget: null });
    expect([...split(), page.keyboard]).toEqual([false, false, null]);
  });

  it('holds a view as if active while another is engaged, until let go', async () => {
    const { page, one, other } = await two();
    other.canvas.dispatch('pointerenter');
    other.view.focusOn(ix('c'));
    const release = page.hold(other.view);
    one.canvas.dispatch('pointerenter');
    expect([one.view.active, other.view.active, page.active === one.view]).toEqual([true, true, true]);
    expect(key(other.view.focus)).toBe('c');
    release();
    expect(other.view.active).toBe(false);
    // Held twice, it's let go with the last hold.
    const first = page.hold(other.view), second = page.hold(other.view);
    first();
    first();
    expect(other.view.active).toBe(true);
    second();
    expect(other.view.active).toBe(false);
  });

  it('keeps its focus when a choice elsewhere is below it, the run following', async () => {
    const { one, other } = await two();
    other.canvas.dispatch('pointerenter');
    other.view.focusOn(ix('c'));
    other.view.move('root');
    expect([key(other.view.focus), key(other.view.run)]).toEqual(['r', 'c']);
    one.canvas.dispatch('pointerenter');
    one.view.focusOn(ix('b'));
    await settle();
    expect([key(other.view.focus), key(other.view.run)]).toEqual(['r', 'b']);
  });

  it('takes its focus up above the break when a choice elsewhere breaks its spine, idle or active', async () => {
    const { one, other } = await two();
    other.canvas.dispatch('pointerenter');
    other.view.focusOn(ix('c'), { at: 1.5 });
    one.canvas.dispatch('pointerenter');
    // b is beside c under a: a's entry now leads outside c, so other goes up to a, the run on to b.
    one.view.focusOn(ix('b'));
    await settle();
    expect([key(other.view.focus), key(other.view.run)]).toEqual(['a', 'b']);
    // Where the paths part: d is beside a, so up to r.
    other.view.focusOn(ix('c'));
    one.view.focusOn(ix('d'));
    await settle();
    expect([key(other.view.focus), key(other.view.run)]).toEqual(['r', 'd']);
    // Active, the same: a load (a write from no view) breaks it as a choice does.
    other.canvas.dispatch('pointerenter');
    other.view.focusOn(ix('b'));
    other.view.navigator.memory.restore([['a', 'c']]);
    await settle();
    expect([other.view.active, key(other.view.focus), key(other.view.run)]).toEqual([true, 'a', 'c']);
  });

  it('cuts around a run a choice elsewhere led into what its cut hid', async () => {
    const fan = fromHierarchy<N>({ name: 'f', children: Array.from({ length: 4 }, (_, i) => ({ name: 'g' + i, children: ['a', 'b', 'c'].map((x) => ({ name: `g${i}${x}` })) })) }, { key: (d) => d.name });
    const memory = new Memory(), page = new Page();
    const one = makeView(fan, { order: 'insertion', memory }), other = makeView(fan, { order: 'insertion', memory, interest: { volume: -3 } });
    page.add(one.view);
    page.add(other.view);
    await settle();
    other.canvas.dispatch('pointerenter');
    other.view.focusOn(fan.indexOf('g0a'));
    expect(other.view.simplified.navigable(fan.indexOf('g3b'))).toBe(false);
    one.canvas.dispatch('pointerenter');
    one.view.focusOn(fan.indexOf('g3b'));
    await settle();
    expect([fan.key(other.view.run), fan.key(other.view.focus)]).toEqual(['g3b', 'f']);
  });

  it('shows the ghost only while active', async () => {
    const { other } = await two({ ghost: true });
    const ghost = () => key((other.view as unknown as { ghostEnd: number }).ghostEnd);
    pointer.move(other.canvas, onBranch(other.view, ix('d')));
    expect(ghost()).toBe(null);
    other.canvas.dispatch('pointerenter');
    pointer.move(other.canvas, onBranch(other.view, ix('d')));
    expect(ghost()).toBe('d');
  });

  it('engages on a press on its title, picking nothing', async () => {
    // Picking the nearest branch, a click anywhere else would pick something.
    const { other } = await two({ title: 'Tree', nearest: true });
    // Idle, it's drawn as the past, and its title is still the target.
    let pressed = 0;
    other.view.on('titlepress', () => pressed++);
    pointer.click(other.canvas, [12, 12]);
    expect([other.view.active, key(other.view.focus), pressed]).toEqual([true, 'r', 1]);
    other.view.setOptions({ title: '' });
    await settle();
    pointer.click(other.canvas, [12, 200]);
    expect(key(other.view.focus)).not.toBe('r');
  });

  it('keeps a bent view’s stem along its spine, and takes a press anywhere on it as one on the title', async () => {
    // A setting's values, bent as a dial is, its value chosen and its focus there.
    const fork = fromHierarchy<{ name: string; children?: { name: string }[] }>({ name: 'bend', children: [{ name: 'flat' }, { name: 'circle' }] }, { key: (d) => d.name });
    const { view, canvas } = makeView(fork, { title: 'Bend', orientation: 'right', bend: 0.25, label: (i, t) => t.datum(i)!.name });
    view.focusOn(fork.indexOf('flat'));
    await settle();
    const presses: boolean[] = [];
    // As panes do: the first press brings the focus to the root, where the label skewers to the value.
    view.on('titlepress', (e) => (presses.push(e.atRoot), view.focusOn(fork.indexOf('bend'))));
    const st = (view as unknown as { label(): LabelLayout }).label().stem;
    expect(st).not.toBeNull();
    const at: [number, number] = [st!.x0 + (st!.x1 - st!.x0) * 0.6, st!.y];
    pointer.click(canvas, at);
    await settle();
    pointer.click(canvas, at);
    expect(presses).toEqual([false, true]);
  });

  it('rolls up the value the ghost points at into a skewered title, the run’s drawn in its place', async () => {
    const fork = fromHierarchy<{ name: string; children?: { name: string }[] }>({ name: 'bend', children: [{ name: 'flat' }, { name: 'circle' }] }, { key: (d) => d.name });
    const { view, canvas } = makeView(fork, { title: 'Bend', orientation: 'right', ghost: true, label: (i, t) => t.datum(i)!.name });
    view.focusOn(fork.indexOf('flat'));
    await settle();
    view.focusOn(fork.indexOf('bend'));
    await settle();
    const stem = () => (view as unknown as { label(): LabelLayout }).label().stem!;
    expect([stem().skewer, stem().value]).toEqual([true, 'flat']);
    pointer.move(canvas, onBranch(view, fork.indexOf('circle')));
    expect([stem().value, stem().end]).toEqual(['circle', fork.indexOf('circle')]);
  });

  it('starts a stem across on the page’s gutter, open or folded, where a title at the top-left starts', async () => {
    const { view } = makeView(tree, { title: 'Tree', orientation: 'right' });
    await settle();
    const internals = view as unknown as { label(): LabelLayout; titleBox: { x0: number } };
    expect(internals.label().stem!.x0).toBeCloseTo(8);
    view.setFolded(true);
    await settle();
    // The ring 4 px on, and the title's box round it.
    expect(internals.titleBox.x0).toBeCloseTo(8 + 4 - 6);
  });

  it('shows its stem scaled, the camera fitting round what shows', async () => {
    const stem = async (stemScale: number) => {
      const { view } = makeView(tree, { title: 'Tree', orientation: 'right', stemScale });
      await settle();
      const l = (view as unknown as { label(): LabelLayout }).label();
      return { length: l.stemLength, px: l.stem!.x1 - l.stem!.x0 };
    };
    const full = await stem(1), quarter = await stem(1 / 4);
    expect(quarter.length).toBeCloseTo(full.length / 4);
    // The rest of the tree takes the room it leaves, at a larger scale: over a quarter of the pixels, well under half.
    expect(quarter.px).toBeGreaterThan(full.px / 4);
    expect(quarter.px).toBeLessThan(full.px / 2);
  });

  it('takes its title to the top-left when it’s wider than its stem', async () => {
    const titleAt = async (title: string) => {
      const { view } = makeView(tree, { title, orientation: 'right' });
      await settle();
      const internals = view as unknown as { label(): LabelLayout; titleBox: { y0: number; y1: number } };
      return { box: internals.titleBox, stemY: internals.label().stem!.y };
    };
    const short = await titleAt('T'), long = await titleAt('A title much wider than its stem');
    expect(short.box.y1).toBeGreaterThan(short.stemY);
    expect(long.box.y1).toBeLessThan(long.stemY);
  });

  it('keeps a wheel gesture begun over its title the page’s until the wheel rests', () => {
    const { view, canvas } = makeView(tree, { title: 'Tree' });
    const deltas: number[] = [];
    view.on('titlewheel', (e) => deltas.push(e.delta));
    const wheel = (at: [number, number], timeStamp: number) => canvas.dispatch('wheel', { deltaY: -50, deltaX: 0, deltaMode: 0, clientX: at[0], clientY: at[1], timeStamp });
    wheel([12, 12], 1000);
    // The element shrinks under the pointer, which is now off the title, mid-gesture.
    wheel([200, 200], 1100);
    wheel([200, 200], 1200);
    expect(deltas).toEqual([-50, -50, -50]);
    wheel([200, 200], 2000);
    expect(deltas.length).toBe(3);
  });

  it('lands a click before the first fork on the root, which is its label', async () => {
    const { other } = await two({ nearest: true });
    pointer.click(other.canvas, [12, 200]);
    await settle();
    expect(key(other.view.focus)).not.toBe('r');
    // Above the root's fork, at the top of the view, where nearest-pick would otherwise find a branch.
    pointer.click(other.canvas, [200, 2]);
    await settle();
    expect(key(other.view.focus)).toBe('r');
  });
});

describe('bound options', () => {
  it('follow the settings memory, which a panel of the options tree writes', async () => {
    const options = optionsTree('v'), settings = new Memory(optionDefaults(options));
    const { view } = makeView(generate('bd', 40, 1));
    bindOptions(view, options, settings);
    const panel = makeView(options, { memory: settings, order: 'insertion' });
    await settle();
    expect(view.options.bend).toBe(0);
    panel.view.focusOn(options.indexOf('v/layout/bend/0.5'));
    expect(view.options.bend).toBe(0.5);
    panel.view.focusOn(options.indexOf('v/layout/orientation/left'));
    expect(view.options.orientation).toBe('left');
    expect(view.options.bend).toBe(0.5);
  });

  it('can all be applied to a view without breaking it', async () => {
    const options = optionsTree('v'), settings = new Memory(optionDefaults(options));
    const { view } = makeView(generate('bd', 60, 2), { duration: 0 });
    bindOptions(view, options, settings);
    for (let i = 0; i < options.size; i++) {
      const p = options.parent(i);
      if (options.datum(i)?.value === undefined || p < 0) continue;
      const was = settings.get(options.key(p))!;
      settings.set(options.key(p), options.key(i));
      view.move('next');
      view.move('child');
      await settle(50);
      settings.set(options.key(p), was);
    }
    await settle(50);
    expect(view.focus).toBeGreaterThanOrEqual(0);
  });
});

describe('size', () => {
  // The fake canvas measures 6 px a letter.
  const tipEnd = (view: { lane(i: number): { end: [number, number] } | null }, k: string) => view.lane(ix(k))!.end[0];

  it('leaves room past the tips for the widest label, up to half the view', async () => {
    const { view } = makeView(tree, { orientation: 'right', duration: 0, label: (i) => (tree.key(i) === 'd' ? 'x'.repeat(12) : 'b') });
    await settle();
    expect(tipEnd(view, 'd') + 7 + 72).toBeLessThanOrEqual(400);
    expect(tipEnd(view, 'd') + 7 + 72).toBeGreaterThan(380);
    view.setOptions({ label: (i) => (tree.key(i) === 'd' ? 'x'.repeat(60) : 'b') });
    await settle();
    expect(tipEnd(view, 'd')).toBeCloseTo(400 / 2, 0);
  });

  it('takes the height its shown tree needs at the natural scale, whatever the zoom', async () => {
    const { view, host } = makeView(tree, { orientation: 'right', size: 'natural', duration: 0 });
    await settle();
    // Three slots of 20 px, and the top and bottom margins.
    expect(host.style.height).toBe(`${3 * 20 + 36 + 14}px`);
    const pitch = () => Math.abs(view.lane(ix('c'))!.end[1] - view.lane(ix('b'))!.end[1]);
    expect(pitch()).toBeCloseTo(20, 6);
    view.zoomBy(2);
    await settle();
    expect(host.style.height).toBe('110px');
    view.setOptions({ size: 'container' });
    expect(host.style.height).toBe('');
  });

  it('only grows while the pointer is over it, and fits again when it leaves', async () => {
    const { view, host, canvas } = makeView(tree, { orientation: 'right', size: 'natural', duration: 0 });
    await settle();
    pointer.move(canvas, [200, 50]);
    view.setOptions({ root: 'a' });
    await settle();
    expect(host.style.height).toBe('110px');
    pointer.leave(canvas);
    await settle();
    expect(host.style.height).toBe(`${2 * 20 + 50}px`);
  });
});
