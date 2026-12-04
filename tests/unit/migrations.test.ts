import { describe, expect, it } from 'vitest';

// D1 rejects LIKE/GLOB patterns longer than 50 bytes ("pattern too complex").
const MAX_PATTERN_BYTES = 50;

const migrations = import.meta.glob('../../migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function patterns(sql: string): string[] {
  const found: string[] = [];
  const re = /\b(?:LIKE|GLOB)\s+'((?:[^']|'')*)'/gi;
  for (const m of sql.matchAll(re)) found.push(m[1]!.replace(/''/g, "'"));
  return found;
}

describe('migrations', () => {
  const entries = Object.entries(migrations);

  it('finds migration files and at least one pattern', () => {
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.flatMap(([, sql]) => patterns(sql)).length).toBeGreaterThan(0);
  });

  it.each(entries)('%s: every LIKE/GLOB pattern is at most 50 bytes', (_file, sql) => {
    for (const p of patterns(sql)) {
      expect(new TextEncoder().encode(p).length, `pattern too long: ${p}`).toBeLessThanOrEqual(
        MAX_PATTERN_BYTES,
      );
    }
  });
});
