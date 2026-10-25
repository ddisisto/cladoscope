/** Colours and fonts the view draws with. The spine is the one loud colour. */
export interface Theme {
  background: string;
  ink: string;
  muted: string;
  grid: string;
  edge: string;
  spine: string;
  halo: string;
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
  halo: 'rgba(196,18,63,.15)',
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
  halo: 'rgba(255,85,119,.18)',
  cut: '#7ea8ec',
  clades: ['#5cc2a9', '#e0a050', '#8b9bf0', '#c48ade', '#8cc463', '#6cc3e6', '#c9b955', '#b8937c'],
  font: FONT,
  monoFont: MONO,
};

/** The light or dark theme to match the page's colour scheme. */
export function systemTheme(): Theme {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? DARK : LIGHT;
}
