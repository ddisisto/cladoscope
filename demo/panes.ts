// A sample page for panes: columns of elements of every kind at different lengths, each column a
// pane with its own volume, in a frame of any size, to browse and adjust one value at a time, and to
// see titles and stems side by side as length sets them. Nothing is saved.
import { Cladoscope, Memory, fromHierarchy, fromNewick, type CladoscopeOptions, type NewickNode, type Tree } from '../src/index.js';
import { Page, dial, navList, optionDefaults, optionsTree, panes, type HtmlElement, type OptionNode, type Pane, type PaneNode, type Panes } from '../src/ui/index.js';

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const page = new Page();

// Every menu is one group of its own options tree, as the demo's panel is, its volume floor low
// enough that values show when there's room: natural heights differ by length. A group's root keeps
// its own branch as its stem; the whole tree's is unstemmed.
const MENU: CladoscopeOptions<OptionNode> = {
  orientation: 'right', size: 'natural', order: 'insertion', anchor: 'still', follow: false, pan: false,
  midBranch: true, nearest: true, wheel: 'navigate', interest: { volume: -12, fit: true },
  lens: { depth: 1.5, leaf: 1.25, centre: 'pointer' }, draw: { axis: false, markers: false, cut: false, weight: 2 },
};
// The demo's dial look (its entries in defaults.ts).
const DIAL = {
  orientation: 'right', bend: 0.25, depthAxis: 'log', order: 'insertion', follow: false, pan: false, panAcross: true,
  midBranch: true, trace: false, wheel: 'navigate', nearest: true, lens: { depth: 1.25, leaf: 1.25, shape: 'smooth', centre: 'pointer' },
  interest: { volume: -21 }, draw: { reach: 'tip', axis: false, markers: false, weight: 2, margins: 'squash' }, trails: 125, duration: 260,
} satisfies CladoscopeOptions<OptionNode>;
// Data: a strip at its natural size, opening rightwards from a written stem.
const DATA: CladoscopeOptions<NewickNode> = {
  orientation: 'right', size: 'natural', anchor: 'still', follow: false, pan: false, nearest: true, wheel: 'navigate',
  label: (i, t) => t.datum(i)?.name ?? '', branchLabel: (i, t) => (t.isLeaf(i) ? null : t.datum(i)?.name ?? null),
  draw: { axis: false, markers: false },
};
const APES = '((((Human:6,Chimpanzee:6)Hominini:2,Gorilla:8)Homininae:6,Orangutan:14)Hominidae:4,(Gibbon:12,Siamang:12)Hylobatidae:6)Apes:4;';
const CATS = '(((Lion:3,Leopard:3)Panthera:3,(Cheetah:4,Puma:4)Puma_lineage:2)Felidae:3,((Wolf:4,Fox:4)Canidae:5,Bear:9)Caniformia:1)Carnivora:3;';

let made = 0;
const menu = (group: string, length: number): PaneNode => {
  const id = `${group}${++made}`, tree = optionsTree(id), memory = new Memory();
  memory.seed(optionDefaults(tree));
  const root = group === 'all' ? tree.key(tree.root) : `${id}/${group}`;
  const title = `${group} · ${lengthLabel(length)}`;
  return { id, length, make: (host) => navList(host, tree, { ...MENU, memory, root, title }) };
};
const knob = (setting: string, label: string, length: number): PaneNode => {
  const id = `dial${++made}`, tree = optionsTree(id), memory = new Memory();
  memory.seed(optionDefaults(tree));
  return { id, title: `${label} · ${lengthLabel(length)}`, length, min: 62, make: (host) => dial(host, tree, { ...DIAL, root: `${id}/${setting}`, memory, page }).view };
};
const data = (name: string, newick: string, length: number): PaneNode => {
  const id = `${name}${++made}`;
  return { id, length, make: (host) => new Cladoscope(host, fromNewick(newick), { ...DATA, title: `${name} · ${lengthLabel(length)}` }) };
};
const note = (length: number, text: string): PaneNode => {
  const html = document.createElement('div');
  html.className = 'note';
  html.textContent = text;
  return { id: `note${++made}`, title: `note · ${lengthLabel(length)}`, length, html };
};
function lengthLabel(l: number): string {
  if (l === 0) return 'flex';
  const e = Math.log2(l);
  return Number.isInteger(e) ? (e >= 0 ? String(l) : `1/${1 / l}`) : `2^${+e.toFixed(2)}`;
}

