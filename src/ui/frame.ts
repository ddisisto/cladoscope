/**
 * The floating frame and the grip: a context menu's parts. A grip on an element opens the menu for
 * it; the frame floats over the page beside its target, holds it as if active, and closes as focus
 * goes anywhere else, unless pinned.
 */

import type { Page, PageView } from './page.js';

export interface GripOptions {
  /** A click or tap on the grip, a right-click on the element, or its ContextMenu key (or Shift+F10). */
  open(): void;
  /** A drag on the grip, by CSS pixels since the last call: what it's on moves. Left out, it doesn't. */
  move?(dx: number, dy: number): void;
}

/** Pointer travel, in CSS pixels, past which a press on a grip that moves is a drag rather than a click. */
const DRAG_PX = 4;

/**
 * Put a grip on `element`, a small, quiet handle at its top-right edge (`[data-grip]`, styled by the
 * page), and open the menu from a right-click on the element too: see `GripOptions`. The element
 * should be positioned. Returns the function that takes it off again.
 */
export function grip(element: HTMLElement, options: GripOptions): () => void {
  const abort = new AbortController(), signal = abort.signal;
  const g = document.createElement('button');
  g.setAttribute('data-grip', '');
  g.setAttribute('aria-label', 'Menu');
  g.setAttribute('type', 'button');
  Object.assign(g.style, { position: 'absolute', top: '0', right: '0', zIndex: '5', touchAction: 'none' });
  element.appendChild(g);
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
  g.addEventListener('pointerup', () => {
    const p = press;
    press = null;
    if (p && !p.dragged) options.open();
  }, { signal });
  g.addEventListener('pointercancel', () => (press = null), { signal });
  // A keyboard press on the grip as a button.
  g.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      options.open();
    }
  }, { signal });
  // A right-click, the ContextMenu key or Shift+F10 (and a long press, where the browser makes one a context menu).
  element.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    options.open();
  }, { signal });
  return () => {
    abort.abort();
    g.remove();
  };
}

export interface FrameOptions {
  /** The page whose views the frame's target may be: it's held as if active while the frame is open (see `Page.hold`). */
  page?: Page;
  /** Its size when first opened, in CSS pixels. Defaults to 320 × 440, within the viewport. */
  width?: number;
  height?: number;
}

export interface FrameOpenOptions {
  /** The target's view, to hold on the page while the frame is open. */
  view?: PageView;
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
   * Open it for `target`, or retarget it: beside the target until the frame is moved or resized,
   * then where it was left, unless that would cover the target. The target is marked `data-frame-target`, and the container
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

/**
 * A floating frame in `container` (normally the body): fixed over the page, movable by its grip,
 * resizable from its corner, closed by Esc or by focus or a press going anywhere but the frame and
 * its target, unless pinned. `make` builds its contents in its body once, when it's made. Its grip
 * moves it; a click on it calls `grip`, if given (the frame's own menu).
 */
export function floatingFrame(container: HTMLElement, make: (body: HTMLElement) => void, options: FrameOptions & { grip?: () => void } = {}): Frame {
  const abort = new AbortController(), signal = abort.signal, listeners = { open: new Set<(e: { target: HTMLElement }) => void>(), close: new Set<(e: { target: HTMLElement }) => void>() };
  const box = document.createElement('div'), body = document.createElement('div');
  box.setAttribute('data-frame', '');
  Object.assign(box.style, { position: 'fixed', zIndex: '20', display: 'none', flexDirection: 'column', resize: 'both', overflow: 'hidden', boxSizing: 'border-box' });
  body.setAttribute('data-frame-body', '');
  Object.assign(body.style, { position: 'relative', flex: '1 1 0', minHeight: '0' });
  box.appendChild(body);
  container.appendChild(box);
  const offGrip = grip(box, { open: () => options.grip?.(), move: (dx, dy) => moveBy(dx, dy) });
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
  if (typeof ResizeObserver === 'function') {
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
    if (box.style.display === 'none') {
      box.style.display = 'flex';
      if (!box.style.width) {
        box.style.width = `${Math.min(options.width ?? 320, vw() - 2 * GAP)}px`;
        box.style.height = `${Math.min(options.height ?? 440, vh() - 2 * GAP)}px`;
      }
    }
    // Where it was left, unless that would cover its new target.
    const r = t.getBoundingClientRect(), covers = at.left < r.right && at.left + box.offsetWidth > r.left && at.top < r.bottom && at.top + box.offsetHeight > r.top;
    if (placed && !covers) place(at.left, at.top);
    else beside(t);
    release?.();
    release = o.view && options.page ? options.page.hold(o.view) : null;
    emit('open', t);
  };
  const unmark = () => {
    target?.removeAttribute('data-frame-target');
    release?.();
    release = null;
  };
  const close = () => {
    if (!target) return;
    const t = target;
    unmark();
    target = null;
    box.style.display = 'none';
    container.removeAttribute('data-frame-open');
    emit('close', t);
  };
  // Anywhere but the frame and its target closes it, unless pinned.
  const away = (e: Event) => {
    const n = e.target as Node | null;
    if (!target || pinned || !n || box.contains(n) || target.contains(n)) return;
    close();
  };
  document.addEventListener('pointerdown', away, { signal, capture: true });
  document.addEventListener('focusin', away, { signal, capture: true });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && target && !e.defaultPrevented) {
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
