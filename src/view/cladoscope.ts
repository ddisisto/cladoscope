/**
 * The Cladoscope view: one canvas showing one tree, with the spine pulled
 * straight and every change animated.
 *
 * It runs the pipeline (order, simplify, navigate, lay out), animates from
 * the current picture to the new one, and draws. Input is scoped to the
 * canvas: arrow keys navigate, the wheel scrolls along the depth axis,
 * Ctrl+wheel (or a trackpad pinch) zooms, dragging pans, and clicking a
 * branch focuses it.
 */

import { layoutSpine, type Layout } from '../layout/spine.js';
import type { Orientation } from '../layout/projection.js';
import { orderTree, type Ordering, type SiblingOrder } from '../model/order.js';
import { simplify, type Simplified, type SimplifyOptions } from '../model/simplify.js';
import { hiddenLevels, interestLevels, type InterestOptions } from '../model/interest.js';
import type { Tree } from '../model/tree.js';
import { Navigator, type FocusOptions, type SidewaysMode } from '../nav/navigator.js';
import type { Memory, MemoryChangeEvent } from '../nav/memory.js';
import type { NodeKey } from '../model/tree.js';
import { fillSpine, fitAll, fitRegion, leafDirection, lerpCamera, projectionFor, spineAnchored, zoomAbout, zoomOutFor, type Anchor, type Camera, type FitOptions, type Frame, type Shape } from './camera.js';
import { topClades } from './helpers.js';
import { hitTest } from './hit.js';
import { laneAt, laneOf, type Lane } from './lane.js';
import { lensGain, lensWarps, NO_LENS, type Lens, type LensWarps } from './lens.js';
import { blendWarps, composeWarps, logWarp, type Warp } from '../layout/warp.js';
import { drawScene } from './render.js';
import { resolveTheme, type Scheme, type Theme } from './theme.js';

export interface CladoscopeOptions<T> {
  /** Sibling order. Defaults to `deepest-first`; growing trees usually want `insertion`. */
  order?: SiblingOrder<T>;
  /** Prune, collapse and comb settings. */
  simplify?: SimplifyOptions;
  /**
   * Fold away detail far from the focus: each node's level in dB, from its
   * branch length and how far it is from the focus's path (see
   * `interestLevels`), is cut below `volume`, again whenever the focus moves.
   * The focus's path, children and siblings always stay. A folded fork shows
   * what it hides as a haze, denser the more it hides. Off when left out or
   * at a volume of -Infinity.
   */
  interest?: InterestOptions;
  /**
   * Show only this node's subtree (see `SimplifyOptions.root`), by index in
   * the current tree: the focus stays inside it, and choices inside it still
   * write the memory of the nodes above it. `setTree` resets it.
   */
  root?: number | undefined;
  /**
   * Spacing of the depth grid: the grid lines and axis labels fall on its
   * multiples. Left out or 0, they fall on round numbers that suit the zoom.
   */
  grid?: number;
  /** Snap forks to the depth grid (see `SimplifyOptions.snap`). Needs `grid`. */
  snap?: boolean;
  /**
   * Leave a trace of where navigation has been: each node sits on the
   * terminal the spine last passed through inside it, so every visited
   * terminal keeps a straight run up to where a later visit takes over.
   * Nodes the spine has not been inside sit midway. Defaults to true.
   */
  trace?: boolean;
  /**
   * While the pointer hovers, show the spine a click would make, without
   * moving the camera or remembering anything: the layout follows it and the
   * live spine dims, so a click only changes the colours (and then the
   * camera follows as usual). Off by default.
   */
  ghost?: boolean;
  /**
   * Hover and clicks pick the nearest branch crossing the pointer's depth,
   * wherever the pointer is, rather than only what's under it: with
   * `midBranch`, a click near a branch sets the depth sideways moves step
   * at. Off by default.
   */
  nearest?: boolean;
  /** Magnify around the focus along either axis or both, keeping the rest in view. Off by default. */
  lens?: Lens;
  /** Let the focus sit partway up a branch (see `NavigatorOptions.midBranch`). Off by default: every move lands on a node. */
  midBranch?: boolean;
  /** Let sideways moves past the edge of the tree come round from the other side (see `NavigatorOptions.wrap`). Off by default. */
  wrap?: boolean;
  /** How sideways moves pick a level, with `midBranch`. */
  sideways?: SidewaysMode;
  /**
   * Navigation memory to read and write (see `Memory`), kept across new
   * trees. Defaults to a private one, cleared with each new tree. Read only
   * when the view is made; `setTree` can swap it. Views sharing a memory
   * follow each other's choices: the spine moves where the memory now leads
   * inside the focus, and the focus stays.
   */
  memory?: Memory;
  orientation?: Orientation;
  /**
   * The depth axis: `linear` (the default), or `log`, which gives short
   * branches room next to long ones: the shortest branch shown gets as much
   * as each doubling after it. Distances stay as they are; only the axis changes.
   */
  depthAxis?: 'linear' | 'log';
  /** 0 is a straight strip, 1 a closed circle. */
  bend?: number;
  /**
   * `spine` (the default) keeps the spine fixed on screen, and the tree
   * slides or turns under it. `free` keeps a strip's content still instead,
   * for plain overviews; a bent tree still turns the spine to the same spoke.
   * `still` keeps the picture still at every bend, so only the lens and the
   * highlights move: the natural setting for a lens over a whole tree.
   * `fill` is `spine`, except that near the tree's ends the spine moves out
   * towards them, so a strip keeps filling the view, and a tree that fits
   * stays still.
   */
  anchor?: Anchor;
  /**
   * Open the spine into a band this many pixels wide: everything on either
   * side moves half of it away, at every bend and zoom, and the spine's
   * branch labels draw inside it. Defaults to 0, a plain line.
   */
  spineWidth?: number;
  /** Where the fixed spine sits, as a fraction of the plot along the leaf axis. Defaults to 0.5. */
  spineAt?: number;
  /**
   * Allow panning along the leaf axis (drag, Shift+wheel) with a fixed spine.
   * The spine then stays wherever it is dragged to. A free camera always pans.
   */
  panAcross?: boolean;
  /** After a move, pan to keep the focus in view. Defaults to true; off, the camera stays put unless fitting. */
  follow?: boolean;
  /** Drag, wheel scroll and pinch pan and zoom the camera. Defaults to true. */
  pan?: boolean;
  /** Arrow keys (following the orientation), Home, F (fit focus) and 0 (fit all) on the focused canvas. Defaults to true. */
  keyboard?: boolean;
  /** Wheel, pinch, drag, click and hover. Defaults to true. */
  pointer?: boolean;
  /**
   * What the wheel does. `scroll` (the default) pans along the depth axis,
   * or across with Shift. `navigate` moves one step per wheel tick in the
   * screen direction of the wheel: down or up, or right or left with Shift,
   * whichever move that is in this orientation. Ctrl+wheel zooms either way.
   */
  wheel?: 'scroll' | 'navigate';
  /** Text for a terminal's label. Defaults to its key. */
  label?: (i: number, tree: Tree<T>) => string;
  /**
   * Text along a node's branch, in its lane: beside the line from its fork,
   * where the lane is wide enough, clipped at the branch's end. With
   * `spineWidth`, the spine's segments show theirs centred in the band.
   * Left out, branches carry no text.
   */
  branchLabel?: (i: number, tree: Tree<T>) => string | null | undefined;
  /**
   * Colour scheme for the defaults: `auto` (the default) follows the page's
   * light or dark preference and changes with it.
   */
  scheme?: Scheme;
  /**
   * Theme fields that override the defaults and any `--cladoscope-*` CSS
   * custom properties on the container (see `cssTheme`).
   */
  theme?: Partial<Theme>;
  /** What to draw besides the tree: axis, cut line, markers, tip labels, margins. All on by default. */
  draw?: DrawOptions;
  /** Colour the biggest clades. Defaults to true. */
  colourClades?: boolean;
  /** Animation length in milliseconds. Defaults to 560, or 0 when the user prefers reduced motion. */
  duration?: number;
}

