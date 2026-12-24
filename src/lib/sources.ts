// Where a visit came from (METRICS.md 3.13). One config file, so a new AI app is one line to add here.
// The browser works this out once, on the first page of a visit; the Worker checks the answer is tidy.

export const SOURCE_GROUPS = ['search', 'ai', 'social', 'own', 'other', 'unknown'] as const;
export type SourceGroup = (typeof SOURCE_GROUPS)[number];

export interface VisitSource {
  /** search, ai, social, own (links Angie tagged), other (any other site), unknown (no referrer, no tags) */
  g: SourceGroup;
  /** 'google', 'chatgpt', a utm_source, or the referring domain */
  s: string;
  /** utm_campaign, or '' */
  c: string;
  /** the first page of the visit, without the query */
  l: string;
}

export const NO_SOURCE: VisitSource = { g: 'unknown', s: '', c: '', l: '' };

type Rule = { host: RegExp; source: string };

// AI assistants are checked before search, because gemini.google.com is on google.com.
const AI: Rule[] = [
  { host: /^chatgpt\.com$/, source: 'chatgpt' },
  { host: /^chat\.openai\.com$/, source: 'chatgpt' },
  { host: /^perplexity\.ai$/, source: 'perplexity' },
  { host: /^gemini\.google\.com$/, source: 'gemini' },
  { host: /^copilot\.microsoft\.com$/, source: 'copilot' },
  { host: /^claude\.ai$/, source: 'claude' },
  { host: /^you\.com$/, source: 'you' },
];
const SEARCH: Rule[] = [
  { host: /^google\.[a-z.]+$/, source: 'google' },
  { host: /^bing\.com$/, source: 'bing' },
  { host: /^duckduckgo\.com$/, source: 'duckduckgo' },
  { host: /^search\.yahoo\.[a-z.]+$/, source: 'yahoo' },
  { host: /^yahoo\.co\.jp$/, source: 'yahoo' },
  { host: /^naver\.com$/, source: 'naver' },
  { host: /^yandex\.[a-z.]+$/, source: 'yandex' },
  { host: /^baidu\.com$/, source: 'baidu' },
  { host: /^ecosia\.org$/, source: 'ecosia' },
];
const SOCIAL: Rule[] = [
  { host: /^instagram\.com$/, source: 'instagram' },
  { host: /^(l\.|m\.)?facebook\.com$/, source: 'facebook' },
  { host: /^t\.co$/, source: 'x' },
  { host: /^x\.com$/, source: 'x' },
  { host: /^threads\.net$/, source: 'threads' },
  { host: /^tiktok\.com$/, source: 'tiktok' },
  { host: /^reddit\.com$/, source: 'reddit' },
  { host: /^xiaohongshu\.com$/, source: 'xiaohongshu' },
  { host: /^pinterest\.[a-z.]+$/, source: 'pinterest' },
  { host: /^youtube\.com$/, source: 'youtube' },
  { host: /^line\.me$/, source: 'line' },
];

const GROUPS: [SourceGroup, Rule[]][] = [
  ['ai', AI],
  ['search', SEARCH],
  ['social', SOCIAL],
];

/** 'https://www.Google.co.jp/search?q=x' or 'www.google.co.jp' → 'google.co.jp'. '' when it isn't a host. */
export function hostOf(value: string): string {
  const raw = value.trim().toLowerCase();
  if (!raw) return '';
  let host = raw;
  if (raw.includes('/') || raw.includes(':')) {
    try {
      host = new URL(raw.includes('://') ? raw : `https://${raw}`).hostname;
    } catch {
      return '';
    }
  }
  host = host.replace(/^www\./, '').replace(/\.$/, '');
  return /^[a-z0-9.-]+$/.test(host) && host.includes('.') ? host : '';
}

/** Match a host (or a tag that looks like one) against the three lists; the first group wins. */
function known(host: string): { g: SourceGroup; s: string } | null {
  for (const [g, rules] of GROUPS) {
    const hit = rules.find((r) => r.host.test(host));
    if (hit) return { g, s: hit.source };
  }
  return null;
}

/** A tag or domain, trimmed, lowercased and capped. */
export function tidy(value: unknown, max = 60): string {
  return typeof value === 'string' ? value.trim().toLowerCase().slice(0, max) : '';
}

/** Path only: no query, no fragment, starts with '/', capped. */
export function tidyPath(value: unknown, max = 120): string {
  if (typeof value !== 'string') return '';
  const path = value.split(/[?#]/)[0]!.trim();
  return path.startsWith('/') ? path.slice(0, max) : '';
}

export interface VisitFacts {
  /** document.referrer */
  referrer: string;
  /** this site's own host, so our own pages never start a visit */
  ownHost: string;
  utmSource?: string;
  utmCampaign?: string;
  /** location.pathname */
  path: string;
}

/** First match wins: a tag, then a known referrer, then any other site, then unknown. */
export function classifyVisit(f: VisitFacts): VisitSource {
  const l = tidyPath(f.path);
  const tag = tidy(f.utmSource).replace(/^www\./, '');
  if (tag) {
    const hit = known(tag);
    if (hit) return { g: hit.g, s: hit.s, c: tidy(f.utmCampaign), l };
    return { g: 'own', s: tag, c: tidy(f.utmCampaign), l };
  }
  const host = hostOf(f.referrer);
  const own = hostOf(f.ownHost);
  if (host && host !== own) {
    const hit = known(host);
    if (hit) return { ...hit, c: '', l };
    return { g: 'other', s: host.slice(0, 60), c: '', l };
  }
  return { g: 'unknown', s: '', c: '', l };
}

/** The Worker's check on what the browser sent: only tidy values are ever written. */
export function readSource(value: unknown): VisitSource {
  if (!value || typeof value !== 'object') return NO_SOURCE;
  const v = value as Record<string, unknown>;
  const g = SOURCE_GROUPS.find((x) => x === v.g);
  if (!g) return NO_SOURCE;
  return { g, s: tidy(v.s), c: tidy(v.c), l: tidyPath(v.l) };
}
