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
import type { Orientation, Projection } from '../layout/projection.js';
import { orderTree, type Ordering } from '../model/order.js';
import { simplify, type Simplified, type SimplifyOptions } from '../model/simplify.js';
import type { Tree } from '../model/tree.js';
import { Navigator, type FocusOptions } from '../nav/navigator.js';
import { Memory, type MemoryChangeEvent } from '../nav/memory.js';
import type { NodeKey } from '../model/tree.js';
import { fillSpine, fitAll, fitRegion, leafDirection, lerpCamera, projectionFor, spineAnchored, zoomAbout, zoomOutFor, type Anchor, type Camera, type FitOptions, type Frame, type Shape } from './camera.js';
import { topClades } from './helpers.js';
import { cutting, InterestCut, memoryEnd } from './cut.js';
import { hitTest } from './hit.js';
import { listen } from './input.js';
import { laneAt, laneOf, type Lane } from './lane.js';
import { TIP } from './place.js';
import { lensWarps, NO_LENS, type LensWarps } from './lens.js';
import { blendWarps, composeWarps, logWarp, type Warp } from '../layout/warp.js';
import { labelSizes } from './labelsize.js';
import { TITLE_INSET, branchLabels, drawScene, labelAt, labelExtent, oneLine, rollUpParts, tipLabels, type Box, type LabelBox, type Scene } from './render.js';
import { beforeFirstFork, labelLayout, onTitle, spinePath, stemLength, type LabelContext, type LabelLayout } from './label.js';
import { Tween } from './tween.js';
import { backdropColour, resolveTheme, type Theme } from './theme.js';
import type { ActivateEvent, ActiveChangeEvent, ChangeEvent, CladoscopeEvents, CladoscopeOptions, Direction, DrawOptions, FocusChangeEvent, HoverEvent, LabelStyle, NaturalHeightEvent, ProposalChangeEvent, TitlePressEvent, TitleWheelEvent } from './types.js';

export type { ActivateEvent, ActiveChangeEvent, ChangeEvent, CladoscopeEvents, CladoscopeOptions, Direction, DrawOptions, FocusChangeEvent, HoverEvent, NaturalHeightEvent, ProposalChangeEvent, TitlePressEvent, TitleWheelEvent } from './types.js';


type Listeners = { [K in keyof CladoscopeEvents]: Set<(e: CladoscopeEvents[K]) => void> };

// The natural scale (see `size`): pixels a slot unless `slot` says otherwise, and per longest branch.
const SLOT_PX = 20;
/** How near the focus ring, in CSS pixels, a press starts dragging the focus. */
const FOCUS_GRAB_PX = 14;
const DEPTH_PX = 40;
/** How near a line, in CSS pixels, a point is on it: a hit there beats a label drawn over it. */
const LINE_HIT_PX = 3;
/** Room a title takes above the plot, in CSS pixels. */
const TITLE_ROOM = 16;
/** The title's default size. */
const TITLE_PX = 10.5;

/**
 * The room the camera's fit leaves round the plot, in CSS pixels: for the axis and, on their side
 * of a strip, for tip labels reaching `labels` past the tips; with `fit: 'compact'`, whose labels
 * sit over their branches, a small inset.
 */
function margins(o: Orientation, strip: boolean, fit: DrawOptions['fit'] = 'auto', labels = 0, axis = true) {
  if (fit === 'compact') return { left: 8, right: 8, top: 8, bottom: 8 };
  if (!strip) return { left: 72, right: 72, top: 72, bottom: 72 };
  // Without the axis, its side needs no more room than the far side.
  const tips = Math.max(14, labels), ticks = (px: number) => (axis ? px : 14);
  switch (o) {
    case 'down': return { left: ticks(52), right: 22, top: 30, bottom: tips };
    case 'up': return { left: ticks(52), right: 22, top: tips, bottom: 30 };
    case 'right': return { left: 28, right: tips, top: ticks(36), bottom: 14 };
    case 'left': return { left: tips, right: 28, top: ticks(36), bottom: 14 };
  }
}

