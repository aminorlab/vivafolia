<script setup lang="ts">
// Saved replies inside Settings > Inbox and replies. Each one can be edited or put back to its original wording;
// every change is logged. {name}, {listing}, {event}, {link}, {change} and {domain} are filled in when it's used.
import { onMounted, ref } from 'vue';

interface Reply {
  id: string;
  type: string;
  label: string;
  subject: string;
  body: string;
  edited: boolean;
}
const TYPE: Record<string, string> = {
  suggest: 'Suggestions',
  correct: 'Corrections',
  claim: 'Claims',
  remove: 'Removals',
};
const replies = ref<Reply[]>([]);
const open = ref('');
const subject = ref('');
const body = ref('');
const busy = ref(false);
const problem = ref('');
const saved = ref('');

async function load() {
  const res = await fetch('/api/admin/settings/replies');
  if (res.ok) replies.value = ((await res.json()) as { replies: Reply[] }).replies;
}
onMounted(load);

function edit(r: Reply) {
  open.value = r.id;
  subject.value = r.subject;
  body.value = r.body;
  problem.value = '';
  saved.value = '';
}
async function send(payload: Record<string, unknown>) {
  busy.value = true;
  problem.value = '';
  const res = await fetch('/api/admin/settings/replies', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const out = await res.json().catch(() => ({}));
  busy.value = false;
  if (!res.ok) {
    problem.value = out.error ?? 'Couldn’t save.';
    return;
  }
  replies.value = out.replies;
  open.value = '';
  saved.value = 'Saved. It’s in the Audit log.';
}
const preview = (t: string) => (t.length > 110 ? `${t.slice(0, 110).replace(/\s+\S*$/, '')}…` : t);
const firstLine = (t: string) => t.split('\n').find((l) => l.trim() && !/^Hi /.test(l)) ?? t;
</script>

<template>
  <div class="replies">
    <b class="title">Saved replies</b>
    <p v-if="saved" class="ok" role="status" data-reply-saved>{{ saved }}</p>
    <div v-for="r in replies" :key="r.id" class="reply" :data-reply="r.id">
      <div class="row">
        <span class="text"
          ><b>{{ r.label }}</b
          ><span class="sub">{{ TYPE[r.type] }}{{ r.edited ? ' · edited' : '' }}</span
          ><span class="sub">{{ preview(firstLine(r.body)) }}</span></span
        >
        <button type="button" class="linkish" :data-edit="r.id" @click="edit(r)">Edit</button>
      </div>
      <div v-if="open === r.id" class="editor">
        <label
          >Subject<input v-model="subject" type="text" maxlength="150" data-reply-subject
        /></label>
        <label
          >Reply<textarea v-model="body" rows="9" maxlength="4000" data-reply-body></textarea>
        </label>
        <p v-if="problem" class="bad" role="alert">{{ problem }}</p>
        <div class="buttons">
          <button
            type="button"
            class="go"
            :disabled="busy"
            data-reply-save
            @click="send({ id: r.id, subject, body })"
          >
            Save reply
          </button>
          <button
            v-if="r.edited"
            type="button"
            class="ghost"
            :disabled="busy"
            @click="send({ id: r.id, reset: true })"
          >
            Back to the original
          </button>
          <button type="button" class="ghost" @click="open = ''">Cancel</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.replies {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.title {
  font-size: 13px;
}
.reply {
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 10px 14px;
}
.row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.sub {
  font-size: 13px;
  color: var(--muted-foreground);
}
.linkish {
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  background: none;
  border: 0;
  padding: 0;
  color: var(--secondary);
  cursor: pointer;
}
.editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 12px;
}
label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-weight: 600;
  font-size: 13px;
}
input,
textarea {
  font: inherit;
  font-weight: 400;
  border: 1px solid var(--input);
  border-radius: 10px;
  padding: 8px 10px;
  background: var(--background);
  color: var(--foreground);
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
  padding: 9px 16px;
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
}
</style>
