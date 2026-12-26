<script setup lang="ts">
// /contact: five forms behind five choices (prototype/contact.html, DESIGN.md "Contact"). Errors appear only after
// Send, then follow what is typed. The answers go to POST /api/submissions with the Turnstile token; what comes back
// is the reference number. The same checks run again in the Worker (lib/contact/rules.ts).
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import {
  COUNTRY_PILLS,
  FEATURE_OPTIONS,
  FORM_TYPES,
  WHY_OPTIONS,
  WRONG_OPTIONS,
  emptyValues,
  needsListing,
  referenceOf,
  toSubmission,
  validate,
  type FormType,
  type FormValues,
} from '../../lib/contact/rules';
import type { ListingStrip } from '../../lib/contact/strip';
import { scrollBehavior } from '../../lib/motion';
import ContactField from './ContactField.vue';
import ContactPills from './ContactPills.vue';

const props = defineProps<{
  type: FormType;
  listing: ListingStrip | null;
  country: string | null;
  feats: string[];
  org: 'yes' | null;
  siteKey: string;
  /** The organiser-report link this page was opened from, sent along with the form. */
  report?: string;
  /** Where "Back to …" goes when no listing is picked. */
  from: { href: string; label: string } | null;
}>();

const type = ref<FormType>(props.type);
const v = reactive<FormValues>({
  ...emptyValues(),
  listing: props.listing?.id ?? null,
  country: props.country,
  feats: [...props.feats],
  org: props.org,
});
const strip = ref<ListingStrip | null>(props.listing);
const tried = ref(false);
const sent = ref(false);
const reference = ref('');
const sending = ref(false);
const problem = ref('');

// ── Copy, per form (prototype) ─────────────────────────────────────────────────────────────────────────────────────
const domain = computed(() => strip.value?.domain ?? '');
const copy = computed(() => {
  const site = domain.value || 'the official site’s domain';
  return {
    suggest: {
      title: 'Suggest an event',
      intro:
        'Know a festival or event travellers would love? Tell me where to find it, and I’ll check it and write it up.',
      send: 'Send suggestion',
      steps: [
        'I check the official page, and write a short listing in my own words.',
        'If it fits (a public event in a country we cover), it goes live, usually within a week.',
        'If you left your email, I’ll tell you when it’s listed.',
      ],
      sentTitle: 'Thanks! I’ll take a look.',
      sentText:
        'I check every suggestion against its official page before it goes on the site. If you left your email, I’ll let you know when it’s live.',
      again: 'Suggest another',
    },
    correct: {
      title: 'Fix a listing',
      intro:
        'Spotted something out of date? Tell me what’s wrong and where you saw the right details.',
      send: 'Send correction',
      steps: [
        'I check your change against an official source.',
        'I update the listing and its “checked” date, usually within a few days.',
        'If you left your email, I’ll tell you when it’s fixed.',
      ],
      sentTitle: 'Thanks for the fix.',
      sentText:
        'I’ll check it against an official source, usually within a few days. Once it’s done, the listing shows the new “checked” date.',
      again: 'Fix something else',
    },
    claim: {
      title: 'Claim this listing',
      intro:
        'Organise this festival or event? Claim it to confirm the details and see who’s looking.',
      send: 'Send claim',
      steps: [
        'I confirm it’s you: an email at the official site’s domain makes this quick. Otherwise I’ll ask for proof.',
        'Once approved, the listing shows “Details confirmed by the organiser”.',
        'Your first report arrives at the start of next month.',
      ],
      sentTitle: 'Claim received.',
      sentText: `I’ll confirm it’s you and reply by email within 2 working days. If your email isn’t at ${site}, I may ask for proof that you work on the festival.`,
      again: 'Done',
    },
    remove: {
      title: 'Remove a listing',
      intro:
        'If this listing shouldn’t be on Vivafolia, tell me why. I’ll handle it within 2 working days.',
      send: 'Send request',
      steps: [
        'I read your request and check the listing.',
        'If it should come off, I take it down; nothing else on the site links to it.',
        'I reply by email within 2 working days either way.',
      ],
      sentTitle: 'Request received.',
      sentText:
        'I’ll look at it and reply by email within 2 working days. If it needs to come off, it will be gone before then.',
      again: 'Done',
    },
    early: {
      title: 'Get early access',
      intro: 'Tell me which organiser tools you’d use, and you’ll be first to try them.',
      send: 'Join the early list',
      steps: [
        'Your picks go straight into what I build first.',
        'When something’s ready to try, you hear first, by email.',
        'Only emails about organiser tools. Unsubscribe any time.',
      ],
      sentTitle: 'You’re on the list.',
      sentText:
        'Thanks for telling me what you’d use. I’ll email you as soon as there’s something to try, and nothing else.',
      again: 'Done',
    },
  }[type.value];
});

