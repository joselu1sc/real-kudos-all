import { describe, it, expect, vi } from 'vitest';
import { createRunner, MAX_LOOK_BACK_PAGES, type RunnerDeps } from '../src/runner';
import { memoryStore, IDLE_RUN, type Data } from '../src/store';
import { HttpError, type KudoState } from '../src/strava';
import { HOUR, DAY, NO_BLOCK, DEFAULT_SETTINGS, type QueueItem } from '../src/queue';
import type { RawEntry } from '../src/feed';

const T0 = Date.parse('2026-12-17T08:00:00Z');
const S0 = T0 / 1000; // feed cursors are in seconds

const item = (id: string, over: Partial<QueueItem> = {}): QueueItem => ({
  activityId: id,
  athleteId: `a${id}`,
  athleteName: `N${id}`,
  startTime: T0 - Number(id) * 60_000,
  sport: 'Run',
  seenAt: T0,
  ...over,
});

const queueOf = (...items: QueueItem[]) => Object.fromEntries(items.map((i) => [i.activityId, i]));

function setup(init: Partial<Data> = {}, over: Partial<RunnerDeps> = {}) {
  const store = memoryStore({ lastLookBack: T0, ...init }); // look-back off unless a test wants it
  let clock = T0;
  const sleeps: number[] = [];
  const given: string[] = [];
  const deps: RunnerDeps = {
    store,
    owner: 'me',
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    random: () => 0.5,
    give: vi.fn(async (id: string) => {
      given.push(id);
    }),
    kudoState: vi.fn(async (id: string): Promise<KudoState | null> => (given.includes(id) ? 'kudoed' : 'can-kudo')),
    feedPage: vi.fn(async () => []),
    startCursor: () => ({ before: S0, cursor: 200 }),
    viewerId: () => '9000',
    seenOnPage: () => new Set(Object.keys(init.queue ?? {})), // everything "seen": no re-checks
    ...over,
  };
  const runner = createRunner(deps);
  return { store, runner, deps, given, sleeps, tick: (ms: number) => (clock += ms), now: () => clock };
}

