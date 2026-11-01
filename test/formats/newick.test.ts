import { describe, expect, it } from 'vitest';
import { NewickError, fromNewick, parseNewick, parseNewickTrees, type NewickNode } from '../../src/formats/newick.js';
import type { Tree } from '../../src/model/tree.js';
import { SHAPES, generate } from '../fixtures/generators.js';

// Compact shape for assertions: names, lengths and nesting.
function show(n: NewickNode): string {
  let s = n.children ? `(${n.children.map(show).join(',')})` : '';
  if (n.name !== undefined) s += n.name;
  if (n.length !== undefined) s += ':' + n.length;
  return s;
}

describe('parseNewick', () => {
  it.each([
    ['(A,B,(C,D));', '(A,B,(C,D))'],
    ['((A:1,B:2.5)X:3,C:4e-2)R;', '((A:1,B:2.5)X:3,C:0.04)R'],
    ['(A:-0.5,B:+1);', '(A:-0.5,B:1)'],
    ['(,);', '(,)'],
    ['(A,B)', '(A,B)'],
    ['A;', 'A'],
    ['((((A))));', '((((A))))'],
    ['(A,B,C,D,E)root:0;', '(A,B,C,D,E)root:0'],
  ])('%s', (src, expected) => {
    expect(show(parseNewick(src))).toBe(expected);
  });

  it('allows whitespace and newlines between tokens', () => {
    expect(show(parseNewick(' (\n  A : 1 ,\n\tB:2\n) X ;\n'))).toBe('(A:1,B:2)X');
  });

  it('keeps spaces inside unquoted names, trimming the ends', () => {
    expect(show(parseNewick('(Homo sapiens:1, Pan troglodytes );'))).toBe('(Homo sapiens:1,Pan troglodytes)');
  });

  it('keeps underscores unless asked to convert them', () => {
    expect(parseNewick('(Homo_sapiens,B);').children![0]!.name).toBe('Homo_sapiens');
    expect(parseNewick("(Homo_sapiens,'keep_this');", { underscoresToSpaces: true }).children!.map((c) => c.name)).toEqual(['Homo sapiens', 'keep_this']);
  });

  it('reads quoted names with punctuation and escaped quotes', () => {
    const t = parseNewick(`('A (x), y:z;':1,'it''s',"dq ""name""",'');`);
    expect(t.children!.map((c) => c.name)).toEqual(['A (x), y:z;', "it's", 'dq "name"', undefined]);
    expect(t.children![0]!.length).toBe(1);
  });

  it('keeps comments on the node they follow', () => {
    const t = parseNewick('(A[&x=1]:1[&rate=2],B:2)[&R] root[c];');
    expect(t.children![0]!.comments).toEqual(['&x=1', '&rate=2']);
    expect(t.comments).toEqual(['&R', 'c']);
    expect(t.name).toBe('root');
    expect(parseNewick('[header comment](A,B);').comments).toEqual(['header comment']);
    expect(parseNewick('(A[nested [inner] ok],B);').children![0]!.comments).toEqual(['nested [inner] ok']);
  });

  it('parses 50k levels of nesting without overflowing the stack', () => {
    const n = 50_000;
    const src = '('.repeat(n) + 'A' + ',B)'.repeat(n) + ';';
    let node = parseNewick(src), depth = 0;
    while (node.children) {
      node = node.children[0]!;
      depth++;
    }
    expect(depth).toBe(n);
  });

  it.each([
    ['', /No tree found/],
    ['((A,B);', /Missing '\)' to close 1 open group at line 1, column 7/],
    ['(A,B));', /Unexpected '\)' at line 1, column 6/],
    ['A,B;', /Unexpected ','/],
    ['(A:1B,C);', /Invalid branch length '1B'/],
    ['(A:1 B,C);', /Unexpected name starting with 'B'/],
    ['(A:1:2,C);', /Second branch length/],
    ['(A:x,C);', /Invalid branch length 'x'/],
    ['(A:,C);', /Missing branch length/],
    ["('open,B);", /Unterminated quoted name at line 1, column 2/],
    ['(A[open,B);', /Unterminated comment/],
    ['(A]),B);', /Unexpected '\]'/],
    ['A(B);', /Unexpected '\('/],
    ['(A)(B);', /Unexpected '\('/],
    ['(A,B);\n(C,D);', /more than one tree/],
  ])('rejects %j', (src, err) => {
    expect(() => parseNewick(src)).toThrow(err);
  });

  it('reports positions on later lines', () => {
    try {
      parseNewick('(A,\n  B:oops);');
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(NewickError);
      expect(e).toMatchObject({ line: 2, column: 5, offset: 8 });
    }
  });
});