// Interpolation can overshoot by a rounding error; the projection needs a bend within 0..1.
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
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
  private readonly listeners: Listeners = { change: new Set(), focuschange: new Set(), proposalchange: new Set(), hover: new Set(), activate: new Set(), engage: new Set(), activechange: new Set(), titlepress: new Set(), titlewheel: new Set(), naturalheight: new Set() };
  private opts: CladoscopeOptions<T>;
  private theme: Theme;
  // What labels are haloed with, found when first drawn after the theme is read.
  private backdrop = '';
  private duration: number;

  private tree_: Tree<T>;
  private ordering_!: Ordering<T>;
  private simplified_!: Simplified<T>;
  private nav!: Navigator<T>;
  private nextMemory: Memory | undefined;
  // The memory the view would have with trace on: its own, or a private one made with it.
  private sharedMemory: Memory | undefined;
  private watched: Memory | undefined;
  private unwatch = (): void => {};
  private pendingKeys: Set<NodeKey> | null = null;
  private layout_!: Layout<T>;
  private clades: Int16Array = new Int16Array(0);

  // Transitions: the layout (slot positions and the shape's scalars), the lens and the camera.
  private readonly layoutTween = new Tween<{ x: Float64Array; sc: Scalars }>(
    { x: new Float64Array(0), sc: { centre: 0, width: 1, depth: 1, bend: 0 } },
    (a, b, e, into) => {
      const x = into.x.length === b.x.length && into.x !== b.x ? into.x : new Float64Array(b.x.length);
      for (let i = 0; i < x.length; i++) x[i] = a.x[i]! + (b.x[i]! - a.x[i]!) * e;
      const sc = { ...b.sc };
      for (const k of ['centre', 'width', 'depth', 'bend'] as const) sc[k] = a.sc[k] + (b.sc[k] - a.sc[k]) * e;
      return { x, sc };
    },
    (v) => ({ x: v.x.slice(), sc: { ...v.sc } }),
  );
  private readonly lensTween = new Tween<LensWarps>(NO_LENS, (a, b, e) => ({ u: blendWarps(a.u, b.u, e), v: blendWarps(a.v, b.v, e) }));
  private readonly camTween = new Tween<Camera>({ slotScale: 1, depthScale: 1, x: 0, y: 0 }, (a, b, e) => lerpCamera(a, b, e));
  // A long move zooms out on the way, so where it starts and ends are both in view: the deepest
  // zoom (a factor up to 1), where it started from, and when; transitions started by the move
  // last its `span`.
  private dip = 1;
  private dipFrom = 1;
  private dipStart = -1;
  private dipSpan = 0;
  private span = 0;
  // The last run, fading after a change; and the last button run, pulsing.
  private fadeSpine = -1;
  private fadeStart = -1;
  private pulse: { node: number; start: number } | null = null;
  // The spine end the pointer proposes, or -1 (see `ghost`), and when running transitions land, until which it waits.
  private ghostEnd = -1;
  // The node pointed at, which the ghost's layout ends its spine at: below it, the remembered run
  // to the ghost's end is straight only where trace lays it so, so nothing moves on hover.
  private ghostAt = -1;
  // Where the focus was when a drag of it began, while it lasts.
  private dragFrom: { focus: number; at: number } | null = null;
  private busyUntil = 0;
  private readonly cut = new InterestCut();
  // With a cut, the tree simplified without it, where navigation's next steps are found.
  private uncut: Simplified<T> | null = null;
  private shortest: { of: unknown; length: number } = { of: null, length: Infinity };
  // Measured label widths by text, and the widest tip label of a simplified tree.
  private readonly textWidths = new Map<string, number>();
  // Every label drawn last frame and its box, for hit-testing.
  private labelBoxes: LabelBox[] = [];
  private widest: { of: unknown; memory: number; tall: boolean; px: number; sized?: Float64Array | null } = { of: null, memory: 0, tall: false, px: 0 };
  // Label sizes from `draw.labelSize`, for a simplified tree and its source.
  private levelSizes: { of: unknown; version: number; source: unknown; sizes: Float64Array | null } = { of: null, version: -1, source: null, sizes: null };
  // Counts memory changes, since roll-ups follow the memory.
  private memoryVersion = 0;
  // The buttons the last frame drew, for hit-testing.
  // A natural size: the container's height, easing, whether the view has set it, and the height the page caps it at.
  private readonly heightTween = new Tween<number>(0, (a, b, e) => a + (b - a) * e);
  private sized = false;
  private maxHeight = Infinity;
  // The natural height last reported (`naturalheight`), -1 for none yet.
  private reportedNatural = -1;
  // The longest branch in the tree, and the tree's size when it was found.
  private longest: { of: unknown; size: number; length: number } = { of: null, size: 0, length: 1 };
  // The simplified tree the layout was made for.
  private laidOut: Simplified<T> | null = null;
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
  private lastRun = -1;
  private lastProposal = -1;
  private readonly abort = new AbortController();
  // The node under the pointer, and where on it a click would put the focus.
  private hover = -1;
  private hoverAt = 0;
  // Nodes the pointer has passed, oldest first, and when it left each (-1 while it's still there).
  private trail: { node: number; left: number }[] = [];
  // The page's one focus: whether this is the active element, how present it's drawn (easing
  // between 0 and 1).
  private active_ = true;
  private split_ = false;
  private readonly presence = new Tween<number>(1, (a, b, e) => a + (b - a) * e);
  // How far the title still has to slide between its folded and open places: 1 at the other, 0 landed.
  private readonly slide = new Tween<number>(0, (a, b, e) => a + (b - a) * e);
  // The title's box as last drawn, for hit-testing.
  private titleBox: Box | null = null;
  private folded_: boolean | 'preview' = false;
  private foldTitle = '';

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
    this.sc.bend = options.bend ?? 0;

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
    this.lastRun = this.nav.run;
    this.lastProposal = this.nav.proposal;
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.listen();
  }

  // The transitions' values now, and where they're heading.
  private get x(): Float64Array {
    return this.layoutTween.value.x;
  }
  private get xTo(): Float64Array {
    return this.layoutTween.target.x;
  }
  private get sc(): Scalars {
    return this.layoutTween.value.sc;
  }
  private get scTo(): Scalars {
    return this.layoutTween.target.sc;
  }
  private get lens(): LensWarps {
    return this.lensTween.value;
  }
  private get cam(): Camera {
    return this.camTween.value;
  }
  private get camTo(): Camera {
    return this.camTween.target;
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
  /** The volume the interest cut is using: as set, or with `fit`, fitted to the view; -Infinity with no cut. */
  get fittedVolume(): number {
    return this.interested() ? this.cut.volume : -Infinity;
  }

  /**
   * The height a strip would take at natural size with no cap: its margins and the shown tree at
   * the natural scale, a fitted cut's at its volume floor. What a page sizes it from (see `panes`).
   */
  get naturalHeight(): number {
    const m = this.margins(), o = this.opts.orientation ?? 'down';
    let plot = this.naturalPlot();
    if (this.opts.interest?.fit && (o === 'right' || o === 'left')) plot = Math.max(plot, this.cut.floorSlots * this.slotPx + this.spineGap());
    return Math.ceil(plot + m.top + m.bottom);
  }

  get focus(): number {
    return this.nav.focus;
  }
  /** The run's end: where down leads from the focus (see `Navigator.run`). */
  get run(): number {
    return this.nav.run;
  }
  /** The child of the focus fork proposed, or -1 (see `Navigator.proposal`). */
  get proposal(): number {
    return this.nav.proposal;
  }
  get options(): Readonly<CladoscopeOptions<T>> {
    return this.opts;
  }

  /**
   * Whether the view is the page's active element: the one last engaged, the only one drawing its
   * spine in the spine colour and showing a ghost. True until a page says otherwise (see `Page`).
   */
  get active(): boolean {
    return this.active_;
  }

  /**
   * Make the view the page's active element, or not: idle, it draws as the past, and takes others'
   * choices as the active one does. Emits `activechange`.
   */
  setActive(on: boolean): void {
    if (on === this.active_) return;
    this.active_ = on;
    this.presence.to(this.presenceTarget(), performance.now(), this.duration * 0.4);
    if (!on) this.setGhost(-1);
    this.kick();
    this.emit('activechange', { active: on });
  }

  /** Whether the view is split (see `setSplit`). */
  get split(): boolean {
    return this.split_;
  }

  /**
   * Draw the view halfway between active and idle, or not: a page splits the view holding the
   * keyboard focus and the one the pointer engaged while they differ (see `Page`). Only the drawing
   * changes; the active one still acts as active.
   */
  setSplit(on: boolean): void {
    if (on === this.split_) return;
    this.split_ = on;
    this.presence.to(this.presenceTarget(), performance.now(), this.duration * 0.4);
    this.kick();
  }

  private presenceTarget(): number {
    return this.split_ ? 0.5 : this.active_ ? 1 : 0;
  }

  /**
   * Where the title sits, in CSS pixels from the canvas's top: the middle of the line it lies on,
   * the root's stem where the spine runs across, or the top-left corner's row. Where it settles,
   * once any transition ends: folded, a page shows this row (see `panes`), and a view folded as it's
   * first laid out is still fitting itself to its size.
   */
  get titleY(): number {
    return this.label(true).titleY;
  }

  /**
   * The title's box where it was last drawn, in CSS pixels from the canvas's top-left, or null with
   * none drawn: for a page to put something over it.
   */
  get titleBounds(): Box | null {
    return this.titleBox && { ...this.titleBox };
  }

  /** How long a transition takes, in milliseconds: `duration`, or 0 with reduced motion. */
  get transitionTime(): number {
    return this.duration;
  }

  /** Whether the view is folded to its title (see `setFolded`), popped up or not. */
  get folded(): boolean {
    return this.folded_ !== false;
  }

  /**
   * Fold the view to its title, or unfold it: folded, only the title is drawn, after the focus ring,
   * and nothing below it can be pointed at. The view keeps its size, layout and spine, so unfolding
   * is immediate. `title` is shown while folded if the view has none of its own, and on the root's
   * stem when there's room (see `title`). `preview`: still
   * folded, with the focus ring at the title, but the tree drawn below it and usable, as while
   * popped up over its neighbours.
   */
  setFolded(on: boolean | 'preview', title?: string): void {
    if ((title ?? '') !== this.foldTitle) this.kick();
    this.foldTitle = title ?? '';
    if (on === this.folded_) return;
    // Between open and folded the title slides from one place to the other; popping up moves nothing.
    if ((on === false) !== (this.folded_ === false)) {
      this.slide.value = 1;
      this.slide.to(0, performance.now(), this.duration);
    }
    this.folded_ = on;
    this.setHover(-1);
    this.setGhost(-1, true);
    this.kick();
  }

  // What the label's placement depends on, as things are drawn now, or once settled (see `label.ts`).
  private labelContext(settled = false): LabelContext<T> {
    return {
      simplified: this.simplified_,
      tree: this.tree_,
      nav: this.nav,
      x: settled ? this.xTo : this.x,
      projection: settled ? projectionFor(this.camTo, this.targetShape(), this.anchor()) : projectionFor(this.shown(), this.currentShape(), this.anchor()),
      width: this.width,
      height: this.height,
      spineGap: this.spineGap(),
      orientation: this.opts.orientation ?? 'down',
      bend: settled ? this.scTo.bend : this.sc.bend,
      titled: !!(this.opts.title || (this.folded_ !== false && this.foldTitle)),
      titleSize: this.opts.titleSize ?? TITLE_PX,
      stemScale: this.opts.stemScale ?? 1,
      turnedScale: DEPTH_PX / this.longestBranch(),
      label: this.opts.label,
      ghost: settled ? -1 : this.ghostEnd,
    };
  }

  // Where the label goes: on the root's stem, or at the top-left over the stem turned.
  private label(settled = false): LabelLayout {
    return labelLayout(this.labelContext(settled));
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
    this.backdrop = '';
    this.forgetLabels();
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
    else if ('label' in next || 'labelStyle' in next || 'labelLevel' in next) this.forgetLabels();
    if (next.duration !== undefined) this.duration = next.duration;
    if ('keyboard' in next) this.canvas.tabIndex = next.keyboard === false ? -1 : 0;
    if (next.sideways && next.sideways !== prev.sideways) this.nav.setSideways(next.sideways);
    if ('midBranch' in next && !!next.midBranch !== !!prev.midBranch) this.nav.setMidBranch(!!next.midBranch);
    // Trace is whether the view has memory: off, it keeps only the run it has come up.
    if ('trace' in next && (next.trace !== false) !== (prev.trace !== false)) this.nav.update(this.simplified_, { memory: this.memoryFor() });
    if ('wrap' in next && !!next.wrap !== !!prev.wrap) this.nav.setWrap(!!next.wrap);
    // A new orientation turns the whole picture, and a new anchor changes what the camera means,
    // so start again from fitting everything.
    const refit = (['orientation', 'depthAxis', 'anchor', 'spineAt', 'root', 'stemScale', 'straight'] as const).some((k) => k in next && next[k] !== prev[k]) || ('draw' in next && (next.draw?.fit !== prev.draw?.fit || next.draw?.labelSize !== prev.draw?.labelSize || tipLabels(next.draw) !== tipLabels(prev.draw) || next.draw?.turn?.tips !== prev.draw?.turn?.tips || next.draw?.turn?.branches !== prev.draw?.turn?.branches || next.draw?.axis !== prev.draw?.axis));
    if (refit) this.atFit = true;
    // The grid spacing only changes the drawing, unless forks snap to it.
    const resnap = this.snapSpacing(prev) !== this.snapSpacing(this.opts);
    // The cut follows the lens too.
    const recut = ('interest' in next && JSON.stringify(next.interest) !== JSON.stringify(prev.interest)) || (this.interested() && 'lens' in next && JSON.stringify(next.lens) !== JSON.stringify(prev.lens));
    if ('order' in next || 'simplify' in next || recut || ('root' in next && next.root !== prev.root) || resnap) this.rebuild(true);
    else if (next.bend !== undefined || refit || ('trace' in next && next.trace !== prev.trace) || ('spineWidth' in next && next.spineWidth !== prev.spineWidth) || ('draw' in next && (next.draw?.lines === 'gutter') !== (prev.draw?.lines === 'gutter'))) this.relayout(true);
    else if ('lens' in next || 'midBranch' in next) this.retargetLens(true);
    // Clade colours change nothing but the colours (a rebuild finds them anyway).
    if ('colourClades' in next && (next.colourClades !== false) !== (prev.colourClades !== false)) {
      this.clades = this.cladesFor();
      this.kick();
    }
    // Labels set the margin they reach into.
    if (('label' in next || 'labelStyle' in next || 'labelLevel' in next || 'activate' in next || ('title' in next && !!next.title !== !!prev.title)) && this.atFit) this.animateCamera(this.fitAllCamera());
    if (!this.atFit && pinned && next.bend !== undefined && next.bend !== prev.bend) {
      const now = this.focusScreen()!;
      this.animateCamera({ ...this.camTo, x: this.camTo.x + pinned[0] - now[0], y: this.camTo.y + pinned[1] - now[1] });
    }
    // A new slot is a new room for a fitted cut, and a new natural height.
    if ('slot' in next && next.slot !== prev.slot && this.opts.interest?.fit) this.refit();
    if ('size' in next || 'slot' in next || 'label' in next || 'labelStyle' in next || 'labelLevel' in next || 'draw' in next || 'title' in next || 'titleSize' in next) this.sizeBox(true);
    this.afterChange();
  }

  /**
   * Show a different tree, optionally with its own memory (keep one memory
   * per tree to switch between trees without losing choices) and a subtree
   * `root` in it.
   */
  setTree(tree: Tree<T>, opts: { memory?: Memory; root?: NodeKey } = {}): void {
    this.tree_ = tree;
    this.opts = { ...this.opts, root: opts.root };
    this.nextMemory = opts.memory;
    if (opts.memory) this.sharedMemory = opts.memory;
    this.atFit = true;
    this.layoutTween.value = { x: new Float64Array(0), sc: this.sc };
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
    // Up or down with nowhere to go ends a run of sideways moves, and sets the level from here.
    const ended = !changed && (direction === 'parent' || direction === 'child') && n.cancelRun();
    if (direction === 'child' && this.opts.activate) {
      const ran = this.activated(changed);
      if (ended) this.navigated();
      return ran || ended;
    }
    if (changed || ended) this.navigated();
    return changed;
  }

  // After a move down with `activate`: landing on a zero-length leaf runs it, and the focus goes
  // back to its fork, there being no depth to move into; finding nowhere to go from a leaf runs that.
  // With `arrive`, landing on any other leaf runs it too.
  private activated(moved: boolean): boolean {
    const n = this.nav, s = this.simplified_, f = n.focus;
    let node = -1;
    if (moved && this.zeroLength(f)) {
      node = f;
      n.focusOn(s.effParent[f]!);
    } else if (moved ? this.arrives(f) : f >= 0 && this.tree_.isLeaf(f) && n.focusDistance >= s.y[f]!) node = f;
    if (moved) this.navigated();
    if (node >= 0) this.runNode(node);
    return moved || node >= 0;
  }

  private runNode(node: number): void {
    if (this.duration > 0) this.pulse = { node, start: performance.now() };
    this.kick();
    this.emit('activate', { node });
  }

  // Whether the focus arriving on a node runs it: a leaf, with `activate: 'arrive'`.
  private arrives(i: number): boolean {
    return this.opts.activate === 'arrive' && i >= 0 && this.tree_.isLeaf(i);
  }

  // A leaf at its fork's depth.
  private zeroLength(i: number): boolean {
    const s = this.simplified_, p = i >= 0 ? s.effParent[i]! : -1;
    return p >= 0 && this.tree_.isLeaf(i) && s.y[i] === s.y[p];
  }

  focusOn(node: number, opts: FocusOptions = {}): boolean {
    // A node folded away by the interest cut: cut around it first, so the focus can land on it.
    if (node >= 0 && node < this.tree_.size && this.simplified_.hidden[node] && this.ordering_.contains(this.simplified_.root, node)) this.recut(node, node);
    const changed = this.nav.focusOn(node, opts);
    if (!changed && this.laidOut !== this.simplified_) this.relayout(true);
    if (changed) this.navigated();
    return changed;
  }

  /**
   * Lead the run to node `node`, remembering it as a choice is (e.g. to follow a growing tree's
   * newest leaf); the focus stays if it contains it, else moves up to the nearest node that does.
   */
  remember(node: number): boolean {
    const changed = this.nav.remember(node);
    if (changed) this.navigated();
    return changed;
  }

  /** Propose a child of the focus fork, as a sideways move does; -1 drops the proposal. */
  propose(child: number): boolean {
    const changed = this.nav.propose(child);
    if (changed) this.navigated();
    return changed;
  }

  // The memory to give the navigator: none without trace, else the view's own.
  private memoryFor(): Memory | false {
    if (this.opts.trace === false) return false;
    // Trace turned back on with no memory of its own: the private one the run is kept in becomes it.
    return (this.sharedMemory ??= this.opts.memory ?? (this.nav?.remembers === false ? this.nav.memory : new Memory()));
  }

  /**
   * The lane of node `i` as drawn now: the rectangle its branch owns, where
   * the line runs, and its room in pixels. Null for the root and for hidden
   * or absorbed nodes. For drawing content of your own over the view.
   */
  lane(i: number): Lane | null {
    if (!(i >= 0 && i < this.x.length)) return null;
    const P = projectionFor(this.cam, this.currentShape(), this.anchor());
    return laneOf(this.simplified_, this.x, this.layout_.slotStart, this.sc.width, P, i, this.reach(P));
  }

  // The depth tips' lanes run on to, or undefined for their own depth. At full reach in a strip,
  // on past the deepest tip through the margin beyond it, where tip labels go, so each label is
  // in its own lane, and the lane is its target: a tree of zero-length leaves (a row of actions)
  // has no depth, and its lanes are all margin.
  private reach(P: Projection): number | undefined {
    const d = this.opts.draw, full = (d?.reach ?? ((d?.lanes ?? 'none') !== 'none' ? 'full' : 'tip')) === 'full';
    if (!full) return undefined;
    const depth = this.sc.depth;
    if (P.bend >= STRIP || !(P.depthScale > 0)) return depth;
    const o = this.opts.orientation ?? 'down', far = margins(o, true, d?.fit, this.labelReach(), d?.axis !== false)[({ down: 'bottom', up: 'top', right: 'right', left: 'left' } as const)[o]];
    return P.warpV.unmap(P.warpV.map(depth) + Math.max(0, far - 3) / P.depthScale);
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
    const view = this;
    listen({
      canvas: cv,
      get options() {
        return view.opts as CladoscopeOptions<never>;
      },
      move: (d) => this.move(d),
      fitFocus: () => this.fitFocus(),
      fitAll: () => this.fitAll(),
      panBy: (dx, dy) => this.panBy(dx, dy),
      zoomBy: (f, at) => this.zoomBy(f, at),
      pointerAt: (x, y) => {
        if (!this.pointer) this.cut.hold(true);
        this.pointer = [x, y];
        if (this.followsPointer()) this.retargetLens(false);
        this.pointed();
      },
      dragging: () => {
        this.setHover(-1);
        this.setGhost(-1);
      },
      pointerLeft: () => {
        this.setHover(-1);
        this.setGhost(-1);
        this.pointer = null;
        if (this.followsPointer()) this.retargetLens(true);
        // A cap lowered as the pointer leaves (a pop-out closing) counts in this refit, not another.
        this.maxHeight = this.heightCap();
        this.cut.hold(false);
        // Only a new room refits: the pointer going elsewhere (another screen) changes nothing here.
        if (this.opts.interest?.fit && this.fitRoom() !== this.cut.room) this.refit();
        this.sizeBox(true);
      },
      clicked: (x, y) => this.clickAt(x, y),
      picks: (x, y) => !!this.hitAt(x, y),
      slotPixels: () => {
        const P = projectionFor(this.shown(), this.currentShape(), this.anchor()), f = this.nav.focus;
        return f < 0 ? this.slotPx : P.slotPixelsWarped(P.warpV.map(this.nav.focusDistance)) * P.warpU.slope(this.x[f] ?? 0);
      },
      onFocus: (x, y) => this.onFocusRing(x, y),
      focusDrag: (x, y) => this.dragFocus(x, y),
      focusDragEnd: (at) => this.endFocusDrag(at),
      engaged: () => this.emit('engage', {}),
      onTitle: (x, y) => this.onTitle(x, y),
      titlePressed: () => this.titlePressed(),
      titleWheel: (delta) => this.listeners.titlewheel.size > 0 && (this.emit('titlewheel', { delta }), true),
    }, signal);
    // Follow the page between light and dark, unless the scheme is fixed.
    if (typeof matchMedia === 'function') {
      matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => (this.opts.scheme ?? 'auto') === 'auto' && this.refreshTheme(), { signal });
    }
  }

  private titlePressed(): void {
    this.emit('titlepress', { atRoot: this.folded_ !== false || this.nav.focus === this.simplified_.root });
  }

  private onTitle(x: number, y: number): boolean {
    // Folded, the view is only its title's row.
    if (this.folded_ === true) return true;
    const ctx = this.labelContext();
    return onTitle(ctx, labelLayout(ctx), this.titleBox, x, y);
  }

  private clickAt(x: number, y: number): void {
    const hit = this.hitAt(x, y);
    if (!hit) return;
    if (this.opts.activate && this.zeroLength(hit.node)) this.activated(this.nav.focusOn(hit.node) || this.nav.focus === hit.node);
    else {
      this.focusOn(hit.node, { at: hit.at });
      if (this.nav.focus === hit.node && this.arrives(hit.node)) this.runNode(hit.node);
    }
  }

  // Whether a canvas point is on the focus ring (or the band's width of it, where the band is drawn).
  private onFocusRing(x: number, y: number): boolean {
    const f = this.nav.focus;
    if (this.folded_ !== false || f < 0 || f >= this.x.length) return false;
    const [px, py] = projectionFor(this.shown(), this.currentShape(), this.anchor()).point(this.x[f]!, this.nav.focusDistance);
    return Math.hypot(x - px, y - py) <= Math.max(FOCUS_GRAB_PX, this.spineGap() / 2 + 8);
  }

  // Dragging the focus: along the spine it moves there; onto another thread the ghost shows where a
  // release would go, and the focus waits where the drag began. The camera holds still meanwhile.
  private dragFocus(x: number, y: number): void {
    const n = this.nav;
    this.dragFrom ??= { focus: n.focus, at: n.focusDistance };
    const hit = this.hitAt(x, y);
    this.setHover(hit?.node ?? -1, hit?.at ?? 0);
    if (!hit) return this.setGhost(-1, true);
    if (n.run >= 0 && this.ordering_.contains(hit.node, n.run)) {
      this.setGhost(-1, true);
      this.focusOn(hit.node, { at: hit.at });
      return;
    }
    if (n.focus !== this.dragFrom.focus || n.focusDistance !== this.dragFrom.at) this.focusOn(this.dragFrom.focus, { at: this.dragFrom.at });
    this.setGhost(hit.node, true);
  }

  // A release commits the drag as a click there; a cancel puts the focus back where it began.
  private endFocusDrag(at: [number, number] | null): void {
    const from = this.dragFrom;
    this.dragFrom = null;
    if (at && this.hitAt(at[0], at[1])) this.clickAt(at[0], at[1]);
    else {
      this.setGhost(-1);
      if (from) this.focusOn(from.focus, { at: from.at });
    }
    if (!this.atFit || this.opts.follow === 'fit') this.follow();
  }

  // Hover, and the ghost, for what is under the pointer now.
  private pointed(): void {
    if (!this.pointer) return;
    if (this.onTitle(this.pointer[0], this.pointer[1])) {
      this.setHover(-1);
      this.setGhost(-1);
      this.canvas.style.cursor = 'pointer';
      return;
    }
    const hit = this.hitAt(this.pointer[0], this.pointer[1]);
    this.setHover(hit?.node ?? -1, hit?.at ?? 0);
    // The ghost lasts only while the pointer is on what it shows, and waits for moves to land.
    this.setGhost(hit && performance.now() >= this.busyUntil ? hit.node : -1);
  }

  // A transition other than the ghost's own is under way: no ghost until it lands.
  private busy(span = this.duration): void {
    if (span > 0) this.busyUntil = Math.max(this.busyUntil, performance.now() + span);
  }

  // Lay out the tree for the spine a click on `node` would make (-1 for none); the camera stays put.
  // A drag of the focus shows the ghost whether or not `ghost` is on (`force`).
  private setGhost(node: number, force = false): void {
    if (node < 0 && this.ghostEnd < 0) return;
    if (!force && this.dragFrom) return;
    let end = node >= 0 ? this.nav.runFor(node) : -1;
    // Only the active element shows the future.
    if ((!force && (this.opts.ghost !== true || !this.active_)) || end === this.nav.run) end = node = -1;
    if (end === this.ghostEnd && node === this.ghostAt) return;
    this.ghostEnd = end;
    this.ghostAt = node;
    this.relayout(true);
  }

  private hitAt(x: number, y: number) {
    if (!this.tree_.size || this.folded_ === true) return null;
    // A label is its node's target, over whatever is under it, at the pointer's depth along its
    // branch; but a line under the label, within a few pixels, is the line's, with its depth (an
    // action's label aside: a zero-length leaf has no line of its own beside its fork's).
    const s = this.simplified_, P = projectionFor(this.shown(), this.currentShape(), this.anchor());
    const labelled = labelAt(this.labelBoxes, x, y);
    if (labelled >= 0 && labelled < this.tree_.size && s.navigable(labelled)) {
      const line = hitTest(s, this.x, P, x, y, LINE_HIT_PX), ep = s.effParent[labelled]!;
      if (line && !(line.node === ep && this.zeroLength(labelled))) return line;
      const hi = s.y[labelled]!, lo = ep >= 0 ? s.y[ep]! : hi;
      return { node: labelled, at: Math.min(hi, Math.max(lo, P.invert(x, y)[1])) };
    }
    if (beforeFirstFork(this.labelContext(), !!this.opts.nearest, x, y)) return { node: this.simplified_.root, at: this.simplified_.y[this.simplified_.root]! };
    // With lanes drawn, the whole lane is the target; picking the nearest, anywhere is.
    const nearest = this.opts.nearest === true;
    if (nearest || (this.opts.draw?.lanes ?? 'none') !== 'none') {
      const hit = laneAt(s, this.layout_.slotStart, this.sc.width, P, x, y, this.reach(P), nearest);
      // A fork's ring is the fork's, though its children's lanes start under it: else a click on a
      // fork whose children are actions (zero-length, their lanes starting at its depth) runs one.
      const fork = hit ? s.effParent[hit.node]! : -1;
      if (fork >= 0) {
        const [fx, fy] = P.point(this.x[fork]!, s.y[fork]!);
        if (Math.hypot(x - fx, y - fy) <= 9) return { node: fork, at: s.y[fork]! };
      }
      return hit;
    }
    return hitTest(s, this.x, P, x, y, 7);
  }

  private setHover(node: number, at = 0): void {
    const was = this.hoverAt;
    this.hoverAt = node >= 0 ? this.landing(node, at) : 0;
    if (node === this.hover) {
      if (this.hoverAt !== was) this.kick();
      return;
    }
    if (this.opts.trails) {
      const now = performance.now(), was = this.trail.find((e) => e.node === this.hover);
      if (was) was.left = now;
      if (node >= 0) {
        this.trail = this.trail.filter((e) => e.node !== node);
        this.trail.push({ node, left: -1 });
      }
    }
    this.hover = node;
    this.canvas.style.cursor = node >= 0 ? 'pointer' : '';
    this.kick();
    this.emit('hover', { node, at });
  }

  // Where on a node a click at depth `at` puts the focus, as the navigator places it: partway up its
  // branch with `midBranch`, else at the node.
  private landing(node: number, at: number): number {
    const s = this.simplified_, y = s.y[node]!, p = s.effParent[node]!;
    return this.opts.midBranch && at > (p >= 0 ? s.y[p]! : -Infinity) && at <= y ? at : y;
  }

  // Run order, simplify and navigation, then lay out.
  private rebuild(animate: boolean): void {
    const tree = this.tree_;
    this.ghostEnd = this.fadeSpine = -1;
    this.ordering_ = orderTree(tree, this.opts.order ?? 'deepest-first', this.ordering_?.tree === tree ? this.ordering_ : undefined);
    const same = this.nav && this.nav.simplified.tree === tree;
    this.cut.aim(same ? this.nav.focus : -1, same ? this.memoryEnd(this.nav.run) : -1, same ? this.focusDepth(this.nav.focus) : undefined);
    this.simplified_ = simplify(this.ordering_, this.simplifyOptions());
    this.uncut = this.interested() ? simplify(this.ordering_, this.simplifyOptions(false)) : null;
    this.clades = this.cladesFor();
    if (!this.nav)
      this.nav = new Navigator(this.simplified_, {
        ...(this.opts.sideways ? { sideways: this.opts.sideways } : {}),
        memory: this.memoryFor(),
        midBranch: !!this.opts.midBranch,
        wrap: !!this.opts.wrap,
      });
    else this.nav.update(this.simplified_, this.nextMemory ? { memory: this.memoryFor() } : {});
    this.nextMemory = undefined;
    // The first cut is made before there is a focus; make it again around the focus.
    if (this.interested()) this.recut();
    else this.cut.measure(this.tree_, this.simplified_.hidden);
    if (this.nav.memory !== this.watched) {
      this.unwatch();
      this.watched = this.nav.memory;
      const offChange = this.watched.on('change', (e) => {
        this.memoryVersion++;
        this.memoryChanged(e);
      });
      const mem = this.watched;
      this.unwatch = () => offChange();
      void mem;
    }
    this.relayout(animate);
  }

  private relayout(animate: boolean): void {
    const s = this.simplified_, n = this.tree_.size, nav = this.nav;
    this.laidOut = s;
    if (this.ghostEnd >= 0 && !(this.ghostEnd < n && s.navigable(this.ghostEnd))) this.ghostEnd = -1;
    // Under a ghost, the live spine holds its own thread straight from where the two part, so they
    // fork in one place only, whatever the memory or `trace`.
    const trace = this.opts.trace !== false, live = nav.run, ord = this.ordering_, straight = this.opts.straight !== false;
    const remembered = this.ghostEnd >= 0 && live >= 0 ? (i: number) => (ord.contains(i, live) ? live : trace ? nav.remembered(i) : -1) : trace ? (i: number) => nav.remembered(i) : null;
    const place = this.opts.draw?.lines === 'gutter' ? { place: 'edge' as const } : {};
    // Not straightened, the tree holds still in its plain layout whatever the spine, which is drawn
    // along its own crooked path.
    this.layout_ = !straight
      ? layoutSpine(s, place)
      : layoutSpine(s, {
          ...(this.ghostEnd >= 0 ? { spine: this.ghostAt >= 0 && s.navigable(this.ghostAt) ? this.ghostAt : this.ghostEnd } : this.nav.run >= 0 ? { spine: this.nav.run, proposed: this.nav.proposal } : {}),
          ...(remembered ? { remembered } : {}),
          ...place,
        });
    // What the camera lines up: the straight spine, or not straightened, the focus's own branch.
    const lined = straight ? this.nav.run : this.nav.focus;
    const to: Scalars = {
      // A ghost leaves the straight column where the live spine put it, so nothing under the pointer moves.
      centre: this.ghostEnd >= 0 ? this.scTo.centre : lined >= 0 && this.anchor() !== 'still' ? this.layout_.x[lined]! : this.layout_.width / 2,
      width: Math.max(this.layout_.width, 1e-9),
      depth: n && s.visDeepest[s.root]! > 0 ? s.visDeepest[s.root]! : 1,
      bend: this.opts.bend ?? 0,
    };
    // Nodes added since the last layout start where their parent is now.
    if (this.x.length !== n) {
      const grown = new Float64Array(n);
      grown.set(this.x.subarray(0, Math.min(this.x.length, n)));
      for (let i = this.x.length; i < n; i++) grown[i] = i === this.tree_.root ? this.layout_.x[i]! : grown[this.tree_.parent(i)]!;
      this.layoutTween.value = { x: grown, sc: this.sc };
    }
    this.layoutTween.to({ x: this.layout_.x, sc: to }, performance.now(), this.spanFor(animate));
    // The lens stays out of the ghost.
    if (this.ghostEnd < 0) this.retargetLens(animate);
    if (this.atFit) this.animateCamera(this.fitAllCamera(), animate);
    // A filling spine moves with the layout.
    else if (this.opts.anchor === 'fill') this.animateCamera(this.camTo, animate);
    this.sizeBox(animate);
    this.kick();
  }

  // How long a transition takes: a move's span, or the usual duration; 0 for none.
  private spanFor(animate: boolean): number {
    return animate && this.duration > 0 ? this.span || this.duration : 0;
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
    if (to === NO_LENS && this.lensTween.target === NO_LENS && this.lens === NO_LENS) return;
    this.lensTween.to(to, performance.now(), this.spanFor(animate));
    this.kick();
  }

  private targetShape(): Shape {
    const o = this.opts.orientation ?? 'down';
    const u = this.lensTween.target.u, centre = this.anchor() === 'still' ? u.unmap(this.scTo.centre) : this.scTo.centre;
    return { orientation: o, bend: clamp01(this.scTo.bend), width: this.scTo.width, depth: this.scTo.depth, centre, warpU: u, warpV: this.depthWarp(this.scTo.depth, this.lensTween.target.v), spineGap: this.spineGap(), stem: this.stemLength() };
  }

  private currentShape(): Shape {
    const o = this.opts.orientation ?? 'down';
    // A still picture keeps its straight column in the middle of the stretched axis, wherever the lens is.
    const u = this.lens.u, centre = this.anchor() === 'still' ? u.unmap(this.sc.centre) : this.sc.centre;
    return { orientation: o, bend: clamp01(this.sc.bend), width: this.sc.width, depth: this.sc.depth, centre, warpU: u, warpV: this.depthWarp(this.sc.depth, this.lens.v), spineGap: this.spineGap(), stem: this.stemLength() };
  }

  // The root's stem, drawn before it where the spine runs across (see `label.ts`).
  private stemLength(): number {
    return stemLength(this.tree_, this.simplified_, this.opts.orientation ?? 'down', this.opts.stemScale ?? 1);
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
  private simplifyOptions(cut = true): SimplifyOptions {
    const snap = this.snapSpacing(this.opts), key = this.opts.root, base = this.opts.simplify ?? {};
    const root = key === undefined ? undefined : this.tree_.indexOf(key);
    if (root === -1) throw new Error(`root: no node with key ${String(key)}`);
    const out: SimplifyOptions = { ...base, ...(snap ? { snap } : {}), ...(root !== undefined ? { root } : {}) };
    const prune = cut && this.cut.prune(this.ordering_, this.opts.interest, this.opts.lens, root, base.prune, this.opts.interest?.fit ? this.fitRoom() : Infinity);
    if (prune) out.prune = prune;
    return out;
  }

  private interested(): boolean {
    return cutting(this.opts.interest);
  }

  // Cut again around the focus and the spine's remembered end (or `at`), keeping where the next
  // steps go, if any of them has moved since the last cut.
  private recut(at = this.nav.focus, spine = this.memoryEnd(this.nav.run >= 0 ? this.nav.run : at)): void {
    const depth = this.focusDepth(at), steps = this.uncut && at === this.nav.focus ? this.nav.stepsIn(this.uncut) : [];
    if (!this.interested() || !this.cut.aim(at, spine, depth, steps)) return;
    this.simplified_ = simplify(this.ordering_, this.simplifyOptions());
    this.nav.recut(this.simplified_);
    this.cut.measure(this.tree_, this.simplified_.hidden);
  }

  // Distance from the root the depth lens centres on, where the focus sits partway up node `at`'s branch.
  private focusDepth(at: number): number | undefined {
    const n = this.nav;
    return n && at === n.focus && n.midBranch ? this.tree_.distance(at) - (this.simplified_.y[at]! - n.focusDistance) : undefined;
  }

  private memoryEnd(n: number): number {
    return memoryEnd(this.ordering_, this.nav?.memory, n);
  }

  // The band only opens along the spine: with a still picture the straight column isn't the spine.
  private spineGap(): number {
    return this.anchor() === 'still' || this.nav?.run < 0 ? 0 : Math.max(0, this.opts.spineWidth ?? 0);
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
    const m = this.margins(bend);
    // A natural size fits the plot's natural height, however tall the box is while it eases.
    const height = this.natural(bend) ? Math.min(this.naturalPlot(), this.maxHeight - m.top - m.bottom) : this.height - m.top - m.bottom;
    return { left: m.left, top: m.top, width: Math.max(1, this.width - m.left - m.right), height: Math.max(1, height) };
  }

  private margins(bend = this.scTo.bend) {
    const strip = bend < STRIP;
    const m = margins(this.opts.orientation ?? 'down', strip, this.opts.draw?.fit, strip ? this.labelReach() : 0, this.opts.draw?.axis !== false);
    // A title gets a row of its own above the plot.
    if (this.opts.title) m.top += (this.opts.titleSize ?? TITLE_PX) + TITLE_ROOM - TITLE_PX;
    // A stem across starts on the page's gutter, where a title at the top-left does: the root's
    // ring needs no room at the edge.
    if (strip && this.opts.draw?.fit !== 'compact') {
      const o = this.opts.orientation ?? 'down';
      if (this.stemLength() > 0) m[o === 'right' ? 'left' : 'right'] = TITLE_INSET;
    }
    return m;
  }

  // Each node's clade for colouring, or -1 throughout with `colourClades` off.
  private cladesFor(): Int16Array {
    return this.opts.colourClades === false ? new Int16Array(this.tree_.size).fill(-1) : topClades(this.ordering_);
  }

  private natural(bend = this.scTo.bend): boolean {
    return this.opts.size === 'natural' && bend < STRIP;
  }

  // The plot's height at the natural scale: the slots stacked, or the depth, whichever runs down.
  private naturalPlot(): number {
    const o = this.opts.orientation ?? 'down';
    if (o === 'right' || o === 'left') return this.scTo.width * this.slotPx + this.spineGap();
    // A tree of zero-length branches has no depth to give room to: a row of buttons is all labels.
    const s = this.simplified_;
    if (!s || !(s.visDeepest[s.root]! > 0)) return 0;
    return (this.scTo.depth / this.longestBranch()) * DEPTH_PX;
  }

  // The longest branch below the root, the unit of the natural scale (1 if there's none).
  private longestBranch(): number {
    const t = this.tree_;
    if (this.longest.of !== t || this.longest.size !== t.size) {
      let m = 0;
      for (let i = 0; i < t.size; i++) if (i !== t.root) m = Math.max(m, t.length(i));
      this.longest = { of: t, size: t.size, length: m > 0 ? m : 1 };
    }
    return this.longest.length;
  }

  // Ease the container to the natural height; while the pointer is over the view, only grow.
  private sizeBox(animate: boolean): void {
    if (!this.natural()) {
      if (this.sized) this.container.style.height = '';
      this.sized = false;
      this.reportedNatural = -1;
      return;
    }
    const m = this.margins(), want = Math.ceil(this.naturalPlot() + m.top + m.bottom);
    const to = this.pointer && this.sized ? Math.max(want, this.heightTween.target) : want;
    this.reportNatural();
    if (this.sized && to === this.heightTween.target) return;
    this.heightTween.to(to, performance.now(), this.sized ? this.spanFor(animate) : 0);
    this.sized = true;
    this.applyHeight();
    this.kick();
  }

  // Every change to the natural height passes through sizeBox, so it reports from there; the
  // height reported is the page's (a fitted cut's at its floor), not the box's.
  private reportNatural(): void {
    const height = this.naturalHeight;
    if (height === this.reportedNatural) return;
    this.reportedNatural = height;
    this.emit('naturalheight', { height });
  }

  private applyHeight(): void {
    const h = `${Math.round(this.heightTween.value)}px`;
    if (this.sized && this.container.style.height !== h) this.container.style.height = h;
  }

  // How far tip labels reach past their tips: the widest shown, measured in the spine's bold
  // font along the outward direction (a label's lines broken at newlines; turned across, or level
  // on a vertical depth axis, its height), capped at half the view along the depth axis.
  private labelReach(): number {
    if (!tipLabels(this.opts.draw)) return 0;
    const s = this.laidOut ?? this.simplified_;
    // Nothing to measure until the first cut is made.
    if (!s) return 0;
    const o = this.opts.orientation ?? 'down', vertical = o === 'down' || o === 'up', turn = this.opts.draw?.turn?.tips ?? 'along';
    const tall = turn === 'across' || (turn === 'level' && vertical);
    if (this.widest.of !== s || this.widest.memory !== this.memoryVersion || this.widest.tall !== tall || this.widest.sized !== this.sizes()) {
      const c = this.ctx, tree = this.tree_, label = this.opts.label, seen = this.textWidths;
      // Text measured once is kept; a growing tree's labels shouldn't grow the cache without end.
      if (seen.size > 50_000) seen.clear();
      c.save();
      c.font = `600 11px ${this.theme.monoFont}`;
      const measure = (line: string) => {
        let w = seen.get(line);
        if (w === undefined) seen.set(line, (w = c.measureText(line).width));
        return w;
      };
      // Each label at its own size, its gap past the tip in em with it.
      let px = 0;
      const tipGap = TIP.gap * 11;
      for (const i of s.terminals) {
        // A label placed back along its branch has no gap past the tip (its extent counted all the same).
        const st = this.styleOf(i), k = st?.size ?? 1, pl = st?.placement, gap = pl ? (pl.along >= 1 ? pl.gap * 11 : 0) : tipGap, path = this.rollUpPath(s, i);
        if (path?.length) {
          px = Math.max(px, k * (gap + rollUpParts(c, (n) => (label ? label(n, tree) : String(tree.key(n))), (n) => tree.isLeaf(n), i, path).width));
          continue;
        }
        px = Math.max(px, k * (gap + labelExtent(label ? label(i, tree) : String(tree.key(i)), measure, tall)));
      }
      c.restore();
      this.widest = { of: s, memory: this.memoryVersion, tall, px, sized: this.sizes() };
    }
    // A natural height grows to fit the labels below, up to its cap.
    const across = vertical ? (this.natural() ? this.maxHeight : this.height) : this.width;
    // Measured in the bold 11 px, its gap included.
    return Math.min(this.widest.px + 6, across / 2);
  }

  // Whether any label is styled: by the callback, or sized by a level.
  private styled(): boolean {
    return !!this.opts.labelStyle || (this.opts.draw?.labelSize ?? 'off') !== 'off';
  }

  // Node i's label style: the callback's, over the size from its level.
  private styleOf(i: number): LabelStyle | null {
    const st = this.opts.labelStyle?.(i, this.tree_), k = this.sizes()?.[i];
    if (k === undefined || k === 1 || st?.size !== undefined) return st ?? null;
    return { ...st, size: k };
  }

  // Each node's label size from `draw.labelSize`, read against the median of the whole tree's
  // (the root, the title, aside); null where off.
  private sizes(): Float64Array | null {
    const source = this.opts.draw?.labelSize ?? 'off', s = this.simplified_;
    if (source === 'off' || !s) return null;
    const key = source === 'level' ? this.opts.labelLevel : source;
    if (this.levelSizes.of === this.tree_ && this.levelSizes.version === this.tree_.version && this.levelSizes.source === key) return this.levelSizes.sizes;
    const tree = this.tree_, level = this.opts.labelLevel, values = new Float64Array(tree.size);
    for (let i = 0; i < tree.size; i++)
      values[i] = source === 'length' ? tree.length(i) : source === 'tips' ? tree.leafCount(i) : level ? level(i, tree) : 0;
    // Against the whole tree, the data, not what the cut shows: a label keeps its size as the cut moves.
    const sizes = labelSizes(values, (i) => i !== tree.root);
    this.levelSizes = { of: tree, version: tree.version, source: key, sizes };
    return sizes;
  }

  private forgetLabels(): void {
    this.textWidths.clear();
    this.levelSizes = { of: null, version: -1, source: null, sizes: null };
    this.widest = { of: null, memory: 0, tall: false, px: 0 };
  }

  // The path a folded fork's label runs on along (see `draw.rollUp`), or null.
  private rollUpPath(s: Simplified<T>, i: number): number[] | null {
    if (this.opts.draw?.rollUp === false || !s.terminal[i] || this.tree_.isLeaf(i)) return null;
    return this.nav.memoryPath(i);
  }

  private animateCamera(to: Camera, animate = true): void {
    if (this.opts.anchor === 'fill') to = fillSpine(to, this.frame(), this.targetShape());
    this.camTween.to(to, performance.now(), this.spanFor(animate));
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
      // Active or idle, a change that breaks the spine moves the focus up above the break.
      this.nav.sync();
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
    if (this.laidOut !== this.simplified_ || ghosted || this.nav.run !== this.layout_.spine || this.nav.proposal !== this.layout_.proposed || this.opts.straight === false) this.relayout(true);
    else this.retargetLens(true);
    // The camera holds still under a dragged focus, so the pointer stays where it points.
    if ((!this.atFit || this.opts.follow === 'fit') && !this.dragFrom) this.follow();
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

  // Pan so the focus is on screen, if it would leave it, or fit it. A fixed spine only pans along the depth axis.
  private follow(): void {
    if (this.opts.follow === false) return;
    if (this.opts.follow === 'fit') return this.fitFocus();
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
    const { focus, run, proposal, focusDistance: at } = this.nav;
    const focused = focus !== this.lastFocus || at !== this.lastFocusAt, ran = run !== this.lastRun, proposed = proposal !== this.lastProposal;
    if (!focused && !ran && !proposed) return;
    const previousFocus = this.lastFocus, previousRun = this.lastRun, previousProposal = this.lastProposal;
    this.lastFocus = focus;
    this.lastFocusAt = at;
    this.lastRun = run;
    this.lastProposal = proposal;
    if (focused) this.emit('focuschange', { focus, at, previous: previousFocus });
    if (ran && previousRun >= 0 && this.duration > 0) {
      this.fadeSpine = previousRun;
      this.fadeStart = performance.now();
    }
    if (proposed) this.emit('proposalchange', { proposal, previous: previousProposal });
    if (focused || ran) this.emit('change', { focus, run });
  }

  /**
   * Measure the container again: its size, and its `max-height` as a natural height's cap. The
   * view follows its container's size by itself; call this after changing the cap when the box
   * may not resize (a box below the old cap doesn't), as a pop-out does.
   */
  resize(): void {
    const r = this.container.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    const before = this.frame();
    this.maxHeight = this.heightCap();
    this.width = Math.max(1, r.width);
    this.height = Math.max(1, r.height);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.setGhost(-1);
    // A frame that hasn't changed keeps the camera's transition running.
    const after = this.frame();
    if (this.atFit && (['left', 'top', 'width', 'height'] as const).some((k) => before[k] !== after[k])) this.animateCamera(this.fitAllCamera(), false);
    this.sizeBox(false);
    // A fitted volume follows the room.
    if (this.opts.interest?.fit && this.fitRoom() !== this.cut.room) this.refit();
    // Resizing the canvas clears it; draw now, so no blank frame shows.
    this.draw();
    this.kick();
  }

  // The container's max-height in pixels (a percentage of its parent's height), else Infinity.
  private heightCap(): number {
    const v = getComputedStyle(this.container).getPropertyValue('max-height').trim(), n = parseFloat(v);
    if (v.endsWith('px')) return n;
    if (v.endsWith('%')) return ((this.container.parentElement?.clientHeight ?? Infinity) * n) / 100;
    return Infinity;
  }

  private get slotPx(): number {
    return this.opts.slot ?? SLOT_PX;
  }

  // The slots a fitted volume has room for: the view's extent along the leaf axis at `slot` px,
  // a natural height's cap rather than its box.
  private fitRoom(): number {
    if (this.scTo.bend >= STRIP) return Infinity;
    const o = this.opts.orientation ?? 'down', m = this.margins();
    const px = o === 'right' || o === 'left' ? (this.natural() ? this.maxHeight : this.height) - m.top - m.bottom : this.width - m.left - m.right;
    return Math.max(1, Math.floor((px - this.spineGap()) / this.slotPx));
  }

  // Cut again for the room there is now.
  private refit(): void {
    this.cut.invalidate();
    const was = this.simplified_;
    this.recut();
    if (this.simplified_ !== was) {
      this.relayout(true);
      this.afterChange();
    }
  }

  private kick(): void {
    if (!this.raf) this.raf = requestAnimationFrame((now) => this.frameTick(now));
  }

  private frameTick(now: number): void {
    this.raf = 0;
    let more = false;
    for (const tween of [this.layoutTween, this.lensTween, this.camTween]) if (tween.tick(now)) more = true;
    if (this.heightTween.tick(now)) more = true;
    if (this.presence.tick(now)) more = true;
    if (this.slide.tick(now)) more = true;
    this.applyHeight();
    if (this.dipStart >= 0) {
      if (now - this.dipStart < this.dipSpan) more = true;
      else this.dipStart = -1;
    }
    if (this.fadeSpine >= 0) {
      if (now - this.fadeStart < this.duration) more = true;
      else this.fadeSpine = -1;
    }
    if (this.pulse) {
      if (now - this.pulse.start < this.duration) more = true;
      else this.pulse = null;
    }
    if (this.trail.length) {
      const span = this.opts.trails ?? 0;
      this.trail = this.trail.filter((e) => e.left < 0 || now - e.left < span);
      if (this.trail.some((e) => e.left >= 0)) more = true;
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
    const label = this.opts.label, branchLabel = this.opts.branchLabel, placed = this.label(), projection = projectionFor(this.shown(), this.currentShape(), this.anchor());
    const scene: Scene<T> = {
      simplified: this.simplified_,
      nav: this.nav,
      x: this.x,
      projection,
      width: this.sc.width,
      depth: this.sc.depth,
      theme: this.theme,
      clades: this.clades,
      hued: this.opts.colourClades !== false,
      grid: this.opts.grid ?? 0,
      draw: this.opts.draw ?? {},
      reach: this.reach(projection),
      hover: this.hover >= 0 && this.hover < tree.size && this.simplified_.navigable(this.hover) ? this.hover : -1,
      hoverAt: this.hoverAt,
      ghost: this.ghostEnd,
      haze: this.cut.haze,
      ...(this.interested() ? { volume: this.cut.volume } : {}),
      fading: this.fadeSpine >= 0 && this.fadeSpine < tree.size ? { spine: this.fadeSpine, alpha: 1 - Math.min(1, (performance.now() - this.fadeStart) / this.duration) } : null,
      runs: this.opts.activate ? (i) => this.zeroLength(i) : null,
      labelBoxes: (this.labelBoxes = []),
      pulse: this.pulse && this.pulse.node < tree.size ? { node: this.pulse.node, t: Math.min(1, (performance.now() - this.pulse.start) / this.duration) } : null,
      label: label ? (i) => label(i, tree) : (i) => String(tree.key(i)),
      labelStyle: this.styled() ? (i: number) => this.styleOf(i) : null,
      rollUp: this.opts.draw?.rollUp === false ? null : (i) => this.rollUpPath(this.simplified_, i),
      labelRoom: this.labelReach() - 13,
      // With the ghost, the label pointed at follows the pointer along its branch.
      // At the pointer's own depth, not where a click would land (the node, without midBranch).
      pointed: this.opts.ghost === true && this.active_ && !this.folded_ && this.pointer && this.hover >= 0 && this.hover < tree.size && this.simplified_.navigable(this.hover) ? { node: this.hover, at: projection.invert(this.pointer[0], this.pointer[1])[1] } : null,
      trail: this.trail.map((e) => ({ node: e.node, alpha: e.left < 0 ? 1 : Math.max(0, 1 - (performance.now() - e.left) / (this.opts.trails || 1)) })),
      branchLabel: !branchLabels(this.opts.draw) ? null : branchLabel ? (i) => branchLabel(i, tree) : (i) => (this.simplified_.terminal[i] ? null : label ? label(i, tree) : String(tree.key(i))),
      slotStart: this.layout_.slotStart,
      canvasWidth: this.width,
      canvasHeight: this.height,
      frame: this.frame(this.sc.bend),
      backdrop: (this.backdrop ||= backdropColour(c, this.container, this.theme.background, resolveTheme(null, this.opts.scheme).background)),
      presence: this.presence.value,
      slide: this.slide.value,
      title: this.opts.title || this.foldTitle || null,
      titleTop: !!this.opts.title || this.folded_ !== false,
      titleSize: this.opts.titleSize ?? TITLE_PX,
      stem: placed.stem,
      stemLength: placed.stemLength,
      underline: placed.underline,
      folded: this.folded_,
      held: this.nav.run >= 0 && this.nav.run !== this.simplified_.root,
      foldPath: this.folded_ === true ? spinePath(tree, this.simplified_.root, this.nav.run).map((i) => oneLine(label ? label(i, tree) : String(tree.key(i)))) : [],
    };
    this.titleBox = drawScene(c, scene);
  }
}
