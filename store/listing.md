# Store listing: Real Kudos All

Use the same text for the Chrome Web Store and Microsoft Edge Add-ons.
Follow the same publishing playbook as Kudos All in Groups (`../kudosallingroup/STATUS.md`,
`../kudosallingroup/store/listing.md`): fill forms by hand, don't use the stores'
AI-generated descriptions, PNG screenshots for Edge.

## Name

Real Kudos All

## Short description (≤ 132 characters)

Remembers feed activities you haven't given kudos to and sends them in small rounds, under Strava's hourly limit.

## Category

Chrome: Tools / Productivity · Edge: Productivity

## Long description

Paste `store/description.txt`.

## Single purpose

Paste `store/single-purpose.txt`.

## Permission justification

**storage** — Keeps, on the user's device only, the list of pending activities (activity
id, athlete id and name, start time, sport), the times of kudos sent in the last hour (to
stay under the hourly number), the pause state and the user's settings and favourites.
Nothing is transmitted.

**Content script on https://www.strava.com/dashboard\*** — Reads the user's own Strava feed
to find activities without the user's kudos, shows the pending bar, and sends same-origin requests to strava.com with the existing session:
when the Dashboard opens (optional, at most every 30 min) and on Give kudos, more feed pages
(as the feed's own scrolling does); only after the user clicks Give kudos, an activity page
to check kudo state and the kudo itself. No `host_permissions` are needed because all requests are same-origin.

**Service worker** — Only updates the toolbar badge with the pending count. No network.

**Remote code** — None. All code ships in the package.

## Data usage disclosures (Chrome Web Store "Privacy practices")

- Collects user data? **No** data is collected by the developer. The pending list (which
  includes Strava athlete names and ids from the user's own feed) is stored locally only and
  never transmitted. If the form insists, tick "Personally identifiable information: name"
  with "stored locally only, not transmitted".
- Certify: not sold to third parties; not used for purposes unrelated to the single
  purpose; not used for creditworthiness or lending.

## Assets checklist

- [x] Icon 128×128: `static/icons/icon-128.png` (same artwork as Kudos All in Groups)
- [x] Store logo 300×300: run `npm run icons` (writes `store/logo-300.png`)
- [x] Screenshots 1280×800, PNG (fake names): `store/screenshots/` — made by `npm run screenshots`
- [ ] Small promo tile 440×280 (Chrome, optional)
- [ ] Privacy policy URL: publish `docs/` with GitHub Pages → https://joselu1sc.github.io/real-kudos-all/privacy-policy/
