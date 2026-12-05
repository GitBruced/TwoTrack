import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = normalize(join(here)).replace(/[\\/]+$/, '');
const outDir = normalize(join(root, '..', 'artifacts'));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.xml': 'application/xml',
  '.mp4': 'video/mp4',
  '.json': 'application/json',
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    let file = normalize(join(root, decodeURIComponent(url.pathname)));
    if (!file.startsWith(root + sep) && file !== root) {
      res.writeHead(403).end('forbidden');
      return;
    }
    if (file === root || file.endsWith(sep)) file = join(file, 'index.html');
    const body = await readFile(file);
    res.writeHead(200, {
      'content-type': MIME[extname(file)] ?? 'application/octet-stream',
      'accept-ranges': 'bytes',
      'cache-control': 'no-store',
    });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const executablePath = process.env['TT_BROWSER'] || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 760 } });

const consoleErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});
page.on('pageerror', (err) => consoleErrors.push(String(err)));

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });

try {
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.__harness === 'object', null, { timeout: 15_000 });
  await page.waitForFunction(() => document.getElementById('video').readyState >= 1, null, { timeout: 15_000 });

  const resolveAll = () => page.evaluate(async () => {
    await window.__harness.resolveAll();
    return window.__harness.state();
  });
  const seek = async (t) => {
    await page.evaluate((time) => window.__harness.seek(time), t);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    return page.evaluate(() => window.__harness.state());
  };
  const setMode = async (mode) => {
    await page.evaluate((m) => window.__harness.setMode(m), mode);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  };

  const a = await resolveAll();
  check('A: top resolved from track object', a.top.via === 'A' && String(a.top.url).endsWith('ja.vtt'), JSON.stringify(a.top));
  check('A: bottom resolved from track object', a.bottom.via === 'A' && String(a.bottom.url).endsWith('en-ms.xml'), JSON.stringify(a.bottom));
  check('A: no errors', a.errors.length === 0, a.errors.join('; '));
  check('overlay mounted inside player container', a.insidePlayer === true);

  const t2 = await seek(2.0);
  check('t=2.0 dual text', t2.text.top === 'おはよう 世界' && t2.text.bottom === 'Good morning, world', JSON.stringify(t2.text));

  const t45 = await seek(4.5);
  check('t=4.5 multi-line', t45.text.top === '二行目\n二行目つづき' && t45.text.bottom === 'Second line\ncontinues here', JSON.stringify(t45.text));

  const t75 = await seek(7.5);
  check('t=7.5 next cue', t75.text.top === 'また明日' && t75.text.bottom === 'No end attribute', JSON.stringify(t75.text));

  const t95 = await seek(9.5);
  check('t=9.5 gap hides both rows', t95.text.top === '' && t95.text.bottom === '', JSON.stringify(t95.text));

  await setMode('C+D');
  const cd = await resolveAll();
  check('C+D: bottom resolved via graph + switch', cd.bottom.via === 'C+D' && cd.bottom.url !== null, JSON.stringify(cd.bottom));
  check('C+D: track was switched and restored', cd.switches >= 1, `switches=${cd.switches}`);
  const cd2 = await seek(2.0);
  check('C+D: dual text still renders', cd2.text.top === 'おはよう 世界' && cd2.text.bottom === 'Good morning, world', JSON.stringify(cd2.text));

  await setMode('no-url');
  const none = await resolveAll();
  check('no-url: degrades without throwing', none.errors.length > 0 && none.top.url === null, none.errors.join('; '));

  await setMode('A');
  await resolveAll();
  await seek(2.0);
  await mkdir(outDir, { recursive: true });
  const shot = join(outDir, 'm1-harness.png');
  await page.screenshot({ path: shot });

  check('no uncaught page errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));

  // style wiring: --tt-scale must scale the rows, plate must be transparent
  const style = await page.evaluate(async () => {
    const host = document.querySelector('[data-tt-overlay]');
    const row = host.shadowRoot.querySelector('[data-slot="top"]');
    await new Promise((r) => requestAnimationFrame(r));
    const before = parseFloat(getComputedStyle(row).fontSize);
    host.style.setProperty('--tt-top-scale', '2');
    await new Promise((r) => requestAnimationFrame(r));
    const doubled = parseFloat(getComputedStyle(row).fontSize);
    host.style.setProperty('--tt-top-scale', '1');
    return { before, doubled, bg: getComputedStyle(row).backgroundColor };
  });
  check('font scale doubles row size', Math.abs(style.doubled - style.before * 2) < 0.6, `${style.before} -> ${style.doubled}`);
  check('subtitle plate is fully transparent', /rgba\(0, 0, 0, 0\)|transparent/.test(style.bg), style.bg);

  // rows keep their slot regardless of what the other row / the notice does
  const layout = await page.evaluate(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const host = document.querySelector('[data-tt-overlay]');
    const shadow = host.shadowRoot;
    const topEl = shadow.querySelector('[data-slot="top"]');
    const bottomEl = shadow.querySelector('[data-slot="bottom"]');
    const measure = async (top, bottom, notice) => {
      window.__harness.setManual(top, bottom);
      window.__harness.setNotice(notice);
      await frame();
      return {
        top: topEl.getBoundingClientRect().top,
        bottom: bottomEl.getBoundingClientRect().top,
      };
    };
    const both = await measure('一行目', '二行目', '');
    const bottomGone = await measure('一行目', '', '');
    const withNotice = await measure('一行目', '', '字幕同步中…');
    const topGone = await measure('', '二行目', '');
    window.__harness.setNotice('');
    window.__harness.setManual(null);
    return { both, bottomGone, withNotice, topGone };
  });

  check('top row stays put when the bottom goes empty',
    Math.abs(layout.both.top - layout.bottomGone.top) < 0.5,
    `${layout.both.top.toFixed(2)} -> ${layout.bottomGone.top.toFixed(2)}`);
  check('top row stays put when the notice appears',
    Math.abs(layout.bottomGone.top - layout.withNotice.top) < 0.5,
    `${layout.bottomGone.top.toFixed(2)} -> ${layout.withNotice.top.toFixed(2)}`);
  check('bottom row stays put when the top goes empty',
    Math.abs(layout.both.bottom - layout.topGone.bottom) < 0.5,
    `${layout.both.bottom.toFixed(2)} -> ${layout.topGone.bottom.toFixed(2)}`);

  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  — ${r.detail}` : ''}`);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  console.log(`screenshot: ${shot}`);
  await writeFile(join(outDir, 'm1-e2e.json'), JSON.stringify({ results, consoleErrors, at: new Date().toISOString() }, null, 2));
  process.exitCode = failed.length ? 1 : 0;
} catch (err) {
  console.error('E2E crashed:', err);
  process.exitCode = 2;
} finally {
  await browser.close();
  server.close();
}
