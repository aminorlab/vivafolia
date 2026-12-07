import { env } from 'cloudflare:workers';

// Small, valid rows for the database tests. They pass the "published listings must be complete" CHECK.
export async function resetData(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM listings'),
    env.DB.prepare('DELETE FROM series'),
    env.DB.prepare('UPDATE countries SET is_live = 0, coming_soon = 0'),
    env.DB.prepare(
      "INSERT OR REPLACE INTO categories (id, label, sort, bg, ink, svg) VALUES ('lights','Lights',1,'#244B50','#FFFFFF','<g/>'), ('food','Food',2,'#F3BA96','#244B50','<g/>')",
    ),
  ]);
}

export async function makeLive(...ids: string[]): Promise<void> {
  for (const id of ids) {
    await env.DB.prepare('UPDATE countries SET is_live = 1 WHERE id = ?').bind(id).run();
  }
}

type Row = Record<string, string | number | null>;

const defaults: Row = {
  kind: 'festival',
  type_label: 'Festival',
  category_id: 'lights',
  one_line: 'A sample listing with enough words in it to pass.',
  country_id: 'sg',
  location_scope: 'address',
  venue_name: 'Sample Park',
  locality: 'Singapore',
  admin_area: '',
  date_status: 'confirmed',
  start_date: '2027-02-10',
  end_date: null,
  cost_text: 'Free',
  is_free: 1,
  official_url: 'https://example.com/',
  status: 'published',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
};

export async function addListing(row: Row): Promise<void> {
  const all: Row = { ...defaults, name: row.id ?? null, ...row };
  const cols = Object.keys(all);
  await env.DB.prepare(
    `INSERT INTO listings (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
  )
    .bind(...cols.map((c) => all[c] ?? null))
    .run();
}
