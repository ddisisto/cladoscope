/**
 * Projection from layout space (slot position u, distance from root v) to
 * screen pixels, for one continuous family of shapes: a straight strip at
 * bend 0, a closed circle at bend 1, and the strip wrapped part way round in
 * between. The same family works in each of four orientations.
 *
 * When bent, lines of constant depth become arcs around a common centre, and
 * every column of constant u becomes a straight radial line, so depth keeps
 * its scale everywhere. Arc length along the leaf axis is exact at the
 * reference `depth` (normally the deepest tip), where at bend 1 all slots plus
 * `seamGap` go exactly once round. The column at `centre` is the one line that
 * does not bend, so the spine stays straight and in place at every bend.
 *
 * Optional lens stretches (`warpU`, `warpV`) are applied to layout positions
 * first. The methods named `...Warped` work in stretched coordinates, where
 * the scales are exact.
 */

import { IDENTITY, type Warp } from './warp.js';

export type Orientation = 'down' | 'up' | 'right' | 'left';

export interface ProjectionParams {
  /** Which way depth grows on screen. `down` puts the root at the top. Defaults to `down`. */
  orientation?: Orientation;
  /** 0 is a straight strip, 1 a closed circle. Defaults to 0. */
  bend?: number;
  /** Pixels per slot unit along the leaf axis. */
  slotScale: number;
  /** Pixels per distance unit along the depth axis. */
  depthScale: number;
  /** Total slot width of the layout. */
  width: number;
  /** Distance at which arcs keep their length; normally the deepest tip. */
  depth: number;
  /** Slot position of the column that stays straight; normally the spine's. */
  centre: number;
  /** Screen position of the `centre` column at distance 0. */
  originX: number;
  originY: number;
  /** Empty slots where the two ends meet in a closed circle. Defaults to 1. */
  seamGap?: number;
  /** Lens stretch of slot positions, applied before projecting. Defaults to none. */
  warpU?: Warp;
  /** Lens stretch of distances, applied before projecting. Defaults to none. */
  warpV?: Warp;
  /**
   * Width in pixels to open along the `centre` column: everything on either
   * side moves half of it away, so the column becomes a band of constant
   * width at every bend. Defaults to 0.
   */
  spineGap?: number;
}

/** Below this bend the shape is treated as exactly straight. */
const FLAT = 1e-9;
/** Largest angle, in radians, between samples when drawing a bent constant-depth line. */
const MAX_STEP = 0.04;

export class Projection {
  readonly orientation: Orientation;
  readonly bend: number;
  /** Radius in pixels of the arc through the reference depth; Infinity when straight. */
  readonly tipRadius: number;
  /** Radius in pixels of the arc through the root; Infinity when straight. */
  readonly rootRadius: number;
  /** Radians per slot unit; 0 when straight. */
  readonly anglePerSlot: number;
  /** Pixels per stretched slot unit at the reference depth, and per stretched distance unit. */
  readonly slotScale: number;
  readonly depthScale: number;
  readonly warpU: Warp;
  readonly warpV: Warp;
  /** Width in pixels of the band opened along the centre column. */
  readonly spineGap: number;
  /** Stretched slot position of the column that stays straight. */
  readonly centreWarped: number;
  private readonly p: Required<ProjectionParams>;
  /** The straight column's stretched slot position. */
  private readonly c: number;

  constructor(params: ProjectionParams) {
    this.p = { orientation: 'down', bend: 0, seamGap: 1, warpU: IDENTITY, warpV: IDENTITY, spineGap: 0, ...params };
    this.spineGap = Math.max(0, this.p.spineGap);
    this.warpU = this.p.warpU;
    this.warpV = this.p.warpV;
    this.c = this.warpU.map(this.p.centre);
    this.centreWarped = this.c;
    const { bend, slotScale, depthScale, width, depth, seamGap } = this.p;
    if (!(bend >= 0 && bend <= 1)) throw new Error(`Bend must be between 0 and 1, got ${bend}`);
    this.orientation = this.p.orientation;
    this.bend = bend;
    this.slotScale = slotScale;
    this.depthScale = depthScale;
    if (bend < FLAT) {
      this.tipRadius = this.rootRadius = Infinity;
      this.anglePerSlot = 0;
    } else {
      this.tipRadius = ((width + seamGap) * slotScale) / (2 * Math.PI * bend);
      this.rootRadius = this.tipRadius - depth * depthScale;
      this.anglePerSlot = slotScale / this.tipRadius;
    }
  }

  /** False when the root arc's radius is negative: the depth scale is too large for this bend, and the shape folds over its centre. */
  get valid(): boolean {
    return this.rootRadius >= 0;
  }

