/**
 * A Cladoscope's options as a tree, so a Cladoscope can configure a
 * Cladoscope.
 *
 * Groups follow the options' own structure, and each setting is a fork of
 * value leaves: its value is the leaf its fork remembers (see `Memory`). A
 * dense setting's values sit on branches of different lengths: the coarse
 * steps long, finer ones ever shorter, so a cut by interest (`interest`)
 * shows the coarse steps at a glance and the fine ones only close to.
 * Keys are paths under a prefix, so several elements' trees can share one
 * memory. Seed the memory with `optionDefaults`, and turn it back into
 * options with `readOptions`, to apply every choice with one `setOptions`;
 * `optionEntries` goes the other way, options to entries.
 */

import { fromHierarchy } from '../model/build.js';
import type { NodeKey, Tree } from '../model/tree.js';
import type { Memory } from '../nav/memory.js';
import type { CladoscopeOptions, DrawOptions, Turn } from '../view/types.js';
import type { Lens } from '../view/lens.js';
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
  /** On a value leaf. */
  value?: OptionValue;
  /** On the leaf holding the setting's default. */
  default?: true;
  /** Branch length: shorter for finer steps. Defaults to 1. */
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
  /** How fine a value is: 0 for the coarsest, each tier's branches about a third (2^-1.5) the length of the one before. All 0 if left out. */
  tier?: (v: V) => number;
  /** A value's branch length outright, over its tier's: 0 for one short of everything. */
  length?: (v: V) => number;
}

// Tiers by step, coarse to fine: a value's tier is the first step it falls on.
const byStep = (...stepList: number[]) => (v: number) => {
  const k = stepList.findIndex((step) => Math.abs(v / step - Math.round(v / step)) < 1e-9);
  return k < 0 ? stepList.length : k;
};
// Tiers as lists, coarse to fine; anything unlisted is finest.
const byList = (...tiers: number[][]) => (v: number) => {
  const k = tiers.findIndex((t) => t.includes(v));
  return k < 0 ? tiers.length : k;
};

/** Each finer step's branches are this much shorter than the coarser step's: 9 dB. */
const LEVEL_LENGTH = Math.pow(2, -1.5);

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
  ['input', 'Input'],
  ['lens', 'Lens'],
  ['interest', 'Interest'],
  ['draw', 'Draw'],
  ['grid', 'Depth grid'],
  ['appearance', 'Appearance'],
] as const;
type Group = (typeof GROUPS)[number][0];

