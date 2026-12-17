import { SEL, q, qa, ACTIVITY_HREF, ATHLETE_HREF } from './selectors';
import type { QueueItem } from './queue';

/**
 * Turns what the feed shows into queue items. Only real activities count:
 * entity "Activity" and the members of a "GroupActivity". Posts (athlete or club),
 * club cards, challenges and promos are never queued: kudos are for friends' workouts.
 */

export interface Harvest {
  /** Activities you can still give kudos to. */
  pending: QueueItem[];
  /** Activities already kudoed (or your own): take them out of the queue. */
  done: string[];
}

export interface FeedCursor {
  before: number;
  cursor: number;
}

/** Shape of one entry in __NEXT_DATA__ and in /dashboard/feed (only the fields we read). */
export interface RawEntry {
  entity?: unknown;
  activity?: unknown;
  rowData?: unknown;
  cursorData?: { updated_at?: unknown; rank?: unknown };
  viewingAthlete?: { id?: unknown };
}

const str = (v: unknown): string | null =>
  typeof v === 'string' && v !== '' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : null;
const isId = (v: string | null): v is string => v !== null && /^\d+$/.test(v);
const time = (v: unknown): number | null => {
  if (typeof v !== 'string') return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};
const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** Entries from feed JSON (page data or the feed endpoint). */
export function harvestEntries(entries: readonly RawEntry[], viewerId: string | null, now: number): Harvest {
  const pending: QueueItem[] = [];
  const done: string[] = [];
  const add = (
    id: string | null,
    athleteId: string | null,
    name: unknown,
    start: unknown,
    sport: unknown,
    canKudo: unknown,
    hasKudoed: unknown,
    own: unknown,
  ) => {
    if (!isId(id)) return;
    const mine = own === true || (viewerId !== null && athleteId === viewerId);
    if (mine || hasKudoed === true || canKudo === false) return void done.push(id);
    if (canKudo !== true) return; // unknown state: leave it alone
    pending.push({
      activityId: id,
      athleteId: isId(athleteId) ? athleteId : null,
      athleteName: typeof name === 'string' ? name : '',
      startTime: time(start),
      sport: typeof sport === 'string' ? sport : null,
      seenAt: now,
    });
  };

  for (const e of entries) {
    if (e?.entity === 'Activity') {
      const a = obj(e.activity);
      if (!a) continue;
      const ath = obj(a.athlete);
      const kc = obj(a.kudosAndComments);
      add(str(a.id), str(ath?.athleteId), ath?.athleteName, a.startDate, a.type, kc?.canKudo, kc?.hasKudoed, a.ownedByCurrentAthlete);
    } else if (e?.entity === 'GroupActivity') {
      const list = obj(e.rowData)?.activities;
      if (!Array.isArray(list)) continue;
      for (const raw of list) {
        const a = obj(raw);
        if (!a || (a.entity !== undefined && a.entity !== 'Activity')) continue;
        add(
          str(a.activity_id_str) ?? str(a.activity_id),
          str(a.athlete_id_str) ?? str(a.athlete_id),
          a.athlete_name,
          a.start_date,
          a.type,
          a.can_kudo,
          a.has_kudoed,
          a.owned_by_current_athlete,
        );
      }
    }
    // Post, Club, challenges, promos…: never queued.
  }
  return { pending, done };
}

/** Where the next page of the feed starts, from the entries loaded so far. */
export function nextCursor(entries: readonly RawEntry[], prev: FeedCursor | null): FeedCursor | null {
  const ups = entries.map((e) => Number(e?.cursorData?.updated_at)).filter((n) => Number.isFinite(n) && n > 0);
  const last = Number(entries[entries.length - 1]?.cursorData?.rank);
  if (!ups.length || !Number.isFinite(last) || last <= 0) return null;
  return { before: Math.min(prev?.before ?? Infinity, ...ups), cursor: last };
}

export interface PageData {
  viewerId: string | null;
  entries: RawEntry[];
}

