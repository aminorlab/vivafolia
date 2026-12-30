<script setup lang="ts">
// The Country page's controls: the 12-month strip, "Into" category chips, the All / Festivals / Events
// switch, the count line and the empty state. The listing cards themselves are rendered by the server
// (so the page reads well before JavaScript loads); this island shows and hides them.
// Without JavaScript every control is a normal link to the same page with ?month=&category=&kind=.
import { computed, onMounted, reactive, watch } from 'vue';
import {
  categoryCounts,
  describeFilters,
  filtersToQuery,
  matches,
  monthCounts,
  type Filters,
  type Kind,
  type Meta,
  type MonthSlot,
} from '../lib/country-view';

const props = defineProps<{
  items: Meta[];
  slots: MonthSlot[];
  categories: { id: string; label: string }[];
  initial: Filters;
  countryName: string;
  countrySlug: string;
}>();

const state = reactive<Filters>({ ...props.initial });

const counts = computed(() => monthCounts(props.items, state, props.slots));
const catCounts = computed(() => categoryCounts(props.items, state, props.slots));
const visible = computed(() => props.items.filter((m) => matches(m, state, props.slots)));
const active = computed(
  () => state.month !== null || state.category !== null || state.kind !== null,
);
const label = computed(() => props.categories.find((c) => c.id === state.category)?.label ?? null);
const description = computed(() => describeFilters(state, label.value, props.slots));
const countText = computed(
  () => `${visible.value.length} ${visible.value.length === 1 ? 'listing' : 'listings'}`,
);
const pickedMonth = computed(() => props.slots.find((s) => s.month === state.month) ?? null);
const monthNames = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const emptyTitle = computed(() => {
  const bits: string[] = [];
  if (pickedMonth.value)
    bits.push(`in ${monthNames[pickedMonth.value.month - 1]} ${pickedMonth.value.year}`);
  const what = label.value ? `No ${label.value.toLowerCase()} listings` : 'Nothing listed';
  return `${what} ${bits.join(' ')} yet`.replace('  ', ' ');
});

/** The same page with some filters changed: the link every control points to. */
function href(change: Partial<Filters>): string {
  return `/${props.countrySlug}${filtersToQuery({ ...state, ...change })}`;
}

function go(change: Partial<Filters>, event: Event) {
  event.preventDefault();
  Object.assign(state, change);
  history.replaceState(null, '', href({}));
}

const toggleMonth = (m: number, e: Event) => go({ month: state.month === m ? null : m }, e);
const toggleCategory = (c: string, e: Event) =>
  go({ category: state.category === c ? null : c }, e);
const setKind = (k: Kind | null, e: Event) => go({ kind: k }, e);

/** Show and hide the server-rendered cards and month groups to match the filters. */
function sync() {
  const list = document.getElementById('country-list');
  if (!list) return;
  const ids = new Set(visible.value.map((m) => m.id));
  list.querySelectorAll<HTMLElement>('[data-card]').forEach((el) => {
    el.hidden = !ids.has(el.dataset.id ?? '');
  });
  list.querySelectorAll<HTMLElement>('[data-group]').forEach((g) => {
    const n = g.querySelectorAll('[data-card]:not([hidden])').length;
    g.hidden = n === 0;
    const c = g.querySelector('[data-group-count]');
    if (c) c.textContent = `${n} ${n === 1 ? 'listing' : 'listings'}`;
  });
  list.classList.toggle('flat', state.month !== null); // one group with everything on that month
  list.classList.toggle('filtered', active.value);
}

onMounted(sync);
watch(state, sync);
</script>

<template>
  <div class="explorer">
    <section class="block" aria-labelledby="when-h">
      <h2 id="when-h">When are you going?</h2>
      <ol class="months">
        <li v-for="(s, i) in slots" :key="s.month">
          <a
            :href="href({ month: state.month === s.month ? null : s.month })"
            class="month"
            :class="{
              on: state.month === s.month,
              quiet: state.month !== s.month && counts[i] === 0,
            }"
            :aria-current="state.month === s.month ? 'true' : undefined"
            @click="toggleMonth(s.month, $event)"
          >
            <span class="m">{{ s.label }}</span>
            <span class="n">{{ counts[i] || '–' }}</span>
            <span class="y">{{ s.year }}</span>
          </a>
        </li>
      </ol>

      <div v-if="categories.length" class="into">
        <span class="into-label">Into</span>
        <a
          v-for="c in categories"
          :key="c.id"
          :href="href({ category: state.category === c.id ? null : c.id })"
          class="chip"
          :class="{ on: state.category === c.id }"
          :aria-current="state.category === c.id ? 'true' : undefined"
          @click="toggleCategory(c.id, $event)"
        >
          {{ c.label }} <span class="chip-n">{{ catCounts.get(c.id) ?? 0 }}</span>
        </a>
      </div>
    </section>

    <div class="list-head">
      <div>
        <p class="count" aria-live="polite">{{ countText }}</p>
        <p class="desc">{{ description }}</p>
      </div>
      <div class="list-tools">
        <a
          v-if="active"
          class="clear"
          :href="`/${countrySlug}`"
          @click="go({ month: null, category: null, kind: null }, $event)"
          >Clear</a
        >
        <div class="switch" role="group" aria-label="Show">
          <a
            :href="href({ kind: null })"
            :class="{ on: state.kind === null }"
            @click="setKind(null, $event)"
            >All</a
          >
          <a
            :href="href({ kind: 'festival' })"
            :class="{ on: state.kind === 'festival' }"
            @click="setKind('festival', $event)"
            >Festivals</a
          >
          <a
            :href="href({ kind: 'event' })"
            :class="{ on: state.kind === 'event' }"
            @click="setKind('event', $event)"
            >Events</a
          >
        </div>
      </div>
    </div>

    <div v-if="visible.length === 0" class="empty">
      <h3>{{ emptyTitle }}</h3>
      <p>That doesn’t mean nothing’s on. If you know of one, tell us and we’ll check it.</p>
      <p class="empty-links">
        <a :href="`/contact?type=suggest&country=${countrySlug}`">Suggest an event ›</a>
        <a
          :href="`/${countrySlug}`"
          @click="go({ month: null, category: null, kind: null }, $event)"
          >See everything in {{ countryName }}</a
        >
      </p>
    </div>
  </div>