// The page's own pane tree, as a tree: panes and elements as nodes, their lengths as branches (flex
// as zero-length). A column's heading is its label, not a child; an element is named by its title,
// its view's own if it has one (read as drawn, since the views are made after the tree). Its memory
// is its own, shared with nothing.
interface PageNode { key: string; label: () => string; length: number; children?: PageNode[] }
function pageTree(root: Pane): Tree<PageNode> {
  const isHeading = (c: PaneNode): c is HtmlElement => 'html' in c && c.html.classList.contains('heading');
  const heading = (p: Pane) => p.children.find(isHeading)?.html.textContent ?? p.layout;
  const node = (n: PaneNode, at: string): PageNode => 'children' in n
    ? { key: at, label: () => heading(n), length: n.length ?? 1, children: n.children.filter((c) => !isHeading(c)).map((c, i) => node(c, `${at}/${i}`)) }
    : { key: n.id, label: () => n.title ?? built?.view(n.id)?.options.title ?? n.id, length: n.length ?? 1 };
  return fromHierarchy({ ...node(root, 'page'), label: () => 'page' }, { key: (d) => d.key, length: (d) => d.length });
}
let root!: Pane;
const thisPage: PaneNode = {
  id: 'thisPage', length: 2 ** -3,
  make: (host) => new Cladoscope(host, pageTree(root), {
    ...(MENU as CladoscopeOptions<unknown> as CladoscopeOptions<PageNode>), interest: { volume: -18, fit: true }, title: `This page · ${lengthLabel(2 ** -3)}`,
    label: (i, t) => t.datum(i)?.label() ?? '', branchLabel: (i, t) => (t.isLeaf(i) ? null : t.datum(i)?.label() ?? null),
  }),
};

// The combinations: each column a pane, its volume from its slider.
const COLUMNS: [string, () => PaneNode[]][] = [
  ['Menus, 2^1.5 to 1/8', () => [menu('layout', 2 ** 1.5), menu('camera', 1), menu('navigation', 2 ** -1.5), menu('lens', 1 / 8)]],
  ['Data and dials', () => [data('Apes', APES, 1), data('Cats', CATS, 1 / 2), knob('layout/bend', 'Bend', 2 ** -1.5), knob('lens/depth', 'Lens depth', 1 / 8)]],
  ['Panes inside', () => [
    { layout: 'column', length: 2, children: [menu('camera', 1 / 2), menu('interest', 1 / 4)] },
    // A row of tools, as the demo's: a dial beside a note.
    { layout: 'row', length: 2 ** -1.5, children: [knob('interest/volume', 'Volume', 1), note(1, 'An HTML element shows in full: its length orders folding and sizes its title.')] },
    menu('all', 0),
    thisPage,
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
  root = { layout: 'row', children: columns };
  ids = [];
  const collect = (n: PaneNode) => ('children' in n ? n.children.forEach(collect) : ids.push(n.id));
  collect(root);
  built = panes(frame, root, { page });
  for (const id of ids) {
    const v = built.view(id);
    if (v) removers.push(page.add(v as Cladoscope<unknown>));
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
    const box = frame.querySelector<HTMLElement>(`[data-element="${id}"]`), v = built?.view(id) as Cladoscope<unknown> | undefined;
    return `<tr><td>${id}</td><td>${box?.dataset.state ?? ''}</td><td>${box?.offsetHeight ?? ''}</td><td>${v?.naturalHeight ?? ''}</td><td>${built?.growth(id) ?? 0}</td><td>${v?.options.titleSize ?? ''}</td></tr>`;
  });
  readout.innerHTML = `<tr><th>element</th><th>state</th><th>height</th><th>natural</th><th>growth</th><th>title px</th></tr>${rows.join('')}`;
}, 300);
Object.assign(window, { built: () => built, page });
