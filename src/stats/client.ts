// The visit counter in the browser (METRICS.md section 2). No cookies, no ID, nothing about the person:
// one tab session in sessionStorage stops the same thing being counted twice, and one date in localStorage
// says "already counted today". Events go out with navigator.sendBeacon and are never waited for.
//
// Pages mark what to count with data attributes:
//   <body data-listing-id="…">          the page is that listing's own page      → pageview
//   data-impression="…"                  a row or card for that listing           → impression (50% visible for 1s)
//   data-official="…"                    its "Official site ↗" link               → click
import { classifyVisit, NO_SOURCE, type VisitSource } from '../lib/sources';

const ENDPOINT = '/api/e';
const OPT_OUT = 'vf.nostats'; // localStorage: this browser is ours, count nothing
const DAY = 'vf.day'; // localStorage: the last UTC day this browser was counted as a visitor
const SRC = 'vf.src'; // sessionStorage: where this visit came from
const SENT = 'vf.sent'; // sessionStorage: what this visit has already counted

type Value = string | undefined;

const browser = typeof window !== 'undefined' && typeof document !== 'undefined';

// Storage can be blocked (private mode): fall back to memory for the life of the page.
const memory = new Map<string, string>();
function read(area: 'sessionStorage' | 'localStorage', key: string): string | null {
  try {
    return window[area].getItem(key);
  } catch {
    return memory.get(`${area}:${key}`) ?? null;
  }
}
function write(area: 'sessionStorage' | 'localStorage', key: string, value: string | null) {
  try {
    if (value === null) window[area].removeItem(key);
    else window[area].setItem(key, value);
  } catch {
    if (value === null) memory.delete(`${area}:${key}`);
    else memory.set(`${area}:${key}`, value);
  }
}

/** ?nostats switches counting off in this browser for good; ?stats switches it back on. */
function optedOut(): boolean {
  const q = new URLSearchParams(location.search);
  if (q.has('stats')) write('localStorage', OPT_OUT, null);
  else if (q.has('nostats')) write('localStorage', OPT_OUT, '1');
  return read('localStorage', OPT_OUT) === '1' || (q.has('nostats') && !q.has('stats'));
}

const sentKeys = new Set<string>();
let loaded = false;
function once(key: string): boolean {
  if (!loaded) {
    loaded = true;
    try {
      for (const k of JSON.parse(read('sessionStorage', SENT) ?? '[]') as string[]) sentKeys.add(k);
    } catch {
      // a damaged list is the same as an empty one
    }
  }
  if (sentKeys.has(key)) return false;
  sentKeys.add(key);
  write('sessionStorage', SENT, JSON.stringify([...sentKeys].slice(-400)));
  return true;
}

let off = true;
let source: VisitSource = NO_SOURCE;

function post(body: Record<string, unknown>) {
  const json = JSON.stringify({ ...body, p: location.pathname, src: source });
  try {
    if (navigator.sendBeacon?.(ENDPOINT, json)) return;
  } catch {
    // fall through to fetch
  }
  void fetch(ENDPOINT, { method: 'POST', body: json, keepalive: true }).catch(() => {});
}

/** Count something once per visit (the key says what "the same thing" is), or every time when no key is given. */
export function track(t: string, value?: Value, opts: { listing?: string; once?: string } = {}) {
  if (!browser || off) return;
  if (opts.once && !once(opts.once)) return;
  post({ t, ...(opts.listing ? { listing_id: opts.listing } : {}), ...(value ? { value } : {}) });
}

/** The first page of a visit works out where it came from, and every later event carries the answer. */
function startVisit() {
  const saved = read('sessionStorage', SRC);
  if (saved) {
    try {
      source = JSON.parse(saved) as VisitSource;
      return;
    } catch {
      // damaged: treat as a new visit
    }
  }
  const q = new URLSearchParams(location.search);
  source = classifyVisit({
    referrer: document.referrer,
    ownHost: location.hostname,
    utmSource: q.get('utm_source') ?? '',
    utmCampaign: q.get('utm_campaign') ?? '',
    path: location.pathname,
  });
  write('sessionStorage', SRC, JSON.stringify(source));
  post({ t: 'visit' });
}

/** One "visitor" per browser per UTC day. Without storage it is once per page load, so it can run slightly high. */
function countVisitor() {
  const today = new Date().toISOString().slice(0, 10);
  if (read('localStorage', DAY) === today) return;
  write('localStorage', DAY, today);
  post({ t: 'visitor' });
}

// ---- impressions: a row at least half on screen for one whole second ----
const watching = new WeakSet<Element>();
const timers = new Map<Element, number>();
let seen: IntersectionObserver | null = null;

function watch(el: Element) {
  if (watching.has(el) || !seen) return;
  const id = el.getAttribute('data-impression');
  if (!id) return;
  watching.add(el);
  seen.observe(el);
}
function sweep(root: ParentNode) {
  if (root instanceof Element && root.hasAttribute('data-impression')) watch(root);
  root.querySelectorAll?.('[data-impression]').forEach(watch);
}

function startImpressions() {
  if (!('IntersectionObserver' in window)) return;
  seen = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const id = e.target.getAttribute('data-impression') ?? '';
        const running = timers.get(e.target);
        if (e.isIntersecting && e.intersectionRatio >= 0.5) {
          if (running === undefined)
            timers.set(
              e.target,
              window.setTimeout(() => {
                timers.delete(e.target);
                track('impression', undefined, { listing: id, once: `imp:${id}` });
              }, 1000),
            );
        } else if (running !== undefined) {
          clearTimeout(running);
          timers.delete(e.target);
        }
      }
    },
    { threshold: [0, 0.5] },
  );
  sweep(document);
  // The landing page draws its rows after load, and filtering swaps them: watch what appears.
  new MutationObserver((changes) => {
    for (const c of changes)
      c.addedNodes.forEach((n) => n.nodeType === 1 && sweep(n as unknown as ParentNode));
  }).observe(document.body, { childList: true, subtree: true });
}

// ---- clicks to the official site: sent before the browser follows the link, which is never delayed ----
function startClicks() {
  const onClick = (e: MouseEvent) => {
    if (e.type === 'auxclick' && e.button !== 1) return;
    const a = (e.target as Element | null)?.closest?.('[data-official]');
    const id = a?.getAttribute('data-official');
    if (id) track('click', undefined, { listing: id, once: `clk:${id}` });
  };
  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', onClick, true);
}

function begin() {
  if (optedOut()) return;
  off = false;
  startVisit();
  countVisitor();
  const listing = document.body.getAttribute('data-listing-id') ?? '';
  track('pageview', undefined, {
    listing,
    once: listing ? `pv:${listing}` : `pv:${location.pathname}`,
  });
  startImpressions();
  startClicks();
}

if (browser) {
  const go = () => {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin);
    else begin();
  };
  // A page the browser loads in the background (prerender) isn't a visit until the person sees it.
  if ((document as Document & { prerendering?: boolean }).prerendering)
    document.addEventListener('prerenderingchange', go, { once: true });
  else go();
}
