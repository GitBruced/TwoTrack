import { describe, expect, it } from 'vitest';
import { findUrlContainer, isUrlEntry, readUrl } from '../../src/lib/walk';
import type { UrlEntry } from '../../src/lib/types';

const entry = (trackId: string, profile: string, url: string): UrlEntry => ({
  trackId,
  profile,
  urls: [{ url }],
});

describe('isUrlEntry', () => {
  it('accepts { trackId, urls:[{url}] }', () => {
    expect(isUrlEntry(entry('a', 'p', 'u'))).toBe(true);
  });
  it('rejects lookalikes', () => {
    expect(isUrlEntry(null)).toBe(false);
    expect(isUrlEntry({ trackId: 'a', urls: [] })).toBe(false);
    expect(isUrlEntry({ trackId: 'a', urls: [{ nope: 1 }] })).toBe(false);
    expect(isUrlEntry({ urls: [{ url: 'u' }] })).toBe(false);
  });
});

describe('findUrlContainer', () => {
  it('finds the container deep inside a player-shaped graph', () => {
    const container = [entry('T:1', 'webvtt-lssdh-ios8', 'https://cdn/1.vtt'), entry('T:2', 'imsc1.1', 'https://cdn/2.xml')];
    const graph = {
      state: { playerApp: { getAPI: () => ({}) } },
      player: { MediaSession: { lastPlayingPlayer: { a: { b: { tracks: container } } } } },
      unrelated: [1, 2, 3],
    };
    expect(findUrlContainer(graph)).toBe(container);
  });

  it('survives cycles', () => {
    const cyclic: Record<string, unknown> = { x: 1 };
    cyclic['self'] = cyclic;
    expect(findUrlContainer(cyclic)).toBeNull();
  });

  it('respects the depth limit', () => {
    let node: Record<string, unknown> = { tracks: [entry('a', 'p', 'u')] };
    for (let i = 0; i < 20; i++) node = { child: node };
    expect(findUrlContainer(node)).toBeNull();
    expect(findUrlContainer(node, { depth: 30, nodes: 1000 })).not.toBeNull();
  });

  it('never throws on hostile getters', () => {
    const hostile = {
      get boom(): never {
        throw new Error('nope');
      },
      tracks: [entry('a', 'p', 'u')],
    };
    expect(() => findUrlContainer(hostile)).not.toThrow();
  });
});

describe('readUrl', () => {
  const container = [entry('a', 'webvtt-lssdh-ios8', 'webvtt-url'), entry('a', 'imsc1.1', 'imsc-url')];

  it('returns the preferred profile when present', () => {
    expect(readUrl(container, 'a', 'imsc1.1')).toEqual({ url: 'imsc-url', profile: 'imsc1.1' });
  });

  it('falls back to the served profile, never inventing one', () => {
    expect(readUrl(container, 'a', 'dfxp-ls-sdh')).toEqual({ url: 'webvtt-url', profile: 'webvtt-lssdh-ios8' });
  });

  it('returns null for unknown tracks or empty containers', () => {
    expect(readUrl(container, 'zz')).toBeNull();
    expect(readUrl(null, 'a')).toBeNull();
  });
});
