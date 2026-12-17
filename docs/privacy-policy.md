---
title: "Privacy policy: Real Kudos All"
permalink: /privacy-policy/
---

# Privacy policy: Real Kudos All

_Last updated: 2026-12-17_

Real Kudos All ("the extension") keeps a list of activities in your Strava feed
that you haven't given kudos to, and sends kudos to them when you click.

## What the extension stores

Only on your device, in your browser's extension storage (`chrome.storage.local`):

- the list of pending activities: activity id, athlete id and name, start time, sport,
  and when the extension first saw it;
- the times of the kudos it sent in the last hour (for the hourly limit);
- whether it is paused, and until when;
- your settings and favourite athletes.

This data never leaves your device. It is not sent to the developer or to anyone else.
Removing the extension deletes it. **Clear list** in the settings empties the list.

## What the extension sends, and where

Only to **www.strava.com**, with the session you are already logged in with:

- when your Dashboard opens (unless you turn this off), and when you click **Give kudos**,
  it loads more of your Strava feed (the same request the feed makes when you scroll),
  at most once every 30 minutes;

Only after you click **Give kudos**:

- it may load an activity page to check whether you already gave kudos;
- it sends the same kudo request that Strava's own button sends.

Reading the Strava page you are looking at makes no request. The extension has no server,
no account, no analytics and no tracking, and it contacts no other site.

## Contact

Questions: open an issue on the project's GitHub page.

Not affiliated with, endorsed by or sponsored by Strava, Inc.
