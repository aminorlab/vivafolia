// Admin and its API stay reachable before launch (Cloudflare Access protects them).
const ADMIN_PREFIXES = ['/admin', '/api/admin'];

export function isAdminPath(pathname: string): boolean {
  return ADMIN_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'));
}
