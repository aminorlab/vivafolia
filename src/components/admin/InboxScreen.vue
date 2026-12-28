<script setup lang="ts">
// The Inbox (prototype/admin/inbox.html, ADMIN.md §7): two panes. Left, the messages for the tab you are on; right, the
// one you picked, with what to check and the few things you can do about it. Everything is read and changed through
// /api/admin/inbox, which writes an audit entry for every change.
import { computed, onMounted, ref } from 'vue';
import type { Detail, InboxList, ListItem } from '../../lib/admin/inbox';
import type { MessageStatus } from '../../lib/admin/inbox-rules';

const TABS: { id: MessageStatus; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'done', label: 'Done' },
  { id: 'rejected', label: 'Rejected' },
];

const tab = ref<MessageStatus>('new');
const q = ref('');
const list = ref<InboxList | null>(null);
const selected = ref<number | null>(null);
const detail = ref<Detail | null>(null);
const loading = ref(true);
const problem = ref('');
const busy = ref(false);
const flash = ref('');

// The reply box and the note.
const replyText = ref('');
const replySubject = ref('');
const note = ref('');
const copied = ref(false);

// ── Loading ────────────────────────────────────────────────────────────────────────────────────────────────────────
async function api<T>(
  url: string,
  init?: Parameters<typeof fetch>[1],
): Promise<{ ok: boolean; status: number; body: T & { error?: string } }> {
  const res = await fetch(url, init);
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, status: res.status, body };
}

// Same rule for the list: a slow answer for an older search never replaces a newer one.
let listRun = 0;
async function loadList() {
  const run = ++listRun;
  const params = new URLSearchParams({ status: tab.value });
  if (q.value.trim()) params.set('q', q.value.trim());
  const r = await api<InboxList>(`/api/admin/inbox?${params}`);
  if (run !== listRun) return;
  if (!r.ok) {
    problem.value = r.body.error ?? 'The Inbox didn’t load.';
    return;
  }
  list.value = r.body;
}

// Only the newest request may fill the right pane, so a slow answer for an earlier pick never replaces a later one.
let detailRun = 0;
async function loadDetail(id: number) {
  const run = ++detailRun;
  const r = await api<{ message: Detail }>(`/api/admin/inbox/${id}`);
  if (run !== detailRun) return;
  if (!r.ok) {
    problem.value = r.body.error ?? 'That message didn’t load.';
    return;
  }
  // Opening the same message again keeps what is being typed; a different message starts clean.
  const same = detail.value?.id === r.body.message.id;
  detail.value = r.body.message;
  if (!same) {
    note.value = r.body.message.note;
    replyText.value = '';
    replySubject.value = '';
    copied.value = false;
  }
}

async function select(id: number) {
  selected.value = id;
  history.replaceState(null, '', `/admin/inbox?id=${id}`);
  await loadDetail(id);
}

async function pickTab(t: MessageStatus) {
  tab.value = t;
  await loadList();
  const first = list.value?.messages[0];
  if (first) await select(first.id);
  else {
    selected.value = null;
    detail.value = null;
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined;
function searching() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadList, 250);
}

onMounted(async () => {
  const wanted = Number(new URLSearchParams(location.search).get('id'));
  if (wanted) {
    await loadDetail(wanted);
    if (detail.value) {
      selected.value = wanted;
      tab.value = detail.value.status;
    }
  }
  await loadList();
  // Open the first message, unless the person has already picked one while the list was loading.
  if (!detail.value && selected.value === null) {
    const first = list.value?.messages[0];
    if (first) await select(first.id);
  }
  loading.value = false;
});

