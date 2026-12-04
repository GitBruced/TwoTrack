import { FORMAT_PRIORITY, embeddedUrl } from './probe-core.js';
import type { ResolvedUrl, TrackMeta } from './types.js';
import { findUrlContainer, readUrl } from './walk.js';

export interface ResolveEnv {
  now(): number;
  sleep(ms: number): Promise<void>;
  /** root of the player object graph (e.g. `netflix.player.MediaSession.lastPlayingPlayer`) */
  getGraphRoot(): unknown;
  /** Netflix player's setTimedTextTrack; needed for strategy C+D */
  setTimedTextTrack?(raw: unknown): void;
  preferredProfiles?: readonly string[];
}

export interface ResolveOptions {
  /** allow the temporary track switch that makes Netflix resolve a URL */
  allowSwitch?: boolean;
  /** the track to restore after the switch */
  previousTrack?: unknown;
  pollMs?: number;
  timeoutMs?: number;
}

export interface ResolveResult extends ResolvedUrl {
  via: 'A' | 'C+D';
  elapsedMs: number;
}

/**
 * Strategy chain for one track: embedded URL (A) → already-resolved graph entry
 * (C) → temporary track switch + poll (D). Never throws; returns null when
 * Netflix gives us nothing. Restores the previous track in a `finally`.
 */
export async function resolveTrackUrl(
  meta: TrackMeta,
  raw: unknown,
  env: ResolveEnv,
  opts: ResolveOptions = {},
): Promise<ResolveResult | null> {
  const started = env.now();
  const preferred = env.preferredProfiles ?? FORMAT_PRIORITY;

  if (raw && typeof raw === 'object') {
    const embedded = embeddedUrl(raw as Record<string, unknown>, preferred);
    if (embedded) return { ...embedded, via: 'A', elapsedMs: Math.round(env.now() - started) };
  }

  const read = (): ResolvedUrl | null =>
    readUrl(findUrlContainer(env.getGraphRoot()), meta.trackId, preferred[0] ?? null);

  const cached = read();
  if (cached) return { ...cached, via: 'C+D', elapsedMs: Math.round(env.now() - started) };

  if (!opts.allowSwitch || !env.setTimedTextTrack || raw === undefined || raw === null) return null;

  const pollMs = opts.pollMs ?? 100;
  const timeoutMs = opts.timeoutMs ?? 3000;
  const deadline = started + timeoutMs;

  env.setTimedTextTrack(raw);
  try {
    while (env.now() < deadline) {
      await env.sleep(pollMs);
      const found = read();
      if (found) return { ...found, via: 'C+D', elapsedMs: Math.round(env.now() - started) };
    }
    return null;
  } finally {
    if (opts.previousTrack !== undefined) env.setTimedTextTrack(opts.previousTrack);
  }
}
