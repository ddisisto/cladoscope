/**
 * A Cladoscope's options as a tree, so a Cladoscope can configure a
 * Cladoscope.
 *
 * Groups follow the options' own structure, and each setting is a fork of
 * values: its value is the node its fork remembers (see `Memory`). A dense
 * setting nests finer values under coarser ones on ever shorter branches,
 * so a cut by interest (`interest`) can fold the fine ones away until
 * entered; a value node's own value repeats among its children.
 * Keys are paths under a prefix, so several elements' trees can share one
 * memory. Seed the memory with `optionDefaults`, and turn it back into
 * options with `readOptions`, to apply every choice with one `setOptions`.
 */

import { fromHierarchy } from '../model/build.js';
import type { NodeKey, Tree } from '../model/tree.js';
import type { Memory } from '../nav/memory.js';
import type { CladoscopeOptions, DrawOptions } from './cladoscope.js';
import type { Lens } from './lens.js';
import type { InterestOptions } from '../model/interest.js';

export type OptionValue = string | number | boolean;

/** How a setting is best shown as a control. */
export type OptionControl = 'toggle' | 'radio' | 'slider';

export interface OptionNode {
  /** Path key: `prefix/group/setting/value`. */
  key: string;
  label: string;
  /** On a setting: the option's path, such as `draw.lines`. */
  option?: string;
  control?: OptionControl;
  /** On a setting measured in tree distance: its values are fractions of the tree's depth. */
  relative?: boolean;
  /** On a value node. */
  value?: OptionValue;
  /** On the deepest node holding the setting's default. */
  default?: true;
  /** Branch length: shorter for finer values. Defaults to 1. */
  length?: number;
  children?: OptionNode[];
}

interface Setting<V extends OptionValue> {
  label: string;
  control: OptionControl;
  values: readonly V[];
  default: V;
  format?: (v: V) => string;
  relative?: boolean;
  /** Steps of nested levels, coarse to fine, each dividing the one before; `values` then only give the range. */
  levels?: readonly number[];
}

/** Each nested level's branches are this much shorter than the level above's: 12 dB. */
const LEVEL_LENGTH = 0.25;

// Every option, described or explicitly left out (null), so a new option
// can't go undescribed. Top-level settings name their group.
type Spec<O> = { [K in keyof O]-?: [Extract<NonNullable<O[K]>, OptionValue>] extends [never] ? null : Setting<Extract<NonNullable<O[K]>, OptionValue>> | null };
type Top = Omit<CladoscopeOptions<unknown>, 'draw' | 'lens' | 'interest'>;

const toggle = (label: string, d: boolean): Setting<boolean> => ({ label, control: 'toggle', values: [true, false], default: d, format: (v) => (v ? 'on' : 'off') });
const radio = <V extends string>(label: string, values: readonly V[], d: V): Setting<V> => ({ label, control: 'radio', values, default: d });
const steps = (from: number, to: number, step: number) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, k) => +(from + k * step).toFixed(10));
const fixed2 = (v: number) => v.toFixed(2);

const GROUPS = [
  ['layout', 'Layout'],
  ['camera', 'Camera'],
  ['navigation', 'Navigation'],
  ['lens', 'Lens'],
  ['interest', 'Interest'],
  ['draw', 'Draw'],
  ['grid', 'Depth grid'],
  ['appearance', 'Appearance'],
  ['input', 'Input'],
] as const;
type Group = (typeof GROUPS)[number][0];

