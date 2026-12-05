import { browser } from 'wxt/browser';
import { FONT_KEYS, FONT_STACKS } from '../../src/lib/fonts';
import { DEFAULT_SETTINGS, normalizeSettings } from '../../src/lib/settings';
import type { Settings } from '../../src/lib/settings';
import type { TrackMeta } from '../../src/lib/types';

interface SlotInfo {
  trackId: string | null;
  label: string;
  status: string;
  cues: number;
}

interface UiState {
  movieId: string | null;
  tracks: TrackMeta[];
  settings: Settings;
  status: { top: SlotInfo; bottom: SlotInfo } | null;
}

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const el = {
  enabled: $<HTMLInputElement>('enabled'),
  top: $<HTMLSelectElement>('top'),
  bottom: $<HTMLSelectElement>('bottom'),
  swap: $<HTMLButtonElement>('swap'),
  reload: $<HTMLButtonElement>('reload'),
  topSize: $<HTMLInputElement>('topSize'),
  topSizeOut: $<HTMLOutputElement>('topSizeOut'),
  bottomSize: $<HTMLInputElement>('bottomSize'),
  bottomSizeOut: $<HTMLOutputElement>('bottomSizeOut'),
  lineHeight: $<HTMLInputElement>('lineHeight'),
  lineOut: $<HTMLOutputElement>('lineOut'),
  topFont: $<HTMLSelectElement>('topFont'),
  bottomFont: $<HTMLSelectElement>('bottomFont'),
  bottomPos: $<HTMLInputElement>('bottomPos'),
  bottomOut: $<HTMLOutputElement>('bottomOut'),
  topOffset: $<HTMLInputElement>('topOffset'),
  topOut: $<HTMLOutputElement>('topOut'),
  bottomOffset: $<HTMLInputElement>('bottomOffset'),
  bottomOffsetOut: $<HTMLOutputElement>('bottomOffsetOut'),
  hideNative: $<HTMLInputElement>('hideNative'),
  hint: $<HTMLParagraphElement>('hint'),
  status: $<HTMLElement>('status'),
};

let settings: Settings = DEFAULT_SETTINGS;
let tracks: TrackMeta[] = [];

function label(track: TrackMeta): string {
  const role = track.role === 'sdh' ? ' / CC' : track.role === 'forced' ? ' / forced' : '';
  return `${track.bcp47} · ${track.label}${role}`;
}

function describeStatus(info: SlotInfo): string {
  const status = info.status;
  if (status === 'ready') return `已載入 ${info.cues} 句`;
  if (status === 'cache') return `快取 ${info.cues} 句`;
  if (status === 'loading') return '載入中…';
  if (status === 'idle') return '待命';
  if (status === 'unset') return '未選擇';
  if (status === 'image') return '圖形字幕（暫不支援）';
  if (status === 'no-url') return '取不到字幕網址';
  if (status === 'empty') return '字幕檔沒有內容';
  if (status.startsWith('fetch:')) return `下載失敗 ${status.slice(6)}`;
  return status;
}

function statusLine(prefix: string, info: SlotInfo): string {
  const name = info.label || info.trackId || '—';
  return `${prefix} ${name} · ${describeStatus(info)}`;
}

function fillTracks(select: HTMLSelectElement, value: string | null): void {
  select.innerHTML = '';
  const none = document.createElement('option');
  none.value = '';
  none.textContent = '（自動）';
  select.appendChild(none);
  for (const track of tracks) {
    const option = document.createElement('option');
    option.value = track.trackId;
    option.textContent = label(track);
    select.appendChild(option);
  }
  select.value = value ?? '';
  select.disabled = tracks.length === 0;
}

function fillFonts(select: HTMLSelectElement, value: string): void {
  select.innerHTML = '';
  for (const key of FONT_KEYS) {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = FONT_STACKS[key].label;
    select.appendChild(option);
  }
  select.value = value;
}