// ── Doing things ───────────────────────────────────────────────────────────────────────────────────────────────────
async function act(
  payload: Record<string, unknown>,
  done: string,
  after?: () => void,
): Promise<boolean> {
  if (!selected.value || busy.value) return false;
  busy.value = true;
  problem.value = '';
  flash.value = '';
  try {
    const r = await api<{ listingId?: string }>(`/api/admin/inbox/${selected.value}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!r.ok) {
      problem.value = r.body.error ?? 'That didn’t work.';
      return false;
    }
    flash.value = done;
    after?.();
    await Promise.all([loadList(), loadDetail(selected.value)]);
    return true;
  } finally {
    busy.value = false;
  }
}

async function setStatus(status: MessageStatus, done: string) {
  const ok = await act({ action: 'status', status }, done);
  if (ok && detail.value && tab.value !== status) {
    tab.value = status;
    await loadList();
  }
}

async function saveNote() {
  if (!detail.value || note.value.trim() === detail.value.note.trim()) return;
  const keep = replyText.value;
  await act({ action: 'note', note: note.value }, 'Note saved.');
  replyText.value = keep;
}

async function approve() {
  if (!detail.value?.listing) return;
  if (
    !confirm(
      `Approve this claim? ${detail.value.listing.name} will show “Details confirmed by the organiser”.`,
    )
  )
    return;
  await act(
    { action: 'approve_claim' },
    'Claim approved. The listing now shows “Details confirmed by the organiser”.',
  );
}

async function createDraft() {
  if (!selected.value) return;
  const ok = await act({ action: 'create_draft' }, 'Draft created.');
  if (ok && detail.value?.draftListingId)
    location.href = `/admin/listings/${detail.value.draftListingId}`;
}

async function listingAction(what: 'archive' | 'restore') {
  const l = detail.value?.listing;
  if (!l || busy.value) return;
  if (
    what === 'archive' &&
    !confirm(`Archive ${l.name}? It comes off the site straight away. You can restore it later.`)
  )
    return;
  busy.value = true;
  problem.value = '';
  try {
    const r = await api<object>(`/api/admin/listings/${l.id}/${what}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (!r.ok) {
      problem.value = r.body.error ?? 'That didn’t work.';
      return;
    }
    flash.value =
      what === 'archive' ? 'Listing archived: it’s off the site.' : 'Listing restored as a draft.';
    if (selected.value) await loadDetail(selected.value);
  } finally {
    busy.value = false;
  }
}

function useSaved(s: Detail['saved'][number]) {
  replyText.value = s.body;
  replySubject.value = s.subject;
  copied.value = false;
}
async function askForProof() {
  const proof = detail.value?.saved.find((s) => s.id === 'proof');
  if (proof) useSaved(proof);
  if (detail.value?.status === 'new')
    await setStatus(
      'in_progress',
      'Moved to In progress. The reply is ready below: edit it, then send.',
    );
}

async function sendReply() {
  const ok = await act(
    { action: 'reply', body: replyText.value, subject: replySubject.value },
    'Reply sent.',
  );
  if (ok) replyText.value = '';
}
async function copyReply() {
  try {
    await navigator.clipboard.writeText(replyText.value);
    copied.value = true;
  } catch {
    problem.value = 'Your browser wouldn’t copy it. Select the text and copy it yourself.';
  }
}

// ── Showing things ─────────────────────────────────────────────────────────────────────────────────────────────────
const TYPE_COLOURS: Record<string, [string, string]> = {
  correct: ['#E5ECEB', '#244B50'],
  suggest: ['#F8EBDD', '#383238'],
  claim: ['#244B50', '#FFFEFC'],
  remove: ['#FAE8E2', '#A95041'],
  early: ['#F3BA96', '#244B50'],
};
const pill = (type: string) => ({
  background: TYPE_COLOURS[type]![0],
  color: TYPE_COLOURS[type]![1],
});

const SG = 'Asia/Singapore';
const when = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: SG,
  }).format(new Date(iso));
const day = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: SG }).format(
    new Date(iso),
  );
const dueText = (date: string) =>
  new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));

function ago(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} minutes ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return day(iso);
}

const statusLine = computed(() => {
  const d = detail.value;
  if (!d) return '';
  if (d.status === 'done' || d.status === 'rejected') {
    return `${d.statusLabel} · ${day(d.handled_at ?? d.created_at)}`;
  }
  return `${d.statusLabel} · received ${ago(d.created_at)}`;
});

