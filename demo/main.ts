// Bare demo for the view, built on the public API.
import { Cladoscope, Memory, fromHierarchy, type CladoscopeOptions, type NodeKey, type Tree } from '../src/index.js';
import { Page, Specs, bindOptions, bindSpec, dial as makeDial, floatingFrame, grip, navList, optionDefaults, optionEntries, optionLabel, optionsTree, panes, popOut, pruneSettings, readOptions, type Dial, type Frame, type OptionNode, type Spec, type PageView, type PopOut } from '../src/ui/index.js';
import { DEFAULTS } from './defaults.js';
import { SPECS } from './specs.js';
import { generate, type GenNode, type Shape } from '../test/fixtures/generators.js';

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
let seed = 7;

// The dataset's recipe, as a tree of settings: a shape, a leaf count on a log scale (tiered by
// length like the options tree: powers of ten, then 2 and 5, then the rest) and an action for a
// new seed.
const SHAPES: [Shape, string][] = [['bd', 'Birth–death'], ['rates', 'Uneven rates'], ['burst', 'Bursts'], ['comb', 'Comb'], ['nary', 'Wide forks'], ['flat', 'Directory']];
const LEAVES = [10, 15, 20, 30, 50, 70, 100, 150, 200, 300, 500, 700, 1000, 1500, 2000, 3000, 5000, 7000, 10000];
const leafTier = (n: number) => ([10, 100, 1000, 10000].includes(n) ? 0 : [20, 50, 200, 500, 2000, 5000].includes(n) ? 1 : 2);
const datasetTree = fromHierarchy<OptionNode>({
  key: 'dataset',
  label: 'Dataset',
  children: [
    { key: 'dataset/shape', label: 'Shape', option: 'shape', children: SHAPES.map(([v, label]) => ({ key: `dataset/shape/${v}`, label, value: v, ...(v === 'bd' ? { default: true as const } : {}) })) },
    {
      key: 'dataset/leaves', label: 'Leaves', option: 'leaves',
      children: LEAVES.map((n) => ({ key: `dataset/leaves/${n}`, label: n >= 1000 ? `${n / 1000}k` : String(n), value: n, length: Math.pow(2, -1.5 * leafTier(n)), ...(n === 100 ? { default: true as const } : {}) })),
    },
    { key: 'dataset/new', label: 'New tree', length: 0 },
  ],
}, { key: (d) => d.key, length: (d) => d.length ?? 1 });
const recipe = () => {
  const of = (k: string) => datasetTree.datum(datasetTree.indexOf(settings.get(k) ?? ''))?.value;
  return { shape: (of('dataset/shape') ?? 'bd') as Shape, leaves: Number(of('dataset/leaves') ?? 100) };
};
const newTree = () => generate(recipe().shape, recipe().leaves, seed);
// One memory per generated tree, so going back to a shape, size and seed finds the spine where it was left.
const memories = new Map<string, Memory>();
const memory = () => {
  const { shape, leaves } = recipe(), id = [shape, leaves, seed].join();
  if (!memories.has(id)) memories.set(id, new Memory());
  return memories.get(id)!;
};