describe('parseNewickTrees', () => {
  it('reads every tree in a file', () => {
    const trees = parseNewickTrees('(A,B);\n[tree 2]\n(C,(D,E));\n((F,G),H)\n');
    expect(trees.map(show)).toEqual(['(A,B)', '(C,(D,E))', '((F,G),H)']);
  });

  it('returns nothing for blank input', () => {
    expect(parseNewickTrees('  \n[just a comment]\n')).toEqual([]);
  });
});

describe('fromNewick', () => {
  it('builds a tree with names as data and index keys', () => {
    const t = fromNewick('((A:1,B:2)X:3,C:4)R;');
    expect(t.size).toBe(5);
    expect(t.datum(t.root)!.name).toBe('R');
    expect(t.key(t.root)).toBe(0);
    const names = Array.from({ length: t.size }, (_, i) => t.datum(i)!.name);
    expect(names).toEqual(['R', 'X', 'A', 'B', 'C']);
    expect(t.distance(3)).toBe(5);
    expect(t.maxDistance).toBe(5);
  });

  it('gives the root a stem only where one is written', () => {
    expect(fromNewick('(A,B)R;').length(0)).toBe(0);
    expect(fromNewick('(A,B)R:0.5;').length(0)).toBe(0.5);
  });

  it('gives a cladogram unit lengths', () => {
    const t = fromNewick('((A,B),C);');
    expect(t.maxDistance).toBe(2);
  });

  it('treats missing lengths as 0 when the tree has some lengths', () => {
    const t = fromNewick('((A:1,B:1),C:1);');
    expect(t.distance(t.children(t.root)[0]!)).toBe(0);
    expect(t.maxDistance).toBe(1);
  });

  it('lets the caller choose the missing length', () => {
    expect(fromNewick('((A:1,B:1),C:1);', { missingLength: 0.5 }).maxDistance).toBe(1.5);
  });

  it('treats negative lengths as 0, or rejects them on request', () => {
    const t = fromNewick('(A:-0.2,B:1)R:-1;');
    expect(t.length(1)).toBe(0);
    expect(() => fromNewick('(A:-0.2,B:1);', { negativeLengths: 'error' })).toThrow(/Negative branch length -0.2 on 'A'/);
    // The root's length never matters.
    expect(() => fromNewick('(A,B):-1;', { negativeLengths: 'error' })).not.toThrow();
  });

  it('handles a polytomy of unnamed leaves', () => {
    const t = fromNewick('(,,,,);');
    expect(t.leafCount(t.root)).toBe(5);
  });
});

describe('round trip through fixtures', () => {
  // Minimal writer for tests: quoted names with awkward characters, full-precision lengths.
  function toNewick(t: Tree<unknown>, name: (i: number) => string): string {
    const parts: string[] = [];
    const stack: (number | string)[] = [t.root];
    while (stack.length) {
      const x = stack.pop()!;
      if (typeof x === 'string') {
        parts.push(x);
        continue;
      }
      const ks = t.children(x);
      const tail = `'${name(x).replace(/'/g, "''")}'` + (x === t.root ? '' : ':' + t.length(x));
      if (!ks.length) {
        parts.push(tail);
        continue;
      }
      stack.push(')' + tail);
      for (let k = ks.length - 1; k >= 0; k--) {
        stack.push(ks[k]!);
        if (k) stack.push(',');
      }
      stack.push('(');
    }
    return parts.join('') + ';';
  }

  it.each(SHAPES)('%s', (shape) => {
    const t = generate(shape, 200, 11);
    const name = (i: number) => `n${i} (it's, odd: [x]);`;
    const back = fromNewick(toNewick(t, name), { missingLength: 0 });
    expect(back.size).toBe(t.size);
    for (let i = 0; i < t.size; i++) {
      expect(back.datum(i)!.name).toBe(name(i));
      expect(back.parent(i)).toBe(t.parent(i));
      expect(back.length(i)).toBe(t.length(i));
    }
  });
});
