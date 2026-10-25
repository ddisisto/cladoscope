/**
 * The Cladoscope view: one canvas showing one tree, with the spine pulled
 * straight and every change animated.
 *
 * It runs the pipeline (order, simplify, navigate, lay out), animates from
 * the current picture to the new one, and draws. Inputs other than the
 * methods here (keys, wheel, pointer) arrive in a later step.
 */

import { layoutSpine, type Layout } from '../layout/spine.js';
import type { Orientation } from '../layout/projection.js';
import { orderTree, type Ordering, type SiblingOrder } from '../model/order.js';
import { simplify, type Simplified, type SimplifyOptions } from '../model/simplify.js';
import type { Tree } from '../model/tree.js';
import { Navigator, type FocusOptions, type SidewaysMode } from '../nav/navigator.js';
import { fitAll, fitRegion, lerpCamera, projectionFor, type Anchor, type Camera, type FitOptions, type Frame, type Shape } from './camera.js';
import { topClades } from './helpers.js';
import { drawScene } from './render.js';
import { systemTheme, type Theme } from './theme.js';

export interface CladoscopeOptions<T> {
  /** Sibling order. Defaults to `deepest-first`; growing trees usually want `insertion`. */
  order?: SiblingOrder<T>;
  /** Prune, collapse and comb settings. */
  simplify?: SimplifyOptions;
  sideways?: SidewaysMode;
  orientation?: Orientation;
  /** 0 is a straight strip, 1 a closed circle. */
  bend?: number;
  /**
   * `spine` (the default) keeps the spine fixed on screen, and the tree
   * slides or turns under it. `free` keeps a strip's content still instead,
   * for plain overviews.
   */
  anchor?: Anchor;
  /** Where the fixed spine sits, as a fraction of the plot along the leaf axis. Defaults to 0.5. */
  spineAt?: number;
  /** Text for a terminal's label. Defaults to its key. */
  label?: (i: number, tree: Tree<T>) => string;
  theme?: Partial<Theme>;
  /** Colour the biggest clades. Defaults to true. */
  colourClades?: boolean;
  /** Animation length in milliseconds. Defaults to 560, or 0 when the user prefers reduced motion. */
  duration?: number;
}

export type Direction = 'parent' | 'child' | 'prev' | 'next' | 'root';

export interface ChangeEvent {
  focus: number;
  spine: number;
}

type Listener = (e: ChangeEvent) => void;

