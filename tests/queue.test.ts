import { describe, it, expect } from 'vitest';
import {
  addItems,
  removeIds,
  expire,
  sortQueue,
  budget,
  pruneSent,
  minutesUntil,
  onFailure,
  onSuccess,
  isBlocked,
  canStart,
  normalizeSettings,
  randomDelay,
  NO_BLOCK,
  HOUR,
  DAY,
  type QueueItem,
} from '../src/queue';

const T0 = Date.parse('2026-12-17T08:00:00Z');

const item = (id: string, over: Partial<QueueItem> = {}): QueueItem => ({
  activityId: id,
  athleteId: `a${id}`,
  athleteName: `Name ${id}`,
  startTime: T0 - Number(id) * HOUR,
  sport: 'Run',
  seenAt: T0,
  ...over,
});

describe('addItems / removeIds', () => {
  it('de-duplicates by activityId and counts only new ones', () => {
    let r = addItems({}, [item('1'), item('2'), item('1')]);
    expect(Object.keys(r.queue)).toEqual(['1', '2']);
    expect(r.added).toBe(2);
    r = addItems(r.queue, [item('2'), item('3')]);
    expect(r.added).toBe(1);
    expect(Object.keys(r.queue).sort()).toEqual(['1', '2', '3']);
  });

  it('keeps the first seenAt and fills in what a later sighting knows', () => {
    const dom = item('5', { startTime: null, sport: null, athleteName: '', seenAt: T0 });
    const json = item('5', { seenAt: T0 + 1000 });
    const r = addItems(addItems({}, [dom]).queue, [json]);
    expect(r.queue['5']).toMatchObject({ startTime: json.startTime, sport: 'Run', athleteName: 'Name 5', seenAt: T0 });
  });

  it('ignores ids that are not numbers', () => {
    expect(addItems({}, [item('abc')]).added).toBe(0);
  });

  it('removes ids that exist and counts them', () => {
    const q = addItems({}, [item('1'), item('2')]).queue;
    const r = removeIds(q, ['1', '9']);
    expect(Object.keys(r.queue)).toEqual(['2']);
    expect(r.removed).toBe(1);
  });

  it('does not mutate its input', () => {
    const q = addItems({}, [item('1')]).queue;
    removeIds(q, ['1']);
    addItems(q, [item('2')]);
    expect(Object.keys(q)).toEqual(['1']);
  });
});

describe('priority and expiry', () => {
  it('sorts favourites first, then newest first', () => {
    const q = addItems({}, [item('1'), item('2'), item('3'), item('4')]).queue;
    // newest = smallest id (startTime = T0 - id hours)
    expect(sortQueue(q, {}).map((i) => i.activityId)).toEqual(['1', '2', '3', '4']);
    expect(sortQueue(q, { a3: 'Fav' }).map((i) => i.activityId)).toEqual(['3', '1', '2', '4']);
    expect(sortQueue(q, { a4: 'x', a2: 'y' }).map((i) => i.activityId)).toEqual(['2', '4', '1', '3']);
  });

  it('uses seenAt when the start time is unknown', () => {
    const q = addItems({}, [item('1', { startTime: null, seenAt: T0 - 10 * HOUR }), item('2')]).queue;
    expect(sortQueue(q, {}).map((i) => i.activityId)).toEqual(['2', '1']);
  });

  it('drops items older than maxAgeDays and counts them', () => {
    const q = addItems({}, [
      item('1', { startTime: T0 - 2 * DAY }),
      item('2', { startTime: T0 - 8 * DAY }),
      item('3', { startTime: null, seenAt: T0 - 9 * DAY }),
    ]).queue;
    const r = expire(q, T0, 7);
    expect(Object.keys(r.queue)).toEqual(['1']);
    expect(r.dropped).toBe(2);
    expect(expire(q, T0, 14).dropped).toBe(0);
  });
});

