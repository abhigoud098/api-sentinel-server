# API Sentinel Server

API Sentinel checks public HTTP endpoints, records latency and availability, and opens incidents after consecutive failures. Owners can review check history, see recovery times and request an optional AI analysis.

## Run locally

Use Node.js 24 (see `.nvmrc`), npm and Docker with Compose v2. Run commands from the repository root. The simplest setup runs NestJS on your machine and PostgreSQL and Redis in Docker.

1. On a fresh checkout, copy `example.env` to `.env` once. In PowerShell use `Copy-Item example.env .env` only if the destination does not exist. Keep the file private.
2. Choose development settings and single-process mode using the enums in [the environment validator](src/common/types/index.ts). Set a writable storage directory, a strong JWT secret and local credentials. Set the server URL to the origin where the API will listen. AuthModule registers GoogleStrategy at startup, so supply a nonempty Google client ID and secret even for local password login. Use development placeholders if you will not test Google sign-in.
3. Configure the two connection strings using the table below. Use a dedicated local database. On a fresh Compose PostgreSQL volume the initial database is named after the configured PostgreSQL user. Changing credentials in the file does not reinitialize an existing volume.
4. Run the following commands in order. Wait for PostgreSQL to accept connections before applying migrations.

```sh
npm ci
npm run dev:db
npm run db:migrate:deploy
npm run start:dev
```

| Where NestJS runs | PostgreSQL host and port | Redis host and port |
| --- | --- | --- |
| Host machine | Loopback and the published `POSTGRES_PORT` | Loopback and the published `REDIS_PORT` |
| Compose network | `postgres:5432` | `redis:6379` |

Use a PostgreSQL URI with username, password and database name, and a Redis URI with the Redis password. Percent-encode reserved characters in credentials. The Compose services are defined in [docker-compose.dev.yaml](docker-compose.dev.yaml).

### Run the API in Docker too

Use the Compose network addresses above. Run `npm ci` on the host for the bind-mounted project, then run the following instead of starting a host NestJS process.

```sh
npm run dev:db
docker compose -f docker-compose.dev.yaml run --rm nestjs-app npm run db:migrate:deploy
npm run dev
```

The full development stack also starts pgAdmin and MongoDB. Configure their Compose settings and published ports first. To inspect startup from another terminal, run `docker logs --tail 60 nestjs-app-dev`. A running container alone does not confirm API readiness.

### Check the server

Replace `<port>` with the published API port.

| URL | Purpose |
| --- | --- |
| `http://localhost:<port>/health` | Liveness |
| `http://localhost:<port>/ready` | PostgreSQL and Redis readiness |
| `http://localhost:<port>/api-spec` | Swagger UI outside production |
| `http://localhost:<port>/api/v1` | Base path for application routes |

See [bootstrap](src/main.ts), [route configuration](src/api-paths.ts) and the [frontend API guide](docs/frontend-api.md).

## Configuration reference

These are the names in `example.env`. The first row lists the required fields checked by the startup validator. Individual services and Compose may require additional settings.

