/**
 * The floating frame and the grip: a context menu's parts. A grip on an element opens the menu for
 * it; the frame floats over the page beside its target, holds it as if active, and closes as focus
 * goes anywhere else, unless pinned.
 */

import type { Page, PageView } from './page.js';

export interface GripOptions {
  /**
   * A click or tap on the grip, a right-click on the element, or its ContextMenu key (or Shift+F10):
   * `at` is where, in viewport pixels, the pointer's place or the grip's for a key.
   */
  open(at: { x: number; y: number }): void;
  /** A drag on the grip, by CSS pixels since the last call: what it's on moves. Left out, it doesn't. */
  move?(dx: number, dy: number): void;
  /** Show the handle. Defaults to true; without it, only a right-click (or its keys) opens the menu. */
  handle?: boolean;
  /** Open on a right-click on the element, its ContextMenu key or Shift+F10. Defaults to true; off, the element keeps them (a data view's, for its data). */
  rightClick?: boolean;
}

/** Pointer travel, in CSS pixels, past which a press on a grip that moves is a drag rather than a click. */
const DRAG_PX = 4;

/**
 * Put a grip on `element`, a small, quiet handle at its top-right edge (`[data-grip]`, styled by the
 * page), and open the menu from a right-click on the element too, either of them optional: see
 * `GripOptions`. The element should be positioned. Returns the function that takes it off again.
 */
export function grip(element: HTMLElement, options: GripOptions): () => void {
  const abort = new AbortController(), signal = abort.signal;
  const g = document.createElement('button');
  g.setAttribute('data-grip', '');
  g.setAttribute('aria-label', 'Menu');
  g.setAttribute('type', 'button');
  Object.assign(g.style, { position: 'absolute', top: '0', right: '0', zIndex: '5', touchAction: 'none' });
  if (options.handle !== false) element.appendChild(g);
  let press: { x: number; y: number; dragged: boolean } | null = null;
  g.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    press = { x: e.clientX, y: e.clientY, dragged: false };
    g.setPointerCapture?.(e.pointerId);
  }, { signal });
  g.addEventListener('pointermove', (e) => {
    if (!press || !options.move) return;
    const dx = e.clientX - press.x, dy = e.clientY - press.y;
    if (!press.dragged && Math.hypot(dx, dy) < DRAG_PX) return;
    press.dragged = true;
    press.x = e.clientX;
    press.y = e.clientY;
    options.move(dx, dy);
  }, { signal });
  // Under the grip, for a key; the pointer's place for a press.
  const under = () => {
    const r = g.getBoundingClientRect();
    return { x: r.left, y: r.bottom };
  };
  g.addEventListener('pointerup', (e) => {
    const p = press;
    press = null;
    if (p && !p.dragged) options.open({ x: e.clientX, y: e.clientY });
  }, { signal });
  g.addEventListener('pointercancel', () => (press = null), { signal });
  // A keyboard press on the grip as a button.
  g.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      options.open(under());
    }
  }, { signal });
  // A right-click, the ContextMenu key or Shift+F10 (and a long press, where the browser makes one a context menu).
  if (options.rightClick !== false) element.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    // The innermost grip's: an element inside another's, as a frame's contents are.
    e.stopPropagation();
    // Without a handle, a key opens it at the element's top-left.
    const r = element.getBoundingClientRect();
    options.open(e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : options.handle === false ? { x: r.left, y: r.top } : under());
  }, { signal });
  return () => {
    abort.abort();
    g.remove();
  };
}

export interface FrameOptions {
  /** The page whose views the frame's target may be: it's held as if active while the frame is open (see `Page.hold`). */
  page?: Page;
  /** Its size when first opened, in CSS pixels, within the viewport: 320 × 440 by default; `auto` is its content's height. */
  width?: number;
  height?: number | 'auto';
  /** A grip that moves it, its place kept. Defaults to true; a menu, false. */
  movable?: boolean;
  /** Resizable from its corner. Defaults to true. */
  resizable?: boolean;
  /**
   * What closes it: a press or focus anywhere but the frame and its target (`away`, the default),
   * or anything outside the frame itself, a wheel too (`outside`: a menu's). Frames opened after it
   * count as part of it.
   */
  dismiss?: 'away' | 'outside';
  /** A click on its grip: the frame's own menu, at the pointer. */
  grip?: (at: { x: number; y: number }) => void;
}

