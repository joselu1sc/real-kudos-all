/**
 * Every assumption about Strava's pages and endpoints lives in this file.
 * When Strava changes its markup, this should be the only file to fix.
 *
 * Verified on a logged-in https://www.strava.com/dashboard on 2026-12-17 (see docs/strava-findings.md).
 * Each list holds fallbacks, tried in order. Never match on English text: Strava's UI language varies.
 * Class names are hashed (e.g. "Card_feedEntry__pwGAg"), so we use data-testid and URLs.
 */

export const SEL = {
  /** Next.js page data: the first ~10 feed entries as JSON, with entity types and kudo state. */
  nextData: ['script#__NEXT_DATA__'],
  /** One card in the feed (activity, group activity, post, club, challenge…). */
  feedEntry: ['[data-testid="web-feed-entry"]'],
  /** The feed column. Our bar goes right before it. */
  feedColumn: ['.feature-feed'],
  /** Strava's own kudos button; one per activity (a group card has one per person you follow). */
  kudosButton: ['button[data-testid="kudos_button"]'],
  filledKudos: ['[data-testid="filled_kudos"]'],
  unfilledKudos: ['[data-testid="unfilled_kudos"]'],
  ownerName: ['[data-testid="owners-name"]'],
  /**
   * The feed page has <meta name="csrf">; other pages have <meta name="csrf-token">.
   * Strava's own feed JS reads them in this order and sends the value as x-csrf-token.
   */
  csrfToken: ['meta[name="csrf"]', 'meta[name="csrf-token"]'],
  /** Activity page props that carry the viewer's kudo state ("canKudo"). */
  kudosProps: ['[data-react-class="ADPKudosAndComments"]'],
} as const;

export const ENDPOINTS = {
  /** XHR POST, no body. Same request the feed's own kudos button sends. */
  kudo: (activityId: string) => `/feed/activity/${encodeURIComponent(activityId)}/kudo`,
  activityPage: (activityId: string) => `/activities/${encodeURIComponent(activityId)}`,
  /**
   * The JSON the feed's infinite scroll loads (verified 2026-12-17):
   * before = smallest cursorData.updated_at seen so far (seconds),
   * cursor = cursorData.rank of the last entry. Returns { entries, pagination }.
   */
  feedPage: (athleteId: string, before: number, cursor: number) =>
    `/dashboard/feed?feed_type=following&athlete_id=${encodeURIComponent(athleteId)}` +
    `&before=${encodeURIComponent(String(before))}&cursor=${encodeURIComponent(String(cursor))}`,
} as const;

type Root = ParentNode;

export function q<T extends Element = HTMLElement>(root: Root, list: readonly string[]): T | null {
  for (const s of list) {
    const el = root.querySelector<T>(s);
    if (el) return el;
  }
  return null;
}

export function qa<T extends Element = HTMLElement>(root: Root, list: readonly string[]): T[] {
  for (const s of list) {
    const els = root.querySelectorAll<T>(s);
    if (els.length) return [...els];
  }
  return [];
}

/** "/activities/123" exactly (no "/activities/123/segments/…"), with an optional query or hash. */
export const ACTIVITY_HREF = /^(?:https:\/\/www\.strava\.com)?\/activities\/(\d+)(?:[?#]|$)/;
export const ATHLETE_HREF = /^(?:https:\/\/www\.strava\.com)?\/athletes\/(\d+)(?:[?#/]|$)/;

export function csrfToken(doc: Document = document): string | null {
  return q<HTMLMetaElement>(doc, SEL.csrfToken)?.content || null;
}
