<script setup lang="ts">
// The landing page: the sentence ("Show me everything, anywhere, coming up next."), its three panels and the
// list below. Vue renders it on the server from the URL's picks, so the first view reads well before
// JavaScript loads; in the browser it only re-filters the rows it was given and keeps the URL in step.
// Without JavaScript every chip is a normal link to the same page with ?country=&place=&category=&month=.
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { announceWhere, PICK_EVENT } from '../lib/destination-sync';
import { scrollBehavior } from '../lib/motion';
import { track } from '../stats/client';
import {
  LOCATED_KEY,
  parseSaved,
  REVEAL_CLASS,
  SAVED_KEY,
  serialiseSaved,
} from '../lib/destination';
import type { MonthSlot } from '../lib/country-view';
import {
  eventsDuring,
  festivalsFor,
  groupCountText,
  NO_PICKS,
  panelCounts,
  picksToQuery,
  popularCities,
  resultGroups,
  sliceGroups,
  sentenceWords,
  suggest,
  visibleRows,
  type CategoryOpt,
  type CountryOpt,
  type LandingRow,
  type PlaceOpt,
  type Picks,
  type Where,
} from '../lib/landing-view';

const props = defineProps<{
  rows: LandingRow[];
  categories: CategoryOpt[];
  countries: CountryOpt[];
  places: PlaceOpt[];
  slots: MonthSlot[];
  initial: Picks;
  today: string;
}>();

const picks = reactive<Picks>({ ...props.initial });
const open = ref<'what' | 'where' | 'when' | null>(null);
const query = ref('');
const root = ref<HTMLElement | null>(null);

const words = computed(() => sentenceWords(picks, props.categories, props.countries, props.places));
const counts = computed(() => panelCounts(props.rows, picks, props.places, props.slots));
const visible = computed(() => visibleRows(props.rows, picks, props.places, props.slots));
const groups = computed(() => resultGroups(visible.value, picks.month, props.slots, props.today));
const anyPick = computed(() => Object.values(picks).some((v) => v !== null));

// ---- festivals row, destination row, the All / Festivals / Events switch and "Show 20 more" ----
const FIRST = 10;
const MORE = 20;
const shown = ref(FIRST);
watch(
  () => [picks.category, picks.where, picks.month, picks.kind, picks.festival],
  () => (shown.value = FIRST),
);
const shownGroups = computed(() => sliceGroups(groups.value, shown.value));
const shownCount = computed(() => Math.min(shown.value, visible.value.length));
const remaining = computed(() => visible.value.length - shownCount.value);

const festivals = computed(() => festivalsFor(props.rows, picks, props.places, props.slots));
const festivalCards = computed(() => festivals.value.slice(0, 10));
const showSeeAll = computed(() => festivals.value.length > 10 && picks.kind !== 'festival');
const festivalsTitle = computed(() =>
  picks.where ? 'Festivals while you’re there' : 'Festivals coming up',
);
const pickedFestival = computed(() => props.rows.find((r) => r.id === picks.festival) ?? null);
const during = (id: string) => eventsDuring(props.rows, id);
const festivalName = (id: string) => props.rows.find((r) => r.id === id)?.title ?? '';
const isApple = ref(false);
// A festival card's photo, if one was uploaded: laid under a dark wash so the white text stays readable.
const festPhoto = (key: string | null) =>
  key && /^[a-z0-9/-]+\.webp$/.test(key)
    ? `background-image: linear-gradient(rgba(36, 75, 80, 0.6), rgba(36, 75, 80, 0.88)), url(/img/${key}); background-size: cover; background-position: center`
    : undefined;

// A mouse wheel only turns up and down, so over the festivals row it scrolls the row sideways. At either end it
// lets go, so the page keeps scrolling and the visitor is never stuck on the row.
const wheelSideways = (e: WheelEvent) => {
  const el = e.currentTarget as HTMLElement;
  if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
  const atStart = el.scrollLeft <= 0 && e.deltaY < 0;
  const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 && e.deltaY > 0;
  if (atStart || atEnd) return;
  e.preventDefault();
  el.scrollLeft += e.deltaY;
};
// Festivals slider: left and right arrows move the row by most of its width. The arrows show only when the cards
// overflow, and each greys out at its end. (Touch still swipes, the wheel still works, there is no scrollbar.) The slide always animates, even where the
// system asks for reduced motion, because a jump of whole cards is the thing this slider must not do.
const festRow = ref<HTMLElement | null>(null);
const slide = reactive({ overflow: false, prev: false, next: false });
const updateSlide = () => {
  const el = festRow.value;
  if (!el) return;
  slide.overflow = el.scrollWidth > el.clientWidth + 1;
  slide.prev = el.scrollLeft > 1;
  slide.next = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
};
const slideBy = (dir: 1 | -1) => {
  const el = festRow.value;
  if (!el) return;
  el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: scrollBehavior() });
};
watch(festivalCards, () => void nextTick(updateSlide));
const catById = computed(() => new Map(props.categories.map((c) => [c.id, c])));
// A few of the category drawings drift behind the top of the page, for fun (decorative only).
const drifters = computed(() =>
  ['lights', 'food', 'fire'].map((id) => catById.value.get(id)).filter((c) => c !== undefined),
);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const tileMonth = (r: LandingRow) =>
  r.start ? MONTHS[Number(r.start.slice(5, 7)) - 1] : r.hint ? MONTHS[r.hint - 1] : '';
