/**
 * Extension service worker: fetches subtitle documents with host permissions,
 * bypassing the page's CORS/CSP. Nothing is uploaded; the body is returned to
 * the content script only.
 */
declare const chrome: any;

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

chrome.runtime.onMessage.addListener((message: Record<string, unknown> | undefined, _sender: unknown, sendResponse: (response: Record<string, unknown>) => void) => {
  if (!message || message['type'] !== 'tt-fetch') return false;
  const url = message['url'];
  if (!allowed(url)) {
    sendResponse({ ok: false, status: null, error: 'blocked url' });
    return true;
  }

  void (async () => {
    try {
      let response = await fetch(url as string, { credentials: 'include' });
      if (!response.ok && (response.status === 403 || response.status === 416)) {
        // some CDN nodes want an explicit range request
        response = await fetch(url as string, { credentials: 'include', headers: { Range: 'bytes=0-' } });
      }
      const text = await response.text();
      sendResponse({
        ok: response.ok,
        status: response.status,
        text,
        contentType: response.headers.get('content-type') ?? '',
      });
    } catch (err) {
      sendResponse({ ok: false, status: null, error: String(err) });
    }
  })();

  return true; // keep the message channel open for the async response
});

export {};