// Every element's settings live in one memory, under its own prefix: the main view, the options
// panel, the bend dial, the dataset's recipe, and the page's controls (its buttons, the title, the
// dataset's view and the context menu's actions). Each look is a spec (see specs.ts) with the element's own changes over it,
// and only those changes are saved; the recipe has the demo's defaults instead of a spec.
const elements = ['main', 'panel', 'dial', 'dataset', 'buttons', 'title', 'datasetView', 'actions'] as const;
type Element = (typeof elements)[number];
// Specs saved from the context menu are kept in the browser, over the demo's own.
const SPECS_STORE = 'cladoscope-demo-specs';
let savedSpecs: Spec[] = [];
try {
  savedSpecs = JSON.parse(localStorage.getItem(SPECS_STORE) ?? '[]') as Spec[];
} catch {
  // Unreadable or no storage: the demo's own specs.
}
const specs = new Specs([...SPECS, ...savedSpecs]);
const storeSpecs = () => {
  try {
    localStorage.setItem(SPECS_STORE, JSON.stringify(savedSpecs));
  } catch {
    // They just won't survive a reload.
  }
};
const specOf: Record<Exclude<Element, 'dataset'>, string> = { main: 'data', panel: 'menu', dial: 'dial', buttons: 'buttonRow', title: 'buttonColumn', datasetView: 'menu', actions: 'buttonRow' };
const trees = {
  ...Object.fromEntries(Object.entries(specOf).map(([id, spec]) => [id, optionsTree(id, { specs: specs.list, spec })])),
  dataset: datasetTree,
} as Record<Element, Tree<OptionNode>>;
const settings = new Memory();
const STORE = 'cladoscope-demo-settings';
const read = (text: string | null): [NodeKey, NodeKey][] => {
  try {
    return text ? (JSON.parse(text) as [NodeKey, NodeKey][]) : [];
  } catch {
    // Something unreadable: start from the defaults.
    return [];
  }
};
let saved: [NodeKey, NodeKey][] = [];
try {
  saved = read(localStorage.getItem(STORE));
} catch {
  // No storage: settings won't survive a reload.
}
const specBindings = Object.fromEntries(elements.map((id) => [
  id,
  bindSpec(trees[id], settings, specs, id === 'dataset' ? { defaults: DEFAULTS.filter(([k]) => k.startsWith('dataset/')) } : {}),
])) as Record<Element, ReturnType<typeof bindSpec>>;
// Each element takes its own saved changes, without saving part way through.
let loading = false;
const load = (entries: [NodeKey, NodeKey][], ids: readonly Element[] = elements) => {
  loading = true;
  for (const id of ids) specBindings[id].load(entries.filter(([k]) => String(k).startsWith(id + '/')));
  loading = false;
  save();
};
const save = () => {
  if (loading) return;
  try {
    localStorage.setItem(STORE, JSON.stringify(elements.flatMap((id) => specBindings[id].changes())));
  } catch {
    // Settings just won't survive a reload.
  }
};
load(saved);
settings.on('change', save);
// Other tabs of the demo share the settings, so one tab never saves over another's changes.
window.addEventListener('storage', (e) => {
  if (e.key === STORE && e.newValue) load(read(e.newValue));
});
const libraryDefaults = new Map(elements.flatMap((id) => optionDefaults(trees[id])));

// The page's one focus: whichever view was engaged last is active, and the rest go idle.
const focus = new Page();
const dataTitle = () => {
  const { shape, leaves } = recipe();
  return `${SHAPES.find(([v]) => v === shape)?.[1] ?? shape} · ${leaves} leaves`;
};
const view = new Cladoscope<GenNode>($('stage'), newTree(), { label: (i) => 'n' + i, memory: memory(), title: dataTitle() });
focus.add(view);
const mainBinding = bindOptions(view, trees.main, settings);
settings.on('change', () => readout());

const reset = (ids: readonly Element[]) => {
  // Everything back to how the demo comes: its own specs too.
  if (ids.length > 1 && savedSpecs.length) {
    for (const s of SPECS) if (savedSpecs.some((t) => t.key === s.key)) specs.define(s);
    savedSpecs = [];
    storeSpecs();
  }
  load([], ids);
  status(ids.length > 1 ? 'all reset' : `${ids[0]} reset`);
};
// An escape that doesn't depend on the panel, in case its settings make it unusable.
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.key === 'Backspace') {
    e.preventDefault();
    reset(['panel']);
  }
});
// Every setting that differs from the library's default, as the contents of demo/defaults.ts: the
// main view's, the panel's and the dial's become their specs.
const DEFAULTS_HEAD = [
  "// The demo's defaults: [setting key, chosen value key] pairs, one prefix per element. The main",
  "// view's, the panel's and the dial's are the Data view, Menu and Dial specs (see specs.ts); the",
  "// dataset's are its recipe's defaults. \"Copy defaults\" in the demo puts this file, for the current",
  '// settings, on the clipboard.',
  '',
].join('\n');
function copyDefaults() {
  const rows: string[] = [];
  for (const id of ['main', 'panel', 'dial', 'dataset'] as const) {
    const t = trees[id];
    for (let i = 0; i < t.size; i++) {
      const key = t.key(i), end = settings.get(key);
      if (!t.datum(i)?.option || end === undefined || t.indexOf(end) < 0 || end === libraryDefaults.get(key)) continue;
      rows.push(`  ['${String(key)}', '${String(end)}'],`);
    }
  }
  const text = `${DEFAULTS_HEAD}export const DEFAULTS: [string, string][] = [\n${rows.join('\n')}\n];\n`;
  console.log(text);
  navigator.clipboard.writeText(text).then(
    () => status(`copied ${rows.length}`),
    () => status('see console'),
  );
}

