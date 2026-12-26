# semaje-web

The semaje web app: capture desk (upload any audio/video, live mic), language
picker for the ~1,690-entry language catalog (accuracy measured for only a few;
see semaje docs/languages.md), transcript library with search and exports,
meetings, and admin settings (speech models, local AI, integrations, API keys). Part of
[semaje](https://github.com/semajehq/semaje). It talks to the semaje API only
over HTTP (`/api/*`, `/ws`).

```bash
npm install
npm run dev          # :5173, proxies /api and /ws to http://localhost:3001
npm test             # gate tests (pure logic, <2 s)
npm run test:e2e     # rendered tests in headless Chromium (see below)
npm run build        # dist/
```

### Pointing the dev server at your API

The dev server proxies to `http://localhost:3001` unless told otherwise. If your API runs
elsewhere, say so, or every request fails with "Can't reach the Semaje server":

```bash
SEMAJE_API_URL=http://127.0.0.1:18080 npm run dev   # full URL
API_PORT=18080 npm run dev                          # or just the port
```

When the API is not reachable, the proxy answers `502 {"error":"api_unreachable", "hint": ...}`
and logs one line naming the address it tried. The app shows that hint in its offline banner,
so a port mismatch is visible on screen, not only in the terminal.

## What the app tells people about the server

One poller reads `GET /api/health` (every 30 s when healthy; 5, 10, 20, 40, then 60 s while
failing; paused in hidden tabs) and drives the status in the header and the banner:

| Status | Meaning | What changes |
|---|---|---|
| Checking server… | first request in flight | nothing claimed yet |
| Ready | API up, at least one speech engine loaded | read-aloud availability is in the tooltip |
| Speech engine offline / starting | API up, STT down or loading | uploads still allowed; they wait in the queue |
| Server offline | API not reachable | uploads, mic, search, filters, Ask and settings forms are disabled; each screen says what can't load; one Retry, in the banner |

Rules the screens follow (tested in `tests/serviceStatus.test.js` and `tests/e2e/ui.e2e.mjs`):

- A failed load is never shown as an empty list. "Your Library is empty" only appears after a
  successful load with no rows; "No transcripts match" only when filters are on.
- Language support is reported from what this server can route, never the catalog size, and a
  route is not called accuracy: the picker says "Speech recognition is set up for N of 1,693 listed
  languages on this server. Accuracy varies by language and has been measured for only a few." N
  counts languages routed to an installed engine whose own language list includes them. A listed
  language with no installed engine (for example Kikuyu on a Whisper-only server) blocks the upload
  and says why.
- After a dropped connection the app says only what it knows: if the server never returned a
  job, the recording "may not have been saved"; if it did, the page reports the job's last known
  state and does not promise the outcome.
- Raw machine codes (`api_unreachable`, `Server error 502`) never reach the screen.

## Rendered tests

`npm run test:e2e` starts its own Vite server on a free port and drives headless Chromium against
a mock API (`tests/e2e/mockApi.mjs`) that can be healthy, degraded, or closed (a real refused
port). It fails on any uncaught page error, missing stylesheet, unnamed control, horizontal
overflow on a 390 px phone, false empty state, or raw error code. Screenshots of each state are
written to `E2E_SCREENSHOTS` (default: the OS temp dir).

Playwright is not a dependency of this repo; the script uses an installed copy:

```bash
PLAYWRIGHT_MODULE=/path/to/node_modules/playwright/index.mjs \
PLAYWRIGHT_BROWSERS_PATH=/path/to/ms-playwright \
npm run test:e2e
```

By default it looks in the sibling `semaje-meeting-bot` checkout.

## Image

```bash
docker run -p 8080:80 -e SEMAJE_API_UPSTREAM=api:3001 ghcr.io/semajehq/semaje-web:2.3.0
```

| Variable | Default | Meaning |
|---|---|---|
| `SEMAJE_API_UPSTREAM` | `api:3001` | host:port of the semaje API that nginx proxies `/api` and `/ws` to |
| `SEMAJE_RESOLVER` | `127.0.0.11` | DNS server nginx uses to resolve the API per request (Docker's embedded DNS; on Kubernetes use the cluster DNS IP, e.g. `kube-dns.kube-system.svc.cluster.local`) |
| `SEMAJE_MAX_UPLOAD` | `2048m` | largest upload nginx accepts |

At startup the app reads the API's `AUTH_ADAPTER` mode from `/api/health`.
No `VITE_AUTH_MODE` build flag is needed. If that endpoint is unavailable,
the app offers a retry instead of silently assuming single-user access.

Task types and their options come from the API (`GET /api/tasks`), which owns
the prompt library, so adding a task never needs a web release.

## Meeting bot and calendars

The Meetings page drives semaje's meeting bot through the Public API in
[`services/meeting-bot/contract.md`](https://github.com/semajehq/semaje/blob/main/services/meeting-bot/contract.md):
invite the bot by link (Meet, Teams, Zoom; validated client-side with the same
`parseMeetingUrl` rules), watch each run's state and event timeline, and add
secret iCal calendar addresses so the bot joins scheduled meetings on its own.
The list polls every 5 s while a run is active and the tab is visible, one
request at a time. When the API reports the bot is not configured, the page
shows how to enable it instead of the form.

- `src/utils/meetingBot.js`: states, failure copy, URL parser port, time helpers.
- `src/utils/poller.js`: single-flight poller. `src/hooks/useMeetingBot.js`: status, runs, actions.
- `tests/meetingBot.schema-sync.test.js` checks the state and failure lists and
  the URL rules against `../semaje` (or `SEMAJE_REPO`); it skips when that repo
  is not checked out.
