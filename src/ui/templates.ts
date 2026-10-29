/**
 * Templates: Cladoscopes set up as controls over an options tree (see
 * `optionsTree`), sharing one settings memory.
 */

import type { Tree, NodeKey } from '../model/tree.js';
import type { Memory } from '../nav/memory.js';
import { Cladoscope, type CladoscopeOptions } from '../view/cladoscope.js';
import type { OptionNode } from './options.js';

/** A node's label in an options tree. */
export const optionLabel = (i: number, tree: Tree<OptionNode>): string => tree.datum(i)?.label ?? '';

/**
 * The nav list: an options tree as a menu, value leaves labelled at their
 * tips and settings and groups along their branches. Its look is up to
 * `options` (the demo's panel: a strip opening rightwards, insertion
 * order, nearest-pick, an interest cut and a mild lens).
 */
export function navList(container: HTMLElement, tree: Tree<OptionNode>, memory: Memory, options: CladoscopeOptions<OptionNode> = {}): Cladoscope<OptionNode> {
  return new Cladoscope(container, tree, {
    label: optionLabel,
    branchLabel: (i, t) => (t.isLeaf(i) ? null : optionLabel(i, t)),
    ...options,
    memory,
  });
}

export interface DialOptions extends CladoscopeOptions<OptionNode> {
  /** The whole dial's height, as a multiple of its window's. Defaults to 5. */
  extent?: number;
  /** Milliseconds the dial stays open after its value moves, if the pointer isn't on it. Defaults to 700. */
  linger?: number;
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
 * window. The view is a subtree view of the setting, `extent` times the
 * window's height and clipped to it; its look is up to `options` (the
 * demo's: a log depth axis, a spine band showing the value, nearest-pick
 * and midBranch).
 *
 * - **Parks** at the setting's fork while idle, so it follows choices made
 *   elsewhere, and **engages** on pointer or keyboard focus, just past the
 *   fork, where every value crosses, so nothing moves. It engages again
 *   where along the value's branch it was left, so the wheel keeps the last
 *   click's granularity.
 * - **Opens out** to the whole dial when its value moves, and stays open
 *   while the pointer is on it.
 *
 * `frame` is the window: it should have a size and a position other than
 * static. The dial fills its width.
 */
export function dial(frame: HTMLElement, tree: Tree<OptionNode>, setting: NodeKey, memory: Memory, options: DialOptions = {}): Dial {
  const { extent = 5, linger = 700, ...rest } = options;
  const host = document.createElement('div');
  const hs = host.style;
  hs.position = 'absolute';
  hs.left = '0';
  hs.width = '100%';
  frame.appendChild(host);

  // Size the dial round the window, clipped to it unless open.
  let top = 0, isOpen = false;
  const radius = () => parseFloat(getComputedStyle(frame).getPropertyValue('border-top-left-radius')) || 0;
  const clip = () => {
    const r = radius();
    hs.clipPath = isOpen ? `inset(0 round ${r}px)` : `inset(${top}px 0 round ${Math.max(0, r - 1)}px)`;
    hs.transition = `clip-path ${isOpen ? 0.1 : 0.3}s`;
    hs.zIndex = isOpen ? '10' : '1';
  };
  const size = () => {
    const h = frame.clientHeight;
    top = ((extent - 1) / 2) * h;
    hs.top = `${-top}px`;
    hs.height = `${extent * h}px`;
    clip();
  };
  size();
  const resizes = new ResizeObserver(size);
  resizes.observe(frame);

  const view = new Cladoscope<OptionNode>(host, tree, {
    label: optionLabel,
    branchLabel: optionLabel,
    ...rest,
    memory,
    root: tree.indexOf(setting),
  });
  const cv = view.canvas, abort = new AbortController(), signal = abort.signal;

  let at = -1;
  const engage = () => {
    const s = view.simplified, sp = view.spine;
    if (view.focus !== s.root || sp < 0) return;
    const lo = s.y[s.effParent[sp]!]!, hi = s.y[sp]!;
    view.focusOn(sp, { at: at > lo ? Math.min(at, hi) : lo + (hi - lo) * 1e-6 });
  };
  const park = () => {
    if (view.focus !== view.simplified.root) at = view.navigator.focusDistance;
    view.move('root');
  };

  let over = false, timer: ReturnType<typeof setTimeout> | undefined;
  const open = () => {
    isOpen = true;
    clip();
  };
  const close = () => {
    clearTimeout(timer);
    isOpen = false;
    clip();
  };
  cv.addEventListener('pointerenter', () => {
    over = true;
    engage();
  }, { signal });
  cv.addEventListener('focus', engage, { signal });
  cv.addEventListener('pointerleave', () => {
    over = false;
    close();
    if (document.activeElement !== cv) park();
  }, { signal });
  cv.addEventListener('blur', park, { signal });
  const unspine = view.on('spinechange', () => {
    open();
    clearTimeout(timer);
    timer = setTimeout(() => over || close(), linger);
  });

  return {
    view,
    open,
    close,
    destroy() {
      clearTimeout(timer);
      abort.abort();
      unspine();
      resizes.disconnect();
      view.destroy();
      host.remove();
    },
  };
}
