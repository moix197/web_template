# next-auth v4 → v5 Migration Plan (with Decoupling)

## Context

**Why**: next-auth v4 (4.24.10) does not support Next.js 16 (`peerDependencies: next@^12.2.5 || ^13 || ^14 || ^15`). Upgrading to next-auth v5 is a prerequisite for the Next.js 16 migration documented in `UPDATE_NEXT_REACT.md`. v5 is the only forward-looking path — v4 will receive no further updates.

**Decoupling goal**: Currently 11 files import directly from `next-auth/*`. The app and even some files in `apps/base-app/` reach into `next-auth/react` and `next-auth/jwt` directly. We will create internal wrappers in `@moix197/auth` so that **no file outside `packages/web_auth/` ever imports from `next-auth/*` directly**. Future auth library changes only touch `packages/web_auth/`.

**Current state**: Next.js 15.5.7, React 19.2.1, next-auth 4.24.10. JWT strategy, no database adapter.

**Target**: `next-auth@5.0.0-beta.25` (latest stable beta, pinned exact).

---

## Security Risks (read before starting)

| Risk | Severity | Mitigation |
|------|----------|------------|
| **JWT encoding changed** — v5 uses different encryption. Existing sessions become unreadable. | HIGH | Accept one-time session invalidation. All users re-login after deploy. |
| **Cookie names changed** — `next-auth.session-token` → `authjs.session-token` | HIGH | Clean break. Users re-login once. |
| **Salt added to JWT** — v5 uses cookie name as salt (v4 used empty salt) | HIGH | Covered by accepting session invalidation. |
| **Middleware misconfiguration** — could expose `/dashboard` to unauthenticated users | MEDIUM | Explicit test: visit `/dashboard` logged out after each phase. |
| **Credentials provider `authorize` signature** — subtle changes could break magic link flow | MEDIUM | Test full magic link flow end-to-end after Phase 3. |
| **Beta package** — API surface could theoretically shift | LOW | Pin exact version. Lock file prevents drift. |

**Rollback**: Entire migration on a single branch. Revert = redeploy v4. Users re-login either way.

**Deploy**: Low-traffic window. Users re-login once.

---

## Phase 0: Preparation (no code changes)

1. Create branch: `git checkout -b feat/next-auth-v5`
2. Record regression checklist (manual test before touching code):
   - Google OAuth login → lands on `/dashboard`
   - Magic link login → verify page → `/dashboard`
   - `/dashboard` logged out → redirect to `/login`
   - `useSession()` returns `{ user: { id, role, account, email, name, image } }`
   - Sign out → redirected to `/`
   - Protected API route → data when authed, error when not

---

## Phase 1: Install v5 ✅ DONE

**Files:**
- `packages/web_auth/package.json` — peerDep → `"next-auth": "5.0.0-beta.25"`
- `apps/base-app/package.json` — add `"next-auth": "5.0.0-beta.25"` as direct dep

**Verify:** `npm ls next-auth` → 5.0.0-beta.25

---

## Phase 2: Build the Decoupling Layer ✅ DONE

**Goal**: Create wrapper functions/components in `@moix197/auth` that hide all `next-auth/*` imports. After this phase, consumers import from `@moix197/auth` or `@moix197/web_auth` — never from `next-auth/*` directly.

### Current direct imports that need wrapping:

| File (outside auth pkg) | Imports from | Wrapper to create |
|---|---|---|
| `apps/base-app/src/app/auth/verify/page.tsx` | `signIn` from `next-auth/react` | `credentialSignIn()` from `@moix197/auth` |
| `apps/base-app/src/app/api/getUserTenantForSocket/route.ts` | `getToken` from `next-auth/jwt` | `getAuthToken()` from `@moix197/auth` |

