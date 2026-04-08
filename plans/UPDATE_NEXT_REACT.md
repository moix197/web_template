# Next.js 16 Migration Assessment

## Context
Evaluating whether upgrading from Next.js 15.5.7 → 16.x is worth the effort and risk.

## Current State
- **Next.js**: 15.5.7 | **React**: 19.2.1 | **Node.js**: 22.19.0 | **TypeScript**: 5+
- **next-auth**: 4.24.10 (peer dep requires `next@^12.2.5 || ^13 || ^14 || ^15` — does NOT include 16)

## Latest Available
- **Next.js**: 16.2.1 | **React**: 19.2.4

---

## Risk Assessment (what could break)

### RISK 1: next-auth v4 peer dependency conflict (HIGH RISK)
- **Problem**: `next-auth@4.24.x` declares `peerDependencies: { next: "^12.2.5 || ^13 || ^14 || ^15" }` — it does NOT support Next.js 16
- **npm install will fail** without `--legacy-peer-deps` or `--force`
- **Workarounds**:
  - Option A: Add override in root `package.json` — `"overrides": { "next-auth": { "next": "16.x.x" } }` (you already use overrides for react/mongoose). Quick but fragile — next-auth v4 was never tested against Next 16.
  - Option B: Upgrade to `next-auth@5.0.0-beta.30+` which officially supports Next.js 16. **But** this is a major migration itself (different API, import paths, session handling).
- **Middleware → Proxy**: Your middleware re-exports `next-auth/middleware`. In Next.js 16, this becomes `proxy.ts` with `export { default as proxy } from "next-auth/middleware"`. next-auth v4's middleware was designed for edge runtime; Next.js 16's proxy forces `nodejs` runtime. This *should* work but is untested territory for v4.

### RISK 2: Webpack → Turbopack (MEDIUM RISK)
- **Problem**: Your `next.config.mjs` uses custom webpack config:
  - `IgnorePlugin` for MongoDB optional deps (aws4, kerberos, snappy, etc.)
  - Server externals for bullmq, ioredis, googleapis, google-auth-library, gcp-metadata
- **Impact**: Turbopack doesn't support webpack plugins. Build could fail.
- **Mitigation**: Use `--webpack` flag to keep webpack for now. Or migrate to `serverExternalPackages` config option (already available in Next 15+).
- **File**: `apps/base-app/next.config.mjs`

### RISK 3: ESLint config (LOW RISK)
- **Problem**: Two legacy ESLint configs exist:
  - `apps/base-app/.eslintrc.json` (legacy JSON format)
  - `packages/cubone_explorer/.eslintrc.cjs` (legacy CommonJS)
  - Root already has `eslint.config.mjs` (flat config)
- **Impact**: `next lint` command is removed in Next.js 16. Must run `eslint` directly.
- **Mitigation**: Run codemod `npx @next/codemod@canary next-lint-to-eslint-cli .`

### RISK 4: `images.domains` deprecated (LOW RISK)
- **Problem**: Config uses `images: { domains: ["rojdgmekxxsgaheyuzhz.supabase.co"] }`
- **Impact**: May show deprecation warning or stop working
- **Mitigation**: 5-line swap to `images: { remotePatterns: [{ hostname: "rojdgmekxxsgaheyuzhz.supabase.co" }] }`
- **File**: `apps/base-app/next.config.mjs`

---

## Things confirmed SAFE (no risk)

| Area | Status | Details |
|------|--------|---------|
| App Router | Already modern | No pages/ directory, no legacy patterns |
| Async params | Already done | Uses `Promise<>` + `use()` hook correctly |
| `cookies()`/`headers()` | Not used | No sync access anywhere |
| `getServerSideProps` etc. | None exist | Fully App Router |
| `next/router` | Not used | Uses `next/navigation` everywhere |
| Parallel routes | None exist | No `@` directories |
| `next/config` runtime config | Not used | Clean |
| SCSS tilde imports | None | Clean |
| `scroll-behavior: smooth` | None | Clean |
| `next/image` | Minimal usage | 1 wrapper in `packages/next-ui/src/components/images.tsx`, should be fine |

---

## What You GET from Upgrading

| Benefit | Value for your project |
|---------|----------------------|
| ~400% faster `next dev` startup (Turbopack) | HIGH — monorepo with 12 transpiled packages |
| ~50% faster rendering | HIGH — better DX |
| Turbopack filesystem caching (beta) | HIGH — faster restarts |
| React Compiler support (stable) | MEDIUM — automatic memoization |
| View Transitions, `useEffectEvent` | LOW — nice to have for future |

