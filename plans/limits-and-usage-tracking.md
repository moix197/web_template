# Plan: Subscription Limits & Usage Tracking

**Created:** 2026-05-22
**Branch:** `feat/limits-and-usage-tracking`
**Status:** not started

> **Note on history:** This plan is a reshape of the original `LIMITS_IMPLEMENTATION_PLAN.md` into the new write-prd format — vertical-slice phases, `Mode`/`Type` tags, per-phase `Tests` subsections, and top-level `Tests` and `Documentation` mapping tables. **No technical decisions were changed.** The framework-alignment note from 2026-05-21 (the API middleware framework has landed) is absorbed into the Dependencies & Risks section below.

---

## Context

The platform has no subscription enforcement: tenants can exceed their plan's user count indefinitely, and free trials never expire. This plan adds a config-driven limits and usage tracking system that: (1) enforces user-count limits on invite routes, (2) tracks usage via lifecycle hooks, (3) expires trials via a BullMQ background job, and (4) surfaces limits and trial countdowns in the dashboard UI.

The system introduces a new shared package (`@moix197/limits`) and two new Mongo collections (`PlanLimits`, `LimitOverrides`) while reusing the existing `Relations`, `Subscription`, `Usage`, and `UserTenants` infrastructure. Enforcement runs as a `MiddlewareModule<UsageLimitConfig>` registered declaratively via `routeConfig.usageLimit` on `customApiHandler` — the same pattern used by `authMiddleware` and `rateLimitMiddleware`.

---

## Risk: Medium

New enforcement middleware inserted into the invite path. A misconfigured limit or resolver bug could block valid invitations. Mitigations:
- Middleware is opt-in per route — routes without `routeConfig.usageLimit` are untouched
- `skipWhenNoTenant: true` on `/api/create` preserves the tenant-creation path
- Phase 2 targets the simplest route first (generateWorkspaceInvite), making regression narrow before Phase 3 extends to the other two routes
- Idempotency guards on all usage writes prevent double-counting on retries
- `"frozen"` status addition is a schema-change to `packages/helpers/src/types/statusTypes.ts` — surfaced explicitly in Phase 4 with a grep verification step

---

## Dependencies & Risks

- **`API_MIDDLEWARE_FRAMEWORK.md` is a landed prerequisite.** Enforcement runs as a `MiddlewareModule<UsageLimitConfig>` via `customApiHandler.buildExtraModules`. `routeConfig.usageLimit` is the declaration point. `UserFacingError` + `composeMiddleware` build the `{ err: true, message }` envelope on limit hit. This plan does not modify `apiHandler` — it only wires `usageLimitMiddleware` alongside the existing `authMiddleware`.
- **`routeConfig.usageLimit?: unknown` slot already reserved** in `packages/next-server/src/middleware/types.ts`. Phase 1 narrows it to `UsageLimitConfig` (same approach `rate-limit-package.md` used for `rateLimit`).
- **`trackUsage` hook extension point — must be confirmed before editing.** The source plan shows a `hookActions` object in `packages/server-helpers/src/addValuesFromConfig.ts`. A research pass found `executeSideEffects` in that file but could not confirm a discrete `hookActions` registry by that exact name. Phase 2's Steps require: "Read `packages/server-helpers/src/addValuesFromConfig.ts` end-to-end before editing — confirm whether hook action types are dispatched via a switch, a `Record<string, fn>`, or a different name, then slot `trackUsage` into the actual extension point." Do not assume the source plan's snippet is verbatim correct.
- **`"frozen"` is not yet a valid status enum.** `packages/helpers/src/types/statusTypes.ts` does not currently include `"frozen"`. Phase 4 adds it. No other phase may use the string before Phase 4 lands.
- **`Subscription.appliedLimits: Mixed`** already exists — Phase 1 does **not** add it. Only `isTrial`, `trialStartDate`, and `trialEndDate` are new Subscription fields.
- **`Usage.ts` typo at line 40** (`used: { Number, default: 0 }`) is confirmed — Phase 1 fixes it.
- **`UserFacingError`** lives at `packages/next-server/src/api/handlers/UserFacingError.ts` and is re-exported from `@moix197/next-server`. Never import from `@moix197/next-ui`.
- **`RequestContext`** exposes `tenantId`, `userTenant`, `body`, `req`, `state` — sufficient for both `tenantIdFrom` and `limitKeyFrom` resolvers.
- **`@moix197/queue` (BullMQ + Redis)** is an existing package. Phase 4 adds a new job file inside it — no new package, no new process framework. **Redis-availability semantics**: BullMQ `Worker` will not start without a reachable Redis connection, so the trial-expiry job is inherently fail-closed (no tenant gets frozen on stale state). The broader question of whether the **app process** should refuse to boot when Redis is unreachable is a platform-wide concern out of scope here — tracked under `plans/observability-foundation.md` (health-check track).
- **Open question settled — override admin UI is out of scope for this plan.** Limit overrides are seeded manually or via the generated CRUD from `limitOverrides.ts` config. A dedicated admin UI can be planned separately.
- **Open question settled — `appliedLimits` cache has no TTL initially.** Invalidation is triggered explicitly on plan upgrade (webhook); background cache refresh is a future concern.
- **Open question settled — Relations between Plan → PlanLimits** are created manually during seeding (Phase 6), not via auto-hooks.
- **Open question settled — email templates** for trial warnings reuse existing mailer templates from `@moix197/mailer`; new templates can be added in Phase 4.

---

## Data Types (canonical reference)

All downstream phases use these types. `packages/limits/src/types.ts` is the source of truth.

```ts
type UsageLimitConfig = {
    limitKey: "maxUsers" | "maxProjects" | "maxStorageGB" | string;
    increment?: number; // default 1
    // Omit to read ctx.tenantId (auth-projected default)
    tenantIdFrom?:
        | "body.tenantId"
        | ((ctx: RequestContext) => string | undefined | Promise<string | undefined>);
    // When the limit depends on request body (e.g. /create per-category lookup)
    limitKeyFrom?: (ctx: RequestContext) => string | null;
    models?: any;
    skipWhenNoTenant?: boolean;
};

type ResolvedLimits = {
    maxUsers: number | null;
    maxStorageGB: number | null;
    maxProjects: number | null;
    enableAI: boolean;
    enableAnalytics: boolean;
    enableAPI: boolean;
    customLimits: Record<string, unknown>;
};

type CheckLimitResult = {
    allowed: boolean;
    current: number;
    max: number | null;
    isWarning: boolean; // true when current / max >= 0.8
};

type TrackUsageHookConfig = {
    type: "trackUsage";
    limitKey: string;
    operation: "increment" | "decrement";
    tenantIdField?: string; // dot-path into the record; defaults to "tenantId"
};
```

**`429` response body (canonical):** `{ err: true, message: "maxUsers limit reached (N/M). Please upgrade your plan." }` — standard `{ err, message }` envelope built by `composeMiddleware`'s outer catch on `UserFacingError`.

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create the worktree.

