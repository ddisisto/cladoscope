/**
 * Panes: the page as rows and columns of elements, described as data. The
 * library builds a box for each pane and element, with `data-layout` and
 * `data-state` attributes for the page's CSS to lay out; it decides only
 * which elements fold to their titles when there isn't room for them all.
 */

import type { TitlePressEvent } from '../view/cladoscope.js';
import type { Page } from './page.js';

/** How an element takes its pane's room: its own natural size, a share of what's left, or a fixed size in pixels. */
export type SizeHint = 'natural' | 'fill' | number;

export interface ViewElement {
  id: string;
  /** Shown while folded, if the view has no title of its own. */
  title?: string;
  /** Defaults to `natural`. */
  size?: SizeHint;
  /**
   * Its minimum height in a column, in CSS pixels: below it, it folds to its title. Defaults to its
   * root's children and three more lanes, at 20 px each, and the title's row. A natural-sized view
   * rests at no more than this.
   */
  min?: number;
  /**
   * What caps a natural-sized view: its minimum (the default), or `room`, what its column leaves it,
   * so it grows by its volume into free space and shrinks to its minimum before anything folds.
   */
  cap?: 'min' | 'room';
  /** Build the view in `host`, the element's box. */
  make(host: HTMLElement): PaneView;
}

/** Plain HTML beside the trees: a title, but no focus or spine. */
export interface HtmlElement {
  id: string;
  title?: string;
  size?: SizeHint;
  html: HTMLElement;
}

export interface Pane {
  layout: 'row' | 'column';
  /** A spec its elements inherit, under their own (see `paneSpecs`). */
  spec?: string;
  size?: SizeHint;
  children: PaneNode[];
}

export type PaneNode = Pane | ViewElement | HtmlElement;

/** What panes need of an element's view: a `Cladoscope` has it all. */
export interface PaneView {
  readonly options: { readonly title?: string };
  readonly simplified: { readonly root: number };
  readonly tree: { children(i: number): readonly number[] };
  setFolded(on: boolean | 'preview', title?: string): void;
  focusOn(node: number): unknown;
  on(type: 'titlepress', fn: (e: TitlePressEvent) => void): () => void;
  destroy(): void;
}

const isPane = (n: PaneNode): n is Pane => 'children' in n;

/** The specs of the panes above an element, outermost first: pass them to `bindSpec` as `under`. */
export function paneSpecs(root: Pane, id: string): string[] {
  const walk = (p: Pane, above: string[]): string[] | null => {
    const here = p.spec === undefined ? above : [...above, p.spec];
    for (const c of p.children) {
      if (isPane(c)) {
        const found = walk(c, here);
        if (found) return found;
      } else if (c.id === id) return here;
    }
    return null;
  };
  return walk(root, []) ?? [];
}

export interface Panes {
  /** An element's view, if it's a tree. */
  view(id: string): PaneView | undefined;
  /** Whether an element is folded to its title now. */
  folded(id: string): boolean;
  /** Fold or unfold an element, as a click on its label does: it stays so until told otherwise, or there's no room. */
  fold(id: string, on: boolean): void;
  /** Decide again which elements fold, as after an element's minimum changes. Resizes do it by themselves. */
  layout(): void;
  destroy(): void;
}

export interface PanesOptions {
  /** The page whose active element folds last. */
  page?: Page;
}

/** A folded element's height: its title's row. */
const FOLDED_PX = 26;
/** Lanes a view shows at its minimum beyond its root's children. */
const EXTRA_LANES = 3;
const LANE_PX = 20;
/** Pointer dwell, in milliseconds, before a folded element pops up. */
const DWELL_MS = 400;

type State = 'open' | 'folded' | 'peek';

interface Built {
  node: ViewElement | HtmlElement;
  box: HTMLElement;
  host: HTMLElement;
  view?: PaneView;
  state: State;
  /** A click on the label folded or unfolded it. */
  pinned?: 'open' | 'folded';
  /** Height fixed while folded, so the view underneath keeps its size. */
  frozen: boolean;
  frozenPx: string;
  over: boolean;
  dwell?: ReturnType<typeof setTimeout>;
}

/**
 * Build the boxes for `root` in `container` and keep them: each element
 * at least its minimum, and in a column short of room, elements folding to
 * their titles, furthest from the page's active element first, and back
 * when room returns. A folded element holds its spine and shows its focus
 * ring at its label; dwelling on it pops it up at its minimum, over its
 * neighbours and with its label where it was, and a press on the label
 * unfolds it. A press on an open element's label puts the focus at its
 * root, or folds it if the focus is there already.
 *
 * Boxes: `[data-pane]` with `data-layout` (`row` or `column`), and
 * `[data-element]` with `data-state` (`open`, `folded`, or `peek` while
 * popped up), each element's content in a `[data-host]` inside it. The page
 * styles them: flex for the layouts, a background and an edge for `peek`.
 */