export interface FrameOpenOptions {
  /** The target's view, to hold on the page while the frame is open. */
  view?: PageView;
  /** Open with its top-left here, in viewport pixels (a grip, or the pointer), rather than beside the target. */
  at?: { x: number; y: number };
}

export interface Frame {
  /** The frame itself, `[data-frame]`, fixed over the page. */
  readonly box: HTMLElement;
  /** Where its contents go: `make` fills it. */
  readonly body: HTMLElement;
  /** What it's open for, or null while closed. */
  readonly target: HTMLElement | null;
  readonly isOpen: boolean;
  /** Pinned, it stays open whatever focus does; Esc still closes it. */
  pinned: boolean;
  /**
   * Open it for `target`, or retarget it (Esc closes the frame opened last first): beside the target until the frame is moved or resized,
   * then where it was left, unless that would cover the target; retargeted to itself, or to something in it, where it is. The target is marked `data-frame-target`, and the container
   * `data-frame-open`, for the page to dim the rest.
   */
  open(target: HTMLElement, options?: FrameOpenOptions): void;
  close(): void;
  /** Move it by CSS pixels, kept within the viewport: its grip does. */
  moveBy(dx: number, dy: number): void;
  /** Follow it opening (or retargeting) and closing. Returns an unsubscribe function. */
  on(type: 'open' | 'close', fn: (e: { target: HTMLElement }) => void): () => void;
  destroy(): void;
}

/** The gap between a frame and its target, and the viewport's edge, in CSS pixels. */
const GAP = 8;
/** Open frames, the last opened last: Esc closes only that one (an editor before the menu it's editing), and it's drawn on top. */
const opened: HTMLElement[] = [];
/** What each open frame is open for, so a mark stays while another frame still needs it. */
const marks = new Map<HTMLElement, { target: HTMLElement; container: HTMLElement }>();
let raised = 20;

/**
 * A floating frame in `container` (normally the body): fixed over the page, movable by its grip,
 * resizable from its corner, closed by Esc or by focus or a press going anywhere but the frame and
 * its target, unless pinned. `make` builds its contents in its body once, when it's made. Its grip
 * moves it; a click on it calls `grip`, if given (the frame's own menu). Neither movable nor
 * resizable, with an `auto` height, it's a menu: opened at a point, sized by what's in it.
 */
