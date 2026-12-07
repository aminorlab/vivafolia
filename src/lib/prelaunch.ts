// Admin and its API stay reachable before launch (Cloudflare Access protects them).
const ADMIN_PREFIXES = ['/admin', '/api/admin'];

export function isAdminPath(pathname: string): boolean {
  return ADMIN_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

// These two files decide for themselves what to say before launch (robots.txt keeps crawlers out, sitemap.xml is a 404).
const OWN_PRELAUNCH_PATHS = ['/robots.txt', '/sitemap.xml'];

export function handlesOwnPrelaunch(pathname: string): boolean {
  return OWN_PRELAUNCH_PATHS.includes(pathname);
}
