import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

const ALLOWED_HOST = /(^|\.)(nflxvideo\.net|nflxso\.net|netflix\.com)$/i;

function allowed(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && ALLOWED_HOST.test(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message: any, _sender, sendResponse) => {
    if (!message || message.type !== 'tt-fetch') return false;
    if (!allowed(message.url)) {
      sendResponse({ ok: false, status: null, text: '', error: 'blocked url' });
      return true;
    }

    void (async () => {
      try {
        let response = await fetch(message.url as string, { credentials: 'include' });
        if (!response.ok && (response.status === 403 || response.status === 416)) {
          response = await fetch(message.url as string, {
            credentials: 'include',
            headers: { Range: 'bytes=0-' },
          });
        }
        const text = await response.text();
        sendResponse({
          ok: response.ok,
          status: response.status,
          text,
          contentType: response.headers.get('content-type') ?? '',
        });
      } catch (err) {
        sendResponse({ ok: false, status: null, text: '', error: String(err) });
      }
    })();

    return true;
  });
});
