<script setup lang="ts">
// Settings (prototype/admin/settings.html): one page with a section menu. The numbers, switches and categories are
// saved together with "Save changes"; the team has its own buttons. Everything the owner changes is logged.
import { computed, reactive, ref } from 'vue';
import type { Spec } from '../../lib/admin/settings';
import SettingsEmail from './SettingsEmail.vue';
import SettingsReplies from './SettingsReplies.vue';

interface Member {
  email: string;
  role: 'owner' | 'editor';
  last_seen_at: string | null;
}
interface Cat {
  id: string;
  label: string;
  listings: number;
  bg: string;
}
const props = defineProps<{
  values: Record<string, number>;
  categories: Cat[];
  team: Member[];
  due: number;
  me: string;
  specs: Spec[];
}>();

const vals = reactive<Record<string, number>>({ ...props.values });
const saved = ref<Record<string, number>>({ ...props.values });
const cats = ref<Cat[]>(props.categories.map((c) => ({ ...c })));
const savedCats = ref(JSON.stringify(props.categories.map((c) => [c.id, c.label])));
const team = ref<Member[]>(props.team);
const due = ref(props.due);
const busy = ref(false);
const message = ref('');
const problem = ref('');
const errors = ref<Record<string, string>>({});

const dirty = computed(
  () =>
    props.specs.some((s) => vals[s.key] !== saved.value[s.key]) ||
    JSON.stringify(cats.value.map((c) => [c.id, c.label])) !== savedCats.value,
);
const spec = (k: string) => props.specs.find((s) => s.key === k)!;

function move(i: number, by: number) {
  const j = i + by;
  if (j < 0 || j >= cats.value.length) return;
  const next = [...cats.value];
  [next[i], next[j]] = [next[j]!, next[i]!];
  cats.value = next;
}

async function save() {
  busy.value = true;
  message.value = '';
  problem.value = '';
  errors.value = {};
  const changed: Record<string, number> = {};
  for (const s of props.specs)
    if (vals[s.key] !== saved.value[s.key]) changed[s.key] = vals[s.key]!;
  const res = await fetch('/api/admin/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      values: changed,
      categories: cats.value.map((c) => ({ id: c.id, label: c.label })),
    }),
  });
  const body = await res.json().catch(() => ({}));
  busy.value = false;
  if (!res.ok) {
    problem.value = body.error ?? 'Couldn’t save.';
    errors.value = body.errors ?? {};
    return;
  }
  saved.value = { ...body.values };
  Object.assign(vals, body.values);
  cats.value = body.categories.map((c: Cat) => ({
    ...cats.value.find((x) => x.id === c.id),
    ...c,
  }));
  savedCats.value = JSON.stringify(cats.value.map((c) => [c.id, c.label]));
  due.value = body.due;
  message.value = 'Saved. It’s in the Audit log.';
}

