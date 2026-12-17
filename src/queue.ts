/**
 * Pure queue logic: no DOM, no chrome.*, no clock of its own (every function takes `now`).
 * Everything here is unit-tested in tests/queue.test.ts.
 */

export interface QueueItem {
  activityId: string;
  athleteId: string | null;
  athleteName: string;
  /** Activity start, ms since epoch. Null when only the feed's DOM was seen (no date there). */
  startTime: number | null;
  sport: string | null;
  /** When the extension first saw it, ms since epoch. */
  seenAt: number;
}

export interface Settings {
  /** Self-imposed kudos per rolling hour, 10–100. */
  perHour: number;
  /** Activities older than this are dropped from the queue. */
  maxAgeDays: number;
  /** Re-check "already kudoed?" before sending items not seen on the current page. */
  recheck: boolean;
  /** Favourite athletes: id → display name. */
  favourites: Record<string, string>;
  /** The bar on the feed is folded into one small line that scrolls away. */
  barHidden: boolean;
  /** Look further back in the feed when the Dashboard opens. Reads only; never sends. */
  autoFind: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  perHour: 100,
  maxAgeDays: 7,
  recheck: true,
  favourites: {},
  barHidden: false,
  autoFind: true,
};

export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;
export const MIN_PER_HOUR = 10;
export const MAX_PER_HOUR = 100;
/** The quiet look-back through the feed runs at most this often. */
export const LOOK_BACK_EVERY = 30 * 60 * 1000;

export function normalizeSettings(s: Partial<Settings> | undefined): Settings {
  const out = { ...DEFAULT_SETTINGS, ...(s ?? {}) };
  const per = Math.round(Number(out.perHour));
  out.perHour = Number.isFinite(per) ? Math.min(MAX_PER_HOUR, Math.max(MIN_PER_HOUR, per)) : DEFAULT_SETTINGS.perHour;
  const age = Math.round(Number(out.maxAgeDays));
  out.maxAgeDays = Number.isFinite(age) && age >= 1 ? Math.min(60, age) : DEFAULT_SETTINGS.maxAgeDays;
  out.recheck = out.recheck !== false;
  out.barHidden = out.barHidden === true;
  out.autoFind = out.autoFind !== false;
  out.favourites = out.favourites && typeof out.favourites === 'object' ? { ...out.favourites } : {};
  return out;
}

// ---- queue contents ---------------------------------------------------------

export type Queue = Record<string, QueueItem>;

/**
 * Adds items, de-duplicated by activityId. A known item keeps its first seenAt and
 * gains any field the new sighting knows better (e.g. startTime from the feed JSON).
 */
export function addItems(queue: Queue, items: readonly QueueItem[]): { queue: Queue; added: number } {
  const out: Queue = { ...queue };
  let added = 0;
  for (const it of items) {
    if (!/^\d+$/.test(it.activityId)) continue;
    const old = out[it.activityId];
    if (!old) {
      out[it.activityId] = { ...it };
      added++;
      continue;
    }
    out[it.activityId] = {
      activityId: old.activityId,
      athleteId: old.athleteId ?? it.athleteId,
      athleteName: old.athleteName || it.athleteName,
      startTime: old.startTime ?? it.startTime,
      sport: old.sport ?? it.sport,
      seenAt: Math.min(old.seenAt, it.seenAt),
    };
  }
  return { queue: out, added };
}

export function removeIds(queue: Queue, ids: Iterable<string>): { queue: Queue; removed: number } {
  const out: Queue = { ...queue };
  let removed = 0;
  for (const id of ids) {
    if (out[id]) {
      delete out[id];
      removed++;
    }
  }
  return { queue: out, removed };
}

/** The time an item is judged by: its start, else when we first saw it. */
export const itemTime = (it: QueueItem): number => it.startTime ?? it.seenAt;