const tileDay = (r: LandingRow) => (r.start ? String(Number(r.start.slice(8, 10))) : 'TBA');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ---- where panel: autocomplete over cities, regions and countries, plus the busiest cities ----
const popular = computed(() => popularCities(props.places));
const suggestions = computed(() => suggest(query.value, props.countries, props.places));
const activeIdx = ref(-1);

// A place search that finds nothing, once the visitor has stopped typing for 800 ms.
let noResultsTimer = 0;
watch(query, (q) => {
  clearTimeout(noResultsTimer);
  const word = q.trim().toLowerCase();
  if (!word) return;
  noResultsTimer = window.setTimeout(() => {
    if (!suggestions.value.length) track('no_results', word, { once: `nr:${word}` });
  }, 800);
});
onBeforeUnmount(() => clearTimeout(noResultsTimer));
const pickedLabel = computed(() => {
  const w = picks.where;
  if (!w) return '';
  return (
    (w.type === 'country'
      ? props.countries.find((c) => c.slug === w.slug)?.name
      : props.places.find((p) => p.slug === w.slug)?.name) ?? ''
  );
});

/** The same page with some picks changed: the link every chip points to. */
function href(change: Partial<Picks>): string {
  return `/${picksToQuery({ ...picks, ...change })}`;
}

/** Visit counts for the finder (METRICS.md 4): what was turned on, never what was turned off. */
const MONTH_WORDS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];
function trackWhere(w: Where) {
  if (w) track('place', `${w.type === 'place' ? 'city' : 'country'}:${w.slug}`);
}

function go(change: Partial<Picks>, event: Event) {
  event.preventDefault();
  if (change.category) track('category', change.category);
  if (change.month) track('month', MONTH_WORDS[change.month - 1]);
  if ('where' in change) trackWhere(change.where ?? null);
  Object.assign(picks, change);
  history.replaceState(null, '', href({}));
  if ('where' in change) saveChoice(picks.where);
  if ('where' in change) status.value = 'none';
}

const toggleCategory = (id: string, e: Event) =>
  go({ category: picks.category === id ? null : id }, e);
const toggleMonth = (m: number, e: Event) => go({ month: picks.month === m ? null : m }, e);
const isWhere = (type: 'country' | 'place', slug: string) =>
  picks.where?.type === type && picks.where.slug === slug;
const toggleWhere = (type: 'country' | 'place', slug: string, e: Event) =>
  go({ where: isWhere(type, slug) ? null : { type, slug } }, e);
const clearAll = (e: Event) => go({ ...NO_PICKS }, e);
const toggleFestival = (id: string, e: Event) =>
  go({ festival: picks.festival === id ? null : id }, e);
const setKind = (kind: Picks['kind'], e: Event) => go({ kind, festival: null }, e);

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
    pickSuggestion(s.type, s.slug);
  }
}
function pickSuggestion(type: 'country' | 'place', slug: string) {
  trackWhere({ type, slug });
  Object.assign(picks, { where: { type, slug } });
  history.replaceState(null, '', href({}));
  saveChoice(picks.where);
  status.value = 'none';
  query.value = '';
  activeIdx.value = -1;
}

// ---- where you are: a saved choice, or the browser's location (only ever on request) ----
type Status = 'none' | 'locating' | 'located' | 'outside' | 'denied';
const status = ref<Status>('none');
const mounted = ref(false);
const canLocate = ref(false);
const locatedName = computed(() =>
  picks.where?.type === 'country'
    ? (props.countries.find((c) => c.slug === picks.where!.slug)?.name ?? '')
    : '',
);

function saveChoice(where: Where) {
  try {
    localStorage.setItem(SAVED_KEY, serialiseSaved(where));
  } catch {
    // storage blocked (private mode): the choice just isn't remembered
  }
}

function position(): Promise<{ lat: number; lon: number }> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      reject,
      { timeout: 10000, maximumAge: 600000 },
    );
  });
}

/** Ask the Worker which live country the coordinates are in. They are sent once, in the body, and never stored. */
async function useLocation(auto = false) {
  if (!canLocate.value) return;
  if (!auto) track('tab', 'locate', { once: 'tab:locate' });
  status.value = 'locating';
  try {
    const { lat, lon } = await position();
    const res = await fetch('/api/locate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat, lon }),
    });
    const { country } = (await res.json()) as { country: string | null };
    if (country && props.countries.some((c) => c.slug === country)) {
      Object.assign(picks, { where: { type: 'country', slug: country } });
      status.value = 'located';
      try {
        localStorage.setItem(LOCATED_KEY, '1');
      } catch {
        // fine
      }
    } else {
      Object.assign(picks, { where: null });
      status.value = 'outside';
    }
    history.replaceState(null, '', href({}));
  } catch {
    status.value = auto ? 'none' : 'denied'; // never nag on a silent start
  }
}

/** Starting destination: the link, else the saved choice, else the location (if already allowed), else anywhere. */
async function start() {
  const html = document.documentElement;
  try {
    if (picks.where) return; // a destination in the link always wins
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(SAVED_KEY);
    } catch {
      // storage blocked
    }
    const saved = parseSaved(raw, props.countries, props.places);
    if (saved) {
      if (saved.where) {
        Object.assign(picks, { where: saved.where });
        history.replaceState(null, '', href({}));
      }
      return;
    }
    if (canLocate.value && navigator.permissions) {
      const p = await navigator.permissions.query({ name: 'geolocation' }).catch(() => null);
      if (p?.state === 'granted') await useLocation(true);
    }
  } finally {
    await nextTick(); // let the new list render while it is still hidden, then show it
    requestAnimationFrame(() => html.classList.remove(REVEAL_CLASS));
  }
}

