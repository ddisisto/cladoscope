// Bare demo for the view, built on the public API.
import { Cladoscope, Memory, optionDefaults, optionsTree, readOptions, type CladoscopeOptions, type OptionNode } from '../src/index.js';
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

// The main view's options, as a tree with its own memory: the demo's defaults first, then the library's.
const optTree = optionsTree('main');
const settings = new Memory();
settings.seed([
  ['main/navigation/wheel', 'main/navigation/wheel/navigate'],
  ['main/lens/shape', 'main/lens/shape/smooth'],
]);
settings.seed(optionDefaults(optTree));

const first = newTree();
const chosen = () => readOptions<GenNode>(optTree, settings, { depth: view.tree.maxDistance });
let applied: Partial<CladoscopeOptions<GenNode>> = readOptions(optTree, settings, { depth: first.maxDistance });
const view = new Cladoscope<GenNode>($('stage'), first, { label: (i) => 'n' + i, memory: memory(), ...applied });
// Apply only what changed, so a new bend doesn't also rebuild for the sibling order.
const apply = () => {
  const next = chosen(), diff: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(next)) if (JSON.stringify(v) !== JSON.stringify(applied[k as keyof typeof applied])) diff[k] = v;
  applied = next;
  if (Object.keys(diff).length) view.setOptions(diff as Partial<CladoscopeOptions<GenNode>>);
  readout();
};
settings.on('change', apply);

// The options view: the same tree as a menu, in insertion order. Fork names run along their branches,
// and a lens along the leaves opens up the focused group.
const optLabel = (i: number, t: { datum(i: number): OptionNode | undefined }) => t.datum(i)?.label ?? '';
const opts = new Cladoscope<OptionNode>($('opts'), optTree, {
  memory: settings,
  order: 'insertion',
  orientation: 'right',
  wheel: 'navigate',
  colourClades: false,
  label: optLabel,
  branchLabel: (i, t) => (t.isLeaf(i) ? null : optLabel(i, t)),
  draw: { axis: false, cut: false },
  lens: { leaf: 6, shape: 'clade' },
});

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
Object.assign(window, { view, opts, settings });
view.on('change', readout);
view.on('hover', (e) => ($('r-hover').textContent = e.node < 0 ? '–' : `n${e.node} at ${e.at.toFixed(3)}`));
readout();

const reload = () => {
  view.setTree(newTree(), { memory: memory() });
  twin?.setTree(view.tree, { memory: memory() });
  // Settings measured in tree distance follow the new tree's depth.
  apply();
};
// A second view of the same tree and memory: each keeps its own focus, and follows the other's choices.
let twin: Cladoscope<GenNode> | null = null;
$('twinOn').addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked;
  $('twin').hidden = !on;
  twin?.destroy();
  twin = on ? new Cladoscope<GenNode>($('twin'), view.tree, { label: (i) => 'n' + i, wheel: 'navigate', memory: view.navigator.memory }) : null;
  Object.assign(window, { twin });
  $<HTMLButtonElement>('twinRoot').disabled = !on;
});
// Root the twin at the main view's focus (its fork, from a terminal), or back at the whole tree.
$('twinRoot').addEventListener('click', () => {
  if (!twin) return;
  const s = view.simplified, f = view.focus, root = s.terminal[f] && s.effParent[f]! >= 0 ? s.effParent[f]! : f;
  twin.setOptions({ root: root === s.root || root === twin.simplified.root ? undefined : root });
});
$('shape').addEventListener('change', reload);
$('size').addEventListener('change', reload);
$('reseed').addEventListener('click', () => {
  seed++;
  reload();
});

// The bend dial: the bend setting alone, as a subtree view of the options tree sharing its memory.
// It parks at the setting while idle, so it follows choices made elsewhere, and steps between
// values directly while the pointer or keyboard is on it.
const dial = new Cladoscope<OptionNode>($('dial'), optTree, {
  memory: settings,
  root: optTree.indexOf('main/layout/bend'),
  order: 'insertion',
  orientation: 'right',
  wheel: 'navigate',
  wrap: true,
  spineWidth: 30,
  colourClades: false,
  draw: { axis: false, cut: false, markers: false, tipLabels: false, margins: false },
  branchLabel: optLabel,
  duration: 260,
});
Object.assign(window, { dialView: dial });
const engage = () => dial.focus === dial.simplified.root && dial.focusOn(dial.spine);
dial.canvas.addEventListener('pointerenter', engage);
dial.canvas.addEventListener('focus', engage);
dial.canvas.addEventListener('pointerleave', () => document.activeElement !== dial.canvas && dial.move('root'));
dial.canvas.addEventListener('blur', () => dial.move('root'));

$('branchLabels').addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked;
  view.setOptions(on ? { branchLabel: (i) => 'n' + i } : { branchLabel: () => null });
});
$('fitFocus').addEventListener('click', () => view.fitFocus());
$('fitAll').addEventListener('click', () => view.fitAll());

view.canvas.focus();
