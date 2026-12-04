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

for (const file of ['spike/harness/harness.js', 'spike/extension/probe.js']) {
  if (!existsSync(`${root}/${file}`)) {
    throw new Error(`missing build output: ${file}`);
  }
}
console.log('build ok');
