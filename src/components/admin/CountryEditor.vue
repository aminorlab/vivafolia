<script setup lang="ts">
// Country details (prototype/admin/country.html): basics, tile photo, intro and cities, with a preview, the
// "Ready to be live" list and recent changes beside them. The Live switch acts straight away; the rest is saved with Save.
import { computed, reactive, ref } from 'vue';
import {
  parseCountryInput,
  readyChecks,
  type CountryInput,
  type ReadyCheck,
} from '../../lib/admin/country-input';
import type { Change, CityRow, Suggestion } from '../../lib/admin/country-service';
import { uploadPicture } from '../../lib/admin/picture-client';

interface Props {
  id: string;
  isLive: boolean;
  country: CountryInput;
  counts: { festivals: number; events: number; drafts: number };
  regions: string[];
  zones: string[];
  cities: CityRow[];
  suggestions: Suggestion[];
  changes: Change[];
  lastSaved: string | null;
  me: string;
}
const props = defineProps<Props>();

const form = reactive<CountryInput>(JSON.parse(JSON.stringify(props.country)) as CountryInput);
const saved = ref<CountryInput>(JSON.parse(JSON.stringify(props.country)) as CountryInput);
const live = ref(props.isLive);
const published = props.counts.festivals + props.counts.events;
const checks = ref<ReadyCheck[]>(
  readyChecks({
    published,
    tz: props.country.tz,
    intro: props.country.intro,
    image: props.country.image,
  }),
);
const serverErrors = ref<Record<string, string>>({});
const message = ref('');
const busy = ref('');
const photoMessage = ref('');
const fileInput = ref<HTMLInputElement | null>(null);

const zoneChoices = computed(() =>
  props.zones.includes(form.tz) ? props.zones : [form.tz, ...props.zones],
);
const regionChoices = computed(() =>
  props.regions.includes(form.region) ? props.regions : [form.region, ...props.regions],
);

const shape = computed<Record<string, string>>(() => {
  const r = parseCountryInput(form);
  return r.ok ? {} : r.errors;
});
const err = (field: string) => shape.value[field] ?? serverErrors.value[field] ?? '';
const dirty = computed(() => JSON.stringify(form) !== JSON.stringify(saved.value));
const canSave = computed(() => dirty.value && Object.keys(shape.value).length === 0 && !busy.value);

const places = computed(() => props.cities.map((c) => c.name));
function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}
const previewLine = computed(() => {
  const counts = `${plural(props.counts.festivals, 'festival', 'festivals')} · ${plural(props.counts.events, 'event', 'events')} coming up`;
  const where = places.value.slice(0, 3).join(', ');
  return where ? `${counts} · ${where}` : counts;
});
const cityCounts = (c: CityRow) => {
  const parts: string[] = [];
  if (c.festivals) parts.push(plural(c.festivals, 'festival', 'festivals'));
  if (c.events) parts.push(plural(c.events, 'event', 'events'));
  if (c.drafts) parts.push(plural(c.drafts, 'draft', 'drafts'));
  return parts.join(' · ');
};
const listingsLink = (city: string) =>
  `/admin/listings?country=${props.id}&q=${encodeURIComponent(city)}`;

// ───────────────────────── actions ─────────────────────────

type Reply = Record<string, unknown> & {
  message?: string;
  error?: string;
  errors?: Record<string, string>;
};
async function call(url: string, method: string, body: unknown) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Reply;
  return { ok: res.ok, data };
}
const OFFLINE = 'You look to be offline. Try again when you are back.';