const privNote = computed(() =>
  type.value === 'early'
    ? 'Only used to email you about organiser tools. Never shared.'
    : 'Your details are only used to handle this message. They’re never shared or added to a mailing list.',
);
const claimHint = computed(() =>
  domain.value
    ? `An address at ${domain.value} (the official site) is quickest to confirm.`
    : 'An address at the official site’s domain is quickest to confirm.',
);
const moreHint = computed(() =>
  v.why === 'other'
    ? 'Please say why it should come off.'
    : 'Anything that helps me check, e.g. a link to the announcement.',
);

const back = computed(() => {
  if (strip.value) return { href: strip.value.path, label: `Back to ${strip.value.name}` };
  if (type.value === 'early') return { href: '/list-your-event', label: 'Back to List your event' };
  return props.from ?? { href: '/', label: 'Back to the home page' };
});

// ── Checks ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const errors = computed(() => validate(type.value, v, domain.value));
const shown = computed<Record<string, string>>(() => (tried.value ? errors.value : {}));
const errList = computed(() => Object.entries(shown.value));
const summaryTitle = computed(() =>
  errList.value.length === 1
    ? '1 thing to fix before sending'
    : `${errList.value.length} things to fix before sending`,
);

/** The summary's links jump to the field: the first thing in it that can take focus. */
function goTo(key: string, e: Event) {
  e.preventDefault();
  const el = document.getElementById(`f-${key}`);
  const target = el?.matches('input,textarea,button')
    ? el
    : el?.querySelector<HTMLElement>('input,textarea,button');
  (target ?? el)?.focus();
  el?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
}

// ── Choosing a form ────────────────────────────────────────────────────────────────────────────────────────────────
function choose(id: FormType) {
  type.value = id;
  tried.value = false;
  sent.value = false;
  problem.value = '';
  const q = new URLSearchParams();
  q.set('type', id);
  if (needsListing(id) && v.listing) q.set('listing', v.listing);
  history.replaceState(null, '', `/contact?${q}`);
}
function goCorrect() {
  choose('correct');
}

// ── The listing a fix, claim or removal is about ──────────────────────────────────────────────────────────────────
const query = ref('');
const found = ref<ListingStrip[]>([]);
const searching = ref(false);
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let searchRun = 0;

function unpick() {
  strip.value = null;
  v.listing = null;
  query.value = '';
  found.value = [];
  history.replaceState(null, '', `/contact?type=${type.value}`);
  nextTick(() => document.getElementById('f-listing')?.focus());
}
function pickListing(l: ListingStrip) {
  strip.value = l;
  v.listing = l.id;
  found.value = [];
  query.value = '';
  history.replaceState(null, '', `/contact?type=${type.value}&listing=${encodeURIComponent(l.id)}`);
}
watch(query, (q) => {
  clearTimeout(searchTimer);
  if (q.trim().length < 2) {
    found.value = [];
    searching.value = false;
    return;
  }
  searching.value = true;
  const run = ++searchRun;
  searchTimer = setTimeout(async () => {
    try {
      const res = await fetch(`/api/listing-search?q=${encodeURIComponent(q.trim())}`);
      const body = (await res.json()) as { listings?: ListingStrip[] };
      if (run === searchRun) found.value = body.listings ?? [];
    } catch {
      if (run === searchRun) found.value = [];
    } finally {
      if (run === searchRun) searching.value = false;
    }
  }, 250);
});

// ── The spam check (Turnstile) ─────────────────────────────────────────────────────────────────────────────────────
interface TurnstileApi {
  render(el: HTMLElement, o: Record<string, unknown>): string;
  reset(id: string): void;
  remove(id: string): void;
}
// Read only in the browser (these run after the page is up), never while the Worker renders the page.
const browser = () =>
  window as unknown as { turnstile?: TurnstileApi; vfTurnstileReady?: () => void };
const widgetBox = ref<HTMLElement | null>(null);
const token = ref('');
const checkState = ref<'loading' | 'ready' | 'failed'>(props.siteKey ? 'loading' : 'failed');
let widgetId: string | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  return new Promise((resolve, reject) => {
    const w = browser();
    if (w.turnstile) return resolve(w.turnstile);
    w.vfTurnstileReady = () => resolve(w.turnstile!);
    const s = document.createElement('script');
    s.src =
      'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=vfTurnstileReady';
    s.async = true;
    s.onerror = () => reject(new Error('Turnstile did not load'));
    document.head.appendChild(s);
  });
}

