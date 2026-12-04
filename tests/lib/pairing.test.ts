import { describe, expect, it } from 'vitest';
import { chooseSlots, mapUiLang, pickTrack } from '../../src/lib/pairing';
import type { TrackMeta } from '../../src/lib/types';

const track = (trackId: string, bcp47: string, role: TrackMeta['role'] = 'subtitles'): TrackMeta => ({
  trackId,
  bcp47,
  label: bcp47,
  role,
  profiles: [],
  isNone: false,
});

const tracks: TrackMeta[] = [
  track('t-zhHant', 'zh-Hant'),
  track('t-en-cc', 'en', 'sdh'),
  track('t-en', 'en'),
  track('t-ja', 'ja'),
  track('t-forced', 'ja', 'forced'),
  track('t-de', 'de'),
];

describe('mapUiLang', () => {
  it('maps browser tags onto Netflix bcp47 codes', () => {
    expect(mapUiLang('zh-TW')).toBe('zh-Hant');
    expect(mapUiLang('zh-HK')).toBe('zh-Hant');
    expect(mapUiLang('zh-CN')).toBe('zh-Hans');
    expect(mapUiLang('ja-JP')).toBe('ja');
    expect(mapUiLang('en-US')).toBe('en');
  });
});

describe('pickTrack', () => {
  it('prefers plain subtitles over SDH and skips forced', () => {
    expect(pickTrack(tracks, ['en'])?.trackId).toBe('t-en');
    expect(pickTrack(tracks, ['ja'])?.trackId).toBe('t-ja');
    expect(pickTrack(tracks, ['zz'])?.trackId).toBeUndefined();
  });
});

describe('chooseSlots', () => {
  it('uses saved tracks when they still exist', () => {
    const pair = chooseSlots(tracks, { top: 't-de', bottom: 't-ja' }, 'en', 'zh-TW');
    expect(pair).toEqual({ top: 't-de', bottom: 't-ja' });
  });

  it('falls back to the audio language for the top slot and UI language for the bottom', () => {
    const pair = chooseSlots(tracks, {}, 'ja', 'zh-TW');
    expect(pair).toEqual({ top: 't-ja', bottom: 't-zhHant' });
  });

  it('never puts the same track in both slots', () => {
    const pair = chooseSlots(tracks, { top: 't-en', bottom: 't-en' }, 'en', 'en-US');
    expect(pair.top).toBe('t-en');
    expect(pair.bottom).not.toBe('t-en');
    expect(pair.bottom).toBe('t-zhHant');
  });

  it('returns null bottom when only one usable track exists', () => {
    const only = [track('t-only', 'ja')];
    expect(chooseSlots(only, {}, null, 'ja-JP')).toEqual({ top: 't-only', bottom: null });
  });

  it('is empty-safe', () => {
    expect(chooseSlots([], {}, null, 'zh-TW')).toEqual({ top: null, bottom: null });
  });
});
