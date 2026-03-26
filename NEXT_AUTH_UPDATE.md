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

## Phase 1: Install v5

**Files:**
- `packages/web_auth/package.json` — peerDep → `"next-auth": "5.0.0-beta.25"`
- `apps/base-app/package.json` — add `"next-auth": "5.0.0-beta.25"` as direct dep

**Verify:** `npm ls next-auth` → 5.0.0-beta.25

---

## Phase 2: Build the Decoupling Layer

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
 */
export async function getAuthToken({
  req,
  secret,
}: {
  req: Request;
  secret?: string;
}): Promise<any> {
  return nextAuthGetToken({
    req: req as any,
    secret,
    salt: "authjs.session-token", // v5 requires salt = cookie name
  });
}
```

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

`getSession` is removed in v5. `updateSigningCredentials` currently just returns `getSession()`. Check if it's used anywhere — if unused, remove it. If used client-side, replace with a wrapper around `useSession().update()`.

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

**Verify:** All existing tests pass. Manual smoke test of all auth flows.

---

## Phase 3: Rewrite Core Auth Config for v5

Now that imports are decoupled, we update the internal `next-auth` usage within `packages/web_auth/`.

### Step 3a: Create edge-safe config for middleware

**New file:** `packages/web_auth/src/server/auth.config.ts`

Contains only parts that don't need DB access — provider definitions (without `authorize`), pages, redirect callback, and the `authorized` callback for middleware. This is needed because middleware may run in Edge Runtime where mongoose is unavailable.

```typescript
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import type { NextAuthConfig } from "next-auth";

export function buildAuthConfig({ env }: {
  env: { GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET: string }
}): NextAuthConfig {
  return {
    providers: [
      Google({
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        authorization: {
          params: { prompt: "consent", access_type: "offline", response_type: "code" },
        },
      }),
      Credentials({ id: "email-login", name: "Email", credentials: { email: {}, token: {} } }),
    ],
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
}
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
import { buildAuthConfig } from "./server/auth.config";

const { auth } = NextAuth(buildAuthConfig({
  env: {
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID!,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET!,
  },
}));

export default auth;
```

**File:** `apps/base-app/src/middleware.ts` — unchanged (re-exports from auth package).

### Step 3f: Update `token.ts` (already created in Phase 2)

The `salt: "authjs.session-token"` parameter is already set in the wrapper from Phase 2. No further changes needed.

### Step 3g: Add environment variables

**Files:** `.env`, `.env.example`

Add alongside existing:
```
AUTH_SECRET=<same value as NEXTAUTH_SECRET>
AUTH_URL=<same value as NEXTAUTH_URL>
```

Keep `NEXTAUTH_SECRET`/`NEXTAUTH_URL` — v5 reads them as fallback.

**Verify after Phase 3:**
- `npm run dev` starts
- `/dashboard` logged out → redirect to `/login`
- Google OAuth login → `/dashboard`
- Magic link login → `/dashboard`
- Sign out works
- Protected API routes work

---

## Phase 4: Client Components (lowest risk)

These `next-auth/react` imports inside `packages/web_auth/` are **unchanged in v5**:
- `SessionProvider` — same import, same API → `AuthProvider.tsx` unchanged
- `useSession` — same import, same API → `UserSessionContext.tsx` unchanged

The `signIn`/`signOut` from `next-auth/react` are now wrapped in `src/client/auth.ts` (Phase 2), and `Buttons.tsx` already uses the wrappers.

**Only change if TypeScript complains.** Likely zero changes needed.

---

## Phase 5: Cleanup + Final Exports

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
| 9 | `packages/web_auth/src/server/helpers.ts` | Remove `getSession` import, fix/remove `updateSigningCredentials` | LOW |
| 10 | `packages/web_auth/src/components/Buttons.tsx` | Use `googleSignIn`/`authSignOut` wrappers | LOW |
| 11 | `packages/web_auth/src/middleware.ts` | Rewrite for v5 `auth` middleware | HIGH |
| 12 | `packages/web_auth/index.ts` | Add new wrapper exports | LOW |
| 13 | `apps/base-app/src/app/api/auth/[...nextauth]/route.ts` | `authHandler` → `handlers` | LOW |
| 14 | `apps/base-app/src/app/auth/verify/page.tsx` | Use `credentialSignIn` from `@moix197/auth` | LOW |
| 15 | `apps/base-app/src/app/api/getUserTenantForSocket/route.ts` | Use `getAuthToken` from `@moix197/auth` | LOW |
| 16 | `.env` / `.env.example` | Add `AUTH_SECRET`, `AUTH_URL` | LOW |

**Decoupling result — after migration:**
- `next-auth/*` imports exist ONLY inside `packages/web_auth/` (7 internal files)
- `apps/base-app/` has ZERO direct `next-auth` imports
- Future auth library changes touch only `packages/web_auth/`

---

## Verification Checklist

1. `npm install` — no errors, no peer dep warnings
2. `npm run dev` — starts without errors
3. `grep -r "from ['\"]next-auth" apps/` — **zero results** (decoupling verified)
4. **Auth flows:**
   - [ ] Google OAuth: login → dashboard → correct session data → logout
   - [ ] Magic link: request → email → verify page → dashboard → correct session data
   - [ ] Visit `/dashboard` logged out → redirect to `/login`
5. **API routes:**
   - [ ] Authenticated request to `/api/getData` → returns data
   - [ ] Unauthenticated request to `/api/getData` → returns error
   - [ ] Create/update/delete operations work with correct permissions
6. **Session data shape:**
   - [ ] `session.user.id`, `session.user.role`, `session.user.account`, `session.user.email` all populated
7. **Socket auth:** `/api/getUserTenantForSocket` works
8. `npm run build` — succeeds
9. `npx turbo run test` — all tests pass

---

## Sources
- [Official v4→v5 Migration Guide](https://authjs.dev/getting-started/migrating-to-v5)
- [Auth.js v5 Next.js Reference](https://authjs.dev/reference/nextjs)
- [Auth.js v5 JWT Reference](https://authjs.dev/reference/nextjs/jwt)
- [next-auth npm versions](https://www.npmjs.com/package/next-auth?activeTab=versions)
- [Migrating without logging out users](https://medium.com/@sajvanleeuwen/migrating-from-nextauth-v4-to-auth-js-v5-without-logging-out-users-c7ac6bbb0e51)
