// Self-hosted CRX channel: sign .output/chrome-mv3 with a local key and emit a
// release/ folder (crx + update.xml + hosting headers + policy installers).
// Design decisions and the runbook live in docs/distribution.md.
import { spawnSync } from 'node:child_process';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import {
  copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const BUILD_DIR = resolve('.output/chrome-mv3');
const PACKED = resolve('.output/chrome-mv3.crx');
const RELEASE_DIR = resolve('release');

// The signing key stays outside the repo: no git, no cloud-synced folder.
const KEY_PATH = process.env.TT_KEY_PATH
  ? resolve(process.env.TT_KEY_PATH)
  : join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'TwoTrack', 'signing', 'twotrack.pem');

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const has = (name) => process.argv.includes(`--${name}`);
const die = (msg) => {
  console.error(`error: ${msg}`);
  process.exit(1);
};

const spkiDer = (pem) => createPublicKey(createPrivateKey(pem)).export({ type: 'spki', format: 'der' });

// Chrome's extension ID: sha256(SPKI DER)[0..16], each nibble mapped onto a..p.
const idFromDer = (der) => [...createHash('sha256').update(der).digest().subarray(0, 16)]
  .map((b) => String.fromCharCode(97 + (b >> 4), 97 + (b & 0xf)))
  .join('');

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function findBrowser() {
  if (process.env.TT_BROWSER) return process.env.TT_BROWSER;
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ];
  const found = candidates.find((p) => existsSync(p));
  if (found) return found;
  return process.platform === 'win32' ? die('no Chrome/Edge found — set TT_BROWSER=<exe>') : 'google-chrome';
}

function keygen() {
  if (existsSync(KEY_PATH) && !has('force')) {
    die(`${KEY_PATH} already exists — --force would replace it and change the extension ID`);
  }
  mkdirSync(dirname(KEY_PATH), { recursive: true });
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  writeFileSync(KEY_PATH, privateKey, { mode: 0o600 });

  const der = spkiDer(privateKey);
  console.log(`key:  ${KEY_PATH}`);
  console.log(`id:   ${idFromDer(der)}`);
  console.log(`key:  ${der.toString('base64')}`);
  console.log('\nPut the base64 key into EXTENSION_KEY in wxt.config.ts and back the .pem up offline.');
  console.log('Losing the .pem changes the ID and orphans every installed copy.');
}

function pack(pemPath) {
  const browser = findBrowser();
  if (existsSync(PACKED)) unlinkSync(PACKED); // chrome refuses to tell us if it skipped an existing file
  spawnSync(browser, [`--pack-extension=${BUILD_DIR}`, `--pack-extension-key=${pemPath}`, '--no-message-box'], {
    stdio: 'inherit',
  });
  // chrome.exe returns immediately and writes the crx on a background thread.
  const deadline = Date.now() + 20000;
  while (!existsSync(PACKED) && Date.now() < deadline) sleep(300);
  if (!existsSync(PACKED)) die(`no crx produced (${browser})`);
}

