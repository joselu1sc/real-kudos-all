import {
  addItems,
  removeIds,
  expire,
  sortQueue,
  pruneSent,
  canStart,
  onFailure,
  onSuccess,
  randomDelay,
  abortableSleep,
  LOOK_BACK_EVERY,
  DAY,
  type QueueItem,
} from './queue';
import { harvestEntries, nextCursor, type FeedCursor, type Harvest, type RawEntry } from './feed';
import { HttpError, type KudoState } from './strava';
import { runActive, type RunStatus, type Store } from './store';

/**
 * One round of "Give kudos", started only by a click:
 * 1. quietly look further back in the feed (at most every 30 min, max 60 pages, 1–2 s apart,
 *    stopping at an empty page or at activities older than the age limit);
 * 2. send up to the hourly budget, one at a time, 2–5 s apart, favourites then newest;
 * 3. stop at the first sign of limiting and pause 1 h (24 h if it happens right after a pause).
 */

export const MAX_LOOK_BACK_PAGES = 60;

/** Feed cursors carry seconds; accept milliseconds too. */
const cursorMs = (t: number) => (t < 1e12 ? t * 1000 : t);

export interface RunnerDeps {
  store: Store;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
  give: (activityId: string) => Promise<void>;
  kudoState: (activityId: string) => Promise<KudoState | null>;
  feedPage: (before: number, cursor: number) => Promise<RawEntry[]>;
  /** Where the look-back starts: the end of what the page already has. Null: skip the look-back. */
  startCursor: () => FeedCursor | null;
  viewerId: () => string | null;
  /** Activity ids seen on this page load (rendered or loaded): no need to re-check them. */
  seenOnPage: () => Set<string>;
  /** Called after each kudo so the page can show it. */
  onSent?: (activityId: string) => void;
  /** Random id of this tab. */
  owner: string;
}

/** Adds what the feed showed to the stored queue; drops what is already kudoed. */
export async function saveHarvest(store: Store, h: Harvest): Promise<void> {
  if (!h.pending.length && !h.done.length) return;
  await store.update((d) => ({ queue: addItems(removeIds(d.queue, h.done).queue, h.pending).queue }));
}

export type RunOutcome = RunStatus['phase'] | 'busy';