**Steps:**

- [ ] Confirm branch name (`feat/limits-and-usage-tracking`) and base ref (`develop`) with the user
- [ ] Run `git-wt create feat/limits-and-usage-tracking --from develop --local`
- [ ] Verify worktree is active and on the correct branch; `git status` clean

---

### Phase 1: Scaffold @moix197/limits + models + central config

**Risk:** Low
**Mode:** afk
**Type:** backend
**Success criteria:** Allowed scaffold exception — pure infrastructure prerequisite with zero user-facing surface. After this phase: the `@moix197/limits` package exists and builds clean; `PlanLimits` and `LimitOverrides` models are registered in `models.ts`; the `Usage.ts` typo is fixed; `Subscription` has `isTrial`, `trialStartDate`, `trialEndDate`; `limitTracking.ts` exports `getLimitKeyForCategory`; `RouteConfig.usageLimit` is narrowed to `UsageLimitConfig`. No route is enforced yet — that is Phase 2's job.

**Justification for the scaffold exception:** `getResolvedLimits`, `incrementUsage`, `checkSubscriptionLimits`, and `UsageLimitConfig` must exist before any later slice can be written. The two new Mongo models must be registered before any config or route references them. Bundling these into Phase 2 would push that slice past a reviewable size with no compensating benefit.

**Commit message:** `feat(limits): scaffold @moix197/limits package, PlanLimits/LimitOverrides models, limitTracking config`

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `packages/limits/package.json` | Name `@moix197/limits`, `peerDependencies`: `@moix197/db`, `@moix197/helpers`, `@moix197/next-server`; dev deps: `vitest`, `typescript` |
| create | `packages/limits/tsconfig.json` | Extends root base tsconfig; `composite: true`; includes `src/**/*` |
| create | `packages/limits/src/types.ts` | `UsageLimitConfig`, `ResolvedLimits`, `CheckLimitResult`, `TrackUsageHookConfig` per Data Types section |
| create | `packages/limits/src/limitsResolver.ts` | `getResolvedLimits(subscriptionId, models)` — fetch PlanLimits + LimitOverrides via Relations + direct ref, merge overrides on top of plan limits, return `ResolvedLimits`. ≤ 30 lines; extract `mergeLimits(base, override)` helper |
| create | `packages/limits/src/usageTracking.ts` | `incrementUsage({ tenantId, limitKey, increment, models })` — upsert `Usage` record with atomic `$inc`; idempotency via upsert (not insert then update). ≤ 25 lines |
| create | `packages/limits/src/enforcement.ts` | `checkSubscriptionLimits({ tenantId, limitKey, increment, models, throwOnExceed? })` — fetch active Subscription → read `appliedLimits` → get Usage → compute `CheckLimitResult`. `isWarning` when `current / max >= 0.8`. ≤ 30 lines |
| create | `packages/limits/src/middleware/usageLimitMiddleware.ts` | `MiddlewareModule<UsageLimitConfig>` per Data Types section; resolves `limitKey` (via `limitKeyFrom` or static), resolves `tenantId` (via `tenantIdFrom` fn / `"body.tenantId"` shorthand / `ctx.tenantId`), calls `checkSubscriptionLimits`, throws `UserFacingError` on limit hit, stashes result on `ctx.state.set("usageLimit.result", result)` |
| create | `packages/limits/src/index.ts` | Exports: `getResolvedLimits`, `incrementUsage`, `checkSubscriptionLimits`, `usageLimitMiddleware`, `UsageLimitConfig`, `ResolvedLimits`, `CheckLimitResult` |
| create | `packages/limits/README.md` | Scaffold sections: Overview, Installation, Quick Start (pending), Core Functions, Middleware, Configuration (pending), Out of scope |
| create | `apps/base-app/src/data/models/PlanLimits.model.ts` | Schema per source plan §1.1; compound index `{ planId: 1 }` (planId is the primary query field); `tenantId` optional (for tenant-specific overrides via the model rather than LimitOverrides) |
| create | `apps/base-app/src/data/models/LimitOverrides.model.ts` | Schema per source plan §1.2; compound index `{ tenantId: 1, subscriptionId: 1 }` |
| modify | `apps/base-app/src/data/models/Usage.ts` | Line 40: fix typo `used: { Number, default: 0 }` → `used: { type: Number, default: 0 }` |
| modify | `apps/base-app/src/data/models/Subscription.model.ts` | Add `isTrial: { type: Boolean, default: false }`, `trialStartDate: { type: Date, default: null }`, `trialEndDate: { type: Date, default: null }` — do NOT add `appliedLimits` (already exists as `Mixed`) |
| modify | `apps/base-app/src/data/models/models.ts` | Import and register `Usage`, `PlanLimits`, `LimitOverrides` in `basicModels` |
| create | `apps/base-app/src/data/config/limitTracking.ts` | `limitTrackingConfig` map + `getLimitKeyForCategory(category): string | null`; initially tracks `userTenants → maxUsers`. Not a CategoryConfig — a plain TS module imported by `usageLimitMiddleware` and the `create` route |
| modify | `packages/next-server/src/middleware/types.ts` | Narrow `RouteConfig.usageLimit?: unknown` → `RouteConfig.usageLimit?: import("@moix197/limits").UsageLimitConfig` (type-only import) |
| modify | `vitest.workspace.ts` | Add `packages/limits` to workspace array |
| modify | `apps/base-app/tsconfig.json` | Add `"@moix197/limits": ["../../packages/limits/src"]` to `paths` |

**Steps:**

- [ ] Call `mcp.search_helpers "limit"` and `mcp.search_helpers "usage"` to confirm no existing limit or usage helper in `@moix197/helpers` that `limitsResolver` or `usageTracking` should reuse
- [ ] Call `mcp.get_config_api` for `planLimits` and `limitOverrides` before writing those configs in Phase 2 — Phase 1 only creates the models; configs come in Phase 2
- [ ] Create `packages/limits/` directory tree
- [ ] Implement `types.ts` per Data Types section
- [ ] Implement `limitsResolver.ts` — keep `mergeLimits` extracted; ≤ 30 lines top-level
- [ ] Implement `usageTracking.ts` — upsert with `$inc` for idempotency; ≤ 25 lines
- [ ] Implement `enforcement.ts` — read `appliedLimits` from active Subscription; ≤ 30 lines
- [ ] Implement `usageLimitMiddleware.ts` — resolver logic extracted to named helpers; no handler calls `checkSubscriptionLimits` directly
- [ ] Create `PlanLimits.model.ts` and `LimitOverrides.model.ts` per source plan schemas
- [ ] Fix `Usage.ts` line-40 typo
- [ ] Add `isTrial`, `trialStartDate`, `trialEndDate` to `Subscription.model.ts`; verify `appliedLimits` already present (do not re-add)
- [ ] Register new models in `models.ts`
- [ ] Create `limitTracking.ts` — `getLimitKeyForCategory` ≤ 10 lines
- [ ] Narrow `RouteConfig.usageLimit` type in `packages/next-server/src/middleware/types.ts`
- [ ] Register package in `vitest.workspace.ts` and `tsconfig.json` path alias
- [ ] Scaffold `packages/limits/README.md` with placeholder section headers

