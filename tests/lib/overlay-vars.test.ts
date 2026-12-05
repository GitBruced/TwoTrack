import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, normalizeSettings, overlayVars } from '../../src/lib/settings';

describe('overlayVars', () => {
  it('maps per-slot size, line height, fonts and bottom distance', () => {
    const vars = overlayVars({
      ...DEFAULT_SETTINGS,
      topSizePct: 150,
      bottomSizePct: 80,
      lineHeightPct: 140,
      topFont: 'jhenghei',
      bottomFont: 'notoSansJP',
      bottomPct: 12,
    });

    expect(vars['--tt-top-scale']).toBe('1.5');
    expect(vars['--tt-bottom-scale']).toBe('0.8');
    expect(vars['--tt-line']).toBe('1.4');
    expect(vars['--tt-font-top']).toContain('Microsoft JhengHei');
    expect(vars['--tt-font-bottom']).toContain('Yu Gothic');
    expect(vars['--tt-bottom']).toBe('12%');
  });

  it('defaults to scale 1 and the system font', () => {
    const vars = overlayVars(DEFAULT_SETTINGS);
    expect(vars['--tt-top-scale']).toBe('1');
    expect(vars['--tt-bottom-scale']).toBe('1');
    expect(vars['--tt-line']).toBe('1.25');
    expect(vars['--tt-font-top']).toBe('inherit');
  });

  it('rounds odd percentages', () => {
    expect(overlayVars(normalizeSettings({ topSizePct: 137 }))['--tt-top-scale']).toBe('1.37');
  });
});
