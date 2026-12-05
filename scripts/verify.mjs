// Project gate: typecheck -> tests -> build -> manifest/bundle checks.
// Deliberately Node, not bash: `pnpm verify` has to be identical from PowerShell,
// cmd and git-bash (a bash script fails here because `bash` resolves to WSL's stub).
// Each step reuses a package.json script so there is one definition per step.
import { spawnSync } from 'node:child_process';

const steps = [
  ['typecheck', 'pnpm run typecheck'],
  ['test', 'pnpm run test'],
  ['build', 'pnpm run build'],
  ['check:extension', 'node scripts/check-extension.mjs'],
];

for (const [name, command] of steps) {
  console.log(`\n== ${name} ==`);
  const result = spawnSync(command, { stdio: 'inherit', shell: true });
  if (result.status !== 0) {
    console.error(`\nFAILED: ${name} (exit ${result.status ?? 'spawn error'})`);
    process.exit(result.status ?? 1);
  }
}

console.log('\n== ok: verify passed ==');
