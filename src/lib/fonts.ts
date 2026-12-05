export const FONT_STACKS = {
  system: { label: '系統預設', stack: 'inherit' },
  notoSansTC: { label: 'Noto Sans TC／黑體', stack: '"Noto Sans TC","Microsoft JhengHei","PingFang TC",sans-serif' },
  jhenghei: { label: '微軟正黑體', stack: '"Microsoft JhengHei","Noto Sans TC",sans-serif' },
  notoSansJP: { label: 'Noto Sans JP／日文黑體', stack: '"Noto Sans JP","Yu Gothic","Meiryo",sans-serif' },
  notoSerifTC: { label: 'Noto Serif TC／宋體', stack: '"Noto Serif TC","PMingLiU","Songti TC",serif' },
  arial: { label: 'Arial', stack: 'Arial,Helvetica,sans-serif' },
} as const;

export type FontKey = keyof typeof FONT_STACKS;

export const FONT_KEYS = Object.keys(FONT_STACKS) as FontKey[];

export function isFontKey(value: unknown): value is FontKey {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(FONT_STACKS, value);
}

export function fontStack(key: string): string {
  return isFontKey(key) ? FONT_STACKS[key].stack : FONT_STACKS.system.stack;
}
