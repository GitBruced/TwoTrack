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
} catch (err) {
  console.log('ERROR', String(err));
  process.exitCode = 2;
} finally {
  await context.close();
}
