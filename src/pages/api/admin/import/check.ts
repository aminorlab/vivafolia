// POST /api/admin/import/check  { filename, text }: step 2 of Import CSV. Reads the file and says, row by row, what
// would happen. Writes nothing.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { badBody, readObject } from '../../../../lib/admin/api';
import { checkFile } from '../../../../lib/admin/import-service';

export const prerender = false;
/** About 200 rows of 24 columns is well under this; anything bigger is not a listings file. */
const MAX_FILE_CHARS = 1_000_000;

export const POST: APIRoute = async ({ request, locals }) => {
  if (!locals.admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const body = await readObject(request);
  if (!body || typeof body.text !== 'string') return badBody();
  if (body.text.length > MAX_FILE_CHARS) {
    return Response.json({ error: 'That file is too big for an import (1 MB at most).' }, { status: 422 });
  }
  const { report } = await checkFile(env.DB, body.text);
  return Response.json({ report });
};
