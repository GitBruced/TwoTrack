import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { CueIndex, joinCues } from '../src/lib/cues';
import { cueStats, isImageTrack, textCuesOnly } from '../src/lib/summary';
import { noticeFor } from '../src/lib/notice';
import { flattenLines } from '../src/lib/text';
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
  label: string;
  index: CueIndex | null;
  offsetMs: number;
  /** ready | cache | loading | idle | unset | image | no-url | empty | fetch:<code> */
  status: string;
  cues: number;
  lastKey: string;
  text: string;
}

interface Session {
  movieId: string;
  overlay: OverlayHandle;
  top: Slot;
  bottom: Slot;
  tracks: TrackMeta[];
  stopped: boolean;
  noticeTimer: number;
}

let settings: Settings = DEFAULT_SETTINGS;
let session: Session | null = null;
let raf = 0;
let watchTimer = 0;
let cachedVideo: HTMLVideoElement | null = null;
let hideStyle: HTMLStyleElement | null = null;

function videoEl(): HTMLVideoElement | null {
  if (!cachedVideo || !cachedVideo.isConnected) {
    cachedVideo = document.querySelector<HTMLVideoElement>('video');
  }
  return cachedVideo;
}

function findContainer(): HTMLElement | null {
  const video = videoEl();
  return (
    (document.querySelector('[data-uia="video-canvas"]') as HTMLElement | null) ??
    (document.querySelector('.watch-video--player-view') as HTMLElement | null) ??
    video?.parentElement ??
    null
  );
}

/** Injected once, toggled via `disabled` instead of querying the DOM every frame. */
function nativeStyle(): HTMLStyleElement | null {
  if (hideStyle?.isConnected) return hideStyle;
  if (!document.documentElement) return null;
  const style = document.createElement('style');
  style.id = 'tt-hide-native';
  style.textContent = '[class*="player-timedtext"]{display:none!important}';
  style.disabled = true;
  document.documentElement.appendChild(style);
  hideStyle = style;
  return style;
}

function setNativeHidden(hidden: boolean): void {
  const style = nativeStyle();
  if (style) style.disabled = !hidden;
}

function textFor(slot: Slot, seconds: number): string {
  if (!slot.index) return '';
  const cues = slot.index.find(seconds + slot.offsetMs / 1000);
  const key = cues.length ? `${cues[0]?.start ?? 0}:${cues.length}` : '';
  if (key !== slot.lastKey) {
    slot.lastKey = key;
    // source line breaks (from <br/>) are merged: wrapping is decided by width
    slot.text = flattenLines(joinCues(cues));
  }
  return slot.text;
}

function loop(): void {
  const active = session;
  if (!active) return;
  const t = videoEl()?.currentTime ?? 0;
  active.overlay.update(textFor(active.top, t), textFor(active.bottom, t));
  setNativeHidden(settings.hideNative && Boolean(active.top.index || active.bottom.index));
  raf = requestAnimationFrame(loop);
}

function refreshNotice(): void {
  const active = session;
  if (!active) return;
  active.overlay.notice(
    noticeFor([
      { label: active.top.label, status: active.top.status },
      { label: active.bottom.label, status: active.bottom.status },
    ]),
  );
}

async function loadSlot(active: Session, which: 'top' | 'bottom'): Promise<void> {
  const slot = active[which];
  if (!slot.trackId) {
    slot.status = 'unset';
    refreshNotice();
    return;
  }
  slot.status = 'loading';
  refreshNotice();

  const cached = await loadCachedCues(active.movieId, slot.trackId);
  if (active.stopped) return;
  if (cached) {
    slot.index = new CueIndex(cached);
    slot.cues = cached.length;
    slot.status = 'cache';
    refreshNotice();
    return;
  }

  const resolved = await callMain<MainResolve>('resolve', { trackId: slot.trackId, allowSwitch: true }, 9000);
  if (active.stopped) return;
  if (!resolved) {
    slot.status = 'no-url';
    refreshNotice();
    return;
  }

  const file = await fetchSubtitleFile(resolved.url);
  if (active.stopped) return;
  if (!file.ok || !file.text) {
    slot.status = `fetch:${file.status ?? 'err'}`;
    refreshNotice();
    return;
  }

  const cues = parseSubtitle(resolved.profile, file.text);
  if (!cues.length) {
    slot.status = 'empty';
    refreshNotice();
    return;
  }

  const stats = cueStats(cues);
  if (isImageTrack(stats)) {
    slot.status = 'image';
    slot.cues = stats.total;
    refreshNotice();
    return;
  }

  const usable = textCuesOnly(cues);
  slot.index = new CueIndex(usable);
  slot.cues = usable.length;
  slot.status = 'ready';
  refreshNotice();
  void saveCachedCues(active.movieId, slot.trackId, usable, resolved.profile);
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
  if (active.noticeTimer) window.clearInterval(active.noticeTimer);
  active.overlay.destroy();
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
  const labelOf = (trackId: string | null): string =>
    state.tracks.find((t) => t.trackId === trackId)?.label ?? '';

  const overlay = createOverlay(container);
  applyOverlayVars(overlay);

  const active: Session = {
    movieId,
    overlay,
    tracks: state.tracks,
    stopped: false,
    noticeTimer: 0,
    top: { trackId: pair.top, label: labelOf(pair.top), index: null, offsetMs: settings.topOffsetMs, status: 'idle', cues: 0, lastKey: '', text: '' },
    bottom: { trackId: pair.bottom, label: labelOf(pair.bottom), index: null, offsetMs: settings.bottomOffsetMs, status: 'idle', cues: 0, lastKey: '', text: '' },
  };
  session = active;

  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(loop);
  active.noticeTimer = window.setInterval(refreshNotice, 500);
  refreshNotice();

  // top slot first: the user sees one language as soon as it parses
  void loadSlot(active, 'top').then(() => loadSlot(active, 'bottom'));
}

async function watch(): Promise<void> {
  if (!location.pathname.startsWith('/watch/')) {
    if (session) stop();
    return;
  }
  const state = await callMain<MainState>('state', {}, 4000);
  const movieId = state?.movieId ?? '';
  if (!movieId) return;
  if (!session || session.movieId !== movieId) await start(movieId);
}

export default defineContentScript({
  matches: ['https://www.netflix.com/*'],
  runAt: 'document_start',
  async main() {
    document.documentElement.dataset['tt'] = '0.2.0'; // diagnostics: isolated script alive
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
      const slotInfo = (slot: Slot) => ({
        trackId: slot.trackId,
        label: slot.label,
        status: slot.status,
        cues: slot.cues,
      });
      sendResponse({
        movieId: session?.movieId ?? null,
        tracks: session?.tracks ?? [],
        settings,
        status: session ? { top: slotInfo(session.top), bottom: slotInfo(session.bottom) } : null,
      });
      return true;
    });

    watchTimer = window.setInterval(() => void watch(), 1200);
    void watch();
  },
});
