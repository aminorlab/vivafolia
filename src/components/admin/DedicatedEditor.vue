<script setup lang="ts">
// The dedicated page editor (prototype/admin/dedicated-page.html; ADMIN.md 5a): page style, the blocks (written by
// you, plus the automatic ones shown as fixed rows), search text, the checklist, and Publish / Use the automatic page
// instead. Changes save themselves a moment after you stop typing.
import { computed, reactive, ref, watch } from 'vue';
import {
  DEFAULT_TITLE,
  KIND_LABEL,
  WRITTEN_KINDS,
  emptyBody,
  type WrittenKind,
} from '../../lib/admin/dedicated-kinds';
import type { DedicatedData, DedicatedSection } from '../../lib/admin/dedicated';
import PhotoField, { type PhotoValue } from './PhotoField.vue';

const props = defineProps<{ data: DedicatedData }>();

const data = ref<DedicatedData>(props.data);
const page = computed(() => data.value.page!);
interface Block extends DedicatedSection {
  key: number;
}
let nextKey = 1;
const withKey = (s: DedicatedSection): Block => ({
  ...JSON.parse(JSON.stringify(s)),
  key: nextKey++,
});

const form = reactive({
  style: props.data.page!.style as 'feature' | 'cinematic',
  seo_title: props.data.page!.seo_title,
  seo_description: props.data.page!.seo_description,
  reviewed: !props.data.reviewDue,
});
const blocks = ref<Block[]>(props.data.sections.map(withKey));
const images = ref<PhotoValue[]>(JSON.parse(JSON.stringify(props.data.images ?? [])));
const open = ref<number | null>(null);
const hasGallery = computed(() => blocks.value.some((b) => b.kind === 'gallery'));
const note = ref('');
const error = ref('');
const busy = ref(false);
const saving = ref(false);

const published = computed(() => page.value.status === 'published');
const ready = computed(() => data.value.checklist.every((c) => c.ok));
const fullPath = computed(() => `vivafolia.com${data.value.path}`);
const seoTitle = computed(() => form.seo_title || data.value.auto.title);
const seoDescription = computed(() => form.seo_description || data.value.auto.description);

function apply(next: DedicatedData) {
  data.value = next;
  form.reviewed = !next.reviewDue;
}

let timer: ReturnType<typeof setTimeout> | undefined;
let dirty = false;
function touch(clearsReview = true) {
  dirty = true;
  if (clearsReview) form.reviewed = false;
  note.value = 'Saving…';
  clearTimeout(timer);
  timer = setTimeout(save, 900);
}

async function call(method: string, body: unknown): Promise<DedicatedData | null> {
  const res = await fetch(`/api/admin/listings/${data.value.listingId}/dedicated`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    error.value = json.error || 'Something went wrong.';
    return null;
  }
  error.value = '';
  return json as DedicatedData;
}

async function save() {
  if (saving.value) {
    timer = setTimeout(save, 400);
    return;
  }
  saving.value = true;
  dirty = false;
  const next = await call('PUT', {
    style: form.style,
    seo_title: form.seo_title,
    seo_description: form.seo_description,
    reviewed: form.reviewed,
    sections: blocks.value.map(({ kind, title, visible, body }) => ({
      kind,
      title,
      visible,
      body,
    })),
    images: images.value.map((p) => ({ ...p, caption: p.caption ?? '' })),
  });
  saving.value = false;
  if (next) {
    // keep what is on screen (the person may have kept typing); only the checklist and times come back
    data.value = { ...next, sections: data.value.sections };
    note.value = dirty ? 'Saving…' : 'Saved';
  } else note.value = 'Not saved';
}

// the tick saves on its own and doesn't clear itself
watch(
  () => form.reviewed,
  (v, old) => {
    if (v !== old && v) touch(false);
  },
);

async function action(name: 'publish' | 'unpublish') {
  clearTimeout(timer);
  if (dirty) await save();
  busy.value = true;
  const next = await call('POST', { action: name });
  busy.value = false;
  if (next) {
    apply(next);
    note.value = name === 'publish' ? 'Published.' : 'Back to the automatic page.';
  }
}

