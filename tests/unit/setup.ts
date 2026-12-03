import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

// Create the real schema (migrations/0001 + 0002) before the tests in each file run.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