describe('hourly budget', () => {
  it('counts only the last 60 minutes', () => {
    const sent = [T0 - 2 * HOUR, T0 - 61 * 60_000, T0 - 59 * 60_000, T0 - 1000];
    expect(pruneSent(sent, T0)).toEqual([T0 - 59 * 60_000, T0 - 1000]);
    expect(budget(sent, T0, 100)).toEqual({ used: 2, left: 98, nextFreeAt: T0 });
  });

  it('when full, frees up when the oldest kudo in the window turns one hour old', () => {
    const sent = Array.from({ length: 10 }, (_, i) => T0 - 40 * 60_000 + i * 1000);
    const b = budget(sent, T0, 10);
    expect(b.left).toBe(0);
    expect(b.nextFreeAt).toBe(T0 - 40 * 60_000 + HOUR); // 20 min from now
    expect(minutesUntil(b.nextFreeAt, T0)).toBe(20);
  });

  it('after lowering the limit below what was sent, waits for enough kudos to age out', () => {
    const sent = Array.from({ length: 30 }, (_, i) => T0 - 50 * 60_000 + i * 60_000); // one a minute
    const b = budget(sent, T0, 10);
    // 21 must leave the window; the 21st oldest was sent at T0-50min+20min
    expect(b.nextFreeAt).toBe(T0 - 30 * 60_000 + HOUR);
  });

  it('minutesUntil rounds up and never shows 0 while waiting', () => {
    expect(minutesUntil(T0 + 1000, T0)).toBe(1);
    expect(minutesUntil(T0 + 21 * 60_000 + 1, T0)).toBe(22);
    expect(minutesUntil(T0, T0)).toBe(0);
  });
});

describe('block / backoff state machine', () => {
  it('first failure pauses 1 h', () => {
    const b = onFailure(NO_BLOCK, T0);
    expect(b).toEqual({ until: T0 + HOUR, level: '1h', sinceBlock: true });
    expect(isBlocked(b, T0 + HOUR - 1)).toBe(true);
    expect(isBlocked(b, T0 + HOUR)).toBe(false);
  });

  it('failing again right after the pause (no kudo got through) pauses 24 h', () => {
    const b1 = onFailure(NO_BLOCK, T0);
    const b2 = onFailure(b1, T0 + HOUR + 5000);
    expect(b2).toEqual({ until: T0 + HOUR + 5000 + DAY, level: '24h', sinceBlock: true });
    // and keeps escalating to 24 h while nothing gets through
    expect(onFailure(b2, b2.until + 1).level).toBe('24h');
  });

  it('a successful kudo after a pause resets the escalation', () => {
    const b1 = onFailure(NO_BLOCK, T0);
    const ok = onSuccess(b1);
    expect(ok.sinceBlock).toBe(false);
    expect(onFailure(ok, T0 + 3 * HOUR).level).toBe('1h');
    expect(onSuccess(NO_BLOCK)).toBe(NO_BLOCK);
  });

  it('canStart reports pauses first, then the budget', () => {
    const full = Array.from({ length: 10 }, () => T0 - 1000);
    expect(canStart(onFailure(NO_BLOCK, T0), [], T0, 100)).toMatchObject({ reason: 'blocked', until: T0 + HOUR });
    expect(canStart(NO_BLOCK, full, T0, 10)).toMatchObject({ reason: 'budget', until: T0 - 1000 + HOUR });
    expect(canStart(NO_BLOCK, full, T0, 100)).toMatchObject({ reason: 'ok', left: 90 });
  });
});

describe('settings', () => {
  it('clamps the hourly limit to 10–100 and fills defaults', () => {
    expect(normalizeSettings(undefined)).toEqual({ perHour: 100, maxAgeDays: 7, recheck: true, favourites: {}, barHidden: false, autoFind: true });
    expect(normalizeSettings({ barHidden: true }).barHidden).toBe(true);
    expect(normalizeSettings({ perHour: 500 }).perHour).toBe(100);
    expect(normalizeSettings({ perHour: 1 }).perHour).toBe(10);
    expect(normalizeSettings({ perHour: NaN }).perHour).toBe(100);
    expect(normalizeSettings({ recheck: false }).recheck).toBe(false);
  });

  it('random delay stays within 2–5 s', () => {
    expect(randomDelay(() => 0)).toBe(2000);
    expect(randomDelay(() => 0.999999)).toBe(5000);
  });
});