function addPhoto(value: PhotoValue | null) {
  if (value) images.value.push({ ...value, caption: value.caption ?? '' });
}
function setPhoto(i: number, value: PhotoValue | null) {
  if (value) images.value[i] = value;
  else images.value.splice(i, 1);
}

function add(kind: WrittenKind) {
  blocks.value.push(withKey({ kind, title: '', visible: true, body: emptyBody(kind) }));
  open.value = blocks.value[blocks.value.length - 1]!.key;
  touch();
}
function remove(i: number) {
  blocks.value.splice(i, 1);
  touch();
}
function move(i: number, by: number) {
  const j = i + by;
  if (j < 0 || j >= blocks.value.length) return;
  const [b] = blocks.value.splice(i, 1);
  blocks.value.splice(j, 0, b!);
  touch();
}

// small helpers for the block bodies
type Body = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const body = (b: Block) => b.body as Body;
const addTo = (b: Block, list: string, item: Record<string, unknown>) => {
  body(b)[list].push(item);
  touch();
};
const removeFrom = (b: Block, list: string, i: number) => {
  body(b)[list].splice(i, 1);
  touch();
};
const total = (b: Block) => (body(b).paragraphs as string[]).join('').length;

function summary(b: Block): string {
  const x = body(b);
  switch (b.kind) {
    case 'intro':
      return `${x.paragraphs.filter((p: string) => p.trim()).length} paragraphs · ${total(b)} / 800 characters`;
    case 'stats':
      return `${x.items.length} numbers${x.source_url ? '' : ' · source needed'}`;
    case 'places':
      return `${x.items.length} sites`;
    case 'gallery':
      return `Mosaic of ${Math.min(5, images.value.length)} · ${images.value.length} photos in total`;
    case 'plan':
      return `${x.items.length} tips`;
    default:
      return `${x.include_auto ? '1 automatic (when) + ' : ''}${x.items.length} written by you`;
  }
}
const spots = computed(() => {
  const out: { label: string; filled: boolean }[] = [];
  for (const b of blocks.value) {
    if (b.kind === 'intro') out.push({ label: 'About photo', filled: Boolean(body(b).image) });
    if (b.kind === 'places')
      for (const [i, it] of (body(b).items as { name: string; image: unknown }[]).entries())
        out.push({
          label: `Site ${i + 1}${it.name ? `: ${it.name}` : ''}`,
          filled: Boolean(it.image),
        });
  }
  return out;
});
const heading = (b: Block) => b.title || DEFAULT_TITLE[b.kind];
</script>

