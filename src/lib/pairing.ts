import type { Role, TrackMeta } from './types';

/** Chinese needs an explicit script tag on Netflix; everything else drops the region. */
const LANG_MAP: Record<string, string> = {
  'zh-tw': 'zh-Hant',
  'zh-hk': 'zh-Hant',
  'zh-mo': 'zh-Hant',
  'zh-cn': 'zh-Hans',
  'zh-sg': 'zh-Hans',
  zh: 'zh-Hans',
  'pt-br': 'pt',
  'es-419': 'es',
};

export function mapUiLang(tag: string): string {
  const lower = tag.toLowerCase();
  const exact = LANG_MAP[lower];
  if (exact) return exact;
  return lower.split('-')[0] ?? lower;
}

const ROLE_RANK: Record<Role, number> = { subtitles: 0, unknown: 1, sdh: 2, forced: 9 };

/**
 * Pick the best track for one language: plain subtitles beat SDH, forced
 * narrative tracks are only usable when nothing else exists.
 */
export function pickTrack(tracks: TrackMeta[], languages: string[]): TrackMeta | undefined {
  const candidates = tracks.filter((t) => !t.isNone);
  for (const lang of languages) {
    const matches = candidates.filter((t) => t.bcp47.toLowerCase() === lang.toLowerCase());
    if (matches.length === 0) continue;
    return matches.sort((a, b) => ROLE_RANK[a.role] - ROLE_RANK[b.role])[0];
  }
  return undefined;
}

export interface SlotChoice {
  top: string | null;
  bottom: string | null;
}

/**
 * Two slots, both user-selectable. Saved ids win; otherwise top follows the
 * audio language, bottom follows the UI language, and the two never collide.
 */
export function chooseSlots(
  tracks: TrackMeta[],
  saved: { top?: string | null; bottom?: string | null },
  audioBcp47: string | null,
  uiLang: string,
): SlotChoice {
  const exists = (id: string | null | undefined): id is string =>
    Boolean(id) && tracks.some((t) => t.trackId === id);

  const top = exists(saved.top)
    ? saved.top
    : pickTrack(tracks, [audioBcp47 ?? '', 'en', 'ja'])?.trackId
      ?? pickTrack(tracks, [mapUiLang(uiLang)])?.trackId
      ?? tracks[0]?.trackId
      ?? null;

  const topLang = tracks.find((t) => t.trackId === top)?.bcp47.toLowerCase();
  const pool = tracks.filter((t) => t.trackId !== top && t.role !== 'forced');
  const otherLang = pool.filter((t) => t.bcp47.toLowerCase() !== topLang);

  const bottom = exists(saved.bottom) && saved.bottom !== top
    ? saved.bottom
    : (() => {
        const wanted = [mapUiLang(uiLang), audioBcp47 ?? ''];
        for (const lang of wanted) {
          const found = pickTrack(otherLang, [lang]);
          if (found) return found.trackId;
        }
        // no different-language match for the wanted languages: take any other
        // language first, and only then a same-language track (e.g. SDH)
        const fallback = otherLang[0] ?? pickTrack(pool, wanted) ?? pool[0];
        return fallback?.trackId ?? null;
      })();

  return { top, bottom };
}
