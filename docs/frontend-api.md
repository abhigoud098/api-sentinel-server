# API Sentinel frontend integration

Local base URL `http://localhost:9001` • [Swagger](http://localhost:9001/api-spec) • [OpenAPI JSON](http://localhost:9001/api-spec-json) • [TypeScript client and exact response fields](./api-sentinel-client.ts)

No global prefix or version. The reference covers 33 Swagger operations plus the Google callback. Examples use fictional data. Routes and DTOs were compared with source. Authenticated flows were not executed. Use HTTP status for transport success. There is no common response wrapper.

## Start here

1. Copy `api-sentinel-client.ts` into your frontend API folder. It uses browser fetch and has no NestJS dependencies. Pass the API origin from the frontend's public configuration. Only the origin belongs there. Keep database credentials, OTP configuration and JWT signing keys on the server.
2. Run the backend with `npm run start:dev`. During development use a localhost frontend such as `http://localhost:5173`. Use HTTPS outside local development. The existing CORS policy must allow your deployed frontend origin.
3. Create one client per browser session. The example keeps the token in memory and omits cookies. Reloading requires sign-in again. Call the current profile endpoint for the returned role, then load the matching screen. Clear private UI state and query caches on logout, account switch or expired login. There is no token refresh route.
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

| Method and path            | Access          | Body or action                                                                      | Success                                  |
| -------------------------- | --------------- | ----------------------------------------------------------------------------------- | ---------------------------------------- |
| POST /auth/send-code       | Public          | `{"type":"register","email":"alex@example.com"}`                                    | 201 CodeResult                           |
| POST /auth/register        | Public          | Registration below                                                                  | 201 Session                              |
| POST /auth/login           | Public          | `{"email":"alex@example.com","password":"<entered password>"}`                      | 200 Session                              |
| POST /auth/logout          | JWT             | —                                                                                   | 201 Success                              |
| POST /auth/forgot-password | Public          | `{"email":"alex@example.com"}`                                                      | 200 CodeResult                           |
| POST /auth/reset-password  | Public          | `{"email":"alex@example.com","code":"<six digits>","newPassword":"<new password>"}` | 200 Success                              |
| GET /auth/google           | Browser         | Navigate the whole window to this URL                                               | Redirect to Google                       |
| GET /auth/google/callback  | Google redirect | Provider supplies query parameters                                                  | Sets cookie and redirects to APP_WEB_URL |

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
- Google is a separate cookie flow, outside the bearer client. The callback is hidden in Swagger. APP_WEB_URL is currently unset locally. Configure the callback and frontend URLs before enabling the button. Use browser navigation, then credentialed requests with `credentials: 'include'`. The JWT strategy selects the cookie by matching the Referer host to APP_WEB_URL or ADMIN_WEB_URL and checks cookies before bearer tokens. Cookies are Secure and HttpOnly. Verify cookie domain, HTTPS and CORS before relying on this flow.

## User account and uploads

| Method and path                | Body                                                | Success         |
| ------------------------------ | --------------------------------------------------- | --------------- |
| GET /users/me                  | —                                                   | 200 User        |
| PATCH /users/me                | UserEdit below                                      | 200 Success     |
| POST /users/me/profile-image   | `{"profileImage":"<meta.filename>"}`                | 201 ImageResult |
| POST /users/me/change-password | `{"oldPassword":"<current>","newPassword":"<new>"}` | 201 Success     |
| POST /upload                   | multipart/form-data field `file`                    | 201 Upload      |

Use /users/me routes for active users, /admin for admins. The /users/me routes use JWT and access guards without an explicit user role guard. Upload supports either active role.

**UserEdit** accepts any subset of these fields. If sending mobile to /users/me also supply dialCode and country. Omit unchanged keys.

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

| Method and path             | Body or query                                                                    | Success                                   |
| --------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------- |
| GET /admin                  | —                                                                                | 200 Admin                                 |
| PATCH /admin                | Any subset of `{"firstname":"Alex","lastname":"Lee","email":"alex@example.com"}` | 200 Success                               |
| POST /admin/profile-image   | `{"profileImage":"<meta.filename>"}`                                             | 201 ImageResult                           |
| POST /admin/change-password | `{"oldPassword":"<current>","newPassword":"<new>"}`                              | 201 Success                               |
| POST /admin/authenticate    | `{"password":"<current>"}`                                                       | 201 Success, confirms the signed-in admin |
| GET /users                  | `?skip=0&take=10&search=alex`                                                    | 200 `{count,skip,take,data:User[]}`       |
| GET /users/:userId          | —                                                                                | 200 User                                  |
| PATCH /users/:userId        | UserEdit and optional strong `password`                                          | 200 empty body                            |
| POST /users/:userId/:status | —                                                                                | 201 Success                               |

User search matches names, username, email and mobile. Use skip = (page - 1) × take, take 1–1000. Status is case-sensitive. Example `POST /users/42/Blocked` or `POST /users/42/Active`. The admin edit service does not return its transaction result. Handle the empty response and update the UI.

## Monitor dashboard

Use an active **user** JWT. Admin tokens do not have monitor access.

| Method and path                   | Body or query                                        | Success                             |
| --------------------------------- | ---------------------------------------------------- | ----------------------------------- |
| POST /monitors                    | MonitorInput below                                   | 201 Monitor                         |
| GET /monitors                     | `?page=1&limit=20`                                   | 200 Monitor[]                       |
| GET /monitors/:id                 | —                                                    | 200 Monitor                         |
| PATCH /monitors/:id               | Changed input fields only, e.g. `{"timeoutMs":3000}` | 200 Monitor                         |
| PATCH /monitors/:id/pause         | —                                                    | 200 Monitor                         |
| PATCH /monitors/:id/resume        | —                                                    | 200 Monitor                         |
| DELETE /monitors/:id              | —                                                    | 204 empty body                      |
| POST /monitors/:id/check          | —                                                    | 201 `{monitor:Monitor,check:Check}` |
| GET /monitors/:id/checks          | `?page=1&limit=20`                                   | 200 Check[]                         |
| GET /monitors/:id/checks/:checkId | —                                                    | 200 Check                           |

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
  "failureThreshold": 3
}
```

- Name 1–100 characters. Use a public HTTP or HTTPS URL without credentials. Local/private targets can be blocked at check time. Method GET or HEAD. Send integers, omit unused fields, never send null for monitor edits.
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

See the client types for every returned field and error enum. No registered incident, AI analysis, notification, aggregate uptime, system settings or refresh-token endpoints were found. Do not simulate scheduled checks by repeatedly calling the manual route.

## Service probes

| Method and path | Access | Response                                                                 |
| --------------- | ------ | ------------------------------------------------------------------------ |
| GET /health     | Public | 200 `{"status":"ok","timestamp":"2026-12-31T10:00:00.000Z","uptime":60}` |
| GET /ready      | Public | 200 ready or 503 not_ready with timestamp                                |

Both take no body and disable caching. Uptime is API process uptime in seconds. Use readiness for infrastructure checks. The client throws ApiError for 503.

## Error and cache handling

- Check response.ok. Accept 200, 201 and 204. Never assume every successful response contains JSON. ApiError exposes status and body. Network failures have no HTTP status.
- 400 validation errors may contain a message array. 401 on login means sign-in failed. On protected routes clear expired sessions. 403 means the role lacks access. 404 means missing or inaccessible data. 409 means a paused or changed monitor. 422 indicates invalid registration codes. 429 means wait before retrying. For 5xx show a generic message. Some business errors currently arrive as 500. Do not display raw exception details.
- Use the mutation response to update the UI immediately. The backend has a global 60-second GET cache. Browser no-store and frontend query invalidation cannot clear it. Some authenticated routes, including /monitors and /admin, lack user-specific cache keys. **Resolve server-side cache isolation before multi-user rollout.** Scope frontend state to the signed-in account and clear it when switching accounts.
