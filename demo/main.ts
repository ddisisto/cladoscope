// Bare demo for the view, built on the public API. Keyboard handling lives here until the library has its own.
import { Cladoscope, pruneShort, type Anchor, type Direction, type Orientation, type SiblingOrder, type SidewaysMode, type SimplifyOptions } from '../src/index.js';
import { generate, type GenNode, type Shape } from '../test/fixtures/generators.js';

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const stage = $('stage');
let seed = 7;

const newTree = () => generate($<HTMLSelectElement>('shape').value as Shape, +$<HTMLSelectElement>('size').value, seed);
const view = new Cladoscope<GenNode>(stage, newTree(), { label: (i) => 'n' + i });

// Sliders are quadratic so the fine end has more travel; the maximum is half the tree's depth.
const sliderLen = (id: string) => 0.5 * Math.pow(+$<HTMLInputElement>(id).value / 200, 2) * view.tree.maxDistance;
const fmt = (v: number) => v.toFixed(3);

function simplifyOptions(): SimplifyOptions {
  const cut = sliderLen('cut'), comb = sliderLen('comb'), t = view.tree;
  $('cutV').textContent = cut > 0 ? fmt(cut) : 'off';
  $('combV').textContent = comb > 0 ? fmt(comb) : 'off';
  return {
    ...(cut > 0 ? { prune: pruneShort(t, cut) } : {}),
    ...(comb > 0 ? { autoCombs: { window: comb, mode: $<HTMLSelectElement>('win').value as 'anchored' | 'grid' } } : {}),
  };
}

function readout() {
  const s = view.simplified, t = view.tree, nav = view.navigator, f = nav.focus;
  if (f < 0) return;
  $('r-focus').textContent = 'n' + f;
  const kind = s.terminal[f] ? (t.isLeaf(f) ? 'leaf' : `terminal · ${s.hiddenLeaves(f)} hidden`) : `fork · ${s.termCount(f)} tips`;
  $('r-kind').textContent = kind + (s.combAt(f) ? ' · comb' : '') + (nav.midBranch ? ' · mid-branch' : '');
  $('r-d').textContent = fmt(nav.focusDistance);
  $('r-spine').textContent = 'n' + nav.spine;
  $('r-simp').textContent = s.visibleLeafCount < t.leafCount(t.root) || s.combs.length ? `${t.leafCount(t.root) - s.visibleLeafCount} leaves trimmed · ${s.combs.length} combs` : 'off';
}
view.on('change', readout);
readout();

const resim = () => {
  view.setOptions({ simplify: simplifyOptions() });
  readout();
};
$('cut').addEventListener('input', resim);
$('comb').addEventListener('input', resim);
$('win').addEventListener('change', resim);
const reload = () => {
  view.setTree(newTree());
  view.setOptions({ simplify: simplifyOptions() });
  readout();
};
$('shape').addEventListener('change', reload);
$('size').addEventListener('change', reload);
$('reseed').addEventListener('click', () => {
  seed++;
  reload();
});
$('order').addEventListener('change', (e) => view.setOptions({ order: (e.target as HTMLSelectElement).value as SiblingOrder<GenNode> }));
$('orient').addEventListener('change', (e) => view.setOptions({ orientation: (e.target as HTMLSelectElement).value as Orientation }));
$('side').addEventListener('change', (e) => view.setOptions({ sideways: (e.target as HTMLSelectElement).value as SidewaysMode }));
$('bend').addEventListener('input', (e) => {
  const b = +(e.target as HTMLInputElement).value / 100;
  $('bendV').textContent = b.toFixed(2);
  view.setOptions({ bend: b });
});
$('anchor').addEventListener('change', (e) => view.setOptions({ anchor: (e.target as HTMLSelectElement).value as Anchor }));
$('spineAt').addEventListener('input', (e) => {
  const v = +(e.target as HTMLInputElement).value / 100;
  $('spineAtV').textContent = v.toFixed(2);
  view.setOptions({ spineAt: v });
});
$('fitFocus').addEventListener('click', () => view.fitFocus());
$('fitAll').addEventListener('click', () => view.fitAll());

// Arrow keys follow the orientation: along the depth axis is parent/child, across it is sideways.
const keymap: Record<Orientation, Record<string, Direction>> = {
  down: { ArrowUp: 'parent', ArrowDown: 'child', ArrowLeft: 'prev', ArrowRight: 'next' },
  up: { ArrowDown: 'parent', ArrowUp: 'child', ArrowLeft: 'prev', ArrowRight: 'next' },
  right: { ArrowLeft: 'parent', ArrowRight: 'child', ArrowUp: 'prev', ArrowDown: 'next' },
  left: { ArrowRight: 'parent', ArrowLeft: 'child', ArrowUp: 'prev', ArrowDown: 'next' },
};
stage.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const dir = keymap[view.options.orientation ?? 'down'][e.key];
  if (dir) view.move(dir);
  else if (e.key === 'Home') view.move('root');
  else if (e.key === 'f' || e.key === 'F') view.fitFocus();
  else if (e.key === '0') view.fitAll();
  else return;
  e.preventDefault();
});
stage.focus();
