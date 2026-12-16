/**
 * The view's public types: its options and its events (see `Cladoscope`).
 */

import type { Placement } from './place.js';
import type { Orientation } from '../layout/projection.js';
import type { InterestOptions } from '../model/interest.js';
import type { SiblingOrder } from '../model/order.js';
import type { SimplifyOptions } from '../model/simplify.js';
import type { NodeKey, Tree } from '../model/tree.js';
import type { Memory } from '../nav/memory.js';
import type { SidewaysMode } from '../nav/navigator.js';
import type { Anchor } from './camera.js';
import type { Lens } from './lens.js';
import type { Scheme, Theme } from './theme.js';

export interface CladoscopeOptions<T> {
  /** Sibling order. Defaults to `deepest-first`; growing trees usually want `insertion`. */
  order?: SiblingOrder<T>;
  /** Prune, collapse and comb settings. */
  simplify?: SimplifyOptions;
  /**
   * Fold away detail far from the focus: each node's level in dB, from its
   * branch length and how far it is from the focus's path (see
   * `interestLevels`), is cut below `volume`, again whenever the focus moves.
   * The path through the focus to the spine's end, the nearest siblings of
   * the focus and the end, and wherever the next sideways move would go
   * without the cut, always stay. A folded fork shows
   * what it hides as a haze, denser the more it hides. With `fit`, the
   * volume is raised until the shown tree fits the view at `slot` px a slot
   * (see `fittedVolume`). Off when left out, or at a volume of -Infinity
   * without `fit`.
   */
  interest?: InterestOptions;
  /**
   * Show only this node's subtree (see `SimplifyOptions.root`), by key, as
   * options name nodes (they outlast a tree: a key means the same node in the
   * next one): the focus stays inside it, and choices inside it still write
   * the memory of the nodes above it. `setTree` resets it.
   */
  root?: NodeKey | undefined;
  /**
   * Spacing of the depth grid: the grid lines and axis labels fall on its
   * multiples. Left out or 0, they fall on round numbers that suit the zoom.
   */
  grid?: number;
  /** Snap forks to the depth grid (see `SimplifyOptions.snap`). Needs `grid`. */
  snap?: boolean;
  /**
   * Whether the view has memory (defaults to true): it remembers the last
   * run's end inside each node (in `memory`, shared or its own), down
   * follows it, and each node sits on the slot of its remembered end, so
   * every visited end keeps a straight run up to where a later visit takes
   * over. Off, it writes and reads none: the run below the focus is only the
   * path it has just come up, until a sideways move replaces it.
   */
  trace?: boolean;
  /**
   * While the pointer hovers, show the spine a click would make, without
   * moving the camera or remembering anything: the layout follows it and the
   * live spine dims, so a click only changes the colours (and then the
   * camera follows as usual). Off by default.
   */
  ghost?: boolean;
  /**
   * Pointer trails: every node the pointer passes shows its label, room or
   * not (a terminal's tip label, or its roll-up; a fork's branch label beside
   * its branch), held while pointed at and fading over this many
   * milliseconds after, newest on top. 0, the default, is off.
   */
  trails?: number;
  /**
   * Hover and clicks pick the nearest branch crossing the pointer's depth,
   * wherever the pointer is, rather than only what's under it: with
   * `midBranch`, a click near a branch sets the depth sideways moves step
   * at. Off by default.
   */
  nearest?: boolean;
  /**
   * A move down that can't go deeper runs the node instead, emitting
   * `activate`: from a leaf, the leaf; at a fork whose down target (or a
   * click) is a zero-length leaf, that leaf, which becomes the spine's end
   * while the focus stays at the fork. For controls, where zero-length
   * leaves are actions. `arrive`: as well, any leaf runs as a click or a
   * move down brings the focus onto it, the focus staying there, as a menu's
   * items do; it's drawn as a leaf still. Off by default.
   */
  activate?: boolean | 'arrive';
  /** Magnify around the focus along either axis or both, keeping the rest in view. Off by default. */
  lens?: Lens;
  /** Let the focus sit partway up a branch (see `NavigatorOptions.midBranch`). Off by default: every move lands on a node. */
  midBranch?: boolean;
  /** Let sideways moves past the edge of the tree come round from the other side (see `NavigatorOptions.wrap`). Off by default. */
  wrap?: boolean;
  /** How sideways moves pick a level, with `midBranch`. */
  sideways?: SidewaysMode;
  /**
   * A title, drawn in the top-left corner: a target that engages the view without picking
   * anything in it. Left out, none.
   */
  title?: string;
  /** The title's size in CSS pixels. Defaults to 10.5; panes set it by an element's length. */
  titleSize?: number;
  /**
   * How much of the root's stem shows, as a multiple of its length: the title's room. Defaults to
   * 1; panes set it to an element's length, as they set `titleSize`, so one length sets both.
   */
  stemScale?: number;
  /**
   * Navigation memory to read and write (see `Memory`), kept across new
   * trees. Defaults to a private one, cleared with each new tree. Read only
   * when the view is made; `setTree` can swap it. Views sharing a memory
   * follow each other's choices: one that breaks the spine (an ancestor of
   * the focus now leading outside it) moves the focus up above the break,
   * and one below the focus moves the run. Unused without `trace`.
   */
  memory?: Memory;
  orientation?: Orientation;
  /**
   * The depth axis: `linear` (the default), or `log`, which gives short
   * branches room next to long ones: the shortest branch shown gets as much
   * as each doubling after it. Distances stay as they are; only the axis changes.
   */
  depthAxis?: 'linear' | 'log';
  /** 0 is a straight strip, 1 a closed circle. */
  bend?: number;
  /**
   * `spine` (the default) keeps the spine fixed on screen, and the tree
   * slides or turns under it. `free` keeps a strip's content still instead,
   * for plain overviews; a bent tree still turns the spine to the same spoke.
   * `still` keeps the picture still at every bend, so only the lens and the
   * highlights move: the natural setting for a lens over a whole tree.
   * `fill` is `spine`, except that near the tree's ends the spine moves out
   * towards them, so a strip keeps filling the view, and a tree that fits
   * stays still.
   */
  anchor?: Anchor;
  /**
   * Open the spine into a band this many pixels wide: everything on either
   * side moves half of it away, at every bend and zoom, and the spine's
   * branch labels draw inside it. Defaults to 0, a plain line.
   */
  spineWidth?: number;
  /**
   * `container` (the default): the view fills its container, whatever its
   * size. `natural`: the view sets its container's height to what the shown
   * tree needs at a natural scale (`slot` px a slot along the leaf axis, 40 px
   * per longest branch along depth), leaving the width to the page; a
   * `max-height` caps it. While the pointer is over the view it only grows.
   * Strips only: a bent view fills its container.
   */
  size?: 'container' | 'natural';
  /**
   * Pixels a slot along the leaf axis at the natural scale: a natural
   * size's height, and the room an interest fit cuts to, so a larger slot
   * keeps fewer leaves, each with more room. Defaults to 20.
   */
  slot?: number;
  /**
   * Pull the spine straight (the default). `false`: the tree holds still in
   * its plain layout, whatever the focus, and the spine is drawn in its
   * colour along its own path; the camera lines up the focus's own branch
   * where a straight spine would sit.
   */
  straight?: boolean;
  /** Where the fixed spine sits, as a fraction of the plot along the leaf axis. Defaults to 0.5. */
  spineAt?: number;
  /**
   * Allow panning along the leaf axis (drag, Shift+wheel) with a fixed spine.
   * The spine then stays wherever it is dragged to. A free camera always pans.
   */
  panAcross?: boolean;
  /**
   * After a move, pan to keep the focus in view (true, the default); `fit`: fit the focus and
   * everything below it, as F does, after every move, from a fitted whole tree too; off, the camera
   * stays put unless fitting.
   */
  follow?: boolean | 'fit';
  /** Drag, wheel scroll and pinch pan and zoom the camera. Defaults to true. */
  pan?: boolean;
  /** Arrow keys (following the orientation), Home, F (fit focus) and 0 (fit all) on the focused canvas. Defaults to true. */
  keyboard?: boolean;
  /** Which keys move, beside Enter and Space for down: `arrows` (the default), or `wasd`, adding W, A, S and D as the arrows. */
  keys?: 'arrows' | 'wasd';
  /** Wheel, pinch, drag, click and hover. Defaults to true. */
  pointer?: boolean;
  /**
   * What the wheel does. `scroll` (the default) pans along the depth axis,
   * or across with Shift. `navigate` moves one step per wheel tick in the
   * screen direction of the wheel: down or up, or right or left with Shift,
   * whichever move that is in this orientation. `zoom` zooms, as Ctrl+wheel
   * does in every mode.
   */
  wheel?: 'scroll' | 'navigate' | 'zoom';
  /** Text for a terminal's label. Defaults to its key. A tip label breaks lines at `\n`; elsewhere (a branch label, a roll-up, the title) it reads as a space. */
  label?: (i: number, tree: Tree<T>) => string;
  /**
   * Text along a node's branch, in its lane: beside the line from its fork,
   * where the lane is wide enough, clipped at the branch's end. With
   * `spineWidth`, the spine's segments show theirs centred in the band.
   * Left out, a fork's branch shows its own label (`label`), unless it's folded into a tip (whose
   * tip label already names it), and a leaf's
   * none; `draw.labels` turns branch labels off.
   */
  branchLabel?: (i: number, tree: Tree<T>) => string | null | undefined;
  /**
   * A node's label's style, over its kind's usual look (see `LabelStyle`): for its tip label, its
   * roll-up and its branch label alike. Null or left out for the usual.
   */
  labelStyle?: (i: number, tree: Tree<T>) => LabelStyle | null | undefined;
  /**
   * A number per node that sizes its labels with `draw.labelSize: 'level'`: a field of the data,
   * or one summed down a subtree. Read as `length` is: against the median, in tiers.
   */
  labelLevel?: (i: number, tree: Tree<T>) => number;
  /**
   * Colour scheme for the defaults: `auto` (the default) follows the page's
   * light or dark preference and changes with it.
   */
  scheme?: Scheme;
  /**
   * Theme fields that override the defaults and any `--cladoscope-*` CSS
   * custom properties on the container (see `cssTheme`).
   */
  theme?: Partial<Theme>;
  /** What to draw besides the tree: axis, cut line, markers, labels, and how labels fit. */
  draw?: DrawOptions;
  /** Colour the biggest clades. Defaults to true. */
  colourClades?: boolean;
  /** Animation length in milliseconds. Defaults to 560, or 0 when the user prefers reduced motion. */
  duration?: number;
}

