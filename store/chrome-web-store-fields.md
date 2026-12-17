# Chrome Web Store: copy-paste fields for Real Kudos All

Package: `release/real-kudos-all-chrome-0.1.0.zip` (already uploaded).
Save as draft only. Don't click "Submit for review" until screenshots and the privacy-policy URL exist.

## Store listing tab

**Description** — paste all of `store/description.txt`.

**Category** — Productivity (or Tools).

**Language** — English. Add Spanish later with `store/description-es.txt`.

**Store icon (128×128)** — `static/icons/icon-128.png`

**Screenshots (1280×800)** — upload all five from `store/screenshots/` (regenerate with `npm run screenshots`).

**Small promo tile (440×280)** — optional; skip.

**Official URL / Homepage URL** — leave empty until the GitHub repo exists.

**Support URL** — leave empty until the GitHub repo exists.

## Privacy tab

**Single purpose description**

Keeps a list of Strava feed activities you haven't given kudos to and lets you send them in small batches. On the Strava Dashboard it shows how many are pending and one "Give kudos" button; each click sends up to a self-imposed hourly number, one at a time, and stops on any sign of limiting. Kudos are only sent when the user clicks.

**storage justification**

Keeps, on the user's device only, the list of pending activities (activity id, athlete id and name, start time, sport), the times of kudos sent in the last hour (to stay under the hourly number), the pause state and the user's settings and favourites. Nothing is transmitted.

**Host permission justification** (shown because of the content script on www.strava.com/dashboard*)

Reads the user's own Strava Dashboard feed to find activities without the user's kudos and shows a pending bar there. It sends same-origin requests to strava.com with the user's existing session: older feed pages (the same request the feed makes when scrolling; when the Dashboard opens, at most every 30 minutes, and can be turned off) and, only after the user clicks Give kudos, an activity page to check kudo state and the kudo itself. No other site is accessed.

**Are you using remote code?** — No, I am not using remote code.

**Data usage — what user data do you collect?** — tick nothing. The pending list (Strava athlete names and ids from the user's own feed) stays in the browser and is never sent to the developer or anyone else.

**Certifications** — tick all three:
- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL** — leave empty until GitHub Pages is live
(planned: https://joselu1sc.github.io/real-kudos-all/privacy-policy/).

## Distribution tab

**Payments** — Free.
**Visibility** — Public (or Unlisted while testing).
**Regions** — All regions.
