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
import type { InterestOptions } from '../model/interest.js';
import type { Tree } from '../model/tree.js';
import { Navigator, type FocusOptions, type SidewaysMode } from '../nav/navigator.js';
import type { Memory, MemoryChangeEvent } from '../nav/memory.js';
import type { NodeKey } from '../model/tree.js';
import { fillSpine, fitAll, fitRegion, leafDirection, lerpCamera, projectionFor, spineAnchored, zoomAbout, zoomOutFor, type Anchor, type Camera, type FitOptions, type Frame, type Shape } from './camera.js';
import { topClades } from './helpers.js';
import { cutting, InterestCut, memoryEnd } from './cut.js';
import { hitTest } from './hit.js';
import { listen } from './input.js';
import { laneAt, laneOf, type Lane } from './lane.js';
import { lensWarps, NO_LENS, type Lens, type LensWarps } from './lens.js';
import { blendWarps, composeWarps, logWarp, type Warp } from '../layout/warp.js';
import { TITLE_INSET, buttonSize, drawScene, rollUpParts, type ButtonBox, type Scene } from './render.js';
import { Tween } from './tween.js';
import { backdropColour, resolveTheme, type Scheme, type Theme } from './theme.js';

export interface CladoscopeOptions<T> {
  /** Sibling order. Defaults to `deepest-first`; growing trees usually want `insertion`. */
  order?: SiblingOrder<T>;
  /** Prune, collapse and comb settings. */
  simplify?: SimplifyOptions;
  /**
   * Fold away detail far from the focus: each node's level in dB, from its
   * branch length and how far it is from the focus's path (see
   * `interestLevels`), is cut below `volume`, again whenever the focus moves.
   * The path through the focus to the spine's end, the nearest siblings of
   * the focus and the end, and wherever the next sideways move would go
   * without the cut, always stay. A folded fork shows
   * what it hides as a haze, denser the more it hides. With `fit`, the
   * volume is raised until the shown tree fits the view at 20 px a slot
   * (see `fittedVolume`). Off when left out, or at a volume of -Infinity
   * without `fit`.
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
   * Pointer trails: every node the pointer passes shows its label, room or
   * not (a terminal's tip label, or its roll-up; a fork's branch label beside
   * its branch), held while pointed at and fading over this many
   * milliseconds after, newest on top. 0, the default, is off.
   */
  trails?: number;
  /**
   * Hover and clicks pick the nearest branch crossing the pointer's depth,
   * wherever the pointer is, rather than only what's under it: with
   * `midBranch`, a click near a branch sets the depth sideways moves step
   * at. Off by default.
   */
  nearest?: boolean;
  /**
   * A move down that can't go deeper runs the node instead, emitting
   * `activate`: from a leaf, the leaf; at a fork whose down target (or a
   * click) is a zero-length leaf, that leaf, which becomes the spine's end
   * while the focus stays at the fork. For controls, where zero-length
   * leaves are actions. Off by default.
   */
  activate?: boolean;
  /** Magnify around the focus along either axis or both, keeping the rest in view. Off by default. */
  lens?: Lens;
  /** Let the focus sit partway up a branch (see `NavigatorOptions.midBranch`). Off by default: every move lands on a node. */
  midBranch?: boolean;
  /** Let sideways moves past the edge of the tree come round from the other side (see `NavigatorOptions.wrap`). Off by default. */
  wrap?: boolean;
  /** How sideways moves pick a level, with `midBranch`. */
  sideways?: SidewaysMode;
  /**
   * What the view does while it isn't the page's active element (see `active`): `park` (the
   * default) moves the focus to the root, so the spine follows choices made elsewhere live, and
   * brings it back to the same depth along the spine when engaged again; `stay` keeps the focus
   * and holds the spine where it is whatever the memory does, glowing round its edge when the
   * memory changes under it; `lock` is `stay`, and also locks its spine's path in the memory
   * (see `Memory.lock`), so other views' choices there are refused (it glows when one is) until
   * it's engaged again. A view on its own is always active, so this only matters on a page.
   */
  idle?: 'park' | 'stay' | 'lock';
  /**
   * A title, drawn in the top-left corner: a target that engages the view without picking
   * anything in it. Left out, none.
   */
  title?: string;
  /** The title's size in CSS pixels. Defaults to 10.5; panes set it by an element's length. */
  titleSize?: number;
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
  /**
   * `container` (the default): the view fills its container, whatever its
   * size. `natural`: the view sets its container's height to what the shown
   * tree needs at a natural scale (20 px a slot along the leaf axis, 40 px
   * per longest branch along depth), leaving the width to the page; a
   * `max-height` caps it. While the pointer is over the view it only grows.
   * Strips only: a bent view fills its container.
   */
  size?: 'container' | 'natural';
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
  /** Which keys move, beside Enter and Space for down: `arrows` (the default), or `wasd`, adding W, A, S and D as the arrows. */
  keys?: 'arrows' | 'wasd';
  /** Wheel, pinch, drag, click and hover. Defaults to true. */
  pointer?: boolean;
  /**
   * What the wheel does. `scroll` (the default) pans along the depth axis,
   * or across with Shift. `navigate` moves one step per wheel tick in the
   * screen direction of the wheel: down or up, or right or left with Shift,
   * whichever move that is in this orientation. `zoom` zooms, as Ctrl+wheel
   * does in every mode.
   */
  wheel?: 'scroll' | 'navigate' | 'zoom';
  /** Text for a terminal's label. Defaults to its key. A button's label (see `activate`) breaks lines at `\n`. */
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
  /**
   * A folded fork's tip label runs on down the path to its remembered end: `Camera ∘ anchor • still`,
   * a ring before a fork, a dot before a leaf. Defaults to true.
   */
  rollUp?: boolean;
  /** Line widths for branches and the spine, as a multiple of their usual widths. Defaults to 1. */
  weight?: number;
  /**
   * Room around the plot: true for room to fit the axis and the widest tip label,
   * false for a small inset, or pixels on every side. `squash` is false, with tip labels
   * that would run off the canvas pulled back over their own branch, just far enough to fit
   * (clipped at the fork above, and dodging the focus ring): for controls whose labels are
   * short values rather than content.
   */
  margins?: boolean | number | 'squash';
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

export interface ActivateEvent {
  /** The leaf run (see `activate`). */
  node: number;
}

export interface HoverEvent {
  /** The node under the pointer, or -1 when it leaves. */
  node: number;
  /** Depth along the node's branch under the pointer (see `Simplified.y`). */
  at: number;
}

export interface ActiveChangeEvent {
  /** Whether the view is now the page's active element (see `Cladoscope.active`). */
  active: boolean;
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
  /** A move down had nowhere deeper to go, and ran a leaf (see `activate`). */
  activate: ActivateEvent;
  /** Input reached the view (the pointer arriving, a press, the wheel, a key, keyboard focus): a page makes it active. */
  engage: Record<string, never>;
  /** The view became the page's active element, or stopped being it (see `setActive`). */
  activechange: ActiveChangeEvent;
  /** A press on the title: what it does is up to the page (panes fold or unfold the view, see `panes`). */
  titlepress: TitlePressEvent;
  /** The wheel over the title: with a listener, it no longer steps or scrolls there (panes grow and shrink the view). */
  titlewheel: TitleWheelEvent;
}

export interface TitlePressEvent {
  /** Whether the focus was at the root, the title, already, or the view is folded (see `setFolded`). */
  atRoot: boolean;
}

export interface TitleWheelEvent {
  /** Wheel travel in CSS pixels, down positive. */
  delta: number;
}

type Listeners = { [K in keyof CladoscopeEvents]: Set<(e: CladoscopeEvents[K]) => void> };

// The natural scale (see `size`): pixels a slot, and per longest branch.
const SLOT_PX = 20;
/** How near the focus ring, in CSS pixels, a press starts dragging the focus. */
const FOCUS_GRAB_PX = 14;
const DEPTH_PX = 40;
/** How long the edge glow takes to fade, in milliseconds. */
const GLOW_MS = 900;
/** Room a title takes above the plot, in CSS pixels. */
const TITLE_ROOM = 16;
/** The title's default size. */
const TITLE_PX = 10.5;
/** How far either side of the stem's line a press is on it, and the room left round the root's ring. */
const STEM_REACH_PX = 10;
const STEM_RING_PX = 8;

/**
 * Margins around the plot, in CSS pixels, leaving room for the axis and, on
 * their side of a strip, for tip labels reaching `labels` past the tips,
 * unless set.
 */
function margins(o: Orientation, strip: boolean, set: boolean | number | 'squash' = true, labels = 0, axis = true) {
  if (set !== true) {
    const m = typeof set === 'number' ? Math.max(0, set) : 8;
    return { left: m, right: m, top: m, bottom: m };
  }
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
  private readonly listeners: Listeners = { change: new Set(), focuschange: new Set(), spinechange: new Set(), proposalchange: new Set(), hover: new Set(), activate: new Set(), engage: new Set(), activechange: new Set(), titlepress: new Set(), titlewheel: new Set() };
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
  // The last spine, fading after a change; and the last button run, pulsing.
  private fadeSpine = -1;
  private fadeStart = -1;
  private pulse: { node: number; start: number } | null = null;
  // The spine end the pointer proposes, or -1 (see `ghost`), and when running transitions land, until which it waits.
  private ghostEnd = -1;
  // Where the focus was when a drag of it began, while it lasts.
  private dragFrom: { focus: number; at: number } | null = null;
  private busyUntil = 0;
  private readonly cut = new InterestCut();
  // With a cut, the tree simplified without it, where navigation's next steps are found.
  private uncut: Simplified<T> | null = null;
  private shortest: { of: unknown; length: number } = { of: null, length: Infinity };
  // Measured label widths by text, and the widest tip label of a simplified tree.
  private readonly textWidths = new Map<string, number>();
  private widest: { of: unknown; memory: number; px: number; buttonW: number; buttonH: number } = { of: null, memory: 0, px: 0, buttonW: 0, buttonH: 0 };
  // Counts memory changes, since roll-ups follow the memory.
  private memoryVersion = 0;
  // The buttons the last frame drew, for hit-testing.
  private buttonBoxes: ButtonBox[] = [];
  // A natural size: the container's height, easing, whether the view has set it, and the height the page caps it at.
  private readonly heightTween = new Tween<number>(0, (a, b, e) => a + (b - a) * e);
  private sized = false;
  private maxHeight = Infinity;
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
  private lastSpine = -1;
  private lastProposal = -1;
  private readonly abort = new AbortController();
  private hover = -1;
  // Nodes the pointer has passed, oldest first, and when it left each (-1 while it's still there).
  private trail: { node: number; left: number }[] = [];
  // The page's one focus: whether this is the active element, how present it's drawn (easing
  // between 0 and 1), when the edge glow started, and the depth a parked focus left the spine at.
  private active_ = true;
  private readonly presence = new Tween<number>(1, (a, b, e) => a + (b - a) * e);
  // How far the title still has to slide between its folded and open places: 1 at the other, 0 landed.
  private readonly slide = new Tween<number>(0, (a, b, e) => a + (b - a) * e);
  private glowStart = -1;
  private parkedAt = NaN;
  // The title's box as last drawn, for hit-testing.
  private titleBox: { x0: number; y0: number; x1: number; y1: number } | null = null;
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
    this.lastSpine = this.nav.spine;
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
    if (this.opts.interest?.fit && (o === 'right' || o === 'left')) plot = Math.max(plot, this.cut.floorSlots * SLOT_PX + this.spineGap());
    return Math.ceil(plot + m.top + m.bottom);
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

  /**
   * Whether the view is the page's active element: the one last engaged, the only one drawing its
   * spine in the spine colour and showing a ghost. True until a page says otherwise (see `Page`).
   */
  get active(): boolean {
    return this.active_;
  }

  /**
   * Make the view the page's active element, or not. Going idle parks or holds the focus (see
   * `idle`); engaged again, a parked focus comes back to the depth along the spine it left.
   * Emits `activechange`.
   */
  setActive(on: boolean): void {
    if (on === this.active_) return;
    this.active_ = on;
    this.presence.to(on ? 1 : 0, performance.now(), this.duration * 0.4);
    if (!on) this.setGhost(-1);
    this.relock();
    if (this.parks()) {
      if (on) this.unpark();
      else this.park();
    }
    this.kick();
    this.emit('activechange', { active: on });
  }

  /**
   * Where the title sits, in CSS pixels from the canvas's top: the middle of the line it lies on,
   * the root's stem where the spine runs across, or the top-left corner's row. Folded, a page shows
   * this row (see `panes`).
   */
  get titleY(): number {
    return this.stem()?.y ?? TITLE_INSET + (this.opts.titleSize ?? TITLE_PX) / 2;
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

  // The first real fork on the spine, from the root down: the root's stem runs up to it.
  private firstFork(): number {
    const s = this.simplified_;
    let i = s.root;
    for (;;) {
      const kids = s.effChildren(i);
      if (kids.length !== 1) return i;
      i = kids[0]!;
    }
  }

  // Where the title can sit on the spine, when the spine runs across (see `Scene.stem`): the root's
  // stem, from its start (or the canvas's edge) to the first fork; or, with no fork between the root and the
  // spine's end and the focus at the root (parked), skewered by the line from past the root's ring,
  // rolled up into the value's label at the tip.
  private stem(): NonNullable<Scene<T>['stem']> | null {
    const s = this.simplified_, r = s.root, n = this.nav;
    if (r < 0 || r >= this.x.length) return null;
    const P = projectionFor(this.shown(), this.currentShape(), this.anchor()), u = this.x[r]!, first = s.y[this.firstFork()]!;
    const [ax, ay] = P.point(u, first), [bx, by] = P.point(u, first - 1e-3);
    if (Math.abs(by - ay) > Math.abs(bx - ax) * 1e-3 || bx === ax || ay < 0 || ay > this.height) return null;
    const clip = (x: number) => Math.max(0, Math.min(this.width, x)), gap = this.spineGap();
    // Only a spine that runs straight from the root to a value at its tip, as a setting's does: not to
    // a button at the root itself (a zero-length leaf), which leaves the title no room.
    if (n.focus === r && n.spine >= 0 && n.spine !== r && s.terminal[n.spine] && s.y[n.spine]! > s.y[r]! && !this.spinePath().some((i) => s.effChildren(i).length > 1)) {
      const x0 = clip(P.point(u, s.y[r]!)[0]), x1 = P.point(u, s.y[n.spine]!)[0], label = this.opts.label;
      const value = label ? label(n.spine, this.tree_) : String(this.tree_.key(n.spine));
      // Past the focus ring at the root, and round it wherever it's moved along the root's branch.
      const ring = n.midBranch ? { ring: P.point(u, n.focusDistance)[0] } : {};
      return { x0: x0 + Math.sign(x1 - x0) * 12, x1, y: ay, gap, skewer: true, value, ...ring };
    }
    // Only a root with a stem: an unstemmed one takes its context from its container, at the top-left.
    const stem = this.stemLength();
    return stem ? { x0: clip(P.point(u, -stem)[0]), x1: clip(ax), y: ay, gap } : null;
  }

  // A stem that doesn't run across, turned to lie under a title at the top-left, in pixels (0 for an
  // unstemmed root), or null for none: one rule whichever way the spine runs (see `Scene.underline`).
  // Only in a strip, and not where the root is at the bottom.
  private turnedStem(): number | null {
    const o = this.opts.orientation ?? 'down', title = this.opts.title || (this.folded_ !== false && this.foldTitle);
    if (!title || this.sc.bend >= STRIP || o === 'up' || this.simplified_.root < 0 || this.stem()) return null;
    return this.tree_.length(this.simplified_.root) * DEPTH_PX / this.longestBranch();
  }

  // A click on the stem, before the first fork, lands on the root: the label. With nearest-pick,
  // anywhere before the fork's depth does.
  private onStem(x: number, y: number): boolean {
    const s = this.simplified_, r = s.root;
    if (r < 0 || r >= this.x.length) return false;
    const P = projectionFor(this.shown(), this.currentShape(), this.anchor()), [, v] = P.invert(x, y);
    if (v >= s.y[this.firstFork()]!) return false;
    if (this.opts.nearest) return true;
    const [px, py] = P.point(this.x[r]!, v);
    return Math.hypot(x - px, y - py) <= Math.max(7, this.spineGap() / 2 + 4);
  }

  // The nodes from below the root down to the spine's end.
  private spinePath(): number[] {
    const root = this.simplified_.root, out: number[] = [];
    for (let i = this.nav.spine; i >= 0 && i !== root; i = this.tree_.parent(i)) out.unshift(i);
    return out;
  }

  // Hold the spine's path in the memory while idle with `lock`, and let it go otherwise.
  private relock(): void {
    const mem = this.nav.memory, t = this.tree_, sp = this.nav.spine;
    if (this.active_ || this.opts.idle !== 'lock' || sp < 0) return mem.unlock(this.nav);
    const keys: NodeKey[] = [];
    for (let a = t.parent(sp); a >= 0; a = t.parent(a)) keys.push(t.key(a));
    mem.lock(keys, this.nav);
  }

  private parks(): boolean {
    return (this.opts.idle ?? 'park') === 'park';
  }

  // Park the focus at the root, remembering its depth.
  private park(): void {
    const n = this.nav, root = this.simplified_.root;
    if (n.focus === root) return;
    this.parkedAt = n.focusDistance;
    this.focusOn(root);
  }

  // Bring a parked focus back to the depth it left the spine at, on the spine as it is now.
  private unpark(): void {
    const n = this.nav, s = this.simplified_, at = this.parkedAt;
    if (n.focus !== s.root || n.spine < 0 || !Number.isFinite(at)) return;
    let node = n.spine;
    while (node !== s.root && s.y[s.effParent[node]!]! >= at) node = s.effParent[node]!;
    if (node !== s.root) this.focusOn(node, { at: Math.min(at, s.y[node]!) });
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
    else if ('label' in next) this.forgetLabels();
    if (next.duration !== undefined) this.duration = next.duration;
    if ('keyboard' in next) this.canvas.tabIndex = next.keyboard === false ? -1 : 0;
    if (next.sideways && next.sideways !== prev.sideways) this.nav.setSideways(next.sideways);
    if ('idle' in next && !this.active_) {
      this.relock();
      if (this.parks()) this.park();
    }
    if ('midBranch' in next && !!next.midBranch !== !!prev.midBranch) this.nav.setMidBranch(!!next.midBranch);
    if ('wrap' in next && !!next.wrap !== !!prev.wrap) this.nav.setWrap(!!next.wrap);
    // A new orientation turns the whole picture, and a new anchor changes what the camera means,
    // so start again from fitting everything.
    const refit = (['orientation', 'depthAxis', 'anchor', 'spineAt', 'root'] as const).some((k) => k in next && next[k] !== prev[k]) || ('draw' in next && (next.draw?.margins !== prev.draw?.margins || next.draw?.tipLabels !== prev.draw?.tipLabels || next.draw?.axis !== prev.draw?.axis));
    if (refit) this.atFit = true;
    // The grid spacing only changes the drawing, unless forks snap to it.
    const resnap = this.snapSpacing(prev) !== this.snapSpacing(this.opts);
    // The cut follows the lens too.
    const recut = ('interest' in next && JSON.stringify(next.interest) !== JSON.stringify(prev.interest)) || (this.interested() && 'lens' in next && JSON.stringify(next.lens) !== JSON.stringify(prev.lens));
    if ('order' in next || 'simplify' in next || recut || ('root' in next && next.root !== prev.root) || resnap) this.rebuild(true);
    else if (next.bend !== undefined || refit || ('trace' in next && next.trace !== prev.trace) || ('spineWidth' in next && next.spineWidth !== prev.spineWidth) || ('draw' in next && (next.draw?.lines === 'gutter') !== (prev.draw?.lines === 'gutter'))) this.relayout(true);
    else if ('lens' in next || 'midBranch' in next) this.retargetLens(true);
    // Labels set the margin they reach into.
    if (('label' in next || 'activate' in next || ('title' in next && !!next.title !== !!prev.title)) && this.atFit) this.animateCamera(this.fitAllCamera());
    if (!this.atFit && pinned && next.bend !== undefined && next.bend !== prev.bend) {
      const now = this.focusScreen()!;
      this.animateCamera({ ...this.camTo, x: this.camTo.x + pinned[0] - now[0], y: this.camTo.y + pinned[1] - now[1] });
    }
    if ('size' in next || 'label' in next || 'draw' in next || 'title' in next || 'titleSize' in next) this.sizeBox(true);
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
  private activated(moved: boolean): boolean {
    const n = this.nav, s = this.simplified_, f = n.focus;
    let node = -1;
    if (moved && this.zeroLength(f)) {
      node = f;
      n.focusOn(s.effParent[f]!);
    } else if (!moved && f >= 0 && this.tree_.isLeaf(f) && n.focusDistance >= s.y[f]!) node = f;
    if (moved) this.navigated();
    if (node >= 0) {
      if (this.duration > 0) this.pulse = { node, start: performance.now() };
      this.kick();
      this.emit('activate', { node });
    }
    return moved || node >= 0;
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
        if (this.opts.interest?.fit) this.refit();
        this.sizeBox(true);
      },
      clicked: (x, y) => this.clickAt(x, y),
      picks: (x, y) => !!this.hitAt(x, y),
      slotPixels: () => {
        const P = projectionFor(this.shown(), this.currentShape(), this.anchor()), f = this.nav.focus;
        return f < 0 ? SLOT_PX : P.slotPixelsWarped(P.warpV.map(this.nav.focusDistance)) * P.warpU.slope(this.x[f] ?? 0);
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
    const b = this.titleBox;
    return (!!b && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) || this.onTitleStem(x, y);
  }

  // Whether a canvas point is on the root's own stem, short of the root's ring: the stem is the title's,
  // wherever the label is drawn, so a second press lands where the first did.
  private onTitleStem(x: number, y: number): boolean {
    const stem = this.stemLength(), r = this.simplified_.root;
    if (!stem || r < 0 || r >= this.x.length) return false;
    const P = projectionFor(this.shown(), this.currentShape(), this.anchor()), u = this.x[r]!;
    const [x0, y0] = P.point(u, -stem), [x1, y1] = P.point(u, 0), len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1) return false;
    // Along the stem from its start, and across it.
    const along = ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / len, across = Math.abs((x - x0) * (y1 - y0) - (y - y0) * (x1 - x0)) / len;
    return along >= 0 && along <= len - STEM_RING_PX && across <= this.spineGap() / 2 + STEM_REACH_PX;
  }

  private clickAt(x: number, y: number): void {
    const hit = this.hitAt(x, y);
    if (!hit) return;
    if (this.opts.activate && this.zeroLength(hit.node)) this.activated(this.nav.focusOn(hit.node) || this.nav.focus === hit.node);
    else this.focusOn(hit.node, { at: hit.at });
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
    if (n.spine >= 0 && this.ordering_.contains(hit.node, n.spine)) {
      this.setGhost(-1, true);
      this.focusOn(hit.node, { at: hit.at });
      return;
    }
    if (n.focus !== this.dragFrom.focus || n.focusDistance !== this.dragFrom.at) this.focusOn(this.dragFrom.focus, { at: this.dragFrom.at });
    this.setGhost(n.spineFor(hit.node), true);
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
    if (!this.atFit) this.follow();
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
    this.setGhost(hit && performance.now() >= this.busyUntil ? this.nav.spineFor(hit.node) : -1);
  }

  // A transition other than the ghost's own is under way: no ghost until it lands.
  private busy(span = this.duration): void {
    if (span > 0) this.busyUntil = Math.max(this.busyUntil, performance.now() + span);
  }

  // Lay out the tree for the spine the pointer proposes (-1 for none); the camera stays put.
  // A drag of the focus shows the ghost whether or not `ghost` is on (`force`).
  private setGhost(end: number, force = false): void {
    if (end < 0 && this.ghostEnd < 0) return;
    if (!force && this.dragFrom) return;
    // Only the active element shows the future.
    if ((!force && (this.opts.ghost !== true || !this.active_)) || end === this.nav.spine) end = -1;
    if (end === this.ghostEnd) return;
    this.ghostEnd = end;
    this.relayout(true);
  }

  private hitAt(x: number, y: number) {
    if (!this.tree_.size || this.folded_ === true) return null;
    // A button is hit anywhere in its box.
    for (const b of this.buttonBoxes) if (x >= b.x0 - 2 && x <= b.x1 + 2 && y >= b.y0 - 2 && y <= b.y1 + 2 && b.node < this.tree_.size) return { node: b.node, at: this.simplified_.y[b.node]! };
    if (this.onStem(x, y)) return { node: this.simplified_.root, at: this.simplified_.y[this.simplified_.root]! };
    // With lanes drawn, the whole lane is the target; picking the nearest, anywhere is.
    const nearest = this.opts.nearest === true;
    if (nearest || (this.opts.draw?.lanes ?? 'none') !== 'none') {
      return laneAt(this.simplified_, this.layout_.slotStart, this.sc.width, projectionFor(this.shown(), this.currentShape(), this.anchor()), x, y, this.reach(), nearest);
    }
    return hitTest(this.simplified_, this.x, projectionFor(this.shown(), this.currentShape(), this.anchor()), x, y, 7);
  }

  private setHover(node: number, at = 0): void {
    if (node === this.hover) return;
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

  // Run order, simplify and navigation, then lay out.
  private rebuild(animate: boolean): void {
    const tree = this.tree_;
    this.ghostEnd = this.fadeSpine = -1;
    this.ordering_ = orderTree(tree, this.opts.order ?? 'deepest-first', this.ordering_?.tree === tree ? this.ordering_ : undefined);
    const same = this.nav && this.nav.simplified.tree === tree;
    this.cut.aim(same ? this.nav.focus : -1, same ? this.memoryEnd(this.nav.spine) : -1, same ? this.focusDepth(this.nav.focus) : undefined);
    this.simplified_ = simplify(this.ordering_, this.simplifyOptions());
    this.uncut = this.interested() ? simplify(this.ordering_, this.simplifyOptions(false)) : null;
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
    else this.cut.measure(this.tree_, this.simplified_.hidden);
    if (this.nav.memory !== this.watched) {
      this.unwatch();
      this.watched = this.nav.memory;
      const offChange = this.watched.on('change', (e) => {
        this.memoryVersion++;
        this.memoryChanged(e);
      });
      const offRefused = this.watched.on('refused', (e) => {
        if (e.owner !== this.nav) return;
        this.glowStart = performance.now();
        this.kick();
      });
      const mem = this.watched;
      this.unwatch = () => {
        offChange();
        offRefused();
        mem.unlock(this.nav);
      };
      this.relock();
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

  // The root's stem, its own branch length (a subtree's root's, with `root`), shown before it where
  // the spine runs across, the label on it: bent too, along the straight spine towards the centre.
  // An upright one is drawn turned, as an underline.
  private stemLength(): number {
    const s = this.simplified_, o = this.opts.orientation ?? 'down';
    return s && s.root >= 0 && (o === 'right' || o === 'left') ? this.tree_.length(s.root) : 0;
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
    const snap = this.snapSpacing(this.opts), root = this.opts.root, base = this.opts.simplify ?? {};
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
  private recut(at = this.nav.focus, spine = this.memoryEnd(this.nav.spine >= 0 ? this.nav.spine : at)): void {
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
    const m = this.margins(bend);
    // A natural size fits the plot's natural height, however tall the box is while it eases.
    const height = this.natural(bend) ? Math.min(this.naturalPlot(), this.maxHeight - m.top - m.bottom) : this.height - m.top - m.bottom;
    return { left: m.left, top: m.top, width: Math.max(1, this.width - m.left - m.right), height: Math.max(1, height) };
  }

  private margins(bend = this.scTo.bend) {
    const strip = bend < STRIP;
    const m = margins(this.opts.orientation ?? 'down', strip, this.opts.draw?.margins, strip ? this.labelReach() : 0, this.opts.draw?.axis !== false);
    // A title gets a row of its own above the plot.
    if (this.opts.title) m.top += (this.opts.titleSize ?? TITLE_PX) + TITLE_ROOM - TITLE_PX;
    // A stem across starts on the page's gutter, where a title at the top-left does: the root's
    // ring needs no room at the edge.
    if (strip && (this.opts.draw?.margins === undefined || this.opts.draw.margins === true)) {
      const o = this.opts.orientation ?? 'down';
      if (this.stemLength() > 0) m[o === 'right' ? 'left' : 'right'] = TITLE_INSET;
    }
    return m;
  }

  private natural(bend = this.scTo.bend): boolean {
    return this.opts.size === 'natural' && bend < STRIP;
  }

  // The plot's height at the natural scale: the slots stacked, or the depth, whichever runs down.
  private naturalPlot(): number {
    const o = this.opts.orientation ?? 'down';
    if (o === 'right' || o === 'left') return this.scTo.width * SLOT_PX + this.spineGap();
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
      return;
    }
    const m = this.margins(), want = Math.ceil(this.naturalPlot() + m.top + m.bottom);
    const to = this.pointer && this.sized ? Math.max(want, this.heightTween.target) : want;
    if (this.sized && to === this.heightTween.target) return;
    this.heightTween.to(to, performance.now(), this.sized ? this.spanFor(animate) : 0);
    this.sized = true;
    this.applyHeight();
    this.kick();
  }

  private applyHeight(): void {
    const h = `${Math.round(this.heightTween.value)}px`;
    if (this.sized && this.container.style.height !== h) this.container.style.height = h;
  }

  // How far tip labels reach past their tips: the widest shown, measured in the spine's bold
  // font, or a button's box (upright, so its height along a vertical depth axis), capped at half
  // the view along the depth axis.
  private labelReach(): number {
    if (this.opts.draw?.tipLabels === false) return 0;
    const s = this.laidOut ?? this.simplified_;
    // Nothing to measure until the first cut is made.
    if (!s) return 0;
    if (this.widest.of !== s || this.widest.memory !== this.memoryVersion) {
      const c = this.ctx, tree = this.tree_, label = this.opts.label, seen = this.textWidths;
      // Text measured once is kept; a growing tree's labels shouldn't grow the cache without end.
      if (seen.size > 50_000) seen.clear();
      c.save();
      c.font = `600 11px ${this.theme.monoFont}`;
      let px = 0, buttonW = 0, buttonH = 0;
      for (const i of s.terminals) {
        const text = label ? label(i, tree) : String(tree.key(i));
        if (this.opts.activate && this.zeroLength(i)) {
          const b = buttonSize(c, text);
          buttonW = Math.max(buttonW, b.width);
          buttonH = Math.max(buttonH, b.height);
          continue;
        }
        const path = this.rollUpPath(s, i);
        if (path?.length) {
          px = Math.max(px, rollUpParts(c, (n) => (label ? label(n, tree) : String(tree.key(n))), (n) => tree.isLeaf(n), i, path).width);
          continue;
        }
        let w = seen.get(text);
        if (w === undefined) seen.set(text, (w = c.measureText(text).width));
        px = Math.max(px, w);
      }
      c.restore();
      this.widest = { of: s, memory: this.memoryVersion, px, buttonW, buttonH };
    }
    // A natural height grows to fit the labels below, up to its cap.
    const o = this.opts.orientation ?? 'down', vertical = o === 'down' || o === 'up', across = vertical ? (this.natural() ? this.maxHeight : this.height) : this.width;
    const w = this.widest, reach = Math.max(w.px, vertical ? w.buttonH : w.buttonW);
    return Math.min(7 + reach + 6, across / 2);
  }

  private forgetLabels(): void {
    this.textWidths.clear();
    this.widest = { of: null, memory: 0, px: 0, buttonW: 0, buttonH: 0 };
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
      // Idle and holding its own spine, the view only glows if the memory moved away under it.
      if (!this.active_ && !this.parks()) {
        if (this.movedUnder(keys)) this.glowStart = performance.now();
      } else this.nav.sync(keys);
      this.recut();
      // Remembered runs may have moved even where the spine has not.
      this.relayout(true);
      this.afterChange();
      this.kick();
    });
  }

  // Whether a memory change leads somewhere other than the spine from a node on it, inside the view.
  private movedUnder(keys: Set<NodeKey>): boolean {
    const n = this.nav, s = this.simplified_, t = this.tree_, sp = n.spine;
    if (sp < 0) return false;
    const end = t.key(sp);
    for (let a = s.effParent[sp]!; a >= 0; a = s.effParent[a]!) {
      const k = t.key(a);
      if (keys.has(k) && n.memory.get(k) !== end) return true;
    }
    return false;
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
    // The camera holds still under a dragged focus, so the pointer stays where it points.
    if (!this.atFit && !this.dragFrom) this.follow();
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
    // An idle view's locked path follows its spine, if something moves it.
    if (spined && !this.active_) this.relock();
    if (spined) this.emit('spinechange', { spine, previous: previousSpine });
    if (proposed) this.emit('proposalchange', { proposal, previous: previousProposal });
    if (focused || spined) this.emit('change', { focus, spine });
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

  // The slots a fitted volume has room for: the view's extent along the leaf axis at 20 px a slot,
  // a natural height's cap rather than its box.
  private fitRoom(): number {
    if (this.scTo.bend >= STRIP) return Infinity;
    const o = this.opts.orientation ?? 'down', m = this.margins();
    const px = o === 'right' || o === 'left' ? (this.natural() ? this.maxHeight : this.height) - m.top - m.bottom : this.width - m.left - m.right;
    return Math.max(1, Math.floor((px - this.spineGap()) / SLOT_PX));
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
    if (this.glowStart >= 0) {
      if (now - this.glowStart < GLOW_MS) more = true;
      else this.glowStart = -1;
    }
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
    const label = this.opts.label, branchLabel = this.opts.branchLabel;
    const scene: Scene<T> = {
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
      haze: this.cut.haze,
      ...(this.interested() ? { volume: this.cut.volume } : {}),
      fading: this.fadeSpine >= 0 && this.fadeSpine < tree.size ? { spine: this.fadeSpine, alpha: 1 - Math.min(1, (performance.now() - this.fadeStart) / this.duration) } : null,
      button: this.opts.activate ? (i) => this.zeroLength(i) : null,
      buttonBoxes: (this.buttonBoxes = []),
      pulse: this.pulse && this.pulse.node < tree.size ? { node: this.pulse.node, t: Math.min(1, (performance.now() - this.pulse.start) / this.duration) } : null,
      label: label ? (i) => label(i, tree) : (i) => String(tree.key(i)),
      rollUp: this.opts.draw?.rollUp === false ? null : (i) => this.rollUpPath(this.simplified_, i),
      labelRoom: this.labelReach() - 13,
      trail: this.trail.map((e) => ({ node: e.node, alpha: e.left < 0 ? 1 : Math.max(0, 1 - (performance.now() - e.left) / (this.opts.trails || 1)) })),
      branchLabel: branchLabel ? (i) => branchLabel(i, tree) : null,
      slotStart: this.layout_.slotStart,
      canvasWidth: this.width,
      canvasHeight: this.height,
      frame: this.frame(this.sc.bend),
      backdrop: (this.backdrop ||= backdropColour(c, this.container, this.theme.background, resolveTheme(null, this.opts.scheme).background)),
      presence: this.presence.value,
      slide: this.slide.value,
      glow: this.glowStart >= 0 ? 1 - Math.min(1, (performance.now() - this.glowStart) / GLOW_MS) : 0,
      title: this.opts.title || this.foldTitle || null,
      titleTop: !!this.opts.title || this.folded_ !== false,
      titleSize: this.opts.titleSize ?? TITLE_PX,
      stem: this.stem(),
      stemLength: this.stemLength(),
      underline: this.turnedStem(),
      folded: this.folded_,
      held: this.nav.spine >= 0 && this.nav.spine !== this.simplified_.root,
      foldPath: this.folded_ === true ? this.spinePath().map((i) => (label ? label(i, tree) : String(tree.key(i)))) : [],
      titleBox: null,
    };
    drawScene(c, scene);
    this.titleBox = scene.titleBox ?? null;
  }
}