/** What the view draws. The tree's lines and everything besides it are on by default; lanes are off. */
export interface DrawOptions {
  /**
   * The tree's branches and fork bars: `branches` (the default) through the
   * middle of each clade, `gutter` along each lane's edge so the rest of the
   * lane is clear for content, as in a file explorer, or `none` to let lanes
   * show the structure alone.
   */
  lines?: 'branches' | 'gutter' | 'none';
  /**
   * Each node's lane as a box: `fill` tints them edge to edge (an icicle in
   * a strip, a sunburst when bent), `outline` draws their edges. Clicks and
   * hover then find the lane under the pointer. Defaults to `none`.
   */
  lanes?: 'none' | 'outline' | 'fill';
  /** How far tips' lanes run: to the tip, or on to the deepest tip. Defaults to `full` when lanes are drawn. */
  reach?: 'tip' | 'full';
  /** Depth ticks, their labels and the grid lines. */
  axis?: boolean;
  /** The dashed sideways level line. */
  cut?: boolean;
  /** Marks on the sideways neighbours and on where up and down go. The focus is always marked. */
  markers?: boolean;
  /**
   * Which labels show: `both` (the default) at the tips and beside forks' branches, in their lanes,
   * or only `tips`, only `branches`, or `none`. A fork's branch label is its own label, unless
   * `branchLabel` gives another.
   */
  labels?: 'both' | 'tips' | 'branches' | 'none';
  /**
   * Which way labels read, tips' and branches' each: `along` their branch (the default), `across`
   * it, or `level` whatever the orientation. A tip label turned is centred on its line past the
   * tip (level: for a row of buttons opening downwards). A branch label turned across sits at its
   * node's end of the branch, just before its children's bar, centred in its lane and reading
   * along the bar, a heading over the children it names, back along its branch where the lane has
   * no room across for it; level, it does that where its branch runs up or down the screen, and
   * reads along it where it runs across.
   */
  turn?: { tips?: Turn; branches?: Turn };
  /**
   * A folded fork's tip label runs on down the path to its remembered end: `Camera ∘ anchor • still`,
   * a ring before a fork, a dot before a leaf. Defaults to true.
   */
  rollUp?: boolean;
  /** Line widths for branches and the spine, as a multiple of their usual widths. Defaults to 1. */
  weight?: number;
  /**
   * How a tip label gives way where its place past the tip has no room on screen, and so how much
   * room the camera's fit leaves round the tree. `auto` (the default): past the tip, else pulled
   * back over its own branch just far enough to end inside the canvas (no further than the fork
   * above, cut short there, and stepping over the focus ring); the fit leaves room past the tips
   * for the widest shown label, so at rest every label is past its tip. `compact`: over its branch,
   * ending just short of the tip, where it fits between the fork and the tip, else as auto; the fit
   * leaves only a small inset, so the tree fills the view. `fixed`: past the tip only, with room
   * left for it as auto does.
   */
  fit?: 'auto' | 'compact' | 'fixed';
  /**
   * What sizes each node's labels, as a level against the median of the shown nodes' (6 dB per
   * halving), in tiers 2^1.5 apart: `off` (the default), `length` (its branch length; zero, an
   * action's, keeps the usual size), `tips` (how many tips below it), or `level` (`labelLevel`).
   * A size from `labelStyle` wins.
   */
  labelSize?: 'off' | 'length' | 'tips' | 'level';
}

