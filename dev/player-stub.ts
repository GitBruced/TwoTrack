import type { UrlEntry } from '../src/lib/types';

export type StubMode = 'A' | 'C+D' | 'no-url';

export interface StubState {
  mode: StubMode;
  entries: UrlEntry[];
  tracks: Record<string, unknown>[];
  activeTrackId: string;
  switches: number;
}

const FIXTURES: Record<string, { url: string; profile: string }> = {
  ja: { url: 'fixtures/ja.vtt', profile: 'webvtt-lssdh-ios8' },
  en: { url: 'fixtures/en-ms.xml', profile: 'imsc1.1' },
};

/** Installs a fake `window.netflix` that mimics the player API surface the
 *  probe depends on, so the whole pipeline runs without Netflix. */
export function installStub(mode: StubMode, video: HTMLVideoElement): StubState {
  const tracks: Record<string, unknown>[] = [
    { trackId: 'T:ja', bcp47: 'ja', displayName: '日本語', rawTrackType: 'subtitles', ttDownloadables: {} },
    { trackId: 'T:en', bcp47: 'en', displayName: 'English', rawTrackType: 'subtitles', ttDownloadables: {} },
  ];

  if (mode === 'A') {
    tracks[0]!['ttDownloadables'] = { 'webvtt-lssdh-ios8': { urls: [{ url: FIXTURES['ja']!.url }] } };
    tracks[1]!['ttDownloadables'] = { 'imsc1.1': { urls: [{ url: FIXTURES['en']!.url }] } };
  }

  const state: StubState = { mode, entries: [], tracks, activeTrackId: 'T:ja', switches: 0 };

  // Netflix resolves the track the user has selected; simulate that.
  if (mode === 'C+D') state.entries.push(entryFor('T:ja'));

  const graph = { graph: { tracks: state.entries }, mo: { getMovieId: () => '80000001' } };

  const player = {
    getMovieId: () => '80000001',
    getTimedTextTrackList: () => tracks,
    getTimedTextTrack: () => tracks.find((t) => t['trackId'] === state.activeTrackId),
    getAudioTrackList: () => [{ bcp47: 'ja', displayName: '日本語' }],
    getCurrentTime: () => Math.round(video.currentTime * 1000) + 40,
    setTimedTextTrack: (raw: unknown) => {
      state.switches++;
      const trackId = (raw as { trackId?: string } | null)?.trackId;
      if (!trackId) return;
      state.activeTrackId = trackId;
      if (mode !== 'C+D') return;
      window.setTimeout(() => {
        if (!state.entries.some((e) => e.trackId === trackId)) state.entries.push(entryFor(trackId));
      }, 150);
    },
  };

  const api = {
    getAllPlayerSessionIds: () => ['watch-80000001'],
    getVideoPlayerBySessionId: () => player,
  };

  (window as unknown as { netflix: unknown }).netflix = {
    appContext: { state: { playerApp: { getAPI: () => ({ videoPlayer: api }) } } },
    player: { MediaSession: { lastPlayingPlayer: graph } },
  };

  return state;
}

function entryFor(trackId: string): UrlEntry {
  const key = trackId === 'T:ja' ? 'ja' : 'en';
  const fixture = FIXTURES[key]!;
  return { trackId, profile: fixture.profile, urls: [{ url: fixture.url }] };
}
