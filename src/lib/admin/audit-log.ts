// The Audit log screen (ADMIN.md 9): reading audit_log newest first with filters, the Show changes detail, Download
// CSV, and Undo. Entries are only ever added: Undo writes a new entry.
import type { Failure } from './listing-service';
import { loadListing, saveListing } from './listing-service';
import { toCsv } from './csv';
import { SECTION_LABEL, SPEC_BY_KEY, loadSettings } from './settings';
import { auditStatement } from './audit';

export const SYSTEM_EMAIL = 'system';
export const TYPES = [
  'all',
  'listings',
  'countries',
  'inbox',
  'imports',
  'settings',
  'system',
] as const;
export type AuditType = (typeof TYPES)[number];
export const TYPE_LABEL: Record<AuditType, string> = {
  all: 'All',
  listings: 'Listings',
  countries: 'Countries',
  inbox: 'Inbox',
  imports: 'Imports',
  settings: 'Settings',
  system: 'System jobs',
};
export const PERIODS = ['7', '30', '90', 'all'] as const;
export type AuditPeriod = (typeof PERIODS)[number];
export const PERIOD_LABEL: Record<AuditPeriod, string> = {
  '7': 'Last 7 days',
  '30': 'Last 30 days',
  '90': 'Last 90 days',
  all: 'All time',
};
export const ACTION_LABEL: Record<string, string> = {
  create: 'Created',
  update: 'Updated',
  publish: 'Published',
  unpublish: 'Unpublished',
  archive: 'Archived',
  restore: 'Restored',
  delete: 'Deleted',
  check: 'Checked',
  claim: 'Claimed',
  merge: 'Merged',
  import: 'Imported',
  undo: 'Undid a change',
  setting: 'Changed setting',
};
const TYPE_ENTITIES: Record<Exclude<AuditType, 'all' | 'system'>, string[]> = {
  listings: ['listing', 'series', 'page'],
  countries: ['country'],
  inbox: ['submission'],
  imports: ['import'],
  settings: ['setting', 'team'],
};
const ENTITY_WORD: Record<string, string> = {
  listing: 'listing',
  series: 'yearly series',
  page: 'dedicated page',
  country: 'country',
  submission: 'inbox',
  import: 'import',
  setting: 'setting',
  team: 'team',
};

export interface AuditQuery {
  q: string;
  person: string;
  period: AuditPeriod;
  type: AuditType;
  limit: number;
}
export const PAGE_SIZE = 50;

export function queryFrom(params: URLSearchParams): AuditQuery {
  const period = params.get('period') as AuditPeriod;
  const type = params.get('type') as AuditType;
  const limit = Number(params.get('limit'));
  return {
    q: (params.get('q') ?? '').trim().slice(0, 80),
    person: (params.get('person') ?? '').trim().slice(0, 120),
    period: PERIODS.includes(period) ? period : '30',
    type: TYPES.includes(type) ? type : 'all',
    limit: Number.isFinite(limit) && limit >= PAGE_SIZE ? Math.min(limit, 1000) : PAGE_SIZE,
  };
}

export interface Change {
  field: string;
  from: string;
  to: string;
}
export interface AuditRow {
  id: number;
  at: string;
  /** '2026-11-29': for the day headings, in Singapore time */
  day: string;
  time: string;
  email: string;
  role: string;
  isSystem: boolean;
  action: string;
  actionLabel: string;
  entity: string;
  entityWord: string;
  entityId: string;
  label: string;
  note: string;
  href: string | null;
  changes: Change[];
  canUndo: boolean;
}
export interface AuditPage {
  rows: AuditRow[];
  /** every change that matches the filters (not only the rows shown) */
  total: number;
  people: string[];
  query: AuditQuery;
}

