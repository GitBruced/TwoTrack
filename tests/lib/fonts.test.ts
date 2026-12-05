import { describe, expect, it } from 'vitest';
import { FONT_KEYS, FONT_STACKS, fontStack, isFontKey } from '../../src/lib/fonts';

describe('fonts', () => {
  it('exposes stable keys with labels', () => {
    expect(FONT_KEYS.length).toBeGreaterThan(3);
    expect(FONT_STACKS.system.label).toBe('系統預設');
    expect(FONT_KEYS).toContain('jhenghei');
  });

  it('resolves a known key to its stack', () => {
    expect(fontStack('jhenghei')).toContain('Microsoft JhengHei');
    expect(fontStack('system')).toBe('inherit');
  });

  it('falls back to the system stack for unknown keys', () => {
    expect(fontStack('nope')).toBe('inherit');
    expect(isFontKey('nope')).toBe(false);
    expect(isFontKey(undefined)).toBe(false);
  });
});
