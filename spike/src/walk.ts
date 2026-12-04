import type { ResolvedUrl, UrlEntry } from './types.js';

export const MAX_DEPTH = 16;
export const MAX_NODES = 500_000;

/**
 * A Netflix internal subtitle track entry is shaped like
 * `{ trackId: string, urls: [{ url }], profile: string }`.
 * Anything else must not be mistaken for the container.
 */
export function isUrlEntry(o: unknown): o is UrlEntry {
  if (!o || typeof o !== 'object') return false;
  const e = o as Partial<UrlEntry>;
  return typeof e.trackId === 'string'
    && Array.isArray(e.urls)
    && e.urls.length > 0
    && typeof (e.urls[0] as { url?: unknown } | undefined)?.url === 'string';
}

export interface WalkLimits {
  depth: number;
  nodes: number;
}

/**
 * Breadth-agnostic DFS over the player's object graph looking for the array
 * that holds resolved subtitle URLs. Returns `null` (never throws) when the
 * graph is not ready yet or the build moved the container.
 */
export function findUrlContainer(root: unknown, limits: WalkLimits = { depth: MAX_DEPTH, nodes: MAX_NODES }): UrlEntry[] | null {
  const seen = new WeakSet<object>();
  let visited = 0;
  let found: UrlEntry[] | null = null;

  const walk = (node: unknown, depth: number): void => {
    if (found || node === null || typeof node !== 'object' || depth > limits.depth) return;
    const obj = node as object;
    if (seen.has(obj)) return;
    seen.add(obj);
    if (++visited > limits.nodes) return;

    if (Array.isArray(node)) {
      if (node.some(isUrlEntry)) {
        found = node as UrlEntry[];
        return;
      }
    }

    let keys: string[];
    try {
      keys = Object.getOwnPropertyNames(obj);
    } catch {
      return;
    }
    for (const key of keys) {
      if (key === '__proto__') continue;
      let value: unknown;
      try {
        value = (obj as Record<string, unknown>)[key];
      } catch {
        continue;
      }
      if (value !== null && typeof value === 'object') walk(value, depth + 1);
    }
  };

  walk(root, 0);
  return found;
}

/**
 * Read the URL for one track out of a container. Prefers `preferredProfile`
 * when that profile was actually served, otherwise returns the first match —
 * the caller must never claim a profile it did not get.
 */
export function readUrl(container: UrlEntry[] | null, trackId: string, preferredProfile?: string | null): ResolvedUrl | null {
  if (!container) return null;
  let fallback: ResolvedUrl | null = null;
  for (const entry of container) {
    if (!isUrlEntry(entry) || entry.trackId !== trackId) continue;
    const url = entry.urls[0]?.url;
    if (!url) continue;
    const resolved: ResolvedUrl = { url, profile: entry.profile };
    if (!preferredProfile || entry.profile === preferredProfile) return resolved;
    fallback ??= resolved;
  }
  return fallback;
}
