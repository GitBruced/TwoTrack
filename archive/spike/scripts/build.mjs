import { build } from 'esbuild';
import { mkdirSync, existsSync } from 'node:fs';

const root = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

mkdirSync(`${root}/spike/extension`, { recursive: true });

await build({
  entryPoints: [`${root}/spike/harness/main.ts`],
  bundle: true,
  format: 'esm',
  target: 'chrome111',
  outfile: `${root}/spike/harness/harness.js`,
  logLevel: 'info',
});

await build({
  entryPoints: [`${root}/spike/src/probe-entry.ts`],
  bundle: true,
  format: 'iife',
  target: 'chrome111',
  outfile: `${root}/spike/extension/probe.js`,
  logLevel: 'info',
});

await build({
  entryPoints: [`${root}/spike/src/bridge.ts`],
  bundle: true,
  format: 'iife',
  target: 'chrome111',
  outfile: `${root}/spike/extension/bridge.js`,
  logLevel: 'info',
});

await build({
  entryPoints: [`${root}/spike/src/background.ts`],
  bundle: true,
  format: 'iife',
  target: 'chrome111',
  outfile: `${root}/spike/extension/background.js`,
  logLevel: 'info',
});

for (const file of ['spike/harness/harness.js', 'spike/extension/probe.js', 'spike/extension/bridge.js', 'spike/extension/background.js']) {
  if (!existsSync(`${root}/${file}`)) {
    throw new Error(`missing build output: ${file}`);
  }
}
console.log('build ok');
