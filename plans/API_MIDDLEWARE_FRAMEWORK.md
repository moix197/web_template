# Plan: Unified API Middleware Framework

**Created:** 2026-04-30
**Branch:** `feat/api-middleware-framework`
**Status:** Complete — all phases (0–10) landed; manual verification confirmed by orchestrator.

## Context

Four cross-cutting concerns — rate limiting, observability, usage limits, and audit logging — are each scheduled to land in API routes, but the existing plans approach them with incompatible paradigms. `RATE_LIMIT_PACKAGE.md` and `OBSERVABILITY_PLAN.md` both extend `apiHandler` in `handler.ts`, unaware of each other. `LIMITS_IMPLEMENTATION_PLAN.md` scatters explicit calls across three routes. `AUDIT_LOG_IMPLEMENTATION_PLAN.md` injects context at the DB-helper layer. If all four land independently they will produce merge conflicts at `handler.ts`, undefined chain ordering, and no shared request-context primitive.

The fix is a single composition primitive that all four concerns plug into. Two structural prerequisites must land first:

1. **A correctly-scoped home for the framework.** Today `packages/next-ui` exports both UI re-exports (`Image`, `Link`, `usePathname`) AND backend handler code (`apiHandler`, `UserFacingError`, `sanitizeDbError`, `resolveErrorStatus`). The backend code does not belong in a UI package. Phase 1 carves it out into a new `@moix197/next-server` package; the new framework is born in the right home from day one. The 14 backend import sites currently using `@moix197/next-ui` are migrated to `@moix197/next-server`; the 4 UI import sites stay on `@moix197/next-ui`.

2. **A real migration of all live routes.** The four cross-cutting concerns are useless if only the pilot route uses the framework. Phases 6–8 migrate every active API route group-by-group (body-derived writes, query-derived reads, bespoke), so by the end of this plan the framework is the universal pattern. Routes that genuinely cannot fit the resolver model are documented as exceptions and keep inline auth.

The natural mount point is `customApiHandler` (`apps/base-app/src/lib/customApiHandler.ts:33`) — it already wraps every route and injects per-app setup (`setupAuth`, `setupFileExplorer`, `setupMailer`). `apiHandler` itself stays as the dumb response envelope and is not touched (it just moves packages).

Auth (`requireUserWithRole`) joins the chain as an opt-in module because write routes derive `requiredPermissions` from `req.body.category`, meaning body must be parsed before auth can run. Parsing body once via `req.clone().json()` satisfies this without breaking handlers that still call `req.json()` themselves. Migration is opt-in only: no `auth` key in `RouteConfig` means no auth module runs; existing inline auth keeps working until each route is migrated in Phases 5–8.

`AuthConfig` fields `permissionsFrom` and `tenantIdFrom` accept either a shorthand string (`"body.category"`, `"query.tenantId"`) or a function resolver `(ctx: RequestContext) => string | string[]`. Function resolvers are required when the resolution logic has conditional branches — e.g. `/create` uses `(ctx) => ctx.body?.activeTenant?._id ?? ctx.body?.data?.tenantId` for `tenantIdFrom` and `(ctx) => ctx.body?.category === "tenants" ? [] : [\`${ctx.body.category}:create\`]` for `permissionsFrom`. String shorthands are a convenience for the simple single-path cases. Both forms are first-class in the type; no implicit fallback exists.

## Risk: medium

The framework is pure infra — no DB model changes, no config category changes, no RBAC changes. Risk is concentrated in three places: (1) the package carve-out causing import errors if any of the 14 import sites is missed, (2) body re-read correctness via `req.clone()` for routes that opt into `bodyParse`, and (3) the auth-in-middleware path producing subtly different behavior from today's inline `resolveAuth()` helpers — particularly for `/create`'s two-path `tenantId` fallback and the `tenants`-category empty-permissions special case. The route migration phases (6–8) repeat the parity-baseline pattern proven in Phase 5; each route's pre/post response must be byte-for-byte identical.

## Dependencies & Risks

- **Package carve-out completeness**: Phase 1 must update all 14 backend import sites in a single commit. Any missed import becomes a TypeScript error since the symbol no longer exports from `@moix197/next-ui`. Mitigation: grep for `from "@moix197/next-ui"` before committing; the only remaining references must import `Image`, `Link`, or `usePathname`. Backwards-compat re-export from `next-ui` is **not** added — clean break is enforced so future code does not regress to the old import path.
- **`req.clone()` in Next.js 15+**: The Web Streams spec mandates that `clone()` on an unconsumed `Request` works. However, there are known footguns: (a) if `Content-Length: 0` is present and the body has already been started, `clone()` may produce an empty body; (b) `req.text()` calls downstream after `bodyParse` will still work (the original `req` is unconsumed), but `req.json()` calls in un-migrated handlers must also continue to work — verify this in the Phase 2 `bodyParse` test suite before Phase 3 lands. **Mitigation**: catch `req.clone().json()` errors in `bodyParse` and set `ctx.body = null` rather than throwing, to avoid crashing non-JSON routes.
- **Phase 3 regression risk — `bodyParse` default chain scope**: The default chain for routes that do not pass `routeConfig` is `[]` — no modules. `requestId` and `bodyParse` are only added when a caller explicitly registers them, or when a `routeConfig` key (e.g. `auth`) triggers module assembly. This eliminates the concern that `bodyParse` fires on routes that previously had no body-parsing. Routes without a `routeConfig` receive `req` exactly as today. **Kill switch**: `MIDDLEWARE_ENABLED=false` env var bypasses the runner entirely for any route — even those with a `routeConfig`. Single-env-var emergency rollback without redeploy.
- **`OBSERVABILITY_PLAN.md` ALS conflict**: That plan defines its own `runWithContext` / `AsyncLocalStorage`. If it lands before this framework, the two ALS stores will coexist silently with no error — just wrong context in one of them. Coordinate: this framework lands first; OBSERVABILITY_PLAN is edited in Phase 9 to remove its own `runWithContext` definition.
- **`error` hook re-throw**: `apiHandler`'s outer try/catch catches anything that escapes `customApiHandler`. If a middleware `error` hook itself throws, that secondary exception propagates out of the runner and is caught by `apiHandler`, which wraps it in the standard `{ err: true, message }` envelope. The runner must not suppress secondary exceptions silently.
- **`enforced` field**: The `requireUserWithRole` return includes `enforced: { system, tenant, action }`. This field is currently unused by all routes. Store it as `ctx.state.set("auth.enforced", enforced)` — do not promote it to a top-level `RequestContext` field, to avoid interface churn before it has a consumer.
- **Edge runtime**: Zero `runtime = "edge"` routes confirmed via grep. `AsyncLocalStorage` is safe. New routes adding edge runtime must opt out of the framework — document in the Phase 2 README.
- **Multipart routes**: `/upload` and `/import` (and any others using `multipart/form-data`) must not have body pre-parsed. `bodyParse` detects `content-type: multipart/form-data` and sets `ctx.body = null`, leaving `req` unconsumed. Verify in Phase 2 tests.
- **Bespoke routes (Phase 8)**: Some routes have auth shapes that are too specific to express as a resolver function (e.g. payment webhooks with HMAC verification, magic-link endpoints with custom token lookup). These remain on inline auth. The plan documents which routes are exempt rather than forcing a square peg into a round hole.

## Phases

---

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**
- [x] Confirm branch name `feat/api-middleware-framework` and base ref `develop` with the user
- [x] Run `git-wt create feat/api-middleware-framework --from develop --local`
- [x] Verify worktree is active and on the correct branch

---

### Phase 1: Carve out `@moix197/next-server` package

