/**
 * The label at the root: where a view's title sits, on its root's stem or at the top-left over the
 * stem turned, and what counts as a press on it. Pure: the view gathers a `LabelContext` from its
 * state, and drawing, hit-testing and panes read the one `LabelLayout` (see ui.md, "The label at
 * the root").
 */

import type { Orientation, Projection } from '../layout/projection.js';
import type { Simplified } from '../model/simplify.js';
import type { Tree } from '../model/tree.js';
import { TITLE_INSET, type Box, type Scene } from './render.js';

/** Below this bend the view is a strip. */
const STRIP = 1e-6;
/** How far either side of the stem's line a press is on it, and the room left round the root's ring. */
const STEM_REACH_PX = 10;
const STEM_RING_PX = 8;

/** What the label's placement depends on: the view's state at one moment. */
export interface LabelContext<T> {
  simplified: Simplified<T>;
  tree: Tree<T>;
  nav: { readonly focus: number; readonly run: number; readonly midBranch: boolean; readonly focusDistance: number };
  /** Slot positions as drawn. */
  x: ArrayLike<number>;
  projection: Projection;
  /** The canvas's size, in CSS pixels. */
  width: number;
  height: number;
  spineGap: number;
  orientation: Orientation;
  bend: number;
  /** Whether a title shows at the top-left when not on the stem: the view's own, or one given while folded. */
  titled: boolean;
  titleSize: number;
  /** How much of the root's stem shows, as a multiple of its length (see `stemScale`). */
  stemScale: number;
  /** Pixels per unit of length for a stem turned to lie under the title. */
  turnedScale: number;
  label?: ((i: number, tree: Tree<T>) => string) | undefined;
  /** The end of the spine the ghost shows, or -1: a skewered title rolls up its value instead. */
  ghost?: number;
}

/** The stem as placed: where the title lies on it (see `Scene.stem`). */
export type Stem = NonNullable<Scene<unknown>['stem']>;

export interface LabelLayout {
  /** The root's own branch length, drawn before it where the spine runs across; 0 for none. */
  stemLength: number;
  /** Where the title lies on the spine, when the spine runs across; null otherwise. */
  stem: Stem | null;
  /** A stem that doesn't run across, turned under a title at the top-left, in pixels; null for none. */
  underline: number | null;
  /** The middle of the title's line, from the canvas's top. */
  titleY: number;
}

/**
 * The root's stem, its own branch length (a subtree's root's, with `root`) times `scale`, shown
 * before it where the spine runs across, the label on it: bent too, along the straight spine
 * towards the centre. An upright one is drawn turned, as an underline.
 */
export function stemLength<T>(tree: Tree<T>, s: Simplified<T> | undefined, orientation: Orientation, scale = 1): number {
  return s && s.root >= 0 && (orientation === 'right' || orientation === 'left') ? tree.length(s.root) * scale : 0;
}

/** The first real fork on the spine, from the root down: the root's stem runs up to it. */
export function firstFork<T>(s: Simplified<T>): number {
  let i = s.root;
  for (;;) {
    const kids = s.effChildren(i);
    if (kids.length !== 1) return i;
    i = kids[0]!;
  }
}

/** The nodes from below the root down to the spine's end. */
export function spinePath<T>(tree: Tree<T>, root: number, spine: number): number[] {
  const out: number[] = [];
  for (let i = spine; i >= 0 && i !== root; i = tree.parent(i)) out.unshift(i);
  return out;
}

/** Where the label goes, by one rule whichever way the spine runs. */
export function labelLayout<T>(ctx: LabelContext<T>): LabelLayout {
  const length = stemLength(ctx.tree, ctx.simplified, ctx.orientation, ctx.stemScale), stem = placeStem(ctx, length);
  return { stemLength: length, stem, underline: stem ? null : turnedStem(ctx), titleY: stem?.y ?? TITLE_INSET + ctx.titleSize / 2 };
}

