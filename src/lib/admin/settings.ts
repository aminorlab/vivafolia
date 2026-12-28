// Settings (ADMIN.md 10; owner only, every change is logged): the key/value numbers and switches in `settings`, the
// category labels and order, and the team. Values that aren't stored fall back to DEFAULTS, so a fresh database works.
import { auditStatement } from './audit';

export interface Spec {
  key: string;
  section: 'recheck' | 'publishing' | 'inbox' | 'reports';
  kind: 'int' | 'bool';
  min?: number;
  max?: number;
  default: number;
  label: string;
}

/** The numbers and switches the owner can change. (Email sender and saved replies are text, handled below.) */
export const SPECS: Spec[] = [
  {
    key: 'recheck_source_days',
    section: 'recheck',
    kind: 'int',
    min: 1,
    max: 365,
    default: 30,
    label: 'Any source older than (days)',
  },
  {
    key: 'recheck_soon_days',
    section: 'recheck',
    kind: 'int',
    min: 1,
    max: 365,
    default: 42,
    label: 'Starts within (days)',
  },
  {
    key: 'recheck_soon_every',
    section: 'recheck',
    kind: 'int',
    min: 1,
    max: 90,
    default: 7,
    label: 'Not checked for (days), starting soon',
  },
  {
    key: 'recheck_uncertain_days',
    section: 'recheck',
    kind: 'int',
    min: 1,
    max: 365,
    default: 90,
    label: 'Dates expected or TBA, starts within (days)',
  },
  {
    key: 'recheck_uncertain_every',
    section: 'recheck',
    kind: 'int',
    min: 1,
    max: 90,
    default: 14,
    label: 'Not checked for (days), dates not final',
  },
  {
    key: 'publish_source_max_days',
    section: 'publishing',
    kind: 'int',
    min: 1,
    max: 365,
    default: 60,
    label: 'A source must be checked within (days) to publish',
  },
  {
    key: 'duplicate_warning',
    section: 'publishing',
    kind: 'bool',
    default: 1,
    label: 'Warn about possible duplicates',
  },
  {
    key: 'auto_publish_fixed_editions',
    section: 'publishing',
    kind: 'bool',
    default: 1,
    label: 'Publish same-date yearly listings automatically',
  },
  {
    key: 'removal_reply_working_days',
    section: 'inbox',
    kind: 'int',
    min: 1,
    max: 10,
    default: 2,
    label: 'Reply to removal requests within (working days)',
  },
  {
    key: 'report_link_days',
    section: 'reports',
    kind: 'int',
    min: 1,
    max: 365,
    default: 30,
    label: 'Report links expire after (days)',
  },
  {
    key: 'report_ranking_line',
    section: 'reports',
    kind: 'bool',
    default: 1,
    label: 'Show the ranking line in reports',
  },
];
export const SPEC_BY_KEY = new Map(SPECS.map((s) => [s.key, s]));
export const SECTION_LABEL: Record<string, string> = {
  recheck: 'Re-check rules',
  publishing: 'Publishing',
  inbox: 'Inbox and replies',
  reports: 'Organiser reports',
  email: 'Email sender',
  replies: 'Saved replies',
  categories: 'Categories',
};

export type SettingValues = Record<string, number>;

export async function loadSettings(db: D1Database): Promise<SettingValues> {
  const rows = (
    await db.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>()
  ).results;
  const stored = new Map(rows.map((r) => [r.key, r.value]));
  const out: SettingValues = {};
  for (const s of SPECS) {
    const n = Number(stored.get(s.key));
    out[s.key] = stored.has(s.key) && Number.isFinite(n) ? n : s.default;
  }
  return out;
}

export interface Category {
  id: string;
  label: string;
  listings: number;
}
export async function loadCategories(
  db: D1Database,
): Promise<(Category & { bg: string; ink: string; svg: string })[]> {
  return (
    await db
      .prepare(
        `SELECT c.id, c.label, c.bg, c.ink, c.svg,
                (SELECT COUNT(*) FROM listings l WHERE l.category_id = c.id) AS listings
         FROM categories c ORDER BY c.sort, c.label`,
      )
      .all<Category & { bg: string; ink: string; svg: string }>()
  ).results;
}

export interface Member {
  email: string;
  role: 'owner' | 'editor';
  last_seen_at: string | null;
  invited_by: string | null;
}
export async function loadTeam(db: D1Database): Promise<Member[]> {
  return (
    await db
      .prepare(
        "SELECT email, role, last_seen_at, invited_by FROM team_members ORDER BY CASE role WHEN 'owner' THEN 0 ELSE 1 END, email",
      )
      .all<Member>()
  ).results;
}

export type Fail = {
  ok: false;
  status: 400 | 404 | 409 | 422;
  message: string;
  errors?: Record<string, string>;
};
export type Ok = { ok: true };
const fail = (status: Fail['status'], message: string, errors?: Record<string, string>): Fail => ({
  ok: false,
  status,
  message,
  errors,
});

