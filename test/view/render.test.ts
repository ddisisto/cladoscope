import { describe, expect, it } from 'vitest';
import { rollUpParts } from '../../src/view/render.js';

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
