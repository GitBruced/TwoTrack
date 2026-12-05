import { CueIndex, joinCues } from '../src/lib/cues';
import { createOverlay } from '../src/lib/overlay';
import { parseSubtitle } from '../src/lib/parse';
import { normalizeTracks } from '../src/lib/probe-core';
import { resolveTrackUrl } from '../src/lib/resolve';
import type { Cue, TrackMeta } from '../src/lib/types';
import { installStub } from './player-stub';
import type { StubMode } from './player-stub';

interface Slot {
  trackId: string;
  url: string | null;
  via: string | null;
  profile: string | null;
  index: CueIndex | null;
  cues: number;
  error: string | null;
}

interface HarnessState {
  mode: StubMode;
  top: Slot;
  bottom: Slot;
  text: { top: string; bottom: string };
  insidePlayer: boolean;
  switches: number;
  errors: string[];
}

const video = document.getElementById('video') as HTMLVideoElement;
const playerEl = document.getElementById('player') as HTMLElement;
const statusEl = document.getElementById('status') as HTMLElement;
const modeEl = document.getElementById('mode') as HTMLSelectElement;

const overlay = createOverlay(playerEl);
let manual: { top: string; bottom: string } | null = null;
const errors: string[] = [];
let stub = installStub('A', video);
let mode: StubMode = 'A';
let top: Slot = emptySlot('T:ja');
let bottom: Slot = emptySlot('T:en');

function emptySlot(trackId: string): Slot {
  return { trackId, url: null, via: null, profile: null, index: null, cues: 0, error: null };
}

function player(): Record<string, any> | null {
  const nf = (window as any).netflix;
  const api = nf?.appContext?.state?.playerApp?.getAPI?.();
  const vp = api?.videoPlayer;
  const id = vp?.getAllPlayerSessionIds?.()?.[0];
  return id ? vp.getVideoPlayerBySessionId?.(id) : null;
}

function graphRoot(): unknown {
  return (window as any).netflix?.player?.MediaSession?.lastPlayingPlayer ?? player();
}

function metaOf(trackId: string): TrackMeta | undefined {
  const tracks = normalizeTracks(player()?.getTimedTextTrackList?.() ?? []);
  return tracks.find((t) => t.trackId === trackId);
}

function rawOf(trackId: string): Record<string, unknown> | undefined {
  return (player()?.getTimedTextTrackList?.() ?? []).find((t: any) => t?.trackId === trackId);
}

function setMode(next: StubMode): void {
  mode = next;
  stub = installStub(next, video);
  top = emptySlot('T:ja');
  bottom = emptySlot('T:en');
  errors.length = 0;
  render();
}

async function fillSlot(slot: Slot): Promise<Slot> {
  const meta = metaOf(slot.trackId);
  if (!meta) {
    slot.error = 'track missing';
    errors.push(`${slot.trackId}: track missing`);
    return slot;
  }
  const previous = player()?.getTimedTextTrack?.();
  const resolved = await resolveTrackUrl(meta, rawOf(slot.trackId), {
    now: () => performance.now(),
    sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
    getGraphRoot: graphRoot,
    setTimedTextTrack: (raw) => player()?.setTimedTextTrack?.(raw),
  }, { allowSwitch: true, previousTrack: previous, pollMs: 100, timeoutMs: 3000 });

  if (!resolved) {
    slot.error = 'no url';
    errors.push(`${slot.trackId}: no url (mode ${mode})`);
    return slot;
  }

  try {
    const response = await fetch(resolved.url, { credentials: 'include' });
    const text = await response.text();
    const cues: Cue[] = parseSubtitle(resolved.profile, text);
    slot.url = resolved.url;
    slot.via = resolved.via;
    slot.profile = resolved.profile;
    slot.index = new CueIndex(cues);
    slot.cues = cues.length;
    if (cues.some((c) => c.image)) errors.push(`${slot.trackId}: contains image-based cues`);
  } catch (err) {
    slot.error = String(err);
    errors.push(`${slot.trackId}: fetch failed ${String(err)}`);
  }
  return slot;
}

async function resolveAll(): Promise<HarnessState> {
  errors.length = 0;
  [top, bottom] = await Promise.all([fillSlot(emptySlot('T:ja')), fillSlot(emptySlot('T:en'))]);
  render();
  return state();
}

function seek(t: number): void {
  video.currentTime = t;
  render();
}

function render(): void {
  const textTop = manual ? manual.top : top.index ? joinCues(top.index.find(video.currentTime)) : '';
  const textBottom = manual ? manual.bottom : bottom.index ? joinCues(bottom.index.find(video.currentTime)) : '';
  overlay.update(textTop, textBottom);

  const describe = (slot: Slot): string =>
    slot.error
      ? `<span class="bad">${slot.error}</span>`
      : slot.url
        ? `${slot.via} · ${slot.profile} · ${slot.cues} cues · ${slot.url}`
        : '未解析';

  statusEl.innerHTML = [
    `mode=${mode}  t=${video.currentTime.toFixed(2)}s  switches=${stub.switches}`,
    `top   ${top.trackId}: ${describe(top)}`,
    `bottom ${bottom.trackId}: ${describe(bottom)}`,
    `overlay: ${JSON.stringify({ top: textTop, bottom: textBottom })}`,
    errors.length ? `errors:\n- ${errors.join('\n- ')}` : 'errors: none',
  ].join('\n');
}

function state(): HarnessState {
  const shadow = overlay.root.shadowRoot;
  const read = (slot: 'top' | 'bottom'): string => shadow?.querySelector<HTMLElement>(`[data-slot="${slot}"]`)?.textContent ?? '';
  const slim = (slot: Slot) => ({
    trackId: slot.trackId,
    url: slot.url,
    via: slot.via,
    profile: slot.profile,
    cues: slot.cues,
    error: slot.error,
  });
  return {
    mode,
    top: slim(top) as unknown as Slot,
    bottom: slim(bottom) as unknown as Slot,
    text: { top: read('top'), bottom: read('bottom') },
    insidePlayer: playerEl.contains(overlay.root),
    switches: stub.switches,
    errors: [...errors],
  };
}

let raf = 0;
const tick = (): void => {
  render();
  raf = requestAnimationFrame(tick);
};
cancelAnimationFrame(raf);
tick();

document.getElementById('mode')?.addEventListener('change', () => setMode(modeEl.value as StubMode));
document.getElementById('resolve')?.addEventListener('click', () => void resolveAll());
document.getElementById('fs')?.addEventListener('click', () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void playerEl.requestFullscreen();
});
document.querySelectorAll<HTMLElement>('[data-seek]').forEach((el) => {
  el.addEventListener('click', () => seek(Number(el.dataset['seek'])));
});

(window as any).__harness = {
  setMode,
  resolveAll,
  seek,
  state,
  /** pause the rAF text and pin arbitrary rows (layout tests) */
  setManual: (manualTop: string | null, manualBottom = '') => {
    manual = manualTop === null ? null : { top: manualTop, bottom: manualBottom };
    render();
  },
  setNotice: (text: string) => overlay.notice(text),
};
render();
