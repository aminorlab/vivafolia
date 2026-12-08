<script setup lang="ts">
// The landing page: the sentence ("Show me everything, anywhere, coming up next."), its three panels and the
// list below. Vue renders it on the server from the URL's picks, so the first view reads well before
// JavaScript loads; in the browser it only re-filters the rows it was given and keeps the URL in step.
// Without JavaScript every chip is a normal link to the same page with ?country=&place=&category=&month=.
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import type { MonthSlot } from '../lib/country-view';
import {
  panelCounts,
  picksToQuery,
  resultGroups,
  sentenceWords,
  visibleRows,
  type CategoryOpt,
  type CountryOpt,
  type LandingRow,
  type PlaceOpt,
  type Picks,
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
const anyPick = computed(
  () => picks.category !== null || picks.where !== null || picks.month !== null,
);
const catById = computed(() => new Map(props.categories.map((c) => [c.id, c])));

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const tileMonth = (r: LandingRow) =>
  r.start ? MONTHS[Number(r.start.slice(5, 7)) - 1] : r.hint ? MONTHS[r.hint - 1] : '';
const tileDay = (r: LandingRow) => (r.start ? String(Number(r.start.slice(8, 10))) : 'TBA');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ---- where panel: countries by region, popular places, and a search over both ----
const popular = computed(() => props.places.slice(0, 5));
const regions = computed(() => {
  const out = new Map<string, CountryOpt[]>();
  for (const c of props.countries) out.set(c.region, [...(out.get(c.region) ?? []), c]);
  return [...out];
});
const found = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return null;
  return {
    countries: props.countries.filter((c) => c.name.toLowerCase().includes(q)),
    places: props.places.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 8),
  };
});

/** The same page with some picks changed: the link every chip points to. */
function href(change: Partial<Picks>): string {
  return `/${picksToQuery({ ...picks, ...change })}`;
}

function go(change: Partial<Picks>, event: Event) {
  event.preventDefault();
  Object.assign(picks, change);
  history.replaceState(null, '', href({}));
}

const toggleCategory = (id: string, e: Event) =>
  go({ category: picks.category === id ? null : id }, e);
const toggleMonth = (m: number, e: Event) => go({ month: picks.month === m ? null : m }, e);
const isWhere = (type: 'country' | 'place', slug: string) =>
  picks.where?.type === type && picks.where.slug === slug;
const toggleWhere = (type: 'country' | 'place', slug: string, e: Event) =>
  go({ where: isWhere(type, slug) ? null : { type, slug } }, e);
const clearAll = (e: Event) => go({ category: null, where: null, month: null }, e);

function toggle(panel: 'what' | 'where' | 'when') {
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
onMounted(() => {
  document.addEventListener('keydown', onKey);
  document.addEventListener('click', onClickAway);
});
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey);
  document.removeEventListener('click', onClickAway);
});
</script>

