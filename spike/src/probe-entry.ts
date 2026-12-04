/**
 * TwoTrack M0 probe — runs in the page's MAIN world on netflix.com.
 * No extension APIs are used here: everything (including the JSON export)
 * happens in page context. Nothing is uploaded anywhere.
 *
 * v0.2.0: the player object exists BEFORE its track list / <video> element do,
 * so collection is a watchdog, not a one-shot boot (v0.1.0 filled the language
 * dropdowns from an empty list and never retried).
 */
import { clockDelta, describeMissingUrl, embeddedUrl, normalizeTracks } from './probe-core.js';
import { fetchSubtitleText, hasBridge } from './net.js';
import { parseSubtitle } from './parse.js';
import { resolveTrackUrl } from './resolve.js';
import type { ClockSample, Cue, TrackMeta } from './types.js';

const VERSION = '0.3.1';
const PANEL_ID = 'twotrack-m0-panel';

// injection marker: lets the smoke test (and you, in DevTools) confirm the
// MAIN-world content script is alive on the page
(window as any).__twotrackProbe = { version: VERSION, at: location.pathname, at_time: Date.now() };

type Status = 'pass' | 'fail' | 'skip' | 'todo';
interface Check {
  id: string;
  label: string;
  status: Status;
  detail: string;
}
interface HarvestLog {
  trackId: string;
  via: string | null;
  profile: string | null;
  elapsedMs: number | null;
  url?: string;
  error?: string;
}
interface FetchLog {
  trackId: string;
  status: number | null;
  bytes: number;
  cues: number;
  imageCues: number;
  firstLines: string[];
  via?: string;
  contentType?: string;
  error?: string;
}

const checks = new Map<string, Check>();
const notes: string[] = [];
const harvests: HarvestLog[] = [];
const fetches: FetchLog[] = [];
const clockSamples: ClockSample[] = [];

let panel: HTMLElement | null = null;
let marker: HTMLElement | null = null;
let movieId = '';
let movieSwitches = 0;
let booted = false;
let booting = false;
let refreshing = false;
let refreshTimer = 0;

/** what the watchdog already collected, so each source is read exactly once */
const scan = { trackCount: -1, clockDone: false, clockRunning: false, movieId: '' };

/* ---------- netflix access ---------- */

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
  const watch = ids.filter((id) => /watch/i.test(String(id)));
  const id = watch[watch.length - 1] ?? ids[ids.length - 1];
  if (!id) return null;
  try {
    return vp.getVideoPlayerBySessionId?.(id) ?? null;
  } catch {
    return null;
  }
}

function graphRoot(p: AnyPlayer | null): unknown {
  return nf()?.player?.MediaSession?.lastPlayingPlayer ?? p;
}

function videoEl(): HTMLVideoElement | null {
  return document.querySelector<HTMLVideoElement>('video');
}

const sleep = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));

async function waitForPlayer(timeoutMs: number): Promise<AnyPlayer | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const p = currentPlayer();
    if (p && p.getTimedTextTrackList) return p;
    await sleep(250);
  }
  return null;
}

/* ---------- checks ---------- */

function setCheck(id: string, label: string, status: Status, detail: string): void {
  checks.set(id, { id, label, status, detail });
  renderPanel();
}

function safeMovieId(p: AnyPlayer | null): string {
  try {
    return String(p?.getMovieId?.() ?? '');
  } catch {
    return '';
  }
}

function collectSession(p: AnyPlayer): void {
  const id = safeMovieId(p);
  movieId = id;
  const api = {
    list: typeof p.getTimedTextTrackList === 'function',
    setTrack: typeof p.setTimedTextTrack === 'function',
    getTrack: typeof p.getTimedTextTrack === 'function',
    time: typeof p.getCurrentTime === 'function',
    audio: typeof p.getAudioTrackList === 'function',
  };
  setCheck(
    'S1',
    'player API + movieId',
    id ? 'pass' : 'fail',
    id ? `movieId=${id} api=${JSON.stringify(api)}` : `player found but getMovieId() empty api=${JSON.stringify(api)}`,
  );
}

