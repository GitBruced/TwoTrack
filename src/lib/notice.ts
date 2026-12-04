export interface SlotNoticeInput {
  label: string;
  /** ready | cache | loading | idle | unset | image | no-url | empty | fetch:<code> */
  status: string;
}

function failureText(status: string): string {
  if (status === 'no-url') return '取不到字幕網址';
  if (status === 'empty') return '字幕檔沒有內容';
  return `下載失敗 ${status.slice('fetch:'.length)}`;
}

/**
 * One line shown under the subtitles. Precedence: unsupported track → hard
 * failure → still loading → nothing.
 */
export function noticeFor(slots: SlotNoticeInput[]): string {
  const image = slots.find((slot) => slot.status === 'image');
  if (image) return `${image.label || '此軌'}為圖形字幕，暫不支援`;

  const failed = slots.find(
    (slot) => slot.status === 'no-url' || slot.status === 'empty' || slot.status.startsWith('fetch:'),
  );
  if (failed) return `${failed.label || '字幕'}：${failureText(failed.status)}`;

  if (slots.some((slot) => slot.status === 'loading' || slot.status === 'idle')) return '字幕同步中…';
  return '';
}
