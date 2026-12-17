# Strava feed findings (FIRST TASK)

Checked on a real logged-in `https://www.strava.com/dashboard` on **2026-12-17**, read-only
(no kudos were given). Re-verify when Strava changes; everything we depend on is in
`src/selectors.ts`.

## 1. How the feed renders entries

The dashboard is a **Next.js** page. Two sources hold the same data:

- **`<script id="__NEXT_DATA__" type="application/json">`** (~900 KB) →
  `props.pageProps.dashboardData`:
  - `currentAthlete.id`: the viewer's athlete id.
  - `feed.entries[]` (the first 10 entries) and `feed.pagination.hasMore`.
  - Each entry: `{ entity, activity | rowData | post, cursorData: { updated_at, rank }, viewingAthlete: { id }, … }`.
- **The DOM**: each card is `[data-testid="web-feed-entry"]` inside `.feature-feed`
  (class names are hashed, e.g. `Card_feedEntry__pwGAg`; the wrapper id is
  `feed-entry-{rank}`).

| Field | JSON (`entity: "Activity"`) | JSON (`GroupActivity` member, snake_case) | DOM |
|---|---|---|---|
| activity id | `activity.id` (string) | `activity_id_str` | the one `a[href="/activities/{id}"]` in the block |
| athlete id / name | `activity.athlete.athleteId` / `.athleteName` | `athlete_id_str` / `athlete_name` | `a[data-testid="owners-name"][href="/athletes/{id}"]` |
| start time | `activity.startDate` (ISO, UTC) | `start_date` | only localized text ("Today at 6:57 AM"); no `datetime` attribute |
| sport | `activity.type` ("Run", "Ride"…) | `type` | icon only |
| kudo state | `activity.kudosAndComments.canKudo` / `.hasKudoed` | `can_kudo` / `has_kudoed` | `button[data-testid="kudos_button"]` contains `svg[data-testid="filled_kudos"]` or `unfilled_kudos` |
| own activity | `activity.ownedByCurrentAthlete` | `owned_by_current_athlete` | athlete id = viewer id |

Content scripts can read `__NEXT_DATA__`'s text but not React's in-memory state, so for
cards loaded by scrolling we read the DOM (no start time there: we keep `seenAt` until the
look-back fills it in). On the live page the DOM and JSON readings agreed for every activity.

## 2. `/dashboard?num_entries=N`: does NOT work

`/dashboard?num_entries=100` and `?num_entries=500` returned the same ~10 entries as
`/dashboard` (1.1 MB, 2.5–3.4 s). The Next.js dashboard ignores the parameter.

**Infinite scroll uses a same-origin JSON endpoint** (works with `fetch` from the page):

```
GET /dashboard/feed?feed_type=following&athlete_id={viewerId}&before={before}&cursor={cursor}
Accept: application/json, X-Requested-With: XMLHttpRequest, cookies
→ 200 application/json { entries: [...same shape as __NEXT_DATA__...], pagination: { hasMore } }
```

- `cursor` = `cursorData.rank` of the **last** entry loaded.
- `before` = the **smallest** `cursorData.updated_at` seen so far (seconds). Using the last
  entry's `updated_at` instead returns overlapping pages.
- ~20 entries per page, ~1–1.5 s each. On this account 9 pages (174 unique activities)
  reached ~37 h back, then an empty page. `hasMore` is not reliable (it said `false` on a
  page that was followed by 7 more): stop on an empty page instead.

So "look back" = up to 10 pages of this endpoint, 1–2 s apart.

## 3. Entry types

`entity` in the JSON is the reliable marker. Seen: `Activity`, `GroupActivity`, `Post`
(athlete or club post), `Club` (club card / challenge-style card with
`[data-testid="group-header"]`). We queue **only** `Activity` and the members of
`GroupActivity`; every other entity is ignored.

In the DOM, a kudos button belongs to an activity only if the smallest block around it
links to exactly one `/activities/{id}` (not `/activities/{id}/segments/…`). Club posts
(`/clubs/{id}/posts/{id}`) and athlete posts (`/athletes/{id}/posts/{id}`) have kudos
buttons but no activity link, so they are skipped. Never matched on English text.

## 4. Group activities

One card, one `[data-testid="activity_entry_container"]` and one kudos button per person
you follow. In JSON: `rowData.activities[]`, each with its own `activity_id_str`,
`athlete_id_str`, `can_kudo`, `has_kudoed`, `owned_by_current_athlete`. In the DOM, walk up
from each kudos button to the first ancestor that links to an activity: that is the member's.

## 5. The kudo request

From Strava's own feed JavaScript (kudos endpoint `/feed/${entity}/${id}/kudo` via axios):

```
POST /feed/activity/{activityId}/kudo        (no body)
X-Requested-With: XMLHttpRequest
x-csrf-token: <meta name="csrf"> on the feed (<meta name="csrf-token"> on older pages)
Accept: application/json, text/plain, */*
cookies (withCredentials)
```

Verified earlier (2026-12-11) by hand: `200`. **Still unknown:** the exact response body,
and what a *blocked* kudo returns. The extension is defensive: non-2xx, a login redirect,
an HTML page, or JSON with `error` / `errors` / `success:false` / a limit message all count
as refused; and after the **first** kudo of each round it re-reads that activity page:
if `canKudo` is still `true`, the kudo didn't stick and the round stops (1 h pause).

**To do by hand once:** in DevTools → Network, give one kudo on the feed and note the
response body; then, if you ever hit the limit, note what that response looks like and
update `blockedReason()` in `src/strava.ts`.

## Activity page (unchanged, verified 2026-12-11)

`/activities/{id}` HTML → `[data-react-class="ADPKudosAndComments"]` → `data-react-props`
JSON → `canKudo: true|false`, `ownedByCurrentAthlete`.
