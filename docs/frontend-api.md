# API Sentinel frontend integration

Local server origin `http://localhost:9001` • [Swagger](http://localhost:9001/api-spec) • [OpenAPI JSON](http://localhost:9001/api-spec-json) • [TypeScript client and exact response fields](./api-sentinel-client.ts)

Use `http://localhost:9001/api/v1` as the local API base. The tables below show complete paths from the server origin. Pass only the origin to `createApi`, which adds `/api/v1` automatically. Keep `/health`, `/ready`, Swagger and static file URLs outside the prefix.

## Start here

1. Copy `api-sentinel-client.ts` into your frontend API folder. It uses browser fetch and has no NestJS dependencies. Pass the API origin from the frontend's public configuration. Only the origin belongs there. Keep database credentials, OTP configuration and JWT signing keys on the server.
2. Run the backend with `npm run start:dev`. During development use a localhost frontend such as `http://localhost:5173`. Use HTTPS outside local development. The existing CORS policy must allow your deployed frontend origin.
3. Create one client per browser session. The example keeps the token in memory and omits cookies. Reloading requires sign-in again. Call the current profile endpoint for the returned role, then load the matching screen. Clear private UI state and query caches on logout, account switch or expired login. The bearer client requires a new login when the token expires. Browser sessions use the cookie routes below.
4. Send JSON with `Content-Type: application/json` and `Authorization: Bearer <accessToken>` on protected calls. No role or owner ID in the login or monitor body. Replace path variables with integer IDs. A dash means no request body. Use strings for codes, numbers for integer fields and ISO date strings for timestamps.

```ts
import { createApi, ApiError } from './api-sentinel-client';
const api = createApi('http://localhost:9001');

async function onLogin(email: string, password: string) {
  const session = await api.login(email, password);
  if (session.type === 'admin') {
    return {
      screen: 'admin',
      profile: await api.admin(),
      users: await api.users(),
    };
  }
  return {
    screen: 'dashboard',
    profile: await api.me(),
    monitors: await api.monitors(),
  };
}
```

## Authentication

| Method and path                   | Access          | Body or action                                                                      | Success                                  |
| --------------------------------- | --------------- | ----------------------------------------------------------------------------------- | ---------------------------------------- |
| POST /api/v1/auth/send-code       | Public          | `{"type":"register","email":"alex@example.com"}`                                    | 201 CodeResult                           |
| POST /api/v1/auth/register        | Public          | Registration below                                                                  | 201 Session                              |
| POST /api/v1/auth/login           | Public          | `{"email":"alex@example.com","password":"<entered password>"}`                      | 200 Session                              |
| POST /api/v1/auth/logout          | JWT             | —                                                                                   | 201 Success                              |
| POST /api/v1/auth/forgot-password | Public          | `{"email":"alex@example.com"}`                                                      | 200 CodeResult                           |
| POST /api/v1/auth/reset-password  | Public          | `{"email":"alex@example.com","code":"<six digits>","newPassword":"<new password>"}` | 200 Success                              |
| GET /api/v1/auth/google           | Browser         | Navigate the whole window to this URL                                               | Redirect to Google                       |
| GET /api/v1/auth/google/callback  | Google redirect | Provider supplies query parameters                                                  | Sets cookie and redirects to APP_WEB_URL |
| GET /api/v1/auth/session          | JWT             | No body                                                                             | 200 signed-in role                       |
| POST /api/v1/auth/refresh         | Browser session | No body                                                                             | 200 refreshed session                    |
| POST /api/v1/auth/session/logout  | Browser session | No body                                                                             | 200 Success                              |

Registration requires every field below. Send the email code first. Use the same email on both screens.

```json
{
  "firstname": "Alex",
  "lastname": "Lee",
  "email": "alex@example.com",
  "country": "IN",
  "password": "<user-entered strong password>",
  "emailVerificationCode": "<six digits>"
}
```

- **Session** returns `{accessToken: string, expiresIn: number, type: "user" | "admin"}`. Expiry is in seconds. Both roles use the same login form. Send the original password, never a database hash. The login strategy looks for a user before an admin.
- **Success** means `{"status":"success"}`. Logout clears the role cookie. Discard the bearer token locally even if logout fails.
- **CodeResult** returns requested channels, e.g. `{"email":{"sentAt":"2026-12-31T10:00:00.000Z","timeout":120000,"attempt":1,"maxAttempt":10}}`. Countdown in milliseconds from sentAt + timeout. Keep leading zeros. For forgot/reset use the same single identifier, email or mobile. This recovery flow targets user accounts. After reset, return to login.
- Use at least 8 characters including uppercase, lowercase, digit and symbol for new passwords. Require nonempty names and a valid email. Registration 422 can include `meta.email` or `meta.mobile` with `status, retries, maxRetries`.
- Optional registration fields are `dialCode, mobile, mobileVerificationCode`. Mobile needs its own verified code. Send-code accepts mobile with country. Use an international phone number. SMS delivery is a stub and nonproduction OTP delivery is skipped. Prefer email and obtain the test code from the backend team. Never embed a test code in the frontend.
- Register `<SERVER_URL>/api/v1/auth/google/callback` as the authorized redirect URI in Google Cloud. For local development use `http://localhost:9001/api/v1/auth/google/callback`. Keep SERVER_URL as the server origin. Google redirects the browser to APP_WEB_URL after sign-in.
- For browser sessions, send `credentials: "include"` and `X-Sentinel-Session: cookie` from an allowed frontend origin. Session and access cookies use path `/api/v1`. The refresh cookie uses `/api/v1/auth`. Sign in again after migrating from the old paths.

## User account and uploads

| Method and path                       | Body                                                | Success         |
| ------------------------------------- | --------------------------------------------------- | --------------- |
| GET /api/v1/users/me                  | —                                                   | 200 User        |
| PATCH /api/v1/users/me                | UserEdit below                                      | 200 Success     |
| POST /api/v1/users/me/profile-image   | `{"profileImage":"<meta.filename>"}`                | 201 ImageResult |
| POST /api/v1/users/me/change-password | `{"oldPassword":"<current>","newPassword":"<new>"}` | 201 Success     |
| POST /api/v1/upload                   | multipart/form-data field `file`                    | 201 Upload      |

Use /api/v1/users/me routes for active users, /api/v1/admin for admins. The /api/v1/users/me routes use JWT and access guards without an explicit user role guard. Upload supports either active role.

**UserEdit** accepts any subset of these fields. If sending mobile to /api/v1/users/me also supply dialCode and country. Omit unchanged keys.

```json
{
  "firstname": "Alex",
  "lastname": "Lee",
  "username": "alexlee",
  "email": "alex@example.com",
  "country": "IN",
  "dialCode": "+91",
  "mobile": "+919876543210"
}
```

**Profile photo** accepts lowercase .png, .jpg, .jpeg extensions, maximum 15,000,000 bytes. Let the browser set the multipart boundary. Upload returns `{url,meta:{originalname,filename,mimetype,size}}`. Pass the filename to the second request and display its returned profileImage URL.

```ts
const uploaded = await api.upload(file);
const result = await api.setImage(uploaded.meta.filename); // admin uses api.adminImage
```

## Admin screens

All routes below require an active admin. Hide them from regular users.

| Method and path                    | Body or query                                                                    | Success                                   |
| ---------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------- |
| GET /api/v1/admin                  | —                                                                                | 200 Admin                                 |
| PATCH /api/v1/admin                | Any subset of `{"firstname":"Alex","lastname":"Lee","email":"alex@example.com"}` | 200 Success                               |
| POST /api/v1/admin/profile-image   | `{"profileImage":"<meta.filename>"}`                                             | 201 ImageResult                           |
| POST /api/v1/admin/change-password | `{"oldPassword":"<current>","newPassword":"<new>"}`                              | 201 Success                               |
| POST /api/v1/admin/authenticate    | `{"password":"<current>"}`                                                       | 201 Success, confirms the signed-in admin |
| GET /api/v1/users                  | `?skip=0&take=10&search=alex`                                                    | 200 `{count,skip,take,data:User[]}`       |
| GET /api/v1/users/:userId          | —                                                                                | 200 User                                  |
| PATCH /api/v1/users/:userId        | UserEdit and optional strong `password`                                          | 200 empty body                            |
| POST /api/v1/users/:userId/:status | —                                                                                | 201 Success                               |

User search matches names, username, email and mobile. Use skip = (page - 1) × take, take 1–1000. Status is case-sensitive. Example `POST /api/v1/users/42/Blocked` or `POST /api/v1/users/42/Active`. The admin edit service does not return its transaction result. Handle the empty response and update the UI.

## Monitor dashboard

Use an active **user** JWT. Admin tokens do not have monitor access.

| Method and path                          | Body or query                                        | Success                             |
| ---------------------------------------- | ---------------------------------------------------- | ----------------------------------- |
| POST /api/v1/monitors                    | MonitorInput below                                   | 201 Monitor                         |
| GET /api/v1/monitors                     | `?page=1&limit=20`                                   | 200 Monitor[]                       |
| GET /api/v1/monitors/:id                 | —                                                    | 200 Monitor                         |
| PATCH /api/v1/monitors/:id               | Changed input fields only, e.g. `{"timeoutMs":3000}` | 200 Monitor                         |
| POST /api/v1/monitors/:id/pause          | —                                                    | 200 Monitor                         |
| POST /api/v1/monitors/:id/resume         | —                                                    | 200 Monitor                         |
| DELETE /api/v1/monitors/:id              | —                                                    | 204 empty body                      |
| POST /api/v1/monitors/:id/check          | —                                                    | 201 `{monitor:Monitor,check:Check}` |
| GET /api/v1/monitors/:id/checks          | `?page=1&limit=20`                                   | 200 Check[]                         |
| GET /api/v1/monitors/:id/checks/:checkId | —                                                    | 200 Check                           |

Only name and url are required on creation. The remaining fields below show the defaults.

```json
{
  "name": "Orders API",
  "url": "https://example.com/health",
  "method": "GET",
  "intervalSeconds": 300,
  "timeoutMs": 5000,
  "expectedStatusMin": 200,
  "expectedStatusMax": 299,
  "failureThreshold": 3,
  "environment": "Staging",
  "type": "REST API",
  "tags": ["orders", "checkout"],
  "description": "Order service health endpoint",
  "alertsEnabled": true
}
```

- Name 1–100 characters. Use a public HTTP or HTTPS URL without credentials. POST and PATCH validate supplied URLs before saving. Localhost, private or restricted addresses and DNS failures return 400. Checks repeat validation. Method GET or HEAD. Send integers, omit unused fields, only description accepts null.
- Monitor lists and details include `alertsEnabled` and all four fields below. They are optional on create. PATCH preserves omitted fields.
  - alertsEnabled accepts a strict boolean (`true` or `false`, default `true`). Send `false` to mute email alerts for this monitor without pausing checks or incident tracking.
  - environment accepts Production (default), Staging, Development or Testing.
  - type accepts REST API (default), GraphQL, Website or Other.
  - tags defaults to an empty array. Supply up to 10 strings of up to 30 characters each. Send [] to clear.
  - description accepts up to 200 characters. It defaults to null. Send null to clear.
- Browser clients can read X-Request-Id and Retry-After when present. ApiError.retryAfter contains the raw header or null.
- Interval 60–86400 seconds, timeout 1000–10000 milliseconds, threshold 1–10. Expected status bounds 100–599 inclusive, minimum ≤ maximum including when editing just one bound.
- Both lists use page ≥ 1 and limit 1–100, default 20. They return arrays without total counts. Offer Next when a full page arrives. Checks are newest first.
- Show Paused when isActive is false. Otherwise use PENDING, UP or DOWN. A single failed check may leave a monitor UP until the threshold is reached. Resuming or changing the target resets state to PENDING. Confirm deletion because it cascades to related history.
- Disable Check now while paused, in flight or within the 10-second cooldown. Do not retry POST automatically. A 201 means a result was recorded. Read check.success for the monitored endpoint's outcome. Render a missing status or latency as unavailable and preserve a real latency of 0 ms.

```ts
const { monitor, check } = await api.checkNow(id);
// Replace the matching dashboard row and prepend the check to history.
const label = check.success ? 'Passed' : (check.errorType ?? 'Failed');
const httpStatus = check.statusCode ?? 'No response';
```

## Analytics and incidents

These routes require an active user session. Use the paths directly if a helper is missing from the example client.

| Method and path                    | Parameters                                         | Response                                    |
| ---------------------------------- | -------------------------------------------------- | ------------------------------------------- |
| GET /api/v1/monitors/:id/analytics | `range=24h` (default), `7d` or `30d`               | 200 uptime, latency and chart buckets       |
| GET /api/v1/incidents              | Optional `page`, `limit`, `status` and `monitorId` | 200 incidents, newest first                 |
| GET /api/v1/incidents/:id          | None                                               | 200 incident with latestAnalysis and events |
| POST /api/v1/incidents/:id/analyze | No body                                            | 202 analysis queued                         |

### Incident timeline

GET /api/v1/incidents/:id returns an `events` array alongside `latestAnalysis`. Render it in the supplied order. Missing incidents and incidents owned by another user both return HTTP 404.

| Event type   | When it appears                                               | Fields beyond type and timestamp               |
| ------------ | ------------------------------------------------------------- | ---------------------------------------------- |
| OPENED       | Always first, at startedAt                                    | None                                           |
| CHECK_FAILED | Up to the latest 50 failed checks since opening, oldest first | checkId, statusCode, responseTimeMs, errorType |
| RECOVERED    | Last, only after recovery at resolvedAt                       | checkId from resolvedByCheckId                 |

Timestamps are UTC ISO strings. A check at the opening timestamp follows OPENED. Tied checks are ordered by ascending check ID. The triggering failure is included when available within the limit. Earlier failures leading up to the threshold can count toward failureCount without appearing in events. Status, latency, error type and the recovery check ID can be null. The list endpoint omits events.

## Alert settings

Use an active **user** session. Each user can view and update only their own email alert preferences.

| Method and path             | Body                                                 | Success          |
| --------------------------- | ---------------------------------------------------- | ---------------- |
| GET /api/v1/alert-settings   | —                                                    | 200 AlertSettings |
| PATCH /api/v1/alert-settings | Any subset of the three boolean fields below         | 200 AlertSettings |

All three fields default to `true`. Only strict JSON booleans (`true` or `false`) are accepted; `null`, strings and numbers return 400.

```json
{
  "emailEnabled": true,
  "notifyOnDown": true,
  "notifyOnRecovery": true
}
```

- `emailEnabled`: master switch for incident email alerts. When `false`, no DOWN or RECOVERED emails are sent.
- `notifyOnDown`: send email when an incident opens (monitor becomes DOWN).
- `notifyOnRecovery`: send email when an incident resolves (monitor recovers).
- Monitor-level `alertsEnabled` must also be `true` for that monitor's incident emails to send. Disabling any of these only stops emails — checks and incidents continue to be created and resolved normally.

## Service probes

| Method and path | Access | Response                                                                 |
| --------------- | ------ | ------------------------------------------------------------------------ |
| GET /health     | Public | 200 `{"status":"ok","timestamp":"2026-12-31T10:00:00.000Z","uptime":60}` |
| GET /ready      | Public | 200 ready or 503 not_ready with timestamp                                |

Both take no body and disable caching. Uptime is API process uptime in seconds. Use readiness for infrastructure checks. The client throws ApiError for 503.

## Error and cache handling

Every API error includes `statusCode`, `code`, `message` and `requestId`. The code is a stable HTTP status name such as `BAD_REQUEST` or `CONFLICT`. Use the matching `X-Request-Id` response header to correlate requests with server logs. Successful responses also include this header.

```json
{
  "statusCode": 500,
  "code": "INTERNAL_SERVER_ERROR",
  "message": "Internal server error",
  "requestId": "d68f31c9-5e85-44d2-8c4d-922ca5998d6e"
}
```

- Check response.ok. Accept 200, 201, 202 and 204. Never assume every successful response contains JSON. ApiError exposes status and body. Network failures have no HTTP status.
- 400 validation errors may contain a message array. 401 on login means sign-in failed. On protected routes clear expired sessions. 403 means the role lacks access. 404 means missing or inaccessible data. 409 means a paused or changed monitor. 422 indicates invalid registration codes. 429 means wait before retrying. For 5xx show a generic message. Some business errors currently arrive as 500. Do not display raw exception details.
- Authenticated and browser-session requests bypass the server response cache. Clear frontend state on logout or account changes.
