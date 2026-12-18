// GET /api/admin/me: who is signed in. The admin screens read it for the sidebar; the middleware has already
// checked the Access token and the team list by the time this runs.
import type { APIRoute } from 'astro';

export const prerender = false;

export const GET: APIRoute = ({ locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  return Response.json({ email: admin.email, role: admin.role });
};
