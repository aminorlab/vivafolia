<script setup lang="ts">
// Settings > Email sender: who emails are sent as, whether the domain's records are in place, and a test email.
import { computed, onMounted, ref } from 'vue';

interface Identity {
  name: string;
  address: string;
  replyTo: string;
}
type State = 'ok' | 'missing' | 'unknown';
interface Status {
  domain: string;
  spf: State;
  dkim: State;
  dmarc: State;
}
const form = ref<Identity>({ name: '', address: '', replyTo: '' });
const stored = ref('');
const status = ref<Status | null>(null);
const busy = ref(false);
const testing = ref(false);
const message = ref('');
const problem = ref('');
const errors = ref<Record<string, string>>({});
const ready = ref(false);

function take(body: { identity: Identity; status: Status }) {
  form.value = { ...body.identity };
  stored.value = JSON.stringify(body.identity);
  status.value = body.status;
}
onMounted(async () => {
  const res = await fetch('/api/admin/settings/email');
  if (res.ok) take(await res.json());
  ready.value = true;
});
const dirty = computed(() => JSON.stringify(form.value) !== stored.value);

async function call(method: string, payload?: unknown) {
  const res = await fetch('/api/admin/settings/email', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  return { ok: res.ok, body: await res.json().catch(() => ({})) };
}
async function save() {
  busy.value = true;
  message.value = problem.value = '';
  errors.value = {};
  const r = await call('PUT', form.value);
  busy.value = false;
  if (!r.ok) {
    problem.value = r.body.error ?? 'Couldn’t save.';
    errors.value = r.body.errors ?? {};
    return;
  }
  take(r.body);
  message.value = 'Saved. It’s in the Audit log.';
}
async function test() {
  testing.value = true;
  message.value = problem.value = '';
  const r = await call('POST', { action: 'test' });
  testing.value = false;
  if (r.ok) message.value = `A test email is on its way to ${r.body.sentTo}.`;
  else problem.value = r.body.error ?? 'The test email didn’t go out.';
}
const word: Record<State, string> = { ok: '✓', missing: 'not set', unknown: 'couldn’t check' };
</script>

<template>
  <div class="email">
    <div class="pair">
      <label
        >From name<input v-model="form.name" type="text" maxlength="60" data-email-name /><span
          v-if="errors.name"
          class="bad"
          >{{ errors.name }}</span
        ></label
      >
      <label
        >From address<input
          v-model="form.address"
          type="text"
          maxlength="120"
          data-email-address
        /><span v-if="errors.address" class="bad">{{ errors.address }}</span></label
      >
      <label
        >Reply-to address<input
          v-model="form.replyTo"
          type="text"
          maxlength="120"
          data-email-reply
        /><span v-if="errors.replyTo" class="bad">{{ errors.replyTo }}</span></label
      >
    </div>
    <div v-if="status" class="pills" data-dns>
      <span class="pill" :class="status.spf">SPF {{ word[status.spf] }}</span>
      <span class="pill" :class="status.dkim">DKIM {{ word[status.dkim] }}</span>
      <span class="pill" :class="status.dmarc">DMARC: {{ word[status.dmarc] }}</span>
    </div>
    <p v-if="status && status.dmarc === 'missing'" class="sub">
      Add a DMARC record so replies don’t land in spam.
    </p>
    <p v-if="status && (status.spf === 'missing' || status.dkim === 'missing')" class="sub">
      Emails from {{ status.domain }} may be refused until the records are added. Verify the domain
      in Resend first.
    </p>
    <p v-if="message" class="ok" role="status" data-email-ok>{{ message }}</p>
    <p v-if="problem" class="bad" role="alert" data-email-bad>{{ problem }}</p>
    <div class="buttons">
      <button
        type="button"
        class="go"
        :disabled="busy || !dirty || !ready"
        data-email-save
        @click="save"
      >
        {{ busy ? 'Saving…' : 'Save sender' }}
      </button>
      <button
        type="button"
        class="ghost"
        :disabled="testing || dirty"
        data-email-test
        @click="test"
      >
        {{ testing ? 'Sending…' : 'Send a test email' }}
      </button>
    </div>
    <p v-if="dirty" class="sub">Save the sender first, then send the test.</p>
  </div>
</template>

<style scoped>
.email {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.pair {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
}
label {
  flex: 1 1 220px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  font-weight: 700;
}
input {
  font: inherit;
  font-size: 15px;
  font-weight: 400;
  border: 1px solid var(--input);
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--background);
  color: var(--foreground);
  min-width: 0;
}
.pills {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.pill {
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 12px;
  font-weight: 700;
  background: var(--muted);
  color: var(--muted-foreground);
}
.pill.ok {
  background: #e5eceb;
  color: #244b50;
}
.pill.missing {
  background: #f3ba96;
  color: #383238;
}
.sub {
  margin: 0;
  font-size: 13px;
  color: var(--muted-foreground);
}
.buttons {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.go,
.ghost {
  font: inherit;
  font-weight: 700;
  border-radius: 12px;
  padding: 10px 16px;
  cursor: pointer;
}
.go {
  border: 0;
  background: var(--accent-strong);
  color: #fff;
}
.ghost {
  border: 1px solid var(--input);
  background: var(--background);
  color: var(--foreground);
}
.go:disabled,
.ghost:disabled {
  opacity: 0.5;
  cursor: default;
}
.ok {
  margin: 0;
  color: var(--secondary);
  font-weight: 600;
}
.bad {
  margin: 0;
  color: var(--destructive, #b3261e);
  font-size: 14px;
  font-weight: 400;
}
</style>