const humanField = (key: string) => {
  const s = key.replaceAll('_', ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export function showValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v))
    return v.length === 0 ? '—' : `${v.length} item${v.length === 1 ? '' : 's'}`;
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 120);
  const t = String(v);
  return t.length > 140 ? `${t.slice(0, 140)}…` : t;
}

function where(q: AuditQuery, now: Date): { sql: string; binds: unknown[] } {
  const parts: string[] = [];
  const binds: unknown[] = [];
  if (q.q) {
    const like = `%${q.q.replace(/[%_]/g, '')}%`;
    parts.push(
      `(a.user_email LIKE ? OR a.entity_id LIKE ?
        OR (a.entity IN ('listing','page') AND a.entity_id IN (SELECT id FROM listings WHERE name LIKE ?))
        OR (a.entity = 'country' AND a.entity_id IN (SELECT id FROM countries WHERE name LIKE ?))
        OR (a.entity = 'import' AND a.entity_id IN (SELECT CAST(id AS TEXT) FROM imports WHERE filename LIKE ?)))`,
    );
    binds.push(like, like, like, like, like);
  }
  if (q.person) {
    parts.push('a.user_email = ?');
    binds.push(q.person);
  }
  if (q.period !== 'all') {
    parts.push('a.created_at >= ?');
    binds.push(new Date(now.getTime() - Number(q.period) * 86_400_000).toISOString());
  }
  if (q.type === 'system') parts.push(`a.user_email = '${SYSTEM_EMAIL}'`);
  else if (q.type !== 'all') {
    const ents = TYPE_ENTITIES[q.type];
    parts.push(`a.entity IN (${ents.map(() => '?').join(',')})`);
    binds.push(...ents);
  }
  return { sql: parts.length ? `WHERE ${parts.join(' AND ')}` : '', binds };
}

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' });
const timeFmt = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Singapore',
});

interface Raw {
  id: number;
  user_email: string;
  action: string;
  entity: string;
  entity_id: string;
  diff: string | null;
  created_at: string;
  role: string | null;
}

async function labelsFor(db: D1Database, raws: Raw[]) {
  const ids = (entities: string[]) => [
    ...new Set(raws.filter((r) => entities.includes(r.entity)).map((r) => r.entity_id)),
  ];
  const lookup = async (sql: string, values: string[]) => {
    const out = new Map<string, Record<string, unknown>>();
    for (let i = 0; i < values.length; i += 50) {
      const chunk = values.slice(i, i + 50);
      const res = await db
        .prepare(sql.replace('(?)', `(${chunk.map(() => '?').join(',')})`))
        .bind(...chunk)
        .all<Record<string, unknown>>();
      for (const r of res.results) out.set(String(r.id), r);
    }
    return out;
  };
  const listings = await lookup(
    'SELECT id, name FROM listings WHERE id IN (?)',
    ids(['listing', 'page']),
  );
  const countries = await lookup(
    'SELECT id, name FROM countries WHERE id IN (?)',
    ids(['country']),
  );
  const imports = await lookup(
    'SELECT CAST(id AS TEXT) AS id, filename, rows_imported, rows_skipped FROM imports WHERE CAST(id AS TEXT) IN (?)',
    ids(['import']),
  );
  const subs = await lookup(
    'SELECT CAST(id AS TEXT) AS id, type, name FROM submissions WHERE CAST(id AS TEXT) IN (?)',
    ids(['submission']),
  );
  return { listings, countries, imports, subs };
}