function collectTracks(p: AnyPlayer): TrackMeta[] {
  let raw: Record<string, unknown>[] = [];
  try {
    raw = p.getTimedTextTrackList?.() ?? [];
  } catch {
    raw = [];
  }
  const tracks = normalizeTracks(raw);

  const withEmbedded = tracks.filter((t) => {
    const r = raw.find((x) => x?.['trackId'] === t.trackId);
    return r ? embeddedUrl(r) !== null : false;
  });

  setCheck(
    'S2',
    'track list',
    tracks.length > 0 ? 'pass' : 'todo',
    tracks.length
      ? `${tracks.length} tracks — ` + tracks.slice(0, 8).map((t) => `${t.bcp47}/${t.role}`).join(', ')
      : '等待 track list 載入…',
  );
  setCheck(
    'S3',
    'strategy A: url on track object',
    withEmbedded.length > 0 ? 'pass' : 'skip',
    withEmbedded.length
      ? `${withEmbedded.length}/${tracks.length} tracks carry a url (${withEmbedded[0]?.profiles.join(',')})`
      : tracks.length
        ? 'no downloadables on track objects → strategy C+D needed'
        : '等待 track list…',
  );

  let audio: unknown[] = [];
  try {
    audio = p.getAudioTrackList?.() ?? [];
  } catch {
    audio = [];
  }
  const audioLangs = audio.map((a: any) => a?.bcp47 ?? a?.language).filter(Boolean);
  setCheck('S10', 'audio track language', audioLangs.length ? 'pass' : 'skip', audioLangs.join(', ') || 'getAudioTrackList() not usable');

  return tracks;
}

async function collectClock(p: AnyPlayer): Promise<void> {
  const v = videoEl();
  if (!v) return;
  clockSamples.length = 0;
  for (let i = 0; i < 5; i++) {
    let playerMs = Number.NaN;
    try {
      playerMs = Number(p.getCurrentTime?.());
    } catch {
      playerMs = Number.NaN;
    }
    clockSamples.push({ playerMs, videoSec: v.currentTime });
    await sleep(100);
  }
  const delta = clockDelta(clockSamples);
  // player.getCurrentTime() is quantized (~250ms steps on the 2026-12 build), so
  // sub-100ms agreement is not measurable here. Rendering uses video.currentTime
  // either way; this check only proves the player clock is not wildly offset.
  const ok = delta.medianMs !== null && Math.abs(delta.medianMs) <= 250;
  setCheck(
    'S7',
    'player clock vs video.currentTime',
    ok ? 'pass' : 'fail',
    delta.medianMs === null
      ? 'no samples'
      : `median=${delta.medianMs}ms spread=${delta.spreadMs}ms n=${delta.n}（player clock 量化約 250ms；overlay 用 video.currentTime）`,
  );
}

/* ---------- harvest + fetch (S4–S6) ---------- */

function selectedTrackId(which: 'top' | 'bottom'): string {
  const el = document.getElementById(`tt-${which}-track`) as HTMLSelectElement | null;
  return el?.value ?? '';
}