export function panes(container: HTMLElement, root: Pane, options: PanesOptions = {}): Panes {
  const all: Built[] = [], byId = new Map<string, Built>(), abort = new AbortController(), signal = abort.signal;
  const offs: (() => void)[] = [];
  const flex = (s: SizeHint | undefined, natural: boolean) => (s === 'fill' ? '1 1 0' : typeof s === 'number' ? `0 0 ${s}px` : natural ? '0 0 auto' : '1 1 0');

  const build = (p: Pane, parent: HTMLElement): HTMLElement => {
    const el = document.createElement('div');
    el.setAttribute('data-pane', '');
    el.setAttribute('data-layout', p.layout);
    el.style.display = 'flex';
    el.style.flexDirection = p.layout;
    el.style.minHeight = el.style.minWidth = '0';
    el.style.flex = flex(p.size, true);
    parent.appendChild(el);
    for (const c of p.children) {
      if (isPane(c)) {
        build(c, el);
        continue;
      }
      const box = document.createElement('div'), host = document.createElement('div');
      box.setAttribute('data-element', c.id);
      box.setAttribute('data-state', 'open');
      box.style.position = 'relative';
      box.style.flex = flex(c.size, true);
      host.setAttribute('data-host', '');
      host.style.position = 'relative';
      el.appendChild(box);
      const b: Built = { node: c, box, host, state: 'open', frozen: false, frozenPx: '', over: false };
      if ('html' in c) {
        if (c.title) {
          const t = document.createElement('div');
          t.setAttribute('data-title', '');
          t.textContent = c.title;
          t.addEventListener('click', () => toggle(b, true), { signal });
          box.appendChild(t);
        }
        host.appendChild(c.html);
        box.appendChild(host);
      } else {
        box.appendChild(host);
        b.view = c.make(host);
        // The element's title, for a view without its own: shown on its stem, and while folded.
        b.view.setFolded(false, c.title);
        offs.push(b.view.on('titlepress', (e) => toggle(b, e.atRoot)));
      }
      box.addEventListener('pointerenter', () => {
        b.over = true;
        if (b.state === 'folded') b.dwell = setTimeout(() => b.state === 'folded' && b.over && set(b, 'peek'), DWELL_MS);
      }, { signal });
      box.addEventListener('pointerleave', () => {
        b.over = false;
        clearTimeout(b.dwell);
        if (b.state === 'peek' && !box.contains(document.activeElement)) set(b, 'folded');
      }, { signal });
      box.addEventListener('focusout', (e) => {
        if (b.state === 'peek' && !b.over && !box.contains(e.relatedTarget as Node | null)) set(b, 'folded');
      }, { signal });
      all.push(b);
      byId.set(c.id, b);
    }
    return el;
  };

  // The element's minimum height in a column.
  function minOf(b: Built): number {
    const n = b.node;
    if ('min' in n && n.min !== undefined) return n.min;
    if (!b.view) return b.box.scrollHeight;
    const v = b.view, s = v.simplified, title = v.options.title ? 16 : 0;
    return (v.tree.children(s.root).length + EXTRA_LANES) * LANE_PX + title + 16;
  }
  const natural = (b: Built) => (b.node.size ?? 'natural') === 'natural';
  const roomy = (b: Built) => natural(b) && 'cap' in b.node && b.node.cap === 'room';
  // The height an open element needs: a natural one its own, unless it takes the room it's left;
  // the rest their minimum.
  const need = (b: Built) => (natural(b) && !roomy(b) ? b.box.offsetHeight : minOf(b));

  const set = (b: Built, state: State) => {
    if (state === b.state) return;
    const { box, host } = b;
    if (b.state === 'open' && !host.style.height) {
      // Keep the view's size while folded, so unfolding is immediate.
      host.style.height = b.frozenPx = `${host.offsetHeight}px`;
      b.frozen = true;
    }
    b.state = state;
    box.setAttribute('data-state', state);
    const hs = host.style;
    if (state === 'open') {
      box.style.height = box.style.overflow = '';
      if (b.frozen) hs.height = '';
      b.frozen = false;
      Object.assign(hs, { position: 'relative', top: '', left: '', right: '', zIndex: '' });
    } else {
      box.style.height = `${FOLDED_PX}px`;
      box.style.flex = '0 0 auto';
      box.style.overflow = state === 'peek' ? 'visible' : 'hidden';
      // Popped up: over the neighbours, at the minimum, the label where it was.
      // An HTML element's title is its own, above the host: the host pops up below it.
      const title = b.view ? 0 : (box.firstElementChild as HTMLElement | null)?.hasAttribute('data-title') ? (box.firstElementChild as HTMLElement).offsetHeight : 0;
      if (state === 'peek') Object.assign(hs, { position: 'absolute', top: `${title}px`, left: '0', right: '0', zIndex: '10', ...(b.frozen ? { height: `${minOf(b)}px` } : {}) });
      else Object.assign(hs, { position: 'relative', top: '', left: '', right: '', zIndex: '', ...(b.frozen ? { height: b.frozenPx } : {}) });
    }
    if (state === 'open') box.style.flex = flex(b.node.size, true);
    b.view?.setFolded(state === 'open' ? false : state === 'peek' ? 'preview' : true, b.node.title);
  };

  // A press on the label: unfold a folded element; fold an open one with its focus there already,
  // or bring its focus there.
  function toggle(b: Built, atRoot: boolean) {
    if (b.state !== 'open') {
      b.pinned = 'open';
      set(b, 'open');
    } else if (atRoot) {
      b.pinned = 'folded';
      set(b, b.over ? 'peek' : 'folded');
    } else if (b.view) {
      b.view.focusOn(b.view.simplified.root);
      return;
    }
    layout();
  }

  // Columns short of room fold elements, furthest from the active element first; the rest unfold.
  function layout() {
    // A natural view rests at no more than its minimum, which follows its tree.
    for (const b of all) if (b.view && natural(b) && !roomy(b)) b.host.style.maxHeight = `${minOf(b)}px`;
    const active = options.page?.active, at = all.findIndex((b) => b.view && (b.view as unknown) === active);
    const fit = (p: Pane, el: HTMLElement) => {
      const kids = p.children.map((c, i) => [c, el.children[i] as HTMLElement] as const);
      for (const [c, e] of kids) if (isPane(c)) fit(c, e);
      if (p.layout !== 'column') return;
      const gap = parseFloat(getComputedStyle(el).rowGap) || 0, room = el.clientHeight - gap * Math.max(0, kids.length - 1);
      const mine = kids.flatMap(([c]) => (isPane(c) ? [] : [byId.get(c.id)!]));
      const want = new Map(mine.map((b) => [b, b.pinned === 'folded' ? 'folded' : 'open'] as [Built, 'open' | 'folded']));
      // Panes inside take what they take; only elements fold here.
      let total = kids.reduce((t, [c, e]) => t + (isPane(c) ? e.offsetHeight : 0), 0);
      for (const b of mine) total += want.get(b) === 'folded' ? FOLDED_PX : b.state === 'open' ? need(b) : minOf(b);
      const order = mine
        .filter((b) => want.get(b) === 'open' && b.pinned !== 'open' && all.indexOf(b) !== at)
        .sort((a, b) => dist(b) - dist(a));
      function dist(b: Built) {
        const i = all.indexOf(b);
        // Ties fold the later first.
        return (at < 0 ? i : Math.abs(i - at)) + i * 1e-3;
      }
      for (const b of order) {
        if (total <= room) break;
        total -= (b.state === 'open' ? need(b) : minOf(b)) - FOLDED_PX;
        want.set(b, 'folded');
      }
      for (const b of mine) {
        const w = want.get(b)!;
        if (w === 'open') set(b, 'open');
        else if (b.state === 'open') set(b, b.over ? 'peek' : 'folded');
      }
      // What's left is shared by the open views that take the room they're left.
      const takers = mine.filter((b) => b.state === 'open' && b.view && roomy(b));
      for (const b of takers) b.host.style.maxHeight = `${minOf(b) + Math.max(0, room - total) / takers.length}px`;
    };
    fit(root, rootEl);
  }

  const rootEl = build(root, container);
  rootEl.style.height = '100%';
  const resizes = new ResizeObserver(() => layout());
  resizes.observe(rootEl);
  layout();

  return {
    view: (id) => byId.get(id)?.view,
    folded: (id) => byId.get(id)?.state !== 'open',
    fold(id, on) {
      const b = byId.get(id);
      if (!b) return;
      b.pinned = on ? 'folded' : 'open';
      if (on && b.state === 'open') set(b, b.over ? 'peek' : 'folded');
      else if (!on) set(b, 'open');
      layout();
    },
    layout,
    destroy() {
      abort.abort();
      resizes.disconnect();
      for (const off of offs) off();
      for (const b of all) {
        clearTimeout(b.dwell);
        b.view?.destroy();
      }
      rootEl.remove();
    },
  };
}
