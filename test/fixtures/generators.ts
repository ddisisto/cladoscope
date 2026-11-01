/**
 * Seeded random trees for tests, ported from the POC generators, plus shapes
 * the POC couldn't produce: more than two children per node, single-child
 * chains, and zero-length branches.
 */

import { fromHierarchy } from '../../src/model/build.js';
import type { Tree } from '../../src/model/tree.js';

export interface GenNode {
  len: number;
  children?: GenNode[];
}

export type Rng = () => number;

export function rng(seed: number): Rng {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Binary shapes from the POC. Like the POC, they clamp branch lengths to at least 1e-4.
const MIN_LEN = 1e-4;
const node = (len: number, children?: GenNode[]): GenNode => (children ? { len: Math.max(len, MIN_LEN), children } : { len: Math.max(len, MIN_LEN) });

function tools(r: Rng) {
  const expo = () => -Math.log(r() + 1e-12);
  const gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
  const split = (m: number) => Math.min(m - 1, Math.max(1, Math.round(m * (0.08 + 0.84 * r()))));
  return { expo, gauss, split };
}

type Gen = (n: number, r: Rng) => GenNode;

const ultra: Gen = (n, r) => {
  const { split } = tools(r);
  const make = (m: number, h: number, ph: number): GenNode => {
    if (m === 1) return node(ph - h);
    const a = split(m);
    const ch = (c: number) => (c === 1 ? 0 : h * (0.38 + 0.56 * r()));
    return node(ph - h, [make(a, ch(a), h), make(m - a, ch(m - a), h)]);
  };
  return make(n, 1, 1);
};

const rates: Gen = (n, r) => {
  const { gauss } = tools(r);
  const root = ultra(n, r);
  const stack: [GenNode, number][] = [[root, 1]];
  while (stack.length) {
    const [x, k] = stack.pop()!;
    x.len = Math.max(x.len * k, MIN_LEN);
    for (const c of x.children ?? []) stack.push([c, k * Math.exp(gauss() * 0.22)]);
  }
  return root;
};

const random: Gen = (n, r) => {
  const { expo, split } = tools(r);
  const make = (m: number): GenNode => {
    const len = expo() * 0.5 + 0.02;
    if (m === 1) return node(len);
    const a = split(m);
    return node(len, [make(a), make(m - a)]);
  };
  return make(n);
};

// Birth–death process: lineages split or go extinct, and extinct tips stay in the tree.
const bd: Gen = (n, r) => {
  const { expo } = tools(r);
  for (let tries = 0; tries < 200; tries++) {
    const mu = tries < 100 ? 0.55 : 0.3;
    let t = 0;
    interface Live { n: GenNode; t0: number }
    const kids = (p: GenNode): Live[] => {
      const a = node(0), b = node(0);
      p.children = [a, b];
      return [{ n: a, t0: t }, { n: b, t0: t }];
    };
    const root = node(0);
    const alive = kids(root);
    let total = 2;
    while (alive.length && total < n) {
      const k = alive.length;
      t += expo() / (k * (1 + mu));
      const i = Math.floor(r() * k), L = alive[i]!;
      L.n.len = Math.max(t - L.t0, MIN_LEN);
      alive[i] = alive[k - 1]!;
      alive.pop();
      if (r() < 1 / (1 + mu)) {
        alive.push(...kids(L.n));
        total++;
      }
    }
    if (!alive.length) continue;
    const tEnd = t + (expo() / alive.length) * 0.5;
    for (const L of alive) L.n.len = Math.max(tEnd - L.t0, MIN_LEN);
    return root;
  }
  return random(n, r);
};

const burst: Gen = (n, r) => {
  const { split } = tools(r);
  const make = (m: number, len: number, b: number): GenNode => {
    if (m === 1) return node(len);
    const nb = b > 0 ? b - 1 : r() < 0.3 ? 3 + Math.floor(r() * 4) : 0;
    const inner = () => (nb > 0 ? 0.01 + 0.03 * r() : 0.15 + 0.9 * r());
    const L = (c: number) => (c === 1 ? 0.4 + 1.6 * r() : inner());
    const a = split(m);
    return node(len, [make(a, L(a), nb), make(m - a, L(m - a), nb)]);
  };
  return make(n, 0, 0);
};

// A long backbone with small clades hanging off it. Deep, so it exercises the iterative paths.
const comb: Gen = (n, r) => {
  const { split } = tools(r);
  const small = (m: number): GenNode => {
    const len = m === 1 ? 0.15 + r() * 2.5 : 0.05 + r() * 0.5;
    if (m === 1) return node(len);
    const a = split(m);
    return node(len, [small(a), small(m - a)]);
  };
  const root = node(0);
  let cur = root, left = n;
  while (left > 1) {
    const k = Math.min(left - 1, r() < 0.7 ? 1 : 2 + Math.floor(r() * 5));
    const side = small(k), next = node(0.05 + r() * 0.35);
    cur.children = r() < 0.5 ? [side, next] : [next, side];
    cur = next;
    left -= k;
  }
  return root;
};

// Kingman coalescent: built bottom-up by merging random pairs of lineages.
const coal: Gen = (n, r) => {
  const { expo } = tools(r);
  interface Lin { n: GenNode; h: number }
  const lin: Lin[] = Array.from({ length: n }, () => ({ n: node(0), h: 0 }));
  let t = 0;
  while (lin.length > 1) {
    const k = lin.length;
    t += expo() / ((k * (k - 1)) / 2);
    const i = Math.floor(r() * k), a = lin[i]!;
    lin[i] = lin[k - 1]!;
    lin.pop();
    const j = Math.floor(r() * (k - 1)), b = lin[j]!;
    a.n.len = Math.max(t - a.h, MIN_LEN);
    b.n.len = Math.max(t - b.h, MIN_LEN);
    lin[j] = { n: node(0, [a.n, b.n]), h: t };
  }
  return lin[0]!.n;
};

// Shapes beyond the POC's binary trees.

// Random fan-out of 2–6 children with occasional single-child nodes and zero-length branches.
const nary: Gen = (n, r) => {
  const make = (m: number): GenNode => {
    const len = r() < 0.08 ? 0 : 0.05 + r();
    if (m === 1) return { len };
    if (r() < 0.1) return { len, children: [make(m)] };
    const k = Math.min(m, 2 + Math.floor(r() * 5));
    // Cut m into k positive parts at random points.
    const cuts = new Set<number>();
    while (cuts.size < k - 1) cuts.add(1 + Math.floor(r() * (m - 1)));
    const pts = [0, ...[...cuts].sort((a, b) => a - b), m];
    return { len, children: pts.slice(1).map((p, i) => make(p - pts[i]!)) };
  };
  return make(n);
};

// Like a token trie: long single-child runs that branch off at random points, unit lengths.
const chains: Gen = (n, r) => {
  const root: GenNode = { len: 1 };
  const all: GenNode[] = [root];
  let leaves = 1;
  while (leaves < n) {
    const at = all[Math.floor(r() * all.length)]!;
    // Growing from a leaf extends it; growing from anywhere else adds a leaf.
    if (at.children) leaves++;
    let head = at;
    const runLen = 1 + Math.floor(r() * 12);
    for (let i = 0; i < runLen; i++) {
      const c: GenNode = { len: 1 };
      head.children = [...(head.children ?? []), c];
      all.push(c);
      head = c;
    }
  }
  return root;
};

// Wide and shallow, like a directory tree: some nodes have dozens of children.
const flat: Gen = (n, r) => {
  const make = (m: number, depth: number): GenNode => {
    if (m === 1) return { len: 1 };
    const k = depth >= 4 ? m : Math.min(m, depth === 0 ? 40 : 3 + Math.floor(r() * 30));
    const base = Math.floor(m / k);
    let extra = m - base * k;
    const children: GenNode[] = [];
    for (let i = 0; i < k; i++) children.push(make(base + (extra-- > 0 ? 1 : 0), depth + 1));
    return { len: 1, children };
  };
  return make(n, 0);
};

export const GENERATORS = { ultra, rates, random, bd, burst, comb, coal, nary, chains, flat } satisfies Record<string, Gen>;
export type Shape = keyof typeof GENERATORS;
export const SHAPES = Object.keys(GENERATORS) as Shape[];

/** Shapes whose forks all have exactly two children. Every shape has exactly the requested number of leaves. */
export const BINARY_SHAPES: Shape[] = ['ultra', 'rates', 'random', 'bd', 'burst', 'comb', 'coal'];

export function generateData(shape: Shape, leaves: number, seed = 1): GenNode {
  return GENERATORS[shape](leaves, rng(seed * 9301 + leaves * 7 + shape.length * 131));
}

export function generate(shape: Shape, leaves: number, seed = 1): Tree<GenNode> {
  // Data has no stem: its root sits at the view's edge.
  const data = generateData(shape, leaves, seed);
  return fromHierarchy(data, { length: (d) => (d === data ? 0 : d.len) });
}
