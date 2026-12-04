/**
 * ISOLATED-world bridge (content script).
 * Relays subtitle fetches from the MAIN-world probe to the service worker,
 * which is not subject to the page's CORS/CSP.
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

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window && event.source !== null) return;
  const data = event.data as Record<string, unknown> | null;
  if (!data || typeof data !== 'object') return;

  if (data['__tt'] === 'ping') {
    window.postMessage({ __tt: 'pong' }, location.origin);
    return;
  }
  if (data['__tt'] !== 'fetch') return;

  const id = data['id'];
  if (!allowed(data['url'])) {
    window.postMessage({ __tt: 'fetch-result', id, ok: false, error: 'blocked url' }, location.origin);
    return;
  }

  chrome.runtime.sendMessage({ type: 'tt-fetch', url: data['url'] }, (response: Record<string, unknown> | undefined) => {
    const lastError = chrome.runtime.lastError?.message;
    const payload = response ?? { ok: false, error: lastError ?? 'no response from worker' };
    window.postMessage({ __tt: 'fetch-result', id, ...payload }, location.origin);
  });
});

export {};