async function harvestAndFetch(): Promise<void> {
  harvests.length = 0;
  fetches.length = 0;

  const p = currentPlayer();
  if (!p) {
    notes.push('harvest: no player');
    renderPanel();
    return;
  }
  const raw = (() => {
    try {
      return p.getTimedTextTrackList?.() ?? [];
    } catch {
      return [];
    }
  })() as Record<string, unknown>[];
  const tracks = normalizeTracks(raw);
  const previous = (() => {
    try {
      return p.getTimedTextTrack?.();
    } catch {
      return undefined;
    }
  })();

  for (const which of ['top', 'bottom'] as const) {
    const trackId = selectedTrackId(which);
    const meta = tracks.find((t) => t.trackId === trackId);
    if (!trackId || !meta) {
      notes.push(`harvest ${which}: no track selected`);
      continue;
    }

    const started = performance.now();
    let resolved = null as Awaited<ReturnType<typeof resolveTrackUrl>>;
    try {
      resolved = await resolveTrackUrl(
        meta,
        raw.find((r) => r?.['trackId'] === trackId),
        {
          now: () => performance.now(),
          sleep,
          getGraphRoot: () => graphRoot(p),
          setTimedTextTrack: (t) => p.setTimedTextTrack?.(t),
        },
        { allowSwitch: true, previousTrack: previous, pollMs: 100, timeoutMs: 3000 },
      );
    } catch (err) {
      notes.push(`harvest ${which}: threw ${String(err)}`);
    }

    const log: HarvestLog = {
      trackId,
      via: resolved?.via ?? null,
      profile: resolved?.profile ?? null,
      elapsedMs: resolved?.elapsedMs ?? Math.round(performance.now() - started),
    };
    if (resolved) {
      log.url = resolved.url;
      const fetched = await fetchSubtitleText(resolved.url);
      if (fetched.ok && fetched.text) {
        const cues: Cue[] = parseSubtitle(resolved.profile, fetched.text);
        fetches.push({
          trackId,
          status: fetched.status,
          bytes: fetched.text.length,
          cues: cues.length,
          imageCues: cues.filter((c) => c.image).length,
          firstLines: cues.slice(0, 3).map((c) => `${c.start.toFixed(2)}-${c.end.toFixed(2)} ${c.text.replace(/\n/g, ' / ') || '[image]'}`),
          via: fetched.via,
          contentType: fetched.contentType ?? '',
        });
      } else {
        fetches.push({
          trackId,
          status: fetched.status,
          bytes: 0,
          cues: 0,
          imageCues: 0,
          firstLines: [],
          via: fetched.via,
          error: fetched.error ?? `HTTP ${fetched.status ?? '?'}`,
        });
      }
    } else {
      log.error = describeMissingUrl(meta);
    }
    harvests.push(log);
  }

  const okHarvest = harvests.some((h) => h.url);
  setCheck(
    'S4',
    'resolve url (C+D switch)',
    okHarvest ? 'pass' : 'fail',
    harvests.length
      ? harvests.map((h) => `${h.trackId}:${h.via ?? 'none'} ${h.elapsedMs ?? '-'}ms${h.error ? ` (${h.error})` : ''}`).join(' | ')
      : '未選擇軌道（選單是否已載入？）',
  );

  const fetched = fetches.filter((f) => f.status === 200);
  setCheck(
    'S5',
    'fetch url after switching back',
    fetched.length > 0 ? 'pass' : 'fail',
    fetches.length
      ? fetches.map((f) => `${f.trackId}:${f.status ?? 'ERR'} ${f.bytes}B via=${f.via ?? '-'}${f.error ? ` (${f.error})` : ''}`).join(' | ')
      : '沒有可 fetch 的 URL',
  );

  const withCues = fetches.filter((f) => f.cues > 0);
  setCheck(
    'S6',
    'parse content',
    withCues.length > 0 ? 'pass' : 'fail',
    withCues.length
      ? withCues.map((f) => `${f.trackId}: ${f.cues} cues, images=${f.imageCues}, 「${f.firstLines[0] ?? ''}」`).join(' | ')
      : 'no cue parsed',
  );
  renderPanel();
}

/* ---------- S8 marker ---------- */

