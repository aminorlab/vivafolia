<script setup lang="ts">
// A row of round choices: one of several (radio) or any of several (checkbox). Used for country, "Is it your
// event?", what's wrong and what you'd use (prototype/contact.html).
import { computed } from 'vue';

const props = defineProps<{
  id: string;
  label: string;
  options: readonly (readonly [string, string])[];
  modelValue: string | null | string[];
  multiple?: boolean;
  optional?: boolean;
  hint?: string;
  error?: string;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: string | null | string[]] }>();

const picked = (k: string) =>
  Array.isArray(props.modelValue) ? props.modelValue.includes(k) : props.modelValue === k;

function pick(k: string) {
  if (Array.isArray(props.modelValue)) {
    emit(
      'update:modelValue',
      picked(k) ? props.modelValue.filter((x) => x !== k) : [...props.modelValue, k],
    );
  } else {
    // "Is it your event?" is optional, so choosing the same answer again clears it; the others keep their pick.
    emit('update:modelValue', props.optional && picked(k) ? null : k);
  }
}
const described = computed(
  () =>
    [props.hint ? `h-${props.id}` : '', props.error ? `e-${props.id}` : '']
      .filter(Boolean)
      .join(' ') || undefined,
);
</script>

<template>
  <div
    :id="`f-${id}`"
    class="group"
    :role="multiple ? 'group' : 'radiogroup'"
    :aria-labelledby="`l-${id}`"
    :aria-describedby="described"
  >
    <span :id="`l-${id}`" class="lab"
      >{{ label }}<span v-if="optional" class="opt">Optional</span></span
    >
    <span v-if="hint" :id="`h-${id}`" class="hint">{{ hint }}</span>
    <div class="row">
      <button
        v-for="[key, text] in options"
        :key="key"
        type="button"
        :role="multiple ? 'checkbox' : 'radio'"
        :aria-checked="picked(key)"
        :class="{ on: picked(key), bad: error && !picked(key) }"
        @click="pick(key)"
      >
        <svg
          v-if="picked(key)"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="3"
          aria-hidden="true"
        >
          <path d="M5 12l5 5L20 7" />
        </svg>
        {{ text }}
      </button>
    </div>
    <span v-if="error" :id="`e-${id}`" class="err">
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v6M12 16.5v.5" />
      </svg>
      {{ error }}
    </span>
  </div>
</template>

<style scoped>
.group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.lab {
  font-size: 15px;
  font-weight: 700;
  color: var(--foreground);
}
.opt {
  font-weight: 500;
  color: var(--muted-foreground);
  font-size: 13px;
  margin-left: 6px;
}
.hint {
  font-size: 13px;
  line-height: 1.5;
  color: var(--muted-foreground);
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
button {
  font-family: inherit;
  cursor: pointer;
  border: 1px solid rgba(36, 75, 80, 0.35);
  background: #fff;
  color: var(--foreground);
  border-radius: 999px;
  padding: 9px 15px;
  font-size: 15px;
  font-weight: 600;
}
button.bad {
  border-color: #d95d45;
}
button.on {
  border-color: var(--accent);
  background: var(--accent-strong);
  color: #fff;
  font-weight: 700;
  display: inline-flex;
  gap: 6px;
  align-items: center;
}
.err {
  display: flex;
  gap: 6px;
  align-items: center;
  font-size: 14px;
  font-weight: 600;
  color: var(--accent-text);
}
</style>