// The page's actions: a row of buttons, zero-length leaves run on a click or a move down (see
// `activate`), on the page itself rather than in a box.
const ACTIONS = { 'reset-panel': ['Reset\npanel', () => reset(['panel'])], 'reset-all': ['Reset\nall', () => reset(elements)], 'copy-defaults': ['Copy\ndefaults', copyDefaults] } as const;
const pageTree = fromHierarchy<OptionNode>(
  { key: 'page', label: 'Page', children: Object.entries(ACTIONS).map(([k, [label]]) => ({ key: `page/${k}`, label, length: 0 })) },
  { key: (d) => d.key, length: (d) => d.length ?? 1 },
);
// Settings news shows in the buttons' title for a moment.
let statusTimer = 0;
function status(text: string) {
  page.setOptions({ title: `Page · ${text}` });
  clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => page.setOptions({ title: 'Page' }), 2500);
}

function readout() {
  const s = view.simplified, t = view.tree, nav = view.navigator, f = nav.focus;
  if (f < 0) return;
  $('r-focus').textContent = 'n' + f;
  const kind = s.terminal[f] ? (t.isLeaf(f) ? 'leaf' : `terminal · ${s.hiddenLeaves(f)} hidden`) : `fork · ${s.termCount(f)} tips`;
  $('r-kind').textContent = kind + (s.combAt(f) ? ' · snapped' : '') + (nav.midBranch ? ' · mid-branch' : '');
  $('r-d').textContent = nav.focusDistance.toFixed(3);
  $('r-spine').textContent = 'n' + nav.spine;
  $('r-simp').textContent = s.combs.length ? `${s.combs.reduce((a, c) => a + c.absorbed.length, 0)} forks folded` : 'off';
}
view.on('change', readout);
view.on('hover', (e) => ($('r-hover').textContent = e.node < 0 ? '–' : `n${e.node} at ${e.at.toFixed(3)}`));
readout();

const reload = () => {
  view.setTree(newTree(), { memory: memory() });
  view.setOptions({ title: dataTitle() });
  // Settings measured in tree distance follow the new tree's depth.
  mainBinding.apply();
  readout();
};


// The column: the page's controls as a pane, each at least its minimum, folding to its title when
// the window is too short for them all (see `panes`). The dataset rests at its minimum and grows
// over its neighbours while in use. Each look comes from its spec and its own settings.
let page!: Cladoscope<OptionNode>, opts!: Cladoscope<OptionNode>, actions!: Cladoscope<OptionNode>, dataset!: PopOut<OptionNode>, dial!: Dial;
const column = panes($('column'), {
  layout: 'column',
  children: [
    { id: 'buttons', make: (host) => (page = new Cladoscope<OptionNode>(host, pageTree, { label: optionLabel, title: 'Page' })) },
    // A control: rests at its natural height, under its minimum, and grows in use.
    { id: 'dataset', make: (host) => (dataset = popOut(host, (h) => navList(h, datasetTree, { memory: settings, title: 'Dataset' }))).view },
    {
      // Tools are short: the page tree's lengths set what folds first, how much shows, and title sizes.
      layout: 'row',
      length: 2 ** -1.5,
      children: [
        { id: 'dial', title: 'Bend', min: 62, make: (host) => (dial = makeDial(host, trees.main, { root: 'main/layout/bend', memory: settings, duration: 260, page: focus })).view },
        { id: 'toolbox', title: 'Toolbox', html: $('toolbox') },
      ],
    },
  ],
}, { page: focus });

