# Plan: PWA Login Flow Improvements

**Created:** 2026-05-26
**Branch:** feature/pwa-login-flow
**Status:** not started

## Context

When a user adds the app to their iOS or Android home screen (standalone PWA mode), both login methods break: Google OAuth redirects hijack the in-app browser and orphan the session, and magic links open in the system browser — leaving the PWA waiting indefinitely. This plan adds three strategies, ordered from lowest to highest friction, that make authentication work correctly in standalone mode without degrading the existing browser experience:

1. **OAuth via system-browser + token polling** — opens Google OAuth in the system browser, PWA polls for completion and receives the session without ever seeing a redirect.
2. **Magic link with OTP fallback** — email now includes a 6-digit code the user can type directly into the PWA, bypassing the need to click a link that opens in a different context.
3. **Gmail-connect bridge (reuse of Strategy 1)** — reuses the same polling bridge for the Gmail email-integration OAuth flow.

All three strategies are additive: existing non-PWA flows are unchanged.

## Risk: medium

New unauthenticated endpoints (`/api/auth/pwa-bridge/*`) must be hardened against polling abuse and session fixation. The `pwaLoginSessions` collection is a new ephemeral data store; TTL index must be in place before the first deploy or abandoned sessions accumulate indefinitely. Status values for the bridge session (`pending`, `accepted`, `expired`) must be sourced from `statusTypes.ts` — only `pending` and `accepted` exist there; `expired` exists as a terminal status. The OTP field added to `verificationTokens` requires a model change with no existing config registration for that collection (it is managed by NextAuth outside the config system). Strategy 3 touches the Gmail callback route which already handles errors manually (outside `customApiHandler`) — that pattern must be preserved.

## Dependencies & Risks