| File (inside auth pkg) | Imports from | Action |
|---|---|---|
| `packages/web_auth/src/server/guard.ts` | `getToken` from `next-auth/jwt` | Wrap in internal `getAuthToken()` |
| `packages/web_auth/src/server/helpers.ts` | `getSession` from `next-auth/react` | Remove (deprecated in v5) or wrap |
| `packages/web_auth/src/server/createAuth.ts` | `NextAuth` from `next-auth` | Keep — this IS the boundary |
| `packages/web_auth/src/server/buildAuthOptions.ts` | types + providers from `next-auth` | Keep — this IS the boundary |
| `packages/web_auth/src/providers/AuthProvider.tsx` | `SessionProvider` from `next-auth/react` | Already wrapped — `AuthProvider` is the public API |
| `packages/web_auth/src/providers/UserSessionContext.tsx` | `useSession` from `next-auth/react` | Already wrapped — `UserSessionDataContext` is the public API |
| `packages/web_auth/src/components/Buttons.tsx` | `signIn`, `signOut` from `next-auth/react` | Already wrapped — `LogInButton`/`LogOutButton` are the public API |
| `packages/web_auth/src/middleware.ts` | `next-auth/middleware` | Keep — middleware IS the boundary |

### Step 2a: Create server-side wrappers

**New file:** `packages/web_auth/src/server/token.ts`

```typescript
// Internal wrapper — all next-auth/jwt usage goes through here
import { getToken as nextAuthGetToken } from "next-auth/jwt";

/**
 * Extract the auth token from a request.
 * Wraps next-auth's getToken so the rest of the codebase never imports next-auth/jwt directly.
 *
 * Handles two v5 requirements automatically:
 * 1. `secret` — falls back to AUTH_SECRET / NEXTAUTH_SECRET if not provided
 * 2. `salt` — must match the cookie name, which differs between HTTP and HTTPS:
 *    - HTTP  (dev):  "authjs.session-token"
 *    - HTTPS (prod): "__Secure-authjs.session-token"
 */
export async function getAuthToken({
  req,
  secret,
}: {
  req: Request;
  secret?: string;
}): Promise<any> {
  const resolvedSecret =
    secret ?? process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  const isSecure =
    req.headers.get("x-forwarded-proto") === "https" ||
    process.env.NODE_ENV === "production";
  const cookieName = isSecure
    ? "__Secure-authjs.session-token"
    : "authjs.session-token";

  return nextAuthGetToken({
    req: req as any,
    secret: resolvedSecret,
    salt: cookieName,
  });
}
```

> **Why dynamic salt?** In HTTPS (production), v5 prefixes the cookie with `__Secure-` and uses the full cookie name as the JWT salt. Hardcoding `"authjs.session-token"` would silently fail token decryption in production. The secret fallback ensures callers like `getUserTenantForSocket` (which pass no secret) don't throw in v5.

### Step 2b: Create client-side wrappers

**New file:** `packages/web_auth/src/client/auth.ts`

```typescript
"use client";
// Internal wrapper — all next-auth/react signIn/signOut usage goes through here
import { signIn as nextAuthSignIn, signOut as nextAuthSignOut } from "next-auth/react";

/**
 * Sign in with credentials (magic link flow).
 * Wraps next-auth's signIn so consumers never import next-auth/react directly.
 */
export async function credentialSignIn(params: {
  email: string;
  token: string;
  callbackUrl: string;
  redirect?: boolean;
}) {
  return nextAuthSignIn("email-login", {
    email: params.email,
    token: params.token,
    callbackUrl: params.callbackUrl,
    redirect: params.redirect ?? false,
  });
}

/**
 * Sign in with Google OAuth.
 */
export async function googleSignIn(callbackUrl?: string | null) {
  return nextAuthSignIn("google", { callbackUrl: callbackUrl ?? undefined });
}

/**
 * Sign out the current user.
 */
export async function authSignOut() {
  return nextAuthSignOut();
}
```

### Step 2c: Update `guard.ts` to use internal wrapper

**File:** `packages/web_auth/src/server/guard.ts`

Replace:
```typescript
import { getToken } from "next-auth/jwt";
// ...
const token: any = await getToken({ req: req as any, secret });
```

With:
```typescript
import { getAuthToken } from "./token";
// ...
const token: any = await getAuthToken({ req, secret });
```

### Step 2d: Update `Buttons.tsx` to use internal wrapper

**File:** `packages/web_auth/src/components/Buttons.tsx`

Replace:
```typescript
import { signIn, signOut } from "next-auth/react";
// onClick: signIn("google", { callbackUrl })
// onClick: signOut()
```