async function showWidget() {
  if (!props.siteKey || !widgetBox.value) return;
  try {
    const api = await loadTurnstile();
    await nextTick();
    if (!widgetBox.value || widgetId) return;
    widgetId = api.render(widgetBox.value, {
      sitekey: props.siteKey,
      callback: (t: string) => {
        token.value = t;
        checkState.value = 'ready';
      },
      'expired-callback': () => {
        token.value = '';
      },
      'error-callback': () => {
        token.value = '';
        checkState.value = 'failed';
      },
    });
  } catch {
    checkState.value = 'failed';
  }
}
function dropWidget() {
  if (widgetId) browser().turnstile?.remove(widgetId);
  widgetId = null;
  token.value = '';
}
onMounted(showWidget);
onBeforeUnmount(dropWidget);

// ── Sending ────────────────────────────────────────────────────────────────────────────────────────────────────────
async function send(e?: Event) {
  e?.preventDefault();
  if (sending.value) return;
  problem.value = '';
  if (Object.keys(errors.value).length) {
    tried.value = true;
    await nextTick();
    document.getElementById('summary')?.focus();
    return;
  }
  if (!token.value) {
    problem.value = 'Please wait for the spam check to finish, then press Send again.';
    return;
  }
  sending.value = true;
  try {
    const res = await fetch('/api/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...toSubmission(type.value, v),
        token: token.value,
        ...(props.report ? { report: props.report } : {}),
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: number; error?: string };
    if (res.ok && body.id) {
      reference.value = referenceOf(body.id);
      dropWidget();
      sent.value = true;
      tried.value = false;
      await nextTick();
      document.getElementById('sent')?.focus();
    } else {
      problem.value =
        body.error ?? 'That didn’t go through. Please try again, or write to hello@vivafolia.com.';
      if (widgetId) browser().turnstile?.reset(widgetId);
      token.value = '';
    }
  } catch {
    problem.value = 'I couldn’t reach the site. Check your connection and try again.';
  } finally {
    sending.value = false;
  }
}

/** "Suggest another" / "Done": a fresh form of the same kind. */
async function again() {
  Object.assign(v, emptyValues(), { listing: needsListing(type.value) ? v.listing : null });
  sent.value = false;
  tried.value = false;
  problem.value = '';
  checkState.value = props.siteKey ? 'loading' : 'failed';
  await nextTick();
  showWidget();
}

const sendDisabled = computed(() => sending.value || !props.siteKey);
</script>

