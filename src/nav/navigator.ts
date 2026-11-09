/**
 * Navigation: the focus, the spine to it, the run below it, and moves between nodes.
 *
 * The focus is a navigable node, or with `midBranch`, a point partway up its
 * branch. The spine is the path from the root to the focus. The run is the
 * path below it that down follows, to its end: where the memory leads from
 * the focus (the last run's end inside it), or at a fork, from the child
 * proposed. Moving the focus keeps the run where it can, else follows the
 * memory from the new focus, else the run ends at the node itself, so moving
 * through a fork never chooses anything below it. A move writes the run's
 * end to the memory as the focus arrives, in every ancestor not already
 * leading there: up never writes, nor does down along the run.
 *
 * With a shared memory, a choice made elsewhere that breaks the spine (an
 * ancestor of the focus now leading outside it) moves the focus up to the
 * nearest such ancestor, where the paths part, on `sync`; one below the focus changes the run.
 * Without a memory (`memory: false`), the navigator writes and reads none:
 * the run is only the path it has just come up, until a sideways move
 * replaces it.
 *
 * Every step is chosen by hand. At a fork, sideways moves propose one of its
 * children without moving: the run lines up with it, but nothing is
 * chosen. Down follows the run, to the proposal, and is unavailable at a
 * fork with no run below. Leaving the fork any
 * other way drops the proposal. A comb head is one multi-way fork whose
 * children are its teeth.
 *
 * Proposing past the last child (or the first) moves the focus on to the
 * next fork that way: the fork's next sibling that is a fork, going up as
 * far as needed. Arriving moving right, the next proposal is the first
 * child; arriving moving left, the last. With `wrap`, moves past the edge of
 * the tree come round from the other side, among the root's children.
 *
 * A run of sideways moves can be retraced: the opposite direction undoes
 * the last move of the run exactly, focus, proposal and all. Any other move
 * ends the run.
 *
 * At a terminal, sideways moves go to its neighbouring siblings, and past
 * the last one on to the next fork, as from a fork. With
 * `midBranch`, sideways moves from a terminal or partway up a branch step
 * instead between the nodes at one level of the tree, in display order. The level is
 * either a depth line (`cut`: the branches crossing one distance from the
 * root) or an effective depth (`depth`: nodes the same number of forks from
 * the root). A sideways move keeps the level, so repeated moves walk across
 * it; a fork reached on the walk is treated like a point on its branch, so
 * the walk continues, and down lands on the fork itself.
 */

import type { NodeKey } from '../model/tree.js';
import type { Simplified } from '../model/simplify.js';
import { Memory } from './memory.js';

export type SidewaysMode = 'cut' | 'depth';

export interface NavigatorOptions {
  /** How sideways moves pick a level, with `midBranch`. Defaults to `cut`. */
  sideways?: SidewaysMode;
  /**
   * Let the focus sit partway up a branch, as where a click lands and where
   * sideways walks along a level stop. Off by default: every move lands on a
   * node, for trees where only nodes mean anything.
   */
  midBranch?: boolean;
  /** Let sideways moves past the edge of the tree come round from the other side. Off by default. */
  wrap?: boolean;
  /**
   * Memory to read and write, kept when the tree is replaced. Defaults to a
   * private one, cleared with each new tree. `false` for none: nothing is
   * remembered but the run just come up, until a sideways move replaces it.
   */
  memory?: Memory | false;
}

export interface FocusOptions {
  /** Depth along the node's branch (see `Simplified.y`), with `midBranch`; must lie between its parent and the node. Defaults to the node itself. */
  at?: number;
}

// Internal: a node inside the focus to end the run at.
interface GoOptions extends FocusOptions {
  end?: number;
  keep?: boolean;
  // Following the memory, not choosing: nothing is written back.
  quiet?: boolean;
  entry?: number;
}

// The state a sideways move replaced, for retracing the run.
interface Step {
  d: number;
  f: number;
  fy: number;
  sp: number;
  pr: number;
  walk: boolean;
  entry: number;
  cut: number;
  below: boolean;
  lvl: number;
}