---

## Effort Estimate

| Task | Effort | Risk |
|------|--------|------|
| next-auth peer dep override OR v5 migration | 15 min (override) / 4-8 hrs (v5) | HIGH |
| Webpack config → `--webpack` flag (defer Turbopack) | 15 min | LOW |
| Webpack config → full Turbopack migration | 1-3 hours | MEDIUM |
| Middleware → Proxy rename + test auth flow | 30 min | MEDIUM |
| `images.domains` → `remotePatterns` | 5 min | LOW |
| ESLint migration (2 files + script change) | 30 min | LOW |
| Full smoke testing (auth, dashboard, API routes, image loading, Docker build) | 2-4 hours | — |
| **Total (conservative path: override + --webpack)** | **~4-6 hours** | |
| **Total (full path: next-auth v5 + Turbopack)** | **~8-16 hours** | |

---

## Recommended Approach (in worktree)

### Prerequisite: ~~Upgrade next-auth v4 → v5 first~~ ✅ DONE
Already completed — `apps/base-app` is on `next-auth@5.0.0-beta.25` and `apps/base-app/src/middleware.ts` already uses the v5 `auth` export from `@moix197/auth`.

---

### Phase 1: Safe Next.js 16 upgrade with minimal changes

#### Step 1.1 — Bump versions
**File:** `apps/base-app/package.json`
- `"next": "15.5.7"` → `"next": "16.2.1"`
- `react` / `react-dom` stay as `"*"` (root override controls actual version)

**File:** root `package.json`
- `"next": "15.5.7"` → `"next": "16.2.1"`
- `"react": "19.2.1"` → `"react": "19.2.4"`
- `"react-dom": "19.2.1"` → `"react-dom": "19.2.4"`
- Update `"overrides"`: `"react": "19.2.4"`, `"react-dom": "19.2.4"`
- `"eslint-config-next": "^15.2.4"` → `"eslint-config-next": "^16.2.1"`

**Verify:**
- `npm install` exits 0 (peer-dep warnings allowed; errors are not)
- `node_modules/next/package.json` shows `"version": "16.2.1"`
- `node_modules/react/package.json` shows `"version": "19.2.4"`

#### Step 1.2 — Defer Turbopack: pin webpack for build & dev
**File:** `apps/base-app/package.json`
- `"dev": "next dev"` → `"dev": "next dev --webpack"`
- `"build": "next build"` → `"build": "next build --webpack"`

**Why:** Next.js 16 makes Turbopack the default. Our `next.config.mjs` has webpack-only constructs (`IgnorePlugin`, custom externals function) that Turbopack does not understand. Phase 2 migrates them.

**Verify:**
- `npm run dev` boots without "Turbopack does not support…" errors
- First compile log line still says "compiled with webpack"

#### Step 1.3 — Rename `middleware.ts` → `proxy.ts`
**File:** `apps/base-app/src/middleware.ts` → `apps/base-app/src/proxy.ts`

Contents stay identical:
```ts
export { default } from "@moix197/auth/src/middleware";
export const config = { matcher: ["/dashboard/:path*"] };
```

**Why:** Next.js 16 renames `middleware.ts` to `proxy.ts` and forces Node.js runtime (not Edge). The internal `default` export stays the same.

**Verify:**
- `apps/base-app/src/middleware.ts` no longer exists
- `apps/base-app/src/proxy.ts` exists
- `/dashboard` while logged out → still redirects to login
- `/dashboard` while logged in → still loads
- No "edge runtime" warnings in the dev server log

#### Step 1.4 — `images.domains` → `images.remotePatterns`
**File:** `apps/base-app/next.config.mjs`
```diff
-    images: {
-        domains: ["rojdgmekxxsgaheyuzhz.supabase.co"],
-    },
+    images: {
+        remotePatterns: [
+            { protocol: "https", hostname: "rojdgmekxxsgaheyuzhz.supabase.co" },
+        ],
+    },
```

**Verify:**
- No `images.domains is deprecated` warning at dev startup
- A page that loads a Supabase-hosted image (find via `grep -r "supabase.co" apps/base-app/src`) still renders without 400/403

#### Step 1.5 — Migrate ESLint to flat config + drop `next lint`
**Files to delete:**
- `apps/base-app/.eslintrc.json`
- `packages/cubone_explorer/.eslintrc.cjs`

