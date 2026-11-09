/**
 * Templates: Cladoscopes set up as controls over an options tree (see
 * `optionsTree`), sharing one settings memory.
 */

import type { Tree, NodeKey } from '../model/tree.js';
import { Cladoscope, type CladoscopeOptions } from '../view/cladoscope.js';
import type { OptionNode } from './options.js';
import type { Page } from './page.js';

/** A node's label in an options tree. */
export const optionLabel = (i: number, tree: Tree<OptionNode>): string => tree.datum(i)?.label ?? '';

/**
 * The nav list: an options tree as a menu, value leaves labelled at their
 * tips and settings and groups along their branches. Its look is up to
 * `options` (the demo's panel: a strip opening rightwards, insertion
 * order, nearest-pick, an interest cut and a mild lens), and its settings
 * memory is `options.memory`, as any view's.
 */
export function navList(container: HTMLElement, tree: Tree<OptionNode>, options: CladoscopeOptions<OptionNode> = {}): Cladoscope<OptionNode> {
  return new Cladoscope(container, tree, {
    label: optionLabel,
    branchLabel: (i, t) => (t.isLeaf(i) ? null : optionLabel(i, t)),
    ...options,
  });
}

export interface PopOutOptions {
  /**
   * How it opens. `grow` (the default): the view's natural height is capped by the slot's
   * `max-height` at rest and by `cap` while open, so a fitted volume shows more. `reveal`: the view
   * is always its full size, `extent` times the slot's height and centred on it, and the slot
   * clips it until it opens, so nothing refits or moves.
   */
  mode?: 'grow' | 'reveal';
  /**
   * What opens it: `change` (the default), the view's spine or proposal moving across threads, so
   * setting the depth along the spine, or looking, leaves it shut; or `use`, also a click or the
   * wheel in it, or keyboard focus arriving. Never the pointer arriving, which may be aiming at
   * something already shown.
   */
  opens?: 'use' | 'change';
  /** Milliseconds it stays open after a change, unless the pointer or keyboard focus is in it. Defaults to 700. */
  linger?: number;
  /** `reveal`: the view's height as a multiple of the slot's. Defaults to 5. */
  extent?: number;
  /**
   * `grow`: the cap while open, in pixels. Defaults to `growth` times the resting cap, within the
   * room from the slot's top down to the viewport's bottom edge, or a scrolling ancestor's.
   */
  cap?: number;
  /** `grow`: how much bigger it opens than at rest, unless `cap` is given. Defaults to 2: a bigger window on the tree, not all of it. */
  growth?: number;
}

export interface PopOut<T> {
  readonly view: Cladoscope<T>;
  readonly isOpen: boolean;
  open(): void;
  close(): void;
  destroy(): void;
}

/**
 * A pop-out: a view in a slot of the page that opens over its neighbours while in use and blends
 * into the page at rest. `make` builds the view in the host element it's given, which sits in
 * `slot`; the slot should have a position other than static, and for `reveal` a size.
 *
 * The host's `data-popout` attribute is `open` or `closed`, for the page to style: boxed while
 * open (a background and an edge, as `--cladoscope-background` and a shadow, say, since a border
 * would change the box) and transparent at rest. It closes when the pointer leaves, on Esc, on a
 * press outside (touch has no leave), and `linger` after a change unless the pointer or focus is in it.
 */
