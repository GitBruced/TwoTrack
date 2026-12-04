import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, normalizeSettings } from '../../src/lib/settings';

describe('normalizeSettings', () => {
  it('returns defaults for junk input', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings('nope')).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it('clamps numbers and keeps valid fields', () => {
    const settings = normalizeSettings({
      enabled: false,
      topTrackId: 't1',
      topOffsetMs: 99_999,
      fontSizePct: 10,
      bottomPct: -5,
    });
    expect(settings.enabled).toBe(false);
    expect(settings.topTrackId).toBe('t1');
    expect(settings.topOffsetMs).toBe(5000);
    expect(settings.fontSizePct).toBe(60);
    expect(settings.bottomPct).toBe(2);
    expect(settings.bottomTrackId).toBeNull();
  });

  it('ignores NaN offsets', () => {
    expect(normalizeSettings({ topOffsetMs: Number.NaN }).topOffsetMs).toBe(0);
  });
});
