/**
 * The camera: scales and position that turn layout space into a Projection,
 * and fitting a region of layout space to a frame on screen.
 *
 * A camera is anchored one of two ways:
 * - `spine` (the view's default): it stores the screen position of the
 *   spine's root point. The spine stays put on screen at every bend, and the
 *   tree slides or turns under it when the spine changes.
 * - `free`: it stores the screen position of slot 0 at distance 0, as if the
 *   shape were a strip, and blends towards the spine by bend. In a strip,
 *   moving the spine leaves the content still; in a closed circle, the tree
 *   turns to put the new spine on the same spoke.
 * - `still`: the same as `free` here. The view keeps the shape's straight
 *   column in the middle of the tree rather than on the spine, so nothing
 *   moves or turns at any bend when the spine changes.
 * - `fill`: the same as `spine` here. The view moves the spine along the
 *   leaf axis with `fillSpine`, so a strip keeps filling the frame.
 */

import { Projection, type Orientation } from '../layout/projection.js';
import type { Warp } from '../layout/warp.js';

export interface Camera {
  /** Pixels per slot unit. */
  slotScale: number;
  /** Pixels per distance unit. */
  depthScale: number;
  /** Screen position of the spine's root point (`spine` anchor), or of slot 0 at distance 0 as if a strip (`free`). */
  x: number;
  y: number;
}

export type Anchor = 'spine' | 'fill' | 'free' | 'still';

export interface Shape {
  orientation: Orientation;
  bend: number;
  /** Total slot width of the layout. */
  width: number;
  /** Reference depth: the deepest visible tip. */
  depth: number;
  /** Slot position of the spine column. */
  centre: number;
  seamGap?: number;
  /**
   * Lens stretches of slot positions and distances. They keep the ends of
   * both axes fixed, so the whole tree fits the same with or without them.
   */
  warpU?: Warp;
  warpV?: Warp;
  /** Pixels opened along the spine column (see `ProjectionParams.spineGap`); fitting leaves room for them. */
  spineGap?: number;
  /** The root's stem: distance shown before the root, which fitting leaves room for. Defaults to 0. */
  stem?: number;
}

export interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A rectangle of layout space: slot positions u0..u1, distances v0..v1. */
export interface Region {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

export interface FitOptions {
  /** Depth scale over slot scale, kept when bent. */
  ratio?: number;
  /**
   * Fit a `spine`-anchored camera, with the spine at this fraction of the
   * frame along the leaf axis. Left out, the camera is `free`.
   */
  spineAt?: number;
}

/** Fraction of the tip radius left as a hole at the root when the depth scale must be limited. */
const HOLE = 0.06;
const SEAM = 1;

/** Screen direction of increasing slot position. */
export function leafDirection(o: Orientation): [number, number] {
  return o === 'down' || o === 'up' ? [1, 0] : [0, 1];
}

/** Largest depth/slot scale ratio that keeps the shape from folding over its centre at this bend. */
export function maxRatio(shape: Shape): number {
  if (shape.bend <= 0) return Infinity;
  const tipPerSlotScale = (shape.width + (shape.seamGap ?? SEAM)) / (2 * Math.PI * shape.bend);
  return ((1 - HOLE) * tipPerSlotScale) / Math.max(shape.depth, Number.MIN_VALUE);
}

// The shape in stretched coordinates, with no lens or band: fitting works there.
function stretched(shape: Shape): Shape {
  const { warpU, warpV, spineGap, ...rest } = shape;
  return warpU ? { ...rest, centre: warpU.map(shape.centre) } : rest;
}

// The frame less the spine band along the leaf axis, so the rest of the shape fits beside it.
function besideBand(frame: Frame, shape: Shape): Frame {
  const g = Math.max(0, shape.spineGap ?? 0);
  if (!g) return frame;
  const vertical = shape.orientation === 'down' || shape.orientation === 'up';
  return vertical
    ? { ...frame, left: frame.left + g / 2, width: Math.max(1, frame.width - g) }
    : { ...frame, top: frame.top + g / 2, height: Math.max(1, frame.height - g) };
}

/** The projection for a camera and shape, limiting the depth scale if it would fold the shape. */
export function projectionFor(cam: Camera, shape: Shape, anchor: Anchor = 'free'): Projection {
  const [dx, dy] = leafDirection(shape.orientation);
  const centre = shape.warpU ? shape.warpU.map(shape.centre) : shape.centre;
  const shift = anchor !== 'spine' && anchor !== 'fill' ? (1 - shape.bend) * centre * cam.slotScale : 0;
  const ratio = Math.min(cam.depthScale / cam.slotScale, maxRatio(shape));
  return new Projection({
    orientation: shape.orientation,
    bend: shape.bend,
    slotScale: cam.slotScale,
    depthScale: Number.isFinite(ratio) ? ratio * cam.slotScale : cam.depthScale,
    width: shape.width,
    depth: shape.depth,
    centre: shape.centre,
    originX: cam.x + dx * shift,
    originY: cam.y + dy * shift,
    seamGap: shape.seamGap ?? SEAM,
    ...(shape.spineGap ? { spineGap: shape.spineGap } : {}),
    ...(shape.warpU ? { warpU: shape.warpU } : {}),
    ...(shape.warpV ? { warpV: shape.warpV } : {}),
  });
}

// Bounding box of a region's outline at slot scale 1 and the given ratio, with the projection origin at 0.
function unitBox(shape: Shape, ratio: number, r: Region): [number, number, number, number] {
  const p = new Projection({ ...shape, slotScale: 1, depthScale: ratio, originX: 0, originY: 0, seamGap: shape.seamGap ?? SEAM });
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const add = (u: number, v: number) => {
    const [x, y] = p.point(u, v);
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  };
  // Columns are straight, so the radial sides only need their ends. An arc's
  // extremes lie at its ends or where it passes a quarter turn from the spine.
  add(r.u0, r.v0);
  add(r.u0, r.v1);
  add(r.u1, r.v0);
  add(r.u1, r.v1);
  if (p.anglePerSlot > 0) {
    const quarter = Math.PI / 2 / p.anglePerSlot;
    for (let k = Math.ceil((r.u0 - shape.centre) / quarter); shape.centre + k * quarter <= r.u1; k++) {
      add(shape.centre + k * quarter, r.v0);
      add(shape.centre + k * quarter, r.v1);
    }
  }
  return [x0, x1, y0, y1];
}

interface Fit {
  /** Slot scale and depth/slot ratio. */
  k: number;
  r: number;
  /** Bounding box at slot scale k, with the projection origin at 0. */
  box: [number, number, number, number];
}

// Scale and ratio that fit a region's bounding box into the frame.
function fitBox(frame: Frame, shape: Shape, region: Region, ratio?: number): Fit {
  const du = Math.max(region.u1 - region.u0, 1e-9), dv = Math.max(region.v1 - region.v0, 1e-9);
  const vertical = shape.orientation === 'down' || shape.orientation === 'up';
  const along = vertical ? frame.width : frame.height, across = vertical ? frame.height : frame.width;
  const fill = (du * across) / (dv * along);
  const most = maxRatio(shape);
  const r = shape.bend <= 0 ? fill : Math.min(ratio ?? Math.pow(fill, 1 - shape.bend) * Math.pow(most, shape.bend), most);
  const [x0, x1, y0, y1] = unitBox(shape, r, region);
  const bw = x1 - x0, bh = y1 - y0;
  const s = Math.min(bw > 1e-12 ? frame.width / bw : Infinity, bh > 1e-12 ? frame.height / bh : Infinity);
  const k = Number.isFinite(s) ? s : 1;
  return { k, r, box: [k * x0, k * x1, k * y0, k * y1] };
}

// A spine-anchored camera: the origin at the spine fraction along the leaf
// axis, and the box centred along the depth axis.
function pinned(frame: Frame, shape: Shape, spineAt: number, k: number, r: number, box: Fit['box']): Camera {
  const [x0, x1, y0, y1] = box;
  const vertical = shape.orientation === 'down' || shape.orientation === 'up';
  return vertical
    ? { slotScale: k, depthScale: k * r, x: frame.left + spineAt * frame.width, y: frame.top + frame.height / 2 - (y0 + y1) / 2 }
    : { slotScale: k, depthScale: k * r, x: frame.left + frame.width / 2 - (x0 + x1) / 2, y: frame.top + spineAt * frame.height };
}

/**
 * The camera that fits a region into a frame. A strip fills the frame on
 * both axes. A bent shape keeps its proportions, using `ratio` (depth scale
 * over slot scale) if given. Otherwise the ratio blends from the strip's at
 * bend 0 to the deepest that cannot fold at bend 1, which leaves a closed
 * circle with only a small hole at the root.
 *
 * With `spineAt`, the spine stays at that fraction of the frame, so the
 * region is scaled until its far side from the spine fits.
 */
export function fitRegion(frame: Frame, shape: Shape, region: Region, opts: FitOptions = {}): Camera {
  // Fit in stretched coordinates, where the projection is plain, beside the spine band.
  const { warpU, warpV } = shape;
  frame = besideBand(frame, shape);
  if (warpU || warpV) {
    const mu = (u: number) => (warpU ? warpU.map(u) : u), mv = (v: number) => (warpV ? warpV.map(v) : v);
    region = { u0: mu(region.u0), u1: mu(region.u1), v0: mv(region.v0), v1: mv(region.v1) };
  }
  shape = stretched(shape);
  const { k, r, box } = fitBox(frame, shape, region, opts.ratio);
  const [x0, x1, y0, y1] = box;
  if (opts.spineAt === undefined) {
    const ox = frame.left + frame.width / 2 - (x0 + x1) / 2;
    const oy = frame.top + frame.height / 2 - (y0 + y1) / 2;
    const [dx, dy] = leafDirection(shape.orientation);
    const shift = (1 - shape.bend) * shape.centre * k;
    return { slotScale: k, depthScale: k * r, x: ox - dx * shift, y: oy - dy * shift };
  }
  // Along the leaf axis, each side of the spine must fit its share of the frame.
  const vertical = shape.orientation === 'down' || shape.orientation === 'up';
  const [l0, l1, d0, d1] = vertical ? [x0, x1, y0, y1] : [y0, y1, x0, x1];
  const length = vertical ? frame.width : frame.height, deep = vertical ? frame.height : frame.width;
  const room = Math.min(l0 < -1e-12 ? (opts.spineAt * length) / -l0 : Infinity, l1 > 1e-12 ? ((1 - opts.spineAt) * length) / l1 : Infinity);
  const grow = Number.isFinite(room) ? room : 1;
  // A strip scales its axes separately, so its depth keeps filling the frame.
  if (shape.bend <= 0) {
    const kd = deep / Math.max(region.v1 - region.v0, 1e-9);
    const ks = k * grow;
    return pinned(frame, shape, opts.spineAt, ks, kd / ks, scaleDepth(box, vertical, grow, kd / (k * r)));
  }
  const g = Math.min(grow, d1 - d0 > 1e-12 ? deep / (d1 - d0) : Infinity);
  const m = Number.isFinite(g) ? g : 1;
  return pinned(frame, shape, opts.spineAt, k * m, r, [x0 * m, x1 * m, y0 * m, y1 * m]);
}

// Scale a box by `leaf` along the leaf axis and `depth` along the depth axis.
function scaleDepth(box: Fit['box'], vertical: boolean, leaf: number, depth: number): Fit['box'] {
  const [x0, x1, y0, y1] = box;
  return vertical ? [x0 * leaf, x1 * leaf, y0 * depth, y1 * depth] : [x0 * depth, x1 * depth, y0 * leaf, y1 * leaf];
}

/**
 * The camera that fits the whole tree. With `spineAt`, the scale is the one
 * that fits the tree with its spine in the middle, whatever the spine
 * actually is, so moving sideways never changes it; anything past the frame
 * on the spine's far side is cropped. A closed circle fits whole.
 */
export function fitAll(frame: Frame, shape: Shape, opts: FitOptions = {}): Camera {
  frame = besideBand(frame, shape);
  shape = stretched(shape);
  const region = { u0: 0, u1: shape.width, v0: -(shape.stem ?? 0), v1: Math.max(shape.depth, 1e-9) };
  if (opts.spineAt === undefined) return fitRegion(frame, shape, region, opts);
  const { k, r, box } = fitBox(frame, { ...shape, centre: shape.width / 2 }, region, opts.ratio);
  return pinned(frame, shape, opts.spineAt, k, r, box);
}

/** The same camera anchored at the spine: a `free` camera's origin moved to the spine's root point. */
export function spineAnchored(cam: Camera, shape: Shape): Camera {
  const [dx, dy] = leafDirection(shape.orientation);
  const centre = shape.warpU ? shape.warpU.map(shape.centre) : shape.centre;
  const shift = (1 - shape.bend) * centre * cam.slotScale;
  return { ...cam, x: cam.x + dx * shift, y: cam.y + dy * shift };
}

/**
 * A `fill` camera: a spine-anchored camera with the spine moved along the
 * leaf axis to the middle of the frame, but no further than keeps the strip
 * covering the frame; a strip narrower than the frame is centred in it. So
 * the spine stays in the middle except near the tree's ends, where it moves
 * out towards them, and a tree that fits stays still. Bending blends towards the
 * plain spine in the middle.
 */
export function fillSpine(cam: Camera, frame: Frame, shape: Shape): Camera {
  const vertical = shape.orientation === 'down' || shape.orientation === 'up';
  // The projection already opens the spine band.
  const p = projectionFor(cam, shape, 'spine'), s = vertical ? cam.x : cam.y;
  const ends = [p.point(0, 0), p.point(shape.width, 0)].map(([x, y]) => (vertical ? x : y) - s);
  const lo = Math.min(...ends), hi = Math.max(...ends);
  const start = vertical ? frame.left : frame.top, end = start + (vertical ? frame.width : frame.height), mid = (start + end) / 2;
  // Covering the frame needs the spine between a and b; a strip narrower than the frame stays centred.
  const a = end - hi, b = start - lo;
  const at = a <= b ? Math.min(Math.max(mid, a), b) : mid - (lo + hi) / 2;
  const to = mid + (1 - Math.min(1, Math.max(0, shape.bend))) * (at - mid);
  return vertical ? { ...cam, x: to } : { ...cam, y: to };
}

export function lerpCamera(a: Camera, b: Camera, t: number): Camera {
  return {
    slotScale: a.slotScale + (b.slotScale - a.slotScale) * t,
    depthScale: a.depthScale + (b.depthScale - a.depthScale) * t,
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}

/** The camera zoomed by `factor` about a screen point, which stays where it is. */
export function zoomAbout(cam: Camera, px: number, py: number, factor: number): Camera {
  return { slotScale: cam.slotScale * factor, depthScale: cam.depthScale * factor, x: px + (cam.x - px) * factor, y: py + (cam.y - py) * factor };
}

/**
 * How far to zoom out (a factor up to 1) about the frame's centre to bring a
 * screen point inside it, keeping `margin` of each half of the frame clear:
 * 1 when the point is already inside.
 */
export function zoomOutFor(frame: Frame, px: number, py: number, margin = 0.1): number {
  const hw = (frame.width / 2) * (1 - margin), hh = (frame.height / 2) * (1 - margin);
  const dx = Math.abs(px - (frame.left + frame.width / 2)), dy = Math.abs(py - (frame.top + frame.height / 2));
  return Math.min(1, dx > hw ? hw / dx : 1, dy > hh ? hh / dy : 1);
}
