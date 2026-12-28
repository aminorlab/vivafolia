<script setup lang="ts">
// The Performance and Who's looking cards on a listing (prototype/admin/event.html and festival.html).
// The numbers come from one function (src/stats/listing-stats.ts) that the organiser report uses too.
import { computed } from 'vue';
import type { ListingStats } from '../../stats/listing-stats';

const props = defineProps<{ stats: ListingStats }>();

const num = (n: number) => n.toLocaleString('en-GB');
const day = (d: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${d}T00:00:00Z`),
  );
const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

const top = computed(() => Math.max(1, ...props.stats.daily.map((d) => d.n)));
const first = computed(() => props.stats.daily[0]?.day ?? props.stats.period.from);
const last = computed(() => props.stats.daily.at(-1)?.day ?? props.stats.period.to);
const chartLabel = computed(() => {
  const p = props.stats.peak;
  const range = `${day(first.value)} to ${day(last.value)}`;
  return p
    ? `Daily page views, ${range}; peak ${num(p.n)} on ${day(p.day)}`
    : `Daily page views, ${range}; none yet`;
});
const lead = computed(() => {
  const m = props.stats.audience?.median;
  if (m === null || m === undefined) return null;
  if (m === 0) return { before: '', bold: 'Most look while it’s on', after: '' };
  return {
    before: 'They look ',
    bold: `${m} ${plural(m, 'day')}`,
    after: ' before it starts (median)',
  };
});
</script>

<template>
  <section class="card" aria-labelledby="perf-h" data-card="performance">
    <h2 id="perf-h">Performance · last 30 days</h2>
    <div class="nums">
      <div class="num">
        <span class="label">Seen in lists</span>
        <span class="value" data-stat="seen">{{ num(stats.seen) }}</span>
      </div>
      <div class="num">
        <span class="label">Page views</span>
        <span class="value" data-stat="views">{{ num(stats.views) }}</span>
      </div>
      <div class="num">
        <span class="label">Clicks out</span>
        <span class="value" data-stat="clicks">{{ num(stats.clicks) }}</span>
        <span v-if="stats.clickRate" class="note">{{ stats.clickRate }} of times seen</span>
      </div>
    </div>
    <div class="chart" role="img" :aria-label="chartLabel">
      <span
        v-for="d in stats.daily"
        :key="d.day"
        :class="{ peak: stats.peak?.day === d.day }"
        :title="`${day(d.day)}: ${num(d.n)} page ${plural(d.n, 'view')}`"
        :style="{ height: d.n === 0 ? '2px' : `${Math.max(4, Math.round((d.n / top) * 64))}px` }"
      ></span>
    </div>
    <div class="axis" aria-hidden="true">
      <span>{{ day(first) }}</span>
      <span v-if="stats.peak">Peak {{ day(stats.peak.day) }} · {{ num(stats.peak.n) }}</span>
      <span>{{ day(last) }}</span>
    </div>
    <span v-if="stats.ranking" class="note" data-stat="ranking">{{ stats.ranking }}</span>
    <span v-if="stats.withEvents" class="note" data-stat="with-events"
      >With its {{ stats.withEvents.events }} {{ plural(stats.withEvents.events, 'event') }}:
      <b>{{ num(stats.withEvents.views) }} page views</b></span
    >
  </section>

  <section class="card" aria-labelledby="who-h" data-card="audience">
    <h2 id="who-h">Who’s looking</h2>
    <p v-if="!stats.audience" class="note" data-stat="not-enough">
      Not enough visits yet to show this.
    </p>
    <template v-else>
      <span v-if="stats.audience.abroad !== null" class="line"
        ><b data-stat="abroad">{{ stats.audience.abroad }}%</b> of page views from outside the
        country</span
      >
      <ul v-if="stats.audience.countries.length" class="bars">
        <li v-for="c in stats.audience.countries" :key="c.name">
          <span class="cname">{{ c.name }}</span>
          <span class="track"><span :style="{ width: `${c.width}%` }"></span></span>
          <span class="pct">{{ c.pct }}%</span>
        </li>
      </ul>
      <span v-if="lead" class="line"
        >{{ lead.before }}<b>{{ lead.bold }}</b
        >{{ lead.after }}</span
      >
      <template v-if="stats.searches">
        <span class="label">Found by searching</span>
        <span class="terms"
          ><span v-for="q in stats.searches" :key="q">{{ q }}</span></span
        >
      </template>
    </template>
  </section>
</template>

<style scoped>
.card {
  border: 1px solid var(--border);
  border-radius: 18px;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
h2 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 500;
  font-size: 18px;
}
.nums {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.num {
  flex: 1 1 64px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.label {
  font-size: 12px;
  font-weight: 700;
  color: var(--muted-foreground);
}
.value {
  font-family: var(--font-display);
  font-weight: 500;
  line-height: 1;
  font-size: 24px;
  font-variant-numeric: tabular-nums;
}
.note {
  font-size: 12px;
  color: var(--muted-foreground);
}
p.note,
span.note {
  margin: 0;
}
.chart {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 64px;
  border-bottom: 1px solid rgba(56, 50, 56, 0.25);
}
.chart span {
  flex: 1 1 0;
  min-width: 0;
  background: var(--secondary);
  border-radius: 4px 4px 0 0;
}
.chart span.peak {
  background: var(--accent-strong);
}
.axis {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--muted-foreground);
}
.line {
  font-size: 13px;
}
.line b {
  font-weight: 700;
}
.bars {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.bars li {
  display: grid;
  grid-template-columns: minmax(90px, 140px) 1fr 52px;
  gap: 10px;
  align-items: center;
  font-size: 13px;
}
.cname {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.track {
  height: 10px;
  background: var(--muted);
  border-radius: 999px;
  overflow: hidden;
}
.track span {
  display: block;
  height: 100%;
  background: var(--muted-foreground);
  border-radius: 999px;
}
.pct {
  text-align: right;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}
.terms {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.terms span {
  font-size: 12px;
  background: var(--muted);
  border-radius: 999px;
  padding: 4px 10px;
}
</style>
