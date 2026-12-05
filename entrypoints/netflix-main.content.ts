import { defineContentScript } from 'wxt/utils/define-content-script';
import { version } from '../package.json';
import { normalizeTracks } from '../src/lib/probe-core';
import { resolveTrackUrl } from '../src/lib/resolve';
import type { MainClock, MainData, MainRequest, MainResolve, MainState } from '../src/lib/protocol';
import type { TrackMeta } from '../src/lib/types';

type AnyPlayer = Record<string, any>;

function nf(): any {
  return (window as any).netflix;
}

function videoPlayerApi(): any {
  return nf()?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer ?? null;
}

function currentPlayer(): AnyPlayer | null {
  const vp = videoPlayerApi();
  if (!vp) return null;
  let ids: string[] = [];
  try {
    ids = vp.getAllPlayerSessionIds?.() ?? [];
  } catch {
    return null;
  }
  const watch = ids.filter((id: unknown) => /watch/i.test(String(id)));
  const id = watch[watch.length - 1] ?? ids[ids.length - 1];
  if (!id) return null;
  try {
    return vp.getVideoPlayerBySessionId?.(id) ?? null;
  } catch {
    return null;
  }
}

function rawTracks(p: AnyPlayer | null): Record<string, unknown>[] {
  try {
    return (p?.getTimedTextTrackList?.() ?? []) as Record<string, unknown>[];
  } catch {
    return [];
  }
}

function audioBcp47(p: AnyPlayer | null): string | null {
  try {
    const active = p?.getAudioTrack?.();
    const activeTag = String(active?.bcp47 ?? active?.language ?? '');
    if (activeTag) return activeTag;
  } catch {
    /* fall through to the list */
  }
  try {
    const list = p?.getAudioTrackList?.() ?? [];
    const first = Array.isArray(list) ? list[0] : null;
    const tag = String(first?.bcp47 ?? first?.language ?? '');
    return tag || null;
  } catch {
    return null;
  }
}

function stateOf(p: AnyPlayer | null): MainState {
  const video = document.querySelector('video');
  return {
    movieId: String(p?.getMovieId?.() ?? ''),
    tracks: normalizeTracks(rawTracks(p)) as TrackMeta[],
    activeTrackId: (() => {
      try {
        return String(p?.getTimedTextTrack?.()?.trackId ?? '') || null;
      } catch {
        return null;
      }
    })(),
    audioBcp47: audioBcp47(p),
    videoSec: video?.currentTime ?? 0,
    playing: video ? !video.paused : false,
  };
}

async function resolveOne(p: AnyPlayer | null, trackId: string, allowSwitch: boolean): Promise<MainResolve> {
  const tracks = normalizeTracks(rawTracks(p));
  const meta = tracks.find((t) => t.trackId === trackId);
  if (!meta) throw new Error('track not found');
  const raw = rawTracks(p).find((t) => t?.['trackId'] === trackId);
  const previous = (() => {
    try {
      return p?.getTimedTextTrack?.();
    } catch {
      return undefined;
    }
  })();

  const resolved = await resolveTrackUrl(
    meta,
    raw,
    {
      now: () => performance.now(),
      sleep: (ms) => new Promise<void>((r) => window.setTimeout(r, ms)),
      getGraphRoot: () => nf()?.player?.MediaSession?.lastPlayingPlayer ?? p,
      setTimedTextTrack: (t) => p?.setTimedTextTrack?.(t),
    },
    { allowSwitch, previousTrack: previous, pollMs: 100, timeoutMs: 3000 },
  );
  if (!resolved) throw new Error('no url');
  return resolved;
}

async function handle(request: MainRequest): Promise<MainData> {
  const p = currentPlayer();
  if (request.op === 'state') return stateOf(p);

  if (request.op === 'clock') {
    const video = document.querySelector('video');
    return {
      playerMs: Number(p?.getCurrentTime?.() ?? Number.NaN),
      videoSec: video?.currentTime ?? 0,
    } satisfies MainClock;
  }

  if (!request.trackId) throw new Error('trackId required');
  return resolveOne(p, request.trackId, request.allowSwitch !== false);
}

export default defineContentScript({
  matches: ['https://www.netflix.com/*'],
  runAt: 'document_start',
  world: 'MAIN',
  main() {
    (window as any).__twotrackMain = { version };
    document.documentElement.dataset['ttMain'] = version; // diagnostics: MAIN script alive
    window.addEventListener('message', (event: MessageEvent) => {
      if (event.source !== window && event.source !== null) return;
      const request = event.data as MainRequest | null;
      if (!request || request.__tt !== 'req') return;

      void handle(request)
        .then((data) => window.postMessage({ __tt: 'res', id: request.id, ok: true, data }, location.origin))
        .catch((err: unknown) =>
          window.postMessage({ __tt: 'res', id: request.id, ok: false, error: String(err) }, location.origin),
        );
    });
  },
});
