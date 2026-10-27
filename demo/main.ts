// Bare demo for the view, built on the public API.
import { Cladoscope, Memory, fromHierarchy, pruneShort, type Orientation, type SiblingOrder, type SidewaysMode, type SimplifyOptions } from '../src/index.js';
import { generate, type GenNode, type Shape } from '../test/fixtures/generators.js';

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const stage = $('stage');
let seed = 7;

const newTree = () => generate($<HTMLSelectElement>('shape').value as Shape, +$<HTMLSelectElement>('size').value, seed);
// One memory per generated tree, so going back to a shape, size and seed finds the spine where it was left.
const memories = new Map<string, Memory>();
const memory = () => {
  const id = [$<HTMLSelectElement>('shape').value, $<HTMLSelectElement>('size').value, seed].join();
  if (!memories.has(id)) memories.set(id, new Memory());
  return memories.get(id)!;
};
const view = new Cladoscope<GenNode>(stage, newTree(), { label: (i) => 'n' + i, wheel: 'navigate', memory: memory() });

// Sliders are quadratic so the fine end has more travel; the maximum is half the tree's depth.
const sliderLen = (id: string) => 0.5 * Math.pow(+$<HTMLInputElement>(id).value / 200, 2) * view.tree.maxDistance;
const fmt = (v: number) => v.toFixed(3);

function simplifyOptions(): SimplifyOptions {
  const cut = sliderLen('cut'), t = view.tree;
  $('cutV').textContent = cut > 0 ? fmt(cut) : 'off';
  return {
    ...(cut > 0 ? { prune: pruneShort(t, cut) } : {}),
  };
}

function readout() {
  const s = view.simplified, t = view.tree, nav = view.navigator, f = nav.focus;
  if (f < 0) return;
  $('r-focus').textContent = 'n' + f;
  const kind = s.terminal[f] ? (t.isLeaf(f) ? 'leaf' : `terminal · ${s.hiddenLeaves(f)} hidden`) : `fork · ${s.termCount(f)} tips`;
  $('r-kind').textContent = kind + (s.combAt(f) ? ' · snapped' : '') + (nav.midBranch ? ' · mid-branch' : '');
  $('r-d').textContent = fmt(nav.focusDistance);
  $('r-spine').textContent = 'n' + nav.spine;
  $('r-simp').textContent = s.visibleLeafCount < t.leafCount(t.root) || s.combs.length ? `${t.leafCount(t.root) - s.visibleLeafCount} leaves trimmed · ${s.combs.reduce((a, c) => a + c.absorbed.length, 0)} forks folded` : 'off';
}
// Handy from the console.
(window as unknown as { view: typeof view }).view = view;
view.on('change', readout);
view.on('hover', (e) => ($('r-hover').textContent = e.node < 0 ? '–' : `n${e.node} at ${fmt(e.at)}`));
readout();

const resim = () => {
  view.setOptions({ simplify: simplifyOptions() });
  readout();
};
$('cut').addEventListener('input', resim);
// Grid spacing runs up to the full depth: one grid cell over the whole tree folds every fork into the root.
const gridSpacing = () => Math.pow(+$<HTMLInputElement>('grid').value / 200, 2) * view.tree.maxDistance;
const regrid = () => {
  const g = gridSpacing();
  $('gridV').textContent = g > 0 ? fmt(g) : 'auto';
  view.setOptions({ grid: g, snap: $<HTMLInputElement>('snap').checked });
  readout();
};
$('grid').addEventListener('input', regrid);
$('snap').addEventListener('change', regrid);
const reload = () => {
  view.setTree(newTree(), { memory: memory() });
  twin?.setTree(view.tree, { memory: memory() });
  $('gridV').textContent = gridSpacing() > 0 ? fmt(gridSpacing()) : 'auto';
  view.setOptions({ simplify: simplifyOptions(), grid: gridSpacing(), snap: $<HTMLInputElement>('snap').checked });
  readout();
};
// A second view of the same tree and memory: each keeps its own focus, and follows the other's choices.
let twin: Cladoscope<GenNode> | null = null;
$('twinOn').addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked;
  $('twin').hidden = !on;
  twin?.destroy();
  twin = on ? new Cladoscope<GenNode>($('twin'), view.tree, { label: (i) => 'n' + i, wheel: 'navigate', memory: view.navigator.memory }) : null;
  (window as unknown as { twin: typeof twin }).twin = twin;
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
$('order').addEventListener('change', (e) => view.setOptions({ order: (e.target as HTMLSelectElement).value as SiblingOrder<GenNode> }));
$('orient').addEventListener('change', (e) => view.setOptions({ orientation: (e.target as HTMLSelectElement).value as Orientation }));
$('wrap').addEventListener('change', (e) => view.setOptions({ wrap: (e.target as HTMLInputElement).checked }));
$('mid').addEventListener('change', (e) => view.setOptions({ midBranch: (e.target as HTMLInputElement).checked }));
$('side').addEventListener('change', (e) => view.setOptions({ sideways: (e.target as HTMLSelectElement).value as SidewaysMode }));
$('bend').addEventListener('input', (e) => {
  const b = +(e.target as HTMLInputElement).value / 100;
  $('bendV').textContent = b.toFixed(2);
  view.setOptions({ bend: b });
  // Keep the dial on the nearest of its values.
  const near = BENDS.reduce((m, v) => (Math.abs(+v - b) < Math.abs(+m - b) ? v : m));
  following = true;
  dial.focusOn(dialTree.indexOf(near));
  following = false;
});