function toggle(panel: 'what' | 'where' | 'when') {
  if (open.value !== panel) track('tab', panel, { once: `tab:${panel}` });
  open.value = open.value === panel ? null : panel;
}
function close(refocus = false) {
  const was = open.value;
  open.value = null;
  if (refocus && was) root.value?.querySelector<HTMLElement>(`[data-word="${was}"]`)?.focus();
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) close(true);
}
function onClickAway(e: MouseEvent) {
  if (
    open.value &&
    root.value &&
    !root.value.querySelector('.sentence-box')?.contains(e.target as Node)
  )
    open.value = null;
}
/** The header picker chose a place: apply it exactly as picking it in the where panel would. */
function onPick(e: Event) {
  const where = (e as CustomEvent<{ where: Where }>).detail.where;
  trackWhere(where);
  Object.assign(picks, { where });
  history.replaceState(null, '', href({}));
  saveChoice(where);
  status.value = 'none';
}
const whereLabel = () => pickedLabel.value || 'All destinations';

onMounted(() => {
  mounted.value = true;
  window.addEventListener(PICK_EVENT, onPick);
  announceWhere({ where: picks.where, label: whereLabel() });
  watch(
    () => picks.where,
    () => announceWhere({ where: picks.where, label: whereLabel() }),
  );
  if (location.hash === '#categories') open.value = 'what'; // the header's Categories link
  // On Apple devices, open Apple Maps instead of Google Maps (DATABASE.md, Map link).
  isApple.value =
    /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints !== 0;
  canLocate.value = 'geolocation' in navigator;
  void start();
  document.addEventListener('keydown', onKey);
  document.addEventListener('click', onClickAway);
  window.addEventListener('resize', updateSlide);
  updateSlide();
});
onBeforeUnmount(() => {
  window.removeEventListener(PICK_EVENT, onPick);
  document.removeEventListener('keydown', onKey);
  document.removeEventListener('click', onClickAway);
  window.removeEventListener('resize', updateSlide);
});
</script>

