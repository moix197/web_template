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

### Prerequisite: Upgrade next-auth v4 → v5 first (separate effort)
This should be done BEFORE the Next.js 16 upgrade since next-auth v5 officially supports Next.js 16.

### Phase 1: Safe Next.js upgrade with minimal changes
1. Bump `next` to 16.2.1, `react`/`react-dom` to 19.2.4
2. Add `--webpack` to build script (defer Turbopack)
3. Rename `middleware.ts` → `proxy.ts`, update export
4. Fix `images.domains` → `remotePatterns`
5. Fix ESLint config + lint script
6. Smoke test everything

### Phase 2: (later, separate PR)
- Migrate webpack config to Turbopack native options

### Verification
- `npm install` succeeds without errors
- `npm run dev` starts without errors
- Auth flow: login → dashboard → logout works
- API routes: test `/api/health`, `/api/getData`, webhooks
- Image rendering on pages that use images
- `npm run build` succeeds (standalone output)
- `npm run lint` works with new ESLint setup
- Run existing Vitest test suite: `npx turbo run test`

## Verdict

**Worth it, but upgrade next-auth first.** The DX gains (faster dev server) are real for a monorepo this size. Do the next-auth v4→v5 migration as a prerequisite, then the Next.js 16 upgrade becomes straightforward (~4-6 hours including testing).
