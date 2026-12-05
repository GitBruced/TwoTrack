import { fontStack, isFontKey } from './fonts';
import type { FontKey } from './fonts';

export interface Settings {
  enabled: boolean;
  topTrackId: string | null;
  bottomTrackId: string | null;
  topOffsetMs: number;
  bottomOffsetMs: number;
  /** 100 = built-in reference size (top 3.2% / bottom 2.6% of player height) */
  topSizePct: number;
  bottomSizePct: number;
  /** 100 = line-height 1.0; default 125 */
  lineHeightPct: number;
  topFont: FontKey;
  bottomFont: FontKey;
  /** distance of the block from the bottom of the player, in % */
  bottomPct: number;
  /** hide Netflix's own subtitles while the overlay renders */
  hideNative: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  topTrackId: null,
  bottomTrackId: null,
  topOffsetMs: 0,
  bottomOffsetMs: 0,
  topSizePct: 100,
  bottomSizePct: 100,
  lineHeightPct: 125,
  topFont: 'system',
  bottomFont: 'system',
  bottomPct: 8,
  hideNative: true,
};

const clamp = (value: number, min: number, max: number, fallback: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

export function normalizeSettings(raw: unknown): Settings {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings> & { fontSizePct?: number };
  // v0.1 stored one shared size; migrate it into both slots
  const legacySize = clamp(Number(source.fontSizePct), 50, 200, 100);

  return {
    enabled: typeof source.enabled === 'boolean' ? source.enabled : DEFAULT_SETTINGS.enabled,
    topTrackId: typeof source.topTrackId === 'string' ? source.topTrackId : null,
    bottomTrackId: typeof source.bottomTrackId === 'string' ? source.bottomTrackId : null,
    topOffsetMs: clamp(Number(source.topOffsetMs), -5000, 5000, 0),
    bottomOffsetMs: clamp(Number(source.bottomOffsetMs), -5000, 5000, 0),
    topSizePct: clamp(Number(source.topSizePct ?? legacySize), 50, 200, 100),
    bottomSizePct: clamp(Number(source.bottomSizePct ?? legacySize), 50, 200, 100),
    lineHeightPct: clamp(Number(source.lineHeightPct), 90, 220, 125),
    topFont: isFontKey(source.topFont) ? source.topFont : DEFAULT_SETTINGS.topFont,
    bottomFont: isFontKey(source.bottomFont) ? source.bottomFont : DEFAULT_SETTINGS.bottomFont,
    bottomPct: clamp(Number(source.bottomPct), 2, 40, 8),
    hideNative: typeof source.hideNative === 'boolean' ? source.hideNative : DEFAULT_SETTINGS.hideNative,
  };
}

/** CSS custom properties the overlay reads; keeps styling decisions testable. */
export function overlayVars(settings: Settings): Record<string, string> {
  return {
    '--tt-top-scale': String(Math.round(settings.topSizePct) / 100),
    '--tt-bottom-scale': String(Math.round(settings.bottomSizePct) / 100),
    '--tt-line': String(Math.round(settings.lineHeightPct) / 100),
    '--tt-font-top': fontStack(settings.topFont),
    '--tt-font-bottom': fontStack(settings.bottomFont),
    '--tt-bottom': `${settings.bottomPct}%`,
  };
}
