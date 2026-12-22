// GET /api/admin/import/files/template or /example: the two files on the Import screen's side panel.
import type { APIRoute } from 'astro';
import example from '../../../../../../import/vivafolia-import-example.csv?raw';
import template from '../../../../../../import/vivafolia-import-template.csv?raw';

export const prerender = false;

const FILES: Record<string, { file: string; text: string }> = {
  template: { file: 'vivafolia-import-template.csv', text: template },
  example: { file: 'vivafolia-import-example.csv', text: example },
};

export const GET: APIRoute = ({ params, locals }) => {
  if (!locals.admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const f = FILES[params.name ?? ''];
  if (!f) return new Response(null, { status: 404 });
  return new Response(f.text, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${f.file}"`,
      'Cache-Control': 'no-store',
    },
  });
};