With:
```typescript
import { googleSignIn, authSignOut } from "../client/auth";
// onClick: googleSignIn(callbackUrl)
// onClick: authSignOut()
```

### Step 2e: Update `helpers.ts`

**File:** `packages/web_auth/src/server/helpers.ts`

`getSession` is **removed** in v5 — the import alone will cause a build failure. `updateSigningCredentials` calls `getSession()` and has **zero usages** across the entire codebase (confirmed via grep). This cleanup is unconditional:

1. **Remove** the `getSession` import from `helpers.ts`
2. **Remove** the `updateSigningCredentials` function from `helpers.ts`
3. **Remove** the `export { updateSigningCredentials }` line from `packages/web_auth/index.ts`

This must be done before Phase 3 to avoid build failures when compiling against v5.

### Step 2f: Update package exports

**File:** `packages/web_auth/index.ts`

Add new exports:
```typescript
// Server-side
export { getAuthToken } from "./src/server/token";

// Client-side
export { credentialSignIn, googleSignIn, authSignOut } from "./src/client/auth";
```

### Step 2g: Update consumers outside the auth package

**File:** `apps/base-app/src/app/auth/verify/page.tsx`

Replace:
```typescript
import { signIn } from "next-auth/react";
signIn("email-login", { email, token, callbackUrl, redirect: false });
```

With:
```typescript
import { credentialSignIn } from "@moix197/auth";
credentialSignIn({ email, token, callbackUrl, redirect: false });
```

**File:** `apps/base-app/src/app/api/getUserTenantForSocket/route.ts`

Replace:
```typescript
import { getToken } from "next-auth/jwt";
const token = await getToken({ req: req as any });
```

With:
```typescript
import { getAuthToken } from "@moix197/auth";
const token = await getAuthToken({ req });
```

### Step 2h: Verify no direct next-auth imports remain outside `packages/web_auth/`

Run: `grep -r "from ['\"]next-auth" apps/` — should return **zero results**.

All `next-auth/*` imports should now be confined to these files inside `packages/web_auth/`:
- `src/server/createAuth.ts` — `NextAuth` from `next-auth`
- `src/server/buildAuthOptions.ts` — types + providers from `next-auth`
- `src/server/token.ts` — `getToken` from `next-auth/jwt`
- `src/providers/AuthProvider.tsx` — `SessionProvider` from `next-auth/react`
- `src/providers/UserSessionContext.tsx` — `useSession` from `next-auth/react`
- `src/client/auth.ts` — `signIn`, `signOut` from `next-auth/react`
- `src/middleware.ts` — middleware from `next-auth`

### Step 2i: Audit `@moix197/web_auth` alias and deep imports

The codebase uses **two different import paths** for the same package:
- `@moix197/auth` — the npm package name (from `package.json`)
- `@moix197/web_auth` — resolves via tsconfig path alias (`@moix197/*` → `../../packages/*` → `packages/web_auth/`)

Both work, but 23+ files use `@moix197/web_auth` and several use **deep imports** that bypass the public API:
- `@moix197/web_auth/src/server/guard` — used by many API routes for `requireUserWithRole`
- `@moix197/web_auth/src/server/membershipCheck` — used by some routes

**Action items:**
1. **Standardize new imports** on `@moix197/auth` (matching `package.json` name) for all code written in this migration
2. **Promote deep-imported symbols** — ensure `requireUserWithRole`, `membershipCheck`, and any other symbols accessed via deep imports are exported from `packages/web_auth/index.ts` (most already are)
3. **Do NOT bulk-rename** existing `@moix197/web_auth` imports — they work fine and can be migrated incrementally in a separate PR. This is not a blocker for v5.
4. **Verify** no deep imports reach into `next-auth` internals: `grep -r "web_auth/src.*next-auth" apps/` → zero results

**Verify:** All existing tests pass. Run the grep check to confirm decoupling.

> **Important:** Phase 2 verification confirms **compile-time decoupling only** (the grep check + TypeScript compilation). The `getAuthToken` wrapper includes a `salt` parameter that v4 silently ignores, so end-to-end token extraction cannot be meaningfully tested until Phase 3 is complete. Do not treat Phase 2 as a full auth regression — that comes after Phase 3.

---

## Phase 3: Rewrite Core Auth Config for v5 ✅ DONE

