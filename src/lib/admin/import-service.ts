// Running an import (ADMIN.md, Import CSV): the checks are run again here, on the server, so what is written never
// depends on what the browser says it checked. Every row becomes a draft, nothing is published, and the whole file
// goes in with one batch: all of it or none of it.
import { auditStatement } from './audit';
import { checkImport, loadReference, type CheckReport } from './import-check';
import { draftStatements, randomId } from './listing-service';
import { todayUtc } from '../months';

export interface ImportChoices {
  /** Rows the person chose to skip ("skip this row" on a possible duplicate). */
  skip: number[];
  /** A different spelling of the city for a row ("Use “Chiang Mai”"). */
  cities: Record<string, string>;
}

export type ImportResult =
  | { ok: true; importId: number; imported: number; skipped: number; report: CheckReport }
  | { ok: false; status: 400 | 422; message: string };

export async function checkFile(db: D1Database, text: string, now = new Date()) {
  return checkImport(text, await loadReference(db), todayUtc(now));
}

export async function runImport(
  db: D1Database,
  email: string,
  filename: string,
  text: string,
  choices: ImportChoices,
  now = new Date(),
): Promise<ImportResult> {
  const { report, prepared } = await checkFile(db, text, now);
  if (report.fileErrors.length) return { ok: false, status: 422, message: report.fileErrors[0]! };
  const skip = new Set(choices.skip);

  const rows = [...prepared.values()].filter((p) => !skip.has(p.row));
  if (rows.length === 0) {
    return {
      ok: false,
      status: 422,
      message: 'There is nothing to import: every row has an error or was skipped.',
    };
  }
  const included = new Set(rows.map((r) => r.row));
  for (const p of rows) {
    if (p.festivalRow !== null && !included.has(p.festivalRow)) {
      return {
        ok: false,
        status: 422,
        message: `Row ${p.row} is during the festival in row ${p.festivalRow}, which you skipped. Skip both, or keep the festival.`,
      };
    }
    const city = choices.cities[String(p.row)]?.trim();
    if (city) {
      if (city.length > 80)
        return { ok: false, status: 400, message: 'A city name can be at most 80 characters.' };
      p.input = { ...p.input, locality: city };
    }
  }

  const stamp = now.toISOString();
  const skipped = report.counts.all - rows.length;
  // The import row first: its id goes on every draft.
  const made = await db
    .prepare(
      `INSERT INTO imports (filename, rows_total, rows_imported, rows_skipped, report, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      filename.slice(0, 200) || 'import.csv',
      report.counts.all,
      rows.length,
      skipped,
      JSON.stringify(
        report.rows
          .filter((r) => r.errors.length || r.duplicate || r.spelling || r.oldSource)
          .map((r) => ({
            row: r.row,
            level: r.level === 'error' ? 'error' : 'warning',
            message: r.errors[0]?.message ?? r.label,
            field: r.errors[0]?.field ?? null,
          })),
      ),
      email,
      stamp,
    )
    .run();
  const importId = Number(made.meta.last_row_id);

  // Festivals go in before the events that are during them.
  const ids = new Map(rows.map((p) => [p.row, randomId()]));
  const ordered = [...rows].sort(
    (a, b) => Number(a.festivalRow !== null) - Number(b.festivalRow !== null),
  );
  const statements: D1PreparedStatement[] = [];
  for (const p of ordered) {
    const input = {
      ...p.input,
      festival_id: p.festivalRow !== null ? ids.get(p.festivalRow)! : p.festivalId,
    };
    statements.push(
      ...draftStatements(db, email, input, stamp, {
        id: ids.get(p.row)!,
        importId,
        joinSeriesId: p.joinSeriesId,
      }).statements,
    );
  }
  statements.push(
    auditStatement(
      db,
      {
        email,
        action: 'import',
        entity: 'import',
        entityId: String(importId),
        diff: {
          file: [null, filename],
          imported: [null, rows.length],
          skipped: [null, skipped],
        },
      },
      now,
    ),
  );
  try {
    await db.batch(statements);
  } catch (e) {
    await db.prepare('DELETE FROM imports WHERE id = ?').bind(importId).run();
    throw e;
  }
  return { ok: true, importId, imported: rows.length, skipped, report };
}