/** What the view draws. The tree's lines and everything besides it are on by default; lanes are off. */
export interface DrawOptions {
  /**
   * The tree's branches and fork bars: `branches` (the default) through the
   * middle of each clade, `gutter` along each lane's edge so the rest of the
   * lane is clear for content, as in a file explorer, or `none` to let lanes
   * show the structure alone.
   */
  lines?: 'branches' | 'gutter' | 'none';
  /**
   * Each node's lane as a box: `fill` tints them edge to edge (an icicle in
   * a strip, a sunburst when bent), `outline` draws their edges. Clicks and
   * hover then find the lane under the pointer. Defaults to `none`.
   */
  lanes?: 'none' | 'outline' | 'fill';
  /** How far tips' lanes run: to the tip, or on to the deepest tip. Defaults to `full` when lanes are drawn. */
  reach?: 'tip' | 'full';
  /** Depth ticks, their labels and the grid lines. */
  axis?: boolean;
  /** The dashed sideways level line. */
  cut?: boolean;
  /** Marks on the sideways neighbours and on where up and down go. The focus is always marked. */
  markers?: boolean;
  /** Labels at the tips. */
  tipLabels?: boolean;
  /** Line widths for branches and the spine, as a multiple of their usual widths. Defaults to 1. */
  weight?: number;
  /**
   * Room around the plot: true for room to fit the axis and tip labels,
   * false for a small inset, or pixels on every side.
   */
  margins?: boolean | number;
}

export type Direction = 'parent' | 'child' | 'prev' | 'next' | 'root';

export interface ChangeEvent {
  focus: number;
  spine: number;
}

export interface FocusChangeEvent {
  focus: number;
  /** Depth of the focus point (see `Simplified.y`): above the node itself when partway up its branch. */
  at: number;
  previous: number;
}

export interface SpineChangeEvent {
  spine: number;
  previous: number;
}

export interface ProposalChangeEvent {
  /** The child of the focus fork proposed by sideways moves, or -1 (see `Navigator.proposal`). */
  proposal: number;
  previous: number;
}

export interface HoverEvent {
  /** The node under the pointer, or -1 when it leaves. */
  node: number;
  /** Depth along the node's branch under the pointer (see `Simplified.y`). */
  at: number;
}

export interface CladoscopeEvents {
  /** The focus or the spine changed. */
  change: ChangeEvent;
  /** The focus moved, including along its branch. */
  focuschange: FocusChangeEvent;
  spinechange: SpineChangeEvent;
  /** A sideways move at a fork proposed a child, or the proposal was dropped: for previews before down accepts it. */
  proposalchange: ProposalChangeEvent;
  /** The node under the pointer changed. */
  hover: HoverEvent;
}

type Listeners = { [K in keyof CladoscopeEvents]: Set<(e: CladoscopeEvents[K]) => void> };

// Arrow keys follow the orientation: along the depth axis is parent/child, across it is sideways.
const KEYS: Record<Orientation, Record<string, Direction>> = {
  down: { ArrowUp: 'parent', ArrowDown: 'child', ArrowLeft: 'prev', ArrowRight: 'next' },
  up: { ArrowDown: 'parent', ArrowUp: 'child', ArrowLeft: 'prev', ArrowRight: 'next' },
  right: { ArrowLeft: 'parent', ArrowRight: 'child', ArrowUp: 'prev', ArrowDown: 'next' },
  left: { ArrowRight: 'parent', ArrowLeft: 'child', ArrowUp: 'prev', ArrowDown: 'next' },
};

/** Screen direction of increasing depth. */
function depthDirection(o: Orientation): [number, number] {
  return o === 'down' ? [0, 1] : o === 'up' ? [0, -1] : o === 'right' ? [1, 0] : [-1, 0];
}

/** Pointer travel, in CSS pixels, before a press becomes a drag rather than a click. */
const DRAG_SLOP = 4;
/** Wheel travel, in CSS pixels, per navigation step: about one mouse-wheel notch, or a short trackpad swipe. */
const WHEEL_STEP = 50;
/** A pause, in milliseconds, after which partial wheel travel is forgotten. */
const WHEEL_IDLE = 250;

/** Margins around the plot, in CSS pixels, leaving room for axis and leaf labels unless set. */
function margins(o: Orientation, strip: boolean, set: boolean | number = true) {
  if (set !== true) {
    const m = set === false ? 8 : Math.max(0, set);
    return { left: m, right: m, top: m, bottom: m };
  }
  if (!strip) return { left: 72, right: 72, top: 72, bottom: 72 };
  switch (o) {
    case 'down': return { left: 52, right: 22, top: 30, bottom: 62 };
    case 'up': return { left: 52, right: 22, top: 62, bottom: 30 };
    case 'right': return { left: 28, right: 70, top: 36, bottom: 14 };
    case 'left': return { left: 70, right: 28, top: 36, bottom: 14 };
  }
}

// Interpolation can overshoot by a rounding error; the projection needs a bend within 0..1.
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const STRIP = 1e-6;

interface Scalars {
  centre: number;
  width: number;
  depth: number;
  bend: number;
}

export class Cladoscope<T = unknown> {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly resizeObserver: ResizeObserver;
  private readonly listeners: Listeners = { change: new Set(), focuschange: new Set(), spinechange: new Set(), proposalchange: new Set(), hover: new Set() };
  private opts: CladoscopeOptions<T>;
  private theme: Theme;
  private duration: number;

  private tree_: Tree<T>;
  private ordering_!: Ordering<T>;
  private simplified_!: Simplified<T>;
  private nav!: Navigator<T>;
  private nextMemory: Memory | undefined;
  private watched: Memory | undefined;
  private unwatch = (): void => {};
  private pendingKeys: Set<NodeKey> | null = null;
  private layout_!: Layout<T>;
  private clades: Int16Array = new Int16Array(0);

