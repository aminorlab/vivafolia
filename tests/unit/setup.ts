import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

// Create the real schema (every file in migrations/) before the tests in each file run.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
