import { chromium } from 'playwright-core';
import { join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Loads the built extension (.output/chrome-mv3) and checks:
 *  1. the MAIN-world script runs on https://www.netflix.com/ (no login needed)
 *  2. the RPC replies to a `state` request
 */
const here = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]+$/, '');
const extDir = normalize(join(here, '..', '.output', 'chrome-mv3'));
const executablePath = process.env['TT_BROWSER'] || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const context = await chromium.launchPersistentContext('', {
  executablePath,
  headless: true,
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, '--no-first-run'],
});

let failed = false;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  if (!ok) failed = true;
};

try {
  const page = await context.newPage();
  await page.goto('https://www.netflix.com/', { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await page.waitForTimeout(2000);

  console.log('title :', await page.title());
  const marker = await page.evaluate(() => window.__twotrackMain ?? null);
  check('MAIN-world script injected', Boolean(marker), JSON.stringify(marker));

  const reply = await page.evaluate(() => new Promise((resolve) => {
    const id = 'smoke-state';
    const onMessage = (event) => {
      if (event.data && event.data.__tt === 'res' && event.data.id === id) {
        window.removeEventListener('message', onMessage);
        resolve(event.data);
      }
    };
    window.addEventListener('message', onMessage);
    window.postMessage({ __tt: 'req', id, op: 'state' }, location.origin);
    setTimeout(() => resolve({ ok: false, error: 'timeout' }), 5000);
  }));
  check('MAIN-world RPC answers', reply && reply.ok === true, JSON.stringify(reply?.data ?? reply));

  // popup must render without JS errors
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 10_000 }).catch(() => null));
  const extensionId = worker?.url().split('/')[2] ?? '';
  check('background service worker registered', Boolean(extensionId), extensionId);
  if (extensionId) {
    const popup = await context.newPage();
    const popupErrors = [];
    popup.on('pageerror', (err) => popupErrors.push(String(err)));
    await popup.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: 'domcontentloaded' });
    await popup.waitForTimeout(600);
    const hasSlots = (await popup.$('#top')) !== null && (await popup.$('#bottom')) !== null;
    check('popup renders its slots', hasSlots && popupErrors.length === 0, popupErrors[0] ?? '');
    await popup.screenshot({ path: join(here, '..', 'artifacts', 'm1-popup.png') });
  }

  await context.close();
} catch (err) {
  console.log('ERROR', String(err));
  failed = true;
  await context.close();
}

process.exitCode = failed ? 1 : 0;
