import { describe, expect, it } from 'vitest';
import { planCache } from '../../src/lib/cache-plan';
import type { CacheEntryMeta } from '../../src/lib/cache-plan';

const entry = (key: string, bytes: number, savedAt: number): CacheEntryMeta => ({ key, bytes, savedAt });

describe('planCache', () => {
  it('keeps everything that fits', () => {
    const plan = planCache([entry('a', 10, 1), entry('b', 10, 2)], entry('c', 10, 3), { maxBytes: 1000, maxEntries: 10 });
    expect(plan.keep.sort()).toEqual(['a', 'b', 'c']);
    expect(plan.remove).toEqual([]);
  });

  it('drops the oldest entries once the byte budget is exceeded', () => {
    const plan = planCache(
      [entry('old', 60, 1), entry('mid', 60, 2)],
      entry('new', 60, 3),
      { maxBytes: 130, maxEntries: 10 },
    );
    expect(plan.keep.sort()).toEqual(['mid', 'new']);
    expect(plan.remove).toEqual(['old']);
  });

  it('drops the oldest entries once the count limit is reached', () => {
    const plan = planCache(
      [entry('a', 1, 1), entry('b', 1, 2), entry('c', 1, 3)],
      entry('d', 1, 4),
      { maxBytes: 10_000, maxEntries: 3 },
    );
    expect(plan.keep.sort()).toEqual(['b', 'c', 'd']);
    expect(plan.remove).toEqual(['a']);
  });

  it('always keeps the incoming entry even when it alone is oversized', () => {
    const plan = planCache([entry('a', 10, 1)], entry('huge', 900, 2), { maxBytes: 100, maxEntries: 5 });
    expect(plan.keep).toEqual(['huge']);
    expect(plan.remove).toEqual(['a']);
  });

  it('re-saving the same key does not duplicate it', () => {
    const plan = planCache([entry('a', 10, 1)], entry('a', 12, 5), { maxBytes: 100, maxEntries: 5 });
    expect(plan.keep).toEqual(['a']);
    expect(plan.remove).toEqual([]);
  });

  it('handles an empty index', () => {
    expect(planCache([], entry('a', 1, 1), { maxBytes: 10, maxEntries: 1 })).toEqual({ keep: ['a'], remove: [] });
  });
});
