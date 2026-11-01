/** Colours and fonts the view draws with. The spine is the one loud colour. */
export interface Theme {
  background: string;
  ink: string;
  muted: string;
  grid: string;
  edge: string;
  spine: string;
  /** Glow behind the spine. Defaults to the spine colour, faint. */
  halo?: string;
  /** Sideways level and neighbour markers. */
  cut: string;
  /** Colours for the top clades, in order. */
  clades: string[];
  font: string;
  monoFont: string;
}

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const MONO = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';

export const LIGHT: Theme = {
  background: '#fbfcfb',
  ink: '#18211d',
  muted: '#5b6862',
  grid: '#e3e9e5',
  edge: '#8f9c95',
  spine: '#c4123f',
  cut: '#2f63ad',
  clades: ['#2e7d6b', '#b06f1f', '#4d5fb8', '#8c4fa3', '#4f8a2b', '#2f86a8', '#857a25', '#7a5c4a'],
  font: FONT,
  monoFont: MONO,
};

export const DARK: Theme = {
  background: '#121715',
  ink: '#e3ebe7',
  muted: '#93a19a',
  grid: '#1d2421',
  edge: '#5f6d67',
  spine: '#ff5577',
  cut: '#7ea8ec',
  clades: ['#5cc2a9', '#e0a050', '#8b9bf0', '#c48ade', '#8cc463', '#6cc3e6', '#c9b955', '#b8937c'],
  font: FONT,
  monoFont: MONO,
};

/** The light or dark theme to match the page's colour scheme. */
export function systemTheme(): Theme {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? DARK : LIGHT;
}

export type Scheme = 'auto' | 'light' | 'dark';

/** The CSS custom property for each theme field, read from the container. */
const VARS: [keyof Omit<Theme, 'clades'>, string][] = [
  ['background', '--cladoscope-background'],
  ['ink', '--cladoscope-ink'],
  ['muted', '--cladoscope-muted'],
  ['grid', '--cladoscope-grid'],
  ['edge', '--cladoscope-edge'],
  ['spine', '--cladoscope-spine'],
  ['halo', '--cladoscope-halo'],
  ['cut', '--cladoscope-cut'],
  ['font', '--cladoscope-font'],
  ['monoFont', '--cladoscope-mono-font'],
];

/**
 * Theme fields set as CSS custom properties on an element (or inherited by
 * it): `--cladoscope-background`, `--cladoscope-spine` and so on, one per
 * field, with `--cladoscope-mono-font` for `monoFont` and
 * `--cladoscope-clade-1` to `--cladoscope-clade-8` for the clade colours.
 */
export function cssTheme(el: Element): Partial<Theme> {
  const style = getComputedStyle(el), out: Partial<Theme> = {};
  for (const [key, name] of VARS) {
    const v = style.getPropertyValue(name).trim();
    if (v) out[key] = v;
  }
  const clades: string[] = [];
  for (let k = 1; k <= 8; k++) {
    const v = style.getPropertyValue(`--cladoscope-clade-${k}`).trim();
    if (!v) break;
    clades.push(v);
  }
  if (clades.length) out.clades = clades;
  return out;
}

/**
 * The theme for an element: the light or dark default for the scheme, then
 * any `--cladoscope-*` properties on the element, then `overrides`.
 */
export function resolveTheme(el: Element | null, scheme: Scheme = 'auto', overrides: Partial<Theme> = {}): Theme {
  const base = scheme === 'light' ? LIGHT : scheme === 'dark' ? DARK : systemTheme();
  const theme: Theme = { ...base, ...(el ? cssTheme(el) : {}), ...overrides };
  if (!theme.clades.length) theme.clades = base.clades;
  return theme;
}

const parsed = new Map<string, [number, number, number, number] | null>();

// A CSS colour as RGBA, read back through a canvas context, which normalises any colour it
// accepts to `#rrggbb` or `rgba(...)`; null if it can't be read.
function rgba(c: CanvasRenderingContext2D, css: string): [number, number, number, number] | null {
  let v = parsed.get(css);
  if (v !== undefined) return v;
  c.save();
  c.fillStyle = '#000';
  c.fillStyle = css;
  const s = String(c.fillStyle);
  c.restore();
  const hex = /^#([0-9a-f]{6})$/i.exec(s), fn = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    v = [n >> 16, (n >> 8) & 255, n & 255, 1];
  } else if (fn) {
    const p = fn[1]!.split(',').map((x) => parseFloat(x));
    v = p.length >= 3 && p.every(Number.isFinite) ? [p[0]!, p[1]!, p[2]!, p[3] ?? 1] : null;
  } else v = null;
  if (parsed.size > 256) parsed.clear();
  parsed.set(css, v);
  return v;
}

/**
 * Colour `a` blended towards `b` by `t` (0 is `a`), with its alpha scaled by `alpha`. Colours the
 * context can't read switch halfway instead.
 */
export function mixColours(c: CanvasRenderingContext2D, a: string, b: string, t: number, alpha = 1): string {
  const p = rgba(c, a), q = rgba(c, b);
  if (!p || !q) return t < 0.5 ? a : b;
  const m = (k: number) => p[k]! + (q[k]! - p[k]!) * t;
  return `rgba(${Math.round(m(0))}, ${Math.round(m(1))}, ${Math.round(m(2))}, ${(m(3) * alpha).toFixed(3)})`;
}

/**
 * What labels are haloed with: the background, or where it's see-through (a `transparent`
 * background showing the page), the nearest ancestor's background colour, else `fallback`.
 */
export function backdropColour(c: CanvasRenderingContext2D, el: Element | null, background: string, fallback: string): string {
  const solid = (css: string) => (rgba(c, css)?.[3] ?? 0) > 0.5;
  if (solid(background)) return background;
  for (let e = el; e; e = e.parentElement) {
    const v = getComputedStyle(e).getPropertyValue('background-color').trim();
    if (v && solid(v)) return v;
  }
  return fallback;
}