const TOP: { [K in keyof Top]-?: (Spec<Top>[K] & { group: Group }) | null } = {
  orientation: { group: 'layout', ...radio('Orientation', ['down', 'up', 'right', 'left'], 'down') },
  bend: { group: 'layout', label: 'Bend', control: 'slider', values: [0, 1], levels: [1, 0.25, 0.05, 0.01], default: 0, format: (v) => (v === 0 ? 'flat' : v === 1 ? 'circle' : fixed2(v)) },
  spineWidth: { group: 'layout', label: 'Spine width', control: 'slider', values: [0, 20, 40, 80, 120, 160, 240, 320], default: 0, format: (v) => (v ? `${v}px` : 'line') },
  order: { group: 'layout', ...radio('Sibling order', ['deepest-first', 'deepest-last', 'largest-first', 'insertion'], 'deepest-first') },
  midBranch: { group: 'navigation', ...toggle('Along branches', false) },
  wrap: { group: 'navigation', ...toggle('Wrap round', false) },
  sideways: { group: 'navigation', ...radio('Sideways by', ['cut', 'depth'], 'cut') },
  trace: { group: 'navigation', ...toggle("Where you've been", true) },
  ghost: { group: 'navigation', ...toggle('Ghost spine on hover', false) },
  wheel: { group: 'navigation', ...radio('Wheel', ['scroll', 'navigate'], 'scroll') },
  anchor: { group: 'camera', ...radio('Anchor', ['spine', 'fill', 'free', 'still'], 'spine') },
  follow: { group: 'camera', ...toggle('Follow focus', true) },
  pan: { group: 'camera', ...toggle('Pan and zoom', true) },
  panAcross: { group: 'camera', ...toggle('Pan across', false) },
  grid: { group: 'grid', label: 'Spacing', control: 'slider', values: [0, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5], default: 0, format: (v) => (v ? `${v * 100}%` : 'auto'), relative: true },
  snap: { group: 'grid', ...toggle('Snap forks', false) },
  scheme: { group: 'appearance', ...radio('Scheme', ['auto', 'light', 'dark'], 'auto') },
  colourClades: { group: 'appearance', ...toggle('Colour clades', true) },
  keyboard: { group: 'input', ...toggle('Keyboard', true) },
  pointer: { group: 'input', ...toggle('Pointer', true) },
  // The page's business: data-dependent, functions, objects, or page layout.
  spineAt: null,
  simplify: null,
  root: null,
  memory: null,
  label: null,
  branchLabel: null,
  theme: null,
  // Left out so the view keeps its reduced-motion default.
  duration: null,
};

const strength = (label: string): Setting<number> => ({ label, control: 'slider', values: [1, 1.5, 2, 3, 4, 6, 8], default: 1, format: (v) => (v === 1 ? 'off' : `${v}×`) });
const LENS: Spec<Lens> = {
  depth: strength('Depth'),
  leaf: strength('Leaves'),
  shape: radio('Shape', ['clade', 'smooth'], 'clade'),
  centre: radio('Centre', ['focus', 'pointer'], 'focus'),
};

const INTEREST: Spec<InterestOptions> = {
  volume: { label: 'Volume', control: 'slider', values: [-Infinity, -48, -42, -36, -30, -24, -18, -12, -6, 0], default: -Infinity, format: (v) => (v === -Infinity ? 'all' : `${v} dB`) },
  // A fixed part of the decay, so one volume is the only thing to set.
  falloff: null,
};

const DRAW: Spec<DrawOptions> = {
  lines: radio('Lines', ['branches', 'gutter', 'none'], 'branches'),
  lanes: radio('Lanes', ['none', 'outline', 'fill'], 'none'),
  reach: radio('Lane reach', ['tip', 'full'], 'full'),
  axis: toggle('Axis', true),
  cut: toggle('Level line', true),
  markers: toggle('Markers', true),
  tipLabels: toggle('Tip labels', true),
  margins: { label: 'Margins', control: 'toggle', values: [true, false], default: true, format: (v) => (v ? 'on' : 'off') },
};

function setting<V extends OptionValue>(key: string, option: string, s: Setting<V>): OptionNode {
  const label = (v: V) => (s.format ? s.format(v) : String(v));
  const children = s.levels
    ? nested(key, s.levels, Math.min(...(s.values as readonly number[])), Math.max(...(s.values as readonly number[])), s.default as number, label as (v: number) => string)
    : s.values.map((v) => ({ key: `${key}/${String(v)}`, label: label(v), value: v, ...(v === s.default ? { default: true as const } : {}) }));
  return { key, label: s.label, option, control: s.control, ...(s.relative ? { relative: true } : {}), children };
}

// Values lo..hi in nested levels: each value of a level sits under the nearest value of the level above (ties go down).
function nested(key: string, levels: readonly number[], lo: number, hi: number, d: number, label: (v: number) => string): OptionNode[] {
  const near = (k: number, v: number) => +(Math.ceil(v / levels[k]! - 0.5 - 1e-9) * levels[k]!).toFixed(10);
  const level = (k: number, parentKey: string, parent: number | null): OptionNode[] => {
    const step = levels[k]!, out: OptionNode[] = [];
    for (let m = Math.ceil(lo / step - 1e-9); m * step <= hi + 1e-9; m++) {
      const v = +(m * step).toFixed(10);
      if (parent !== null && near(k - 1, v) !== parent) continue;
      const nodeKey = `${parentKey}/${String(v)}`, last = k === levels.length - 1;
      out.push({
        key: nodeKey,
        label: label(v),
        value: v,
        ...(k ? { length: Math.pow(LEVEL_LENGTH, k) } : {}),
        ...(last && v === d ? { default: true as const } : {}),
        ...(last ? {} : { children: level(k + 1, nodeKey, v) }),
      });
    }
    return out;
  };
  return level(0, key, null);
}

