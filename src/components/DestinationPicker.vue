<script setup lang="ts">
// The header's destination picker: a pill showing the current place, opening a panel with a search (cities,
// regions and countries), "All destinations" and the live countries by region with counts. On the landing page
// it is the same choice as the sentence's "where" word; everywhere else choosing goes to that place.
// Before JavaScript it is a link to the landing page. Its width never changes with the place name, so nothing
// next to it moves when the saved choice is read.
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { track } from '../stats/client';
import { parseSaved, SAVED_KEY, serialiseSaved } from '../lib/destination';
import { lastWhere, requestPick, WHERE_EVENT, type WhereDetail } from '../lib/destination-sync';
import {
  ALL_DESTINATIONS,
  suggest,
  type CountryOpt,
  type PickerState,
  type PlaceOpt,
  type Where,
} from '../lib/landing-view';

const props = defineProps<{ initial: PickerState; landing: boolean }>();

const current = ref<PickerState>({ ...props.initial });
const open = ref(false);
const query = ref('');
const activeIdx = ref(-1);
const data = ref<{ countries: CountryOpt[]; places: PlaceOpt[] } | null>(null);
const failed = ref(false);
const root = ref<HTMLElement | null>(null);
const input = ref<HTMLInputElement | null>(null);

async function load() {
  if (data.value) return;
  try {
    const res = await fetch('/api/destinations');
    data.value = (await res.json()) as { countries: CountryOpt[]; places: PlaceOpt[] };
    failed.value = false;
  } catch {
    failed.value = true;
  }
}

const regions = computed(() => {
  const out = new Map<string, CountryOpt[]>();
  for (const c of data.value?.countries ?? []) out.set(c.region, [...(out.get(c.region) ?? []), c]);
  return [...out];
});
const suggestions = computed(() =>
  data.value ? suggest(query.value, data.value.countries, data.value.places) : [],
);

/** The address for a choice: the landing page keeps you there; elsewhere a country opens its own page. */
function hrefFor(where: Where): string {
  if (!where) return '/';
  if (props.landing) return `/?${where.type}=${where.slug}`;
  return where.type === 'country' ? `/${where.slug}` : `/?place=${where.slug}`;
}

function stateFor(where: Where): PickerState {
  if (!where) return ALL_DESTINATIONS;
  const name =
    where.type === 'country'
      ? data.value?.countries.find((c) => c.slug === where.slug)?.name
      : data.value?.places.find((p) => p.slug === where.slug)?.name;
  return { known: true, type: where.type, slug: where.slug, label: name ?? where.slug };
}

function choose(where: Where, event?: Event) {
  event?.preventDefault();
  open.value = false;
  query.value = '';
  if (props.landing) {
    requestPick(where); // the sentence applies it, saves it and tells us back
    return;
  }
  if (where) track('place', `${where.type === 'place' ? 'city' : 'country'}:${where.slug}`);
  try {
    localStorage.setItem(SAVED_KEY, serialiseSaved(where));
  } catch {
    // storage blocked: the choice just isn't remembered
  }
  location.assign(hrefFor(where));
}

const isCurrent = (where: Where) =>
  where
    ? current.value.type === where.type && current.value.slug === where.slug
    : !current.value.type;

async function toggle() {
  open.value = !open.value;
  if (open.value) {
    void load();
    await nextTick();
    input.value?.focus();
  }
}

function close(refocus = false) {
  if (!open.value) return;
  open.value = false;
  if (refocus) root.value?.querySelector<HTMLElement>('.pill')?.focus();
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') close(true);
}
function onClickAway(e: MouseEvent) {
  if (open.value && root.value && !root.value.contains(e.target as Node)) open.value = false;
}
function onSearchKey(e: KeyboardEvent) {
  const n = suggestions.value.length;
  if (e.key === 'ArrowDown' && n) {
    e.preventDefault();
    activeIdx.value = (activeIdx.value + 1) % n;
  } else if (e.key === 'ArrowUp' && n) {
    e.preventDefault();
    activeIdx.value = (activeIdx.value - 1 + n) % n;
  } else if (e.key === 'Enter' && n) {
    e.preventDefault();
    const s = suggestions.value[activeIdx.value >= 0 ? activeIdx.value : 0]!;
    choose({ type: s.type, slug: s.slug });
  }
}

function onWhere(e: Event) {
  const d = (e as CustomEvent<WhereDetail>).detail;
  current.value = d.where
    ? { known: true, type: d.where.type, slug: d.where.slug, label: d.label }
    : ALL_DESTINATIONS;
}

onMounted(async () => {
  document.addEventListener('keydown', onKey);
  document.addEventListener('click', onClickAway);
  window.addEventListener(WHERE_EVENT, onWhere);
  if (props.landing) {
    const last = lastWhere();
    if (last) onWhere(new CustomEvent(WHERE_EVENT, { detail: last }));
  } else if (!props.initial.known) {
    // A page that says nothing about a place: show the browser's saved choice, if any.
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(SAVED_KEY);
    } catch {
      // storage blocked
    }
    if (raw && raw !== 'anywhere') {
      await load();
      if (data.value) {
        const saved = parseSaved(raw, data.value.countries, data.value.places);
        if (saved?.where) current.value = stateFor(saved.where);
      }
    }
  }
});
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey);
  document.removeEventListener('click', onClickAway);
  window.removeEventListener(WHERE_EVENT, onWhere);
});
</script>