const TOP: { [K in keyof Top]-?: (Spec<Top>[K] & { group: Group }) | null } = {
  // In the order they point, left and up of no length: they rarely win over their opposites, so
  // they're kept but demoted, and the wheel lands on right or down.
  orientation: { group: 'layout', ...radio('Orientation', ['left', 'right', 'up', 'down'], 'down'), length: (v) => (v === 'left' || v === 'up' ? 0 : 1) },
  bend: { group: 'layout', label: 'Bend', control: 'slider', values: steps(0, 1, 0.01), tier: byStep(1, 0.25, 0.05), default: 0, format: (v) => (v === 0 ? 'flat' : v === 1 ? 'circle' : fixed2(v)) },
  spineWidth: { group: 'layout', label: 'Spine width', control: 'slider', values: steps(0, 320, 10), tier: byStep(80, 40, 20), default: 0, format: (v) => (v ? `${v}px` : 'line') },
  straight: { group: 'layout', ...toggle('Straight spine', true) },
  depthAxis: { group: 'layout', ...radio('Depth axis', ['linear', 'log'], 'linear') },
  size: { group: 'layout', ...radio('Size', ['container', 'natural'], 'container') },
  slot: { group: 'layout', label: 'Slot', control: 'slider', values: [12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64], tier: byList([20, 40], [16, 24, 32, 48, 64]), default: 20, format: (v) => `${v}px` },
  order: { group: 'layout', ...radio('Sibling order', ['deepest-first', 'deepest-last', 'largest-first', 'insertion'], 'deepest-first') },
  midBranch: { group: 'navigation', ...toggle('Along branches', false) },
  wrap: { group: 'navigation', ...toggle('Wrap round', false) },
  sideways: { group: 'navigation', ...radio('Sideways by', ['cut', 'depth'], 'cut') },
  trace: { group: 'navigation', ...toggle("Where you've been", true) },
  keyboard: { group: 'input', ...toggle('Keyboard', true) },
  keys: { group: 'input', ...radio('Keys', ['arrows', 'wasd'], 'arrows') },
  pointer: { group: 'input', ...toggle('Pointer', true) },
  wheel: { group: 'input', ...radio('Wheel', ['scroll', 'navigate', 'zoom'], 'scroll') },
  nearest: { group: 'input', ...toggle('Pick nearest branch', false) },
  ghost: { group: 'input', ...toggle('Ghost spine on hover', false) },
  activate: { group: 'input', label: 'Runs actions', control: 'radio', values: [false, true, 'arrive'], default: false, format: (v) => (v === 'arrive' ? 'on arrival' : v ? 'down' : 'off') },
  anchor: { group: 'camera', ...radio('Anchor', ['spine', 'fill', 'free', 'still'], 'spine') },
  // Pan, off or fit: true and false keep their keys from when it was a toggle.
  follow: { group: 'camera', label: 'Follow focus', control: 'radio', values: [true, false, 'fit'], default: true, format: (v) => (v === 'fit' ? 'fit' : v ? 'pan' : 'off') },
  pan: { group: 'camera', ...toggle('Pan and zoom', true) },
  panAcross: { group: 'camera', ...toggle('Pan across', false) },
  grid: { group: 'grid', label: 'Spacing', control: 'slider', values: [0, 0.01, 0.02, 0.025, 0.05, 0.1, 0.125, 0.2, 0.25, 0.5], tier: byList([0, 0.25, 0.5], [0.1, 0.125, 0.2], [0.02, 0.025, 0.05]), default: 0, format: (v) => (v ? `${v * 100}%` : 'auto'), relative: true },
  snap: { group: 'grid', ...toggle('Snap forks', false) },
  scheme: { group: 'appearance', ...radio('Scheme', ['auto', 'light', 'dark'], 'auto') },
  colourClades: { group: 'appearance', ...toggle('Colour clades', true) },
  trails: { group: 'appearance', label: 'Pointer trails', control: 'slider', values: [0, 25, 50, 125, 250, 500, 1000, 2000, 3000, 5000], tier: byList([0, 250, 1000, 5000], [25, 50, 125, 500, 2000, 3000]), default: 0, format: (v) => (v === 0 ? 'off' : v < 1000 ? `${v}ms` : `${v / 1000}s`) },
  // The page's business: data-dependent, functions, objects, or page layout.
  spineAt: null,
  simplify: null,
  root: null,
  memory: null,
  label: null,
  branchLabel: null,
  labelStyle: null,
  labelLevel: null,
  title: null,
  titleSize: null,
  stemScale: null,
  theme: null,
  // Left out so the view keeps its reduced-motion default.
  duration: null,
};

const strength = (label: string): Setting<number> => ({
  label,
  control: 'slider',
  values: [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 12, 16],
  tier: byList([1, 2, 4, 8, 16], [1.5, 3, 6, 12]),
  default: 1,
  format: (v) => (v === 1 ? 'off' : `${v}×`),
});
const LENS: Spec<Lens> = {
  depth: strength('Depth'),
  leaf: strength('Leaves'),
  shape: radio('Shape', ['clade', 'smooth'], 'clade'),
  centre: radio('Centre', ['focus', 'pointer'], 'focus'),
};

const INTEREST: Spec<InterestOptions> = {
  volume: { label: 'Volume', control: 'slider', values: [-Infinity, ...steps(-96, 0, 3)], tier: (v) => (v === -Infinity ? 0 : byStep(12, 6, 3)(v)), default: -Infinity, format: (v) => (v === -Infinity ? 'all' : `${v} dB`) },
  // A fixed part of the decay, so one volume is the only thing to set.
  falloff: null,
  fit: toggle('Fit to view', false),
  // Powers of ten full length, the steps between a tier shorter.
  leaves: { label: 'Leaves', control: 'slider', values: [10, 20, 50, 100, 200, 500, 1000, Infinity], tier: (v) => (v === Infinity ? 0 : byList([10, 100, 1000])(v)), default: Infinity, format: (v) => (v === Infinity ? 'all' : String(v)) },
};