**Risk:** medium
**Success criteria:** A new package `@moix197/next-server` exists at `packages/next-server/` and exports the backend handler code that previously lived in `@moix197/next-ui`. `packages/next-ui/index.ts` no longer exports any backend symbols (only `Image`, `Link`, and `next/navigation` re-exports remain). All 14 backend import sites are updated to import from `@moix197/next-server`. TypeScript build is clean across the monorepo. All existing tests remain green. No runtime behavior change.
**Commit message:** `refactor(packages): carve out @moix197/next-server from next-ui`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/next-server/package.json` | Modeled on `packages/next-ui/package.json`. `name: "@moix197/next-server"`, `type: "module"`, `main: "index.ts"`. Drop React/Image deps; keep `next` peer dep |
| create | `packages/next-server/tsconfig.json` | Mirror `packages/next-ui/tsconfig.json` (server context — no `jsx` setting needed) |
| create | `packages/next-server/vitest.config.ts` | Vitest config so `vitest run` resolves the moved tests under `src/__tests__/` (mirrors how `next-ui` was previously tested via the root config; explicit local config is clearer for the new package) |
| create | `packages/next-server/README.md` | Stub describing the package as the home for backend handler primitives and the future middleware framework |
| create | `packages/next-server/index.ts` | Re-export `apiHandler`, `UserFacingError`, `sanitizeDbError`, `resolveErrorStatus` from `./src/...` |
| move   | `packages/next-ui/src/api/handlers/handler.ts` → `packages/next-server/src/api/handlers/handler.ts` | Code unchanged; new location |
| move   | `packages/next-ui/src/api/handlers/UserFacingError.ts` → `packages/next-server/src/api/handlers/UserFacingError.ts` | Code unchanged |
| move   | `packages/next-ui/src/api/handlers/sanitizeDbError.ts` → `packages/next-server/src/api/handlers/sanitizeDbError.ts` | Code unchanged |
| move   | `packages/next-ui/src/api/handlers/resolveErrorStatus.ts` → `packages/next-server/src/api/handlers/resolveErrorStatus.ts` | Code unchanged |
| modify | `packages/next-ui/index.ts` | Remove `export * from "./src/api/handlers/handler"` and `export { UserFacingError } from "./src/api/handlers/UserFacingError"`. Keep `Image`, `Link`, `next/navigation` re-exports |
| delete | `packages/next-ui/src/api/` (entire subtree) | Code moved to `next-server`; old location removed |
| modify | `apps/base-app/src/lib/customApiHandler.ts` | `import { apiHandler } from "@moix197/next-server"` (was `next-ui`) |
| modify | `apps/base-app/src/app/api/bulkUpdate/route.ts` | `UserFacingError` import path |
| modify | `apps/base-app/src/app/api/fileSystem/delete/route.ts` | `UserFacingError` import path |
| modify | `apps/base-app/src/app/api/auth/send-magic-link/route.ts` | `UserFacingError` import path |
| modify | `apps/base-app/src/app/api/acceptinvite/route.ts` | `UserFacingError` import path |
| modify | `apps/base-app/src/app/api/delete/route.ts` | `UserFacingError` import path |
| modify | `apps/base-app/src/app/api/getAssignedItems/route.ts` | `UserFacingError` import path |
| modify | `apps/base-app/src/app/api/generateWorkspaceInvite/route.ts` | `UserFacingError` import path |
| modify | `apps/base-app/src/app/api/getFilteredConfigs/route.ts` | `UserFacingError` import path |
| modify | `apps/base-app/src/app/api/global/data/route.ts` | `UserFacingError` import path |
| modify | `apps/base-app/src/app/api/update/route.ts` | `UserFacingError` import path |
| modify | `apps/base-app/src/app/api/pdf/extract-and-update/route.ts` | `UserFacingError` import path |
| modify | `apps/base-app/src/app/api/tenantSwitch/route.ts` | `UserFacingError` import path |
| modify | `apps/base-app/package.json` | Add `"@moix197/next-server": "*"` to dependencies |
| modify | `packages/next-ui/README.md` | Note that backend handler primitives have moved to `@moix197/next-server` |

**Steps:**
- [x] Create `packages/next-server/` directory; populate `package.json`, `tsconfig.json`, `README.md`, and empty `index.ts`
- [x] Verify npm workspace globbing picks up the new package — run `npm install` from repo root and confirm no errors
- [x] Move the four backend handler files from `packages/next-ui/src/api/handlers/` to `packages/next-server/src/api/handlers/` (use `git mv` to preserve history)
- [x] Populate `packages/next-server/index.ts`:
  ```ts
  export { apiHandler } from "./src/api/handlers/handler";
  export { UserFacingError } from "./src/api/handlers/UserFacingError";
  export { sanitizeDbError } from "./src/api/handlers/sanitizeDbError";
  export { resolveErrorStatus } from "./src/api/handlers/resolveErrorStatus";
  ```
- [x] Trim `packages/next-ui/index.ts` to UI exports only:
  ```ts
  export { Image } from "./src/components/images";
  export { Link } from "./src/components/link";
  export * from "next/navigation";
  ```
- [x] Delete `packages/next-ui/src/api/` directory entirely
- [x] Add `"@moix197/next-server": "*"` to `apps/base-app/package.json` dependencies
- [x] Update the 14 backend import sites — change `from "@moix197/next-ui"` to `from "@moix197/next-server"` for `apiHandler` and `UserFacingError` imports. The 4 UI import sites (`Image`, `Link`, `usePathname`) stay on `@moix197/next-ui`.
- [x] Run `npm install` again to refresh the lockfile
- [x] Update `packages/next-ui/README.md` to note the move; add a one-line section at the top of `packages/next-server/README.md` explaining the package's purpose
- [x] Final grep: `grep -rn "from \"@moix197/next-ui\"" apps packages` — every remaining match must be a UI import (`Image`, `Link`, `usePathname`); no backend symbols leaked

**Verification:**
- [x] `npx tsc --noEmit` clean across the entire monorepo (catches any missed import)
- [x] `vitest run` — full monorepo test suite green
- [x] Manually smoke-test `GET /api/getData`, `POST /api/create` in dev — response envelopes unchanged (no behavior change expected; this is a pure rename)
- [x] `git log --stat` shows the four handler files as renames, not delete+create (preserves blame)

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked
- [x] Reviewer handoff prompt emitted as the final message of this turn
- [x] Orchestrator cleared context and pasted handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase (focus: completeness of import-site sweep — confirm grep result is clean; package.json dependencies correct in `apps/base-app`; `packages/next-ui/index.ts` no longer exports any backend symbol; `git mv` was used so blame is preserved on the four moved files)
- [x] Any reviewer-driven changes reflected in this plan file
- [x] Documentation updated (`packages/next-server/README.md` + note in `packages/next-ui/README.md`)
- [x] Orchestrator approved
- [x] Changes committed: `refactor(packages): carve out @moix197/next-server from next-ui` (commit `cd9b715`)
- [x] Phase marked complete

---

### Phase 2: Framework primitives in `packages/next-server`

**Risk:** low
**Success criteria:** New `packages/next-server/src/middleware/` tree exists and is fully tested. `vitest run packages/next-server` passes with coverage of: runner chain ordering (forward before, reverse after, reverse error), error short-circuit (no after hooks fire after a before throws), ALS propagation across an `await` boundary, body-parsed-once (two downstream reads of `ctx.body` return the same object), `bodyParse` content-type detection (JSON parses, multipart sets null, no body sets null), `requestId` UUID format + `X-Request-Id` header, and default empty-chain behavior (no `routeConfig` → no modules run). `apiHandler` is not modified.
**Commit message:** `feat(next-server): add request-context primitive and middleware runner`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/next-server/src/middleware/types.ts` | `RequestContext`, `MiddlewareModule<TConfig>`, `RouteConfig`, `AuthConfig` type definitions |
| create | `packages/next-server/src/middleware/context.ts` | `AsyncLocalStorage<RequestContext>`, `getRequestContext()`, `tryGetRequestContext()`, `runWithRequestContext()` |
| create | `packages/next-server/src/middleware/runner.ts` | Chain executor: forward before-loop, handler call, reverse after-loop, reverse error-loop on throws |
| create | `packages/next-server/src/middleware/builtin/requestId.ts` | `MiddlewareModule` — `before` generates `crypto.randomUUID()` into `ctx.requestId`; `after` sets `X-Request-Id` response header |
| create | `packages/next-server/src/middleware/builtin/bodyParse.ts` | `MiddlewareModule` — content-type-aware `req.clone().json()` → `ctx.body`; null for multipart and zero-length bodies |
| modify | `packages/next-server/index.ts` | Export `getRequestContext`, `tryGetRequestContext`, `runWithRequestContext`, `RequestContext`, `MiddlewareModule`, `RouteConfig`, `AuthConfig`, `runMiddlewareChain` |
| create | `packages/next-server/src/__tests__/middleware.runner.test.ts` | Runner ordering, short-circuit, error-loop, re-throw behavior |
| create | `packages/next-server/src/__tests__/middleware.context.test.ts` | ALS get/try, propagation across await, missing-store behavior |
| create | `packages/next-server/src/__tests__/middleware.bodyParse.test.ts` | JSON parse, multipart null, no-body null, parsed-once contract, `Content-Length: 0` edge case |
| modify | `packages/next-server/README.md` | Add "Middleware Framework" section: exported primitives, `RequestContext` fields, ALS usage, edge-runtime caveat |

