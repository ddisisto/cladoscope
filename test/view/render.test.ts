import { describe, expect, it } from 'vitest';
import { fromHierarchy } from '../../src/model/build.js';
import { orderTree } from '../../src/model/order.js';
import { simplify } from '../../src/model/simplify.js';
import { clearSlots, rollUpParts, rollUpRight, rollUpTitle } from '../../src/view/render.js';

// Six pixels a character, like the fake DOM's canvas.
const c = { measureText: (s: string) => ({ width: s.length * 6 }) } as unknown as CanvasRenderingContext2D;
const names = ['Camera', 'anchor', 'still', 'spine'];
const label = (i: number) => names[i]!;
const isLeaf = (i: number) => i >= 2;
const read = (r: ReturnType<typeof rollUpParts>) => r.parts.map((p) => (p.kind === 'text' ? (p.dim ? `(${p.text})` : p.text) : p.kind === 'ring' ? '∘' : '•')).join(' ');

describe('rollUpParts', () => {
  it('runs on with a ring before a fork and a dot before a leaf, dimming the names between', () => {
    const r = rollUpParts(c, label, isLeaf, 0, [1, 2]);
    expect(read(r)).toBe('Camera ∘ (anchor) • still');
    expect(r.width).toBe(6 * 6 + 11 + 6 * 6 + 11 + 5 * 6);
  });

  it('cuts short from the end, keeping the mark before what it cuts, and never the fork itself', () => {
    // Room for the fork, its first mark and three characters.
    expect(read(rollUpParts(c, label, isLeaf, 0, [1, 2], 36 + 11 + 18))).toBe('Camera ∘ (an…)');
    // No room for even two letters after the mark: an ellipsis says there's more.
    expect(read(rollUpParts(c, label, isLeaf, 0, [1, 2], 36 + 14))).toBe('Camera ( …)');
    expect(read(rollUpParts(c, label, isLeaf, 0, [1, 2], 10))).toBe('Camera');
  });
});

describe('clearSlots', () => {
  // Tips in order a b c d e, long and short: a and d reach depth 3, the rest stop at 1.
  const tree = fromHierarchy<{ k: string; l?: number; children?: { k: string; l?: number }[] }>(
    { k: 'r', children: [{ k: 'a', l: 3 }, { k: 'b' }, { k: 'c' }, { k: 'd', l: 3 }, { k: 'e' }] },
    { key: (d) => d.k, length: (d) => d.l ?? 1 },
  );
  const s = simplify(orderTree(tree, 'insertion')), ix = (k: string) => tree.indexOf(k);

  it('counts the slots to the nearest tip that reaches as deep, the edge leaving room', () => {
    // d: the short b and c leave room back to a, three slots away; past e is the edge.
    expect(clearSlots(s, ix('d'), 5)).toBe(3);
    expect(clearSlots(s, ix('d'), 2)).toBe(2);
    // b: a and c both reach its depth, next to it.
    expect(clearSlots(s, ix('b'), 3)).toBe(1);
    // a: d reaches, three slots on; before it is the edge.
    expect(clearSlots(s, ix('a'), 4)).toBe(3);
  });
});

describe('rollUpRight', () => {
  const width = (t: string) => t.length * 6;
  it('prepends ancestors from the right while they fit, the value always staying', () => {
    const steps = ['Main view', 'Layout', 'Bend', 'flat'];
    expect(rollUpRight(steps, width, 1000)).toBe('Main view · Layout · Bend · flat');
    expect(rollUpRight(steps, width, 6 * '… · Bend · flat'.length)).toBe('… · Bend · flat');
    expect(rollUpRight(steps, width, 6)).toBe('flat');
  });
});

describe('rollUpTitle', () => {
  const width = (t: string) => t.length * 6;
  it('runs the title on down the spine, dropping the steps nearest the root first', () => {
    const path = ['Layout', 'Bend', '0.70'];
    expect(rollUpTitle('Main view', path, width, 1000)).toBe('Main view · Layout · Bend · 0.70');
    expect(rollUpTitle('Main view', path, width, 6 * 'Main view · … · Bend · 0.70'.length)).toBe('Main view · … · Bend · 0.70');
    expect(rollUpTitle('Main view', path, width, 10)).toBe('Main view · … · 0.70');
    expect(rollUpTitle('Page', ['Reset\npanel'], width, 1000)).toBe('Page · Reset panel');
    expect(rollUpTitle('Page', [], width, 10)).toBe('Page');
  });
});
