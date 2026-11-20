/**
 * Panes: the page as rows and columns of elements, described as data. The
 * library builds a box for each pane and element, with `data-layout` and
 * `data-state` attributes for the page's CSS to lay out; it decides only
 * which elements fold to their titles when there isn't room for them all.
 */

import { fromHierarchy } from '../model/build.js';
import type { Tree } from '../model/tree.js';
import type { NaturalHeightEvent, TitlePressEvent, TitleWheelEvent } from '../view/types.js';
import type { Page, PageView } from './page.js';

/** How an element takes its pane's room: its own natural size, a share of what's left, or a fixed size in pixels. */
export type SizeHint = 'natural' | 'fill' | number;

/**
 * An element's or pane's branch length in the page tree: what matters is long, and how much of it
 * shows (see `panes`). Defaults to 1; 0 is flex, taking what's left.
 */
type Length = { length?: number };

export interface ViewElement extends Length {
  id: string;
  /** Shown while folded, if the view has no title of its own. */
  title?: string;
  /** Defaults to `natural`. */
  size?: SizeHint;
  /**
   * Its minimum height in a column, in CSS pixels: below it, it folds to its title. Defaults to its
   * root's children and three more lanes, at its `slot` (20 px) each, and the title's row.
   */
  min?: number;
  /** Build the view in `host`, the element's box. */
  make(host: HTMLElement): PaneView;
}

/** Plain HTML beside the trees: a title, but no focus or spine. */
export interface HtmlElement extends Length {
  id: string;
  title?: string;
  size?: SizeHint;
  html: HTMLElement;
}

export interface Pane extends Length {
  layout: 'row' | 'column';
  /** A spec its elements inherit, under their own (see `paneSpecs`). */
  spec?: string;
  /** In dB, as the interest cut's: lower shows more of every element inside, each 6 dB twice as much. Defaults to 0. */
  volume?: number;
  size?: SizeHint;
  children: PaneNode[];
}

export type PaneNode = Pane | ViewElement | HtmlElement;

/** What panes need of an element's view: a `Cladoscope` has it all. */
export interface PaneView {
  readonly options: { readonly title?: string; readonly size?: string; readonly slot?: number };
  /** Its height at natural size with no cap (see `Cladoscope.naturalHeight`). */
  readonly naturalHeight?: number;
  /** Its canvas, which may sit offset in the element's box: `titleY` is measured from its top. */
  readonly canvas?: HTMLElement;
  /** Where its title's line runs, from its canvas's top (see `Cladoscope.titleY`): a folded box shows that row. */
  readonly titleY?: number;
  /** Measure its container again, after a change of size it must see now (see `Cladoscope.resize`). */
  resize?(): void;
  /** How long its transitions take, in milliseconds: folding and unfolding take as long. */
  readonly transitionTime?: number;
  readonly simplified: { readonly root: number };
  readonly tree: { children(i: number): readonly number[] };
  setFolded(on: boolean | 'preview', title?: string): void;
  setOptions(next: { titleSize?: number; stemScale?: number }): void;
  focusOn(node: number): unknown;
  on(type: 'titlepress', fn: (e: TitlePressEvent) => void): () => void;
  on(type: 'titlewheel', fn: (e: TitleWheelEvent) => void): () => void;
  on(type: 'naturalheight', fn: (e: NaturalHeightEvent) => void): () => void;
  destroy(): void;
}

const isPane = (n: PaneNode): n is Pane => 'children' in n;

/**
 * The room below an element's top, down to the viewport's bottom edge or a scrolling ancestor's,
 * which would clip anything reaching past it, less a small margin: how far it can open over the page.
 */
export function roomBelow(el: HTMLElement): number {
  let bottom = window.innerHeight;
  for (let a = el.parentElement; a; a = a.parentElement) {
    if (getComputedStyle(a).getPropertyValue('overflow-y') !== 'visible') bottom = Math.min(bottom, a.getBoundingClientRect().bottom);
  }
  return bottom - el.getBoundingClientRect().top - 8;
}

