// Just enough of a browser for the view to run under Node: elements that hold listeners, a canvas
// whose 2D context draws nothing, and Path2D. Time is Vitest's fake timers, which also drive
// requestAnimationFrame and performance.now, so a test can let animations land.
import { vi } from 'vitest';
import { Cladoscope, type CladoscopeOptions } from '../../src/view/cladoscope.js';
import type { Lane } from '../../src/view/lane.js';
import type { Tree } from '../../src/model/tree.js';

type Listener = (e: never) => void;
const noop = () => {};

// Anything not set reads as a do-nothing method, so every drawing call is accepted.
function inert<T extends object>(base: T): T {
  return new Proxy(base, {
    get: (t, p) => (p in t ? (t as Record<string | symbol, unknown>)[p] : noop),
  });
}

export class FakeElement {
  readonly style: Record<string, string> = {};
  tabIndex = 0;
  width = 0;
  height = 0;
  private readonly attrs = new Map<string, string>();
  private readonly listeners = new Map<string, Set<Listener>>();
  readonly children: FakeElement[] = [];
  textContent = '';
  private parent: FakeElement | null = null;

  constructor(private readonly rect?: { width: number; height: number }) {}

  addEventListener(type: string, fn: Listener, opts?: { signal?: AbortSignal; capture?: boolean }): void {
    const k = opts?.capture ? `${type}:capture` : type;
    if (!this.listeners.has(k)) this.listeners.set(k, new Set());
    this.listeners.get(k)!.add(fn);
    opts?.signal?.addEventListener('abort', () => this.listeners.get(k)?.delete(fn));
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }
  /**
   * Calls the listeners with a plain event object: ancestors' capturing listeners first, outermost
   * first, then this element's, then, with `bubbles`, the ancestors' others. Returns whether one
   * prevented the default.
   */
  dispatch(type: string, init: Record<string, unknown> = {}): boolean {
    let prevented = false, stopped = false;
    const e = { type, target: this, timeStamp: performance.now(), preventDefault: () => (prevented = true), stopPropagation: () => (stopped = true), ...init };
    const up: FakeElement[] = [];
    for (let p = this.parent; p; p = p.parent) up.push(p);
    const call = (el: FakeElement, k: string) => {
      for (const fn of [...(el.listeners.get(k) ?? [])]) fn(e as never);
    };
    for (const el of [...up].reverse()) call(el, `${type}:capture`);
    call(this, `${type}:capture`);
    call(this, type);
    if (init.bubbles && !stopped) for (const el of up) call(el, type);
    return prevented;
  }
  contains(other: unknown): boolean {
    for (let el = other instanceof FakeElement ? other : null; el; el = el.parent) if (el === this) return true;
    return false;
  }
  listenerCount(): number {
    let n = 0;
    for (const s of this.listeners.values()) n += s.size;
    return n;
  }

  // Sized by its own pixel style, else as made, else as its parent; a pixel max-height caps it.
  private size(): { width: number; height: number } {
    const px = (v: string | undefined) => (v?.endsWith('px') ? parseFloat(v) : undefined);
    const up = () => this.parent?.size() ?? { width: 400, height: 300 };
    const height = px(this.style.height) ?? this.rect?.height ?? up().height;
    return { width: px(this.style.width) ?? this.rect?.width ?? up().width, height: Math.min(height, px(this.style.maxHeight) ?? Infinity) };
  }
  // Placed by its own and its ancestors' pixel tops, as absolute or relative boxes are.
  getBoundingClientRect() {
    const r = this.size();
    let top = 0;
    for (let el: FakeElement | null = this; el; el = el.parent) top += el.style.top?.endsWith('px') ? parseFloat(el.style.top) : 0;
    return { left: 0, top, x: 0, y: top, right: r.width, bottom: top + r.height, width: r.width, height: r.height };
  }
  get clientWidth(): number {
    return this.size().width;
  }
  get clientHeight(): number {
    return this.size().height;
  }
  get offsetWidth(): number {
    return this.size().width;
  }
  get offsetHeight(): number {
    return this.size().height;
  }
  get scrollHeight(): number {
    return this.size().height;
  }
  appendChild(c: FakeElement): void {
    c.parent = this;
    this.children.push(c);
  }
  remove(): void {
    const p = this.parent;
    if (p) p.children.splice(p.children.indexOf(this), 1);
    this.parent = null;
  }
  get childCount(): number {
    return this.children.length;
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }
  hasAttribute(k: string): boolean {
    return this.attrs.has(k);
  }
  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }
  removeAttribute(k: string): void {
    this.attrs.delete(k);
  }
  focus(): void {}
  setPointerCapture(): void {}
  getContext() {
    const store: Record<string, unknown> = {
      // 6 px a letter in the usual sizes (up to 11 px), wider in proportion past them, so a larger label measures larger.
      measureText: (s: string) => ({ width: s.length * 6 * Math.max(1, +(/(\d+(?:\.\d+)?)px/.exec(String(store.font))?.[1] ?? 11) / 11) }),
      createRadialGradient: () => ({ addColorStop: noop }),
      createLinearGradient: () => ({ addColorStop: noop }),
    };
    return inert(store);
  }
}

