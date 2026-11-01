// A sample page for panes: columns of views at different lengths, each column a pane with its own
// volume, in a frame of any size, to browse and adjust one value at a time. Nothing is saved.
import { Cladoscope, Memory, type CladoscopeOptions } from '../src/index.js';
import { Page, navList, optionDefaults, optionsTree, panes, type OptionNode, type Pane, type PaneNode, type Panes } from '../src/ui/index.js';

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const page = new Page();

// Every view is a menu of one group of its own options tree, as the demo's panel is, its volume
// floor low enough that values show when there's room: natural heights differ by length.
const MENU: CladoscopeOptions<OptionNode> = {
  orientation: 'right', size: 'natural', order: 'insertion', anchor: 'still', follow: false, pan: false,
  midBranch: true, nearest: true, wheel: 'navigate', interest: { volume: -12, fit: true },
  lens: { depth: 1.5, leaf: 1.25, centre: 'pointer' }, draw: { axis: false, markers: false, cut: false, weight: 2 },
};
let made = 0;
const menu = (group: string, length: number): PaneNode => {
  const id = `${group}${++made}`, tree = optionsTree(id), memory = new Memory();
  memory.seed(optionDefaults(tree));
  const root = group === 'all' ? tree.root : tree.indexOf(`${id}/${group}`);
  const title = `${group} · ${lengthLabel(length)}`;
  return { id, length, make: (host) => navList(host, tree, memory, { ...MENU, root, title }) };
};
const note = (id: string, length: number, text: string): PaneNode => {
  const html = document.createElement('div');
  html.className = 'note';
  html.textContent = text;
  return { id, title: `note · ${lengthLabel(length)}`, length, html };
};
function lengthLabel(l: number): string {
  if (l === 0) return 'flex';
  const e = Math.log2(l);
  return Number.isInteger(e) ? (e >= 0 ? String(l) : `1/${1 / l}`) : `2^${+e.toFixed(2)}`;
}

// The combinations: each column a pane, its volume from its slider.
const COLUMNS: [string, () => PaneNode[]][] = [
  ['All at 1', () => [menu('layout', 1), menu('camera', 1), menu('navigation', 1)]],
  ['1, 1/2, 1/4', () => [menu('layout', 1), menu('camera', 1 / 2), menu('navigation', 1 / 4)]],
  ['Control, item, flex', () => [menu('layout', 2 ** -3), menu('camera', 1), menu('all', 0)]],
  ['Panes inside', () => [
    { layout: 'column', length: 2, children: [menu('lens', 1 / 2), menu('interest', 1 / 2)] },
    note('note', 1 / 2, 'An HTML element shows in full: its length orders folding and sizes its title.'),
    menu('draw', 1 / 4),
  ]],
];
const volumes = COLUMNS.map(() => 0);
const volumeBox = $('volumes');
COLUMNS.forEach(([name], i) => {
  const l = document.createElement('label'), input = document.createElement('input'), out = document.createElement('output');
  Object.assign(input, { type: 'range', min: '-18', max: '18', step: '3', value: '0' });
  l.append(`${name} volume`, input, out);
  const show = () => (out.textContent = `${volumes[i]} dB`);
  input.addEventListener('input', () => {
    volumes[i] = +input.value;
    show();
    build();
  });
  show();
  volumeBox.append(l);
});

const frame = $('frame');
let built: Panes | undefined, ids: string[] = [], removers: (() => void)[] = [];
function build(): void {
  built?.destroy();
  for (const off of removers) off();
  removers = [];
  made = 0;
  const columns: Pane[] = COLUMNS.map(([name, kids], i) => ({ layout: 'column', size: 'fill', volume: volumes[i]!, children: [{ id: `h${i}`, html: heading(name), length: 1 }, ...kids()] }));
  const root: Pane = { layout: 'row', children: columns };
  ids = [];
  const collect = (n: PaneNode) => ('children' in n ? n.children.forEach(collect) : ids.push(n.id));
  collect(root);
  built = panes(frame, root, { page });
  for (const id of ids) {
    const v = built.view(id);
    if (v) removers.push(page.add(v as Cladoscope<OptionNode>));
  }
}
function heading(text: string): HTMLElement {
  const h = document.createElement('div');
  h.className = 'heading';
  h.textContent = text;
  return h;
}

// The frame's size, from the sliders, starting at the window's.
$<HTMLInputElement>('w').value = String(Math.max(400, window.innerWidth - 40));
$<HTMLInputElement>('h').value = String(Math.max(150, window.innerHeight - 130));
const size = () => {
  frame.style.width = `${$<HTMLInputElement>('w').value}px`;
  frame.style.height = `${$<HTMLInputElement>('h').value}px`;
  $('wOut').textContent = $<HTMLInputElement>('w').value;
  $('hOut').textContent = $<HTMLInputElement>('h').value;
};
for (const id of ['w', 'h']) $(id).addEventListener('input', size);
size();
build();

// What each element is doing, for reading off as values change.
const readout = $<HTMLTableElement>('readout');
setInterval(() => {
  const rows = ids.filter((id) => !id.startsWith('h')).map((id) => {
    const box = frame.querySelector<HTMLElement>(`[data-element="${id}"]`), v = built?.view(id);
    return `<tr><td>${id}</td><td>${box?.dataset.state ?? ''}</td><td>${box?.offsetHeight ?? ''}</td><td>${v?.naturalHeight ?? ''}</td><td>${built?.growth(id) ?? 0}</td></tr>`;
  });
  readout.innerHTML = `<tr><th>element</th><th>state</th><th>height</th><th>natural</th><th>growth</th></tr>${rows.join('')}`;
}, 300);
Object.assign(window, { built: () => built, page });
