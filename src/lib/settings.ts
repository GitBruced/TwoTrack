export interface Settings {
  enabled: boolean;
  topTrackId: string | null;
  bottomTrackId: string | null;
  topOffsetMs: number;
  bottomOffsetMs: number;
  /** 100 = default size */
  fontSizePct: number;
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
  fontSizePct: 100,
  bottomPct: 8,
  hideNative: true,
};

const clamp = (value: number, min: number, max: number, fallback: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

export function normalizeSettings(raw: unknown): Settings {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>;
  return {
    enabled: typeof source.enabled === 'boolean' ? source.enabled : DEFAULT_SETTINGS.enabled,
    topTrackId: typeof source.topTrackId === 'string' ? source.topTrackId : null,
    bottomTrackId: typeof source.bottomTrackId === 'string' ? source.bottomTrackId : null,
    topOffsetMs: clamp(Number(source.topOffsetMs), -5000, 5000, 0),
    bottomOffsetMs: clamp(Number(source.bottomOffsetMs), -5000, 5000, 0),
    fontSizePct: clamp(Number(source.fontSizePct), 60, 160, 100),
    bottomPct: clamp(Number(source.bottomPct), 2, 40, 8),
    hideNative: typeof source.hideNative === 'boolean' ? source.hideNative : DEFAULT_SETTINGS.hideNative,
  };
}

/** CSS custom properties the overlay reads; keeps styling decisions testable. */
export function overlayVars(settings: Settings): Record<string, string> {
  return {
    '--tt-scale': String(Math.round(settings.fontSizePct) / 100),
    '--tt-bottom': `${settings.bottomPct}%`,
  };
}