class FakePath2D {
  constructor() {
    return inert(this);
  }
}

let installed = false;

/** Install the fake browser (once per file) and fake timers (call in `beforeEach`). */
export function useFakeDom(): void {
  if (!installed) {
    installed = true;
    const g = globalThis as Record<string, unknown>;
    g.window = { devicePixelRatio: 1, innerHeight: 800 };
    g.document = Object.assign(new FakeElement(), { createElement: () => new FakeElement(), activeElement: null });
    g.ResizeObserver = class {
      observe = noop;
      disconnect = noop;
    };
    g.Path2D = FakePath2D;
    g.getComputedStyle = (el: FakeElement) => ({ rowGap: '0px', getPropertyValue: (k: string) => (k === 'max-height' ? (el.style?.maxHeight ?? '') : '') });
    // Placeholders for the fake timers to replace: they only fake what exists.
    g.requestAnimationFrame = (fn: (t: number) => void) => setTimeout(() => fn(performance.now()), 16);
    g.cancelAnimationFrame = (id: number) => clearTimeout(id);
  }
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'Date'] });
}

/** A view in a fake 400×300 container, with any styles set on it first. */
export function makeView<T>(tree: Tree<T>, options: CladoscopeOptions<T> = {}, size = { width: 400, height: 300 }, style: Record<string, string> = {}) {
  const host = new FakeElement(size);
  Object.assign(host.style, style);
  const view = new Cladoscope<T>(host as unknown as HTMLElement, tree, options);
  return { view, host, canvas: view.canvas as unknown as FakeElement };
}

/** Let every running animation finish, and memory changes from other views arrive. */
export async function settle(ms = 3000): Promise<void> {
  await Promise.resolve();
  vi.advanceTimersByTime(ms);
  await Promise.resolve();
  vi.advanceTimersByTime(ms);
}

/** Pointer events at a canvas point. */
export const pointer = {
  move: (c: FakeElement, [x, y]: readonly [number, number]) => c.dispatch('pointermove', { clientX: x, clientY: y, pointerId: 1, button: 0 }),
  click: (c: FakeElement, [x, y]: readonly [number, number]) => {
    c.dispatch('pointermove', { clientX: x, clientY: y, pointerId: 1, button: 0 });
    c.dispatch('pointerdown', { clientX: x, clientY: y, pointerId: 1, button: 0 });
    c.dispatch('pointerup', { clientX: x, clientY: y, pointerId: 1, button: 0 });
  },
  leave: (c: FakeElement) => c.dispatch('pointerleave'),
};

/** Midpoint of node i's branch as drawn now: a point a click lands on. */
export function onBranch(view: { lane(i: number): Lane | null }, i: number): [number, number] {
  const l = view.lane(i);
  if (!l) throw new Error(`no lane for ${i}`);
  return [(l.start[0] + l.end[0]) / 2, (l.start[1] + l.end[1]) / 2];
}
