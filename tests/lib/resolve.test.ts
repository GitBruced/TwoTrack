import { describe, expect, it } from 'vitest';
import { resolveTrackUrl } from '../../src/lib/resolve';
import type { ResolveEnv } from '../../src/lib/resolve';
import type { TrackMeta, UrlEntry } from '../../src/lib/types';

const meta = (trackId: string): TrackMeta => ({
  trackId,
  bcp47: 'ja',
  label: trackId,
  role: 'subtitles',
  profiles: [],
  isNone: false,
});

function makeEnv(graph: { entries: UrlEntry[] }, opts: { switchDelayMs?: number; switchable?: boolean } = {}): ResolveEnv & { clock: number; restored: unknown[] } {
  let clock = 0;
  const env = {
    clock: 0,
    restored: [] as unknown[],
    now: () => clock,
    sleep: async (ms: number) => {
      clock += ms;
      env.clock = clock;
    },
    getGraphRoot: () => ({ graph: { entries: graph.entries } }),
    setTimedTextTrack: (raw: unknown) => {
      env.restored.push(raw);
      if (!opts.switchable || raw === 'previous') return;
      const delay = opts.switchDelayMs ?? 150;
      if (clock >= delay) {
        graph.entries.push({ trackId: 'T:2', profile: 'webvtt-lssdh-ios8', urls: [{ url: 'switched-url' }] });
      }
    },
  };
  return env;
}

describe('resolveTrackUrl', () => {
  it('uses strategy A when the track object carries a url', async () => {
    const env = makeEnv({ entries: [] });
    const raw = { ttDownloadables: { 'webvtt-lssdh-ios8': { urls: [{ url: 'embedded-url' }] } } };
    const result = await resolveTrackUrl(meta('T:1'), raw, env);
    expect(result).toMatchObject({ url: 'embedded-url', profile: 'webvtt-lssdh-ios8', via: 'A' });
  });

  it('uses an already-resolved graph entry without switching tracks', async () => {
    const env = makeEnv({ entries: [{ trackId: 'T:2', profile: 'imsc1.1', urls: [{ url: 'graph-url' }] }] });
    const result = await resolveTrackUrl(meta('T:2'), {}, env);
    expect(result).toMatchObject({ url: 'graph-url', via: 'C+D' });
    expect(env.restored).toEqual([]);
  });

  it('switches the track, polls, then restores the previous one', async () => {
    const graph: { entries: UrlEntry[] } = { entries: [] };
    let clock = 0;
    const env: ResolveEnv = {
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
        if (clock >= 150) graph.entries.push({ trackId: 'T:2', profile: 'webvtt-lssdh-ios8', urls: [{ url: 'switched-url' }] });
      },
      getGraphRoot: () => graph,
      setTimedTextTrack: (raw) => {
        if (raw !== 'previous') graph.entries.push({ trackId: 'T:2', profile: 'webvtt-lssdh-ios8', urls: [{ url: 'switched-url' }] });
        else graph.entries = graph.entries.filter((e) => e.urls[0]?.url !== 'switched-url');
      },
    };
    const switched: unknown[] = [];
    const envWrapped: ResolveEnv = {
      ...env,
      setTimedTextTrack: (raw) => {
        switched.push(raw);
        env.setTimedTextTrack?.(raw);
      },
    };

    const result = await resolveTrackUrl(meta('T:2'), { trackId: 'T:2' }, envWrapped, {
      allowSwitch: true,
      previousTrack: 'previous',
      pollMs: 100,
      timeoutMs: 1000,
    });

    expect(result).toMatchObject({ url: 'switched-url', via: 'C+D' });
    expect(switched[0]).toEqual({ trackId: 'T:2' });
    expect(switched.at(-1)).toBe('previous');
  });

  it('returns null and still restores after a timeout', async () => {
    const switched: unknown[] = [];
    let clock = 0;
    const env: ResolveEnv = {
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      getGraphRoot: () => ({ nothing: true }),
      setTimedTextTrack: (raw) => switched.push(raw),
    };
    const result = await resolveTrackUrl(meta('T:9'), { trackId: 'T:9' }, env, {
      allowSwitch: true,
      previousTrack: 'previous',
      pollMs: 100,
      timeoutMs: 500,
    });
    expect(result).toBeNull();
    expect(switched.at(-1)).toBe('previous');
  });

  it('does not switch when allowSwitch is false', async () => {
    const env = makeEnv({ entries: [] }, { switchable: true });
    const result = await resolveTrackUrl(meta('T:2'), { trackId: 'T:2' }, env);
    expect(result).toBeNull();
    expect(env.restored).toEqual([]);
  });
});
