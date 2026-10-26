/**
 * The spine layout: places every node along the leaf axis, in slot units.
 *
 * Each terminal owns a slot, laid end to end in display order. The spine (the
 * path from the root to one terminal) is pulled straight: every node on it
 * sits at the spine terminal's slot. Every other node sits at the slot of its
 * `remembered` terminal, if it has one, else midway across its children. A
 * node always lies within the span of its own children's positions, so
 * within its own terminals, and sibling spans are disjoint and ordered, so
 * nothing crosses.
 *
 * Depth is not decided here: a node's depth is its distance from the root.
 * Fitting to the screen is the view's job.
 */

import type { Simplified } from '../model/simplify.js';

export interface LayoutOptions {
  /** Terminal node to pull straight. Omit for a plain layout with no spine. */
  spine?: number;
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
   * The terminal each node was last navigated through, or -1 (normally
   * `Navigator.remembered`). A node sits on its remembered terminal's slot,
   * so every visited terminal keeps a straight run up to where a later visit
   * takes over, and the rest of the tree keeps its middle placement.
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
  /** The spine terminal, or -1. */
  readonly spine: number;
  /** Nodes on the path from the root to the spine terminal, hidden or not. */
  readonly onSpine: Uint8Array;

  constructor(
    readonly simplified: Simplified<T>,
    opts: LayoutOptions = {},
  ) {
    const s = simplified, tree = s.tree, n = tree.size, pre = s.ordering.pre, terms = s.terminals;
    const spine = opts.spine ?? -1;
    if (spine !== -1 && !(spine >= 0 && spine < n && s.terminal[spine])) {
      throw new Error(`Spine must be a visible terminal, got node ${spine}`);
    }
    this.spine = spine;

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
    const spineX = spine >= 0 ? slotX[s.termLo[spine]!]! : 0;

    const x = (this.x = new Float64Array(n));
    for (let k = n - 1; k >= 0; k--) {
      const i = pre[k]!;
      if (s.hidden[i]) continue;
      if (s.terminal[i]) x[i] = slotX[s.termLo[i]!]!;
      else if (this.onSpine[i]) x[i] = spineX;
      else {
        // An absorbed fork is placed over its own visible children, for drawing it as a ghost.
        const ks = s.absorbed[i] ? Array.from(s.ordering.children(i)).filter((c) => !s.hidden[c]) : s.effChildren(i);
        let lo = Infinity, hi = -Infinity;
        for (const c of ks) {
          if (x[c]! < lo) lo = x[c]!;
          if (x[c]! > hi) hi = x[c]!;
        }
        // A remembered terminal is followed through the child holding it, so that child sits on it too.
        // At the edge, a fork sits on its first child, so a line continues straight into it.
        const r = opts.remembered && !s.absorbed[i] ? opts.remembered(i) : -1;
        const kept = r >= 0 && s.terminal[r] && s.ordering.contains(i, r) ? slotX[s.termLo[r]!]! : edge ? lo : NaN;
        x[i] = Number.isFinite(kept) ? Math.min(Math.max(kept, lo), hi) : (lo + hi) / 2;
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