export function popOut<T>(slot: HTMLElement, make: (host: HTMLElement) => Cladoscope<T>, options: PopOutOptions = {}): PopOut<T> {
  const { mode = 'grow', opens = 'change', linger = 700, extent = 5, growth = 2 } = options;
  const host = document.createElement('div');
  const hs = host.style;
  hs.position = 'absolute';
  hs.left = '0';
  hs.width = '100%';
  hs.zIndex = '1';
  host.setAttribute('data-popout', 'closed');
  slot.appendChild(host);

  let isOpen = false, top = 0;
  const px = (el: HTMLElement, k: string) => {
    const v = getComputedStyle(el).getPropertyValue(k).trim();
    return v.endsWith('px') ? parseFloat(v) : NaN;
  };
  // Grow: the slot's own max-height caps the view at rest; the slot keeps the resting height, so
  // the page doesn't move while the view grows over it.
  const rest = () => px(slot, 'max-height') || Infinity;
  // Down to the viewport's bottom edge, or a scrolling ancestor's, which would clip it.
  const openCap = () => {
    if (options.cap !== undefined) return options.cap;
    let bottom = window.innerHeight;
    for (let el = slot.parentElement; el; el = el.parentElement) {
      if (getComputedStyle(el).getPropertyValue('overflow-y') !== 'visible') bottom = Math.min(bottom, el.getBoundingClientRect().bottom);
    }
    return Math.max(rest(), Math.min(rest() * growth, bottom - slot.getBoundingClientRect().top - 8));
  };
  const capPx = (v: number) => (Number.isFinite(v) ? `${v}px` : '');
  // At rest, the cap follows the slot's max-height, which the page may change (panes do).
  const hold = () => {
    if (isOpen) return;
    const cap = capPx(rest()), height = capPx(Math.min(host.getBoundingClientRect().height, rest()));
    if (hs.maxHeight !== cap) hs.maxHeight = cap;
    if (slot.style.height !== height) slot.style.height = height;
  };
  // Reveal: the view round the slot, clipped to it unless open (with room for the edge to show).
  const clip = () => {
    const r = px(host, 'border-top-left-radius') || 0;
    hs.clipPath = isOpen ? 'inset(-16px)' : `inset(${top}px 0 round ${r}px)`;
    hs.transition = `clip-path ${isOpen ? 0.1 : 0.3}s`;
  };
  const place = () => {
    const h = slot.clientHeight;
    top = ((extent - 1) / 2) * h;
    hs.top = `${-top}px`;
    hs.height = `${extent * h}px`;
    clip();
  };
  if (mode === 'reveal') place();
  else {
    hs.top = '0';
    hs.maxHeight = capPx(rest());
  }

  const view = make(host);
  const resizes = new ResizeObserver(mode === 'reveal' ? place : hold);
  resizes.observe(mode === 'reveal' ? slot : host);
  // A new max-height on the slot doesn't resize it (its height is the view's), so watch its style too.
  const styles = mode === 'grow' && typeof MutationObserver === 'function' ? new MutationObserver(hold) : null;
  styles?.observe(slot, { attributes: true, attributeFilter: ['style'] });
  if (mode === 'grow') resizes.observe(slot);

  // Open or close. A cap lowered as the pointer leaves reaches the view in its own leave, which
  // refits once; otherwise the view is told, since a box below the old cap won't resize.
  const set = (on: boolean, leaving = false) => {
    clearTimeout(timer);
    if (on === isOpen) return;
    isOpen = on;
    host.setAttribute('data-popout', on ? 'open' : 'closed');
    hs.zIndex = on ? '10' : '1';
    view.refreshTheme();
    if (mode === 'reveal') clip();
    else {
      hs.maxHeight = capPx(on ? openCap() : rest());
      if (!leaving) view.resize();
    }
  };

  const abort = new AbortController(), signal = abort.signal;
  let over = false, focused = false, timer: ReturnType<typeof setTimeout> | undefined;
  // Capturing, so the pop-out hears the view's own enter and leave first.
  host.addEventListener('pointerenter', () => (over = true), { signal, capture: true });
  host.addEventListener('pointerleave', (e) => {
    if (!over || e.pointerType === 'touch') return;
    over = false;
    set(false, true);
  }, { signal, capture: true });
  host.addEventListener('focusin', () => {
    focused = true;
    // Keyboard focus; a click focuses too, but opens once it has landed.
    if (opens === 'use' && !over) set(true);
  }, { signal });
  host.addEventListener('focusout', () => {
    focused = false;
    if (!over) set(false);
  }, { signal });
  host.addEventListener('keydown', (e) => e.key === 'Escape' && set(false), { signal });
  // Bubbling, so a click or a wheel step lands on the tree as it was before it grows.
  if (opens === 'use') for (const type of ['pointerup', 'wheel']) host.addEventListener(type, () => set(true), { signal });
  document.addEventListener('pointerdown', (e) => {
    if (!isOpen || host.contains(e.target as Node)) return;
    over = false;
    set(false);
  }, { signal, capture: true });
  // A change opens it for its linger, held only by the pointer, or by keyboard focus where focus
  // is what opens it: a click leaves the canvas focused after the pointer has gone, and a change
  // made elsewhere later would otherwise hold it open over its neighbours.
  const changed = () => {
    set(true);
    timer = setTimeout(() => over || (opens === 'use' && focused) || set(false), linger);
  };
  // A change of value: the run's end moving, whoever moved it.
  let lastRun = view.run;
  const unspine = view.on('change', ({ run }) => run !== lastRun && ((lastRun = run), changed())), unpropose = view.on('proposalchange', (e) => e.proposal >= 0 && changed());

  return {
    view,
    get isOpen() {
      return isOpen;
    },
    open: () => set(true),
    close: () => set(false),
    destroy() {
      clearTimeout(timer);
      abort.abort();
      unspine();
      unpropose();
      resizes.disconnect();
      styles?.disconnect();
      view.destroy();
      host.remove();
      slot.style.height = '';
    },
  };
}