// The page tree: elements by id, panes by their path of child indices.
function pageTree(root: Pane): Tree<PaneNode> {
  const keys = new Map<PaneNode, string>();
  const name = (n: PaneNode, at: string) => {
    keys.set(n, isPane(n) ? at : n.id);
    if (isPane(n)) n.children.forEach((c, i) => name(c, `${at}/${i}`));
  };
  name(root, 'pane');
  return fromHierarchy<PaneNode>(root, { children: (n) => (isPane(n) ? n.children : null), key: (n) => keys.get(n)!, length: (n) => n.length });
}

/**
 * Each element's fold level on the page tree, from the active element (see interest.md): 6 dB down
 * per halving of its length times its panes' (so flex, length 0, is -Infinity and folds first), and 6
 * dB more per fork from the active element's path, its siblings one fork off. Unlike
 * `interestLevels`, which reads each branch alone and keeps the path's nearest siblings, a page
 * folds by how much of an element shows, and any element but the active one may fold.
 */
function foldLevel(tree: Tree<PaneNode>, i: number, active: number): number {
  const onPath = new Set<number>();
  for (let a = active < 0 ? -1 : tree.parent(active); a >= 0; a = tree.parent(a)) onPath.add(a);
  let len = 0, forks = 1;
  for (let a = i; a >= 0; a = tree.parent(a)) len += 6 * Math.log2(tree.length(a));
  for (let a = tree.parent(i); a >= 0 && !onPath.has(a); a = tree.parent(a)) forks++;
  return len - 6 * forks;
}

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

/** What panes report as an element changes: its state (`peek` while popped up) and growth now. */
export interface PanesChangeEvent {
  id: string;
  state: 'open' | 'folded' | 'peek';
  growth: number;
}

export interface Panes {
  /**
   * The page as a tree, built once and read by folding: each node's datum the description's own pane
   * or element object, by reference; elements keyed by id, panes by their path (`pane`, `pane/0`,
   * `pane/0/2`: child indices); branch lengths as given, flex as zero-length. Show it in a view to
   * see the page as it computes with it.
   */
  readonly tree: Tree<PaneNode>;
  /** An element's view, if it's a tree. */
  view(id: string): PaneView | undefined;
  /** Whether an element is folded to its title now. */
  folded(id: string): boolean;
  /** Fold or unfold an element, as a click on its label does: it stays so until told otherwise, or there's no room. */
  fold(id: string, on: boolean): void;
  /** Grow an element by steps of 6 dB (shrink with negative steps), as the wheel over its title does. Returns whether it changed. */
  grow(id: string, steps: number): boolean;
  /** Step back the last growth or fold made by `grow` or the wheel, as Esc does. Returns whether there was one. */
  back(): boolean;
  /** An element's growth now, in steps. */
  growth(id: string): number;
  /** Decide again which elements fold, as after an element's minimum changes. Resizes do it by themselves. */
  layout(): void;
  /**
   * Follow elements as they fold, pop up, unfold or grow, however it came about (room, a press, the
   * wheel, a call). Returns an unsubscribe function.
   */
  on(type: 'change', fn: (e: PanesChangeEvent) => void): () => void;
  destroy(): void;
}

export interface PanesOptions {
  /** The page whose active element folds last, and whose held ones (see `Page.hold`) don't fold. */
  page?: Page;
}

/** A folded element's height: its title's row, for a title of the default size. */
const FOLDED_PX = 26;
/** Where a view draws a title at its top-left, from its top (see `TITLE_INSET` in the renderer). */
const TITLE_TOP = 8;
const TITLE_PX = 10.5;

/**
 * A title's size for a length, by tier as the options tree's dense values are (each tier a length
 * 2^1.5 apart): 10.5 px at length 1, 2.5 px more or less a tier, within 8 to 18.
 */
export function titleSize(length: number): number {
  return Math.max(8, Math.min(18, TITLE_PX + 2.5 * Math.round(Math.log2(length) / 1.5)));
}
/** Lanes a view shows at its minimum beyond its root's children. */
const EXTRA_LANES = 3;
const LANE_PX = 20;
/** Pointer dwell, in milliseconds, before a folded element pops up. */
const DWELL_MS = 400;
/** Wheel travel over a title, in CSS pixels, per growth step, and the pause after which part of one is forgotten (as a view's). */
const WHEEL_STEP = 50;
const WHEEL_IDLE = 250;