<template>
  <div ref="root" class="picker">
    <a
      class="pill"
      href="/"
      role="button"
      aria-haspopup="dialog"
      :aria-expanded="open"
      @click.prevent="toggle"
    >
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path
          d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 1 1 13 0c0 5.4-6.5 11-6.5 11Z"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        />
        <circle cx="12" cy="10" r="2.3" fill="none" stroke="currentColor" stroke-width="2" />
      </svg>
      <span class="label">{{ current.label }}</span>
      <svg class="chev" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
        <path
          d="m6 9 6 6 6-6"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
        />
      </svg>
    </a>

    <div v-if="open" class="panel" role="dialog" aria-label="Choose a destination">
      <input
        ref="input"
        v-model="query"
        type="text"
        role="combobox"
        aria-label="City, region or country"
        aria-autocomplete="list"
        aria-controls="picker-list"
        :aria-expanded="query.trim() !== ''"
        placeholder="City, region or country"
        autocomplete="off"
        @input="activeIdx = -1"
        @keydown="onSearchKey"
      />
      <ul id="picker-list" class="list" :role="query.trim() ? 'listbox' : undefined">
        <template v-if="query.trim()">
          <li
            v-for="(s, i) in suggestions"
            :key="s.type + s.slug"
            role="option"
            :aria-selected="i === activeIdx"
          >
            <a
              :class="{ active: i === activeIdx }"
              :href="hrefFor({ type: s.type, slug: s.slug })"
              @click="choose({ type: s.type, slug: s.slug }, $event)"
              >{{ s.label }} <span class="sub">{{ s.sub }}</span></a
            >
          </li>
          <li v-if="data && !suggestions.length" class="note">Nothing listed there yet.</li>
        </template>
        <template v-else>
          <li>
            <a
              :class="{ sel: isCurrent(null) }"
              :href="hrefFor(null)"
              :aria-current="isCurrent(null) ? 'true' : undefined"
              @click="choose(null, $event)"
              >All destinations</a
            >
          </li>
          <li v-if="!data" class="note">{{ failed ? 'Couldn’t load the list.' : 'Loading…' }}</li>
          <template v-for="[region, list] in regions" :key="region">
            <li class="region" role="presentation">{{ region }}</li>
            <li v-for="c in list" :key="c.slug">
              <a
                :class="{ sel: isCurrent({ type: 'country', slug: c.slug }) }"
                :href="hrefFor({ type: 'country', slug: c.slug })"
                :aria-current="isCurrent({ type: 'country', slug: c.slug }) ? 'true' : undefined"
                @click="choose({ type: 'country', slug: c.slug }, $event)"
                >{{ c.name }} <span class="n">{{ c.count }}</span></a
              >
            </li>
          </template>
        </template>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.picker {
  position: relative;
}
.pill {
  display: flex;
  align-items: center;
  gap: 8px;
  width: var(--pill-w, auto);
  max-width: 100%;
  background: var(--muted);
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  padding: 8px 14px 8px 12px;
  text-decoration: none;
  font-size: 15px;
  font-weight: 600;
  color: var(--muted-foreground);
}
.pill svg {
  flex: none;
}
.label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.picker {
  width: var(--pill-w, auto);
  max-width: 100%;
}
@media (max-width: 760px) {
  /* On phones the panel hangs from the whole header, not from the narrow pill. */
  .picker {
    position: static;
  }
  .panel {
    left: var(--gutter);
    right: var(--gutter);
    width: auto;
    max-width: none;
  }
}
.panel {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  z-index: 40;
  width: 340px;
  max-width: calc(100vw - 2 * var(--gutter));
  background: var(--background);
  border: 1px solid var(--border);
  border-radius: 24px;
  box-shadow: var(--shadow-soft);
  padding: 14px;
}
.panel input {
  width: 100%;
  border: 0;
  border-radius: 14px;
  background: var(--muted);
  padding: 11px 16px;
}
.list {
  list-style: none;
  margin: 10px 0 0;
  padding: 0;
  max-height: min(60vh, 420px); /* 20+ countries scroll inside the panel */
  overflow-y: auto;
}
.list a {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  padding: 9px 12px;
  border-radius: 10px;
  text-decoration: none;
  font-weight: 600;
}
.list a:hover,
.list a.active {
  background: var(--muted);
}
.list a.sel {
  background: var(--secondary-tint);
  color: var(--secondary);
}
.n {
  font-weight: 500;
  color: var(--muted-foreground);
}
.sub {
  font-size: 13px;
  font-weight: 500;
  color: var(--muted-foreground);
}
.region {
  padding: 12px 12px 4px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted-foreground);
}
.note {
  padding: 10px 12px;
  color: var(--muted-foreground);
}
</style>