<template>
  <div ref="root" class="landing">
    <section class="top container">
      <span class="drift" aria-hidden="true">
        <span v-for="c in drifters" :key="c.id" class="drifter" :style="{ background: c.bg }">
          <!-- The drawing is trusted: it is stored by the admin, never typed by visitors. -->
          <!-- eslint-disable vue/no-v-html -->
          <svg viewBox="0 0 48 48" width="64" height="64" v-html="c.svg" />
          <!-- eslint-enable vue/no-v-html -->
        </span>
      </span>
      <p class="eyebrow">Festivals &amp; events for travellers</p>
      <div class="sentence-box">
        <h1 class="sentence">
          Show me
          <button
            type="button"
            class="word"
            :class="{ on: open === 'what' }"
            data-word="what"
            aria-controls="panel-what"
            :aria-expanded="open === 'what'"
            @click="toggle('what')"
          >
            {{ words.what
            }}<span class="caret" aria-hidden="true">{{
              open === 'what' ? '▲' : '▼'
            }}</span></button
          >,
          <button
            type="button"
            class="word"
            :class="{ on: open === 'where' }"
            data-word="where"
            aria-controls="panel-where"
            :aria-expanded="open === 'where'"
            @click="toggle('where')"
          >
            {{ words.where
            }}<span class="caret" aria-hidden="true">{{
              open === 'where' ? '▲' : '▼'
            }}</span></button
          >,
          <span class="nowrap"
            ><button
              type="button"
              class="word"
              :class="{ on: open === 'when' }"
              data-word="when"
              aria-controls="panel-when"
              :aria-expanded="open === 'when'"
              @click="toggle('when')"
            >
              {{ words.when
              }}<span class="caret" aria-hidden="true">{{
                open === 'when' ? '▲' : '▼'
              }}</span></button
            >.</span
          >
        </h1>
        <div class="status" aria-live="polite">
          <template v-if="status === 'located'">
            <p class="hint">
              Showing {{ locatedName }}, where you are now.
              <a :href="href({ where: null })" @click="go({ where: null }, $event)"
                >Show anywhere instead</a
              >
            </p>
          </template>
          <template v-else-if="status === 'outside'">
            <p class="hint">
              Nothing’s listed near you yet, so here’s everything we cover.
              <a href="/contact">Suggest an event near you</a>
            </p>
          </template>
          <template v-else-if="status === 'denied'">
            <p class="hint">
              We couldn’t get your location. Search for a place instead, using the “anywhere” word.
            </p>
          </template>
          <template v-else>
            <p class="hint">
              {{
                status === 'locating'
                  ? 'Finding where you are…'
                  : 'Change the underlined words to update the list below.'
              }}
            </p>
            <button
              v-if="mounted && canLocate"
              type="button"
              class="locate"
              :disabled="status === 'locating'"
              @click="useLocation()"
            >
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2" />
                <circle cx="12" cy="12" r="2.5" fill="currentColor" />
              </svg>
              Use my location
            </button>
          </template>
        </div>

        <div
          id="panel-what"
          class="panel"
          :hidden="open !== 'what'"
          role="group"
          aria-label="What are you into?"
        >
          <div class="panel-head">
            <span class="label">What are you into?</span>
            <button type="button" class="done" @click="close(true)">Done</button>
          </div>
          <div class="chips one-row what">
            <a
              v-for="c in categories"
              :key="c.id"
              class="chip"
              :class="{
                sel: picks.category === c.id,
                dim: !(counts.categories.get(c.id) ?? 0) && picks.category !== c.id,
              }"
              :href="href({ category: picks.category === c.id ? null : c.id })"
              :aria-current="picks.category === c.id"
              @click="toggleCategory(c.id, $event)"
              >{{ c.label }} <span class="n">{{ counts.categories.get(c.id) ?? 0 }}</span></a
            >
          </div>
        </div>

        <div
          id="panel-where"
          class="panel"
          :hidden="open !== 'where'"
          role="group"
          aria-label="Where are you headed?"
        >
          <div class="panel-head">
            <span class="label">Where are you headed?</span>
            <button type="button" class="done" @click="close(true)">Done</button>
          </div>
          <div class="chips">
            <button
              v-if="mounted && canLocate"
              type="button"
              class="locate"
              :disabled="status === 'locating'"
              @click="useLocation()"
            >
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2" />
                <circle cx="12" cy="12" r="2.5" fill="currentColor" />
              </svg>
              Use my location
            </button>
            <a
              class="chip"
              :class="{ sel: !picks.where }"
              :href="href({ where: null })"
              :aria-current="!picks.where"
              @click="go({ where: null }, $event)"
              >Anywhere</a
            >
            <a
              v-if="picks.where"
              class="chip sel"
              :href="href({ where: null })"
              :aria-label="'Clear ' + pickedLabel"
              @click="go({ where: null }, $event)"
              >{{ pickedLabel }} <span aria-hidden="true">✕</span></a
            >
          </div>
          <div class="search">
            <svg class="pin" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path
                d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 1 1 13 0c0 5.4-6.5 11-6.5 11Z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
              />
              <circle
                cx="12"
                cy="10"
                r="2.3"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
              />
            </svg>
            <input
              v-model="query"
              type="text"
              role="combobox"
              aria-label="City, region or country"
              aria-autocomplete="list"
              aria-controls="where-suggest"
              :aria-expanded="suggestions.length > 0"
              :aria-activedescendant="activeIdx >= 0 ? 'sug-' + activeIdx : undefined"
              placeholder="City, region or country"
              autocomplete="off"
              @input="activeIdx = -1"
              @keydown="onSearchKey"
            />
          </div>
          <ul v-if="query.trim()" id="where-suggest" class="suggest" role="listbox">
            <li
              v-for="(s, i) in suggestions"
              :id="'sug-' + i"
              :key="s.type + s.slug"
              role="option"
              :aria-selected="i === activeIdx"
            >
              <a
                :class="{ active: i === activeIdx }"
                :href="href({ where: { type: s.type, slug: s.slug } })"
                @click.prevent="pickSuggestion(s.type, s.slug)"
                >{{ s.label }} <span class="sub">{{ s.sub }}</span></a
              >
            </li>
            <li v-if="!suggestions.length" class="none">Nothing listed there yet.</li>
          </ul>
          <div v-else class="chips popular">
            <span class="sublabel">Popular:</span>
            <a
              v-for="p in popular"
              :key="p.slug"
              class="chip"
              :class="{ sel: isWhere('place', p.slug) }"
              :href="href({ where: { type: 'place', slug: p.slug } })"
              @click="toggleWhere('place', p.slug, $event)"
              >{{ p.name }}</a
            >
          </div>
        </div>

        <div
          id="panel-when"
          class="panel"
          :hidden="open !== 'when'"
          role="group"
          aria-label="When are you going?"
        >
          <div class="panel-head">
            <span class="label">When are you going?</span>
            <button type="button" class="done" @click="close(true)">Done</button>
          </div>
          <div class="chips one-row when">
            <a
              v-for="(s, i) in slots"
              :key="s.from"
              class="chip"
              :class="{
                sel: picks.month === s.month,
                dim: !counts.months[i] && picks.month !== s.month,
              }"
              :href="href({ month: picks.month === s.month ? null : s.month })"
              :aria-current="picks.month === s.month"
              @click="toggleMonth(s.month, $event)"
              >{{ s.label }} <span class="n">{{ counts.months[i] }}</span></a
            >
          </div>
        </div>
      </div>
    </section>

    <section
      v-if="festivalCards.length && picks.kind !== 'event'"
      class="festivals container"
      aria-labelledby="fest-h"
    >
      <div class="section-head">
        <h2 id="fest-h">{{ festivalsTitle }}</h2>
        <div
          class="slider-nav"
          :class="{ on: slide.overflow }"
          role="group"
          aria-label="Scroll festivals"
        >
          <button
            type="button"
            class="arrow"
            aria-label="Previous festivals"
            :disabled="!slide.prev"
            @click="slideBy(-1)"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="m15 5-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" />
            </svg>
          </button>
          <button
            type="button"
            class="arrow"
            aria-label="Next festivals"
            :disabled="!slide.next"
            @click="slideBy(1)"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" />
            </svg>
          </button>
        </div>
      </div>
      <ul ref="festRow" class="fest-row" @wheel="wheelSideways" @scroll.passive="updateSlide">
        <li v-for="f in festivalCards" :key="f.id" :data-impression="f.id">
          <a
            class="fest"
            :class="{ sel: picks.festival === f.id }"
            :style="festPhoto(f.image)"
            :href="href({ festival: picks.festival === f.id ? null : f.id })"
            :aria-current="picks.festival === f.id"
            @click="toggleFestival(f.id, $event)"
          >
            <span class="fest-tag"
              >FESTIVAL<template v-if="f.type"> · {{ f.type }}</template></span
            >
            <b>{{ f.title }}</b>
            <span class="fest-when">{{ f.dates }}</span>
            <span v-if="during(f.id)" class="fest-during">{{
              `${plural(during(f.id), 'event', 'events')} listed during it →`
            }}</span>
          </a>
        </li>
        <li v-if="showSeeAll">
          <a
            class="fest all"
            :href="href({ kind: 'festival', festival: null })"
            @click="setKind('festival', $event)"
          >
            <b>See all {{ festivals.length }} festivals</b>
            <span class="fest-during">Switch the list to festivals →</span>
          </a>
        </li>
      </ul>
    </section>

    <section class="results container" aria-labelledby="results-h">
      <div class="results-head">
        <h2 id="results-h">{{ plural(visible.length, 'listing', 'listings') }}</h2>
        <div class="kinds" role="group" aria-label="Show">
          <a
            v-for="[k, label] in [
              [null, 'All'],
              ['festival', 'Festivals'],
              ['event', 'Events'],
            ] as const"
            :key="label"
            :class="{ on: picks.kind === k }"
            :href="href({ kind: k, festival: null })"
            :aria-current="picks.kind === k"
            @click="setKind(k, $event)"
            >{{ label }}</a
          >
        </div>
      </div>
      <p v-if="pickedFestival" class="during-line">
        <b>{{ pickedFestival.title }}</b> and what’s on during it.
        <a :href="href({ festival: null })" @click="go({ festival: null }, $event)"
          >Show everything again</a
        >
      </p>
      <p v-else-if="anyPick" class="during-line">
        <a :href="href(NO_PICKS)" @click="clearAll">Clear my picks</a>
      </p>

      <div v-if="!visible.length" class="empty">
        <h3>Nothing listed for those picks yet</h3>
        <p>Try another month or place, or clear your picks to see everything.</p>
        <div class="empty-actions">
          <a class="btn" :href="href(NO_PICKS)" @click="clearAll">Clear my picks</a>
          <a class="btn ghost" href="/contact">Suggest an event</a>
        </div>
      </div>

      <section v-for="g in shownGroups" :key="g.key" class="group">
        <h3>
          {{ g.title }}
          <span class="count">{{ groupCountText(g) }}</span>
        </h3>
        <TransitionGroup tag="ul" name="row" class="rows">
          <li v-for="r in g.listings" :key="r.id" class="card" :data-impression="r.id">
            <span
              class="tile"
              :style="
                r.category && catById.get(r.category)
                  ? { background: catById.get(r.category)!.bg, color: catById.get(r.category)!.ink }
                  : undefined
              "
            >
              <span v-if="r.category && catById.get(r.category)" class="art" aria-hidden="true">
                <!-- The drawing is trusted: it is stored by the admin, never typed by visitors. -->
                <!-- eslint-disable vue/no-v-html -->
                <svg
                  viewBox="0 0 48 48"
                  width="76"
                  height="76"
                  v-html="catById.get(r.category)!.svg"
                />
                <!-- eslint-enable vue/no-v-html -->
              </span>
              <span class="day" :class="{ tba: !r.start }">{{ tileDay(r) }}</span>
              <span class="month">{{ tileMonth(r) }}</span>
            </span>
            <div class="body">
              <p class="tags">
                <span class="type" :class="r.kind">{{
                  r.type || (r.kind === 'festival' ? 'Festival' : 'Event')
                }}</span>
                <span v-if="!picks.where" class="country">{{ r.countryName }}</span>
                <span v-if="r.notice" class="notice">{{ r.notice }}</span>
              </p>
              <h3 class="name">
                <a :href="r.path">{{ r.title }}</a>
                <span v-if="r.festival && festivalName(r.festival)" class="part"
                  >During {{ festivalName(r.festival) }}</span
                >
              </h3>
              <p class="line">{{ r.oneLine }}</p>
              <p class="facts">
                <span>{{ r.rowWhen }}</span>
                <span class="where"
                  >{{ r.spot }}
                  <a
                    v-if="r.map"
                    class="map"
                    :href="isApple && r.appleMap ? r.appleMap : r.map"
                    target="_blank"
                    rel="noopener"
                    >Map ↗</a
                  ></span
                >
                <span class="cost">{{ r.cost }}</span>
              </p>
            </div>
            <div class="aside">
              <a
                class="official"
                :href="r.official"
                :data-official="r.id"
                target="_blank"
                rel="noopener"
                >Official site ↗</a
              >
              <p class="source">{{ r.rowSource }}</p>
            </div>
          </li>
        </TransitionGroup>
      </section>

      <div v-if="visible.length > FIRST" class="more-row">
        <button v-if="remaining > 0" type="button" class="more" @click="shown += MORE">
          Show {{ Math.min(MORE, remaining) }} more
        </button>
        <span class="shown" aria-live="polite"
          >Showing {{ shownCount }} of {{ visible.length }}</span
        >
      </div>
    </section>
  </div>
