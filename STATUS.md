# Status (2026-12-17)

## Where things stand

- **v0.1.0 built, not published.** `npm test` (60 tests) passes; `npm run build` writes
  `dist/` and `release/real-kudos-all-{chrome,edge}-0.1.0.zip`.
- FIRST TASK findings: `docs/strava-findings.md`. Key changes from the original plan:
  `/dashboard?num_entries=N` does **not** work (Strava ignores it), so the look-back uses
  the feed's `/dashboard/feed` JSON endpoint (max 60 pages, on open and on click, at most every 30 min); the feed's CSRF
  token is `meta[name="csrf"]`.
- Parsing was checked read-only against the live feed (page data and cards agreed). The
  extension itself has **not yet been run** in a browser with real kudos.

## Still open

- [ ] Load unpacked in Chrome and Edge, open the Dashboard, check the bar's look and position.
- [ ] Give one real round (try Kudos per hour = 10 first). In DevTools note the kudo POST
      response body and update `docs/strava-findings.md` §5 / `blockedReason()` if needed.
- [ ] Screenshots (fake names), `npm run icons` for `store/logo-300.png`.
- [x] GitHub repo https://github.com/joselu1sc/real-kudos-all, Pages from `/docs`: https://joselu1sc.github.io/real-kudos-all/ (privacy policy at `/privacy-policy/`).
- [ ] Submit to both stores with `store/listing.md`.

## Shipping a new version

1. Bump `version` in `package.json` (the manifest takes it from there).
2. `npm test`, then `npm run build`.
3. Upload `release/real-kudos-all-chrome-<v>.zip` (Chrome) and `release/real-kudos-all-edge-<v>.zip` (Edge).