const finished = computed(
  () => detail.value?.status === 'done' || detail.value?.status === 'rejected',
);
const canReply = computed(() => !!detail.value?.email && detail.value.type !== 'early');
const firstName = computed(() => (detail.value?.name ?? '').trim().split(/\s+/)[0] || 'them');
const earlyLine = computed(
  () => list.value?.tally.features.map((f) => `${f.label} ${f.count}`).join(' · ') ?? '',
);
const items = computed<ListItem[]>(() => list.value?.messages ?? []);
const wrongRows = computed(() => {
  const d = detail.value;
  const wrong = Array.isArray(d?.details.wrong) ? (d!.details.wrong as string[]) : [];
  return wrong.map((field) => ({ field, now: d?.listing?.now[field] ?? '' }));
});
</script>

<template>
  <div class="inbox">
    <div class="top">
      <div class="heading">
        <h1>Inbox</h1>
        <span class="sub"
          >Suggestions, corrections, removal requests and claims from the site and organiser
          reports. Removals: reply within {{ list?.removalDays ?? 2 }} working days.</span
        >
      </div>
      <div role="tablist" class="tabs" aria-label="Status">
        <button
          v-for="t in TABS"
          :key="t.id"
          type="button"
          role="tab"
          :aria-selected="tab === t.id"
          :class="{ on: tab === t.id }"
          @click="pickTab(t.id)"
        >
          {{ t.label }} <span>{{ list?.counts[t.id] ?? 0 }}</span>
        </button>
      </div>
    </div>

    <div v-if="list && list.tally.people > 0" class="tally">
      <div>
        <b>Early access</b>
        <span class="people"
          >{{ list.tally.people }}
          {{ list.tally.people === 1 ? 'person wants' : 'people want' }} organiser tools</span
        >
        <span class="feats">{{ earlyLine }}</span>
      </div>
      <a class="dl" href="/api/admin/inbox/early.csv" download>Download the list (CSV)</a>
    </div>

    <p v-if="problem && !detail" class="problem" role="alert">{{ problem }}</p>

    <div class="panes">
      <div class="left">
        <div class="search">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input
            v-model="q"
            type="search"
            placeholder="Search messages"
            aria-label="Search messages"
            @input="searching"
          />
        </div>
        <ul v-if="items.length" aria-label="Messages">
          <li v-for="m in items" :key="m.id">
            <button
              type="button"
              :aria-current="m.id === selected ? 'true' : undefined"
              :class="{ cur: m.id === selected }"
              @click="select(m.id)"
            >
              <span class="row1">
                <span class="tpill" :style="pill(m.type)">{{ m.typeLabel }}</span>
                <span class="when">{{ ago(m.created_at) }}</span>
              </span>
              <span class="title">{{ m.title }}</span>
              <span class="who">{{ m.who }}</span>
              <span v-if="m.due" class="due" :class="{ late: m.due.overdue }">
                {{ m.due.overdue ? 'Reply overdue: was due' : 'Reply due' }}
                {{ dueText(m.due.date) }}
              </span>
              <span v-if="m.priority" class="vip">From a confirmed organiser</span>
            </button>
          </li>
        </ul>
        <p v-else-if="!loading" class="empty">Nothing here.</p>
      </div>

      <div class="right">
        <p v-if="loading" class="empty">Loading…</p>
        <p v-else-if="!detail" class="empty">Pick a message to read it.</p>
        <div v-else class="detail">
          <div class="head">
            <div class="meta">
              <span class="tpill big" :style="pill(detail.type)">{{ detail.typeLabel }}</span>
              <span class="status">{{ statusLine }}</span>
              <span v-if="detail.due" class="due" :class="{ late: detail.due.overdue }">
                {{ detail.due.overdue ? 'Reply overdue: was due' : 'Reply due' }}
                {{ dueText(detail.due.date) }}
              </span>
            </div>
            <h1>{{ detail.title }}</h1>
            <span class="who">{{ detail.who }} · {{ detail.via }}</span>
          </div>

          <p v-if="flash" class="flash" role="status">{{ flash }}</p>
          <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

          <blockquote v-if="detail.message && detail.type !== 'suggest'">
            {{ detail.message }}
          </blockquote>
          <blockquote v-else-if="detail.type === 'suggest' && detail.message.includes('\n')">
            {{ detail.message.split('\n').slice(1).join('\n').trim() }}
          </blockquote>

          <div v-if="detail.url" class="box">
            <span class="cap">{{
              detail.type === 'correct' ? 'Where they say to check it' : 'Link they sent'
            }}</span>
            <a :href="detail.url" target="_blank" rel="noopener">{{ detail.url }} ↗</a>
          </div>

          <div v-if="detail.answers.length" class="box">
            <span class="cap">Their answers</span>
            <dl class="answers">
              <template v-for="a in detail.answers" :key="a.label">
                <dt>{{ a.label }}</dt>
                <dd>{{ a.value }}</dd>
              </template>
            </dl>
          </div>

          <!-- Correction: what the listing says now -->
          <table v-if="detail.type === 'correct' && detail.listing && wrongRows.length" class="cmp">
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col">Listed now</th>
                <th scope="col">They say</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, i) in wrongRows" :key="row.field">
                <td class="f">{{ row.field }}</td>
                <td class="now">{{ row.now }}</td>
                <td v-if="i === 0" :rowspan="wrongRows.length" class="say">{{ detail.message }}</td>
              </tr>
            </tbody>
          </table>

          <!-- Checks (suggestion, claim) and what is done (removal) -->
          <div v-if="detail.checks.length" class="box">
            <span class="cap">{{
              detail.type === 'remove'
                ? finished
                  ? 'Done'
                  : 'To do'
                : detail.type === 'suggest'
                  ? 'What we can use'
                  : 'Checks'
            }}</span>
            <ul class="checks">
              <li v-for="c in detail.checks" :key="c.text" :class="{ warn: !c.ok }">
                <span class="mark" aria-hidden="true">{{ c.ok ? '✓' : '!' }}</span>
                <span class="sr">{{ c.ok ? 'Pass: ' : 'Look at this: ' }}</span>{{ c.text }}
              </li>
            </ul>
          </div>

          <div v-if="detail.type === 'claim' && !finished" class="box teal">
            <span class="cap">When you approve</span>
            <span class="plain"
              >The listing shows “Details confirmed by the organiser”, their corrections go to the
              top of this inbox, and they can ask for their organiser report any time. They still
              can’t edit the listing themselves (that comes in v2).</span
            >
          </div>

          <div v-if="detail.listing" class="box">
            <span class="cap">About this listing</span>
            <div class="lcard">
              <span
                class="tile"
                :style="{ background: detail.listing.bg, color: detail.listing.ink }"
                role="img"
                :aria-label="`${detail.listing.month} ${detail.listing.day}`"
              >
                <span class="d">{{ detail.listing.day }}</span>
                <span class="m">{{ detail.listing.month }}</span>
              </span>
              <span class="ltext">
                <span v-if="detail.listing.category" class="cat">{{
                  detail.listing.category
                }}</span>
                <a :href="`/admin/listings/${detail.listing.id}`">{{ detail.listing.name }}</a>
                <span class="lsub"
                  >{{ detail.listing.place }} · {{ detail.listing.dates
                  }}<template v-if="detail.listing.status !== 'published'">
                    · {{ detail.listing.status === 'archived' ? 'Archived' : 'Draft' }}</template
                  ><template v-if="detail.listing.claimedBy">
                    · Claimed by {{ detail.listing.claimedBy }}</template
                  ></span
                >
                <a
                  v-if="detail.listing.path"
                  class="live"
                  :href="detail.listing.path"
                  target="_blank"
                  rel="noopener"
                  >View on the site ↗</a
                >
              </span>
            </div>
          </div>

          <!-- Actions, by type -->
          <div class="actions">
            <template v-if="detail.type === 'correct'">
              <a
                v-if="detail.listing"
                class="btn primary"
                :href="`/admin/listings/${detail.listing.id}`"
                >Open listing to make the change</a
              >
            </template>
            <template v-else-if="detail.type === 'suggest'">
              <a
                v-if="detail.draftListingId"
                class="btn primary"
                :href="`/admin/listings/${detail.draftListingId}`"
                >Open the draft</a
              >
              <button
                v-else
                type="button"
                class="btn primary"
                :disabled="busy"
                @click="createDraft"
              >
                Create draft from this
              </button>
            </template>
            <template v-else-if="detail.type === 'claim' && !finished">
              <button
                type="button"
                class="btn primary"
                :disabled="busy || !!detail.listing?.claimedBy"
                @click="approve"
              >
                Approve claim
              </button>
              <button type="button" class="btn" :disabled="busy" @click="askForProof">
                Ask for proof
              </button>
            </template>
            <template v-else-if="detail.type === 'remove'">
              <button
                v-if="detail.listing && detail.listing.status !== 'archived'"
                type="button"
                class="btn primary"
                :disabled="busy"
                @click="listingAction('archive')"
              >
                Archive listing
              </button>
              <button
                v-else-if="detail.listing"
                type="button"
                class="btn"
                :disabled="busy"
                @click="listingAction('restore')"
              >
                Restore listing
              </button>
            </template>
            <template v-if="detail.type !== 'early'">
              <button
                v-if="!finished"
                type="button"
                class="btn"
                :disabled="busy"
                @click="setStatus('done', 'Marked done.')"
              >
                Mark done
              </button>
              <button
                v-if="!finished"
                type="button"
                class="btn reject"
                :disabled="busy"
                @click="setStatus('rejected', 'Rejected.')"
              >
                Reject
              </button>
              <button
                v-if="finished"
                type="button"
                class="btn"
                :disabled="busy"
                @click="setStatus('in_progress', 'Reopened.')"
              >
                Reopen
              </button>
            </template>
            <span v-if="detail.type === 'early'" class="plain">
              No action needed.
              {{
                detail.unsubscribed
                  ? 'They have left the list.'
                  : 'They’re on the list for organiser tools.'
              }}
            </span>
          </div>
          <span v-if="detail.type === 'suggest' && !detail.draftListingId" class="hint"
            >“Create draft from this” opens a new listing with the name, place and link filled in,
            and links it to this message.</span
          >

          <!-- Reply -->
          <div v-if="canReply" class="reply">
            <span class="rhead">
              <span class="rlabel">Reply to {{ firstName }}</span>
              <span class="rfrom">sent from hello@vivafolia.com</span>
            </span>
            <div v-if="detail.saved.length" class="chips" role="group" aria-label="Saved replies">
              <button v-for="s in detail.saved" :key="s.id" type="button" @click="useSaved(s)">
                {{ s.label }}
              </button>
            </div>
            <label class="subject">
              <span>Subject</span>
              <input
                v-model="replySubject"
                type="text"
                :placeholder="`Re: ${detail.listing?.name ?? 'your message to Vivafolia'}`"
              />
            </label>
            <textarea
              v-model="replyText"
              rows="8"
              aria-label="Reply"
              placeholder="Write a reply, or pick a saved one above."
            ></textarea>
            <div class="rbtns">
              <button
                type="button"
                class="btn primary"
                :disabled="busy || !replyText.trim()"
                @click="sendReply"
              >
                Send reply
              </button>
              <button type="button" class="btn" :disabled="!replyText.trim()" @click="copyReply">
                {{ copied ? 'Copied' : 'Copy reply' }}
              </button>
            </div>
            <ul v-if="detail.replies.length" class="sent" aria-label="Replies sent">
              <li v-for="r in detail.replies" :key="r.id">
                <span class="sentmeta">Sent {{ when(r.sent_at) }} by {{ r.sent_by }}</span>
                <span class="sentbody">{{ r.body }}</span>
              </li>
            </ul>
          </div>
          <p v-else-if="detail.type !== 'early'" class="plain">
            They didn’t leave an email, so there’s nobody to reply to.
          </p>

          <label class="note">
            <span class="rhead">
              <span class="rlabel">Internal note</span>
              <span class="rfrom">only your team sees this</span>
            </span>
            <input
              v-model="note"
              type="text"
              placeholder="e.g. Checked with the official Instagram"
              maxlength="1000"
              @blur="saveNote"
              @keydown.enter.prevent="saveNote"
            />
          </label>

          <ol class="timeline" aria-label="Timeline">
            <li v-for="(e, i) in detail.timeline" :key="i">
              <span class="dot"></span>
              <span>
                <span
                  >{{ e.label }}<template v-if="e.by"> · {{ e.by }}</template></span
                >
                <br />
                <span class="at">{{ when(e.at) }}</span>
              </span>
            </li>
          </ol>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.inbox {
  display: flex;
  flex-direction: column;
  gap: 22px;
}
.top {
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
.heading h1 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: 34px;
  letter-spacing: -0.02em;
}
.sub {
  font-size: 14px;
  color: var(--muted-foreground);
}
.tabs {
  display: flex;
  gap: 2px;
  background: var(--muted);
  border-radius: 12px;
  padding: 3px;
}
.tabs button {
  font-family: inherit;
  cursor: pointer;
  border: 0;
  border-radius: 10px;
  padding: 8px 14px;
  background: none;
  color: var(--muted-foreground);
  font-size: 14px;
}
.tabs button.on {
  background: var(--background);
  color: var(--foreground);
  font-weight: 700;
  box-shadow: 0 6px 16px -10px rgba(56, 50, 56, 0.35);
}
.tabs button.on span {
  color: var(--secondary);
}

