/** Canvas drawing for one frame of the view. */

import type { Projection } from '../layout/projection.js';
import type { Simplified } from '../model/simplify.js';
import type { Navigator } from '../nav/navigator.js';
import type { Frame } from './camera.js';
import type { DrawOptions, LabelStyle } from './types.js';
import { BESIDE, BRANCH, ON, placeAt, sideOf, TIP, type Placement } from './place.js';
import { depthTicks, gridTicks } from './helpers.js';
import { laneOf, type Lane } from './lane.js';
import { mixColours, type Theme } from './theme.js';

/** Decibels below the volume over which a folded fork's haze fades to faint. */
const HAZE_RANGE = 30;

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
  /**
   * Whether clades colour the branches (`colourClades`): then the hue carries the data, and the
   * spine and the ghost are marked by weight and halo in their branches' own colours, not the accent.
   */
  hued?: boolean;
  /** Grid spacing for the depth lines and labels; 0 for automatic round-number ticks. */
  grid: number;
  /** What to draw. */
  draw: DrawOptions;
  /** Depth tips' lanes run on to, or undefined for their own. */
  reach: number | undefined;
  /** Node under the pointer, or -1. Its thread to the root is highlighted, from where a click would put the focus, ringed. */
  hover: number;
  /** Where on the hovered node a click would put the focus, as a depth. */
  hoverAt?: number;
  /** The spine end the pointer proposes, or -1: drawn as a spine of its own, with the live spine dimmed. */
  ghost?: number;
  /** What each folded node hides, in dB (see `hiddenLevels`), and the cut's volume: drawn as a haze. */
  haze?: Float64Array | null;
  volume?: number;
  /** The last spine, fading out after a change. */
  fading?: { spine: number; alpha: number } | null;
  /**
   * How present the view is, 0 to 1: 1 for the page's active element, whose spine is drawn in the
   * spine colour; 0 for the past, drawn like the ghost but dimmer. Defaults to 1.
   */
  presence?: number;
  /** What text is haloed with, never see-through (see `backdropColour`). Defaults to the background. */
  backdrop?: string;
  /** The view's title, drawn in the top-left corner, or null for none. */
  title?: string | null;
  /**
   * Folded to its title: only the title is drawn, after the focus ring. `preview`: folded but
   * popped up, the tree drawn below and the focus ring still at the title.
   */
  folded?: boolean | 'preview';
  /** How far a title on a stem still has to slide from its place folded or open to the other's: 1 there, 0 landed. */
  slide?: number;
  /** Whether a folded view holds a thread to follow (its spine runs past the root): its ring's dot is filled. */
  held?: boolean;
  /** A folded view's labels down its spine, below the root: its title rolls up through them. */
  foldPath?: string[];
  /** The root's stem, as a distance before it: the spine runs on along it, in place of a short stub. */
  stemLength?: number;
  /**
   * A stem that doesn't run across, in pixels (0 for an unstemmed root), turned to lie under the
   * title at the top-left in place of the stub, with a construction line on to the root; unset or
   * null for none.
   */
  underline?: number | null;
  /**
   * The root's stem as drawn: the spine on screen before its first real fork, when it runs across
   * (left to right or back), from the canvas's edge to the fork. The title sits on it when it fits.
   * `skewer`: the spine runs straight from the root (its ring ending at `x0`) to `value` at its tip
   * (`x1`), and the title rolls up into that label (node `end`'s: the run's, or the ghost's), skewered
   * by the line, round the focus `ring`.
   */
  stem?: { x0: number; x1: number; y: number; gap: number; skewer?: boolean; value?: string; end?: number; ring?: number } | null;
  /** Whether the title may fall back to the top-left corner, where it has a row of its own. */
  titleTop?: boolean;
  /** The title's size in CSS pixels. Defaults to 10.5. */
  titleSize?: number;
  /** Drawing's own: where the title went, on `drawScene`'s working copy, which returns it. */
  titleBox?: Box | null;
  /** Filled with every label drawn and its box on screen, in drawing order, for hit-testing: a label is its node's target. */
  labelBoxes?: LabelBox[];
  /** Leaves a click runs rather than lands on (actions, see `activate`): no ring where it would land. Null for none. */
  runs?: ((i: number) => boolean) | null;
  /** The action last run, and how far the pulse round its lane has gone, 0 to 1. */
  pulse?: { node: number; t: number } | null;
  label: (i: number) => string;
  /** For a folded fork, the path down to its remembered end that its label runs on along (see `draw.rollUp`), or null for none. */
  rollUp?: ((i: number) => readonly number[] | null) | null;
  /** Nodes the pointer has passed, oldest first, and how strongly each label still shows (see `trails`). */
  trail?: readonly { node: number; alpha: number }[];
  /**
   * The label pointed at, with the ghost on: drawn on top at the pointer's depth `at` along its
   * branch, beside the line, rather than in its own place, which stays its target (a box, unpainted).
   */
  pointed?: { node: number; at: number } | null;
  /** Pixels a tip label may take past its tip before it's cut short. */
  labelRoom?: number;
  /** Text along a node's branch, or null for none. */
  branchLabel: ((i: number) => string | null | undefined) | null;
  /** A node's label's style over its kind's usual (see `labelStyle`), or null for none. */
  labelStyle?: ((i: number) => LabelStyle | null | undefined) | null;
  /** Start of each terminal's slot by display position, and the total width, for the room in each lane. */
  slotStart: Float64Array;
  /** Canvas size in CSS pixels, and the plot area inside it. */
  canvasWidth: number;
  canvasHeight: number;
  frame: Frame;
}

/** Below this bend the scene is drawn as a strip, with axes in the margin. */
const STRIP = 1e-6;
const LABEL_MIN_PX = 11;

/** A box on screen, in CSS pixels. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Draw a scene, returning the title's box on screen (for hit-testing), or null where none was drawn. */
export function drawScene<T>(c: CanvasRenderingContext2D, scene: Scene<T>): Box | null {
  const presence = scene.presence ?? 1;
  // A working copy, which the drawing measures the title into. The past: everything drawn in the
  // spine colour is drawn in ink instead, dimmer than the ghost.
  const sc: Scene<T> = { ...scene, titleBox: null, ...(presence < 1 ? { theme: pastTheme(c, scene.theme, presence) } : {}) };
  if (scene.folded) {
    if (scene.folded === 'preview') drawTree(c, sc);
    else {
      c.clearRect(0, 0, sc.canvasWidth, sc.canvasHeight);
      c.fillStyle = sc.theme.background;
      c.fillRect(0, 0, sc.canvasWidth, sc.canvasHeight);
    }
    if (scene.stem && scene.title) drawFoldedStem(c, sc, scene.stem, scene.title, presence);
    else {
      const px = scene.titleSize ?? 10.5;
      drawLabelRing(c, sc, TITLE_INSET + 4, TITLE_INSET + px / 2);
      if (scene.title) drawTitle(c, sc, foldedTitle(c, scene, scene.title, sc.canvasWidth - TITLE_INSET * 2 - FOLDED_RING_ROOM), presence, FOLDED_RING_ROOM);
      // Its stem turned under it, as open; the connection to the tree only while the tree shows.
      if (scene.underline != null && sc.titleBox) drawUnderline(c, sc, sc.titleBox, scene.underline, scene.folded === 'preview');
    }
  } else {
    drawTree(c, sc);
    if (scene.title && !drawStemTitle(c, sc, scene.title, presence) && scene.titleTop !== false) {
      drawTitle(c, sc, scene.title, presence);
      if (scene.underline != null && sc.titleBox) drawUnderline(c, sc, sc.titleBox, scene.underline, true);
    }
  }
  return sc.titleBox ?? null;
}

function pastTheme(c: CanvasRenderingContext2D, th: Theme, presence: number): Theme {
  const { halo: _halo, ...rest } = th, t = 1 - presence;
  return { ...rest, spine: mixColours(c, th.spine, th.ink, t, 1 - 0.6 * t) };
}

/** Where a view's title sits: inset from the canvas's top-left corner. */
export const TITLE_INSET = 8;

/**
 * A folded view's title rolled up through the labels down its spine: `Main view · Layout · Bend ·
 * 0.70`. Too wide for `room`, the steps nearest the root drop first, marked once with an ellipsis;
 * the title and the end stay.
 */
export function rollUpTitle(title: string, path: readonly string[], width: (text: string) => number, room: number): string {
  const steps = path.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  for (let drop = 0; drop < steps.length; drop++) {
    const text = [title, ...(drop ? ['…'] : []), ...steps.slice(drop)].join(' · ');
    if (width(text) <= room) return text;
  }
  return steps.length ? [title, ...(steps.length > 1 ? ['…'] : []), steps[steps.length - 1]!].join(' · ') : title;
}

/** Room before a folded view's title for its focus ring. */
const FOLDED_RING_ROOM = 14;

// A folded view's title, rolled up through its spine to fit `room`.
function foldedTitle<T>(c: CanvasRenderingContext2D, sc: Scene<T>, title: string, room: number): string {
  c.font = `600 ${sc.titleSize ?? 10.5}px ${sc.theme.font}`;
  const width = (t: string) => c.measureText(t).width;
  return rollUpTitle(title, sc.foldPath ?? [], width, room);
}

