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
      topSizePct: 10,
      bottomSizePct: 400,
      bottomPct: -5,
    });
    expect(settings.enabled).toBe(false);
    expect(settings.topTrackId).toBe('t1');
    expect(settings.topOffsetMs).toBe(5000);
    expect(settings.topSizePct).toBe(50);
    expect(settings.bottomSizePct).toBe(200);
    expect(settings.bottomPct).toBe(2);
    expect(settings.bottomTrackId).toBeNull();
  });

  it('ignores NaN offsets', () => {
    expect(normalizeSettings({ topOffsetMs: Number.NaN }).topOffsetMs).toBe(0);
  });

  it('migrates the old shared fontSizePct into both slots', () => {
    const settings = normalizeSettings({ fontSizePct: 150 });
    expect(settings.topSizePct).toBe(150);
    expect(settings.bottomSizePct).toBe(150);
  });

  it('prefers per-slot sizes over the legacy value', () => {
    const settings = normalizeSettings({ fontSizePct: 150, topSizePct: 120 });
    expect(settings.topSizePct).toBe(120);
    expect(settings.bottomSizePct).toBe(150);
  });

  it('rejects unknown font keys', () => {
    expect(normalizeSettings({ topFont: 'comic-sans' }).topFont).toBe('system');
  });
});
