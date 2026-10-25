import { afterEach, describe, expect, it, vi } from 'vitest';
import { DARK, LIGHT, cssTheme, resolveTheme } from '../../src/view/theme.js';

// Stand-in for getComputedStyle: custom properties on a fake element.
function withVars(vars: Record<string, string>) {
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => vars[name] ?? '' }));
  return {} as Element;
}

afterEach(() => vi.unstubAllGlobals());

describe('theme', () => {
  it('reads --cladoscope-* properties, including clade colours in order', () => {
    const el = withVars({ '--cladoscope-spine': ' #f80 ', '--cladoscope-mono-font': 'Fira Code', '--cladoscope-clade-1': 'red', '--cladoscope-clade-2': 'rgb(0, 1, 2)' });
    expect(cssTheme(el)).toEqual({ spine: '#f80', monoFont: 'Fira Code', clades: ['red', 'rgb(0, 1, 2)'] });
  });

  it('layers the scheme default, then CSS, then overrides', () => {
    const el = withVars({ '--cladoscope-spine': 'orange', '--cladoscope-ink': 'white' });
    const th = resolveTheme(el, 'dark', { ink: 'black' });
    expect(th.background).toBe(DARK.background);
    expect(th.spine).toBe('orange');
    expect(th.ink).toBe('black');
    expect(resolveTheme(null, 'light')).toEqual(LIGHT);
  });

  it('keeps the default clade colours when an override empties them', () => {
    expect(resolveTheme(null, 'light', { clades: [] }).clades).toEqual(LIGHT.clades);
  });

  it('leaves the halo to follow the spine unless set', () => {
    expect(resolveTheme(null, 'dark', { spine: 'gold' }).halo).toBeUndefined();
  });
});
