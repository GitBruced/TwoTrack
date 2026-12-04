import { readFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

const out = '.output/chrome-mv3';
const manifestPath = join(out, 'manifest.json');

const failures = [];
const ok = (name, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  if (!cond) failures.push(name);
};

if (!existsSync(manifestPath)) {
  console.error('FAIL  manifest missing — run `npx wxt build` first');
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
ok('manifest_version is 3', manifest.manifest_version === 3, String(manifest.manifest_version));
ok('name/version present', Boolean(manifest.name && manifest.version), `${manifest.name} ${manifest.version}`);
ok('minimum_chrome_version >= 111', Number(manifest.minimum_chrome_version) >= 111, manifest.minimum_chrome_version);
ok('no remote code', !manifest.content_security_policy);

const hosts = manifest.host_permissions ?? [];
ok('host_permissions cover netflix + CDN only',
  hosts.includes('https://www.netflix.com/*')
  && hosts.includes('https://*.nflxvideo.net/*')
  && hosts.every((h) => /^https:\/\/(\*\.)?(www\.)?(netflix\.com|nflxvideo\.net|nflxso\.net)\/\*$/.test(h)),
  JSON.stringify(hosts));

const scripts = manifest.content_scripts ?? [];
const mainScript = scripts.find((cs) => cs.world === 'MAIN');
const isolated = scripts.find((cs) => cs.world !== 'MAIN');
ok('a MAIN-world content script exists', Boolean(mainScript), JSON.stringify(scripts.map((cs) => ({ js: cs.js, world: cs.world ?? 'isolated' }))));
ok('an isolated content script exists', Boolean(isolated));
ok('both run at document_start', mainScript?.run_at === 'document_start' && isolated?.run_at === 'document_start',
  `${mainScript?.run_at} / ${isolated?.run_at}`);
ok('all content scripts match netflix.com', scripts.every((cs) => JSON.stringify(cs.matches) === JSON.stringify(['https://www.netflix.com/*'])));

const files = [...scripts.flatMap((cs) => cs.js ?? []), manifest.background?.service_worker, manifest.action?.default_popup]
  .filter(Boolean);
ok('referenced bundles exist', files.every((f) => existsSync(join(out, f))), JSON.stringify(files));

const mainBundle = mainScript?.js?.[0] ? join(out, mainScript.js[0]) : '';
if (mainBundle && existsSync(mainBundle)) {
  const code = readFileSync(mainBundle, 'utf8');
  const size = statSync(mainBundle).size;
  ok('MAIN bundle size sane', size > 2_000 && size < 200_000, `${size} bytes`);
  ok('no eval() in MAIN bundle', !/(^|[^.\w])eval\s*\(/.test(code));
  ok('no chrome.* in MAIN bundle', !/chrome\.(runtime|storage|tabs)\b/.test(code));
  ok('MAIN bundle has the RPC hook', code.includes('__tt') && code.includes('req'));
}

ok('no Firefox-only manifest keys', !manifest.browser_specific_settings);

const icons = manifest.icons ?? {};
ok('manifest icons present and built',
  ['16', '32', '48', '128'].every((size) => Boolean(icons[size]) && existsSync(join(out, icons[size]))),
  JSON.stringify(icons));

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('\nWXT manifest + bundle checks passed');