  // Animation state: current values, and where the running transitions start and end.
  private x: Float64Array = new Float64Array(0);
  private xFrom: Float64Array = new Float64Array(0);
  private xTo: Float64Array = new Float64Array(0);
  private sc: Scalars = { centre: 0, width: 1, depth: 1, bend: 0 };
  private scFrom: Scalars = { ...this.sc };
  private scTo: Scalars = { ...this.sc };
  private layoutStart = -1;
  private cam: Camera = { slotScale: 1, depthScale: 1, x: 0, y: 0 };
  private camFrom: Camera = { ...this.cam };
  private camTo: Camera = { ...this.cam };
  private camStart = -1;
  // A long move zooms out on the way, so where it starts and ends are both in view: the
  // deepest zoom (a factor up to 1), and when it started. Animations started by the move
  // last its `span`.
  // The spine end the pointer proposes, or -1 (see `ghost`); and the last spine, fading after a change.
  // The interest cut: the focus it was made around, each node's level, and what each node hides.
  private cutFocus = -1;
  private cutSpine = -1;
  private cutDepth: number | undefined;
  private shortest: { of: unknown; length: number } = { of: null, length: Infinity };
  // The simplified tree the layout was made for.
  private laidOut: Simplified<T> | null = null;
  private levels: Float64Array | null = null;
  private hiddenDb: Float64Array | null = null;
  private ghostEnd = -1;
  private busyUntil = 0;
  private fadeSpine = -1;
  private fadeStart = -1;
  private dip = 1;
  private dipFrom = 1;
  private dipStart = -1;
  private dipSpan = 0;
  private span = 0;
  private layoutSpan = 0;
  private lensSpan = 0;
  private camSpan = 0;
  // The lens stretches, animated like the layout.
  private lens: LensWarps = NO_LENS;
  private lensFrom: LensWarps = NO_LENS;
  private lensTo: LensWarps = NO_LENS;
  private lensStart = -1;
  /** Pointer position over the canvas, or null when it is away; a pointer-centred lens follows it. */
  private pointer: [number, number] | null = null;
  /** Whether the camera follows "fit all" as things change. */
  private atFit = true;

  private width = 1;
  private height = 1;
  private dpr = 1;
  private raf = 0;
  private lastFocus = -1;
  private lastFocusAt = 0;
  private lastSpine = -1;
  private lastProposal = -1;
  private readonly abort = new AbortController();
  private hover = -1;
  private press: { id: number; x: number; y: number; dragged: boolean } | null = null;
  private wheelTravel = { depth: 0, across: 0, time: 0 };

  constructor(
    readonly container: HTMLElement,
    tree: Tree<T>,
    options: CladoscopeOptions<T> = {},
  ) {
    this.tree_ = tree;
    this.opts = options;
    this.theme = resolveTheme(container, options.scheme, options.theme);
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.duration = options.duration ?? (reduced ? 0 : 560);
    this.sc.bend = this.scTo.bend = options.bend ?? 0;

    this.canvas = document.createElement('canvas');
    this.canvas.style.display = 'block';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.outline = 'none';
    this.canvas.style.touchAction = 'none';
    container.appendChild(this.canvas);
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context is not available');
    this.ctx = ctx;

    this.rebuild(false);
    // Where it starts isn't a change: events report moves from here.
    this.lastFocus = this.nav.focus;
    this.lastFocusAt = this.nav.focusDistance;
    this.lastSpine = this.nav.spine;
    this.lastProposal = this.nav.proposal;
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.listen();
  }

  get tree(): Tree<T> {
    return this.tree_;
  }
  get ordering(): Ordering<T> {
    return this.ordering_;
  }
  get simplified(): Simplified<T> {
    return this.simplified_;
  }
  get navigator(): Navigator<T> {
    return this.nav;
  }
  get layout(): Layout<T> {
    return this.layout_;
  }
  get focus(): number {
    return this.nav.focus;
  }
  get spine(): number {
    return this.nav.spine;
  }
  get options(): Readonly<CladoscopeOptions<T>> {
    return this.opts;
  }

  /** Listen for an event. Returns a function that stops listening. */
  on<K extends keyof CladoscopeEvents>(type: K, fn: (e: CladoscopeEvents[K]) => void): () => void {
    const set = this.listeners[type] as Set<typeof fn>;
    set.add(fn);
    return () => set.delete(fn);
  }

  /** Read the theme again, e.g. after the page's `--cladoscope-*` properties change. */
  refreshTheme(): void {
    this.theme = resolveTheme(this.container, this.opts.scheme, this.opts.theme);
    this.kick();
  }

  private emit<K extends keyof CladoscopeEvents>(type: K, e: CladoscopeEvents[K]): void {
    for (const fn of this.listeners[type] as Set<(e: CladoscopeEvents[K]) => void>) fn(e);
  }

  /** Change options. Pipeline stages rerun only as far as the change needs. */
  setOptions(next: Partial<CladoscopeOptions<T>>): void {
    this.setGhost(-1);
    this.busy();
    const prev = this.opts;
    // Where the focus is on screen now, to hold it there if the bend changes while zoomed in.
    const pinned = this.focusScreen();
    this.opts = { ...prev, ...next };
    if ('theme' in next || 'scheme' in next) this.refreshTheme();
    if (next.duration !== undefined) this.duration = next.duration;
    if ('keyboard' in next) this.canvas.tabIndex = next.keyboard === false ? -1 : 0;
    if (next.sideways && next.sideways !== prev.sideways) this.nav.setSideways(next.sideways);
    if ('midBranch' in next && !!next.midBranch !== !!prev.midBranch) this.nav.setMidBranch(!!next.midBranch);
    if ('wrap' in next && !!next.wrap !== !!prev.wrap) this.nav.setWrap(!!next.wrap);
    // A new orientation turns the whole picture, and a new anchor changes what the camera means,
    // so start again from fitting everything.
    const refit = (['orientation', 'depthAxis', 'anchor', 'spineAt', 'root'] as const).some((k) => k in next && next[k] !== prev[k]) || ('draw' in next && next.draw?.margins !== prev.draw?.margins);
    if (refit) this.atFit = true;
    // The grid spacing only changes the drawing, unless forks snap to it.
    const resnap = this.snapSpacing(prev) !== this.snapSpacing(this.opts);
    // The cut follows the lens too.
    const recut = ('interest' in next && JSON.stringify(next.interest) !== JSON.stringify(prev.interest)) || (this.interested() && 'lens' in next && JSON.stringify(next.lens) !== JSON.stringify(prev.lens));
    if ('order' in next || 'simplify' in next || recut || ('root' in next && next.root !== prev.root) || resnap) this.rebuild(true);
    else if (next.bend !== undefined || refit || ('trace' in next && next.trace !== prev.trace) || ('spineWidth' in next && next.spineWidth !== prev.spineWidth) || ('draw' in next && (next.draw?.lines === 'gutter') !== (prev.draw?.lines === 'gutter'))) this.relayout(true);
    else if ('lens' in next || 'midBranch' in next) this.retargetLens(true);
    if (!this.atFit && pinned && next.bend !== undefined && next.bend !== prev.bend) {
      const now = this.focusScreen()!;
      this.animateCamera({ ...this.camTo, x: this.camTo.x + pinned[0] - now[0], y: this.camTo.y + pinned[1] - now[1] });
    }
    this.afterChange();
  }