function render(): void {
  el.enabled.checked = settings.enabled;
  el.hideNative.checked = settings.hideNative;

  el.topSize.value = String(settings.topSizePct);
  el.topSizeOut.textContent = `${settings.topSizePct}%`;
  el.bottomSize.value = String(settings.bottomSizePct);
  el.bottomSizeOut.textContent = `${settings.bottomSizePct}%`;
  el.lineHeight.value = String(settings.lineHeightPct);
  el.lineOut.textContent = `${settings.lineHeightPct}%`;

  fillFonts(el.topFont, settings.topFont);
  fillFonts(el.bottomFont, settings.bottomFont);

  el.bottomPos.value = String(settings.bottomPct);
  el.bottomOut.textContent = `${settings.bottomPct}%`;
  el.topOffset.value = String(settings.topOffsetMs);
  el.topOut.textContent = `${settings.topOffsetMs}ms`;
  el.bottomOffset.value = String(settings.bottomOffsetMs);
  el.bottomOffsetOut.textContent = `${settings.bottomOffsetMs}ms`;

  fillTracks(el.top, settings.topTrackId);
  fillTracks(el.bottom, settings.bottomTrackId);

  el.hint.textContent = tracks.length
    ? `此片有 ${tracks.length} 軌字幕；選「自動」＝音軌語言／介面語言。`
    : '在 Netflix 播放頁開啟後，這裡會列出可選字幕。';
}

async function save(patch: Partial<Settings>): Promise<void> {
  settings = normalizeSettings({ ...settings, ...patch });
  await browser.storage.sync.set({ settings });
  render();
}

async function loadState(): Promise<UiState | null> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return null;
  try {
    return (await browser.tabs.sendMessage(tab.id, { type: 'tt-ui-state' })) as UiState;
  } catch {
    return null;
  }
}

function bind(): void {
  el.enabled.addEventListener('change', () => void save({ enabled: el.enabled.checked }));
  el.hideNative.addEventListener('change', () => void save({ hideNative: el.hideNative.checked }));

  el.top.addEventListener('change', () => void save({ topTrackId: el.top.value || null }));
  el.bottom.addEventListener('change', () => void save({ bottomTrackId: el.bottom.value || null }));
  el.swap.addEventListener('click', () => {
    void save({ topTrackId: el.bottom.value || null, bottomTrackId: el.top.value || null });
  });
  el.reload.addEventListener('click', () => {
    void (async () => {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab?.id) await browser.tabs.sendMessage(tab.id, { type: 'tt-reload' }).catch(() => undefined);
    })();
  });

  const slider = (
    input: HTMLInputElement,
    output: HTMLOutputElement,
    template: (value: number) => string,
    commit: (value: number) => Partial<Settings>,
  ): void => {
    input.addEventListener('input', () => {
      output.textContent = template(Number(input.value));
    });
    input.addEventListener('change', () => void save(commit(Number(input.value))));
  };

  slider(el.topSize, el.topSizeOut, (v) => `${v}%`, (v) => ({ topSizePct: v }));
  slider(el.bottomSize, el.bottomSizeOut, (v) => `${v}%`, (v) => ({ bottomSizePct: v }));
  slider(el.lineHeight, el.lineOut, (v) => `${v}%`, (v) => ({ lineHeightPct: v }));
  slider(el.bottomPos, el.bottomOut, (v) => `${v}%`, (v) => ({ bottomPct: v }));
  slider(el.topOffset, el.topOut, (v) => `${v}ms`, (v) => ({ topOffsetMs: v }));
  slider(el.bottomOffset, el.bottomOffsetOut, (v) => `${v}ms`, (v) => ({ bottomOffsetMs: v }));

  el.topFont.addEventListener('change', () => void save({ topFont: el.topFont.value as Settings['topFont'] }));
  el.bottomFont.addEventListener('change', () => void save({ bottomFont: el.bottomFont.value as Settings['bottomFont'] }));
}

async function init(): Promise<void> {
  bind();
  const state = await loadState();
  if (state) {
    settings = normalizeSettings(state.settings);
    tracks = state.tracks;
    if (state.status) {
      el.status.textContent = `${statusLine('上：', state.status.top)}\n${statusLine('下：', state.status.bottom)}`;
    } else if (state.movieId) {
      el.status.textContent = `movie ${state.movieId} · 準備中`;
    } else {
      el.status.textContent = '尚未在播放頁載入';
    }
  } else {
    const stored = await browser.storage.sync.get('settings');
    settings = normalizeSettings(stored['settings']);
    el.status.textContent = '此頁沒有 TwoTrack（請在 Netflix 播放頁開啟）';
  }
  render();
}

void init();