export class Navigator<T = unknown> {
  private s: Simplified<T>;
  private mode: SidewaysMode;
  private mid: boolean;
  private wraps: boolean;
  /** Where proposals start at a fork arrived at sideways: before the first child (-1), after the last (1), or in the middle gap (0). */
  private entry = 0;
  private steps: Step[] = [];
  /** For each node, the last run's end inside it. */
  private mem: Memory;
  private ownMemory: boolean;
  /** Without memory: the private one holds only the current run. */
  private forgets: boolean;
  private f = -1;
  private fy = 0;
  private sp = -1;
  private pr = -1;
  private walk = false;
  private cut = 0;
  private below = false;
  private lvl = 0;
  private pv = -1;
  private nx = -1;

  constructor(simplified: Simplified<T>, opts: NavigatorOptions = {}) {
    this.s = simplified;
    this.mode = opts.sideways ?? 'cut';
    this.mid = opts.midBranch ?? false;
    this.wraps = opts.wrap ?? false;
    this.ownMemory = !opts.memory;
    this.forgets = opts.memory === false;
    this.mem = opts.memory || new Memory();
    if (simplified.tree.size) this.go(simplified.root, {});
  }

  get simplified(): Simplified<T> {
    return this.s;
  }
  get memory(): Memory {
    return this.mem;
  }
  /** Whether the navigator has a memory (`memory` wasn't `false`). */
  get remembers(): boolean {
    return !this.forgets;
  }
  /** The focused node, or -1 for an empty tree. */
  get focus(): number {
    return this.f;
  }
  /** Depth of the focus point: the node's own depth (`Simplified.y`), or less when partway up its branch. */
  get focusDistance(): number {
    return this.fy;
  }
  /** Whether the focus sits partway up its branch rather than at the node. */
  get midBranch(): boolean {
    return this.f >= 0 && this.fy < this.s.y[this.f]!;
  }
  /**
   * The run's end, inside the focus: a terminal, or a fork not yet chosen
   * past, or the focus itself with nothing below; -1 for an empty tree. While
   * a proposal leads away from the remembered run, where the proposal's own
   * memory leads (unremembered until down accepts it).
   */
  get run(): number {
    return this.pr >= 0 && !this.s.ordering.contains(this.pr, this.sp) ? this.recall(this.pr) : this.sp;
  }
  /** The child of the focus fork that sideways moves have proposed, or -1. */
  get proposal(): number {
    return this.pr;
  }
  /**
   * Where sideways moves go, or -1: back along the run, the children to
   * propose at a fork, the next forks past the ends, else the neighbours on
   * the level. Retracing back to an unproposed fork gives the fork itself.
   */
  get prev(): number {
    return this.pv;
  }
  get next(): number {
    return this.nx;
  }
  /** Where `toParent` goes, or -1. */
  get parentTarget(): number {
    return this.f >= 0 ? this.s.effParent[this.f]! : -1;
  }
  /**
   * The last run's end inside node `n` (`n` itself for a terminal),
   * following the memory down to where it stops, or -1 if no run has
   * ended inside it. Entries for keys not in the tree, or not below the
   * node, are ignored.
   */
  remembered(n: number): number {
    const s = this.s, t = s.tree, ord = s.ordering;
    for (let m = n; ; ) {
      if (s.terminal[m]) return m;
      const k = this.mem.get(t.key(m));
      let next = k === undefined ? -1 : t.indexOf(k);
      // A remembered end that is now hidden leads to its nearest navigable node.
      if (next >= 0 && !s.navigable(next)) next = s.navNode(next);
      // Followed entries always point strictly down the tree, so this ends.
      if (next < 0 || next === m || !ord.contains(m, next)) return m === n ? -1 : m;
      m = next;
    }
  }