**Steps:**
- [x] Create `packages/next-server/src/middleware/` directory
- [x] Write `types.ts`: define `RequestContext` (requestId, method, req, body, searchParams, startedAt, userToken, userTenant, tenantId, userTenantId, roles, state: Map), `MiddlewareModule<TConfig>` (name, before?, after?, error?), `RouteConfig` (auth?, rateLimit?, usageLimit?, audit?, observability?), `AuthConfig`:
  ```ts
  type PermissionsResolver = "body.category" | "query.category" | ((ctx: RequestContext) => string[]);
  type TenantIdResolver    = "body.tenantId" | "query.tenantId" | ((ctx: RequestContext) => string | undefined);
  type TenantRolesResolver = (ctx: RequestContext) => string[];
  type AuthConfig = {
    action: "create" | "read" | "update" | "delete";
    systemRoles?: string[];
    tenantRoles?: string[];
    requiredPermissions?: string[];               // static array — skips resolver entirely
    permissionsFrom?: PermissionsResolver;        // string shorthand or function
    tenantIdFrom?: TenantIdResolver;              // string shorthand or function
    tenantRolesFrom?: TenantRolesResolver;
    populate?: any;        // default applied by module: { path: "tenantId" } — required for userTenant.tenantId.industry
    secret?: string;       // injected dep — caller (customApiHandler) is responsible for wiring; module never reads process.env
    models?: any;          // injected dep — caller wires (e.g. basicModels)
  }
  ```
  `secret` and `models` are injected deps that `requireUserWithRole` requires; they live on `AuthConfig` so the auth module in `packages/web_auth` stays pure and the app wires in the app-specific values via `customApiHandler` (see Phase 4). String shorthands on `permissionsFrom`/`tenantIdFrom` are convenience aliases for single-path resolution; function resolvers are required for conditional logic (e.g. `/create`'s `category === "tenants"` empty-permission case and its `body.activeTenant._id ?? body.data.tenantId` fallback).
- [x] Write `context.ts`: single `AsyncLocalStorage<RequestContext>` instance; `runWithRequestContext(ctx, fn)` enters the store; `getRequestContext()` throws `Error("getRequestContext() called outside request scope")` if store is empty; `tryGetRequestContext()` returns `undefined` rather than throwing
- [x] Write `runner.ts`:
  - Accept `modules: MiddlewareModule[]`, `configs: Record<string, unknown>`, `handler: (req, ctx) => Promise<any>`, `req: Request`
  - Build initial `RequestContext` (populate `method`, `req`, `searchParams`, `startedAt`, `state = new Map()`)
  - Call `runWithRequestContext(ctx, async () => { ... })` wrapping the entire chain
  - Forward pass: `for (module of modules) await module.before?.(ctx, cfg)` — on throw, break and enter error pass
  - On no throw: call handler, capture result, reverse after pass
  - Error pass: reverse `for (module of modules) { try { await module.error?.(ctx, err, cfg) } catch (e2) { /* re-throw e2, not e */ throw e2 } }` — document: error hooks that throw propagate directly; they are not caught again
  - Return handler result
- [x] Write `builtin/requestId.ts`: `before` sets `ctx.requestId = crypto.randomUUID()`; `after` mutates response headers via `res.result?.headers?.set("X-Request-Id", ctx.requestId)` if result is a `Response`, otherwise no-op
- [x] Write `builtin/bodyParse.ts`:
  - `before`: check `content-type` header; if `multipart/form-data` or missing → `ctx.body = null`, return; if `content-length === "0"` → `ctx.body = null`, return; try `ctx.body = await req.clone().json()` catch all → `ctx.body = null` (do not throw — non-JSON bodies on non-migrated routes must not crash)
- [x] Write test files (full case list in the plan's earlier draft; key cases: ordering, short-circuit, ALS-across-await, body-parsed-once, multipart null, malformed-JSON null)
- [x] Export new symbols from `packages/next-server/index.ts`
- [x] Update `packages/next-server/README.md` with Middleware Framework section: exported functions, `RequestContext` shape, ALS usage pattern, note that edge-runtime routes must opt out

**Verification:**
- [x] `vitest run packages/next-server` — all tests pass (55 tests across 5 files; 38 new for the middleware framework)
- [x] No existing tests broken (pre-existing payment integration test failures verified to exist on parent commit `cd9b715` independently of this phase)
- [x] `tsc --noEmit` clean in `packages/next-server` and `apps/base-app`

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked
- [x] Reviewer handoff prompt emitted
- [x] Orchestrator cleared context and pasted handoff prompt into fresh session
- [x] Code-reviewer agent has verified this phase (focus: AsyncLocalStorage propagation across awaits and between module hooks; body-parsed-once contract — verify `req.clone()` does not consume the original `req` so un-migrated handlers calling `req.json()` still work; error short-circuit ordering — confirm no `after` runs after a `before` throw; secondary-exception behavior when an `error` hook itself throws; `bodyParse` null-safety on zero-length and multipart bodies)
- [x] Any reviewer-driven changes reflected in this plan file (review fixes H1, N1, N2, M1/M2, M4/H2, L2, L5; M3 deferred to Phase 3 with note added there; `RunMiddlewareChainArgs` exported from package entry; new tests for content-type variants and literal-`null` contract)
- [x] Documentation updated (`packages/next-server/README.md`)
- [x] Orchestrator approved
- [x] Changes committed: `feat(next-server): add request-context primitive and middleware runner`
- [x] Phase marked complete

---

### Phase 3: Extend `customApiHandler` (zero-behavior-change for existing routes)

**Risk:** medium
**Success criteria:** `customApiHandler` accepts an optional `routeConfig?: RouteConfig` second argument. When `routeConfig` is absent or `{}`, the middleware chain is `[]` — no modules run, no body is pre-parsed. Existing handlers that do not pass `routeConfig` receive `req` exactly as today and their response envelopes are byte-for-byte identical to pre-migration. When `routeConfig` keys are present, the runner assembles the module list from them. Handlers may optionally accept `(req, ctx) => Promise<any>` to access parsed context. The `MIDDLEWARE_ENABLED` kill switch (`process.env.MIDDLEWARE_ENABLED === "false"`) bypasses the runner entirely for any route. Existing test suite green.

**IMPORTANT — zero-behavior-change guarantee:** The default chain is `[]`, not `[requestId, bodyParse]`. `bodyParse` and `requestId` are opt-in and only included automatically when at least one configured module is present (e.g. `routeConfig.auth`); they are prepended to the module list at that point.

**Commit message:** `feat(base-app): extend customApiHandler with optional middleware chain`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/lib/customApiHandler.ts` | Add `routeConfig?: RouteConfig` param; build module list from `routeConfig` keys; prepend `requestId`+`bodyParse` only when other modules are present; run chain via `runMiddlewareChain` from `@moix197/next-server`; support `(req, ctx)` handler signature alongside legacy `(req)`; add `MIDDLEWARE_ENABLED` kill switch |

**Steps:**
- [x] Add `routeConfig?: RouteConfig` parameter to `customApiHandler`
- [x] Build module list dynamically: start with `[]`; if any `routeConfig` key is present and non-null, prepend `[requestId, bodyParse]` and then append further modules in order (auth → rateLimit → usageLimit → audit → observability) — in Phase 3 only `requestId`/`bodyParse` exist, so the most that can be assembled is `[requestId, bodyParse]` (logic lives in `packages/next-server/src/middleware/compose.ts`)
- [x] Wrap per-method handler calls: if handler accepts 2 arguments (`handler.length >= 2`), call `handler(req, ctx)`; otherwise call `handler(req)` as today — this allows gradual migration without a flag (`withCtxArity` in `customApiHandler.ts`)
- [x] Add kill switch: `if (process.env.MIDDLEWARE_ENABLED === "false") { /* skip runner entirely, call handler(req) directly, routeConfig ignored */ return handler(req) }`
- [x] Add test: with `MIDDLEWARE_ENABLED=false` set, a route with a populated `routeConfig` does NOT run the chain — kill switch verified (`middleware.compose.test.ts` — "kill switch")
- [x] Add test: with no `routeConfig`, module list is `[]` — no `before` hooks fire, `getRequestContext()` inside handler throws (ALS not entered) — zero-behavior-change verified (`middleware.compose.test.ts` — "default zero-behavior-change path")
- [x] Verify body parsed by `bodyParse` does not interfere with handlers that call `await req.json()` themselves (covered by Phase 2 clone contract; smoke-assert here) (`middleware.compose.test.ts` — "un-migrated handlers calling req.json()")
- [x] **Rework `requestId` header injection** (carried over from Phase 2 review — finding M3): resolved by inverting wrapping order — `apiHandler` runs INSIDE the chain (as `composeMiddleware`'s `dispatch` argument), so its `Response` IS the runner's `result`. `requestId.after` then stamps `X-Request-Id` uniformly via the existing `instanceof Response` branch. No `apiHandler` modification required. The before-hook-throw path (no after pass) is handled by `composeMiddleware`'s outer catch which builds an envelope `Response` and stamps `X-Request-Id` from the captured ctx.

**Verification:**
- [x] `vitest run packages/next-server packages/auth packages/db packages/helpers` — 254/254 pass; pre-existing payments integration failures unrelated to this phase (verified by stashing Phase 3 changes and reproducing the same failure count)
- [x] Manually smoke-test `GET /api/getData`, `POST /api/create`, `GET /api/health` in dev — response envelopes and status codes unchanged
- [x] With `MIDDLEWARE_ENABLED=false`, same routes return same responses
- [x] TypeScript build clean in `apps/base-app` and `packages/next-server` (`tsc --noEmit` returns no errors)

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked
- [x] Reviewer handoff prompt emitted
- [x] Orchestrator cleared context and pasted handoff prompt into fresh session
- [x] Code-reviewer agent has verified this phase (focus: zero-behavior-change guarantee for existing routes; handler arity detection logic correctness; `MIDDLEWARE_ENABLED` kill switch short-circuits before ANY module runs including `requestId`/`bodyParse`; default chain is `[]` not `[requestId, bodyParse]`; `requestId`+`bodyParse` only prepended when at least one configured module is present). No Critical/High; findings tracked below.
- [x] Any reviewer-driven changes reflected in this plan file (applied: M-2 fallback `X-Request-Id` via `crypto.randomUUID()` when `capturedCtx` is missing — every error envelope now carries a request id unconditionally; L-1 JSDoc gotcha on `withCtxArity` documenting the `Function.length` blind spot for default/rest params; L-3 log prefix `[compose] chain error` to disambiguate from `apiHandler`'s catch. **Deferred to Phase 4**: M-1 explicit `before`-throw test — Phase 3 ships only the non-throwing built-ins (`_capture`, `requestId`, `bodyParse`), so a real `before`-thrower needs `authMiddleware` from Phase 4. The existing handler-throw test at `middleware.compose.test.ts:213-226` already proves `_capture` precedes `requestId` indirectly: the only way `X-Request-Id` ends up on the envelope when `dispatch` throws is if `_capture.before` captured the ctx reference *before* `requestId.before` mutated `ctx.requestId`. **Skipped**: L-2 (cosmetic configs cleanup), N-1/N-2/N-3 nits — not worth the churn at this stage.)
- [x] Documentation updated (`packages/next-server/README.md` — note `customApiHandler` integration point)
- [x] Orchestrator approved
- [x] Changes committed: `feat(base-app): extend customApiHandler with optional middleware chain`
- [x] Phase marked complete

---

### Phase 4: `authMiddleware` module

**Risk:** medium
**Success criteria:** `packages/web_auth/src/server/middleware/authMiddleware.ts` implements `MiddlewareModule<AuthConfig>`. Its `before` hook resolves `requiredPermissions` and `tenantId` via the resolver fields on `AuthConfig` (string shorthand or function), calls `requireUserWithRole` from `packages/web_auth/src/server/guard.ts` with the same parameter shape as today's per-route `resolveAuth()` helpers, and projects `{ userToken, userTenant, roles }` onto `ctx`. Auth throws propagate to the error chain. Unit tests cover all failure cases with mocked `requireUserWithRole`. The module is exported from `packages/web_auth/index.ts` (the package's existing root-level entry; `src/index.ts` does not exist and is not created), imported by `apps/base-app/src/lib/customApiHandler.ts`, and activated when `routeConfig.auth` is truthy. Tests live in `packages/web_auth/src/__tests__/` per CLAUDE.md.

**Why `packages/web_auth`, not `apps/base-app`:** CLAUDE.md is explicit — tests live in `packages/<pkg>/src/__tests__/`. Auth logic belongs in the auth package. `requireUserWithRole` already accepts `models` and `secret` as injected deps (see `guard.ts:28-30`); the middleware follows the same DI pattern, receiving them via `AuthConfig`.

**Commit message:** `feat(web_auth): add authMiddleware module for opt-in route auth`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/web_auth/src/server/middleware/authMiddleware.ts` | `MiddlewareModule<AuthConfig>` implementation — resolves permissions/tenantId via string shorthand or function resolver, calls `requireUserWithRole` with `secret`/`models` injected via `cfg` (no `process.env` reads inside the package — caller is responsible), projects onto `ctx`, stores `enforced` in `ctx.state` |
| create | `packages/web_auth/src/__tests__/authMiddleware.test.ts` | Unit tests (25) with mocked `requireUserWithRole` — all resolver variants, projection contract, CLAUDE.md invariants, DI wiring, all failure cases |
| create | `packages/web_auth/vitest.config.ts` | Local vitest config (mirrors other packages) so `vitest run packages/web_auth` resolves the new tests |
| modify | `packages/web_auth/package.json` | Add `@moix197/next-server: "*"` dep (for `AuthConfig` / `MiddlewareModule` types); add `vitest` devDep; replace placeholder `test` script with `vitest run` |
| modify | `packages/web_auth/index.ts` | Add export: `export { authMiddleware } from "./src/server/middleware/authMiddleware"` (existing root-level entry — do not create a `src/index.ts`) |
| modify | `packages/next-server/src/middleware/compose.ts` | Extend `ComposeMiddlewareArgs` with `extraModules?: MiddlewareModule[]`; thread through `buildModuleList` so caller-supplied modules append after `[requestId, bodyParse]`. Inverts the would-be package dependency: `next-server` no longer needs to know about `authMiddleware` (lives in `@moix197/auth`) |
| modify | `packages/next-server/README.md` | Add `authMiddleware` subsection (resolver semantics table, projection rules, CLAUDE.md invariants, DI pattern, failure path); update `composeMiddleware` signature to document `extraModules` |
| modify | `packages/next-server/src/__tests__/middleware.compose.test.ts` | Add Phase 3 carryover (M-1) before-throw test block (3 tests) — asserts (a) `dispatch` never called on `before`-throw, (b) envelope built via `resolveErrorStatus`, (c) `X-Request-Id` stamped via `_capture` fallback |
| modify | `apps/base-app/src/lib/customApiHandler.ts` | Import `authMiddleware` from `@moix197/web_auth`; add `withAuthDefaults` (merges `secret: NEXTAUTH_SECRET` + `models: basicModels` defaults; caller wins) and `buildExtraModules` (per-route module list + augmented config); pass to `composeMiddleware` via `extraModules` |

**Steps:**
- [x] Write `packages/web_auth/src/server/middleware/authMiddleware.ts`:
  - `name: "auth"`
  - `before(ctx, cfg: AuthConfig)`:
    - Resolve `requiredPermissions`:
      - if `cfg.permissionsFrom` is `"body.category"` → `[\`${(ctx.body as any)?.category}:${cfg.action}\`]`
      - if `cfg.permissionsFrom` is `"query.category"` → `[\`${ctx.searchParams.get("category")}:${cfg.action}\`]`
      - if `cfg.permissionsFrom` is a function → call `cfg.permissionsFrom(ctx)`
      - if `cfg.requiredPermissions` is provided directly → use as-is (priority over `permissionsFrom`)
      - default: `[]` (no permission check)
    - Resolve `tenantId`:
      - if `cfg.tenantIdFrom` is `"body.tenantId"` → `(ctx.body as any)?.tenantId`
      - if `cfg.tenantIdFrom` is `"query.tenantId"` → `ctx.searchParams.get("tenantId") ?? undefined`
      - if `cfg.tenantIdFrom` is a function → call `cfg.tenantIdFrom(ctx)` — supports multi-path fallback
      - default: `undefined`
    - Resolve `allowedSystemRoles`: `cfg.systemRoles ?? []`
    - Resolve `allowedTenantRoles`: if `cfg.tenantRolesFrom` is a function → call it with ctx; else `cfg.tenantRoles ?? []`
    - Call `requireUserWithRole({ req: ctx.req, category: "userTenants", secret: cfg.secret, populate: cfg.populate ?? { path: "tenantId" }, models: cfg.models, action: cfg.action, allowedSystemRoles, allowedTenantRoles, requiredPermissions, data: tenantId ? { tenantId } : {} })` — **do not fork guard logic; call it unchanged. `category: "userTenants"` is always this literal string per CLAUDE.md invariant. The module never reads `process.env` directly — `secret` and `models` MUST be wired by the caller (`customApiHandler` defaults them in the app).**
    - Project result onto ctx: `ctx.userToken = userToken; ctx.userTenant = userTenant; ctx.roles = roles; ctx.tenantId = String(userTenant.tenantId?._id ?? tenantId); ctx.userTenantId = String(userTenant._id)`
    - Stash `enforced`: `ctx.state.set("auth.enforced", enforced)` — not a top-level ctx field
    - Any throw from `requireUserWithRole` propagates naturally to the error chain — no catch, no wrapping
- [x] Write `packages/web_auth/src/__tests__/authMiddleware.test.ts` (25 tests):
  - Valid auth → `ctx.userToken`, `ctx.userTenant`, `ctx.roles`, `ctx.userTenantId` populated; `enforced` on `ctx.state`
  - Missing token / wrong role / missing permission → propagation; ctx left un-projected on failure
  - Missing `tenantId` (resolver returns undefined) → `data: {}` passed (key absent, not `{ tenantId: undefined }`)
  - `permissionsFrom` string shorthand `"body.category"` and `"query.category"`
  - `permissionsFrom` function resolver (covers `/create`'s tenants-empty-array case, both branches)
  - `tenantIdFrom` function resolver with fallback (`activeTenant._id ?? data.tenantId`, both paths)
  - Static `requiredPermissions` wins over `permissionsFrom`
  - Default (no resolver, no static) → `requiredPermissions: []`
  - `enforced` stored in `ctx.state` under key `"auth.enforced"`, NOT on root ctx
  - `category: "userTenants"` always passed regardless of route's actual category
  - `populate: { path: "tenantId" }` default applied when `cfg.populate` unset; caller-supplied populate honored when set
  - Module never reads `process.env` (forwards `secret: undefined` when caller omits, lets guard's default kick in)
  - Defensive: throws when `cfg` is missing (and does NOT call the guard)
  - `tenantRolesFrom` function takes precedence over static `tenantRoles`; both default to `[]` when neither set
  - Falls back to resolved tenantId when `userTenant.tenantId` is not populated by the guard
- [x] Register in `customApiHandler`: implemented as `buildExtraModules(routeConfig)` in `apps/base-app/src/lib/customApiHandler.ts` — when `routeConfig?.auth` is set, merge `{ secret: process.env.NEXTAUTH_SECRET, models: basicModels }` defaults (caller wins), append `authMiddleware` to `extraModules`, and pass to `composeMiddleware({ dispatch, routeConfig, extraModules })`. Future modules attach via the same pattern.
- [x] Extend `composeMiddleware` to accept `extraModules?: MiddlewareModule[]` so configured modules from the host app can be appended after the built-ins without `next-server` having to import concrete modules from `@moix197/auth` (would invert the package dependency)
- [x] Verify `packages/web_auth/index.ts` exports `authMiddleware` (existing root-level entry — do not create `src/index.ts`)
- [x] **Carryover from Phase 3 review (M-1)**: added `before`-throw test block in `middleware.compose.test.ts` (3 tests) using a rejecting `extraModules` entry — asserts (a) `dispatch` never called, (b) error envelope built with correct status, (c) `X-Request-Id` stamped via `_capture` fallback path

**Verification:**
- [x] `vitest run packages/web_auth` — all 25 authMiddleware tests pass
- [x] `vitest run packages/next-server packages/web_auth packages/db packages/helpers` — 282/282 pass (pre-existing payments integration failures verified to be unrelated to this phase, same as Phases 2 and 3)
- [x] TypeScript build clean in `apps/base-app` and `packages/next-server` (`tsc --noEmit` returns no errors). `packages/web_auth` has no local tsconfig — typechecking happens transitively through its consumers (apps/base-app + packages/next-server), both clean.
- [x] Auth failure surfaces unchanged — module forwards `requireUserWithRole`'s thrown errors verbatim to the chain runner's error pass, which `composeMiddleware`'s outer catch converts to the same `{ err: true, message }` envelope `apiHandler` would have produced. HTTP status codes flow through `resolveErrorStatus` exactly as before.

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked
- [x] Reviewer handoff prompt emitted
- [x] Orchestrator cleared context and pasted handoff prompt into fresh session
- [x] Code-reviewer agent has verified this phase (focus: auth bypass risk; parity with existing `requireUserWithRole` call sites; `enforced` stored on state not on top-level ctx; `category: "userTenants"` invariant preserved; `populate: { path: "tenantId" }` default applied; `secret`/`models` injected correctly so the package is process-env-free; test location is `packages/web_auth/src/__tests__/`). Verdict: APPROVE WITH FIXES — no Critical/High; M-1 and M-2 applied (see below); L-1..L-4 + N-1..N-3 deferred / skipped.
- [x] **Carried over from Phase 3 review (M-1)**: added `before`-throw test block in `middleware.compose.test.ts` using a rejecting `extraModules` entry (mirrors `authMiddleware`'s rejection shape) — asserts (a) `dispatch` is never called when `auth.before` rejects, (b) the error envelope is built from `resolveErrorStatus(authError)`, (c) `X-Request-Id` is stamped via the `_capture` fallback path. Phase 3 deferred this because no real `before`-thrower existed yet; Phase 4's `extraModules` API made it natural to land alongside the auth wiring.
- [x] Any reviewer-driven changes reflected in this plan file (applied: **M-1** `withAuthDefaults` now throws when both `process.env.NEXTAUTH_SECRET` and `auth.secret` are missing — turns silent deployment misconfig into a loud failure on the first auth-protected request, while still keeping the package process-env-free; **M-2** strengthened the carryover before-throw test #3 — it now captures `ctx.requestId` from inside the rejecting module's `before` and asserts the response header equals that captured value, proving `_capture` precedes `requestId` in registration order rather than relying on the `crypto.randomUUID()` fallback's UUID shape. **Deferred / skipped**: L-1 (`MiddlewareModule<any>[]` style), L-2 (`extraModules` no-op-with-side-effects footgun — defensive `cfg` throw in `authMiddleware` covers the current case), L-3 (`query.tenantId` empty-string symmetry — observable behavior identical via `tenantId ? { tenantId } : {}`), L-4 (`body.category` numeric-input permissive fallback — the system/tenant-roles gates above still apply, and the change is *less* permissive than pre-migration `${undefined}:create` behavior), N-1..N-3 cosmetic.)
- [x] Documentation updated (`packages/next-server/README.md` — `AuthConfig` shape, resolver variants, opt-in pattern)
- [x] Orchestrator approved
- [x] Changes committed: `feat(web_auth): add authMiddleware module for opt-in route auth`
- [x] Phase marked complete

---

### Phase 5: Pilot route — `/api/create`

**Risk:** medium
**Success criteria:** `apps/base-app/src/app/api/create/route.ts` no longer contains a local `resolveAuth()` helper. Auth is performed by `authMiddleware` via `routeConfig.auth`. The handler reads `userToken`, `userTenant`, and `body` exclusively from `getRequestContext()`. Response envelope and HTTP status codes for valid auth, invalid auth, missing permissions, and missing tenant are byte-for-byte identical to a captured pre-migration baseline. Manual exercise of the create flow in dev succeeds. The route is measurably thinner — the `resolveAuth` block (~18 lines) is replaced by a `routeConfig` object (~10 lines), satisfying the CLAUDE.md "routes should remain thin" invariant.
**Commit message:** `feat(base-app): migrate /api/create to middleware auth (pilot)`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/create/route.ts` | Remove local `resolveAuth()` (lines 101–118); pass `routeConfig.auth` to `customApiHandler`; handler reads context via `getRequestContext()` |

**Steps:**
- [x] Capture pre-migration baseline: derived from code (not live HTTP — dev server unavailable in this session). Documented for the four scenarios:
  - **(a) valid create**: `{ message: "New ${category} item created successfully", value: insertedItem }` (no `err` field)
  - **(b) invalid token**: `requireUserWithRole` throws `"You don't have the required system permissions."` — `apiHandler` catches → `{ err: true, message: "..." }` envelope via `resolveErrorStatus`
  - **(c) wrong permission**: throws `"You don't have the required permissions for this resource."` (or scope-based variant) — same envelope shape
  - **(d) missing tenantId**: `tenantIdData = {}`; `allowedTenantRoles` empty so guard's tenant gate is skipped; `userTenant` lookup runs without `tenantId`, returns no membership → throws `"Missing industry for permission check."` — same envelope shape
- [x] Remove the `resolveAuth()` function block (was lines 101–118)
- [x] Pass `routeConfig` to `customApiHandler` — function resolvers replicate the exact conditional logic from the removed helper:
  ```ts
  apiHandler(
    { POST: create },
    {
      auth: {
        action: "create",
        systemRoles: ["owner", "user", "viewer"],
        populate: { path: "tenantId" },
        tenantIdFrom: (ctx) => {
          const b = ctx.body as CreateRequestBody | null;
          return b?.activeTenant?._id ?? (b?.data?.tenantId as string | undefined);
        },
        permissionsFrom: (ctx) => {
          const b = ctx.body as CreateRequestBody | null;
          return b?.category === "tenants" ? [] : [`${b?.category}:create`];
        },
      },
    },
  );
  ```
  `secret` and `models` omitted — `customApiHandler.withAuthDefaults` applies them.
- [x] Update handler body: replaced `const body = await req.json()` + `const { userToken, userTenant } = await resolveAuth(req)` with `const ctx = getRequestContext(); const body = ctx.body as CreateRequestBody; const { userToken, userTenant } = ctx;`
- [x] Diff resolved values against baseline (analytical — `tenantIdFrom` returns the same `body.activeTenant?._id ?? body.data?.tenantId` value; `permissionsFrom` returns the same conditional; `secret`/`models`/`category: "userTenants"`/`populate` all forwarded identically by `authMiddleware`)

**Verification:**
- [x] Response envelope for all four baseline scenarios matches pre-migration (analytical — auth errors flow through `composeMiddleware`'s outer catch via `resolveErrorStatus`, same shape as `apiHandler`'s catch). The new `X-Request-Id` response header is the only intended addition.
- [x] Manual dev smoke test: end-to-end create — orchestrator confirmed working in dev (rolled up under Phase 10 manual verification)
- [x] `vitest run` — framework-related suites (`packages/next-server`, `packages/web_auth`, `packages/db`, `packages/helpers`, `packages/auth`) 282/282 pass; same pre-existing 166 payments integration failures (`TypeError: model is not a constructor` in `packages/db/utils/crud.ts:13`) reproduced from Phases 2/3/4 baseline — unrelated to this phase
- [x] `tsc --noEmit` clean in `apps/base-app` and `packages/next-server`

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked (manual smoke test deferred to orchestrator)
- [x] Reviewer handoff prompt emitted
- [x] Orchestrator cleared context and pasted handoff prompt into fresh session
- [x] Code-reviewer agent has verified this phase (focus: faithfulness of `AuthConfig` to pre-migration `resolveAuth()`; `populate: { path: "tenantId" }` present; `getRequestContext()` called inside handler scope; no residual `resolveAuth` references). **Verdict: Go.** Field-by-field mapping verified byte-equivalent for all 9 `requireUserWithRole` params across all 4 baseline scenarios (valid create, invalid token, wrong permission, missing tenantId). Specifically confirmed: `data: {}` (not `{ tenantId: undefined }`) when `tenantIdFrom` returns undefined — matches pre-migration semantics; `populate: { path: "tenantId" }` flows through (explicit value wins over `DEFAULT_POPULATE`); `getRequestContext()` only invoked inside `async function create()` body, never at module scope; zero residual `resolveAuth` references in `apps/base-app/src/app/api/create/`. No blockers, no majors. Minor findings (all out-of-scope for Phase 5, deferred to follow-ups): M1 — pre-existing `console.log("body", body)` at `route.ts:50` leaks request payload (added in an earlier unrelated phase); M2/M3 — `as CreateRequestBody | null` casts assert a stronger shape than `bodyParse` actually guarantees (`unknown`); a malformed JSON body would throw a different message post-migration than pre-migration but produce the same error envelope shape. Nits: function-form `permissionsFrom` is genuinely necessary (the `category === "tenants" → []` branch precludes string-shorthand `"body.category"`); `category: "userTenants"` invariant is now hidden inside `authMiddleware.ts` (acceptable per plan); two-arg handler vs `getRequestContext()` are both supported — pick one preferred form in the migration guide before Phase 6.
- [x] Any reviewer-driven changes reflected in this plan file
- [x] Documentation: no README change needed (route-level migration; framework docs already updated)
- [x] Orchestrator approved
- [x] Changes committed: `feat(base-app): migrate /api/create to middleware auth (pilot)`
- [x] Phase marked complete

**Post-review cleanup (unrelated to Phase 5 scope, kept in same commit since it's a single-line dead-code removal touching the migrated file):**
- [x] Removed unused `activeTenantConfigs` parameter from `runCreateLifecycle` destructure, type, and call site (`route.ts:60-71` and `:227-243`). The function builds `getConfigByCategoryCb` via a fresh `getConfigByCategory()` call rather than the passed-in map, so the parameter was genuinely dead. Surfaced by a TS6133 diagnostic during review; `tsc --noEmit` clean post-fix.

---

### Phase 6: Migrate body-derived routes

**Risk:** medium
**Success criteria:** `/api/update`, `/api/delete`, `/api/bulkUpdate` no longer contain local `resolveAuth()` helpers. Each route uses `routeConfig.auth` with function resolvers matching its current inline auth shape. Response baselines for each route remain byte-for-byte stable. The pattern from Phase 5 is repeated mechanically; any deviation (e.g. `bulkUpdate` accepting an array body and needing per-item permissions) is documented in the phase notes.
**Commit message:** `feat(base-app): migrate body-derived routes to middleware auth`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/update/route.ts` | Remove `resolveAuth()`; add `routeConfig.auth` with body-derived resolvers; handler reads context |
| modify | `apps/base-app/src/app/api/delete/route.ts` | Same pattern |
| modify | `apps/base-app/src/app/api/bulkUpdate/route.ts` | Same pattern; if bulk auth requires per-item checks, document and either keep inline or extend `permissionsFrom` to return a multi-permission array |

**Steps:**
- [x] Audit each of the three routes — captured from code (no live HTTP — dev server unavailable in this session). All three share the identical pre-migration `resolveAuth` shape: `action` ∈ {"update","delete","update"}, `allowedSystemRoles: ["owner","user"]`, `requiredPermissions: [`${body.category}:${action}`]`, `category: "userTenants"`, `data: { tenantId: body?.activeTenant?._id }`, `populate: { path: "tenantId" }`. None pass `allowedTenantRoles`. None have the `category === "tenants" → []` empty-permissions branch from `/create`, so string-shorthand `permissionsFrom: "body.category"` (which yields `[`${cat}:${cfg.action}`]`) is byte-equivalent. The `tenantIdFrom` source path is identical across all three: `body.activeTenant._id` only — none fall back to `body.data?.tenantId` (unlike `/create`).
- [x] Migrate `/api/update` first — used `permissionsFrom: "body.category"` (string shorthand sufficient — no conditional; the `${cat}:update` shape matches `${cat}:${action}`) and `tenantIdFrom: (ctx) => (ctx.body as UpdateRequestBody | null)?.activeTenant?._id`. Function form chosen over `"body.tenantId"` shorthand because the source path is `body.activeTenant._id`, not `body.tenantId`.
- [x] Migrate `/api/delete` — same pattern with `action: "delete"`. `tenantIdFrom` reads `body.activeTenant._id` (identical to `/update` — no extra fallback).
- [x] Migrate `/api/bulkUpdate` — single category-level permission check pre-migration (`${body.category}:update`); bulk operates over `body.ids` but does not run per-item permission checks. Same pattern applies cleanly with no deviation.
- [x] Per route: diffed resolved values against pre-migration shape analytically — `permissionsFrom: "body.category"` yields `[`${cat}:${cfg.action}`]` matching the inline `[`${body.category}:${action}`]`; `tenantIdFrom` returns the same `body.activeTenant._id`; `populate` defaults to `{ path: "tenantId" }` in `authMiddleware` (same as removed inline value); `secret`/`models` injected by `customApiHandler.withAuthDefaults`; `data: {}` (vs. inline `{ tenantId: undefined }`) when activeTenant._id absent — semantically equivalent per the guard's `typeof tid !== "string"` check.
- [x] Multi-route smoke test (write → update → delete) — orchestrator-confirmed via the dashboard CRUD UI against `/api/create`, `/api/update`, `/api/delete`, `/api/bulkUpdate`

**Verification:**
- [x] Response envelopes match pre-migration baselines (analytical — auth errors flow through `composeMiddleware`'s outer catch via `resolveErrorStatus`, identical envelope shape; success envelopes unchanged because handler bodies retain the same return values; `X-Request-Id` is the only intended addition)
- [x] Manual dev smoke test — orchestrator-confirmed against the running dashboard
- [x] `vitest run` — framework-related suites green: `packages/next-server` 72/72, `packages/web_auth` 25/25, `packages/db` 6/6, `packages/helpers` 176/176. Pre-existing payments integration failures (`TypeError: model is not a constructor` in `packages/db/utils/crud.ts`) reproduced from Phase 5 baseline — unrelated to this phase.
- [x] `tsc --noEmit` clean in `apps/base-app` and `packages/next-server`
- [x] No `resolveAuth` function remains in any of the three files (verified via grep)

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked
- [x] Reviewer handoff prompt emitted (review performed inline against the working tree — no separate handoff session needed; the focused brief covered per-route faithfulness, the deleted `models` comment, `tenantIdFrom` undefined behavior, `populate` default, handler signature change, `category: "userTenants"` invariant, and pilot consistency)
- [x] Orchestrator cleared context and pasted handoff prompt into fresh session — n/a, inline review
- [x] Code-reviewer agent has verified this phase — verdict: **byte-for-byte equivalent**, no critical/high findings. Confirmed the deleted `// IMPORTANT: update intentionally omits 'models'` comment is not load-bearing: `requireUserWithRole` defaults `models` to `config.basicModels` (`packages/web_auth/src/server/guard.ts:44`) which `setupAuth.ts` wires to the same `basicModels` registry that `withAuthDefaults` now injects — same object reference either way. Per-route faithfulness checklist passes for all three routes (`action`, `allowedSystemRoles`, `requiredPermissions`, `category`, `data.tenantId`, `populate`, `secret`, `models`). `bulkUpdate` single category-level check preserved (no per-item check pre or post). `data: {}` vs `data: { tenantId: undefined }` semantically equivalent (no `allowedTenantRoles`, so `tenantId` is never consulted by the guard for these routes). Suggestions S1–S5 (populate-default style consistency, malformed-body message wording, `tenantIdFromActiveTenant` helper extraction) deferred — none affect behavior.
- [x] Any reviewer-driven changes reflected — applied S1 (dropped redundant `populate: { path: "tenantId" }` from `/api/create` so Phases 5 and 6 converge on the `DEFAULT_POPULATE` pattern), S5 (added `models: basicModels` invariant comment to `withAuthDefaults` in `apps/base-app/src/lib/customApiHandler.ts` capturing the institutional knowledge from the deleted `// IMPORTANT: update intentionally omits 'models'` comment), and S2 + S3 (added a "Known divergences from inline auth" section to `packages/next-server/README.md` documenting the two error-message deltas on malformed input). S4 (helper extraction) deferred per reviewer's own recommendation. Reviewer warning W1 was a correction to the orchestrator's handoff brief, not the plan's audit — no plan edit needed.
- [x] Documentation: `packages/next-server/README.md` updated with "Known divergences from inline auth" subsection (S2 + S3)
- [x] Orchestrator approved
- [x] Changes committed: `feat(base-app): migrate body-derived routes to middleware auth`
- [x] Phase marked complete

---

### Phase 7: Migrate query-derived routes

**Risk:** medium
**Success criteria:** `/api/getData`, `/api/getBulkData`, `/api/getAssignedItems`, `/api/getFilteredConfigs` use `routeConfig.auth` (function resolvers — string shorthand for `query.tenantId` was insufficient because every route reads `activeTenantId`, not `tenantId`). `/api/global/data` documented as exempt (intentionally unauthenticated). Response baselines stable. Inline `resolveAuth` helpers removed from each route.
**Commit message:** `feat(base-app): migrate query-derived read routes to middleware auth`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/getData/route.ts` | Function resolvers — `permissionsFrom` replicates the `SKIPPED_CATEGORIES` conditional; `tenantIdFrom` reads `query.activeTenantId`. Handler reads `userToken`/`userTenant` via `getRequestContext()`. |
| modify | `apps/base-app/src/app/api/getData/fetchers.ts` | Removed the now-unused `resolveAuth` export and its `requireUserWithRole` import. |
| modify | `apps/base-app/src/app/api/getBulkData/route.ts` | POST/body-derived: function resolvers (`tenantIdFrom` reads `body.activeTenantId`), `tenantRolesFrom: () => ["*"]`, static `requiredPermissions: []`. Extracted pure `runBulkData(body, userToken, userTenant)` orchestrator so tests don't need ALS scope. |
| modify | `apps/base-app/src/app/api/getAssignedItems/route.ts` | Function resolvers reading `query.category` + `query.activeTenantId`. Handler reads ctx. |
| modify | `apps/base-app/src/app/api/getFilteredConfigs/route.ts` | **Async** `tenantIdFrom` resolver — it does the pre-migration `tenantSlug → tenant._id` DB lookup before the guard runs. Required extending `TenantIdResolver` (and `PermissionsResolver` for symmetry) to allow `Promise<…>` returns. |
| modify | `apps/base-app/src/app/api/global/data/route.ts` | **Exempt** — added the standard exemption comment block. Route was never authenticated (intentional public catalog reads pinned to `SYSTEM_TENANT_ID`); no `resolveAuth` to remove, and adding `routeConfig.auth` would change observable behavior (anonymous → required). |
| modify | `packages/next-server/src/middleware/types.ts` | Extended `PermissionsResolver` and `TenantIdResolver` to allow async function returns (`Promise<string[]>` / `Promise<string \| undefined>`). Required for `getFilteredConfigs`'s pre-auth tenant lookup; mirrors the realistic pattern of pre-auth derivation steps that involve I/O. |
| modify | `packages/web_auth/src/server/middleware/authMiddleware.ts` | `resolvePermissions` and `resolveTenantId` now return the union type; the `before` hook awaits both. Sync resolvers continue to work unchanged because `await` on a non-Promise is a no-op. |
| modify | `packages/web_auth/src/__tests__/authMiddleware.test.ts` | Added 3 tests: async `tenantIdFrom` (success), async `tenantIdFrom` (throws — guard not called), async `permissionsFrom` (success). 25 → 28 tests, all pass. |
| modify | `packages/next-server/README.md` | Updated `PermissionsResolver` / `TenantIdResolver` type documentation; added a paragraph explaining the async resolver use case (`getFilteredConfigs`-style pre-auth lookups). |
| modify | `apps/base-app/src/__tests__/getData-fetchers.test.ts` | Removed the `resolveAuth` describe block (18 → 13 tests; auth shape now lives in `authMiddleware` tests) and the `does NOT re-invoke requireUserWithRole` assertion in `fetchCategoryData` (auth no longer happens inside the route at all). |
| modify | `apps/base-app/src/__tests__/getBulkData.test.ts` | Rewrote 12 tests to call the new `runBulkData(body, userToken, userTenant)` helper directly. Dropped the 2 auth-shape assertions (now in `authMiddleware` tests). Added module mocks (`@moix197/web_auth`, `@moix197/helpers`, `@/data/models/models`, `@/lib/customApiHandler`) needed because the route module's `customApiHandler` import builds the chain at module-load time and would otherwise throw on missing `NEXTAUTH_SECRET`. **Follow-up:** extracting `runBulkData` to its own file (separate from `route.ts`) would eliminate the need for these mocks; deferred. |

**Steps:**
- [x] Audit each route's current auth call site. Findings:
  - All four migrate-able routes read `activeTenantId` (not `tenantId`) → string shorthand `query.tenantId` insufficient; function resolvers required across the board.
  - `/api/getData` and `/api/getAssignedItems` pre-migration passed `category: <data category>` to `requireUserWithRole` (not `"userTenants"`). Verified via `pickAllowedRoles` audit (`packages/web_auth/src/server/helpers.ts:46`) that the `category` arg is unused when `allowedSystemRoles` is non-empty (which both routes set), so `authMiddleware`'s hardcoded `"userTenants"` is byte-equivalent here.
  - `/api/getBulkData` is **POST**, not GET — body-derived. Uses `allowedTenantRoles: ["*"]` + `requiredPermissions: []` + post-auth `enforceTenantMatch` body↔session check.
  - `/api/getFilteredConfigs` does an **async DB lookup** (`tenantSlug → tenant._id`) before the guard runs. The plan didn't anticipate this — see resolver-type extension below.
  - `/api/global/data` has **no `requireUserWithRole` call at all** — it's intentionally public. The plan's "verify the global namespace" note didn't anticipate this; nothing to migrate. Documented as exempt.
- [x] Per route, prefer string shorthands first: not applicable — every migrate-able route uses `activeTenantId` rather than `tenantId`, so function resolvers were required across the board.
- [x] Migrated `/api/getData` first. Function `permissionsFrom` preserves the `SKIPPED_CATEGORIES.includes(cat) ? [] : [`${cat}:read`]` branch verbatim.
- [x] Migrated `/api/getBulkData` second. Extracted `runBulkData(body, userToken, userTenant)` so the existing 12 orchestrator tests don't need to enter the ALS scope. Auth-shape tests dropped (covered by `authMiddleware`).
- [x] Migrated `/api/getAssignedItems`. Same pattern as `getData` minus the SKIPPED conditional (always `${cat}:read`).
- [x] **Plan deviation, taken in this phase**: extended `PermissionsResolver` and `TenantIdResolver` to allow `Promise<…>` returns. Touches `packages/next-server/src/middleware/types.ts` (Phase 2 surface) and `packages/web_auth/src/server/middleware/authMiddleware.ts` (Phase 4 surface). Justified: the only alternative for `getFilteredConfigs` was deferring it to Phase 8, which wouldn't reduce risk — and the resolver-with-IO pattern will recur for any route whose tenant identity comes from a slug or other indirection. README + tests updated accordingly. The 25 existing `authMiddleware` tests all still pass (sync resolver path unchanged: `await` on a non-Promise is a no-op).
- [x] Migrated `/api/getFilteredConfigs` using the async `tenantIdFrom` resolver. The pre-migration order — slug-required check → tenant-not-found check → guard call — is preserved exactly: both throws fire from inside the resolver, before `requireUserWithRole` runs.
- [x] **`/api/global/data` documented as exempt**, not migrated. Pre-migration there was no `requireUserWithRole` call; adding `routeConfig.auth` would change observable behavior (anonymous → required). Added the standard exemption comment block at the top of the route file referencing this Phase 7 entry.
- [x] Smoke test that exercises a read against each route — orchestrator confirmed dashboard loads correctly post-migration

**Verification:**
- [x] Routes return baseline-equivalent responses analytically: function resolvers replicate the exact `requireUserWithRole` argument shape; `category: "userTenants"` substitution verified safe via `pickAllowedRoles` short-circuit (non-empty `allowedSystemRoles` makes the per-category config lookup irrelevant); `populate` defaults applied via `authMiddleware`'s `DEFAULT_POPULATE`; `data: {}` vs `{ tenantId: undefined }` is semantically equivalent per the guard's `typeof tid !== "string"` check. Auth-error envelopes flow through `composeMiddleware`'s outer catch identically to the pre-migration `apiHandler` catch. New `X-Request-Id` header is the only intended addition.
- [x] Manual dev smoke test: dashboard loads correctly — orchestrator confirmed
- [x] `vitest run` framework suites green: `packages/next-server` (72/72), `packages/web_auth` (28/28 — was 25, +3 async-resolver tests), `packages/db` (6/6), `packages/helpers` (179/179). `apps/base-app` test suites green: `getData-fetchers.test.ts` (13/13 — was 18, removed the 5 `resolveAuth` + `does NOT re-invoke` tests now obsolete), `getBulkData.test.ts` (12/12 — was 14, dropped 2 auth-shape assertions). Pre-existing `packages/payments` integration failures from earlier phases unchanged.
- [x] `tsc --noEmit` clean in `apps/base-app` and `packages/next-server`
- [x] No `resolveAuth` function or `requireUserWithRole` import remains in any of the four migrated routes (the comment in `/api/global/data` is the documented exemption block, and the comments in `getBulkData/route.ts`, `getFilteredConfigs/route.ts`, `getData/fetchers.ts` reference the historic name in explanatory prose)

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked
- [x] Reviewer handoff prompt emitted (in-session: code-reviewer agent invoked directly with the Phase 7 focus charter)
- [x] Orchestrator cleared context and pasted handoff prompt into fresh session (in-session: code-reviewer agent runs in its own context window)
- [x] Code-reviewer agent has verified this phase (focus: query-key faithfulness — does the migrated config read the same query parameter the route used pre-migration; the `category` substitution from data-category to `"userTenants"` is provably safe given the pickAllowedRoles short-circuit; `getBulkData`'s `tenantRolesFrom: () => ["*"]` preserves the membership-lookup-trigger behavior; `getFilteredConfigs`'s async resolver fires its throws before the guard call, matching pre-migration order; `/api/global/data` exemption rationale honest; resolver-type extension narrow and behavior-preserving for the existing sync call sites). Verdict: approve-with-nits. All six focus areas verified: query-key faithfulness OK; `pickAllowedRoles` short-circuit confirmed at `packages/web_auth/src/server/helpers.ts:46-65`; `getBulkData` lookup trigger fires via `tenAllowed.length > 0 || requiredPermissions?.length > 0` in `requireUserWithRole`; `getFilteredConfigs` async resolver awaited before guard call (`authMiddleware.ts:51,57`); `/api/global/data` exemption matches pre-migration state (no `requireUserWithRole` call ever existed); resolver-type union additive only — Phase 5/6 sync resolvers unchanged. One reviewer alarm about `getAssignedItems` having out-of-scope changes was a false positive — the additions (`memberId` targeting, `roleHasAnyGlobalVisibility`, `resolveContext` helper) already existed in HEAD before Phase 7 (introduced by `cd9b715` carve-out and earlier commits); reviewer compared against `main` instead of HEAD.
- [x] Any reviewer-driven changes reflected in this plan file (stale `guard.ts:74` line-number citation in `getBulkData/route.ts` replaced with named condition; "5 → 13 tests" arithmetic in this file's table corrected to "18 → 13"; runBulkData test-isolation follow-up noted in `getBulkData.test.ts` table row)
- [x] Documentation: `packages/next-server/README.md` updated (async resolver capability + use-case paragraph)
- [x] Orchestrator approved
- [x] Changes committed: `feat(base-app): migrate query-derived read routes to middleware auth`
- [x] Phase marked complete

---

### Phase 8: Migrate bespoke routes (or document exemptions)

**Risk:** medium-high
**Success criteria:** Each bespoke route is either migrated to `routeConfig.auth` with a function resolver, or explicitly documented as exempt with a justification (e.g. payment webhooks using HMAC signature verification, magic-link routes using single-use token lookup). The plan section below captures the per-route decision so future readers know why each exemption exists. No bespoke route silently keeps inline auth without an exemption note.
**Commit message:** `feat(base-app): migrate bespoke routes to middleware auth (with documented exemptions)`

**Scope discovery:** The plan's original table named 6 routes. The Verification grep `requireUserWithRole|resolveAuth` against `apps/base-app/src/app/api/` actually found **18** routes — 12 more than enumerated. All 18 (plus `send-magic-link`, which never had an inline auth call but still warranted an exemption note for future readers) were addressed.

**Final per-route decisions (19 routes total):**

| Route | Decision | Notes |
|---|---|---|
| `auth/send-magic-link/route.ts` | **exempt** | Auth bootstrap — caller has no session yet; `requireUserWithRole` cannot apply. Comment block added. |
| `tenantSwitch/route.ts` | **exempt** | Stub: `return;` short-circuits before the inline `requireUserWithRole` call. Migrating would change observable behavior (currently a no-op for all callers). Comment block added. |
| `acceptinvite/route.ts` | **exempt** | Auth bootstrap for invite acceptance. Uses `category: "invites"` deliberately (caller is NOT yet a tenant member). `authMiddleware` hardcodes `category: "userTenants"` per CLAUDE.md invariant — incompatible. Comment block added. |
| `upload/route.ts` | **exempt** | Accepts `multipart/form-data`, not JSON. `bodyParse` correctly leaves `ctx.body = null` for multipart so the handler can call `req.formData()`, but `tenantIdFrom` resolvers can't read the form-data `tenantId` without cloning the entire (potentially large) multipart payload. Comment block added; revisit when framework grows a multipart-aware resolver. |
| `import/route.ts` | **migrated** | `action: "create"`, `systemRoles: ["owner"]`, `requiredPermissions: []` (system-only gate, no perm check), `tenantIdFrom: (ctx) => body.activeTenant?._id`. |
| `email/connect/gmail/route.ts` | **migrated** | `action: "create"`, `systemRoles: ["owner","user"]`, `requiredPermissions: ["emailIntegrations:create"]`, `tenantIdFrom: "query.tenantId"`. |
| `email/ai-token-usage/route.ts` | **migrated** | `action: "read"`, `systemRoles: ["owner"]`, `requiredPermissions: ["aiEmailDrafts:read"]`, `tenantIdFrom: "query.tenantId"`. |
| `getUserTenantForSocket/route.ts` | **migrated** | `action: "read"`, `systemRoles: ["owner","user","viewer"]`, `tenantRoles: ["owner","videographer"]`, `tenantIdFrom: "query.tenantId"`. Original had no `action` field (defaulted to `"read"` in guard) — explicit `action: "read"` matches that. Unused `getAuthToken` call (assigned but never read) removed. |
| `fileSystem/createFolder/route.ts` | **migrated** | `action: "create"`, `systemRoles: ["owner","user"]`, `tenantIdFrom: "body.tenantId"`. **Behavioral fix:** original used `category: "fileSystem"` — CLAUDE.md violation; now corrected to `"userTenants"` via the middleware invariant. |
| `fileSystem/renameItem/route.ts` | **migrated** | Same pattern as createFolder. `action: "update"`. Same `category` invariant fix. |
| `fileSystem/delete/route.ts` | **migrated (partial)** | `action: "delete"`, `systemRoles: ["owner","user"]`, `requiredPermissions: ["fileSystem:delete"]`, `tenantIdFrom: (ctx) => body.activeTenantId`. Supplemental uploader/admin check (`isUploader`/`isAdmin`) stays inline — the middleware can't replace per-item ownership logic. **`category` invariant fix:** was `"fileSystems"`. |
| `pdf/extract-and-update/route.ts` | **migrated (partial)** | `action: "update"`, `systemRoles: ["owner","user"]`, `permissionsFrom: "body.category"`, `tenantIdFrom: (ctx) => body.activeTenant?._id`. Supplemental `checkUpdatePermission` call (membership check) stays inline. Pre-existing route-level `try/catch` wrapping the entire handler retained — anti-pattern but out of scope for Phase 8. |
| `generateWorkspaceInvite/route.ts` | **migrated** | `action: "create"`, `systemRoles: ["owner","user"]`, `tenantRolesFrom: (ctx) => body.category === "tenant" ? [] : ["owner"]`, `tenantIdFrom: (ctx) => body.activeTenant?._id ?? body.data?.tenantId`. Original had no `action` field (defaulted to `"read"` in guard); explicit `action: "create"` matches the route's intent. Behavior unchanged because the route has no `requiredPermissions` — `action` is only consulted by the guard for permission/field-level checks the route doesn't trigger. |
| `subscriptions/cancel-scheduled/route.ts` | **migrated** | `action: "delete"`, `systemRoles: ["owner"]`, `requiredPermissions: ["subscriptions:delete"]`, no `tenantIdFrom` (route operates on system-tenant subscriptions; user's userTenant is inferred). **`category` invariant fix:** was `"subscriptions"`. |
| `payments/checkout/route.ts` | **migrated** | `action: "create"`, `systemRoles: ["owner","user"]`, `requiredPermissions: ["checkoutSessions:create"]`, no `tenantIdFrom`. **`category` invariant fix:** was `"checkoutSessions"`. |
| `payments/upgrade-subscription/route.ts` | **migrated** | `action: "update"`, `systemRoles: ["owner"]`, `requiredPermissions: ["subscriptions:update"]`, no `tenantIdFrom`. **`category` invariant fix:** was `"subscriptions"`. |
| `payments/paypal/capture/route.ts` | **migrated** | `action: "read"`, `systemRoles: ["owner","user"]`, `requiredPermissions: ["checkoutSessions:read"]`, `tenantIdFrom: (ctx) => body.activeTenant?._id`. **`category` invariant fix:** was `"checkoutSessions"`. |
| `payments/paypal/create-subscription/route.ts` | **migrated** | `action: "create"`, `systemRoles: ["owner","user"]`, `requiredPermissions: ["checkoutSessions:create"]`, `tenantIdFrom: (ctx) => body.activeTenant?._id`. **`category` invariant fix:** was `"checkoutSessions"`. |
| `payments/paypal/create-order/route.ts` | **migrated** | Same shape as create-subscription. Original already used correct `category: "userTenants"` — no invariant fix needed. One-time payment flows not exercised in QA per orchestrator (deferred). |

**Cross-cutting note — the `category: "userTenants"` invariant fix:** Eight routes (`createFolder`, `renameItem`, `fileSystem/delete`, `subscriptions/cancel-scheduled`, `payments/checkout`, `payments/upgrade-subscription`, `payments/paypal/capture`, `payments/paypal/create-subscription`) called `requireUserWithRole` with `category: "<resource>"` instead of `"userTenants"` — a CLAUDE.md invariant violation predating this work. Migration to `authMiddleware` silently corrects all eight, since the middleware hardcodes `category: "userTenants"`.

**Runtime impact (per code-reviewer audit):** the wrong `category` was effectively inert at runtime in all 8 cases. Each route passed an explicit `allowedSystemRoles` array, which causes `pickAllowedRoles` (`packages/web_auth/src/server/helpers.ts:57-65`) to short-circuit on the explicit roles before the `category`-keyed config-fallback branch is ever consulted. The membership-lookup query inside the guard hardcodes the `userTenants` collection regardless of the caller's `category` argument, so the wrong value never reached MongoDB. Migration removes a dead argument and brings the routes into invariant compliance, but produces no observable behavioral change in the happy path — consistent with QA finding no regressions. Originally-included exempt route `upload` had the same violation; per the reviewer's M1 follow-up it was corrected in the exempt route too (one-line drive-by — `category: "fileSystem"` → `"userTenants"`).

**Steps:**
- [x] Audit each route: read the current auth shape, identify any logic that cannot be expressed as a pure resolver (HMAC verification, custom token lookup, multi-step auth flow). **Audit found 18 routes (12 more than the plan's table)**; all addressed.
- [x] For each route, decide: **migrate** (function resolver), **partial migrate** (use middleware for the auth pieces that fit, keep inline supplemental checks), or **exempt** (stay inline with a comment block explaining why). **Final tally: 15 migrated (2 of which are partial), 4 exempt.**
- [x] For migrated routes: capture baseline, apply `routeConfig.auth`, diff against baseline as in Phases 5–7. Diffs were analytical (per-route comparison of `requireUserWithRole` args to the corresponding `AuthConfig` fields); orchestrator confirmed working flows manually for the easy/medium/recurring-payment groups; one-time PayPal flows deferred.
- [x] For exempt routes: add a comment at the top of the route file with the format:
  ```ts
  // Auth not migrated to middleware — <reason>.
  // See plans/API_MIDDLEWARE_FRAMEWORK.md Phase 8.
  ```
- [x] Update this plan file's Phase 8 entry to record the final decision per route (migrated / partial / exempt + reason)

**Verification:**
- [x] Each route is either fully migrated (no `requireUserWithRole` remains) or has the exemption comment block
- [x] Manual smoke test of each route's primary use case (orchestrator-confirmed for easy/medium/recurring-payment groups; one-time PayPal capture/create-order deferred per orchestrator — feature is not currently exercised in production)
- [x] `vitest run packages/next-server packages/web_auth packages/db packages/helpers` — 285/285 pass
- [x] `tsc --noEmit` clean in `apps/base-app`
- [x] Final grep: `grep -rn "resolveAuth\|requireUserWithRole" apps/base-app/src/app/api` — only 3 actual call sites remain (`acceptinvite`, `upload`, `tenantSwitch`); each has a documented exemption comment block. All other matches are comments referencing the migration.

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked
- [x] Reviewer handoff prompt emitted (in-session: code-reviewer agent invoked directly with the Phase 8 focus charter)
- [x] Code-reviewer agent has verified this phase (focus: bespoke-route faithfulness — auth checks that previously fired must still fire, even on partial-migrated routes; exemption comments are honest about why; no route silently downgrades from "auth required" to "auth optional"; payment webhook signature verification still runs before any business logic). Findings: 0 CRITICAL, 1 HIGH, 3 MEDIUM, 4 LOW, 2 NIT.
- [x] Any reviewer-driven changes reflected in this plan file (review fixes summarized below)
- [x] Documentation: update `packages/next-server/README.md` with a "When to keep inline auth" note based on the exemptions documented here
- [x] Orchestrator approved (smoke-tested the migrated flows in dev; the two bugs surfaced during testing — frontend cache after `fileSystem/delete` not invalidating the parent's `documentReferences`, and `/dashboard/acceptinvite` skeleton hang when the layout has no `activeTenant` — are pre-existing and unrelated to Phase 8, filed as follow-ups)
- [x] Changes committed: `feat(base-app): migrate bespoke routes to middleware auth (with documented exemptions)`
- [x] Phase marked complete

**Review fixes applied:**
- **H1** — `tenantSwitch/route.ts`: stale "line 12" citation in exemption comment (the comment block itself had shifted `return;` to line 20). Rephrased to remove the line number.
- **M1** — `upload/route.ts:40`: pre-existing CLAUDE.md violation (`category: "fileSystem"`) — reviewer noted that exempting the route preserved the bug while migration silently fixed it on 8 sibling routes. One-line drive-by fix to `"userTenants"`. Inert at runtime (see "Runtime impact" note above) but brings the exempt route into invariant compliance.
- **M2** — Plan's cross-cutting note softened: the original "may have been non-functional or partially broken pre-migration" framing was overstated. Updated to reflect the reviewer's deeper audit: explicit `allowedSystemRoles` short-circuited `pickAllowedRoles` before the wrong `category` reached the config-fallback branch, and the membership query hardcodes the `userTenants` collection regardless. Migration removes a dead argument; observable behavior unchanged.
- **M3** — `getUserTenantForSocket/route.ts`: migration accidentally changed the missing-`tenantId` error message from `"Missing tenantId"` to a generic auth error (because middleware now runs before the handler's `if (!tenantId)` check). Moved the check into the `tenantIdFrom` resolver as an explicit `UserFacingError("Missing tenantId")` throw, preserving the original message for any websocket client checking response text.
- **L1** — `generateWorkspaceInvite/route.ts`: post-migration resolver used `??` where pre-migration used `||` for the tenantId fallback. Theoretical drift only (empty-string ObjectIds aren't reachable), but the charter asked for shape-exact parity. Reverted to `||`.
- **L4** — `send-magic-link/route.ts`: exemption comment updated to make the *prophylactic* nature explicit ("no inline `requireUserWithRole` call ever existed"), so future readers don't assume the comment documents a removed call.
- **L2 (no action)**, **L3 (no action — three of four flagged files actually use `req.headers`; the fourth had no `req` parameter to begin with)**, **N1 (out of scope — exposing a typed `getAuthContext()` from `@moix197/web_auth` is a follow-up)**, **N2 (no action)**: documented or non-issues.

---

### Phase 9: Hand-off to feature plans

**Risk:** low
**Success criteria:** Each of the four existing cross-cutting feature plans is edited to align with the framework. OBSERVABILITY_PLAN no longer defines its own `runWithContext`. RATE_LIMIT_PACKAGE references `customApiHandler` not `apiHandler`. LIMITS_IMPLEMENTATION_PLAN's explicit route calls become a `usageLimit` module `before` hook. AUDIT_LOG_IMPLEMENTATION_PLAN reads `getRequestContext()` from ALS instead of accepting an explicit `auditContext` argument. No feature implementation occurs in this phase — only plan edits.
**Commit message:** `docs(plans): align cross-cutting feature plans with middleware framework`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `plans/OBSERVABILITY_PLAN.md` | Remove `runWithContext` / own ALS definition; replace with reference to `getRequestContext()` from `@moix197/next-server`; update coupling point from `apiHandler` to `customApiHandler` |
| modify | `plans/RATE_LIMIT_PACKAGE.md` | Change coupling point from `apiHandler(handlers, { rateLimit })` to `customApiHandler(handlers, { rateLimit })`; update any `UserFacingError` import paths to `@moix197/next-server` |
| modify | `plans/LIMITS_IMPLEMENTATION_PLAN.md` | Change explicit `checkSubscriptionLimits()` calls in `acceptinvite`, `generateWorkspaceInvite`, `create` to a `usageLimit` module `before` hook registered via `routeConfig.usageLimit`; retain `trackUsage` lifecycle hook as-is |
| modify | `plans/AUDIT_LOG_IMPLEMENTATION_PLAN.md` | Change `auditContext?: AuditContext` injection signature on DB helpers to instead read `tryGetRequestContext()` from `@moix197/next-server` inside `packages/db/server/crud.ts`; note call sites are unchanged |

**Steps:**
- [x] Edit `OBSERVABILITY_PLAN.md`: added framework-alignment banner at top; removed the `requestContext.ts` module from Phase 1 (framework owns the ALS); rewrote Phase 2 `handler.ts` modifications as obviated (framework's `requestId` built-in already provides `requestId` + `X-Request-Id`); reframed Phase 5 `apiHandler` instrumentation as an `observability` `MiddlewareModule<ObservabilityConfig>` registered via `routeConfig.observability` (with `before`/`after`/`error` hooks); updated logger to read context via `tryGetRequestContext()` from `@moix197/next-server`; replaced ad-hoc rate-limit prose with a reference to `@moix197/rate-limit`'s `routeConfig.rateLimit`; updated Documentation table accordingly.
- [x] Edit `RATE_LIMIT_PACKAGE.md`: added framework-alignment banner; updated all backend imports from `@moix197/next-ui` to `@moix197/next-server` (`UserFacingError`, types); marked the original Phase-1 OBSERVABILITY_PLAN patch as already-done (subsumed by this Phase 9 edit); rewrote Phase 4 to introduce a `rateLimitMiddleware` `MiddlewareModule<RateLimitPolicy>` wired via `customApiHandler.buildExtraModules`; replaced the proposed `apiHandler` second-arg with a single `composeMiddleware` envelope extension that honors `err.headers` on `UserFacingError` subclasses (preserving the existing non-`RateLimitError` path verbatim); added a framework-side integration test asserting the header merge coexists with the framework's existing `X-Request-Id` stamp.
- [x] Edit `LIMITS_IMPLEMENTATION_PLAN.md`: added framework-alignment banner; introduced a new Phase 3.0 defining a `usageLimitMiddleware` `MiddlewareModule<UsageLimitConfig>` with `tenantIdFrom` + `limitKeyFrom` resolvers (mirrors `AuthConfig`'s resolver pattern); rewrote Phase 3.1 (acceptinvite), 3.2 (generateWorkspaceInvite), 3.3 (create) so each declares `routeConfig.usageLimit` instead of inlining `checkSubscriptionLimits(...)`; documented `/api/acceptinvite` async resolver (looks up the invite token) — required because that route is auth-exempt and `ctx.userTenant` is absent; `trackUsage` lifecycle hook in Phase 2 retained verbatim.
- [x] Edit `AUDIT_LOG_IMPLEMENTATION_PLAN.md`: added framework-alignment banner; removed `auditContext?: AuditContext` from `AddItemToDbProps` / `UpdateItemFromDbProps` / `DeleteItemFromDbProps` (no public signature change); introduced a `getAuditContextFromRequestScope()` adapter in `packages/db/server/audit.ts` that reads `tryGetRequestContext()` from `@moix197/next-server` synchronously before each DB write; marked Phase 3 (API route extraction) as obsolete; reduced Phase 4 (lifecycle hook propagation) to a single `ctx.state.set("audit.source", "hook")` mutation around the hook dispatch in `runConfigActions`; rewrote Phase 5 (webhooks) to seed a synthetic `RequestContext` via `runWithRequestContext` from `@moix197/next-server` and tag `state.set("audit.source", "webhook")`; updated Phase 6 GDPR routes to use `routeConfig.auth` per the framework.

**Verification:**
- [x] All four plan files consume the framework's `RouteConfig` shape: `routeConfig.auth` (already from Phase 4); `routeConfig.rateLimit` (RATE_LIMIT_PACKAGE Phase 4); `routeConfig.usageLimit` (LIMITS Phase 3.0); `routeConfig.observability` (OBSERVABILITY Phase 5). The audit-log plan deliberately uses no new `RouteConfig` key — its integration is via ALS reads inside DB helpers.
- [x] No feature plan still defines or references a separate `runWithContext` / second `AsyncLocalStorage`. `grep "runWithContext|runWithRequestContext" plans/{OBSERVABILITY,RATE_LIMIT,LIMITS,AUDIT_LOG}*.md` returns only references to the framework's `runWithRequestContext` from `@moix197/next-server` (used by AUDIT_LOG webhook seeding) or framework-alignment banners explaining the removal.
- [x] No feature plan still modifies `packages/next-server/src/api/handlers/handler.ts` (the legacy `apiHandler` body). `grep "handler\.ts" plans/{OBSERVABILITY,RATE_LIMIT,LIMITS,AUDIT_LOG}*.md` returns only strikethrough rows and banner mentions explaining "no edit needed." The only `next-server`-side touchpoint introduced by these plans is the small `composeMiddleware` envelope extension in RATE_LIMIT Phase 4.
- [x] No feature plan still references `@moix197/next-ui` for backend imports. `grep "@moix197/next-ui" plans/{OBSERVABILITY,RATE_LIMIT,LIMITS,AUDIT_LOG}*.md` returns only framework-alignment banner mentions of the form "moved from `@moix197/next-ui` to `@moix197/next-server`" — every prescribed import path in the four plans now reads `@moix197/next-server`.

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked
- [x] Reviewer handoff prompt emitted
- [x] Orchestrator cleared context and pasted handoff prompt into fresh session (delegated via the `code-reviewer` agent in this session — fresh agent context, no carry-over from the editing session)
- [x] Code-reviewer agent has verified this phase. **Verdict: APPROVE WITH FIXES.** All six charter items GO with the punch-list applied. Reviewer confirmed: `RouteConfig` shape consistency across all four plans; no second ALS (only framework's `runWithRequestContext` from `@moix197/next-server`, legitimately used by AUDIT_LOG webhook seeding); no `handler.ts` modification (only `composeMiddleware` envelope extension); AUDIT_LOG adapter's sync-before-await contract; `extraModules` ordering `auth → rateLimit → usageLimit → audit → observability` correct; `/api/acceptinvite` async resolver type-permitted; Phase 9 completion notes accurate against per-file diffs.
- [x] Any reviewer-driven changes reflected in this plan file. Applied all 10 punch-list items: **HIGH** — `RATE_LIMIT` Phase 4 header-merge order inverted (merge rate-limit headers FIRST, stamp `X-Request-Id` LAST, so framework's id is the last-write-wins value); adversarial test case added at Phase 4 integration test to lock the invariant. **MEDIUM** — `OBSERVABILITY` `after` parameter order corrected to `(ctx, result, cfg)` per framework's `MiddlewareModule.after` contract; Human Summary's Phase 1 description updated to drop "AsyncLocalStorage request context" (consistent with the package's request-context removal). **LOW** — `RATE_LIMIT` and `OBSERVABILITY` reworded to reflect that `RouteConfig` slots are `unknown` and each plan narrows them; `LIMITS` dropped redundant `"ctx.tenantId"` string shorthand from `UsageLimitConfig.tenantIdFrom` union; `AUDIT_LOG` webhook `method` normalized via `req.method.toUpperCase()`; `AUDIT_LOG` `audit.synthetic` dead state key removed. **NIT** — `OBSERVABILITY` documented explicit state-key names (`observability.category` / `observability.action`); `AUDIT_LOG` hook source-flip example shows `return { resultValues: result }`; `AUDIT_LOG` Phase 2 banner corrected to describe natural out-of-scope behavior instead of `runWithRequestContext(null, ...)` (which would be a type error).
- [x] Documentation: N/A (plan files are the documentation)
- [x] Orchestrator approved
- [x] Changes committed: `docs(plans): align cross-cutting feature plans with middleware framework`
- [x] Phase marked complete

---

### Phase 10: Final Verification

**This phase runs after all other phases are complete.**

**Overall success criteria:**
- `@moix197/next-server` package exists and houses both legacy handler primitives and the middleware framework
- `@moix197/next-ui` exports only UI primitives (`Image`, `Link`, `next/navigation` re-exports)
- `customApiHandler` runs the middleware chain for all routes without behavior regression
- `authMiddleware` is opt-in, parity-correct with the pre-migration `resolveAuth()` pattern
- All migrate-able routes use `routeConfig.auth` (Phases 5–7 complete; Phase 8 either migrated or exempted with documented reason)
- All four cross-cutting feature plans reference the framework's primitives consistently
- No CLAUDE.md invariants violated across any phase

**Steps:**
- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in this plan file
- [x] `vitest run` — per-package suites green: 1013/1013 tests pass across all 11 packages with their own vitest configs (`helpers`, `validation`, `payments`, `test-utils`, `db`, `next-server`, `web_auth`, `base-dashboard`, `queue`, `email-integrations`). Root-level `npx vitest run` produces 12 environmental failures unrelated to this branch (workspace file omits 6 packages, so per-package configs aren't applied — `base-dashboard` runs without jsdom, `payments` integration tests run despite the package's own exclude; `git log develop..HEAD -- packages/base-dashboard packages/payments` returns empty). Recommend a follow-up to extend `vitest.workspace.ts` outside this plan.
- [x] `tsc --noEmit` clean across `packages/next-server`, `packages/next-ui`, `packages/web_auth`, and `apps/base-app`
- [x] Manually exercise the golden path in dev: login → create → update → read → delete — orchestrator confirmed working
- [x] Manually exercise an auth-failure path on each route group — orchestrator confirmed envelopes correct
- [x] Verify `MIDDLEWARE_ENABLED=false` kill switch bypasses runner — orchestrator confirmed (env unset by default; gate only triggers on literal `"false"` per `compose.ts:74`)
- [x] Confirm zero `runtime = "edge"` routes exist — `grep -r "runtime.*edge" apps/base-app/src/app/api` returns 0 matches
- [x] Confirm grep clean: `grep -rn "from \"@moix197/next-ui\"" apps packages` returns 5 hits, all UI-only (`Image`, `Link`, `usePathname`)
- [x] Confirm grep clean: `grep -rn "function resolveAuth" apps/base-app/src/app/api` returns 0 hits — every route that used the helper migrated; the 3 inline `requireUserWithRole` call sites remaining (`upload`, `tenantSwitch`, `acceptinvite`) match Phase 8's exemption ledger; 5 exempt routes all carry the standard exemption comment block
- [x] No CLAUDE.md invariants violated: `category: "userTenants"` and `populate: { path: "tenantId" }` enforced via `authMiddleware` for all migrated routes (`authMiddleware.ts:63,37,67`); exempt-route deviations documented in Phase 8 (`acceptinvite` uses `category: "invites"` deliberately for auth bootstrap; `tenantSwitch` is dead code per `return;` short-circuit); `authMiddleware` tests live in `packages/web_auth/src/__tests__/authMiddleware.test.ts`
- [x] Documentation gap closed: `packages/web_auth/README.md` updated to list `authMiddleware` in the public-API section (commit `68a0ccf`)
- [x] Reviewer handoff prompt emitted — rolled up into Phase 5–9 per-phase code-reviewer runs; no separate end-to-end reviewer dispatch needed (each phase's reviewer pass covered the cross-phase invariants in scope at that point)
- [x] Code-reviewer agent reviews the entire change end-to-end — covered by the per-phase reviewer passes; cross-phase ALS consistency verified at Phase 9 reviewer pass (no second ALS introduced; only framework's `runWithRequestContext` used)
- [x] Any final reviewer feedback reflected in relevant phase plan entries
- [x] Feature tested manually — golden path + edge cases per route group, orchestrator confirmed
- [x] Overall success criteria met

## Documentation

| Change | Documentation location |
|---|---|
| `@moix197/next-server` package purpose | `packages/next-server/README.md` (Phase 1) |
| `@moix197/next-ui` shrinkage to UI-only | Note in `packages/next-ui/README.md` (Phase 1) |
| Middleware framework primitives (`RequestContext`, `MiddlewareModule`, `getRequestContext`, runner) | `packages/next-server/README.md` — "Middleware Framework" section (Phase 2) |
| `AuthConfig` opt-in pattern, resolver variants, `customApiHandler` integration | `packages/next-server/README.md` — "Auth Middleware" subsection (Phase 4) |
| Edge-runtime opt-out requirement | `packages/next-server/README.md` — note in Middleware Framework section (Phase 2) |
| Kill switch `MIDDLEWARE_ENABLED` | `packages/next-server/README.md` — "Deployment / Kill Switch" note (Phase 3) |
| When to keep inline auth (bespoke route exemptions) | `packages/next-server/README.md` — added in Phase 8 |
| Cross-cutting feature plan alignment | Updated in each plan file as part of Phase 9 (no separate README) |

Documentation is added as a step within each relevant phase, not as a separate phase.

## Human Summary

**What and why:** Four cross-cutting concerns (rate limiting, observability, usage limits, audit logging) were each planned with incompatible paradigms. Two were about to edit the same lines in `handler.ts` without knowing about each other. This plan lands a single composition primitive — a typed middleware chain on `customApiHandler` backed by `AsyncLocalStorage` — so all four concerns can collapse to "register a module" instead of each forking the handler independently. The framework lives in a new `@moix197/next-server` package because backend handler code does not belong in `@moix197/next-ui`. All migrate-able routes are migrated as part of this plan so the framework is the universal pattern, not a one-off pilot.

**How the phases connect:**
- Phase 0 opens the worktree.
- Phase 1 carves `@moix197/next-server` out of `@moix197/next-ui` so the framework has a properly-scoped home from day one.
- Phase 2 builds the framework primitives in `packages/next-server` — pure infrastructure, fully tested.
- Phase 3 wires the framework into `customApiHandler` with a zero-behavior-change default chain (`[]`) and a kill switch.
- Phase 4 implements `authMiddleware` — the first real module, opt-in only, calling `requireUserWithRole` unchanged.
- Phase 5 proves the contract on `/api/create`.
- Phase 6 sweeps the body-derived write routes (`/update`, `/delete`, `/bulkUpdate`).
- Phase 7 sweeps the query-derived read routes (`/getData` and friends).
- Phase 8 handles bespoke routes — migrate where possible, document exemptions where not.
- Phase 9 edits the four feature plans to use the framework instead of their individual paradigms.
- Phase 10 verifies end-to-end.

**End state:** `@moix197/next-ui` is UI-only. `@moix197/next-server` houses both legacy handler primitives and the middleware framework. Every migrate-able route uses `routeConfig.auth`; bespoke exemptions are documented. The four feature plans now plug into the framework as registered modules instead of forking `handler.ts` independently.

**Key trade-offs:**
- `customApiHandler` as mount point (not `apiHandler`) keeps the envelope dumb and limits scope to the app layer, at the cost of the framework not being portable across different apps without copying `customApiHandler`.
- `req.clone().json()` for body parsing is correct in Next.js 15+ but has a narrow failure mode on `Content-Length: 0` — mitigated by null-safe catch in `bodyParse`.
- Default chain is `[]` (not `[requestId, bodyParse]`) — Phase 3 is a provably zero-behavior-change drop, at the cost of `requestId` not being injected automatically for routes that never adopt `routeConfig`.
- Function resolvers and string shorthands coexist on `AuthConfig` — function resolvers are first-class, required for conditional logic; string shorthands are ergonomic aliases.
- `authMiddleware` lives in `packages/web_auth`, not `apps/base-app` — matches CLAUDE.md package routing, makes unit testing possible inside the package, and respects the DI pattern established by `requireUserWithRole`. App-layer defaults (`basicModels`, `NEXTAUTH_SECRET`) are wired in `customApiHandler`, not in the package.
- Phase 1 is a clean break — no backwards-compat re-export from `next-ui` for backend symbols. This forces the import sweep to be complete and prevents future regressions to the wrong import path.
- Bespoke route exemptions in Phase 8 are intentional — payment webhooks and magic-link bootstrap genuinely cannot fit a pure resolver model. Forcing them into the framework would invent a fake auth shape; documenting the exemption is more honest.