type State = 'open' | 'folded' | 'peek';

interface Built {
  node: ViewElement | HtmlElement;
  /** Its node in the page tree. */
  index: number;
  /** The panes it's in, outermost first. */
  path: Pane[];
  /** Its length along the page tree (its own times its panes'), and its panes' volumes summed. */
  length: number;
  volume: number;
  /** Steps of 6 dB grown (negative: shrunk). */
  growth: number;
  /** Wheel travel over its title not yet a step. */
  wheel: { travel: number; time: number };
  /** Its title's size, by its length. */
  titlePx: number;
  box: HTMLElement;
  host: HTMLElement;
  view?: PaneView;
  state: State;
  /** A click on the label folded or unfolded it. */
  pinned?: 'open' | 'folded';
  /** Height fixed while folded, so the view underneath keeps its size. */
  frozen: boolean;
  frozenPx: string;
  /** A flex view's height held while open: it gives it back only when others need the room. */
  held: number;
  over: boolean;
  /** Held and grown past its share: over its neighbours, its box keeping its place (see `overlay`). */
  lifted: boolean;
  /** Its cap from the last layout, while lifted. */
  restCap: string;
  /** Its natural height changed while held: it lays out again when let go. */
  stale?: boolean;
  dwell?: ReturnType<typeof setTimeout>;
  /** What was last reported of it, as `state growth`. */
  reported: string;
}