.tally {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 10px 18px;
  background: var(--secondary-tint);
  border-radius: 14px;
  padding: 12px 16px;
  font-size: 14px;
}
.tally > div {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  align-items: baseline;
}
.tally .people {
  color: var(--muted-foreground);
}
.tally .feats {
  font-weight: 600;
}
.dl {
  color: var(--secondary);
  font-weight: 700;
  text-decoration: none;
}

.panes {
  display: flex;
  border: 1px solid var(--border);
  border-radius: 20px;
  overflow: hidden;
  align-items: stretch;
  flex-wrap: wrap;
  min-height: 560px;
}
.left {
  flex: 1 1 320px;
  max-width: 380px;
  min-width: 0;
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
}
@media (max-width: 760px) {
  .left {
    max-width: none;
    border-right: 0;
    border-bottom: 1px solid var(--border);
  }
}
.search {
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
  display: flex;
  gap: 8px;
  align-items: center;
  color: var(--muted-foreground);
}
.search input {
  font: inherit;
  font-size: 14px;
  border: 0;
  outline: none;
  background: none;
  flex: 1;
  min-width: 0;
}
.search:focus-within {
  outline: 3px solid var(--primary);
  outline-offset: -3px;
}
.left ul {
  list-style: none;
  margin: 0;
  padding: 0;
  /* A long list scrolls inside its pane, so the message beside it stays in reach. */
  overflow-y: auto;
  max-height: 78vh;
}
@media (max-width: 760px) {
  .left ul {
    max-height: 40vh;
  }
}
.left li button {
  font-family: inherit;
  cursor: pointer;
  width: 100%;
  text-align: left;
  border: 0;
  border-bottom: 1px solid var(--border);
  background: var(--background);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: var(--foreground);
}
.left li button.cur {
  background: var(--muted);
}
.row1 {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}
.tpill {
  border-radius: 999px;
  padding: 2px 9px;
  font-size: 11px;
  font-weight: 700;
}
.tpill.big {
  padding: 3px 10px;
  font-size: 12px;
}
.when {
  font-size: 12px;
  color: var(--muted-foreground);
}
.title {
  font-weight: 700;
  font-size: 14px;
  line-height: 1.35;
}
.who {
  font-size: 13px;
  color: var(--muted-foreground);
  overflow-wrap: anywhere;
}
.due {
  font-size: 12px;
  font-weight: 700;
  color: var(--secondary);
}
.due.late {
  color: var(--accent-text);
}
.vip {
  font-size: 12px;
  font-weight: 700;
  color: var(--accent-text);
}
.empty {
  margin: 0;
  padding: 28px 18px;
  font-size: 14px;
  color: var(--muted-foreground);
}

