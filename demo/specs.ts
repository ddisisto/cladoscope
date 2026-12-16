// The demo's specs (see `Specs` in cladoscope/ui): its looks, each a named set of settings relative
// to any element's prefix, and named for its most general form. Data view, Menu and Dial come from
// the main view's, the panel's and the dial's entries in defaults.ts, so "Copy defaults" still writes
// them, Dial as its changes over Menu; the rest are here.
import { optionDefaults, optionsTree, type Spec } from '../src/ui/index.js';
import { DEFAULTS } from './defaults.js';

// An element's own entries in defaults.ts, as a spec.
const fromDefaults = (id: string, key: string, label: string): Spec => ({
  key,
  label,
  settings: DEFAULTS.filter(([k]) => k.startsWith(id + '/')).map(([k, v]) => [k.slice(id.length + 1), v.slice(k.length + 1)]),
});

// The library's defaults, relative to any prefix.
const LIBRARY = new Map(optionDefaults(optionsTree('x')).map(([k, v]) => [String(k).slice(2), String(v).slice(String(k).length + 1)]));
// An element's own entries in defaults.ts, as its changes over another spec's: every setting where
// the two differ, each read as the library's default where it doesn't set one.
const overSpec = (base: Spec, id: string, key: string, label: string): Spec => {
  const own = new Map(fromDefaults(id, key, label).settings), theirs = new Map(base.settings);
  const settings = [...new Set([...own.keys(), ...theirs.keys()])]
    .map((k): [string, string] => [k, own.get(k) ?? LIBRARY.get(k)!])
    .filter(([k, v]) => v !== (theirs.get(k) ?? LIBRARY.get(k)));
  return { key, label, base: base.key, settings };
};
const MENU = fromDefaults('panel', 'menu', 'Menu');

export const SPECS: Spec[] = [
  fromDefaults('main', 'data', 'Data view'),
  MENU,
  // A menu in the data's place: the data view's clade colours and weight, so it's known by its look.
  { key: 'dataMenu', label: 'Data menu', base: 'menu', settings: [['appearance/colourClades', 'true'], ['draw/weight', '2']] },
  // A menu whose items run as the focus arrives on them, by a click or by down after proposing one.
  { key: 'contextMenu', label: 'Context menu', base: 'menu', settings: [['input/activate', 'arrive']] },
  // A menu in all but its look (see ui.md, Templates): its changes over Menu.
  overSpec(MENU, 'dial', 'dial', 'Dial'),
  // Buttons at their natural size, still, with nothing but the tree drawn: each in its lane,
  // outlined, reaching on through the labels (a row has no depth: its labels are all past its
  // tips, so its fit is auto, leaving them room), the labels level, the row opening downwards.
  {
    key: 'buttonRow',
    label: 'Button row',
    settings: [
      ['layout/size', 'natural'], ['layout/order', 'insertion'], ['camera/anchor', 'still'], ['camera/follow', 'false'], ['camera/pan', 'false'],
      ['input/activate', 'true'], ['draw/axis', 'false'], ['draw/cut', 'false'], ['draw/markers', 'false'], ['draw/weight', '2'],
      ['draw/lanes', 'outline'], ['draw/labels/turn/tips', 'level'],
    ],
  },
  // Choices down a column, plain: fine lines, no clade colours, the ghost showing where a click goes.
  {
    key: 'buttonColumn',
    label: 'Button column',
    base: 'buttonRow',
    settings: [
      ['layout/orientation', 'right'], ['navigation/midBranch', 'true'], ['input/nearest', 'true'], ['input/ghost', 'true'],
      ['draw/lanes', 'none'], ['draw/reach', 'tip'], ['draw/weight', '1'], ['appearance/colourClades', 'false'],
    ],
  },
];