export function floatingFrame(container: HTMLElement, make: (body: HTMLElement) => void, options: FrameOptions = {}): Frame {
  const movable = options.movable ?? true, resizable = options.resizable ?? true, auto = options.height === 'auto';
  const abort = new AbortController(), signal = abort.signal, listeners = { open: new Set<(e: { target: HTMLElement }) => void>(), close: new Set<(e: { target: HTMLElement }) => void>() };
  const box = document.createElement('div'), body = document.createElement('div');
  box.setAttribute('data-frame', '');
  Object.assign(box.style, { position: 'fixed', zIndex: '20', display: 'none', flexDirection: 'column', resize: resizable ? 'both' : 'none', overflow: 'hidden', boxSizing: 'border-box' });
  body.setAttribute('data-frame-body', '');
  Object.assign(body.style, { position: 'relative', flex: auto ? '0 0 auto' : '1 1 0', minHeight: '0' });
  box.appendChild(body);
  container.appendChild(box);
  const offGrip = movable ? grip(box, { open: (at) => options.grip?.(at), move: (dx, dy) => moveBy(dx, dy) }) : () => {};
  make(body);

  let target: HTMLElement | null = null, release: (() => void) | null = null, placed = false, pinned = false;
  const vw = () => window.innerWidth || 1024, vh = () => window.innerHeight || 768;
  const at = { left: 0, top: 0 };
  const place = (left: number, top: number) => {
    const w = box.offsetWidth, h = box.offsetHeight;
    at.left = Math.max(GAP, Math.min(left, vw() - w - GAP));
    at.top = Math.max(GAP, Math.min(top, vh() - h - GAP));
    box.style.left = `${at.left}px`;
    box.style.top = `${at.top}px`;
  };
  function moveBy(dx: number, dy: number) {
    placed = true;
    place(at.left + dx, at.top + dy);
  }
  // Beside the target: to its right if there's room, else its left; with room on neither, on the
  // side with more, over as little of it as can be. Level with its top.
  const beside = (t: HTMLElement) => {
    const r = t.getBoundingClientRect(), w = box.offsetWidth, right = vw() - r.right, left = r.left;
    place(right >= w + 2 * GAP || (left < w + 2 * GAP && right >= left) ? r.right + GAP : r.left - GAP - w, r.top);
  };
  // Resized from its corner: it stays where it's left.
  if (movable && resizable && typeof ResizeObserver === 'function') {
    let first = true;
    const ro = new ResizeObserver(() => {
      if (!first && target) placed = true;
      first = false;
    });
    ro.observe(box);
    signal.addEventListener('abort', () => ro.disconnect());
  }

  const emit = (type: 'open' | 'close', t: HTMLElement) => {
    for (const fn of [...listeners[type]]) fn({ target: t });
  };
  const open = (t: HTMLElement, o: FrameOpenOptions = {}) => {
    if (target && target !== t) unmark();
    target = t;
    t.setAttribute('data-frame-target', '');
    container.setAttribute('data-frame-open', '');
    marks.set(box, { target: t, container });
    const shown = box.style.display !== 'none';
    if (!shown) {
      box.style.display = 'flex';
      if (!box.style.width) {
        box.style.width = `${Math.min(options.width ?? 320, vw() - 2 * GAP)}px`;
        if (auto) box.style.maxHeight = `${vh() - 2 * GAP}px`;
        else box.style.height = `${Math.min((options.height as number | undefined) ?? 440, vh() - 2 * GAP)}px`;
      }
    }
    // At the point asked; else, open for itself (what's in it), where it is; else where it was left,
    // unless that would cover its new target; else beside it.
    const r = t.getBoundingClientRect(), covers = at.left < r.right && at.left + box.offsetWidth > r.left && at.top < r.bottom && at.top + box.offsetHeight > r.top;
    if (o.at) place(o.at.x, o.at.y);
    else if (shown && box.contains(t)) place(at.left, at.top);
    else if (placed && !covers) place(at.left, at.top);
    else beside(t);
    release?.();
    release = o.view && options.page ? options.page.hold(o.view) : null;
    if (opened.includes(box)) opened.splice(opened.indexOf(box), 1);
    opened.push(box);
    box.style.zIndex = String(++raised);
    emit('open', t);
  };
  // Clear the marks no other open frame still needs.
  const unmark = () => {
    marks.delete(box);
    const still = [...marks.values()];
    if (target && !still.some((m) => m.target === target)) target.removeAttribute('data-frame-target');
    if (!still.some((m) => m.container === container)) container.removeAttribute('data-frame-open');
    release?.();
    release = null;
  };
  const close = () => {
    if (!target) return;
    const t = target;
    unmark();
    target = null;
    opened.splice(opened.indexOf(box), 1);
    box.style.display = 'none';
    emit('close', t);
  };
  // Anywhere but the frame and its target closes it (or anywhere but the frame), unless pinned. A
  // frame opened after it counts as its own: an editor over the menu it's editing.
  const outside = options.dismiss === 'outside';
  const away = (e: Event) => {
    const n = e.target as Node | null;
    if (!target || pinned || !n || box.contains(n) || (!outside && target.contains(n))) return;
    if (opened.slice(opened.indexOf(box) + 1).some((b) => b.contains(n))) return;
    close();
  };
  document.addEventListener('pointerdown', away, { signal, capture: true });
  document.addEventListener('focusin', away, { signal, capture: true });
  if (outside) document.addEventListener('wheel', away, { signal, capture: true, passive: true });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && target && !e.defaultPrevented && opened[opened.length - 1] === box) {
      e.preventDefault();
      close();
    }
  }, { signal });

  return {
    box,
    body,
    get target() {
      return target;
    },
    get isOpen() {
      return target !== null;
    },
    get pinned() {
      return pinned;
    },
    set pinned(on: boolean) {
      pinned = on;
    },
    open,
    close,
    moveBy,
    on(type, fn) {
      listeners[type].add(fn);
      return () => listeners[type].delete(fn);
    },
    destroy() {
      close();
      abort.abort();
      offGrip();
      box.remove();
    },
  };
}