function describeEl(el: Element): string {
  const cls = typeof el.className === 'string' && el.className.trim()
    ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}`
    : '';
  return `<${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls}>`;
}

function toggleMarker(): void {
  if (marker) {
    marker.remove();
    marker = null;
    renderPanel();
    return;
  }
  const v = videoEl();
  const container =
    (document.querySelector('[data-uia="video-canvas"]') as HTMLElement | null) ??
    (document.querySelector('.watch-video--player-view') as HTMLElement | null) ??
    v?.parentElement ??
    null;

  if (!v || !container) {
    setCheck('S8', 'overlay inside player container', 'skip', 'no video/container found');
    return;
  }
  const computed = getComputedStyle(container);
  if (computed.position === 'static') container.style.position = 'relative';

  marker = document.createElement('div');
  marker.textContent = 'TWOTRACK OVERLAY 標記';
  marker.style.cssText =
    'position:absolute;left:50%;top:18%;transform:translateX(-50%);padding:6px 10px;background:rgba(0,0,0,.75);color:#80ff9f;font:600 16px/1.2 sans-serif;border:2px solid #80ff9f;border-radius:6px;pointer-events:none;z-index:2147483000;';
  container.appendChild(marker);

  setCheck('S8', 'overlay inside player container', 'todo', `marker in ${describeEl(container)} — 請按全螢幕後回報`);
  renderPanel();
}

function reportMarker(visible: boolean): void {
  setCheck(
    'S8',
    'overlay inside player container',
    visible ? 'pass' : 'fail',
    visible ? 'fullscreen 下標記可見' : 'fullscreen 下標記不可見 → 需改掛載點',
  );
}

/* ---------- watchdog: tracks / clock / S9 ---------- */

async function refresh(p: AnyPlayer): Promise<void> {
  if (refreshing) return;
  refreshing = true;
  try {
    const id = safeMovieId(p);
    if (id && scan.movieId && id !== scan.movieId) {
      movieSwitches++;
      notes.push(`movieId ${scan.movieId} → ${id}（S9：M1 必須在此清空 overlay 與快取閘門）`);
      scan.trackCount = -1;
      scan.clockDone = false;
      setCheck('S9', 'movie id change detected', 'pass', `${movieSwitches} 次，最新=${id}`);
      collectSession(p); // refresh S1 detail so it does not show the previous title
    }
    if (id) {
      scan.movieId = id;
      movieId = id;
    }

    let raw: Record<string, unknown>[] = [];
    try {
      raw = p.getTimedTextTrackList?.() ?? [];
    } catch {
      raw = [];
    }
    if (raw.length !== scan.trackCount) {
      scan.trackCount = raw.length;
      if (raw.length > 0) {
        collectTracks(p);
        fillTrackSelects(normalizeTracks(raw));
      } else {
        setCheck('S2', 'track list', 'todo', 'player 已就緒，等待 track list 載入…');
      }
    }

    if (!scan.clockDone && !scan.clockRunning && videoEl()) {
      scan.clockRunning = true;
      try {
        await collectClock(p);
      } finally {
        scan.clockDone = true;
        scan.clockRunning = false;
      }
    }
  } finally {
    refreshing = false;
    updateStatusLine();
  }
}

function rescan(): void {
  scan.trackCount = -1;
  scan.clockDone = false;
  notes.push('手動重新掃描');
  const p = currentPlayer();
  if (p) void refresh(p);
  renderPanel();
}

/* ---------- panel ---------- */

function buildPanel(): void {
  if (panel) return;
  const el = document.createElement('div');
  el.id = PANEL_ID;
  el.style.cssText =
    'position:fixed;left:12px;bottom:12px;width:400px;max-height:62vh;overflow:auto;z-index:2147483647;' +
    'background:rgba(8,8,8,.94);color:#ddd;font:12px/1.45 ui-monospace,Consolas,monospace;border:1px solid #555;border-radius:8px;padding:10px;';
  el.addEventListener('keydown', (e) => e.stopPropagation());

  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
      <strong style="color:#80ff9f">TwoTrack M0 probe v${VERSION}</strong>
      <button data-act="rescan" style="background:#222;color:#9f9;border:1px solid #444;border-radius:4px;padding:2px 6px;font:inherit;cursor:pointer">重新掃描</button>
    </div>
    <div id="tt-status" style="color:#888;margin-bottom:6px">tracks: - · video: no</div>
    <div id="tt-checks"></div>
    <div style="margin:8px 0;border-top:1px solid #333;padding-top:8px">
      <div style="margin-bottom:4px">主軌 <select id="tt-top-track" style="max-width:100%"></select></div>
      <div style="margin-bottom:6px">副軌 <select id="tt-bottom-track" style="max-width:100%"></select></div>
      <button data-act="harvest">S4–S6 抓兩軌 URL 並驗證</button>
      <button data-act="marker">S8 標記 overlay</button>
      <button data-act="seen-ok">看得到</button>
      <button data-act="seen-bad">看不到</button>
    </div>
    <div style="border-top:1px solid #333;padding-top:8px">
      <button data-act="export">匯出 JSON</button>
      <button data-act="copy">複製</button>
      <textarea id="tt-report" spellcheck="false" style="width:100%;height:90px;margin-top:6px;background:#111;color:#9f9;border:1px solid #333;font:11px monospace;display:none"></textarea>
    </div>
    <div id="tt-notes" style="margin-top:6px;color:#888;white-space:pre-wrap"></div>`;

  el.addEventListener('click', (e) => {
    const button = (e.target as HTMLElement).closest('button');
    if (!button) return;
    const act = button.dataset['act'];
    if (act === 'rescan') rescan();
    if (act === 'harvest') void harvestAndFetch();
    if (act === 'marker') toggleMarker();
    if (act === 'seen-ok') reportMarker(true);
    if (act === 'seen-bad') reportMarker(false);
    if (act === 'export') exportReport(false);
    if (act === 'copy') exportReport(true);
  });

  document.documentElement.appendChild(el);
  panel = el;
}