  /**
   * The path below node `n` in the whole tree, hidden nodes included, down
   * to the last run's end inside it, following the memory to where it stops:
   * the nodes after `n`, ending at that end. Empty if no run has ended
   * inside it. A folded fork's label runs on along this path.
   */
  memoryPath(n: number): number[] {
    const t = this.s.tree, ord = this.s.ordering;
    if (!(n >= 0 && n < t.size)) return [];
    let end = n;
    for (;;) {
      const k = this.mem.get(t.key(end));
      const next = k === undefined ? -1 : t.indexOf(k);
      if (next < 0 || next === end || !ord.contains(end, next)) break;
      end = next;
    }
    const path: number[] = [];
    for (let m = end; m !== n; m = t.parent(m)) path.push(m);
    return path.reverse();
  }

  /**
   * The run's end if the focus moved to `node`, without moving or
   * remembering anything: the current run's if it passes through the node,
   * else the node's remembered end, else the node itself. -1 for no node.
   */
  runFor(node: number): number {
    const s = this.s;
    if (!(node >= 0 && node < s.tree.size)) return -1;
    const n = s.navNode(node);
    if (this.sp >= 0 && s.navigable(this.sp) && s.ordering.contains(n, this.sp) && this.agrees(n)) return this.sp;
    return this.recall(n);
  }

  /**
   * Where `toChild` goes: the focus itself when partway up its branch or
   * reached on a sideways walk, else the proposal, or the child on the
   * run; -1 at a terminal, or at a fork with neither.
   */
  get childTarget(): number {
    if (this.f < 0) return -1;
    if (this.midBranch) return this.f;
    if (this.s.terminal[this.f]) return -1;
    if (this.walk) return this.f;
    if (this.pr >= 0) return this.pr;
    return this.s.effChildren(this.f).find((c) => this.s.ordering.contains(c, this.sp)) ?? -1;
  }
  get sideways(): SidewaysMode {
    return this.mode;
  }
  /** In `cut` mode, the distance of the depth line sideways moves follow. */
  get cutDistance(): number {
    return this.cut;
  }
  /** Whether the depth line sits just below the focus fork (between its children) rather than at the focus. */
  get cutBelow(): boolean {
    return this.below;
  }
  /** In `depth` mode, the effective depth sideways moves follow. */
  get level(): number {
    return this.lvl;
  }

  /** Distance at which node n meets the current sideways level, for placing markers. */
  sidewaysDistance(n: number): number {
    const d = this.s.y[n]!;
    return this.mode === 'cut' ? Math.min(this.cut, d) : d;
  }

  /** The nodes at the current sideways level, in display order. */
  levelNodes(): number[] {
    const s = this.s, t = s.tree, out: number[] = [];
    for (let i = 0; i < t.size; i++) {
      if (!s.navigable(i)) continue;
      if (this.mode === 'depth') {
        if (s.effDepth[i] === this.lvl) out.push(i);
      } else {
        const p = s.effParent[i]!, py = p >= 0 ? this.s.y[p]! : -Infinity;
        if (py < this.cut && this.cut <= this.s.y[i]!) out.push(i);
      }
    }
    return out.sort((a, b) => s.ordering.prePos[a]! - s.ordering.prePos[b]!);
  }

  /** Focus a node. Hidden or absorbed nodes resolve to the nearest navigable node. Returns whether anything changed. */
  focusOn(node: number, opts: FocusOptions = {}): boolean {
    return this.changes(() => this.go(node, opts));
  }

  toParent(): boolean {
    const p = this.parentTarget;
    return p >= 0 && this.focusOn(p);
  }

  /**
   * Drop the run of sideways moves, and set the sideways level from where
   * the focus is now; what a move up or down that can't go anywhere does.
   * Returns whether anything changed.
   */
  cancelRun(): boolean {
    return this.changes(() => {
      this.steps = [];
      if (this.f >= 0) this.refresh();
    });
  }