/** Checks the submitted values, keeping only the settings this screen knows. */
export function checkValues(
  raw: Record<string, unknown>,
): { ok: true; values: SettingValues } | Fail {
  const values: SettingValues = {};
  const errors: Record<string, string> = {};
  for (const s of SPECS) {
    if (!(s.key in raw)) continue;
    const v = raw[s.key];
    if (s.kind === 'bool') {
      if (typeof v !== 'boolean' && v !== 0 && v !== 1) errors[s.key] = 'Choose on or off.';
      else values[s.key] = v === true || v === 1 ? 1 : 0;
    } else {
      const n = typeof v === 'number' ? v : Number(v);
      if (!Number.isInteger(n) || n < (s.min ?? 1) || n > (s.max ?? 365)) {
        errors[s.key] = `Use a whole number from ${s.min} to ${s.max}.`;
      } else values[s.key] = n;
    }
  }
  if (Object.keys(errors).length) return fail(422, 'Some settings need fixing.', errors);
  return { ok: true, values };
}

/**
 * Saves changed settings (and category labels and order) in one batch with their audit entries: one entry per
 * section, so Undo can put a section back.
 */
export async function saveSettings(
  db: D1Database,
  email: string,
  input: { values?: Record<string, unknown>; categories?: { id: string; label: string }[] },
  now: Date = new Date(),
): Promise<Ok | Fail> {
  const checked = checkValues(input.values ?? {});
  if (!checked.ok) return checked;
  const current = await loadSettings(db);
  const statements: D1PreparedStatement[] = [];
  const bySection = new Map<string, Record<string, [unknown, unknown]>>();
  for (const [key, next] of Object.entries(checked.values)) {
    if (current[key] === next) continue;
    const section = SPEC_BY_KEY.get(key)!.section;
    statements.push(
      db
        .prepare(
          'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        )
        .bind(key, String(next)),
    );
    bySection.set(section, { ...bySection.get(section), [key]: [current[key], next] });
  }
  for (const [section, diff] of bySection) {
    statements.push(
      auditStatement(
        db,
        { email, action: 'setting', entity: 'setting', entityId: section, diff },
        now,
      ),
    );
  }

  if (input.categories) {
    const stored = await loadCategories(db);
    const ids = input.categories.map((c) => c.id);
    if (
      ids.length !== stored.length ||
      new Set(ids).size !== ids.length ||
      !stored.every((c) => ids.includes(c.id))
    ) {
      return fail(422, 'The category list has to keep all 8 categories.');
    }
    const diff: Record<string, [unknown, unknown]> = {};
    for (const c of input.categories) {
      const label = String(c.label ?? '').trim();
      if (!label || label.length > 24) {
        return fail(422, 'Every category needs a name of up to 24 characters.', {
          [`label_${c.id}`]: 'Use 1 to 24 characters.',
        });
      }
      const old = stored.find((s) => s.id === c.id)!;
      if (old.label !== label) {
        diff[`${old.label} (name)`] = [old.label, label];
        statements.push(
          db.prepare('UPDATE categories SET label = ? WHERE id = ?').bind(label, c.id),
        );
      }
    }
    const oldOrder = stored.map((c) => c.id).join(', ');
    const newOrder = ids.join(', ');
    if (oldOrder !== newOrder) {
      diff['order'] = [oldOrder, newOrder];
      ids.forEach((id, i) =>
        statements.push(db.prepare('UPDATE categories SET sort = ? WHERE id = ?').bind(i + 1, id)),
      );
    }
    if (Object.keys(diff).length) {
      statements.push(
        auditStatement(
          db,
          { email, action: 'setting', entity: 'setting', entityId: 'categories', diff },
          now,
        ),
      );
    }
  }
  if (statements.length) await db.batch(statements);
  return { ok: true };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function inviteMember(
  db: D1Database,
  by: string,
  emailIn: string,
  role: string,
  now: Date = new Date(),
): Promise<Ok | Fail> {
  const email = emailIn.trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 120)
    return fail(422, 'Enter a work email, like name@example.com.');
  if (role !== 'owner' && role !== 'editor') return fail(422, 'Choose Owner or Editor.');
  const exists = await db
    .prepare('SELECT 1 AS x FROM team_members WHERE lower(email) = ?')
    .bind(email)
    .first();
  if (exists) return fail(409, 'That person is already on the team.');
  await db.batch([
    db
      .prepare('INSERT INTO team_members (email, role, invited_by, created_at) VALUES (?, ?, ?, ?)')
      .bind(email, role, by, now.toISOString()),
    auditStatement(
      db,
      {
        email: by,
        action: 'create',
        entity: 'team',
        entityId: email,
        diff: { role: [null, role] },
      },
      now,
    ),
  ]);
  return { ok: true };
}

export async function removeMember(
  db: D1Database,
  by: string,
  emailIn: string,
  now: Date = new Date(),
): Promise<Ok | Fail> {
  const email = emailIn.trim().toLowerCase();
  const member = await db
    .prepare('SELECT email, role FROM team_members WHERE lower(email) = ?')
    .bind(email)
    .first<{ email: string; role: string }>();
  if (!member) return fail(404, 'That person isn’t on the team.');
  if (member.email.toLowerCase() === by.toLowerCase())
    return fail(409, 'You can’t remove yourself.');
  if (member.role === 'owner') {
    const owners = await db
      .prepare("SELECT COUNT(*) AS n FROM team_members WHERE role = 'owner'")
      .first<{ n: number }>();
    if ((owners?.n ?? 0) <= 1) return fail(409, 'There has to be at least one owner.');
  }
  await db.batch([
    db.prepare('DELETE FROM team_members WHERE email = ?').bind(member.email),
    auditStatement(
      db,
      {
        email: by,
        action: 'delete',
        entity: 'team',
        entityId: member.email,
        diff: { role: [member.role, null] },
      },
      now,
    ),
  ]);
  return { ok: true };
}
