import { browser } from 'wxt/browser';

export interface SubtitleFile {
  ok: boolean;
  status: number | null;
  text: string;
  contentType?: string;
  error?: string;
}

/** Subtitle downloads go through the service worker: the page's CORS/CSP blocks them. */
export async function fetchSubtitleFile(url: string): Promise<SubtitleFile> {
  try {
    const reply = (await browser.runtime.sendMessage({ type: 'tt-fetch', url })) as SubtitleFile | undefined;
    return reply ?? { ok: false, status: null, text: '', error: 'service worker did not answer' };
  } catch (err) {
    return { ok: false, status: null, text: '', error: String(err) };
  }
}