describe('Give kudos round', () => {
  it('sends favourites first, then newest, with 2–5 s pauses, and empties the queue', async () => {
    const s = setup({
      queue: queueOf(item('1'), item('2'), item('3')),
      settings: { ...DEFAULT_SETTINGS, favourites: { a3: 'Fav' } },
    });
    await expect(s.runner.giveKudos()).resolves.toBe('done');
    expect(s.given).toEqual(['3', '1', '2']);
    expect(s.sleeps.filter((ms) => ms >= 2000)).toEqual([3500, 3500]);
    expect(s.store.data.queue).toEqual({});
    expect(s.store.data.sent).toHaveLength(3);
    expect(s.store.data.run).toMatchObject({ phase: 'done', sent: 3 });
  });

  it('stays within the hourly budget and leaves the rest queued', async () => {
    const s = setup({
      queue: queueOf(item('1'), item('2'), item('3'), item('4'), item('5')),
      sent: Array.from({ length: 7 }, () => T0 - 10 * 60_000),
      settings: { ...DEFAULT_SETTINGS, perHour: 10 },
    });
    await expect(s.runner.giveKudos()).resolves.toBe('limit');
    expect(s.given).toEqual(['1', '2', '3']);
    expect(Object.keys(s.store.data.queue).sort()).toEqual(['4', '5']);
    // and a second click waits for the window
    expect(await s.runner.giveKudos()).toBe('limit');
    expect(s.given).toHaveLength(3);
  });

  it('Stop ends the round after the current kudo and keeps the rest', async () => {
    const s = setup({ queue: queueOf(item('1'), item('2'), item('3')) });
    (s.deps.give as ReturnType<typeof vi.fn>).mockImplementation(async (id: string) => {
      s.given.push(id);
      if (id === '1') s.runner.stop();
    });
    await expect(s.runner.giveKudos()).resolves.toBe('stopped');
    expect(s.given).toEqual(['1']);
    expect(Object.keys(s.store.data.queue).sort()).toEqual(['2', '3']);
    expect(s.store.data.run).toMatchObject({ phase: 'stopped', sent: 1 });
  });

  it('a refused kudo (429) pauses 1 h and keeps the queue; failing right after the pause escalates to 24 h', async () => {
    const s = setup({ queue: queueOf(item('1'), item('2'), item('3')) });
    let refuse = false;
    (s.deps.give as ReturnType<typeof vi.fn>).mockImplementation(async (id: string) => {
      if (refuse || id === '2') throw new HttpError(429);
      s.given.push(id);
    });
    await expect(s.runner.giveKudos()).resolves.toBe('blocked');
    expect(s.given).toEqual(['1']);
    expect(Object.keys(s.store.data.queue).sort()).toEqual(['2', '3']);
    const b1 = s.store.data.block;
    expect(b1.level).toBe('1h');
    expect(b1.until).toBe(s.now() + HOUR);

    // During the pause a click sends nothing.
    expect(await s.runner.giveKudos()).toBe('blocked');

    // After the pause, Strava refuses again straight away: 24 h.
    s.tick(HOUR + 1);
    refuse = true;
    await expect(s.runner.giveKudos()).resolves.toBe('blocked');
    expect(s.store.data.block.level).toBe('24h');
    expect(s.store.data.block.until).toBe(s.now() + DAY);
  });

  it('after a pause, a kudo that gets through resets the backoff to 1 h', async () => {
    const s = setup({
      queue: queueOf(item('1'), item('2')),
      block: { until: T0 - 1, level: '1h', sinceBlock: true },
    });
    (s.deps.give as ReturnType<typeof vi.fn>).mockImplementation(async (id: string) => {
      if (id === '2') throw new HttpError(500);
      s.given.push(id);
    });
    await s.runner.giveKudos();
    expect(s.given).toEqual(['1']);
    expect(s.store.data.block.level).toBe('1h');
  });

  it('one network blip moves on; two in a row pause', async () => {
    const s = setup({ queue: queueOf(item('1'), item('2'), item('3'), item('4')) });
    const fails = new Set(['1', '3', '4']);
    (s.deps.give as ReturnType<typeof vi.fn>).mockImplementation(async (id: string) => {
      if (fails.has(id)) throw new HttpError(0, 'network');
      s.given.push(id);
    });
    await expect(s.runner.giveKudos()).resolves.toBe('blocked');
    expect(s.given).toEqual(['2']);
    expect(s.store.data.block.level).toBe('1h');
    expect(Object.keys(s.store.data.queue).sort()).toEqual(['1', '3', '4']);
  });

  it('a deleted activity (404) is dropped without pausing', async () => {
    const s = setup({ queue: queueOf(item('1'), item('2')) });
    (s.deps.give as ReturnType<typeof vi.fn>).mockImplementation(async (id: string) => {
      if (id === '1') throw new HttpError(404);
      s.given.push(id);
    });
    await expect(s.runner.giveKudos()).resolves.toBe('done');
    expect(s.given).toEqual(['2']);
    expect(s.store.data.block).toEqual(NO_BLOCK);
  });

  it('a 200 that did not stick (still canKudo) counts as refused', async () => {
    const s = setup({ queue: queueOf(item('1'), item('2')) }, { kudoState: vi.fn(async () => 'can-kudo' as const) });
    await expect(s.runner.giveKudos()).resolves.toBe('blocked');
    expect(s.store.data.queue['1']).toBeDefined();
    expect(s.store.data.sent).toHaveLength(0);
  });

  it('re-checks items not seen on this page and drops ones already kudoed (e.g. on the phone)', async () => {
    const s = setup(
      { queue: queueOf(item('1'), item('2'), item('3')) },
      {
        seenOnPage: () => new Set(['1']),
        kudoState: vi.fn(async (id: string): Promise<KudoState | null> => (id === '2' ? 'kudoed' : 'kudoed')),
      },
    );
    // '1' seen on page: no re-check; '2','3' re-checked and both already kudoed.
    await expect(s.runner.giveKudos()).resolves.toBe('done');
    expect(s.given).toEqual(['1']);
    expect(s.deps.kudoState).not.toHaveBeenCalledWith('2', expect.anything());
    expect((s.deps.kudoState as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0])).toEqual(['1', '2', '3']);
    expect(s.store.data.queue).toEqual({});
    expect(s.store.data.sent).toHaveLength(1);
  });

  it('with re-check off, sends without looking', async () => {
    const s = setup(
      { queue: queueOf(item('1'), item('2')), settings: { ...DEFAULT_SETTINGS, recheck: false } },
      { seenOnPage: () => new Set() },
    );
    await s.runner.giveKudos();
    expect(s.given).toEqual(['1', '2']);
  });

  it('drops items older than the age limit before sending and remembers how many', async () => {
    const s = setup({ queue: queueOf(item('1'), item('2', { startTime: T0 - 8 * DAY })) });
    await s.runner.giveKudos();
    expect(s.given).toEqual(['1']);
    expect(s.store.data.lastDropped).toBe(1);
  });

  it('does nothing while another tab is sending', async () => {
    const s = setup({
      queue: queueOf(item('1')),
      run: { ...IDLE_RUN, phase: 'sending', owner: 'other', heartbeat: T0 - 1000 },
    });
    await expect(s.runner.giveKudos()).resolves.toBe('busy');
    expect(s.given).toEqual([]);
  });
});