export async function loadAuditLog(
  db: D1Database,
  q: AuditQuery,
  now: Date = new Date(),
): Promise<AuditPage> {
  const w = where(q, now);
  const raws = (
    await db
      .prepare(
        `SELECT a.id, a.user_email, a.action, a.entity, a.entity_id, a.diff, a.created_at, t.role
         FROM audit_log a LEFT JOIN team_members t ON lower(t.email) = lower(a.user_email)
         ${w.sql} ORDER BY a.id DESC LIMIT ?`,
      )
      .bind(...w.binds, q.limit)
      .all<Raw>()
  ).results;
  const total =
    (
      await db
        .prepare(`SELECT COUNT(*) AS n FROM audit_log a ${w.sql}`)
        .bind(...w.binds)
        .first<{ n: number }>()
    )?.n ?? 0;
  const people = (
    await db
      .prepare(
        `SELECT DISTINCT user_email FROM audit_log WHERE user_email != '${SYSTEM_EMAIL}' ORDER BY 1`,
      )
      .all<{ user_email: string }>()
  ).results.map((r) => r.user_email);
  const names = await labelsFor(db, raws);
  const typeNames: Record<string, string> = {
    suggest: 'Suggestion',
    correct: 'Correction',
    remove: 'Removal request',
    claim: 'Claim',
    early: 'Early access',
  };

  const rows = raws.map((r): AuditRow => {
    const date = new Date(r.created_at);
    const diff = r.diff ? (JSON.parse(r.diff) as Record<string, [unknown, unknown]>) : {};
    const changes = Object.entries(diff).map(([k, [from, to]]) => ({
      field: humanField(k),
      from: showValue(from),
      to: showValue(to),
    }));
    let label = r.entity_id;
    let note = '';
    let href: string | null = null;
    if (r.entity === 'listing' || r.entity === 'page') {
      const n = names.listings.get(r.entity_id);
      label = n ? String(n.name) : r.entity_id;
      href = n ? `/admin/listings/${r.entity_id}${r.entity === 'page' ? '/dedicated' : ''}` : null;
    } else if (r.entity === 'country') {
      const n = names.countries.get(r.entity_id);
      label = n ? String(n.name) : r.entity_id;
      href = n ? `/admin/countries/${r.entity_id}` : null;
    } else if (r.entity === 'import') {
      const n = names.imports.get(r.entity_id);
      if (n) {
        label = String(n.filename);
        note = `${n.rows_imported} drafts created · ${n.rows_skipped} rows skipped`;
      }
    } else if (r.entity === 'submission') {
      const n = names.subs.get(r.entity_id);
      label =
        r.entity_id === 'clean-up'
          ? 'Nightly clean-up'
          : n
            ? `${typeNames[String(n.type)] ?? 'Submission'}${n.name ? `: ${n.name}` : ''}`
            : `Submission ${r.entity_id}`;
      href = r.entity_id === 'clean-up' ? null : '/admin/inbox';
    } else if (r.entity === 'setting') {
      label = SECTION_LABEL[r.entity_id] ?? humanField(r.entity_id);
    }
    if (r.action === 'check' && !note) note = 'Source re-checked';
    if (r.action === 'undo' && !note) note = 'Put an earlier change back';
    const isSystem = r.user_email === SYSTEM_EMAIL;
    return {
      id: r.id,
      at: r.created_at,
      day: dayFmt.format(date),
      time: timeFmt.format(date),
      email: r.user_email,
      role: isSystem ? 'Nightly job' : r.role ? r.role[0]!.toUpperCase() + r.role.slice(1) : '',
      isSystem,
      action: r.action,
      actionLabel: ACTION_LABEL[r.action] ?? r.action,
      entity: r.entity,
      entityWord: ENTITY_WORD[r.entity] ?? r.entity,
      entityId: r.entity_id,
      label,
      note,
      href,
      changes,
      canUndo:
        changes.length > 0 &&
        ((r.entity === 'listing' && r.action === 'update') ||
          (r.entity === 'setting' &&
            r.action === 'setting' &&
            Object.keys(diff).every((k) => SPEC_BY_KEY.has(k)))),
    };
  });
  return { rows, total, people, query: q };
}