/** Drops items older than maxAgeDays. */
export function expire(queue: Queue, now: number, maxAgeDays: number): { queue: Queue; dropped: number } {
  const limit = now - maxAgeDays * DAY;
  const old = Object.values(queue).filter((it) => itemTime(it) < limit).map((it) => it.activityId);
  const r = removeIds(queue, old);
  return { queue: r.queue, dropped: r.removed };
}

/** Send order: favourite athletes first, then newest first; ties by id for stable order. */
export function sortQueue(queue: Queue, favourites: Record<string, string>): QueueItem[] {
  const fav = (it: QueueItem) => (it.athleteId && favourites[it.athleteId] !== undefined ? 1 : 0);
  return Object.values(queue).sort(
    (a, b) => fav(b) - fav(a) || itemTime(b) - itemTime(a) || (a.activityId < b.activityId ? 1 : -1),
  );
}

// ---- hourly budget ----------------------------------------------------------

/** Timestamps (ms) of kudos sent in the last hour. */
export function pruneSent(sent: readonly number[], now: number): number[] {
  return sent.filter((t) => t > now - HOUR && t <= now + 60_000);
}

export interface Budget {
  used: number;
  left: number;
  /** When at least one more kudo may be sent (now if left > 0). */
  nextFreeAt: number;
}

export function budget(sent: readonly number[], now: number, perHour: number): Budget {
  const recent = pruneSent(sent, now).sort((a, b) => a - b);
  const used = recent.length;
  const left = Math.max(0, perHour - used);
  // The (used - perHour + 1)-th oldest kudo has to leave the window before one more fits.
  const nextFreeAt = left > 0 ? now : recent[used - perHour] + HOUR;
  return { used, left, nextFreeAt };
}

/** Whole minutes until `at`, rounded up, never below 1 while in the future. */
export function minutesUntil(at: number, now: number): number {
  return at <= now ? 0 : Math.max(1, Math.ceil((at - now) / 60_000));
}

// ---- block / backoff --------------------------------------------------------

export interface BlockState {
  /** No kudos until this time (ms). 0 = not blocked. */
  until: number;
  /** Length of the current or last block. */
  level: 'none' | '1h' | '24h';
  /** True from a block until the next successful kudo: a failure then escalates to 24 h. */
  sinceBlock: boolean;
}

export const NO_BLOCK: BlockState = { until: 0, level: 'none', sinceBlock: false };

export function isBlocked(b: BlockState, now: number): boolean {
  return b.until > now;
}

/** A failed kudo: block for 1 h, or 24 h if it failed again right after a block. */
export function onFailure(b: BlockState, now: number): BlockState {
  if (b.sinceBlock) return { until: now + DAY, level: '24h', sinceBlock: true };
  return { until: now + HOUR, level: '1h', sinceBlock: true };
}

/** A kudo went through: Strava accepts kudos again, so the next failure is a fresh 1 h. */
export function onSuccess(b: BlockState): BlockState {
  return b.sinceBlock ? { ...b, sinceBlock: false } : b;
}

// ---- the round planner -------------------------------------------------------

export type WaitReason = 'ok' | 'blocked' | 'budget';

/** Can a round start now, and if not, until when? */
export function canStart(
  b: BlockState,
  sent: readonly number[],
  now: number,
  perHour: number,
): { reason: WaitReason; until: number; left: number } {
  if (isBlocked(b, now)) return { reason: 'blocked', until: b.until, left: 0 };
  const bud = budget(sent, now, perHour);
  if (bud.left === 0) return { reason: 'budget', until: bud.nextFreeAt, left: 0 };
  return { reason: 'ok', until: now, left: bud.left };
}

export const MIN_DELAY_MS = 2000;
export const MAX_DELAY_MS = 5000;

export function randomDelay(random: () => number = Math.random): number {
  return Math.round(MIN_DELAY_MS + random() * (MAX_DELAY_MS - MIN_DELAY_MS));
}

/** Resolves after ms, or early (without throwing) when the signal aborts. */
export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
    function done() {
      clearTimeout(t);
      signal?.removeEventListener('abort', done);
      resolve();
    }
  });
}