  /**
   * Show a different tree, optionally with its own memory (keep one memory
   * per tree to switch between trees without losing choices) and a subtree
   * `root` in it.
   */
  setTree(tree: Tree<T>, opts: { memory?: Memory; root?: number } = {}): void {
    this.tree_ = tree;
    this.opts = { ...this.opts, root: opts.root };
    this.nextMemory = opts.memory;
    this.atFit = true;
    this.x = this.xFrom = this.xTo = new Float64Array(0);
    this.rebuild(false);
    this.afterChange();
  }

  /** Call after adding nodes to the tree, to show them. New nodes grow out of their parents. */
  refresh(): void {
    this.rebuild(true);
    this.afterChange();
  }

  move(direction: Direction): boolean {
    const n = this.nav;
    const changed = { parent: () => n.toParent(), child: () => n.toChild(), prev: () => n.toPrev(), next: () => n.toNext(), root: () => n.toRoot() }[direction]();
    if (changed) this.navigated();
    return changed;
  }

  focusOn(node: number, opts: FocusOptions = {}): boolean {
    // A node folded away by the interest cut: cut around it first, so the focus can land on it.
    if (node >= 0 && node < this.tree_.size && this.simplified_.hidden[node] && this.ordering_.contains(this.simplified_.root, node)) this.recut(node, node);
    const changed = this.nav.focusOn(node, opts);
    if (!changed && this.laidOut !== this.simplified_) this.relayout(true);
    if (changed) this.navigated();
    return changed;
  }

  setSpine(terminal: number): boolean {
    const changed = this.nav.setSpine(terminal);
    if (changed) this.navigated();
    return changed;
  }

  /**
   * The lane of node `i` as drawn now: the rectangle its branch owns, where
   * the line runs, and its room in pixels. Null for the root and for hidden
   * or absorbed nodes. For drawing content of your own over the view.
   */
  lane(i: number): Lane | null {
    if (!(i >= 0 && i < this.x.length)) return null;
    return laneOf(this.simplified_, this.x, this.layout_.slotStart, this.sc.width, projectionFor(this.cam, this.currentShape(), this.anchor()), i, this.reach());
  }

  // The depth tips' lanes run on to, or undefined for their own depth.
  private reach(): number | undefined {
    const d = this.opts.draw, full = (d?.reach ?? ((d?.lanes ?? 'none') !== 'none' ? 'full' : 'tip')) === 'full';
    return full ? this.sc.depth : undefined;
  }

  /** Fit the whole tree, and keep fitting it as things change. */
  fitAll(): void {
    this.setGhost(-1);
    this.busy();
    this.atFit = true;
    this.animateCamera(this.fitAllCamera());
  }

  /** Fit the focus and everything below it. */
  fitFocus(): void {
    this.setGhost(-1);
    this.busy();
    const s = this.simplified_, t = s.tree, f = this.nav.focus;
    if (f < 0) return;
    this.atFit = false;
    const p = s.effParent[f]!, sh = this.targetShape();
    const lo = this.xTo[s.terminals[s.termLo[f]!]!]!, hi = this.xTo[s.terminals[s.termHi[f]!]!]!;
    const top = p >= 0 ? s.y[p]! : 0, bottom = Math.max(s.visDeepest[f]!, top + 1e-9);
    const pad = 0.02 * sh.depth;
    const ratio = this.camTo.depthScale / this.camTo.slotScale;
    this.animateCamera(this.fitted(fitRegion(this.frame(), sh, { u0: lo - 0.6, u1: hi + 0.6, v0: Math.max(0, top - pad), v1: bottom + pad }, { ...this.fitOptions(), ratio })));
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.abort.abort();
    this.unwatch();
    this.canvas.remove();
    for (const set of Object.values(this.listeners)) set.clear();
  }

  /** Pan the camera by a screen offset. Without `panAcross`, a fixed spine only moves along the depth axis. */
  panBy(dx: number, dy: number): void {
    const [lx, ly] = leafDirection(this.opts.orientation ?? 'down');
    if (this.anchor() === 'spine' && !this.opts.panAcross) {
      const along = dx * lx + dy * ly;
      dx -= along * lx;
      dy -= along * ly;
    }
    this.setCamera({ ...this.camTo, x: this.camTo.x + dx, y: this.camTo.y + dy });
  }

  /** Zoom by `factor` about a screen point (the plot's centre by default). A fixed spine keeps its place along the leaf axis. */
  zoomBy(factor: number, at?: [number, number]): void {
    const fr = this.frame(), c = this.camTo;
    let [px, py] = at ?? [fr.left + fr.width / 2, fr.top + fr.height / 2];
    if (this.anchor() === 'spine' && !this.opts.panAcross) {
      // Pivot on the spine's line, so the zoom doesn't move it sideways.
      const [lx, ly] = leafDirection(this.opts.orientation ?? 'down');
      if (lx) px = c.x;
      if (ly) py = c.y;
    }
    this.setCamera(zoomAbout(c, px, py, factor));
  }

  // Move the camera straight away, leaving "fit all".
  private setCamera(cam: Camera): void {
    this.setGhost(-1);
    this.atFit = false;
    this.animateCamera(cam, false);
  }