</template>

<style scoped>
.top {
  padding-top: 100px;
}
.eyebrow {
  margin: 0 0 14px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--muted-foreground);
}
.sentence {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 700;
  font-size: clamp(40px, 6.4vw, 72px);
  line-height: 1.1;
  letter-spacing: -0.03em;
}
.nowrap {
  white-space: nowrap;
}
/* The narrowest phones (320 px): let the sentence wrap rather than push the page sideways. */
@media (max-width: 360px) {
  .nowrap {
    white-space: normal;
  }
}
.word {
  appearance: none;
  background: none;
  border: 0;
  padding: 0 6px;
  margin: 0 -2px;
  font: inherit;
  letter-spacing: inherit;
  color: var(--accent-text);
  cursor: pointer;
  border-radius: 18px;
  text-decoration: underline dashed;
  text-decoration-thickness: 3px;
  text-underline-offset: 10px;
}
.word:hover {
  background: var(--accent-tint);
}
.word.on {
  background: var(--accent-tint);
  color: var(--accent-text);
  padding: 0 14px;
  text-decoration-style: solid;
  text-decoration-thickness: 4px;
}
.caret {
  font-size: 0.5em;
  margin-left: 0.25em;
  vertical-align: middle;
}
.status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
  margin-top: 18px;
  min-height: 40px; /* the same height with a pill, a message or neither: nothing below it moves */
}
.hint {
  margin: 0;
  font-size: 13px;
  color: var(--muted-foreground);
}
.hint a {
  font-weight: 700;
  color: var(--secondary);
}
.locate {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: none;
  border: 1px solid var(--secondary);
  color: var(--secondary);
  border-radius: var(--radius-pill);
  padding: 6px 12px;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}