const DRAW: Spec<DrawOptions> = {
  lines: radio('Lines', ['branches', 'gutter', 'none'], 'branches'),
  lanes: radio('Lanes', ['none', 'outline', 'fill'], 'none'),
  reach: radio('Lane reach', ['tip', 'full'], 'full'),
  axis: toggle('Axis', true),
  cut: toggle('Level line', true),
  markers: toggle('Markers', true),
  labels: radio('Show', ['both', 'tips', 'branches', 'none'], 'both'),
  // A pair, in a fork of its own in Labels (TURN).
  turn: null,
  rollUp: toggle('Roll-up', true),
  fit: radio('Fit', ['auto', 'compact', 'fixed'], 'auto'),
  // `level` needs `labelLevel`, code's: not offered.
  labelSize: radio<NonNullable<DrawOptions['labelSize']>>('Size', ['off', 'length', 'tips'], 'off'),
  weight: { label: 'Line weight', control: 'slider', values: [0.5, 0.75, 1, 1.5, 2, 3], tier: byList([1, 2], [0.5, 1.5, 3]), default: 1, format: (v) => `${v}×` },
};

const turn = (label: string) => radio<Turn>(label, ['along', 'across', 'level'], 'along');
const TURN: Spec<NonNullable<DrawOptions['turn']>> = { tips: turn('Tips'), branches: turn('Branches') };

// Draw's settings that sit together in a fork of their own under it, by group key: its label and
// members; a member Draw describes as null and listed here is a pair, a fork of its own in the group.
const DRAW_GROUPS: Record<string, [string, (keyof DrawOptions)[]]> = { labels: ['Labels', ['labels', 'turn', 'rollUp', 'fit', 'labelSize']] };
const DRAW_PAIRS: Partial<Record<keyof DrawOptions, [string, Record<string, Setting<OptionValue> | null>]>> = { turn: ['Turn', TURN as Record<string, Setting<OptionValue> | null>] };

function setting<V extends OptionValue>(key: string, option: string, s: Setting<V>): OptionNode {
  const label = (v: V) => (s.format ? s.format(v) : String(v));
  const children = s.values.map((v) => {
    const k = s.tier ? s.tier(v) : 0;
    const length = s.length ? s.length(v) : k > 0 ? Math.pow(LEVEL_LENGTH, k) : undefined;
    return { key: `${key}/${String(v)}`, label: label(v), value: v, ...(length !== undefined && length !== 1 ? { length } : {}), ...(v === s.default ? { default: true as const } : {}) };
  });
  return { key, label: s.label, option, control: s.control, ...(s.relative ? { relative: true } : {}), children };
}

/** A choice of spec for an options tree (see `Specs`): the specs offered, and the default. */
export interface SpecChoice {
  specs: readonly { key: string; label: string }[];
  /** The default spec's key; the first spec if left out. */
  spec?: string;
}

/**
 * The options as plain data, keyed under `prefix`. With `choice`, a `spec`
 * fork comes first, a leaf per spec: the element's spec as a setting.
 */
export function optionsHierarchy(prefix = 'cladoscope', choice?: SpecChoice): OptionNode {
  const children = GROUPS.map(([g, label]): OptionNode => {
    const key = `${prefix}/${g}`;
    const nested = g === 'lens' ? LENS : g === 'draw' ? DRAW : g === 'interest' ? INTEREST : null;
    const kids: OptionNode[] = [];
    if (nested) {
      for (const [name, s] of Object.entries(nested) as [string, Setting<OptionValue> | null][]) {
        const pair = g === 'draw' ? DRAW_PAIRS[name as keyof DrawOptions] : undefined;
        if (!s && !pair) continue;
        // A member of a group of Draw's: in the group's fork, made where its first member falls.
        const group = g === 'draw' ? Object.entries(DRAW_GROUPS).find(([, [, names]]) => (names as string[]).includes(name)) : undefined;
        if (!group) {
          if (s) kids.push(setting(`${key}/${name}`, `${g}.${name}`, s));
          continue;
        }
        const [gk, [glabel]] = group, gkey = `${key}/${gk}`;
        let fork = kids.find((k) => k.key === gkey);
        if (!fork) kids.push((fork = { key: gkey, label: glabel, children: [] }));
        if (pair) {
          const [plabel, spec] = pair, pkey = `${gkey}/${name}`, members: OptionNode[] = [];
          for (const [m, ms] of Object.entries(spec)) if (ms) members.push(setting(`${pkey}/${m}`, `${g}.${name}.${m}`, ms));
          fork.children!.push({ key: pkey, label: plabel, children: members });
        } else if (s) fork.children!.push(setting(`${gkey}/${name}`, `${g}.${name}`, s));
      }
    } else {
      for (const [name, s] of Object.entries(TOP) as [string, (Setting<OptionValue> & { group: Group }) | null][]) if (s && s.group === g) kids.push(setting(`${key}/${name}`, name, s));
    }
    return { key, label, children: kids };
  });
  if (choice?.specs.length) {
    const def = choice.spec ?? choice.specs[0]!.key, key = `${prefix}/spec`;
    children.unshift({ key, label: 'Spec', children: choice.specs.map((s) => ({ key: `${key}/${s.key}`, label: s.label, ...(s.key === def ? { default: true as const } : {}) })) });
  }
  // Unstemmed: an element's options take their context from what holds them.
  return { key: prefix, label: 'Options', length: 0, children };
}

