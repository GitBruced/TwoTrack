import { describe, expect, it } from 'vitest';
import { flattenLines } from '../../src/lib/text';

describe('flattenLines', () => {
  it('merges hard line breaks into a single line', () => {
    expect(flattenLines('二行目\n二行目つづき')).toBe('二行目 二行目つづき');
    expect(flattenLines('a\r\nb')).toBe('a b');
  });

  it('drops empty lines and trims', () => {
    expect(flattenLines('  a  \n\n  b ')).toBe('a b');
  });

  it('leaves single-line text alone', () => {
    expect(flattenLines('hello')).toBe('hello');
  });
});