export function createRunner(deps: RunnerDeps) {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? abortableSleep;
  let abort: AbortController | null = null;

  function status(patch: Partial<RunStatus>) {
    return deps.store.update((d) => ({ run: { ...d.run, ...patch, owner: deps.owner, heartbeat: now() } }));
  }

  async function applyHarvest(h: Harvest, seen: Set<string>) {
    for (const p of h.pending) seen.add(p.activityId);
    for (const id of h.done) seen.add(id);
    await saveHarvest(deps.store, h);
  }

  async function lookBack(signal: AbortSignal, seen: Set<string>) {
    const d = await deps.store.get();
    if (now() - d.lastLookBack < LOOK_BACK_EVERY) return;
    const viewer = deps.viewerId();
    let cur = deps.startCursor();
    if (!viewer || !cur) return;
    for (let page = 0; page < MAX_LOOK_BACK_PAGES && cur; page++) {
      if (signal.aborted) return;
      if (page > 0) await sleep(1000 + Math.round((deps.random ?? Math.random)() * 1000), signal);
      if (signal.aborted) return;
      let entries: RawEntry[];
      try {
        entries = await deps.feedPage(cur.before, cur.cursor);
      } catch {
        break; // keep what we have; the kudos part decides about limiting
      }
      if (!entries.length) break;
      await applyHarvest(harvestEntries(entries, viewer, now()), seen);
      cur = nextCursor(entries, cur);
      await status({});
      // Older than the age limit would only be dropped again: stop here.
      if (cur && cursorMs(cur.before) < now() - d.settings.maxAgeDays * DAY) break;
    }
    await deps.store.set({ lastLookBack: now() });
  }

  async function giveKudos(): Promise<RunOutcome> {
    if (abort) return 'busy';
    const first = await deps.store.get();
    if (runActive(first.run, now()) && first.run.owner !== deps.owner) return 'busy';
    const gate = canStart(first.block, first.sent, now(), first.settings.perHour);
    if (gate.reason !== 'ok') {
      const phase = gate.reason === 'blocked' ? 'blocked' : 'limit';
      await status({ phase, index: 0, total: 0, sent: 0, stopRequested: false });
      return phase;
    }

    const ctrl = new AbortController();
    abort = ctrl;
    const signal = ctrl.signal;
    let sent = 0;
    try {
      await status({ phase: 'looking', index: 0, total: 0, sent: 0, stopRequested: false });
      const seen = new Set(deps.seenOnPage());
      await lookBack(signal, seen);
      if (signal.aborted) return await finish('stopped', 0);

      await deps.store.update((cur) => {
        const exp = expire(cur.queue, now(), cur.settings.maxAgeDays);
        return { queue: exp.queue, lastDropped: exp.dropped, sent: pruneSent(cur.sent, now()) };
      });
      const d = await deps.store.get();

      const left = canStart(d.block, d.sent, now(), d.settings.perHour).left;
      const order: QueueItem[] = sortQueue(d.queue, d.settings.favourites);
      const total = Math.min(left, order.length);
      if (total === 0) return await finish('done', 0);

      let networkFails = 0;
      let verified = false;
      let firstRequest = true;
      for (const item of order) {
        if (sent >= total) break;
        if (signal.aborted) return await finish('stopped', sent);
        if (!firstRequest) await sleep(randomDelay(deps.random), signal);
        if (signal.aborted) return await finish('stopped', sent);
        firstRequest = false;
        await status({ phase: 'sending', index: sent + 1, total, sent });

        // Given on the phone since we saw it? Only for items this page hasn't shown.
        if (d.settings.recheck && !seen.has(item.activityId)) {
          let state: KudoState | null = null;
          try {
            state = await deps.kudoState(item.activityId);
          } catch (e) {
            if (e instanceof HttpError && e.status === 429) return await fail(sent);
          }
          if (state === 'kudoed' || state === 'own') {
            await drop(item.activityId);
            continue;
          }
          await sleep(randomDelay(deps.random) / 2, signal);
          if (signal.aborted) return await finish('stopped', sent);
        }

        try {
          await deps.give(item.activityId);
        } catch (e) {
          const code = e instanceof HttpError ? e.status : 0;
          if (code === 404) {
            await drop(item.activityId); // deleted activity: nothing to send
            continue;
          }
          if (code === 0 && ++networkFails < 2) continue; // one network blip: try the next
          return await fail(sent);
        }
        networkFails = 0;

        // Strava might answer 200 and ignore the kudo when limiting: check the first one.
        if (!verified) {
          verified = true;
          const state = await deps.kudoState(item.activityId).catch(() => null);
          if (state === 'can-kudo') return await fail(sent);
        }

        sent++;
        await deps.store.update((cur) => ({
          sent: [...pruneSent(cur.sent, now()), now()],
          queue: removeIds(cur.queue, [item.activityId]).queue,
          block: onSuccess(cur.block),
        }));
        deps.onSent?.(item.activityId);
      }
      const end = await deps.store.get();
      const after = canStart(end.block, end.sent, now(), end.settings.perHour);
      return await finish(after.reason === 'budget' && Object.keys(end.queue).length ? 'limit' : 'done', sent);
    } catch {
      return await finish('error', sent);
    } finally {
      abort = null;
    }

    async function drop(id: string) {
      await deps.store.update((cur) => ({ queue: removeIds(cur.queue, [id]).queue }));
    }

    async function fail(n: number): Promise<RunOutcome> {
      await deps.store.update((cur) => ({ block: onFailure(cur.block, now()) }));
      return finish('blocked', n);
    }

    async function finish(phase: RunStatus['phase'], n: number): Promise<RunOutcome> {
      await status({ phase, sent: n, stopRequested: false });
      return phase;
    }
  }

  /**
   * Only the look-back, when the Dashboard opens: fills the list so nobody has to
   * scroll. Reads feed pages; never sends kudos. Skipped while paused or busy.
   */
  async function findOnly(): Promise<RunOutcome> {
    if (abort) return 'busy';
    const first = await deps.store.get();
    if (runActive(first.run, now()) && first.run.owner !== deps.owner) return 'busy';
    if (first.block.until > now()) return 'idle';
    if (now() - first.lastLookBack < LOOK_BACK_EVERY) return 'idle';
    const ctrl = new AbortController();
    abort = ctrl;
    const before = first.run;
    try {
      await status({ phase: 'looking', index: 0, total: 0, sent: 0, stopRequested: false });
      await lookBack(ctrl.signal, new Set(deps.seenOnPage()));
      await deps.store.update((cur) => {
        const exp = expire(cur.queue, now(), cur.settings.maxAgeDays);
        return { queue: exp.queue, lastDropped: exp.dropped };
      });
    } catch {
      /* keep what we found */
    } finally {
      abort = null;
      // Put back the previous message (e.g. "Done: 40 kudos sent") instead of a new one.
      const stale = before.phase === 'looking' || before.phase === 'sending';
      await status(stale ? { phase: 'idle', index: 0, total: 0, sent: 0, stopRequested: false } : { ...before, stopRequested: false });
    }
    return 'idle';
  }

  return {
    giveKudos,
    findOnly,
    stop: () => abort?.abort(),
    get running() {
      return abort !== null;
    },
  };
}
