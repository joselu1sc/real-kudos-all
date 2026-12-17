# Real Kudos All

A Manifest V3 extension for Chrome and Edge: a "Kudos All" that doesn't lose anyone.
It remembers every activity in your Strava feed that you haven't given kudos to, shows how
many are pending, and sends them in rounds that stay under Strava's hourly kudos limit.

Not affiliated with, endorsed by or sponsored by Strava, Inc.

## Why

"Kudo all" extensions press every visible button. Strava limits how many kudos one account
can give per hour (about 100, unpublished), so anyone following many active people hits the
limit and the rest are silently lost; repeated hits can trigger a ~24 h antispam block.
This extension keeps a list instead and sends it over several hours.

## What it does

- **Collects quietly.** On your Dashboard it reads the feed you are looking at (page data
  and cards as you scroll) and keeps real activities you haven't given kudos to. It never
  keeps athlete posts, club posts, club cards, challenges or promos, nor your own activities.
- **No scrolling needed.** When the Dashboard opens it also reads a few older feed pages
  (the same request the feed makes when you scroll): at most 60 pages, 1–2 s apart (stopping at activities older
  than your age limit), at most
  once every 30 minutes, not while paused. It only reads; it never gives kudos. You can turn
  this off in settings.
- **Pending bar** at the top of the feed (sticky): `143 pending kudos · Sent this hour: 40/100`
  and one button, **Give kudos**. While running: **Stop**. When the hour's kudos are used:
  **More kudos in 22 min**. After a refusal: **Paused until 08:45**. A gear opens settings.
- **Give kudos** (only on your click):
  1. quietly looks further back in your feed (the feed's own "load more" JSON, at most
     60 pages, 1–2 s apart; skipped if it ran in the last 30 min);
  2. drops items older than 7 days (setting);
  3. sends up to the remaining hourly budget, one at a time with 2–5 s random pauses,
     favourite athletes first, then newest; progress `Giving kudos 12 of 100…`.
  4. Before sending an item this page hasn't shown, it checks the activity page in case you
     already gave kudos on your phone (setting, on by default).
- **Stops at the first sign of limiting** (non-2xx, a 429, a 200 that looks like a refusal,
  two network errors in a row, or a first kudo that didn't stick): keeps the list and pauses
  **1 hour**; if it is refused again right after a pause, **24 hours**.
- **Popup** (toolbar button): the same counters, Give kudos / Stop (sent through your open
  Strava tab), the top 20 of the list with ★ favourite toggles, and settings. The badge
  shows the pending count.
- Never gives kudos without a click: no auto-send on load, no timers or alarms that send.
  Timers only update the countdown text.
- **Hide** folds the bar into one small line (count + **Show**); also a setting.

## Install for testing (load unpacked)

```
npm install
npm test
npm run build      # → dist/ and release/real-kudos-all-{chrome,edge}-<version>.zip
```

**Chrome:** `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → pick `dist/`.
**Edge:** `edge://extensions` → turn on **Developer mode** → **Load unpacked** → pick `dist/`.

After a rebuild, press the reload icon on the extension's card and reload the Strava tab.

## Testing on the real feed

1. Log in to Strava and open https://www.strava.com/dashboard. The orange-bordered bar
   appears above the feed. It says "Looking through your feed…" for up to about two minutes while it
   reads older feed pages, and the pending count grows. No need to scroll. Posts and
   challenges don't count.
2. To watch it again, wait 30 minutes or untick "Look further back…" in settings.
3. Open DevTools → Network, filter `kudo` / `dashboard/feed`, and press **Give kudos**.
   You should see up to 60 `dashboard/feed?…` requests, then `POST …/kudo` requests 2–5 s
   apart. The hearts of visible cards turn orange as kudos go out.
4. To test the limit without spending real kudos, set **Kudos per hour** to 10: after 10 the
   button reads "More kudos in … min".
5. Note the response body of a kudo POST (see `docs/strava-findings.md`, section 5).

To start fresh: popup → Settings → **Clear list** (click twice). Data is in
`chrome.storage.local` (DevTools on the popup → Application → Storage).

## Settings

| Setting | Default | Notes |
|---|---|---|
| Kudos per hour | 100 | 10–100. Rolling 60-minute window. 100 is the reported limit; the stop-and-pause rules are the safety net. |
| Drop activities older than | 7 days | 3, 7 or 14. |
| Check again before sending | on | Only for activities not shown on the current page. One extra page load per kudo. |
| Favourites | none | ★ in the popup list. Favourites are sent first. |

## How it works

| File | Role |
|---|---|
| `src/selectors.ts` | **Every Strava assumption** (selectors, endpoints) with fallbacks. Fix here first. |
| `src/feed.ts` | Turns feed JSON (`__NEXT_DATA__`, `/dashboard/feed`) and feed cards into queue items; activity-only filter; next-page cursor. |
| `src/queue.ts` | Pure logic: add/dedupe, priority, expiry, hourly budget, 1 h → 24 h backoff. |
| `src/strava.ts` | Requests: kudo POST (with refusal detection), feed page, activity page `canKudo`. |
| `src/runner.ts` | One round of Give kudos: look back, expire, send, stop, pause. |
| `src/store.ts` | `chrome.storage.local` data and a serialized update helper. |
| `src/view.ts` | What the bar and popup show (pure). |
| `src/bar.ts`, `src/settingsForm.ts`, `src/popup.ts` | UI. All classes `kq-`. |
| `src/content.ts` | Entry on `/dashboard*`: collects, injects the bar, answers the popup. |
| `src/background.ts` | Badge with the pending count. Nothing else. |

Strava details and what is still unverified: [docs/strava-findings.md](docs/strava-findings.md).
When Strava changes, update `src/selectors.ts`, then the sanitized fixtures in
`tests/fixtures/`, and run `npm test`. If the bar can't find the feed, it stays hidden.

## Permissions and privacy

- `permissions`: `storage` only (the list, sent-kudos times, pause state, settings).
- One content script on `https://www.strava.com/dashboard*`. Its requests go to the page's
  own origin, so no `host_permissions`. No `tabs`, `alarms`, `<all_urls>`, remote code,
  analytics or third-party requests. The popup finds the Strava tab by messaging tabs; it
  can't read their URLs.
- The list never leaves your device. Only kudos (and the look-back / re-check page loads)
  go to strava.com, after your click. Privacy policy: [docs/privacy-policy.md](docs/privacy-policy.md).

## Risk note: Strava's Terms

Strava's Terms of Service (effective 2026-09-28, section 19) prohibit automated access to
the service, including by browser extensions. This extension cannot make that risk go away;
using it is your decision, and **you are responsible for complying with Strava's terms**.
The design keeps it user-driven: every round starts with a click, requests are slow and
sequential, the hourly budget is self-imposed, it stops on any sign of limiting, and no
data leaves your device.

## Releasing

See `STATUS.md` and `store/listing.md`.
