/** Canvas drawing for one frame of the view. */

import type { Projection } from '../layout/projection.js';
import type { Simplified } from '../model/simplify.js';
import type { Navigator } from '../nav/navigator.js';
import type { Frame } from './camera.js';
import { depthTicks } from './helpers.js';
import type { Theme } from './theme.js';

export interface Scene<T> {
  simplified: Simplified<T>;
  nav: Navigator<T>;
  /** Current (possibly animating) slot position of every node. */
  x: Float64Array;
  projection: Projection;
  /** Total slot width and reference depth the projection was built with. */
  width: number;
  depth: number;
  theme: Theme;
  clades: Int16Array;
  /** Snap grid spacing, drawn as faint depth lines; 0 for none. */
  snap: number;
  /** Node under the pointer, or -1. Its thread to the root is highlighted. */
  hover: number;
  label: (i: number) => string;
  /** Canvas size in CSS pixels, and the plot area inside it. */
  canvasWidth: number;
  canvasHeight: number;
  frame: Frame;
}

/** Below this bend the scene is drawn as a strip, with axes in the margin. */
const STRIP = 1e-6;
const LABEL_MIN_PX = 11;

export function drawScene<T>(c: CanvasRenderingContext2D, sc: Scene<T>): void {
  const { simplified: s, nav, x, projection: P, theme: th } = sc;
  const t = s.tree, strip = P.bend < STRIP;
  c.fillStyle = th.background;
  c.fillRect(0, 0, sc.canvasWidth, sc.canvasHeight);
  if (!t.size) return;

  const pt: [number, number] = [0, 0];
  const moveTo = (p: Path2D, u: number, v: number) => {
    P.point(u, v, pt);
    p.moveTo(pt[0], pt[1]);
  };
  const lineTo = (p: Path2D, u: number, v: number) => {
    P.point(u, v, pt);
    p.lineTo(pt[0], pt[1]);
  };
  // A constant-depth line from u0 to u1, sampled so it bends smoothly.
  const arcTo = (p: Path2D, v: number, u0: number, u1: number) => {
    const n = P.steps(u0, u1);
    for (let k = 1; k <= n; k++) lineTo(p, u0 + ((u1 - u0) * k) / n, v);
  };
  const isoLine = (p: Path2D, v: number) => {
    const gap = strip ? 0 : 0.5;
    moveTo(p, -gap, v);
    arcTo(p, v, -gap, sc.width + gap);
  };

  drawAxis(c, sc, isoLine);

  c.save();
  if (strip) {
    c.beginPath();
    c.rect(sc.frame.left - 8, sc.frame.top - 8, sc.frame.width + 16, sc.frame.height + 16);
    c.clip();
  }

  // Comb slabs: a tint over the depth window each comb masks.
  for (const comb of s.combs) {
    // A snapped fork that folds nothing is still a comb, but has no window to show.
    if (!comb.absorbed.length) continue;
    let u0 = Infinity, u1 = -Infinity;
    for (const k of comb.teeth) {
      u0 = Math.min(u0, x[k]!);
      u1 = Math.max(u1, x[k]!);
    }
    const p = new Path2D(), v0 = comb.top;
    moveTo(p, u0, v0);
    arcTo(p, v0, u0, u1);
    lineTo(p, u1, comb.bottom);
    arcTo(p, comb.bottom, u1, u0);
    p.closePath();
    c.fillStyle = th.edge;
    c.globalAlpha = Math.min(0.3, 0.07 + 0.022 * comb.absorbed.length);
    c.fill(p);
  }
  c.globalAlpha = 1;

  // Edges, grouped by colour and by whether they lie below the focus.
  const groups = new Map<number, Path2D>();
  const path = (k: number) => {
    let p = groups.get(k);
    if (!p) groups.set(k, (p = new Path2D()));
    return p;
  };
  const f = nav.focus, fy = nav.focusDistance, ord = s.ordering;
  for (let i = 0; i < t.size; i++) {
    if (!s.navigable(i)) continue;
    const below = ord.contains(f, i) && s.y[i]! >= fy - 1e-12 ? 1 : 0;
    const p = path((sc.clades[i]! + 1) * 2 + below), xi = x[i]!, ep = s.effParent[i]!;
    if (ep >= 0) {
      moveTo(p, xi, s.y[ep]!);
      lineTo(p, xi, s.y[i]!);
    }
    const ks = s.effChildren(i);
    if (ks.length > 1) {
      let u0 = Infinity, u1 = -Infinity;
      for (const k of ks) {
        u0 = Math.min(u0, x[k]!);
        u1 = Math.max(u1, x[k]!);
      }
      moveTo(p, u0, s.y[i]!);
      arcTo(p, s.y[i]!, u0, u1);
    }
  }
  c.lineCap = 'butt';
  c.lineJoin = 'round';
  for (const [k, p] of groups) {
    const clade = (k >> 1) - 1, em = k & 1;
    c.strokeStyle = clade >= 0 ? th.clades[clade % th.clades.length]! : th.edge;
    c.globalAlpha = em ? 1 : 0.42;
    c.lineWidth = em ? 1.6 : 1;
    c.stroke(p);
  }
  c.globalAlpha = 1;

  // The hovered node's thread to the root.
  if (sc.hover >= 0) {
    const p = new Path2D();
    let a = sc.hover;
    moveTo(p, x[a]!, s.y[a]!);
    for (let q = s.effParent[a]!; q >= 0; a = q, q = s.effParent[a]!) {
      lineTo(p, x[a]!, s.y[q]!);
      arcTo(p, s.y[q]!, x[a]!, x[q]!);
    }
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.strokeStyle = th.ink;
    c.globalAlpha = 0.55;
    c.lineWidth = 2;
    c.stroke(p);
    c.globalAlpha = 1;
  }

  // The sideways level: a dashed depth line, nudged below a fork so it reads as "the next level down".
  const ds = Math.abs(P.point(0, 1)[0] - P.point(0, 0)[0]) + Math.abs(P.point(0, 1)[1] - P.point(0, 0)[1]);
  const cutV = nav.cutDistance + (nav.cutBelow ? 5 / Math.max(ds, 1e-9) : 0);
  if (nav.sideways === 'cut') {
    const p = new Path2D();
    isoLine(p, cutV);
    c.setLineDash([4, 4]);
    c.strokeStyle = th.cut;
    c.lineWidth = 1;
    c.globalAlpha = 0.75;
    c.stroke(p);
    c.setLineDash([]);
    c.globalAlpha = 1;
  }

  // The spine: from its terminal up through the effective parents, with a stub above the root.
  const sp = nav.spine;
  if (sp >= 0) {
    const p = new Path2D();
    let a = sp;
    moveTo(p, x[a]!, s.y[a]!);
    for (let q = s.effParent[a]!; q >= 0; a = q, q = s.effParent[a]!) {
      lineTo(p, x[a]!, s.y[q]!);
      arcTo(p, s.y[q]!, x[a]!, x[q]!);
    }
    const o = P.outward(x[a]!);
    P.point(x[a]!, 0, pt);
    p.lineTo(pt[0] - o[0] * 18, pt[1] - o[1] * 18);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.strokeStyle = th.halo ?? th.spine;
    if (!th.halo) c.globalAlpha = 0.17;
    c.lineWidth = 10;
    c.stroke(p);
    c.globalAlpha = 1;
    c.strokeStyle = th.spine;
    c.lineWidth = 2.4;
    c.stroke(p);
  }

  // Neighbour markers on both axes, then the focus. Sideways neighbours sit
  // on the level line; the parent and child sit on the spine.
  if (f >= 0) {
    const marker = (n: number, v: number, colour: string) => {
      P.point(x[n]!, v, pt);
      c.fillStyle = th.background;
      c.strokeStyle = colour;
      c.lineWidth = 1.6;
      c.beginPath();
      c.arc(pt[0], pt[1], 4.5, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    };
    for (const n of [nav.prev, nav.next]) {
      if (n >= 0) marker(n, nav.sideways === 'cut' ? Math.min(cutV, s.y[n]!) : s.y[n]!, th.cut);
    }
    const up = nav.parentTarget, down = nav.childTarget;
    if (up >= 0) marker(up, s.y[up]!, th.spine);
    if (down >= 0) marker(down, s.y[down]!, th.spine);
    const fv = nav.sideways === 'cut' && nav.cutBelow && !nav.midBranch ? Math.min(cutV, s.y[f]!) : fy;
    P.point(x[f]!, fv, pt);
    c.fillStyle = th.background;
    c.strokeStyle = th.spine;
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(pt[0], pt[1], 7, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = th.spine;
    c.beginPath();
    c.arc(pt[0], pt[1], 2.6, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();

  drawLabels(c, sc);
}

function drawLabels<T>(c: CanvasRenderingContext2D, sc: Scene<T>): void {
  const { simplified: s, x, projection: P, theme: th, nav } = sc;
  const t = s.tree, pt: [number, number] = [0, 0], o: [number, number] = [0, 0];
  const W = sc.canvasWidth, H = sc.canvasHeight;
  const label = (i: number) => {
    P.point(x[i]!, s.y[i]!, pt);
    if (pt[0] < -80 || pt[0] > W + 80 || pt[1] < -80 || pt[1] > H + 80) return;
    P.outward(x[i]!, o);
    const a = Math.atan2(o[1], o[0]);
    c.save();
    c.translate(pt[0] + o[0] * 7, pt[1] + o[1] * 7);
    // Keep text upright: flip anything that would read right to left.
    if (Math.cos(a) < -1e-6) {
      c.rotate(a + Math.PI);
      c.textAlign = 'right';
    } else {
      c.rotate(a);
      c.textAlign = 'left';
    }
    c.fillText(sc.label(i), 0, 0);
    c.restore();
  };
  c.save();
  // In a strip, keep labels inside the plot along the leaf axis; they may run into the margin past the tips.
  if (P.bend < STRIP) {
    const fr = sc.frame, vertical = P.orientation === 'down' || P.orientation === 'up';
    c.beginPath();
    if (vertical) c.rect(fr.left - 8, 0, fr.width + 16, H);
    else c.rect(0, fr.top - 8, W, fr.height + 16);
    c.clip();
  }
  c.textBaseline = 'middle';
  // Arc length is exact at the reference depth, so the slot scale is the room each label has there.
  if (P.anglePerSlot === 0 ? slotPx(P) >= LABEL_MIN_PX : P.tipRadius * P.anglePerSlot >= LABEL_MIN_PX) {
    c.font = `10.5px ${th.monoFont}`;
    c.fillStyle = th.muted;
    for (const i of s.terminals) if (i !== nav.spine) label(i);
  }
  if (nav.spine >= 0) {
    c.font = `600 11px ${th.monoFont}`;
    c.fillStyle = th.spine;
    label(nav.spine);
  }
  c.restore();
}

function slotPx(P: Projection): number {
  const a = P.point(0, 0), b = P.point(1, 0);
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

// Depth axis: ticks in the margin for a strip, rings labelled along the spine when bent.
function drawAxis<T>(c: CanvasRenderingContext2D, sc: Scene<T>, isoLine: (p: Path2D, v: number) => void): void {
  const { projection: P, theme: th, frame: fr } = sc;
  const o = P.point(0, 0), one = P.point(0, 1);
  const pxPerUnit = Math.hypot(one[0] - o[0], one[1] - o[1]);
  const { values, digits } = depthTicks(0, sc.depth, pxPerUnit);
  c.font = `10.5px ${th.monoFont}`;
  c.lineWidth = 1;
  // The snap grid, where its lines are far enough apart to read.
  const grid: number[] = [];
  if (sc.snap > 0 && sc.snap * pxPerUnit >= 8) for (let v = sc.snap; v <= sc.depth + 1e-9; v += sc.snap) grid.push(v);
  if (P.bend < STRIP) {
    const vertical = P.orientation === 'down' || P.orientation === 'up';
    c.fillStyle = th.grid;
    c.globalAlpha = 0.6;
    for (const v of grid) {
      const q = P.point(0, v);
      if (vertical) c.fillRect(fr.left, Math.round(q[1]) - 0.5, fr.width, 1);
      else c.fillRect(Math.round(q[0]) - 0.5, fr.top, 1, fr.height);
    }
    c.globalAlpha = 1;
  } else if (grid.length) {
    c.strokeStyle = th.grid;
    c.globalAlpha = 0.6;
    const p = new Path2D();
    for (const v of grid) isoLine(p, v);
    c.stroke(p);
    c.globalAlpha = 1;
  }
  if (P.bend < STRIP) {
    const vertical = P.orientation === 'down' || P.orientation === 'up';
    c.textBaseline = vertical ? 'middle' : 'bottom';
    c.textAlign = vertical ? 'right' : 'center';
    for (const v of values) {
      const q = P.point(0, v);
      c.fillStyle = th.grid;
      if (vertical) {
        if (q[1] < fr.top - 1 || q[1] > fr.top + fr.height + 1) continue;
        c.fillRect(fr.left, Math.round(q[1]) - 0.5, fr.width, 1);
        c.fillStyle = th.muted;
        c.fillText(v.toFixed(digits), fr.left - 8, q[1]);
      } else {
        if (q[0] < fr.left - 1 || q[0] > fr.left + fr.width + 1) continue;
        c.fillRect(Math.round(q[0]) - 0.5, fr.top, 1, fr.height);
        c.fillStyle = th.muted;
        c.fillText(v.toFixed(digits), q[0], fr.top - 6);
      }
    }
    return;
  }
  c.strokeStyle = th.grid;
  for (const v of values) {
    if (v <= 0) continue;
    const p = new Path2D();
    isoLine(p, v);
    c.stroke(p);
  }
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  const centre = sc.nav.spine >= 0 ? sc.x[sc.nav.spine]! : 0;
  for (const v of values) {
    if (v <= 0) continue;
    const [px, py] = P.point(centre, v), text = v.toFixed(digits), w = c.measureText(text).width;
    // Offset across the spine so the label doesn't sit on the spine itself.
    const side = P.orientation === 'down' || P.orientation === 'up' ? [-(w / 2 + 10), 0] : [0, -10];
    c.fillStyle = th.background;
    c.globalAlpha = 0.85;
    c.fillRect(px + side[0]! - w / 2 - 3, py + side[1]! - 7, w + 6, 14);
    c.globalAlpha = 1;
    c.fillStyle = th.muted;
    c.fillText(text, px + side[0]!, py + side[1]!);
  }
}
