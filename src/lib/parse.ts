import { parseTTML } from './ttml';
import type { Cue } from './types';
import { parseVTT } from './vtt';

/** Pick the parser from the download profile, falling back to content sniffing. */
export function parseSubtitle(profile: string, text: string): Cue[] {
  const isVtt = /webvtt|vtt/i.test(profile) || text.trimStart().startsWith('WEBVTT');
  return isVtt ? parseVTT(text) : parseTTML(text);
}
