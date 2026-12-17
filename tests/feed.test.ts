import { describe, it, expect, beforeEach } from 'vitest';
import {
  parseNextData,
  harvestEntries,
  harvestDom,
  domActivities,
  nextCursor,
  parseFeedPage,
  readPageData,
} from '../src/feed';
import { fixture } from './helpers';

const NOW = Date.parse('2026-12-17T08:00:00Z');

describe('feed JSON (page data and /dashboard/feed)', () => {
  const page = parseNextData(fixture('next-data.json'))!;

  it('reads the viewer id and the entries', () => {
    expect(page.viewerId).toBe('9000');
    expect(page.entries).toHaveLength(8);
  });

  it('queues only activities you can still kudo: never posts, clubs, challenges or promos', () => {
    const h = harvestEntries(page.entries, page.viewerId, NOW);
    expect(h.pending.map((p) => p.activityId)).toEqual(['1001', '2002']);
    // Post (3001/3999), Club (4001), Challenge (5001) and SuggestedAthletes are nowhere.
    const all = [...h.pending.map((p) => p.activityId), ...h.done];
    for (const id of ['3001', '3999', '4001', '5001']) expect(all).not.toContain(id);
  });

  it('marks kudoed and own activities (solo and group) as done', () => {
    const h = harvestEntries(page.entries, page.viewerId, NOW);
    expect(h.done.sort()).toEqual(['1002', '1003', '2001', '2003']);
  });

  it('keeps athlete, start time and sport for priority and display', () => {
    const [solo, member] = harvestEntries(page.entries, page.viewerId, NOW).pending;
    expect(solo).toEqual({
      activityId: '1001',
      athleteId: '501',
      athleteName: 'Ana Test',
      startTime: Date.parse('2026-12-17T05:57:06Z'),
      sport: 'Run',
      seenAt: NOW,
    });
    expect(member).toMatchObject({ activityId: '2002', athleteId: '601', athleteName: 'Carla Test', sport: 'Run' });
  });

  it('treats the viewer id as "own" even without the owned flag', () => {
    const e = [{ entity: 'Activity', activity: { id: '7', athlete: { athleteId: '9000' }, kudosAndComments: { canKudo: true } } }];
    expect(harvestEntries(e, '9000', NOW)).toEqual({ pending: [], done: ['7'] });
  });

  it('leaves activities with unknown kudo state alone', () => {
    const e = [{ entity: 'Activity', activity: { id: '7', athlete: { athleteId: '1' } } }];
    expect(harvestEntries(e, '9000', NOW)).toEqual({ pending: [], done: [] });
  });

  it('survives junk', () => {
    expect(parseNextData('not json')).toBeNull();
    expect(parseNextData('{"props":{}}')).toBeNull();
    expect(parseNextData(null)).toBeNull();
    expect(harvestEntries([null as never, {} as never, { entity: 'GroupActivity', rowData: 5 }], null, NOW)).toEqual({
      pending: [],
      done: [],
    });
    expect(parseFeedPage({ entries: [] })).toEqual([]);
    expect(parseFeedPage({ nope: 1 })).toBeNull();
  });

  it('next page cursor: before = smallest updated_at so far, cursor = last rank', () => {
    const c1 = nextCursor(page.entries, null)!;
    expect(c1).toEqual({ before: 1797405167, cursor: 1797493208519 });
    const more = [
      { cursorData: { updated_at: 1797409999, rank: 1797490000000 } },
      { cursorData: { updated_at: 1797300000, rank: 1797480000000 } },
    ];
    expect(nextCursor(more, c1)).toEqual({ before: 1797300000, cursor: 1797480000000 });
    // a page whose dates are all newer keeps the old "before"
    expect(nextCursor([{ cursorData: { updated_at: 1797499999, rank: 5 } }], c1)).toEqual({ before: 1797405167, cursor: 5 });
    expect(nextCursor([], c1)).toBeNull();
  });

  it('reads page data from the document script tag', () => {
    document.body.innerHTML = `<script id="__NEXT_DATA__" type="application/json">${fixture('next-data.json')}</script>`;
    expect(readPageData(document)?.viewerId).toBe('9000');
  });
});

describe('the rendered feed', () => {
  beforeEach(() => {
    document.body.innerHTML = fixture('feed.html');
  });

  it('finds one block per kudos button that belongs to exactly one activity', () => {
    const acts = domActivities(document);
    expect(acts.map((a) => [a.activityId, a.athleteId, a.kudoed])).toEqual([
      ['1001', '501', false],
      ['1002', '502', true],
      ['2001', '9000', false],
      ['2002', '601', false],
      ['2003', '602', true],
      ['1003', '9000', false],
    ]);
    expect(acts[0].athleteName).toBe('Ana Test');
  });

  it('never queues posts, club posts or challenge cards, nor your own or kudoed activities', () => {
    const h = harvestDom(document, '9000', NOW);
    expect(h.pending.map((p) => p.activityId)).toEqual(['1001', '2002']);
    expect(h.done).toEqual(['1002', '2001', '2003', '1003']);
    expect(h.pending[0]).toMatchObject({ athleteId: '501', athleteName: 'Ana Test', startTime: null, seenAt: NOW });
  });

  it('queues nothing when it cannot tell which activities are yours', () => {
    expect(harvestDom(document, null, NOW).pending).toEqual([]);
  });

  it('returns nothing on an unknown page', () => {
    document.body.innerHTML = '<main><button data-testid="kudos_button"></button></main>';
    expect(domActivities(document)).toEqual([]);
  });
});