// The context menu: a floating frame over the page, opened from the grip on any element (or a
// right-click), holding its target as if active while everything else dims. Inside, a pane of the
// menu's actions over the options panel, which shows the target's options tree as a menu.
// Show steps through every setting, those changed from the element's spec (its local changes, what
// a reset undoes), and those changed from the library's defaults (the drift from out of the box).
const SHOWS = { all: 'All\nsettings', spec: 'Changed\nfrom spec', defaults: 'Changed from\ndefaults' } as const;
let show: keyof typeof SHOWS = 'all';
// Reset to the spec keeps the element's choice of spec; to the defaults, not even that. Save writes
// its changes into its spec, for every element using it; save as makes a new spec of its look.
// What the menu is open for: an element with an options tree and a spec.
let menuFor: Exclude<Element, 'dataset' | 'actions'> = 'main';
const specKey = (id: Element) => specBindings[id].spec;
const usersOf = (key: string | undefined) => elements.filter((id) => key !== undefined && specKey(id) === key).length;
// An element's local changes as a spec's settings, relative to its prefix.
const relative = (id: Element) => specBindings[id].changes().filter(([k]) => k !== `${id}/spec`).map(([k, v]): [string, string] => [String(k).slice(id.length + 1), String(v).slice(String(k).length + 1)]);
function saveSpec(id: Element, as?: { key: string; label: string }) {
  const key = specKey(id), now = key === undefined ? undefined : specs.get(key);
  if (!as && !now) return;
  const own = as ? [...specs.resolve(key ?? '')] : (now!.settings as [string, string][]);
  const merged = new Map<string, string>(own);
  for (const [k, v] of relative(id)) merged.set(k, v);
  const spec: Spec = as ? { ...as, settings: [...merged] } : { ...now!, settings: [...merged] };
  if (as) {
    for (const e of elements) if (e !== 'dataset') trees[e].add(`${e}/spec/${as.key}`, `${e}/spec`, { datum: { key: `${e}/spec/${as.key}`, label: as.label } });
    // Every view of an options tree sees its new leaf before anything lays it out again.
    opts.refresh();
    dial.view.refresh();
  }
  savedSpecs = [...savedSpecs.filter((s) => s.key !== spec.key), spec];
  storeSpecs();
  specs.define(spec);
  if (as) settings.set(`${id}/spec`, `${id}/spec/${as.key}`);
  // The changes are the spec's now, so none are the element's: the memory itself didn't change.
  save();
  status(as ? `saved as ${as.label}` : `saved ${spec.label}`);
}
// Config as text: the options an element's settings make that differ from the library's defaults,
// as JSON; pasting some back chooses them as its local changes, over the spec it has.
function exportConfig(id: Element) {
  const t = trees[id], now: Record<string, unknown> = readOptions(t, settings), base: Record<string, unknown> = readOptions(t, new Memory(optionDefaults(t)));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(now)) {
    if (v && typeof v === 'object') {
      const b = base[k] as Record<string, unknown>, diff = Object.fromEntries(Object.entries(v).filter(([kk, vv]) => vv !== b[kk]));
      if (Object.keys(diff).length) out[k] = diff;
    } else if (v !== base[k]) out[k] = v;
  }
  // JSON has no -Infinity: an interest volume of "all" is written as null.
  const text = JSON.stringify(out, (_, v) => (v === -Infinity ? null : v), 2);
  console.log(text);
  navigator.clipboard.writeText(text).then(() => status('config copied'), () => status('see console'));
}
function importConfig(id: Element) {
  const text = window.prompt('Paste a config (JSON options)');
  if (!text) return;
  let parsed: Partial<CladoscopeOptions<unknown>>;
  try {
    parsed = JSON.parse(text, (_, v) => (v === null ? -Infinity : v)) as Partial<CladoscopeOptions<unknown>>;
  } catch {
    return status('not JSON');
  }
  const entries = optionEntries(trees[id], parsed), choice = settings.get(`${id}/spec`);
  specBindings[id].load([...entries, ...(choice === undefined ? [] : [[`${id}/spec`, choice] as [NodeKey, NodeKey]])]);
  status(`pasted ${entries.length}`);
}
const FRAME_ACTIONS = {
  pin: () => (frame.pinned = !frame.pinned),
  'config/copy': () => exportConfig(menuFor),
  'config/paste': () => importConfig(menuFor),
  'reset/spec': () => {
    const choice = settings.get(`${menuFor}/spec`);
    specBindings[menuFor].load(choice === undefined ? [] : [[`${menuFor}/spec`, choice]]);
    status(`${menuFor} reset to its spec`);
  },
  'reset/defaults': () => reset([menuFor]),
  'spec/save': () => saveSpec(menuFor),
  'spec/saveAs': () => {
    const label = window.prompt('Name the new spec', `${specs.get(specKey(menuFor) ?? '')?.label ?? 'My'} (mine)`)?.trim();
    if (!label) return;
    const key = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'spec';
    if (specs.get(key)) return status(`${label} exists`);
    saveSpec(menuFor, { key, label });
  },
  show: () => {
    show = show === 'all' ? 'spec' : show === 'spec' ? 'defaults' : 'all';
    showChanged();
  },
} as const;
const actionsTree = fromHierarchy<OptionNode>(
  {
    key: 'actions', label: 'Menu', children: [
      { key: 'actions/show', label: '', length: 0 },
      { key: 'actions/reset', label: 'Reset', children: [{ key: 'actions/reset/spec', label: 'to\nspec', length: 0 }, { key: 'actions/reset/defaults', label: 'to\ndefaults', length: 0 }] },
      { key: 'actions/spec', label: 'Spec', children: [{ key: 'actions/spec/save', label: '', length: 0 }, { key: 'actions/spec/saveAs', label: 'save\nas', length: 0 }] },
      { key: 'actions/config', label: 'Config', children: [{ key: 'actions/config/copy', label: 'copy', length: 0 }, { key: 'actions/config/paste', label: 'paste', length: 0 }] },
      { key: 'actions/pin', label: '', length: 0 },
    ],
  },
  { key: (d) => d.key, length: (d) => d.length ?? 1 },
);
const actionLabel = (i: number, t: Tree<OptionNode>) => {
  const k = t.key(i);
  if (k === 'actions/pin') return frameMade?.pinned ? 'Unpin' : 'Pin';
  if (k === 'actions/show') return SHOWS[show];
  // Saving changes every element using the spec: it says how many.
  if (k === 'actions/spec/save') {
    const key = specKey(menuFor), n = usersOf(key);
    return key === undefined ? 'save' : `save\n${n} use${n === 1 ? '' : 's'}`;
  }
  return optionLabel(i, t);
};
let menu!: ReturnType<typeof panes>, frameMade: Frame | undefined;
const frame = floatingFrame(document.body, (body) => {
  menu = panes(body, {
    layout: 'column',
    children: [
      { id: 'actions', make: (host) => (actions = new Cladoscope<OptionNode>(host, actionsTree, { label: actionLabel, title: 'Menu' })) },
      // Flex, with a fitted volume: it can show its tree in little room.
      { id: 'panel', length: 0, min: 140, make: (host) => (opts = navList(host, trees.main, { memory: settings, title: 'Main view' })) },
    ],
  }, { page: focus });
}, { page: focus, width: 400, grip: () => openMenu('panel') });
// Its contents are made before it is: their labels read it once it's there.
frameMade = frame;
bindOptions(page, trees.buttons, settings);
bindOptions(dataset.view, trees.datasetView, settings);
bindOptions(dial.view, trees.dial, settings);
const panelBinding = bindOptions(opts, trees.panel, settings);
bindOptions(actions, trees.actions, settings);
for (const v of [page, dataset.view, opts, actions]) focus.add(v);
page.on('activate', (e) => ACTIONS[String(pageTree.key(e.node)).slice('page/'.length) as keyof typeof ACTIONS]?.[1]());
actions.on('activate', (e) => {
  FRAME_ACTIONS[String(actionsTree.key(e.node)).slice('actions/'.length) as keyof typeof FRAME_ACTIONS]?.();
  showChanged();
  actions.setOptions({ label: actionLabel });
});
let made = [recipe().shape, recipe().leaves].join();
settings.on('change', () => {
  const now = [recipe().shape, recipe().leaves].join();
  if (now === made) return;
  made = now;
  reload();
});
dataset.view.on('activate', () => {
  seed++;
  reload();
});
// Handy from the console.
Object.assign(window, { view, opts, page, settings, focus, dialView: dial.view, dataset, column, frame, menu });

