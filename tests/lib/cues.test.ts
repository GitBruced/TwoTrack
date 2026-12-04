import { describe, expect, it } from 'vitest';
import { CueIndex, joinCues } from '../../src/lib/cues';
import type { Cue } from '../../src/lib/types';

const cue = (start: number, end: number, text: string): Cue => ({ start, end, text });

const cues: Cue[] = [
  cue(0, 30, 'long background cue'),
  cue(4, 6, 'four'),
  cue(4.5, 5, 'four-and-a-half'),
  cue(10, 12, 'ten'),
];

describe('CueIndex', () => {
  it('returns all cues active at a time, chronologically', () => {
    const index = new CueIndex(cues);
    expect(index.find(4.6).map((c) => c.text)).toEqual(['long background cue', 'four', 'four-and-a-half']);
  });

  it('finds a long cue behind many short ones', () => {
    const many: Cue[] = [cue(0, 60, 'long')];
    for (let i = 1; i < 200; i++) many.push(cue(i, i + 0.5, `short ${i}`));
    const index = new CueIndex(many);
    expect(index.find(59).map((c) => c.text)).toContain('long');
  });

  it('returns [] in gaps and before the first cue', () => {
    const index = new CueIndex([cue(4, 6, 'a'), cue(10, 12, 'b')]);
    expect(index.find(8)).toEqual([]);
    expect(index.find(-1)).toEqual([]);
  });

  it('is inclusive on start, exclusive on end', () => {
    const index = new CueIndex([cue(4, 6, 'x')]);
    expect(index.has(4)).toBe(true);
    expect(index.has(6)).toBe(false);
  });

  it('sorts unsorted input', () => {
    const index = new CueIndex([cue(10, 12, 'b'), cue(1, 2, 'a')]);
    expect(index.cues.map((c) => c.text)).toEqual(['a', 'b']);
  });
});

describe('joinCues', () => {
  it('dedupes repeated lines and caps line count', () => {
    const merged = joinCues([cue(0, 1, 'a\na'), cue(0, 1, 'b\nc\nd')], 3);
    expect(merged).toBe('a\nb\nc');
  });
});