.locate:hover:not(:disabled) {
  background: var(--secondary-tint);
}
.locate:disabled {
  opacity: 0.6;
  cursor: progress;
}
/* A saved destination is applied before anything shows (see destination.ts), so nothing jumps. If scripts
   never run, the content appears after two seconds anyway. */
:global(html.vf-saved) .landing {
  visibility: hidden;
  animation: vf-reveal 0s linear 2s forwards;
}
@keyframes vf-reveal {
  to {
    visibility: visible;
  }
}
.panel {
  margin-top: 18px;
  background: var(--background);
  border: 1px solid var(--border);
  border-radius: 20px;
  padding: 12px 22px 22px;
  box-shadow: var(--shadow-card);
  width: 1000px;
}
.panel[hidden] {
  display: none;
}
.panel-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 4px;
}
.label {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--muted-foreground);
}
.done {
  background: none;
  border: 0;
  font-weight: 700;
  color: var(--secondary);
  cursor: pointer;
  padding: 6px 4px;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.chips.one-row {
  flex-wrap: nowrap;
  gap: 6px;
}
.one-row .chip {
  flex: 1 1 0;
  justify-content: center;
  padding: 8px 6px;
  font-size: 12px;
  white-space: nowrap;
}
.chip {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  background: var(--muted);
  border-radius: var(--radius-pill);
  padding: 6px 18px;
  text-decoration: none;
  font-weight: 500;
  font-size: 13px;
}
.chip:hover {
  background: var(--secondary-light);
}
.chip.sel {
  background: var(--accent-strong);
  color: var(--accent-foreground);
  font-weight: 700;
}
.chip.dim {
  background: none;
  border: 1px dashed var(--input);
  color: var(--muted-foreground);
}
.n {
  font-weight: 500;
  opacity: 0.75;
}
.chip.sel .n {
  opacity: 1;
}
.sub {
  font-size: 13px;
  opacity: 0.7;
}
.sublabel {
  font-size: 13px;
  color: var(--muted-foreground);
}
.popular {
  margin-top: 14px;
  align-items: center;
}
.search {
  position: relative;
  margin: 14px 0 0;
}
.search .pin {
  position: absolute;
  left: 18px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--secondary);
}
.search input {
  width: 100%;
  border: 0;
  border-radius: 14px;
  background: var(--muted);
  padding: 13px 18px 13px 46px;
}
.suggest {
  list-style: none;
  margin: 6px 0 0;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: 16px;
  font-size: 13px;
  line-height: 1em;
}
.suggest a {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-radius: 10px;
  text-decoration: none;
  font-weight: 600;
}
.suggest a:hover,
.suggest a.active {
  background: var(--muted);
}
.none {
  padding: 10px 14px;
  color: var(--muted-foreground);
}
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}