<template>
  <div ref="root" class="landing">
    <section class="top container">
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
        <p class="hint">
          Tap the underlined words to change them. The list below updates as you go.
        </p>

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
          <div class="chips">
            <a
              v-for="c in categories"
              :key="c.id"
              class="chip"
              :class="{
                sel: picks.category === c.id,
                dim: !(counts.categories.get(c.id) ?? 0) && picks.category !== c.id,
              }"
              :href="href({ category: picks.category === c.id ? null : c.id })"
              :aria-pressed="picks.category === c.id"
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
          aria-label="Where to?"
        >
          <div class="panel-head">
            <span class="label">Where to?</span>
            <button type="button" class="done" @click="close(true)">Done</button>
          </div>
          <div class="chips">
            <a
              class="chip"
              :class="{ sel: !picks.where }"
              :href="href({ where: null })"
              :aria-pressed="!picks.where"
              @click="go({ where: null }, $event)"
              >Anywhere</a
            >
          </div>
          <label class="search">
            <span class="sr">Search a city, region or country</span>
            <input
              v-model="query"
              type="search"
              placeholder="Search a city, region or country"
              autocomplete="off"
            />
          </label>
          <template v-if="found">
            <div class="chips">
              <a
                v-for="c in found.countries"
                :key="'c' + c.slug"
                class="chip"
                :class="{ sel: isWhere('country', c.slug) }"
                :href="href({ where: { type: 'country', slug: c.slug } })"
                @click="toggleWhere('country', c.slug, $event)"
                >{{ c.name }} <span class="n">{{ counts.countries.get(c.slug) ?? 0 }}</span></a
              >
              <a
                v-for="p in found.places"
                :key="'p' + p.slug"
                class="chip"
                :class="{ sel: isWhere('place', p.slug) }"
                :href="href({ where: { type: 'place', slug: p.slug } })"
                @click="toggleWhere('place', p.slug, $event)"
                >{{ p.name }} <span class="sub">{{ p.countryName }}</span></a
              >
            </div>
            <p v-if="!found.countries.length && !found.places.length" class="none">
              Nothing listed there yet. Try a country, or clear the search.
            </p>
          </template>
          <template v-else>
            <p class="sublabel">Popular</p>
            <div class="chips">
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
            <div v-for="[region, list] in regions" :key="region" class="region">
              <p class="sublabel">{{ region }}</p>
              <div class="chips">
                <a
                  v-for="c in list"
                  :key="c.slug"
                  class="chip"
                  :class="{ sel: isWhere('country', c.slug) }"
                  :href="href({ where: { type: 'country', slug: c.slug } })"
                  @click="toggleWhere('country', c.slug, $event)"
                  >{{ c.name }} <span class="n">{{ counts.countries.get(c.slug) ?? 0 }}</span></a
                >
              </div>
            </div>
          </template>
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
          <div class="chips">
            <a
              v-for="(s, i) in slots"
              :key="s.from"
              class="chip"
              :class="{
                sel: picks.month === s.month,
                dim: !counts.months[i] && picks.month !== s.month,
              }"
              :href="href({ month: picks.month === s.month ? null : s.month })"
              :aria-pressed="picks.month === s.month"
              @click="toggleMonth(s.month, $event)"
              >{{ s.label }} <span class="n">{{ counts.months[i] }}</span></a
            >
          </div>
        </div>
      </div>
    </section>

    <section class="results container" aria-labelledby="results-h">
      <div class="results-head">
        <h2 id="results-h">{{ plural(visible.length, 'listing', 'listings') }}, soonest first</h2>
        <a
          v-if="anyPick"
          class="clear"
          :href="href({ category: null, where: null, month: null })"
          @click="clearAll"
          >Clear my picks</a
        >
      </div>

      <div v-if="!visible.length" class="empty">
        <h3>Nothing listed for those picks yet</h3>
        <p>Try another month or place, or clear your picks to see everything.</p>
        <a class="btn" href="/" @click="clearAll">Clear my picks</a>
      </div>

      <section v-for="g in groups" :key="g.key" class="group">
        <h3>
          {{ g.title }}
          <span class="count">{{ plural(g.listings.length, 'listing', 'listings') }}</span>
        </h3>
        <ul class="rows">
          <li v-for="r in g.listings" :key="r.id">
            <a class="row" :href="r.path">
              <span class="tile">
                <span class="month">{{ tileMonth(r) }}</span>
                <span class="day" :class="{ tba: !r.start }">{{ tileDay(r) }}</span>
              </span>
              <span
                v-if="r.category && catById.get(r.category)"
                class="badge"
                aria-hidden="true"
                :style="{ background: catById.get(r.category)!.bg }"
              >
                <!-- The drawing is trusted: it is stored by the admin, never typed by visitors. -->
                <!-- eslint-disable vue/no-v-html -->
                <svg
                  viewBox="0 0 48 48"
                  width="36"
                  height="36"
                  v-html="catById.get(r.category)!.svg"
                />
                <!-- eslint-enable vue/no-v-html -->
              </span>
              <span class="text">
                <b
                  >{{ r.name }}<span v-if="r.notice" class="notice">{{ r.notice }}</span></b
                >
                <span class="meta">{{
                  [
                    r.when,
                    r.place,
                    picks.where ? '' : r.countryName,
                    r.kind === 'festival' ? 'Festival' : 'Event',
                  ]
                    .filter(Boolean)
                    .join(' · ')
                }}</span>
              </span>
              <span class="chev" aria-hidden="true">›</span>
            </a>
          </li>
        </ul>
      </section>
    </section>
  </div>
