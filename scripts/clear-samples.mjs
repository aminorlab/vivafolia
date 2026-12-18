// Removes the sample listings (every listing whose id starts with "sample-") and what hangs off them.
//   npm run db:clear-samples            the local database
//   npm run db:clear-samples:staging    staging (remote)
// It refuses production: the only targets are "local" and "staging", and anything else stops here.
import { spawnSync } from 'node:child_process';

const target = process.argv[2] ?? 'local';
const TARGETS = {
  local: ['d1', 'execute', 'vivafolia', '--local', '--file', 'seed/clear_samples.sql'],
  staging: [
    'd1',
    'execute',
    'vivafolia-staging',
    '--remote',
    '--env',
    'staging',
    '--file',
    'seed/clear_samples.sql',
  ],
};

if (!Object.hasOwn(TARGETS, target)) {
  console.error(
    `Refusing to run against "${target}". The sample listings only ever live in local and staging: ` +
      'use "local" or "staging".',
  );
  process.exit(1);
}
if (
  /prod/i.test(process.env.CLOUDFLARE_ENV ?? '') ||
  /prod/i.test(process.env.WRANGLER_ENV ?? '')
) {
  console.error('Refusing to run: a production environment is selected.');
  process.exit(1);
}

console.log(`Removing sample listings from ${target}…`);
const run = spawnSync('npx', ['wrangler', ...TARGETS[target]], { stdio: 'inherit', shell: true });
process.exit(run.status ?? 1);
