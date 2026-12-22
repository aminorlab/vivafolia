<script setup lang="ts">
// Import CSV (prototype/admin/import.html): Upload, then Check, then Import as drafts. The file is read here in the
// browser, sent to the Worker to be checked (nothing is written), and sent again to be imported; the Worker checks it
// again, so what is written never depends on this screen. Nothing is ever published by an import.
import { computed, ref } from 'vue';
import { parseCsv, toCsv } from '../../lib/admin/csv';
import type { CheckedRow, CheckReport } from '../../lib/admin/import-check';

const props = defineProps<{ columns: string[]; maxRows: number }>();

type Step = 'upload' | 'check' | 'done';
type Filter = 'all' | 'ready' | 'warning' | 'error';

const step = ref<Step>('upload');
const busy = ref(false);
const problem = ref('');
const fileErrors = ref<string[]>([]);
const dragging = ref(false);

const file = ref<{ name: string; text: string } | null>(null);
const report = ref<CheckReport | null>(null);
const filter = ref<Filter>('all');
const showAll = ref(false);
const skipped = ref<Set<number>>(new Set());
const cities = ref<Record<number, string>>({});
const done = ref<{ imported: number; skipped: number; importId: number } | null>(null);

const FIRST = 9;

const notes: Record<string, string> = {
  kind: 'festival / event',
  type_label: 'max 30',
  category: 'lights, street, heritage, cultural, music, fire, food, seasonal',
  during_festival: 'name of a festival, optional',
  one_line: 'max 120, our own words',
  country: 'ISO code, e.g. sg',
  location: 'country / area / address',
  street: 'optional',
  region: 'optional',
  postal_code: 'optional',
  date_status: 'confirmed / expected / tba',
  start_date: 'YYYY-MM-DD',
  end_date: 'optional',
  usual_month: '1–12, for tba',
  times:
    '20:00-00:15 · 11:00-14:00; 18:00-22:00 · 5 Dec=16:00-22:00 | 12 Dec=18:00-21:00 · all day · tba',
  official_url: 'https',
  organiser: 'optional · who runs it, shown as “Organised by …”',
  source_url: 'https',
  last_checked: 'YYYY-MM-DD',
  yearly: 'yes / no',
};

const checks = [
  'Required fields and formats',
  'Real dates; end after start',
  'Events can’t be whole-country',
  'Category and country exist',
  'Duplicates (same country, start within 3 days, similar name)',
  'New city spellings vs existing ones',
  'Yearly rows join their series',
  'Source older than 60 days',
];

const steps = computed(() => [
  { n: 1, label: 'Upload', state: step.value === 'upload' ? 'now' : 'past' },
  {
    n: 2,
    label: 'Check',
    state: step.value === 'upload' ? 'next' : step.value === 'check' ? 'now' : 'past',
  },
  { n: 3, label: 'Import as drafts', state: step.value === 'done' ? 'now' : 'next' },
]);

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

// ───────────────────────── upload ─────────────────────────

async function pick(f: File | undefined | null) {
  if (!f) return;
  problem.value = '';
  fileErrors.value = [];
  if (f.size > 1_000_000) {
    problem.value = 'That file is too big for an import (1 MB at most).';
    return;
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer());
  } catch {
    problem.value =
      'That file isn’t saved as UTF-8. In Excel, choose Save As, then “CSV UTF-8 (Comma delimited)”.';
    return;
  }
  busy.value = true;
  try {
    const res = await fetch('/api/admin/import/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: f.name, text }),
    });
    const body = (await res.json()) as { report?: CheckReport; error?: string };
    if (!res.ok || !body.report) {
      problem.value = body.error ?? 'We couldn’t check that file. Try again.';
      return;
    }
    if (body.report.fileErrors.length) {
      fileErrors.value = body.report.fileErrors;
      return;
    }
    file.value = { name: f.name, text };
    report.value = body.report;
    filter.value = 'all';
    showAll.value = false;
    skipped.value = new Set();
    cities.value = {};
    step.value = 'check';
  } catch {
    problem.value = 'We couldn’t reach the server. Check your connection and try again.';
  } finally {
    busy.value = false;
  }
}