</template>

<style scoped>
.top {
  padding-top: 40px;
  padding-bottom: 8px;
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
  font-size: clamp(40px, 6.4vw, 74px);
  line-height: 1.1;
  letter-spacing: -0.03em;
}
.nowrap {
  white-space: nowrap;
}
.word {
  appearance: none;
  background: none;
  border: 0;
  padding: 0 6px;
  margin: 0 -2px;
  font: inherit;
  letter-spacing: inherit;
  color: var(--accent);
  cursor: pointer;
  border-radius: 18px;
  text-decoration: underline dashed;
  text-decoration-thickness: 3px;
  text-underline-offset: 8px;
}
.word:hover {
  background: var(--accent-tint);
}
.word.on {
  background: var(--accent-tint);
  color: var(--accent-ink);
  text-decoration-style: solid;
}
.caret {
  font-size: 0.4em;
  margin-left: 0.35em;
  vertical-align: 0.3em;
}
.hint {
  margin: 18px 0 0;
  font-size: 15px;
  color: var(--muted-foreground);
}
.panel {
  margin-top: 18px;
  max-width: 880px;
  background: var(--background);
  border: 1px solid var(--border);
  border-radius: 24px;
  padding: 20px 22px 22px;
  box-shadow: var(--shadow-card);
}
.panel[hidden] {
  display: none;
}
.panel-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 14px;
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
  gap: 10px;
}
.chip {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  background: var(--muted);
  border-radius: var(--radius-pill);
  padding: 10px 18px;
  text-decoration: none;
  font-weight: 500;
}
.chip:hover {
  background: var(--secondary-light);
}
.chip.sel {
  background: var(--accent);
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
  opacity: 0.8;
}
.sub {
  font-size: 13px;
  opacity: 0.7;
}
.sublabel {
  margin: 16px 0 8px;
  font-size: 13px;
  font-weight: 700;
  color: var(--muted-foreground);
}
.search {
  display: block;
  margin: 16px 0 0;
}
.search input {
  width: 100%;
  border: 1px solid var(--input);
  border-radius: var(--radius-pill);
  background: var(--background);
  padding: 11px 18px;
}
.none {
  margin: 12px 0 0;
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
  padding-top: 36px;
  padding-bottom: 72px;
}
.results-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 16px;
  border-bottom: 2px solid var(--foreground);
  padding-bottom: 14px;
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
.group h3 {
  margin: 28px 0 12px;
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
  gap: 12px;
}
.row {
  display: flex;
  gap: 16px;
  align-items: center;
  border: 1px solid var(--border);
  border-radius: 20px;
  padding: 14px 18px;
  text-decoration: none;
  color: var(--foreground);
  background: var(--background);
}
.row:hover {
  box-shadow: var(--shadow-card);
}
.tile {
  width: 58px;
  flex: none;
  border-radius: 14px;
  background: var(--muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 8px 0;
}
.month {
  font-size: 12px;
  font-weight: 700;
  color: var(--accent-text);
  min-height: 1em;
}
.day {
  font-family: var(--font-display);
  font-size: 24px;
  line-height: 1;
}
.day.tba {
  font-size: 16px;
  line-height: 1.5;
}
.badge {
  width: 44px;
  height: 44px;
  flex: none;
  border-radius: 11px;
  display: grid;
  place-items: center;
}
.text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}
b {
  font-weight: 700;
  font-size: 16px;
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
.meta {
  font-size: 14px;
  color: var(--muted-foreground);
}
.chev {
  color: var(--secondary);
  font-weight: 700;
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
@media (max-width: 480px) {
  .top {
    padding-top: 24px;
  }
  .row {
    gap: 12px;
    padding: 12px;
  }
  .panel {
    padding: 16px;
  }
}
</style>