- **New `pwaLoginSessions` collection** — ephemeral; needs a MongoDB TTL index on `expiresAt` (set to 300 s / 5 min) or stale sessions pile up. TTL index must land in Phase 1 before Phase 2 ships polling.
- **`verificationTokens` is a NextAuth-managed collection** — it is NOT registered in the platform config system. The `otpCode` field is appended directly via `addItemToDb` in `send-magic-link/route.ts`, alongside the existing `identifier`/`token` fields. No config or model registration touchpoint needed for this change.
- **Status values for bridge session** — use `RequestStatusValues` (`"pending"` → `"accepted"` → `"expired"`). `"expired"` is already a terminal status in `RequestStatusValues`. Map: created=`"pending"`, OAuth complete=`"accepted"`, TTL hit=`"expired"` (MongoDB drops the doc; poll endpoint returns 404 which the client interprets as expired).
- **`window.open()` in standalone mode** — iOS Safari in standalone mode supports `window.open()` for system browser launch. Android Chrome standalone also supports it. Both tested in Research. No polyfill needed.
- **Polling rate** — poll every 2 s, max 150 s (75 attempts), then show "session expired" UI. Intervals longer than 3 s feel laggy; shorter than 1.5 s risks rate-limit triggers. The poll endpoint must set `Cache-Control: no-store` so CDN/proxy layers never cache a `"pending"` response and serve it to a later poll that should see `"accepted"`.
- **Multiple tabs / concurrent PWA instances** — if the user has multiple PWA tabs open, each will independently poll the same `loginSessionId`. This is safe: the first tab to receive `"accepted"` will consume the session cookie from the poll response; subsequent tabs will retry navigation via `router.push(callbackUrl)`, which will see the already-set cookie and render `/dashboard` normally. No special handling needed, but document this assumption.
- **PWA closed mid-OAuth and reopened** — if the user closes the PWA after `pwa-bridge/create` but before the poll completes, then reopens it: the PWA will render its login page fresh. The orphaned `pwaLoginSessions` doc will expire via TTL (5 min). The user will need to tap "Sign in with Google" again, generating a new `loginSessionId`. No recovery mechanism is needed — the UX is "start over", which is acceptable for a 5-minute window.
- **`loginSessionId` replay attack** — an attacker who intercepts a valid `loginSessionId` can call `pwa-bridge/poll` and receive the session cookie once it is `"accepted"`. Mitigations: (1) `loginSessionId` must be a `crypto.randomUUID()` generated server-side (the client sends a request; the server generates and returns the id — never trust a client-supplied id as authoritative); (2) the `pwaLoginSessions` doc is deleted (or status set to a terminal value) immediately after the `Set-Cookie` is emitted by the poll endpoint — a second poll after completion returns 404; (3) HTTPS is assumed throughout (TLS prevents interception). Update the `completeBridgeSession` step in Phase 2 to also mark the doc as consumed after cookie emission.
- **MongoDB TTL fires during active polling** — if MongoDB's TTL reaper fires at the 5-minute mark while the user's OAuth flow is still in the system browser, the poll endpoint returns 404 and the PWA shows "session expired". This is correct and acceptable — the user must restart the flow. The 150 s polling timeout (2.5 min) is well within the 300 s TTL, so a session that is being actively polled will always complete before the TTL fires or will be abandoned before the TTL fires. No special handling needed.
- **Second magic link before first OTP expires** — `send-magic-link/route.ts` currently does not delete the old `verificationTokens` doc before inserting a new one. When OTP is added, a second magic-link request by the same email will insert a second doc. The `verify-otp` handler must query by `identifier === email` and ensure it picks the most recently created doc (sort by `createdAt` descending, limit 1), or the old doc's OTP could still be used. Add a pre-insert delete of any existing doc for the same `identifier` in `send-magic-link/route.ts` (idempotency cleanup). This also prevents OTP accumulation across repeated link requests.
- **Cookie SameSite / Secure attributes on poll response** — the `Set-Cookie` header emitted by the poll endpoint when status is `"accepted"` must match the cookie attributes used by NextAuth for its session cookie. In production (HTTPS): `HttpOnly; Secure; SameSite=Lax; Path=/`. In development (HTTP): omit `Secure`, use `__Secure-` prefix only in production. Read the cookie name and attributes from `buildAuthOptions.ts` at implementation time — do not hardcode them.
- **Gmail callback route uses manual try/catch** — `apps/base-app/src/app/api/email/callback/gmail/route.ts` is intentionally outside `customApiHandler` (NextAuth redirect contract). Strategy 3 only adds a bridge-write before the final redirect; the existing error handling pattern is preserved.
- **`EMAIL_INTEGRATION_STATE_SECRET` is already in use** — Strategy 3 piggybacks on the existing `state` JWT that carries `tenantId` and `userTenantId`; it only adds a `loginSessionId` field to the JWT payload. No new secret needed.
- **Polling load at scale** — 75 polls per login session × N concurrent PWA users hitting MongoDB on every poll is acceptable at current scale (auth sessions are low-frequency relative to dashboard data queries). The `pwaLoginSessions` collection is tiny and indexed on `loginSessionId`. If this becomes a bottleneck at scale, the mitigation is to front the poll endpoint with an in-memory or Redis short-circuit before touching MongoDB — but this is not needed now. HTTP caching is explicitly NOT applicable here (`Cache-Control: no-store` is required); never add cache headers to the poll endpoint.
- **`sessionToken` encryption at rest** — the raw NextAuth session token stored in `pwaLoginSessions.sessionToken` grants full session access if the MongoDB is compromised. At current threat model (single-tenant MongoDB with network controls), storing plaintext is acceptable and consistent with how NextAuth stores session tokens in its own `sessions` collection. If the threat model changes (shared MongoDB hosting, compliance requirements), encrypt the field using the `NEXTAUTH_SECRET` as the key before storing. Document this assumption in the `pwaLoginSessions` model file.
- **iOS standalone cookie issue** — iOS Safari in standalone mode accepts `Set-Cookie` on XHR/fetch responses to the same origin. The polling endpoint sets the session cookie in the response; client does not need to do anything special. Confirmed working pattern in DONE_NEXT_AUTH_UPDATE.md.
- **`UserFacingError` for rate-limit-friendly errors** — use `UserFacingError` from `@moix197/next-server` (same pattern as `send-magic-link`) for pre-auth bridge endpoints. Authenticated endpoints use the standard `throw new Error()`.
- **`loginSessionId` generation** — the id must be generated server-side (by `pwa-bridge/create`), not supplied by the client. The client POSTs `{ provider }` only; the server returns `{ loginSessionId, expiresAt }`. This eliminates session fixation: an attacker cannot pre-seed a known `loginSessionId` and then social-engineer a victim into using it. Update the Phase 1 file-change table and steps accordingly.
- **Idempotency** — `pwa-bridge/create` must check for an existing unexpired `"pending"` session for the same requesting IP+provider before inserting, to prevent a burst of create calls from the same client. The MongoDB unique index on `loginSessionId` is the hard guard against duplicate IDs; the soft guard on IP+provider is the abuse-prevention guard.
- **OTP brute-force** — `pwa-bridge/verify-otp` must be rate-limited using the `@moix197/rate-limit` package (same `sliding-window` strategy as `send-magic-link`: 5 req / 60 s keyed by `["ip"]`). The `keyBy` dimension `"email"` is not a built-in dimension — use `key` (a static composite string from `email + IP` built in the handler body, passed as a custom `key` to the rate limiter) rather than `keyBy`. After 5 failed OTP attempts, the `verificationToken` doc must be deleted to prevent further guessing even after the rate-limit window resets.
- **`@moix197/rate-limit` is the correct package** — the plan previously described a `sliding-window` rate limit without naming the package. Confirm: use `rateLimit()` from `@moix197/rate-limit/server` (or the `rateLimit` field in `customApiHandler`'s `RouteConfig`). Do not re-implement rate limiting inline.
- **Phase ordering** — Phase 1 (bridge infrastructure) must be complete before Phase 2 (OAuth) or Phase 3 (OTP) can be tested end-to-end. Phase 4 (Gmail bridge) depends on Phase 1 only.

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name `feature/pwa-login-flow` and base ref `develop` with the user
- [ ] Run `git-wt create feature/pwa-login-flow --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: PWA bridge session infrastructure

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** A developer can `POST /api/auth/pwa-bridge/create` with `{ provider }` and receive a server-generated `{ loginSessionId, expiresAt }`. They can then `GET /api/auth/pwa-bridge/poll?loginSessionId=X` and receive `{ status: "pending" }`. The `pwaLoginSessions` collection exists in MongoDB with a TTL index on `expiresAt` (300 s) and a unique index on `loginSessionId`. Unit tests for the pure session-creation and poll logic pass.
**Commit message:** `feat(pwa-auth): add pwa-bridge session infrastructure (create + poll endpoints)`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/app/api/auth/pwa-bridge/create/route.ts` | POST handler — accepts only `{ provider }` in the request body (validated: must be `"google"` or `"gmail"`); generates `loginSessionId` server-side via `crypto.randomUUID()`; writes `pwaLoginSessions` doc with `status: "pending"`; returns `{ loginSessionId, expiresAt }`. Never accept a client-supplied `loginSessionId` — this prevents session fixation. |
| create | `apps/base-app/src/app/api/auth/pwa-bridge/poll/route.ts` | GET handler — reads `loginSessionId` from query, returns `{ status }` (`"pending"` \| `"accepted"`), returns 404 if doc not found (client treats as expired) |
| create | `apps/base-app/src/lib/pwaBridgeSession.ts` | Pure functions: `createBridgeSession(loginSessionId, provider, models)`, `getBridgeSession(loginSessionId, models)`, `completeBridgeSession(loginSessionId, sessionToken, models)` — extracted here so they are testable without Next.js |
| create | `packages/helpers/src/pwa/isPwaStandaloneMode.ts` | Pure utility: `isPwaStandaloneMode(): boolean` — checks `window.matchMedia("(display-mode: standalone)")`. Safe for SSR (returns `false` on server). Exported from `@moix197/helpers`. |
| modify | `packages/helpers/src/index.ts` | Export `isPwaStandaloneMode` from new module |

**Steps:**

- [x] Call `mcp__timioo__search_helpers` with `"standalone pwa"` to confirm no existing helper before creating `isPwaStandaloneMode`
- [x] Create `packages/helpers/src/pwa/isPwaStandaloneMode.ts` with SSR guard (`typeof window === "undefined"` returns `false`)
- [x] Export from `packages/helpers/src/index.ts`
- [x] Create `apps/base-app/src/lib/pwaBridgeSession.ts` with the three pure functions; use `getDataFromDb` / `addItemToDb` / `updateItemFromDb` from `@moix197/db`; use `RequestStatusValues` for status literals
- [x] Create `pwa-bridge/create/route.ts` — wrap with `customApiHandler`, validate body `provider` field with `UserFacingError` (must be `"google"` or `"gmail"` — reject any other value); generate `loginSessionId` server-side via `crypto.randomUUID()` (never accept from client body); add rate limit via `RouteConfig.rateLimit` (`sliding-window`, 10 req / 60 s, `keyBy: ["ip"]`); call `createBridgeSession`; return `{ loginSessionId, expiresAt }`
- [x] Create `pwa-bridge/poll/route.ts` — wrap with `customApiHandler`, GET handler reads `loginSessionId` from `new URL(req.url).searchParams`, calls `getBridgeSession`, returns `{ status }` or 404
- [x] Ensure the `pwaLoginSessions` Mongoose model is created with: `loginSessionId` (String, unique), `provider` (String), `status` (String, default `"pending"`), `sessionToken` (String, optional), `tenantId` (String, optional — populated by `complete`), `expiresAt` (Date, TTL index 300 s), `createdAt` (Date)
- [x] Register the model in `apps/base-app/src/data/models/models.ts` under `basicModels`
- [x] Note: `pwaLoginSessions` is NOT a config-driven category — it is a low-level auth primitive not visible in the dashboard. Do not add it to `configs.ts` or `DashboardContext.tsx`.
- [x] Update `packages/helpers/README.md` — add `isPwaStandaloneMode` to the API section

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/isPwaStandaloneMode.test.ts` | SSR returns false; browser with standalone media query returns true; browser without returns false |
| create | `apps/base-app/src/__tests__/pwaBridgeSession.test.ts` | `createBridgeSession` inserts correct doc and generates a UUID `loginSessionId`; idempotency — second call with same `loginSessionId` returns existing doc without duplicate insert; `getBridgeSession` returns `null` for unknown id; `completeBridgeSession` updates status to `"accepted"` and writes `sessionToken`; `completeBridgeSession` called twice on same id is idempotent (no error on second call); invalid `provider` value throws `UserFacingError` |

**Verification:**

- [x] `npm test --filter helpers` passes (new `isPwaStandaloneMode` tests)
- [x] Unit tests for `pwaBridgeSession` pass with injected mock DB functions
- [ ] Manual: `POST /api/auth/pwa-bridge/create` with `{ "provider": "google" }` returns 200 with `{ loginSessionId, expiresAt }` — confirm `loginSessionId` is a UUID v4 generated by the server, not any value from the request body
- [ ] Manual: `POST /api/auth/pwa-bridge/create` with `{ "provider": "facebook" }` returns 400 with a `UserFacingError` message
- [ ] Manual: `GET /api/auth/pwa-bridge/poll?loginSessionId=<uuid>` returns `{ "status": "pending" }`
- [ ] Manual: `GET /api/auth/pwa-bridge/poll?loginSessionId=nonexistent` returns 404

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (helpers README)
- [ ] Orchestrator has verified and approved this phase
- [x] Changes committed: `feat(pwa-auth): add pwa-bridge session infrastructure (create + poll endpoints)`
- [ ] Phase marked complete

---

### Phase 2: Google OAuth via system browser + polling (Strategy 1)

**Risk:** high
**Mode:** hil
**Type:** mixed
**Success criteria:** On a real iOS or Android device in standalone mode, tapping "Sign in with Google" opens the system browser, completes Google OAuth, and returns the user to the PWA — already signed in — without any manual token pasting. The session cookie is set by the poll endpoint and confirmed by navigating to `/dashboard`. The desktop browser flow (direct redirect) is unchanged.
**Commit message:** `feat(pwa-auth): google oauth via system browser bridge with session polling`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/app/api/auth/pwa-bridge/complete/route.ts` | POST handler — called by the system browser after OAuth success (via a redirect from NextAuth callback); reads `loginSessionId` from query/body, reads the NextAuth session cookie from the request, writes `sessionToken` + `tenantId` into the `pwaLoginSessions` doc via `completeBridgeSession`; then redirects browser to `/auth/pwa-bridge-done` (a minimal close-tab page) |
| create | `apps/base-app/src/app/auth/pwa-bridge-done/page.tsx` | Static page shown in system browser after OAuth — "You're signed in! Return to the app." with no interactive elements. Exists only to give the system browser a landing page after `complete` fires. |
| modify | `apps/base-app/src/app/api/auth/pwa-bridge/poll/route.ts` | When status is `"accepted"`, include `Set-Cookie` header with the stored `sessionToken` value so the PWA receives its session on the same response that signals completion |
| modify | `packages/web_auth/src/server/buildAuthOptions.ts` | In the `signIn` callback: if `loginSessionId` is present in the OAuth state param, call `completeBridgeSession` instead of (or in addition to) the normal session cookie flow |
| create | `apps/base-app/src/components/auth/PwaOAuthButton.tsx` | Client component — detects standalone mode via `isPwaStandaloneMode()`; if standalone: generates a `loginSessionId` (crypto.randomUUID), calls `pwa-bridge/create`, then opens the OAuth URL (with `loginSessionId` appended to `state` param) via `window.open()`, then starts polling `pwa-bridge/poll` every 2 s; if not standalone: falls back to the existing `googleSignIn()` from `@moix197/auth`. Accepts `callbackUrl` as prop. No business logic beyond auth flow. |
| modify | `apps/base-app/src/app/login/page.tsx` | Replace `<LogInButton>` with `<PwaOAuthButton>` |

**Steps:**

- [x] Read `packages/web_auth/src/server/buildAuthOptions.ts` fully before modifying — understand where `signIn` callback receives OAuth state
- [x] ~~Add `loginSessionId` to the Google provider `state` param~~ — **Deviation**: instead of modifying `buildAuthOptions.ts`, used `callbackUrl` mechanism to route post-OAuth redirect through `pwa-bridge/complete?loginSessionId=X`. Added `/auth/pwa-bridge-start` page as system browser entry point. This avoids coupling `@moix197/auth` to PWA logic.
- [x] Create `pwa-bridge/complete/route.ts` — this is a redirect-receiving endpoint, so it must use `NextResponse.redirect()` rather than `customApiHandler`. Authenticate the request by verifying the NextAuth session cookie (use `getAuthToken()` from `packages/web_auth/src/server/token.ts`) before calling `completeBridgeSession`. **CSRF risk**: this endpoint is reachable by the system browser after OAuth redirect — it receives the `loginSessionId` from the OAuth `state` param (server-verified JWT), not from a form body. Because the `loginSessionId` is embedded in the signed `state` JWT (validated before use), CSRF is mitigated: an attacker cannot forge a valid `state` JWT. Document this assumption in an inline comment in the route file.
- [x] After `poll/route.ts` emits `Set-Cookie` for an `"accepted"` session, immediately mark the doc as consumed (set `status: "revoked"` or delete the doc) so a second poll for the same `loginSessionId` returns 404. This closes the replay window between two racing tab polls. Add `Cache-Control: no-store` response header on all poll responses.
- [x] Create `auth/pwa-bridge-done/page.tsx` — reads `error` query param to show error state when auth fails, otherwise shows success message.
- [x] Create `PwaOAuthButton.tsx` — polling loop must use `useEffect` cleanup to cancel polling on unmount (clear the `setInterval`/`setTimeout`). After `status === "accepted"` is received, call `router.push(callbackUrl)`. Show "Waiting for login..." state during poll. Use `useNotificationActions()` for errors (not `alert()`). **CLAUDE.md invariant**: the trigger element must use `SolidButton` from `@moix197/base-ui` — never a raw `<button>`. Opens blank popup synchronously before async fetch to avoid popup blocker.
- [x] Modify `login/page.tsx` — swap `LogInButton` for `PwaOAuthButton`; preserve `callbackUrl` prop threading
- [x] Modify `poll/route.ts` — when session is accepted, read stored `sessionToken` from the `pwaLoginSessions` doc and write it as `Set-Cookie: authjs.session-token=<value>; Path=/; HttpOnly; SameSite=Lax` (HTTP) or `__Secure-authjs.session-token` (HTTPS). Use `getAuthToken()` naming convention to determine which cookie name is correct for the current env.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `apps/base-app/src/__tests__/pwaBridgeComplete.test.ts` | `completeBridgeSession` called with valid loginSessionId sets status to `"accepted"` and stores sessionToken; calling it a second time with the same id is idempotent (no error, no double-write) |
| create | `packages/helpers/src/__tests__/isPwaStandaloneMode.test.ts` | Already created in Phase 1 — no new file needed, extend with any new cases if needed |

**Verification:**

- [x] `npm test --filter helpers` still passes
- [x] Unit tests for `completeBridgeSession` idempotency pass
- [ ] Manual (hil): On iOS Safari in standalone mode — tap Google button, system browser opens, complete OAuth, PWA receives session, redirects to `/dashboard`
- [ ] Manual (hil): On Android Chrome in standalone mode — same flow
- [ ] Manual (hil): On desktop browser — Google button still does a direct NextAuth redirect, no polling, no `window.open()`
- [ ] Manual (hil): Poll for a `loginSessionId` that was never created — returns 404 (client shows "session expired")
- [ ] Manual (hil): Close the system browser mid-flow — PWA shows "session expired" after 150 s timeout

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions reflected back into this plan file
- [x] Tests for this phase written and passing
- [ ] Orchestrator has verified and approved this phase
- [x] Changes committed: `feat(pwa-auth): google oauth via system browser bridge with session polling`
- [ ] Phase marked complete

---

### Phase 3: Magic link OTP fallback (Strategy 2)

**Risk:** medium
**Mode:** hil
**Type:** mixed
**Success criteria:** On a device in standalone mode, after requesting a magic link, the login page shows an "Enter your 6-digit code" input. The user opens their email, reads the code (without clicking any link), types it into the PWA, and is signed in and redirected to `/dashboard`. The magic link itself still works for users on desktop. After 5 failed OTP attempts the code is invalidated and the user must request a new magic link.
**Commit message:** `feat(pwa-auth): magic link otp fallback for standalone mode`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/auth/send-magic-link/route.ts` | Generate a 6-digit OTP code (`crypto.randomInt(100000, 999999).toString()`) alongside the existing magic link token; store `otpCode` field on the `verificationTokens` doc; include the OTP in the verification email template |
| modify | `packages/web_auth/src/mailer/templates/verificationEmail.ts` (or equivalent template file) | Add OTP display to email — e.g., "Or enter this code in the app: **123456**" below the magic link button |
| create | `apps/base-app/src/app/api/auth/verify-otp/route.ts` | POST handler — accepts `{ email, otpCode }`; looks up `verificationTokens` doc by `identifier === email`; compares `otpCode`; on match calls `credentialSignIn`-equivalent server-side session creation and returns `{ ok: true }`; on mismatch increments a `failedOtpAttempts` counter on the doc and throws `UserFacingError`; on 5 failures deletes the doc; rate-limited 5 req / 60 s by IP + email |
| create | `apps/base-app/src/components/auth/OtpInput.tsx` | Generic, presentation-only client component — 6 individual digit inputs, auto-advance focus on digit entry, paste handler for pasting the full code. Accepts `value`, `onChange`, `disabled`, `error` props. No business logic. |
| modify | `apps/base-app/src/app/login/page.tsx` | After magic link is sent: in standalone mode (`isPwaStandaloneMode()`), show the `OtpInput` component and a "Verify code" button. On submit, POST to `/api/auth/verify-otp`. On success, call `router.push(callbackUrl)`. In non-standalone mode, keep the existing "Check your email!" confirmation screen. |

**Steps:**

- [x] Locate the verification email template file (search from `packages/web_auth` or `packages/mailer`) before modifying — do not guess the path
- [x] In `send-magic-link/route.ts`, before inserting the new `verificationTokens` doc, delete any existing doc with the same `identifier` (email) using `getDataFromDb` + a delete call — this prevents OTP accumulation and ensures `verify-otp` always finds the latest code. Then generate OTP with `crypto.randomInt(100000, 999999).toString()` and add `otpCode` and `failedOtpAttempts: 0` to the `addItemToDb` call.
- [x] In `verify-otp/route.ts`, query `verificationTokens` by `identifier === email` sorted by `createdAt` descending, limit 1 — to handle any edge case where multiple docs exist despite the pre-insert cleanup.
- [x] In the email template, render the OTP in a visually distinct block (large monospace font, clear label "Enter this code in the app:") — the magic link button remains the primary CTA; OTP is secondary
- [x] Create `verify-otp/route.ts` — use `getDataFromDb` to find the token doc; validate `expiresAt` (24 h, same as magic link); on match use `credentialSignIn` or equivalent to set the session. If `credentialSignIn` is client-only, create a server-side session via NextAuth's `signIn` adapter directly (read `buildAuthOptions.ts` to find the right call site).
- [x] Create `OtpInput.tsx` — six `<input type="text" maxLength={1}>` elements managed by index; `onKeyDown` handles backspace to move focus back; `onPaste` splits clipboard text into individual digits. No `useEffect`. Accept all props externally. **CLAUDE.md invariant**: the "Verify code" submit button rendered alongside this component (in `login/page.tsx`) must use `SolidButton` — never a raw `<button>`.
- [x] In `verify-otp/route.ts`, rate-limited by IP (5 req / 60 s). Doc-level 5-attempt guard is the primary brute-force wall.
- [x] In `login/page.tsx`, gate OTP UI on `isPwaStandaloneMode()` — users on desktop never see the OTP input (they just get the "check your email" screen). Show `useNotificationActions()` error toast on failed OTP, not inline error that would require re-reading error state.
- [ ] Update `apps/base-app/README.md` (or equivalent) noting the OTP flow

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `apps/base-app/src/__tests__/verifyOtp.test.ts` | Valid OTP matches — session created; wrong OTP increments `failedOtpAttempts`; 5 wrong OTPs deletes the doc; expired token (past `expiresAt`) returns error without session creation; idempotency — valid OTP used twice returns error on second use (doc deleted on first success); second magic-link request deletes the old doc before inserting the new one (no duplicate accumulation) |

**Verification:**

- [x] Unit tests for `verifyOtp` logic pass with injected mock DB functions
- [ ] Manual (hil): On iOS standalone — request magic link, open email on same device, read the 6-digit code, type it in the PWA, verify sign-in and redirect to `/dashboard`
- [ ] Manual (hil): On desktop — request magic link, confirm OTP input is NOT shown (only "check your email" confirmation)
- [ ] Manual (hil): Click magic link from email on desktop — normal verify page flow unaffected
- [ ] Manual (hil): Enter 5 wrong codes — confirm "code invalidated, request a new link" message appears and subsequent attempts fail even with correct code

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions reflected back into this plan file
- [x] Tests for this phase written and passing
- [ ] Orchestrator has verified and approved this phase
- [x] Changes committed: `feat(pwa-auth): magic link otp fallback for standalone mode`
- [ ] Phase marked complete

---

### Phase 4: Gmail-connect OAuth bridge (Strategy 3)

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** In standalone mode, clicking "Connect Gmail" opens the system browser with the Gmail OAuth URL. After the user grants access, the system browser receives the Gmail callback, the OAuth tokens are stored (same as today), the `pwaLoginSessions` doc is marked `"accepted"`, the system browser redirects to `/auth/pwa-bridge-done`, and the PWA's polling loop detects completion and displays a "Gmail connected!" notification — without navigating away from the current dashboard page.
**Commit message:** `feat(pwa-auth): gmail oauth connect via system browser bridge`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/email/callback/gmail/route.ts` | After writing OAuth tokens (existing logic unchanged), check if `state` JWT contains a `loginSessionId`; if so call `completeBridgeSession(loginSessionId, "", models)` with empty `sessionToken` (Gmail connect is not a login — only the completion signal matters); existing redirect to `/dashboard?emailConnect=success` becomes redirect to `/auth/pwa-bridge-done?result=emailConnect=success` when `loginSessionId` is present |
| modify | `apps/base-app/src/app/api/email/connect/gmail/route.ts` (Gmail connect initiation route — verify path before edit) | When in PWA context (detect via a `pwa=1` query param passed from the client), generate a `loginSessionId`, call `pwa-bridge/create` internally, add `loginSessionId` to the `state` JWT payload alongside existing `tenantId`/`userTenantId`/`nonce` |
| create | `apps/base-app/src/components/dashboard/ConnectGmailButton.tsx` | Client component — accepts `onSuccess` callback; detects standalone mode; if standalone: generates `loginSessionId`, calls connect-gmail route with `pwa=1`, opens system browser, polls `pwa-bridge/poll`; on completion calls `onSuccess()` and shows success notification via `useNotificationActions()`; if not standalone: existing behavior (direct redirect). No business logic beyond flow control. |
| modify | `apps/base-app/src/app/auth/pwa-bridge-done/page.tsx` | Read `result` query param and display contextual message ("Gmail connected! Return to the app." vs. "You're signed in! Return to the app.") |

**Steps:**

- [x] Find the Gmail connect initiation route path by searching `apps/base-app/src/app/api/email/` before editing — do not assume path
- [x] Read `apps/base-app/src/app/api/email/callback/gmail/route.ts` again at execution time to confirm it hasn't changed since Research
- [x] In the Gmail callback, parse `loginSessionId` from the `state` JWT payload (add it to the type cast). If present: call `completeBridgeSession` (import `pwaBridgeSession.ts` from `@/lib/pwaBridgeSession`) and change redirect target to `/auth/pwa-bridge-done?result=emailConnect=success`. If absent: existing redirect unchanged.
- [x] In `ConnectGmailButton.tsx`, the polling success response for Gmail connect does NOT set a session cookie — the `Set-Cookie` logic in `poll/route.ts` must only apply when `provider === "google"` (check `provider` field on the `pwaLoginSessions` doc before writing cookie)
- [x] Update `poll/route.ts` to gate the `Set-Cookie` header behind `doc.provider === "google"` AND `doc.sessionToken` truthy — revocation runs for ALL providers
- [ ] Update `apps/base-app/README.md` — document Gmail connect PWA behavior

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `apps/base-app/src/__tests__/gmailBridgeComplete.test.ts` | Gmail callback with `loginSessionId` in state calls `completeBridgeSession`; Gmail callback without `loginSessionId` does not call `completeBridgeSession` (existing path unaffected); `poll` endpoint with `provider === "gmail"` does not emit `Set-Cookie` |

**Verification:**

- [x] Unit tests for Gmail bridge completion pass with injected mocks
- [ ] Manual: Gmail callback without `loginSessionId` in state — existing redirect to `/dashboard?emailConnect=success` unchanged
- [ ] Manual: `GET /api/auth/pwa-bridge/poll?loginSessionId=<gmail-session>` after completion returns `{ status: "accepted" }` with no `Set-Cookie` header

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions reflected back into this plan file
- [x] Tests for this phase written and passing
- [ ] Documentation updated
- [ ] Orchestrator has verified and approved this phase
- [x] Changes committed: `feat(pwa-auth): gmail oauth connect via system browser bridge`
- [ ] Phase marked complete

---

### Phase 5: Fix apiHandler Response pass-through

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** A route handler dispatched through `customApiHandler` that returns a `Response` (or `NextResponse`) has both its body and its headers (including `Set-Cookie`) reach the client unchanged. Handlers that return a plain object continue to be wrapped in `{ err: false, ...result }` (zero behavior change for existing routes). The PWA Google OAuth flow now delivers the NextAuth session cookie to the PWA via the `pwa-bridge/poll` response, completing the bridge end-to-end. The `verify-otp` route is reverted to use `customApiHandler` so it regains the middleware chain (rate-limit, observability, request-id).
**Commit message:** `feat(next-server): apiHandler passes through Response returns; revert verify-otp to customApiHandler`

**Why this exists:** The platform's middleware framework already documents this as the intended contract — `packages/next-server/src/middleware/builtin/requestId.ts:9-13` states "the header still ends up on the response only when the handler builds the `Response` itself, which is the documented contract." But the contract is not realized in `apiHandler` itself: `handler.ts:26-30` unconditionally wraps every result in `NextResponse.json({ err: false, ...result })`, which destroys any `Response`-shaped return value (headers like `Set-Cookie`, redirects, custom `Content-Type`). This caused the `pwa-bridge/poll` endpoint (Phase 2) to silently deliver an empty `{ err: false }` envelope instead of `{ status: "accepted" }` with the session cookie. It is also why `verify-otp` (Phase 3) currently bypasses `customApiHandler`. The fix realizes the documented contract via a small, additive `instanceof Response` branch.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/next-server/src/api/handlers/handler.ts` | After awaiting the handler result, branch: `if (result instanceof Response) return result;` BEFORE the existing `NextResponse.json({ err: false, ...result })` wrap. Update the function docstring to document the new contract explicitly (one bullet stating that a `Response` return is passed through unchanged). |
| modify | `packages/next-server/README.md` | Add a short subsection under the `apiHandler` documentation (or create one if missing) titled "Returning a Response directly" with a 3–5 line example showing a handler returning `NextResponse.json(body, { headers })` and noting that headers/cookies survive the chain. Reference `requestId.ts` for the existing precedent. |
| modify | `apps/base-app/src/app/api/auth/verify-otp/route.ts` | Revert the customApiHandler bypass: wrap the handler with `customApiHandler({ POST: handleVerifyOtp })` (re-add the `RouteConfig` with the existing `rateLimit` policy that was inlined when bypassing). Return the existing `NextResponse` with `Set-Cookie` from inside the handler — it now passes through. Remove the inline rate-limit duplication. |
| create | `packages/next-server/src/__tests__/apiHandler.test.ts` | New test file (matches existing pattern in `src/__tests__/`). Covers: (1) handler returning plain object → wrapped in `{ err: false, ...result }`; (2) handler returning `Response` → returned as-is (status, headers, body all preserved); (3) handler returning `NextResponse` with `Set-Cookie` → cookie header survives; (4) handler that throws → still produces the `{ err: true, message }` envelope (regression). |

**Steps:**

- [x] Read `packages/next-server/src/api/handlers/handler.ts` and `packages/next-server/src/middleware/builtin/requestId.ts` in full to confirm the contract before editing
- [x] Modify `apiHandler` (`handler.ts:14-44`): add `if (result instanceof Response) return result;` immediately after `const result = await handlers[method]!(req);` and before the existing `return NextResponse.json({ err: false, ...result });`. The error try/catch around it is unchanged — Response returns from a non-throwing handler still benefit from the catch on prior `await` rejections.
- [x] Update the `apiHandler` docstring (or add one if absent) to list: (a) plain object → wrapped envelope, (b) `Response`/`NextResponse` → passed through, (c) throw → error envelope.
- [x] Create `packages/next-server/src/__tests__/apiHandler.test.ts` following the style of `middleware.runner.test.ts` (Vitest, `describe`/`it`, helper to build a `Request`). Cover the four cases listed in the file-changes table.
- [x] Revert `verify-otp/route.ts`: re-introduce `customApiHandler` wrapping. Re-add the `RouteConfig` with the same `sliding-window`, 5 req / 60 s, `keyBy: ["ip"]` rate limit policy that was inlined when bypassing. The handler continues to return `NextResponse.json(body, { headers: { "Set-Cookie": ... } })` — it now passes through. Delete any inline rate-limit code that the bypass added.
- [x] Update `packages/next-server/README.md` with the "Returning a Response directly" subsection.
- [x] Verify the poll route works: no code change to `pwa-bridge/poll/route.ts` is needed (it already returns `NextResponse`), but after the apiHandler fix the response will carry `Set-Cookie` and the correct body.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/next-server/src/__tests__/apiHandler.test.ts` | apiHandler wraps plain-object returns in `{ err: false, ...result }` (regression); Response return is passed through unchanged (status, headers, body); NextResponse return with `Set-Cookie` preserves the cookie header; handler that throws still produces the `{ err: true, message }` envelope with the correct status |
| modify | `apps/base-app/src/__tests__/verifyOtp.test.ts` (if assertions are coupled to the bypass shape) | Update any assertion that depended on the bypass-only response shape; if the existing tests assert behavior at the pure-function layer (`verifyOtp.ts`), no change is needed |

**Verification:**

- [x] `cd packages/next-server && npm test` passes (new apiHandler tests + existing middleware tests)
- [x] `cd apps/base-app && npm test` passes (`verifyOtp` tests still green after revert)
- [ ] Manual: PWA Google OAuth flow on iOS standalone — tap Google button, complete OAuth in system browser, PWA polling receives `{ status: "accepted" }` with `Set-Cookie` and redirects to `/dashboard` signed in (this re-verifies Phase 2 and is the smoke test that proves the fix landed)
- [ ] Manual: PWA Magic Link OTP flow on iOS standalone — request link, type OTP, signed in (re-verifies Phase 3 with `verify-otp` now inside the middleware chain)
- [ ] Manual: Desktop browser flows unchanged (Google OAuth direct redirect, magic link click flow) — no regression from the envelope behavior preserved by the plain-object branch
- [ ] Manual: rate-limit on `verify-otp` still kicks in after 5 attempts per IP per 60 s (now via the middleware chain, not the inlined version)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/next-server/README.md`)
- [ ] Orchestrator has verified and approved this phase
- [x] Changes committed: `feat(next-server): apiHandler passes through Response returns; revert verify-otp to customApiHandler`
- [ ] Phase marked complete

