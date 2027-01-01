// Builds the Worker, runs it locally with PRELAUNCH=true against an EMPTY database (no migrations, like
// production before Sprint 4), and checks that every public route shows the launching soon page.
// Run with: npm run test:prelaunch
import { spawn, execSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 4411;
const base = `http://localhost:${PORT}`;
const state = mkdtempSync(join(tmpdir(), 'vf-prelaunch-'));

execSync('npm run build', { stdio: 'inherit', env: { ...process.env, CLOUDFLARE_ENV: '' } });
writeFileSync('dist/server/.dev.vars', 'PRELAUNCH=true\n'); // beats any local .dev.vars copied in at build

const server = spawn('npx', ['astro', 'preview', '--port', String(PORT)], {
  shell: true,
  stdio: 'ignore',
  env: { ...process.env, PERSIST_STATE_DIR: state },
});
const stop = () => {
  try {
    if (process.platform === 'win32')
      execSync(`taskkill /F /T /PID ${server.pid}`, { stdio: 'ignore' });
    else process.kill(-server.pid);
  } catch {
    // already gone
  }
  try {
    server.kill();
  } catch {
    // already gone
  }
  rmSync(state, { recursive: true, force: true });
};

let failed = 0;
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) failed++;
};

try {
  for (let i = 0; ; i++) {
    try {
      await fetch(`${base}/launching-soon`);
      break;
    } catch {
      if (i > 60) throw new Error('preview server did not start');
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  for (const path of [
    '/',
    '/health',
    '/singapore',
    '/some/deep/path',
    '/launching-soon',
    '/about',
    '/privacy',
    '/terms',
    '/list-your-event',
  ]) {
    const res = await fetch(base + path, { redirect: 'manual' });
    const body = await res.text();
    check(res.status === 200, `${path} -> ${res.status} (want 200)`);
    check(
      body.includes('Coming') && body.includes('hello@vivafolia.com'),
      `${path} shows the launching soon page`,
    );
    check(!body.includes('<script'), `${path} has no JavaScript`);
    check(!res.headers.has('set-cookie'), `${path} sets no cookie`);
    check(!body.includes('Live countries'), `${path} does not show the health page`);
  }
  const robots = await fetch(base + '/robots.txt');
  const robotsBody = await robots.text();
  check(robots.status === 200, `/robots.txt -> ${robots.status} (want 200)`);
  check(robotsBody.split(/\r?\n/).includes('Disallow: /'), '/robots.txt disallows everything');
  check(!robotsBody.includes('Sitemap'), '/robots.txt names no sitemap');
  const img = await fetch(base + '/img/listings/draft-1/abcdef123456.webp');
  check(
    img.status === 404,
    `/img/<missing picture> -> ${img.status} (want 404, not the launching soon page)`,
  );
  const sitemap = await fetch(base + '/sitemap.xml');
  check(sitemap.status === 404, `/sitemap.xml -> ${sitemap.status} (want 404)`);
} catch (e) {
  console.error(e);
  failed++;
} finally {
  stop();
}
process.exit(failed ? 1 : 0);