  /**
   * Where sideways moves, and retracing, would go if `full` (the same tree,
   * cut less) were shown: the targets either side, the proposal, and for a
   * fork moved on to, the child proposals start from there. An interest cut
   * keeps these, so every step goes where it would without the cut.
   */
  stepsIn(full: Simplified<T>): number[] {
    if (this.f < 0 || full.tree !== this.s.tree || !full.navigable(this.f)) return [];
    const s = this.s, pv = this.pv, nx = this.nx, out = this.pr >= 0 ? [this.pr] : [];
    this.s = full;
    try {
      this.neighbours();
      const fork = this.atFork(), walking = this.mid && !fork;
      for (const [t, d] of [[this.pv, -1], [this.nx, 1]] as const) {
        if (t < 0) continue;
        out.push(t);
        // A fork moved on to stays a fork, and its first proposal shows.
        if (!walking && full.effParent[t] !== this.f && !full.terminal[t]) {
          const ks = full.effChildren(t);
          out.push(d > 0 ? ks[0]! : ks[ks.length - 1]!);
        }
      }
    } finally {
      this.s = s;
      this.pv = pv;
      this.nx = nx;
    }
    return out;
  }

  /**
   * Show the same tree cut differently, keeping the run of sideways moves
   * and the level, when the focus, the run's end and the proposal are all still shown;
   * else as `update`. Returns whether anything changed.
   */
  recut(simplified: Simplified<T>): boolean {
    const shown = (i: number) => i < 0 || simplified.navigable(i);
    if (simplified.tree !== this.s.tree || this.f < 0 || !shown(this.f) || !shown(this.sp) || !shown(this.pr) || simplified.y[this.f] !== this.s.y[this.f]) return this.update(simplified);
    // Memory below the run's end that was cut away (or the end was a folded fork), and now leads
    // on down: follow it, as `update` does, keeping the run.
    const s = this.s, wasCut = this.remembered(this.sp) < 0 || (this.sp >= 0 && s.terminal[this.sp] === 1);
    this.s = simplified;
    const r = this.remembered(this.sp);
    this.s = s;
    return this.changes(() => {
      this.s = simplified;
      if (wasCut && this.pr < 0 && r >= 0 && r !== this.sp) this.setEnd(r);
      this.neighbours();
    });
  }

  toChild(): boolean {
    const c = this.childTarget;
    return c >= 0 && this.focusOn(c);
  }

  toPrev(): boolean {
    return this.sideways_(-1);
  }

  toNext(): boolean {
    return this.sideways_(1);
  }

  toRoot(): boolean {
    return this.f >= 0 && this.focusOn(this.s.root);
  }

  /**
   * Lead the run to navigable node t, normally a terminal, remembering it as
   * a choice is (e.g. to follow a growing tree's newest leaf). The focus
   * stays if it contains t, else moves up to the nearest node that does.
   */
  remember(t: number): boolean {
    const s = this.s;
    if (!(t >= 0 && t < s.tree.size && s.navigable(t))) throw new Error(`The run must end at a navigable node, got node ${t}`);
    let a = this.f;
    while (!s.ordering.contains(a, t)) a = s.effParent[a]!;
    return this.changes(() => this.go(a, a === this.f ? { end: t, at: this.fy } : { end: t }));
  }

  /**
   * Propose a child of the focus fork, as a sideways move does, without
   * moving or remembering anything; -1 drops the proposal. Returns whether
   * anything changed.
   */
  propose(child: number): boolean {
    if (child >= 0 && !(this.atFork() && this.s.navigable(child) && this.s.effParent[child] === this.f)) throw new Error(`Node ${child} is not a child of the focus fork`);
    return this.changes(() => {
      this.steps = [];
      this.pr = child;
      if (child >= 0 && this.forgets) this.setEnd(this.f);
      this.neighbours();
    });
  }

