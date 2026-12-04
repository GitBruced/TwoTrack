import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cueStats, isImageTrack, textCuesOnly } from '../../src/lib/summary';
import { parseTTML } from '../../src/lib/ttml';
import { parseVTT } from '../../src/lib/vtt';
import type { Cue } from '../../src/lib/types';

const fixture = (name: string): string =>
  readFileSync(resolve(process.cwd(), 'dev/fixtures', name), 'utf8');

const cue = (text: string, image?: string): Cue => ({ start: 1, end: 2, text, ...(image ? { image } : {}) });

describe('cueStats', () => {
  it('counts image-only cues as images, not text', () => {
    const stats = cueStats([cue('hi'), cue('', 'data:image/png;base64,AA'), cue('there')]);
    expect(stats).toEqual({ total: 3, textCues: 2, imageCues: 1 });
  });
});

describe('isImageTrack', () => {
  it('flags a track whose cues are all images', () => {
    expect(isImageTrack(cueStats([cue('', 'img'), cue('', 'img')]))).toBe(true);
  });

  it('flags a mostly-image track at the threshold', () => {
    expect(isImageTrack(cueStats([cue('', 'img'), cue('', 'img'), cue('text')]))).toBe(true);
    expect(isImageTrack(cueStats([cue('', 'img'), cue('text'), cue('text')]))).toBe(false);
  });

  it('never flags an empty or text-only track', () => {
    expect(isImageTrack(cueStats([]))).toBe(false);
    expect(isImageTrack(cueStats([cue('a'), cue('b')]))).toBe(false);
  });

  it('accepts real fixtures', () => {
    const image = parseTTML(fixture('image-based.xml'));
    const text = parseTTML(fixture('en-ms.xml'));
    const vtt = parseVTT(fixture('ja.vtt'));
    expect(isImageTrack(cueStats(image))).toBe(true);
    expect(isImageTrack(cueStats(text))).toBe(false);
    expect(isImageTrack(cueStats(vtt))).toBe(false);
  });
});

describe('textCuesOnly', () => {
  it('keeps text cues and drops image-only ones', () => {
    const cues = [cue('a'), cue('', 'img'), cue('', 'img')];
    expect(textCuesOnly(cues).map((c) => c.text)).toEqual(['a']);
  });
});
