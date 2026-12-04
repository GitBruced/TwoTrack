import { describe, expect, it } from 'vitest';
import { noticeFor } from '../../src/lib/notice';

const slot = (label: string, status: string) => ({ label, status });

describe('noticeFor', () => {
  it('says nothing when both slots are ready', () => {
    expect(noticeFor([slot('日本語', 'ready'), slot('中文', 'cache')])).toBe('');
  });

  it('reports a loading slot', () => {
    expect(noticeFor([slot('日本語', 'ready'), slot('中文', 'loading')])).toBe('字幕同步中…');
    expect(noticeFor([slot('日本語', 'idle'), slot('中文', 'idle')])).toBe('字幕同步中…');
  });

  it('explains an image-based track', () => {
    expect(noticeFor([slot('日本語', 'ready'), slot('中文', 'image')])).toContain('圖形字幕');
    expect(noticeFor([slot('日本語', 'ready'), slot('中文', 'image')])).toContain('中文');
  });

  it('prefers the image explanation over a loading sibling', () => {
    expect(noticeFor([slot('日本語', 'loading'), slot('中文', 'image')])).toContain('圖形字幕');
  });

  it('maps failure codes to readable text', () => {
    expect(noticeFor([slot('日本語', 'no-url')])).toContain('取不到字幕網址');
    expect(noticeFor([slot('日本語', 'empty')])).toContain('沒有內容');
    expect(noticeFor([slot('日本語', 'fetch:403')])).toBe('日本語：下載失敗 403');
  });

  it('keeps the label in the message, falling back when empty', () => {
    expect(noticeFor([slot('', 'fetch:500')])).toBe('字幕：下載失敗 500');
  });
});