**File:** `apps/base-app/package.json`
- `"lint": "next lint"` → `"lint": "eslint ."`

**Note:** Root `eslint.config.mjs` already extends `next/core-web-vitals` and `next/typescript`, so apps/packages inherit it once the legacy files are removed.

**Optional codemod:**
```bash
npx @next/codemod@canary next-lint-to-eslint-cli .
```

**Verify:**
- Record baseline `npm run lint` output **before** the upgrade for comparison
- Post-upgrade `npm run lint` produces the same error/warning count as the baseline
- No "next lint is deprecated" or "no eslint config found" output

#### Step 1.6 — Smoke test (Phase 1 exit criteria)
All items must pass before declaring Phase 1 done:

1. **Install:** `npm install` → exit 0
2. **Workspace build:** `npx turbo run build` → exit 0
3. **Dev server:** `npm run dev` → boots clean at `http://localhost:3000`
4. **Auth flow (manual):** login → dashboard → logout → home
5. **Tenant CRUD page (manual):** open one dashboard list page, confirm tenant-scoped data loads
6. **API health:** `curl http://localhost:3000/api/health` → 200
7. **API data fetch:** at least one `/api/getData?...` from the dashboard returns 200
8. **Webhook (if locally reachable):** trigger one webhook (e.g. payment confirmation), confirm it processes
9. **Image rendering:** the Supabase image page from Step 1.4 still renders
10. **Production build:** `npm run build` → exit 0, `.next/standalone` produced
11. **Tests:** `npx turbo run test` → all green (matches pre-upgrade baseline)
12. **Lint:** `npm run lint` → matches baseline
13. **Docker build (sanity):** `npm run docker:build` → completes

**Phase 1 is done only when steps 1–13 all pass.** If any fail, fix the regression before moving to Phase 2.

---

### Phase 2: Migrate webpack config to Turbopack (separate PR)

**Goal:** drop the `--webpack` flags from Step 1.2 and let dev/build use Turbopack natively.

#### Step 2.1 — Move server externals to `serverExternalPackages`
**File:** `apps/base-app/next.config.mjs`
```diff
+    serverExternalPackages: [
+        "bullmq",
+        "ioredis",
+        "googleapis",
+        "google-auth-library",
+        "gcp-metadata",
+    ],
-    webpack: (config, { isServer, webpack: wp }) => {
-        ...externals function...
-    }
```

**Why:** `serverExternalPackages` is the bundler-agnostic Next.js-native replacement for the manual webpack externals function. Works under both webpack and Turbopack.

#### Step 2.2 — Replace `IgnorePlugin` for MongoDB optional deps
Two acceptable approaches — pick whichever is cleaner after testing:

- **Option A (preferred):** add the same packages to `serverExternalPackages` (warnings often disappear once mongo is fully externalized to commonjs)
- **Option B:** use Turbopack's `turbopack.resolveAlias` in `next.config.mjs` to alias each optional dep to a no-op stub (e.g. an empty file under `apps/base-app/src/stubs/empty.js`)

**Affected packages:** `aws4`, `kerberos`, `snappy`, `mongodb-client-encryption`, `@mongodb-js/zstd`, `socks`

#### Step 2.3 — Drop `--webpack` flags
**File:** `apps/base-app/package.json`
- `"dev": "next dev --webpack"` → `"dev": "next dev"`
- `"build": "next build --webpack"` → `"build": "next build"`

#### Step 2.4 — Remove the old `webpack` block from `next.config.mjs`
Delete the entire `webpack: (config, { isServer, webpack: wp }) => { ... }` function. Keep `path` / `fileURLToPath` imports if `outputFileTracingRoot` still uses them.

#### Step 2.5 — Verify (Phase 2 exit criteria)
1. `npm run dev` boots and the first compile log says **"compiled with Turbopack"**
2. No mongo optional-dep warnings in the console
3. All Phase 1 smoke-test items 3–13 pass again, this time under Turbopack
4. **Performance check:** record cold dev startup time before/after — expect ≥2× speedup
5. `npm run build` produces `.next/standalone` with the same top-level shape as the webpack build (`ls .next/standalone`)
6. Docker image built from the standalone output boots and serves `/api/health`

**Phase 2 is done only when all 6 verification items pass.**

## Verdict

**Worth it, but upgrade next-auth first.** The DX gains (faster dev server) are real for a monorepo this size. Do the next-auth v4→v5 migration as a prerequisite, then the Next.js 16 upgrade becomes straightforward (~4-6 hours including testing).