**Edge cases addressed:**

- `Subscription.appliedLimits` is `null` (no limits cached yet) → `checkSubscriptionLimits` returns `{ allowed: true, ... }` (fail open until limits seeded)
- `Usage` record missing for a `limitKey` → upsert creates it with `used: 0` then increments (no missing-doc error)
- `mergeOverrides`: a `null` override field means "no override for this field" — the base plan value is preserved unchanged
- `incrementUsage` with negative `increment` (decrement on delete) does not go below 0 — enforced via `$max: ["$used", 0]` in the upsert expression or a guarded update

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/limits/src/__tests__/limitsResolver.test.ts` | `mergeLimits` — base + no override; base + partial override; base + full override; override of `null` base preserved |
| create | `packages/limits/src/__tests__/usageTracking.test.ts` | `incrementUsage` upserts correctly with `$inc`; decrement does not go below 0; `addItemToDb`/`updateItemFromDb` called with `tenantId` in filter |
| create | `packages/limits/src/__tests__/enforcement.test.ts` | Subscription with `appliedLimits.maxUsers: 3`, Usage `used: 2` → `allowed: true, isWarning: false`; `used: 3` → `allowed: false`; `used: 2` with `increment: 1` and `max: 3` → `allowed: false`; `appliedLimits: null` → `allowed: true` (fail open — no limits configured); no `Usage` record for the `limitKey` → treated as `used: 0`, `allowed: true` (upsert handles creation); `isWarning` true when `(current + increment) / max >= 0.8`; no active `Subscription` for tenant → `allowed: true` (fail open) |

**Verification:**

- [ ] `pnpm --filter @moix197/limits build` exits 0
- [ ] `pnpm --filter @moix197/limits test` exits 0 (3 test files, all passing)
- [ ] `pnpm --filter @moix197/next-server build` exits 0 (type narrowing accepted)
- [ ] `pnpm build --filter base-app` exits 0
- [ ] `grep -r "console\." packages/limits/src/` returns empty
- [ ] No function in `packages/limits/src/` exceeds 30 lines

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked
- [ ] Reviewer handoff prompt emitted in a fenced code block
- [ ] Orchestrator cleared context and pasted into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (`packages/limits/README.md` scaffold written)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed
- [ ] Phase marked complete

---

### Phase 2: maxUsers enforced end-to-end on /api/generateWorkspaceInvite

**Risk:** Medium
**Mode:** afk
**Type:** backend
**Success criteria:** Configure `PlanLimits` with `maxUsers: 2` for a tenant's plan → invite a third user → `/api/generateWorkspaceInvite` returns 429 with `{ err: true, message: "maxUsers limit reached (2/2). Please upgrade your plan." }`. Warning response at 80% (second user invited returns `isWarning: true` in response envelope). `userTenants` config increments usage on `afterNew` and decrements on `afterDelete`. `planLimits` and `limitOverrides` config categories are registered and browsable in the admin dashboard. Tenants config sets trial dates and resolves `appliedLimits` on subscription creation.

**Vertical-slice rationale:** This phase bundles the `userTenants` trackUsage hooks + `planLimits`/`limitOverrides` config registrations + `customApiHandler` wiring + `generateWorkspaceInvite` route update because each piece individually produces nothing observable; together they satisfy the acid test above. The hook registration requires `trackUsage` to be slotted into `addValuesFromConfig.ts` — that integration point is confirmed in the Steps.

**Commit message:** `feat(limits): enforce maxUsers end-to-end on generateWorkspaceInvite, register planLimits/limitOverrides configs`

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/data/config/planLimits.ts` | Standard CategoryConfig for `PlanLimits` collection; CRUD forms with `planId`, `maxUsers`, `maxStorageGB`, `maxProjects`, `enableAI`, `enableAnalytics`, `enableAPI`, `customLimits` fields; admin-only permissions |
| create | `apps/base-app/src/data/config/limitOverrides.ts` | Standard CategoryConfig for `LimitOverrides` collection; fields: `tenantId`, `subscriptionId`, override limit fields, `reason`, `grantedBy`, `expiresAt`; admin-only permissions |
| modify | `apps/base-app/src/data/config/configs.ts` | Register `planLimits` and `limitOverrides` configs |
| modify | `packages/server-helpers/src/addValuesFromConfig.ts` | **Read this file end-to-end before editing.** Slot `trackUsage` into the actual hook-action dispatch point (may be a switch, a `Record<string, fn>`, or a named registry — confirm before editing). The `trackUsage` handler calls `incrementUsage` from `@moix197/limits`; resolves `tenantId` from `config.tenantIdField` dot-path or falls back to `workingValues.tenantId` |
| modify | `apps/base-app/src/data/config/userTenants.ts` | Add `afterNew: [{ type: "trackUsage", limitKey: "maxUsers", operation: "increment" }]` and `afterDelete: [{ type: "trackUsage", limitKey: "maxUsers", operation: "decrement" }]` to the existing hooks array |
| modify | `apps/base-app/src/data/config/tenants.ts` | In the subscription creation hook (beforeNew or afterNew — confirm existing pattern): add `fromDbValues` step to fetch PlanLimits via Relations, call `getResolvedLimits`, store merged result in `Subscription.appliedLimits`; set `isTrial: true`, `trialStartDate: now`, `trialEndDate: now + plan.trialDurationDays * 86400000` |
| modify | `apps/base-app/src/lib/customApiHandler.ts` | `buildExtraModules`: when `routeConfig?.usageLimit` is set, append `usageLimitMiddleware` (from `@moix197/limits`) to the extra modules array; inject `models: basicModels` as default (mirrors authMiddleware wiring). No new public signature |
| modify | `apps/base-app/src/app/api/generateWorkspaceInvite/route.ts` | Add `routeConfig.usageLimit: { limitKey: "maxUsers" }` — no `tenantIdFrom` needed; `ctx.tenantId` (auth-projected) is sufficient. Handler reads `ctx.state.get("usageLimit.result")` and attaches `isWarning` to the response envelope when truthy |

**Steps:**

