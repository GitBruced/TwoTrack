import type { Cue } from './types.js';
import { finalize } from './ttml.js';

/** `hh:mm:ss.mmm` | `mm:ss.mmm` | `ss.mmm` → seconds */
export function parseVttTime(raw: string): number | null {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(raw.trim());
  if (!m) return null;
  const h = m[1] ? Number(m[1]) : 0;
  const frac = m[4] ? Number(`0.${m[4].padEnd(3, '0')}`) : 0;
  return h * 3600 + Number(m[2]) * 60 + Number(m[3]) + frac;
}

const TAG_RULES: Array<[RegExp, string]> = [
  [/<c(?:\.[^>]*)?>/g, ''],
  [/<\/c>/g, ''],
  [/<v(?:\s[^>]*)?>/g, ''],
  [/<\/v>/g, ''],
  [/<\d{2}:\d{2}(?::\d{2})?\.\d{3}>/g, ''],
  [/<\/?(?:b|i|u|lang)(?:\s[^>]*)?>/g, ''],
];

function cleanCueText(raw: string): string {
  let text = raw;
  for (const [re, replacement] of TAG_RULES) text = text.replace(re, replacement);
  text = text.replace(/<ruby>([\s\S]*?)<\/ruby>/g, (_m, inner: string) => inner.replace(/<rt>[\s\S]*?<\/rt>/g, '').replace(/<[^>]+>/g, ''));
  text = text.replace(/<[^>]+>/g, '');
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * WebVTT parser. Intentionally ignores STYLE/REGION/NOTE blocks and position
 * hints: the overlay owns layout, so only timing + text are kept.
 */
export function parseVTT(input: string): Cue[] {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = text.split(/\n{2,}/);
  const drafts: Array<{ start: number; end: number; text: string; inferredEnd: boolean }> = [];

  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim().length > 0);
    const first = lines[0];
    if (!first) continue;

    if (/^(WEBVTT|NOTE|STYLE|REGION)(\s|$)/.test(first)) {
      // a WEBVTT header block may also carry an X-TIMESTAMP-MAP line only
      continue;
    }

    const timingIndex = lines.findIndex((l) => l.includes('-->'));
    if (timingIndex < 0) continue;

    const timing = /^(\S+)\s*-->\s*(\S+)/.exec(lines[timingIndex] ?? '');
    if (!timing) continue;
    const start = parseVttTime(timing[1] ?? '');
    const end = parseVttTime(timing[2] ?? '');
    if (start === null || end === null) continue;

    const body = cleanCueText(lines.slice(timingIndex + 1).join('\n'));
    if (!body) continue;
    drafts.push({ start, end, text: body, inferredEnd: false });
  }

  return finalize(drafts);
}
