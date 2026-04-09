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

### Phase 1: Safe Next.js 16 upgrade with minimal changes ✅ DONE

#### Step 1.0 — Prep work on Next 15.5.7 (do this BEFORE any version bump)
All changes in this step run on the current Next 15.5.7 codebase. Each is independently zero-runtime-risk and serves to establish a clean baseline before the Next 16 cliff. Commit each substep individually so they can be reverted in isolation if needed.

**1.0.1 — React patch changelog cross-reference (2 min)**
Cross-reference the React 19.2.2 / 19.2.3 / 19.2.4 changelogs for any breaking changes to `use()`, `useOptimistic`, or RSC behaviour. This codebase relies on `use()` for async params, so any change there must be flagged before bumping.

**1.0.2 — ESLint flat-config migration (runs on Next 15)**
- Diff `packages/cubone_explorer/.eslintrc.cjs` against the root `eslint.config.mjs` and confirm root is a strict superset (covers every rule in `.eslintrc.cjs`). If root is missing any rules, merge them in first. Only proceed once the diff is empty.
- Delete `apps/base-app/.eslintrc.json`
- Delete `packages/cubone_explorer/.eslintrc.cjs`
- In `apps/base-app/package.json`, change `"lint": "next lint"` → `"lint": "eslint ."`

**Note:** Do NOT use `@next/codemod@canary next-lint-to-eslint-cli` — running a canary release of a Next codemod against a Next 15 production codebase is unnecessary risk. The migration is three file changes; do them by hand.

**Verify 1.0.2:**
- `npm run lint` runs against the root flat config and exits cleanly (any remaining errors are pre-existing — they become the baseline)
- `npm run dev` still boots on Next 15.5.7
- No "next lint is deprecated" or "no eslint config found" output

**1.0.3 — `images.domains` → `images.remotePatterns` (runs on Next 15)**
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

**Verify 1.0.3:**
- No `images.domains is deprecated` warning at dev startup on Next 15
- A page that loads a Supabase-hosted image (find via `grep -r "supabase.co" apps/base-app/src`) still renders without 400/403

**1.0.4 — Record lint baseline (do this LAST in Step 1.0, immediately before Step 1.1)**
After 1.0.2 and 1.0.3 are committed and verified, record the lint baseline:
```bash
npm run lint > lint-baseline-pre-next16.txt 2>&1
```
This file is the comparison reference for Step 1.4 (smoke test item 12). It MUST be recorded against the new flat config and the new images config, but BEFORE any Next 16 / React / eslint-config-next bump. A baseline recorded after the bump is meaningless.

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
**Pre-rename check (do this before renaming):**
1. Confirm the current file is named `middleware.ts` (not already `proxy.ts` from a prior aborted attempt). Run `ls apps/base-app/src/middleware.ts apps/base-app/src/proxy.ts` — only `middleware.ts` should exist.
2. Read `apps/base-app/src/middleware.ts` and confirm it contains the v5 `auth` export path (`@moix197/auth/src/middleware`). The file currently shows `export { default } from "@moix197/auth/src/middleware"` — this IS the v5 path because `packages/web_auth/src/middleware.ts` exports `auth` from `NextAuth(authConfig)`. If the content differs from what is shown below, resolve the discrepancy before proceeding.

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
- **trustHost re-validation:** confirm `AUTH_TRUST_HOST=true` (or `trustHost: true` in auth config) is still honoured under the Node runtime. Watch for `[next-auth] Host must be trusted` errors in logs — this was the root cause of the recent staging incident and must not regress.

#### Step 1.4 — Smoke test (Phase 1 exit criteria)
All items must pass before declaring Phase 1 done:

1. **Install:** `npm install` → exit 0
2. **Workspace build:** `npx turbo run build` → exit 0
3. **Dev server:** `npm run dev` → boots clean at `http://localhost:3000`
4. **Auth flow (manual):** login → dashboard → logout → home
5. **Tenant CRUD page (manual):** open one dashboard list page, confirm tenant-scoped data loads
6. **API health:** `curl http://localhost:3000/api/health` → 200
7. **API data fetch:** at least one `/api/getData?...` from the dashboard returns 200
8. **Webhook (if locally reachable):** trigger one webhook (e.g. payment confirmation), confirm it processes
9. **Image rendering:** the Supabase image page from Step 1.0.3 still renders (re-verify under Next 16)
10. **Production build:** `npm run build` → exit 0, `.next/standalone` produced
11. **Tests:** `npx turbo run test` → all green (matches pre-upgrade baseline)
12. **Lint:** `npm run lint` → matches `lint-baseline-pre-next16.txt` from Step 1.0.4 (eslint-config-next major bump 15→16 may surface new rules; treat any new errors as a regression to investigate, not silently accept)
13. **Docker build (sanity):** `npm run docker:build` → completes
14. **Staging deploy + 10-minute auth-flow observation:** deploy to staging, watch `/api/auth/*`, dashboard load, and WebSocket handshake for 10 minutes; zero `[next-auth]` errors in logs.
    - **Session persistence:** restart the staging server mid-observation; confirm existing JWT cookies still authenticate without forcing re-login.
    - **CSRF check:** POST to the next-auth v5 sign-in endpoint and confirm the double-submit cookie pattern still works under the Node runtime.
    - **WebSocket / realtime:** open a WebSocket connection from a logged-in browser session against `@moix197/realtime-server`; confirm handshake succeeds and authenticated events flow correctly.
    - **Multi-tenant isolation:** Tenant A loads `/dashboard/projects`, Tenant B loads the same page in a separate session — confirm zero data bleed between tenants.

