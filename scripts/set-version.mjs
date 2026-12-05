// Set the single source of truth for the version: package.json.
// WXT copies it into the manifest and uses it in the zip filename.
import { readFileSync, writeFileSync } from 'node:fs';

const version = process.argv[2];
if (!version || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`usage: node scripts/set-version.mjs <x.y.z>  (got: ${version ?? ''})`);
  process.exit(1);
}

const path = new URL('../package.json', import.meta.url);
const raw = readFileSync(path, 'utf8');
const pkg = JSON.parse(raw);
if (pkg.version === version) {
  console.log(`package.json already at ${version}`);
  process.exit(0);
}

pkg.version = version;
// Keep the checkout's line endings (CRLF here) so the release commit touches one line only.
const eol = raw.includes('\r\n') ? '\r\n' : '\n';
writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`.replace(/\n/g, eol));
console.log(`package.json: ${version}`);
