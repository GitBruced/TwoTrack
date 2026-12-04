import { browser } from 'wxt/browser';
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
  font: $<HTMLInputElement>('font'),
  fontOut: $<HTMLOutputElement>('fontOut'),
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

function fillSelect(select: HTMLSelectElement, value: string | null): void {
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

function render(): void {
  el.enabled.checked = settings.enabled;
  el.hideNative.checked = settings.hideNative;
  el.font.value = String(settings.fontSizePct);
  el.fontOut.textContent = `${settings.fontSizePct}%`;
  el.bottomPos.value = String(settings.bottomPct);
  el.bottomOut.textContent = `${settings.bottomPct}%`;
  el.topOffset.value = String(settings.topOffsetMs);
  el.topOut.textContent = `${settings.topOffsetMs}ms`;
  el.bottomOffset.value = String(settings.bottomOffsetMs);
  el.bottomOffsetOut.textContent = `${settings.bottomOffsetMs}ms`;

  fillSelect(el.top, settings.topTrackId);
  fillSelect(el.bottom, settings.bottomTrackId);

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

  el.font.addEventListener('input', () => {
    el.fontOut.textContent = `${el.font.value}%`;
  });
  el.font.addEventListener('change', () => void save({ fontSizePct: Number(el.font.value) }));

  el.bottomPos.addEventListener('input', () => {
    el.bottomOut.textContent = `${el.bottomPos.value}%`;
  });
  el.bottomPos.addEventListener('change', () => void save({ bottomPct: Number(el.bottomPos.value) }));

  el.topOffset.addEventListener('input', () => {
    el.topOut.textContent = `${el.topOffset.value}ms`;
  });
  el.topOffset.addEventListener('change', () => void save({ topOffsetMs: Number(el.topOffset.value) }));

  el.bottomOffset.addEventListener('input', () => {
    el.bottomOffsetOut.textContent = `${el.bottomOffset.value}ms`;
  });
  el.bottomOffset.addEventListener('change', () => void save({ bottomOffsetMs: Number(el.bottomOffset.value) }));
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