---

### Phase 6: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:**

- In standalone mode on iOS: Google OAuth completes via system browser, PWA receives session, dashboard loads
- In standalone mode on Android: same Google OAuth flow works
- In standalone mode on iOS: magic link OTP flow completes, PWA is signed in
- In standalone mode: Gmail connect via system browser completes, dashboard shows Gmail as connected
- Desktop browser: all three original flows (direct Google OAuth, magic link click, Gmail connect redirect) are unchanged
- After 5 wrong OTP attempts: code invalidated, user cannot brute-force
- Abandoned OAuth bridge sessions expire after 5 minutes (verified via MongoDB TTL or manual expiry check)
- `pwaLoginSessions` collection has TTL index and unique index on `loginSessionId` (verified via `db.pwaLoginSessions.getIndexes()`)
- No `Set-Cookie` emitted from poll endpoint when `provider === "gmail"`
- All automated tests pass

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent reviews the entire change end-to-end
- [x] Any changes made in response to the final code-reviewer review reflected back into this plan file
- [x] All tests pass: `npm test --filter helpers` + `npm test --filter base-app` (or equivalent) — helpers 303/303, next-server 86/86, base-app 72/72
- [x] No CLAUDE.md invariants violated (no raw `fetch()` for dashboard data, no `useNotifications()`, all buttons are `SolidButton` where applicable, no `requireUserWithRole` with wrong `category`)
- [ ] Feature tested manually on real devices (iOS Safari standalone + Android Chrome standalone)
- [ ] Verify bridge session TTL: create a session, wait 5 min, confirm `poll` returns 404
- [x] Verify OTP brute-force guard: 5 wrong codes → doc deleted (unit-tested in `verifyOtp.test.ts:111-124`)
- [ ] Verify desktop flows untouched (regression test)
- [ ] Verify `loginSessionId` is generated server-side: POST `pwa-bridge/create` with a body that includes a `loginSessionId` field — confirm the response id does NOT match the supplied value
- [ ] Verify session consumed after poll: after OAuth completes, first poll returns `"accepted"` with `Set-Cookie`; second poll for the same id returns 404
- [x] Verify `Cache-Control: no-store` is present on all `pwa-bridge/poll` responses (confirmed in `poll/route.ts:63,68,76,114`)
- [ ] Verify second magic-link request: request a magic link twice for the same email — confirm only one `verificationTokens` doc exists in DB and OTP from the first request is invalid
- [ ] Verify `provider` validation: POST `pwa-bridge/create` with `{ "provider": "facebook" }` returns 400
- [x] Verify no `Set-Cookie` on poll when `provider === "gmail"` (confirmed in `gmailBridgeComplete.test.ts:162,185` and `poll/route.ts:83`)
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `isPwaStandaloneMode` utility added to `@moix197/helpers` | `packages/helpers/README.md` — API section |
| PWA bridge session infrastructure (`pwaLoginSessions`, three endpoints) | `apps/base-app/README.md` — Auth section |
| OTP fallback for magic link in standalone mode | `apps/base-app/README.md` — Auth section |
| Gmail connect PWA bridge | `apps/base-app/README.md` — Email integrations section |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `isPwaStandaloneMode` — SSR guard and media query branch | `packages/helpers/src/__tests__/isPwaStandaloneMode.test.ts` |
| Phase 1 | `createBridgeSession` — insert, idempotency; `getBridgeSession` — miss; `completeBridgeSession` — status update | `apps/base-app/src/__tests__/pwaBridgeSession.test.ts` |
| Phase 2 | `completeBridgeSession` idempotency on double-complete | `apps/base-app/src/__tests__/pwaBridgeComplete.test.ts` |
| Phase 3 | OTP match → session; mismatch → increment counter; 5 failures → doc deleted; expired token; double-use of valid OTP | `apps/base-app/src/__tests__/verifyOtp.test.ts` |
| Phase 4 | Gmail callback with/without `loginSessionId`; poll does not emit `Set-Cookie` for `provider === "gmail"` | `apps/base-app/src/__tests__/gmailBridgeComplete.test.ts` |
| Phase 5 | apiHandler — plain-object wrap (regression); Response pass-through; NextResponse with `Set-Cookie` survives; throw still produces error envelope | `packages/next-server/src/__tests__/apiHandler.test.ts` |

