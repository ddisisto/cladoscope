import { describe, expect, it } from 'vitest';
import { Memory, type MemoryRefusedEvent } from '../../src/nav/memory.js';

describe('Memory locks', () => {
  it("refuses everyone's writes to locked keys but the owner's, and says so", () => {
    const m = new Memory([['a', 'x']]), owner = {}, other = {}, refused: MemoryRefusedEvent[] = [];
    m.on('refused', (e) => refused.push(e));
    m.lock(['a', 'b'], owner);
    expect(m.restore([['a', 'y'], ['b', 'y'], ['c', 'y']], other)).toBe(true);
    expect([m.get('a'), m.get('b'), m.get('c')]).toEqual(['x', undefined, 'y']);
    expect(refused).toEqual([{ keys: ['a', 'b'], owner, source: other }]);
    // Unsourced writes, deletes and clears are refused too; the owner's go through.
    expect([m.set('a', 'z'), m.delete('a')]).toEqual([false, false]);
    m.clear();
    expect([m.get('a'), m.get('c')]).toEqual(['x', undefined]);
    expect(m.restore([['a', 'w']], owner)).toBe(true);
    expect(m.get('a')).toBe('w');
    // Forced, a write passes every lock, refusing nothing.
    const before = refused.length;
    expect(m.restore([['a', 'v']], other, { force: true })).toBe(true);
    expect([m.get('a'), refused.length]).toEqual(['v', before]);
  });

  it("replaces an owner's lock, leaves others' alone, and unlocks", () => {
    const m = new Memory(), one = {}, two = {};
    m.lock(['a', 'b'], one);
    m.lock(['b', 'c'], two);
    expect([m.lockedBy('a'), m.lockedBy('b'), m.lockedBy('c')]).toEqual([one, one, two]);
    m.lock(['d'], one);
    expect([m.lockedBy('a'), m.lockedBy('b'), m.lockedBy('d')]).toEqual([undefined, undefined, one]);
    m.unlock(one);
    m.unlock(two);
    expect(m.set('c', 'x')).toBe(true);
  });
});
