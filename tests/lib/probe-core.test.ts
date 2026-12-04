import { describe, expect, it } from 'vitest';
import { clockDelta, describeMissingUrl, embeddedUrl, normalizeTracks, roleOf } from '../../src/lib/probe-core';

describe('roleOf / normalizeTracks', () => {
  const raw = [
    { trackId: 'T:1', bcp47: 'ja', displayName: '日本語', rawTrackType: 'subtitles', ttDownloadables: { 'webvtt-lssdh-ios8': {} } },
    { trackId: 'T:2', bcp47: 'en', displayName: 'English [CC]', rawTrackType: 'closedcaptions', ttDownloadables: {} },
    { trackId: 'T:3', bcp47: 'ja', displayName: 'Forced', rawTrackType: 'subtitles', isForcedNarrative: true },
    { trackId: 'none', isNoneTrack: true },
    { displayName: 'no id' },
  ];

  it('classifies roles', () => {
    expect(roleOf(raw[0] as never)).toBe('subtitles');
    expect(roleOf(raw[1] as never)).toBe('sdh');
    expect(roleOf(raw[2] as never)).toBe('forced');
    expect(roleOf({} as never)).toBe('unknown');
  });

  it('drops the none-track and id-less entries, keeps profile names', () => {
    const tracks = normalizeTracks(raw as never);
    expect(tracks.map((t) => t.trackId)).toEqual(['T:1', 'T:2', 'T:3']);
    expect(tracks[0]).toMatchObject({ bcp47: 'ja', label: '日本語', role: 'subtitles', profiles: ['webvtt-lssdh-ios8'] });
  });
});

describe('embeddedUrl (strategy A)', () => {
  it('reads downloadUrls object form', () => {
    const track = {
      ttDownloadables: {
        'dfxp-ls-sdh': { downloadUrls: { main: 'https://cdn/a.dfxp' } },
      },
    };
    expect(embeddedUrl(track)).toEqual({ url: 'https://cdn/a.dfxp', profile: 'dfxp-ls-sdh' });
  });

  it('reads urls array form and prefers webvtt', () => {
    const track = {
      ttDownloadables: {
        'imsc1.1': { urls: [{ url: 'https://cdn/a.xml' }] },
        'webvtt-lssdh-ios8': { urls: [{ url: 'https://cdn/a.vtt' }] },
      },
    };
    expect(embeddedUrl(track)?.profile).toBe('webvtt-lssdh-ios8');
  });

  it('returns null when there is nothing usable', () => {
    expect(embeddedUrl({})).toBeNull();
    expect(embeddedUrl({ ttDownloadables: { 'imsc1.1': { urls: [] } } })).toBeNull();
  });
});

describe('clockDelta', () => {
  it('reports median offset and spread in ms', () => {
    const delta = clockDelta([
      { playerMs: 1100, videoSec: 1 },
      { playerMs: 2100, videoSec: 2 },
      { playerMs: 3100, videoSec: 3 },
    ]);
    expect(delta.medianMs).toBe(100);
    expect(delta.spreadMs).toBe(0);
    expect(delta.n).toBe(3);
  });

  it('is null-safe', () => {
    expect(clockDelta([])).toEqual({ medianMs: null, spreadMs: null, n: 0 });
  });
});

describe('describeMissingUrl', () => {
  it('explains why a slot cannot be filled', () => {
    expect(describeMissingUrl(undefined)).toContain('no track');
    expect(describeMissingUrl({ trackId: 'a', bcp47: 'ja', label: '', role: 'subtitles', profiles: [], isNone: false })).toContain('strategy C+D');
  });
});
