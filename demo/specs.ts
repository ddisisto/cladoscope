// The demo's specs (see `Specs` in cladoscope/ui): its looks, each a named set of settings relative
// to any element's prefix, and named for its most general form. Data view, Menu and Dial are the
// main view's, the panel's and the dial's entries in defaults.ts, so "Copy defaults" still writes
// them; the rest are here.
import type { Spec } from '../src/ui/index.js';
import { DEFAULTS } from './defaults.js';

// An element's own entries in defaults.ts, as a spec.
const fromDefaults = (id: string, key: string, label: string): Spec => ({
  key,
  label,
  settings: DEFAULTS.filter(([k]) => k.startsWith(id + '/')).map(([k, v]) => [k.slice(id.length + 1), v.slice(k.length + 1)]),
});

export const SPECS: Spec[] = [
  fromDefaults('main', 'data', 'Data view'),
  fromDefaults('panel', 'menu', 'Menu'),
  fromDefaults('dial', 'dial', 'Dial'),
  // Buttons at their natural size, still, with nothing but the tree drawn.
  {
    key: 'buttonRow',
    label: 'Button row',
    settings: [
      ['layout/size', 'natural'], ['layout/order', 'insertion'], ['camera/anchor', 'still'], ['camera/follow', 'false'], ['camera/pan', 'false'],
      ['input/activate', 'true'], ['draw/axis', 'false'], ['draw/cut', 'false'], ['draw/markers', 'false'], ['draw/weight', '2'],
    ],
  },
  { key: 'buttonColumn', label: 'Button column', base: 'buttonRow', settings: [['layout/orientation', 'right']] },
];