/** Which way a kind of label reads (see `DrawOptions.turn`). */
export type Turn = 'along' | 'across' | 'level';

/** A node's label's look, over its kind's usual one. */
export interface LabelStyle {
  /** Size as a multiple of the kind's usual (1): its gaps, being in em, follow it. */
  size?: number;
  /** Font weight, as CSS's (400 normal, 600 the run's end's). */
  weight?: number;
  /**
   * Where the label wants to be in its lane, over its kind's usual (see `Placement`): a tip label's
   * past the tip, a branch label's beside the line just on from the fork. The fit's ways of giving
   * way (`draw.fit`) are for a tip label past its tip, on its line: elsewhere it stays put.
   */
  placement?: Placement;
}

export type Direction = 'parent' | 'child' | 'prev' | 'next' | 'root';

export interface ChangeEvent {
  focus: number;
  /** The run's end (see `Cladoscope.run`). */
  run: number;
}

export interface FocusChangeEvent {
  focus: number;
  /** Depth of the focus point (see `Simplified.y`): above the node itself when partway up its branch. */
  at: number;
  previous: number;
}

export interface ProposalChangeEvent {
  /** The child of the focus fork proposed by sideways moves, or -1 (see `Navigator.proposal`). */
  proposal: number;
  previous: number;
}

