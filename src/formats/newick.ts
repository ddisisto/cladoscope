/**
 * Newick, the standard text format for phylogenetic trees:
 * `((A:0.1,B:0.2)90:0.3,C:0.4)root;`
 *
 * Lenient where real files commonly differ from the spec: spaces inside
 * unquoted names, double-quoted names, and a missing final semicolon are all
 * accepted. `[...]` comments are kept on the node they follow, so annotations
 * such as BEAST's `[&rate=0.1]` survive. Iterative, so very deep nesting is fine.
 */

import { fromHierarchy } from '../model/build.js';
import type { Tree } from '../model/tree.js';

export interface NewickNode {
  /** The node's label. On internal nodes this often holds a support value. */
  name?: string;
  /** Branch length as written, if any. */
  length?: number;
  /** Bracketed comments after this node, without the brackets. */
  comments?: string[];
  children?: NewickNode[];
}

export interface NewickParseOptions {
  /** Turn underscores in unquoted names into spaces, as the spec says. Off by default, since most files mean them literally. */
  underscoresToSpaces?: boolean;
}

export class NewickError extends Error {
  constructor(
    message: string,
    readonly offset: number,
    readonly line: number,
    readonly column: number,
  ) {
    super(`${message} at line ${line}, column ${column}`);
    this.name = 'NewickError';
  }
}

const OPEN = 40, CLOSE = 41, COMMA = 44, COLON = 58, SEMI = 59, LBRACK = 91, RBRACK = 93, SQUOTE = 39, DQUOTE = 34;
const isSpace = (c: number) => c === 32 || (c >= 9 && c <= 13);
const isDelim = (c: number) => c === OPEN || c === CLOSE || c === COMMA || c === COLON || c === SEMI || c === LBRACK || c === RBRACK;

class Parser {
  private pos = 0;

  constructor(
    private readonly text: string,
    private readonly opts: NewickParseOptions,
  ) {}

  private fail(message: string, at = this.pos): never {
    let line = 1, lineStart = 0;
    for (let i = 0; i < at && i < this.text.length; i++) {
      if (this.text.charCodeAt(i) === 10) {
        line++;
        lineStart = i + 1;
      }
    }
    throw new NewickError(message, at, line, at - lineStart + 1);
  }

  private describe(at: number): string {
    return at < this.text.length ? `'${this.text[at]}'` : 'end of input';
  }

  // Skip whitespace and comments, attaching any comments to `node`.
  private skip(node: NewickNode | null): void {
    const t = this.text;
    for (;;) {
      while (this.pos < t.length && isSpace(t.charCodeAt(this.pos))) this.pos++;
      if (t.charCodeAt(this.pos) !== LBRACK) return;
      const start = this.pos;
      let depth = 0;
      do {
        const c = t.charCodeAt(this.pos++);
        if (c === LBRACK) depth++;
        else if (c === RBRACK) depth--;
      } while (depth > 0 && this.pos < t.length);
      if (depth > 0) this.fail('Unterminated comment', start);
      if (node) (node.comments ??= []).push(t.slice(start + 1, this.pos - 1));
    }
  }

  /** Whether there is anything left besides whitespace and comments. Consumes nothing, so a leading comment still reaches the root. */
  more(): boolean {
    const save = this.pos;
    this.skip(null);
    const left = this.pos < this.text.length;
    this.pos = save;
    return left;
  }

  private label(): string {
    const t = this.text, q = t.charCodeAt(this.pos);
    if (q === SQUOTE || q === DQUOTE) {
      const start = this.pos++;
      let out = '';
      for (;;) {
        const end = t.indexOf(t[start]!, this.pos);
        if (end < 0) this.fail('Unterminated quoted name', start);
        out += t.slice(this.pos, end);
        this.pos = end + 1;
        // A doubled quote is an escaped quote.
        if (t.charCodeAt(this.pos) !== q) return out;
        out += t[start];
        this.pos++;
      }
    }
    const start = this.pos;
    while (this.pos < t.length && !isDelim(t.charCodeAt(this.pos))) this.pos++;
    const raw = t.slice(start, this.pos).trim();
    return this.opts.underscoresToSpaces ? raw.replace(/_/g, ' ') : raw;
  }

