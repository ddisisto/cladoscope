/**
 * Specs: named settings. A spec is a reference to the spec it's based on and
 * the settings it changes over that, written relative to any element's
 * prefix, so one spec can give any element its look, or part of one.
 *
 * An element's settings cascade: its own local changes, over its spec (and
 * the specs that one is based on), over its defaults. The spec itself is a
 * setting, a `spec` fork in the element's options tree (see
 * `optionsTree`'s `choice`), so choosing one is a choice like any other.
 */

import type { NodeKey, Tree } from '../model/tree.js';
import type { Memory } from '../nav/memory.js';
import { optionDefaults, type OptionNode } from './options.js';

export interface Spec {
  /** Unique among specs; the last part of its leaf's key in a spec fork. */
  key: string;
  label: string;
  /** The spec this one is based on: its settings come first, and this one's override them. */
  base?: string;
  /** The settings it changes, as `[setting, value]` relative to an element's prefix: `['lens/depth', '2']`. */
  settings: readonly (readonly [string, string])[];
}

export class Specs {
  private readonly m = new Map<string, Spec>();
  private readonly listeners = new Set<() => void>();

  constructor(specs: Iterable<Spec> = []) {
    for (const s of specs) this.m.set(s.key, s);
  }

  get list(): Spec[] {
    return [...this.m.values()];
  }

  get(key: string): Spec | undefined {
    return this.m.get(key);
  }

  /** Add a spec, or replace the one with its key: every element using it, or a spec based on it, follows. */
  define(spec: Spec): void {
    this.m.set(spec.key, spec);
    for (const fn of this.listeners) fn();
  }

  /**
   * Every setting the spec makes, as setting → value: its bases' first, its own over them. The
   * chain stops at an unknown key or a loop.
   */
  resolve(key: string): Map<string, string> {
    const chain: Spec[] = [], seen = new Set<string>();
    for (let s = this.m.get(key); s && !seen.has(s.key); s = s.base === undefined ? undefined : this.m.get(s.base)) {
      seen.add(s.key);
      chain.unshift(s);
    }
    const out = new Map<string, string>();
    for (const s of chain) for (const [k, v] of s.settings) out.set(k, v);
    return out;
  }

  /** Listen for specs being defined; returns a function that stops listening. */
  on(type: 'change', fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export interface SpecBindingOptions {
  /** Defaults over the tree's own, under every spec: `[setting key, value key]` pairs. */
  defaults?: Iterable<readonly [NodeKey, NodeKey]>;
  /** Specs between the defaults and the element's own, outermost first: its panes' (see `paneSpecs`). */
  under?: readonly string[];
}

export interface SpecBinding {
  /** The spec chosen now, if the tree has a spec fork. */
  readonly spec: string | undefined;
  /** What every setting would be with no local changes: the defaults, then the spec. */
  base(): Map<NodeKey, NodeKey>;
  /** The local changes: every setting that differs from `base()`, the spec choice among them. Save these. */
  changes(): [NodeKey, NodeKey][];
  /** Replace the local changes, as with saved ones: the spec they choose (or the default) and their settings over it. With none, the element resets. It passes locks (see `Memory.restore`). */
  load(changes: Iterable<readonly [NodeKey, NodeKey]>): void;
  stop(): void;
}

/**
 * Keep an element's settings in a memory as its cascade: local changes over
 * its spec, over its panes' specs (`under`), over its defaults. `tree` is the element's options tree, its
 * root's key the element's prefix. Settings already in the memory are kept
 * as local changes. Choosing another spec, or a spec being redefined,
 * replaces the settings that came from the old one and keeps the local
 * changes.
 */
export function bindSpec(tree: Tree<OptionNode>, memory: Memory, specs: Specs, options: SpecBindingOptions = {}): SpecBinding {
  const prefix = String(tree.key(tree.root)), choiceKey = `${prefix}/spec`;
  const defaults = new Map(optionDefaults(tree));
  for (const [k, v] of options.defaults ?? []) defaults.set(k, v);
  // A setting's value is one of its own leaves.
  const valid = ([k, v]: readonly [NodeKey, NodeKey]) => {
    const i = tree.indexOf(k), j = tree.indexOf(v);
    return i >= 0 && j >= 0 && tree.parent(j) === i;
  };
  const specOf = (end: NodeKey | undefined) => (end !== undefined && String(end).startsWith(choiceKey + '/') ? String(end).slice(choiceKey.length + 1) : undefined);
  const baseFor = (spec: string | undefined) => {
    const m = new Map(defaults);
    for (const key of [...(options.under ?? []), ...(spec === undefined ? [] : [spec])]) {
      for (const [s, v] of specs.resolve(key)) {
        const k = `${prefix}/${s}`, e: [NodeKey, NodeKey] = [k, `${k}/${v}`];
        if (k !== choiceKey && valid(e)) m.set(...e);
      }
    }
    return m;
  };

  // This binding's own writes, which it doesn't answer.
  const self = {};
  let spec = specOf(defaults.get(choiceKey)), base = baseFor(spec);
  const changes = (): [NodeKey, NodeKey][] =>
    [...base].flatMap(([k, v]): [NodeKey, NodeKey][] => {
      const e = memory.get(k);
      return e !== undefined && e !== v && valid([k, e]) ? [[k, e]] : [];
    });
  const load = (entries: Iterable<readonly [NodeKey, NodeKey]>) => {
    const m = new Map([...entries].filter(valid));
    spec = specOf(m.get(choiceKey) ?? defaults.get(choiceKey));
    base = baseFor(spec);
    // Past any locks: a load or a reset is the user's own, from wherever.
    memory.restore([...base].map(([k, v]): [NodeKey, NodeKey] => [k, m.get(k) ?? v]), self, { force: true });
  };
  const rebase = () => load(changes());

  const unmemory = memory.on('change', (e) => {
    if (e.source !== self && e.keys.includes(choiceKey) && specOf(memory.get(choiceKey)) !== spec) rebase();
  });
  const unspecs = specs.on('change', rebase);
  rebase();

  return {
    get spec() {
      return spec;
    },
    base: () => new Map(base),
    changes,
    load,
    stop() {
      unmemory();
      unspecs();
    },
  };
}