const inviteEmail = ref('');
const inviteRole = ref<'editor' | 'owner'>('editor');
const teamProblem = ref('');
async function teamAction(payload: Record<string, string>) {
  teamProblem.value = '';
  const res = await fetch('/api/admin/settings/team', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    teamProblem.value = body.error ?? 'Couldn’t do that.';
    return false;
  }
  team.value = body.team;
  return true;
}
async function invite() {
  if (await teamAction({ action: 'invite', email: inviteEmail.value, role: inviteRole.value })) {
    inviteEmail.value = '';
  }
}
function remove(m: Member) {
  if (confirm(`Remove ${m.email}? They won’t be able to sign in to the admin.`)) {
    void teamAction({ action: 'remove', email: m.email });
  }
}
function lastSeen(iso: string | null, email: string) {
  if (email === props.me) return 'Now';
  if (!iso) return 'Not yet';
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`;
}
</script>

<template>
  <div class="settings">
    <div class="titlebar">
      <div>
        <h1>Settings</h1>
        <p class="lede">
          Only the owner can change these. Every change is recorded in the Audit log.
        </p>
      </div>
    </div>
    <!-- Stays in view while scrolling, so Save is always in reach. -->
    <div class="floating">
      <p v-if="message" class="ok" role="status" data-saved>{{ message }}</p>
      <p v-if="problem" class="bad" role="alert">{{ problem }}</p>
      <button type="button" class="go" :disabled="busy || !dirty" data-save @click="save">
        {{ busy ? 'Saving…' : 'Save changes' }}
      </button>
    </div>

    <div class="layout">
      <nav aria-label="Settings sections" class="menu">
        <a href="#team">Team</a>
        <a href="#categories">Categories</a>
        <a href="#recheck">Re-check rules</a>
        <a href="#publishing">Publishing</a>
        <a href="#inbox">Inbox and replies</a>
        <a href="#reports">Organiser reports</a>
        <a href="#email">Email sender</a>
        <a href="#search">Search Console</a>
      </nav>
      <div class="sections">
        <section id="team" class="card">
          <header>
            <h2>Team</h2>
            <span>who can sign in to the admin</span>
          </header>
          <table>
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Last signed in</th>
                <th scope="col"><span class="sr">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in team" :key="m.email" data-member>
                <td>
                  <b>{{ m.email }}</b><br /><span class="sub">{{
                    m.role === 'owner' ? 'Owner' : 'Editor · can’t change Settings'
                  }}</span>
                </td>
                <td>{{ lastSeen(m.last_seen_at, m.email) }}</td>
                <td>
                  <span v-if="m.email === me" class="sub">You</span>
                  <button v-else type="button" class="linkish" @click="remove(m)">Remove</button>
                </td>
              </tr>
            </tbody>
          </table>
          <div class="invite">
            <label class="field"
              ><span>Add someone <i>work email</i></span
              ><input
                v-model="inviteEmail"
                type="email"
                placeholder="name@example.com"
                data-invite-email
            /></label>
            <label class="field"
              ><span>Role</span
              ><select v-model="inviteRole">
                <option value="editor">Editor</option>
                <option value="owner">Owner</option>
              </select></label
            >
            <button
              type="button"
              class="ghost"
              :disabled="!inviteEmail"
              data-invite
              @click="invite"
            >
              Invite
            </button>
          </div>
          <p v-if="teamProblem" class="bad" role="alert">{{ teamProblem }}</p>
          <p class="sub">
            This list mirrors who is allowed through Cloudflare Access. After inviting someone, also
            add their email to the Access policy, or they won’t get past the sign-in page.
          </p>
        </section>

        <section id="categories" class="card">
          <header>
            <h2>Categories</h2>
            <span>the 8 drawings, as the “What are you into?” chips</span>
          </header>
          <table>
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Name shown</th>
                <th scope="col">ID</th>
                <th scope="col">Listings</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(c, i) in cats" :key="c.id" data-category>
                <td class="order">
                  <button
                    type="button"
                    class="arrow"
                    :disabled="i === 0"
                    :aria-label="`Move ${c.label} up`"
                    @click="move(i, -1)"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    class="arrow"
                    :disabled="i === cats.length - 1"
                    :aria-label="`Move ${c.label} down`"
                    @click="move(i, 1)"
                  >
                    ↓
                  </button>
                </td>
                <td>
                  <input
                    v-model="c.label"
                    type="text"
                    maxlength="24"
                    :aria-label="`Label for ${c.id}`"
                  />
                  <span v-if="errors[`label_${c.id}`]" class="bad">{{
                    errors[`label_${c.id}`]
                  }}</span>
                </td>
                <td>
                  <code>{{ c.id }}</code>
                </td>
                <td>{{ c.listings }}</td>
              </tr>
            </tbody>
          </table>
          <p class="sub">
            Use the arrows to change the order of the chips in search. Names can be changed; IDs
            can’t. A new category needs a new drawing in the design system first, so there’s no Add
            here. A category with listings can’t be removed.
          </p>
        </section>

        <section id="recheck" class="card">
          <header>
            <h2>Re-check rules</h2>
            <span>drives the Freshness column, the banner and the dashboard</span>
          </header>
          <div class="rule">
            <label
              >Any source older than
              <input
                v-model.number="vals.recheck_source_days"
                type="number"
                :min="spec('recheck_source_days').min"
                :max="spec('recheck_source_days').max"
                data-s="recheck_source_days"
              />
              days</label
            >
            <span v-if="errors.recheck_source_days" class="bad">{{
              errors.recheck_source_days
            }}</span>
          </div>
          <div class="rule">
            <label
              >Starts within
              <input
                v-model.number="vals.recheck_soon_days"
                type="number"
                min="1"
                max="365"
                data-s="recheck_soon_days"
              />
              days</label
            >
            <label
              >…and not checked for
              <input
                v-model.number="vals.recheck_soon_every"
                type="number"
                min="1"
                max="90"
                data-s="recheck_soon_every"
              />
              days</label
            >
            <span v-if="errors.recheck_soon_days || errors.recheck_soon_every" class="bad"
              >Use whole numbers: up to 365 days, and up to 90 for “not checked for”.</span
            >
          </div>
          <div class="rule">
            <label
              >Dates expected or TBA, starts within
              <input
                v-model.number="vals.recheck_uncertain_days"
                type="number"
                min="1"
                max="365"
                data-s="recheck_uncertain_days"
              />
              days</label
            >
            <label
              >…and not checked for
              <input
                v-model.number="vals.recheck_uncertain_every"
                type="number"
                min="1"
                max="90"
                data-s="recheck_uncertain_every"
              />
              days</label
            >
            <span v-if="errors.recheck_uncertain_days || errors.recheck_uncertain_every" class="bad"
              >Use whole numbers: up to 365 days, and up to 90 for “not checked for”.</span
            >
          </div>
          <p class="sub" data-due>
            With the saved numbers, {{ due }} {{ due === 1 ? 'listing needs' : 'listings need' }} a
            re-check today. <a href="/admin/listings?due=1">Preview the list</a>
          </p>
        </section>

        <section id="publishing" class="card">
          <header>
            <h2>Publishing</h2>
          </header>
          <div class="rule">
            <label
              >A source must be checked within
              <input
                v-model.number="vals.publish_source_max_days"
                type="number"
                min="1"
                max="365"
                data-s="publish_source_max_days"
              />
              days to publish</label
            >
            <span v-if="errors.publish_source_max_days" class="bad">{{
              errors.publish_source_max_days
            }}</span>
          </div>
          <label class="check">
            <input
              v-model="vals.duplicate_warning"
              type="checkbox"
              :true-value="1"
              :false-value="0"
              data-s="duplicate_warning"
            />
            <span
              ><b>Warn about possible duplicates</b><br /><span class="sub"
                >Same country, start within 3 days, similar name</span
              ></span
            >
          </label>
          <label class="check">
            <input
              v-model="vals.auto_publish_fixed_editions"
              type="checkbox"
              :true-value="1"
              :false-value="0"
              data-s="auto_publish_fixed_editions"
            />
            <span
              ><b>Publish same-date yearly listings automatically</b><br /><span class="sub"
                >Next editions with a “Same date every year” pattern go live without a check</span
              ></span
            >
          </label>
        </section>

        <section id="inbox" class="card">
          <header>
            <h2>Inbox and replies</h2>
          </header>
          <div class="rule">
            <label
              >Reply to removal requests within
              <input
                v-model.number="vals.removal_reply_working_days"
                type="number"
                min="1"
                max="10"
                data-s="removal_reply_working_days"
              />
              working days</label
            >
            <span v-if="errors.removal_reply_working_days" class="bad">{{
              errors.removal_reply_working_days
            }}</span>
          </div>
          <p class="sub">
            This sets the due date the Inbox shows on removal requests. The “2 working days” on the
            public pages and in emails is worded separately.
          </p>
          <SettingsReplies />
        </section>

        <section id="reports" class="card">
          <header>
            <h2>Organiser reports</h2>
          </header>
          <div class="rule">
            <label
              >Report links expire after
              <input
                v-model.number="vals.report_link_days"
                type="number"
                min="1"
                max="365"
                data-s="report_link_days"
              />
              days</label
            >
            <span v-if="errors.report_link_days" class="bad">{{ errors.report_link_days }}</span>
          </div>
          <p class="sub">
            A new number applies to links made from now on; links already sent keep their date.
          </p>
          <label class="check">
            <input type="checkbox" disabled data-monthly />
            <span
              ><b>Email claimed organisers their report every month</b><br /><span class="sub"
                >Later (roadmap #2). Until then, send a report link when they ask</span
              ></span
            >
          </label>
          <label class="check">
            <input
              v-model="vals.report_ranking_line"
              type="checkbox"
              :true-value="1"
              :false-value="0"
              data-s="report_ranking_line"
            />
            <span
              ><b>Show the ranking line in reports</b><br /><span class="sub"
                >“The most viewed of 14 Singapore listings in December”</span
              ></span
            >
          </label>
        </section>

        <section id="email" class="card">
          <header>
            <h2>Email sender</h2>
            <span>for form and Inbox replies</span>
          </header>
          <SettingsEmail />
        </section>

        <section id="search" class="card">
          <header>
            <h2>Google Search Console</h2>
            <span>search terms in reports and on listing pages</span>
          </header>
          <div class="rule split">
            <span
              ><b>Not connected</b><br /><span class="sub"
                >Connect the vivafolia.com property. Queries are imported weekly.</span
              ></span
            >
            <button type="button" class="ghost" disabled data-connect>Connect</button>
          </div>
          <p class="sub">
            Connecting comes after launch, once the site has been added to Search Console.
          </p>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.settings {
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding-bottom: 84px; /* room for the floating Save bar */
}
.titlebar {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
}
h1 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: 34px;
  letter-spacing: -0.02em;
}
.lede {
  margin: 4px 0 0;
  color: var(--muted-foreground);
}
.floating {
  position: fixed;
  right: 24px;
  bottom: 20px;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 14px;
  max-width: calc(100vw - 32px);
  padding: 10px 12px 10px 18px;
  border: 1px solid var(--border);
  border-radius: 16px;
  background: var(--background);
  box-shadow: 0 6px 24px rgb(56 50 56 / 0.18);
}
.floating .ok,
.floating .bad {
  font-size: 14px;
}
.floating:not(:has(p)) {
  padding: 8px;
}
@media (max-width: 600px) {
  .floating {
    right: 12px;
    left: 12px;
    bottom: 12px;
    justify-content: space-between;
  }
}
.go,
.ghost {
  font: inherit;
  font-weight: 700;
  border-radius: 12px;
  padding: 11px 18px;
  cursor: pointer;
}
.go {
  border: 0;
  background: var(--accent-strong);
  color: #fff;
}
.go:disabled,
.ghost:disabled {
  opacity: 0.5;
  cursor: default;
}
.ghost {
  border: 1px solid var(--input);
  background: var(--background);
  color: var(--foreground);
}
.layout {
  display: flex;
  gap: 28px;
  align-items: flex-start;
  flex-wrap: wrap;
}
.menu {
  position: sticky;
  top: 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 170px;
}
@media (max-width: 800px) {
  .layout {
    flex-direction: column;
    gap: 14px;
  }
  .sections {
    flex: 0 1 auto;
    width: 100%;
  }
  .menu {
    position: static;
    flex-direction: row;
    flex-wrap: wrap;
    min-width: 0;
  }
}
.menu a {
  padding: 8px 12px;
  border-radius: 10px;
  text-decoration: none;
  color: var(--foreground);
  font-weight: 600;
}
.menu a:hover {
  background: var(--muted);
}
.sections {
  flex: 1 1 560px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.card {
  border: 1px solid var(--border);
  border-radius: 18px;
  padding: 22px 24px;
  background: var(--background);
  display: flex;
  flex-direction: column;
  gap: 14px;
}
header {
  display: flex;
  gap: 12px;
  align-items: baseline;
  flex-wrap: wrap;
}
h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 24px;
}
header span,
.sub {
  color: var(--muted-foreground);
  font-size: 14px;
}
table {
  width: 100%;
  border-collapse: collapse;
}
th {
  text-align: left;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--muted-foreground);
  padding: 8px 10px;
}
td {
  padding: 10px;
  border-top: 1px solid var(--border);
  vertical-align: middle;
}
.order {
  white-space: nowrap;
}
.arrow {
  font: inherit;
  width: 32px;
  height: 32px;
  border: 1px solid var(--input);
  border-radius: 8px;
  background: var(--background);
  cursor: pointer;
  margin-right: 4px;
}
.arrow:disabled {
  opacity: 0.35;
  cursor: default;
}
input[type='text'],
input[type='email'],
input[type='number'],
select {
  font: inherit;
  border: 1px solid var(--input);
  border-radius: 10px;
  padding: 8px 10px;
  background: var(--background);
  color: var(--foreground);
}
input[type='number'] {
  width: 76px;
  margin: 0 6px;
}
.rule {
  display: flex;
  gap: 22px;
  flex-wrap: wrap;
  align-items: center;
}
.split {
  justify-content: space-between;
}
.invite {
  display: flex;
  gap: 12px;
  align-items: flex-end;
  flex-wrap: wrap;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-weight: 600;
}
.field i {
  font-style: normal;
  font-weight: 400;
  color: var(--muted-foreground);
}
.check {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}
.linkish {
  font: inherit;
  font-weight: 600;
  background: none;
  border: 0;
  padding: 0;
  color: var(--accent-text);
  cursor: pointer;
  text-decoration: underline;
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
.sr {
  position: absolute;
  left: -9999px;
}
code {
  font-size: 13px;
}
</style>
