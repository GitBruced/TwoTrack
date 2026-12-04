import { readFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url)).replace(/[\\/]$/, '');
const extDir = join(root, 'spike', 'extension');
const manifestPath = join(extDir, 'manifest.json');

const failures = [];
const ok = (name, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  if (!cond) failures.push(name);
};

if (!existsSync(manifestPath)) {
  console.error('FAIL  manifest.json missing — run `node spike/scripts/build.mjs` first');
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

ok('manifest_version is 3', manifest.manifest_version === 3, String(manifest.manifest_version));
ok('name/version present', Boolean(manifest.name && manifest.version), `${manifest.name} ${manifest.version}`);
ok('minimum_chrome_version >= 111', Number(manifest.minimum_chrome_version) >= 111, manifest.minimum_chrome_version);
ok('no remote code (no content_security_policy relaxation)', !manifest.content_security_policy);

const script = manifest.content_scripts?.[0] ?? {};
ok('content script targets netflix.com', JSON.stringify(script.matches) === JSON.stringify(['https://www.netflix.com/*']), JSON.stringify(script.matches));
ok('content script runs at document_start', script.run_at === 'document_start', script.run_at);
ok('content script runs in MAIN world', script.world === 'MAIN', script.world);
ok('host_permissions limited to netflix.com',
  JSON.stringify(manifest.host_permissions) === JSON.stringify(['https://www.netflix.com/*']),
  JSON.stringify(manifest.host_permissions));

const jsFile = script.js?.[0];
const bundlePath = jsFile ? join(extDir, jsFile) : '';
ok('bundle exists', Boolean(bundlePath && existsSync(bundlePath)), jsFile ?? 'none');
if (bundlePath && existsSync(bundlePath)) {
  const size = statSync(bundlePath).size;
  ok('bundle size sane (> 5 KB, < 200 KB)', size > 5_000 && size < 200_000, `${size} bytes`);

  const code = readFileSync(bundlePath, 'utf8');
  ok('no eval() in bundle', !/(^|[^.\w])eval\s*\(/.test(code));
  ok('no new Function() in bundle', !/new\s+Function\s*\(/.test(code));
  ok('no chrome.* extension API use (MAIN world has none)',
    !/chrome\.(runtime|storage|tabs|scripting|downloads)\b/.test(code));
  ok('injection marker present', code.includes('__twotrackProbe'));
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('\nmanifest + bundle checks passed');
