import type { ClockSample, ResolvedUrl, Role, TrackMeta } from './types.js';

/** Order matters: WebVTT is the easiest format to parse and the one Netflix
 *  serves for `webvtt-lssdh-ios8`. */
export const FORMAT_PRIORITY = ['webvtt-lssdh-ios8', 'dfxp-ls-sdh', 'imsc1.1', 'simplesdh'] as const;

type RawTrack = Record<string, unknown>;

const asString = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function roleOf(track: RawTrack): Role {
  if (track['isForcedNarrative'] === true) return 'forced';
  const raw = asString(track['rawTrackType'] ?? track['trackType']).toLowerCase();
  if (raw.includes('closedcaption') || raw.includes('sdh')) return 'sdh';
  if (raw.includes('subtitle')) return 'subtitles';
  return 'unknown';
}

export function normalizeTracks(list: RawTrack[]): TrackMeta[] {
  const out: TrackMeta[] = [];
  for (const track of list) {
    if (!track || typeof track !== 'object') continue;
    if (track['isNoneTrack'] === true) continue;
    const trackId = asString(track['trackId']);
    if (!trackId) continue;
    const downloadables = track['ttDownloadables'] ?? track['downloadables'];
    out.push({
      trackId,
      bcp47: asString(track['bcp47'] ?? track['language']),
      label: asString(track['displayName'] ?? track['languageDescription'] ?? track['language']),
      role: roleOf(track),
      profiles: downloadables && typeof downloadables === 'object' ? Object.keys(downloadables as object) : [],
      isNone: false,
    });
  }
  return out;
}

/** Strategy A: URL already attached to the track object (older builds). */
export function embeddedUrl(track: RawTrack, preferred: readonly string[] = FORMAT_PRIORITY): ResolvedUrl | null {
  const downloadables = track['ttDownloadables'] ?? track['downloadables'];
  if (!downloadables || typeof downloadables !== 'object') return null;

  for (const profile of preferred) {
    const entry = (downloadables as Record<string, unknown>)[profile];
    if (!entry || typeof entry !== 'object') continue;
    const d = entry as Record<string, unknown>;
    const urls: unknown[] = d['downloadUrls']
      ? Object.values(d['downloadUrls'] as Record<string, unknown>)
      : Array.isArray(d['urls'])
        ? (d['urls'] as unknown[]).map((u) => (typeof u === 'string' ? u : (u as { url?: unknown } | null)?.url))
        : [];
    const url = urls.find((u): u is string => typeof u === 'string' && u.length > 0);
    if (url) return { url, profile };
  }
  return null;
}

/**
 * Netflix's player clock vs the media element clock. TTML/VTT times are on the
 * media timeline, so `video.currentTime` is the one we render against; a large
 * median here means the player clock is offset and must not be used for sync.
 */
export function clockDelta(samples: ClockSample[]): { medianMs: number | null; spreadMs: number | null; n: number } {
  const deltas = samples
    .filter((s) => Number.isFinite(s.playerMs) && Number.isFinite(s.videoSec))
    .map((s) => s.playerMs - s.videoSec * 1000)
    .sort((a, b) => a - b);
  if (deltas.length === 0) return { medianMs: null, spreadMs: null, n: 0 };
  const median = deltas[Math.floor(deltas.length / 2)] as number;
  const spread = Math.max(...deltas.map((d) => Math.abs(d - median)));
  return { medianMs: Math.round(median), spreadMs: Math.round(spread), n: deltas.length };
}

/** Human-readable reason a slot cannot be filled, used by the probe report. */
export function describeMissingUrl(meta: TrackMeta | undefined): string {
  if (!meta) return 'no track selected';
  if (meta.profiles.length === 0) return 'track object carries no downloadables (expect strategy C+D)';
  return `downloadables present (${meta.profiles.join(',')}) but no usable url`;
}
