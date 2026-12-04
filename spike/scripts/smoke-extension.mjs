import { chromium } from 'playwright-core';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Loads spike/extension as an unpacked extension and checks that the MAIN-world
 * content script is injected on https://www.netflix.com/ (no login needed).
 * Falls back with a clear message if this browser build refuses extensions.
 */
const here = fileURLToPath(new URL('.', import.meta.url));
const extDir = join(here, '..', 'extension');
const executablePath = process.env['TT_BROWSER'] || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const context = await chromium.launchPersistentContext('', {
  executablePath,
  headless: false,
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, '--no-first-run'],
});

try {
  const page = await context.newPage();
  await page.goto('https://www.netflix.com/', { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await page.waitForTimeout(1500);
  const marker = await page.evaluate(() => window.__twotrackProbe ?? null);
  console.log('title  :', await page.title());
  console.log('marker :', JSON.stringify(marker));
  if (!marker) {
    console.log('FAIL  MAIN-world probe not injected (extension may not have loaded, or this browser blocks unpacked extensions)');
    process.exitCode = 1;
  } else {
    console.log('PASS  MAIN-world probe injected on netflix.com');
  }

  // bridge (isolated content script) must answer a ping
  const pong = await page.evaluate(() => new Promise((resolve) => {
    const onMessage = (event) => {
      if (event.data && event.data.__tt === 'pong') {
        window.removeEventListener('message', onMessage);
        resolve(true);
      }
    };
    window.addEventListener('message', onMessage);
    window.postMessage({ __tt: 'ping' }, location.origin);
    setTimeout(() => resolve(false), 2000);
  }));
  console.log(`${pong ? 'PASS' : 'FAIL'}  isolated bridge answers ping`);

  // service worker fetch path (host permission, no CORS)
  const workerFetch = await page.evaluate(() => new Promise((resolve) => {
    const id = 'smoke-1';
    const onMessage = (event) => {
      if (event.data && event.data.__tt === 'fetch-result' && event.data.id === id) {
        window.removeEventListener('message', onMessage);
        resolve({ ok: event.data.ok, status: event.data.status, bytes: (event.data.text || '').length, error: event.data.error });
      }
    };
    window.addEventListener('message', onMessage);
    window.postMessage({ __tt: 'fetch', id, url: 'https://www.netflix.com/robots.txt' }, location.origin);
    setTimeout(() => resolve({ ok: false, error: 'timeout' }), 8000);
  }));
  console.log('worker fetch:', JSON.stringify(workerFetch));
  console.log(`${workerFetch.ok && workerFetch.status === 200 ? 'PASS' : 'FAIL'}  service-worker fetch round-trip`);
  if (!pong || !workerFetch.ok) process.exitCode = 1;
} catch (err) {
  console.log('ERROR', String(err));
  process.exitCode = 2;
} finally {
  await context.close();
}