Now that imports are decoupled, we update the internal `next-auth` usage within `packages/web_auth/`.

### Step 3a: Create edge-safe config for middleware

**New file:** `packages/web_auth/src/server/auth.config.ts`

Contains **only** the `authorized` callback and page overrides needed by middleware. This is needed because middleware runs in Edge Runtime where mongoose is unavailable.

> **Why no providers here?** The `authorized` callback only checks `!!auth?.user` — it doesn't need Google credentials or provider definitions. Including providers would create a dependency on `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` env vars in Edge Runtime, which may not be inlined correctly by Next.js's static analysis for code inside shared packages. If those env vars are undefined, the middleware could silently fail to protect routes. Providers belong only in the full config (`buildAuthOptions`) used by the route handler.

```typescript
import type { NextAuthConfig } from "next-auth";

export const authConfig: NextAuthConfig = {
  providers: [], // providers are defined in buildAuthOptions (route handler only)
  pages: { signIn: "/login", signOut: "/" },
  callbacks: {
    authorized({ auth }) {
      return !!auth?.user;
    },
    redirect({ url, baseUrl }) {
      if (url.startsWith("/")) return `${baseUrl}${url}`;
      try { if (new URL(url).origin === new URL(baseUrl).origin) return url; } catch {}
      return `${baseUrl}/dashboard`;
    },
  },
};
```

### Step 3b: Update `buildAuthOptions.ts`

**File:** `packages/web_auth/src/server/buildAuthOptions.ts`

Changes:
- `import { NextAuthOptions } from "next-auth"` → `import type { NextAuthConfig } from "next-auth"`
- `import GoogleProvider from "next-auth/providers/google"` → `import Google from "next-auth/providers/google"`
- `import CredentialsProvider from "next-auth/providers/credentials"` → `import Credentials from "next-auth/providers/credentials"`
- Return type: `NextAuthOptions` → `NextAuthConfig`
- Add `session: { strategy: "jwt" }` explicitly
- Provider calls: `GoogleProvider({...})` → `Google({...})`, `CredentialsProvider({...})` → `Credentials({...})`
- `authorize(credentials)` — v5 passes `(credentials, request)`. The credentials object is the same shape. Logic stays identical.
- **Critical: `authorize` must return `null` on failure, never throw.** In v5, thrown errors are wrapped in `CredentialsSignin` and the error message is sent to the client via URL parameter. Our current code already returns `null` on all failure paths — verify this is preserved.
- All callback logic (jwt, session, signIn, redirect) **stays identical** — only type annotations change

### Step 3c: Update `createAuth.ts`

**File:** `packages/web_auth/src/server/createAuth.ts`

```typescript
import NextAuth from "next-auth";
import { buildAuthOptions } from "./buildAuthOptions";

export function createAuth({ basicModels, findOrCreateDocument, env }) {
  const authOptions = buildAuthOptions({ basicModels, findOrCreateDocument, env });
  const nextAuth = NextAuth(authOptions);
  return {
    handlers: nextAuth.handlers,   // { GET, POST }
    auth: nextAuth.auth,           // server-side session getter
    signIn: nextAuth.signIn,       // server-side signIn
    signOut: nextAuth.signOut,     // server-side signOut
    authOptions,
  };
}
```

### Step 3d: Update `[...nextauth]` route handler

**File:** `apps/base-app/src/app/api/auth/[...nextauth]/route.ts`

```typescript
const { handlers } = createAuth({ basicModels, findOrCreateDocument, env: { ... } });
export const { GET, POST } = handlers;
```

### Step 3e: Update middleware

**File:** `packages/web_auth/src/middleware.ts`

```typescript
import NextAuth from "next-auth";
import { authConfig } from "./server/auth.config";

const { auth } = NextAuth(authConfig);

export default auth;
```

**File:** `apps/base-app/src/middleware.ts` — unchanged (re-exports from auth package).

> **Verify immediately after this step:** Visit `/dashboard` while logged out → must redirect to `/login` (not 500, not 200). Test this on a preview/staging deploy too — edge runtime behavior can differ between local dev and production.

### Step 3f: Update `token.ts` (already created in Phase 2)