  /**
   * Follow a memory change made elsewhere (another navigator sharing the
   * memory, or a restored snapshot). If it breaks the spine (an ancestor of
   * the focus now leads outside it), the focus moves up to the nearest such
   * ancestor, where the paths part, the run going on from there as the
   * memory leads. Otherwise, if
   * the memory leads somewhere new from the focus, the run follows it, and a
   * proposal is dropped. Ends any sideways run, since retracing it would
   * undo the change. Returns whether anything changed.
   */
  sync(): boolean {
    if (this.f < 0 || this.forgets) return false;
    const s = this.s, t = s.tree, ord = s.ordering;
    // Where the new path parts from the spine: every ancestor above it leads the same way.
    let top = -1;
    for (let a = s.effParent[this.f]!; a >= 0 && top < 0; a = s.effParent[a]!) {
      const k = this.mem.get(t.key(a)), e = k === undefined ? -1 : t.indexOf(k);
      if (e >= 0 && !ord.contains(this.f, s.navNode(e))) top = a;
    }
    if (top >= 0) return this.changes(() => this.go(top, { quiet: true }));
    const end = this.recall(this.f);
    if (end === this.sp) return false;
    return this.changes(() => {
      this.steps = [];
      this.pr = -1;
      this.setEnd(end, false);
      this.neighbours();
    });
  }

  /** Let the focus sit partway up a branch, or not; turning it off moves the focus to its node. */
  setMidBranch(on: boolean): boolean {
    return this.changes(() => {
      this.mid = on;
      this.steps = [];
      if (this.f < 0) return;
      this.fy = this.s.y[this.f]!;
      this.walk = false;
      this.refresh();
    });
  }

  /** Let sideways moves past the edge of the tree come round from the other side, or not. */
  setWrap(on: boolean): boolean {
    return this.changes(() => {
      this.wraps = on;
      this.steps = [];
      if (this.f >= 0) this.neighbours();
    });
  }

  setSideways(mode: SidewaysMode): boolean {
    return this.changes(() => {
      this.mode = mode;
      this.steps = [];
      if (this.f >= 0) this.refresh();
    });
  }

  /**
   * Move to a new simplification of the same tree (after the tree grows, or
   * prune, collapse, combs or sibling order change), keeping the focus and
   * the run on things that still exist. A different tree starts over at the
   * root, with the run where the memory leads; `memory` replaces the
   * memory (`false` for none, keeping only the run), else a private one is
   * cleared and a given one kept.
   */
  update(simplified: Simplified<T>, opts: { memory?: Memory | false } = {}): boolean {
    return this.changes(() => {
      this.steps = [];
      const swapped = opts.memory !== undefined && opts.memory !== this.mem && !(opts.memory === false && this.forgets);
      if (opts.memory === false && !this.forgets) {
        // Forgetting: a private memory holding only the run as it is.
        this.mem = new Memory();
        this.ownMemory = this.forgets = true;
        if (this.sp >= 0) this.write(this.sp);
      } else if (opts.memory) {
        this.mem = opts.memory;
        this.ownMemory = this.forgets = false;
      }
      const sameTree = simplified.tree === this.s.tree, wasTerminal = this.sp >= 0 && this.s.terminal[this.sp] === 1;
      // Whether the memory below the run's end led only into hidden nodes.
      const wasCut = sameTree && this.sp >= 0 && this.remembered(this.sp) < 0;
      this.s = simplified;
      const s = simplified, t = s.tree;
      if (!sameTree || this.f < 0) {
        if (this.ownMemory) this.mem.clear();
        this.f = this.sp = this.pr = -1;
        this.walk = false;
        if (t.size) this.go(s.root, {});
        else this.pv = this.nx = -1;
        return;
      }
      const f = s.navNode(this.f);
      if (f !== this.f) {
        this.f = f;
        this.fy = this.s.y[f]!;
      }
      const p = s.effParent[f]!;
      if (!this.mid || (p >= 0 && this.fy <= this.s.y[p]!)) this.fy = this.s.y[f]!;
      if (this.pr >= 0 && !(s.navigable(this.pr) && s.effParent[this.pr] === f)) this.pr = -1;
      this.walk = false;
      // A run's end that is hidden moves up to its nearest navigable node; one that was collapsed, or
      // whose remembered path was hidden, follows its memory back down.
      let sp = s.navNode(this.sp);
      if (sp !== this.sp || (wasTerminal && !s.terminal[sp]) || wasCut) sp = this.recall(sp);
      // A new memory leads the run down from the focus.
      if ((swapped && !this.forgets) || !s.ordering.contains(f, sp)) sp = this.recall(f);
      this.setEnd(sp);
      this.refresh();
    });
  }

