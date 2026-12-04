import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, normalizeSettings, overlayVars } from '../../src/lib/settings';

describe('overlayVars', () => {
  it('maps font size and bottom distance onto CSS custom properties', () => {
    expect(overlayVars({ ...DEFAULT_SETTINGS, fontSizePct: 150, bottomPct: 12 })).toEqual({
      '--tt-scale': '1.5',
      '--tt-bottom': '12%',
    });
  });

  it('defaults to scale 1', () => {
    expect(overlayVars(DEFAULT_SETTINGS)['--tt-scale']).toBe('1');
  });

  it('rounds odd percentages', () => {
    expect(overlayVars(normalizeSettings({ fontSizePct: 137 }))['--tt-scale']).toBe('1.37');
  });
});
