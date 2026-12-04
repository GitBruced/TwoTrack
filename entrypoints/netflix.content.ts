import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { CueIndex, joinCues } from '../src/lib/cues';
import { createOverlay } from '../src/lib/overlay';
import type { OverlayHandle } from '../src/lib/overlay';
import { parseSubtitle } from '../src/lib/parse';
import { chooseSlots } from '../src/lib/pairing';
import { callMain } from '../src/lib/rpc';
import { DEFAULT_SETTINGS, normalizeSettings, overlayVars } from '../src/lib/settings';
import type { Settings } from '../src/lib/settings';
import type { MainResolve, MainState } from '../src/lib/protocol';
import type { TrackMeta } from '../src/lib/types';
import { fetchSubtitleFile } from '../src/features/fetcher';
import { loadCachedCues, saveCachedCues } from '../src/features/cache';

interface Slot {
  trackId: string | null;
  index: CueIndex | null;
  offsetMs: number;
  status: string;
}

interface Session {
  movieId: string;
  overlay: OverlayHandle;
  top: Slot;
  bottom: Slot;
  tracks: TrackMeta[];
  hideStyle: HTMLStyleElement | null;
  stopped: boolean;
}

let settings: Settings = DEFAULT_SETTINGS;
let session: Session | null = null;
let raf = 0;
let watchTimer = 0;

function findContainer(): HTMLElement | null {
  const video = document.querySelector('video');
  return (
    (document.querySelector('[data-uia="video-canvas"]') as HTMLElement | null) ??
    (document.querySelector('.watch-video--player-view') as HTMLElement | null) ??
    video?.parentElement ??
    null
  );
}

function setNativeHidden(hidden: boolean): void {
  const existing = document.getElementById('tt-hide-native');
  if (!hidden) {
    existing?.remove();
    return;
  }
  if (existing) return;
  const style = document.createElement('style');
  style.id = 'tt-hide-native';
  style.textContent = '[class*="player-timedtext"]{display:none!important}';
  document.documentElement.appendChild(style);
}

function textAt(slot: Slot, seconds: number): string {
  if (!slot.index) return '';
  return joinCues(slot.index.find(seconds + slot.offsetMs / 1000));
}

function loop(): void {
  const active = session;
  if (!active) return;
  const video = document.querySelector('video');
  const t = video?.currentTime ?? 0;
  active.overlay.update(textAt(active.top, t), textAt(active.bottom, t));
  setNativeHidden(settings.hideNative && Boolean(active.top.index || active.bottom.index));
  raf = requestAnimationFrame(loop);
}

async function loadSlot(active: Session, which: 'top' | 'bottom'): Promise<void> {
  const slot = active[which];
  if (!slot.trackId) {
    slot.status = 'unset';
    return;
  }
  slot.status = 'loading';

  const cached = await loadCachedCues(active.movieId, slot.trackId);
  if (active.stopped) return;
  if (cached) {
    slot.index = new CueIndex(cached);
    slot.status = `cache ${cached.length}`;
    return;
  }

  const resolved = await callMain<MainResolve>('resolve', { trackId: slot.trackId, allowSwitch: true }, 9000);
  if (active.stopped) return;
  if (!resolved) {
    slot.status = 'no-url';
    return;
  }

  const file = await fetchSubtitleFile(resolved.url);
  if (active.stopped) return;
  if (!file.ok || !file.text) {
    slot.status = `fetch ${file.status ?? file.error ?? 'error'}`;
    return;
  }

  const cues = parseSubtitle(resolved.profile, file.text);
  if (!cues.length) {
    slot.status = 'empty';
    return;
  }
  slot.index = new CueIndex(cues);
  slot.status = `${cues.length} cues`;
  void saveCachedCues(active.movieId, slot.trackId, cues, resolved.profile);
}

function applyOverlayVars(overlay: OverlayHandle): void {
  for (const [name, value] of Object.entries(overlayVars(settings))) {
    overlay.root.style.setProperty(name, value);
  }
}

function stop(): void {
  const active = session;
  if (!active) return;
  active.stopped = true;
  active.overlay.destroy();
  active.hideStyle?.remove();
  setNativeHidden(false);
  session = null;
  cancelAnimationFrame(raf);
}

async function start(movieId: string): Promise<void> {
  stop();
  const state = await callMain<MainState>('state');
  if (!state || state.movieId !== movieId || session) return;

  const container = findContainer();
  if (!container) return;

  const pair = chooseSlots(
    state.tracks,
    { top: settings.topTrackId, bottom: settings.bottomTrackId },
    state.audioBcp47,
    navigator.language,
  );

  const overlay = createOverlay(container);
  applyOverlayVars(overlay);

  const active: Session = {
    movieId,
    overlay,
    tracks: state.tracks,
    hideStyle: null,
    stopped: false,
    top: { trackId: pair.top, index: null, offsetMs: settings.topOffsetMs, status: 'idle' },
    bottom: { trackId: pair.bottom, index: null, offsetMs: settings.bottomOffsetMs, status: 'idle' },
  };
  session = active;

  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(loop);

  // top slot first: the user sees one language as soon as it parses
  void loadSlot(active, 'top').then(() => loadSlot(active, 'bottom'));
}

function currentMovieId(state: MainState | null): string {
  return state?.movieId ?? '';
}

async function watch(): Promise<void> {
  if (!location.pathname.startsWith('/watch/')) {
    if (session) stop();
    return;
  }
  const state = await callMain<MainState>('state', {}, 4000);
  const movieId = currentMovieId(state);
  if (!movieId) return;
  if (!session || session.movieId !== movieId) await start(movieId);
}

export default defineContentScript({
  matches: ['https://www.netflix.com/*'],
  runAt: 'document_start',
  async main() {
    document.documentElement.dataset['tt'] = '0.1.0'; // diagnostics: isolated script alive
    const stored = await browser.storage.sync.get('settings');
    settings = normalizeSettings(stored['settings']);
    if (!settings.enabled) return;

    browser.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync' || !changes['settings']) return;
      settings = normalizeSettings(changes['settings'].newValue);
      const active = session;
      if (!settings.enabled) {
        stop();
        return;
      }
      if (!active) {
        void watch();
        return;
      }
      active.top.offsetMs = settings.topOffsetMs;
      active.bottom.offsetMs = settings.bottomOffsetMs;
      applyOverlayVars(active.overlay);
      const pairChanged =
        (settings.topTrackId !== null && settings.topTrackId !== active.top.trackId) ||
        (settings.bottomTrackId !== null && settings.bottomTrackId !== active.bottom.trackId);
      if (pairChanged) {
        const movieId = active.movieId;
        stop();
        void start(movieId);
      }
    });

    browser.runtime.onMessage.addListener((message: any, _sender, sendResponse) => {
      if (message && message.type === 'tt-reload') {
        const movieId = session?.movieId ?? '';
        stop();
        if (movieId) void start(movieId);
        sendResponse({ ok: true });
        return true;
      }
      if (!message || message.type !== 'tt-ui-state') return false;
      sendResponse({
        movieId: session?.movieId ?? null,
        tracks: session?.tracks ?? [],
        settings,
        status: session ? { top: session.top.status, bottom: session.bottom.status } : null,
      });
      return true;
    });

    watchTimer = window.setInterval(() => void watch(), 1200);
    void watch();
  },
});
