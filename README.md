# semaje-web

The semaje web app: capture desk (upload any audio/video, live mic), language
picker for 1,600+ languages, transcript library with search and exports,
meetings, and the admin model workshop. Part of
[semaje](https://github.com/semajehq/semaje). It talks to the semaje API only
over HTTP (`/api/*`, `/ws`).

```bash
npm install
npm run dev          # :5173, proxies /api and /ws to http://localhost:3001 (API_PORT to change)
npm test             # gate tests
npm run build        # dist/
```

## Image

```bash
docker run -p 8080:80 -e SEMAJE_API_UPSTREAM=api:3001 ghcr.io/semajehq/semaje-web:2.0.0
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
