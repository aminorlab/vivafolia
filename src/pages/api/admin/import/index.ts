// POST /api/admin/import  { filename, text, skip?: number[], cities?: { [row]: string } }: step 3 of Import CSV.
// Checks the file again, then adds every row that has no error (and was not skipped) as a draft.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { badBody, readObject } from '../../../../lib/admin/api';
import { runImport } from '../../../../lib/admin/import-service';
const MAX_FILE_CHARS = 1_000_000;

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const body = await readObject(request);
  if (!body || typeof body.text !== 'string') return badBody();
  if (body.text.length > MAX_FILE_CHARS) {
    return Response.json({ error: 'That file is too big for an import (1 MB at most).' }, { status: 422 });
  }
  const skip = Array.isArray(body.skip)
    ? body.skip.filter((n): n is number => Number.isInteger(n))
    : [];
  const cities: Record<string, string> = {};
  if (body.cities && typeof body.cities === 'object') {
    for (const [row, city] of Object.entries(body.cities)) {
      if (typeof city === 'string') cities[row] = city;
    }
  }
  const filename = typeof body.filename === 'string' ? body.filename : 'import.csv';
  const result = await runImport(env.DB, admin.email, filename, body.text, { skip, cities });
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  return Response.json(
    { ok: true, importId: result.importId, imported: result.imported, skipped: result.skipped },
    { status: 201 },
  );
};