<template>
  <section class="wrap">
    <div class="head">
      <span class="eyebrow">Help keep Vivafolia right</span>
      <h1>What would you like to do?</h1>
    </div>

    <div role="tablist" aria-label="What would you like to do?" class="types">
      <button
        v-for="t in FORM_TYPES"
        :key="t.id"
        type="button"
        role="tab"
        :aria-selected="t.id === type"
        aria-controls="panel"
        :class="{ on: t.id === type }"
        @click="choose(t.id)"
      >
        <b>{{ t.label }}</b>
        <span>{{ t.sub }}</span>
      </button>
    </div>

    <div class="cols">
      <div id="panel" role="tabpanel" class="main">
        <form v-if="!sent" class="card" novalidate aria-labelledby="form-h" @submit="send">
          <div class="title">
            <h2 id="form-h">{{ copy.title }}</h2>
            <p>{{ copy.intro }}</p>
          </div>

          <div v-if="errList.length" id="summary" class="summary" role="alert" tabindex="-1">
            <b>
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
              {{ summaryTitle }}
            </b>
            <ul>
              <li v-for="[key, text] in errList" :key="key">
                <a :href="`#f-${key}`" @click="goTo(key, $event)">{{ text }}</a>
              </li>
            </ul>
          </div>

          <!-- The listing a fix, claim or removal is about -->
          <template v-if="needsListing(type)">
            <div v-if="strip" class="strip">
              <span class="tile">
                <span :class="strip.month ? 'd' : 'tba'">{{ strip.day }}</span>
                <span v-if="strip.month" class="m">{{ strip.month }}</span>
              </span>
              <span class="what">
                <span class="k">About this listing</span>
                <b>{{ strip.name }}</b>
                <span class="line">{{ strip.line }}</span>
              </span>
              <button type="button" class="linkish" @click="unpick">Not this one?</button>
            </div>
            <div v-else class="pickbox">
              <ContactField
                id="listing"
                v-model="query"
                label="Which listing is it about?"
                hint="Type part of its name or the city, then pick it from the list."
                placeholder="e.g. Sapporo Snow Festival"
                :error="shown.listing"
              />
              <ul v-if="found.length" class="results" aria-label="Matching listings">
                <li v-for="l in found" :key="l.id">
                  <button type="button" @click="pickListing(l)">
                    <b>{{ l.name }}</b>
                    <span>{{ l.line }}</span>
                  </button>
                </li>
              </ul>
              <p v-else-if="query.trim().length >= 2 && !searching" class="none">
                Nothing matches that. Try a shorter part of the name, or
                <a href="/contact?type=suggest">suggest it as a new event</a>.
              </p>
            </div>
          </template>

          <!-- Suggest -->
          <template v-if="type === 'suggest'">
            <ContactField
              id="name"
              v-model="v.name"
              label="Name of the festival or event"
              placeholder="e.g. Hsinchu Lantern Festival"
              :error="shown.name"
            />
            <ContactField
              id="url"
              v-model="v.url"
              type="url"
              label="Link to its official page"
              hint="The organiser’s own page, not a blog, ticket site or social post. I check every fact there and write the listing myself."
              placeholder="https://"
              :error="shown.url"
            />
            <ContactPills
              id="country"
              v-model="v.country"
              label="Country"
              :options="COUNTRY_PILLS"
              :error="shown.country"
            />
            <ContactField
              v-if="v.country === 'other'"
              id="countryOther"
              v-model="v.countryOther"
              label="Which country?"
              hint="Vivafolia isn’t live there yet, but suggestions help me decide where to go next."
              :error="shown.countryOther"
            />
            <div class="two">
              <ContactField
                id="city"
                v-model="v.city"
                label="City or area"
                optional
                placeholder="e.g. Hsinchu"
                :error="shown.city"
              />
              <ContactField
                id="when"
                v-model="v.when"
                label="When, roughly"
                optional
                placeholder="e.g. 6–15 Feb, or every January"
                :error="shown.when"
              />
            </div>
            <ContactPills
              id="org"
              v-model="v.org"
              label="Is it your event?"
              optional
              :options="[
                ['no', 'No, I’m a traveller'],
                ['yes', 'Yes, I organise it'],
              ]"
            />
            <p v-if="v.org === 'yes'" class="note">
              Thanks! Once it’s live, you can claim it and ask for a report of how many travellers
              see it.
            </p>
            <ContactField
              id="note"
              v-model="v.note"
              label="Anything else I should know?"
              optional
              :rows="4"
              placeholder="e.g. the English programme comes out in December"
              :error="shown.note"
            />
            <fieldset>
              <legend>About you</legend>
              <div class="two">
                <ContactField
                  id="pname"
                  v-model="v.pname"
                  label="Your name"
                  optional
                  autocomplete="name"
                  :error="shown.pname"
                />
                <ContactField
                  id="email"
                  v-model="v.email"
                  type="email"
                  label="Email"
                  optional
                  autocomplete="email"
                  hint="Only if you’d like to hear when it’s listed."
                  :error="shown.email"
                />
              </div>
            </fieldset>
          </template>

          <!-- Fix -->
          <template v-else-if="type === 'correct'">
            <ContactPills
              id="wrong"
              v-model="v.wrong"
              multiple
              label="What’s wrong?"
              hint="Pick all that apply."
              :options="WRONG_OPTIONS.map((w) => [w, w] as const)"
              :error="shown.wrong"
            />
            <ContactField
              id="fix"
              v-model="v.fix"
              label="What should it say?"
              :rows="4"
              placeholder="e.g. The 2027 hours are out: 10:00–22:00 at Odori, ice sculptures lit until 22:00."
              :error="shown.fix"
            />
            <ContactField
              id="link"
              v-model="v.link"
              type="url"
              label="Where can I check it?"
              optional
              hint="An official page that shows the right details. It makes the fix much quicker."
              placeholder="https://"
              :error="shown.link"
            />
            <fieldset>
              <legend>About you</legend>
              <div class="two">
                <ContactField
                  id="pname"
                  v-model="v.pname"
                  label="Your name"
                  optional
                  autocomplete="name"
                  :error="shown.pname"
                />
                <ContactField
                  id="email"
                  v-model="v.email"
                  type="email"
                  label="Email"
                  optional
                  autocomplete="email"
                  hint="Only if you’d like to know when it’s fixed."
                  :error="shown.email"
                />
              </div>
            </fieldset>
          </template>

          <!-- Claim -->
          <template v-else-if="type === 'claim'">
            <div class="gives">
              <div>
                <b>“Details confirmed by the organiser”</b>
                <span>shown on the listing</span>
              </div>
              <div>
                <b>Your report, any time</b>
                <span>how many travellers saw it, from where, how far ahead</span>
              </div>
              <div>
                <b>Your fixes go first</b>
                <span>your messages jump the queue</span>
              </div>
            </div>
            <p class="small">
              Claiming is free. I’ll check you’re with the event, usually within 2 working days.
            </p>
            <div class="two">
              <ContactField
                id="pname"
                v-model="v.pname"
                label="Your name"
                autocomplete="name"
                :error="shown.pname"
              />
              <ContactField
                id="role"
                v-model="v.role"
                label="Your role"
                placeholder="e.g. Marketing, Executive Committee"
                :error="shown.role"
              />
            </div>
            <ContactField
              id="email"
              v-model="v.email"
              type="email"
              label="Work email"
              autocomplete="email"
              :hint="claimHint"
              :error="shown.email"
            />
            <ContactField
              id="more"
              v-model="v.more"
              label="Anything you’d like to add?"
              optional
              :rows="4"
              placeholder="e.g. we can send photos you’re welcome to use"
              :error="shown.more"
            />
            <div id="f-consent" class="tick">
              <button
                type="button"
                role="checkbox"
                :aria-checked="v.consent"
                aria-describedby="e-consent"
                @click="v.consent = !v.consent"
              >
                <span class="box" :class="{ on: v.consent, bad: shown.consent }">
                  <svg
                    v-if="v.consent"
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#fff"
                    stroke-width="3"
                    aria-hidden="true"
                  >
                    <path d="M5 12l5 5L20 7" />
                  </svg>
                </span>
                <span>I work for this festival or event, or I’m allowed to speak for it.</span>
              </button>
              <span v-if="shown.consent" id="e-consent" class="err">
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
                {{ shown.consent }}
              </span>
            </div>
          </template>

          <!-- Remove -->
          <template v-else-if="type === 'remove'">
            <p class="small">
              If a detail is just wrong or out of date, a
              <button type="button" class="linkish" @click="goCorrect">correction</button> is
              quicker.
            </p>
            <div
              id="f-why"
              class="whys"
              role="radiogroup"
              aria-labelledby="l-why"
              aria-describedby="e-why"
            >
              <span id="l-why" class="lab">Why should it come off?</span>
              <button
                v-for="o in WHY_OPTIONS"
                :key="o.id"
                type="button"
                role="radio"
                :aria-checked="v.why === o.id"
                :class="{ on: v.why === o.id, bad: shown.why && v.why !== o.id }"
                @click="v.why = o.id"
              >
                <span class="dot" aria-hidden="true"></span>
                <span class="txt">
                  <b>{{ o.label }}</b>
                  <span>{{ o.sub }}</span>
                </span>
              </button>
              <span v-if="shown.why" id="e-why" class="err">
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
                {{ shown.why }}
              </span>
            </div>
            <ContactField
              id="more"
              v-model="v.more"
              label="Tell me more"
              optional
              :rows="4"
              :hint="moreHint"
              :error="shown.more"
            />
            <fieldset>
              <legend>About you</legend>
              <div class="two">
                <ContactField
                  id="pname"
                  v-model="v.pname"
                  label="Your name"
                  optional
                  autocomplete="name"
                  :error="shown.pname"
                />
                <ContactField
                  id="email"
                  v-model="v.email"
                  type="email"
                  label="Email"
                  autocomplete="email"
                  hint="I’ll reply here within 2 working days."
                  :error="shown.email"
                />
              </div>
            </fieldset>
          </template>

          <!-- Early access -->
          <template v-else>
            <div class="dark">
              <span class="spark">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2z" />
                </svg>
              </span>
              <span
                >None of these are ready yet, and plans may change. Picks help me decide what to
                build first.</span
              >
            </div>
            <ContactPills
              id="feats"
              v-model="v.feats"
              multiple
              label="What would you use?"
              hint="Pick all that apply."
              :options="FEATURE_OPTIONS.map((f) => [f, f] as const)"
              :error="shown.feats"
            />
            <ContactField
              id="email"
              v-model="v.email"
              type="email"
              label="Email"
              autocomplete="email"
              hint="Where I’ll send early access."
              :error="shown.email"
            />
            <div class="two">
              <ContactField
                id="pname"
                v-model="v.pname"
                label="Your name"
                optional
                autocomplete="name"
                :error="shown.pname"
              />
              <ContactField
                id="orgName"
                v-model="v.orgName"
                label="Event or organisation"
                optional
                placeholder="e.g. Hsinchu Lantern Festival"
                :error="shown.orgName"
              />
            </div>
            <ContactField
              id="idea"
              v-model="v.idea"
              label="Anything you’d love to see?"
              optional
              :rows="4"
              placeholder="e.g. let me add photos myself, or show which events are wheelchair accessible"
              :error="shown.idea"
            />
            <div id="f-optin" class="tick">
              <button
                type="button"
                role="checkbox"
                :aria-checked="v.optin"
                aria-describedby="e-optin"
                @click="v.optin = !v.optin"
              >
                <span class="box" :class="{ on: v.optin, bad: shown.optin }">
                  <svg
                    v-if="v.optin"
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#fff"
                    stroke-width="3"
                    aria-hidden="true"
                  >
                    <path d="M5 12l5 5L20 7" />
                  </svg>
                </span>
                <span
                  >Email me about organiser tools: early access and updates on what I picked. I can
                  unsubscribe any time.</span
                >
              </button>
              <span v-if="shown.optin" id="e-optin" class="err">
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
                {{ shown.optin }}
              </span>
            </div>
          </template>

          <div class="foot">
            <div class="check">
              <div v-if="siteKey" ref="widgetBox" class="widget"></div>
              <p v-if="!siteKey" class="problem" role="status">
                Sending is switched off for now: the spam check isn’t set up yet. You can write to
                <a href="mailto:hello@vivafolia.com">hello@vivafolia.com</a> instead.
              </p>
              <p v-else-if="checkState === 'failed'" class="problem" role="status">
                The spam check didn’t load. Reload the page, or write to
                <a href="mailto:hello@vivafolia.com">hello@vivafolia.com</a>.
              </p>
            </div>
            <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
            <div class="sendrow">
              <button type="submit" class="send" :disabled="sendDisabled">
                {{ sending ? 'Sending…' : copy.send }}
              </button>
              <span class="priv">{{ privNote }} <a href="/privacy">Privacy</a></span>
            </div>
          </div>
        </form>

        <div v-else id="sent" class="card done" role="status" tabindex="-1">
          <span class="bigtick">
            <svg
              width="30"
              height="30"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#fff"
              stroke-width="2.6"
              aria-hidden="true"
            >
              <path d="M5 12l5 5L20 7" />
            </svg>
          </span>
          <h2>{{ copy.sentTitle }}</h2>
          <p>{{ copy.sentText }}</p>
          <span class="ref"
            >Reference <b>{{ reference }}</b> · keep it if you write again</span
          >
          <div class="after">
            <a :href="back.href" class="back">{{ back.label }}</a>
            <button type="button" class="again" @click="again">{{ copy.again }}</button>
          </div>
        </div>
      </div>

      <aside>
        <div class="next">
          <h2>What happens next</h2>
          <ol>
            <li v-for="(s, i) in copy.steps" :key="s">
              <span class="n">{{ i + 1 }}</span>
              <span>{{ s }}</span>
            </li>
          </ol>
        </div>
        <div class="angie">
          <span class="a" aria-hidden="true">A</span>
          <span class="said">
            <span
              >I read every message myself, and I check everything against an official source before
              it goes on the site.</span
            >
            <span class="by">Angie, Vivafolia</span>
          </span>
        </div>
        <p class="mail">
          Prefer email? Write to <a href="mailto:hello@vivafolia.com">hello@vivafolia.com</a>.
          Organisers can also <a href="/list-your-event">list an event</a>.
        </p>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.wrap {
  max-width: 1240px;
  margin: 0 auto;
  padding: 44px 24px 72px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 26px;
}
.head {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.eyebrow {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--accent-text);
}
h1 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 700;
  font-size: clamp(36px, 4.6vw, 60px);
  letter-spacing: -0.03em;
  line-height: 1.02;
}
a {
  color: var(--secondary);
  font-weight: 700;
  text-decoration: none;
}