/**
 * Build the boxes for `root` in `container` and keep them: each element
 * at least its minimum, and in a column short of room, elements folding to
 * their titles, and back when room returns. What folds first is the interest
 * cut on the page tree: the element with the lowest level, 6 dB down per
 * halving of its length (and its panes'), and 6 dB more per fork from the
 * page's active element; the active element never folds. A folded element holds its spine and shows its focus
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
  const tree = pageTree(root);
  const all: Built[] = [], byId = new Map<string, Built>(), abort = new AbortController(), signal = abort.signal;
  const offs: (() => void)[] = [], listeners = new Set<(e: PanesChangeEvent) => void>();
  // Report an element whose state or growth differs from what was last reported of it.
  const report = (b: Built) => {
    const now = `${b.state} ${b.growth}`;
    if (now === b.reported) return;
    b.reported = now;
    const e = { id: b.node.id, state: b.state, growth: b.growth };
    for (const fn of [...listeners]) fn(e);
  };
  const flex = (s: SizeHint | undefined, natural: boolean) => (s === 'fill' ? '1 1 0' : typeof s === 'number' ? `0 0 ${s}px` : natural ? '0 0 auto' : '1 1 0');

  const build = (p: Pane, parent: HTMLElement, above: Pane[] = []): HTMLElement => {
    const path = [...above, p];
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
        build(c, el, path);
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
      const length = path.reduce((l, q) => l * (q.length ?? 1), c.length ?? 1), volume = path.reduce((v, q) => v + (q.volume ?? 0), 0);
      const b: Built = { node: c, index: tree.indexOf(c.id), path, box, host, state: 'open', frozen: false, frozenPx: '', held: 0, over: false, lifted: false, restCap: '', reported: 'open 0', length, volume, growth: 0, wheel: { travel: 0, time: 0 }, titlePx: titleSize(length) };
      if ('html' in c) {
        if (c.title) {
          const t = document.createElement('div');
          t.setAttribute('data-title', '');
          t.textContent = c.title;
          if (b.titlePx !== TITLE_PX) t.style.fontSize = `${b.titlePx}px`;
          t.addEventListener('click', () => toggle(b, true), { signal });
          t.addEventListener('wheel', (e) => {
            e.preventDefault();
            wheeled(b, e.deltaY * (e.deltaMode === 1 ? 16 : 1), e.timeStamp);
          }, { signal, passive: false });
          box.appendChild(t);
        }
        host.appendChild(c.html);
        box.appendChild(host);
      } else {
        box.appendChild(host);
        b.view = c.make(host);
        // The element's title, for a view without its own: shown on its stem, and while folded.
        b.view.setFolded(false, c.title);
        // Its length sets its label's size and its room together.
        if (b.titlePx !== TITLE_PX || length !== 1) b.view.setOptions({ titleSize: b.titlePx, stemScale: length });
        offs.push(b.view.on('titlepress', (e) => toggle(b, e.atRoot)));
        offs.push(b.view.on('titlewheel', (e) => wheeled(b, e.delta, performance.now())));
        offs.push(b.view.on('naturalheight', () => grew(b)));
      }
      box.addEventListener('pointerenter', () => {
        b.over = true;
        if (b.state === 'folded') b.dwell = setTimeout(() => b.state === 'folded' && b.over && set(b, 'peek'), DWELL_MS);
      }, { signal });
      box.addEventListener('pointerleave', () => {
        b.over = false;
        clearTimeout(b.dwell);
        if (!box.contains(document.activeElement)) relax(b);
        // A layout waiting for the pointer to leave the column looks again once it's settled where it went.
        if (waiting) relayout();
      }, { signal });
      box.addEventListener('focusout', (e) => {
        if (!b.over && !box.contains(e.relatedTarget as Node | null)) relax(b);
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
    const v = b.view, s = v.simplified, title = v.options.title ? b.titlePx + 5.5 : 0;
    return (v.tree.children(s.root).length + EXTRA_LANES) * (v.options.slot ?? LANE_PX) + title + 16;
  }
  const folded = (b: Built) => FOLDED_PX + b.titlePx - TITLE_PX;
  // How far a folded view's content is lifted, so its title's line sits in the folded row where a
  // title at the top-left would: the box shrinks to the label where it sits, on its stem. Measured
  // from the element's box, since the view's canvas may sit offset in it (a revealing pop-out's).
  const lift = (b: Built) => {
    const v = b.view;
    if (v?.titleY === undefined) return 0;
    const offset = v.canvas ? v.canvas.getBoundingClientRect().top - b.host.getBoundingClientRect().top : 0;
    return Math.max(0, Math.round(offset + v.titleY - TITLE_TOP - b.titlePx / 2));
  };
  // A view sized by the page: a natural-sized one, which reports its natural height.
  const sized = (b: Built) => (b.node.size ?? 'natural') === 'natural' && b.view?.options.size === 'natural' && b.view.naturalHeight !== undefined;
  const flexy = (b: Built) => sized(b) && b.length === 0;
  // The height an open element takes: a sized view its natural height times its length, doubled for
  // each 6 dB of growth or of volume below 0, between its minimum and its natural height (a flex one
  // its minimum here, and a share of what's left later); the rest their minimum.
  const need = (b: Built, growth = b.growth) => {
    const min = minOf(b);
    if (!sized(b)) return min;
    const n = b.view!.naturalHeight!;
    return Math.min(n, Math.max(min, flexy(b) ? 0 : n * b.length * 2 ** (growth - b.volume / 6)));
  };

  const set = (b: Built, state: State) => {
    if (state === b.state) return;
    const { box, host } = b, before = { height: box.offsetHeight, top: host.style.top || '0px' };
    if (b.state === 'open' && !host.style.height) {
      // Keep the view's size while folded, so unfolding is immediate.
      host.style.height = b.frozenPx = `${host.offsetHeight}px`;
      b.frozen = true;
    }
    b.state = state;
    box.setAttribute('data-state', state);
    if (state !== 'open') {
      b.held = 0;
      host.style.minHeight = '';
    }
    const hs = host.style;
    // Popped up, its host leaves the flow: the box keeps its width, or in a row it would shrink to
    // nothing and its neighbour slide in under the pointer, which leaves it and folds it again.
    box.style.width = state === 'peek' ? `${box.offsetWidth}px` : '';
    if (state === 'open') {
      box.style.height = box.style.overflow = '';
      if (b.frozen) hs.height = '';
      b.frozen = false;
      Object.assign(hs, { position: 'relative', top: '', left: '', right: '', zIndex: '' });
    } else {
      box.style.height = `${folded(b)}px`;
      box.style.flex = '0 0 auto';
      box.style.overflow = state === 'peek' ? 'visible' : 'hidden';
      // Popped up: over the neighbours, at the minimum, the label where it was.
      // An HTML element's title is its own, above the host: the host pops up below it.
      const title = b.view ? 0 : (box.firstElementChild as HTMLElement | null)?.hasAttribute('data-title') ? (box.firstElementChild as HTMLElement).offsetHeight : 0;
      if (state === 'peek') {
        Object.assign(hs, { position: 'absolute', left: '0', right: '0', zIndex: '10', ...(b.frozen ? { height: `${minOf(b)}px` } : {}) });
        // At its new size at once, so the label stays where it was.
        b.view?.resize?.();
        hs.top = `${title - lift(b)}px`;
      } else {
        Object.assign(hs, { position: 'relative', left: '', right: '', zIndex: '', ...(b.frozen ? { height: b.frozenPx } : {}) });
        // At its frozen size first, which it may not have measured yet (folded as it's first laid
        // out, capped below the height it was made at), so the lift reads where its line is now.
        b.view?.resize?.();
        hs.top = `${-lift(b)}px`;
      }
    }
    if (state === 'open') box.style.flex = flex(b.node.size, true);
    b.view?.setFolded(state === 'open' ? false : state === 'peek' ? 'preview' : true, b.node.title);
    animateFold(b, before);
    report(b);
  };

  // Folding and unfolding as one movement with the view's own: the box eases between its heights,
  // the content between its lifts, so the title slides along its row while the tree opens or
  // closes on either side of it, and the neighbours give or take the room as it goes.
  const animateFold = (b: Built, before: { height: number; top: string }) => {
    const ms = b.view?.transitionTime ?? 0, { box, host } = b;
    if (ms <= 0 || typeof box.animate !== 'function') return;
    const opts = { duration: ms, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' };
    box.animate([{ height: `${before.height}px`, overflow: 'hidden' }, { height: `${box.offsetHeight}px`, overflow: 'hidden' }], opts);
    host.animate([{ top: before.top }, { top: host.style.top || '0px' }], opts);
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

  // Growth: a step down unfolds a folded element, then doubles it; up halves it, then folds it at
  // its minimum. A step goes as far as it takes to change the height, so a short element held at
  // its minimum grows at the first step; steps past either end are ignored. Each can be stepped back.
  const history: { b: Built; growth: number; pinned: Built['pinned'] }[] = [];
  // The growth of the next step that changes its height, or its growth now if none does.
  const stepTo = (b: Built, up: boolean) => {
    if (!sized(b)) return b.growth;
    const now = need(b), d = up ? 1 : -1;
    for (let g = b.growth + d, k = 0; k < 16; g += d, k++) {
      const n = need(b, g);
      if (n !== now) return g;
      // At either end, nothing further changes.
      if (up ? n >= b.view!.naturalHeight! : n <= minOf(b)) break;
    }
    return b.growth;
  };
  function grow(b: Built, steps: number): boolean {
    let changed = false;
    for (let k = 0; k < Math.abs(steps); k++) {
      const up = steps > 0, was = { b, growth: b.growth, pinned: b.pinned };
      if (b.state !== 'open') {
        if (!up) break;
        b.pinned = 'open';
        set(b, 'open');
      } else if (stepTo(b, up) !== b.growth) b.growth = stepTo(b, up);
      else if (up) break;
      else {
        b.pinned = 'folded';
        set(b, b.over ? 'peek' : 'folded');
      }
      history.push(was);
      changed = true;
    }
    if (changed) layout();
    return changed;
  }
  function back(): boolean {
    const h = history.pop();
    if (!h) return false;
    h.b.growth = h.growth;
    if (h.pinned === undefined) delete h.b.pinned;
    else h.b.pinned = h.pinned;
    if (h.b.pinned !== 'folded') set(h.b, 'open');
    else if (h.b.state === 'open') set(h.b, h.b.over ? 'peek' : 'folded');
    layout();
    return true;
  }
  function wheeled(b: Built, delta: number, time: number) {
    const w = b.wheel;
    if (time - w.time > WHEEL_IDLE) w.travel = 0;
    w.time = time;
    w.travel += delta;
    const steps = Math.trunc(w.travel / WHEEL_STEP);
    if (!steps) return;
    w.travel -= steps * WHEEL_STEP;
    grow(b, steps);
  }
  const activeAt = () => {
    const active = options.page?.active;
    return all.findIndex((b) => b.view && (b.view as unknown) === active);
  };

  // Columns short of room fold elements, furthest from the active element first; the rest unfold.
  function layout() {
    const caps = new Map(all.map((b) => [b, b.host.style.maxHeight]));
    // A sized view rests at no more than its share, which follows its tree.
    for (const b of all) if (sized(b) && !flexy(b)) b.host.style.maxHeight = `${need(b)}px`;
    const at = activeAt(), levels = new Map(all.map((b) => [b, foldLevel(tree, b.index, all[at]?.index ?? -1)]));
    const level = (b: Built) => levels.get(b)!;
    const fit = (p: Pane, el: HTMLElement) => {
      const kids = p.children.map((c, i) => [c, el.children[i] as HTMLElement] as const);
      for (const [c, e] of kids) if (isPane(c)) fit(c, e);
      if (p.layout !== 'column') return;
      const gap = parseFloat(getComputedStyle(el).rowGap) || 0, room = el.clientHeight - gap * Math.max(0, kids.length - 1);
      const mine = kids.flatMap(([c]) => (isPane(c) ? [] : [byId.get(c.id)!]));
      const want = new Map(mine.map((b) => [b, b.pinned === 'folded' ? 'folded' : 'open'] as [Built, 'open' | 'folded']));
      // Panes inside take what they take; only elements fold here. Open elements count at their
      // least (a sized view's minimum, or its natural height if that's less), so every one shrinks
      // to it before any folds.
      const least = (b: Built) => (sized(b) ? Math.min(minOf(b), b.view!.naturalHeight!) : need(b));
      let total = kids.reduce((t, [c, e]) => t + (isPane(c) ? e.offsetHeight : 0), 0);
      for (const b of mine) total += want.get(b) === 'folded' ? folded(b) : least(b);
      // The lowest level folds first; on a tie, the furthest from the active element, then the
      // later. A grown element folds only after the rest.
      const far = (b: Built) => (at < 0 ? 0 : Math.abs(all.indexOf(b) - at));
      const grown = (b: Built) => (b.growth > 0 ? 1 : 0);
      const order = mine
        .filter((b) => want.get(b) === 'open' && b.pinned !== 'open' && all.indexOf(b) !== at && !(b.view && options.page?.isHeld(b.view as unknown as PageView)))
        .sort((a, b) => grown(a) - grown(b) || level(a) - level(b) || far(b) - far(a) || all.indexOf(b) - all.indexOf(a));
      for (const b of order) {
        if (total <= room) break;
        total -= least(b) - folded(b);
        want.set(b, 'folded');
      }
      for (const b of mine) {
        const w = want.get(b)!;
        if (w === 'open') set(b, 'open');
        else if (b.state === 'open') set(b, b.over ? 'peek' : 'folded');
        // An open view the page doesn't size (a dial's window) rests at its minimum, as it's counted.
        if (b.view) b.box.style.minHeight = b.state === 'open' && !sized(b) && b.node.size === undefined ? `${minOf(b)}px` : '';
      }
      // What's left goes to the open sized views, up to their share: the grown first, then the
      // highest level, then the nearest the active element; flex views share the rest, up to their
      // natural height.
      let left = Math.max(0, room - total);
      const open = mine.filter((b) => b.state === 'open' && sized(b));
      const shares = open.filter((b) => !flexy(b)).sort((a, b) => grown(b) - grown(a) || level(b) - level(a) || far(a) - far(b) || all.indexOf(a) - all.indexOf(b));
      for (const b of shares) {
        const give = Math.min(left, need(b) - least(b));
        b.host.style.maxHeight = `${least(b) + give}px`;
        left -= give;
      }
      // A flex view holds the room it has, never shrinking as its own tree does, only as others need it.
      const takers = open.filter(flexy);
      for (const b of takers) {
        const room = least(b) + left / takers.length;
        b.held = Math.min(room, Math.max(b.held, b.view!.naturalHeight!));
        b.host.style.maxHeight = b.host.style.minHeight = `${b.held}px`;
      }
    };
    fit(root, rootEl);
    // A lifted element keeps the room it has over the page; the layout's cap is where it rests.
    for (const b of all) if (b.lifted) {
      b.restCap = b.host.style.maxHeight;
      b.host.style.maxHeight = caps.get(b)!;
    }
    // A view reads its cap only when it measures itself, and a new cap alone doesn't resize it.
    for (const b of all) if (b.state === 'open' && b.host.style.maxHeight !== caps.get(b)) b.view?.resize?.();
    for (const b of all) report(b);
  }

  // Held: the pointer is on it, or the keyboard focus is in it.
  const held = (b: Built) => b.over || b.box.contains(document.activeElement);
  const inColumn = (b: Built) => b.path[b.path.length - 1]?.layout === 'column';

  // A view's natural height changed in use (a group opened, a bigger dataset). Held, it grows over
  // its neighbours and nothing else moves; otherwise the page lays out again.
  function grew(b: Built) {
    if (b.state !== 'open' || !sized(b) || !held(b)) return relayout();
    b.stale = true;
    if (b.lifted || b.view!.naturalHeight! > b.host.getBoundingClientRect().height + 0.5) overlay(b);
  }

  // Over its neighbours: the box keeps its height in the flow, and the host, out of it, is capped
  // only by the room below, down to the viewport's edge or a scrolling ancestor's.
  function overlay(b: Built) {
    const { box, host } = b;
    if (!b.lifted) {
      b.restCap = host.style.maxHeight;
      box.style.height = `${box.offsetHeight}px`;
      box.style.flex = '0 0 auto';
      box.setAttribute('data-lifted', '');
      Object.assign(host.style, { position: 'absolute', top: '0', left: '0', right: '0', zIndex: '10' });
      b.lifted = true;
    }
    host.style.maxHeight = `${Math.max(parseFloat(b.restCap) || 0, roomBelow(box))}px`;
    b.view?.resize?.();
  }

  // Neither the pointer nor the keyboard holds it: a popped-up fold folds back; a lifted element
  // drops back into its place, and the page lays out from its natural height, once the pointer has
  // left the column.
  function relax(b: Built) {
    if (b.state === 'peek') set(b, 'folded');
    if (b.lifted) {
      const { box, host } = b;
      b.lifted = false;
      box.removeAttribute('data-lifted');
      box.style.height = '';
      box.style.flex = flex(b.node.size, true);
      Object.assign(host.style, { position: 'relative', top: '', left: '', right: '', zIndex: '', maxHeight: b.restCap });
      b.view?.resize?.();
    }
    if (b.stale) {
      b.stale = false;
      relayout();
    }
  }

  // Lay out again on the next frame, once for any number of changes, and never inside a layout
  // (which resizes views); while the pointer is on an element in a column, wait until it isn't,
  // so nothing moves under it.
  let pending = 0, waiting = false;
  function relayout() {
    if (!pending) pending = requestAnimationFrame(() => {
      pending = 0;
      waiting = all.some((x) => x.over && inColumn(x));
      if (!waiting) layout();
    });
  }

  const rootEl = build(root, container);
  rootEl.style.height = '100%';
  const resizes = new ResizeObserver(() => layout());
  resizes.observe(rootEl);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && back()) e.preventDefault();
  }, { signal });
  layout();

  return {
    tree,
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
    grow: (id, steps) => {
      const b = byId.get(id);
      return !!b && grow(b, steps);
    },
    back,
    growth: (id) => byId.get(id)?.growth ?? 0,
    layout,
    on(_type, fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    destroy() {
      cancelAnimationFrame(pending);
      listeners.clear();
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