  private listen(): void {
    const cv = this.canvas, signal = this.abort.signal;
    cv.tabIndex = this.opts.keyboard === false ? -1 : 0;
    if (!cv.hasAttribute('aria-label')) cv.setAttribute('aria-label', 'Tree. Arrow keys move the focus.');
    cv.addEventListener('keydown', (e) => this.onKey(e), { signal });
    cv.addEventListener('wheel', (e) => this.onWheel(e), { signal, passive: false });
    cv.addEventListener('pointerdown', (e) => this.onPointerDown(e), { signal });
    cv.addEventListener('pointermove', (e) => this.onPointerMove(e), { signal });
    cv.addEventListener('pointerup', (e) => this.onPointerUp(e), { signal });
    cv.addEventListener('pointercancel', () => (this.press = null), { signal });
    cv.addEventListener('pointerleave', () => {
      this.setHover(-1);
      this.setGhost(-1);
      this.pointer = null;
      if (this.followsPointer()) this.retargetLens(true);
    }, { signal });
    // Follow the page between light and dark, unless the scheme is fixed.
    if (typeof matchMedia === 'function') {
      matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => (this.opts.scheme ?? 'auto') === 'auto' && this.refreshTheme(), { signal });
    }
  }

  private onKey(e: KeyboardEvent): void {
    if (this.opts.keyboard === false || e.metaKey || e.ctrlKey || e.altKey) return;
    const dir = KEYS[this.opts.orientation ?? 'down'][e.key];
    if (dir) this.move(dir);
    else if (e.key === 'Home') this.move('root');
    else if (e.key === 'f' || e.key === 'F') this.fitFocus();
    else if (e.key === '0') this.fitAll();
    else return;
    e.preventDefault();
  }

  private onWheel(e: WheelEvent): void {
    if (this.opts.pointer === false) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.height : 1;
    const dy = e.deltaY * unit, dx = e.deltaX * unit;
    if (e.ctrlKey) {
      if (this.opts.pan === false) return;
      // Trackpad pinches arrive as Ctrl+wheel with small deltas; a mouse wheel's are large, so cap them.
      const [x, y] = this.local(e);
      this.zoomBy(Math.exp(-Math.max(-50, Math.min(50, dy)) * 0.006), [x, y]);
      return;
    }
    const o = this.opts.orientation ?? 'down', [ax, ay] = depthDirection(o), [lx, ly] = leafDirection(o);
    if (this.opts.wheel === 'navigate') {
      // Steps follow the screen: the wheel moves down or up, Shift (or a sideways swipe) right or left,
      // and each becomes whichever move goes that way in this orientation.
      const sx = e.shiftKey ? dy || dx : dx, sy = e.shiftKey ? 0 : dy;
      this.wheelSteps(sx * ax + sy * ay, sx * lx + sy * ly, e.timeStamp);
      return;
    }
    if (this.opts.pan === false) return;
    const depth = e.shiftKey ? 0 : dy, across = e.shiftKey ? dy || dx : dx;
    this.panBy(-ax * depth - lx * across, -ay * depth - ly * across);
  }

  // Gather wheel travel into whole steps: a mouse notch is one step, a trackpad swipe a few.
  private wheelSteps(depth: number, across: number, time: number): void {
    const w = this.wheelTravel;
    if (time - w.time > WHEEL_IDLE) w.depth = w.across = 0;
    w.time = time;
    // Turning back drops travel the other way, so a reversal answers at once.
    w.depth = Math.sign(depth) === -Math.sign(w.depth) ? depth : w.depth + depth;
    w.across = Math.sign(across) === -Math.sign(w.across) ? across : w.across + across;
    if (Math.abs(w.depth) >= WHEEL_STEP) {
      this.move(w.depth > 0 ? 'child' : 'parent');
      w.depth = 0;
    }
    if (Math.abs(w.across) >= WHEEL_STEP) {
      this.move(w.across > 0 ? 'next' : 'prev');
      w.across = 0;
    }
  }

  private onPointerDown(e: PointerEvent): void {
    if (this.opts.pointer === false || e.button !== 0) return;
    this.canvas.focus({ preventScroll: true });
    this.canvas.setPointerCapture(e.pointerId);
    this.press = { id: e.pointerId, x: e.clientX, y: e.clientY, dragged: false };
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.opts.pointer === false) return;
    const p = this.press;
    if (p && p.id === e.pointerId) {
      if (!p.dragged && Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_SLOP) return;
      p.dragged = true;
      if (this.opts.pan !== false) this.panBy(e.clientX - p.x, e.clientY - p.y);
      p.x = e.clientX;
      p.y = e.clientY;
      this.setHover(-1);
      this.setGhost(-1);
      return;
    }
    const [x, y] = this.local(e);
    this.pointer = [x, y];
    if (this.followsPointer()) this.retargetLens(false);
    this.pointed();
  }

  // Hover, and the ghost, for what is under the pointer now.
  private pointed(): void {
    if (!this.pointer) return;
    const hit = this.hitAt(this.pointer[0], this.pointer[1]);
    this.setHover(hit?.node ?? -1, hit?.at ?? 0);
    // The ghost lasts only while the pointer is on what it shows, and waits for moves to land.
    this.setGhost(hit && performance.now() >= this.busyUntil ? this.nav.spineFor(hit.node) : -1);
  }

  // A transition other than the ghost's own is under way: no ghost until it lands.
  private busy(span = this.duration): void {
    if (span > 0) this.busyUntil = Math.max(this.busyUntil, performance.now() + span);
  }

  // Lay out the tree for the spine the pointer proposes (-1 for none); the camera stays put.
  private setGhost(end: number): void {
    if (end < 0 && this.ghostEnd < 0) return;
    if (this.opts.ghost !== true || end === this.nav.spine) end = -1;
    if (end === this.ghostEnd) return;
    this.ghostEnd = end;
    this.relayout(true);
  }

  private onPointerUp(e: PointerEvent): void {
    const p = this.press;
    if (!p || p.id !== e.pointerId) return;
    this.press = null;
    if (p.dragged) return;
    const [x, y] = this.local(e), hit = this.hitAt(x, y);
    if (hit) this.focusOn(hit.node, { at: hit.at });
  }

  private hitAt(x: number, y: number) {
    if (!this.tree_.size) return null;
    // With lanes drawn, the whole lane is the target; picking the nearest, anywhere is.
    const nearest = this.opts.nearest === true;
    if (nearest || (this.opts.draw?.lanes ?? 'none') !== 'none') {
      return laneAt(this.simplified_, this.layout_.slotStart, this.sc.width, projectionFor(this.shown(), this.currentShape(), this.anchor()), x, y, this.reach(), nearest);
    }
    return hitTest(this.simplified_, this.x, projectionFor(this.shown(), this.currentShape(), this.anchor()), x, y, 7);
  }

  private setHover(node: number, at = 0): void {
    if (node === this.hover) return;
    this.hover = node;
    this.canvas.style.cursor = node >= 0 ? 'pointer' : '';
    this.kick();
    this.emit('hover', { node, at });
  }

  // Pointer position in CSS pixels relative to the canvas.
  private local(e: MouseEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  // Run order, simplify and navigation, then lay out.
  private rebuild(animate: boolean): void {
    const tree = this.tree_;
    this.ghostEnd = this.fadeSpine = -1;
    this.ordering_ = orderTree(tree, this.opts.order ?? 'deepest-first', this.ordering_?.tree === tree ? this.ordering_ : undefined);
    const same = this.nav && this.nav.simplified.tree === tree;
    this.cutFocus = same ? this.nav.focus : -1;
    this.cutSpine = same ? this.memoryEnd(this.nav.spine) : -1;
    this.cutDepth = same ? this.focusDepth(this.cutFocus) : undefined;
    this.simplified_ = simplify(this.ordering_, this.simplifyOptions());
    this.clades = this.opts.colourClades === false ? new Int16Array(tree.size).fill(-1) : topClades(this.ordering_);
    if (!this.nav)
      this.nav = new Navigator(this.simplified_, {
        ...(this.opts.sideways ? { sideways: this.opts.sideways } : {}),
        ...(this.opts.memory ? { memory: this.opts.memory } : {}),
        midBranch: !!this.opts.midBranch,
        wrap: !!this.opts.wrap,
      });
    else this.nav.update(this.simplified_, this.nextMemory ? { memory: this.nextMemory } : {});
    this.nextMemory = undefined;
    // The first cut is made before there is a focus; make it again around the focus.
    if (this.interested()) this.recut();
    else this.measureCut();
    if (this.nav.memory !== this.watched) {
      this.unwatch();
      this.watched = this.nav.memory;
      this.unwatch = this.watched.on('change', (e) => this.memoryChanged(e));
    }
    this.relayout(animate);
  }

  private relayout(animate: boolean): void {
    const s = this.simplified_, n = this.tree_.size, nav = this.nav;
    this.laidOut = s;
    if (this.ghostEnd >= 0 && !(this.ghostEnd < n && s.navigable(this.ghostEnd))) this.ghostEnd = -1;
    this.layout_ = layoutSpine(s, {
      ...(this.ghostEnd >= 0 ? { spine: this.ghostEnd } : this.nav.spine >= 0 ? { spine: this.nav.spine, proposed: this.nav.proposal } : {}),
      ...(this.opts.trace !== false ? { remembered: (i: number) => nav.remembered(i) } : {}),
      ...(this.opts.draw?.lines === 'gutter' ? { place: 'edge' as const } : {}),
    });
    const to: Scalars = {
      // A ghost leaves the straight column where the live spine put it, so nothing under the pointer moves.
      centre: this.ghostEnd >= 0 ? this.scTo.centre : this.nav.spine >= 0 && this.anchor() !== 'still' ? this.layout_.x[this.nav.spine]! : this.layout_.width / 2,
      width: Math.max(this.layout_.width, 1e-9),
      depth: n && s.visDeepest[s.root]! > 0 ? s.visDeepest[s.root]! : 1,
      bend: this.opts.bend ?? 0,
    };
    // Nodes added since the last layout start where their parent is now.
    if (this.x.length !== n) {
      const grown = new Float64Array(n);
      grown.set(this.x.subarray(0, Math.min(this.x.length, n)));
      for (let i = this.x.length; i < n; i++) grown[i] = i === this.tree_.root ? this.layout_.x[i]! : grown[this.tree_.parent(i)]!;
      this.x = grown;
    }
    this.xFrom = this.x.slice();
    this.xTo = this.layout_.x;
    this.scFrom = { ...this.sc };
    this.scTo = to;
    if (animate && this.duration > 0) {
      this.layoutStart = performance.now();
      this.layoutSpan = this.span || this.duration;
    } else this.finishLayout();
    // The lens stays out of the ghost.
    if (this.ghostEnd < 0) this.retargetLens(animate);
    if (this.atFit) this.animateCamera(this.fitAllCamera(), animate);
    // A filling spine moves with the layout.
    else if (this.opts.anchor === 'fill') this.animateCamera(this.camTo, animate);
    this.kick();
  }

  private finishLayout(): void {
    this.layoutStart = -1;
    this.x = this.xTo.slice();
    this.sc = { ...this.scTo };
  }

  private followsPointer(): boolean {
    const l = this.opts.lens;
    return l?.shape === 'smooth' && l.centre === 'pointer';
  }

  // Aim the lens at the focus (or the pointer) in the target layout, blending from where it is now.
  private retargetLens(animate: boolean): void {
    const n = this.nav, f = n.focus;
    let at: [number, number] = [f >= 0 ? this.layout_.x[f]! : 0, n.focusDistance];
    if (this.pointer && this.followsPointer()) {
      // The layout point under the pointer without a lens: a fisheye keeps its centre still, so it stays there.
      const { warpU: _u, warpV: _v, ...plain } = this.targetShape();
      const P = projectionFor(this.camTo, plain, this.anchor());
      at = P.invert(this.pointer[0], this.pointer[1]);
      // Round the back of a bent shape, the pointer is a whole turn away.
      if (P.anglePerSlot > 0 && (at[0] < 0 || at[0] > this.scTo.width)) {
        const turn = (2 * Math.PI) / P.anglePerSlot, w = at[0] < 0 ? at[0] + turn : at[0] - turn;
        if (w >= 0 && w <= this.scTo.width) at[0] = w;
      }
      at[0] = Math.min(Math.max(at[0], 0), this.scTo.width);
      at[1] = Math.min(Math.max(at[1], 0), this.scTo.depth);
    }
    const to = lensWarps(this.simplified_, this.layout_, f, at, this.opts.lens, this.scTo.depth, clamp01(this.scTo.bend));
    if (to === NO_LENS && this.lensTo === NO_LENS && this.lens === NO_LENS) return;
    this.lensFrom = this.lens;
    this.lensTo = to;
    if (animate && this.duration > 0) {
      this.lensStart = performance.now();
      this.lensSpan = this.span || this.duration;
    }
    else {
      this.lensStart = -1;
      this.lens = to;
    }
    this.kick();
  }

  private targetShape(): Shape {
    const o = this.opts.orientation ?? 'down';
    const u = this.lensTo.u, centre = this.anchor() === 'still' ? u.unmap(this.scTo.centre) : this.scTo.centre;
    return { orientation: o, bend: clamp01(this.scTo.bend), width: this.scTo.width, depth: this.scTo.depth, centre, warpU: u, warpV: this.depthWarp(this.scTo.depth, this.lensTo.v), spineGap: this.spineGap() };
  }

  private currentShape(): Shape {
    const o = this.opts.orientation ?? 'down';
    // A still picture keeps its straight column in the middle of the stretched axis, wherever the lens is.
    const u = this.lens.u, centre = this.anchor() === 'still' ? u.unmap(this.sc.centre) : this.sc.centre;
    return { orientation: o, bend: clamp01(this.sc.bend), width: this.sc.width, depth: this.sc.depth, centre, warpU: u, warpV: this.depthWarp(this.sc.depth, this.lens.v), spineGap: this.spineGap() };
  }

  // The depth axis over the lens: a log axis, scaled by the shortest branch shown, or as it is.
  private depthWarp(depth: number, lens: Warp): Warp {
    if (this.opts.depthAxis !== 'log') return lens;
    const s = this.simplified_;
    if (this.shortest.of !== s) {
      let m = Infinity;
      for (let i = 0; i < s.tree.size; i++) {
        const p = s.effParent[i]!;
        if (p >= 0 && s.navigable(i) && s.y[i]! > s.y[p]!) m = Math.min(m, s.y[i]! - s.y[p]!);
      }
      this.shortest = { of: s, length: m };
    }
    const m = this.shortest.length;
    return Number.isFinite(m) && m > 0 && m < depth ? composeWarps(logWarp(depth, m), lens) : lens;
  }

  private snapSpacing(o: CladoscopeOptions<T>): number {
    return o.snap && o.grid && o.grid > 0 ? o.grid : 0;
  }

  // The view's snap setting, applied over the consumer's simplify options.
  private simplifyOptions(): SimplifyOptions {
    const snap = this.snapSpacing(this.opts), root = this.opts.root, base = this.opts.simplify ?? {};
    const out: SimplifyOptions = { ...base, ...(snap ? { snap } : {}), ...(root !== undefined ? { root } : {}) };
    if (this.interested()) {
      const tree = this.tree_, focus = this.cutFocus >= 0 && this.cutFocus < tree.size ? this.cutFocus : (root ?? tree.root);
      const spine = this.cutSpine >= 0 && this.cutSpine < tree.size ? this.cutSpine : focus, gain = lensGain(this.ordering_, focus, this.opts.lens, spine, this.cutDepth);
      const levels = (this.levels = interestLevels(this.ordering_, focus, { ...this.opts.interest!, spine, ...(gain ? { gain } : {}) })), volume = this.opts.interest!.volume, own = base.prune;
      out.prune = own ? (i) => own(i) || levels[i]! < volume : (i) => levels[i]! < volume;
    } else this.levels = null;
    return out;
  }

  private interested(): boolean {
    const v = this.opts.interest?.volume;
    return v !== undefined && v > -Infinity;
  }

  // Cut again around the focus and the spine's remembered end (or `at`), if either has moved since the last cut.
  private recut(at = this.nav.focus, spine = this.memoryEnd(this.nav.spine >= 0 ? this.nav.spine : at)): void {
    const depth = this.focusDepth(at);
    if (!this.interested() || (at === this.cutFocus && spine === this.cutSpine && depth === this.cutDepth)) return;
    this.cutFocus = at;
    this.cutSpine = spine;
    this.cutDepth = depth;
    this.simplified_ = simplify(this.ordering_, this.simplifyOptions());
    this.nav.update(this.simplified_);
    this.measureCut();
  }

  // Distance from the root the depth lens centres on, where the focus sits partway up node `at`'s branch.
  private focusDepth(at: number): number | undefined {
    const n = this.nav;
    return n && at === n.focus && n.midBranch ? this.tree_.distance(at) - (this.simplified_.y[at]! - n.focusDistance) : undefined;
  }

  // Where the memory leads down from node n in the whole tree, shown or not: the cut keeps that path,
  // so a choice made elsewhere, or before a cut hid it, still shows.
  private memoryEnd(n: number): number {
    const t = this.tree_, mem = this.nav?.memory;
    if (!mem || n < 0 || n >= t.size) return n;
    for (let m = n; ; ) {
      const k = mem.get(t.key(m)), next = k === undefined ? -1 : t.indexOf(k);
      if (next < 0 || next === m || !this.ordering_.contains(m, next)) return m;
      m = next;
    }
  }

  // What each folded node hides, for the haze.
  private measureCut(): void {
    this.hiddenDb = this.levels ? hiddenLevels(this.tree_, this.levels, this.simplified_.hidden) : null;
  }

  // The band only opens along the spine: with a still picture the straight column isn't the spine.
  private spineGap(): number {
    return this.anchor() === 'still' || this.nav?.spine < 0 ? 0 : Math.max(0, this.opts.spineWidth ?? 0);
  }

  // How the camera is anchored: `fill` is a spine anchor that moves (see `fillSpine`).
  private anchor(): Anchor {
    const a = this.opts.anchor ?? 'spine';
    return a === 'fill' ? 'spine' : a;
  }

  // A filling spine fits the whole tree, not a tree centred on the spine.
  private fitOptions(): FitOptions {
    return this.opts.anchor === 'spine' || this.opts.anchor === undefined ? { spineAt: this.opts.spineAt ?? 0.5 } : {};
  }

  // A fitted camera, anchored as the view is: fitting a filling spine fits it free.
  private fitted(cam: Camera): Camera {
    return this.opts.anchor === 'fill' ? spineAnchored(cam, this.targetShape()) : cam;
  }

  private fitAllCamera(): Camera {
    return this.fitted(fitAll(this.frame(), this.targetShape(), this.fitOptions()));
  }

  private frame(bend = this.scTo.bend): Frame {
    const m = margins(this.opts.orientation ?? 'down', bend < STRIP, this.opts.draw?.margins);
    return { left: m.left, top: m.top, width: Math.max(1, this.width - m.left - m.right), height: Math.max(1, this.height - m.top - m.bottom) };
  }

  private animateCamera(to: Camera, animate = true): void {
    if (this.opts.anchor === 'fill') to = fillSpine(to, this.frame(), this.targetShape());
    this.camFrom = { ...this.cam };
    this.camTo = to;
    if (animate && this.duration > 0) {
      this.camStart = performance.now();
      this.camSpan = this.span || this.duration;
    }
    else {
      this.camStart = -1;
      this.cam = { ...to };
    }
    this.kick();
  }

  // A memory change made elsewhere. Changes arriving together are applied
  // once, after whatever made them has finished.
  private memoryChanged(e: MemoryChangeEvent): void {
    if (e.source === this.nav) return;
    const first = !this.pendingKeys;
    this.pendingKeys ??= new Set();
    for (const k of e.keys) this.pendingKeys.add(k);
    if (!first) return;
    queueMicrotask(() => {
      const keys = this.pendingKeys!;
      this.pendingKeys = null;
      if (this.abort.signal.aborted) return;
      this.ghostEnd = -1;
      this.busy();
      this.nav.sync(keys);
      this.recut();
      // Remembered runs may have moved even where the spine has not.
      this.relayout(true);
      this.afterChange();
      this.kick();
    });
  }

  private navigated(): void {
    this.span = 0;
    this.zoomOutOnTheWay();
    // A move makes the ghost real, or leaves it behind.
    const ghosted = this.ghostEnd >= 0;
    this.ghostEnd = -1;
    this.recut();
    if (this.laidOut !== this.simplified_ || ghosted || this.nav.spine !== this.layout_.spine || this.nav.proposal !== this.layout_.proposed) this.relayout(true);
    else this.retargetLens(true);
    if (!this.atFit) this.follow();
    this.busy(this.span || this.duration);
    this.span = 0;
    this.afterChange();
    this.kick();
  }

  // Before a move: if the new focus is drawn off screen, zoom out on the way until it's in view,
  // and back in at the end, taking longer the further out it goes.
  private zoomOutOnTheWay(): void {
    const f = this.nav.focus, now = performance.now();
    if (f < 0 || this.duration <= 0 || f >= this.x.length) return;
    const [px, py] = projectionFor(this.shown(), this.currentShape(), this.anchor()).point(this.x[f]!, this.nav.focusDistance);
    const from = this.dipNow(now), dip = Math.min(from, zoomOutFor(this.frame(this.sc.bend), px, py));
    if (!(dip < 0.98)) return;
    this.dip = dip;
    this.dipFrom = from;
    this.dipStart = now;
    this.dipSpan = this.span = this.duration * Math.min(3, 1 + 0.5 * Math.log2(1 / dip));
  }

  // The zoom of a move in progress: out as the move speeds up, in as it slows, starting from
  // wherever an earlier move had got to.
  private dipNow(now: number): number {
    if (this.dipStart < 0) return 1;
    const t = Math.min(1, (now - this.dipStart) / this.dipSpan), up = Math.sin(Math.PI * t);
    return Math.exp(Math.log(this.dip) * up + Math.log(this.dipFrom) * (1 - t) * (1 - up));
  }

  // The camera as drawn: zoomed out about the frame's centre during a long move.
  private shown(): Camera {
    const m = this.dipNow(performance.now());
    if (m >= 1) return this.cam;
    const fr = this.frame(this.sc.bend);
    return zoomAbout(this.cam, fr.left + fr.width / 2, fr.top + fr.height / 2, m);
  }

  // Screen position of the focus once running transitions finish.
  private focusScreen(): [number, number] | null {
    const f = this.nav?.focus ?? -1;
    if (f < 0) return null;
    return projectionFor(this.camTo, this.targetShape(), this.anchor()).point(this.xTo[f]!, this.nav.focusDistance);
  }

  // Pan so the focus is on screen, if it would leave it. A fixed spine only pans along the depth axis.
  private follow(): void {
    if (this.opts.follow === false) return;
    const pos = this.focusScreen();
    if (!pos) return;
    const [x, y] = pos, fr = this.frame(), o = this.opts.orientation ?? 'down';
    const vertical = o === 'down' || o === 'up', fixed = this.anchor() === 'spine';
    let dx = 0, dy = 0;
    if ((!fixed || !vertical) && (x < fr.left + 40 || x > fr.left + fr.width - 40)) dx = fr.left + fr.width / 2 - x;
    if ((!fixed || vertical) && (y < fr.top + 20 || y > fr.top + fr.height - 20)) dy = fr.top + fr.height / 2 - y;
    if (dx || dy) this.animateCamera({ ...this.camTo, x: this.camTo.x + dx, y: this.camTo.y + dy });
  }

  private afterChange(): void {
    this.kick();
    const { focus, spine, proposal, focusDistance: at } = this.nav;
    const focused = focus !== this.lastFocus || at !== this.lastFocusAt, spined = spine !== this.lastSpine, proposed = proposal !== this.lastProposal;
    if (!focused && !spined && !proposed) return;
    const previousFocus = this.lastFocus, previousSpine = this.lastSpine, previousProposal = this.lastProposal;
    this.lastFocus = focus;
    this.lastFocusAt = at;
    this.lastSpine = spine;
    this.lastProposal = proposal;
    if (focused) this.emit('focuschange', { focus, at, previous: previousFocus });
    if (spined && previousSpine >= 0 && this.duration > 0) {
      this.fadeSpine = previousSpine;
      this.fadeStart = performance.now();
    }
    if (spined) this.emit('spinechange', { spine, previous: previousSpine });
    if (proposed) this.emit('proposalchange', { proposal, previous: previousProposal });
    if (focused || spined) this.emit('change', { focus, spine });
  }

  private resize(): void {
    const r = this.container.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.width = Math.max(1, r.width);
    this.height = Math.max(1, r.height);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.setGhost(-1);
    if (this.atFit) this.animateCamera(this.fitAllCamera(), false);
    this.kick();
  }

  private kick(): void {
    if (!this.raf) this.raf = requestAnimationFrame((now) => this.frameTick(now));
  }

  private frameTick(now: number): void {
    this.raf = 0;
    let more = false;
    if (this.layoutStart >= 0) {
      const t = Math.min(1, (now - this.layoutStart) / this.layoutSpan), e = ease(t);
      for (let i = 0; i < this.x.length; i++) this.x[i] = this.xFrom[i]! + (this.xTo[i]! - this.xFrom[i]!) * e;
      for (const k of ['centre', 'width', 'depth', 'bend'] as const) this.sc[k] = this.scFrom[k] + (this.scTo[k] - this.scFrom[k]) * e;
      if (t < 1) more = true;
      else this.finishLayout();
    }
    if (this.lensStart >= 0) {
      const t = Math.min(1, (now - this.lensStart) / this.lensSpan), e = ease(t), a = this.lensFrom, b = this.lensTo;
      this.lens = t < 1 ? { u: blendWarps(a.u, b.u, e), v: blendWarps(a.v, b.v, e) } : b;
      if (t < 1) more = true;
      else this.lensStart = -1;
    }
    if (this.camStart >= 0) {
      const t = Math.min(1, (now - this.camStart) / this.camSpan);
      this.cam = lerpCamera(this.camFrom, this.camTo, ease(t));
      if (t < 1) more = true;
      else this.camStart = -1;
    }
    if (this.dipStart >= 0) {
      if (now - this.dipStart < this.dipSpan) more = true;
      else this.dipStart = -1;
    }
    if (this.fadeSpine >= 0) {
      if (now - this.fadeStart < this.duration) more = true;
      else this.fadeSpine = -1;
    }
    this.draw();
    // Once a move has landed, look under the pointer again.
    if (!more && this.busyUntil > 0) {
      if (now < this.busyUntil) more = true;
      else {
        this.busyUntil = 0;
        this.pointed();
      }
    }
    if (more) this.kick();
  }

  private draw(): void {
    const c = this.ctx, tree = this.tree_;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const label = this.opts.label, branchLabel = this.opts.branchLabel;
    drawScene(c, {
      simplified: this.simplified_,
      nav: this.nav,
      x: this.x,
      projection: projectionFor(this.shown(), this.currentShape(), this.anchor()),
      width: this.sc.width,
      depth: this.sc.depth,
      theme: this.theme,
      clades: this.clades,
      grid: this.opts.grid ?? 0,
      draw: this.opts.draw ?? {},
      reach: this.reach(),
      hover: this.hover >= 0 && this.hover < tree.size && this.simplified_.navigable(this.hover) ? this.hover : -1,
      ghost: this.ghostEnd,
      haze: this.hiddenDb,
      ...(this.opts.interest ? { volume: this.opts.interest.volume } : {}),
      fading: this.fadeSpine >= 0 && this.fadeSpine < tree.size ? { spine: this.fadeSpine, alpha: 1 - Math.min(1, (performance.now() - this.fadeStart) / this.duration) } : null,
      label: label ? (i) => label(i, tree) : (i) => String(tree.key(i)),
      branchLabel: branchLabel ? (i) => branchLabel(i, tree) : null,
      slotStart: this.layout_.slotStart,
      canvasWidth: this.width,
      canvasHeight: this.height,
      frame: this.frame(this.sc.bend),
    });
  }
}