.right {
  flex: 999 1 520px;
  min-width: 0;
  padding: 26px 30px;
  box-sizing: border-box;
}
@media (max-width: 760px) {
  .right {
    padding: 20px 16px;
  }
}
.detail {
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.head {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.head h1 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: 28px;
  letter-spacing: -0.01em;
  line-height: 1.15;
}
.meta {
  display: flex;
  gap: 8px 12px;
  align-items: center;
  flex-wrap: wrap;
}
.status {
  font-size: 13px;
  color: var(--muted-foreground);
}
blockquote {
  margin: 0;
  padding: 14px 16px;
  background: var(--muted);
  border-radius: 14px;
  font-size: 15px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.box {
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 14px 16px;
  background: var(--background);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.box.teal {
  background: var(--secondary-tint);
}
.cap {
  font-size: 12px;
  font-weight: 700;
  color: var(--muted-foreground);
}
.box a {
  color: var(--secondary);
  text-decoration: none;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.plain {
  font-size: 14px;
  line-height: 1.55;
}
.answers {
  margin: 0;
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 4px 16px;
  font-size: 14px;
}
.answers dt {
  color: var(--muted-foreground);
}
.answers dd {
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.checks {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.checks li {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 14px;
}
.mark {
  width: 18px;
  display: grid;
  place-items: center;
  color: var(--secondary);
  font-weight: 700;
}
.warn .mark {
  color: var(--accent-text);
}
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
.cmp {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}
.cmp th {
  text-align: left;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--muted-foreground);
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
}
.cmp td {
  padding: 10px;
  border-bottom: 1px solid var(--border);
  vertical-align: top;
}
.cmp .f {
  font-weight: 600;
}
.cmp .now {
  color: var(--muted-foreground);
  text-decoration: line-through;
}
.cmp .say {
  font-weight: 700;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.lcard {
  display: flex;
  gap: 12px;
  align-items: center;
}
.tile {
  width: 64px;
  height: 64px;
  flex: none;
  border-radius: 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.tile .d {
  font-family: var(--font-display);
  font-size: 24px;
  line-height: 1;
  font-weight: 600;
}
.tile .m {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.14em;
}
.ltext {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.cat {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--accent-text);
}
.ltext > a:first-of-type {
  color: var(--foreground);
  font-weight: 700;
}
.lsub {
  font-size: 13px;
  color: var(--muted-foreground);
}
.live {
  font-size: 13px;
}

.actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  align-items: center;
}
.btn {
  font-family: inherit;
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
  text-decoration: none;
}
.btn.primary {
  border: 0;
  background: var(--secondary);
  color: var(--background);
}
.btn.reject {
  color: var(--accent-text);
}
.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.hint {
  font-size: 13px;
  color: var(--muted-foreground);
}
.flash {
  margin: 0;
  background: var(--secondary-tint);
  border-radius: 12px;
  padding: 10px 14px;
  font-size: 14px;
  font-weight: 600;
}
.problem {
  margin: 0;
  border: 2px solid var(--accent);
  background: var(--accent-tint);
  border-radius: 12px;
  padding: 10px 14px;
  font-size: 14px;
  font-weight: 600;
  color: var(--accent-ink);
}

.reply {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.rhead {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.rlabel {
  font-size: 13px;
  font-weight: 700;
}
.rfrom {
  font-size: 12px;
  color: var(--muted-foreground);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.chips button {
  font-family: inherit;
  cursor: pointer;
  border: 0;
  background: var(--muted);
  color: var(--foreground);
  border-radius: 999px;
  padding: 6px 12px;
  font-size: 13px;
}
.subject {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--muted-foreground);
}
.subject input,
.note input {
  font: inherit;
  font-size: 14px;
  background: var(--muted);
  color: var(--foreground);
  border: 0;
  border-radius: 10px;
  padding: 10px 12px;
}
.reply textarea {
  font: inherit;
  font-size: 15px;
  line-height: 1.5;
  color: var(--foreground);
  background: var(--background);
  border: 1px solid var(--input);
  border-radius: 12px;
  padding: 12px;
  resize: vertical;
}
.rbtns {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.sent {
  list-style: none;
  margin: 6px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sent li {
  background: var(--secondary-tint);
  border-radius: 12px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.sentmeta {
  font-size: 12px;
  color: var(--muted-foreground);
}
.sentbody {
  font-size: 14px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.note {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.timeline {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 13px;
}
.timeline li {
  display: flex;
  gap: 10px;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--secondary);
  margin-top: 5px;
  flex: none;
}
.at {
  color: var(--muted-foreground);
}
button:focus-visible,
a:focus-visible,
input:focus-visible,
textarea:focus-visible {
  outline: 3px solid var(--primary);
  outline-offset: 2px;
}
</style>