describe('quiet look-back', () => {
  const page = (ids: string[], updated: number): RawEntry[] =>
    ids.map((id, i) => ({
      entity: 'Activity',
      cursorData: { updated_at: updated - i, rank: updated * 1000 - i },
      activity: {
        id,
        type: 'Run',
        startDate: new Date(T0 - 3600_000).toISOString(),
        athlete: { athleteId: `a${id}`, athleteName: `N${id}` },
        kudosAndComments: { canKudo: true, hasKudoed: false },
      },
    }));

  it('pages back until an empty page, queues activities (not posts), then sends', async () => {
    const pages = [page(['11', '12'], S0 - 500), [...page(['13'], S0 - 600), { entity: 'Post', cursorData: { updated_at: S0 - 610, rank: 1 } }], []];
    const feedPage = vi.fn(async () => pages.shift() ?? []);
    const s = setup({ lastLookBack: 0 }, { feedPage, seenOnPage: () => new Set() });
    await expect(s.runner.giveKudos()).resolves.toBe('done');
    expect(feedPage).toHaveBeenCalledTimes(3);
    expect(feedPage.mock.calls[0]).toEqual([S0, 200]);
    expect(feedPage.mock.calls[1]).toEqual([S0 - 501, (S0 - 500) * 1000 - 1]); // before = smallest seen; cursor = last rank
    expect(s.given.sort()).toEqual(['11', '12', '13']);
    // freshly loaded items need no re-check
    expect(s.deps.kudoState).toHaveBeenCalledTimes(1); // only the check after the first kudo
    expect(s.store.data.lastLookBack).toBeGreaterThan(0);
  });

  it(`stops after ${MAX_LOOK_BACK_PAGES} pages`, async () => {
    let n = 0;
    const feedPage = vi.fn(async () => page([String(100 + n++)], S0 - 60 * n));
    const s = setup({ lastLookBack: 0, settings: { ...DEFAULT_SETTINGS, perHour: 10 } }, { feedPage });
    await s.runner.giveKudos();
    expect(feedPage).toHaveBeenCalledTimes(MAX_LOOK_BACK_PAGES);
  });

  it('stops once the feed reaches activities older than the age limit', async () => {
    const sec = (ms: number) => Math.floor(ms / 1000);
    const pages = [page(['21'], sec(T0 - 2 * DAY)), page(['22'], sec(T0 - 8 * DAY)), page(['23'], sec(T0 - 9 * DAY))];
    const feedPage = vi.fn(async () => pages.shift() ?? []);
    const s = setup({ lastLookBack: 0, settings: { ...DEFAULT_SETTINGS, perHour: 10 } }, { feedPage, startCursor: () => ({ before: sec(T0), cursor: 1 }) });
    await s.runner.findOnly();
    expect(feedPage).toHaveBeenCalledTimes(2);
  });

  it('is skipped when it ran less than 30 minutes ago', async () => {
    const feedPage = vi.fn(async () => []);
    const s = setup({ lastLookBack: T0 - 10 * 60_000, queue: queueOf(item('1')) }, { feedPage });
    await s.runner.giveKudos();
    expect(feedPage).not.toHaveBeenCalled();
    expect(s.given).toEqual(['1']);
  });

  it('a failing feed request does not stop the kudos part', async () => {
    const feedPage = vi.fn(async () => {
      throw new HttpError(500);
    });
    const s = setup({ lastLookBack: 0, queue: queueOf(item('1')) }, { feedPage });
    await expect(s.runner.giveKudos()).resolves.toBe('done');
    expect(s.given).toEqual(['1']);
  });

  describe('on open (findOnly)', () => {
    it('fills the list from older pages and never sends', async () => {
      const pages = [page(['11', '12'], 500), []];
      const feedPage = vi.fn(async () => pages.shift() ?? []);
      const s = setup({ lastLookBack: 0, run: { ...IDLE_RUN, phase: 'done', sent: 4 } }, { feedPage });
      await expect(s.runner.findOnly()).resolves.toBe('idle');
      expect(Object.keys(s.store.data.queue).sort()).toEqual(['11', '12']);
      expect(s.deps.give).not.toHaveBeenCalled();
      expect(s.deps.kudoState).not.toHaveBeenCalled();
      expect(s.store.data.lastLookBack).toBeGreaterThan(0);
      expect(s.store.data.run).toMatchObject({ phase: 'done', sent: 4 }); // last message kept
    });

    it('is skipped while paused, within 30 minutes of the last one, or while another tab works', async () => {
      const feedPage = vi.fn(async () => page(['11'], 500));
      await setup({ lastLookBack: 0, block: { ...NO_BLOCK, until: T0 + HOUR, level: '1h' } }, { feedPage }).runner.findOnly();
      await setup({ lastLookBack: T0 - 5 * 60_000 }, { feedPage }).runner.findOnly();
      const busy = setup({ lastLookBack: 0, run: { ...IDLE_RUN, phase: 'sending', owner: 'other', heartbeat: T0 } }, { feedPage });
      await expect(busy.runner.findOnly()).resolves.toBe('busy');
      expect(feedPage).not.toHaveBeenCalled();
    });

    it('a Give kudos click right after it does not look back again', async () => {
      const pages = [page(['11'], 500), []];
      const feedPage = vi.fn(async () => pages.shift() ?? []);
      const s = setup({ lastLookBack: 0 }, { feedPage, seenOnPage: () => new Set() });
      await s.runner.findOnly();
      const calls = feedPage.mock.calls.length;
      await expect(s.runner.giveKudos()).resolves.toBe('done');
      expect(feedPage).toHaveBeenCalledTimes(calls);
      expect(s.given).toEqual(['11']);
    });
  });
});
