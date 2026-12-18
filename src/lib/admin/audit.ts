// The audit log (ADMIN.md, Audit log): one row for every change anyone makes in the admin, with who and what changed.
export type AuditAction =
  | 'create'
  | 'update'
  | 'publish'
  | 'unpublish'
  | 'archive'
  | 'restore'
  | 'delete'
  | 'check'
  | 'claim'
  | 'merge'
  | 'import'
  | 'undo'
  | 'setting';

export type AuditEntity =
  'listing' | 'series' | 'page' | 'country' | 'submission' | 'setting' | 'import' | 'team';

export interface AuditEntry {
  email: string;
  action: AuditAction;
  entity: AuditEntity;
  entityId: string;
  /** {"field": [old, new]}. Leave out when there is nothing to compare (a create, a delete). */
  diff?: Record<string, [unknown, unknown]> | null;
}

/** The fields that differ between two versions of a record, as {"field": [old, new]}. Empty when nothing changed. */
export function diffOf(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, [unknown, unknown]> {
  const out: Record<string, [unknown, unknown]> = {};
  for (const key of Object.keys(after)) {
    const a = before[key] ?? null;
    const b = after[key] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) out[key] = [a, b];
  }
  return out;
}

/**
 * The statement that writes one audit row. Returned unrun so a change and its log entry go into one db.batch(): both
 * happen or neither does, and no change can be saved without its log entry.
 */
export function auditStatement(
  db: D1Database,
  entry: AuditEntry,
  now: Date = new Date(),
): D1PreparedStatement {
  const hasDiff = entry.diff && Object.keys(entry.diff).length > 0;
  return db
    .prepare(
      'INSERT INTO audit_log (user_email, action, entity, entity_id, diff, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(
      entry.email,
      entry.action,
      entry.entity,
      entry.entityId,
      hasDiff ? JSON.stringify(entry.diff) : null,
      now.toISOString(),
    );
}

/** For a change that is only a log entry (such as marking something checked). */
export async function writeAudit(db: D1Database, entry: AuditEntry): Promise<void> {
  await auditStatement(db, entry).run();
}