export interface DialOptions extends CladoscopeOptions<OptionNode> {
  /** The setting it turns, by key: a dial is a subtree view of it. */
  root: NodeKey;
  /** The whole dial's height, as a multiple of its window's. Defaults to 5. */
  extent?: number;
  /** Milliseconds the dial stays open after its value moves, if the pointer isn't on it. Defaults to 700. */
  linger?: number;
  /**
   * The page it's on, which engages it with the rest. Left out, it engages while the pointer or
   * keyboard focus is on it, and is idle otherwise.
   */
  page?: Page;
}

export interface Dial {
  readonly view: Cladoscope<OptionNode>;
  /** Open the whole dial, as when its value moves. */
  open(): void;
  /** Close it to its window. */
  close(): void;
  destroy(): void;
}

/**
 * A dial: one setting of an options tree as a control, turning under a
 * window. The view is a subtree view of the setting (`root`), `extent` times the
 * window's height, in a revealing pop-out (see `popOut`) that opens only
 * when the value moves; its look is up to `options` (the demo's: a log
 * depth axis, a spine band showing the value, nearest-pick and midBranch).
 *
 * - **Shows** choices made elsewhere: its focus stays where along the
 *   value's branch it was left, so the wheel keeps the last click's
 *   granularity, until another value is chosen, which takes the focus up to
 *   the setting's fork with the new value proposed. The first
 *   time it's engaged, its focus goes just past the fork, where every value
 *   crosses, so nothing moves.
 * - **Opens out** to the whole dial when its value moves, and stays open
 *   while the pointer is on it.
 *
 * `frame` is the window: it should have a size and a position other than
 * static. The dial fills its width.
 */
export function dial(frame: HTMLElement, tree: Tree<OptionNode>, options: DialOptions): Dial {
  const { extent = 5, linger = 700, page, ...rest } = options;
  const pop = popOut(frame, (host) => new Cladoscope<OptionNode>(host, tree, {
    label: optionLabel,
    branchLabel: optionLabel,
    ...rest,
  }), { mode: 'reveal', opens: 'change', linger, extent });
  const view = pop.view, cv = view.canvas, abort = new AbortController(), signal = abort.signal;

  // Engaged with nowhere to go back to, the focus goes just past the fork.
  const unactive = view.on('activechange', ({ active }) => {
    const s = view.simplified, sp = view.run;
    if (!active || view.focus !== s.root || sp < 0) return;
    const lo = s.y[s.effParent[sp]!]!, hi = s.y[sp]!;
    view.focusOn(sp, { at: lo + (hi - lo) * 1e-6 });
  });
  const unpage = page ? page.add(view) : null;
  if (!page) {
    view.setActive(false);
    cv.addEventListener('pointerenter', () => view.setActive(true), { signal });
    cv.addEventListener('focus', () => view.setActive(true), { signal });
    cv.addEventListener('pointerleave', () => document.activeElement !== cv && view.setActive(false), { signal });
    cv.addEventListener('blur', () => view.setActive(false), { signal });
  }

  return {
    view,
    open: pop.open,
    close: pop.close,
    destroy() {
      abort.abort();
      unactive();
      unpage?.();
      pop.destroy();
    },
  };
}