The dynamic salt logic is already set in the wrapper from Phase 2 (auto-detects HTTP vs HTTPS). No further changes needed.

### Step 3g: Add environment variables — SKIPPED

**Decision:** Keep only the existing `NEXTAUTH_SECRET` / `NEXTAUTH_URL`. next-auth v5 reads `AUTH_SECRET` / `AUTH_URL` by convention but falls back to `NEXTAUTH_*` automatically, so adding duplicate `AUTH_*` vars would just be confusing. If a future v5 release drops the fallback, revisit this step.

**Verify after Phase 3:**
- `npm run dev` starts
- `/dashboard` logged out → redirect to `/login`
- Google OAuth login → `/dashboard`
- Magic link login → `/dashboard`
- Sign out works
- Protected API routes work

---

## Phase 3.5: Update Socket.io Server Cookie Names ✅ DONE

**File:** `packages/realtime-server/src/index.ts`

The Socket.io server reads the session cookie directly from the `Cookie` header to authenticate WebSocket connections (lines ~166-169). The cookie names are **hardcoded** to v4 values:

```typescript
// CURRENT (v4) — will silently fail after migration
const sessionToken =
    cookies["next-auth.session-token"] ||
    cookies["__Secure-next-auth.session-token"];
```

Replace with:

```typescript
// v5 cookie names first, v4 fallback for rolling deploy safety
const sessionToken =
    cookies["authjs.session-token"] ||                 // v5 HTTP (dev)
    cookies["__Secure-authjs.session-token"] ||        // v5 HTTPS (prod)
    cookies["next-auth.session-token"] ||              // v4 fallback (remove after one deploy cycle)
    cookies["__Secure-next-auth.session-token"];       // v4 HTTPS fallback (remove after one deploy cycle)
```

> **Why this matters:** Without this change, every WebSocket connection will silently fail to authenticate after the migration. The socket server won't find the cookie → won't call `/api/getUserTenantForSocket` → user appears disconnected from real-time updates. No error is surfaced to the user. The v4 fallback lines allow a zero-downtime deploy window and should be removed in a follow-up cleanup PR.

**Verify:** After Phase 3.5, log in and open the browser network tab → confirm the WebSocket handshake succeeds (101 Upgrade). Trigger a real-time event and confirm it appears in the UI without a page refresh.

---

## Phase 4: Client Components (lowest risk) ✅ DONE

These `next-auth/react` imports inside `packages/web_auth/` are **unchanged in v5**:
- `SessionProvider` — same import, same API → `AuthProvider.tsx` unchanged
- `useSession` — same import, same API → `UserSessionContext.tsx` unchanged

The `signIn`/`signOut` from `next-auth/react` are now wrapped in `src/client/auth.ts` (Phase 2), and `Buttons.tsx` already uses the wrappers.

**Only change if TypeScript complains.** Likely zero changes needed for `SessionProvider` and `useSession`.

**However, explicitly verify `verify/page.tsx`:** The `credentialSignIn` wrapper (from Phase 2b) calls `signIn("email-login", { redirect: false })`. In v5, the return shape is `{ ok: boolean, error: string | undefined, status: number, url: string | null }` — compatible with our existing `result?.ok` / `result?.error` checks, but should be smoke-tested end-to-end with the magic link flow to confirm.

---

## Phase 5: Cleanup + Final Exports ✅ DONE

**File:** `packages/web_auth/index.ts` — ensure all new wrappers are exported (done in Phase 2f).

**File:** `packages/web_auth/package.json` — confirm peerDep is `"next-auth": "5.0.0-beta.25"`.

Remove any dead imports across changed files.

---

## Files Changed Summary

