/**
 * The spine layout: places every node along the leaf axis, in slot units.
 *
 * Each terminal owns a slot, laid end to end in display order. The spine (the
 * path from the root to its end, a terminal or a fork) is pulled straight:
 * every node on it sits where its end does. Every other node sits where its
 * `remembered` node does, if it has one, else midway across its children. A
 * fork where the spine or a remembered run stops, with nothing chosen below
 * it, sits in the middle gap between its children instead, so no child lies
 * straight below it as if chosen. A node always lies within the span of its
 * own children's positions, so within its own terminals, and sibling spans
 * are disjoint and ordered, so nothing crosses.
 *
 * Depth is not decided here: a node's depth is its distance from the root.
 * Fitting to the screen is the view's job.
 */

import type { Simplified } from '../model/simplify.js';

export interface LayoutOptions {
  /** Navigable node to pull the path to straight, normally a terminal. Omit for a plain layout with no spine. */
  spine?: number;
  /**
   * A child of a spine that ends at a fork, proposed but not chosen
   * (`Navigator.proposal`): the spine lines up with it.
   */
  proposed?: number;
  /** Width of each terminal's slot, by node index. Defaults to 1. */
  slotWidth?: (i: number) => number;
  /**
   * Where each node sits across its slots: `middle` (the default) midway
   * across its children and centred in a terminal's slot, or `edge` at the
   * lower edge of its slots, so every line runs along its lane's edge and
   * leaves the rest of the lane clear. Spine nodes stay on the spine.
   */
  place?: 'middle' | 'edge';
  /**
   * The node inside each node where the spine last ended, or -1 (normally
   * `Navigator.remembered`). A node sits where its remembered node does, so
   * every visited node keeps a straight run up to where a later visit takes
   * over, and the rest of the tree keeps its middle placement.
   */
  remembered?: (i: number) => number;
}

export class Layout<T = unknown> {
  /** Position along the leaf axis for every node. Hidden nodes take their visible ancestor's position. */
  readonly x: Float64Array;
  /** Start of each terminal's slot, by position in `terminals`; the slot ends at the next start or at `width`. */
  readonly slotStart: Float64Array;
  /** Total width of all slots. */
  readonly width: number;
  /** The spine's end, or -1. */
  readonly spine: number;
  /** The proposed child the spine lines up with, or -1. */
  readonly proposed: number;
  /** Nodes on the path from the root to the spine's end, hidden or not. */
  readonly onSpine: Uint8Array;

  constructor(
    readonly simplified: Simplified<T>,
    opts: LayoutOptions = {},
  ) {
    const s = simplified, tree = s.tree, n = tree.size, pre = s.ordering.pre, terms = s.terminals;
    const spine = opts.spine ?? -1;
    if (spine !== -1 && !(spine >= 0 && spine < n && s.navigable(spine))) {
      throw new Error(`Spine must end at a navigable node, got node ${spine}`);
    }
    this.spine = spine;
    const proposed = opts.proposed ?? -1;
    this.proposed = spine >= 0 && proposed >= 0 && s.navigable(proposed) && s.effParent[proposed] === spine ? proposed : -1;

    this.slotStart = new Float64Array(terms.length);
    const slotX = new Float64Array(terms.length), edge = opts.place === 'edge';
    let acc = 0;
    for (let k = 0; k < terms.length; k++) {
      const w = opts.slotWidth ? opts.slotWidth(terms[k]!) : 1;
      if (!(w >= 0) || !Number.isFinite(w)) throw new Error(`Slot width must be finite and non-negative, got ${w} for node ${terms[k]}`);
      this.slotStart[k] = acc;
      slotX[k] = edge ? acc : acc + w / 2;
      acc += w;
    }
    this.width = acc;

    this.onSpine = new Uint8Array(n);
    for (let a = spine; a >= 0; a = tree.parent(a)) this.onSpine[a] = 1;

    // Each fork's remembered node, and the forks where a run stops with nothing chosen below.
    const rem = new Int32Array(n).fill(-1), stops = new Uint8Array(n);
    if (spine >= 0 && !s.terminal[spine]) stops[spine] = 1;
    if (opts.remembered) {
      for (let i = 0; i < n; i++) {
        if (s.hidden[i] || s.terminal[i] || s.absorbed[i]) continue;
        const r = opts.remembered(i);
        if (r < 0 || r === i || !s.navigable(r) || !s.ordering.contains(i, r)) continue;
        rem[i] = r;
        if (!s.terminal[r]) stops[r] = 1;
      }
    }

    const x = (this.x = new Float64Array(n));
    for (let k = n - 1; k >= 0; k--) {
      const i = pre[k]!;
      if (s.hidden[i]) continue;
      if (s.terminal[i]) x[i] = slotX[s.termLo[i]!]!;
      else if (this.onSpine[i] && i !== spine) x[i] = x[spine]!;
      else {
        // An absorbed fork is placed over its own visible children, for drawing it as a ghost.
        const ks = s.absorbed[i] ? Array.from(s.ordering.children(i)).filter((c) => !s.hidden[c]) : s.effChildren(i);
        let lo = Infinity, hi = -Infinity;
        for (const c of ks) {
          if (x[c]! < lo) lo = x[c]!;
          if (x[c]! > hi) hi = x[c]!;
        }
        // A remembered node is followed through the child holding it, so that child sits on it too.
        // At the edge, a fork sits on its first child, so a line continues straight into it.
        const r = i === spine && this.proposed >= 0 ? this.proposed : rem[i]!;
        if (r >= 0) x[i] = Math.min(Math.max(x[r]!, lo), hi);
        else if (edge) x[i] = lo;
        else if (stops[i] && ks.length > 1) {
          const g = ks.length >> 1;
          x[i] = (x[ks[g - 1]!]! + x[ks[g]!]!) / 2;
        } else x[i] = (lo + hi) / 2;
      }
    }
    // Hidden detail folds into its nearest visible ancestor.
    for (let k = 1; k < n; k++) {
      const i = pre[k]!;
      if (s.hidden[i]) x[i] = x[tree.parent(i)]!;
    }
  }
}

export function layoutSpine<T>(simplified: Simplified<T>, opts: LayoutOptions = {}): Layout<T> {
  return new Layout(simplified, opts);
}
