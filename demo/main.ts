// Bare demo for the view, built on the public API.
import { Cladoscope, Memory, fromHierarchy, type CladoscopeOptions, type NodeKey, type Tree } from '../src/index.js';
import { bindOptions, dial as makeDial, navList, optionDefaults, optionLabel, optionsTree, type OptionNode } from '../src/ui/index.js';
import { DEFAULTS } from './defaults.js';
import { generate, type GenNode, type Shape } from '../test/fixtures/generators.js';

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
let seed = 7;

const newTree = () => generate($<HTMLSelectElement>('shape').value as Shape, +$<HTMLSelectElement>('size').value, seed);
// One memory per generated tree, so going back to a shape, size and seed finds the spine where it was left.
const memories = new Map<string, Memory>();
const memory = () => {
  const id = [$<HTMLSelectElement>('shape').value, $<HTMLSelectElement>('size').value, seed].join();
  if (!memories.has(id)) memories.set(id, new Memory());
  return memories.get(id)!;
};

// Every element's settings live in one memory, under its own prefix: the main view, the options
// panel and the bend dial. The demo's defaults are seeded first, then the library's, then what was
// saved last time is applied over them.
const elements = ['main', 'panel', 'dial'] as const;
type Element = (typeof elements)[number];
const trees = Object.fromEntries(elements.map((id) => [id, optionsTree(id)])) as Record<Element, Tree<OptionNode>>;
const libraryDefaults = new Map(elements.flatMap((id) => optionDefaults(trees[id])));
const defaultsFor = (id: Element): [NodeKey, NodeKey][] => {
  const m = new Map(optionDefaults(trees[id]));
  for (const [k, v] of DEFAULTS) if (k.startsWith(id + '/')) m.set(k, v);
  return [...m];
};
const settings = new Memory();
for (const id of elements) settings.seed(defaultsFor(id));
const STORE = 'cladoscope-demo-settings';
try {
  const saved = localStorage.getItem(STORE);
  if (saved) settings.restore(JSON.parse(saved) as [NodeKey, NodeKey][]);
} catch {
  // No storage, or something unreadable in it: start from the defaults.
}
settings.on('change', () => {
  try {
    localStorage.setItem(STORE, JSON.stringify(settings.snapshot()));
  } catch {
    // Settings just won't survive a reload.
  }
});
// Other tabs of the demo share the settings, so one tab never saves over another's changes.
window.addEventListener('storage', (e) => {
  if (e.key !== STORE || !e.newValue) return;
  try {
    settings.restore(JSON.parse(e.newValue) as [NodeKey, NodeKey][]);
  } catch {
    // Unreadable: keep this tab's settings.
  }
});

const view = new Cladoscope<GenNode>($('stage'), newTree(), { label: (i) => 'n' + i, memory: memory() });
const mainBinding = bindOptions(view, trees.main, settings);
settings.on('change', () => readout());

// The options panel shows any element's options tree, itself included, as a menu. Fork names run
// along their branches. Its own look comes from its own settings, under `panel/`.
const opts = navList($('opts'), trees.main, settings);
const panelBinding = bindOptions(opts, trees.panel, settings);
$('panelFor').addEventListener('change', (e) => {
  opts.setTree(trees[(e.target as HTMLSelectElement).value as Element], { memory: settings });
  panelBinding.apply();
});

const reset = (ids: readonly Element[]) => {
  settings.restore(ids.flatMap(defaultsFor));
  status(ids.length > 1 ? 'all reset' : `${ids[0]} reset`);
};
// An escape that doesn't depend on the panel, in case its settings make it unusable.
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.key === 'Backspace') {
    e.preventDefault();
    reset(['panel']);
  }
});
// Every setting that differs from the library's default, as the contents of demo/defaults.ts.
const DEFAULTS_HEAD = [
  "// The demo's own defaults, seeded over the library's: [setting key, chosen value key] pairs, one",
  '// prefix per element. "Copy defaults" in the demo puts this file, for the current settings, on',
  '// the clipboard.',
  '',
].join('\n');
function copyDefaults() {
  const rows: string[] = [];
  for (const id of elements) {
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
// Controls that live on the page: buttons at their natural size, still, with nothing but the tree drawn.
const PAGE_CONTROL: CladoscopeOptions<OptionNode> = {
  label: optionLabel, order: 'insertion', size: 'natural', anchor: 'still', follow: false, pan: false,
  activate: true, draw: { axis: false, cut: false, markers: false, weight: 2 },
};
const page = new Cladoscope<OptionNode>($('page'), pageTree, { ...PAGE_CONTROL, orientation: 'down' });
page.on('activate', (e) => ACTIONS[String(pageTree.key(e.node)).slice('page/'.length) as keyof typeof ACTIONS]?.[1]());
let statusTimer = 0;
function status(text: string) {
  $('settingsV').textContent = text;
  clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => ($('settingsV').textContent = ''), 2500);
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
// Handy from the console.
Object.assign(window, { view, opts, page, settings });
view.on('change', readout);
view.on('hover', (e) => ($('r-hover').textContent = e.node < 0 ? '–' : `n${e.node} at ${e.at.toFixed(3)}`));
readout();

const reload = () => {
  view.setTree(newTree(), { memory: memory() });
  // Settings measured in tree distance follow the new tree's depth.
  mainBinding.apply();
  readout();
};
$('shape').addEventListener('change', reload);
$('size').addEventListener('change', reload);
$('reseed').addEventListener('click', () => {
  seed++;
  reload();
});

// The bend dial: the main view's bend setting alone, turning under its window (see `dial`). Its own
// look comes from its settings, under `dial/`.
const dial = makeDial($('dialWindow'), trees.main, 'main/layout/bend', settings, { duration: 260 });
bindOptions(dial.view, trees.dial, settings);
Object.assign(window, { dialView: dial.view });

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
const title = new Cladoscope<OptionNode>($('title'), titleTree, { ...PAGE_CONTROL, orientation: 'right' });
title.canvas.setAttribute('aria-label', 'Cladoscope: show or hide the column');
title.on('activate', () => showColumn(app.classList.contains('collapsed')));

view.canvas.focus();