/* The five choices */
.types {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
}
.types button {
  font-family: inherit;
  cursor: pointer;
  text-align: left;
  border-radius: 20px;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  border: 1px solid var(--border);
  background: #fff;
  color: var(--foreground);
  margin: 1px;
}
.types button.on {
  border: 2px solid var(--accent);
  background: var(--accent-tint);
  margin: 0;
}
.types b {
  font-size: 16px;
  font-weight: 700;
}
.types span {
  font-size: 14px;
  line-height: 1.45;
  color: var(--muted-foreground);
}
@media (max-width: 1100px) {
  .types {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@media (max-width: 640px) {
  .types {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .types button {
    padding: 12px 14px;
  }
}

.cols {
  display: flex;
  flex-wrap: wrap;
  gap: 28px;
  align-items: flex-start;
}
.main {
  flex: 1 1 600px;
  min-width: 0;
  max-width: 820px;
}

/* The form card */
.card {
  background: var(--background);
  border: 1px solid var(--border);
  border-radius: 28px;
  padding: 30px 32px;
  box-shadow: 0 18px 40px rgba(36, 75, 80, 0.08);
  display: flex;
  flex-direction: column;
  gap: 22px;
}
@media (max-width: 640px) {
  .card {
    padding: 22px 18px;
    border-radius: 22px;
  }
}
.title {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.title h2 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: 30px;
  letter-spacing: -0.015em;
}
.title p {
  margin: 0;
  font-size: 16px;
  line-height: 1.55;
  color: var(--muted-foreground);
}
.two {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 18px;
}
@media (max-width: 640px) {
  .two {
    grid-template-columns: 1fr;
  }
}

.summary {
  border: 2px solid var(--accent);
  background: var(--accent-tint);
  border-radius: 18px;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.summary:focus {
  outline: 3px solid var(--primary);
  outline-offset: 2px;
}
.summary b {
  font-size: 16px;
  display: flex;
  gap: 8px;
  align-items: center;
  color: var(--accent-ink);
}
.summary ul {
  margin: 0;
  padding-left: 22px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.summary a {
  color: var(--accent-ink);
  font-weight: 600;
  font-size: 15px;
}

/* The listing a fix, claim or removal is about */
.strip {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 14px;
  align-items: center;
  background: var(--muted);
  border-radius: 18px;
  padding: 14px 16px;
}
.tile {
  width: 58px;
  height: 58px;
  flex: none;
  border-radius: 16px;
  background: var(--secondary-light);
  color: var(--muted-foreground);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.tile .d {
  font-family: var(--font-display);
  font-size: 22px;
  line-height: 1;
  font-weight: 600;
}
.tile .tba {
  font-family: var(--font-display);
  font-size: 15px;
  font-weight: 600;
}
.tile .m {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
}
.what {
  flex: 1 1 200px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.what .k {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--accent-text);
}
.what b {
  font-size: 17px;
}
.what .line {
  font-size: 14px;
  color: var(--muted-foreground);
}
.linkish {
  font-family: inherit;
  cursor: pointer;
  border: 0;
  background: none;
  padding: 0;
  color: var(--secondary);
  font-weight: 700;
  font-size: 14px;
  white-space: nowrap;
}
.small .linkish {
  font-size: inherit;
}
.pickbox {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.results {
  list-style: none;
  margin: 0;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: 18px;
  background: #fff;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.results button {
  font-family: inherit;
  cursor: pointer;
  width: 100%;
  text-align: left;
  border: 0;
  background: none;
  border-radius: 12px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: var(--foreground);
}
.results button:hover,
.results button:focus-visible {
  background: var(--muted);
}
.results span {
  font-size: 14px;
  color: var(--muted-foreground);
}
.none {
  margin: 0;
  font-size: 14px;
  color: var(--muted-foreground);
}
.note {
  margin: 0;
  background: var(--secondary-tint);
  border-radius: 14px;
  padding: 12px 14px;
  font-size: 14px;
  line-height: 1.55;
  color: var(--muted-foreground);
}
.small {
  margin: 0;
  font-size: 14px;
  line-height: 1.55;
  color: var(--muted-foreground);
}
fieldset {
  border: 0;
  padding: 18px 0 0;
  margin: 0;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
legend {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--accent-text);
  padding: 0 0 14px;
}

/* Claim */
.gives {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 10px;
}
.gives div {
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.gives b {
  font-size: 15px;
}
.gives span {
  font-size: 14px;
  line-height: 1.5;
  color: var(--muted-foreground);
}

/* Tick boxes */
.tick {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.tick button {
  font-family: inherit;
  cursor: pointer;
  border: 0;
  background: none;
  padding: 0;
  text-align: left;
  display: flex;
  gap: 12px;
  align-items: flex-start;
  font-size: 15px;
  color: var(--foreground);
}
.box {
  width: 22px;
  height: 22px;
  flex: none;
  border-radius: 7px;
  border: 1.5px solid rgba(36, 75, 80, 0.35);
  box-sizing: border-box;
  background: #fff;
  display: grid;
  place-items: center;
}
.box.on {
  background: var(--secondary);
  border-color: var(--secondary);
}
.box.bad {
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

/* Remove */
.whys {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.lab {
  font-size: 15px;
  font-weight: 700;
  color: var(--foreground);
}
.whys button {
  font-family: inherit;
  cursor: pointer;
  text-align: left;
  border-radius: 16px;
  padding: 14px 16px;
  font-size: 15px;
  display: flex;
  gap: 12px;
  align-items: flex-start;
  width: 100%;
  border: 1px solid rgba(36, 75, 80, 0.35);
  background: #fff;
  color: var(--foreground);
  margin: 1px 0;
}
.whys button.bad {
  border-color: #d95d45;
}
.whys button.on {
  border: 2px solid var(--accent);
  background: var(--accent-tint);
  margin: 0;
}
.dot {
  width: 18px;
  height: 18px;
  flex: none;
  border-radius: 50%;
  border: 1.5px solid var(--muted-foreground);
  box-sizing: border-box;
  margin-top: 1px;
  background: #fff;
}
.whys .on .dot {
  border: 5px solid var(--accent);
}
.txt {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.txt b {
  font-weight: 700;
}
.txt span {
  font-size: 14px;
  color: var(--muted-foreground);
}

/* Early access */
.dark {
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--inverse);
  border-radius: 18px;
  padding: 14px 16px;
}
.dark > span:last-child {
  font-size: 14px;
  line-height: 1.55;
  color: var(--secondary-light);
}
.spark {
  width: 40px;
  height: 40px;
  flex: none;
  border-radius: 50%;
  background: var(--primary);
  color: var(--foreground);
  display: grid;
  place-items: center;
}

/* Spam check and Send */
.foot {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-top: 18px;
  border-top: 1px solid var(--border);
}
.widget {
  min-height: 65px;
}
.problem {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
  font-weight: 600;
  color: var(--accent-ink);
}
.sendrow {
  display: flex;
  flex-wrap: wrap;
  gap: 14px 20px;
  align-items: center;
}
.send {
  font-family: inherit;
  cursor: pointer;
  border: 0;
  background: var(--secondary);
  color: #fff;
  border-radius: 999px;
  padding: 15px 28px;
  font-size: 17px;
  font-weight: 700;
}
.send:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.priv {
  font-size: 13px;
  line-height: 1.5;
  color: var(--muted-foreground);
  max-width: 420px;
}

/* Sent */
.done {
  padding: 40px 36px;
  gap: 16px;
  align-items: flex-start;
}
.done:focus {
  outline: none;
}
.bigtick {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: var(--secondary);
  display: grid;
  place-items: center;
}
.done h2 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: 40px;
  letter-spacing: -0.02em;
  line-height: 1.05;
}
.done p {
  margin: 0;
  font-size: 18px;
  line-height: 1.6;
  color: var(--muted-foreground);
  max-width: 600px;
}
.ref {
  font-size: 14px;
  color: var(--muted-foreground);
}
.ref b {
  color: var(--foreground);
}
.after {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding-top: 8px;
}
.back {
  background: var(--foreground);
  color: #fff;
  border-radius: 999px;
  padding: 13px 22px;
  font-weight: 700;
  font-size: 15px;
}
.again {
  font-family: inherit;
  cursor: pointer;
  border: 1px solid var(--input);
  background: #fff;
  border-radius: 999px;
  padding: 13px 22px;
  font-weight: 700;
  font-size: 15px;
  color: var(--foreground);
}

/* Beside the form */
aside {
  flex: 0 1 360px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.next {
  background: var(--muted);
  border-radius: 24px;
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.next h2 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 500;
  font-size: 22px;
}
.next ol {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.next li {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  font-size: 15px;
  line-height: 1.55;
}
.n {
  width: 26px;
  height: 26px;
  flex: none;
  border-radius: 50%;
  background: var(--background);
  color: var(--accent-text);
  display: grid;
  place-items: center;
  font-size: 13px;
  font-weight: 700;
}
.angie {
  border: 1px solid var(--border);
  border-radius: 24px;
  padding: 22px 24px;
  display: flex;
  gap: 14px;
  align-items: flex-start;
}
.a {
  width: 48px;
  height: 48px;
  flex: none;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--secondary), var(--primary));
  color: #fff;
  display: grid;
  place-items: center;
  font-family: var(--font-display);
  font-size: 20px;
}
.said {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 15px;
  line-height: 1.6;
}
.by {
  font-size: 14px;
  color: var(--muted-foreground);
}
.mail {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
  color: var(--muted-foreground);
  padding: 0 4px;
}
</style>