/** The options as a tree, keyed under `prefix` (with a spec fork, given `choice`), with finer steps on shorter branches; show it in a Cladoscope with `order: 'insertion'`. */
export function optionsTree(prefix = 'cladoscope', choice?: SpecChoice): Tree<OptionNode> {
  return fromHierarchy(optionsHierarchy(prefix, choice), { key: (d) => d.key, length: (d) => d.length ?? 1 });
}

/** Memory entries choosing every setting's default: seed a memory with them. */
export function optionDefaults(tree: Tree<OptionNode>): [NodeKey, NodeKey][] {
  const out: [NodeKey, NodeKey][] = [];
  for (let i = 0; i < tree.size; i++) if (tree.datum(i)?.default) out.push([tree.key(tree.parent(i)), tree.key(i)]);
  return out;
}

/**
 * A prune (see `SimplifyOptions.prune`) that shows only `settings` of an options tree, by key, with
 * all their values, and the groups that lead to them: an options panel showing only what's changed.
 * A setting is a fork of value leaves, the spec choice among them.
 */
export function pruneSettings(tree: Tree<OptionNode>, settings: Iterable<NodeKey>): (i: number) => boolean {
  const isSetting = (i: number) => !tree.isLeaf(i) && tree.children(i).every((c) => tree.isLeaf(c));
  const keep = new Uint8Array(tree.size);
  for (const k of settings) {
    const i = tree.indexOf(k);
    if (i < 0 || !isSetting(i)) continue;
    for (let a = i; a >= 0 && !keep[a]; a = tree.parent(a)) keep[a] = 1;
  }
  // A kept setting's values are below it: only nodes above a setting can be cut.
  return (i) => !keep[i] && !(tree.parent(i) >= 0 && keep[tree.parent(i)] && isSetting(tree.parent(i)));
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
    const kids = tree.children(i);
    const end = memory.get(d.key), e = end === undefined ? -1 : tree.indexOf(end);
    const leaf = kids.includes(e) ? e : kids.find((c) => tree.datum(c)?.default);
    let v = leaf === undefined ? undefined : tree.datum(leaf)?.value;
    if (v === undefined) continue;
    if (d.relative && typeof v === 'number') v *= opts.depth ?? 1;
    const path = d.option.split('.');
    let o = out;
    for (const p of path.slice(0, -1)) o = (o[p] ??= {}) as Record<string, unknown>;
    o[path[path.length - 1]!] = v;
  }
  return out as Partial<CladoscopeOptions<T>>;
}

/**
 * The memory entries that choose `options`, the reverse of `readOptions`:
 * seed or restore a memory with them to load a spec or pasted config. Each
 * option the tree describes chooses its value's leaf; a slider's number
 * between steps takes the nearest, and a value no setting offers (or an
 * option the tree leaves out) chooses nothing. `depth` divides settings
 * measured in tree distance, as `readOptions` multiplies them.
 */
export function optionEntries<T = unknown>(tree: Tree<OptionNode>, options: Partial<CladoscopeOptions<T>>, opts: { depth?: number } = {}): [NodeKey, NodeKey][] {
  const out: [NodeKey, NodeKey][] = [];
  for (let i = 0; i < tree.size; i++) {
    const d = tree.datum(i);
    if (!d?.option) continue;
    let v: unknown = options;
    for (const p of d.option.split('.')) v = v !== null && typeof v === 'object' ? (v as Record<string, unknown>)[p] : undefined;
    if (v === undefined) continue;
    if (d.relative && typeof v === 'number') v /= opts.depth ?? 1;
    const kids = tree.children(i);
    let leaf = kids.find((c) => tree.datum(c)?.value === v);
    if (leaf === undefined && d.control === 'slider' && typeof v === 'number' && Number.isFinite(v)) {
      const gap = (c: number) => Math.abs((tree.datum(c)?.value as number) - (v as number));
      leaf = kids.filter((c) => typeof tree.datum(c)?.value === 'number').reduce<number | undefined>((best, c) => (best === undefined || gap(c) < gap(best) ? c : best), undefined);
    }
    if (leaf !== undefined) out.push([d.key, tree.key(leaf)]);
  }
  return out;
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
