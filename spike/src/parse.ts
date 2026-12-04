import { parseTTML } from './ttml.js';
import type { Cue } from './types.js';
import { parseVTT } from './vtt.js';

/** Pick the parser from the download profile, falling back to content sniffing. */
export function parseSubtitle(profile: string, text: string): Cue[] {
  const isVtt = /webvtt|vtt/i.test(profile) || text.trimStart().startsWith('WEBVTT');
  return isVtt ? parseVTT(text) : parseTTML(text);
}