</template>

<style scoped>
.block {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
h2 {
  font-family: var(--font-display);
  font-weight: 600;
  font-size: 26px;
  line-height: 1.15;
  margin: 0;
}
.hint {
  margin: 0;
  color: var(--muted-foreground);
}
.months {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 8px;
}
.month {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 10px 0 9px;
  border-radius: 18px;
  text-decoration: none;
  background: var(--muted);
  color: var(--foreground);
  transition:
    background-color 0.15s ease,
    box-shadow 0.15s ease,
    transform 0.15s ease;
}
.month:hover {
  background: var(--accent-tint);
  box-shadow: inset 0 0 0 1px var(--accent);
  transform: translateY(-2px);
}
.month .m {
  font-weight: 700;
  font-size: 15px;
}
.month .n {
  font-family: var(--font-display);
  font-size: 22px;
  line-height: 1;
  color: var(--accent-text);
}
.month .y {
  font-size: 11px;
  color: var(--muted-foreground);
}
.month.quiet {
  color: var(--muted-foreground);
  background: var(--background);
  box-shadow: inset 0 0 0 1px var(--border);
}
.month.quiet .m {
  font-weight: 600;
}
.month.quiet .n {
  color: rgba(36, 75, 80, 0.45);
}
.month.on {
  background: var(--accent-strong);
  color: #fff;
}
.month.on:hover {
  background: var(--accent-strong);
  box-shadow: none;
}
.month.on .n {
  color: #fff;
}
.month.on .y {
  color: #fff;
  opacity: 0.85;
}
@media (max-width: 760px) {
  .months {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}
.into {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.into-label {
  font-weight: 700;
  font-size: 13px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted-foreground);
  margin-right: 4px;
}
.chip {
  border: 1px solid var(--input);
  border-radius: var(--radius-pill);
  padding: 7px 14px;
  text-decoration: none;
  font-weight: 600;
  font-size: 14px;
  background: #fff;
  color: var(--foreground);
  display: inline-flex;
  gap: 6px;
  align-items: center;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease,
    transform 0.15s ease;
}
.chip:hover {
  background: var(--accent-tint);
  border-color: var(--accent);
  transform: translateY(-1px);
}
.chip-n {
  color: var(--muted-foreground);
  font-weight: 500;
}
.chip.on {
  background: var(--accent-strong);
  color: #fff;
  font-weight: 700;
  border-color: var(--accent);
}
.chip.on:hover {
  background: var(--accent-strong);
}
.chip.on .chip-n {
  color: #fff;
  opacity: 0.85;
}
.list-head {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 24px;
  align-items: baseline;
  justify-content: space-between;
  margin-top: 36px;
  border-bottom: 2px solid var(--foreground);
  padding-bottom: 8px;
}
.count {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 500;
  font-size: 24px;
}
.desc {
  margin: 0;
  color: var(--muted-foreground);
  font-size: 14px;
}
.list-tools {
  display: flex;
  gap: 16px;
  align-items: center;
}
.clear {
  color: var(--secondary);
  font-weight: 700;
  text-decoration: none;
}
.clear:hover {
  text-decoration: underline;
}
.switch {
  display: inline-flex;
  background: var(--muted);
  border-radius: var(--radius-pill);
  padding: 4px;
  flex: none;
}
.switch a {
  padding: 7px 16px;
  border-radius: var(--radius-pill);
  text-decoration: none;
  font-weight: 600;
  font-size: 14px;
}
.switch a {
  transition: background-color 0.15s ease;
}
.switch a:hover:not(.on) {
  background: var(--background);
}
.switch a.on {
  background: var(--foreground);
  color: var(--background);
}
.empty {
  margin-top: 16px;
  background: var(--muted);
  border-radius: 20px;
  padding: 24px;
}
.empty h3 {
  margin: 0 0 6px;
  font-family: var(--font-display);
  font-size: 22px;
}
.empty p {
  margin: 0 0 8px;
}
.empty-links {
  display: flex;
  gap: 20px;
  flex-wrap: wrap;
}
.empty-links a {
  color: var(--secondary);
  font-weight: 700;
  text-decoration: none;
}
.empty-links a:hover {
  text-decoration: underline;
}
@media (prefers-reduced-motion: reduce) {
  .month,
  .chip {
    transition: none;
  }
  .month:hover,
  .chip:hover {
    transform: none;
  }
}
</style>