**Phase 1 is done only when items 1–14 all pass.** If any fail, fix the regression before moving to Phase 2.

---

#### Rollback
If a staging regression surfaces, revert the worktree branch entirely — do not cherry-pick partial fixes. Do not merge to `develop` until item 14 above passes in full.

---

### Phase 2a: Migrate server externals to bundler-agnostic config (separate PR, still on `--webpack`) ✅ DONE

**Goal:** Replace the manual webpack externals function with Next.js-native `serverExternalPackages`. This change is bundler-agnostic — it works under webpack today and will continue to work under Turbopack in Phase 2b. Doing it in isolation lets us verify the bullmq ESM landmine and the standalone-build externals shape **before** adding bundler change as a confounding variable.

**Pin remains:** `dev` and `build` scripts still use `--webpack` after this phase. Do NOT drop the flags here.

#### Step 2a.1 — Move server externals to `serverExternalPackages`
**File:** `apps/base-app/next.config.mjs`
```diff
+    serverExternalPackages: [
+        "bullmq",
+        "ioredis",
+        "googleapis",
+        "google-auth-library",
+        "gcp-metadata",
+    ],
     webpack: (config, { isServer, webpack: wp }) => {
         // Keep IgnorePlugin for mongo optional deps (handled in Phase 2b)
         config.plugins.push(
             new wp.IgnorePlugin({
                 resourceRegExp: /^(aws4|kerberos|snappy|mongodb-client-encryption|@mongodb-js\/zstd|socks)$/,
             })
         );
-        if (isServer) {
-            config.externals = [
-                ...(config.externals || []),
-                ({ request }, callback) => { ... },
-            ];
-        }
         return config;
     },
```

Only the `if (isServer) { config.externals = ... }` block is removed in Phase 2a. The `IgnorePlugin` block stays — it gets replaced in Phase 2b.

**Why:** `serverExternalPackages` is the Next.js-native, bundler-agnostic replacement for the manual webpack externals function. It produces the same `commonjs ${request}` semantics under webpack but is also recognised by Turbopack.

**Warning — bullmq ESM compatibility:** `bullmq@5+` ships ESM-first. Before adding `bullmq` to `serverExternalPackages`, verify the installed version provides a CJS entry point. If it does not, `serverExternalPackages` will emit `require()` calls in the standalone build that throw `require() of ES module` at runtime — this is a silent container startup failure, not a build error.

#### Step 2a.2 — Verify (Phase 2a exit criteria)
1. `npm run dev` still says "compiled with webpack" on first compile (the `--webpack` pin is intact)
2. `npm run build` → exit 0, `.next/standalone` produced
3. **Externals present in standalone:** verify each entry in `serverExternalPackages` is copied under `.next/standalone/node_modules/<pkg>`. A missing package causes silent container startup failure.
4. **bullmq CJS sanity:** from inside `apps/base-app/.next/standalone`, run:
   ```bash
   node -e "require('bullmq')"
   ```
   Must exit silently (no `require() of ES module` error). If it throws, pin bullmq to a version with a CJS entry or bundle it instead of externalising it — do NOT proceed to Phase 2b until this passes.
5. **Docker boot:** `npm run docker:build` → built image boots and serves `/api/health` (200)
6. Local manual auth flow: login → dashboard → logout still works
7. Queue worker (`@moix197/queue` / bullmq) still picks up jobs from Redis after restart

**Staging gate for Phase 2a:** NOT required. This is a config refactor under the same webpack bundler — local Docker boot + queue verification are sufficient. Merge directly to `develop` once items 1–7 pass.

**Rollback for Phase 2a:** revert the single commit that introduces `serverExternalPackages` and restore the deleted `if (isServer)` externals block.

---

### Phase 2b: Turbopack flip (separate PR) ✅ DONE

