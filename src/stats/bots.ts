// Visits from robots are not counted (METRICS.md section 1, "Who is excluded").

// The common crawlers, link checkers, preview fetchers and scripted browsers.
const BOT_WORDS =
  /bot\b|bot[/;)]|crawl|spider|slurp|scrape|fetch|monitor|uptime|lighthouse|pagespeed|headless|phantom|puppeteer|playwright|selenium|curl\/|wget|python|java\/|go-http|okhttp|libwww|httpclient|axios|node-fetch|undici|preview|facebookexternalhit|embedly|whatsapp|telegram|discord|slack|skype|google-read-aloud|chrome-lighthouse|gtmetrix|pingdom|statuscake|semrush|ahrefs|mj12|dotbot|petalbot|bytespider|gptbot|chatgpt-user|oai-searchbot|claudebot|claude-web|perplexity|ccbot|applebot|bingpreview|duckduckbot|yandex|baidu/i;

/** What Cloudflare knows about the request (bot scores only exist on some plans). */
export interface BotFacts {
  verifiedBot?: boolean;
  score?: number;
}

/** True when the request should not be counted. A missing user agent is always a bot. */
export function isBot(userAgent: string | null | undefined, cf?: BotFacts | null): boolean {
  if (cf?.verifiedBot) return true;
  // A score of 0 means "not scored", so only 1–29 counts as "probably automated".
  if (typeof cf?.score === 'number' && cf.score > 0 && cf.score < 30) return true;
  const ua = (userAgent ?? '').trim();
  if (!ua) return true;
  return BOT_WORDS.test(ua);
}
