import { browser } from 'wxt/browser';
import { planCache } from '../lib/cache-plan';
import type { CacheEntryMeta } from '../lib/cache-plan';
import type { Cue } from '../lib/types';

const PREFIX = 'cues:v1:';
const INDEX_KEY = 'cues:v1:index';
/** Chromium caps storage.local at 10 MB; stay well below it. */
const MAX_BYTES = 6 * 1024 * 1024;
const MAX_ENTRIES = 200;

const keyFor = (movieId: string, trackId: string): string => `${PREFIX}${movieId}:${trackId}`;

const byteLength = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

export async function loadCachedCues(movieId: string, trackId: string): Promise<Cue[] | null> {
  const key = keyFor(movieId, trackId);
  try {
    const stored = await browser.storage.local.get(key);
    const entry = stored[key] as { cues?: Cue[] } | undefined;
    return entry?.cues?.length ? entry.cues : null;
  } catch {
    return null;
  }
}

async function readIndex(): Promise<CacheEntryMeta[]> {
  try {
    const stored = await browser.storage.local.get(INDEX_KEY);
    const raw = stored[INDEX_KEY];
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (entry): entry is CacheEntryMeta =>
        Boolean(entry) && typeof entry.key === 'string' && typeof entry.bytes === 'number',
    );
  } catch {
    return [];
  }
}

export async function saveCachedCues(movieId: string, trackId: string, cues: Cue[], profile: string): Promise<void> {
  if (!cues.length) return;
  const key = keyFor(movieId, trackId);
  const payload = { cues, profile, savedAt: Date.now() };

  try {
    await browser.storage.local.set({ [key]: payload });
  } catch {
    // quota exceeded: wipe the cue cache and retry with just this entry
    const index = await readIndex();
    await browser.storage.local.remove([...index.map((e) => e.key), INDEX_KEY]).catch(() => undefined);
    await browser.storage.local.set({ [key]: payload }).catch(() => undefined);
    return;
  }

  const index = await readIndex();
  const incoming: CacheEntryMeta = { key, bytes: byteLength(payload), savedAt: payload.savedAt };
  const plan = planCache(index, incoming, { maxBytes: MAX_BYTES, maxEntries: MAX_ENTRIES });

  if (plan.remove.length) await browser.storage.local.remove(plan.remove).catch(() => undefined);
  const kept = [incoming, ...index.filter((e) => e.key !== key && plan.keep.includes(e.key))]
    .sort((a, b) => b.savedAt - a.savedAt);
  await browser.storage.local.set({ [INDEX_KEY]: kept }).catch(() => undefined);
}

/** Debug helper: entries and bytes currently accounted for in the index. */
export async function cacheFootprint(): Promise<{ entries: number; bytes: number }> {
  const index = await readIndex();
  return { entries: index.length, bytes: index.reduce((sum, e) => sum + e.bytes, 0) };
}
