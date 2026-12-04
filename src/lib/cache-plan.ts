export interface CacheEntryMeta {
  key: string;
  bytes: number;
  savedAt: number;
}

export interface CacheLimits {
  maxBytes: number;
  maxEntries: number;
}

export interface CachePlan {
  keep: string[];
  remove: string[];
}

/**
 * Decides what survives in `storage.local` (10 MB hard cap in Chromium).
 * `entries` is the current index; `incoming` is the entry just written.
 * Newest first; always keeps the incoming entry, even if it alone is oversized.
 */
export function planCache(
  entries: CacheEntryMeta[],
  incoming: CacheEntryMeta | null,
  limits: CacheLimits,
): CachePlan {
  const all = (incoming ? [incoming, ...entries.filter((e) => e.key !== incoming.key)] : [...entries])
    .sort((a, b) => b.savedAt - a.savedAt);

  const keep: string[] = [];
  let bytes = 0;
  for (const entry of all) {
    const isIncoming = incoming !== null && entry.key === incoming.key;
    const fitsEntries = keep.length < limits.maxEntries;
    const fitsBytes = bytes + entry.bytes <= limits.maxBytes;
    if (isIncoming || (fitsEntries && fitsBytes)) {
      keep.push(entry.key);
      bytes += entry.bytes;
    }
  }

  const keepSet = new Set(keep);
  return { keep, remove: all.filter((e) => !keepSet.has(e.key)).map((e) => e.key) };
}