| Purpose | Names |
| --- | --- |
| Startup | `NODE_TYPE`, `NODE_ENV`, `APP_ENV`, `PORT`, `DATABASE_URL`, `REDIS_URI`, `STORAGE_DIR` |
| Process and logging | `CLUSTER_WORKERS`, `LOG_LEVEL` |
| Application and links | `APP_NAME`, `APP_SHORT_NAME`, `DOMAIN`, `SERVER_URL`, `ADMIN_WEB_URL`, `APP_WEB_URL`, `APP_URI`, `STORAGE_URL` |
| Metrics | `ENABLE_METRICS`, `METRICS_PORT`, `METRICS_HOST` |
| Authentication | `JWT_SECRET`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` |
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SENDER` |
| PostgreSQL and pgAdmin | `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `PGADMIN_PORT`, `PGADMIN_EMAIL`, `PGADMIN_PASSWORD` |
| Redis | `REDIS_PORT`, `REDISINSIGHT_PORT`, `REDIS_PASSWORD` |
| MongoDB | `MONGO_URI`, `MONGO_PORT`, `MONGO_USER`, `MONGO_PASSWORD` |
| Volumes | `POSTGRES_DATA_VOLUME`, `REDIS_DATA_VOLUME`, `MONGO_DATA_VOLUME`, `STORAGE_DATA_VOLUME` |
| Admin | `ADMIN_EMAIL`, `ADMIN_PASSWORD_SALT`, `ADMIN_PASSWORD_HASH` |
| Optional Groq analysis | `AI_ENABLED`, `GROQ_API_KEY`, `GROQ_MODEL`, `AI_TIMEOUT_MS`, `AI_MAX_RETRIES` |

## Commands

| Command | Use |
| --- | --- |
| `npm ci` | Install locked dependencies and generate the Prisma client |
| `npm run db:migrate:status` | Inspect migrations on the selected database |
| `npm run db:studio` | Inspect local data in Prisma Studio |
| `npm run build` | Clear dist, regenerate the client and compile NestJS |
| `npm run start:prod` | Start the compiled application |
| `npm run lint -- --no-fix` | Check lint without rewriting files |
| `npm test -- --all --ci --runInBand` | Run all unit suites, overriding the changed-files default |
| `npm run test:integration` | Run integration and SSRF tests with Docker |
| `npm run dev:db:stop` | Stop the local PostgreSQL and Redis services |
| `npm run dev:stop` | Bring down the development Compose stack |

[CI](.github/workflows/ci.yml) runs lint, build and both test commands on pushes and pull requests targeting main or staging. The [integration runner](test/run-integration.ts) creates temporary PostgreSQL and Redis containers on random loopback ports, applies migration SQL and stops the containers on completion. It requires Docker access. The tests use controlled responses for external services.

## Architecture

1. NestJS routes requests through validation, rate limiting and authentication. Monitor and incident queries use the authenticated owner. Prisma stores application records in PostgreSQL.
2. [MonitorsScheduler](src/monitors/schedulers/monitors.scheduler.ts) scans for due monitors every 15 seconds. It reserves the next check time and enqueues work through BullMQ in Redis.
3. The worker calls [ChecksService](src/checks/checks.service.ts). The [HTTP checker](src/http-checker/http-checker.service.ts) validates the target and records the outcome, status, latency and error category.
4. A database transaction saves the check and incident changes together. Consecutive failures open an incident at the configured threshold. Further failures update it. Success resolves it. Email alerts are queued after commit.
5. A user can request a separate background analysis. The [analysis worker](src/incidents/ai/analysis.processor.ts) validates the provider response before saving the result. Monitoring runs independently of Groq.

## Entity relationships

The diagram uses [Prisma model names](prisma/schema.prisma). The optional check link identifies the check that resolved an incident.

```mermaid
erDiagram
    User ||--o{ Monitor : owns
    Monitor ||--o{ MonitorCheck : records
    Monitor ||--o{ Incident : experiences
    MonitorCheck o|--o| Incident : resolves
    Incident ||--o{ IncidentAnalysis : has
    User ||--o| UserMeta : has
    Admin ||--o| AdminMeta : has
    User ||--o{ UserSetting : selects
    Setting ||--o{ UserSetting : defines
    Setting ||--o{ SystemSetting : defines
    Setting ||--o{ SettingOption : offers
    Setting o|--o{ Setting : groups
```

OTP records are keyed by transport and target independently of user IDs.

## Demo in Swagger

Use a development database and a public endpoint you control. Paths below are relative to `/api/v1`.

1. Call `POST /auth/send-code` with type `register` and a test email. Outside production the [OTP service](src/otp/otp.service.ts) skips email delivery. Run `npm run db:studio` from a host configured for the development database and look up only your test address in Otp.
2. Call `POST /auth/register` with firstname, lastname, email, password, country and emailVerificationCode. Then call `POST /auth/login` with email and password. Use the returned access token in Swagger's **Authorize** dialog.
3. Call `POST /monitors` with a name, your public HTTPS URL, intervalSeconds of 60, failureThreshold of 2 and an expected status range of 200 through 299. Save the returned ID.
4. Have the endpoint return 503. Call `POST /monitors/:id/check` and wait for another scheduled failure. Confirm both results with `GET /monitors/:id/checks`. Find the open incident with `GET /incidents?monitorId=:id`.
5. Return 200 from the same endpoint and wait for a successful check. Open `GET /incidents/:id` with the **incident ID** to see the recovery timeline. Use the **monitor ID** for `GET /monitors/:id/analytics?range=24h`.
6. If AI is configured, call `POST /incidents/:id/analyze` and refresh the incident detail to see the latest result. Pause the demo with `POST /monitors/:id/pause` or resume with `POST /monitors/:id/resume`.

## Limits and data handling

- Each owner can have 20 monitors including paused ones. Checks support GET and HEAD, intervals of 60 to 86,400 seconds, timeouts of 1 to 10 seconds and failure thresholds of 1 to 10. Scheduling and queue delays affect actual check times.
- Manual checks have a 10-second cooldown. Pausing stops checks and leaves any open incident unresolved. Analytics supports 24h, 7d and 30d. Latency uses successful checks only.
- [URL validation](src/http-checker/url-guard.service.ts) restricts targets to HTTP(S) and checks resolved addresses. Private, loopback and link-local destinations are blocked. Redirects are not followed. A local endpoint cannot serve as the public demo target.
- PostgreSQL stores the full monitor URL, account information, OTP records, check history, incidents and analysis results. Keep credentials, tokens and sensitive identifiers out of URLs and monitor names. Restrict access to the database, Redis, backups and administrative tools.
- On requested analysis, Groq receives a sanitized monitor name and hostname, failure count and up to ten recent check summaries with timestamps, status, latency, outcome and error type. Review names and hostnames before enabling this external transfer. Email delivery also shares recipient and alert content with the configured mail service.
- Deleting a monitor cascades to its checks, incidents and analyses. Pause it to preserve history.