/** Margins around the plot, in CSS pixels, leaving room for axis and leaf labels. */
function margins(o: Orientation, strip: boolean) {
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
  private readonly listeners = new Set<Listener>();
  private opts: CladoscopeOptions<T>;
  private theme: Theme;
  private duration: number;

  private tree_: Tree<T>;
  private ordering_!: Ordering<T>;
  private simplified_!: Simplified<T>;
  private nav!: Navigator<T>;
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
  /** Whether the camera follows "fit all" as things change. */
  private atFit = true;

  private width = 1;
  private height = 1;
  private dpr = 1;
  private raf = 0;
  private lastFocus = -1;
  private lastSpine = -1;

  constructor(
    readonly container: HTMLElement,
    tree: Tree<T>,
    options: CladoscopeOptions<T> = {},
  ) {
    this.tree_ = tree;
    this.opts = options;
    this.theme = { ...systemTheme(), ...options.theme };
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.duration = options.duration ?? (reduced ? 0 : 560);
    this.sc.bend = this.scTo.bend = options.bend ?? 0;

    this.canvas = document.createElement('canvas');
    this.canvas.style.display = 'block';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    container.appendChild(this.canvas);
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context is not available');
    this.ctx = ctx;

    this.rebuild(false);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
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

  /** Listen for focus and spine changes. Returns a function that stops listening. */
  on(type: 'change', fn: Listener): () => void {
    void type;
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Change options. Pipeline stages rerun only as far as the change needs. */
  setOptions(next: Partial<CladoscopeOptions<T>>): void {
    const prev = this.opts;
    // Where the focus is on screen now, to hold it there if the bend changes while zoomed in.
    const pinned = this.focusScreen();
    this.opts = { ...prev, ...next };
    if (next.theme) this.theme = { ...systemTheme(), ...this.opts.theme };
    if (next.duration !== undefined) this.duration = next.duration;
    if (next.sideways && next.sideways !== prev.sideways) this.nav.setSideways(next.sideways);
    // A new orientation turns the whole picture, and a new anchor changes what the camera means,
    // so start again from fitting everything.
    const refit = (['orientation', 'anchor', 'spineAt'] as const).some((k) => k in next && next[k] !== prev[k]);
    if (refit) this.atFit = true;
    if ('order' in next || 'simplify' in next) this.rebuild(true);
    else if (next.bend !== undefined || refit) this.relayout(true);
    if (!this.atFit && pinned && next.bend !== undefined && next.bend !== prev.bend) {
      const now = this.focusScreen()!;
      this.animateCamera({ ...this.camTo, x: this.camTo.x + pinned[0] - now[0], y: this.camTo.y + pinned[1] - now[1] });
    }
    this.afterChange();
  }

  /** Show a different tree. */
  setTree(tree: Tree<T>): void {
    this.tree_ = tree;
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
    const changed = this.nav.focusOn(node, opts);
    if (changed) this.navigated();
    return changed;
  }

  setSpine(terminal: number): boolean {
    const changed = this.nav.setSpine(terminal);
    if (changed) this.navigated();
    return changed;
  }

  /** Fit the whole tree, and keep fitting it as things change. */
  fitAll(): void {
    this.atFit = true;
    this.animateCamera(fitAll(this.frame(), this.targetShape(), this.fitOptions()));
  }

  /** Fit the focus and everything below it. */
  fitFocus(): void {
    const s = this.simplified_, t = s.tree, f = this.nav.focus;
    if (f < 0) return;
    this.atFit = false;
    const p = s.effParent[f]!, sh = this.targetShape();
    const lo = this.xTo[s.terminals[s.termLo[f]!]!]!, hi = this.xTo[s.terminals[s.termHi[f]!]!]!;
    const top = p >= 0 ? t.distance(p) : 0, bottom = Math.max(s.visDeepest[f]!, top + 1e-9);
    const pad = 0.02 * sh.depth;
    const ratio = this.camTo.depthScale / this.camTo.slotScale;
    this.animateCamera(fitRegion(this.frame(), sh, { u0: lo - 0.6, u1: hi + 0.6, v0: Math.max(0, top - pad), v1: bottom + pad }, { ...this.fitOptions(), ratio }));
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.canvas.remove();
    this.listeners.clear();
  }

  // Run order, simplify and navigation, then lay out.
  private rebuild(animate: boolean): void {
    const tree = this.tree_;
    this.ordering_ = orderTree(tree, this.opts.order ?? 'deepest-first', this.ordering_?.tree === tree ? this.ordering_ : undefined);
    this.simplified_ = simplify(this.ordering_, this.opts.simplify ?? {});
    this.clades = this.opts.colourClades === false ? new Int16Array(tree.size).fill(-1) : topClades(this.ordering_);
    if (!this.nav) this.nav = new Navigator(this.simplified_, this.opts.sideways ? { sideways: this.opts.sideways } : {});
    else this.nav.update(this.simplified_);
    this.relayout(animate);
  }

  private relayout(animate: boolean): void {
    const s = this.simplified_, n = this.tree_.size;
    this.layout_ = layoutSpine(s, this.nav.spine >= 0 ? { spine: this.nav.spine } : {});
    const to: Scalars = {
      centre: this.nav.spine >= 0 ? this.layout_.x[this.nav.spine]! : this.layout_.width / 2,
      width: Math.max(this.layout_.width, 1e-9),
      depth: n && s.visDeepest[this.tree_.root]! > 0 ? s.visDeepest[this.tree_.root]! : 1,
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
    if (animate && this.duration > 0) this.layoutStart = performance.now();
    else this.finishLayout();
    if (this.atFit) this.animateCamera(fitAll(this.frame(), this.targetShape(), this.fitOptions()), animate);
    this.kick();
  }

  private finishLayout(): void {
    this.layoutStart = -1;
    this.x = this.xTo.slice();
    this.sc = { ...this.scTo };
  }

  private targetShape(): Shape {
    const o = this.opts.orientation ?? 'down';
    return { orientation: o, bend: clamp01(this.scTo.bend), width: this.scTo.width, depth: this.scTo.depth, centre: this.scTo.centre };
  }

  private currentShape(): Shape {
    const o = this.opts.orientation ?? 'down';
    return { orientation: o, bend: clamp01(this.sc.bend), width: this.sc.width, depth: this.sc.depth, centre: this.sc.centre };
  }

  private anchor(): Anchor {
    return this.opts.anchor ?? 'spine';
  }

  private fitOptions(): FitOptions {
    return this.anchor() === 'spine' ? { spineAt: this.opts.spineAt ?? 0.5 } : {};
  }

  private frame(bend = this.scTo.bend): Frame {
    const m = margins(this.opts.orientation ?? 'down', bend < STRIP);
    return { left: m.left, top: m.top, width: Math.max(1, this.width - m.left - m.right), height: Math.max(1, this.height - m.top - m.bottom) };
  }

  private animateCamera(to: Camera, animate = true): void {
    this.camFrom = { ...this.cam };
    this.camTo = to;
    if (animate && this.duration > 0) this.camStart = performance.now();
    else {
      this.camStart = -1;
      this.cam = { ...to };
    }
    this.kick();
  }

  private navigated(): void {
    if (this.nav.spine !== this.layout_.spine) this.relayout(true);
    if (!this.atFit) this.follow();
    this.afterChange();
    this.kick();
  }

  // Screen position of the focus once running transitions finish.
  private focusScreen(): [number, number] | null {
    const f = this.nav?.focus ?? -1;
    if (f < 0) return null;
    return projectionFor(this.camTo, this.targetShape(), this.anchor()).point(this.xTo[f]!, this.nav.focusDistance);
  }

  // Pan so the focus is on screen, if it would leave it. A fixed spine only pans along the depth axis.
  private follow(): void {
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
    const { focus, spine } = this.nav;
    if (focus === this.lastFocus && spine === this.lastSpine) return;
    this.lastFocus = focus;
    this.lastSpine = spine;
    for (const fn of this.listeners) fn({ focus, spine });
  }

  private resize(): void {
    const r = this.container.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.width = Math.max(1, r.width);
    this.height = Math.max(1, r.height);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    if (this.atFit) this.animateCamera(fitAll(this.frame(), this.targetShape(), this.fitOptions()), false);
    this.kick();
  }

  private kick(): void {
    if (!this.raf) this.raf = requestAnimationFrame((now) => this.frameTick(now));
  }

  private frameTick(now: number): void {
    this.raf = 0;
    let more = false;
    if (this.layoutStart >= 0) {
      const t = Math.min(1, (now - this.layoutStart) / this.duration), e = ease(t);
      for (let i = 0; i < this.x.length; i++) this.x[i] = this.xFrom[i]! + (this.xTo[i]! - this.xFrom[i]!) * e;
      for (const k of ['centre', 'width', 'depth', 'bend'] as const) this.sc[k] = this.scFrom[k] + (this.scTo[k] - this.scFrom[k]) * e;
      if (t < 1) more = true;
      else this.finishLayout();
    }
    if (this.camStart >= 0) {
      const t = Math.min(1, (now - this.camStart) / this.duration);
      this.cam = lerpCamera(this.camFrom, this.camTo, ease(t));
      if (t < 1) more = true;
      else this.camStart = -1;
    }
    this.draw();
    if (more) this.kick();
  }

  private draw(): void {
    const c = this.ctx, tree = this.tree_;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const label = this.opts.label;
    drawScene(c, {
      simplified: this.simplified_,
      nav: this.nav,
      x: this.x,
      projection: projectionFor(this.cam, this.currentShape(), this.anchor()),
      width: this.sc.width,
      depth: this.sc.depth,
      theme: this.theme,
      clades: this.clades,
      label: label ? (i) => label(i, tree) : (i) => String(tree.key(i)),
      canvasWidth: this.width,
      canvasHeight: this.height,
      frame: this.frame(this.sc.bend),
    });
  }
}