/** The options as plain data, keyed under `prefix`. */
export function optionsHierarchy(prefix = 'cladoscope'): OptionNode {
  const children = GROUPS.map(([g, label]): OptionNode => {
    const key = `${prefix}/${g}`;
    const nested = g === 'lens' ? LENS : g === 'draw' ? DRAW : g === 'interest' ? INTEREST : null;
    const kids: OptionNode[] = [];
    if (nested) {
      for (const [name, s] of Object.entries(nested) as [string, Setting<OptionValue> | null][]) if (s) kids.push(setting(`${key}/${name}`, `${g}.${name}`, s));
    } else {
      for (const [name, s] of Object.entries(TOP) as [string, (Setting<OptionValue> & { group: Group }) | null][]) if (s && s.group === g) kids.push(setting(`${key}/${name}`, name, s));
    }
    return { key, label, children: kids };
  });
  return { key: prefix, label: 'Options', children };
}

/** The options as a tree, keyed under `prefix`, with finer values on shorter branches; show it in a Cladoscope with `order: 'insertion'`. */
export function optionsTree(prefix = 'cladoscope'): Tree<OptionNode> {
  return fromHierarchy(optionsHierarchy(prefix), { key: (d) => d.key, length: (d) => d.length ?? 1 });
}

/** Memory entries choosing every setting's default: seed a memory with them. */
export function optionDefaults(tree: Tree<OptionNode>): [NodeKey, NodeKey][] {
  const out: [NodeKey, NodeKey][] = [];
  for (let i = 0; i < tree.size; i++) if (tree.datum(i)?.default) out.push([tree.key(settingOf(tree, i)), tree.key(i)]);
  return out;
}

// The setting a value node belongs to.
function settingOf(tree: Tree<OptionNode>, i: number): number {
  let a = tree.parent(i);
  while (a >= 0 && !tree.datum(a)?.option) a = tree.parent(a);
  return a;
}

/**
 * The options the memory has chosen, ready for `setOptions`: each setting
 * takes the value of the leaf its fork remembers, else its default. `depth`
 * scales settings measured in tree distance, normally the shown tree's
 * `maxDistance`.
 */
export function readOptions<T = unknown>(tree: Tree<OptionNode>, memory: Memory, opts: { depth?: number } = {}): Partial<CladoscopeOptions<T>> {
  const out: Record<string, unknown> = {};
  for (let i = 0; i < tree.size; i++) {
    const d = tree.datum(i);
    if (!d?.option) continue;
    const end = memory.get(d.key), e = end === undefined ? -1 : tree.indexOf(end);
    let v = e >= 0 && e !== i && settingOf(tree, e) === i ? tree.datum(e)?.value : undefined;
    if (v === undefined) for (let c = i + 1; c < tree.size && v === undefined; c++) if (tree.datum(c)?.default && settingOf(tree, c) === i) v = tree.datum(c)!.value;
    if (v === undefined) continue;
    if (d.relative && typeof v === 'number') v *= opts.depth ?? 1;
    const path = d.option.split('.');
    let o = out;
    for (const p of path.slice(0, -1)) o = (o[p] ??= {}) as Record<string, unknown>;
    o[path[path.length - 1]!] = v;
  }
  return out as Partial<CladoscopeOptions<T>>;
}

/** What `bindOptions` needs from a view: a `Cladoscope` has it all. */
export interface Configurable<T> {
  readonly options: Readonly<CladoscopeOptions<T>>;
  readonly tree: Tree<T>;
  setOptions(next: Partial<CladoscopeOptions<T>>): void;
}

export interface OptionsBinding {
  /** Apply the memory's options again, as after the view's tree changes (settings measured in tree distance follow its depth). */
  apply(): void;
  /** Stop following the memory. */
  stop(): void;
}

/**
 * Keep a view's options in step with the settings in a memory: apply them
 * now, and again on every change, passing only the options that differ
 * from what the view has, so an unrelated choice never rebuilds it.
 */
export function bindOptions<T>(view: Configurable<T>, tree: Tree<OptionNode>, memory: Memory): OptionsBinding {
  let applied: Readonly<Record<string, unknown>> = view.options;
  const apply = () => {
    const next: Record<string, unknown> = readOptions(tree, memory, { depth: view.tree.maxDistance }), diff: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(next)) if (JSON.stringify(v) !== JSON.stringify(applied[k])) diff[k] = v;
    applied = { ...applied, ...next };
    if (Object.keys(diff).length) view.setOptions(diff as Partial<CladoscopeOptions<T>>);
  };
  const stop = memory.on('change', apply);
  apply();
  return { apply, stop };
}