**Goal:** drop the `--webpack` flags from Step 1.2 and let dev/build use Turbopack natively. By this point Phase 2a has already proven that `serverExternalPackages` works for our externals — the only new variables here are the bundler change and the mongo optional-dep handling.

#### Step 2b.1 — Replace `IgnorePlugin` for MongoDB optional deps with Turbopack `resolveAlias` ✅ DONE
**Preferred approach (Option B):** Use `turbopack.resolveAlias` in `next.config.mjs` to alias each optional dep to a no-op stub. Create an empty file at `apps/base-app/src/stubs/empty.js` containing `module.exports = {};` and reference it in the alias map.

```js
// next.config.mjs
turbopack: {
    resolveAlias: {
        aws4: "./src/stubs/empty.js",
        kerberos: "./src/stubs/empty.js",
        snappy: "./src/stubs/empty.js",
        "mongodb-client-encryption": "./src/stubs/empty.js",
        "@mongodb-js/zstd": "./src/stubs/empty.js",
        socks: "./src/stubs/empty.js",
    },
},
```

**Why Option B and not Option A:** `IgnorePlugin` *prevents* the `require()` call from being emitted entirely. Adding these packages to `serverExternalPackages` instead would *emit* `require()` calls in the standalone output, and if `kerberos` / `mongodb-client-encryption` are absent in the prod container (they often are — they're native modules not always installed), the process throws `MODULE_NOT_FOUND` at startup. The `resolveAlias` empty stub is the true semantic equivalent of `IgnorePlugin`: the require resolves to an empty object at compile time, never touching the missing native module at runtime.

**Affected packages:** `aws4`, `kerberos`, `snappy`, `mongodb-client-encryption`, `@mongodb-js/zstd`, `socks`

#### Step 2b.2 — Drop `--webpack` flags ✅ DONE
**File:** `apps/base-app/package.json`
- `"dev": "next dev --webpack"` → `"dev": "next dev"`
- `"build": "next build --webpack"` → `"build": "next build"`

#### Step 2b.3 — Remove the old `webpack` block from `next.config.mjs` ✅ DONE
Delete the entire `webpack: (config, { isServer, webpack: wp }) => { ... }` function (the `IgnorePlugin` is now handled by Turbopack `resolveAlias`, and the externals function was already removed in Phase 2a). Keep `path` / `fileURLToPath` imports if `outputFileTracingRoot` still uses them.

#### Step 2b.4 — Verify (Phase 2b exit criteria)
1. `npm run dev` boots and the first compile log says **"compiled with Turbopack"**
2. No mongo optional-dep warnings in the console
3. All Phase 1 Step 1.4 smoke-test items 3–13 pass again, this time under Turbopack
4. **Performance check:** record cold dev startup time before/after — expect ≥2× speedup
5. `npm run build` produces `.next/standalone` with the same top-level shape as the Phase 2a webpack build (`ls .next/standalone` — diff against the Phase 2a output)
6. **Traced server file set:** Turbopack and webpack can produce different `outputFileTracingRoot` results. Verify all `@moix197/*` package source files imported by server components are present under `.next/standalone/node_modules/@moix197/`. A common failure mode is Turbopack tracing fewer files than webpack — the build succeeds but the container 500s at runtime when an untraced file is imported. Spot-check at least: `@moix197/auth`, `@moix197/db`, `@moix197/server-helpers`, `@moix197/validation`.
7. Verify each entry in `serverExternalPackages` is still present under `.next/standalone/node_modules/<pkg>` (re-check from Phase 2a — Turbopack should preserve the same externals copy behaviour)
8. Docker image built from the standalone output boots and serves `/api/health`
9. **Staging deploy + 10-minute observation:** redeploy to staging under Turbopack, repeat the auth/WebSocket/multi-tenant checks from Phase 1 Step 1.4 item 14. The bundler change affects server component compilation and tracing in ways local builds don't exercise — staging gate is required.

**Phase 2b is done only when items 1–9 all pass.**

**Rollback for Phase 2b:** revert the worktree branch entirely. Phase 2a stays merged; only the Turbopack flip is undone.

## Verdict

**Worth it. next-auth v5 is already done.** The DX gains (faster dev server) are real for a monorepo this size. Execute as **3 sequential PRs** to keep blast radius small and bisection cheap:

1. **Phase 1** — prep work on Next 15 (Step 1.0), then Next 16 + React bump + `--webpack` pin + middleware→proxy rename + full smoke test with staging gate. **High risk** — auth runtime change.
2. **Phase 2a** — `serverExternalPackages` migration, still on `--webpack`. **Medium risk** — isolates the bullmq ESM landmine. No staging gate required.
3. **Phase 2b** — Turbopack flip + mongo `resolveAlias` stubs. **Medium risk** — isolates the bundler change. Staging gate required.

Total effort ~6–10 hours across the three PRs including testing.