  // Map a vector in the local frame (a along the leaf axis, d along depth) to screen axes.
  private orient(a: number, d: number, out: [number, number]): [number, number] {
    switch (this.orientation) {
      case 'down': out[0] = a; out[1] = d; break;
      case 'up': out[0] = a; out[1] = -d; break;
      case 'right': out[0] = d; out[1] = a; break;
      case 'left': out[0] = -d; out[1] = a; break;
    }
    return out;
  }

  /** Screen position of slot position `u` at distance `v`. Pass `out` to avoid allocating. */
  point(u: number, v: number, out: [number, number] = [0, 0]): [number, number] {
    return this.pointWarped(this.warpU.map(u), this.warpV.map(v), out);
  }

  /** Screen position of a stretched slot position and distance. */
  pointWarped(u: number, v: number, out: [number, number] = [0, 0]): [number, number] {
    const { slotScale, depthScale, originX, originY } = this.p, centre = this.c;
    let a: number, d: number;
    if (this.bend < FLAT) {
      a = (u - centre) * slotScale;
      d = v * depthScale;
    } else {
      const phi = (u - centre) * this.anglePerSlot, s = Math.sin(phi / 2);
      a = (this.rootRadius + v * depthScale) * Math.sin(phi);
      // Same as r·cos(phi) − rootRadius, written to stay accurate when the radius is huge.
      d = v * depthScale * Math.cos(phi) - 2 * this.rootRadius * s * s;
    }
    // Each side of the centre column moves half the band away from it.
    if (this.spineGap) a += u < centre ? -this.spineGap / 2 : u > centre ? this.spineGap / 2 : 0;
    this.orient(a, d, out);
    out[0] += originX;
    out[1] += originY;
    return out;
  }

  /**
   * Slot position and distance at a screen point: the inverse of `point`.
   * When bent, the slot position is the one within half a turn of the
   * centre column; a closed circle also reaches it a whole turn
   * (`2π / anglePerSlot` slots) either side.
   */
  invert(x: number, y: number, out: [number, number] = [0, 0]): [number, number] {
    this.invertWarped(x, y, out);
    out[0] = this.warpU.unmap(out[0]);
    out[1] = this.warpV.unmap(out[1]);
    return out;
  }

  /** Stretched slot position and distance at a screen point: the inverse of `pointWarped`. */
  invertWarped(x: number, y: number, out: [number, number] = [0, 0]): [number, number] {
    const { originX, originY } = this.p, centre = this.c;
    const sx = x - originX, sy = y - originY;
    let a: number, d: number;
    switch (this.orientation) {
      case 'down': a = sx; d = sy; break;
      case 'up': a = sx; d = -sy; break;
      case 'right': a = sy; d = sx; break;
      case 'left': a = sy; d = -sx; break;
    }
    // Close the band: a point inside it is on the centre column.
    const half = this.spineGap / 2;
    if (half) a = a > half ? a - half : a < -half ? a + half : 0;
    if (this.bend < FLAT) {
      out[0] = centre + a / this.slotScale;
      out[1] = d / this.depthScale;
    } else {
      const dc = d + this.rootRadius;
      out[0] = centre + Math.atan2(a, dc) / this.anglePerSlot;
      out[1] = (Math.hypot(a, dc) - this.rootRadius) / this.depthScale;
    }
    return out;
  }

  /** Pixels per stretched slot unit at stretched distance `v`: the room a slot has across the depth axis there. */
  slotPixelsWarped(v: number): number {
    return this.bend < FLAT ? this.slotScale : Math.max(0, this.rootRadius + v * this.depthScale) * this.anglePerSlot;
  }

  /** Unit vector pointing towards greater depth at slot position `u`, for placing labels outward. */
  outward(u: number, out: [number, number] = [0, 0]): [number, number] {
    if (this.bend < FLAT) return this.orient(0, 1, out);
    const phi = (this.warpU.map(u) - this.c) * this.anglePerSlot;
    return this.orient(Math.sin(phi), Math.cos(phi), out);
  }

  /** Number of straight pieces needed to draw a constant-depth line from `u0` to `u1` smoothly. */
  steps(u0: number, u1: number): number {
    return this.stepsWarped(this.warpU.map(u0), this.warpU.map(u1));
  }

  /** Number of straight pieces for a constant-depth line between two stretched slot positions. */
  stepsWarped(u0: number, u1: number): number {
    return this.bend < FLAT ? 1 : Math.max(1, Math.ceil((Math.abs(u1 - u0) * this.anglePerSlot) / MAX_STEP));
  }
}

/**
 * Depth scale that makes a bend-1 circle round with a hole in the middle:
 * the root arc gets `hole` of the tip radius. The POC used a hole of 0.06.
 */
export function circleDepthScale(slotScale: number, width: number, depth: number, hole = 0.06, seamGap = 1): number {
  const tip = ((width + seamGap) * slotScale) / (2 * Math.PI);
  return ((1 - hole) * tip) / Math.max(depth, Number.MIN_VALUE);
}
