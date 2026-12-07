# @moix197/auth

Authentication package for the web_template monorepo. Wraps [next-auth v5 (Auth.js)](https://authjs.dev) and exposes a small, app-facing API so that the rest of the codebase never imports from `next-auth/*` directly. This decoupling means future auth-library changes only touch this package.

## Overview

- **JWT session strategy** (no database adapter).
- **Providers**: Google OAuth + Credentials-based magic link (`email-login`).
- **Multi-tenant RBAC**: `requireUserWithRole` enforces system-role, tenant-role, and permission-level checks driven by the industry role registry in `config.ts`.
- **Edge-safe middleware**: a separate `auth.config.ts` (no providers) is used by the Next.js middleware so Edge Runtime never touches mongoose or provider env vars.
- **Scope-based field permissions**: `allowedFieldsForAction` / `getFieldWhitelist` support both array and scope-based `fieldPermissions` from the role registry.

### Architecture boundary

After the v5 migration, `next-auth/*` imports are confined to these files only:

- `src/server/token.ts` — wraps `next-auth/jwt.getToken`
- `src/server/createAuth.ts` — `NextAuth()` call
- `src/server/buildAuthOptions.ts` — provider + callback definitions
- `src/server/auth.config.ts` — edge-safe middleware config
- `src/middleware.ts` — `NextAuth(authConfig).auth` export
- `src/providers/AuthProvider.tsx` — `SessionProvider`
- `src/providers/UserSessionContext.tsx` — `useSession`
- `src/client/auth.ts` — wraps `next-auth/react.signIn` / `signOut`

Everything else in the monorepo must import from `@moix197/auth` (never from `next-auth/*`).

## Environment variables

- `NEXTAUTH_SECRET` — required. JWT signing secret. Auth.js v5 reads this as fallback for its native `AUTH_SECRET`, so no rename needed.
- `NEXTAUTH_URL` — required in production. Auth.js v5 reads this as fallback for `AUTH_URL`.
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` — required for Google OAuth.
- `AUTH_SESSION_MAX_AGE_SECONDS` — optional, default `604800` (7 days). Session/JWT lifetime; also used by the edge middleware config and `/api/auth/verify-otp`.
- `AUTH_ROLE_REFRESH_SECONDS` — optional, default `300`. The `jwt` callback re-reads `users.role` once the cached role is older than this (`token.roleCheckedAt`), so bans/demotions reach the cookie on the next session refresh without a DB hit per request. API routes decode the cookie directly (`getAuthToken`), so a client that never refreshes its session keeps the old role until `AUTH_SESSION_MAX_AGE_SECONDS`.
- `MAGIC_LINK_TTL_MINUTES` — optional, default `30`. Magic-link (and OTP) lifetime.

## Cookie names

Auth.js v5 uses **`authjs.session-token`** (dev, HTTP) and **`__Secure-authjs.session-token`** (prod, HTTPS). Any code that reads the cookie header directly (e.g. the Socket.io server in `@moix197/realtime-server`) must use these names.

---

## API / Available Methods & Components

### Server-side

#### `createAuth({ basicModels, findOrCreateDocument, env })`
Builds the full Auth.js handler set. Consumed by `apps/base-app/src/app/api/auth/[...nextauth]/route.ts`.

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

#### Session policy (`src/server/sessionPolicy.ts`)
- `resolveSessionMaxAgeSeconds(raw?)` / `resolveRoleRefreshSeconds(raw?)` — parse the env values above (positive integers, else defaults).
- `refreshTokenRole(token, usersModel, refreshSeconds, now?)` — returns the token unchanged while fresh; otherwise re-reads `role` by `account` (deleted user → `role: null`). On a DB error it keeps the token and retries next time.

#### `resolveAuthRedirect(url, baseUrl)` (`src/server/redirect.ts`)
Shared NextAuth `redirect` callback (route handler + edge config): safe relative paths (`isSafeRelativePath`) and same-origin absolute URLs pass, everything else goes to `/dashboard`.

#### `resolveMagicLinkTtlMs(raw?)` (`src/server/magicLinkToken.ts`)
Magic-link lifetime from `MAGIC_LINK_TTL_MINUTES` (default 30 min). `authorizeMagicLink(credentials, model, now?, ttlMs?)` uses it by default.

#### `requireUserWithRole(params)`
Canonical auth guard used by API routes. Validates the JWT, resolves system + tenant roles, checks `requiredPermissions`, and returns `{ userToken, userTenant, roles, enforced }`. Throws on any failure.

Key params:
- `req: Request`
- `allowedSystemRoles?`, `allowedTenantRoles?`, `requiredPermissions?`
- `category: string` — **always `"userTenants"`**
- `data?: { tenantId?: string }`
- `models`, `populate`, `checkIfItemExistsOnDb`
- `secret?` — defaults to `config.secret`

#### `authMiddleware`
The `MiddlewareModule<AuthConfig>` consumed by the API middleware framework in `@moix197/next-server`. Wraps `requireUserWithRole` so routes opt into auth declaratively via `routeConfig.auth` instead of inline calls. Hardcodes `category: "userTenants"` and defaults `populate: { path: "tenantId" }` per the CLAUDE.md invariants; reads `secret` / `models` from the per-route `AuthConfig` so this package never touches `process.env` or `basicModels` directly (the host app's `customApiHandler` injects both).

Projects `userToken`, `userTenant`, `roles`, `tenantId`, and `userTenantId` onto the per-request `RequestContext` for the route handler and downstream modules to read via `getRequestContext()`. See `packages/next-server/README.md` § "authMiddleware" for the full resolver semantics, the failure path, and the host-app wiring.

#### `getAuthToken({ req, secret? })`
Internal wrapper around `next-auth/jwt.getToken`. Automatically:
- falls back to `AUTH_SECRET` / `NEXTAUTH_SECRET`
- picks the correct cookie-name salt based on HTTP vs HTTPS

Use this anywhere you would have called `getToken` from `next-auth/jwt` directly.

#### `filterConfigsForUser(configs, { userTenant, industry })`
Filters the tenant config tree down to the categories the user's role is allowed to see.

#### `setAuthConfig(config)` / `getAuthConfig()`
Set/read the process-wide auth config (industry role registry, `basicConfigs`, `basicModels`, `checkIfItemExistsOnDb`, `secret`). Must be called once during app bootstrap before any guard runs.

### Client-side

#### `<AuthProvider>`
Wraps the app with next-auth's `SessionProvider` (configured with `refetchOnWindowFocus: false`, `refetchInterval: 0`).

#### `<UserSessionDataContainer>` + `UserSessionDataContext`
Exposes `{ session, isLoading, update }` to the component tree via React context.

#### `<LogInButton callbackUrl?>` / `<LogOutButton>`
Pre-styled Google sign-in and sign-out buttons built on `SolidButton`.

#### `credentialSignIn({ email, token, callbackUrl, redirect? })`
Magic-link sign-in wrapper. Calls `signIn("email-login", …)` under the hood. Returns Auth.js's `{ ok, error, status, url }` shape.

#### `googleSignIn(callbackUrl?)`
Google OAuth sign-in wrapper.

#### `authSignOut()`
Sign-out wrapper.

### Middleware

`packages/web_auth/src/middleware.ts` exports the v5 `auth` middleware built from the edge-safe `authConfig`. `apps/base-app/src/middleware.ts` re-exports it and sets the matcher (`/dashboard/:path*`).

The `authorized` callback simply checks `!!auth?.user` — unauthenticated requests to matched routes are redirected to `/login`.

---

## i18n / Localization

`@moix197/web_auth` depends on `@moix197/i18n`. The `Buttons` component (`GoogleSignInButton`, `LogoutButton`) uses `useLocale()` to render button labels in the active locale via `uiStrings.auth.*`:

```tsx
import { uiStrings, useLocale } from "@moix197/i18n";

const { locale } = useLocale();
uiStrings.auth.signInWithGoogle[locale]  // "Sign in with Google" / "Iniciar sesión con Google"
uiStrings.auth.logOut[locale]            // "Log out" / "Cerrar sesión"
```

- `useLocale()` must only be called inside Client Components (`'use client'` directive required).
- The locale context is provided by `LocaleProvider` from `@moix197/i18n`, mounted in `apps/base-app/src/app/dashboard/layout.tsx`.