// Where the title can sit on the spine, when the spine runs across: the root's stem, from its start
// (or the canvas's edge) to the first fork; or, with no fork between the root and the spine's end
// and the focus at the root (not yet engaged), skewered by the line from past the root's ring, rolled up
// into the value's label at the tip: the ghost's, where it shows one that would be skewered too.
function placeStem<T>(ctx: LabelContext<T>, length: number): Stem | null {
  const { simplified: s, nav: n, projection: P } = ctx, r = s.root;
  if (r < 0 || r >= ctx.x.length) return null;
  const u = ctx.x[r]!, first = s.y[firstFork(s)]!;
  const [ax, ay] = P.point(u, first), [bx, by] = P.point(u, first - 1e-3);
  if (Math.abs(by - ay) > Math.abs(bx - ax) * 1e-3 || bx === ax || ay < 0 || ay > ctx.height) return null;
  const clip = (x: number) => Math.max(0, Math.min(ctx.width, x)), gap = ctx.spineGap;
  // Only a spine that runs straight from the root to a value at its tip, as a setting's does: not to
  // an action at the root itself (a zero-length leaf), which leaves the title no room.
  const skewers = (e: number) => e >= 0 && e < ctx.tree.size && e !== r && s.terminal[e] && s.y[e]! > s.y[r]! && !spinePath(ctx.tree, r, e).some((i) => s.effChildren(i).length > 1);
  if (n.focus === r && skewers(n.run)) {
    const end = ctx.ghost !== undefined && skewers(ctx.ghost) ? ctx.ghost : n.run;
    const x0 = clip(P.point(u, s.y[r]!)[0]), x1 = P.point(u, s.y[end]!)[0];
    // On one line: newlines, which break a tip label's lines, read as spaces.
    const value = (ctx.label ? ctx.label(end, ctx.tree) : String(ctx.tree.key(end))).replace(/\n/g, ' ');
    // Past the focus ring at the root, and round it wherever it's moved along the root's branch.
    const ring = n.midBranch ? { ring: P.point(u, n.focusDistance)[0] } : {};
    return { x0: x0 + Math.sign(x1 - x0) * 12, x1, y: ay, gap, skewer: true, value, end, ...ring };
  }
  // Only a root with a stem: an unstemmed one takes its context from its container, at the top-left.
  return length ? { x0: clip(P.point(u, -length)[0]), x1: clip(ax), y: ay, gap } : null;
}

// A stem that doesn't run across, turned to lie under a title at the top-left, in pixels (0 for an
// unstemmed root), or null for none: only in a strip, and not where the root is at the bottom.
function turnedStem<T>(ctx: LabelContext<T>): number | null {
  if (!ctx.titled || ctx.bend >= STRIP || ctx.orientation === 'up' || ctx.simplified.root < 0) return null;
  return ctx.tree.length(ctx.simplified.root) * ctx.stemScale * ctx.turnedScale;
}

/**
 * Whether a canvas point is on the title: its box as drawn, or the root's own stem short of its
 * ring, wherever the label is drawn, so a second press lands where the first did.
 */
export function onTitle<T>(ctx: LabelContext<T>, layout: LabelLayout, box: Box | null, x: number, y: number): boolean {
  if (box && x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1) return true;
  const r = ctx.simplified.root;
  if (!layout.stemLength || r < 0 || r >= ctx.x.length) return false;
  const u = ctx.x[r]!, [x0, y0] = ctx.projection.point(u, -layout.stemLength), [x1, y1] = ctx.projection.point(u, 0);
  const len = Math.hypot(x1 - x0, y1 - y0);
  if (len < 1) return false;
  // Along the stem from its start, and across it.
  const along = ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / len, across = Math.abs((x - x0) * (y1 - y0) - (y - y0) * (x1 - x0)) / len;
  return along >= 0 && along <= len - STEM_RING_PX && across <= ctx.spineGap / 2 + STEM_REACH_PX;
}

/**
 * Whether a click lands on the root, the label: on the spine before the first fork, or with
 * nearest-pick anywhere before the fork's depth.
 */
export function beforeFirstFork<T>(ctx: LabelContext<T>, nearest: boolean, x: number, y: number): boolean {
  const s = ctx.simplified, r = s.root;
  if (r < 0 || r >= ctx.x.length) return false;
  const [, v] = ctx.projection.invert(x, y);
  if (v >= s.y[firstFork(s)]!) return false;
  if (nearest) return true;
  const [px, py] = ctx.projection.point(ctx.x[r]!, v);
  return Math.hypot(x - px, y - py) <= Math.max(7, ctx.spineGap / 2 + 4);
}
