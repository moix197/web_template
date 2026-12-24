# @moix197/auth

Authentication package for the web_template monorepo. Wraps [next-auth v5 (Auth.js)](https://authjs.dev) and exposes a small, app-facing API so that the rest of the codebase never imports from `next-auth/*` directly. This decoupling means future auth-library changes only touch this package.

## Overview

- **JWT session strategy** (no database adapter).
- **Providers**: Google OAuth + Credentials-based magic link (`email-login`).
- **Multi-tenant RBAC**: `requireUserWithRole` enforces system-role, tenant-role, and permission-level checks driven by the industry role registry in `config.ts`.
- **Lightweight proxy config**: a separate `auth.config.ts` (no providers) is used by the Next.js proxy (Node.js runtime) so it never touches mongoose or provider env vars.
- **Scope-based field permissions**: `allowedFieldsForAction` / `getFieldWhitelist` support both array and scope-based `fieldPermissions` from the role registry.

### Architecture boundary

After the v5 migration, `next-auth/*` imports are confined to these files only:

- `src/server/token.ts` — wraps `next-auth/jwt.getToken`
- `src/server/createAuth.ts` — `NextAuth()` call
- `src/server/buildAuthOptions.ts` — provider + callback definitions
- `src/server/auth.config.ts` — proxy (middleware) config, Node.js runtime
- `src/middleware.ts` — `NextAuth(authConfig).auth` export
- `src/providers/AuthProvider.tsx` — `SessionProvider`
- `src/providers/UserSessionContext.tsx` — `useSession`
- `src/client/auth.ts` — wraps `next-auth/react.signIn` / `signOut`

Everything else in the monorepo must import from `@moix197/auth` (never from `next-auth/*`).

## Environment variables

- Session secret (Auth.js JWE) — resolved by `getSessionSecret()` (`@moix197/helpers/src/server/appSecrets`) in this order: `AUTH_SECRET`, then `NEXTAUTH_SECRET`, then derived from `APP_SECRET` (HKDF label `auth-session`). An explicit value is used verbatim; an empty or whitespace-only one counts as unset. Every session read site uses the same order: the Auth.js route handler and proxy configs (`buildAuthOptions`, `authConfig` pass an explicit `secret`; `undefined` keeps Auth.js's missing-secret error), `getAuthToken` / `encodeSessionToken`, `setupAuth`, `customApiHandler`, `/api/auth/verify-otp` and the inline `requireUserWithRole` routes. Existing deployments keep their `AUTH_SECRET` / `NEXTAUTH_SECRET`; never change `APP_SECRET` on a live deployment (sessions are lost).
- `NEXTAUTH_URL` — required in production. Auth.js v5 reads this as fallback for `AUTH_URL`.
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` — required for Google OAuth.
- `AUTH_SESSION_MAX_AGE_SECONDS` — optional, default `604800` (7 days). Session/JWT lifetime; also used by the proxy (middleware) config and `/api/auth/verify-otp`.
- `AUTH_ROLE_REFRESH_SECONDS` — optional, default `300`. Only affects the client-visible session: the `jwt` callback re-reads `users.role` once the cached role is older than this (`token.roleCheckedAt`), so UI that reads `session.user.role` catches up. Authorization never uses the cached role: see "Per-request session verification" below.
- `MAGIC_LINK_TTL_MINUTES` — optional, default `30`. Magic-link (and OTP) lifetime.

## Cookie names

Auth.js v5 uses **`authjs.session-token`** (dev, HTTP) and **`__Secure-authjs.session-token`** (prod, HTTPS). Any code that reads the cookie header directly (e.g. the Socket.io server in `@moix197/realtime-server`) must use these names.

---

## API / Available Methods & Components

### Server-side

#### `createAuth({ basicModels, userAccounts, env })`
Builds the full Auth.js handler set. Consumed by `apps/base-app/src/app/api/auth/[...nextauth]/route.ts`.

`userAccounts: UserAccountResolver` (`{ findByEmail(email), findOrCreateByEmail(email, defaults) }`, exported from `src/server/buildAuthOptions.ts`) is how the `signIn` callback (magic link, Google) and the `jwt` callback find users by email. base-app passes `authUserAccounts` (`src/lib/userAccounts.ts`): normalised exact match, then one case-insensitive legacy match (rewritten lowercase), several matches throw and `signIn` returns `false`.

Returns:
```ts
{
  handlers: { GET, POST },   // Next.js route handlers
  auth,                      // server-side session getter
  signIn,                    // server-side signIn
  signOut,                   // server-side signOut
  authOptions,               // the NextAuthConfig object
}
```

#### Per-request session verification (`src/server/sessionUser.ts`)
The JWT only proves a past sign-in. Every server path that grants access re-reads the user from `users` **on every request** (one lookup by `_id` = `token.id`, default unique index; no cache), so bans, demotions and deletions apply on the next request:
- `verifySessionUser({ token, models?, checkIfItemExistsOnDb? })` — rejects (generic `"You need to be logged in to perform this action."`) when there is no token / no ObjectId `token.id`, the user no longer exists, `users.role === "banned"`, or the lookup throws (fail closed). Returns the token with `role` replaced by the **current** `users.role`. The no-token / deleted / banned cases throw `SessionRejectedError` (a branded next-server public HTTP error: `Symbol.for("@moix197/next-server/publicHttpError")`, `expose`, `statusCode: 401`, `code: "session_invalid"`, `translationKey: "errors.sessionInvalid"`), which `apiHandler` answers as **401 `{ err: true, message, code: "session_invalid" }`** so the client signs out. A lookup failure throws a plain `Error` (500, no code) so a DB outage never signs users out.
- `ForbiddenError` (`src/server/forbiddenError.ts`, exported) — thrown by `requireUserWithRole` and `requireDeletePermission` when a signed-in user lacks the required system role, workspace role, permission or delete permission, and by `requireUserWithRole` for somebody without an active membership of the workspace. That last answer is the same for a workspace that does not exist, a stranger and a paused, banned or removed member, so it does not tell which. Same brand as `SessionRejectedError` (`src/server/publicHttpErrorBrand.ts`), `expose`, `statusCode: 403`, `code: "forbidden"`, an optional second argument `translationKey` (`uiStrings`): `apiHandler` answers **403 `{ err: true, message, code: "forbidden" }`** in the person's language, or with the English message unchanged when there is no key. A 403 never matches `isSessionInvalidResponse`, so it never signs the user out. A lookup that fails, a missing industry and misconfiguration stay plain `Error` (500).
- `getVerifiedSessionUser({ req, secret?, models?, checkIfItemExistsOnDb? })` — `getAuthToken` + `verifySessionUser`. Use it (or `requireUserWithRole`) wherever a route trusts the session identity; never `getAuthToken` alone. Defaults come from `setAuthConfig`.
- `isBannedSystemRole(role)` — the single ban rule, also used by the `signIn` callback and `/api/auth/verify-otp` so banned users cannot mint a new session.

Call-site rules: API routes use `routeConfig.auth` / `requireUserWithRole` (which calls `getVerifiedSessionUser`); non-guard routes (e.g. `/api/auth/pwa-bridge/complete` and `/context`) call `getVerifiedSessionUser` directly. The proxy middleware (`authorized` callback, base-app `proxy.ts`) does not query Mongo and is only a coarse redirect gate; it returns no data. Open Socket.io connections are authorized at handshake (via the guarded `/api/getUserTenantForSocket`) and are dropped on membership change or user deletion by the `disconnectRealtimeUser` hook (realtime server `POST /disconnect`), and after a system ban by the periodic re-check.

#### Session policy (`src/server/sessionPolicy.ts`)
- `resolveSessionMaxAgeSeconds(raw?)` / `resolveRoleRefreshSeconds(raw?)` — parse the env values above (positive integers, else defaults).
- `refreshTokenRole(token, usersModel, refreshSeconds, now?)` — keeps `session.user.role` (UI only) in sync: returns the token unchanged while fresh; otherwise re-reads `role` from the same `users` record the guard reads (by `_id` = `token.id`; deleted user or id-less token → `role: null`). On a DB error it keeps the token and retries next time.

#### `resolveAuthRedirect(url, baseUrl)` (`src/server/redirect.ts`)
Shared NextAuth `redirect` callback (route handler + proxy config): safe relative paths (`isSafeRelativePath`) and same-origin absolute URLs pass, everything else goes to `/dashboard`.

#### `resolveMagicLinkTtlMs(raw?)` (`src/server/magicLinkToken.ts`)
Magic-link lifetime from `MAGIC_LINK_TTL_MINUTES` (default 30 min). `authorizeMagicLink(credentials, model, now?, ttlMs?)` uses it by default; on success it consumes the token (`deleteOne`) and then revokes the email's other pending tokens (`model.deleteMany({ identifier })`, best effort: a failure is logged and sign-in proceeds).

#### Realtime session re-check (`src/server/realtimeSessions.ts`, deep import)
Backs `POST /api/realtime/sessions` (base-app), called by the realtime server's periodic re-check (Docker mode).
- `isRealtimeServerAuthorized(header, secret)` — constant-time `x-ws-secret` check; `false` when `WS_SECRET` is unset or shorter than 32 chars.
- `parseRealtimeSessionBatch(body)` — `{ sessions: [{ userId, userTenantId, tenantId }] }`, 1..`MAX_REALTIME_SESSION_BATCH` (100) entries, every id an ObjectId string; else `null`.
- `isRealtimeSessionAdmissible({ user, membership, tenantExists })` — the one realtime admission rule, applied by both the socket handshake (`/api/getUserTenantForSocket`) and the re-check: user exists and is not `banned`, system role in `REALTIME_SYSTEM_ROLES`, membership `active` with a tenant role in `realtimeTenantRoles()` (every registry role that holds at least one permission), tenant exists. `realtimeAdmissionFromAuth({ userToken, userTenant })` builds its input from a guard result; the handshake route's `systemRoles` / `tenantRolesFrom` are the same two lists.
- `findInvalidRealtimeSessions(sessions, { models, getDataFromDb })` — the `userTenantId`s to disconnect: no `active` membership with that `_id` + `userId` + `tenantId` (query always filtered by `tenantId` and `status`), or `isRealtimeSessionAdmissible` false (deleted/banned user, refused system or tenant role, tenant missing). 3 batched `$in` queries; throws on DB failure (route answers 503 = no verdict).

#### `requireUserWithRole(params)`
Canonical auth guard used by API routes. On every request: decodes the JWT and verifies the user against `users` (`getVerifiedSessionUser`: exists, not banned, fail closed), gates `allowedSystemRoles` on the **current** `users.role` (also returned as `userToken.role` / `roles.systemRole`), looks up the membership (`userTenants` with `tenantId` + `userId` + `status: "active"`, so paused/banned memberships stop working immediately), checks `requiredPermissions`, and returns `{ userToken, userTenant, roles, enforced }`. Throws on any failure. DB cost: 1 `users` lookup by `_id` always, plus 1 `userTenants` lookup when tenant roles or permissions are checked.

Key params:
- `req: Request`
- `allowedSystemRoles?`, `allowedTenantRoles?`, `requiredPermissions?`
- `category: string` — **always `"userTenants"`**
- `data?: { tenantId?: string }` — pass it only together with `allowedTenantRoles` or `requiredPermissions`. A `tenantId` with neither throws a misconfiguration error: nothing would check the membership, so the call would only look tenant-scoped. Operator routes use `requireSystemOwner` (base-app `lib/billingAdmin.ts`), which checks an owner membership of the SYSTEM tenant.
- `scopedGrantCovers?` — a role may hold a permission only under some parents (`fieldPermissions.comments.read = { tasks: ["*"] }`). That passes for exactly `comments:read` on a `read` action. List another required permission here only when the route checks the parent item itself (upload does)
- `models`, `populate`, `checkIfItemExistsOnDb`
- `secret?` — defaults to `config.secret`

#### Permission matching (`hasAll` / `hasAny` / `hasAnyPerm`, `allowedFieldsForAction`)
Wildcards grant only from the **held** side: a role holding `"*"`, `"plans:*"` or `"*:read"` satisfies `plans:read`; a *required* `"*"` is a literal that only a held `"*"` satisfies. Every segment is compared (`plans.fields:name:read` ≠ `plans.fields:name:update`). `allowedFieldsForAction` returns no fields unless the role holds `cat:action` (via any held wildcard) or a registry `fieldPermissions[cat][action]` whitelist; a whitelist grants its own fields and also caps a category grant. `/api/getBulkData` relies on this as its only per-category gate (`allowed: false` per denied category). A missing or malformed form (e.g. `forms.create: []`) yields no fields instead of throwing. `isParentScopedGrant(industry, role, category, action)` reports whether the role's `fieldPermissions[category][action]` is parent-scoped (object keyed by parent category); such reads must name and verify a concrete parent item. Client-supplied `parentCategory` is matched against own keys only (`__proto__` / `constructor` grant nothing).

`userTenants:readOwn` (`OWN_MEMBERSHIP_PERMISSION`) lets a role read its own membership, which the dashboard needs to open, and no other member. It does not satisfy `userTenants:read`. Only `/api/getData` and `/api/getBulkData` honour it: they ask `readsOnlyOwnMembership(permissions)` and pin the query to the caller's own row.

#### `authMiddleware`
The `MiddlewareModule<AuthConfig>` consumed by the API middleware framework in `@moix197/next-server`. Wraps `requireUserWithRole` so routes opt into auth declaratively via `routeConfig.auth` instead of inline calls. Hardcodes `category: "userTenants"` and defaults `populate: { path: "tenantId" }` per the CLAUDE.md invariants; reads `secret` / `models` from the per-route `AuthConfig` so this package never touches `process.env` or `basicModels` directly (the host app's `customApiHandler` injects both).

Projects `userToken`, `userTenant`, `roles`, `tenantId`, and `userTenantId` onto the per-request `RequestContext` for the route handler and downstream modules to read via `getRequestContext()`. See `packages/next-server/README.md` § "authMiddleware" for the full resolver semantics, the failure path, and the host-app wiring.

#### `encodeSessionToken({ token, secureCookie, maxAgeSeconds, secret? })`
`secret` defaults to `getSessionSecret()`; throws when none resolves. Mints a NEW Auth.js session cookie value (`{ name, value }`, salt = cookie name) that `getAuthToken` / Auth.js read back. For sessions issued outside the Auth.js callbacks (the PWA bridge `poll` route mints one for the app from the claims of a sign-in made inside the bridge); never copy another browser's cookie. `resolveSessionMaxAgeSeconds` is exported from the package root for its `maxAgeSeconds`.

#### JWT `authTime` claim
The `jwt` callback stamps `token.authTime` (ms epoch) at interactive sign-in only; refreshes keep it (unlike `iat`). Used to require a sign-in made after a given moment (PWA bridge: after the bridge was created). Sessions issued before this claim existed have none and are treated as not fresh.

#### `usesSecureSessionCookie(requestUrl)`
True when Auth.js uses the `__Secure-authjs.session-token` cookie: the protocol of `AUTH_URL ?? NEXTAUTH_URL` (when non-empty), else of the request URL, is `https:` (same rule as next-auth v5; `NODE_ENV` is ignored). Pass it as `secureCookie` wherever a session cookie is minted outside Auth.js (`/api/auth/verify-otp`, PWA bridge `poll`).

#### `getAuthToken({ req, secret? })`
Internal wrapper around `next-auth/jwt.getToken`. Automatically:
- falls back to `getSessionSecret()` (`AUTH_SECRET` → `NEXTAUTH_SECRET` → derived from `APP_SECRET`)
- picks the correct cookie-name salt based on HTTP vs HTTPS

Use this anywhere you would have called `getToken` from `next-auth/jwt` directly. It only decodes the cookie: it does **not** check bans, deletions or the current role, so never authorize on it alone; use `getVerifiedSessionUser`.

#### `filterConfigsForUser(configs, { userTenant, industry })`
Filters the tenant config tree down to the categories the user's role is allowed to see.

#### `setAuthConfig(config)` / `getAuthConfig()`
Set/read the process-wide auth config (industry role registry, `basicConfigs`, `basicModels`, `checkIfItemExistsOnDb`, `secret`). Falsy entries are skipped (the current value is kept). `getAuthConfig()` returns the live `AuthConfigState`; `getIndustryRoleRegistry()` (from `config.ts`) returns the registry or throws a `TypeError` if unset. `CategoryConfigRegistry` types `basicConfigs`. Must be called once during app bootstrap before any guard runs.

### Client-side

#### `<AuthProvider>`
Wraps the app with next-auth's `SessionProvider` (configured with `refetchOnWindowFocus: false`, `refetchInterval: 0`). `session?` (`ClientSession`): the session the server already read for this page; without it the browser requests `/api/auth/session`. Opening a page with another user than before makes other open tabs read their session again (`SignedInUserAnnouncer`).

#### `<UserSessionDataContainer>` + `UserSessionDataContext`
Exposes `{ session, isLoading, update }` (`UserSessionContextValue`) to the component tree via React context; the context value is `UserSessionContextValue | null` (`null` outside the container).

#### `useUserSessionData()`
Returns the `UserSessionContextValue`; throws when called outside `<UserSessionDataContainer>`.

#### `<LogInButton callbackUrl?>` / `<LogOutButton>`
Pre-styled Google sign-in and sign-out buttons built on `SolidButton`.

#### `credentialSignIn({ email, token, callbackUrl, redirect? })`
Magic-link sign-in wrapper. Calls `signIn("email-login", …)` under the hood. Returns Auth.js's `{ ok, error, status, url }` shape.

#### `googleSignIn(callbackUrl?)`
Google OAuth sign-in wrapper.

#### `authSignOut()`
Sign-out wrapper.

#### `signOutToLogin()`
Signs out with `redirectTo: buildLoginUrl(current path + query)`, i.e. `/login?callbackUrl=<current page>` so the user returns there after signing in; falls back to `window.location.assign(<same URL>)` if the sign-out request fails.

#### `buildLoginUrl(currentPath)`
`/login?callbackUrl=<encoded path>` when `currentPath` passes `isSafeRelativePath` (`@moix197/helpers`: one leading `/`, no `//`, backslash or control characters) and is not the login page itself; plain `/login` otherwise. The login page re-validates `callbackUrl` with `toSafeRelativePath`, so no open redirect.

#### `<SessionInvalidationListener onSessionInvalid? />`
Client component; mount once inside an authenticated layout (base-app: `components/dashboard/DashboardShell.tsx`). While mounted it registers `onSessionInvalid` (default `signOutToLogin`) with `setSessionInvalidHandler` (`@moix197/base-ui`), so any 401 `session_invalid` response seen by `getCall` / `postCall` (hence `useDashboardData`) signs the user out once per page load. Renders nothing.

### Middleware

`packages/web_auth/src/middleware.ts` exports the v5 `auth` middleware built from `authConfig` (Node.js runtime proxy: the session secret derivation uses `node:crypto`). `apps/base-app/src/proxy.ts` (Next.js proxy) default-exports it and sets `config.matcher` (`/dashboard/:path*`).

The `authorized` callback checks `!!auth?.user` and, when signed in, passes the page its own path and query in the `x-request-path` request header (`REQUEST_PATH_HEADER`, `src/requestPath.ts`), overwriting any value the client sent. Layouts have no other way to read the path; it says what was asked for, never what is allowed. Unauthenticated requests to matched routes are redirected to `/login`. It does not query Mongo, so a banned user with an unexpired cookie still passes this redirect gate; every data-returning handler behind it is DB-verified per request.

---

## i18n / Localization

`@moix197/web_auth` depends on `@moix197/i18n`. The `Buttons` component (`LogInButton`, `LogOutButton`) uses `useLocale()` to render button labels in the active locale via `uiStrings.auth.*`:

```tsx
import { uiStrings, useLocale } from "@moix197/i18n";

const { locale } = useLocale();
uiStrings.auth.signInWithGoogle[locale]  // "Sign in with Google" / "Iniciar sesión con Google"
uiStrings.auth.logOut[locale]            // "Log out" / "Cerrar sesión"
```

- `useLocale()` must only be called inside Client Components (`'use client'` directive required).
- The locale context is provided by `LocaleProvider` from `@moix197/i18n`, mounted in `apps/base-app/src/components/dashboard/DashboardShell.tsx`.

## Types (`src/types.ts`)

Session and membership shapes are defined in `@moix197/helpers/src/types/authTypes` (so `@moix197/next-server` can type `RequestContext` without a cycle) and re-exported here.

- Session: `SessionTokenClaims`, `VerifiedSessionUser<T>` (verified `id`, current `role`), `SessionUser`.
- Membership: `AuthenticatedUserTenant` (what `requireUserWithRole` returns; `tenantId` is the populated `PopulatedTenant`), `UserTenantRecord`.
- RBAC: `RoleTemplate`, `IndustryRoles`, `IndustryRoleRegistry`, `FieldPermissions`, `CategoryAccessConfig`.
- DI: `ItemLookup` (the injected `checkIfItemExistsOnDb`, overloaded by `users` / `userTenants`), `ForwardedModels`.
- `requireUserWithRole` returns `RequireUserResult`; `getIndustryRoleRegistry()` (from `config.ts`) reads the configured registry.
- `src/nextAuthAugmentation.ts` augments the Auth.js `JWT` with our claims (`id`, `role`, `account`, `image`, `roleCheckedAt`).
- `buildAuthOptions` / `createAuth` take `BuildAuthOptionsParams` (`basicModels: AuthModels`, `userAccounts: UserAccountResolver`, `env`).
- `UserSessionDataContext` is typed `UserSessionContextValue | null`; `useUserSessionData()` returns the non-null value.
- Test helper: `src/__tests__/lookupMocks.ts` (`makeItemLookup`, `makeMembership`, `makeUser`).