async function save(): Promise<boolean> {
  if (!canSave.value) return !dirty.value;
  busy.value = 'save';
  message.value = '';
  serverErrors.value = {};
  const patch: Record<string, unknown> = {};
  for (const k of Object.keys(form) as (keyof CountryInput)[]) {
    if (JSON.stringify(form[k]) !== JSON.stringify(saved.value[k])) patch[k] = form[k];
  }
  try {
    const { ok, data } = await call(`/api/admin/countries/${props.id}`, 'PUT', patch);
    if (!ok) {
      serverErrors.value = data.errors ?? {};
      message.value = data.message ?? data.error ?? 'That didn’t save. Try again.';
      return false;
    }
    saved.value = JSON.parse(JSON.stringify(form)) as CountryInput;
    checks.value = readyChecks({ published, tz: form.tz, intro: form.intro, image: form.image });
    message.value = 'Saved.';
    return true;
  } catch {
    message.value = OFFLINE;
    return false;
  } finally {
    busy.value = '';
  }
}

async function setLive(next: boolean) {
  if (
    !next &&
    !window.confirm(
      `Hide ${props.country.name}? Its page, tile and listings come off the site. Nothing is deleted.`,
    )
  )
    return;
  if (dirty.value && !(await save())) return;
  busy.value = 'live';
  message.value = '';
  try {
    const { ok, data } = await call(`/api/admin/countries/${props.id}/live`, 'POST', {
      live: next,
    });
    if (!ok) {
      message.value = data.message ?? data.error ?? 'That didn’t work. Try again.';
      return;
    }
    window.location.reload();
  } catch {
    message.value = OFFLINE;
  } finally {
    busy.value = '';
  }
}

async function merge(s: Suggestion) {
  busy.value = 'merge';
  message.value = '';
  try {
    const { ok, data } = await call(`/api/admin/countries/${props.id}/merge`, 'POST', {
      from: s.from,
      to: s.to,
    });
    if (!ok) {
      message.value = data.message ?? data.error ?? 'That didn’t work. Try again.';
      return;
    }
    window.location.reload();
  } catch {
    message.value = OFFLINE;
  } finally {
    busy.value = '';
  }
}

async function choosePhoto(file: File | undefined | null) {
  if (!file) return;
  photoMessage.value = '';
  busy.value = 'photo';
  const result = await uploadPicture(file, 'countries', props.id);
  busy.value = '';
  if (!result.ok) {
    photoMessage.value = result.message;
    return;
  }
  form.image = { ...result.picture, alt: '', credit: '', focus_x: 50, focus_y: 50 };
}
const onPick = (e: Event) => {
  const input = e.target as HTMLInputElement;
  void choosePhoto(input.files?.[0]);
  input.value = '';
};
const useLeaf = () => {
  form.image = null;
  photoMessage.value = '';
};

