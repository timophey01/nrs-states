# U.S. States & Counties

Vue 3 + Node.js (Express) + PostgreSQL app that lists U.S. states, shows county populations, and checks whether county totals match each state's population record.

## Run

Requires Docker Engine 25+ with Compose 2.20.3+.

```bash
docker compose up --build
# if port 3000 or 8080 is taken on your machine:
API_PORT=3001 WEB_PORT=8081 docker compose up --build
```

- App: http://localhost:8080
- API: http://localhost:3000/states (published on 127.0.0.1 only)
- Database schema: [`server/db/schema.sql`](server/db/schema.sql), applied by the importer.

Settings live in `.env.example`; copy it to `.env` to change them. The database password ends up in a connection URL, so keep it URL-safe (no `@ : / ? #`).

On start-up Compose waits for PostgreSQL, runs the one-shot `import` container (loads `data/` into the database), then starts the API and the web server.

Optional Prometheus: `docker compose --profile monitoring up --build`, then http://localhost:9090.

## UI

| Area | Behaviour |
| --- | --- |
| List 1 (all states) | Click → details. Double-click → toggle highlight. |
| List 2 (filtered) | Full duplicate of list 1 with the same highlight state; same click behaviour. |
| Filter | Applies to list 2 only. Case-insensitive substring match anywhere in the name, updated on every keystroke. Names starting with the query come first, then the other matches, each group alphabetical (`ne` → Nebraska, Nevada, New Hampshire, …, then Connecticut, Maine, …). |
| Detail panel | Name, state population, number of counties, counties with populations (in source order), their sum, and whether it matches the state record. |

Keyboard: Tab to a state, Enter selects, Shift+Enter toggles the highlight.

A click selects immediately and a double-click toggles the highlight. That means a double-click also selects the state, because the browser sends a click first. The other option was to delay every single click until the double-click window had passed. That delay is set by the OS (up to ~500 ms), so a 250 ms timer would not reliably tell the two apart, and it would add lag to every click.

## API

| Endpoint | Response |
| --- | --- |
| `GET /states` | `[{ state, population, counties, detail }]`, the same shape as the provided `USA-states.json` |
| `GET /state/:name` | `{ state, population, countyCount, countyPopulationTotal, populationMatches, populationDiff, counties: [{ county, population }] }` |
| `GET /livez` | Liveness: the process is up. Does not touch the database. |
| `GET /readyz` | Readiness: 200 when the database health check passes, otherwise 503 with the reason. |
| `GET /metrics` | Prometheus metrics. Not proxied by the web server. |

Differences from the provided data format:

1. **`detail` is a relative link** (`/state/New%20York`), not `http://localhost:nnn/state/New+York`. The provided links point to a placeholder port. A relative link works behind any host, port or proxy, and does not echo the client's `Host` header. The client resolves the link against its own origin and refuses to follow links to other origins.
2. The detail response wraps the provided `[{ county, population }]` array in `counties`. It also includes the count, sum and match flag, which SQL computes once so clients don't have to. `+` in the path is accepted as a space, as in the provided links.

Errors are JSON: `{ "error": { "code", "message", "requestId" } }`.

| Status | Code | When |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | Malformed encoding or an invalid state name |
| 404 | `NOT_FOUND` / `STATE_NOT_FOUND` | Unknown route or unknown state |
| 405 | `METHOD_NOT_ALLOWED` | Wrong method on a known route; the response includes `Allow` |
| 503 | `DB_UNAVAILABLE` | Database down or a database timeout; the response includes `Retry-After` |
| 500 | `INTERNAL_ERROR` | Anything else. Details go to the log only. |

## Findings in the provided data

- **Iowa's county populations add up to 3,090,416, but its state record says 3,090,415 (+1).** All other entries match. The value is imported as is, logged as a warning, and shown as a mismatch in the UI.
- The list has 51 entries: the 50 states plus the District of Columbia, which is not a state but is listed like one. It is kept as provided.
- 13 files are not in byte order (`Elbert` before `El Paso`). The source order is preserved through a `position` column.
- `Doña Ana County` is the only non-ASCII name. The whole pipeline uses UTF-8.
- The importer validates the data before touching the database. It checks for exact keys, integer ranges, duplicates, and county counts against the index. State names must match a whitelist before they are used as file names. Any structural problem aborts the import without changing the database.

## Resilience and observability

These go beyond the assignment, which only asks for the two endpoints. The core is small: `server/src/statesRepo.ts` (one SQL query per endpoint) and `server/src/app.ts` (routes); the rest can be removed without touching it.

- **Connection pool timeouts:** 2 s to acquire a connection, 5 s for a statement (`statement_timeout`, enforced by the server), and 7 s client-side as a safety net (`query_timeout`). A connection that hits the client-side timeout is discarded, never reused.
- **Health monitor:** pings the database through the pool every 5 s. While it is down, the monitor retries with backoff (0.5 → 5 s), and failed requests trigger an early re-check, rate-limited to one per second.
- **Fail-fast:** while the database is down, data routes return `503` immediately without waiting for a connection timeout. The API process keeps running and recovers by itself. Because of this, Docker marks `api` as unhealthy for the duration of the outage. A database that is up but answers health pings slower than 1.5 s also counts as down, which sheds load instead of queueing requests behind it.
- **Logging:** JSON logs from pino, with a request id taken from a valid `X-Request-Id` header or generated. Probe and metrics requests are logged at debug level.
- **Metrics:** labels use route templates (`/state/:name`), not raw paths, so the number of series stays bounded. Also exported: `db_up`, database status transitions, query durations, database errors by kind, and pool gauges.
- **Graceful shutdown:** on SIGTERM the server stops accepting connections, lets in-flight requests finish (answering with `Connection: close`), then closes the pool. It gives up after 12 s.

## Development

```bash
# database for local runs and integration tests (port 55432)
docker compose -f docker-compose.yml -f compose.dev.yml up -d db

cd server && npm ci
DATABASE_URL=postgres://nrs:nrs@127.0.0.1:55432/nrs DATA_DIR=../data npm run import
DATABASE_URL=postgres://nrs:nrs@127.0.0.1:55432/nrs npm run dev   # API on :3000

# in a second terminal
cd client && npm ci && npm run dev    # UI on :5173, proxies to :3000 (override with API_URL)
```

Tests:

```bash
(cd server && npm test)       # unit + HTTP tests, no database needed
(cd client && npm test)       # unit + component tests

# real PostgreSQL: import, SQL, timeouts (needs the dev database above)
docker compose -f docker-compose.yml -f compose.dev.yml exec db createdb -U nrs nrs_test
(cd server && TEST_DATABASE_URL=postgres://nrs:nrs@127.0.0.1:55432/nrs_test npm run test:db)

# end-to-end, against a running `docker compose up` stack
(cd e2e && npm ci && npx playwright install chromium && npx playwright test)
```

- `test:db` deletes and reloads data, so point `TEST_DATABASE_URL` only at a disposable database.
- The e2e `resilience` project stops, pauses and restarts the `db` and `api` containers of the running stack, and checks that the API fails fast and recovers without a restart. Run only `--project main` to leave the stack alone.
- e2e settings: `BASE_URL` (default `http://127.0.0.1:8080`), `API_PORT` or `API_URL`, `WEB_SERVER=vite` to skip the nginx-only checks, `DB_STOP_CMD` / `DB_START_CMD` / `DB_PAUSE_CMD` / `DB_UNPAUSE_CMD` and `API_STOP_CMD` / `API_START_CMD` to control something other than Compose.