function release() {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  const version = pkg.version;
  const baseUrl = (arg('base-url') ?? process.env.TT_UPDATE_BASE_URL ?? '').replace(/\/+$/, '');
  if (!/^https:\/\/[^/]+\S*$/.test(baseUrl)) {
    die('need an HTTPS host: --base-url https://twotrack.pages.dev (or TT_UPDATE_BASE_URL)');
  }
  if (!existsSync(KEY_PATH)) die(`no signing key at ${KEY_PATH} — run: pnpm crx:keygen`);

  const der = spkiDer(readFileSync(KEY_PATH, 'utf8'));
  const id = idFromDer(der);
  const manifestKey = der.toString('base64');
  const updateUrl = `${baseUrl}/update.xml`;

  console.log(`== build ${version} (update_url ${updateUrl}) ==`);
  const build = spawnSync('pnpm run build', {
    stdio: 'inherit', shell: true, env: { ...process.env, TT_UPDATE_URL: updateUrl },
  });
  if (build.status !== 0) die('build failed');

  const manifest = JSON.parse(readFileSync(join(BUILD_DIR, 'manifest.json'), 'utf8'));
  if (manifest.version !== version) die(`manifest version ${manifest.version} != package.json ${version}`);
  if (manifest.key !== manifestKey) {
    die('manifest.key does not match the signing key — update EXTENSION_KEY in wxt.config.ts (its ID would differ)');
  }
  if (manifest.update_url !== updateUrl) die(`manifest.update_url is ${manifest.update_url}, expected ${updateUrl}`);

  console.log(`== pack (${id}) ==`);
  pack(KEY_PATH);

  const crx = readFileSync(PACKED);
  if (crx.subarray(0, 4).toString('latin1') !== 'Cr24') die('packed file is not a CRX3');
  if (!crx.includes(createHash('sha256').update(der).digest().subarray(0, 16))) {
    die('crx header does not carry this key ID');
  }

  const crxName = `twotrack-${version}.crx`;
  mkdirSync(RELEASE_DIR, { recursive: true });
  // release/ is a pure build product: drop the previous version's files so the
  // folder that gets uploaded never mixes two releases.
  for (const name of readdirSync(RELEASE_DIR)) {
    if (/\.(crx|reg)$/.test(name) || ['update.xml', '_headers', 'install-policy.ps1'].includes(name)) {
      unlinkSync(join(RELEASE_DIR, name));
    }
  }
  copyFileSync(PACKED, join(RELEASE_DIR, crxName));

  writeFileSync(join(RELEASE_DIR, 'update.xml'), `<?xml version='1.0' encoding='UTF-8'?>
<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'>
  <app appid='${id}'>
    <updatecheck codebase='${baseUrl}/${crxName}' version='${version}' />
  </app>
</gupdate>
`);

  // Cloudflare Pages / Netlify read _headers; without the crx MIME type the policy
  // install is silently skipped (see docs/distribution.md).
  writeFileSync(join(RELEASE_DIR, '_headers'), `/*.crx
  Content-Type: application/x-chrome-extension
/*.xml
  Cache-Control: max-age=60
`);

  // The install link must be clicked FROM a page inside the allowed install
  // source: pasting the .crx URL has no referrer, which always fails with
  // CRX_REQUIRED_PROOF_MISSING (see docs/distribution.md).
  writeFileSync(join(RELEASE_DIR, 'install.html'), `<!doctype html>
<html lang="zh-Hant">
<meta charset="utf-8">
<title>TwoTrack ${version}</title>
<style>
  body { font: 16px/1.7 system-ui, sans-serif; max-width: 42rem; margin: 4rem auto; padding: 0 1rem; }
  code { background: #0001; padding: .1em .3em; border-radius: .2em; }
  .btn { display: inline-block; padding: .7rem 1.4rem; background: #0b57d0; color: #fff;
         border-radius: .4rem; text-decoration: none; font-weight: 600; }
  .muted { color: #666; font-size: .9rem; }
</style>
<h1>TwoTrack ${version}</h1>
<p>先套用政策檔（<code>policy-chrome.reg</code> / <code>policy-edge.reg</code>），重新載入原則，再按下面的按鈕。</p>
<p><a class="btn" href="${crxName}">安裝 TwoTrack ${version}</a></p>
<p class="muted">直接貼上 .crx 網址沒有 referrer，會被 CRX_REQUIRED_PROOF_MISSING 擋掉，一定要從這一頁點。</p>
<p><a href="update.xml">update.xml</a> · <a href="policy-chrome.reg">Chrome 政策</a> · <a href="policy-edge.reg">Edge 政策</a></p>
</html>
`);
  for (const [browser, key] of [
    ['chrome', 'Google\\Chrome'],
    ['edge', 'Microsoft\\Edge'],
  ]) {
    // Click-install policies: Sources + Allowlist. Works on an unmanaged PC once
    // the link is clicked from a page on the allowed origin (install.html).
    // Forcelist is deliberately absent - it is [BLOCKED] outside managed devices.
    // Value names must be numeric: registry list policies ignore anything else.
    writeFileSync(join(RELEASE_DIR, `policy-${browser}.reg`), `Windows Registry Editor Version 5.00

[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\${key}\\ExtensionInstallSources]
"1"="${baseUrl}/*"

[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\${key}\\ExtensionInstallAllowlist]
"1"="${id}"
`);
  }

  console.log(`\nid:      ${id}`);
  console.log(`crx:     release/${crxName} (${(crx.length / 1024).toFixed(1)} KB)`);
  console.log(`update:  release/update.xml`);
  console.log(`policy:  release/policy-chrome.reg, release/policy-edge.reg (double-click, admin)`);
  console.log(`install: deploy/install-policy.ps1 -Browser Both -BaseUrl ${baseUrl} (admin, reads the live update.xml)`);
  console.log(`verify:  curl -sI ${baseUrl}/${crxName} | grep -i content-type   # want application/x-chrome-extension`);
}

const command = process.argv[2];
if (command === 'keygen') keygen();
else if (command === 'release' || command === 'pack') release();
else die('usage: node scripts/crx.mjs keygen [--force] | release --base-url https://host [--edge]');