function setFocus(e: PointerEvent) {
  if (!form.image) return;
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const pct = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
  form.image.focus_x = pct(((e.clientX - box.left) / box.width) * 100);
  form.image.focus_y = pct(((e.clientY - box.top) / box.height) * 100);
}
const onFocusDown = (e: PointerEvent) => {
  if (!form.image) return;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  setFocus(e);
};
const onFocusMove = (e: PointerEvent) => {
  if (form.image && (e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) setFocus(e);
};

const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const who = (email: string) => (email === props.me ? 'you' : email);
</script>

<template>
  <div class="editor">
    <nav class="crumbs" aria-label="Breadcrumb">
      <a href="/admin/countries">Countries</a><span aria-hidden="true">›</span
      ><span>{{ country.name }}</span>
    </nav>

    <div class="head">
      <div class="head-text">
        <span class="kicker"
          ><span class="eyebrow">Country · {{ form.region }}</span>
          <span class="status" :class="{ live }"
            ><span class="dot"></span>{{ live ? 'Live' : 'Hidden' }}</span
          ></span
        >
        <h1>{{ country.name }}</h1>
        <span class="sub"
          >{{ plural(counts.festivals, 'festival', 'festivals') }} ·
          {{ plural(counts.events, 'event', 'events') }} published ·
          {{ plural(counts.drafts, 'draft', 'drafts') }}
          <template v-if="lastSaved">· last saved {{ when(lastSaved) }}</template></span
        >
      </div>
      <div class="actions">
        <span class="switch-label"
          >{{ live ? 'Live on the site' : 'Hidden' }}
          <button
            type="button"
            role="switch"
            class="switch"
            :aria-checked="live"
            :aria-label="`${country.name} live`"
            :disabled="busy !== ''"
            @click="setLive(!live)"
          >
            <span class="knob"></span>
          </button>
        </span>
        <span v-if="!live" class="switch-label"
          >Show “Coming soon” page
          <button
            type="button"
            role="switch"
            class="switch"
            :aria-checked="form.coming_soon"
            aria-label="Show Coming soon page"
            @click="form.coming_soon = !form.coming_soon"
          >
            <span class="knob"></span>
          </button>
        </span>
        <a v-if="live" class="btn" :href="`/${country.slug}`" target="_blank" rel="noopener"
          >View Country page</a
        >
        <a class="btn" :href="`/admin/listings?country=${id}`">Show listings</a>
        <button type="button" class="btn primary" :disabled="!canSave" @click="save">
          {{ busy === 'save' ? 'Saving…' : 'Save' }}
        </button>
      </div>
    </div>
    <p v-if="message" class="notice" role="status">{{ message }}</p>

    <div class="cols">
      <div class="main">
        <!-- 1 Basics -->
        <section class="card">
          <div class="card-head">
            <h2><span class="num">1</span>Basics</h2>
            <span class="hint">used in links, the destination picker and dates</span>
          </div>
          <div class="row">
            <label class="field grow2">
              <span class="label"
                ><span class="name">Name</span><span class="hint">as shown on the site</span></span
              >
              <input
                id="f-name"
                v-model="form.name"
                type="text"
                :aria-invalid="Boolean(err('name'))"
              />
              <span v-if="err('name')" class="error">{{ err('name') }}</span>
            </label>
            <label class="field narrow">
              <span class="label"
                ><span class="name">Code</span><span class="hint">ISO · fixed</span></span
              >
              <input type="text" :value="id" disabled />
            </label>
            <label class="field grow2">
              <span class="label"
                ><span class="name">Page address</span
                ><span class="hint">vivafolia.com/{{ form.slug }}</span></span
              >
              <input
                id="f-slug"
                v-model="form.slug"
                type="text"
                :disabled="live"
                :aria-invalid="Boolean(err('slug'))"
              />
              <span v-if="live" class="hint left">Hide the country to change its address.</span>
              <span v-if="err('slug')" class="error">{{ err('slug') }}</span>
            </label>
          </div>
          <div class="row">
            <label class="field">
              <span class="label"
                ><span class="name">Region</span><span class="hint">groups the picker</span></span
              >
              <select id="f-region" v-model="form.region">
                <option v-for="r in regionChoices" :key="r" :value="r">{{ r }}</option>
              </select>
            </label>
            <label class="field">
              <span class="label"
                ><span class="name">Time zone</span
                ><span class="hint">default for its listings</span></span
              >
              <select id="f-tz" v-model="form.tz" :aria-invalid="Boolean(err('tz'))">
                <option v-for="z in zoneChoices" :key="z" :value="z">{{ z }}</option>
              </select>
              <span v-if="err('tz')" class="error">{{ err('tz') }}</span>
            </label>
          </div>
          <span class="hint left"
            >{{ country.name }} has one time zone. For countries with several (e.g. Indonesia,
            Australia), listings can set their own.</span
          >
        </section>

        <!-- 2 Tile photo -->
        <section class="card">
          <div class="card-head">
            <h2><span class="num">2</span>Tile photo</h2>
            <span class="hint">shown on the country tile and the top of the Country page</span>
          </div>
          <input
            ref="fileInput"
            class="sr"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Choose a photo"
            data-testid="country-photo-file"
            @change="onPick"
          />
          <div class="photo-row">
            <div
              class="tile-prev"
              :class="{ leaf: !form.image }"
              :role="form.image ? 'img' : undefined"
              :aria-label="
                form.image ? 'Tile preview. Drag to choose what stays in view.' : undefined
              "
              data-testid="country-focus"
              @pointerdown="onFocusDown"
              @pointermove="onFocusMove"
            >
              <img
                v-if="form.image"
                :src="`/img/${form.image.key}`"
                :alt="form.image.alt"
                :style="{ objectPosition: `${form.image.focus_x}% ${form.image.focus_y}%` }"
                draggable="false"
              />
              <svg v-else viewBox="0 0 96 96" width="70" height="70" aria-hidden="true">
                <path
                  d="M48 8C26 24 16 44 22 66c6 16 22 24 38 20 22-6 30-30 20-52-4-9-14-18-32-26z"
                  fill="#e98243"
                />
                <path
                  d="M48 20c-14 16-20 34-16 52"
                  fill="none"
                  stroke="#fffefc"
                  stroke-width="3"
                  stroke-linecap="round"
                />
              </svg>
              <span class="veil"></span>
              <span class="tile-text"
                ><b>{{ form.name }}</b
                ><span
                  >{{ plural(counts.festivals, 'festival', 'festivals') }} ·
                  {{ plural(counts.events, 'event', 'events') }}</span
                ></span
              >
            </div>
            <div class="photo-fields">
              <template v-if="form.image">
                <label class="field">
                  <span class="label"
                    ><span class="name">Photo credit</span
                    ><span class="hint">required with a photo; shown on the tile</span></span
                  >
                  <input
                    id="f-image.credit"
                    v-model="form.image.credit"
                    type="text"
                    maxlength="120"
                    placeholder="e.g. Photo: Angie Chua"
                    :aria-invalid="Boolean(err('image.credit'))"
                  />
                  <span v-if="err('image.credit')" class="error">{{ err('image.credit') }}</span>
                </label>
                <label class="field">
                  <span class="label"
                    ><span class="name">Alt text</span
                    ><span class="hint">describe the photo</span></span
                  >
                  <input
                    id="f-image.alt"
                    v-model="form.image.alt"
                    type="text"
                    maxlength="200"
                    placeholder="e.g. Snowy street lit by lanterns at night"
                    :aria-invalid="Boolean(err('image.alt'))"
                  />
                  <span v-if="err('image.alt')" class="error">{{ err('image.alt') }}</span>
                </label>
              </template>
              <div class="buttons">
                <button
                  type="button"
                  class="btn"
                  :disabled="busy === 'photo'"
                  @click="fileInput?.click()"
                >
                  {{
                    busy === 'photo'
                      ? 'Getting the photo ready…'
                      : form.image
                        ? 'Replace photo'
                        : 'Upload a photo'
                  }}
                </button>
                <button v-if="form.image" type="button" class="btn" @click="useLeaf">
                  Use leaf fallback
                </button>
              </div>
              <span v-if="form.image" class="hint left"
                >Drag on the tile to choose what stays in view.</span
              >
              <span v-if="photoMessage" class="error" role="alert">{{ photoMessage }}</span>
              <span class="hint left"
                >Only photos you own or are licensed to use. Never organiser photos without
                permission. JPG, PNG or WebP, at least 1200 px wide.</span
              >
            </div>
          </div>
        </section>

        <!-- 3 Country page -->
        <section class="card">
          <div class="card-head">
            <h2><span class="num">3</span>Country page</h2>
            <span class="hint">vivafolia.com/{{ form.slug }}</span>
          </div>
          <label class="field">
            <span class="label"
              ><span class="name">Country page intro</span
              ><span class="hint">{{ form.intro.length }} / 160 · in our own words</span></span
            >
            <textarea
              id="f-intro"
              v-model="form.intro"
              rows="2"
              :aria-invalid="Boolean(err('intro'))"
            ></textarea>
            <span v-if="err('intro')" class="error">{{ err('intro') }}</span>
          </label>
          <span class="hint left"
            >The rest of the page is automatic: on now, the 12-month calendar, listings grouped by
            month, Every year in {{ country.name }}, and the other countries.</span
          >
        </section>

        <!-- 4 Cities -->
        <section class="card">
          <div class="card-head">
            <h2><span class="num">4</span>Cities on Vivafolia · {{ cities.length }}</h2>
            <span class="hint">read only · from listing addresses</span>
          </div>
          <p v-if="cities.length === 0" class="hint left">
            No cities yet. They appear when a listing in {{ country.name }} has a city in its
            address.
          </p>
          <div v-else class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">City / town</th>
                  <th scope="col">State / region</th>
                  <th scope="col">Listings</th>
                  <th scope="col">e.g.</th>
                  <th scope="col"><span class="sr">Show listings</span></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="c in cities" :key="c.name">
                  <td class="cityname">{{ c.name }}</td>
                  <td>{{ c.region || '—' }}</td>
                  <td>{{ cityCounts(c) }}</td>
                  <td>{{ c.example }}</td>
                  <td class="right"><a :href="listingsLink(c.name)">Show listings</a></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-for="s in suggestions" :key="s.from + s.to" class="dupe">
            <span class="bang" aria-hidden="true">!</span>
            <span
              ><b>Possible duplicate spelling:</b> “{{ s.from }}” ({{
                s.drafts
                  ? plural(s.drafts, 'draft', 'drafts')
                  : plural(s.published, 'listing', 'listings')
              }}) looks like “{{ s.to }}”.
              <button type="button" class="linkish" :disabled="busy !== ''" @click="merge(s)">
                Merge into {{ s.to }}
              </button>
              updates the address on
              {{ s.drafts + s.published === 1 ? 'that listing' : 'those listings' }}.</span
            >
          </div>
          <span class="hint left"
            >Nothing to type here: cities and regions come from listing addresses. To fix a name,
            edit the listing (or merge spellings above). “Popular:” in the landing page’s where
            panel shows the cities with the most upcoming listings.</span
          >
        </section>
      </div>

      <div class="side">
        <section class="card small preview">
          <div class="pv-tile">
            <img
              v-if="form.image"
              :src="`/img/${form.image.key}`"
              alt=""
              :style="{ objectPosition: `${form.image.focus_x}% ${form.image.focus_y}%` }"
            />
            <span class="veil"></span>
            <b>{{ form.name }}</b>
          </div>
          <div class="pv-body">
            <span class="pv-title">Country page preview · vivafolia.com/{{ form.slug }}</span>
            <span>{{ form.intro || 'No intro yet.' }}</span>
            <span class="muted">{{ previewLine }}</span>
            <span class="muted"
              >Then: on now, a 12-month calendar, every listing by month, and Every year in
              {{ country.name }}.</span
            >
          </div>
        </section>

        <section class="card small ready">
          <h2>Ready to be live</h2>
          <ul class="checks">
            <li v-for="c in checks" :key="c.id" :class="{ bad: !c.ok }">
              <span class="mark" aria-hidden="true">{{ c.ok ? '✓' : '○' }}</span>
              <span class="what"
                >{{ c.label }}<span class="sr">{{ c.ok ? ' (done)' : ' (to do)' }}</span></span
              >
            </li>
          </ul>
          <span class="hint left"
            >Hiding a country takes its page, its tile and its listings off the site. Nothing is
            deleted.</span
          >
        </section>

        <section class="card small">
          <h2>Recent changes</h2>
          <ul v-if="changes.length" class="activity">
            <li v-for="(c, i) in changes" :key="i">
              <span>{{ c.text }}</span><span class="muted"
                >{{ who(c.who) }} · {{ when(c.at) }}</span
              >
            </li>
          </ul>
          <span v-else class="muted">Nothing yet.</span>
        </section>
      </div>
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
.status.live {
  color: var(--secondary);
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  border: 1.5px solid var(--muted-foreground);
  box-sizing: border-box;
}
.status.live .dot {
  background: var(--secondary);
  border-color: var(--secondary);
}
h1 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: 32px;
  letter-spacing: -0.02em;
}
.sub {
  font-size: 14px;
  color: var(--muted-foreground);
}
.actions {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}
.switch-label {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-size: 14px;
  font-weight: 600;
}
.switch {
  position: relative;
  width: 42px;
  height: 24px;
  border-radius: 999px;
  border: 0;
  background: var(--input);
  cursor: pointer;
  padding: 0;
}
.switch[aria-checked='true'] {
  background: var(--secondary);
}
.switch .knob {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #fff;
  transition: left 0.15s;
}
.switch[aria-checked='true'] .knob {
  left: 21px;
}
.switch:disabled {
  opacity: 0.6;
  cursor: wait;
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
.notice {
  margin: 0;
  background: var(--accent-tint);
  border-radius: 12px;
  padding: 12px 16px;
  font-size: 14px;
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
.num {
  font-size: 13px;
  color: var(--accent-text);
  margin-right: 8px;
}
.row {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  align-items: flex-start;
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
  flex: 2 1 220px;
}
.row > .field.narrow {
  flex: 0 1 110px;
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
.hint.left {
  text-align: left;
  font-size: 13px;
}
input[type='text'],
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
input:disabled {
  background: var(--muted);
  color: var(--muted-foreground);
}
textarea {
  resize: vertical;
}
input:focus-visible,
select:focus-visible,
textarea:focus-visible,
button:focus-visible,
a:focus-visible {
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
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
.photo-row {
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  align-items: flex-start;
}
.tile-prev {
  position: relative;
  width: 260px;
  height: 170px;
  flex: none;
  border-radius: 14px;
  overflow: hidden;
  background: var(--inverse, #244b50);
  cursor: crosshair;
  touch-action: none;
  display: grid;
  place-items: center;
}
.tile-prev.leaf {
  cursor: default;
}
.tile-prev img,
.pv-tile img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  user-select: none;
}
.veil {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(27, 58, 62, 0) 40%, rgba(27, 58, 62, 0.75));
  pointer-events: none;
}
.tile-text {
  position: absolute;
  left: 14px;
  bottom: 12px;
  display: flex;
  flex-direction: column;
  color: #fffefc;
  pointer-events: none;
}
.tile-text b {
  font-family: var(--font-display);
  font-size: 24px;
  font-weight: 500;
}
.tile-text span {
  font-size: 12px;
}
.photo-fields {
  flex: 1 1 260px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.buttons {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.table-wrap {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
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
.cityname {
  font-weight: 700;
}
.right {
  text-align: right;
  white-space: nowrap;
}
td a {
  color: var(--secondary);
  font-weight: 600;
  text-decoration: none;
}
.dupe {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  background: #fae8e2;
  border-radius: 12px;
  padding: 12px 14px;
  font-size: 14px;
  line-height: 1.5;
}
.bang {
  color: #a84b3a;
  font-weight: 700;
}
.linkish {
  font: inherit;
  font-weight: 600;
  background: none;
  border: 0;
  padding: 0;
  color: var(--secondary);
  cursor: pointer;
}
.linkish:disabled {
  opacity: 0.6;
}
.preview {
  padding: 0;
  gap: 0;
  overflow: hidden;
}
.pv-tile {
  position: relative;
  height: 150px;
  background: var(--inverse, #244b50);
  display: flex;
  align-items: flex-end;
  padding: 12px 14px;
  color: #fffefc;
}
.pv-tile b {
  position: relative;
  font-family: var(--font-display);
  font-size: 24px;
  font-weight: 500;
}
.pv-body {
  padding: 14px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 14px;
}
.pv-title {
  font-size: 12px;
  font-weight: 700;
}
.muted {
  color: var(--muted-foreground);
  font-size: 13px;
}
.ready {
  background: var(--secondary-tint);
  border-color: transparent;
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
.checks li.bad .mark {
  color: var(--accent-text);
}
.activity {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  font-size: 14px;
}
.activity li {
  display: flex;
  flex-direction: column;
}
</style>
