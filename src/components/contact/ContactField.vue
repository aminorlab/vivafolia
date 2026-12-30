<script setup lang="ts">
// One labelled box on a /contact form: label (with a red * when it is required), a hint, the box, and its error (prototype/contact.html).
// The error shows only once the visitor has pressed Send, then follows what they type.
import { computed } from 'vue';

const props = defineProps<{
  id: string;
  label: string;
  modelValue: string;
  optional?: boolean;
  hint?: string;
  type?: 'text' | 'url' | 'email';
  rows?: number;
  placeholder?: string;
  autocomplete?: string;
  error?: string;
  maxlength?: number;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const described = computed(
  () =>
    [props.hint ? `h-${props.id}` : '', props.error ? `e-${props.id}` : '']
      .filter(Boolean)
      .join(' ') || undefined,
);
const onInput = (e: Event) =>
  emit('update:modelValue', (e.target as HTMLInputElement | HTMLTextAreaElement).value);
</script>

<template>
  <div class="field">
    <label :for="`f-${id}`"
      >{{ label }}<span v-if="!optional" class="req" aria-hidden="true">*</span></label
    >
    <span v-if="hint" :id="`h-${id}`" class="hint">{{ hint }}</span>
    <textarea
      v-if="rows"
      :id="`f-${id}`"
      class="in"
      :class="{ bad: error }"
      :rows="rows"
      :placeholder="placeholder"
      :aria-describedby="described"
      :aria-invalid="error ? 'true' : 'false'"
      :aria-required="optional ? undefined : 'true'"
      :maxlength="maxlength"
      :value="modelValue"
      @input="onInput"
    ></textarea>
    <input
      v-else
      :id="`f-${id}`"
      class="in"
      :class="{ bad: error }"
      :type="type ?? 'text'"
      :placeholder="placeholder"
      :autocomplete="autocomplete"
      :aria-describedby="described"
      :aria-invalid="error ? 'true' : 'false'"
      :aria-required="optional ? undefined : 'true'"
      :maxlength="maxlength"
      :value="modelValue"
      @input="onInput"
    />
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
.field {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
label {
  font-size: 15px;
  font-weight: 700;
  color: var(--foreground);
}
.req {
  color: var(--accent-strong);
  font-weight: 700;
  margin-left: 4px;
}
.hint {
  font-size: 13px;
  line-height: 1.5;
  color: var(--muted-foreground);
}
.in {
  font-family: inherit;
  font-size: 16px;
  color: var(--foreground);
  background: #fff;
  border: 1px solid rgba(36, 75, 80, 0.35);
  border-radius: 14px;
  padding: 13px 16px;
  width: 100%;
  box-sizing: border-box;
}
textarea.in {
  resize: vertical;
  line-height: 1.5;
}
.in:focus {
  outline: 3px solid var(--primary);
  outline-offset: 2px;
}
.in.bad {
  border-color: #d95d45;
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
