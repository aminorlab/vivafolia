<script setup lang="ts">
// The listing editor (prototype/admin/event.html, festival.html and new-listing-details.html): one screen for
// festivals and events. Drafts save themselves as you type; a published listing saves with "Update listing".
// The rules come from the same module the server uses, so what shows here is what the server will accept.
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { scrollBehavior } from '../../lib/motion';
import {
  checksToErrors,
  domainOf,
  normaliseInput,
  parseListingInput,
  PLACEHOLDER_NAME,
  publishChecks,
  slugify,
  type Check,
  type ListingInput,
} from '../../lib/admin/listing-input';
import type {
  ActivityItem,
  CategoryOption,
  CountryChoice,
  EditionItem,
  FestivalChoice,
  PlaceCount,
} from '../../lib/admin/editor-data';
import NewListingSteps from './NewListingSteps.vue';
import ListingStatsCards from './ListingStatsCards.vue';
import type { ListingStats } from '../../stats/listing-stats';
import type { Duplicate } from '../../lib/admin/listing-service';
import type { CarryOver, FestivalEvent } from '../../lib/admin/festival-events';
import {
  formatDateRange,
  formatDateLong,
  formatDateShort,
  formatDateSpan,
  formatTime,
  formatTimeRange,
  monthName,
} from '../../lib/format';
import { mapLink, mapQuery } from '../../lib/maps';
import { uploadPicture } from '../../lib/admin/picture-client';
import { planEdition, recheckFromMonth } from '../../lib/series';

interface Props {
  id: string;
  status: 'draft' | 'published' | 'archived';
  updatedAt: string;
  listing: ListingInput;
  checklist: Check[];
  duplicates: Duplicate[];
  categories: CategoryOption[];
  countries: CountryChoice[];
  festivals: FestivalChoice[];
  activity: ActivityItem[];
  lastBy: string | null;
  publicPath: string | null;
  /** The yearly series this listing belongs to, and every edition of it (including this one). */
  seriesId?: string | null;
  /** The dedicated page behind this listing (or its series). */
  dedicated?: 'none' | 'draft' | 'published';
  /** Settings › Publishing: days a checked source stays good for. */
  publishSourceDays?: number;
  editions?: EditionItem[];
  /** For a festival: the events during it, and last edition's events that could be carried over. */
  events?: FestivalEvent[];
  carryOver?: CarryOver | null;
  /** Why this listing needs a re-check, with the numbers for the banner; null when it doesn't. */
  freshness?: { title: string; detail: string; sourceUrl: string | null } | null;
  /** The last 30 days' numbers for the Performance and Who's looking cards; null for a draft. */
  stats?: ListingStats | null;
  /** True while following New listing: shows the steps and the official-page card. */
  isNew?: boolean;
  /** Set right after publishing: 'purged' (live now) or 'waiting' (within 5 minutes). */
  liveNotice?: string;
  me: string;
}
const props = defineProps<Props>();

type Form = ListingInput;
const form = reactive<Form>(JSON.parse(JSON.stringify(props.listing)) as Form);
const base = ref<Form>(JSON.parse(JSON.stringify(props.listing)) as Form);
const updatedAt = ref(props.updatedAt);
const lastBy = ref(props.lastBy);
const duplicates = ref<Duplicate[]>(props.duplicates);
const recheck = ref(props.freshness ?? null);
const editable = computed(() => props.status !== 'archived');
const isDraft = computed(() => props.status === 'draft');

// ───────────────────────── organiser report link ─────────────────────────
const reportNote = ref('');
const dedicatedBusy = ref(false);
const dedicatedError = ref('');
const pageTitle = computed(() => {
  const year = form.start_date ? form.start_date.slice(0, 4) : '';
  return `${form.name}${year ? ` ${year}` : ''}: dates, times & map`;
});
async function startDedicated() {
  dedicatedBusy.value = true;
  dedicatedError.value = '';
  try {
    if ((props.dedicated ?? 'none') === 'none') {
      const res = await fetch(`/api/admin/listings/${props.id}/dedicated`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create' }),
      });
      if (!res.ok)
        throw new Error((await res.json().catch(() => ({}))).error || 'Something went wrong.');
    }
    window.location.href = `/admin/listings/${props.id}/dedicated`;
  } catch (err) {
    dedicatedError.value = err instanceof Error ? err.message : 'Something went wrong.';
    dedicatedBusy.value = false;
  }
}
const reportBusy = ref(false);

/** Ask the server for this listing's private report link (30 days; the same one if it is under a day old). */
async function reportLink(): Promise<{ url: string; path: string } | null> {
  reportBusy.value = true;
  reportNote.value = '';
  try {
    const res = await fetch(`/api/admin/listings/${props.id}/report-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const body = (await res.json().catch(() => ({}))) as {
      url?: string;
      path?: string;
      error?: string;
    };
    if (!res.ok || !body.url || !body.path) {
      reportNote.value = body.error ?? 'Couldn’t make the link. Try again.';
      return null;
    }
    return { url: body.url, path: body.path };
  } catch {
    reportNote.value = 'Couldn’t make the link. Try again.';
    return null;
  } finally {
    reportBusy.value = false;
  }
}
async function copyReport() {
  const link = await reportLink();
  if (!link) return;
  try {
    await navigator.clipboard.writeText(link.url);
    reportNote.value = 'Link copied. It works for 30 days.';
  } catch {
    reportNote.value = link.url; // the browser blocked copying: show it to copy by hand
  }
}
async function previewReport() {
  const tab = window.open('', '_blank'); // opened now, so the browser doesn't block it after the wait
  const link = await reportLink();
  if (link && tab) tab.location.href = link.path;
  else tab?.close();
}

// ───────────────────────── what the form means ─────────────────────────

/** The form as it will be stored: blank dates and times dropped, empty optional text as null. */
function cleaned(f: Form): Form {
  const c = JSON.parse(JSON.stringify(f)) as Form;
  for (const k of ['start_date', 'end_date', 'rescheduled_from'] as const) c[k] = c[k] || null;
  for (const k of ['recurrence', 'when_override', 'organiser_name'] as const)
    c[k] = c[k]?.trim() || null;
  c.times = c.times
    .filter((t) => t.start_time)
    .map((t) => ({ ...t, end_time: t.end_time || null, last_entry: t.last_entry || null }));
  c.sources = c.sources
    .filter((s) => s.url.trim())
    .map((s) => ({ ...s, note: s.note?.trim() || null, last_checked: s.last_checked || null }));
  if (c.series) {
    c.series = {
      ...c.series,
      pattern_rule: c.series.pattern_rule || null,
      // A year with no start date yet is still being typed: it isn't saved until it has one.
      calendar: c.series.calendar
        .filter((r) => r.start_date)
        .map((r) => ({ ...r, end_date: r.end_date || null })),
    };
  }
  return normaliseInput(c);
}
const clean = computed(() => cleaned(form));

const todayLocal = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();

const shape = computed<Record<string, string>>(() => {
  const r = parseListingInput(clean.value, props.id);
  return r.ok ? {} : r.errors;
});
const checks = computed(() =>
  publishChecks(clean.value, todayLocal, props.publishSourceDays ?? 60),
);
const checkErrors = computed(() => checksToErrors(checks.value));
const toFix = computed(() => checks.value.filter((c) => !c.ok).length);

const serverErrors = ref<Record<string, string>>({});
const touched = reactive<Record<string, boolean>>({});
const attempted = ref(false);
const touch = (field: string) => {
  touched[field] = true;
};

/** The message to show beside a field: a rule that is broken now, what the server said, or what publishing needs. */
function err(field: string): string {
  return (
    shape.value[field] ??
    serverErrors.value[field] ??
    (touched[field] || attempted.value ? checkErrors.value[field] : undefined) ??
    ''
  );
}
const timeErr = (i: number, key: 'start_time' | 'days') =>
  shape.value[`times.${i}.${key}`] ?? serverErrors.value[`times.${i}.${key}`] ?? '';
const sourceErr = (i: number) =>
  shape.value[`sources.${i}.url`] ?? serverErrors.value[`sources.${i}.url`] ?? '';

// ───────────────────────── saving ─────────────────────────

const KEYS = Object.keys(props.listing) as (keyof Form)[];
type SaveState = 'saved' | 'unsaved' | 'saving' | 'problem' | 'conflict' | 'offline';
const saveState = ref<SaveState>('saved');
const savedAt = ref(new Date(props.updatedAt));
const now = ref(Date.now());
let ticker: number | undefined;
let timer: number | undefined;
let inFlight: Promise<boolean> | null = null;

function dirtyKeys(): (keyof Form)[] {
  const c = clean.value;
  return KEYS.filter((k) => JSON.stringify(c[k]) !== JSON.stringify(base.value[k]));
}
/** Fields whose current value breaks a rule can't be saved yet; the rest still are. */
function savable(keys: (keyof Form)[]): (keyof Form)[] {
  const blocked = new Set(Object.keys(shape.value).map((k) => k.split('.')[0]));
  return keys.filter((k) => !blocked.has(k as string));
}
const hasUnsaved = computed(() => dirtyKeys().length > 0);

async function send(): Promise<boolean> {
  const keys = savable(dirtyKeys());
  if (keys.length === 0) {
    saveState.value = dirtyKeys().length ? 'problem' : 'saved';
    return dirtyKeys().length === 0;
  }
  const sent = clean.value;
  const patch: Record<string, unknown> = {};
  for (const k of keys) patch[k] = sent[k];
  saveState.value = 'saving';
  try {
    const res = await fetch(`/api/admin/listings/${props.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...patch, if_updated_at: updatedAt.value }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      for (const k of keys)
        (base.value as Record<string, unknown>)[k] = JSON.parse(JSON.stringify(sent[k]));
      updatedAt.value = body.updated_at;
      savedAt.value = new Date();
      lastBy.value = props.me;
      duplicates.value = body.duplicates ?? [];
      serverErrors.value = {};
      saveState.value = dirtyKeys().length ? 'unsaved' : 'saved';
      return true;
    }
    if (res.status === 409) {
      saveState.value = 'conflict';
      return false;
    }
    serverErrors.value = body.errors ?? {};
    saveState.value = 'problem';
    return false;
  } catch {
    saveState.value = 'offline';
    return false;
  }
}

/** Saves now (waiting for one already under way first). */
async function saveNow(): Promise<boolean> {
  window.clearTimeout(timer);
  if (inFlight) await inFlight;
  inFlight = send();
  const ok = await inFlight;
  inFlight = null;
  return ok;
}

watch(
  form,
  () => {
    if (!editable.value) return;
    serverErrors.value = {};
    if (!hasUnsaved.value) return;
    if (saveState.value !== 'conflict') saveState.value = 'unsaved';
    if (isDraft.value) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void saveNow(), 900);
    }
  },
  { deep: true },
);

const reload = () => window.location.reload();

function leaving(e: BeforeUnloadEvent) {
  if (hasUnsaved.value && saveState.value !== 'conflict') e.preventDefault();
}
onMounted(() => {
  ticker = window.setInterval(() => (now.value = Date.now()), 15_000);
  window.addEventListener('beforeunload', leaving);
  void loadPlaces();
  if (props.liveNotice) window.history.replaceState(null, '', window.location.pathname);
});
onBeforeUnmount(() => {
  window.clearInterval(ticker);
  window.clearTimeout(timer);
  window.removeEventListener('beforeunload', leaving);
});