/** The spreadsheet: every change that matches the filters (up to 5,000), with the changes written out. */
export async function auditCsv(
  db: D1Database,
  q: AuditQuery,
  now: Date = new Date(),
): Promise<string> {
  const page = await loadAuditLog(db, { ...q, limit: 5000 }, now);
  const rows: string[][] = [
    ['Time (UTC)', 'Who', 'Role', 'Action', 'Type', 'What', 'Id', 'Changes'],
  ];
  for (const r of page.rows) {
    rows.push([
      r.at,
      r.isSystem ? 'System' : r.email,
      r.role,
      r.actionLabel,
      r.entityWord,
      r.label,
      r.entityId,
      r.changes.map((c) => `${c.field}: ${c.from} → ${c.to}`).join('; '),
    ]);
  }
  return toCsv(rows);
}

export type UndoResult = { ok: true; id: string; listing: boolean } | Failure;

/**
 * Puts one listing change back. It only goes ahead if each changed field still has the value that change gave it,
 * so an older change can't wipe out a newer one. It is logged as a new "Undid a change" entry.
 */
export async function undoChange(
  db: D1Database,
  email: string,
  auditId: number,
  now: Date = new Date(),
): Promise<UndoResult> {
  const row = await db
    .prepare('SELECT action, entity, entity_id, diff FROM audit_log WHERE id = ?')
    .bind(auditId)
    .first<{ action: string; entity: string; entity_id: string; diff: string | null }>();
  if (!row) return { ok: false, status: 404, message: 'That entry doesn’t exist.' };
  if (row.entity === 'setting' && row.action === 'setting' && row.diff) {
    return undoSetting(db, email, row.diff, row.entity_id, now);
  }
  if (row.entity !== 'listing' || row.action !== 'update' || !row.diff) {
    return { ok: false, status: 409, message: 'This kind of change can’t be undone here.' };
  }
  const diff = JSON.parse(row.diff) as Record<string, [unknown, unknown]>;
  const stored = await loadListing(db, row.entity_id);
  if (!stored) return { ok: false, status: 404, message: 'That listing doesn’t exist any more.' };
  const current = stored.input as unknown as Record<string, unknown>;
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const moved = Object.entries(diff).filter(([k, [, to]]) => !same(current[k], to));
  if (moved.length > 0) {
    return {
      ok: false,
      status: 409,
      message:
        'This has changed again since, so it can’t be undone safely. Undo the newer change first, or edit the listing.',
    };
  }
  const patch = Object.fromEntries(Object.entries(diff).map(([k, [from]]) => [k, from]));
  const saved = await saveListing(db, email, row.entity_id, patch, { now, action: 'undo' });
  if (!('ok' in saved) || saved.ok === false) return saved as Failure;
  return { ok: true, id: row.entity_id, listing: true };
}

/** Puts a Settings section's numbers back, if they still have the values that change gave them. */
async function undoSetting(
  db: D1Database,
  email: string,
  rawDiff: string,
  section: string,
  now: Date,
): Promise<UndoResult> {
  const diff = JSON.parse(rawDiff) as Record<string, [number, number]>;
  if (!Object.keys(diff).every((k) => SPEC_BY_KEY.has(k))) {
    return { ok: false, status: 409, message: 'This kind of change can’t be undone here.' };
  }
  const current = await loadSettings(db);
  if (Object.entries(diff).some(([k, [, to]]) => current[k] !== to)) {
    return {
      ok: false,
      status: 409,
      message:
        'This has changed again since, so it can’t be undone safely. Undo the newer change first, or change it in Settings.',
    };
  }
  const back: Record<string, [unknown, unknown]> = {};
  const statements: D1PreparedStatement[] = [];
  for (const [k, [from, to]] of Object.entries(diff)) {
    back[k] = [to, from];
    statements.push(
      db
        .prepare(
          'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        )
        .bind(k, String(from)),
    );
  }
  statements.push(
    auditStatement(
      db,
      { email, action: 'undo', entity: 'setting', entityId: section, diff: back },
      now,
    ),
  );
  await db.batch(statements);
  return { ok: true, id: section, listing: false };
}
