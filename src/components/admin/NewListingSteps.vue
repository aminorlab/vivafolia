<script setup lang="ts">
// The three steps of New listing (prototype/admin/new-listing.html): 1 Official page, 2 Details, 3 Check & publish.
defineProps<{ step: 1 | 2 | 3 }>();
const steps = ['Official page', 'Details', 'Check & publish'];
</script>

<template>
  <ol class="steps" aria-label="Progress">
    <template v-for="(label, i) in steps" :key="label">
      <li :aria-current="step === i + 1 ? 'step' : undefined">
        <span class="n" :class="{ on: step === i + 1, done: step > i + 1 }">
          <svg
            v-if="step > i + 1"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.4"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M5 12l5 5 9-10" />
          </svg>
          <template v-else>{{ i + 1 }}</template>
        </span>
        <span class="t" :class="{ on: step === i + 1 }">{{ label }}</span>
      </li>
      <span v-if="i < steps.length - 1" class="line" aria-hidden="true"></span>
    </template>
  </ol>
</template>

<style scoped>
.steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  gap: 22px;
  flex-wrap: wrap;
  align-items: center;
}
li {
  display: flex;
  gap: 10px;
  align-items: center;
}
.n {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--muted);
  color: var(--muted-foreground);
  display: grid;
  place-items: center;
  font-size: 13px;
  font-weight: 700;
}
.n.on {
  background: var(--primary);
  color: var(--foreground);
}
.n.done {
  background: var(--secondary);
  color: var(--secondary-foreground);
}
.t {
  font-size: 14px;
  color: var(--muted-foreground);
}
.t.on {
  font-weight: 700;
  color: var(--foreground);
}
.line {
  width: 32px;
  height: 1px;
  background: var(--input);
}
</style>