<template>
  <div class="dp">
    <nav class="crumbs" aria-label="Breadcrumb">
      <a href="/admin/listings">Listings</a><span>›</span>
      <a :href="`/admin/listings/${data.listingId}`">{{ data.name }}</a><span>›</span>
      <span>Dedicated page</span>
    </nav>

    <header class="head">
      <div>
        <p class="meta">
          <span class="status" :class="{ published }" data-status>{{
            published ? 'Published' : 'Draft'
          }}</span>
          <span class="saved" role="status" data-note>{{ note }}</span>
          <span v-if="data.owner.kind === 'series'" class="saved">
            · yearly series: kept for every edition</span
          >
        </p>
        <h1>{{ data.name }} · dedicated page</h1>
        <p class="sub">
          Replaces the automatic page at <b>{{ fullPath }}</b> once published.
        </p>
      </div>
      <div class="head-actions">
        <button
          v-if="published"
          type="button"
          class="btn"
          :disabled="busy"
          data-action="unpublish"
          @click="action('unpublish')"
        >
          Use the automatic page instead
        </button>
        <button
          v-else
          type="button"
          class="btn primary"
          :disabled="busy || !ready"
          data-action="publish"
          @click="action('publish')"
        >
          Publish page
        </button>
      </div>
    </header>
    <p v-if="error" class="error" role="alert" data-error>{{ error }}</p>

    <div class="cols">
      <div class="main">
        <section class="card">
          <h2>Page style</h2>
          <p class="sub">Same blocks and content, two looks. Switch any time; nothing is lost.</p>
          <div class="styles" role="radiogroup" aria-label="Page style">
            <label :class="{ on: form.style === 'feature' }">
              <input v-model="form.style" type="radio" value="feature" @change="touch()" />
              <b>Feature</b><span>Warm magazine layout: photo hero, zig-zag sites, mosaic.</span>
            </label>
            <label :class="{ on: form.style === 'cinematic' }">
              <input v-model="form.style" type="radio" value="cinematic" @change="touch()" />
              <b>Cinematic</b><span>Dark, full-bleed photos, big type.</span>
            </label>
          </div>
        </section>

        <section class="card">
          <h2>Blocks</h2>
          <p class="sub">
            Use the arrows to reorder. Automatic blocks update themselves from the listing.
          </p>
          <ol class="blocks">
            <li class="auto">
              <div>
                <b>Main photo, title, countdown and key facts</b><span class="kind">Hero</span>
                <p class="sub">
                  From the listing: its photo, dates, times, where, cost, organiser.
                </p>
              </div>
              <span class="who">Automatic</span>
              <a :href="`/admin/listings/${data.listingId}`">Edit in listing</a>
            </li>

            <li
              v-for="(b, i) in blocks"
              :key="b.key"
              :data-block="b.kind"
              :class="{ hidden: !b.visible }"
            >
              <div class="row">
                <span class="arrows">
                  <button
                    type="button"
                    :disabled="i === 0"
                    aria-label="Move up"
                    @click="move(i, -1)"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    :disabled="i === blocks.length - 1"
                    aria-label="Move down"
                    @click="move(i, 1)"
                  >
                    ↓
                  </button>
                </span>
                <div class="what">
                  <b>{{ heading(b) }}</b><span class="kind">{{ KIND_LABEL[b.kind] }}</span>
                  <p class="sub">{{ summary(b) }}</p>
                </div>
                <span class="who">Written by you</span>
                <label class="eye">
                  <input v-model="b.visible" type="checkbox" @change="touch()" />
                  {{ b.visible ? 'Shown' : 'Hidden' }}
                </label>
                <button
                  type="button"
                  class="linkish"
                  :aria-expanded="open === b.key"
                  data-edit
                  @click="open = open === b.key ? null : b.key"
                >
                  {{ open === b.key ? 'Close' : 'Edit' }}
                </button>
              </div>

              <div v-if="open === b.key" class="edit">
                <label class="field">
                  <span
                    >Heading <i>optional · default “{{ DEFAULT_TITLE[b.kind] }}”</i></span
                  >
                  <input v-model="b.title" type="text" maxlength="60" @input="touch()" />
                </label>

                <template v-if="b.kind === 'intro'">
                  <div v-for="(_, p) in body(b).paragraphs" :key="p" class="field">
                    <span>Paragraph {{ p + 1 }}</span>
                    <textarea
                      v-model="body(b).paragraphs[p]"
                      rows="4"
                      maxlength="800"
                      @input="touch()"
                    ></textarea>
                    <button
                      v-if="body(b).paragraphs.length > 1"
                      type="button"
                      class="linkish"
                      @click="removeFrom(b, 'paragraphs', p)"
                    >
                      Remove
                    </button>
                  </div>
                  <p class="sub">{{ total(b) }} / 800 characters, up to 3 paragraphs</p>
                  <label class="field"
                    ><span
                      >Words to colour <i>Cinematic only · copy a phrase from paragraph 1</i></span
                    ><input
                      v-model="body(b).highlight"
                      type="text"
                      maxlength="120"
                      @input="touch()"
                  /></label>
                  <div class="field">
                    <span>Photo beside the text <i>optional · tall works best</i></span>
                    <PhotoField
                      v-model="body(b).image"
                      :owner="data.listingId"
                      hint="About photo"
                      @change="touch()"
                    />
                  </div>
                  <button
                    v-if="body(b).paragraphs.length < 3"
                    type="button"
                    class="btn small"
                    @click="addTo(b, 'paragraphs', '')"
                  >
                    Add a paragraph
                  </button>
                </template>

                <template v-else-if="b.kind === 'stats'">
                  <div v-for="(it, n) in body(b).items" :key="n" class="pair">
                    <label class="field"
                      ><span>Number {{ n + 1 }}</span>
                      <input
                        v-model="it.value"
                        type="text"
                        maxlength="6"
                        placeholder="2M+"
                        @input="touch()"
                    /></label>
                    <label class="field"
                      ><span>Label</span>
                      <input
                        v-model="it.label"
                        type="text"
                        maxlength="40"
                        placeholder="visitors each year"
                        @input="touch()"
                    /></label>
                    <button type="button" class="linkish" @click="removeFrom(b, 'items', n)">
                      Remove
                    </button>
                  </div>
                  <button
                    v-if="body(b).items.length < 5"
                    type="button"
                    class="btn small"
                    @click="addTo(b, 'items', { value: '', label: '' })"
                  >
                    Add a number
                  </button>
                  <label class="field"
                    ><span>Where these numbers come from <i>required, a link</i></span>
                    <input
                      v-model="body(b).source_url"
                      type="url"
                      placeholder="https://…"
                      @input="touch()"
                  /></label>
                </template>

                <template v-else-if="b.kind === 'places'">
                  <div v-for="(it, n) in body(b).items" :key="n" class="item">
                    <p class="item-head">
                      <b>Site {{ n + 1 }}</b>
                      <button type="button" class="linkish" @click="removeFrom(b, 'items', n)">
                        Remove
                      </button>
                    </p>
                    <div class="pair">
                      <label class="field"
                        ><span>Name</span
                        ><input v-model="it.name" type="text" maxlength="60" @input="touch()"
                      /></label>
                      <label class="field"
                        ><span>Where <i>short · builds the Map link</i></span
                        ><input v-model="it.where" type="text" maxlength="80" @input="touch()"
                      /></label>
                    </div>
                    <label class="field"
                      ><span>What’s there <i>in your own words</i></span>
                      <textarea
                        v-model="it.what"
                        rows="3"
                        maxlength="320"
                        @input="touch()"
                      ></textarea>
                      <i>{{ it.what.length }} / 320</i></label
                    >
                    <div class="pair">
                      <label class="field"
                        ><span>One-line tagline <i>Cinematic only · “Ice, after dark.”</i></span
                        ><input v-model="it.tagline" type="text" maxlength="40" @input="touch()"
                      /></label>
                      <label class="field"
                        ><span>Getting there <i>Cinematic only · short</i></span
                        ><input
                          v-model="it.getting_there"
                          type="text"
                          maxlength="120"
                          @input="touch()"
                      /></label>
                    </div>
                    <div class="pair">
                      <label class="field"
                        ><span>Best time <i>optional tag</i></span
                        ><input v-model="it.best" type="text" maxlength="30" @input="touch()"
                      /></label>
                      <label class="field"
                        ><span>Hours <i>empty = from the listing</i></span
                        ><input
                          :value="it.hours ?? ''"
                          type="text"
                          maxlength="80"
                          @input="
                            it.hours = ($event.target as HTMLInputElement).value || null;
                            touch();
                          "
                      /></label>
                    </div>
                    <PhotoField
                      v-model="it.image"
                      :owner="data.listingId"
                      hint="Photo of this site"
                      @change="touch()"
                    />
                  </div>
                  <button
                    v-if="body(b).items.length < 8"
                    type="button"
                    class="btn small"
                    @click="
                      addTo(b, 'items', {
                        name: '',
                        where: '',
                        what: '',
                        best: '',
                        tagline: '',
                        getting_there: '',
                        hours: null,
                        map_url: null,
                        image: null,
                      })
                    "
                  >
                    Add a site
                  </button>
                </template>

                <template v-else-if="b.kind === 'plan'">
                  <div v-for="(it, n) in body(b).items" :key="n" class="item">
                    <label class="field"
                      ><span>Tip {{ n + 1 }}: lead-in</span
                      ><input
                        v-model="it.lead"
                        type="text"
                        maxlength="60"
                        placeholder="Pair it with Otaru."
                        @input="touch()"
                    /></label>
                    <label class="field"
                      ><span>Text</span
                      ><textarea
                        v-model="it.text"
                        rows="2"
                        maxlength="240"
                        @input="touch()"
                      ></textarea>
                    </label>
                    <button type="button" class="linkish" @click="removeFrom(b, 'items', n)">
                      Remove
                    </button>
                  </div>
                  <button
                    v-if="body(b).items.length < 8"
                    type="button"
                    class="btn small"
                    @click="addTo(b, 'items', { lead: '', text: '' })"
                  >
                    Add a tip
                  </button>
                </template>

                <template v-else-if="b.kind === 'gallery'">
                  <p class="sub">
                    The first 5 photos make the mosaic and the first 3 also show beside the title.
                    All of them open in “See all photos”.
                  </p>
                  <div class="item">
                    <p class="item-head">
                      <b>Words over a full-width photo</b>
                      <i>Cinematic only · uses your last photo</i>
                    </p>
                    <label class="field"
                      ><span>Heading <i>optional</i></span
                      ><input
                        v-model="body(b).statement_heading"
                        type="text"
                        maxlength="40"
                        @input="touch()"
                    /></label>
                    <label class="field"
                      ><span>Text</span
                      ><textarea
                        v-model="body(b).statement_text"
                        rows="2"
                        maxlength="240"
                        @input="touch()"
                      ></textarea>
                    </label>
                  </div>
                  <div v-for="(p, n) in images" :key="p.r2_key" class="item">
                    <p class="item-head">
                      <b>Photo {{ n + 1 }}</b>
                    </p>
                    <PhotoField
                      :model-value="p"
                      :owner="data.listingId"
                      with-caption
                      @update:model-value="setPhoto(n, $event)"
                      @change="touch()"
                    />
                  </div>
                  <PhotoField
                    v-if="images.length < 24"
                    :model-value="null"
                    :owner="data.listingId"
                    with-caption
                    hint="Add a photo to the gallery"
                    @update:model-value="addPhoto"
                    @change="touch()"
                  />
                </template>

                <template v-else>
                  <label class="check"
                    ><input v-model="body(b).include_auto" type="checkbox" @change="touch()" />
                    Start with the automatic “When is …?” answer</label
                  >
                  <div v-for="(it, n) in body(b).items" :key="n" class="item">
                    <label class="field"
                      ><span>Question {{ n + 1 }}</span
                      ><input v-model="it.q" type="text" maxlength="120" @input="touch()"
                    /></label>
                    <label class="field"
                      ><span>Answer</span
                      ><textarea
                        v-model="it.a"
                        rows="3"
                        maxlength="400"
                        @input="touch()"
                      ></textarea>
                    </label>
                    <button type="button" class="linkish" @click="removeFrom(b, 'items', n)">
                      Remove
                    </button>
                  </div>
                  <button
                    v-if="body(b).items.length < 8"
                    type="button"
                    class="btn small"
                    @click="addTo(b, 'items', { q: '', a: '' })"
                  >
                    Add a question
                  </button>
                </template>

                <p>
                  <button type="button" class="linkish danger" @click="remove(i)">
                    Delete this block
                  </button>
                </p>
              </div>
            </li>

            <li
              v-for="a in [
                'Festival week at a glance',
                'Past and upcoming dates',
                'Also on nearby',
                'Is this yours?',
              ]"
              :key="a"
              class="auto"
            >
              <div>
                <b>{{ a }}</b>
              </div>
              <span class="who">Automatic</span>
            </li>
          </ol>
          <p class="add">
            Add a block:
            <button
              v-for="k in WRITTEN_KINDS.filter((x) => x !== 'gallery' || !hasGallery)"
              :key="k"
              type="button"
              class="btn small"
              :data-add="k"
              @click="add(k)"
            >
              {{ KIND_LABEL[k] }}
            </button>
          </p>
        </section>

        <section class="card">
          <h2>Search</h2>
          <p class="sub">Leave empty and Vivafolia writes these for you.</p>
          <label class="field"
            ><span>Page title <i>max 60</i></span>
            <input
              v-model="form.seo_title"
              type="text"
              maxlength="60"
              name="seo_title"
              :placeholder="data.auto.title"
              @input="touch()"
            />
            <i>{{ form.seo_title.length }} / 60</i></label
          >
          <label class="field"
            ><span>Description <i>shown in search results, max 155</i></span>
            <textarea
              v-model="form.seo_description"
              rows="4"
              maxlength="155"
              name="seo_description"
              :placeholder="data.auto.description"
              @input="touch()"
            ></textarea>
            <i>{{ form.seo_description.length }} / 155</i></label
          >
          <div class="serp" data-serp>
            <span class="url">{{
              fullPath.replace(/\//g, ' › ').replace('vivafolia.com ›', 'vivafolia.com ›')
            }}</span>
            <span class="t">{{ seoTitle }}</span>
            <span class="d">{{ seoDescription }}</span>
          </div>
          <p class="sub">Same address as the automatic page, so search rankings carry over.</p>
        </section>
      </div>

      <aside class="side">
        <section class="card" data-card="checklist">
          <h2>Before you publish</h2>
          <ul class="checks">
            <li v-for="c in data.checklist" :key="c.text" :class="{ ok: c.ok }">
              <span class="tick" aria-hidden="true">{{ c.ok ? '✓' : '!' }}</span>
              <span
                >{{ c.text }} <i v-if="!c.ok && c.hint" class="hint">{{ c.hint }}</i></span
              >
            </li>
          </ul>
          <label class="check"
            ><input v-model="form.reviewed" type="checkbox" name="reviewed" /> I’ve read the whole
            page</label
          >
        </section>
        <section class="card" data-card="photos">
          <h2>Photos on this page</h2>
          <ul class="spots">
            <li>
              <span :class="['dot', { on: data.heroPhoto }]"></span>Main photo (hero)
              <i>{{ data.heroPhoto ? 'From the listing' : 'Uses the category drawing' }}</i>
            </li>
            <li v-for="(s, i) in spots" :key="i">
              <span :class="['dot', { on: s.filled }]"></span>{{ s.label }}
              <i>{{ s.filled ? 'Added' : 'Empty' }}</i>
            </li>
            <li>
              <span :class="['dot', { on: images.length > 0 }]"></span>Gallery
              <i>{{ images.length }} {{ images.length === 1 ? 'photo' : 'photos' }}</i>
            </li>
          </ul>
          <p class="sub">Empty spots show the category drawing on the live page.</p>
        </section>
        <section class="card">
          <h2>Sources for this page</h2>
          <ul v-if="data.sources.length" class="sources">
            <li v-for="s in data.sources" :key="s.url">
              <a :href="s.url" target="_blank" rel="noopener">{{ s.domain }}</a>
              <span class="sub"
                >{{ s.note || 'listing source' }} ·
                {{ s.last_checked ? `checked ${s.last_checked}` : 'not checked yet' }}</span
              >
            </li>
          </ul>
          <p v-else class="sub">The listing has no sources yet.</p>
        </section>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.dp {
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.crumbs {
  display: flex;
  gap: 8px;
  font-size: 14px;
  color: var(--muted-foreground);
  flex-wrap: wrap;
}
.head {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
h1 {
  margin: 4px 0;
  font-family: var(--font-display);
  font-size: 30px;
  font-weight: 600;
}
h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 20px;
}
.meta {
  display: flex;
  gap: 10px;
  align-items: center;
  margin: 0;
  font-size: 13px;
}
.status {
  border-radius: 999px;
  padding: 3px 10px;
  background: var(--muted);
  font-weight: 600;
}
.status.published {
  background: var(--secondary);
  color: var(--secondary-foreground);
}
.saved,
.sub,
i {
  color: var(--muted-foreground);
  font-size: 13px;
  font-style: normal;
}
.sub {
  margin: 0;
}
.head-actions {
  display: flex;
  gap: 10px;
  align-items: flex-start;
}
.btn {
  font: inherit;
  font-weight: 600;
  border: 1px solid var(--input);
  background: var(--background);
  color: var(--foreground);
  border-radius: 12px;
  padding: 10px 16px;
  cursor: pointer;
}
.btn.primary {
  background: var(--secondary);
  color: var(--secondary-foreground);
  border-color: transparent;
}
.btn.small {
  padding: 6px 12px;
  font-size: 13px;
}
.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.error {
  margin: 0;
  color: var(--accent-text);
  font-weight: 600;
}
.cols {
  display: flex;
  gap: 20px;
  flex-wrap: wrap;
  align-items: flex-start;
}
.main {
  flex: 999 1 520px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.side {
  flex: 1 1 280px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.card {
  border: 1px solid var(--border);
  border-radius: 20px;
  padding: 20px 22px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.styles {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.styles label {
  flex: 1 1 220px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 12px 14px;
  cursor: pointer;
  font-size: 13px;
}
.styles label.on {
  border-color: var(--secondary);
  box-shadow: 0 0 0 1px var(--secondary);
}
.blocks {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.blocks > li {
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 12px 14px;
}
.blocks > li.auto {
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--muted);
}
.blocks > li.auto > div {
  flex: 1;
}
.blocks > li.hidden {
  opacity: 0.6;
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.what {
  flex: 1 1 200px;
}
.kind {
  margin-left: 8px;
  font-size: 12px;
  color: var(--muted-foreground);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 1px 8px;
}
.who {
  font-size: 12px;
  color: var(--muted-foreground);
}
.arrows {
  display: flex;
  flex-direction: column;
}
.arrows button {
  border: 0;
  background: none;
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
  padding: 2px 6px;
}
.arrows button:disabled {
  opacity: 0.25;
  cursor: default;
}
.eye {
  font-size: 13px;
  display: flex;
  gap: 6px;
  align-items: center;
}
.linkish {
  font: inherit;
  background: none;
  border: 0;
  color: var(--primary, #1f6b73);
  text-decoration: underline;
  cursor: pointer;
  padding: 0;
}
.linkish.danger {
  color: var(--accent-text);
}
.edit {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
  font-weight: 600;
  flex: 1;
}
.field input,
.field textarea {
  font: inherit;
  font-size: 14px;
  font-weight: 400;
  border: 1px solid var(--input);
  border-radius: 12px;
  padding: 9px 12px;
  background: var(--background);
  color: var(--foreground);
}
.pair {
  display: flex;
  gap: 12px;
  align-items: flex-end;
  flex-wrap: wrap;
}
.item {
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.item-head {
  display: flex;
  justify-content: space-between;
  margin: 0;
}
.add {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
  margin: 4px 0 0;
  font-size: 14px;
}
.check {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 14px;
}
.checks {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  font-size: 14px;
}
.checks li {
  display: flex;
  gap: 10px;
}
.tick {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 12px;
  font-weight: 700;
  background: var(--accent-strong);
  color: #fff;
  flex: none;
}
.checks li.ok .tick {
  background: var(--secondary);
}
.hint {
  display: block;
}
.serp {
  display: flex;
  flex-direction: column;
  gap: 2px;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 12px 14px;
}
.serp .url {
  font-size: 12px;
  color: var(--muted-foreground);
}
.serp .t {
  font-size: 17px;
  color: #1a0dab;
}
.serp .d {
  font-size: 13px;
}
.spots {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 14px;
}
.spots li {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--border);
}
.dot.on {
  background: var(--secondary);
}
.sources {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 14px;
}
.sources li {
  display: flex;
  flex-direction: column;
}
</style>