function fillTrackSelects(tracks: TrackMeta[]): void {
  for (const which of ['top', 'bottom'] as const) {
    const select = document.getElementById(`tt-${which}-track`) as HTMLSelectElement | null;
    if (!select) continue;
    const current = select.value;
    select.innerHTML = '';
    for (const t of tracks) {
      const option = document.createElement('option');
      option.value = t.trackId;
      option.textContent = `${t.bcp47} · ${t.label} (${t.role})`;
      select.appendChild(option);
    }
    const keep = current && tracks.some((t) => t.trackId === current) ? current : '';
    const preferred = which === 'top' ? 'ja' : 'zh';
    select.value = keep || tracks.find((t) => t.bcp47.startsWith(preferred))?.trackId || tracks[0]?.trackId || '';
  }
}

function updateStatusLine(): void {
  const el = panel?.querySelector('#tt-status');
  if (!el) return;
  const active = (() => {
    try {
      return currentPlayer()?.getTimedTextTrack?.()?.bcp47 ?? '-';
    } catch {
      return '-';
    }
  })();
  el.textContent = `tracks: ${scan.trackCount < 0 ? '-' : scan.trackCount} · active: ${active} · video: ${videoEl() ? 'yes' : 'no'} · movie: ${movieId || '-'}`;
}

function renderPanel(): void {
  if (!panel) return;
  const list = panel.querySelector('#tt-checks');
  if (list) {
    const icon: Record<Status, string> = { pass: '✅', fail: '❌', skip: '⏭', todo: '⬜' };
    list.innerHTML = [...checks.values()]
      .map((c) => `<div style="margin:2px 0">${icon[c.status]} <b>${c.id}</b> ${c.label}<br><span style="color:#9a9a9a">${escapeHtml(c.detail)}</span></div>`)
      .join('');
  }
  const notesEl = panel.querySelector('#tt-notes');
  if (notesEl) notesEl.textContent = notes.slice(-6).join('\n');
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] ?? ch));
}

/* ---------- report ---------- */

function buildReport(): Record<string, unknown> {
  return {
    tool: 'twotrack-m0-probe',
    version: VERSION,
    exportedAt: new Date().toISOString(),
    href: location.href,
    userAgent: navigator.userAgent,
    movieId,
    movieSwitches,
    activeTrack: (() => {
      try {
        const t = currentPlayer()?.getTimedTextTrack?.();
        return t ? { trackId: t.trackId, bcp47: t.bcp47, displayName: t.displayName } : null;
      } catch {
        return null;
      }
    })(),
    checks: [...checks.values()],
    tracks: normalizeTracks((() => {
      try {
        return currentPlayer()?.getTimedTextTrackList?.() ?? [];
      } catch {
        return [];
      }
    })()),
    clockSamples,
    clockDelta: clockDelta(clockSamples),
    harvests,
    fetches,
    notes,
  };
}

function exportReport(copyOnly: boolean): void {
  const text = JSON.stringify(buildReport(), null, 2);
  const area = document.getElementById('tt-report') as HTMLTextAreaElement | null;
  if (area) {
    area.style.display = 'block';
    area.value = text;
    area.select();
  }
  if (copyOnly) {
    void navigator.clipboard?.writeText(text).catch(() => notes.push('clipboard write failed'));
  } else {
    const blob = new Blob([text], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `twotrack-m0-${movieId || 'report'}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  console.log('[twotrack-m0] report', text);
}

/* ---------- boot ---------- */

async function boot(): Promise<void> {
  if (booting || booted) return;
  if (!location.pathname.startsWith('/watch/')) return;
  booting = true;
  buildPanel();
  void hasBridge(); // pre-warm the isolated bridge so the first harvest is instant
  setCheck('S0', 'page', 'pass', location.href);
  setCheck('S2', 'track list', 'todo', '等待播放器與 track list…');
  setCheck('S7', 'player clock vs video.currentTime', 'todo', '等待 <video> 元素…');
  setCheck('S9', 'movie id change detected', 'todo', '換集後會自動記錄');

  const p = await waitForPlayer(90_000);
  if (!p) {
    setCheck('S1', 'player API', 'fail', '90s 內找不到 videoPlayer（請先按播放）');
    booting = false;
    return;
  }
  booted = true;
  booting = false;

  collectSession(p);
  scan.movieId = safeMovieId(p);
  await refresh(p);
  if (!refreshTimer) {
    refreshTimer = window.setInterval(() => {
      const cur = currentPlayer();
      if (cur) void refresh(cur);
    }, 1200);
  }
  updateStatusLine();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => void boot(), { once: true });
else void boot();

window.setInterval(() => {
  if (!booted) void boot();
}, 3000);