$('branchLabels').addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked;
  view.setOptions(on ? { branchLabel: (i) => 'n' + i } : { branchLabel: () => null });
});
$('fitFocus').addEventListener('click', () => view.fitFocus());
$('fitAll').addEventListener('click', () => view.fitAll());

// The title: one action, which shows or hides the column; a narrow window starts without it.
const app = document.querySelector<HTMLElement>('.app')!;
const showColumn = (on: boolean) => app.classList.toggle('collapsed', !on);
showColumn(window.innerWidth >= 760);
const titleTree = fromHierarchy<OptionNode>({ key: 'title', label: '', children: [{ key: 'title/column', label: 'Cladoscope', length: 0 }] }, { key: (d) => d.key, length: (d) => d.length ?? 1 });
const title = new Cladoscope<OptionNode>($('title'), titleTree, { label: optionLabel });
bindOptions(title, trees.title, settings);
title.canvas.setAttribute('aria-label', 'Cladoscope: show or hide the column');
title.on('activate', () => showColumn(app.classList.contains('collapsed')));
focus.add(title);

// What each grip opens the menu for: the element's box, its view, and its options tree's name. The
// frame's own grip opens it for the panel inside it.
const box = (id: string) => document.querySelector<HTMLElement>(`[data-element="${id}"]`)!;
const TARGETS: Record<Exclude<Element, 'dataset' | 'actions'>, { label: string; el: () => HTMLElement; view: () => PageView }> = {
  main: { label: 'Main view', el: () => $('stage'), view: () => view },
  title: { label: 'Title', el: () => $('title'), view: () => title },
  buttons: { label: 'Page buttons', el: () => box('buttons'), view: () => page },
  datasetView: { label: 'Dataset', el: () => box('dataset'), view: () => dataset.view },
  dial: { label: 'Bend dial', el: () => box('dial'), view: () => dial.view },
  panel: { label: 'The options panel', el: () => frame.box, view: () => opts },
};
function showChanged() {
  const t = trees[menuFor];
  const changed = show === 'spec'
    ? specBindings[menuFor].changes().map(([k]) => k)
    : [...Array(t.size).keys()].map((i) => t.key(i)).filter((k) => settings.get(k) !== undefined && settings.get(k) !== (libraryDefaults.get(k) ?? specBindings[menuFor].base().get(k)));
  opts.setOptions({ simplify: show === 'all' ? {} : { prune: pruneSettings(t, changed) } });
  menu.layout();
}
function openMenu(id: keyof typeof TARGETS) {
  const t = TARGETS[id];
  menuFor = id;
  opts.setTree(trees[id], { memory: settings });
  opts.setOptions({ title: t.label });
  panelBinding.apply();
  showChanged();
  actions.setOptions({ label: actionLabel });
  frame.open(t.el(), { view: t.view() });
  // Its minimum follows its tree.
  menu.layout();
}
for (const id of ['main', 'title', 'buttons', 'datasetView', 'dial'] as const) grip(TARGETS[id].el(), { open: () => openMenu(id) });

view.canvas.focus();