  private number(): number {
    const t = this.text, start = this.pos;
    while (this.pos < t.length && !isDelim(t.charCodeAt(this.pos)) && !isSpace(t.charCodeAt(this.pos))) this.pos++;
    const s = t.slice(start, this.pos), v = Number(s);
    if (!s || Number.isNaN(v)) this.fail(s ? `Invalid branch length '${s}'` : 'Missing branch length', start);
    return v;
  }

  /** Parse one tree, consuming its terminating semicolon if present. */
  tree(): NewickNode {
    const t = this.text;
    const root: NewickNode = {};
    const open: NewickNode[] = [];
    let cur = root;
    // What has been read for `cur`, to reject things like a name after a length.
    let named = false, hasLength = false, closed = false;
    const fresh = (parent: NewickNode) => {
      const n: NewickNode = {};
      (parent.children ??= []).push(n);
      cur = n;
      named = hasLength = closed = false;
    };

    for (;;) {
      this.skip(cur);
      const at = this.pos, c = t.charCodeAt(at);
      if (at >= t.length || c === SEMI) {
        if (open.length) this.fail(`Missing ')' to close ${open.length} open group${open.length > 1 ? 's' : ''}`);
        if (c === SEMI) this.pos++;
        return root;
      }
      if (c === OPEN) {
        if (named || hasLength || closed) this.fail("Unexpected '('");
        open.push(cur);
        fresh(cur);
      } else if (c === COMMA) {
        if (!open.length) this.fail("Unexpected ','");
        this.pos++;
        fresh(open[open.length - 1]!);
        continue;
      } else if (c === CLOSE) {
        if (!open.length) this.fail("Unexpected ')'");
        cur = open.pop()!;
        named = hasLength = false;
        closed = true;
      } else if (c === COLON) {
        if (hasLength) this.fail('Second branch length');
        this.pos++;
        this.skip(cur);
        cur.length = this.number();
        hasLength = true;
        continue;
      } else if (c === RBRACK) {
        this.fail("Unexpected ']'");
      } else {
        if (named || hasLength) this.fail(`Unexpected name starting with ${this.describe(at)}`);
        const name = this.label();
        if (name) cur.name = name;
        named = true;
        continue;
      }
      this.pos++;
    }
  }
}

/** Parse every tree in a Newick string, such as a file of bootstrap or posterior trees. */
export function parseNewickTrees(text: string, opts: NewickParseOptions = {}): NewickNode[] {
  const p = new Parser(text, opts);
  const out: NewickNode[] = [];
  while (p.more()) out.push(p.tree());
  return out;
}

/** Parse a Newick string that holds exactly one tree. */
export function parseNewick(text: string, opts: NewickParseOptions = {}): NewickNode {
  const p = new Parser(text, opts);
  if (!p.more()) throw new NewickError('No tree found', 0, 1, 1);
  const tree = p.tree();
  if (p.more()) throw new Error('Input holds more than one tree; use parseNewickTrees');
  return tree;
}

export interface FromNewickOptions extends NewickParseOptions {
  /**
   * Length for branches written without one. By default this is 1 when the
   * tree has no lengths at all (a cladogram) and 0 when it has some.
   */
  missingLength?: number;
  /** What to do with negative lengths, which neighbour-joining can produce. Defaults to treating them as 0. */
  negativeLengths?: 'zero' | 'error';
}

/**
 * Parse a single Newick tree into a Tree. Keys are insertion indices, since
 * names are often missing or repeated; each node's datum is its NewickNode.
 */
export function fromNewick(text: string, opts: FromNewickOptions = {}): Tree<NewickNode> {
  const root = parseNewick(text, opts);
  let missing = opts.missingLength;
  if (missing === undefined) {
    // Look for any written length below the root, iteratively.
    let any = false;
    const stack = [...(root.children ?? [])];
    while (stack.length && !any) {
      const n = stack.pop()!;
      if (n.length !== undefined) any = true;
      else if (n.children) stack.push(...n.children);
    }
    missing = any ? 0 : 1;
  }
  const fallback = missing;
  return fromHierarchy(root, {
    length: (n) => {
      // The root has a stem only where one is written, as Newick has it.
      if (n === root) return Math.max(n.length ?? 0, 0);
      const v = n.length ?? fallback;
      if (v >= 0) return v;
      if (opts.negativeLengths === 'error') throw new Error(`Negative branch length ${v}${n.name ? ` on '${n.name}'` : ''}`);
      return 0;
    },
  });
}