function onPick(e: Event) {
  const input = e.target as HTMLInputElement;
  void pick(input.files?.[0]);
  input.value = ''; // so choosing the same file again still counts
}

function onDrop(e: DragEvent) {
  dragging.value = false;
  void pick(e.dataTransfer?.files?.[0]);
}

function startOver() {
  step.value = 'upload';
  file.value = null;
  report.value = null;
  done.value = null;
  problem.value = '';
  fileErrors.value = [];
}

// ───────────────────────── check ─────────────────────────

const counts = computed(() => report.value?.counts ?? { all: 0, ready: 0, warnings: 0, errors: 0 });
const tiles = computed<{ id: Filter; label: string; n: number; hint: string }[]>(() => [
  { id: 'all', label: 'All rows', n: counts.value.all, hint: 'in the file' },
  { id: 'ready', label: 'Ready', n: counts.value.ready, hint: 'import as they are' },
  { id: 'warning', label: 'Warnings', n: counts.value.warnings, hint: 'import, check after' },
  { id: 'error', label: 'Errors', n: counts.value.errors, hint: 'skipped unless fixed' },
]);

const filtered = computed(() =>
  (report.value?.rows ?? []).filter((r) => filter.value === 'all' || r.level === filter.value),
);
const shown = computed(() => (showAll.value ? filtered.value : filtered.value.slice(0, FIRST)));

const importable = computed(
  () =>
    (report.value?.rows ?? []).filter((r) => r.level !== 'error' && !skipped.value.has(r.row))
      .length,
);
const skippedByYou = computed(
  () =>
    (report.value?.rows ?? []).filter((r) => r.level !== 'error' && skipped.value.has(r.row))
      .length,
);

function toggleSkip(row: number) {
  const next = new Set(skipped.value);
  if (next.has(row)) next.delete(row);
  else next.add(row);
  skipped.value = next;
}

function useCity(r: CheckedRow, on: boolean) {
  const next = { ...cities.value };
  if (on && r.spelling) next[r.row] = r.spelling.suggest;
  else delete next[r.row];
  cities.value = next;
}

/** The rows with errors, as a file the same shape as the template, so it can be fixed and uploaded again. */
function downloadErrors() {
  if (!file.value || !report.value) return;
  const table = parseCsv(file.value.text);
  const bad = new Set(report.value.rows.filter((r) => r.level === 'error').map((r) => r.row));
  const out = [table[0]!, ...table.slice(1).filter((_, i) => bad.has(i + 1))];
  const url = URL.createObjectURL(new Blob(['﻿' + toCsv(out)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = file.value.name.replace(/\.csv$/i, '') + '-errors.csv';
  a.click();
  URL.revokeObjectURL(url);
}

async function importNow() {
  if (!file.value || busy.value) return;
  busy.value = true;
  problem.value = '';
  try {
    const res = await fetch('/api/admin/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: file.value.name,
        text: file.value.text,
        skip: [...skipped.value],
        cities: cities.value,
      }),
    });
    const body = (await res.json()) as {
      error?: string;
      imported?: number;
      skipped?: number;
      importId?: number;
    };
    if (!res.ok) {
      problem.value = body.error ?? 'The import didn’t go through. Nothing was added.';
      return;
    }
    done.value = {
      imported: body.imported ?? 0,
      skipped: body.skipped ?? 0,
      importId: body.importId ?? 0,
    };
    step.value = 'done';
  } catch {
    problem.value = 'We couldn’t reach the server. Nothing was added. Try again.';
  } finally {
    busy.value = false;
  }
}

const importNote = computed(() => {
  const parts = ['Nothing is published.'];
  const bad = counts.value.errors;
  if (bad)
    parts.push(
      `The ${plural(bad, 'row', 'rows')} with errors ${bad === 1 ? 'is' : 'are'} skipped.`,
    );
  if (skippedByYou.value) parts.push(`You skipped ${plural(skippedByYou.value, 'row', 'rows')}.`);
  parts.push(
    'Warnings are kept and flagged in Listings. Every draft links back to this import in the Audit log.',
  );
  return parts.join(' ');
});
</script>