| # | File | Change | Risk |
|---|------|--------|------|
| 1 | `packages/web_auth/package.json` | peerDep version bump | LOW |
| 2 | `apps/base-app/package.json` | Add next-auth direct dep | LOW |
| 3 | `packages/web_auth/src/server/token.ts` | **NEW** — `getAuthToken` wrapper | LOW |
| 4 | `packages/web_auth/src/client/auth.ts` | **NEW** — `credentialSignIn`, `googleSignIn`, `authSignOut` wrappers | LOW |
| 5 | `packages/web_auth/src/server/auth.config.ts` | **NEW** — edge-safe config for middleware | MEDIUM |
| 6 | `packages/web_auth/src/server/buildAuthOptions.ts` | v5 import paths, types, provider syntax, `session.strategy` | HIGH |
| 7 | `packages/web_auth/src/server/createAuth.ts` | Destructure v5 return `{ handlers, auth, signIn, signOut }` | MEDIUM |
| 8 | `packages/web_auth/src/server/guard.ts` | Use `getAuthToken` wrapper instead of direct `getToken` | LOW |
| 9 | `packages/web_auth/src/server/helpers.ts` | Remove `getSession` import and `updateSigningCredentials` (unconditional — zero usages, import breaks v5 build) | LOW |
| 10 | `packages/web_auth/src/components/Buttons.tsx` | Use `googleSignIn`/`authSignOut` wrappers | LOW |
| 11 | `packages/web_auth/src/middleware.ts` | Rewrite for v5 `auth` middleware (simplified — no providers in edge config) | HIGH |
| 12 | `packages/web_auth/index.ts` | Add new wrapper exports, remove `updateSigningCredentials` export | LOW |
| 13 | `apps/base-app/src/app/api/auth/[...nextauth]/route.ts` | `authHandler` → `handlers` | LOW |
| 14 | `apps/base-app/src/app/auth/verify/page.tsx` | Use `credentialSignIn` from `@moix197/auth` | LOW |
| 15 | `apps/base-app/src/app/api/getUserTenantForSocket/route.ts` | Use `getAuthToken` from `@moix197/auth` | LOW |
| 16 | `.env` / `.env.example` | Add `AUTH_SECRET`, `AUTH_URL` | LOW |
| 17 | `packages/realtime-server/src/index.ts` | Update hardcoded cookie names from v4 → v5 (with v4 fallback) | **HIGH** |

**Decoupling result — after migration:**
- `next-auth/*` imports exist ONLY inside `packages/web_auth/` (7 internal files)
- `apps/base-app/` has ZERO direct `next-auth` imports
- Future auth library changes touch only `packages/web_auth/`

---

## Verification Checklist

1. ✅ `npm install` — no errors, no peer dep warnings
2. ✅ `npm run dev` — starts without errors
3. ✅ `grep -r "from ['\"]next-auth" apps/` — **zero results** (decoupling verified)
4. **Auth flows:**
   - [x] Google OAuth: login → dashboard → correct session data → logout
   - [x] Magic link: request → email → verify page → dashboard → correct session data
   - [x] Visit `/dashboard` logged out → redirect to `/login`
5. **API routes:**
   - [x] Authenticated request to `/api/getData` → returns data
   - [x] Unauthenticated request to `/api/getData` → returns error
   - [x] Create/update/delete operations work with correct permissions
6. **Session data shape:**
   - [x] `session.user.id`, `session.user.role`, `session.user.account`, `session.user.email` all populated
7. ✅ **Socket auth (HTTP endpoint):** `/api/getUserTenantForSocket` returns correct data when authenticated
8. **Socket auth (WebSocket handshake):**
   - [x] Open browser network tab → confirm WebSocket handshake succeeds (101 Upgrade, not connection error)
   - [x] Trigger a real-time event → confirm it appears in the UI without page refresh
   - [x] This verifies the cookie name update in `realtime-server/src/index.ts` actually works
9. **Staging/preview deploy verification:** ⏳ PENDING
   - [ ] Visit `/dashboard` logged out on staging → redirect to `/login` (not 500, not 200)
   - [ ] This catches edge runtime env var issues that don't surface in local dev
10. ✅ `npm run build` — succeeds
11. ✅ `npx turbo run test` — all tests pass

---

## Sources
- [Official v4→v5 Migration Guide](https://authjs.dev/getting-started/migrating-to-v5)
- [Auth.js v5 Next.js Reference](https://authjs.dev/reference/nextjs)
- [Auth.js v5 JWT Reference](https://authjs.dev/reference/nextjs/jwt)
- [next-auth npm versions](https://www.npmjs.com/package/next-auth?activeTab=versions)
- [Migrating without logging out users](https://medium.com/@sajvanleeuwen/migrating-from-nextauth-v4-to-auth-js-v5-without-logging-out-users-c7ac6bbb0e51)
