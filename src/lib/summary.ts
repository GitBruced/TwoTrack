import type { Cue } from './types';

export interface CueStats {
  total: number;
  textCues: number;
  imageCues: number;
}

export function cueStats(cues: Cue[]): CueStats {
  let imageCues = 0;
  for (const cue of cues) if (cue.image && !cue.text) imageCues++;
  return { total: cues.length, textCues: cues.length - imageCues, imageCues };
}

/**
 * Netflix serves some CJK tracks as IMSC bitmaps. When most cues are images the
 * track cannot be rendered as text, so the UI must say so instead of showing
 * blank rows.
 */
export function isImageTrack(stats: CueStats, threshold = 0.5): boolean {
  if (stats.total === 0) return false;
  if (stats.textCues === 0) return true;
  return stats.imageCues / stats.total >= threshold;
}

export function textCuesOnly(cues: Cue[]): Cue[] {
  return cues.filter((cue) => !(cue.image && !cue.text));
}