<template>
  <div class="page">
    <div class="titlebar">
      <div class="heading">
        <h1>Import CSV</h1>
        <span class="sub">
          Add many listings at once. Everything comes in as a draft, so nothing goes live until you
          check and publish it.
        </span>
      </div>
    </div>

    <ol class="steps" aria-label="Progress">
      <template v-for="(s, i) in steps" :key="s.n">
        <li v-if="i > 0" class="bar" aria-hidden="true" />
        <li class="step" :class="s.state" :aria-current="s.state === 'now' ? 'step' : undefined">
          <span class="dot">
            <svg
              v-if="s.state === 'past'"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M5 12.5l4.5 4.5L19 7" />
            </svg>
            <template v-else>{{ s.n }}</template>
          </span>
          <span class="label">{{ s.label }}</span>
        </li>
      </template>
    </ol>

    <div class="cols">
      <div class="main">
        <!-- 1 · Upload -->
        <section v-if="step === 'upload'" class="drop-card">
          <label
            class="drop"
            :class="{ over: dragging }"
            @dragover.prevent="dragging = true"
            @dragleave="dragging = false"
            @drop.prevent="onDrop"
          >
            <svg
              width="32"
              height="32"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 16V4M7 9l5-5 5 5" />
              <path d="M4 20h16" />
            </svg>
            <b>Drop a CSV file here</b>
            <span>or choose one from your computer. Up to {{ props.maxRows }} rows at a time.</span>
            <span class="btn primary">{{ busy ? 'Checking…' : 'Choose a file' }}</span>
            <input
              id="csv-file"
              class="file"
              type="file"
              accept=".csv,text/csv"
              :disabled="busy"
              @change="onPick"
            />
          </label>
          <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
          <div v-if="fileErrors.length" class="problem" role="alert">
            <b>This file can’t be checked yet.</b>
            <ul>
              <li v-for="e in fileErrors" :key="e">{{ e }}</li>
            </ul>
          </div>
        </section>

        <!-- 2 · Check -->
        <template v-if="step === 'check' && report && file">
          <div class="filebar">
            <span class="fileinfo">
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                <path d="M14 3v5h5" />
              </svg>
              <span class="fileinfo-text">
                <b>{{ file.name }}</b>
                <span>
                  {{ plural(report.counts.all, 'row', 'rows') }} · {{ report.columns }} columns ·
                  uploaded just now · UTF-8
                </span>
              </span>
            </span>
            <button type="button" class="btn" @click="startOver">Upload a different file</button>
          </div>

          <div class="tiles">
            <button
              v-for="t in tiles"
              :key="t.id"
              type="button"
              class="count"
              :class="t.id"
              :aria-pressed="filter === t.id ? 'true' : 'false'"
              @click="
                filter = t.id;
                showAll = false;
              "
            >
              <span class="count-label">{{ t.label }}</span>
              <span class="count-n">{{ t.n }}</span>
              <span class="count-hint">{{ t.hint }}</span>
            </button>
          </div>

          <div class="tablebox">
            <table>
              <thead>
                <tr>
                  <th scope="col">Row</th>
                  <th scope="col">Check</th>
                  <th scope="col">Listing</th>
                  <th scope="col">Where</th>
                  <th scope="col">When</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="r in shown"
                  :key="r.row"
                  :class="{ bad: r.level === 'error', off: skipped.has(r.row) }"
                >
                  <td class="num">{{ r.row }}</td>
                  <td>
                    <span class="pill" :class="skipped.has(r.row) ? 'skip' : r.level">
                      {{ skipped.has(r.row) ? 'Skipped' : r.label }}
                    </span>
                  </td>
                  <td>
                    <b>{{ r.title }}</b>
                    <br />
                    <span class="subline">{{ r.sub }}</span>
                    <template v-if="r.level === 'error'">
                      <br />
                      <span v-for="e in r.errors" :key="e.field + e.message" class="msg err">
                        <b>{{ e.field }}</b> {{ e.message }}<br />
                      </span>
                    </template>
                    <template v-else>
                      <span v-if="r.duplicate" class="msg">
                        <br />Looks like <b>{{ r.duplicate.name }}</b> ({{ r.duplicate.status }}).
                        <template v-if="skipped.has(r.row)">
                          Skipped.
                          <a href="#" @click.prevent="toggleSkip(r.row)">Undo</a>
                        </template>
                        <template v-else>
                          Import as draft anyway, or
                          <a href="#" @click.prevent="toggleSkip(r.row)">skip this row</a>.
                        </template>
                      </span>
                      <span v-if="r.spelling" class="msg">
                        <br />
                        <template v-if="cities[r.row]">
                          Using “{{ cities[r.row] }}”.
                          <a href="#" @click.prevent="useCity(r, false)"
                            >Keep “{{ r.spelling.typed }}”</a
                          >
                        </template>
                        <template v-else>
                          City “{{ r.spelling.typed }}” isn’t used yet.
                          <a href="#" @click.prevent="useCity(r, true)"
                            >Use “{{ r.spelling.suggest }}” ({{
                              plural(r.spelling.n, 'listing', 'listings')
                            }})</a
                          >
                          or keep it.
                        </template>
                      </span>
                      <span v-if="r.oldSource" class="msg"><br />{{ r.oldSource }}</span>
                      <span v-if="r.joins" class="msg quiet">
                        <br />Adds this year to the yearly series of “{{ r.joins }}”.
                      </span>
                    </template>
                  </td>
                  <td class="where">{{ r.where }}</td>
                  <td class="when">{{ r.when }}</td>
                </tr>
                <tr v-if="!shown.length">
                  <td colspan="5" class="none">No rows here.</td>
                </tr>
              </tbody>
            </table>
          </div>

          <span class="foot">
            Showing {{ shown.length }} of {{ filtered.length }} rows
            <template v-if="filtered.length > FIRST">
              ·
              <a href="#" @click.prevent="showAll = !showAll">{{
                showAll ? 'Show fewer' : 'Show all'
              }}</a>
            </template>
            <template v-if="counts.errors">
              ·
              <a href="#" @click.prevent="downloadErrors">Download errors as CSV</a>
              to fix and re-upload
            </template>
          </span>

          <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

          <section class="go">
            <div class="go-text">
              <h2>Import {{ plural(importable, 'listing', 'listings') }} as drafts</h2>
              <span>{{ importNote }}</span>
            </div>
            <span class="go-buttons">
              <button type="button" class="btn" @click="startOver">Cancel</button>
              <button
                type="button"
                class="btn go-btn"
                :disabled="importable === 0 || busy"
                @click="importNow"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3v12M7 10l5 5 5-5" />
                  <path d="M4 21h16" />
                </svg>
                {{ busy ? 'Importing…' : `Import ${plural(importable, 'draft', 'drafts')}` }}
              </button>
            </span>
          </section>
        </template>

        <!-- 3 · Import as drafts -->
        <section v-if="step === 'done' && done" class="done" role="status">
          <h2>{{ plural(done.imported, 'draft', 'drafts') }} added</h2>
          <p>
            Nothing is published. Open each draft, check it, and publish it when it’s ready.
            <template v-if="done.skipped">
              {{ plural(done.skipped, 'row was', 'rows were') }} left out.
            </template>
          </p>
          <span class="go-buttons">
            <a class="btn primary" href="/admin/listings?status=draft">See the drafts</a>
            <button type="button" class="btn" @click="startOver">Import another file</button>
          </span>
        </section>
      </div>

      <div class="side">
        <section class="panel">
          <div class="panel-head"><h2>Template</h2></div>
          <span class="panel-text">
            Start from <b>vivafolia-import-template.csv</b> so the columns match. The example file
            has 7 filled-in rows. Dates are YYYY-MM-DD; times are local, 24-hour.
          </span>
          <span class="panel-buttons">
            <a class="btn" href="/api/admin/import/files/template" download>
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M12 3v12M7 10l5 5 5-5" />
                <path d="M4 21h16" />
              </svg>
              Download template
            </a>
            <a class="btn" href="/api/admin/import/files/example" download>
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M12 3v12M7 10l5 5 5-5" />
                <path d="M4 21h16" />
              </svg>
              Example file
            </a>
          </span>
        </section>
        <section class="panel">
          <div class="panel-head">
            <h2>Columns</h2>
            <span class="panel-n">{{ props.columns.length }}</span>
          </div>
          <ul class="cols-list">
            <li v-for="c in props.columns" :key="c">
              <code>{{ c }}</code> <span>{{ notes[c] ?? '' }}</span>
            </li>
          </ul>
        </section>
        <section class="panel">
          <div class="panel-head"><h2>Checks we run</h2></div>
          <ul class="checks">
            <li v-for="c in checks" :key="c">{{ c }}</li>
          </ul>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 22px;
}
.titlebar {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
}
.heading {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
h1 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: 34px;
  letter-spacing: -0.02em;
}
.sub {
  font-size: 14px;
  color: var(--muted-foreground);
  max-width: 720px;
  line-height: 1.5;
}
.steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  align-items: center;
}
.step {
  display: flex;
  gap: 10px;
  align-items: center;
}
.dot {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 13px;
  font-weight: 700;
  background: var(--muted);
  color: var(--muted-foreground);
}
.step.past .dot {
  background: var(--secondary);
  color: var(--secondary-foreground);
}
.step.now .dot {
  background: var(--primary);
  color: var(--primary-foreground);
}
.label {
  font-size: 14px;
  color: var(--muted-foreground);
}
.step.now .label {
  font-weight: 700;
  color: var(--foreground);
}
.bar {
  width: 32px;
  height: 1px;
  background: var(--input);
}
.cols {
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  align-items: flex-start;
}
.main {
  flex: 999 1 640px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.side {
  flex: 1 1 300px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.btn {
  font: inherit;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--input);
  background: var(--background);
  color: var(--foreground);
  border-radius: 12px;
  padding: 10px 14px;
  font-weight: 600;
  font-size: 14px;
  white-space: nowrap;
  text-decoration: none;
}
.btn.primary {
  border: 0;
  background: var(--secondary);
  color: var(--secondary-foreground);
  padding: 10px 18px;
}
.btn:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

/* Upload */
.drop-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.drop {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
  border: 2px dashed var(--input);
  border-radius: 20px;
  padding: 48px 24px;
  color: var(--muted-foreground);
  cursor: pointer;
}
.drop.over {
  border-color: var(--primary);
  background: var(--muted);
}
.drop b {
  color: var(--foreground);
  font-size: 18px;
  font-family: var(--font-display);
  font-weight: 500;
}
.drop .btn {
  margin-top: 8px;
}
/* The real input covers the box, so a click anywhere opens the file chooser and a keyboard user can reach it */
.file {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.drop:focus-within {
  outline: 3px solid var(--ring);
  outline-offset: 2px;
}
.problem {
  margin: 0;
  background: var(--accent-tint);
  color: var(--accent-ink);
  border-radius: 12px;
  padding: 12px 16px;
  font-size: 14px;
  line-height: 1.5;
}
.problem ul {
  margin: 6px 0 0;
  padding-left: 20px;
}

/* Check */
.filebar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 14px 18px;
}
.fileinfo {
  display: flex;
  gap: 12px;
  align-items: center;
  color: var(--secondary);
}
.fileinfo-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: var(--foreground);
}
.fileinfo-text span {
  font-size: 13px;
  color: var(--muted-foreground);
}
.tiles {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.count {
  font: inherit;
  cursor: pointer;
  flex: 1 1 150px;
  text-align: left;
  border: 1px solid var(--border);
  background: var(--secondary-tint);
  border-radius: 16px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: inherit;
}
.count.all {
  background: var(--background);
}
.count.warning {
  background: var(--muted);
}
.count.error {
  background: var(--accent-tint);
}
.count[aria-pressed='true'] {
  border: 2px solid var(--foreground);
  padding: 13px 15px;
}
.count-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--muted-foreground);
}
.count-n {
  font-family: var(--font-display);
  font-size: 30px;
  line-height: 1;
  color: var(--foreground);
}
.count-hint {
  font-size: 12px;
  color: var(--muted-foreground);
}
.tablebox {
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: 18px;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
  min-width: 760px;
}
th {
  text-align: left;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--muted-foreground);
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}
td {
  padding: 11px 12px;
  border-bottom: 1px solid var(--border);
  vertical-align: top;
}
tbody tr:last-child td {
  border-bottom: 0;
}
tr.bad {
  background: rgba(217, 93, 69, 0.06);
}
tr.off td:not(:first-child):not(:nth-child(2)) {
  opacity: 0.55;
}
.num {
  color: var(--muted-foreground);
  font-variant-numeric: tabular-nums;
}
.where {
  color: var(--muted-foreground);
  min-width: 160px;
  max-width: 240px;
}
.when {
  min-width: 130px;
}
.none {
  text-align: center;
  color: var(--muted-foreground);
  padding: 24px;
}
.pill {
  display: inline-block;
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  background: var(--secondary-tint);
  color: var(--muted-foreground);
}
.pill.warning {
  background: var(--primary-light);
  color: var(--foreground);
}
.pill.error {
  background: var(--accent-tint);
  color: var(--accent-ink);
}
.pill.skip {
  background: var(--muted);
  color: var(--muted-foreground);
}
.subline {
  font-size: 12px;
  color: var(--muted-foreground);
}
.msg {
  font-size: 13px;
  line-height: 1.5;
  color: var(--foreground);
}
.msg.err {
  color: var(--accent-ink);
}
.msg.quiet {
  color: var(--muted-foreground);
}
.msg a,
.foot a {
  color: var(--secondary);
  font-weight: 600;
  text-decoration: none;
}
.msg a:hover,
.foot a:hover {
  text-decoration: underline;
}
.foot {
  font-size: 13px;
  color: var(--muted-foreground);
}
.go,
.done {
  border-radius: 20px;
  padding: 20px 22px;
  background: var(--inverse);
  color: var(--inverse-foreground);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 18px;
  flex-wrap: wrap;
}
.done {
  flex-direction: column;
  align-items: flex-start;
}
.go-text {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-width: 620px;
}
.go h2,
.done h2 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 500;
  font-size: 20px;
}
.go-text span,
.done p {
  margin: 0;
  font-size: 14px;
  line-height: 1.55;
  color: var(--secondary-light);
}
.go-buttons {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.go .btn.go-btn {
  border: 0;
  background: var(--primary);
  color: #1b3a3e;
}
.go .btn.go-btn:disabled {
  opacity: 0.6;
}
.done .btn.primary {
  background: var(--primary);
  color: #1b3a3e;
}

/* Side panel */
.panel {
  border: 1px solid var(--border);
  border-radius: 20px;
  padding: 20px 22px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.panel-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 10px;
}
.panel h2 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 500;
  font-size: 20px;
}
.panel-n {
  font-size: 13px;
  color: var(--muted-foreground);
}
.panel-text {
  font-size: 14px;
  line-height: 1.5;
}
.panel-buttons {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.cols-list,
.checks {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 6px;
  font-size: 13px;
}
.cols-list code {
  font-family: ui-monospace, Menlo, monospace;
  font-size: 12px;
  background: var(--muted);
  border-radius: 6px;
  padding: 1px 6px;
}
.cols-list span {
  color: var(--muted-foreground);
}
.checks li {
  position: relative;
  padding-left: 18px;
}
.checks li::before {
  content: '';
  position: absolute;
  left: 2px;
  top: 7px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--secondary);
}
</style>
