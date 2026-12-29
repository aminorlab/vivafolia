// Admin and its API stay reachable before launch (Cloudflare Access protects them).
const ADMIN_PREFIXES = ['/admin', '/api/admin'];

/**
 * The address as the router will read it: percent-codes undone (even twice over), backslashes and repeated slashes
 * flattened, lower case. "/%61dmin" and "//admin" are the admin as far as the second lock is concerned.
 */
export function normalisedPath(pathname: string): string {
  let p = pathname;
  for (let i = 0; i < 3; i++) {
    try {
      const d = decodeURIComponent(p);
      if (d === p) break;
      p = d;
    } catch {
      break; // not valid percent-codes: leave as is
    }
  }
  return p
    .replaceAll(String.fromCharCode(92), '/')
    .replace(/\/{2,}/g, '/')
    .toLowerCase();
}

export function isAdminPath(pathname: string): boolean {
  const p = normalisedPath(pathname);
  return ADMIN_PREFIXES.some((a) => p === a || p.startsWith(a + '/'));
}

// These two files decide for themselves what to say before launch (robots.txt keeps crawlers out, sitemap.xml is a 404).
const OWN_PRELAUNCH_PATHS = ['/robots.txt', '/sitemap.xml'];

export function handlesOwnPrelaunch(pathname: string): boolean {
  return OWN_PRELAUNCH_PATHS.includes(pathname);
}