  // Run a mutation and report whether the visible state changed.
  private changes(fn: () => void): boolean {
    const state = () => [this.f, this.fy, this.sp, this.pr, this.walk, this.entry, this.pv, this.nx, this.cut, this.lvl, this.mode].join();
    const before = state();
    fn();
    return before !== state();
  }

  private go(node: number, o: GoOptions): void {
    const s = this.s, t = s.tree, n = s.navNode(node);
    const y = this.s.y[n]!, p = s.effParent[n]!, py = p >= 0 ? this.s.y[p]! : -Infinity;
    let fy = !this.mid ? y : o.keep ? (this.mode === 'cut' ? Math.min(this.cut, y) : y) : (o.at ?? y);
    if (!(fy > py && fy <= y)) fy = y;

    let sp: number;
    if (o.end !== undefined) {
      if (!s.navigable(o.end) || !s.ordering.contains(n, o.end)) throw new Error(`Node ${o.end} is not a navigable node inside node ${n}`);
      sp = o.end;
    } else sp = this.runFor(n);
    this.f = n;
    this.fy = fy;
    this.pr = -1;
    this.walk = !!o.keep;
    this.entry = o.entry ?? 0;
    this.steps = [];
    this.setEnd(sp, !o.quiet);
    if (o.keep) this.neighbours();
    else this.refresh();
  }

  // Record the run's end in its ancestors' memory, but not its own: a
  // collapsed node that is the end keeps the memory of the path below it, so
  // expanding it again returns to that path.
  // Following the memory (`write` false), nothing is written back: a partial load (one setting's
  // entry) must not be overwritten by the older path above it.
  private setEnd(sp: number, write = true): void {
    if (sp === this.sp) return;
    this.sp = sp;
    if (write) this.write(sp);
  }

  private write(sp: number): void {
    const t = this.s.tree, k = t.key(sp), w: [NodeKey, NodeKey][] = [];
    for (let a = t.parent(sp); a >= 0; a = t.parent(a)) w.push([t.key(a), k]);
    // Without a memory, only the run is kept.
    if (this.forgets) this.mem.clear(this);
    this.mem.restore(w, this);
  }

  // Whether the memory at node n still leads to the run's end, or says
  // nothing. Only a shared memory disagrees: a choice made elsewhere wins over
  // a run left from before it.
  private agrees(n: number): boolean {
    if (n === this.sp) return true;
    const t = this.s.tree, k = this.mem.get(t.key(n));
    if (k === undefined) return true;
    const e = t.indexOf(k);
    return e < 0 || this.s.navNode(e) === this.sp;
  }

  // The remembered run's end inside navigable node n, else n itself.
  private recall(n: number): number {
    const r = this.remembered(n);
    return r >= 0 ? r : n;
  }

  // Whether the focus is at a fork, where sideways moves propose a child.
  private atFork(): boolean {
    return this.f >= 0 && !this.walk && !this.s.terminal[this.f] && this.fy === this.s.y[this.f];
  }

  // A sideways move in direction d: retracing the run, if it goes back the
  // way the last move came; else a proposal among the fork's children, a
  // move to a sibling or on to the next fork, or with midBranch from a
  // terminal or partway up a branch, a step along the level.
  private sideways_(d: number): boolean {
    const back = this.steps[this.steps.length - 1];
    if (back && back.d === -d) {
      return this.changes(() => {
        this.steps.pop();
        ({ f: this.f, fy: this.fy, pr: this.pr, walk: this.walk, entry: this.entry, cut: this.cut, below: this.below, lvl: this.lvl } = back);
        this.setEnd(back.sp);
        this.neighbours();
      });
    }
    const n = d < 0 ? this.pv : this.nx;
    if (n < 0) return false;
    const steps = [...this.steps, { d, f: this.f, fy: this.fy, sp: this.sp, pr: this.pr, walk: this.walk, entry: this.entry, cut: this.cut, below: this.below, lvl: this.lvl }];
    return this.changes(() => {
      const fork = this.atFork();
      if (fork && this.s.effParent[n] === this.f) {
        this.pr = n;
        // Without a memory, a proposal replaces the run come up.
        if (this.forgets) this.setEnd(this.f);
      } else if (fork || !this.mid) this.go(n, { entry: -d });
      else this.go(n, { keep: true });
      this.steps = steps;
      this.neighbours();
    });
  }

