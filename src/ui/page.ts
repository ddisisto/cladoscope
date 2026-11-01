/**
 * The page's one focus: of the views on a page, the one last engaged by any input is active, and
 * only it draws its spine in the spine colour; the others go idle (see `CladoscopeOptions.idle`).
 */

/** What a page needs of a view: a `Cladoscope` of any data. */
export interface PageView {
  readonly active: boolean;
  setActive(on: boolean): void;
  on(type: 'engage', fn: () => void): () => void;
}

export class Page {
  private readonly views = new Map<PageView, () => void>();
  private active_: PageView | null = null;
  private readonly listeners = new Set<(e: { active: PageView | null }) => void>();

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
    view.setActive(true);
    if (this.active_ === view) this.set(null);
  }

  /** Make a view on the page the active one, and every other idle. */
  activate(view: PageView): void {
    if (view === this.active_ || !this.views.has(view)) return;
    // The new one engages after the old one goes idle, so only one is ever active.
    for (const v of this.views.keys()) if (v !== view) v.setActive(false);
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
    for (const fn of this.listeners) fn({ active: view });
  }
}
