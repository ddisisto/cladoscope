/**
 * The camera: scales and position that turn layout space into a Projection,
 * and fitting a region of layout space to a frame on screen.
 *
 * The camera stores the screen position of slot 0 at distance 0, as if the
 * shape were a strip. The projection keeps its centre column (the spine)
 * fixed, so the camera blends between the two by bend: in a strip, moving
 * the spine leaves the content still; in a closed circle, the spine is the
 * fixed spoke and the tree turns to put the new spine there.
 */

import { Projection, type Orientation } from '../layout/projection.js';

export interface Camera {
  /** Pixels per slot unit. */
  slotScale: number;
  /** Pixels per distance unit. */
  depthScale: number;
  /** Screen position of slot 0 at distance 0, for a strip. */
  x: number;
  y: number;
}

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

/** The projection for a camera and shape, limiting the depth scale if it would fold the shape. */
export function projectionFor(cam: Camera, shape: Shape): Projection {
  const anchor = 1 - shape.bend;
  const [dx, dy] = leafDirection(shape.orientation);
  const shift = anchor * shape.centre * cam.slotScale;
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

/**
 * The camera that fits a region into a frame. A strip fills the frame on
 * both axes. A bent shape keeps its proportions, using `ratio` (depth scale
 * over slot scale) if given. Otherwise the ratio blends from the strip's at
 * bend 0 to the deepest that cannot fold at bend 1, which leaves a closed
 * circle with only a small hole at the root.
 */
export function fitRegion(frame: Frame, shape: Shape, region: Region, ratio?: number): Camera {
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
  const ox = frame.left + frame.width / 2 - k * ((x0 + x1) / 2);
  const oy = frame.top + frame.height / 2 - k * ((y0 + y1) / 2);
  const [dx, dy] = leafDirection(shape.orientation);
  const shift = (1 - shape.bend) * shape.centre * k;
  return { slotScale: k, depthScale: k * r, x: ox - dx * shift, y: oy - dy * shift };
}

/** The camera that fits the whole tree. */
export function fitAll(frame: Frame, shape: Shape): Camera {
  return fitRegion(frame, shape, { u0: 0, u1: shape.width, v0: 0, v1: Math.max(shape.depth, 1e-9) });
}

export function lerpCamera(a: Camera, b: Camera, t: number): Camera {
  return {
    slotScale: a.slotScale + (b.slotScale - a.slotScale) * t,
    depthScale: a.depthScale + (b.depthScale - a.depthScale) * t,
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}