.results {
  padding-top: 60px;
  padding-bottom: 92px;
}
.results-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 16px;
  border-bottom: 2px solid var(--foreground);
  padding-bottom: 8px;
}
.results-head h2 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 500;
  font-size: 24px;
}
.clear {
  font-weight: 700;
  color: var(--secondary);
}
.group > h3 {
  margin: 28px 0 6px;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: 22px;
}
.count {
  font-family: var(--font-body);
  font-weight: 500;
  font-size: 14px;
  color: var(--muted-foreground);
  margin-left: 6px;
}
.rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.card {
  display: flex;
  gap: 20px;
  align-items: center;
  border-bottom: 1px solid var(--border);
  padding: 16px 0;
}
.body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.body p {
  margin: 0;
}
.tags {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
  font-size: 12px;
  font-weight: 700;
}
.tags .type {
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted-foreground);
}
.tags .type.festival {
  color: var(--accent-text);
}
.tags .country {
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--muted-foreground);
}
.tags .notice {
  margin-left: 0;
}
.name {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: 20px;
  line-height: 1.2;
}
.part {
  background: var(--accent-tint);
  color: var(--accent-ink);
  border-radius: 999px;
  padding: 4px 10px;
  font-family: var(--font-body);
  font-size: 12px;
  font-weight: 600;
}
.name a {
  text-decoration: none;
}
.name a:hover {
  text-decoration: underline;
}
.line {
  color: var(--muted-foreground);
  font-size: 14px;
}
.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 14px;
  font-size: 14px;
}
.facts .where {
  color: var(--muted-foreground);
}
.facts .cost {
  font-weight: 600;
}
.map {
  color: var(--secondary);
  font-weight: 600;
  text-decoration: none;
}
.aside {
  flex: none;
  align-self: center;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  max-width: 360px;
}
.official {
  border: 1px solid var(--secondary);
  color: var(--muted-foreground);
  background: transparent;
  border-radius: var(--radius-pill);
  padding: 6px 16px;
  font-weight: 600;
  font-size: 14px;
  text-decoration: none;
  white-space: nowrap;
}
.official:hover {
  background: var(--muted);
}
.source {
  margin: 0;
  font-size: 12px;
  color: var(--muted-foreground);
  text-align: right;
  overflow-wrap: anywhere;
}
.tile {
  position: relative;
  overflow: hidden;
  width: 76px;
  height: 76px;
  flex: none;
  border-radius: 18px;
  background: var(--inverse); /* a listing with no category */
  color: var(--inverse-foreground);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.art {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  opacity: 0.4;
}
.day,
.month {
  position: relative; /* above the drawing */
}
.day {
  font-family: var(--font-display);
  font-size: 32px;
  font-weight: 600;
  line-height: 1;
}
.day.tba {
  font-size: 20px;
}
.month {
  letter-spacing: 0.14em;
  text-transform: uppercase;
  min-height: 1em;
  margin-top: -2px;
  font-size: 12px;
  font-weight: 700;
}
b {
  font-weight: 700;
}
.notice {
  margin-left: 8px;
  font-size: 12px;
  font-weight: 700;
  color: var(--accent-text);
  background: var(--accent-tint);
  border-radius: var(--radius-pill);
  padding: 2px 8px;
}
.empty {
  margin-top: 28px;
  background: var(--muted);
  border-radius: var(--radius-card);
  padding: 28px;
}
.empty h3 {
  margin: 0 0 6px;
  font-family: var(--font-display);
  font-size: 22px;
}
.empty p {
  margin: 0 0 16px;
  color: var(--muted-foreground);
}
.btn {
  display: inline-block;
  background: var(--foreground);
  color: var(--background);
  text-decoration: none;
  font-weight: 700;
  border-radius: var(--radius-pill);
  padding: 12px 22px;
}

.festivals {
  padding-top: 80px;
}
.section-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 16px;
  margin-bottom: 14px;
}
.section-head h2 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: 28px;
}
.section-hint {
  margin: 0 0 0 auto;
  font-size: 14px;
  color: var(--muted-foreground);
}
.section-head p {
  margin: 0;
  font-size: 14px;
  color: var(--muted-foreground);
}
.fest-row {
  list-style: none;
  margin: 0;
  padding: 0 0 6px;
  display: flex;
  gap: 14px;
  overflow-x: auto;
  scrollbar-width: none; /* the arrows are the navigation */
}
.fest-row::-webkit-scrollbar {
  display: none;
}
.slider-nav {
  display: flex;
  gap: 8px;
  visibility: hidden; /* takes its space from the start, so showing it moves nothing */
}
.slider-nav.on {
  visibility: visible;
}
.arrow {
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border: 1px solid var(--secondary);
  border-radius: var(--radius-pill);
  background: var(--background);
  color: var(--foreground);
  cursor: pointer;
}
.arrow:hover:not(:disabled) {
  background: var(--muted);
}
.arrow:disabled {
  opacity: 0.35;
  cursor: default;
}
.fest-row li {
  flex: none;
}
.fest {
  width: 280px;
  height: 100%;
  min-height: 180px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 18px;
  border-radius: 22px;
  background: var(--inverse);
  color: var(--inverse-foreground);
  text-decoration: none;
  border: 2px solid transparent;
}
.fest:hover {
  box-shadow: var(--shadow-card);
}
.fest.sel {
  border-color: var(--primary);
}
.fest-tag {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: var(--primary-light);
}
.fest b {
  font-family: var(--font-display);
  font-size: 22px;
  line-height: 1.15;
  font-weight: 400;
}
.fest-when {
  font-size: 13px;
  color: var(--secondary-light);
}
.fest-during {
  margin-top: auto;
  font-size: 13px;
  font-weight: 600;
}
.fest-during.none {
  font-weight: 400;
  color: var(--secondary-light);
}
.fest.all {
  justify-content: center;
  background: var(--secondary-tint);
  color: var(--muted-foreground);
}
.fest.all .fest-during {
  margin-top: 0;
}
.kinds {
  display: inline-flex;
  background: var(--muted);
  border-radius: var(--radius-pill);
  padding: 4px;
  flex: none;
}
.kinds a {
  text-decoration: none;
  padding: 7px 16px;
  border-radius: var(--radius-pill);
  font-size: 14px;
  font-weight: 600;
}
.kinds a.on {
  background: var(--foreground);
  color: var(--background);
}
.during-line {
  margin: 14px 0 0;
  font-size: 15px;
  color: var(--muted-foreground);
}
.during-line a {
  font-weight: 700;
  color: var(--secondary);
  margin-left: 6px;
}
.empty-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}
.btn.ghost {
  background: none;
  color: var(--foreground);
  border: 1px solid var(--foreground);
}
.more-row {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: 20px;
}
.more {
  background: var(--foreground);
  color: var(--background);
  border: 0;
  border-radius: var(--radius-pill);
  padding: 13px 24px;
  font-weight: 700;
  cursor: pointer;
}
.shown {
  font-size: 14px;
  color: var(--muted-foreground);
}
@media (max-width: 640px) {
  .status {
    min-height: 92px;
  }
  .section-head {
    align-items: center;
  }
  .section-hint {
    display: none;
  }
  .section-head h2 {
    flex: 1;
    min-width: 0;
    font-size: 22px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .arrow {
    width: 36px;
    height: 36px;
  }
  .fest {
    width: 250px;
  }
  .results-head {
    flex-wrap: wrap;
  }
  .chips.one-row {
    display: grid;
    gap: 6px;
  }
  .chips.what {
    grid-template-columns: repeat(4, 1fr);
  }
  .chips.when {
    grid-template-columns: repeat(6, 1fr);
  }
  .one-row .chip {
    padding: 8px 2px;
    font-size: 13px;
    gap: 3px;
  }
}
@media (max-width: 480px) {
  .top {
    padding-top: 60px;
  }
  .card {
    flex-wrap: wrap;
    gap: 10px 12px;
    padding: 12px;
  }
  .body {
    order: 3;
    flex: 1 1 100%;
  }
  .aside {
    order: 4;
    align-self: flex-start;
    align-items: flex-start;
    max-width: none;
  }
  .source {
    text-align: left;
  }
  .panel {
    padding: 16px;
    width: 100%;
  }
}

/* Motion: gentle, short, and off for anyone who asks their device for less of it. */
@keyframes landFloat {
  0%,
  100% {
    transform: translateY(0) rotate(var(--r));
  }
  50% {
    transform: translateY(-8px) rotate(var(--r));
  }
}
@keyframes landWord {
  0%,
  100% {
    text-decoration-color: currentColor;
  }
  50% {
    text-decoration-color: rgba(168, 75, 58, 0.25);
  }
}
/* Slides only (no fade), so the text is at full strength, and readable, from the first frame. */
@keyframes landSlide {
  from {
    transform: translateX(28px);
  }
  to {
    transform: none;
  }
}
@keyframes landPop {
  0% {
    transform: scale(0.88);
  }
  100% {
    transform: scale(1);
  }
}
@keyframes landWiggle {
  0%,
  100% {
    transform: rotate(0);
  }
  25% {
    transform: rotate(-7deg);
  }
  60% {
    transform: rotate(5deg);
  }
}
/* Three category drawings drift in the empty space above the sentence. */
.top {
  position: relative;
  isolation: isolate;
}
.drift {
  position: absolute;
  z-index: -1;
  top: 16px;
  right: var(--gutter, 24px);
  display: flex;
  gap: 12px;
  pointer-events: none;
}
.drifter {
  width: 64px;
  height: 64px;
  border-radius: 20px;
  display: grid;
  place-items: center;
  --r: -5deg;
  animation: landFloat 5.5s ease-in-out infinite;
}
.drifter:nth-child(2) {
  --r: 4deg;
  animation-duration: 6.5s;
  animation-delay: -2s;
}
.drifter:nth-child(3) {
  --r: -3deg;
  animation-duration: 6s;
  animation-delay: -4s;
}
@media (max-width: 700px) {
  .drift {
    display: none;
  }
}
/* The three changeable words pulse their underline a few times on arrival, to say "tap me". */
.word:not(.on) {
  animation: landWord 2.4s ease-in-out 3;
}
.sentence .word:nth-of-type(2) {
  animation-delay: 0.4s;
}
.sentence .word:nth-of-type(3) {
  animation-delay: 0.8s;
}
/* Festival cards slide in one after another, and lift on hover. */
.fest-row li {
  animation: landSlide 0.5s cubic-bezier(0.2, 0.7, 0.2, 1) backwards;
}
.fest-row li:nth-child(2) {
  animation-delay: 0.06s;
}
.fest-row li:nth-child(3) {
  animation-delay: 0.12s;
}
.fest-row li:nth-child(4) {
  animation-delay: 0.18s;
}
.fest-row li:nth-child(n + 5) {
  animation-delay: 0.24s;
}
.fest {
  transition:
    transform 0.2s ease,
    box-shadow 0.2s ease;
}
.fest:hover {
  transform: translateY(-4px);
}
/* Chips pop when picked; the date tile gives a little wiggle when its row is hovered. */
.chip {
  transition:
    background-color 0.15s ease,
    transform 0.15s ease;
}
.chip:hover {
  transform: translateY(-1px);
}
.chip.sel {
  animation: landPop 0.3s cubic-bezier(0.3, 1.6, 0.5, 1);
}
.card:hover .tile {
  animation: landWiggle 0.5s ease;
}
/* After the visitor changes a pick or asks for more, the rows that appear slide up into place (rows already
   there stay still, and the first view is left alone). */
.row-enter-active {
  transition:
    opacity 0.4s ease,
    transform 0.4s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.row-enter-from {
  opacity: 0;
  transform: translateY(14px);
}
@media (prefers-reduced-motion: reduce) {
  .drifter,
  .word:not(.on),
  .fest-row li,
  .chip.sel,
  .card:hover .tile {
    animation: none;
  }
  .row-enter-active {
    transition: none;
  }
  .fest,
  .chip {
    transition: none;
  }
  .fest:hover,
  .chip:hover {
    transform: none;
  }
}
</style>