// A folded view's focus ring, where the title starts, since the title is the root and the tree
// below it is folded away: its dot filled if there's a thread to follow, hollow if not.
function drawLabelRing<T>(c: CanvasRenderingContext2D, sc: Scene<T>, x: number, y: number, alpha = 1): void {
  const th = sc.theme, held = !!sc.held;
  c.save();
  c.globalAlpha = alpha;
  c.fillStyle = th.background;
  c.strokeStyle = th.spine;
  c.lineWidth = 2;
  c.beginPath();
  c.arc(x, y, 4.5, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  if (held) {
    c.fillStyle = th.spine;
    c.beginPath();
    c.arc(x, y, 1.8, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

function drawTitle<T>(c: CanvasRenderingContext2D, sc: Scene<T>, text: string, presence: number, indent = 0): void {
  const th = sc.theme;
  c.save();
  const px = sc.titleSize ?? 10.5;
  c.font = `600 ${px}px ${th.font}`;
  c.textAlign = 'left';
  c.textBaseline = 'top';
  const w = c.measureText(text).width, x = TITLE_INSET + indent, y = TITLE_INSET;
  // Haloed, since it sits over whatever the tree draws there.
  c.lineJoin = 'round';
  c.lineWidth = 3;
  c.strokeStyle = sc.backdrop ?? th.background;
  c.strokeText(text, x, y);
  c.fillStyle = mixColours(c, th.muted, th.ink, presence);
  c.fillText(text, x, y);
  c.restore();
  // A folded view's ring is part of its title.
  if (sc.titleBox !== undefined) sc.titleBox = { x0: x - 4 - indent, y0: y - 4, x1: x + w + 4, y1: y + px + 4 };
}

// Folded on a stem that runs across: the label lies over the line, not above it, the ring at its
// start and the title rolled up after it from the left, skewered or not, the line running on under
// it to the first fork.
// Where a title on a stem sits folded, from where it sits open: past the ring, and down onto the
// line from just above it.
function foldShift(s: { x0: number; x1: number; gap: number }, px: number): { dx: number; dy: number } {
  return { dx: FOLDED_RING_ROOM * (s.x1 >= s.x0 ? 1 : -1), dy: s.gap / 2 + 3 + px / 2 };
}

function drawFoldedStem<T>(c: CanvasRenderingContext2D, sc: Scene<T>, s: NonNullable<Scene<T>['stem']>, title: string, presence: number): void {
  const th = sc.theme, px = sc.titleSize ?? 10.5, d = s.x1 >= s.x0 ? 1 : -1, W = sc.canvasWidth;
  // Folded, the line is a lane of its own: it starts on the page's gutter, where a title at the
  // top-left does, whatever its root's place, so folded rows read as one column of rings.
  const start = d > 0 ? TITLE_INSET : W - TITLE_INSET, ring = start + 4 * d;
  c.save();
  c.strokeStyle = th.spine;
  c.lineCap = 'round';
  c.lineWidth = 2 * (sc.draw.weight ?? 1);
  c.beginPath();
  c.moveTo(start, s.y);
  c.lineTo(s.x1, s.y);
  c.stroke();
  c.restore();
  const e = sc.slide ?? 0;
  drawLabelRing(c, sc, ring, s.y, 1 - e);
  // Rolled up into the room past the ring, towards the canvas's edge the stem runs to.
  const x = ring + (FOLDED_RING_ROOM - 4) * d, room = d > 0 ? W - TITLE_INSET - x : x - TITLE_INSET;
  const text = foldedTitle(c, sc, title, room), w = c.measureText(text).width, x0 = d > 0 ? x : x - w;
  // Sliding down onto the line from its open place, as it folds.
  const shift = foldShift(s, px), tx = x0 - e * shift.dx, ty = s.y - e * shift.dy;
  c.save();
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.lineWidth = 5;
  c.strokeStyle = sc.backdrop ?? th.background;
  c.strokeText(text, tx, ty);
  c.fillStyle = mixColours(c, th.muted, th.ink, presence);
  c.fillText(text, tx, ty);
  c.restore();
  if (sc.titleBox !== undefined) sc.titleBox = { x0: Math.min(ring - 6, x0 - 4), y0: s.y - px / 2 - 4, x1: Math.max(ring + 6, x0 + w + 4), y1: s.y + px / 2 + 4 };
}

/** The radius of a turned stem's bend into the root, at most. */
const BEND_PX = 6;

// A stem that doesn't run across, turned to lie under the title, as a stem that runs across lies
// under its title: solid for its length from the title's start, then, with `connect`, on to the
// root, dashed and dimmer, since that stretch isn't length, only the connection to the tree it
// heads. It turns once, to arrive along the depth axis: across and then down into an upright
// spine's root, down and then in to one that opens sideways.
function drawUnderline<T>(c: CanvasRenderingContext2D, sc: Scene<T>, b: { x0: number; y1: number }, px: number, connect: boolean): void {
  const s = sc.simplified;
  if (s.root < 0) return;
  const [rx, ry] = sc.projection.point(sc.x[s.root]!, 0), x = b.x0 + 4, y = b.y1 - 2, d = rx >= x ? 1 : -1;
  const [ox] = sc.projection.outward(sc.x[s.root]!), sideways = Math.abs(ox) > 0.5;
  // Upright, the solid stretch stops short of the bend; sideways, the line leaves it going down.
  const solid = sideways ? px : Math.min(px, Math.max(0, Math.abs(rx - x) - BEND_PX)) || px;
  c.save();
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = sc.theme.spine;
  c.lineWidth = 2.4 * (sc.draw.weight ?? 1);
  if (connect && ry > y + 2) {
    // A construction line: a hairline in square-ended dashes, faint.
    c.save();
    c.setLineDash([5, 3]);
    c.lineCap = 'butt';
    c.lineWidth = 1;
    c.globalAlpha = 0.4;
    c.beginPath();
    const x1 = x + d * solid;
    c.moveTo(x1, y);
    if (sideways) {
      const r = Math.min(BEND_PX, Math.abs(ry - y) / 2, Math.abs(rx - x1) / 2);
      c.lineTo(x1, ry - r);
      c.arcTo(x1, ry, x1 + d * r, ry, r);
    } else {
      const r = Math.min(BEND_PX, (ry - y) / 2, Math.abs(rx - x1) / 2);
      c.lineTo(rx - d * r, y);
      c.arcTo(rx, y, rx, y + r, r);
    }
    c.lineTo(rx, ry);
    c.stroke();
    c.restore();
  }
  if (solid > 0) {
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + d * solid, y);
    c.stroke();
  }
  c.restore();
}

/** Room a title on the stem leaves before the root's ring, in CSS pixels. */
const STEM_RING_ROOM = 10;

// The title on the root's stem, just above the line, which underlines it; false if it doesn't fit.
function drawStemTitle<T>(c: CanvasRenderingContext2D, sc: Scene<T>, text: string, presence: number): boolean {
  const s = sc.stem, th = sc.theme;
  if (!s) return false;
  const px = sc.titleSize ?? 10.5;
  c.save();
  c.font = `600 ${px}px ${th.font}`;
  if (s.skewer && s.value !== undefined) {
    c.restore();
    drawSkewered(c, sc, s, text, s.value, presence);
    return true;
  }
  // From the stem's start, just above the line, which underlines it, as an upright stem turned does.
  const w = c.measureText(text).width, e = sc.slide ?? 0, shift = foldShift(s, px);
  // Short of the root's ring, or not at all: a stem scaled short leaves the title its row at the top-left.
  if (w + STEM_RING_ROOM > Math.abs(s.x1 - s.x0)) {
    c.restore();
    return false;
  }
  // Rising from its folded place on the line, as it unfolds.
  const x = (s.x1 >= s.x0 ? s.x0 : s.x0 - w) + e * shift.dx, y = s.y - s.gap / 2 - 3 + e * shift.dy;
  c.textAlign = 'left';
  c.textBaseline = 'bottom';
  c.lineJoin = 'round';
  c.lineWidth = 3;
  c.strokeStyle = sc.backdrop ?? th.background;
  c.strokeText(text, x, y);
  c.fillStyle = mixColours(c, th.muted, th.ink, presence);
  c.fillText(text, x, y);
  c.restore();
  if (sc.titleBox !== undefined) sc.titleBox = { x0: x - 4, y0: y - px - 4, x1: x + w + 4, y1: s.y + s.gap / 2 + 4 };
  return true;
}

/** The gap between a tip and its label, and round a focus ring, in CSS pixels. */
const TIP_GAP = 7;
const RING_GAP = 9;

// A spine straight from the root to a value: one label on the line, the title rolled up into the
// value's from the right (`Bend · circle`), the title dropping first where there's no room. It ends
// where the value's label would (past the tip, or pulled back to end inside the canvas), and keeps
// clear of the focus ring: past it if it fits there, else before it.
function drawSkewered<T>(c: CanvasRenderingContext2D, sc: Scene<T>, s: NonNullable<Scene<T>['stem']>, title: string, value: string, presence: number): void {
  const th = sc.theme, px = sc.titleSize ?? 10.5, d = s.x1 >= s.x0 ? 1 : -1, W = sc.canvasWidth;
  const titleFont = `600 ${px}px ${th.font}`, valueFont = `600 11px ${th.monoFont}`;
  const width = (t: string, f: string) => ((c.font = f), c.measureText(t).width);
  const wv = width(value, valueFont), sep = ' · ';
  // Positions along the spine's direction, so one rule serves both ways.
  const at = (x: number) => d * x, end = Math.min(at(s.x1) + TIP_GAP + wv, d > 0 ? W - 4 : -4), start = at(s.x0);
  const spans = s.ring === undefined ? [[start, end]] : [[at(s.ring) + RING_GAP, end], [start, Math.min(end, at(s.ring) - RING_GAP)]];
  const prefixes = [title + sep, '…' + sep, ''];
  let pick: { b: number; prefix: string; split?: number } | null = null;
  // The focus ring between them where both fit either side of it, as a roll-up's markers are:
  // `Bend ◉ circle` (opening rightwards; leftwards the label stays whole).
  if (d > 0 && s.ring !== undefined && end - wv >= at(s.ring) + RING_GAP && at(s.ring) - RING_GAP - start >= width(title, titleFont)) pick = { b: end, prefix: title, split: at(s.ring) - RING_GAP };
  for (const prefix of pick ? [] : prefixes) {
    const w = width(prefix, titleFont) + wv;
    const span = spans.find(([a, b]) => b! - a! >= w);
    if (span) {
      pick = { b: span[1]!, prefix };
      break;
    }
  }
  pick ??= { b: spans[0]![1]!, prefix: '' };
  const wp = width(pick.prefix, titleFont), y = s.y + px / 2 - 1;
  // Back to the canvas: the value ends the label in reading order, the tip side.
  const right = d > 0 ? pick.b : -pick.b + wp + wv, xValue = right - wv;
  const xTitle = pick.split === undefined ? xValue - wp : pick.split - wp;
  c.save();
  c.textAlign = 'left';
  c.textBaseline = 'bottom';
  c.lineJoin = 'round';
  c.lineWidth = 5;
  c.strokeStyle = sc.backdrop ?? th.background;
  for (const [text, x, font, colour] of [[pick.prefix, xTitle, titleFont, mixColours(c, th.muted, th.ink, presence)], [value, xValue, valueFont, th.spine]] as const) {
    if (!text) continue;
    c.font = font;
    c.strokeText(text, x, y);
    c.fillStyle = colour;
    c.fillText(text, x, y);
  }
  c.restore();
  // The title's part is the target: a press there is a press on the title, the value stays a value.
  if (sc.titleBox !== undefined && pick.prefix) sc.titleBox = { x0: xTitle - 4, y0: y - px - 4, x1: (pick.split === undefined ? right : xTitle + wp) + 4, y1: y + 4 };
}

function drawTree<T>(c: CanvasRenderingContext2D, sc: Scene<T>): void {
  const { simplified: s, nav, x, projection: P, theme: th } = sc;
  const t = s.tree, strip = P.bend < STRIP;
  // Cleared first, so a transparent background shows the page behind.
  c.clearRect(0, 0, sc.canvasWidth, sc.canvasHeight);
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
  // A constant-depth line from u0 to u1, sampled evenly in stretched space so it bends smoothly through a lens.
  const arcTo = (p: Path2D, v: number, u0: number, u1: number) => {
    const w = P.warpV.map(v), c = P.centreWarped;
    const run = (a: number, b: number) => {
      const n = P.stepsWarped(a, b);
      for (let k = 1; k <= n; k++) {
        P.pointWarped(a + ((b - a) * k) / n, w, pt);
        p.lineTo(pt[0], pt[1]);
      }
    };
    const a = P.warpU.map(u0), b = P.warpU.map(u1);
    // An open spine band is left clear: a line meeting or crossing it stops at its near edge.
    if (P.spineGap && Math.min(a, b) <= c && c <= Math.max(a, b) && a !== b) {
      const e = 1e-9 * (1 + Math.abs(c)), toward = (from: number) => (from < c ? c - e : c + e);
      if (a !== c) run(a, toward(a));
      if (b !== c) {
        P.pointWarped(toward(b), w, pt);
        p.moveTo(pt[0], pt[1]);
        run(toward(b), b);
      }
    } else run(a, b);
  };
  // Screen points on the band's two edges at depth v.
  const bandEdges = (v: number): [[number, number], [number, number]] => {
    const c = P.centreWarped, e = 1e-9 * (1 + Math.abs(c)), w = P.warpV.map(v);
    return [P.pointWarped(c - e, w), P.pointWarped(c + e, w)];
  };
  const band = P.spineGap > 0 && nav.run >= 0, ghost = sc.ghost ?? -1;
  // Inside the band: the live spine's nodes, less those the pointer's spine has pulled away.
  const inBand = (i: number) => band && s.ordering.contains(i, nav.run) && !(ghost >= 0 && s.ordering.contains(i, ghost));
  const draw = sc.draw;
  const isoLine = (p: Path2D, v: number) => {
    const gap = strip ? 0 : 0.5;
    moveTo(p, -gap, v);
    arcTo(p, v, -gap, sc.width + gap);
  };

  if (draw.axis !== false) drawAxis(c, sc, isoLine);

  c.save();
  if (strip) {
    // Lanes reaching on past the deepest tip run into the margin, where tip labels are: then the
    // tree is clipped only along the leaf axis, as labels are.
    const fr = sc.frame, vertical = P.orientation === 'down' || P.orientation === 'up', margin = sc.reach !== undefined && sc.reach > sc.depth;
    c.beginPath();
    if (!margin) c.rect(fr.left - 8, fr.top - 8, fr.width + 16, fr.height + 16);
    else if (vertical) c.rect(fr.left - 8, 0, fr.width + 16, sc.canvasHeight);
    else c.rect(0, fr.top - 8, sc.canvasWidth, fr.height + 16);
    c.clip();
  }

  // Comb slabs: a tint over each comb's depth window, where the forks it folds (and its own head,
  // when snapped) really are. Deeper tint for more folded forks.
  for (const comb of s.combs) {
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

  // Lanes as boxes, grouped by fill so a big tree is a few fills; edged in the background colour so they read as tiles.
  const f = nav.focus, fy = nav.focusDistance, ord = s.ordering, lanesMode = draw.lanes ?? 'none';
  const weight = draw.weight ?? 1;
  // What's in play from the focus stands out: what lies below it, or from a depth tip, its fork's
  // branches that cross the focus's depth (where sideways steps go); and what lies below the pointer.
  const from = s.terminal[f] && s.effParent[f]! >= 0 ? s.effParent[f]! : f;
  const inPlay = (i: number) => (ord.contains(from, i) && s.y[i]! >= fy - 1e-12) || (sc.hover >= 0 && ord.contains(sc.hover, i));
  if (lanesMode !== 'none') {
    const fills = new Map<string, Path2D>(), edges = new Path2D();
    let hovered: Path2D | null = null, pulsed: Path2D | null = null;
    // A constant-depth edge of a box, across the band rather than stopping at it.
    const across = (p: Path2D, v: number, u0: number, u1: number) => {
      const w = P.warpV.map(v), c = P.centreWarped, a = P.warpU.map(u0), b = P.warpU.map(u1);
      const run = (from: number, to: number) => {
        const n = P.stepsWarped(from, to);
        for (let k = 1; k <= n; k++) {
          P.pointWarped(from + ((to - from) * k) / n, w, pt);
          p.lineTo(pt[0], pt[1]);
        }
      };
      if (P.spineGap && (a - c) * (b - c) < 0) {
        run(a, c);
        run(c, b);
      } else run(a, b);
    };
    const n = s.terminals.length;
    const boxInto = (box: Path2D, u0: number, u1: number, v0: number, v1: number) => {
      moveTo(box, u0, v0);
      across(box, v0, u0, u1);
      lineTo(box, u1, v1);
      across(box, v1, u1, u0);
      // Closed by a line rather than closePath, which gets slow in a path holding thousands of boxes in Chrome.
      lineTo(box, u0, v0);
    };
    for (let i = 0; i < t.size; i++) {
      const ep = s.effParent[i]!;
      if (ep < 0 || !s.navigable(i)) continue;
      const hiK = s.termHi[i]! + 1, u0 = sc.slotStart[s.termLo[i]!]!, u1 = hiK < n ? sc.slotStart[hiK]! : sc.width;
      const v0 = s.y[ep]!, v1 = sc.reach !== undefined && s.terminal[i] ? Math.max(sc.reach, s.y[i]!) : s.y[i]!;
      if (v1 <= v0) continue;
      if (i === sc.hover) boxInto((hovered = new Path2D()), u0, u1, v0, v1);
      if (i === sc.pulse?.node && sc.pulse.t < 1) boxInto((pulsed = new Path2D()), u0, u1, v0, v1);
      if (lanesMode !== 'fill') {
        boxInto(edges, u0, u1, v0, v1);
        continue;
      }
      // The spine's lanes in its colour (their own where clades are coloured); the run's below in their own, as in play.
      const spineward = f >= 0 && ord.contains(i, f), below = inPlay(i) || (nav.run >= 0 && ord.contains(i, nav.run));
      const colour = spineward && !sc.hued ? th.spine : sc.clades[i]! >= 0 ? th.clades[sc.clades[i]! % th.clades.length]! : th.edge;
      const key = `${colour}|${i === f ? 0.42 : spineward ? 0.16 : below ? 0.3 : 0.14}`;
      let p = fills.get(key);
      if (!p) fills.set(key, (p = new Path2D()));
      boxInto(p, u0, u1, v0, v1);
    }
    for (const [key, p] of fills) {
      const [colour, alpha] = key.split('|');
      c.fillStyle = colour!;
      c.globalAlpha = +alpha!;
      c.fill(p);
    }
    c.lineWidth = 1;
    c.lineJoin = 'miter';
    if (lanesMode === 'fill') {
      // Edged in the background colour, so the boxes read as tiles.
      c.globalAlpha = 1;
      c.strokeStyle = th.background;
      for (const p of fills.values()) c.stroke(p);
    } else {
      c.globalAlpha = 0.6;
      c.strokeStyle = th.edge;
      c.stroke(edges);
    }
    c.globalAlpha = 1;
    if (hovered) {
      c.strokeStyle = th.ink;
      c.globalAlpha = 0.6;
      c.lineWidth = 1.5;
      c.stroke(hovered);
      c.globalAlpha = 1;
    }
    // An action just run: a pulse spreading from its lane's edge.
    if (pulsed && sc.pulse) {
      c.save();
      c.lineJoin = 'round';
      c.strokeStyle = th.spine;
      c.globalAlpha = 0.5 * (1 - sc.pulse.t);
      c.lineWidth = 2 + 14 * sc.pulse.t;
      c.stroke(pulsed);
      c.restore();
    }
  }

  // Edges, grouped by colour and by whether they're in play.
  const groups = new Map<number, Path2D>();
  const path = (k: number) => {
    let p = groups.get(k);
    if (!p) groups.set(k, (p = new Path2D()));
    return p;
  };
  const lines = draw.lines !== 'none';
  for (let i = 0; i < t.size && lines; i++) {
    if (!s.navigable(i)) continue;
    const below = inPlay(i) ? 1 : 0;
    const p = path((sc.clades[i]! + 1) * 2 + below), xi = x[i]!, ep = s.effParent[i]!;
    // Inside an open band the spine's own branches give way to content.
    if (ep >= 0 && !inBand(i)) {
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
    c.lineWidth = (em ? 1.6 : 1) * weight;
    c.stroke(p);
  }
  c.globalAlpha = 1;

  // The hovered node's thread to the root, from where a click would put the focus.
  const hoverAt = sc.hover >= 0 ? (sc.hoverAt ?? s.y[sc.hover]!) : 0;
  if (sc.hover >= 0 && lines) {
    const p = new Path2D();
    let a = sc.hover;
    moveTo(p, x[a]!, hoverAt);
    for (let q = s.effParent[a]!; q >= 0; a = q, q = s.effParent[a]!) {
      lineTo(p, x[a]!, s.y[q]!);
      arcTo(p, s.y[q]!, x[a]!, x[q]!);
    }
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.strokeStyle = th.ink;
    c.globalAlpha = 0.55;
    c.lineWidth = 2 * weight;
    c.stroke(p);
    c.globalAlpha = 1;
  }

  // The sideways level: a dashed depth line, nudged below a fork so it reads as "the next level down".
  const ds = P.depthScale * P.warpV.slope(nav.cutDistance);
  const cutV = nav.cutDistance + (nav.cutBelow ? 5 / Math.max(ds, 1e-9) : 0);
  if (nav.sideways === 'cut' && draw.cut !== false) {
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

  // Folded forks: a haze growing out of the end, from faint 30 dB below the volume to solid at it.
  const roomAt = labelRoomAt(sc);
  if (sc.haze && sc.volume !== undefined) {
    const o: [number, number] = [0, 0];
    for (const i of s.terminals) {
      const h = sc.haze[i]!;
      // A label shown carries the haze as a glow instead (see `placeLabel`).
      if (!(h > -Infinity) || t.isLeaf(i) || labelShown(sc, i, roomAt)) continue;
      const a = hazeStrength(sc, i);
      P.point(x[i]!, s.y[i]!, pt);
      P.outward(x[i]!, o);
      const r = 4 + 10 * a, cx = pt[0] + o[0] * r * 0.6, cy = pt[1] + o[1] * r * 0.6;
      const clade = sc.clades[i]!, colour = clade >= 0 ? th.clades[clade % th.clades.length]! : th.edge;
      const g = c.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, colour);
      g.addColorStop(1, 'transparent');
      c.globalAlpha = 0.25 + 0.6 * a;
      c.fillStyle = g;
      c.beginPath();
      c.arc(cx, cy, r, 0, 2 * Math.PI);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  // A spine: from its end (at depth `v`, partway up its branch) up through the effective parents,
  // with a stub above the root.
  const spinePath = (end: number, v = s.y[end]!) => {
    const p = new Path2D();
    let a = end;
    moveTo(p, x[a]!, v);
    for (let q = s.effParent[a]!; q >= 0; a = q, q = s.effParent[a]!) {
      lineTo(p, x[a]!, s.y[q]!);
      arcTo(p, s.y[q]!, x[a]!, x[q]!);
    }
    const o = P.outward(x[a]!);
    // A stub above the root, unless it has a stem, drawn on its own.
    if (!sc.stemLength && sc.underline == null) {
      P.point(x[a]!, 0, pt);
      p.lineTo(pt[0] - o[0] * 18, pt[1] - o[1] * 18);
    }
    return { p, o };
  };
  // A spine's line, over a soft halo or not.
  const strokeSpine = (p: Path2D, colour: string, alpha: number, halo: boolean) => {
    c.lineJoin = 'round';
    c.lineCap = 'round';
    if (halo) {
      c.strokeStyle = colour === th.spine ? (th.halo ?? th.spine) : colour;
      c.globalAlpha = (colour !== th.spine || !th.halo ? 0.17 : 1) * alpha;
      c.lineWidth = 10 * weight;
      c.stroke(p);
    }
    c.globalAlpha = alpha;
    c.strokeStyle = colour;
    c.lineWidth = 2.4 * weight;
    c.stroke(p);
    c.globalAlpha = 1;
  };
  // A run: from its end up to node `top` at depth `v` (partway up its branch), each branch in its
  // own colour, heavier and glowing as the spine is.
  const colourOf = (i: number) => (sc.clades[i]! >= 0 ? th.clades[sc.clades[i]! % th.clades.length]! : th.edge);
  const strokeRun = (end: number, top: number, v: number, alpha: number) => {
    const byColour = new Map<string, Path2D>(), part = (i: number) => {
      const k = colourOf(i);
      let p = byColour.get(k);
      if (!p) byColour.set(k, (p = new Path2D()));
      return p;
    };
    for (let a = end; a !== top && a >= 0; ) {
      const q = s.effParent[a]!;
      if (q < 0) break;
      const p = part(a);
      moveTo(p, x[a]!, s.y[a]!);
      lineTo(p, x[a]!, s.y[q]!);
      arcTo(p, s.y[q]!, x[a]!, x[q]!);
      a = q;
    }
    if (top >= 0 && v < s.y[top]!) {
      const p = part(top);
      moveTo(p, x[top]!, s.y[top]!);
      lineTo(p, x[top]!, v);
    }
    for (const [colour, p] of byColour) strokeSpine(p, colour, alpha, true);
  };
  // A spine where clades are coloured: the path of spinePath, each branch in its own colour.
  const strokeHued = (end: number, v: number, alpha: number, halo: boolean) => {
    const byColour = new Map<string, Path2D>(), part = (i: number) => {
      const k = colourOf(i);
      let p = byColour.get(k);
      if (!p) byColour.set(k, (p = new Path2D()));
      return p;
    };
    let a = end, from = v;
    for (let q = s.effParent[a]!; q >= 0; a = q, q = s.effParent[a]!) {
      const p = part(a);
      moveTo(p, x[a]!, from);
      lineTo(p, x[a]!, s.y[q]!);
      arcTo(p, s.y[q]!, x[a]!, x[q]!);
      from = s.y[q]!;
    }
    if (!sc.stemLength && sc.underline == null) {
      const o = P.outward(x[a]!), p = part(a);
      P.point(x[a]!, 0, pt);
      p.moveTo(pt[0], pt[1]);
      p.lineTo(pt[0] - o[0] * 18, pt[1] - o[1] * 18);
    }
    for (const [colour, p] of byColour) strokeSpine(p, colour, alpha, halo);
  };
  const sp = nav.run, held = ghost >= 0 && ghost !== sp;
  const fade = sc.fading;
  if (fade && fade.spine !== sp && fade.spine !== ghost && fade.spine < t.size && s.navigable(fade.spine)) strokeSpine(spinePath(fade.spine).p, th.ink, 0.3 * fade.alpha, false);
  // The run below the focus, under the spine; dimmed under a ghost, as the spine is.
  if (sp >= 0 && f >= 0 && sp !== f && !P.spineGap) strokeRun(sp, f, fy, held ? 0.45 : 1);
  if (sp >= 0) {
    // The spine is the path from the root to the focus; an open band still spans the straight column.
    const { p, o } = spinePath(f >= 0 ? f : sp, f >= 0 ? fy : undefined);
    if (P.spineGap) {
      // An open band: a rectangle from the stub above the root to the tip, edged in the spine colour.
      // Ending at a depth tip, it runs on to the full depth, so a short branch's band stays a target.
      const cw = P.centreWarped, e = 1e-9, tip = P.warpV.map(s.terminal[sp] ? Math.max(s.y[sp]!, sc.depth) : s.y[sp]!), band = new Path2D(), edges = new Path2D();
      const corner = (side: number, v: number, stub: boolean) => {
        P.pointWarped(cw + side * e, v, pt);
        return stub ? [pt[0] - o[0] * 18, pt[1] - o[1] * 18] : [pt[0], pt[1]];
      };
      const [a0, a1] = corner(-1, 0, true), [b0, b1] = corner(-1, tip, false), [c0, c1] = corner(1, tip, false), [d0, d1] = corner(1, 0, true);
      band.moveTo(a0!, a1!);
      band.lineTo(b0!, b1!);
      band.lineTo(c0!, c1!);
      band.lineTo(d0!, d1!);
      band.closePath();
      edges.moveTo(a0!, a1!);
      edges.lineTo(b0!, b1!);
      edges.moveTo(d0!, d1!);
      edges.lineTo(c0!, c1!);
      c.fillStyle = th.halo ?? th.spine;
      if (!th.halo) c.globalAlpha = 0.17;
      c.fill(band);
      c.globalAlpha = 1;
      c.strokeStyle = th.spine;
      c.lineWidth = 1.4 * weight;
      c.stroke(edges);
    } else if (sc.hued) strokeHued(f >= 0 ? f : sp, f >= 0 ? fy : s.y[sp]!, held ? 0.45 : 1, !held);
    else strokeSpine(p, th.spine, held ? 0.45 : 1, !held);
    // The root's stem: the line the title sits on, plain, with no glow.
    if (sc.stemLength) {
      const stem = new Path2D(), r = s.root;
      moveTo(stem, x[r]!, 0);
      lineTo(stem, x[r]!, -sc.stemLength);
      strokeSpine(stem, th.spine, 1, false);
    }
  }
  // The pointer's spine, held over the live one wherever they differ: to the node pointed at, drawn
  // as the spine is (the live one dims under it), and the run on below it as a run.
  if (held) {
    const at = sc.hover >= 0 && ord.contains(sc.hover, ghost) ? sc.hover : ghost, v = at === sc.hover ? (sc.hoverAt ?? s.y[at]!) : s.y[at]!;
    if (at !== ghost) strokeRun(ghost, at, v, 0.6);
    if (sc.hued) strokeHued(at, v, 0.85, true);
    else strokeSpine(spinePath(at, v).p, th.spine, 0.85, true);
  }

  // Neighbour markers on both axes, then the focus, which is drawn last, over the labels.
  // Sideways neighbours sit on the level line; the parent and child sit on the spine.
  let focusRing: (() => void) | null = null;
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
    // On the spine with an open band, a mark sits on both edges and leaves the inside clear.
    const ring = (q: [number, number], r: number, colour: string, width: number, dot: boolean) => {
      c.fillStyle = th.background;
      c.strokeStyle = colour;
      c.lineWidth = width;
      c.beginPath();
      c.arc(q[0], q[1], r, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      if (dot) {
        c.fillStyle = colour;
        c.beginPath();
        c.arc(q[0], q[1], r * 0.4, 0, Math.PI * 2);
        c.fill();
      }
    };
    const onSpine = inBand;
    if (draw.markers !== false) {
      for (const n of [nav.prev, nav.next]) {
        if (n >= 0) marker(n, nav.sideways === 'cut' ? Math.min(cutV, s.y[n]!) : s.y[n]!, th.cut);
      }
      for (const n of [nav.parentTarget, nav.childTarget]) {
        if (n < 0) continue;
        if (onSpine(n)) for (const q of bandEdges(s.y[n]!)) ring(q, 3.5, th.spine, 1.6, false);
        else marker(n, s.y[n]!, th.spine);
      }
    }
    const fv = nav.sideways === 'cut' && nav.cutBelow && !nav.midBranch ? Math.min(cutV, s.y[f]!) : fy;
    focusRing = () => {
      if (onSpine(f)) for (const q of bandEdges(fv)) ring(q, 5, th.spine, 2.2, true);
      else ring(P.point(x[f]!, fv, pt), 7, th.spine, 2.5, true);
    };
  }
  c.restore();

  if (tipLabels(draw)) drawLabels(c, sc);
  // Where a click would put the focus: its ring, in ink, which the click turns the spine's colour.
  // An action runs instead, the focus staying at its fork.
  if (!sc.folded && sc.hover >= 0 && !sc.runs?.(sc.hover)) {
    P.point(x[sc.hover]!, hoverAt, pt);
    c.save();
    // Dim: it sits under the pointer, where the eye already is.
    c.globalAlpha = 0.4;
    c.fillStyle = th.background;
    c.strokeStyle = th.ink;
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(pt[0], pt[1], 7, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = th.ink;
    c.beginPath();
    c.arc(pt[0], pt[1], 2.8, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  // Folded, the ring is at the title instead.
  if (!sc.folded) focusRing?.();
  if (sc.branchLabel) drawBranchLabels(c, sc, sc.branchLabel);
  if (sc.trail?.length) drawTrail(c, sc, sc.trail);
  if (sc.pointed) drawPointed(c, sc, sc.pointed.node, sc.pointed.at);
}

// The node whose label a skewered title has rolled up, or -1.
const rolledInto = <T>(sc: Scene<T>) => (sc.stem?.skewer && sc.title ? (sc.stem.end ?? sc.nav.run) : -1);

// The label pointed at doesn't paint in its own place, where its box stays as its target.
const unpainted = <T>(sc: Scene<T>, i: number) => sc.pointed?.node === i;

const BRANCH_FONT_PX = 11;

/**
 * Text along each branch, in its lane: from the fork, beside the line on the
 * side of lower slots (or higher, if only that has room), where the lane has
 * room across; clipped at the branch's
 * end with an ellipsis. With an open spine band, the spine's segments draw
 * their text centred in the band instead, sized to it.
 */
// The part of the segment from a to b inside the rectangle [0, w] × [0, h], as fractions along it.
function clipSegment(a: readonly number[], b: readonly number[], w: number, h: number): [number, number] {
  let t0 = 0, t1 = 1;
  for (const [p, d, hi] of [[a[0]!, b[0]! - a[0]!, w], [a[1]!, b[1]! - a[1]!, h]] as const) {
    if (Math.abs(d) < 1e-12) {
      if (p < 0 || p > hi) return [1, 0];
      continue;
    }
    const s0 = (0 - p) / d, s1 = (hi - p) / d;
    t0 = Math.max(t0, Math.min(s0, s1));
    t1 = Math.min(t1, Math.max(s0, s1));
  }
  return [t0, t1];
}

function drawBranchLabels<T>(c: CanvasRenderingContext2D, sc: Scene<T>, text: (i: number) => string | null | undefined): void {
  const { simplified: s } = sc, t = s.tree;
  c.save();
  c.textAlign = 'left';
  for (let i = 0; i < t.size; i++) {
    if (s.effParent[i]! < 0 || !s.navigable(i)) continue;
    const str = text(i);
    if (str) placeBranchLabel(c, sc, i, str, false);
  }
  c.restore();
}

// Node i's branch label, where its lane has room; or, for the pointer's trail (`trail`), there
// whatever the room, whole, in ink and haloed, at the alpha already set, or where `pl` puts it
// (the label pointed at). Returns whether it drew.
function placeBranchLabel<T>(c: CanvasRenderingContext2D, sc: Scene<T>, i: number, str: string, trail: boolean, pl?: Placement): boolean {
  str = oneLine(str);
  const { simplified: s, x, projection: P, theme: th, nav } = sc;
  const ord = s.ordering;
  const W = sc.canvasWidth, H = sc.canvasHeight, band = P.spineGap, spine = nav.run, ghost = sc.ghost ?? -1;
  const lane = laneOf(s, x, sc.slotStart, sc.width, P, i, sc.reach);
  if (!lane) return false;
  const inBand = band > 0 && spine >= 0 && ord.contains(i, spine) && !(ghost >= 0 && ord.contains(i, ghost));
  // In the band, a depth tip's text centres along the whole band, which runs on to the full depth.
  const v1 = inBand && s.terminal[i] ? Math.max(s.y[i]!, sc.depth) : null;
  let along = v1 === null ? lane.along : (P.warpV.map(v1) - P.warpV.map(lane.v0)) * P.depthScale, pt = lane.start, q = v1 === null ? lane.end : P.point(x[i]!, v1);
  if (inBand && (sc.draw.fit ?? 'auto') !== 'fixed') {
    // Where the fit gives way (auto, compact): only the part of the band on the canvas, so the
    // text centres in what shows; fixed, halfway along the whole, wherever that falls.
    const [t0, t1] = clipSegment(pt, q, W, H);
    if (t1 <= t0) return false;
    const a: [number, number] = [pt[0] + (q[0] - pt[0]) * t0, pt[1] + (q[1] - pt[1]) * t0];
    q = [pt[0] + (q[0] - pt[0]) * t1, pt[1] + (q[1] - pt[1]) * t1];
    pt = a;
    along *= t1 - t0;
  }
  if (along < (trail ? 1e-6 : 12)) return false;
  if (Math.max(pt[0], q[0]) < -50 || Math.min(pt[0], q[0]) > W + 50 || Math.max(pt[1], q[1]) < -50 || Math.min(pt[1], q[1]) > H + 50) return false;
  // Reading direction: along the branch, flipped if that would read right to left.
  const dx = (q[0] - pt[0]) / along, dy = (q[1] - pt[1]) / along, angle = Math.atan2(dy, dx), flip = Math.cos(angle) < -1e-6;
  let size: number;
  if (inBand) {
    // Centred in the band, as large as the band and the segment allow.
    size = Math.min(band * 0.6, 40);
    c.font = `600 ${size}px ${th.font}`;
    const w = c.measureText(str).width;
    if (w > along - 8) size = Math.max(9, (size * (along - 8)) / w);
  } else size = BRANCH_FONT_PX * labelScale(sc, i);
  const weight = sc.labelStyle?.(i)?.weight;
  c.font = `${weight !== undefined ? `${weight} ` : inBand ? '600 ' : ''}${size}px ${th.font}`;
  // Turned (see `draw.turn`): across its branch, or level where the branch runs up or down the
  // screen; back along it where the lane has no room across. A placement given (the label pointed
  // at) reads along.
  const turn = sc.draw.turn?.branches ?? 'along';
  if (!inBand && !pl && (turn === 'across' || (turn === 'level' && Math.abs(dx) < Math.abs(dy)))) {
    const drew = placeAcross(c, sc, i, str, lane, size, trail, turn === 'level' ? 0 : readable(angle + Math.PI / 2));
    if (drew) return true;
  }
  // Beside the line, on the side with room for it; or (as the fit gives way, and compact's first
  // choice) on the line over a heavier halo, where the lane has room for it either side. Then
  // wrapped at spaces onto as many lines as the room across holds, then shortened, then hidden.
  const mode = sc.draw.fit ?? 'auto', line = (size * LABEL_LINE) / 11, beside = Math.max(lane.before, lane.after), whole = 2 * Math.min(lane.before, lane.after);
  // Never a terminal's: its line is its tip label's (a folded fork's would show its name twice).
  const onLine = !inBand && !s.terminal[i] && mode !== 'fixed' && whole >= size + 4 && (mode === 'compact' || beside < size + 4);
  if (!inBand && !trail && !onLine && beside < size + 4) return false;
  let lines: string[];
  // The trail's are the label's own lines where it's wrapped, so it lies exactly over it; else whole
  // on one line, from where the label starts (over a shortened one, or where it has no room).
  const shown = onLine || beside >= size + 4;
  if (inBand) lines = [fit(c, str, along - 8) ?? ''];
  else if (trail && (!shown || pl)) lines = [str];
  else {
    const most = mode === 'fixed' ? 1 : Math.min(WRAP_LINES, Math.max(1, Math.floor(((onLine ? whole : beside) - 4 - size) / line) + 1));
    lines = wrapped(c, str, along - 8, most);
    if (trail && lines.length < 2) lines = [str];
  }
  if (!lines[0]) return false;
  const fitted = lines.join(' ');
  c.save();
  const fw = widest(c, lines), r = flip ? angle + Math.PI : angle, lead = ((lines.length - 1) / 2) * line;
  if (inBand) {
    c.translate((pt[0] + q[0]) / 2, (pt[1] + q[1]) / 2);
    c.rotate(r);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = th.ink;
    sc.labelBoxes?.push({ node: i, x: (pt[0] + q[0]) / 2, y: (pt[1] + q[1]) / 2, angle: r, x0: -fw / 2, x1: fw / 2, y0: -size / 2, y1: size / 2 });
  } else {
    // Beside the line on the side with room, just on from the fork, its lines stacked away from the
    // line; or on it, centred across.
    const spot = placeAt(P, x[i]!, lane.v0, lane.v1, pl ?? (sc.labelStyle?.(i)?.placement || (onLine ? ON : BRANCH)), size, lane.before, lane.after, trail);
    const ox = spot.x + spot.out[0] * spot.gap + spot.side[0] * lead, oy = spot.y + spot.out[1] * spot.gap + spot.side[1] * lead;
    c.translate(ox, oy);
    c.rotate(r);
    c.textAlign = flip ? 'right' : 'left';
    c.textBaseline = 'middle';
    c.fillStyle = trail ? th.ink : th.muted;
    sc.labelBoxes?.push({ node: i, x: ox, y: oy, angle: r, x0: flip ? -fw : 0, x1: flip ? 0 : fw, y0: -lead - size / 2, y1: lead + size / 2 });
  }
  if (!trail && unpainted(sc, i)) c.globalAlpha = 0;
  // Every label is haloed, so it reads over whatever it's drawn on; one on the line, thick enough to read over it.
  c.strokeStyle = sc.backdrop ?? th.background;
  c.lineWidth = onLine && !pl ? 5 : 3;
  c.lineJoin = 'round';
  if (inBand) {
    c.strokeText(fitted, 0, 0);
    c.fillText(fitted, 0, 0);
  } else
    lines.forEach((l, k) => {
      c.strokeText(l, 0, k * line - lead);
      c.fillText(l, 0, k * line - lead);
    });
  c.restore();
  return true;
}


// Node i's branch label turned to read at angle `ta`: at its node's end of the branch, just before
// its children's bar, centred on the bar (kept inside its lane), a heading over them; wrapped onto
// as many lines as the branch has room along for (one with `fixed`), shortened to the lane's room
// across. False where the lane has no room for it (the caller reads it along instead). A trail's
// lies over it.
function placeAcross<T>(c: CanvasRenderingContext2D, sc: Scene<T>, i: number, str: string, lane: Lane, size: number, trail: boolean, ta: number): boolean {
  const { simplified: s, x, projection: P, theme: th } = sc;
  // The lane's edges where the bar runs, and the bar's middle (its own line, for a terminal's).
  const e0 = P.point(lane.u0, lane.v1), e1 = P.point(lane.u1, lane.v1), wide = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]);
  const kids = s.effChildren(i);
  let lo = x[i]!, hi = x[i]!;
  for (const k of kids) (lo = Math.min(lo, x[k]!)), (hi = Math.max(hi, x[k]!));
  const line = (size * LABEL_LINE) / 11, gap = BRANCH.gap * size, room = Math.min(wide, lane.before + lane.after) - 8;
  const most = (sc.draw.fit ?? 'auto') === 'fixed' ? 1 : Math.min(WRAP_LINES, Math.floor((lane.along - gap - 4 - size) / line) + 1);
  if (most < 1) return false;
  const lines = wrapped(c, str, room, most);
  if (!lines[0]) return false;
  const fw = widest(c, lines), lead = ((lines.length - 1) / 2) * line;
  // The bar's middle, as a fraction across the lane's edges there, held so the text stays inside.
  const mid = P.point((lo + hi) / 2, lane.v1), dx = e1[0] - e0[0], dy = e1[1] - e0[1];
  let t = wide > 0 ? ((mid[0] - e0[0]) * dx + (mid[1] - e0[1]) * dy) / (wide * wide) : 0.5;
  const half = (fw / 2 + 4) / Math.max(wide, 1e-9);
  t = half >= 0.5 ? 0.5 : Math.max(half, Math.min(1 - half, t));
  // Back from the bar by the gap and half the text's height, so it ends the gap short of it.
  const out = P.outward(x[i]!), back = gap + lead + size / 2, ox = e0[0] + dx * t - out[0] * back, oy = e0[1] + dy * t - out[1] * back;
  sc.labelBoxes?.push({ node: i, x: ox, y: oy, angle: ta, x0: -fw / 2, x1: fw / 2, y0: -lead - size / 2, y1: lead + size / 2 });
  c.save();
  if (!trail && unpainted(sc, i)) c.globalAlpha = 0;
  c.translate(ox, oy);
  c.rotate(ta);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = trail ? th.ink : th.muted;
  // Haloed thick enough to read over its own branch, which runs into it.
  c.strokeStyle = sc.backdrop ?? th.background;
  c.lineWidth = 5;
  c.lineJoin = 'round';
  lines.forEach((l, k) => {
    c.strokeText(l, 0, k * line - lead);
    c.fillText(l, 0, k * line - lead);
  });
  c.restore();
  return true;
}

/** The most lines a label is wrapped onto where it gives way. */
const WRAP_LINES = 3;

// The text on at most `most` lines of `room` pixels: broken at spaces where it fits whole so, else
// the last line shortened with an ellipsis; or where a word is too wide to break before, the whole
// shortened on one line. Empty where not even two letters fit.
function wrapped(c: CanvasRenderingContext2D, text: string, room: number, most: number): string[] {
  const lines = most > 1 ? wrap(c, text, room) : null;
  if (!lines || lines.length === 1) return [fit(c, text, room) ?? ''];
  if (lines.length <= most) return lines;
  const rest = fit(c, lines.slice(most - 1).join(' '), room);
  return rest ? [...lines.slice(0, most - 1), rest] : [fit(c, text, room) ?? ''];
}

// The text broken at spaces into lines each at most `room` pixels wide, greedily, or null where a
// word is wider than that. One line where it fits whole.
function wrap(c: CanvasRenderingContext2D, text: string, room: number): string[] | null {
  if (c.measureText(text).width <= room) return [text];
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (c.measureText(next).width <= room) line = next;
    else {
      if (!line || c.measureText(word).width > room) return null;
      lines.push(line);
      line = word;
    }
  }
  lines.push(line);
  return lines;
}

// The text, or as much as fits in `room` pixels with an ellipsis, or null if not even two letters fit.
function fit(c: CanvasRenderingContext2D, text: string, room: number): string | null {
  if (c.measureText(text).width <= room) return text;
  for (let n = text.length - 1; n >= 2; n--) {
    const t = text.slice(0, n) + '…';
    if (c.measureText(t).width <= room) return t;
  }
  return null;
}

/** One piece of a rolled-up label: a name, or the mark before one (a ring before a fork, a dot before a leaf). */
export interface RollUpPart {
  kind: 'text' | 'ring' | 'dot';
  /** The node the piece belongs to: a mark glows in its clade colour. */
  node: number;
  text: string;
  width: number;
  /** Names between the fork's own and the end are drawn dimmer. */
  dim: boolean;
}

const MARK_W = 11;

/**
 * A folded fork's label run on down `path` to its remembered end, in the font the context has,
 * cut short from the end with an ellipsis to fit `room` pixels. The fork's own name is never cut.
 */
export function rollUpParts(c: CanvasRenderingContext2D, label: (i: number) => string, isLeaf: (i: number) => boolean, i: number, path: readonly number[], room = Infinity): { parts: RollUpPart[]; width: number } {
  const own = oneLine(label(i)), parts: RollUpPart[] = [{ kind: 'text', node: i, text: own, width: c.measureText(own).width, dim: false }];
  let width = parts[0]!.width;
  for (let k = 0; k < path.length; k++) {
    const n = path[k]!, text = oneLine(label(n)), w = c.measureText(text).width, last = k === path.length - 1;
    const mark: RollUpPart = { kind: isLeaf(n) ? 'dot' : 'ring', node: n, text: '', width: MARK_W, dim: false };
    if (width + MARK_W + w <= room) {
      parts.push(mark, { kind: 'text', node: n, text, width: w, dim: !last });
      width += MARK_W + w;
      continue;
    }
    // Out of room: as much of this name as fits after its mark, so the mark still says what it is.
    const fitted = fit(c, text, room - width - MARK_W);
    if (fitted) {
      const fw = c.measureText(fitted).width;
      parts.push(mark, { kind: 'text', node: n, text: fitted, width: fw, dim: !last });
      width += MARK_W + fw;
    } else {
      const ew = c.measureText(' …').width;
      if (width + ew <= room) {
        parts.push({ kind: 'text', node: n, text: ' …', width: ew, dim: true });
        width += ew;
      }
    }
    break;
  }
  return { parts, width };
}

// Draws a rolled-up label left to right from x0 on the current baseline, in the current fill.
function drawRollUp<T>(c: CanvasRenderingContext2D, sc: Scene<T>, parts: readonly RollUpPart[], x0: number): void {
  const th = sc.theme, base = c.globalAlpha;
  c.textAlign = 'left';
  let x = x0;
  for (const p of parts) {
    if (p.kind === 'text') {
      c.globalAlpha = base * (p.dim ? 0.6 : 1);
      c.strokeText(p.text, x, 0);
      // The fork's own name carries its haze.
      if (p === parts[0]) glowText(c, sc, p.node, p.text, x);
      else c.fillText(p.text, x, 0);
    } else {
      const clade = sc.clades[p.node] ?? -1, colour = clade >= 0 ? th.clades[clade % th.clades.length]! : th.muted;
      c.save();
      c.globalAlpha = base * 0.9;
      c.shadowColor = colour;
      c.shadowBlur = 4;
      c.beginPath();
      c.arc(x + MARK_W / 2, 0.5, p.kind === 'dot' ? 2 : 2.25, 0, Math.PI * 2);
      if (p.kind === 'dot') {
        c.fillStyle = colour;
        c.fill();
      } else {
        c.strokeStyle = colour;
        c.lineWidth = 1.25;
        c.stroke();
      }
      c.restore();
    }
    x += p.width;
  }
  c.globalAlpha = base;
}

// The pixels each tip label has, by slot: arc length is exact at the reference depth, so the slot
// scale there, times the lens's magnification at the slot.
function labelRoomAt<T>(sc: Scene<T>): number {
  const P = sc.projection;
  return P.slotPixelsWarped(P.warpV.map(sc.depth));
}

// Whether terminal i's tip label is drawn: the spine's always, others where their slot has room.
/** How many slots of clear room a tip label looks for at most: past that, it stays hidden. */
const CLEAR_SLOTS = 32;

// A tip label shows where there's room across for its text: its own slot, and the slots either
// side whose tips stop short of its depth, since nothing else is drawn there at the label's depth.
function labelShown<T>(sc: Scene<T>, i: number, room = labelRoomAt(sc)): boolean {
  const s = sc.simplified;
  if (!tipLabels(sc.draw) || !s.terminal[i]) return false;
  if (i === sc.nav.run) return true;
  const px = room * sc.projection.warpU.slope(sc.x[i]!), min = LABEL_MIN_PX * labelScale(sc, i);
  if (px >= min) return true;
  const need = Math.ceil(min / px);
  return need <= CLEAR_SLOTS && clearSlots(s, i, need) >= need;
}

/**
 * Slots of clear room round tip i, as far as `need`: the fewer either side, counting to the
 * nearest tip that reaches as deep; the tree's edge leaves room.
 */
export function clearSlots<T>(s: Simplified<T>, i: number, need: number): number {
  const T = s.terminals, k = s.termLo[i]!, y = s.y[i]!;
  let clear = need;
  for (const d of [-1, 1]) {
    let g = 1;
    for (; g < clear; g++) {
      const j = T[k + d * g];
      if (j === undefined) {
        g = clear;
        break;
      }
      if (s.y[j]! >= y - 1e-12) break;
    }
    clear = Math.min(clear, g);
  }
  return clear;
}

// How strongly folded fork i's haze shows: 0 at 30 dB below the volume, 1 at it; -1 for none.
function hazeStrength<T>(sc: Scene<T>, i: number): number {
  const h = sc.haze?.[i];
  if (h === undefined || !(h > -Infinity) || sc.volume === undefined || sc.simplified.tree.isLeaf(i)) return -1;
  return Math.min(1, Math.max(0, (h - sc.volume + HAZE_RANGE) / HAZE_RANGE));
}

// Draws text with a glow in a folded fork's clade colour, as strong as its haze, then the text over it.
function glowText<T>(c: CanvasRenderingContext2D, sc: Scene<T>, i: number, text: string, x: number, y = 0): void {
  const a = hazeStrength(sc, i);
  if (a >= 0) {
    const clade = sc.clades[i]!, th = sc.theme;
    c.save();
    c.shadowColor = clade >= 0 ? th.clades[clade % th.clades.length]! : th.edge;
    c.shadowBlur = 4 + 6 * a;
    c.globalAlpha *= 0.4 + 0.6 * a;
    c.fillText(text, x, y);
    c.restore();
  }
  c.fillText(text, x, y);
}

/** Node i's label size, as a multiple of its kind's usual. */
export const labelScale = <T>(sc: Scene<T>, i: number) => sc.labelStyle?.(i)?.size ?? 1;

// Sets the context's font to node i's label style over the font already set (its kind's usual):
// its size multiplied, its weight replaced. Returns the size's multiple.
function styleFont<T>(c: CanvasRenderingContext2D, sc: Scene<T>, i: number): number {
  const st = sc.labelStyle?.(i);
  if (!st || (st.size === undefined && st.weight === undefined)) return 1;
  const k = st.size ?? 1;
  let f = String(c.font).replace(/(\d+(?:\.\d+)?)px/, (_, px: string) => `${+px * k}px`);
  if (st.weight !== undefined) f = `${st.weight} ${f.replace(/^\s*(?:normal|bold|lighter|bolder|\d{3})\s+/, '')}`;
  c.font = f;
  return k;
}

// A context's font size in pixels, from its font.
function fontPx(c: CanvasRenderingContext2D): number {
  const m = /(\d+(?:\.\d+)?)px/.exec(String(c.font));
  return m ? +m[1]! : 11;
}

/** Whether `draw.labels` shows tip labels. */
export const tipLabels = (draw: DrawOptions | undefined) => (draw?.labels ?? 'both') === 'both' || draw?.labels === 'tips';
/** Whether `draw.labels` shows branch labels. */
export const branchLabels = (draw: DrawOptions | undefined) => (draw?.labels ?? 'both') === 'both' || draw?.labels === 'branches';

/** Pixels between the lines of a label broken at newlines. */
export const LABEL_LINE = 13;

/**
 * A label as drawn: its node, and its box, the rectangle `x0..x1` by `y0..y1` in the text's own
 * frame, which sits at (`x`, `y`) on the canvas turned by `angle`.
 */
export interface LabelBox {
  node: number;
  x: number;
  y: number;
  angle: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** The node of the topmost label whose box holds a canvas point, give or take `pad` pixels, or -1. */
export function labelAt(boxes: readonly LabelBox[], px: number, py: number, pad = 2): number {
  for (let k = boxes.length - 1; k >= 0; k--) {
    const b = boxes[k]!, dx = px - b.x, dy = py - b.y, cos = Math.cos(b.angle), sin = Math.sin(b.angle);
    const u = dx * cos + dy * sin, w = -dx * sin + dy * cos;
    if (u >= b.x0 - pad && u <= b.x1 + pad && w >= b.y0 - pad && w <= b.y1 + pad) return b.node;
  }
  return -1;
}

/**
 * How far a label reaches along the outward direction, its lines broken at newlines: its widest
 * line, or upright across a vertical depth axis (`tall`), its lines' height. `measure` gives a
 * line's width in the font it's drawn in.
 */
export function labelExtent(text: string, measure: (line: string) => number, tall = false): number {
  const lines = text.split('\n');
  if (tall) return lines.length * LABEL_LINE;
  let w = 0;
  for (const l of lines) w = Math.max(w, measure(l));
  return w;
}

// Draws node i's label where `pl` puts it in its lane (see place.ts): past its tip by default,
// reading outward from the line and kept upright, or turned by `draw.turn.tips`, level whatever the
// orientation or square to the branch, centred on the line (a row of buttons opening downwards); its
// lines broken at newlines, stacked across the line. Beside the line (a fork's trail label with no
// branch label of its own), never level. With `halo`, each name is edged in the background
// colour, so it reads over whatever is under it.
function placeLabel<T>(c: CanvasRenderingContext2D, sc: Scene<T>, i: number, pl: Placement = TIP, halo = false): void {
  // In the node's own style, the context's font put back after.
  const font = c.font, k = styleFont(c, sc, i);
  try {
    placeStyled(c, sc, i, pl === TIP ? (sc.labelStyle?.(i)?.placement ?? TIP) : pl, halo, LABEL_LINE * k);
  } finally {
    c.font = font;
  }
}

// placeLabel's work, in the node's style, its lines `lineH` apart.
function placeStyled<T>(c: CanvasRenderingContext2D, sc: Scene<T>, i: number, pl: Placement, halo: boolean, lineH: number): void {
  const { simplified: s, x, projection: P } = sc;
  const ep = s.effParent[i]!, v1 = s.y[i]!, spot = placeAt(P, x[i]!, ep >= 0 ? s.y[ep]! : v1, v1, pl, fontPx(c));
  const pt: [number, number] = [spot.x, spot.y], o = spot.out, side = spot.towards !== 0, v = ep >= 0 ? s.y[ep]! + (v1 - s.y[ep]!) * pl.along : v1;
  if (pt[0] < -80 || pt[0] > sc.canvasWidth + 80 || pt[1] < -80 || pt[1] > sc.canvasHeight + 80) return;
  const a = Math.atan2(o[1], o[0]);
  const path = s.terminal[i] ? sc.rollUp?.(i) : null;
  let text = s.terminal[i] ? sc.label(i) : oneLine(sc.branchLabel?.(i) ?? sc.label(i));
  // Turned (see `draw.turn`): read level, or square to the branch, kept reading left to right.
  const turn = sc.draw.turn?.tips ?? 'along', turned = !side && !path?.length && turn !== 'along';
  const ta = turn === 'level' ? 0 : readable(a + Math.PI / 2), tc = Math.abs(Math.cos(ta - a)), ts = Math.abs(Math.sin(ta - a));
  // Turned text runs along the outward direction by its width as far as it reads along it, by its
  // height as far as it reads across; only text running along by its width can be cut shorter.
  const byWidth = !turned || tc >= ts;
  const extent = (t: string) => {
    const lines = t.split('\n'), h = lines.length * lineH;
    let w = 0;
    for (const l of lines) w = Math.max(w, c.measureText(l).width);
    return turned ? tc * w + ts * h : w;
  };
  // Where the fit gives way, before anything is placed, since the label may start back over the branch.
  const fitMode = sc.draw.fit ?? 'auto';
  // A strip's roll-up gives way too, by its whole width, cut short where it starts at the fork.
  const rolled = path?.length && P.bend < STRIP ? rollUpParts(c, sc.label, (n) => s.tree.isLeaf(n), i, path, Infinity).width : -1;
  const squash =
    !side && (!path?.length || rolled >= 0) && s.terminal[i] && pl.along === 1 && pl.across === 'on'
      ? rolled >= 0
        ? squashed(c, sc, i, v, pt, o, '', () => rolled, false, spot.gap, fitMode, lineH, true)
        : squashed(c, sc, i, v, pt, o, text, extent, byWidth, spot.gap, fitMode, lineH)
      : null;
  if (squash === false) return;
  // Where the label's near end sits, outward from the point it hangs from.
  let start = spot.gap;
  if (squash) {
    start = squash.start;
    if (!path?.length) text = squash.text;
  }
  c.save();
  if (!halo && unpainted(sc, i)) c.globalAlpha = 0;
  // Every label is haloed, so it reads over whatever it's drawn on; a squashed one thick enough to
  // read over the spine's line and its glow.
  c.strokeStyle = sc.backdrop ?? sc.theme.background;
  c.lineWidth = squash ? 5 : 3;
  c.lineJoin = 'round';
  const lines = text.split('\n'), lead = ((lines.length - 1) / 2) * lineH;
  if (turned) {
    const mid = start + extent(text) / 2;
    c.translate(pt[0] + o[0] * mid, pt[1] + o[1] * mid);
    c.rotate(ta);
    c.textAlign = 'center';
    const w = widest(c, lines);
    sc.labelBoxes?.push({ node: i, x: pt[0] + o[0] * mid, y: pt[1] + o[1] * mid, angle: ta, x0: -w / 2, x1: w / 2, y0: -lead - lineH / 2, y1: lead + lineH / 2 });
    lines.forEach((l, k) => {
      c.strokeText(l, 0, k * lineH - lead);
      glowText(c, sc, i, l, 0, k * lineH - lead);
    });
    c.restore();
    return;
  }
  const ox = pt[0] + o[0] * start, oy = pt[1] + o[1] * start, flip = Math.cos(a) < -1e-6;
  c.translate(ox, oy);
  // Keep text upright: flip anything that would read right to left.
  c.rotate(flip ? a + Math.PI : a);
  c.textAlign = flip ? 'right' : 'left';
  // Its box, reading from the origin, to the left where flipped.
  const box = (w: number) => sc.labelBoxes?.push({ node: i, x: ox, y: oy, angle: flip ? a + Math.PI : a, x0: flip ? -w : 0, x1: flip ? 0 : w, y0: -lead - lineH / 2, y1: lead + lineH / 2 });
  if (path?.length) {
    // A strip's labels run along depth, so they have up to the canvas's edge; a bent view's, the margin's width.
    const edge = P.bend < STRIP ? { right: sc.canvasWidth - pt[0], left: pt[0], down: sc.canvasHeight - pt[1], up: pt[1] }[P.orientation] - start - 4 : sc.labelRoom;
    const { parts, width } = rollUpParts(c, sc.label, (n) => s.tree.isLeaf(n), i, path, halo ? Infinity : edge);
    drawRollUp(c, sc, parts, c.textAlign === 'right' ? -width : 0);
    box(width);
    c.restore();
    return;
  }
  box(widest(c, lines));
  lines.forEach((l, k) => {
    c.strokeText(l, 0, k * lineH - lead);
    glowText(c, sc, i, l, 0, k * lineH - lead);
  });
  c.restore();
}

/** An angle turned half round where text at it would read right to left, within (-π, π]. */
function readable(a: number): number {
  const r = Math.cos(a) < -1e-6 ? a + Math.PI : a;
  return Math.atan2(Math.sin(r), Math.cos(r));
}

// The widest of a label's lines, in the context's font.
function widest(c: CanvasRenderingContext2D, lines: readonly string[]): number {
  let w = 0;
  for (const l of lines) w = Math.max(w, c.measureText(l).width);
  return w;
}

/** A label on one line: newlines, which break a tip label's lines, read as spaces. */
export const oneLine = (text: string) => text.replace(/\n/g, ' ');

// In a strip, keep labels inside the plot along the leaf axis; they may run into the margin past the tips.
function clipLabels<T>(c: CanvasRenderingContext2D, sc: Scene<T>): void {
  const P = sc.projection;
  if (P.bend >= STRIP) return;
  const fr = sc.frame, vertical = P.orientation === 'down' || P.orientation === 'up';
  c.beginPath();
  if (vertical) c.rect(fr.left - 8, 0, fr.width + 16, sc.canvasHeight);
  else c.rect(0, fr.top - 8, sc.canvasWidth, fr.height + 16);
  c.clip();
}

/** How far back over its branch a squashed label may go to clear the focus ring, in CSS pixels. */
const DODGE_PX = 20;

/**
 * Where a tip label starts where its fit gives way (`draw.fit`), as an offset along the outward
 * direction from the tip (past it by `gap` as usual), and its text. With `fixed`, past the tip,
 * each line cut short at the canvas's edge. With `compact`, over its own branch, ending `gap`
 * short of the tip, where it fits between the fork above and the tip. Otherwise (and auto's way),
 * past the tip where that ends inside the canvas, else pulled back over the branch just far
 * enough to, no further than the fork above, there wrapped onto lines where its lane has room
 * across for them, else cut short (where the label runs along by its width, `byWidth`). Either
 * way it steps over the focus ring if that's 20 px or less. `extent` is how far a text reaches
 * along. A roll-up `shrinks`: from the fork, the caller cuts it to the room left. Null where it fits past the tip as usual; false where there's no room for it at all.
 */
function squashed<T>(c: CanvasRenderingContext2D, sc: Scene<T>, i: number, v: number, pt: readonly number[], o: readonly number[], text: string, extent: (t: string) => number, byWidth: boolean, gap: number, mode: DrawOptions['fit'] = 'auto', lineH = LABEL_LINE, shrinks = false): { start: number; text: string } | null | false {
  const { simplified: s, x, projection: P, nav } = sc;
  // Distance from the tip to the canvas's edge along the outward direction.
  let edge = Infinity;
  for (const [p, d, hi] of [[pt[0]!, o[0]!, sc.canvasWidth], [pt[1]!, o[1]!, sc.canvasHeight]] as const) {
    if (d > 1e-9) edge = Math.min(edge, (hi - p) / d);
    else if (d < -1e-9) edge = Math.min(edge, -p / d);
  }
  edge -= 4;
  const w = extent(text);
  if (mode === 'fixed') {
    if (gap + w <= edge || !byWidth) return null;
    const lines = text.split('\n').map((l) => fit(c, l, edge - gap));
    return lines.some((l) => !l) ? false : { start: gap, text: lines.join('\n') };
  }
  // The focus ring on this branch: step back over it if that's a short way, else it draws over the label.
  const dodge = (start: number) => {
    if (nav.focus !== i) return start;
    const f = P.point(x[i]!, nav.focusDistance), back = -Math.hypot(f[0] - pt[0]!, f[1] - pt[1]!);
    const ring = [back - 9, back + 9];
    return start < ring[1]! && start + w > ring[0]! && start - (ring[0]! - w) <= DODGE_PX ? ring[0]! - w : start;
  };
  // How far back the fork above is, less a little: no label starts further back than that.
  const p = s.effParent[i]!;
  let fork = -Infinity;
  if (p >= 0) {
    const q = P.point(x[i]!, Math.min(s.y[p]!, v));
    fork = -Math.hypot(q[0] - pt[0]!, q[1] - pt[1]!) + 4;
  }
  if (mode === 'compact') {
    const start = dodge(-gap - w);
    if (start >= fork) return { start, text };
  }
  if (gap + w <= edge) return null;
  let start = dodge(edge - w);
  if (start < fork) {
    start = fork;
    if (!byWidth) return w <= edge - fork + 4 || shrinks ? { start, text } : false;
    // Wrapped where its lane has room across for more lines, centred on the line; else cut short.
    const lane = text.includes('\n') ? null : laneOf(s, x, sc.slotStart, sc.width, P, i, sc.reach);
    const most = lane ? Math.min(WRAP_LINES, Math.max(1, Math.floor((2 * Math.min(lane.before, lane.after) - lineH) / lineH) + 1)) : 1;
    const lines = most > 1 ? wrapped(c, text, edge - fork, most) : text.split('\n').map((l) => fit(c, l, edge - fork));
    if (lines.some((l) => !l)) return false;
    text = lines.join('\n');
  }
  return { start, text };
}

function drawLabels<T>(c: CanvasRenderingContext2D, sc: Scene<T>): void {
  const { simplified: s, projection: P, theme: th, nav } = sc;
  c.save();
  clipLabels(c, sc);
  c.textBaseline = 'middle';
  const room = labelRoomAt(sc), rolled = rolledInto(sc);
  if (room * P.warpU.maxSlope * CLEAR_SLOTS >= LABEL_MIN_PX) {
    c.font = `10.5px ${th.monoFont}`;
    c.fillStyle = th.muted;
    for (const i of s.terminals) if (i !== nav.run && i !== rolled && labelShown(sc, i, room)) placeLabel(c, sc, i);
  }
  // A skewered title carries the run's value in its own label (or the ghost's, the run's then drawn
  // as usual). On the spine (the focus there), in its colour; below it, in ink.
  if (nav.run >= 0 && s.terminal[nav.run] && nav.run !== rolled) {
    c.font = `600 11px ${th.monoFont}`;
    c.fillStyle = nav.run === nav.focus ? th.spine : th.ink;
    placeLabel(c, sc, nav.run);
  }
  c.restore();
}

// The pointer's trail: each node pointed at shows its label, room or not, oldest first so the
// newest is on top: over its tip label (whole, with its roll-up, cut only by the canvas's edge), or
// over its branch label, or beside its branch halfway along when it has none.
function drawTrail<T>(c: CanvasRenderingContext2D, sc: Scene<T>, trail: readonly { node: number; alpha: number }[]): void {
  const { simplified: s, theme: th, nav } = sc, t = s.tree;
  c.save();
  c.textBaseline = 'middle';
  for (const { node: i, alpha } of trail) {
    // The root's label is the title, where it is: never run out to the spine's end.
    if (!(i >= 0 && i < t.size) || i === s.root || !s.navigable(i)) continue;
    // A value rolled into a skewered title is already in its label; the label pointed at is drawn after.
    if (i === rolledInto(sc) || i === sc.pointed?.node) continue;
    c.globalAlpha = alpha;
    const ep = s.effParent[i]!;
    if (s.terminal[i] || ep < 0) {
      // The spine's own label keeps its look, brought to the front.
      const spine = i === nav.run;
      c.font = spine ? `600 11px ${th.monoFont}` : `10.5px ${th.monoFont}`;
      c.fillStyle = spine && i === nav.focus ? th.spine : th.ink;
      placeLabel(c, sc, i, TIP, true);
      continue;
    }
    const str = sc.branchLabel?.(i);
    if (str && placeBranchLabel(c, sc, i, str, true)) continue;
    c.font = `10.5px ${th.monoFont}`;
    c.fillStyle = th.ink;
    c.textBaseline = 'middle';
    placeLabel(c, sc, i, BESIDE, true);
  }
  c.restore();
}

/** How far past the pointer the label pointed at starts, in em. */
const POINTED_GAP = 0.5;

// The label pointed at, with the ghost: brought to the pointer's depth along its branch, beside the
// line on the side up or left of it, clear of the pointer's arrow (which hangs down and right), so
// it's read where the pointer is rather than traced along a line from its place; whole, in ink, on
// top of everything. Its box is left where it was drawn, the target, so it doesn't chase
// the pointer.
function drawPointed<T>(c: CanvasRenderingContext2D, sc: Scene<T>, i: number, at: number): void {
  const { simplified: s, theme: th, nav } = sc, t = s.tree;
  if (!(i >= 0 && i < t.size) || i === s.root || !s.navigable(i) || i === rolledInto(sc)) return;
  const ep = s.effParent[i]!, v1 = s.y[i]!, v0 = ep >= 0 ? s.y[ep]! : v1;
  const along = v1 > v0 ? Math.max(0, Math.min(1, (at - v0) / (v1 - v0))) : 1, v = v0 + (v1 - v0) * along;
  const lower = sideOf(sc.projection, sc.x[i]!, v, sc.projection.point(sc.x[i]!, v));
  const pl: Placement = { along, gap: POINTED_GAP, across: lower[0] + lower[1] < 0 ? 'lower' : 'higher', off: BESIDE.off };
  const bare: Scene<T> = { ...sc, labelBoxes: [] };
  c.save();
  c.globalAlpha = 1;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  const str = s.terminal[i] || ep < 0 ? null : sc.branchLabel?.(i);
  if (!(str && placeBranchLabel(c, bare, i, str, true, pl))) {
    const spine = s.terminal[i] && i === nav.run;
    c.font = spine ? `600 11px ${th.monoFont}` : `10.5px ${th.monoFont}`;
    c.fillStyle = spine && i === nav.focus ? th.spine : th.ink;
    placeLabel(c, bare, i, pl, true);
  }
  c.restore();
}

// Depth axis: ticks in the margin for a strip, rings labelled along the spine when bent.
function drawAxis<T>(c: CanvasRenderingContext2D, sc: Scene<T>, isoLine: (p: Path2D, v: number) => void): void {
  const { projection: P, theme: th, frame: fr } = sc;
  // Through a lens, ticks thin by the local scale.
  const pxPerUnit = P.depthScale, warp = P.warpV.maxSlope > 1 + 1e-9 ? P.warpV : undefined;
  // A set grid spacing places the lines and labels; otherwise ticks fall on round numbers.
  let lines: number[], labels: number[], format: (v: number) => string;
  if (sc.grid > 0) ({ lines, labels, format } = gridTicks(0, sc.depth, sc.grid, pxPerUnit, 8, 52, warp));
  else {
    const { values, digits } = depthTicks(0, sc.depth, pxPerUnit, 52, warp);
    lines = labels = values;
    format = (v) => v.toFixed(digits);
  }
  c.font = `10.5px ${th.monoFont}`;
  c.lineWidth = 1;
  if (P.bend < STRIP) {
    const vertical = P.orientation === 'down' || P.orientation === 'up';
    c.textBaseline = vertical ? 'middle' : 'bottom';
    c.textAlign = vertical ? 'right' : 'center';
    // Screen position along the depth axis, or null when outside the plot.
    const at = (v: number) => {
      const q = P.point(0, v), a = vertical ? q[1] : q[0];
      const lo = vertical ? fr.top : fr.left, hi = lo + (vertical ? fr.height : fr.width);
      return a < lo - 1 || a > hi + 1 ? null : a;
    };
    c.fillStyle = th.grid;
    // Grid lines stop at an open spine band; [b0, b1] is the band across the leaf axis, or empty.
    let b0 = Infinity, b1 = -Infinity;
    if (P.spineGap && sc.nav.run >= 0) {
      const cw = P.centreWarped, e = 1e-9 * (1 + Math.abs(cw)), p0 = P.pointWarped(cw - e, 0), p1 = P.pointWarped(cw + e, 0);
      [b0, b1] = vertical ? [Math.min(p0[0], p1[0]), Math.max(p0[0], p1[0])] : [Math.min(p0[1], p1[1]), Math.max(p0[1], p1[1])];
    }
    const lo = vertical ? fr.left : fr.top, hi = lo + (vertical ? fr.width : fr.height);
    const pieces = b1 > b0 ? [[lo, Math.max(lo, b0)], [Math.min(hi, b1), hi]] : [[lo, hi]];
    for (const v of lines) {
      const a = at(v);
      if (a === null) continue;
      for (const [s0, s1] of pieces) {
        if (s1! <= s0!) continue;
        if (vertical) c.fillRect(s0!, Math.round(a) - 0.5, s1! - s0!, 1);
        else c.fillRect(Math.round(a) - 0.5, s0!, 1, s1! - s0!);
      }
    }
    c.fillStyle = th.muted;
    for (const v of labels) {
      const a = at(v);
      if (a === null) continue;
      if (vertical) c.fillText(format(v), fr.left - 8, a);
      else c.fillText(format(v), a, fr.top - 6);
    }
    return;
  }
  c.strokeStyle = th.grid;
  const rings = new Path2D();
  for (const v of lines) if (v > 0) isoLine(rings, v);
  c.stroke(rings);
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  const centre = sc.nav.run >= 0 ? sc.x[sc.nav.run]! : 0;
  for (const v of labels) {
    if (v <= 0) continue;
    const [px, py] = P.point(centre, v), text = format(v), w = c.measureText(text).width;
    // Offset across the spine so the label doesn't sit on the spine itself, or inside an open band.
    const off = sc.nav.run >= 0 ? P.spineGap / 2 : 0;
    const side = P.orientation === 'down' || P.orientation === 'up' ? [-(w / 2 + 10 + off), 0] : [0, -10 - off];
    c.fillStyle = th.background;
    c.globalAlpha = 0.85;
    c.fillRect(px + side[0]! - w / 2 - 3, py + side[1]! - 7, w + 6, 14);
    c.globalAlpha = 1;
    c.fillStyle = th.muted;
    c.fillText(text, px + side[0]!, py + side[1]!);
  }
}
