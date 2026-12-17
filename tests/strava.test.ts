import { describe, it, expect, vi } from 'vitest';
import { parseKudoState, giveKudo, fetchKudoState, fetchFeedPage, blockedReason, HttpError } from '../src/strava';
import { csrfToken } from '../src/selectors';
import { fixture, propsPage } from './helpers';

describe('parseKudoState (canKudo on the activity page)', () => {
  it('reads canKudo from entity-encoded props in a saved page', () => {
    expect(parseKudoState(fixture('activity-page.html'))).toBe('can-kudo');
  });
  it('canKudo false means already kudoed', () => {
    expect(parseKudoState(propsPage({ canKudo: false, ownedByCurrentAthlete: false }))).toBe('kudoed');
  });
  it('own activity wins', () => {
    expect(parseKudoState(propsPage({ canKudo: false, ownedByCurrentAthlete: true }))).toBe('own');
  });
  it('null when missing or broken', () => {
    expect(parseKudoState('<html></html>')).toBeNull();
    expect(parseKudoState(propsPage({ kudosCount: 1 }))).toBeNull();
    expect(parseKudoState('<div data-react-class="ADPKudosAndComments" data-react-props="{x"></div>')).toBeNull();
  });
});

describe('csrf token', () => {
  it('prefers the feed page meta[name=csrf], then csrf-token', () => {
    document.head.innerHTML = '<meta name="csrf-token" content="B"><meta name="csrf" content="A">';
    expect(csrfToken(document)).toBe('A');
    document.head.innerHTML = '<meta name="csrf-token" content="B">';
    expect(csrfToken(document)).toBe('B');
    document.head.innerHTML = '';
    expect(csrfToken(document)).toBeNull();
  });
});

const ok = (body = '', type = 'application/json') =>
  new Response(body, { status: 200, headers: { 'content-type': type } });

describe('giveKudo', () => {
  it('POSTs like the feed does', async () => {
    const f = vi.fn(async () => ok());
    await giveKudo('42', f, 'tok');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/feed/activity/42/kudo');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(init.headers).toMatchObject({ 'X-CSRF-Token': 'tok', 'X-Requested-With': 'XMLHttpRequest' });
    expect(init.body).toBeUndefined();
  });

  it('accepts an empty or neutral JSON 200', async () => {
    await expect(giveKudo('1', async () => ok(''), 't')).resolves.toBeUndefined();
    await expect(giveKudo('1', async () => ok('{"success":true}'), 't')).resolves.toBeUndefined();
  });

  it('throws on non-2xx, keeping the status', async () => {
    await expect(giveKudo('1', async () => new Response('', { status: 429 }), 't')).rejects.toMatchObject({ status: 429 });
    await expect(giveKudo('1', async () => new Response('', { status: 403 }), 't')).rejects.toBeInstanceOf(HttpError);
  });

  it('throws on a 200 that looks like a refusal', async () => {
    await expect(giveKudo('1', async () => ok('{"success":false}'), 't')).rejects.toBeInstanceOf(HttpError);
    await expect(giveKudo('1', async () => ok('{"error":"rate limited"}'), 't')).rejects.toBeInstanceOf(HttpError);
    await expect(giveKudo('1', async () => ok('<html><body>login</body></html>', 'text/html'), 't')).rejects.toBeInstanceOf(
      HttpError,
    );
  });

  it('network errors and a missing token are status 0', async () => {
    await expect(giveKudo('1', async () => Promise.reject(new TypeError('x')), 't')).rejects.toMatchObject({ status: 0 });
    await expect(giveKudo('1', vi.fn(), null)).rejects.toMatchObject({ status: 0 });
  });
});

describe('blockedReason', () => {
  it('flags redirects to login and limit messages', () => {
    expect(blockedReason({ redirected: true, url: 'https://www.strava.com/login' }, 'text/html', '')).toBeTruthy();
    expect(blockedReason({ redirected: false, url: '' }, 'application/json', '{"message":"Too many kudos"}')).toBeTruthy();
    expect(blockedReason({ redirected: false, url: '' }, 'application/json', '{"errors":[]}')).toBeNull();
    expect(blockedReason({ redirected: false, url: '' }, 'text/plain', 'OK')).toBeNull();
  });
});

describe('fetches', () => {
  it('fetchKudoState: GET the activity page; 404 counts as nothing to send', async () => {
    const f = vi.fn(async () => new Response(propsPage({ canKudo: true }), { status: 200 }));
    await expect(fetchKudoState('42', f)).resolves.toBe('can-kudo');
    expect(f).toHaveBeenCalledWith('/activities/42', expect.objectContaining({ credentials: 'include' }));
    await expect(fetchKudoState('42', async () => new Response('', { status: 404 }))).resolves.toBe('kudoed');
    await expect(fetchKudoState('42', async () => new Response('', { status: 500 }))).rejects.toMatchObject({ status: 500 });
  });

  it('fetchFeedPage builds the infinite-scroll URL and returns entries', async () => {
    const f = vi.fn(async () => ok(JSON.stringify({ entries: [{ entity: 'Activity' }], pagination: { hasMore: true } })));
    await expect(fetchFeedPage('9000', 111, 222, f)).resolves.toEqual([{ entity: 'Activity' }]);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/dashboard/feed?feed_type=following&athlete_id=9000&before=111&cursor=222');
    expect(init.headers).toMatchObject({ 'X-Requested-With': 'XMLHttpRequest' });
    await expect(fetchFeedPage('9000', 1, 2, async () => ok('{"oops":1}'))).rejects.toBeInstanceOf(HttpError);
  });
});
