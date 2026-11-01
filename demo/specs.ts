// The demo's specs (see `Specs` in cladoscope/ui): the looks it has, each a named set of settings
// relative to any element's prefix. The main view, the panel and the dial take theirs from
// defaults.ts, so "Copy defaults" still writes them; the rest are here.
import type { Spec } from '../src/ui/index.js';
import { DEFAULTS } from './defaults.js';

// An element's own entries in defaults.ts, as a spec.
const fromDefaults = (id: string, label: string): Spec => ({
  key: id,
  label,
  settings: DEFAULTS.filter(([k]) => k.startsWith(id + '/')).map(([k, v]) => [k.slice(id.length + 1), v.slice(k.length + 1)]),
});

export const SPECS: Spec[] = [
  fromDefaults('main', 'Main view'),
  fromDefaults('panel', 'Options panel'),
  fromDefaults('dial', 'Dial'),
  // Controls that live on the page: buttons at their natural size, still, with nothing but the tree drawn.
  {
    key: 'control',
    label: 'Page control',
    settings: [
      ['layout/size', 'natural'], ['layout/order', 'insertion'], ['camera/anchor', 'still'], ['camera/follow', 'false'], ['camera/pan', 'false'],
      ['input/activate', 'true'], ['draw/axis', 'false'], ['draw/cut', 'false'], ['draw/markers', 'false'], ['draw/weight', '2'],
    ],
  },
  { key: 'title', label: 'Title', base: 'control', settings: [['layout/orientation', 'right']] },
  // The panel's look with no floor to the fitted volume, so growing shows more.
  { key: 'dataset', label: 'Dataset', base: 'panel', settings: [['interest/volume', '-Infinity'], ['lens/shape', 'smooth'], ['appearance/trails', '0']] },
];