- [ ] Call `mcp.get_config_api` before writing `planLimits.ts` and `limitOverrides.ts`
- [ ] Call `mcp.explain_category "planLimits"` and `mcp.explain_category "limitOverrides"` if they already exist; call `mcp.explain_category "userTenants"` and `mcp.explain_category "tenants"` to understand existing hook shapes
- [ ] **Read `packages/server-helpers/src/addValuesFromConfig.ts` end-to-end** — confirm the actual extension point for new hook action types (switch / Record / other) before writing any code
- [ ] Implement `planLimits.ts` config following the pattern from an existing admin-only config (read one similar config first)
- [ ] Implement `limitOverrides.ts` config
- [ ] Register both in `configs.ts`; run `mcp.validate_config "planLimits"` and `mcp.validate_config "limitOverrides"`
- [ ] Slot `trackUsage` into the confirmed extension point in `addValuesFromConfig.ts`
- [ ] Update `userTenants.ts` config with `afterNew` / `afterDelete` trackUsage hooks; run `mcp.validate_config "userTenants"`
- [ ] Update `tenants.ts` config to resolve and cache limits + set trial dates on subscription creation; run `mcp.validate_config "tenants"`
- [ ] Wire `usageLimitMiddleware` into `customApiHandler.buildExtraModules`
- [ ] Update `generateWorkspaceInvite/route.ts` — add `routeConfig.usageLimit`, attach `isWarning` to response

**Edge cases addressed:**

- No `Subscription` found for tenant → `checkSubscriptionLimits` returns `allowed: true` (fail open — tenants without subscription are not blocked)
- `appliedLimits` not yet populated (new tenant before seed runs) → fail open
- `userTenants` afterDelete decrements usage — does not go below 0 (guarded in `usageTracking.ts`)
- `tenantIdFrom` omitted on `generateWorkspaceInvite` — auth middleware already projected `ctx.tenantId`; middleware reads it as default
- **Concurrent increment race:** two simultaneous invite requests may both pass `checkSubscriptionLimits` (both see `used: N < max`) and then both call `incrementUsage`, leaving `used: N+2`. The source plan accepts this trade-off — no atomic compare-and-set is introduced. Documented in plan body; enforcement is eventually consistent. If strict enforcement is required, a follow-up plan can add a unique constraint or a Redis-atomic check

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/limits/src/__tests__/usageLimitMiddleware.test.ts` | Under limit → `before` returns, chain continues, result stashed on `ctx.state`; at limit → throws `UserFacingError` with canonical message; `skipWhenNoTenant: true` with undefined tenantId → returns (no throw); `limitKeyFrom` returning `null` → no-op; static `limitKey` used when no `limitKeyFrom` |
| create | `packages/server-helpers/src/__tests__/addValuesFromConfig.trackUsage.test.ts` | `trackUsage` hook calls `incrementUsage` with correct `tenantId` and `limitKey`; decrement operation passes negative increment; custom `tenantIdField` dot-path resolves correctly; `incrementUsage` NOT called when hook config missing required fields |

**Verification:**

- [ ] `pnpm --filter @moix197/limits test` exits 0 (new middleware test passing)
- [ ] `pnpm --filter @moix197/server-helpers test` exits 0
- [ ] `mcp.validate_config "planLimits"` passes
- [ ] `mcp.validate_config "limitOverrides"` passes
- [ ] `mcp.validate_config "userTenants"` passes
- [ ] `mcp.validate_config "tenants"` passes
- [ ] `pnpm build --filter base-app` exits 0
- [ ] Acid test: set `PlanLimits.maxUsers: 2` for a plan, create a tenant on that plan, invite 2 users → `Subscription.appliedLimits` shows `maxUsers: 2`, Usage shows `used: 2`; attempt 3rd invite → 429 with canonical message; delete a user → Usage `used: 1`; attempt invite again → 200

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked
- [ ] Reviewer handoff prompt emitted in a fenced code block
- [ ] Orchestrator cleared context and pasted into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (`packages/limits/README.md` Quick Start + Middleware sections filled)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed
- [ ] Phase marked complete

---

### Phase 3: Enforce on /api/acceptinvite and /api/create

**Risk:** Medium
**Mode:** afk
**Type:** backend
**Success criteria:** `/api/acceptinvite` (auth-exempt route) blocks a third user when `maxUsers: 2` — the `tenantIdFrom` async resolver extracts the tenantId from the invite token in `ctx.body`. `/api/create` blocks creation of a `userTenants` record when the limit is hit — the `limitKeyFrom` resolver maps `body.category` → `limitKey` via `limitTracking.ts`; categories not in the map are a no-op. Tenant-creation via `/api/create` with `body.category === "tenants"` is unblocked (`skipWhenNoTenant: true`).

**Commit message:** `feat(limits): extend usageLimit enforcement to acceptinvite and create routes`

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/acceptinvite/route.ts` | Add `routeConfig.usageLimit` with async `tenantIdFrom` resolver: reads `ctx.body.inviteToken`, calls `getDataFromDb({ category: "invites", filter: { token: inviteToken }, models: basicModels })`, returns `invite?.tenantId?._id?.toString()`. No auth change — route is on the auth-bootstrap exemption list |
| modify | `apps/base-app/src/app/api/create/route.ts` | Add `routeConfig.usageLimit` with `limitKeyFrom: (ctx) => getLimitKeyForCategory((ctx.body as any)?.category)` and `skipWhenNoTenant: true`. Import `getLimitKeyForCategory` from `limitTracking.ts` |

**Steps:**

- [ ] Read `apps/base-app/src/app/api/acceptinvite/route.ts` to understand the existing `routeConfig` shape and where to add `usageLimit`
- [ ] Read `apps/base-app/src/app/api/create/route.ts` to confirm existing `routeConfig.auth` shape (from API_MIDDLEWARE_FRAMEWORK.md Phase 5 pilot)
- [ ] Implement `tenantIdFrom` async resolver on `acceptinvite` — import `getDataFromDb` and `basicModels` from their existing imports in the file
- [ ] Implement `limitKeyFrom` on `create` — import `getLimitKeyForCategory` from `limitTracking.ts`
- [ ] Verify `create` route works for `body.category === "tenants"` (new tenant creation) — `skipWhenNoTenant: true` must prevent the middleware from throwing when `ctx.tenantId` is undefined

**Edge cases addressed:**

