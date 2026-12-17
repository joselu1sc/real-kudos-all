import { SEL, ENDPOINTS, q, csrfToken } from './selectors';
import { parseFeedPage, type RawEntry } from './feed';

export type Fetch = typeof fetch;

export class HttpError extends Error {
  /** status 0 = network error or no CSRF token. */
  constructor(readonly status: number, readonly why = '') {
    super(`HTTP ${status}${why ? ` (${why})` : ''}`);
  }
}

/** Kudo state of one activity, as the viewer sees it. */
export type KudoState = 'can-kudo' | 'kudoed' | 'own';

/**
 * Reads the kudo state from an activity page's server HTML (verified 2026-12-11):
 * [data-react-class="ADPKudosAndComments"] → data-react-props JSON → canKudo.
 * Null when the element or the field is missing (Strava changed its markup).
 */
export function parseKudoState(html: string): KudoState | null {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const raw = q(doc, SEL.kudosProps)?.getAttribute('data-react-props');
  if (!raw) return null;
  let props: { canKudo?: unknown; ownedByCurrentAthlete?: unknown };
  try {
    props = JSON.parse(raw);
  } catch {
    return null;
  }
  if (props.ownedByCurrentAthlete === true) return 'own';
  if (props.canKudo === true) return 'can-kudo';
  if (props.canKudo === false) return 'kudoed';
  return null;
}

/** Same-origin GET of one activity page; returns its kudo state. */
export async function fetchKudoState(activityId: string, f: Fetch = fetch): Promise<KudoState | null> {
  const res = await f(ENDPOINTS.activityPage(activityId), {
    credentials: 'include',
    headers: { Accept: 'text/html' },
  });
  if (res.status === 404) return 'kudoed'; // deleted or private now: nothing to send
  if (!res.ok) throw new HttpError(res.status);
  return parseKudoState(await res.text());
}

/** One page of the "following" feed, as the feed's infinite scroll loads it. */
export async function fetchFeedPage(
  viewerId: string,
  before: number,
  cursor: number,
  f: Fetch = fetch,
): Promise<RawEntry[]> {
  const res = await f(ENDPOINTS.feedPage(viewerId, before, cursor), {
    credentials: 'include',
    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
  });
  if (!res.ok) throw new HttpError(res.status);
  const entries = parseFeedPage(await res.json());
  if (!entries) throw new HttpError(res.status, 'unexpected feed format');
  return entries;
}

/**
 * Looks for signs that Strava did not really accept a 2xx kudo. What a blocked kudo
 * returns is not documented, so this is defensive: a redirect to a login page, an
 * HTML page where JSON is expected, or a JSON body that says error / success:false.
 * Returns a short reason, or null when the response looks fine.
 */
export function blockedReason(res: Pick<Response, 'redirected' | 'url'>, contentType: string, body: string): string | null {
  if (res.redirected && /\/(login|session|onboarding)/.test(res.url)) return 'redirected to login';
  const text = body.trim();
  if (!text) return null; // empty 200: what a normal kudo looks like to axios
  if (/json/.test(contentType) || /^[{[]/.test(text)) {
    let j: unknown;
    try {
      j = JSON.parse(text);
    } catch {
      return null;
    }
    const o = j && typeof j === 'object' ? (j as Record<string, unknown>) : null;
    if (!o) return null;
    if (o.success === false) return 'success false';
    if (o.error || (Array.isArray(o.errors) && o.errors.length) || (o.errors && typeof o.errors === 'object' && Object.keys(o.errors).length))
      return 'error in body';
    if (typeof o.message === 'string' && /limit|too many|spam|block/i.test(o.message)) return 'limit message';
    return null;
  }
  if (/<html/i.test(text.slice(0, 500))) return 'html instead of json';
  return null;
}

/**
 * Gives kudos the way the feed's own button does (Strava's feed JS, verified 2026-12-17):
 * POST /feed/activity/{id}/kudo, no body, X-Requested-With: XMLHttpRequest, x-csrf-token
 * from meta[name="csrf"] (feed) or meta[name="csrf-token"], with cookies.
 * Throws HttpError on anything that doesn't look like success.
 */
export async function giveKudo(activityId: string, f: Fetch = fetch, token: string | null = csrfToken()): Promise<void> {
  if (!token) throw new HttpError(0, 'no csrf token');
  let res: Response;
  try {
    res = await f(ENDPOINTS.kudo(activityId), {
      method: 'POST',
      credentials: 'include',
      headers: {
        Accept: 'application/json, text/plain, */*',
        'X-Requested-With': 'XMLHttpRequest',
        'X-CSRF-Token': token,
      },
    });
  } catch {
    throw new HttpError(0, 'network');
  }
  if (!res.ok) throw new HttpError(res.status);
  const body = await res.text().catch(() => '');
  const why = blockedReason(res, res.headers.get('content-type') ?? '', body);
  if (why) throw new HttpError(res.status, why);
}
