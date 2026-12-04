import { build } from 'esbuild';

await build({
  entryPoints: ['dev/main.ts'],
  bundle: true,
  format: 'esm',
  target: 'chrome111',
  outfile: 'dev/harness.js',
  logLevel: 'info',
});
console.log('dev harness built');