function ago(d: Date): string {
  const s = Math.max(0, Math.round((now.value - d.getTime()) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s} seconds ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const days = Math.round(h / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}
const who = computed(() =>
  lastBy.value && lastBy.value !== props.me ? ` by ${lastBy.value}` : lastBy.value ? ` by you` : '',
);
const statusLine = computed(() => {
  switch (saveState.value) {
    case 'saving':
      return 'Saving…';
    case 'unsaved':
      return isDraft.value ? 'Saving soon…' : 'Unsaved changes';
    case 'problem':
      return 'Some changes can’t be saved yet. Fix the fields marked in red.';
    case 'conflict':
      return 'Someone else changed this listing. Reload to see their changes.';
    case 'offline':
      return 'Couldn’t reach the server. Your changes are still here; they’ll save when you’re back online.';
    default:
      return isDraft.value
        ? `Draft · saved automatically ${ago(savedAt.value)}`
        : `Last saved ${ago(savedAt.value)}${who.value}`;
  }
});

// ───────────────────────── actions ─────────────────────────

const busy = ref('');

// ───────────────────────── picture ─────────────────────────

const pictureState = ref<'' | 'working' | 'error'>('');
const pictureMessage = ref('');
const dragOver = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
/** The picture's rule errors by part ('alt', 'credit', 'source_note'), shown beside each box once there is a photo. */
const pictureErr = (part: string) =>
  shape.value[`image.${part}`] ?? serverErrors.value[`image.${part}`] ?? '';

async function chooseFile(file: File | undefined | null) {
  if (!file || !editable.value) return;
  pictureMessage.value = '';
  pictureState.value = 'working';
  const result = await uploadPicture(file, 'listings', props.id);
  if (!result.ok) {
    pictureState.value = 'error';
    pictureMessage.value = result.message;
    return;
  }
  form.image = {
    ...result.picture,
    alt: '',
    credit: '',
    source: 'own',
    source_note: '',
    focus_x: 50,
    focus_y: 50,
  };
  pictureState.value = '';
}
const onPick = (e: Event) => {
  const input = e.target as HTMLInputElement;
  void chooseFile(input.files?.[0]);
  input.value = '';
};
const onDrop = (e: DragEvent) => {
  dragOver.value = false;
  void chooseFile(e.dataTransfer?.files?.[0]);
};
function removePicture() {
  form.image = null;
  pictureState.value = '';
  pictureMessage.value = '';
}
/** Dragging on the photo sets the focus point, kept as a percentage across and down. */
function setFocus(e: PointerEvent) {
  if (!form.image || !editable.value) return;
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const pct = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
  form.image.focus_x = pct(((e.clientX - box.left) / box.width) * 100);
  form.image.focus_y = pct(((e.clientY - box.top) / box.height) * 100);
}
const onFocusDown = (e: PointerEvent) => {
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  setFocus(e);
};
const onFocusMove = (e: PointerEvent) => {
  if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) setFocus(e);
};
function nudgeFocus(e: KeyboardEvent) {
  if (!form.image) return;
  const step = e.shiftKey ? 10 : 2;
  const move: Record<string, [number, number]> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  };
  const m = move[e.key];
  if (!m) return;
  e.preventDefault();
  form.image.focus_x = Math.max(0, Math.min(100, form.image.focus_x + m[0]));
  form.image.focus_y = Math.max(0, Math.min(100, form.image.focus_y + m[1]));
}
const message = ref('');

