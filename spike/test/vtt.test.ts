import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseVTT, parseVttTime } from '../src/vtt.js';

const fixture = (name: string): string =>
  readFileSync(resolve(process.cwd(), 'spike/harness/fixtures', name), 'utf8');

describe('parseVttTime', () => {
  it('parses hh:mm:ss.mmm and mm:ss.mmm', () => {
    expect(parseVttTime('00:00:01.500')).toBe(1.5);
    expect(parseVttTime('01:02:03.004')).toBeCloseTo(3723.004, 3);
    expect(parseVttTime('02:03.250')).toBeCloseTo(123.25, 3);
  });
});

describe('parseVTT', () => {
  it('parses cues, strips tags, keeps speakers and line breaks', () => {
    const cues = parseVTT(fixture('ja.vtt'));
    expect(cues).toHaveLength(3);
    expect(cues[0]).toMatchObject({ start: 1, end: 3.5, text: 'おはよう 世界' });
    expect(cues[1]).toMatchObject({ start: 4, end: 6, text: '二行目\n二行目つづき' });
    expect(cues[2]).toMatchObject({ start: 7, end: 9, text: 'また明日' });
  });

  it('ignores NOTE blocks and the WEBVTT header', () => {
    const cues = parseVTT(fixture('ja.vtt'));
    expect(cues.some((c) => c.text.includes('註解'))).toBe(false);
    expect(cues.some((c) => c.text.includes('WEBVTT'))).toBe(false);
  });

  it('handles CRLF input', () => {
    const crlf = fixture('ja.vtt').replace(/\n/g, '\r\n');
    expect(parseVTT(crlf)).toHaveLength(3);
  });

  it('strips inline timestamp tags', () => {
    const cues = parseVTT('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n<00:00:01.500>hello');
    expect(cues[0]?.text).toBe('hello');
  });

  it('returns [] for a header-only document', () => {
    expect(parseVTT('WEBVTT\n\nNOTE nothing here')).toEqual([]);
  });
});
