# Launch Manifest

A small installable web app (PWA) that lists upcoming SpaceX launches: the mission, the vehicle (Falcon 9, Falcon Heavy or Starship), the launch site and pad, and the time in your own time zone. It has a live countdown to the next launch and keeps itself up to date.

**Live:** https://notmattgraham.github.io/launch-manifest/

Unofficial fan project. Not affiliated with or endorsed by SpaceX.

## What it shows

- **Next launch** with a T-minus countdown, vehicle, pad and status (Go for launch, To be confirmed, Hold, Live…).
- **Every upcoming launch**, grouped by month, filterable by vehicle.
- **Estimated dates** for launches without a firm time, shown as a target ("NET January 2027", "NET Q1 2027") instead of a fake exact time.
- **Changes since you last looked.** If a launch moves, it's tagged *Date changed* with the old time underneath. New launches are tagged *New*, and status changes are flagged. Tags stay for 48 hours.
- **Details** for each launch: mission description, launch window, orbit, weather odds when published, a map of the pad, and *Add to calendar* (.ics) for launches with a firm time.

## Where the data comes from

[The Space Devs' Launch Library 2](https://thespacedevs.com/llapi) (free, community-maintained, used by most launch-tracking apps). The app calls it directly from your browser:

```
https://ll.thespacedevs.com/2.3.0/launches/upcoming/?lsp__id=121&limit=100&mode=normal
```

(`lsp__id=121` is SpaceX.) The free API allows **15 requests per hour per IP address**, so the app:

- refreshes at most every 5 minutes while it's open, and again when you come back to it;
- keeps the last good copy on the device, so it opens instantly and works offline;
- backs off and says so if the API is busy.

Tap **Updated …** in the top bar to refresh by hand (ignored if it refreshed in the last 30 seconds).

## Install on iPhone

Open the link in Safari, tap **Share → Add to Home Screen**. It opens full-screen like an app.

## Run it locally

No build step and no dependencies. With Node 18+:

```bash
node dev/serve.mjs
```

Then open http://localhost:8790. Add `?src=dev/sample-upcoming.json` to use the saved snapshot in `dev/` instead of the live API (handy so testing doesn't use up the hourly limit).

## Deploy

It's a static site served by GitHub Pages from the `main` branch. Push to `main` and Pages redeploys within a minute or two. If you change the app shell (HTML/CSS/JS), bump `VERSION` in `sw.js` so installed copies pick up the change promptly.

## Files

| File | What it is |
|---|---|
| `index.html`, `styles.css`, `app.js` | The app |
| `sw.js` | Service worker: caches the app shell and launch photos for offline use |
| `manifest.webmanifest`, `icons/` | Home Screen install details and icon |
| `fonts/` | D-DIN by Datto, under the SIL Open Font License (`fonts/OFL.txt`) |
| `dev/` | Local preview server and a saved API snapshot |

Launch photos are loaded from Launch Library and credited on screen (most are SpaceX photos under CC BY-NC 2.0).
