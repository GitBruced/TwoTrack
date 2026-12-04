/**
 * Subtitle transport.
 *
 * Page-context `fetch` to the Netflix CDN fails with `TypeError: Failed to fetch`
 * (CORS / connect-src). When the extension's isolated bridge is present we fetch
 * from the service worker instead, which is not subject to CORS.
 */
export interface SubtitleFetch {
  ok: boolean;
  status: number | null;
  text: string;
  via: 'extension' | 'page';
  contentType?: string;
  error?: string;
}

const ALLOWED_HOST = /(^|\.)(nflxvideo\.net|nflxso\.net|netflix\.com)$/i;

export function isAllowedSubtitleUrl(raw: string): boolean {
  try {
    const url = new URL(raw, typeof location !== 'undefined' ? location.href : undefined);
    return url.protocol === 'https:' && ALLOWED_HOST.test(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Same-window postMessage. jsdom delivers `event.source === null`, real browsers
 * set it to the sending window; `null` is only ever produced by our own page.
 */
function sameWindow(event: MessageEvent): boolean {
  return event.source === window || event.source === null;
}

const pending = new Map<string, (msg: Record<string, unknown>) => void>();
let seq = 0;
let bridgeState: 'unknown' | 'yes' = 'unknown';

/** Resolves true when the isolated content-script bridge answers a ping. */
export function hasBridge(timeoutMs = 800): Promise<boolean> {
  if (bridgeState === 'yes') return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (value: boolean): void => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onPong);
      if (value) bridgeState = 'yes';
      resolve(value);
    };
    const onPong = (event: MessageEvent): void => {
      if (sameWindow(event) && (event.data as Record<string, unknown> | null)?.['__tt'] === 'pong') finish(true);
    };
    window.addEventListener('message', onPong);
    window.postMessage({ __tt: 'ping' }, location.origin);
    window.setTimeout(() => finish(false), timeoutMs);
  });
}

function bridgeFetch(url: string, timeoutMs = 15_000): Promise<SubtitleFetch | null> {
  const id = `tt${++seq}`;
  return new Promise<SubtitleFetch | null>((resolve) => {
    const timer = window.setTimeout(() => {
      pending.delete(id);
      resolve(null);
    }, timeoutMs);
    pending.set(id, (msg) => {
      window.clearTimeout(timer);
      const status = typeof msg['status'] === 'number' ? (msg['status'] as number) : null;
      const result: SubtitleFetch = {
        ok: msg['ok'] === true,
        status,
        text: typeof msg['text'] === 'string' ? (msg['text'] as string) : '',
        via: 'extension',
      };
      if (typeof msg['contentType'] === 'string' && msg['contentType']) result.contentType = msg['contentType'] as string;
      if (typeof msg['error'] === 'string' && msg['error']) result.error = msg['error'] as string;
      resolve(result);
    });
    window.postMessage({ __tt: 'fetch', id, url }, location.origin);
  });
}

let listenerInstalled = false;
function installListener(): void {
  if (listenerInstalled) return;
  listenerInstalled = true;
  window.addEventListener('message', (event) => {
    if (!sameWindow(event)) return;
    const data = event.data as Record<string, unknown> | null;
    if (!data || data['__tt'] !== 'fetch-result') return;
    const id = String(data['id'] ?? '');
    const cb = pending.get(id);
    if (!cb) return;
    pending.delete(id);
    cb(data);
  });
}

/** Bridge first (CORS-free), page fetch as the fallback for plain pages. */
export async function fetchSubtitleText(url: string): Promise<SubtitleFetch> {
  installListener();
  if (await hasBridge()) {
    const viaExtension = await bridgeFetch(url);
    if (viaExtension?.ok) return viaExtension;
    if (viaExtension && !viaExtension.ok) {
      const fallback = await pageFetch(url);
      return fallback.ok ? fallback : viaExtension;
    }
  }
  return pageFetch(url);
}

async function pageFetch(url: string): Promise<SubtitleFetch> {
  try {
    const response = await fetch(url, { credentials: 'include' });
    const text = await response.text();
    const result: SubtitleFetch = { ok: response.ok, status: response.status, text, via: 'page' };
    const contentType = response.headers.get('content-type');
    if (contentType) result.contentType = contentType;
    if (!response.ok) result.error = `HTTP ${response.status}`;
    return result;
  } catch (err) {
    return { ok: false, status: null, text: '', via: 'page', error: String(err) };
  }
}