- `acceptinvite` with missing or invalid invite token → `getDataFromDb` returns null/undefined → `tenantIdFrom` returns `undefined` → middleware throws `UserFacingError("Missing tenantId for usage check")`. The source plan implies fail-closed here: an invite with no resolvable tenant should be rejected before the limit check is reached anyway; failing closed is safe and consistent
- Concurrent race on `acceptinvite`: two simultaneous accepts for the same invite may both pass the pre-check, then both increment Usage, exceeding the limit by 1. The source plan accepts this trade-off — no atomic compare-and-set is introduced in this plan. Documented as known race; if enforcement precision is needed, a Phase N follow-up can add a DB-level uniqueness guard
- `create` with `body.category` not in `limitTrackingConfig` → `getLimitKeyForCategory` returns `null` → `limitKeyFrom` returns `null` → middleware `before` returns immediately (`if (!limitKey) return`) — the source plan's `if (limitKey && activeTenantId)` short-circuit is preserved verbatim in behavior
- `create` with `body.category === "tenants"` → `skipWhenNoTenant: true` + no `ctx.tenantId` → middleware no-ops

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/limits/src/__tests__/usageLimitMiddleware.test.ts` | Async `tenantIdFrom` function resolves correctly and is awaited; `tenantIdFrom === "body.tenantId"` string shorthand reads `ctx.body.tenantId`; `limitKeyFrom` returning `null` exits early (already covered in Phase 2 — verify it still passes) |

**Verification:**

- [ ] `pnpm --filter @moix197/limits test` exits 0
- [ ] `pnpm build --filter base-app` exits 0
- [ ] Acid test (acceptinvite): hit `/api/acceptinvite` with a valid invite token past the limit → 429 with canonical message
- [ ] Acid test (create / non-tracked category): `POST /api/create` with `{ category: "projects" }` when `projects` is not in `limitTrackingConfig` → passes through (not blocked)
- [ ] Acid test (create / tenant creation): `POST /api/create` with `{ category: "tenants" }` with no active tenant → passes through

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked
- [ ] Reviewer handoff prompt emitted in a fenced code block
- [ ] Orchestrator cleared context and pasted into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (`packages/limits/README.md` — add resolver examples to Middleware section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed
- [ ] Phase marked complete

---

### Phase 4: Trial expiry — BullMQ job + "frozen" status + webhook integration

**Risk:** Medium
**Mode:** afk
**Type:** backend
**Success criteria:** Setting `trialEndDate` to a past date on a Subscription and running the trial expiry worker updates the tenant's status to `"frozen"` and sends a warning email. Trial warning emails are sent 7 days and 1 day before expiry. PayPal webhook immediately updates trial status when a subscription transitions. `"frozen"` is a valid status enum in `packages/helpers/src/types/statusTypes.ts`. Acid test: manually set `trialEndDate: new Date(Date.now() - 1000)` on a Subscription → run worker → `Tenant.status === "frozen"`, mailer called once.

**Commit message:** `feat(limits): add trial expiry BullMQ job, frozen status enum, PayPal webhook trial update`

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/types/statusTypes.ts` | Add `"frozen"` to the appropriate tenant-status enum. **Read this file end-to-end first** — confirm the enum name and whether a helper function (e.g., `isActiveStatus`) needs updating to treat `"frozen"` as inactive |
| create | `packages/queue/src/jobs/trialExpiry.ts` | `trialExpiryQueue` (BullMQ Queue, name `"trialExpiry"`) + `scheduleTrialExpiryCheck()` (adds repeating job, pattern `"0 */6 * * *"`) + `trialExpiryWorker` (Worker). Worker logic: `getDataFromDb` subscriptions where `isTrial: true, trialEndDate: { $lt: now }`; for each: update tenant status to `"frozen"` via `updateItemFromDb`; send email via `@moix197/mailer`. Separate query for 7-day and 1-day warnings (send email only, do not freeze). Extract warning check to `isWithinWarningWindow(trialEndDate, days): boolean` helper |
| create | `apps/base-app/src/workers/index.ts` | `startWorkers()` calls `scheduleTrialExpiryCheck()` and logs startup; exported for app-bootstrap integration |
| modify | `apps/base-app/src/app/api/webhooks/paypal/route.ts` | Trial transition mapping (verbatim in implementation): `BILLING.SUBSCRIPTION.ACTIVATED` → set `isTrial: true`, `trialStartDate: now`, `trialEndDate: now + plan.trialDurationDays * 86400000` (only if plan has `trialDurationDays > 0`); `BILLING.SUBSCRIPTION.CANCELLED` or `BILLING.SUBSCRIPTION.EXPIRED` → set `isTrial: false`, update tenant `status: "frozen"` if `isTrial` was true; `BILLING.SUBSCRIPTION.RENEWED` or `PAYMENT.SALE.COMPLETED` → set `isTrial: false`, clear `status: "frozen"` → `status: "active"` if tenant was frozen due to trial. All updates via `updateItemFromDb`. Read the existing handler end-to-end before editing — do not overwrite existing payment-capture logic |

**Steps:**

- [ ] Read `packages/helpers/src/types/statusTypes.ts` end-to-end; add `"frozen"` to the correct enum; check if `isActiveStatus`, `isTerminalStatus`, or similar helpers need updating to classify `"frozen"` as inactive/terminal
- [ ] Run `grep -r '"frozen"' apps/base-app/src/` to confirm no ad-hoc usage of the string exists before this phase adds it canonically
- [ ] Read `packages/queue/src/` directory structure — specifically `packages/queue/src/tenantFairness.ts` which uses the existing `Queue`/`Worker`/`getRedisConnection` boot pattern (Lua `ACQUIRE_SLOT_LUA`). Mirror that file's structure for `trialExpiry.ts`: same `connection` resolution via `getRedisConnection()`, same `Worker` constructor shape, same `scheduleX` export pattern
- [ ] Implement `isWithinWarningWindow` helper in `trialExpiry.ts` — extract to keep worker body ≤ 30 lines
- [ ] Implement `trialExpiryWorker` — status update via `updateItemFromDb`, not direct Mongoose; email via `@moix197/mailer`
- [ ] Create `apps/base-app/src/workers/index.ts`
- [ ] Wire `startWorkers()` into the app bootstrap (identify the correct startup file in `apps/base-app` — likely `apps/base-app/src/app/layout.tsx` server init or a standalone process entry)
- [ ] Update PayPal webhook route — read existing handler to understand current subscription event processing before adding trial logic

**Edge cases addressed:**

