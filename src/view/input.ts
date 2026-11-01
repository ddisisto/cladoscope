/**
 * The view's input: keys, wheel, pinch, drag, click and hover on its canvas,
 * turned into moves, camera changes and pointer positions. Listeners are
 * scoped to the canvas and removed with the signal.
 */

import type { Orientation } from '../layout/projection.js';
import { leafDirection } from './camera.js';
import type { CladoscopeOptions, Direction } from './cladoscope.js';

/** What input drives: a `Cladoscope` provides it. */
export interface InputTarget {
  readonly canvas: HTMLCanvasElement;
  readonly options: Readonly<CladoscopeOptions<never>>;
  move(direction: Direction): boolean;
  fitFocus(): void;
  fitAll(): void;
  panBy(dx: number, dy: number): void;
  zoomBy(factor: number, at?: [number, number]): void;
  /** The pointer is over this canvas point, not dragging. */
  pointerAt(x: number, y: number): void;
  /** The pointer started dragging, so nothing is under it to pick. */
  dragging(): void;
  /** The pointer left the canvas. */
  pointerLeft(): void;
  /** A click (a press and release without dragging) at this canvas point. */
  clicked(x: number, y: number): void;
  /** Pixels per slot at the focus, as drawn now: a swipe steps once per slot's worth of travel. */
  slotPixels(): number;
  /** Whether a click at this canvas point would pick anything: a hold there lifts the focus to it. */
  picks(x: number, y: number): boolean;
  /** Whether this canvas point is on the focus ring, where a press starts dragging the focus. */
  onFocus(x: number, y: number): boolean;
  /** The focus is being dragged to this canvas point. */
  focusDrag(x: number, y: number): void;
  /** The focus drag ended: released at this canvas point, or cancelled (null). */
  focusDragEnd(at: [number, number] | null): void;
  /** Input reached the canvas: the pointer arriving, a press, the wheel, a key, or keyboard focus. */
  engaged(): void;
  /** Whether this canvas point is on the view's title, where a press engages the view and picks nothing. */
  onTitle(x: number, y: number): boolean;
  /** A press landed on the title. */
  titlePressed(): void;
  /** The wheel turned over the title, this far (CSS pixels, down positive): whether anything took it. */
  titleWheel(delta: number): boolean;
}

// Arrow keys follow the orientation: along the depth axis is parent/child, across it is sideways.
const KEYS: Record<Orientation, Record<string, Direction>> = {
  down: { ArrowUp: 'parent', ArrowDown: 'child', ArrowLeft: 'prev', ArrowRight: 'next' },
  up: { ArrowDown: 'parent', ArrowUp: 'child', ArrowLeft: 'prev', ArrowRight: 'next' },
  right: { ArrowLeft: 'parent', ArrowRight: 'child', ArrowUp: 'prev', ArrowDown: 'next' },
  left: { ArrowRight: 'parent', ArrowLeft: 'child', ArrowUp: 'prev', ArrowDown: 'next' },
};

const WASD: Record<string, string> = { w: 'ArrowUp', a: 'ArrowLeft', s: 'ArrowDown', d: 'ArrowRight' };

/** Screen direction of increasing depth. */
function depthDirection(o: Orientation): [number, number] {
  return o === 'down' ? [0, 1] : o === 'up' ? [0, -1] : o === 'right' ? [1, 0] : [-1, 0];
}

/** Pointer travel, in CSS pixels, before a press becomes a drag rather than a click. */
const DRAG_SLOP = 4;
/** A press held this long, in milliseconds, without moving further than `HOLD_SLOP` lifts the focus to it. */
const HOLD_MS = 400;
const HOLD_SLOP = 8;
/** Wheel travel, in CSS pixels, per navigation step: about one mouse-wheel notch, or a short trackpad swipe. */
const WHEEL_STEP = 50;
/** A pause, in milliseconds, after which partial wheel travel is forgotten. */
const WHEEL_IDLE = 250;

