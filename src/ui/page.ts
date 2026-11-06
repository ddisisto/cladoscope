/**
 * The page's one focus: of the views on a page, the one last engaged by any input is active, and
 * only it draws its spine in the spine colour; the others go idle (see `CladoscopeOptions.idle`).
 * A view can be held as if active while another is (a context menu's target, see `hold`). Where
 * the keyboard focus is in one view and the pointer has engaged another, both are split: drawn
 * between active and idle, until a click, the pointer going back, or a key settles it.
 */

/** What a page needs of a view: a `Cladoscope` of any data. */
export interface PageView {
  readonly active: boolean;
  setActive(on: boolean): void;
  on(type: 'engage', fn: () => void): () => void;
  /** What holds the keyboard focus for it, to tell where keys go. */
  readonly canvas?: HTMLElement;
  /** Draw it between active and idle: the keys and the pointer are in different views, this one of them. */
  setSplit?(on: boolean): void;
}

export class Page {
  private readonly views = new Map<PageView, () => void>();
  private active_: PageView | null = null;
  /** Held views, and how many holds each: it's let go when the last is. */
  private readonly held = new Map<PageView, number>();
  private readonly listeners = new Set<(e: { active: PageView | null }) => void>();
  /** The view holding the keyboard focus, if any. */
  private keys: PageView | null = null;

  constructor() {
    if (typeof document === 'undefined') return;
    const owner = (n: unknown) => [...this.views.keys()].find((v) => v.canvas && n && v.canvas.contains(n as Node)) ?? null;
    document.addEventListener('focusin', (e) => this.keysTo(owner(e.target)));
    document.addEventListener('focusout', (e) => (e as FocusEvent).relatedTarget === null && this.keysTo(null));
  }

  /** The view the keys go to: the one holding the keyboard focus, or null. */
  get keyboard(): PageView | null {
    return this.keys;
  }

  /** The active view, or null before any is added. */
  get active(): PageView | null {
    return this.active_;
  }

  /**
   * Put a view on the page: input reaching it makes it active. The first view added starts
   * active; the rest start idle. Returns a function that takes it off again.
   */
  add(view: PageView): () => void {
    if (this.views.has(view)) return () => this.remove(view);
    this.views.set(view, view.on('engage', () => this.activate(view)));
    if (this.active_) view.setActive(false);
    else this.activate(view);
    return () => this.remove(view);
  }

  /** Take a view off the page. It's active again, as a view on its own always is. */
  remove(view: PageView): void {
    const off = this.views.get(view);
    if (!off) return;
    off();
    this.views.delete(view);
    this.held.delete(view);
    view.setSplit?.(false);
    view.setActive(true);
    if (this.keys === view) this.keys = null;
    if (this.active_ === view) this.set(null);
  }

  /**
   * Hold a view on the page as if active while others are engaged: it doesn't go idle (stop
   * drawing as active, or fold in `panes`) until let go, as a context menu holds its target while the menu is in use.
   * Returns the function that lets it go, idle again unless it's the active one by then or still
   * held by another hold (a menu and an editor on one target).
   */
  hold(view: PageView): () => void {
    if (!this.views.has(view)) return () => {};
    this.held.set(view, (this.held.get(view) ?? 0) + 1);
    view.setActive(true);
    let done = false;
    return () => {
      const n = this.held.get(view);
      if (done || n === undefined) return;
      done = true;
      if (n > 1) return void this.held.set(view, n - 1);
      this.held.delete(view);
      if (view !== this.active_ && this.views.has(view)) view.setActive(false);
    };
  }

  /** Whether a view is held (see `hold`). */
  isHeld(view: PageView): boolean {
    return this.held.has(view);
  }

  /** Make a view on the page the active one, and every other idle but those held. */
  activate(view: PageView): void {
    if (view === this.active_ || !this.views.has(view)) return;
    // The new one engages after the old one goes idle, so only one is ever active.
    for (const v of this.views.keys()) if (v !== view && !this.held.has(v)) v.setActive(false);
    view.setActive(true);
    this.set(view);
  }

  /** Listen for the active view changing. Returns a function that stops listening. */
  on(type: 'change', fn: (e: { active: PageView | null }) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(view: PageView | null): void {
    this.active_ = view;
    this.resplit();
    for (const fn of this.listeners) fn({ active: view });
  }

  private keysTo(view: PageView | null): void {
    if (view === this.keys) return;
    this.keys = view;
    this.resplit();
  }

  // Split the keyboard's view and the active one while they differ; nothing otherwise.
  private resplit(): void {
    const k = this.keys, a = this.active_, split = !!k && !!a && k !== a;
    for (const v of this.views.keys()) v.setSplit?.(split && (v === k || v === a));
  }
}
