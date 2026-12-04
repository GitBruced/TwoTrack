import { browser } from 'wxt/browser';
import type { Cue } from '../lib/types';

const PREFIX = 'cues:v1:';
const INDEX_KEY = 'cues:v1:index';
const MAX_ENTRIES = 60;

const keyFor = (movieId: string, trackId: string): string => `${PREFIX}${movieId}:${trackId}`;

export async function loadCachedCues(movieId: string, trackId: string): Promise<Cue[] | null> {
  const key = keyFor(movieId, trackId);
  const stored = await browser.storage.local.get(key);
  const entry = stored[key] as { cues?: Cue[] } | undefined;
  return entry?.cues?.length ? entry.cues : null;
}

export async function saveCachedCues(movieId: string, trackId: string, cues: Cue[], profile: string): Promise<void> {
  if (!cues.length) return;
  const key = keyFor(movieId, trackId);
  await browser.storage.local.set({ [key]: { cues, profile, savedAt: Date.now() } });

  const stored = await browser.storage.local.get(INDEX_KEY);
  const index = Array.isArray(stored[INDEX_KEY]) ? (stored[INDEX_KEY] as string[]) : [];
  const next = [key, ...index.filter((k) => k !== key)];
  const overflow = next.slice(MAX_ENTRIES);
  if (overflow.length) await browser.storage.local.remove(overflow);
  await browser.storage.local.set({ [INDEX_KEY]: next.slice(0, MAX_ENTRIES) });
}