/** Listen for input on the target's canvas until the signal aborts. */
export function listen(t: InputTarget, signal: AbortSignal): void {
  const cv = t.canvas;
  // A press: where it was last, whether it has become a drag, and whether it started on the focus
  // (dragging the focus rather than the camera) and is still live (not cancelled).
  // A swipe keeps to the axis it starts along (`axis`), so drift across it never steps.
  let press: { id: number; x: number; y: number; dragged: boolean; focus: boolean; live: boolean; axis?: 'depth' | 'across' } | null = null;
  // A pending hold: where the press began, and its timer.
  let hold: { x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;
  const unhold = (): void => {
    if (hold) clearTimeout(hold.timer);
    hold = null;
  };
  signal.addEventListener('abort', unhold);
  const wheelTravel = { depth: 0, across: 0, time: 0 }, swipeTravel = { depth: 0, across: 0, time: 0 };

  // Pointer position in CSS pixels relative to the canvas.
  const local = (e: MouseEvent): [number, number] => {
    const r = cv.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const onKey = (e: KeyboardEvent): void => {
    const o = t.options;
    if (o.keyboard !== false) t.engaged();
    if (e.key === 'Escape' && press?.focus && press.live) {
      press.live = false;
      t.focusDragEnd(null);
      e.preventDefault();
      return;
    }
    if (o.keyboard === false || e.metaKey || e.ctrlKey || e.altKey) return;
    // W, A, S and D as the arrows, with `keys: 'wasd'`; Shift or Caps Lock doesn't matter.
    const key = o.keys === 'wasd' ? (WASD[e.key.toLowerCase()] ?? e.key) : e.key;
    const dir = KEYS[o.orientation ?? 'down'][key];
    if (dir) t.move(dir);
    else if (e.key === 'Enter' || e.key === ' ') t.move('child');
    else if (e.key === 'Home') t.move('root');
    else if (e.key === 'f' || e.key === 'F') t.fitFocus();
    else if (e.key === '0') t.fitAll();
    else return;
    e.preventDefault();
  };

  // Gather wheel travel into whole steps: a mouse notch is one step, a trackpad swipe a few. A touch
  // swipe gathers its own travel, a step per `step` pixels.
  const wheelSteps = (depth: number, across: number, time: number, w = wheelTravel, step = WHEEL_STEP): void => {
    if (time - w.time > WHEEL_IDLE) w.depth = w.across = 0;
    w.time = time;
    // Turning back drops travel the other way, so a reversal answers at once.
    w.depth = Math.sign(depth) === -Math.sign(w.depth) ? depth : w.depth + depth;
    w.across = Math.sign(across) === -Math.sign(w.across) ? across : w.across + across;
    if (Math.abs(w.depth) >= step) {
      t.move(w.depth > 0 ? 'child' : 'parent');
      w.depth = 0;
    }
    if (Math.abs(w.across) >= step) {
      t.move(w.across > 0 ? 'next' : 'prev');
      w.across = 0;
    }
  };

  let titleWheelAt = -Infinity;
  const onWheel = (e: WheelEvent): void => {
    const o = t.options;
    if (o.pointer === false) return;
    e.preventDefault();
    t.engaged();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? cv.getBoundingClientRect().height : 1;
    const dy = e.deltaY * unit, dx = e.deltaX * unit;
    // Over the title, the wheel is the page's: a pop-out round the view doesn't hear it either. A
    // gesture begun there stays the page's until the wheel rests, though the title moves from under
    // the pointer as the element shrinks or folds.
    if (!e.ctrlKey && (e.timeStamp - titleWheelAt < WHEEL_IDLE || t.onTitle(...local(e))) && t.titleWheel(dy)) {
      titleWheelAt = e.timeStamp;
      e.stopPropagation();
      return;
    }
    if (e.ctrlKey || o.wheel === 'zoom') {
      if (o.pan === false) return;
      // Trackpad pinches arrive as Ctrl+wheel with small deltas; a mouse wheel's are large, so cap them.
      t.zoomBy(Math.exp(-Math.max(-50, Math.min(50, dy)) * 0.006), local(e));
      return;
    }
    const or = o.orientation ?? 'down', [ax, ay] = depthDirection(or), [lx, ly] = leafDirection(or);
    if (o.wheel === 'navigate') {
      // Steps follow the screen: the wheel moves down or up, Shift (or a sideways swipe) right or left,
      // and each becomes whichever move goes that way in this orientation.
      const sx = e.shiftKey ? dy || dx : dx, sy = e.shiftKey ? 0 : dy;
      wheelSteps(sx * ax + sy * ay, sx * lx + sy * ly, e.timeStamp);
      return;
    }
    if (o.pan === false) return;
    const depth = e.shiftKey ? 0 : dy, across = e.shiftKey ? dy || dx : dx;
    t.panBy(-ax * depth - lx * across, -ay * depth - ly * across);
  };

  const onPointerDown = (e: PointerEvent): void => {
    if (t.options.pointer === false || e.button !== 0) return;
    t.engaged();
    cv.focus({ preventScroll: true });
    const at = local(e);
    // The title engages the view and is its own target: nothing under it is picked.
    if (t.onTitle(...at)) return t.titlePressed();
    cv.setPointerCapture(e.pointerId);
    const p = { id: e.pointerId, x: e.clientX, y: e.clientY, dragged: false, focus: t.onFocus(...at), live: true };
    press = p;
    unhold();
    if (p.focus) return;
    // Held still, the press lifts the focus to where it is, and from there drags it.
    hold = {
      x: e.clientX, y: e.clientY,
      timer: setTimeout(() => {
        hold = null;
        if (press !== p || p.dragged || !t.picks(...at)) return;
        p.focus = p.dragged = true;
        t.focusDrag(...at);
      }, HOLD_MS),
    };
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (t.options.pointer === false) return;
    const p = press;
    if (p && p.id === e.pointerId) {
      if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) >= HOLD_SLOP) unhold();
      // Waiting to see whether this is a hold, small movements are neither drag nor pan.
      if (!p.dragged && (hold || Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_SLOP)) return;
      p.dragged = true;
      if (p.focus) {
        if (!p.live) return;
        const [x, y] = local(e), r = cv.getBoundingClientRect();
        // Leaving the view's box cancels, and the drag stays cancelled until the release.
        if (x < 0 || y < 0 || x > r.width || y > r.height) {
          p.live = false;
          t.focusDragEnd(null);
        } else t.focusDrag(x, y);
        return;
      }
      const o = t.options;
      if (e.pointerType === 'touch' && o.wheel === 'navigate') {
        // A touch swipe does what the wheel does: the finger drags the tree, so moving it up steps
        // as the wheel turning down would.
        const or = o.orientation ?? 'down', [ax, ay] = depthDirection(or), [lx, ly] = leafDirection(or);
        const dx = p.x - e.clientX, dy = p.y - e.clientY, depth = dx * ax + dy * ay, across = dx * lx + dy * ly;
        // The first movement, from the press, decides the axis: the larger part.
        if (!p.axis) {
          p.axis = Math.abs(depth) > Math.abs(across) ? 'depth' : 'across';
          swipeTravel.depth = swipeTravel.across = 0;
        }
        wheelSteps(p.axis === 'depth' ? depth : 0, p.axis === 'across' ? across : 0, e.timeStamp, swipeTravel, Math.max(8, t.slotPixels()));
      } else if (o.pan !== false) t.panBy(e.clientX - p.x, e.clientY - p.y);
      p.x = e.clientX;
      p.y = e.clientY;
      t.dragging();
      return;
    }
    t.pointerAt(...local(e));
  };

  const onPointerUp = (e: PointerEvent): void => {
    const p = press;
    if (!p || p.id !== e.pointerId) return;
    press = null;
    unhold();
    if (p.focus && p.dragged) {
      if (p.live) t.focusDragEnd(local(e));
    } else if (!p.dragged) t.clicked(...local(e));
  };

  cv.addEventListener('keydown', onKey, { signal });
  cv.addEventListener('wheel', onWheel, { signal, passive: false });
  cv.addEventListener('pointerdown', onPointerDown, { signal });
  cv.addEventListener('pointermove', onPointerMove, { signal });
  cv.addEventListener('pointerup', onPointerUp, { signal });
  cv.addEventListener('pointercancel', () => {
    unhold();
    if (press?.focus && press.dragged && press.live) t.focusDragEnd(null);
    press = null;
  }, { signal });
  cv.addEventListener('pointerleave', () => t.pointerLeft(), { signal });
  cv.addEventListener('pointerenter', () => t.options.pointer !== false && t.engaged(), { signal });
  cv.addEventListener('focus', () => t.engaged(), { signal });
}