/** Reads the Next.js page data of /dashboard. Null when Strava changed the format. */
export function parseNextData(text: string | null | undefined): PageData | null {
  if (!text) return null;
  let d: unknown;
  try {
    d = JSON.parse(text);
  } catch {
    return null;
  }
  const dash = obj(obj(obj(obj(d)?.props)?.pageProps)?.dashboardData);
  const entries = obj(dash?.feed)?.entries;
  if (!dash || !Array.isArray(entries)) return null;
  const viewerId =
    str(obj(dash.currentAthlete)?.id) ?? str(obj((entries[0] as RawEntry | undefined)?.viewingAthlete)?.id);
  return { viewerId: isId(viewerId) ? viewerId : null, entries: entries as RawEntry[] };
}

export function readPageData(doc: Document = document): PageData | null {
  return parseNextData(q(doc, SEL.nextData)?.textContent);
}

/** Parses one /dashboard/feed JSON response. */
export function parseFeedPage(json: unknown): RawEntry[] | null {
  const entries = obj(json)?.entries;
  return Array.isArray(entries) ? (entries as RawEntry[]) : null;
}

// ---- the rendered feed (cards the user scrolls in) -----------------------------

function activityIds(el: Element): string[] {
  const ids = new Set<string>();
  for (const a of el.querySelectorAll('a[href]')) {
    const m = a.getAttribute('href')?.match(ACTIVITY_HREF);
    if (m) ids.add(m[1]);
  }
  return [...ids];
}

export interface DomActivity {
  activityId: string;
  athleteId: string | null;
  athleteName: string;
  kudoed: boolean;
  button: HTMLButtonElement;
}

/**
 * Each kudos button belongs to the smallest block around it that links to exactly one
 * activity (verified: solo cards, and each person in a group card). A kudos button with no
 * activity link around it (club or athlete post) is skipped.
 */
export function domActivities(root: ParentNode): DomActivity[] {
  const out: DomActivity[] = [];
  for (const entry of qa(root, SEL.feedEntry)) {
    for (const button of qa<HTMLButtonElement>(entry, SEL.kudosButton)) {
      let scope: Element | null = button;
      let ids: string[] = [];
      while (scope && scope !== entry.parentElement) {
        ids = activityIds(scope);
        if (ids.length) break;
        scope = scope.parentElement;
      }
      if (!scope || ids.length !== 1) continue;
      const owner = q<HTMLAnchorElement>(scope, SEL.ownerName);
      const athleteLink =
        owner?.closest('a[href]') ?? owner?.querySelector('a[href]') ?? scope.querySelector('a[href*="/athletes/"]');
      const athleteId = athleteLink?.getAttribute('href')?.match(ATHLETE_HREF)?.[1] ?? null;
      out.push({
        activityId: ids[0],
        athleteId,
        athleteName: owner?.textContent?.trim() ?? '',
        kudoed: !!q(button, SEL.filledKudos),
        button,
      });
    }
  }
  return out;
}

export function harvestDom(root: ParentNode, viewerId: string | null, now: number): Harvest {
  const pending: QueueItem[] = [];
  const done: string[] = [];
  for (const a of domActivities(root)) {
    if (a.kudoed || (viewerId !== null && a.athleteId === viewerId)) {
      done.push(a.activityId);
      continue;
    }
    // Without the viewer's id we can't tell your own activities apart: don't guess.
    if (viewerId === null) continue;
    pending.push({
      activityId: a.activityId,
      athleteId: a.athleteId,
      athleteName: a.athleteName,
      startTime: null,
      sport: null,
      seenAt: now,
    });
  }
  return { pending, done };
}

export function mergeHarvests(...hs: Harvest[]): Harvest {
  const done = new Set(hs.flatMap((h) => h.done));
  return { pending: hs.flatMap((h) => h.pending).filter((p) => !done.has(p.activityId)), done: [...done] };
}