- Trial already expired (worker ran twice for same subscription): idempotency — check tenant status before updating; skip if already `"frozen"`
- `trialEndDate` is `null` (non-trial subscription): `isTrial: false` guards the query — these subscriptions are never touched
- Warning emails: 7-day warning at day 23 of 30-day trial; 1-day warning at day 29. Worker runs every 6 hours so timing is within ±6 hours — acceptable for trial notifications
- `"frozen"` added to `statusTypes.ts` before any other file uses the string — grep check enforces this ordering within the phase
- **BullMQ Redis unavailable when the trial-expiry job fires:** the BullMQ `Worker` cannot start without a reachable Redis connection — that is, fail-closed is the natural BullMQ behavior, not something this plan adds. No tenant is frozen on stale state because the job simply does not fire. BullMQ retries the connection on reconnect; when Redis comes back, the next scheduled cron tick runs against current DB state. Document this explicitly in the worker's JSDoc so future readers understand the safety property. A separate concern — whether the **app itself** should refuse to boot or serve traffic when Redis is unavailable — is platform-wide and out of scope for this plan; see `plans/observability-foundation.md` for the health-check track.
- **PayPal webhook — exact events that trigger trial transitions:** `BILLING.SUBSCRIPTION.ACTIVATED` → set `isTrial: true`, `trialStartDate`, `trialEndDate` (if the subscription is on a trial plan per the plan's `trialDurationDays`); `BILLING.SUBSCRIPTION.CANCELLED` or `BILLING.SUBSCRIPTION.EXPIRED` → set `isTrial: false` and freeze tenant if in trial; `BILLING.SUBSCRIPTION.RENEWED` / `PAYMENT.SALE.COMPLETED` → set `isTrial: false`, clear frozen status if applicable. These transitions must be listed verbatim as a mapping table in the Steps for the webhook edit step

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/queue/src/__tests__/trialExpiry.test.ts` | `isWithinWarningWindow` — exactly 7 days before: true; 8 days before: false; 1 day before: true; 2 days before: false; past expiry: false (already expired, not a warning). Worker: expired subscription → `updateItemFromDb` called with `status: "frozen"`, mailer called; non-expired subscription → neither called; idempotency: already-frozen tenant → `updateItemFromDb` NOT called again |

**Verification:**

- [ ] `pnpm --filter @moix197/queue test` exits 0
- [ ] `grep '"frozen"' packages/helpers/src/types/statusTypes.ts` returns at least one hit (enum member present)
- [ ] `grep -r '"frozen"' apps/base-app/src/ packages/ --include="*.ts" | grep -v statusTypes` returns empty (no ad-hoc string usage outside the canonical location)
- [ ] `pnpm build --filter base-app` exits 0
- [ ] Acid test: manually set `Subscription.trialEndDate` to a past date, `isTrial: true` → invoke worker logic directly (unit test with `vi.fn()` mocks) → `updateItemFromDb` called with `{ status: "frozen" }`, mailer called once

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked
- [ ] Reviewer handoff prompt emitted in a fenced code block
- [ ] Orchestrator cleared context and pasted into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (`packages/limits/README.md` — add Trial Expiry section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed
- [ ] Phase marked complete

---

### Phase 5: UsageWidget + TrialBanner + dashboard layout integration

**Risk:** Low
**Mode:** afk
**Type:** frontend
**Success criteria:** A tenant user opening the dashboard sees: (1) a `UsageWidget` showing current / max for each tracked limit (e.g., "Users: 2 / 3"), (2) a `TrialBanner` that appears when the subscription is in trial and shows days remaining, turning red when < 7 days. Both components use `useDashboardData` (never raw `fetch`). Acid test: set `Usage.used: 2` and `Subscription.appliedLimits.maxUsers: 3, isTrial: true, trialEndDate: 6 days from now` → open dashboard → widget shows "2 / 3", banner shows "6 days remaining" in warning state.

**Commit message:** `feat(limits): add UsageWidget and TrialBanner components, integrate into dashboard layout`

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `packages/base-ui/src/components/usage/UsageWidget.tsx` | `"use client"` component. Props: `{ tenantId?: string }`. Uses `useDashboardData("usage", setUsage, false)` for usage records and `useDashboardData("subscriptions", setSubscription, false)` for `appliedLimits`. Renders a list of usage bars (shadcn `Progress`); each bar shows `limitKey` label, `used / max`. Check `mcp__shadcn__search_items_in_registries` for Progress and Card before importing — use `@moix197/base-ui` first if it has the component |
| create | `packages/base-ui/src/components/trial/TrialBanner.tsx` | `"use client"` component. Props: `{ trialEndDate: Date | null; isTrial: boolean }`. Computes days remaining; renders nothing if not trial; renders an `Alert` (shadcn) in warning state when < 7 days, info state otherwise. Uses `useNotificationActions()` not `useNotifications()` if dismissal is needed |
| modify | `packages/base-ui/src/index.ts` | Export `UsageWidget` and `TrialBanner` |
| modify | `apps/base-app/src/app/dashboard/layout.tsx` | Import `TrialBanner` from `@moix197/base-ui`; fetch subscription via `useDashboardData`; render `<TrialBanner isTrial={sub.isTrial} trialEndDate={sub.trialEndDate} />` at the top of the layout. Add `<UsageWidget />` in an appropriate sidebar or settings area |

**Steps:**

- [ ] Call `mcp__shadcn__search_items_in_registries` for "progress bar", "alert", and "card" before writing any component
- [ ] Call `mcp.get_component_api` for any `@moix197/base-ui` components used
- [ ] Implement `UsageWidget` — generic; no hardcoded limit keys; iterates over the usage records returned by `useDashboardData`; renders null when data not yet loaded
- [ ] Implement `TrialBanner` — pure presentation; accepts `trialEndDate` as prop; no internal data fetch; no business logic
- [ ] Export both from `packages/base-ui/src/index.ts`
- [ ] Integrate into `dashboard/layout.tsx` — fetch subscription via `useDashboardData`; pass props to `TrialBanner`; render `UsageWidget` in appropriate slot

**Edge cases addressed:**

- `trialEndDate` is `null` (non-trial subscription) → `TrialBanner` renders nothing
- `Usage` data empty (no limits tracked yet) → `UsageWidget` renders an empty state or nothing
- `appliedLimits` is `null` (limits not yet seeded) → `UsageWidget` shows "— / —" for max values
- `TrialBanner` with `trialEndDate` in the past (frozen tenant) → shows "Trial expired" message rather than countdown
- Flash prevention on navigation: `useDashboardData` returns the last cached value synchronously on re-render, so `TrialBanner` does not flash/disappear between client-side navigations — no additional debounce or localStorage needed

**Tests:**

No automated tests — justified because: UI components in `packages/base-ui` do not currently have a test harness (no jsdom / React Testing Library setup in that package). The components are pure presentation (no business logic, no DB calls). Visual verification is covered by the acid test in Verification.

**Verification:**

- [ ] `pnpm build --filter base-app` exits 0 (no TypeScript errors in the layout or component imports)
- [ ] `grep "useNotifications()" packages/base-ui/src/components/trial/TrialBanner.tsx` returns empty (must use `useNotificationActions`)
- [ ] `grep "fetch(" packages/base-ui/src/components/` returns empty (no raw fetch in components)
- [ ] `grep "useDashboardData" apps/base-app/src/app/dashboard/layout.tsx` returns at least one hit (subscription data fetched via hook, not raw fetch)
- [ ] Acid test: set `Usage.used: 2`, `Subscription.appliedLimits.maxUsers: 3`, `isTrial: true`, `trialEndDate: +6 days` → open dashboard → widget shows "Users 2 / 3", banner shows "6 days remaining" in info state; change `trialEndDate: +3 days` → banner turns warning state

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked
- [ ] Reviewer handoff prompt emitted in a fenced code block
- [ ] Orchestrator cleared context and pasted into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] No-tests justification accepted
- [ ] Documentation updated (`packages/base-ui/README.md` — add `UsageWidget` and `TrialBanner` to component list)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed
- [ ] Phase marked complete

---

### Phase 6: Seed scripts + migration for existing tenants

**Risk:** Low
**Mode:** afk
**Type:** backend
**Success criteria:** Running `seedPlanLimits.ts` creates `PlanLimits` records for the free-trial, starter, and pro default plans and Relations linking `Plan → PlanLimits`. Running `migrateExistingTenants.ts` backfills `isTrial: true` + `trialStartDate: tenant.createdAt` + `trialEndDate: tenant.createdAt + 30 days` on existing subscriptions that lack trial dates, and backfills `Usage.used` by counting existing `userTenants` per tenant. Existing tenants are NOT frozen — they are grandfathered active. Acid test: run both scripts against a dev DB with existing tenants → all tenants remain active, Usage records created, PlanLimits records created.

**Commit message:** `feat(limits): add seedPlanLimits and migrateExistingTenants scripts`

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/scripts/seedPlanLimits.ts` | Creates PlanLimits documents for free-trial (maxUsers: 3), starter (maxUsers: 10), and pro (maxUsers: 50) plans. Idempotent: checks for existing PlanLimits by `planId` before inserting. Creates Relations records linking `Plan → PlanLimits`. Uses `addItemToDb` / `getDataFromDb` — never direct Mongoose |
| create | `apps/base-app/scripts/migrateExistingTenants.ts` | For each existing Subscription where `trialStartDate` is null: set `isTrial: true`, `trialStartDate: tenant.createdAt`, `trialEndDate: tenant.createdAt + 30 days`. **Critical:** `trialEndDate` is calculated from `tenant.createdAt`, not from `now()` — existing tenants that are more than 30 days old will have a `trialEndDate` in the past. To prevent the Phase 4 job from immediately freezing them, the script also sets `isTrial: false` on any subscription where the computed `trialEndDate < now`. This is the grandfather clause: old tenants are migrated as already-expired-but-not-frozen. For each tenant: count existing UserTenants → upsert `Usage` record with `{ tenantId, limitKey: "maxUsers", used: count }`. Does NOT set `status: "frozen"` on any tenant |

**Steps:**

- [ ] Read `apps/base-app/scripts/` to understand the existing script pattern (tsx runner, model import approach)
- [ ] Implement `seedPlanLimits.ts` — idempotent `getDataFromDb` check before each `addItemToDb`; log results
- [ ] Implement `migrateExistingTenants.ts` — process tenants in batches if count is large; log skipped (already migrated) vs updated counts
- [ ] Add npm script entries in `apps/base-app/package.json` for both scripts (e.g., `"seed:limits"`, `"migrate:tenants"`)

**Edge cases addressed:**

- Seed script run twice → second run is a no-op (idempotency guard)
- Migration script run twice → subscriptions already with `trialStartDate` are skipped; Usage upsert is also idempotent
- Plan IDs are resolved dynamically from the DB (not hardcoded in the script) — seed reads existing Plans by name/slug, then creates PlanLimits
- Tenant with zero UserTenants → `Usage.used: 0` upserted (not skipped)
- **Grandfather + immediate-freeze prevention:** existing tenants whose `createdAt + 30 days < now` must have `isTrial: false` set by the migration (not merely `trialEndDate` in the past) — the Phase 4 trial-expiry job queries `isTrial: true, trialEndDate < now`, so without this guard, all pre-existing tenants would be frozen on the first job run. The migration sets `isTrial: false` for these tenants. The `needsMigration` helper must account for this: `needsMigration(sub) = trialStartDate === null`; the freeze-guard is a separate check `isExpiredBeforeMigration(sub, tenant) = trialStartDate === null && tenant.createdAt + 30 days < now`

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/limits/src/__tests__/seedLogic.test.ts` | Extract the idempotency-check logic from `seedPlanLimits` into a pure helper `shouldSkipSeed(existing: PlanLimits | null): boolean` in `packages/limits/src/seedHelpers.ts`; test: returns true when existing non-null, false when null. Extract migration filter logic `needsMigration(sub: Subscription): boolean` — test: returns true when `trialStartDate` is null, false otherwise. Extract `isExpiredBeforeMigration(sub, tenant, now): boolean` — test: tenant with `createdAt: 60 days ago` returns true; tenant with `createdAt: 10 days ago` returns false; ensures grandfathered tenants have `isTrial: false` written so Phase 4 job does not immediately freeze them |

**Verification:**

- [ ] `pnpm --filter @moix197/limits test` exits 0 (seed logic test passing)
- [ ] Dry-run `seedPlanLimits.ts` against a test DB → PlanLimits and Relations created; run again → no duplicates
- [ ] Dry-run `migrateExistingTenants.ts` against a test DB with existing tenants → all remain `status !== "frozen"`, Usage records present
- [ ] For tenants whose `createdAt + 30 days < now`: confirm `isTrial: false` written (not just `trialEndDate` in the past) — re-run Phase 4 trial-expiry worker logic against same DB → no tenant status changes to `"frozen"` (grandfather clause holds)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked
- [ ] Reviewer handoff prompt emitted in a fenced code block
- [ ] Orchestrator cleared context and pasted into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (`packages/limits/README.md` — add Seed & Migration section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed
- [ ] Phase marked complete

---

### Phase 7: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:**

- Limits enforced end-to-end: invite past limit on all three routes → 429 with canonical message
- Trial expiry: manually expired subscription → worker freezes tenant, sends email
- UI: UsageWidget shows live usage counts; TrialBanner shows countdown
- Seed: new tenant gets correct limits from PlanLimits; migration: existing tenants active with backfilled usage
- Full build and test suite green; no CLAUDE.md invariants violated; `validate_config` passes for all touched configs

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in this plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end (cross-phase regressions, CLAUDE.md invariant violations)
- [ ] Any changes from the final review reflected back into this plan file

**Package integrity:**

- [ ] `pnpm --filter @moix197/limits build` exits 0
- [ ] `pnpm --filter @moix197/limits test` exits 0
- [ ] `pnpm --filter @moix197/server-helpers test` exits 0 (trackUsage hook tests passing)
- [ ] `pnpm --filter @moix197/queue test` exits 0 (trialExpiry tests passing)
- [ ] `pnpm build` (root, all packages) exits 0
- [ ] `pnpm test` (root, full suite) exits 0

**Code quality:**

- [ ] `grep -r "console\." packages/limits/src/` returns empty
- [ ] No function in `packages/limits/src/` exceeds 30 lines
- [ ] No direct Mongoose or raw `fetch()` calls in any file added by this plan
- [ ] Every exported function name describes what it does

**Architecture invariants:**

- [ ] All routes use `requireUserWithRole` with `category: "userTenants"` (existing routes unchanged)
- [ ] `usageLimitMiddleware` sourced from `@moix197/limits` — not inline in any route
- [ ] `UserFacingError` imported from `@moix197/next-server` only — never from `@moix197/next-ui`
- [ ] `@moix197/server-helpers` not imported in any client component
- [ ] `"frozen"` status string only appears via `statusTypes.ts` — no ad-hoc string literals
- [ ] All model writes use `addItemToDb` / `updateItemFromDb` — no raw Mongoose

**Config validation:**

- [ ] `mcp.validate_config "planLimits"` passes
- [ ] `mcp.validate_config "limitOverrides"` passes
- [ ] `mcp.validate_config "userTenants"` passes
- [ ] `mcp.validate_config "tenants"` passes

**Manual end-to-end test (golden path + edge cases):**

- [ ] Create tenant on a plan with `maxUsers: 2` → invite 2 users (both succeed) → third invite → 429 on `generateWorkspaceInvite`
- [ ] Third invite via `acceptinvite` (direct link flow) → also 429
- [ ] `POST /api/create` with `body.category: "userTenants"` past limit → 429; with `body.category: "projects"` → passes through
- [ ] Delete a user → Usage decrements → invite succeeds again
- [ ] Create LimitOverride with `maxUsers: 5` → fourth invite succeeds
- [ ] Set `trialEndDate` to past → start worker manually → tenant status changes to `"frozen"`, email sent
- [ ] Open dashboard → UsageWidget shows live usage; TrialBanner visible with countdown
- [ ] Run `seedPlanLimits.ts` twice → idempotent, no duplicates
- [ ] Run `migrateExistingTenants.ts` → all tenants remain active with Usage backfilled

**Phase review:**

- [ ] Code-reviewer agent has verified entire change end-to-end
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Branch merged via `git-wt merge feat/limits-and-usage-tracking --into develop`
- [ ] Phase marked complete

---

## Out of Scope (from source plan Open Questions)

- **Override admin UI**: a dedicated admin page for setting LimitOverrides per tenant is not in scope. The generated CRUD from `limitOverrides.ts` config provides basic management. A richer UI can be planned separately.
- **`appliedLimits` TTL / cache invalidation**: currently invalidated only on PayPal webhook subscription events and tenant creation. A proactive TTL or invalidation-on-plan-change is a future concern.
- **Email template design**: trial warning emails reuse existing `@moix197/mailer` templates. Custom template design is out of scope.
- **Limit resolution caching**: `getResolvedLimits` queries the DB on each enforcement call. In-memory or Redis caching of resolved limits is a performance optimization deferred to a follow-up plan.

---

## Documentation

| Change | Documentation location |
|---|---|
| `@moix197/limits` package overview, core functions, Quick Start | `packages/limits/README.md` |
| `usageLimitMiddleware` module, `routeConfig.usageLimit` usage, resolver patterns | `packages/limits/README.md` — Middleware section |
| Trial expiry job, `"frozen"` status, BullMQ integration | `packages/limits/README.md` — Trial Expiry section |
| `UsageWidget` and `TrialBanner` components | `packages/base-ui/README.md` — Components section |
| Seed and migration scripts | `packages/limits/README.md` — Seed & Migration section |
| `"frozen"` added to tenant status enum | `packages/helpers/README.md` — Status Types section (or inline in `statusTypes.ts` JSDoc) |
| `trackUsage` hook type extension in `addValuesFromConfig` | `packages/server-helpers/README.md` — Lifecycle Hooks section |

Documentation is added as a step within each relevant phase, not as a separate phase.

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `mergeLimits` — base + override combinations | `packages/limits/src/__tests__/limitsResolver.test.ts` |
| Phase 1 | `incrementUsage` — upsert, decrement floor, tenantId filter | `packages/limits/src/__tests__/usageTracking.test.ts` |
| Phase 1 | `checkSubscriptionLimits` — allowed/blocked/warning/fail-open/missing-usage-record/no-subscription | `packages/limits/src/__tests__/enforcement.test.ts` |
| Phase 2 | `usageLimitMiddleware` — all resolver paths, skip conditions, state stash | `packages/limits/src/__tests__/usageLimitMiddleware.test.ts` |
| Phase 2 | `trackUsage` hook in `addValuesFromConfig` | `packages/server-helpers/src/__tests__/addValuesFromConfig.trackUsage.test.ts` |
| Phase 3 | Async `tenantIdFrom`, string shorthand, `limitKeyFrom` null early-exit | `packages/limits/src/__tests__/usageLimitMiddleware.test.ts` (modified) |
| Phase 4 | `isWithinWarningWindow`, worker idempotency, mailer call | `packages/queue/src/__tests__/trialExpiry.test.ts` |
| Phase 5 | No automated tests — pure presentation components, no test harness in base-ui | — |
| Phase 6 | `shouldSkipSeed`, `needsMigration`, `isExpiredBeforeMigration` pure helpers | `packages/limits/src/__tests__/seedLogic.test.ts` |
| Phase 7 | Manual end-to-end verification (hil) | — |

Tests are written as a step within each relevant phase, not as a separate phase.

---

## Human Summary

**What this plan builds.** A config-driven subscription limits and usage tracking system: new `@moix197/limits` shared package providing `getResolvedLimits`, `incrementUsage`, `checkSubscriptionLimits`, and `usageLimitMiddleware`; two new Mongo collections (`PlanLimits`, `LimitOverrides`); lifecycle hook integration for automatic usage tracking on user invite/remove; middleware enforcement on three API routes; a BullMQ trial expiry job; and dashboard UI components (`UsageWidget`, `TrialBanner`).

**Why now.** Tenants currently have no enforced limits and trials never expire. This ships the enforcement and expiry infrastructure before the platform scales to a point where retroactive enforcement would disrupt existing users.

**How the phases connect.** Phase 1 is the allowed scaffold exception: package layout, types, models, and the `limitTracking` config — pure infrastructure. Phase 2 is the first user-visible slice: `maxUsers` enforced on `generateWorkspaceInvite`, with lifecycle hooks tracking membership changes and `planLimits`/`limitOverrides` browsable in the admin. Phase 3 extends enforcement to the other two routes (`acceptinvite` with its async tenant resolver, and `create` with the category-driven `limitKeyFrom`). Phase 4 adds the BullMQ trial expiry job and the `"frozen"` status enum — tenants with expired trials get frozen automatically. Phase 5 surfaces limits and trial state in the dashboard UI. Phase 6 seeds PlanLimits for default plans and migrates existing tenants without disrupting them.

**Key design decisions carried from the source plan.**
- **Middleware-first enforcement.** No route handler calls `checkSubscriptionLimits` directly. Policy is declared in `routeConfig.usageLimit`; the `usageLimitMiddleware` module runs before the handler. Same pattern as `authMiddleware` and `rateLimitMiddleware`.
- **Fail open when limits not yet configured.** If `Subscription.appliedLimits` is null or a `PlanLimits` record doesn't exist, the middleware passes the request through. This prevents enforcement bugs from blocking legitimate traffic.
- **Relations + direct ref hybrid for limit resolution.** `getResolvedLimits` fetches PlanLimits via the Relations collection (same pattern as other plan-linked data) and merges any `LimitOverrides` records for the tenant.
- **`"frozen"` is a new status enum — not a boolean flag.** Adding it to `statusTypes.ts` keeps the platform's status-machine pattern consistent and allows future states (e.g., `"grace-period"`) without schema changes.
- **Grandfather existing tenants.** The migration script backfills trial dates and usage counts without freezing existing tenants. Retroactive enforcement of limits on existing users is an explicit non-goal.
- **Override admin UI is out of scope.** The generated CRUD from the `limitOverrides` config provides basic management. A richer UI is a separate plan.
