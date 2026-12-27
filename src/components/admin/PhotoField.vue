<script setup lang="ts">
// One photo on a dedicated page: choose a file, then say what it shows, who took it and where it is from (ADMIN.md 3a:
// alt text, credit and the source are required). Used for the About photo, each site and the gallery.
import { ref } from 'vue';
import { uploadPicture } from '../../lib/admin/picture-client';

export interface PhotoValue {
  r2_key: string;
  w: number;
  h: number;
  alt: string;
  credit: string;
  source: 'own' | 'licence' | 'permission';
  source_note: string;
  caption?: string;
}

const props = defineProps<{
  modelValue: PhotoValue | null;
  owner: string;
  /** "About photo · tall works best" */
  hint?: string;
  withCaption?: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: PhotoValue | null]; change: [] }>();

const busy = ref(false);
const message = ref('');

async function choose(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  busy.value = true;
  message.value = '';
  const result = await uploadPicture(file, 'pages', props.owner);
  busy.value = false;
  if (!result.ok) {
    message.value = result.message;
    return;
  }
  emit('update:modelValue', {
    r2_key: result.picture.key,
    w: result.picture.w,
    h: result.picture.h,
    alt: props.modelValue?.alt ?? '',
    credit: props.modelValue?.credit ?? '',
    source: props.modelValue?.source ?? 'own',
    source_note: props.modelValue?.source_note ?? '',
    ...(props.withCaption ? { caption: props.modelValue?.caption ?? '' } : {}),
  });
  emit('change');
}
function set<K extends keyof PhotoValue>(key: K, value: PhotoValue[K]) {
  if (!props.modelValue) return;
  emit('update:modelValue', { ...props.modelValue, [key]: value });
  emit('change');
}
</script>

<template>
  <div class="photo" data-photo>
    <div v-if="modelValue" class="shown">
      <img :src="`/img/${modelValue.r2_key}`" :alt="modelValue.alt" />
      <div class="fields">
        <label
          >Alt text <i>required: what it shows</i>
          <input
            :value="modelValue.alt"
            type="text"
            maxlength="160"
            data-alt
            @input="set('alt', ($event.target as HTMLInputElement).value)"
          />
        </label>
        <label
          >Credit <i>required, shown under the photo</i>
          <input
            :value="modelValue.credit"
            type="text"
            maxlength="120"
            data-credit
            @input="set('credit', ($event.target as HTMLInputElement).value)"
          />
        </label>
        <label
          >Where it’s from
          <select
            :value="modelValue.source"
            data-source
            @change="
              set('source', ($event.target as HTMLSelectElement).value as PhotoValue['source'])
            "
          >
            <option value="own">My own photo</option>
            <option value="licence">Free licence</option>
            <option value="permission">Organiser’s permission</option>
          </select>
        </label>
        <label v-if="modelValue.source !== 'own'"
          >{{
            modelValue.source === 'licence'
              ? 'Licence name and link'
              : 'Who gave permission, and when'
          }}
          <input
            :value="modelValue.source_note"
            type="text"
            maxlength="200"
            @input="set('source_note', ($event.target as HTMLInputElement).value)"
          />
        </label>
        <label v-if="withCaption"
          >Caption <i>optional</i>
          <input
            :value="modelValue.caption ?? ''"
            type="text"
            maxlength="120"
            @input="set('caption', ($event.target as HTMLInputElement).value)"
          />
        </label>
        <p class="row">
          <label class="pick small">
            Replace
            <input type="file" accept="image/jpeg,image/png,image/webp" @change="choose" />
          </label>
          <button
            type="button"
            class="linkish"
            @click="
              emit('update:modelValue', null);
              emit('change');
            "
          >
            Remove
          </button>
        </p>
      </div>
    </div>
    <label v-else class="pick">
      {{ busy ? 'Uploading…' : 'Add a photo' }}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        data-file
        :disabled="busy"
        @change="choose"
      />
    </label>
    <p v-if="hint && !modelValue" class="hint">{{ hint }} · at least 800 px wide</p>
    <p v-if="message" class="err" role="alert">{{ message }}</p>
    <p v-if="busy && modelValue" class="hint">Uploading…</p>
  </div>
</template>

<style scoped>
.photo {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.shown {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
}
.shown img {
  width: 160px;
  max-height: 200px;
  object-fit: cover;
  border-radius: 12px;
  border: 1px solid var(--border);
  align-self: flex-start;
}
.fields {
  flex: 1 1 260px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.fields label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
  font-weight: 600;
}
.fields input,
.fields select {
  font: inherit;
  font-size: 14px;
  font-weight: 400;
  border: 1px solid var(--input);
  border-radius: 12px;
  padding: 8px 12px;
  background: var(--background);
}
i,
.hint {
  font-style: normal;
  font-weight: 400;
  font-size: 12px;
  color: var(--muted-foreground);
  margin: 0;
}
.pick {
  display: inline-block;
  align-self: flex-start;
  border: 1px dashed var(--input);
  border-radius: 12px;
  padding: 10px 16px;
  font-weight: 600;
  cursor: pointer;
}
.pick.small {
  padding: 6px 12px;
  font-size: 13px;
  flex-direction: row;
}
.pick input {
  display: none;
}
.row {
  display: flex;
  gap: 14px;
  align-items: center;
  margin: 0;
}
.linkish {
  font: inherit;
  font-size: 13px;
  background: none;
  border: 0;
  color: var(--accent-text);
  text-decoration: underline;
  cursor: pointer;
  padding: 0;
}
.err {
  margin: 0;
  color: var(--accent-text);
  font-weight: 600;
  font-size: 13px;
}
</style>