async function call(path: string, method: 'POST' | 'DELETE', body?: unknown) {
  const res = await fetch(`/api/admin/listings/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: method === 'DELETE' ? undefined : JSON.stringify(body ?? {}),
  });
  return { res, data: await res.json().catch(() => ({})) };
}

/** "Checked today" on the banner: the primary source is marked checked, in the form and in what is saved. */
async function checkedToday() {
  busy.value = 'checked';
  message.value = '';
  const { res, data } = await call(`${props.id}/checked`, 'POST');
  busy.value = '';
  if (!res.ok) {
    message.value = data.error ?? 'Couldn’t save that.';
    return;
  }
  for (const f of [form, base.value]) {
    const primary = f.sources.find((x) => x.is_primary) ?? f.sources[0];
    if (primary) primary.last_checked = data.checked;
  }
  recheck.value = null;
}

async function publish() {
  attempted.value = true;
  if (toFix.value > 0) {
    focusFirstError();
    return;
  }
  busy.value = 'publish';
  message.value = '';
  if (!(await saveNow())) {
    busy.value = '';
    message.value = 'Fix the fields marked in red first.';
    return;
  }
  const { res, data } = await call(`${props.id}/publish`, 'POST', {
    if_updated_at: updatedAt.value,
  });
  if (res.ok) {
    saveState.value = 'saved';
    window.location.assign(
      `/admin/listings/${data.id}?published=${data.purge === 'purged' ? 'live' : 'wait'}`,
    );
    return;
  }
  serverErrors.value = data.errors ?? {};
  message.value = data.error ?? 'Couldn’t publish.';
  busy.value = '';
  focusFirstError();
}

async function update() {
  attempted.value = true;
  if (toFix.value > 0) {
    focusFirstError();
    return;
  }
  busy.value = 'update';
  message.value = '';
  const ok = await saveNow();
  busy.value = '';
  if (!ok) message.value = 'Fix the fields marked in red first.';
}

async function archive() {
  if (!window.confirm('Archive this listing? It disappears from the site but its history is kept.'))
    return;
  busy.value = 'archive';
  if (hasUnsaved.value) await saveNow();
  const { res, data } = await call(`${props.id}/archive`, 'POST');
  if (res.ok) window.location.reload();
  else {
    message.value = data.error ?? 'Couldn’t archive.';
    busy.value = '';
  }
}
async function restore() {
  busy.value = 'restore';
  const { res, data } = await call(`${props.id}/restore`, 'POST');
  if (res.ok) window.location.reload();
  else {
    message.value = data.error ?? 'Couldn’t restore.';
    busy.value = '';
  }
}
async function remove() {
  if (!window.confirm('Delete this draft for good? This can’t be undone.')) return;
  busy.value = 'delete';
  window.clearTimeout(timer);
  const { res, data } = await call(props.id, 'DELETE');
  if (res.ok) {
    saveState.value = 'saved';
    base.value = JSON.parse(JSON.stringify(clean.value));
    window.location.assign('/admin/listings');
  } else {
    message.value = data.error ?? 'Couldn’t delete.';
    busy.value = '';
  }
}

function focusField(field: string) {
  touch(field);
  const el = document.getElementById(`f-${field}`);
  if (el) {
    el.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
    window.setTimeout(() => el.focus({ preventScroll: true }), 250);
  }
}
function focusFirstError() {
  const first = checks.value.find((c) => !c.ok && c.field);
  const field = Object.keys(shape.value)[0] ?? first?.field;
  if (field)
    focusField(
      field.split('.')[0] === 'times' || field.startsWith('sources') ? field.split('.')[0]! : field,
    );
}

// ───────────────────────── form helpers ─────────────────────────

const kindLabel = computed(() => (form.kind === 'festival' ? 'Festival' : 'Event'));
const country = computed(() => props.countries.find((c) => c.id === form.country_id));
const category = computed(() => props.categories.find((c) => c.id === form.category_id) ?? null);
const festival = computed(() => props.festivals.find((f) => f.id === form.festival_id) ?? null);

const setKind = (k: 'festival' | 'event') => {
  form.kind = k;
  if (k === 'festival') form.festival_id = null;
  if (k === 'event' && form.location_scope === 'country') form.location_scope = 'area';
};

const MONTHS = Array.from({ length: 12 }, (_, i) => ({ n: i + 1, name: monthName(i + 1) }));
const DAYS = [
  { code: 'MO', name: 'Mon' },
  { code: 'TU', name: 'Tue' },
  { code: 'WE', name: 'Wed' },
  { code: 'TH', name: 'Thu' },
  { code: 'FR', name: 'Fri' },
  { code: 'SA', name: 'Sat' },
  { code: 'SU', name: 'Sun' },
];

// Times
const timeModes = [
  { id: 'all_day', label: 'All day' },
  { id: 'start_end', label: 'Start & end' },
  { id: 'sessions', label: 'Several sessions' },
  { id: 'varies', label: 'Varies by day' },
  { id: 'tba', label: 'Not announced' },
] as const;
const blankTime = (days = 'all') => ({ days, start_time: '', end_time: null, last_entry: null });
function setTimesMode(mode: Form['times_mode']) {
  form.times_mode = mode;
  const want = mode === 'start_end' ? 1 : mode === 'sessions' ? 2 : mode === 'varies' ? 1 : 0;
  if (want === 0) form.times = [];
  while (form.times.length < want) form.times.push(blankTime(mode === 'varies' ? '' : 'all'));
  if (mode === 'start_end' && form.times.length > 1) form.times.splice(1);
  for (const t of form.times) {
    if (mode !== 'varies') t.days = 'all';
    else if (t.days === 'all') t.days = '';
  }
}
const addTime = () => form.times.push(blankTime(form.times_mode === 'varies' ? '' : 'all'));
const removeTime = (i: number) => form.times.splice(i, 1);

// Repeats (weekly or monthly events)
const repeatKind = computed<'none' | 'weekly' | 'monthly'>(() => {
  const r = form.recurrence ?? '';
  return r.includes('FREQ=WEEKLY') ? 'weekly' : r.includes('FREQ=MONTHLY') ? 'monthly' : 'none';
});
const weeklyDays = computed(() => {
  const m = /BYDAY=([A-Z,]+)/.exec(form.recurrence ?? '');
  return m ? m[1]!.split(',') : [];
});
const monthlyParts = computed(() => {
  const m = /BYDAY=(-?\d)([A-Z]{2})/.exec(form.recurrence ?? '');
  return { nth: m ? m[1]! : '1', day: m ? m[2]! : 'SA' };
});
function setRepeat(kind: string) {
  if (kind === 'weekly') form.recurrence = 'FREQ=WEEKLY;BYDAY=FR';
  else if (kind === 'monthly') form.recurrence = 'FREQ=MONTHLY;BYDAY=1SA';
  else form.recurrence = null;
}
function toggleWeekday(code: string) {
  const days = new Set(weeklyDays.value);
  if (days.has(code)) days.delete(code);
  else days.add(code);
  const ordered = DAYS.map((d) => d.code).filter((c) => days.has(c));
  form.recurrence = ordered.length
    ? `FREQ=WEEKLY;BYDAY=${ordered.join(',')}`
    : 'FREQ=WEEKLY;BYDAY=FR';
}
function setMonthly(nth: string, day: string) {
  form.recurrence = `FREQ=MONTHLY;BYDAY=${nth}${day}`;
}

// Postponed or cancelled
function markChange(status: 'postponed' | 'cancelled' | 'none') {
  form.change_status = status;
  form.rescheduled_from = status === 'postponed' ? (form.start_date ?? null) : null;
}

// Every year
const patterns = [
  { id: 'fixed', label: 'Same date every year' },
  { id: 'weekday_rule', label: 'Weekday rule' },
  { id: 'calendar', label: 'Lunar or religious calendar' },
  { id: 'announced', label: 'Organiser announces' },
] as const;
const yearly = computed(() => form.series !== null);
function toggleYearly(on: boolean) {
  if (!on) {
    form.series = null;
    return;
  }
  const month = form.start_date ? Number(form.start_date.slice(5, 7)) : form.typical_month;
  form.series = {
    date_pattern: 'fixed',
    pattern_rule: null,
    usually_text: month ? `Usually ${monthName(month)}` : '',
    usual_month: month ?? null,
    calendar: [],
  };
  form.recurrence = null;
}
function setPattern(p: (typeof patterns)[number]['id']) {
  if (!form.series) return;
  form.series.date_pattern = p;
  form.series.pattern_rule = null;
  if (p === 'weekday_rule') setWeekdayRule('1', 'SA');
}
const weekdayRule = computed(() => {
  const m = /BYDAY=(-?\d)([A-Z]{2})/.exec(form.series?.pattern_rule ?? '');
  return { nth: m ? m[1]! : '1', day: m ? m[2]! : 'SA' };
});
function setWeekdayRule(nth: string, day: string) {
  if (!form.series) return;
  const month = form.series.usual_month ?? 1;
  form.series.pattern_rule = `FREQ=YEARLY;BYMONTH=${month};BYDAY=${nth}${day}`;
}
/** Where the yearly page lives: its real address once published, otherwise what it will be from the name. */
const permanentPath = computed(() => {
  const slug =
    props.seriesId && !props.seriesId.startsWith('draft-')
      ? props.seriesId
      : slugify(form.name && form.name !== PLACEHOLDER_NAME ? form.name : 'your-listing-name');
  return `${country.value?.slug ?? 'country'}/${slug}`;
});

// Edition switch and Past editions
const editionList = computed(() => props.editions ?? []);
const shownEditions = computed(() => editionList.value.filter((e) => !e.past));
const pastEditions = computed(() => editionList.value.filter((e) => e.past));
const viewingPast = computed(() => pastEditions.value.some((e) => e.current));

// Events during this festival
const eventList = computed(() => props.events ?? []);
const STATUS_WORDS = { draft: 'Draft', published: 'Published', archived: 'Archived' } as const;
function eventMeta(e: FestivalEvent): string {
  const when = e.start_date
    ? formatDateShort(e.start_date, e.end_date)
    : e.month_hint
      ? `TBA (usually ${monthName(e.month_hint).slice(0, 3)})`
      : 'TBA';
  return [e.type_label, when, STATUS_WORDS[e.status]].filter(Boolean).join(' · ');
}
const readyToCarry = computed(
  () => props.carryOver?.items.filter((i) => i.state === 'ready') ?? [],
);
async function addEvent() {
  busy.value = 'add-event';
  message.value = '';
  if (!(await saveNow())) {
    busy.value = '';
    message.value = 'Fix the fields marked in red first.';
    return;
  }
  const { res, data } = await call(`${props.id}/add-event`, 'POST');
  if (res.ok) {
    window.location.assign(`/admin/listings/${data.id}`);
    return;
  }
  message.value = data.error ?? 'Couldn’t add the event.';
  busy.value = '';
}
async function carryOverEvents(ids: string[] | null) {
  busy.value = 'carry';
  message.value = '';
  const { res, data } = await call(`${props.id}/carry-over`, 'POST', ids ? { event_ids: ids } : {});
  if (res.ok) {
    window.location.reload();
    return;
  }
  message.value = data.error ?? 'Couldn’t carry them over.';
  busy.value = '';
}

// Calendar dates (lunar and religious: copied from an official source, never worked out here)
function addCalendarYear() {
  const s = form.series;
  if (!s) return;
  const last = Math.max(0, ...s.calendar.map((r) => r.year));
  const year = last || (form.edition_year ?? new Date().getFullYear()) + 1;
  s.calendar.push({ year: last ? last + 1 : year, start_date: '', end_date: null, source_url: '' });
}
function removeCalendarYear(i: number) {
  form.series?.calendar.splice(i, 1);
}
const calErr = (i: number, key: 'start_date' | 'end_date' | 'source_url' | 'year') =>
  shape.value[`series.calendar.${i}.${key}`] ??
  serverErrors.value[`series.calendar.${i}.${key}`] ??
  '';

/** What the nightly job will do when this edition ends (the same rules it uses). */
const nextEditionNote = computed(() => {
  const s = form.series;
  if (!s) return '';
  const last = form.end_date || form.start_date;
  const year =
    form.edition_year ?? (form.start_date ? Number(form.start_date.slice(0, 4)) : null) ?? null;
  if (year === null) return '';
  const next = year + 1;
  const plan = planEdition({ ...s, calendar: s.calendar.filter((r) => r.start_date) }, next);
  const outcome =
    plan.date_status === 'tba'
      ? `To be announced · ${s.usually_text || 'dates not announced yet'}`
      : `${plan.date_status === 'confirmed' ? 'Confirmed' : 'Expected'} · ${formatDateSpan(plan.start_date!, plan.end_date)}`;
  const goes = plan.publish
    ? 'It goes live by itself.'
    : 'It stays a draft until someone checks it.';
  const flagged =
    plan.date_status !== 'confirmed' && s.usual_month
      ? ` It’s flagged for re-check from ${recheckFromMonth(s.usual_month)}.`
      : '';
  const when = last
    ? `When this edition ends on ${formatDateLong(last)}`
    : 'When this edition ends';
  return `${when}, the ${next} edition is created as a draft: ${outcome}, with the same name, category, place, link and sources. ${goes}${flagged}`;
});

const patternNote = computed(() => {
  const s = form.series;
  if (!s) return '';
  const permanent = ` Permanent page: vivafolia.com/${permanentPath.value}`;
  const month = s.usual_month ? monthName(s.usual_month) : 'its usual month';
  switch (s.date_pattern) {
    case 'fixed':
      return `The same day and month every year, taken from the start and end dates above. The next edition is made as a draft once this one ends.${permanent}`;
    case 'weekday_rule':
      return `A rule such as “the first Saturday of ${month}”. The next edition’s dates follow from it and show as Expected until checked.${permanent}`;
    case 'calendar':
      return `Lunar dates are never calculated by us. When an official source (e.g. the tourism board) publishes next year’s dates, add them under Calendar dates and the edition becomes Expected. Until then it shows “Usually ${month} · dates not announced yet”.${permanent}`;
    default:
      return `Dates come from the organiser each year. Until they do, it shows “Usually ${month} · dates not announced yet”.${permanent}`;
  }
});
// Typing a start date while the dates are "To be announced" means they are known now.
watch(
  () => form.start_date,
  (date) => {
    if (date && form.date_status === 'tba') form.date_status = 'confirmed';
  },
);

// Keep the yearly series in step with the dates.
watch(
  () => [form.start_date, form.end_date, form.series?.date_pattern] as const,
  () => {
    const s = form.series;
    if (!s) return;
    if (form.start_date) {
      const year = Number(form.start_date.slice(0, 4));
      const lateDecember = form.start_date.slice(5, 7) === '12';
      if (form.edition_year !== year && !(lateDecember && form.edition_year === year + 1))
        form.edition_year = year;
      if (s.usual_month === null) s.usual_month = Number(form.start_date.slice(5, 7));
    }
    if (s.date_pattern === 'fixed' && form.start_date) {
      const a = form.start_date.slice(5);
      const b = form.end_date ? form.end_date.slice(5) : '';
      s.pattern_rule = b && b !== a ? `${a}/${b}` : a;
    }
  },
);
watch(
  () => form.series?.usual_month,
  () => {
    if (form.series?.date_pattern === 'weekday_rule')
      setWeekdayRule(weekdayRule.value.nth, weekdayRule.value.day);
  },
);

// Where
const scopes = computed(() => [
  { id: 'country', label: 'Whole country', off: form.kind !== 'festival' },
  { id: 'area', label: 'Area', off: false },
  { id: 'address', label: 'Venue address', off: false },
]);
const locationHint = computed(() =>
  form.kind === 'festival'
    ? 'whole country is for festivals only'
    : 'events need an area or a venue',
);
const places = reactive<{ cities: PlaceCount[]; regions: PlaceCount[] }>({
  cities: [],
  regions: [],
});
async function loadPlaces() {
  if (!form.country_id) return;
  try {
    const res = await fetch(`/api/admin/places?country=${form.country_id}`);
    if (res.ok) Object.assign(places, await res.json());
  } catch {
    /* suggestions are a convenience; the field still works without them */
  }
}
watch(
  () => form.country_id,
  () => void loadPlaces(),
);
const citySuggestion = computed(() => {
  const typed = form.locality.trim().toLowerCase();
  const list = places.cities;
  if (!list.length) return null;
  return (
    (typed && list.find((c) => c.name.toLowerCase().startsWith(typed))) ||
    (!typed ? list[0] : null) ||
    null
  );
});
const showMapPaste = ref(Boolean(props.listing.map_url));
const mapSource = computed(() => ({
  location_scope: form.location_scope,
  venue_name: form.venue_name,
  street: form.street,
  locality: form.locality,
  admin_area: form.admin_area,
  postal_code: form.postal_code,
  latitude: form.latitude,
  longitude: form.longitude,
  map_url: form.map_url,
  country_name: country.value?.name ?? '',
}));
const generatedMap = computed(() => mapQuery({ ...mapSource.value, map_url: '' }));
const mapHref = computed(() => mapLink(mapSource.value));
const mapShownAs = computed(() => {
  const where = form.venue_name.trim() || form.locality.trim();
  return where ? `${where} · Map ↗` : 'the place · Map ↗';
});

// Sources
function addSource() {
  form.sources.push({
    url: '',
    note: null,
    last_checked: todayLocal,
    is_primary: form.sources.length === 0,
  });
}
function removeSource(i: number) {
  const wasPrimary = form.sources[i]?.is_primary;
  form.sources.splice(i, 1);
  if (wasPrimary && form.sources[0]) form.sources[0].is_primary = true;
}
function makePrimary(i: number) {
  form.sources.forEach((s, j) => (s.is_primary = i === j));
}
const lastChecked = (d: string | null) => {
  if (!d) return 'Not checked';
  if (d === todayLocal) return 'Today';
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  return `${day} ${monthName(m).slice(0, 3)} ${y}`;
};

// ───────────────────────── the preview ─────────────────────────

const preview = computed(() => {
  const c = clean.value;
  const month = c.start_date
    ? Number(c.start_date.slice(5, 7))
    : (c.series?.usual_month ?? c.typical_month);
  const tile = c.start_date
    ? {
        top: String(Number(c.start_date.slice(8, 10))),
        bottom: monthName(month!).slice(0, 3).toUpperCase(),
        big: true,
      }
    : month
      ? { top: monthName(month).slice(0, 3).toUpperCase(), bottom: 'USUALLY', big: false }
      : { top: 'TBA', bottom: '', big: false };
  const facts: string[] = [];
  if (c.start_date) {
    facts.push(
      formatDateRange(c.start_date, c.end_date) +
        (c.date_status === 'expected' ? ' (expected)' : ''),
    );
  } else {
    facts.push(
      month ? `Usually ${monthName(month)} · dates not announced yet` : 'Dates not announced yet',
    );
  }
  if (c.times_mode === 'tba') facts.push('Times to be announced');
  else if (c.times_mode === 'start_end' && c.times[0])
    facts.push(formatTimeRange(c.times[0].start_time, c.times[0].end_time));
  else if (c.times_mode === 'sessions' && c.times.length)
    facts.push(c.times.map((t) => formatTime(t.start_time)).join(', '));
  else if (c.times_mode === 'varies' && c.times.length)
    facts.push(c.times.map((t) => `${t.days} ${formatTime(t.start_time)}`).join(' · '));
  const place =
    c.location_scope === 'country'
      ? `Across ${country.value?.name ?? 'the country'}`
      : c.venue_name || c.locality;
  const primary = c.sources.find((s) => s.is_primary) ?? c.sources[0];
  return {
    tile,
    type: c.type_label || kindLabel.value,
    name: c.name && c.name !== PLACEHOLDER_NAME ? c.name : '',
    during: festival.value?.name ?? '',
    oneLine: c.one_line.trim(),
    facts,
    place,
    hasMap: c.location_scope !== 'country' && Boolean(place),
    cost: c.is_free ? 'Free' : c.cost_text || '',
    domain: primary ? domainOf(primary.url) : domainOf(c.official_url),
    flag:
      c.change_status === 'cancelled'
        ? 'Cancelled'
        : c.change_status === 'postponed'
          ? 'Postponed'
          : '',
  };
});

// ───────────────────────── the checklist ─────────────────────────

const timesWord = computed(
  () => timeModes.find((m) => m.id === form.times_mode)?.label.toLowerCase() ?? '',
);
function checkLabel(c: Check): string {
  if (!c.ok) return c.label;
  if (c.id === 'when') {
    const k = clean.value;
    if (k.date_status === 'tba') {
      const m = k.series?.usual_month ?? k.typical_month;
      return `When: usually ${m ? monthName(m) : ''}${k.series ? ' (yearly)' : ''}`;
    }
    return `When: ${formatDateShort(k.start_date!, k.end_date)}`;
  }
  if (c.id === 'times') return `Times: ${timesWord.value}`;
  return c.label;
}
const dupNames = computed(() => duplicates.value.map((d) => d.name).join(', '));
</script>

<!-- The category drawings come from our own categories table, never from visitors. -->
<!-- eslint-disable vue/no-v-html -->
<template>
  <div class="editor">
    <nav class="crumbs" aria-label="Breadcrumb">
      <a href="/admin/listings">Listings</a><span aria-hidden="true">›</span>
      <template v-if="isNew"><span>New listing</span></template>
      <template v-else>
        <a :href="`/admin/listings?kind=${form.kind}`">{{
          form.kind === 'festival' ? 'Festivals' : 'Events'
        }}</a>
        <span aria-hidden="true">›</span>
        <span>{{ preview.name || PLACEHOLDER_NAME }}</span>
      </template>
    </nav>

    <div class="head">
      <div class="head-text">
        <span v-if="!isNew" class="kicker">
          <span class="eyebrow"
            >{{ kindLabel
            }}<template v-if="form.type_label"> · {{ form.type_label }}</template></span
          >
          <span :class="['status', status]"
            ><span class="dot"></span
            >{{
              status === 'draft' ? 'Draft' : status === 'published' ? 'Published' : 'Archived'
            }}</span
          >
        </span>
        <h1 :class="{ untitled: !isNew && !preview.name }">
          {{ isNew ? 'New listing' : preview.name || PLACEHOLDER_NAME }}
        </h1>
        <span
          class="saved"
          role="status"
          aria-live="polite"
          :class="{
            bad: saveState === 'problem' || saveState === 'conflict' || saveState === 'offline',
          }"
        >
          {{ statusLine }}
          <button v-if="saveState === 'conflict'" type="button" class="linkish" @click="reload">
            Reload
          </button>
        </span>
      </div>
      <span class="actions">
        <a v-if="publicPath" class="btn" :href="publicPath" target="_blank" rel="noopener">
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
            <path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />
          </svg>
          View on site
        </a>
        <template v-if="status === 'draft'">
          <button
            type="button"
            class="btn"
            :disabled="busy !== '' || saveState === 'saving'"
            @click="saveNow"
          >
            Save draft
          </button>
          <button
            type="button"
            class="btn primary"
            :disabled="toFix > 0 || busy !== ''"
            :aria-disabled="toFix > 0"
            @click="publish"
          >
            {{
              toFix > 0
                ? `Publish · ${toFix} to fix`
                : busy === 'publish'
                  ? 'Publishing…'
                  : 'Publish listing'
            }}
          </button>
        </template>
        <template v-else-if="status === 'published'">
          <button
            type="button"
            class="btn primary"
            :disabled="toFix > 0 || busy !== '' || !hasUnsaved"
            @click="update"
          >
            {{
              toFix > 0
                ? `Update · ${toFix} to fix`
                : busy === 'update'
                  ? 'Saving…'
                  : 'Update listing'
            }}
          </button>
        </template>
        <button v-else type="button" class="btn primary" :disabled="busy !== ''" @click="restore">
          Restore as a draft
        </button>
      </span>
    </div>

    <div v-if="yearly && editionList.length" class="editions">
      <div class="tabs" role="tablist" aria-label="Editions">
        <a
          v-for="e in shownEditions"
          :key="e.id"
          role="tab"
          :aria-selected="e.current"
          :href="`/admin/listings/${e.id}`"
        >
          <span class="yr">{{ e.year ?? 'Edition' }}</span>
          <span class="st">{{ e.label }}</span>
        </a>
        <a v-if="pastEditions.length" role="tab" :aria-selected="viewingPast" href="#past-editions">
          <span class="yr">Past</span>
          <span class="st">{{ pastEditions.map((e) => e.year).join(', ') }}</span>
        </a>
      </div>
      <span class="permanent"
        >Permanent page: <b>vivafolia.com/{{ permanentPath }}</b></span
      >
    </div>

    <div v-if="recheck && editable" class="recheck" role="status">
      <span class="recheck-text">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M21 12a9 9 0 1 1-3-6.7" />
          <path d="M21 4v5h-5" />
        </svg>
        <span class="recheck-words">
          <strong>{{ recheck.title }}</strong>
          <span>{{ recheck.detail }}</span>
        </span>
      </span>
      <span class="recheck-actions">
        <a
          v-if="recheck.sourceUrl"
          class="recheck-open"
          :href="recheck.sourceUrl"
          target="_blank"
          rel="noopener"
        >
          Open source
          <svg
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
            <path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />
          </svg>
        </a>
        <button type="button" class="recheck-done" :disabled="busy !== ''" @click="checkedToday">
          <svg
            width="15"
            height="15"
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
          {{ busy === 'checked' ? 'Saving…' : 'Checked today' }}
        </button>
      </span>
    </div>

    <NewListingSteps v-if="isNew" :step="toFix === 0 ? 3 : 2" />
    <p v-if="liveNotice && !message" class="notice good" role="status">
      {{
        liveNotice === 'live'
          ? 'Published. It’s on the site now.'
          : 'Published. It will show on the site within 5 minutes.'
      }}
    </p>
    <p v-if="message" class="notice" role="alert">{{ message }}</p>
    <p v-if="status === 'archived'" class="notice" role="status">
      This listing is archived: it’s off the site and can’t be edited. Restore it as a draft to work
      on it again.
    </p>

    <div class="cols">
      <fieldset class="main" :disabled="!editable">
        <!-- Step 1, as it was filled in -->
        <section v-if="isNew" class="card first">
          <div class="card-head">
            <h2>1 · Official page</h2>
            <button type="button" class="linkish" @click="focusField('official_url')">
              {{ form.official_url ? 'Change' : 'Add' }}
            </button>
          </div>
          <template v-if="form.official_url">
            <div class="urlbox">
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
                <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
                <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
              </svg>
              <span class="url">{{ form.official_url }}</span>
            </div>
            <ul class="ticks">
              <li><span class="tick" aria-hidden="true">✓</span>Secure link (https)</li>
              <li>
                <span class="tick" aria-hidden="true">✓</span>Not already used by another listing
              </li>
              <li>
                <span class="tick" aria-hidden="true">✓</span>Added as the primary source, checked
                today
              </li>
            </ul>
          </template>
          <p v-else class="note plain">
            No official page yet. Add it under “Cost, organiser &amp; link” when you have it; it
            can’t be published without one.
          </p>
        </section>

        <!-- What -->
        <section class="card">
          <div class="card-head"><h2>What</h2></div>
          <div class="field">
            <span class="label"
              ><span class="name">Kind</span
              ><span class="hint"
                >festivals and events are listed and ranked the same way</span
              ></span
            >
            <div class="seg" role="group" aria-label="Kind">
              <button
                type="button"
                :aria-pressed="form.kind === 'festival'"
                @click="setKind('festival')"
              >
                Festival
              </button>
              <button type="button" :aria-pressed="form.kind === 'event'" @click="setKind('event')">
                Event
              </button>
            </div>
          </div>
          <div class="row">
            <label class="field grow2">
              <span class="label"><span class="name">Name</span></span>
              <input
                id="f-name"
                v-model="form.name"
                type="text"
                :aria-invalid="Boolean(err('name'))"
                :placeholder="PLACEHOLDER_NAME"
                @blur="touch('name')"
              />
              <span v-if="err('name')" class="error">{{ err('name') }}</span>
            </label>
            <label class="field grow1">
              <span class="label"
                ><span class="name">Type</span
                ><span class="hint">optional, max 30 characters</span></span
              >
              <input
                id="f-type_label"
                v-model="form.type_label"
                type="text"
                maxlength="40"
                :aria-invalid="Boolean(err('type_label'))"
                placeholder="e.g. Lantern festival"
                @blur="touch('type_label')"
              />
              <span v-if="err('type_label')" class="error">{{ err('type_label') }}</span>
            </label>
          </div>
          <div class="field">
            <span class="label"
              ><span class="name">Category</span
              ><span class="hint">sets the drawing and the “What are you into?” filter</span></span
            >
            <div id="f-category_id" class="cats" role="group" aria-label="Category" tabindex="-1">
              <button
                v-for="c in categories"
                :key="c.id"
                type="button"
                class="cat"
                :aria-pressed="form.category_id === c.id"
                :title="c.label"
                @click="((form.category_id = c.id), touch('category_id'))"
              >
                <span class="swatch" :style="{ background: c.bg }">
                  <svg
                    viewBox="0 0 48 48"
                    width="32"
                    height="32"
                    :style="{ color: c.ink }"
                    v-html="c.svg"
                  ></svg>
                </span>
                <span class="cat-name">{{ c.label }}</span>
              </button>
            </div>
            <span v-if="err('category_id')" class="error">{{ err('category_id') }}</span>
          </div>
          <div v-if="form.kind === 'event'" class="field">
            <span class="label"
              ><span class="name">During a festival</span
              ><span class="hint"
                >links to this year’s edition; leave empty for standalone events</span
              ></span
            >
            <select
              id="f-festival_id"
              v-model="form.festival_id"
              aria-label="During a festival"
              :aria-invalid="Boolean(err('festival_id'))"
            >
              <option :value="null">None</option>
              <option v-for="f in festivals" :key="f.id" :value="f.id">{{ f.label }}</option>
            </select>
            <span v-if="err('festival_id')" class="error">{{ err('festival_id') }}</span>
          </div>
          <label class="field">
            <span class="label"
              ><span class="name">One-line description</span
              ><span class="hint"
                >{{ form.one_line.length }} / 120 · in our own words, never copied</span
              ></span
            >
            <textarea
              id="f-one_line"
              v-model="form.one_line"
              rows="2"
              maxlength="140"
              :aria-invalid="Boolean(err('one_line'))"
              placeholder="e.g. Thousands of paper lanterns released into the night sky."
              @blur="touch('one_line')"
            ></textarea>
            <span v-if="err('one_line')" class="error">{{ err('one_line') }}</span>
          </label>
        </section>

        <!-- Every year -->
        <section v-if="isDraft || yearly" class="card">
          <div class="card-head">
            <h2>Every year</h2>
            <span class="hint">creates a yearly series with one permanent page</span>
          </div>
          <label v-if="isDraft" class="check"
            ><input
              type="checkbox"
              :checked="yearly"
              @change="toggleYearly(($event.target as HTMLInputElement).checked)"
            />
            Comes back every year</label
          >
          <template v-if="form.series">
            <div class="field">
              <span class="label"
                ><span class="name">Date pattern</span
                ><span class="hint">decides next year’s dates</span></span
              >
              <div class="seg wide" role="group" aria-label="Date pattern">
                <button
                  v-for="p in patterns"
                  :key="p.id"
                  type="button"
                  :aria-pressed="form.series.date_pattern === p.id"
                  @click="setPattern(p.id)"
                >
                  {{ p.label }}
                </button>
              </div>
            </div>
            <div v-if="form.series.date_pattern === 'weekday_rule'" class="row">
              <label class="field">
                <span class="label"><span class="name">Which</span></span>
                <select
                  aria-label="Which"
                  :value="weekdayRule.nth"
                  @change="
                    setWeekdayRule(($event.target as HTMLSelectElement).value, weekdayRule.day)
                  "
                >
                  <option value="1">First</option>
                  <option value="2">Second</option>
                  <option value="3">Third</option>
                  <option value="4">Fourth</option>
                  <option value="-1">Last</option>
                </select>
              </label>
              <label class="field">
                <span class="label"><span class="name">Weekday</span></span>
                <select
                  aria-label="Weekday"
                  :value="weekdayRule.day"
                  @change="
                    setWeekdayRule(weekdayRule.nth, ($event.target as HTMLSelectElement).value)
                  "
                >
                  <option v-for="d in DAYS" :key="d.code" :value="d.code">{{ d.name }}</option>
                </select>
              </label>
            </div>
            <span v-if="err('series.pattern_rule')" class="error">{{
              err('series.pattern_rule')
            }}</span>
            <div class="row">
              <label class="field grow2">
                <span class="label"
                  ><span class="name">Usually</span
                  ><span class="hint">shown until dates are announced</span></span
                >
                <input
                  v-model="form.series.usually_text"
                  type="text"
                  maxlength="80"
                  placeholder="e.g. Usually early February"
                />
              </label>
              <label class="field grow1">
                <span class="label"
                  ><span class="name">Usual month</span
                  ><span class="hint">for re-check timing</span></span
                >
                <select
                  id="f-series.usual_month"
                  v-model="form.series.usual_month"
                  :aria-invalid="Boolean(err('series.usual_month'))"
                >
                  <option :value="null">Choose…</option>
                  <option v-for="m in MONTHS" :key="m.n" :value="m.n">{{ m.name }}</option>
                </select>
                <span v-if="err('series.usual_month')" class="error">{{
                  err('series.usual_month')
                }}</span>
              </label>
            </div>
            <div v-if="form.series.date_pattern === 'calendar'" class="field">
              <span class="label"
                ><span class="name">Calendar dates</span
                ><span class="hint"
                  >copied from the organiser or tourism board, never worked out here</span
                ></span
              >
              <div v-if="form.series.calendar.length" class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Year</th>
                      <th scope="col">Starts</th>
                      <th scope="col">Ends</th>
                      <th scope="col">Where you found it</th>
                      <th scope="col"><span class="sr">Remove</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(r, i) in form.series.calendar" :key="i">
                      <td>
                        <input
                          v-model.number="r.year"
                          type="number"
                          min="2000"
                          max="2100"
                          :aria-label="`Calendar row ${i + 1}: year`"
                        />
                        <span v-if="calErr(i, 'year')" class="error">{{ calErr(i, 'year') }}</span>
                      </td>
                      <td>
                        <input
                          v-model="r.start_date"
                          type="date"
                          :aria-label="`Calendar row ${i + 1}: starts`"
                        />
                        <span v-if="calErr(i, 'start_date')" class="error">{{
                          calErr(i, 'start_date')
                        }}</span>
                      </td>
                      <td>
                        <input
                          v-model="r.end_date"
                          type="date"
                          :aria-label="`Calendar row ${i + 1}: ends`"
                        />
                        <span v-if="calErr(i, 'end_date')" class="error">{{
                          calErr(i, 'end_date')
                        }}</span>
                      </td>
                      <td>
                        <input
                          v-model="r.source_url"
                          type="text"
                          inputmode="url"
                          placeholder="https://"
                          :aria-label="`Calendar row ${i + 1}: source link`"
                        />
                        <span v-if="calErr(i, 'source_url')" class="error">{{
                          calErr(i, 'source_url')
                        }}</span>
                      </td>
                      <td>
                        <button
                          type="button"
                          class="icon-btn"
                          :aria-label="`Remove calendar row ${i + 1}`"
                          @click="removeCalendarYear(i)"
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <span v-if="err('series.calendar')" class="error">{{ err('series.calendar') }}</span>
              <button type="button" class="add" @click="addCalendarYear">+ Add a year</button>
            </div>
            <p class="note">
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
                <path d="M21 12a9 9 0 1 1-3-6.7" />
                <path d="M21 4v5h-5" /></svg
              ><span>{{ patternNote }}</span>
            </p>
            <p v-if="nextEditionNote" class="note">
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
                <path d="M21 12a9 9 0 1 1-3-6.7" />
                <path d="M21 4v5h-5" /></svg
              ><span>{{ nextEditionNote }}</span>
            </p>
          </template>
          <span v-if="err('recurrence')" class="error">{{ err('recurrence') }}</span>
        </section>

        <!-- When -->
        <section class="card">
          <div class="card-head">
            <h2>When</h2>
            <span v-if="yearly" class="hint">first edition</span>
          </div>
          <div class="field">
            <span class="label"
              ><span class="name">Date status</span
              ><span class="hint">{{
                form.date_status === 'tba' ? 'dates aren’t out yet' : ''
              }}</span></span
            >
            <div class="seg" role="group" aria-label="Date status">
              <button
                type="button"
                :aria-pressed="form.date_status === 'confirmed'"
                @click="form.date_status = 'confirmed'"
              >
                Confirmed
              </button>
              <button
                type="button"
                :aria-pressed="form.date_status === 'expected'"
                @click="form.date_status = 'expected'"
              >
                Expected
              </button>
              <button
                type="button"
                :aria-pressed="form.date_status === 'tba'"
                @click="form.date_status = 'tba'"
              >
                To be announced
              </button>
            </div>
          </div>
          <div class="row">
            <label class="field">
              <span class="label"
                ><span class="name">Start date</span
                ><span class="hint">{{
                  form.date_status === 'tba' ? 'add when announced' : ''
                }}</span></span
              >
              <input
                id="f-start_date"
                v-model="form.start_date"
                type="date"
                :aria-invalid="Boolean(err('start_date'))"
                @blur="touch('start_date')"
              />
              <span v-if="err('start_date')" class="error">{{ err('start_date') }}</span>
            </label>
            <label class="field">
              <span class="label"
                ><span class="name">End date</span><span class="hint">optional</span></span
              >
              <input
                id="f-end_date"
                v-model="form.end_date"
                type="date"
                :min="form.start_date ?? undefined"
                :aria-invalid="Boolean(err('end_date'))"
              />
              <span v-if="err('end_date')" class="error">{{ err('end_date') }}</span>
            </label>
          </div>
          <div v-if="form.date_status === 'tba' && !yearly" class="field">
            <span class="label"
              ><span class="name">Usually in</span
              ><span class="hint">so it sorts into the right month</span></span
            >
            <select
              id="f-typical_month"
              v-model="form.typical_month"
              :aria-invalid="Boolean(err('typical_month'))"
              @blur="touch('typical_month')"
            >
              <option :value="null">Choose a month…</option>
              <option v-for="m in MONTHS" :key="m.n" :value="m.n">{{ m.name }}</option>
            </select>
            <span v-if="err('typical_month')" class="error">{{ err('typical_month') }}</span>
          </div>

          <div class="field">
            <span class="label"
              ><span class="name">Times</span
              ><span class="hint">local time of the venue</span></span
            >
            <div id="f-times" class="seg wide" role="group" aria-label="Times" tabindex="-1">
              <button
                v-for="m in timeModes"
                :key="m.id"
                type="button"
                :aria-pressed="form.times_mode === m.id"
                @click="setTimesMode(m.id)"
              >
                {{ m.label }}
              </button>
            </div>
            <span v-if="err('times')" class="error">{{ err('times') }}</span>
          </div>
          <div v-for="(t, i) in form.times" :key="i" class="row times">
            <label v-if="form.times_mode === 'varies'" class="field grow2">
              <span class="label"
                ><span class="name">Days</span><span class="hint">e.g. 24 &amp; 31 Dec</span></span
              >
              <input
                v-model="t.days"
                type="text"
                maxlength="40"
                :aria-invalid="Boolean(timeErr(i, 'days'))"
              />
              <span v-if="timeErr(i, 'days')" class="error">{{ timeErr(i, 'days') }}</span>
            </label>
            <label class="field">
              <span class="label"
                ><span class="name">Starts</span><span class="hint">24-hour</span></span
              >
              <input
                v-model="t.start_time"
                type="time"
                :aria-invalid="Boolean(timeErr(i, 'start_time'))"
              />
              <span v-if="timeErr(i, 'start_time')" class="error">{{
                timeErr(i, 'start_time')
              }}</span>
            </label>
            <label class="field">
              <span class="label"
                ><span class="name">Ends</span
                ><span class="hint">after midnight = next day</span></span
              >
              <input v-model="t.end_time" type="time" />
            </label>
            <label class="field">
              <span class="label"
                ><span class="name">Last entry</span><span class="hint">optional</span></span
              >
              <input v-model="t.last_entry" type="time" />
            </label>
            <button
              v-if="form.times_mode === 'sessions' || form.times_mode === 'varies'"
              type="button"
              class="icon-btn"
              :disabled="form.times.length <= 1"
              :aria-label="`Remove row ${i + 1}`"
              @click="removeTime(i)"
            >
              ✕
            </button>
          </div>
          <button
            v-if="form.times_mode === 'sessions' || form.times_mode === 'varies'"
            type="button"
            class="add"
            @click="addTime"
          >
            + Add {{ form.times_mode === 'sessions' ? 'a session' : 'a day' }}
          </button>
          <p class="note plain">
            <template v-if="form.times_mode === 'tba'">Shown as “Times to be announced”.</template>
            <template v-else-if="form.times_mode === 'all_day'">Shown as “All day”.</template>
            <template v-else-if="preview.facts[1]">Shown as “{{ preview.facts[1] }}”.</template>
            <template v-else>Add a start time.</template>
            Venue time: {{ country?.name }} ({{ country?.offset }}), from the country; never
            converted to the visitor’s time zone.
          </p>

          <div v-if="!yearly" class="field">
            <span class="label"
              ><span class="name">Repeats</span
              ><span class="hint">for weekly or monthly events</span></span
            >
            <select
              aria-label="Repeats"
              :value="repeatKind"
              @change="setRepeat(($event.target as HTMLSelectElement).value)"
            >
              <option value="none">Doesn’t repeat</option>
              <option value="weekly">Every week</option>
              <option value="monthly">Every month</option>
            </select>
            <div v-if="repeatKind === 'weekly'" class="days" role="group" aria-label="Repeat on">
              <button
                v-for="d in DAYS"
                :key="d.code"
                type="button"
                :aria-pressed="weeklyDays.includes(d.code)"
                @click="toggleWeekday(d.code)"
              >
                {{ d.name }}
              </button>
            </div>
            <div v-if="repeatKind === 'monthly'" class="row">
              <select
                :value="monthlyParts.nth"
                aria-label="Which"
                @change="setMonthly(($event.target as HTMLSelectElement).value, monthlyParts.day)"
              >
                <option value="1">First</option>
                <option value="2">Second</option>
                <option value="3">Third</option>
                <option value="4">Fourth</option>
                <option value="-1">Last</option>
              </select>
              <select
                :value="monthlyParts.day"
                aria-label="Weekday"
                @change="setMonthly(monthlyParts.nth, ($event.target as HTMLSelectElement).value)"
              >
                <option v-for="d in DAYS" :key="d.code" :value="d.code">{{ d.name }}</option>
              </select>
            </div>
            <span v-if="err('recurrence')" class="error">{{ err('recurrence') }}</span>
          </div>

          <p class="marks">
            <template v-if="form.change_status === 'none'">
              <button type="button" class="linkish danger" @click="markChange('postponed')">
                Mark as postponed
              </button>
              <button type="button" class="linkish danger" @click="markChange('cancelled')">
                Mark as cancelled
              </button>
            </template>
            <template v-else>
              <span class="flagline">Marked {{ form.change_status }}.</span>
              <button type="button" class="linkish" @click="markChange('none')">Undo</button>
              <span v-if="err('sources')" class="error">{{ err('sources') }}</span>
            </template>
          </p>
        </section>

        <!-- Where -->
        <section class="card">
          <div class="card-head"><h2>Where</h2></div>
          <div class="field">
            <span class="label"
              ><span class="name">Location</span><span class="hint">{{ locationHint }}</span></span
            >
            <div class="seg" role="group" aria-label="Location">
              <button
                v-for="s in scopes"
                :key="s.id"
                type="button"
                :aria-pressed="form.location_scope === s.id"
                :disabled="s.off"
                :title="s.off ? 'Festivals only' : undefined"
                @click="form.location_scope = s.id as Form['location_scope']"
              >
                {{ s.label }}
              </button>
            </div>
          </div>
          <div class="row">
            <label class="field">
              <span class="label"
                ><span class="name">Country</span
                ><span class="hint">from the Countries list</span></span
              >
              <select
                id="f-country_id"
                v-model="form.country_id"
                :aria-invalid="Boolean(err('country_id'))"
              >
                <option v-for="c in countries" :key="c.id" :value="c.id">{{ c.name }}</option>
              </select>
              <span v-if="err('country_id')" class="error">{{ err('country_id') }}</span>
            </label>
          </div>
          <template v-if="form.location_scope !== 'country'">
            <label class="field">
              <span class="label"
                ><span class="name">{{
                  form.location_scope === 'area' ? 'Area name' : 'Venue name'
                }}</span
                ><span class="hint">{{
                  form.location_scope === 'area' ? 'shown on the site' : ''
                }}</span></span
              >
              <input
                id="f-venue_name"
                v-model="form.venue_name"
                type="text"
                :aria-invalid="Boolean(err('venue_name'))"
                :placeholder="
                  form.location_scope === 'area' ? 'e.g. Orchard Road' : 'e.g. Tha Phae Gate'
                "
                @blur="touch('venue_name')"
              />
              <span v-if="err('venue_name')" class="error">{{ err('venue_name') }}</span>
            </label>
            <div v-if="form.location_scope === 'address'" class="row">
              <label class="field">
                <span class="label"
                  ><span class="name">Street address</span><span class="hint">if known</span></span
                >
                <input v-model="form.street" type="text" placeholder="e.g. 1 Cluny Road" />
              </label>
              <label class="field">
                <span class="label"
                  ><span class="name">Address line 2</span><span class="hint">optional</span></span
                >
                <input v-model="form.street2" type="text" placeholder="Unit, building" />
              </label>
            </div>
            <div class="row">
              <div class="field">
                <span class="label">
                  <label class="name" for="f-locality">City / town</label>
                  <span v-if="citySuggestion" class="hint">
                    suggested:
                    <button
                      type="button"
                      class="linkish"
                      @click="form.locality = citySuggestion.name"
                    >
                      {{ citySuggestion.name }} · {{ citySuggestion.count }}
                      {{ citySuggestion.count === 1 ? 'listing' : 'listings' }}
                    </button>
                  </span>
                </span>
                <input
                  id="f-locality"
                  v-model="form.locality"
                  type="text"
                  list="cities"
                  autocomplete="off"
                  :aria-invalid="Boolean(err('locality'))"
                  @blur="touch('locality')"
                />
                <span v-if="err('locality')" class="error">{{ err('locality') }}</span>
              </div>
              <label class="field">
                <span class="label"
                  ><span class="name">State / province / region</span
                  ><span class="hint">optional</span></span
                >
                <input
                  v-model="form.admin_area"
                  type="text"
                  list="regions"
                  autocomplete="off"
                  placeholder="e.g. Hokkaido"
                />
              </label>
              <label v-if="form.location_scope === 'address'" class="field narrow">
                <span class="label"
                  ><span class="name">Postal code</span><span class="hint">optional</span></span
                >
                <input v-model="form.postal_code" type="text" />
              </label>
            </div>
            <datalist id="cities">
              <option v-for="c in places.cities" :key="c.name" :value="c.name">
                {{ c.count }} {{ c.count === 1 ? 'listing' : 'listings' }}
              </option>
            </datalist>
            <datalist id="regions">
              <option v-for="c in places.regions" :key="c.name" :value="c.name">
                {{ c.count }} {{ c.count === 1 ? 'listing' : 'listings' }}
              </option>
            </datalist>

            <div class="maplink">
              <span class="maplink-text">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" />
                  <circle cx="12" cy="10" r="2.5" />
                </svg>
                <span>
                  <b>Map link</b>
                  <span class="built">{{
                    form.map_url
                      ? 'Using the link you pasted'
                      : generatedMap
                        ? `Built from the address: ${generatedMap}`
                        : 'Add the venue and city to build a map link'
                  }}</span>
                </span>
              </span>
              <span class="maplink-actions">
                <a v-if="mapHref" :href="mapHref" target="_blank" rel="noopener"
                  >Test it
                  <svg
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
                    <path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" /></svg
                ></a>
                <button
                  v-if="!showMapPaste"
                  type="button"
                  class="linkish muted"
                  @click="showMapPaste = true"
                >
                  Paste a map link instead
                </button>
                <button
                  v-else-if="form.map_url"
                  type="button"
                  class="linkish muted"
                  @click="((form.map_url = ''), (showMapPaste = false))"
                >
                  Use the built link
                </button>
              </span>
              <label v-if="showMapPaste" class="field full">
                <span class="label"
                  ><span class="name">Map link</span><span class="hint">https only</span></span
                >
                <input
                  id="f-map_url"
                  v-model="form.map_url"
                  type="text"
                  :aria-invalid="Boolean(err('map_url'))"
                  placeholder="https://maps.app.goo.gl/…"
                />
                <span v-if="err('map_url')" class="error">{{ err('map_url') }}</span>
              </label>
            </div>
            <p class="note plain">
              On the site this shows as “{{ mapShownAs }}”. It opens Google Maps, or Apple Maps on
              Apple devices. Cities and regions on the site come from these fields, so pick an
              existing spelling when one is suggested.
            </p>
          </template>
          <p v-else class="note plain">
            A whole-country festival shows as “Across {{ country?.name }}” with no map.
          </p>
        </section>

        <!-- Cost, organiser & link -->
        <section class="card">
          <div class="card-head"><h2>Cost, organiser &amp; link</h2></div>
          <div class="row">
            <label class="field grow2">
              <span class="label"
                ><span class="name">Cost</span><span class="hint">as published</span></span
              >
              <input
                id="f-cost_text"
                v-model="form.cost_text"
                type="text"
                :aria-invalid="Boolean(err('cost_text'))"
                placeholder="e.g. Free, or S$25"
                @blur="touch('cost_text')"
              />
              <span v-if="err('cost_text')" class="error">{{ err('cost_text') }}</span>
            </label>
            <label class="check free"
              ><input v-model="form.is_free" type="checkbox" /> Free to attend</label
            >
          </div>
          <label class="field">
            <span class="label"
              ><span class="name">Official page</span
              ><span class="hint">the exact event page, https only</span></span
            >
            <input
              id="f-official_url"
              v-model="form.official_url"
              type="text"
              inputmode="url"
              :aria-invalid="Boolean(err('official_url'))"
              placeholder="https://"
              @blur="touch('official_url')"
            />
            <span v-if="err('official_url')" class="error">{{ err('official_url') }}</span>
          </label>
          <label class="field">
            <span class="label"
              ><span class="name">Organiser</span
              ><span class="hint"
                >optional · shown as “Organised by …” on the listing page</span
              ></span
            >
            <input
              id="f-organiser_name"
              v-model="form.organiser_name"
              type="text"
              :aria-invalid="Boolean(err('organiser_name'))"
              placeholder="e.g. Sapporo Snow Festival Executive Committee"
            />
            <span v-if="err('organiser_name')" class="error">{{ err('organiser_name') }}</span>
          </label>
        </section>

        <!-- Picture -->
        <section class="card">
          <div class="card-head">
            <h2>Picture</h2>
            <span class="hint">optional · for the listing page</span>
          </div>
          <input
            ref="fileInput"
            class="sr"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Choose a photo"
            data-testid="picture-file"
            @change="onPick"
          />
          <div v-if="!form.image" class="pic-row">
            <button
              type="button"
              class="drop"
              :class="{ over: dragOver }"
              :disabled="!editable || pictureState === 'working'"
              @click="fileInput?.click()"
              @dragover.prevent="dragOver = true"
              @dragleave="dragOver = false"
              @drop.prevent="onDrop"
            >
              <span class="drop-icon">
                <svg
                  width="30"
                  height="30"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.6"
                  aria-hidden="true"
                >
                  <rect x="3" y="4" width="18" height="16" rx="3" />
                  <circle cx="9" cy="10" r="2" />
                  <path d="M21 16l-5-5-9 9" />
                </svg>
              </span>
              <b>{{
                pictureState === 'working' ? 'Getting the photo ready…' : 'Upload a photo'
              }}</b>
              <span class="drop-hint"
                >or drop it here · JPG, PNG or WebP · landscape, at least 1200 px wide · up to 10
                MB</span
              >
            </button>
            <div class="fallback">
              <div
                class="fallback-art"
                aria-hidden="true"
                :style="{ background: category?.bg ?? '#244B50', color: category?.ink ?? '#fff' }"
              >
                <!-- eslint-disable-next-line vue/no-v-html -->
                <svg
                  v-if="category"
                  viewBox="0 0 48 48"
                  width="100%"
                  height="110"
                  preserveAspectRatio="xMidYMid slice"
                  v-html="category.svg"
                />
              </div>
              <span class="hint"
                >Until then, the page shows the
                <b>{{ category?.label ?? 'category' }}</b> drawing.</span
              >
            </div>
          </div>
          <div v-else class="pic-set">
            <div class="pic-photo">
              <div
                class="pic-frame"
                role="slider"
                tabindex="0"
                aria-label="Focus point: drag on the photo to choose what stays in view"
                :aria-valuetext="`${form.image.focus_x}% across, ${form.image.focus_y}% down`"
                :aria-valuenow="form.image.focus_x"
                aria-valuemin="0"
                aria-valuemax="100"
                data-testid="picture-focus"
                @pointerdown="onFocusDown"
                @pointermove="onFocusMove"
                @keydown="nudgeFocus"
              >
                <img
                  :src="`/img/${form.image.key}`"
                  :alt="form.image.alt"
                  :style="{ objectPosition: `${form.image.focus_x}% ${form.image.focus_y}%` }"
                  draggable="false"
                />
                <span
                  class="focus-dot"
                  aria-hidden="true"
                  :style="{ left: form.image.focus_x + '%', top: form.image.focus_y + '%' }"
                ></span>
              </div>
              <span class="hint"
                >Drag on the photo to choose what stays in view when it is cropped.</span
              >
              <span class="pic-actions">
                <button
                  type="button"
                  class="linkish"
                  :disabled="!editable"
                  @click="fileInput?.click()"
                >
                  Replace photo
                </button>
                <button type="button" class="linkish" :disabled="!editable" @click="removePicture">
                  Remove photo
                </button>
              </span>
            </div>
            <div class="pic-fields">
              <label class="field">
                <span class="label"
                  ><span class="name">What it shows</span
                  ><span class="hint">alt text, for people who can’t see it</span></span
                >
                <input
                  id="f-image.alt"
                  v-model="form.image.alt"
                  type="text"
                  maxlength="200"
                  :aria-invalid="Boolean(pictureErr('alt'))"
                  placeholder="e.g. Ice sculptures lit up at night along the main avenue"
                />
                <span v-if="pictureErr('alt')" class="error">{{ pictureErr('alt') }}</span>
              </label>
              <label class="field">
                <span class="label"
                  ><span class="name">Credit</span
                  ><span class="hint">shown under the picture</span></span
                >
                <input
                  id="f-image.credit"
                  v-model="form.image.credit"
                  type="text"
                  maxlength="120"
                  :aria-invalid="Boolean(pictureErr('credit'))"
                  placeholder="e.g. Photo: Angie Chua"
                />
                <span v-if="pictureErr('credit')" class="error">{{ pictureErr('credit') }}</span>
              </label>
              <label class="field">
                <span class="label"><span class="name">Where the photo comes from</span></span>
                <select id="f-image.source" v-model="form.image.source">
                  <option value="own">My own photo</option>
                  <option value="licence">Free licence</option>
                  <option value="permission">Organiser’s permission</option>
                </select>
              </label>
              <label v-if="form.image.source !== 'own'" class="field">
                <span class="label"
                  ><span class="name">{{
                    form.image.source === 'licence'
                      ? 'Licence and link'
                      : 'Who gave permission, and when'
                  }}</span></span
                >
                <input
                  id="f-image.source_note"
                  v-model="form.image.source_note"
                  type="text"
                  maxlength="300"
                  :aria-invalid="Boolean(pictureErr('source_note'))"
                  :placeholder="
                    form.image.source === 'licence'
                      ? 'e.g. CC BY 4.0, https://creativecommons.org/licenses/by/4.0/'
                      : 'e.g. Written permission from the press office, 3 Nov 2026'
                  "
                />
                <span v-if="pictureErr('source_note')" class="error">{{
                  pictureErr('source_note')
                }}</span>
              </label>
              <span class="hint"
                >A photo is saved once it has alt text and a credit
                {{ form.image.source !== 'own' ? 'and its source' : '' }}.</span
              >
            </div>
          </div>
          <span v-if="pictureMessage" class="error" role="alert">{{ pictureMessage }}</span>
          <span class="note-box"
            >Only use your own photo, one with a free licence, or one the organiser has given
            written permission for. Never copy a picture from the organiser’s site or social
            media.</span
          >
        </section>

        <!-- Sources -->
        <section class="card">
          <div class="card-head">
            <h2>Sources</h2>
            <span class="hint">at least one, checked within the last 60 days, to publish</span>
          </div>
          <div id="f-sources" class="table-wrap" tabindex="-1">
            <table v-if="form.sources.length">
              <thead>
                <tr>
                  <th scope="col">Source</th>
                  <th scope="col">Used for</th>
                  <th scope="col">Last checked</th>
                  <th scope="col" class="center">Primary</th>
                  <th scope="col"><span class="sr">Remove</span></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(s, i) in form.sources" :key="i">
                  <td>
                    <input
                      v-model="s.url"
                      type="text"
                      inputmode="url"
                      :aria-label="`Source ${i + 1} link`"
                      :aria-invalid="Boolean(sourceErr(i))"
                      placeholder="https://"
                    />
                    <span v-if="sourceErr(i)" class="error">{{ sourceErr(i) }}</span>
                    <span v-else-if="s.url" class="domain">{{ domainOf(s.url) }}</span>
                  </td>
                  <td>
                    <input
                      v-model="s.note"
                      type="text"
                      :aria-label="`Source ${i + 1}: used for`"
                      placeholder="dates, venue"
                    />
                  </td>
                  <td class="when">
                    <input
                      v-model="s.last_checked"
                      type="date"
                      :aria-label="`Source ${i + 1}: last checked`"
                    />
                    <span class="checked"
                      >{{ lastChecked(s.last_checked)
                      }}<button
                        v-if="s.last_checked !== todayLocal"
                        type="button"
                        class="linkish"
                        @click="s.last_checked = todayLocal"
                      >
                        Checked today
                      </button></span
                    >
                  </td>
                  <td class="center">
                    <input
                      type="radio"
                      name="primary"
                      :checked="s.is_primary"
                      aria-label="Primary source"
                      @change="makePrimary(i)"
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      class="icon-btn"
                      :aria-label="`Remove source ${i + 1}`"
                      @click="removeSource(i)"
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
            <span v-if="err('sources')" class="error">{{ err('sources') }}</span>
          </div>
          <button type="button" class="add" @click="addSource">+ Add source</button>
        </section>
      </fieldset>

      <aside class="side">
        <section v-if="isDraft || toFix > 0" class="card small">
          <h2>Before you publish</h2>
          <ul class="checks">
            <li v-for="c in checks" :key="c.id" :class="{ bad: !c.ok }">
              <span class="mark" aria-hidden="true">{{ c.ok ? '✓' : '!' }}</span>
              <span class="what"
                >{{ checkLabel(c)
                }}<span class="sr">{{ c.ok ? ', done' : ', needs fixing' }}</span></span
              >
              <button
                v-if="!c.ok && c.field"
                type="button"
                class="fix"
                @click="focusField(c.field)"
              >
                Fix
              </button>
            </li>
            <li :class="{ warn: duplicates.length > 0 }">
              <span class="mark" aria-hidden="true">{{ duplicates.length ? '!' : '–' }}</span>
              <span class="what">
                <template v-if="duplicates.length"
                  >Possible duplicate:
                  <template v-for="(d, i) in duplicates" :key="d.id"
                    ><a :href="`/admin/listings/${d.id}`">{{ d.name }}</a
                    ><template v-if="i < duplicates.length - 1">, </template></template
                  >
                  <span class="sr"> ({{ dupNames }})</span>
                </template>
                <template v-else>No duplicates found</template>
              </span>
            </li>
          </ul>
          <p class="foot">
            Publishing is blocked until every “!” is fixed. Errors also show next to each field.
          </p>
        </section>

        <section class="card small">
          <h2>Preview</h2>
          <div class="pv">
            <span
              class="tile"
              :style="{ background: category?.bg ?? '#244B50', color: category?.ink ?? '#fff' }"
              role="img"
              :aria-label="`${preview.tile.top} ${preview.tile.bottom}`"
            >
              <svg
                v-if="category"
                viewBox="0 0 48 48"
                width="64"
                height="64"
                class="art"
                aria-hidden="true"
                v-html="category.svg"
              ></svg>
              <span class="tile-text">
                <span :class="preview.tile.big ? 'big' : 'mid'">{{ preview.tile.top }}</span>
                <span v-if="preview.tile.bottom" class="sm">{{ preview.tile.bottom }}</span>
              </span>
            </span>
            <div class="pv-body">
              <span class="pv-type">{{ preview.type }}</span>
              <span class="pv-name" :class="{ untitled: !preview.name }">{{
                preview.name || PLACEHOLDER_NAME
              }}</span>
              <span v-if="preview.during" class="chip">During {{ preview.during }}</span>
              <span v-if="preview.flag" class="chip">{{ preview.flag }}</span>
              <span v-if="preview.oneLine" class="pv-line">{{ preview.oneLine }}</span>
              <span v-else class="pv-line missing">Add a one-line description</span>
              <span class="pv-facts">
                {{ preview.facts.join(' · ')
                }}<template v-if="preview.place"> · {{ preview.place }}</template>
                <span v-if="preview.hasMap" class="map"> Map ↗</span
                ><template v-if="preview.cost"> · {{ preview.cost }}</template>
              </span>
              <span class="pv-official"
                >Official site ↗<span v-if="preview.domain" class="from">
                  · From {{ preview.domain }}</span
                ></span
              >
            </div>
          </div>
          <p class="foot">Exactly as visitors see it. Updates as you type.</p>
        </section>

        <section v-if="!isNew && status !== 'archived'" class="card small" data-card="page">
          <h2>Listing page</h2>
          <p class="foot">
            <b data-page-kind>{{
              dedicated === 'published' ? 'Dedicated page' : 'Automatic page'
            }}</b>
            <span v-if="dedicated === 'draft'"> · dedicated page is a draft</span>
          </p>
          <p v-if="publicPath" class="foot">vivafolia.com{{ publicPath }}</p>
          <div class="serp">
            <span class="serp-t">{{ pageTitle }}</span>
            <span class="serp-d">{{ form.one_line }}</span>
          </div>
          <span class="report-actions">
            <a
              v-if="publicPath"
              class="btn small-btn"
              :href="publicPath"
              target="_blank"
              rel="noopener"
              >View page</a
            >
            <button
              type="button"
              class="btn small-btn"
              :disabled="dedicatedBusy"
              data-dedicated
              @click="startDedicated"
            >
              {{
                dedicated === 'none' || !dedicated ? 'Make a dedicated page' : 'Edit dedicated page'
              }}
            </button>
          </span>
          <p v-if="dedicatedError" class="foot" role="alert">{{ dedicatedError }}</p>
        </section>

        <ListingStatsCards v-if="stats && !isNew" :stats="stats" />

        <section v-if="!isNew && status !== 'archived'" class="card small" data-card="report">
          <h2>Organiser report</h2>
          <p class="foot">
            A page showing these numbers, made for the organiser. Send it with your “Is this yours?”
            email.
          </p>
          <span class="report-actions">
            <button
              type="button"
              class="btn small-btn"
              :disabled="isDraft || reportBusy"
              @click="copyReport"
            >
              Copy report link
            </button>
            <button
              type="button"
              class="linkish"
              :disabled="isDraft || reportBusy"
              @click="previewReport"
            >
              Preview ↗
            </button>
          </span>
          <p class="foot" aria-live="polite" data-report-note>
            {{
              reportNote ||
              (isDraft
                ? 'Publish the listing first. The report shows the live listing.'
                : 'Private link, no login needed. Expires after 30 days.')
            }}
          </p>
        </section>

        <section v-if="form.kind === 'festival' && !isNew" class="card small">
          <h2>Events during this festival · {{ eventList.length }}</h2>
          <ul v-if="eventList.length" class="events">
            <li v-for="e in eventList" :key="e.id">
              <span class="ev-text">
                <a :href="`/admin/listings/${e.id}`">{{ e.name }}</a>
                <span class="ev-meta">{{ eventMeta(e) }}</span>
              </span>
              <span v-if="e.recheck_reason" class="ev-pill" :title="e.recheck_reason"
                >Re-check</span
              >
            </li>
          </ul>
          <template
            v-if="
              carryOver && (readyToCarry.length || carryOver.items.some((i) => i.state !== 'ready'))
            "
          >
            <h3 class="carry-title">From the {{ carryOver.fromYear }} edition</h3>
            <ul class="events">
              <li v-for="i in carryOver.items" :key="i.id">
                <span class="ev-text">
                  <a :href="`/admin/listings/${i.id}`">{{ i.name }}</a>
                  <span class="ev-meta">{{ i.note }}</span>
                </span>
                <button
                  v-if="i.state === 'ready'"
                  type="button"
                  class="linkish"
                  :disabled="busy !== ''"
                  @click="carryOverEvents([i.id])"
                >
                  Carry over
                </button>
              </li>
            </ul>
            <button
              v-if="readyToCarry.length > 1"
              type="button"
              class="linkish"
              :disabled="busy !== ''"
              @click="carryOverEvents(null)"
            >
              Carry over all {{ readyToCarry.length }}
            </button>
          </template>
          <button
            v-if="editable"
            type="button"
            class="add-event"
            :disabled="busy !== ''"
            @click="addEvent"
          >
            + Add event during this festival
          </button>
          <p class="hint">
            New events start with this festival, {{ country?.name ?? 'the country' }} and the place
            filled in. Each one is its own listing, sorted by date like everything else.
          </p>
        </section>

        <section v-if="pastEditions.length" id="past-editions" class="card small">
          <h2>Past editions</h2>
          <ul class="past">
            <li v-for="e in pastEditions" :key="e.id">
              <a :href="`/admin/listings/${e.id}`"
                ><b>{{ e.year }}</b></a
              >
              <span v-if="e.start_date"> · {{ formatDateShort(e.start_date, e.end_date) }}</span>
            </li>
          </ul>
          <p class="hint">Shown on the public page as “Past dates”.</p>
        </section>

        <section v-if="activity.length" class="card small">
          <h2>Activity</h2>
          <ul class="activity">
            <li v-for="(a, i) in activity" :key="i">
              <span>{{ a.text }}</span><span class="who"
                >{{ a.who }} ·
                {{
                  new Date(a.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
                }}</span
              >
            </li>
          </ul>
        </section>

        <section v-if="status !== 'archived'" class="card small">
          <h2>Remove</h2>
          <p class="foot">
            Archive hides it from the site but keeps its history. Use it for removal requests.
          </p>
          <span class="remove">
            <button type="button" class="btn small-btn" :disabled="busy !== ''" @click="archive">
              Archive
            </button>
            <button
              v-if="status === 'draft'"
              type="button"
              class="linkish danger"
              :disabled="busy !== ''"
              @click="remove"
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
                <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
              </svg>
              Delete draft only
            </button>
          </span>
        </section>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.editor {
  display: flex;
  flex-direction: column;
  gap: 22px;
  font-size: 15px;
  color: var(--foreground);
}
.crumbs {
  font-size: 14px;
  color: var(--muted-foreground);
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.crumbs a {
  color: var(--secondary);
  text-decoration: none;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
}
.head-text {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.kicker {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}
.eyebrow {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted-foreground);
}
.status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--muted-foreground);
}
.status.published {
  color: var(--secondary);
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  border: 1.5px solid var(--muted-foreground);
  box-sizing: border-box;
}
.status.published .dot {
  background: var(--secondary);
  border-color: var(--secondary);
}
h1 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: 32px;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}
h1.untitled,
.untitled {
  color: var(--muted-foreground);
}
.saved {
  font-size: 13px;
  color: var(--muted-foreground);
}
.saved.bad {
  color: var(--accent-text);
  font-weight: 600;
}
.actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.btn {
  font: inherit;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--input);
  background: var(--background);
  border-radius: 12px;
  padding: 10px 14px;
  font-weight: 600;
  font-size: 14px;
  color: var(--foreground);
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
.btn.primary:disabled {
  background: var(--secondary-tint);
  color: var(--muted-foreground);
  opacity: 1;
}
.small-btn {
  border-radius: 10px;
  padding: 9px 14px;
}
.editions {
  display: flex;
  gap: 14px;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
}
.tabs {
  display: flex;
  gap: 2px;
  background: var(--muted);
  border-radius: 12px;
  padding: 4px;
}
.tabs a {
  display: flex;
  flex-direction: column;
  border-radius: 10px;
  padding: 7px 16px;
  color: var(--muted-foreground);
  text-decoration: none;
}
.tabs a .yr {
  font-weight: 700;
}
.tabs a .st {
  font-size: 12px;
}
.tabs a[aria-selected='true'] {
  background: var(--background);
  color: var(--foreground);
  box-shadow:
    0 1px 0 rgba(56, 50, 56, 0.06),
    0 6px 16px -10px rgba(56, 50, 56, 0.35);
}
.permanent {
  font-size: 13px;
  color: var(--muted-foreground);
}
.permanent b {
  color: var(--foreground);
  overflow-wrap: anywhere;
}
.card.small p.hint {
  margin: 0;
  text-align: left;
}
.events {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}
.events li {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  align-items: center;
  padding: 10px 0;
  border-top: 1px solid var(--border);
}
.ev-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.ev-text a {
  font-weight: 600;
  color: var(--foreground);
  text-decoration: none;
  overflow-wrap: anywhere;
}
.ev-meta {
  font-size: 12px;
  color: var(--secondary);
}
.ev-pill {
  font-size: 12px;
  font-weight: 700;
  color: #a84b3a;
  background: #fae8e2;
  border-radius: 999px;
  padding: 3px 9px;
  white-space: nowrap;
}
.carry-title {
  margin: 6px 0 0;
  font-size: 13px;
  font-weight: 700;
}
.add-event {
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  color: var(--secondary);
  background: none;
  border: 0;
  padding: 0;
  text-align: left;
  cursor: pointer;
}
.past {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.past a {
  color: var(--foreground);
}
.recheck {
  display: flex;
  gap: 14px;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  background: #fae8e2;
  border-radius: 14px;
  padding: 14px 18px;
}
.recheck-text {
  display: flex;
  gap: 12px;
  align-items: center;
  color: #a95041;
}
.recheck-words {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.recheck-words span {
  font-size: 13px;
  color: var(--foreground);
}
.recheck-actions {
  display: flex;
  gap: 10px;
}
.recheck-open {
  display: flex;
  align-items: center;
  gap: 6px;
  border: 1px solid rgba(217, 93, 69, 0.32);
  background: #fffefc;
  border-radius: 10px;
  padding: 9px 12px;
  font-size: 14px;
  font-weight: 600;
  color: var(--foreground);
  text-decoration: none;
}
.recheck-done {
  font: inherit;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 6px;
  border: 0;
  background: var(--accent-strong);
  color: #fffefc;
  border-radius: 10px;
  padding: 9px 14px;
  font-size: 14px;
  font-weight: 700;
}
.recheck-done:disabled {
  opacity: 0.6;
  cursor: default;
}
.notice.good {
  background: #e5eceb;
  color: #1f4d49;
}
.card.first {
  background: #e5eceb;
  border-color: transparent;
}
.urlbox {
  display: flex;
  align-items: center;
  gap: 8px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 10px 14px;
  min-width: 0;
}
.url {
  overflow-wrap: anywhere;
  font-weight: 600;
}
.ticks {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.tick {
  display: inline-block;
  width: 18px;
  height: 18px;
  margin-right: 8px;
  border-radius: 50%;
  background: #2f7f78;
  color: #fff;
  font-size: 11px;
  line-height: 18px;
  text-align: center;
}
.notice {
  margin: 0;
  background: var(--accent-tint);
  color: var(--accent-ink);
  border-radius: 14px;
  padding: 12px 18px;
  font-weight: 600;
}
.cols {
  display: flex;
  gap: 22px;
  flex-wrap: wrap;
  align-items: flex-start;
}
.main {
  flex: 999 1 560px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 18px;
  border: 0;
  padding: 0;
  margin: 0;
}
.side {
  flex: 1 1 300px;
  max-width: 360px;
  min-width: 280px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.card {
  border: 1px solid var(--border);
  border-radius: 18px;
  padding: 20px 22px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.card.small {
  padding: 18px 20px;
  gap: 10px;
}
.card-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 10px;
}
h2 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 500;
  font-size: 20px;
}
.card.small h2 {
  font-size: 18px;
}
.serp {
  display: flex;
  flex-direction: column;
  gap: 2px;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 10px 12px;
}
.serp-t {
  font-size: 15px;
  color: #1a0dab;
}
.serp-d {
  font-size: 12px;
  color: var(--muted-foreground);
}
.report-actions {
  display: flex;
  gap: 14px;
  align-items: center;
  flex-wrap: wrap;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.row > .field {
  flex: 1 1 200px;
}
.row > .field.grow2 {
  flex: 2 1 280px;
}
.row > .field.grow1 {
  flex: 1 1 200px;
}
.maplink > .field.full {
  flex: 1 1 100%;
}
.row > .field.narrow {
  flex: 0 1 140px;
}
.row {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  align-items: flex-start;
}
.row.times {
  align-items: flex-end;
}
.label {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  align-items: baseline;
}
.name {
  font-size: 13px;
  font-weight: 700;
}
.hint {
  font-size: 12px;
  color: var(--muted-foreground);
  text-align: right;
}
input[type='text'],
input[type='number'],
input[type='date'],
input[type='time'],
select,
textarea {
  font: inherit;
  font-size: 15px;
  color: var(--foreground);
  background: var(--background);
  border: 1px solid var(--input);
  border-radius: 10px;
  padding: 11px 12px;
  min-width: 0;
  width: 100%;
  box-sizing: border-box;
}
textarea {
  resize: vertical;
}
input:focus-visible,
select:focus-visible,
textarea:focus-visible,
button:focus-visible,
a:focus-visible,
.cats:focus-visible,
.seg:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: 2px;
}
[aria-invalid='true'] {
  border-color: var(--accent);
  border-width: 2px;
  padding: 10px 11px;
}
.error {
  font-size: 13px;
  color: var(--accent-text);
}
.seg {
  align-self: flex-start;
  display: flex;
  gap: 2px;
  background: var(--muted);
  border-radius: 10px;
  padding: 3px;
  max-width: 100%;
}
.seg.wide {
  flex-wrap: wrap;
}
.seg button {
  font: inherit;
  cursor: pointer;
  border: 0;
  border-radius: 8px;
  padding: 8px 14px;
  font-size: 14px;
  background: none;
  color: var(--muted-foreground);
}
.seg button[aria-pressed='true'] {
  background: var(--background);
  color: var(--foreground);
  font-weight: 700;
  box-shadow: 0 6px 16px -10px rgba(56, 50, 56, 0.35);
}
.seg button:disabled {
  cursor: not-allowed;
  opacity: 0.4;
}
.cats {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.cat {
  font: inherit;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  border: 2px solid transparent;
  background: none;
  border-radius: 12px;
  padding: 3px;
}
.cat[aria-pressed='true'] {
  border-color: var(--foreground);
}
.cat[aria-pressed='true'] .cat-name {
  font-weight: 700;
}
.swatch {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  overflow: hidden;
}
.swatch svg {
  width: 32px;
  height: 32px;
}
.cat-name {
  font-size: 11px;
  color: var(--foreground);
}
.check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
}
.check.free {
  flex: 1 1 160px;
  padding-top: 24px;
}
.note {
  margin: 0;
  display: flex;
  gap: 10px;
  align-items: flex-start;
  background: var(--secondary-tint);
  border-radius: 12px;
  padding: 14px 16px;
  font-size: 14px;
  line-height: 1.5;
}
.note svg {
  flex: none;
  margin-top: 2px;
}
.note.plain {
  background: none;
  padding: 0;
  font-size: 13px;
  color: var(--muted-foreground);
}
.marks {
  margin: 0;
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  align-items: center;
  font-size: 14px;
}
.flagline {
  font-weight: 700;
  color: var(--accent-text);
}
.linkish {
  font: inherit;
  cursor: pointer;
  background: none;
  border: 0;
  padding: 0;
  font-weight: 600;
  color: var(--secondary);
  text-decoration: none;
}
.linkish:hover {
  text-decoration: underline;
}
.linkish.danger {
  color: var(--accent-text);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 9px 4px;
}
.linkish.muted {
  color: var(--muted-foreground);
  font-size: 13px;
}
.days {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 4px;
}
.days button {
  font: inherit;
  cursor: pointer;
  border: 1px solid var(--input);
  background: var(--background);
  border-radius: 999px;
  padding: 6px 12px;
  font-size: 13px;
}
.days button[aria-pressed='true'] {
  background: var(--foreground);
  border-color: var(--foreground);
  color: var(--background);
  font-weight: 700;
}
.pic-row {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  align-items: stretch;
}
.drop {
  font-family: inherit;
  cursor: pointer;
  flex: 2 1 280px;
  min-height: 150px;
  border: 2px dashed var(--border-strong, var(--border));
  border-radius: 14px;
  background: var(--background, #fffefc);
  color: var(--muted-foreground);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 16px;
  text-align: center;
}
.drop.over {
  border-color: var(--primary);
}
.drop b {
  font-weight: 700;
  color: var(--foreground);
  font-size: 15px;
}
.drop-icon {
  color: var(--primary);
}
.drop-hint {
  font-size: 13px;
}
.fallback {
  flex: 1 1 180px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.fallback-art {
  height: 110px;
  border-radius: 12px;
  overflow: hidden;
}
.pic-set {
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  align-items: flex-start;
}
.pic-photo {
  flex: 1 1 280px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.pic-frame {
  position: relative;
  aspect-ratio: 16 / 9;
  border-radius: 12px;
  overflow: hidden;
  cursor: crosshair;
  touch-action: none;
  background: var(--secondary-tint);
}
.pic-frame img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  user-select: none;
}
.focus-dot {
  position: absolute;
  width: 22px;
  height: 22px;
  margin: -11px 0 0 -11px;
  border-radius: 50%;
  border: 3px solid #fff;
  box-shadow: 0 0 0 1.5px rgba(0, 0, 0, 0.5);
  pointer-events: none;
}
.pic-actions {
  display: flex;
  gap: 16px;
}
.pic-fields {
  flex: 1 1 260px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}
.note-box {
  font-size: 13px;
  color: var(--muted-foreground);
  background: var(--secondary-tint);
  border-radius: 10px;
  padding: 10px 12px;
  line-height: 1.5;
}
.add {
  font: inherit;
  cursor: pointer;
  align-self: flex-start;
  background: none;
  border: 0;
  padding: 4px 0;
  font-weight: 600;
  font-size: 14px;
  color: var(--secondary);
}
.icon-btn {
  font: inherit;
  cursor: pointer;
  background: none;
  border: 0;
  padding: 10px;
  color: var(--muted-foreground);
}
.icon-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}
.maplink {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 14px;
  justify-content: space-between;
  align-items: center;
  background: var(--secondary-tint);
  border-radius: 12px;
  padding: 14px 16px;
}
.maplink-text {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  min-width: 0;
  flex: 1 1 260px;
  font-size: 14px;
}
.maplink-text > span {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.built {
  font-size: 12px;
  color: var(--muted-foreground);
  overflow-wrap: anywhere;
}
.maplink-actions {
  display: flex;
  gap: 14px;
  align-items: center;
}
.maplink-actions a {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  font-size: 14px;
  font-weight: 600;
  color: var(--secondary);
  text-decoration: none;
}
.table-wrap {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
  min-width: 560px;
}
th {
  text-align: left;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--muted-foreground);
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
}
td {
  padding: 10px;
  border-bottom: 1px solid var(--border);
  vertical-align: top;
}
td input[type='text'],
td input[type='number'],
td input[type='date'] {
  padding: 8px 10px;
  font-size: 14px;
}
td .domain,
td .checked {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  color: var(--muted-foreground);
}
td .checked {
  display: flex;
  gap: 8px;
  align-items: baseline;
  white-space: nowrap;
}
.center {
  text-align: center;
}
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.checks {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 14px;
}
.checks li {
  display: flex;
  gap: 10px;
  align-items: baseline;
}
.checks .mark {
  width: 16px;
  flex: none;
  text-align: center;
  font-weight: 700;
  color: var(--secondary);
}
.checks li.bad .mark,
.checks li.warn .mark {
  color: var(--accent-text);
}
.checks .what {
  flex: 1;
  min-width: 0;
}
.checks .what a {
  color: var(--secondary);
  font-weight: 600;
}
.fix {
  font: inherit;
  cursor: pointer;
  background: none;
  border: 0;
  padding: 0;
  font-size: 13px;
  font-weight: 700;
  color: var(--secondary);
}
.foot {
  margin: 0;
  font-size: 12px;
  color: var(--muted-foreground);
}
.pv {
  display: flex;
  gap: 14px;
  align-items: flex-start;
}
.tile {
  position: relative;
  width: 64px;
  height: 64px;
  flex: none;
  border-radius: 16px;
  overflow: hidden;
}
.tile .art {
  position: absolute;
  inset: 0;
  opacity: 0.35;
}
.tile-text {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.tile .big {
  font-family: var(--font-display);
  font-size: 24px;
  line-height: 1;
  font-weight: 600;
}
.tile .mid {
  font-family: var(--font-display);
  font-size: 18px;
  line-height: 1;
  font-weight: 600;
}
.tile .sm {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.14em;
}
.pv-body {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}
.pv-type {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted-foreground);
}
.pv-name {
  font-family: var(--font-display);
  font-size: 19px;
  line-height: 1.2;
  overflow-wrap: anywhere;
}
.chip {
  align-self: flex-start;
  background: var(--accent-tint);
  color: var(--accent-ink);
  border-radius: 999px;
  padding: 3px 9px;
  font-size: 11px;
  font-weight: 600;
}
.pv-line {
  font-size: 13px;
  line-height: 1.5;
  color: var(--muted-foreground);
}
.pv-line.missing {
  color: var(--accent-text);
}
.pv-facts {
  font-size: 12px;
}
.pv-facts .map {
  color: var(--secondary);
  font-weight: 600;
}
.pv-official {
  font-size: 12px;
  font-weight: 700;
  color: var(--muted-foreground);
}
.pv-official .from {
  font-weight: 400;
}
.activity {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  font-size: 13px;
}
.activity li {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.activity .who {
  color: var(--muted-foreground);
}
.remove {
  display: flex;
  gap: 10px;
  align-items: center;
}
@media (max-width: 900px) {
  .side {
    max-width: none;
    flex-basis: 100%;
  }
}
</style>