export interface ActivateEvent {
  /** The leaf run (see `activate`). */
  node: number;
}

export interface HoverEvent {
  /** The node under the pointer, or -1 when it leaves. */
  node: number;
  /** Depth along the node's branch under the pointer (see `Simplified.y`). */
  at: number;
}

export interface ActiveChangeEvent {
  /** Whether the view is now the page's active element (see `Cladoscope.active`). */
  active: boolean;
}

export interface CladoscopeEvents {
  /** The focus or the run's end changed. */
  change: ChangeEvent;
  /** The focus moved, including along its branch. */
  focuschange: FocusChangeEvent;
  /** A sideways move at a fork proposed a child, or the proposal was dropped: for previews before down accepts it. */
  proposalchange: ProposalChangeEvent;
  /** The node under the pointer changed. */
  hover: HoverEvent;
  /** A move down had nowhere deeper to go, and ran a leaf (see `activate`). */
  activate: ActivateEvent;
  /** Input reached the view (the pointer arriving, a press, the wheel, a key, keyboard focus): a page makes it active. */
  engage: Record<string, never>;
  /** The view became the page's active element, or stopped being it (see `setActive`). */
  activechange: ActiveChangeEvent;
  /** A press on the title: what it does is up to the page (panes fold or unfold the view, see `panes`). */
  titlepress: TitlePressEvent;
  /** The wheel over the title: with a listener, it no longer steps or scrolls there (panes grow and shrink the view). */
  titlewheel: TitleWheelEvent;
  /** Its natural height changed (see `naturalHeight`): a page sizing it lays out again (see `panes`). Only with `size: 'natural'`. */
  naturalheight: NaturalHeightEvent;
}

export interface TitlePressEvent {
  /** Whether the focus was at the root, the title, already, or the view is folded (see `setFolded`). */
  atRoot: boolean;
}

export interface NaturalHeightEvent {
  /** The new natural height in CSS pixels: what the view would take uncapped, not the height it's easing through. */
  height: number;
}

export interface TitleWheelEvent {
  /** Wheel travel in CSS pixels, down positive. */
  delta: number;
}