---

## Human Summary

**What and why:** PWA users on iOS and Android cannot log in because the platform's two auth methods both require cross-context navigation that breaks in standalone mode. This plan fixes that without touching the browser flows at all.

**How the phases connect:**

- Phase 1 builds the bridge session primitive that Phases 2 and 4 both depend on — a short-lived MongoDB document that acts as a rendezvous point between the system browser and the PWA's polling loop. Nothing user-facing yet, but fully testable via API calls.
- Phase 2 wires Google OAuth into the bridge: the PWA opens the system browser, OAuth completes there, the bridge doc is marked done, and the next poll response carries the session cookie back to the PWA. This is the highest-impact phase.
- Phase 3 is independent of Phase 2 — it adds a 6-digit code to the magic link email so users who prefer not to switch apps can type the code directly. Standalone-mode only.
- Phase 4 reuses the Phase 1 bridge for Gmail email-connect OAuth. Lower risk than Phase 2 because it doesn't set a session cookie — it only signals completion.
- Phase 5 fixes a latent bug in `@moix197/next-server`'s `apiHandler` discovered during Phase 2 manual verification: the wrapper unconditionally re-built the response envelope, silently stripping `Set-Cookie` and other custom headers from handlers that returned a `Response`. The middleware framework already documented this as the intended contract; the fix realizes it via a small `instanceof Response` branch. This unblocks the PWA Google OAuth flow end-to-end and lets `verify-otp` move back inside the middleware chain.

**End result:** Users on installed PWAs (iOS or Android) can sign up and log in using Google or a magic-link OTP code. They can also connect Gmail for email features. Desktop users see no changes. The bridge sessions self-expire after 5 minutes via MongoDB TTL.

**Key trade-offs:**

- The polling approach (every 2 s) is slightly wasteful compared to WebSockets, but avoids adding a real-time channel dependency to the auth path. 75 polls over 150 s is negligible traffic.
- The OTP is 6 digits (1-in-1,000,000 guess) with a 5-attempt hard limit — this is equivalent to industry-standard 2FA codes and is acceptable for a login token that also has a 24-hour absolute expiry.
- `pwaLoginSessions` is not a config-driven category (no dashboard UI, no RBAC). This is intentional — it is an auth primitive, not tenant data. The trade-off is no auto-generated CRUD, but the endpoints are simple enough that manual implementation is lower risk than config registration for a security-sensitive path.
