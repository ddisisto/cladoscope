import { describe, expect, it } from 'vitest';
import { fromHierarchy, fromRows } from '../../src/model/build.js';
import type { Tree } from '../../src/model/tree.js';

// Children of a node as keys, for compact structural assertions.
const kidKeys = (t: Tree<unknown>, key: string | number) => t.children(t.indexOf(key)).map((i) => t.key(i));

describe('fromHierarchy', () => {
  interface N {
    name: string;
    children?: N[];
    len?: number;
  }
  const data: N = {
    name: 'root',
    children: [
      { name: 'a', len: 2, children: [{ name: 'a1' }, { name: 'a2', len: 0 }] },
      { name: 'b' },
      { name: 'c', len: 0.5 },
    ],
  };

  it('reads `children` by default, with index keys and unit lengths', () => {
    const t = fromHierarchy(data);
    expect(t.size).toBe(6);
    expect(t.datum(t.root)).toBe(data);
    for (let i = 0; i < t.size; i++) expect(t.key(i)).toBe(i);
    expect(t.children(t.root).map((i) => t.datum(i)!.name)).toEqual(['a', 'b', 'c']);
    expect(t.maxDistance).toBe(2);
  });

  it('adds nodes in pre-order', () => {
    const t = fromHierarchy(data);
    expect(Array.from({ length: t.size }, (_, i) => t.datum(i)!.name)).toEqual(['root', 'a', 'a1', 'a2', 'b', 'c']);
  });

  it('uses key and length accessors', () => {
    const t = fromHierarchy(data, { key: (d) => d.name, length: (d) => d.len });
    expect(kidKeys(t, 'root')).toEqual(['a', 'b', 'c']);
    expect(kidKeys(t, 'a')).toEqual(['a1', 'a2']);
    expect(t.distance(t.indexOf('a1'))).toBe(3);
    expect(t.distance(t.indexOf('a2'))).toBe(2);
    expect(t.distance(t.indexOf('c'))).toBe(0.5);
  });

  it('accepts any iterable of children', () => {
    interface M {
      id: string;
      kids: Map<string, M>;
    }
    const leaf = (id: string): M => ({ id, kids: new Map() });
    const root: M = { id: 'r', kids: new Map([['x', leaf('x')], ['y', leaf('y')]]) };
    const t = fromHierarchy(root, { children: (d) => d.kids.values(), key: (d) => d.id });
    expect(kidKeys(t, 'r')).toEqual(['x', 'y']);
  });

  it('builds a 100k-deep chain without overflowing the stack', () => {
    let node: N = { name: 'tip' };
    for (let i = 0; i < 100_000; i++) node = { name: 'n' + i, children: [node] };
    const t = fromHierarchy(node);
    expect(t.size).toBe(100_001);
    expect(t.leafCount(t.root)).toBe(1);
  });

  it('rejects a node that appears twice', () => {
    const shared: N = { name: 's' };
    expect(() => fromHierarchy({ name: 'r', children: [shared, shared] })).toThrow(/more than once/);
    const loop: N = { name: 'l', children: [] };
    loop.children!.push(loop);
    expect(() => fromHierarchy(loop)).toThrow(/more than once/);
  });

  it('surfaces invalid lengths and duplicate keys from the tree', () => {
    expect(() => fromHierarchy<N>({ name: 'r', children: [{ name: 'x', len: -1 }] }, { length: (d) => d.len })).toThrow(/non-negative/);
    expect(() => fromHierarchy({ name: 'r', children: [{ name: 'r' }] }, { key: (d) => d.name })).toThrow(/Duplicate/);
  });
});

describe('fromRows', () => {
  it('reads `id` and `parentId` by default, in any row order', () => {
    const rows = [
      { id: 'c', parentId: 'a' },
      { id: 'b', parentId: 'r' },
      { id: 'a', parentId: 'r' },
      { id: 'r', parentId: null },
      { id: 'd', parentId: 'a' },
    ];
    const t = fromRows(rows);
    expect(t.size).toBe(5);
    expect(t.key(t.root)).toBe('r');
    expect(kidKeys(t, 'r')).toEqual(['b', 'a']);
    expect(kidKeys(t, 'a')).toEqual(['c', 'd']);
    expect(t.datum(t.indexOf('c'))).toBe(rows[0]);
  });

  it('treats an empty parent as the root, as CSV data has it', () => {
    const t = fromRows([
      { id: 'x', parentId: '' },
      { id: 'y', parentId: 'x' },
    ]);
    expect(t.key(t.root)).toBe('x');
  });

  it('uses custom accessors', () => {
    const rows: [number, number | null, number][] = [
      [1, null, 0],
      [2, 1, 2.5],
      [3, 2, 1],
    ];
    const t = fromRows(rows, { key: (r) => r[0], parent: (r) => r[1], length: (r) => r[2] });
    expect(t.distance(t.indexOf(3))).toBe(3.5);
  });

  it('builds a 100k-deep chain from shuffled rows', () => {
    const n = 100_000;
    const rows = Array.from({ length: n }, (_, i) => ({ id: i, parentId: i ? i - 1 : null }));
    rows.reverse();
    const t = fromRows(rows);
    expect(t.size).toBe(n);
    expect(t.maxDistance).toBe(n - 1);
  });

  it('rejects malformed input', () => {
    expect(() => fromRows([])).toThrow(/No root/);
    expect(() => fromRows([{ id: 'a', parentId: 'b' }, { id: 'b', parentId: 'a' }])).toThrow(/No root/);
    expect(() => fromRows([{ id: 'a' }, { id: 'b' }])).toThrow(/Expected one root, found 2/);
    expect(() => fromRows([{ id: 'r' }, { id: 'a', parentId: 'zz' }])).toThrow(/Unknown parent key: zz/);
    expect(() => fromRows([{ id: 'r' }, { id: 'r', parentId: 'r' }])).toThrow(/Duplicate/);
    expect(() =>
      fromRows([
        { id: 'r' },
        { id: 'a', parentId: 'b' },
        { id: 'b', parentId: 'a' },
      ]),
    ).toThrow(/cycle.*a, b/);
  });
});