  // The next fork from node a in direction d: a's next sibling that is a fork
  // (any sibling, with `any`), else the same from its parent, and so on up.
  // With wrap, the root's children come round from the other side.
  private beyond(a: number, d: number, any: boolean): number {
    const s = this.s;
    for (;;) {
      const p = s.effParent[a]!;
      if (p < 0) return -1;
      const ks = s.effChildren(p), i = ks.indexOf(a), ok = (c: number) => any || !s.terminal[c];
      for (let j = i + d; j >= 0 && j < ks.length; j += d) if (ok(ks[j]!)) return ks[j]!;
      if (this.wraps && s.effParent[p]! < 0) {
        for (let j = d > 0 ? 0 : ks.length - 1; j !== i; j += d) if (ok(ks[j]!)) return ks[j]!;
        return -1;
      }
      a = p;
      any = false;
    }
  }

  // Set the sideways level from the focus, then find the neighbours.
  private refresh(): void {
    const s = this.s, t = s.tree, n = this.f, y = this.s.y[n]!;
    if (this.fy < y) {
      this.cut = this.fy;
      this.below = false;
      this.lvl = s.effDepth[n]!;
    } else if (s.terminal[n]) {
      this.cut = y;
      this.below = false;
      this.lvl = s.effDepth[n]!;
    } else {
      // Just below the fork, so the level runs between its children.
      this.cut = y + 1e-9 * Math.max(1, t.maxDistance);
      this.below = true;
      this.lvl = s.effDepth[n]! + 1;
    }
    this.neighbours();
  }

  // At a fork, the children either side of the proposal, or of the child on
  // the run; with neither, either side of where proposals start (the middle
  // gap between its children, or the side it was entered from); past the
  // ends, the next forks. At a terminal, its siblings, then
  // the next forks; with `midBranch`, the neighbours of the level node on
  // the run.
  private neighbours(): void {
    this.targets();
    // Retracing the run goes back to where the last move came from: that focus, or its proposal.
    const back = this.steps[this.steps.length - 1];
    if (!back) return;
    const to = back.f !== this.f ? back.f : back.pr >= 0 ? back.pr : this.f;
    if (back.d > 0) this.pv = to;
    else this.nx = to;
  }

  private targets(): void {
    const s = this.s, ord = s.ordering, sp = this.sp;
    if (this.atFork()) {
      const ks = s.effChildren(this.f), cur = this.pr >= 0 ? this.pr : (ks.find((c) => ord.contains(c, sp)) ?? -1);
      const i = ks.indexOf(cur), g = ks.length >> 1;
      const lo = i >= 0 ? i - 1 : this.entry < 0 ? -1 : this.entry > 0 ? ks.length - 1 : g - 1, hi = i >= 0 ? i + 1 : lo + 1;
      this.pv = lo >= 0 ? ks[lo]! : this.beyond(this.f, -1, false);
      this.nx = hi < ks.length ? ks[hi]! : this.beyond(this.f, 1, false);
      return;
    }
    if (!this.mid) {
      // Discrete: at a terminal, its siblings either side, then on to the next fork.
      this.pv = this.beyond(this.f, -1, true);
      this.nx = this.beyond(this.f, 1, true);
      return;
    }
    const list = this.levelNodes(), i = list.findIndex((m) => ord.contains(m, sp));
    this.pv = i > 0 ? list[i - 1]! : -1;
    this.nx = i >= 0 && i < list.length - 1 ? list[i + 1]! : -1;
  }
}