// The bend dial: a root with five branches of length 1, one per value. Turning the wheel over it
// steps sideways; the chosen value is the spine, shown in the band.
const BENDS = ['0', '0.25', '0.5', '0.75', '1'];
const dialTree = fromHierarchy<{ v?: string; children?: { v: string }[] }>({ children: BENDS.map((v) => ({ v })) }, { key: (d) => d.v ?? 'root' });
const dial = new Cladoscope($('dial'), dialTree, {
  orientation: 'right',
  wheel: 'navigate',
  wrap: true,
  spineWidth: 30,
  colourClades: false,
  draw: { axis: false, cut: false, markers: false, tipLabels: false, margins: false },
  branchLabel: (i, t) => String(t.key(i)),
  duration: 260,
});
dial.focusOn(dialTree.indexOf('0'));
// Set while the dial follows the slider, so it doesn't set the bend back.
let following = false;
dial.on('spinechange', ({ spine }) => {
  if (following) return;
  const b = +String(dialTree.key(spine));
  $<HTMLInputElement>('bend').value = String(b * 100);
  $('bendV').textContent = b.toFixed(2);
  view.setOptions({ bend: b });
});
$('anchor').addEventListener('change', (e) => {
  const v = (e.target as HTMLSelectElement).value;
  view.setOptions({ anchor: v === 'free' || v === 'still' ? v : 'spine', panAcross: v === 'spine-pan' });
});
$('spineAt').addEventListener('input', (e) => {
  const v = +(e.target as HTMLInputElement).value / 100;
  $('spineAtV').textContent = v.toFixed(2);
  view.setOptions({ spineAt: v });
});
$('wheel').addEventListener('change', (e) => view.setOptions({ wheel: (e.target as HTMLSelectElement).value as 'scroll' | 'navigate' }));
// Lens strength: off at 0, about ×3 a third of the way, ×1000 at the end.
const magnification = (id: string) => {
  const v = +$<HTMLInputElement>(id).value / 100, m = v > 0 ? Math.pow(1000, Math.pow(v, 1.5)) : 1;
  $(id + 'V').textContent = m > 1 ? '×' + (m < 10 ? m.toFixed(1) : Math.round(m)) : 'off';
  return m;
};
const relens = () => {
  const shape = $<HTMLSelectElement>('lensShape').value;
  view.setOptions({
    lens: { shape: shape === 'clade' ? 'clade' : 'smooth', centre: shape === 'pointer' ? 'pointer' : 'focus', depth: magnification('lensDepth'), leaf: magnification('lensLeaf') },
  });
};
for (const id of ['lensShape', 'lensDepth', 'lensLeaf']) $(id).addEventListener('input', relens);
$('trace').addEventListener('change', (e) => view.setOptions({ trace: (e.target as HTMLInputElement).checked }));
$('spineWidth').addEventListener('input', (e) => {
  const w = +(e.target as HTMLInputElement).value;
  $('spineWidthV').textContent = w ? w + 'px' : 'line';
  view.setOptions({ spineWidth: w });
});
$('branchLabels').addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked;
  view.setOptions(on ? { branchLabel: (i) => 'n' + i } : { branchLabel: () => null });
});
$('drawMode').addEventListener('change', (e) => {
  const m = (e.target as HTMLSelectElement).value;
  view.setOptions({ draw: { lines: m === 'boxes' ? 'none' : m === 'gutter' ? 'gutter' : 'branches', lanes: m === 'lines' ? 'none' : m === 'outline' ? 'outline' : 'fill' } });
});
$('fitFocus').addEventListener('click', () => view.fitFocus());
$('fitAll').addEventListener('click', () => view.fitAll());

view.canvas.focus();
