// Bare demo for the view, built on the public API.
import { Cladoscope, Memory, bindOptions, optionDefaults, optionsTree, type NodeKey, type OptionNode, type Tree } from '../src/index.js';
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
const optLabel = (i: number, t: Tree<OptionNode>) => t.datum(i)?.label ?? '';
const opts = new Cladoscope<OptionNode>($('opts'), trees.main, {
  memory: settings,
  label: optLabel,
  branchLabel: (i, t) => (t.isLeaf(i) ? null : optLabel(i, t)),
});
const panelBinding = bindOptions(opts, trees.panel, settings);
$('panelFor').addEventListener('change', (e) => {
  opts.setTree(trees[(e.target as HTMLSelectElement).value as Element], { memory: settings });
  panelBinding.apply();
});

// Escapes that don't depend on the panel, in case its settings make it unusable.
const reset = (ids: readonly Element[]) => {
  settings.restore(ids.flatMap(defaultsFor));
  status(ids.length > 1 ? 'all reset' : `${ids[0]} reset`);
};
$('resetPanel').addEventListener('click', () => reset(['panel']));
$('resetAll').addEventListener('click', () => reset(elements));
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
$('copyDefaults').addEventListener('click', () => {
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
});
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
Object.assign(window, { view, opts, settings });
view.on('change', readout);
view.on('hover', (e) => ($('r-hover').textContent = e.node < 0 ? '–' : `n${e.node} at ${e.at.toFixed(3)}`));
readout();

const reload = () => {
  view.setTree(newTree(), { memory: memory() });
  twin?.setTree(view.tree, { memory: memory() });
  // Settings measured in tree distance follow the new tree's depth.
  mainBinding.apply();
  readout();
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

// The bend dial: the main view's bend setting alone, as a subtree view of its options tree. Its own
// look comes from its settings, under `dial/`.
// It parks at the setting while idle, so it follows choices made elsewhere, and steps between
// values directly while the pointer or keyboard is on it. It takes up again at the depth along the
// value's branch it was left at (just past the fork at first, where every value crosses), so the
// wheel keeps the last click's granularity, and a depth lens stays where it was.
const dial = new Cladoscope<OptionNode>($('dial'), trees.main, {
  memory: settings,
  root: trees.main.indexOf('main/layout/bend'),
  branchLabel: optLabel,
  duration: 260,
});
bindOptions(dial, trees.dial, settings);
Object.assign(window, { dialView: dial });
let dialAt = -1;
const engage = () => {
  const s = dial.simplified, sp = dial.spine;
  if (dial.focus !== s.root || sp < 0) return;
  const lo = s.y[s.effParent[sp]!]!, hi = s.y[sp]!;
  const at = dialAt > lo ? Math.min(dialAt, hi) : lo + (hi - lo) * 1e-6;
  dial.focusOn(sp, { at });
};
const park = () => {
  if (dial.focus !== dial.simplified.root) dialAt = dial.navigator.focusDistance;
  dial.move('root');
};
dial.canvas.addEventListener('pointerenter', engage);
dial.canvas.addEventListener('focus', engage);
dial.canvas.addEventListener('pointerleave', () => document.activeElement !== dial.canvas && park());
dial.canvas.addEventListener('blur', park);

// While the value moves, the whole dial shows round its window for a moment: a copy of the view's
// pixels, laid exactly over it, so nothing moves relative to the pointer, and never hit itself.
const reflection = $<HTMLCanvasElement>('dialReflection');
let reflectUntil = 0, reflecting = false;
const reflect = () => {
  const src = dial.canvas, ctx = reflection.getContext('2d');
  if (reflection.width !== src.width || reflection.height !== src.height) [reflection.width, reflection.height] = [src.width, src.height];
  ctx?.clearRect(0, 0, reflection.width, reflection.height);
  ctx?.drawImage(src, 0, 0);
  const now = performance.now();
  if (now > reflectUntil) reflection.classList.remove('on');
  // Keep copying through the fade.
  if (now < reflectUntil + 400) requestAnimationFrame(reflect);
  else reflecting = false;
};
dial.on('spinechange', () => {
  reflectUntil = performance.now() + 700;
  reflection.classList.add('on');
  if (!reflecting) {
    reflecting = true;
    requestAnimationFrame(reflect);
  }
});

$('branchLabels').addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked;
  view.setOptions(on ? { branchLabel: (i) => 'n' + i } : { branchLabel: () => null });
});
$('fitFocus').addEventListener('click', () => view.fitFocus());
$('fitAll').addEventListener('click', () => view.fitAll());

view.canvas.focus();
