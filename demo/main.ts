// Bare demo for the view, built on the public API.
import { Cladoscope, Memory, fromHierarchy, type CladoscopeOptions, type NodeKey, type Tree } from '../src/index.js';
import { Page, Specs, bindOptions, bindSpec, floatingFrame, grip, navList, optionDefaults, optionEntries, optionLabel, optionsTree, panes, pruneSettings, readOptions, type Frame, type OptionNode, type PageView } from '../src/ui/index.js';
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
// Its root has no stem, so it opens downwards from its label (see the dataset's menu below).
const datasetTree = fromHierarchy<OptionNode>({
  key: 'dataset',
  label: 'Dataset',
  length: 0,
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
// panel, the bend dial (off the page for now), the dataset's recipe, and the page's controls (its buttons, the title, the
// dataset's view, the context menu, the options editor's controls, and the View and Lab tools). Each look is a spec (see specs.ts) with the element's own changes over it,
// and only those changes are saved; the recipe has the demo's defaults instead of a spec.
const elements = ['main', 'panel', 'dial', 'dataset', 'buttons', 'title', 'datasetView', 'context', 'controls', 'viewTools', 'labTools'] as const;
type Element = (typeof elements)[number];
const specs = new Specs(SPECS);
const specOf: Record<Exclude<Element, 'dataset'>, string> = { main: 'data', panel: 'menu', dial: 'dial', buttons: 'buttonRow', title: 'buttonColumn', datasetView: 'dataMenu', context: 'contextMenu', controls: 'buttonColumn', viewTools: 'menu', labTools: 'menu' };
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
// Elements' defaults over their specs: the editor's own settings turn under the wheel, as settings
// do, on the Button column's look.
const ELEMENT_DEFAULTS: Partial<Record<Element, [NodeKey, NodeKey][]>> = {
  dataset: DEFAULTS.filter(([k]) => k.startsWith('dataset/')),
  controls: [['controls/input/wheel', 'controls/input/wheel/navigate']],
  // Its actions run as a button's do.
  viewTools: [['viewTools/input/activate', 'viewTools/input/activate/true']],
};
const specBindings = Object.fromEntries(elements.map((id) => [
  id,
  bindSpec(trees[id], settings, specs, ELEMENT_DEFAULTS[id] ? { defaults: ELEMENT_DEFAULTS[id] } : {}),
])) as Record<Element, ReturnType<typeof bindSpec>>;
// The Lab's feature groups (see labTree): each a fork of on, holding the feature's settings, and
// off. Its choice is the demo's own, saved beside the elements' settings.
const GROUPS = ['tools/lab/spine', 'tools/lab/lens'] as const;
const own = (k: NodeKey) => String(k).startsWith('editor/') || (GROUPS as readonly NodeKey[]).includes(k);
// Each element takes its own saved changes, without saving part way through.
let loading = false;
const load = (entries: [NodeKey, NodeKey][], ids: readonly Element[] = elements) => {
  loading = true;
  for (const id of ids) specBindings[id].load(entries.filter(([k]) => String(k).startsWith(id + '/')));
  // The options editor's own settings (see editorTree), and on a whole load the groups: on unless
  // saved off, the spine's as main's setting is.
  const groups = ids === elements ? GROUPS.map((g): [NodeKey, NodeKey] => {
    const off = g === 'tools/lab/spine' ? settings.get('main/layout/straight') === 'main/layout/straight/false' : false;
    return [g, entries.find(([k]) => k === g)?.[1] ?? `${g}/${off ? 'off' : 'on'}`];
  }) : [];
  settings.restore([...entries.filter(([k]) => String(k).startsWith('editor/')), ...groups], undefined, { force: true });
  loading = false;
  save();
};
const save = () => {
  if (loading) return;
  try {
    localStorage.setItem(STORE, JSON.stringify([...elements.flatMap((id) => specBindings[id].changes()), ...settings.snapshot().filter(([k]) => own(k))]));
  } catch {
    // Settings just won't survive a reload.
  }
};
load(saved);
settings.on('change', save);
// Other tabs of the demo share the settings, loading past this one's locks, so one tab never saves
// over another's changes.
window.addEventListener('storage', (e) => {
  if (e.key === STORE && e.newValue) load(read(e.newValue));
});
const libraryDefaults = new Map(elements.flatMap((id) => optionDefaults(trees[id])));

// The page's one focus: whichever view was engaged last is active, and the rest go idle.
const focus = new Page();
const dataTitle = () => {
  const { shape, leaves } = recipe();
  // The ellipsis says there's more behind it: the dataset's menu.
  return `${SHAPES.find(([v]) => v === shape)?.[1] ?? shape} · ${leaves} leaves …`;
};
const view = new Cladoscope<GenNode>($('stage'), newTree(), { label: (i) => 'n' + i, memory: memory(), title: dataTitle() });
focus.add(view);
const mainBinding = bindOptions(view, trees.main, settings);
settings.on('change', () => readout());

const reset = (ids: readonly Element[]) => {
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
// the window is too short for them all (see `panes`). Each look comes from its spec and its own settings.
// The View tools: main's own settings, their nodes (so their keys, and so the memory, are main's),
// gathered beside two actions, which run as main's F and 0 do. Orientation's values run down the
// tree in the order they point, left and up short, so the wheel lands on right or down.
const mainNode = (k: string) => trees.main.datum(trees.main.indexOf(k))!;
const viewTree = fromHierarchy<OptionNode>({
  key: 'tools/view', label: 'View', length: 0, children: [
    { key: 'tools/view/fitFocus', label: 'Fit focus', length: 0 },
    { key: 'tools/view/fitAll', label: 'Fit all', length: 0 },
    mainNode('main/layout/orientation'),
    { key: 'tools/view/camera', label: 'Camera', children: [mainNode('main/camera/follow'), mainNode('main/camera/anchor')] },
    // Detail as a count of leaves: easier to reckon with than a volume, which stays in the editor.
    { ...mainNode('main/interest/leaves'), label: 'Detail' },
  ],
}, { key: (d) => d.key, length: (d) => d.length ?? 1 });

// The Lab: what this viewer does that others don't, from main's settings in the same way: the
// straight spine and what goes with it, the lens and the bend. A feature is a group, on (holding
// its settings) or off, so it can be turned off without setting each part off, and back on as it
// was; the group's choice has a key of its own, kept in step with main's settings (see GROUPS).
const group = (key: string, label: string, children: OptionNode[]): OptionNode => ({
  key, label, children: [{ key: `${key}/on`, label: 'on', children }, { key: `${key}/off`, label: 'off' }],
});
const labTree = fromHierarchy<OptionNode>({
  key: 'tools/lab', label: 'Lab', length: 0, children: [
    group('tools/lab/spine', 'Straight spine', [
      { ...mainNode('main/input/ghost'), label: 'Ghost' },
      { ...mainNode('main/navigation/trace'), label: 'Trace' },
      mainNode('main/layout/spineWidth'),
    ]),
    group('tools/lab/lens', 'Lens', mainNode('main/lens').children!),
    mainNode('main/layout/bend'),
  ],
}, { key: (d) => d.key, length: (d) => d.length ?? 1 });

let page!: Cladoscope<OptionNode>, opts!: Cladoscope<OptionNode>, dataset!: Cladoscope<OptionNode>;
let viewTools!: Cladoscope<OptionNode>, labTools!: Cladoscope<OptionNode>;
const column = panes($('column'), {
  layout: 'column',
  children: [
    { id: 'buttons', make: (host) => (page = new Cladoscope<OptionNode>(host, pageTree, { label: optionLabel, title: 'Page' })) },
    { id: 'viewTools', make: (host) => (viewTools = navList(host, viewTree, { memory: settings, title: 'View' })) },
    { id: 'labTools', make: (host) => (labTools = navList(host, labTree, { memory: settings, title: 'Lab' })) },
  ],
}, { page: focus });

// The dataset: a menu under main's title, which names the data, so what's shown is chosen from
// the thing showing it. Pointed at, the title becomes the dataset folded over it, its choices
// rolled up; a click on that (or on main's title, where nothing points, as by touch) pulls the menu
// down, and another puts it away. Folded, it goes as the pointer leaves.
// Whether it was open as the press began: the press itself closes it first, being outside it, so
// this listens before the frame does.
let pressed = { x: 0, open: false };
document.addEventListener('pointerdown', (e) => (pressed = { x: e.clientX, open: datasetMenu.isOpen }), { capture: true });
// The view's host is clipped to its title's row while folded: a natural-sized view sets its own height.
const datasetClip = document.createElement('div');
const datasetMenu = floatingFrame(document.body, (body) => {
  const host = document.createElement('div');
  host.style.position = 'relative';
  datasetClip.style.overflow = 'hidden';
  datasetClip.append(host);
  body.append(datasetClip);
  dataset = navList(host, datasetTree, { memory: settings, title: 'Dataset' });
}, { page: focus, movable: false, resizable: false, height: 'auto', width: 240, dismiss: 'outside' });
datasetMenu.box.setAttribute('data-dataset', '');
// The frame's padding: its body's place in it.
const framePad = () => {
  const b = datasetMenu.body.getBoundingClientRect(), f = datasetMenu.box.getBoundingClientRect();
  return { x: b.left - f.left, y: b.top - f.top };
};
const foldDataset = (on: boolean) => {
  dataset.setFolded(on);
  datasetClip.style.height = on ? `${Math.ceil(2 * dataset.titleY)}px` : '';
};
// Folded over main's title, the two titles' lines level and their labels starting together.
function showDataset() {
  const place = () => {
    const t = view.titleBounds, c = view.canvas.getBoundingClientRect(), own = dataset.titleBounds, pad = framePad();
    if (t) datasetMenu.open($('stage'), { view, at: { x: c.left + t.x0 - pad.x - (own?.x0 ?? 0), y: c.top + (t.y0 + t.y1) / 2 - pad.y - dataset.titleY } });
  };
  foldDataset(true);
  place();
  // Its own title is where it was last drawn: again once it has been.
  requestAnimationFrame(() => requestAnimationFrame(() => datasetMenu.isOpen && place()));
}
$('stage').addEventListener('pointermove', (e) => {
  const t = view.titleBounds, c = view.canvas.getBoundingClientRect(), x = e.clientX - c.left, y = e.clientY - c.top;
  if (!datasetMenu.isOpen && t && x >= t.x0 && x <= t.x1 && y >= t.y0 && y <= t.y1) showDataset();
});
datasetMenu.box.addEventListener('pointerleave', () => {
  if (dataset.folded && datasetMenu.isOpen) datasetMenu.close();
});
dataset.on('titlepress', () => {
  if (dataset.folded) foldDataset(false);
  else datasetMenu.close();
});
view.on('titlepress', () => {
  if (pressed.open) return;
  showDataset();
  foldDataset(false);
});

// The context menu: a plain menu opened from the grip on any element, or a right-click, of four
// items: edit its options, copy or paste its config, and reset it to its spec. It's an element
// itself, with the Menu spec; a right-click on it opens it for itself.
const MENU_ITEMS = { edit: 'Edit', copy: 'Copy config', paste: 'Paste config', reset: 'Reset to spec' } as const;
const contextTree = fromHierarchy<OptionNode>(
  { key: 'context', label: 'Context', length: 0, children: Object.entries(MENU_ITEMS).map(([k, label]) => ({ key: `context/${k}`, label })) },
  { key: (d) => d.key, length: (d) => d.length ?? 1 },
);
// Its title is a header over the tree rather than the tree's own: a title on the line would roll
// the last item up into it (as a setting shows its value), and take the clicks meant for the item.
let contextView!: Cladoscope<OptionNode>;
const contextTitle = document.createElement('div');
contextTitle.setAttribute('data-title', '');
const contextMenu = floatingFrame(document.body, (body) => {
  const host = document.createElement('div');
  host.style.position = 'relative';
  body.append(contextTitle, host);
  contextView = new Cladoscope<OptionNode>(host, contextTree, { label: optionLabel });
}, {
  page: focus, movable: false, resizable: false, height: 'auto', width: 200, dismiss: 'outside',
});
// What the menu is open for: an element with an options tree and a spec.
// The dial isn't on the page for now; its look stays, as the Dial spec.
type Target = Exclude<Element, 'dataset' | 'dial'>;
let menuFor: Target = 'main';

// The options editor, which Edit opens: a floating frame, movable and resizable, holding its target
// as if active while everything else dims. A row of its own settings over the options panel, which
// shows the target's options tree: Show, every setting, those changed from the element's spec (its
// local changes, what a reset undoes) or those changed from the library's defaults (the drift from
// out of the box); and Pin, at the right, keeping it open whatever focus does. Being settings, a
// click chooses them and the wheel turns them.
const editorTree = fromHierarchy<OptionNode>({
  key: 'editor', label: 'Editor', length: 0, children: [
    { key: 'editor/show', label: 'Show', length: 0, children: [{ key: 'editor/show/all', label: 'all', default: true }, { key: 'editor/show/spec', label: 'from spec' }, { key: 'editor/show/defaults', label: 'from defaults' }] },
    { key: 'editor/pin', label: 'Pin', length: 0, children: [{ key: 'editor/pin/off', label: 'off', default: true }, { key: 'editor/pin/on', label: 'on' }] },
  ],
}, { key: (d) => d.key, length: (d) => d.length ?? 1 });
// Always set to one of them: their defaults are seeded, and a choice is saved with the rest.
settings.seed(optionDefaults(editorTree));
const showing = () => String(settings.get('editor/show') ?? 'editor/show/all').slice('editor/show/'.length) as 'all' | 'spec' | 'defaults';
let showView!: Cladoscope<OptionNode>, pinView!: Cladoscope<OptionNode>, editorPane!: ReturnType<typeof panes>;
const control = (root: string, title: string) => (host: HTMLElement) => navList(host, editorTree, { memory: settings, root, title });
const gap = document.createElement('div');
const editor = floatingFrame(document.body, (body) => {
  editorPane = panes(body, {
    layout: 'column',
    children: [
      { layout: 'row', children: [
        { id: 'show', make: (host) => (showView = control('editor/show', 'Show')(host)) },
        { id: 'gap', html: gap, length: 0, size: 'fill' },
        { id: 'pin', make: (host) => (pinView = control('editor/pin', 'Pin')(host)) },
      ] },
      // Flex, with a fitted volume: it can show its tree in little room.
      { id: 'panel', length: 0, min: 140, make: (host) => (opts = navList(host, trees.main, { memory: settings, title: 'Main view' })) },
    ],
  }, { page: focus });
}, { page: focus, grip: (at) => openMenu('panel', at) });
let shown = showing();
settings.on('change', () => {
  editor.pinned = settings.get('editor/pin') === 'editor/pin/on';
  if (showing() === shown) return;
  shown = showing();
  showChanged();
});

// Config as text: the element's full options as JSON; pasting some back chooses them as its local
// changes, over the spec it has.
function copyConfig(id: Target) {
  // JSON has no -Infinity: an interest volume of "all" is written as null.
  const text = JSON.stringify(readOptions(trees[id], settings), (_, v) => (v === -Infinity ? null : v), 2);
  console.log(text);
  navigator.clipboard.writeText(text).then(() => status('config copied'), () => status('see console'));
}
function pasteConfig(id: Target) {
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
// Its local changes go; its choice of spec stays.
function resetToSpec(id: Target) {
  const choice = settings.get(`${id}/spec`);
  specBindings[id].load(choice === undefined ? [] : [[`${id}/spec`, choice]]);
  status(`${id} reset to its spec`);
}
bindOptions(page, trees.buttons, settings);
bindOptions(dataset, trees.datasetView, settings);
bindOptions(viewTools, trees.viewTools, settings);
bindOptions(labTools, trees.labTools, settings);
// The groups in step with main: the spine's is main's straight setting, both ways; the lens's,
// off, holds main's lens off over whatever its settings say, which wait for it to come back on.
const groupOn = (g: (typeof GROUPS)[number]) => settings.get(g) !== `${g}/off`;
const syncGroups = (keys: readonly NodeKey[]) => {
  const straight = settings.get('main/layout/straight') !== 'main/layout/straight/false';
  if (keys.includes('tools/lab/spine') && groupOn('tools/lab/spine') !== straight) settings.set('main/layout/straight', `main/layout/straight/${groupOn('tools/lab/spine')}`);
  else if (keys.includes('main/layout/straight') && groupOn('tools/lab/spine') !== straight) settings.set('tools/lab/spine', `tools/lab/spine/${straight ? 'on' : 'off'}`);
  if (keys.includes('tools/lab/lens') || keys.some((k) => String(k).startsWith('main/lens/'))) {
    const lens = readOptions(trees.main, settings).lens;
    if (lens) view.setOptions({ lens: groupOn('tools/lab/lens') ? lens : { ...lens, depth: 1, leaf: 1 } });
  }
};
settings.on('change', (e) => syncGroups(e.keys));
syncGroups(['tools/lab/lens']);
const panelBinding = bindOptions(opts, trees.panel, settings);
for (const v of [showView, pinView]) bindOptions(v, trees.controls, settings);
bindOptions(contextView, trees.context, settings);
for (const v of [page, dataset, viewTools, labTools, opts, showView, pinView, contextView]) focus.add(v);
page.on('activate', (e) => ACTIONS[String(pageTree.key(e.node)).slice('page/'.length) as keyof typeof ACTIONS]?.[1]());
contextView.on('activate', (e) => {
  if (!contextMenu.isOpen) return;
  const item = String(contextTree.key(e.node)).slice('context/'.length) as keyof typeof MENU_ITEMS, id = menuFor;
  // After the move that brought it there has finished with the spine.
  setTimeout(rest);
  // Editing the menu itself keeps it open, as the editor's target, until the editor closes.
  if (item === 'edit' && id === 'context') contextMenu.pinned = true;
  else contextMenu.close();
  ({ edit: () => edit(id), copy: () => copyConfig(id), paste: () => pasteConfig(id), reset: () => resetToSpec(id) })[item]?.();
});
editor.on('close', () => {
  if (!contextMenu.pinned) return;
  contextMenu.pinned = false;
  contextMenu.close();
});
let made = [recipe().shape, recipe().leaves].join();
settings.on('change', () => {
  const now = [recipe().shape, recipe().leaves].join();
  if (now === made) return;
  made = now;
  reload();
});
viewTools.on('activate', (e) => {
  const k = viewTree.key(e.node);
  if (k === 'tools/view/fitFocus') view.fitFocus();
  else if (k === 'tools/view/fitAll') view.fitAll();
});
dataset.on('activate', () => {
  seed++;
  reload();
});
// Handy from the console.
Object.assign(window, { view, opts, page, settings, focus, dataset, datasetMenu, viewTools, labTools, column, editor, editorPane, contextMenu, contextView });

// F and 0 are the page's: they fit main wherever the keyboard focus is, ahead of the element there.
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return;
  if (e.key === 'f' || e.key === 'F') view.fitFocus();
  else if (e.key === '0') view.fitAll();
  else return;
  e.preventDefault();
  e.stopPropagation();
}, { capture: true });
// Esc, once nothing else has used it (a frame closing, a pane stepping back), takes the keys back to main.
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || document.activeElement === view.canvas) return;
  e.preventDefault();
  view.canvas.focus({ preventScroll: true });
});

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
// editor's own grip opens it for the panel inside it; a right-click on the menu, for the menu.
const box = (id: string) => document.querySelector<HTMLElement>(`[data-element="${id}"]`)!;
const TARGETS: Record<Target, { label: string; el: () => HTMLElement; view: () => PageView }> = {
  main: { label: 'Main view', el: () => $('stage'), view: () => view },
  title: { label: 'Title', el: () => $('title'), view: () => title },
  buttons: { label: 'Page buttons', el: () => box('buttons'), view: () => page },
  datasetView: { label: 'Dataset', el: () => datasetMenu.box, view: () => dataset },
  viewTools: { label: 'View', el: () => box('viewTools'), view: () => viewTools },
  labTools: { label: 'Lab', el: () => box('labTools'), view: () => labTools },
  panel: { label: 'The options panel', el: () => editor.box, view: () => opts },
  context: { label: 'This menu', el: () => contextMenu.box, view: () => contextView },
  controls: { label: 'Editor controls', el: () => editor.box, view: () => showView },
};
// Its focus back at its root, so a click on any item, the last one too, moves it there and runs it;
// the spine stays on the last item, as a choice made, which a move down picks up again.
function rest() {
  contextView.focusOn(contextTree.root);
}
function openMenu(id: Target, at: { x: number; y: number }) {
  const t = TARGETS[id];
  menuFor = id;
  contextTitle.textContent = t.label;
  rest();
  contextMenu.open(t.el(), { view: t.view(), at });
}
function showChanged() {
  const t = trees[menuFor];
  const show = showing(), changed = show === 'spec'
    ? specBindings[menuFor].changes().map(([k]) => k)
    : [...Array(t.size).keys()].map((i) => t.key(i)).filter((k) => settings.get(k) !== undefined && settings.get(k) !== (libraryDefaults.get(k) ?? specBindings[menuFor].base().get(k)));
  opts.setOptions({ simplify: show === 'all' ? {} : { prune: pruneSettings(t, changed) } });
  editorPane.layout();
}
function edit(id: Target) {
  const t = TARGETS[id];
  opts.setTree(trees[id], { memory: settings });
  opts.setOptions({ title: t.label });
  panelBinding.apply();
  showChanged();
  editor.open(t.el(), { view: t.view() });
  // Its minimum follows its tree.
  editorPane.layout();
}
// The data view's menu is behind its grip, its right-click kept for the data; the controls' is a
// right-click away, with no handle, for whoever looks for it.
grip($('stage'), { open: (at) => openMenu('main', at), rightClick: false });
for (const id of ['title', 'buttons', 'datasetView', 'viewTools', 'labTools', 'context'] as const) grip(TARGETS[id].el(), { open: (at) => openMenu(id, at), handle: false });
for (const id of ['show', 'pin']) grip(box(id), { open: (at) => openMenu('controls', at), handle: false });

view.canvas.focus();
