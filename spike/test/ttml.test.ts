import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { localName, parseClockValue, parseTTML } from '../src/ttml.js';
import type { TimingContext } from '../src/ttml.js';

const fixture = (name: string): string =>
  readFileSync(resolve(process.cwd(), 'spike/harness/fixtures', name), 'utf8');

const ctx: TimingContext = { tickRate: 10_000_000, frameRate: 24, frameRateMultiplier: 1 };

describe('parseClockValue', () => {
  it('parses clock time with and without fraction', () => {
    expect(parseClockValue('00:01:02.345', ctx)).toBeCloseTo(62.345, 3);
    expect(parseClockValue('01:02', ctx)).toBe(62);
    expect(parseClockValue('00:00:05', ctx)).toBe(5);
    expect(parseClockValue('00:01:02,250', ctx)).toBeCloseTo(62.25, 3);
  });

  it('parses offset time', () => {
    expect(parseClockValue('1h', ctx)).toBe(3600);
    expect(parseClockValue('2m', ctx)).toBe(120);
    expect(parseClockValue('3s', ctx)).toBe(3);
    expect(parseClockValue('500ms', ctx)).toBe(0.5);
  });

  it('parses ticks and frames', () => {
    expect(parseClockValue('12t', { ...ctx, tickRate: 10 })).toBeCloseTo(1.2, 5);
    expect(parseClockValue('00:00:10:12', ctx)).toBeCloseTo(10.5, 5);
    expect(parseClockValue('00:00:10:12', { ...ctx, frameRateMultiplier: 1000 / 1001 })).toBeCloseTo(10.4995, 3);
  });

  it('rejects junk', () => {
    expect(parseClockValue('', ctx)).toBeNull();
    expect(parseClockValue('abc', ctx)).toBeNull();
    expect(parseClockValue(null, ctx)).toBeNull();
  });
});

describe('parseTTML', () => {
  it('parses millisecond clock cues, keeps nesting text, splits on <br/>', () => {
    const cues = parseTTML(fixture('en-ms.xml'));
    expect(cues).toHaveLength(4);

    expect(cues[0]).toMatchObject({ start: 1, end: 3.5, text: 'Good morning, world' });
    expect(cues[1]).toMatchObject({ start: 4, end: 6, text: 'Second line\ncontinues here' });
  });

  it('clamps a cue without end to the next cue start', () => {
    const cues = parseTTML(fixture('en-ms.xml'));
    expect(cues[2]).toMatchObject({ start: 7, end: 8, text: 'No end attribute' });
    expect(cues[3]).toMatchObject({ start: 8, end: 9, text: 'After' });
  });

  it('parses tick-based timing', () => {
    const cues = parseTTML(fixture('en-tick.xml'));
    expect(cues[0]).toMatchObject({ text: 'Tick based timing' });
    expect(cues[0]?.start).toBeCloseTo(5, 5);
    expect(cues[0]?.end).toBeCloseTo(7, 5);
    expect(cues[1]?.start).toBeCloseTo(8, 5);
  });

  it('parses frame-based timing', () => {
    const cues = parseTTML(fixture('en-frame.xml'));
    expect(cues[0]?.start).toBeCloseTo(10.5, 5);
    expect(cues[0]?.end).toBeCloseTo(12, 5);
  });

  it('drops ruby annotations but keeps the base text', () => {
    const cues = parseTTML(fixture('ja-ruby.xml'));
    expect(cues[0]?.text).toBe('漢字です');
  });

  it('detects image-based cues', () => {
    const cues = parseTTML(fixture('image-based.xml'));
    expect(cues).toHaveLength(1);
    expect(cues[0]?.text).toBe('');
    expect(cues[0]?.image).toBeTruthy();
  });

  it('returns [] for broken XML', () => {
    expect(parseTTML('<tt><body><p begin=')).toEqual([]);
    expect(parseTTML('<html/>')).toEqual([]);
  });

  it('drops empty paragraphs', () => {
    const xml = `<?xml version="1.0"?><tt xmlns="http://www.w3.org/ns/ttml"><body><div>
      <p begin="1s" end="2s">   </p>
      <p begin="3s" end="4s">kept</p>
    </div></body></tt>`;
    expect(parseTTML(xml).map((c) => c.text)).toEqual(['kept']);
  });
});

describe('localName', () => {
  it('strips namespace prefixes', () => {
    expect(localName({ localName: 'tt:p', nodeName: 'tt:p' })).toBe('p');
    expect(localName({ localName: null, nodeName: 'ttml:body' })).toBe('body');
  });
});
