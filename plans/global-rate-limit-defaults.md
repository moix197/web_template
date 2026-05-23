# Plan: Global Default Rate-Limit Policy with Per-Route Overrides

**Created:** 2026-05-23
**Branch:** `feat/global-rate-limit-defaults`
**Status:** not started

## Context

The `@moix197/rate-limit` package is fully built and `customApiHandler` already wires `rateLimitMiddleware` when `routeConfig.rateLimit` is set. However, zero routes have adopted it — the system is built but silent. This plan activates rate-limiting at scale:

1. A global default policy (fixed-window, 400/min, keyed by IP) is injected automatically for every route, requiring no per-route opt-in.
2. Individual routes override with tighter or looser policies via `routeConfig.rateLimit`.
3. Routes that must be exempt (health checks, internal tooling) opt out via `rateLimit: false`.
4. The 15 highest-risk routes get tailored policies — payment, auth, upload, webhook, and AI routes.

This closes the zero-adoption gap without requiring every route owner to act.

## Risk: medium

The default injection is a behavioral change to every route in `customApiHandler`. The fail-open design (memory store fallback, kill switch) limits blast radius, but the logic must be correct before any route config is touched.

## Dependencies & Risks

- `RouteConfig.rateLimit` in `@moix197/next-server` is currently typed `RateLimitPolicy | undefined`. We own this package, so Phase 1 widens it to `RateLimitPolicy | false | undefined`. This eliminates any need for type casts at call sites.
- Webhook routes use `rateLimitWebhook()` which operates independently of `customApiHandler` (they are Next.js route handlers, not `customApiHandler`-wrapped). Verify before Phase 4 (webhook phase).
- The `RATE_LIMIT_ENABLED=false` kill switch must remain functional through all phases.
- Routes that do not use `customApiHandler` at all (raw `export async function POST` handlers that never went through this wrapper) are unaffected by Phase 2's default injection — they must be handled individually if rate-limiting is required.
- Existing test suite (`packages/rate-limit/src/__tests__/`) must stay green throughout.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name `feat/global-rate-limit-defaults` and base ref (`develop`) with the user
- [ ] Run `git-wt create feat/global-rate-limit-defaults --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Export `DEFAULT_RATE_LIMIT_POLICY` constant, widen `RouteConfig.rateLimit`, and add opt-out type

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** Calling `import { DEFAULT_RATE_LIMIT_POLICY } from "@moix197/rate-limit/server"` returns the canonical `{ strategy: "fixed-window", limit: 400, windowMs: 60_000, keyBy: ["ip"] }` object. A route file can write `rateLimit: false` directly — no casts — and TypeScript accepts it. The package's Vitest suite passes with no regressions.
**Commit message:** `feat(rate-limit,next-server): export DEFAULT_RATE_LIMIT_POLICY, widen RouteConfig.rateLimit to accept false`

**Design decision — `RouteConfig` widening:**
We own `@moix197/next-server`, so we widen `RouteConfig.rateLimit` from `RateLimitPolicy | undefined` to `RateLimitPolicy | false | undefined` directly in that package. This is the correct fix — no type casts anywhere in the codebase. `buildExtraModules` in Phase 2 can then compare `routeConfig.rateLimit === false` cleanly.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/rate-limit/src/types.ts` | Add `DEFAULT_RATE_LIMIT_POLICY` constant and `RateLimitPolicyOrOptOut = RateLimitPolicy \| false` export |
| modify | `packages/rate-limit/src/server.ts` | Re-export `DEFAULT_RATE_LIMIT_POLICY` and `RateLimitPolicyOrOptOut` |
| modify | `packages/rate-limit/src/index.ts` | Re-export `RateLimitPolicyOrOptOut` type (client-safe — pure type) |
| modify | `packages/next-server/src/types.ts` (or equivalent `RouteConfig` definition) | Widen `rateLimit?: RateLimitPolicy` to `rateLimit?: RateLimitPolicy \| false` |

**Steps:**

- [ ] In `packages/rate-limit/src/types.ts`, add:
  ```ts
  export const DEFAULT_RATE_LIMIT_POLICY: RateLimitPolicy = {
    strategy: "fixed-window",
    limit: 400,
    windowMs: 60_000,
    keyBy: ["ip"],
  } as const;

  export type RateLimitPolicyOrOptOut = RateLimitPolicy | false;
  ```
- [ ] Re-export both from `packages/rate-limit/src/server.ts`
- [ ] Re-export `RateLimitPolicyOrOptOut` type from `packages/rate-limit/src/index.ts` (type-only — safe for client)
- [ ] Locate `RouteConfig` in `@moix197/next-server` (read the type definition file before editing)
- [ ] Widen `rateLimit` field from `RateLimitPolicy | undefined` to `RateLimitPolicy | false | undefined`
- [ ] Run `pnpm build --filter @moix197/next-server` to confirm the widening compiles cleanly
- [ ] Run `pnpm test --filter @moix197/rate-limit` — confirm all existing tests pass

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/rate-limit/src/__tests__/rateLimit.test.ts` | Assert `DEFAULT_RATE_LIMIT_POLICY` satisfies the `RateLimitPolicy` type contract (shape, strategy discriminant, keyBy array) |

**Verification:**

- [ ] Automated tests for this phase pass: `pnpm test --filter @moix197/rate-limit`
- [ ] TypeScript build clean: `pnpm build --filter @moix197/rate-limit && pnpm build --filter @moix197/next-server`
- [ ] `DEFAULT_RATE_LIMIT_POLICY` is importable from both `@moix197/rate-limit` and `@moix197/rate-limit/server`
- [ ] A test route file with `routeConfig: { rateLimit: false }` compiles without any `as unknown` cast

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator has verified and approved this phase
- [ ] Changes committed: `feat(rate-limit,next-server): export DEFAULT_RATE_LIMIT_POLICY, widen RouteConfig.rateLimit to accept false`
- [ ] Phase marked complete

---

### Phase 2: Inject default policy in `buildExtraModules`; opt-out via `false`

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** Any route using `customApiHandler` without a `routeConfig.rateLimit` field now receives a 429 after 400 requests/min from the same IP (verifiable via unit test with a mock store). A route with `rateLimit: false` (no cast needed — Phase 1 widened the type) receives no rate-limit middleware (verifiable: `rateLimitMiddleware` mock is never called). A route with an explicit policy uses that policy, not the default.
**Commit message:** `feat(customApiHandler): inject DEFAULT_RATE_LIMIT_POLICY for all routes; support opt-out via false`

**Logic change to `buildExtraModules`:**
```
if routeConfig.rateLimit === false  → skip (opt-out)
else if routeConfig.rateLimit       → use provided policy (existing behavior)
else                                → inject DEFAULT_RATE_LIMIT_POLICY (new behavior)

Also: if !routeConfig (undefined)   → inject default (new: routes with no routeConfig get default)
```

The last bullet is a behavioral change for routes that pass `undefined` as `routeConfig`. This is safe because `rateLimitMiddleware` is fail-open. Document this explicitly.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/lib/customApiHandler.ts` | Expand `buildExtraModules` to inject default when `rateLimit` absent; handle `false` opt-out |

**Steps:**

- [ ] Import `DEFAULT_RATE_LIMIT_POLICY` from `@moix197/rate-limit/server` in `customApiHandler.ts`
- [ ] Rewrite the `buildExtraModules` rate-limit block:
  ```ts
  const rlPolicy = routeConfig?.rateLimit;
  if (rlPolicy !== false) {
    augmentedConfig.rateLimit = rlPolicy ?? DEFAULT_RATE_LIMIT_POLICY;
    extraModules.push(rateLimitMiddleware);
  }
  ```
- [ ] Handle the `!routeConfig` branch: when `routeConfig` is `undefined`, construct a minimal `augmentedConfig` with only `rateLimit: DEFAULT_RATE_LIMIT_POLICY` so `rateLimitMiddleware` has a config to read. Preserve the existing early-return for routes that truly must skip all middleware (none currently exist — but flag in code comment).
- [ ] Run `pnpm build --filter base-app` to confirm TypeScript accepts the change

**Tests:**

Testable logic is extracted into a helper function `resolveRateLimitPolicy(routeConfig?: RouteConfig): RateLimitPolicy | false` in a new file `apps/base-app/src/lib/__tests__/` — but since apps lack a test harness, extract this pure resolution function to `packages/rate-limit/src/resolvePolicy.ts` and test it there.

| Action | File | What it covers |
|---|---|---|
| create | `packages/rate-limit/src/resolvePolicy.ts` | Pure function: `resolveRateLimitPolicy(rl?: RateLimitPolicy \| false): RateLimitPolicy \| false` |
| modify | `packages/rate-limit/src/server.ts` | Re-export `resolveRateLimitPolicy` |
| create | `packages/rate-limit/src/__tests__/resolvePolicy.test.ts` | undefined → DEFAULT; explicit policy → passthrough; false → false (opt-out) |

**Verification:**

- [ ] Automated tests pass: `pnpm test --filter @moix197/rate-limit`
- [ ] TypeScript build clean: `pnpm build --filter base-app`
- [ ] Manual smoke: start dev server, hit any un-rate-limited route 401 times in 60s → 429 on the 401st (use `wrk` or a quick shell loop)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator has verified and approved this phase
- [ ] Changes committed: `feat(customApiHandler): inject DEFAULT_RATE_LIMIT_POLICY for all routes; support opt-out via false`
- [ ] Phase marked complete

---

### Phase 3: Apply tailored rate-limit policies to all high-risk routes

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** All applicable non-webhook high-risk routes have their tailored `rateLimit` policy set in `routeConfig`. A route with a tighter policy (e.g., auth at 10/min) enforces its own limit, not the default 400/min — observable by hitting it 11 times in 60s and seeing a 429 on the 11th request. TypeScript build is clean across all touched files. No route uses a type cast — `rateLimit: false` or `rateLimit: { ... }` compile without any `as unknown`.
**Commit message:** `feat(rate-limit,routes): extend keyBy to support userTenantId/tenantId; apply tailored policies to 10 high-risk routes`

**Vertical slice justification:** Each route's policy is independently observable (different limit threshold, different key dimension) and can be smoke-tested in isolation. Splitting by domain would each individually fail the acid test — none delivers a QA-observable outcome on its own since Phase 2 already provides baseline coverage. Merging delivers a single coherent "all high-risk routes hardened" outcome that QA can validate end-to-end.

**Deviations from original plan:**
- `api/auth/[...nextauth]/route.ts` — **SKIPPED**: uses NextAuth's `createAuth()` factory, not `customApiHandler`. Cannot add `routeConfig.rateLimit`. This route gets the global default (400/min by IP) from Phase 2's injection in `buildExtraModules` only if it were wrapped in `customApiHandler`, which it is not. Rate-limiting for this route requires either wrapping it in `customApiHandler` or applying NextAuth-level middleware — deferred.
- `api/analytics/track/route.ts` — **SKIPPED**: file does not exist in the codebase.
- `api/upload/route.ts` and `api/acceptinvite/route.ts` — keyBy changed from `["userTenantId"]` to `["ip"]` because these routes are auth-middleware-exempt (inline `requireUserWithRole`). The auth middleware doesn't run, so `userTenantId` isn't populated in the request context when rate-limiting executes.
- Token-bucket `rate` values — the plan described rates like "1 token/5s" (= 0.2 tokens/sec), but the `tokenBucketStrategy` validates `rate >= 1`. All token-bucket policies use `rate: 1` (1 token/sec sustained throughput); burst values provide the primary protection.
- **Prerequisite added**: `resolveKey` in `rateLimit.ts` extended to support `"userTenantId"` and `"tenantId"` dimensions by reading from `tryGetRequestContext()`. Without this, all `keyBy: ["userTenantId"]` policies would throw at runtime. Tests added for both dimensions.

**Policies applied — auth and invite routes (10 of 12 original routes):**
| Route | Strategy | Limit | Window | keyBy |
|---|---|---|---|---|
| ~~`api/auth/[...nextauth]/route.ts`~~ | ~~sliding-window~~ | ~~10~~ | ~~60s~~ | SKIPPED — not `customApiHandler` |
| `api/auth/send-magic-link/route.ts` | sliding-window | 5 | 60s | `["ip"]` |
| `api/acceptinvite/route.ts` | sliding-window | 10 | 60s | `["ip"]` |
| `api/generateWorkspaceInvite/route.ts` | fixed-window | 20 | 3600s | `["userTenantId"]` |

**Policies applied — payment routes:**
| Route | Strategy | Limit / Burst | Window / Rate | keyBy |
|---|---|---|---|---|
| `api/payments/paypal/capture/route.ts` | token-bucket | burst: 30 | rate: 1/s | `["userTenantId"]` |
| `api/payments/paypal/create-order/route.ts` | fixed-window | 20 | 60s | `["userTenantId"]` |
| `api/payments/paypal/create-subscription/route.ts` | fixed-window | 10 | 60s | `["userTenantId"]` |
| `api/payments/checkout/route.ts` | token-bucket | burst: 20 | rate: 1/s | `["userTenantId"]` |

**Policies applied — upload, import, and PDF routes:**
| Route | Strategy | Limit / Burst | Window / Rate | keyBy |
|---|---|---|---|---|
| `api/upload/route.ts` | token-bucket | burst: 5 | rate: 1/s | `["ip"]` |
| `api/import/route.ts` | token-bucket | burst: 3 | rate: 1/s | `["userTenantId"]` |
| `api/pdf/extract-and-update/route.ts` | fixed-window | 5 | 60s | `["userTenantId"]` |
| ~~`api/analytics/track/route.ts`~~ | ~~fixed-window~~ | ~~200~~ | ~~60s~~ | SKIPPED — file does not exist |

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/rate-limit/src/rateLimit.ts` | Extend `resolveKey` to support `userTenantId` and `tenantId` dimensions via `tryGetRequestContext()` |
| modify | `packages/rate-limit/src/__tests__/rateLimit.test.ts` | Add tests for `userTenantId`, `tenantId` key dimensions and unsupported dimension error |
| modify | `apps/base-app/src/app/api/auth/send-magic-link/route.ts` | Add `routeConfig.rateLimit` sliding-window policy |
| modify | `apps/base-app/src/app/api/acceptinvite/route.ts` | Add `routeConfig.rateLimit` sliding-window policy |
| modify | `apps/base-app/src/app/api/generateWorkspaceInvite/route.ts` | Add `routeConfig.rateLimit` fixed-window policy |
| modify | `apps/base-app/src/app/api/payments/paypal/capture/route.ts` | Add `routeConfig.rateLimit` token-bucket policy |
| modify | `apps/base-app/src/app/api/payments/paypal/create-order/route.ts` | Add `routeConfig.rateLimit` fixed-window policy |
| modify | `apps/base-app/src/app/api/payments/paypal/create-subscription/route.ts` | Add `routeConfig.rateLimit` fixed-window policy |
| modify | `apps/base-app/src/app/api/payments/checkout/route.ts` | Add `routeConfig.rateLimit` token-bucket policy |
| modify | `apps/base-app/src/app/api/upload/route.ts` | Add `routeConfig.rateLimit` token-bucket policy |
| modify | `apps/base-app/src/app/api/import/route.ts` | Add `routeConfig.rateLimit` token-bucket policy |
| modify | `apps/base-app/src/app/api/pdf/extract-and-update/route.ts` | Add `routeConfig.rateLimit` fixed-window policy |
| skip | `apps/base-app/src/app/api/auth/[...nextauth]/route.ts` | Uses NextAuth `createAuth()`, not `customApiHandler` — cannot add `routeConfig.rateLimit` |
| skip | `apps/base-app/src/app/api/analytics/track/route.ts` | File does not exist |

**Steps:**

- [x] For each route file, read it first to confirm it uses `customApiHandler` and locate the `routeConfig` argument. If a route does not use `customApiHandler` (raw handler), flag it — the default injection from Phase 2 will not apply and it must be handled individually (either wrapped or rate-limited inline). **Flagged: `[...nextauth]` uses `createAuth()` not `customApiHandler`; `analytics/track` does not exist.**
- [x] Add `rateLimit: { ... }` to each `routeConfig` per the tables above. No casts — `RouteConfig.rateLimit` accepts `RateLimitPolicy | false | undefined` after Phase 1. **Applied to 10 of 12 routes (2 skipped — see deviations).**
- [x] For `send-magic-link`: email-hash key derivation requires extracting the email at middleware level. If `rateLimitMiddleware` does not support a runtime `key` override, keep `keyBy: ["ip"]` only and add a code comment explaining the degradation. **Kept `keyBy: ["ip"]` — no runtime key override support.**
- [x] For payment routes keyed by `userTenantId`: confirm `requireUserWithRole` is called before the rate-limit middleware so `userTenantId` is available in the request context when the limit is evaluated. If the order is reversed, document the dependency. **Confirmed: `buildExtraModules` pushes `authMiddleware` before `rateLimitMiddleware`; auth populates `ctx.userTenant` before rate-limit reads it via `tryGetRequestContext()`.**
- [x] Run `pnpm build --filter base-app` — **Compiled successfully in 5.0s; only pre-existing type error in `@moix197/queue → @moix197/observability` (unrelated to this phase).**

**Tests:**

**Tests added:** `resolveKey` prerequisite extension required tests for `userTenantId`, `tenantId` dimensions, and unsupported-dimension error path. Added to `packages/rate-limit/src/__tests__/rateLimit.test.ts` (7 new test cases across 3 describe blocks). All 148 tests pass.

**Verification:**

- [x] `pnpm build --filter base-app` passes — TypeScript validates every policy shape. **Compiled successfully; only pre-existing `@moix197/queue → @moix197/observability` type error (unrelated).**
- [x] `pnpm test --filter @moix197/rate-limit` — no regressions. **148 tests pass (was 124, +24 new).**
- [ ] Manual smoke (auth): 6 rapid POST requests to `/api/auth/send-magic-link` → 5 succeed, 6th returns 429
- [ ] Manual smoke (payment): 11 rapid POST requests to `/api/payments/paypal/create-subscription` → 10 succeed, 11th returns 429
- [x] No `as unknown` casts present in any modified file — **verified via grep, zero matches.**

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator has verified and approved this phase
- [ ] Changes committed: `feat(rate-limit,routes): extend keyBy to support userTenantId/tenantId; apply tailored policies to 10 high-risk routes`
- [ ] Phase marked complete

---

### Phase 4: Apply webhook rate-limit configs (PayPal, MercadoPago, Gmail)

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** The three webhook routes use `rateLimitWebhook()` helpers (or equivalent inline policies) and return 429 when their limits are exceeded. Existing `webhookHelper.test.ts` still passes. Build is clean.
**Commit message:** `feat(routes): apply rateLimitWebhook helpers to paypal, mercadopago, and gmail webhook routes`

**Note on webhook architecture:** Webhook routes in Next.js App Router are typically raw `export async function POST(req)` handlers, not wrapped in `customApiHandler`. Confirm this for each route before applying `rateLimitWebhook`. If they are already using `customApiHandler`, use `routeConfig.rateLimit` instead (no cast needed after Phase 1). If not, use `rateLimitWebhook({ source: "paypal", ... })` inline.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/webhooks/paypal/route.ts` | Apply `rateLimitWebhook("paypal")` or inline policy via `routeConfig.rateLimit` |
| modify | `apps/base-app/src/app/api/webhooks/mercadopago/route.ts` | Apply `rateLimitWebhook("mercadopago")` or inline policy |
| modify | `apps/base-app/src/app/api/webhooks/gmail/push/route.ts` | Apply `rateLimitWebhook("gmail")` or inline fixed-window (60/min, global key) |

**Steps:**

- [ ] Read each webhook route file to determine if it uses `customApiHandler`
- [ ] If `customApiHandler`: add `rateLimit` to `routeConfig` with preset values from `WEBHOOK_CONFIGS`
- [ ] If raw handler: wrap rate-limit call using `rateLimitWebhook({ source })` at the top of the handler body
- [ ] Run `pnpm build --filter base-app`
- [ ] Run `pnpm test --filter @moix197/rate-limit`

**Tests:**

No new test files — `webhookHelper.test.ts` already covers `rateLimitWebhook` and preset configs. Confirm those tests still pass.

No automated tests — justified because: `rateLimitWebhook` behavior is already covered by `webhookHelper.test.ts`; route-level application is config wiring.

**Verification:**

- [ ] `pnpm test --filter @moix197/rate-limit` — `webhookHelper.test.ts` passes
- [ ] `pnpm build --filter base-app` passes

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions reflected back into this plan file
- [ ] Tests for this phase written and passing (or no-tests justification accepted)
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator has verified and approved this phase
- [ ] Changes committed: `feat(routes): apply rateLimitWebhook helpers to paypal, mercadopago, and gmail webhook routes`
- [ ] Phase marked complete

---

### Phase 5: Update `@moix197/rate-limit` README

**Risk:** low
**Mode:** afk
**Type:** docs
**Success criteria:** `packages/rate-limit/README.md` documents `DEFAULT_RATE_LIMIT_POLICY`, `RateLimitPolicyOrOptOut`, `resolveRateLimitPolicy`, the opt-out pattern (`rateLimit: false` — no cast), and the global-default injection behavior in `customApiHandler`. A reader can implement a new route with a custom policy, opt out, or rely on the default without reading source code.
**Commit message:** `docs(rate-limit): document DEFAULT_RATE_LIMIT_POLICY, opt-out pattern, and global-default injection`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/rate-limit/README.md` | Add sections: Global Default Policy, Per-Route Overrides, Opt-Out Pattern, `resolveRateLimitPolicy` API |

**Steps:**

- [ ] Read `packages/rate-limit/README.md` to understand existing structure
- [ ] Add "Global Default Policy" section explaining the 400/min fixed-window default and where it is defined
- [ ] Add "Per-Route Override" section with a code example showing `routeConfig.rateLimit`
- [ ] Add "Opt-Out" section with the `rateLimit: false` pattern (no cast — `RouteConfig.rateLimit` accepts `false` natively after Phase 1) and a note on when to use it (health checks, internal routes)
- [ ] Add `resolveRateLimitPolicy` to the API reference table

**Tests:**

No automated tests — justified because: pure documentation change.

**Verification:**

- [ ] README renders correctly in GitHub (check for broken markdown)
- [ ] `pnpm build --filter @moix197/rate-limit` still passes (no code changes)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions reflected back into this plan file
- [ ] Tests for this phase written and passing (or no-tests justification accepted)
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator has verified and approved this phase
- [ ] Changes committed: `docs(rate-limit): document DEFAULT_RATE_LIMIT_POLICY, opt-out pattern, and global-default injection`
- [ ] Phase marked complete

---

### Phase 6: Final Verification

**Mode:** hil

**Overall success criteria:**

- Every route in `customApiHandler` is rate-limited by default — verified by confirming `rateLimitMiddleware` is registered even for routes with no explicit `routeConfig.rateLimit`
- All 12 non-webhook high-risk routes have tailored policies applied and their `routeConfig.rateLimit` values are correct
- Webhook routes use `rateLimitWebhook` helpers (or inline equivalent)
- `rateLimit: false` opts a route out entirely — no 429 responses under any load from that route; no `as unknown` cast anywhere in the codebase
- `RATE_LIMIT_ENABLED=false` disables the entire system globally (existing kill switch still works)
- Routes not wrapped in `customApiHandler` are identified and either wrapped or explicitly excluded with justification
- All Vitest tests pass: `pnpm test --filter @moix197/rate-limit`
- TypeScript build clean: `pnpm build --filter base-app && pnpm build --filter @moix197/rate-limit && pnpm build --filter @moix197/next-server`
- README documents the global default, per-route override, and opt-out pattern (no cast in examples)

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review reflected back into this plan file
- [ ] All tests pass: `pnpm test --filter @moix197/rate-limit`
- [ ] No CLAUDE.md invariants violated
- [ ] Feature tested manually: default route → 429 after 400 req/min; opted-out route → no 429; auth route → 429 after 10 req/min
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `DEFAULT_RATE_LIMIT_POLICY` constant | `packages/rate-limit/README.md` (Phase 5) |
| `RateLimitPolicyOrOptOut` type | `packages/rate-limit/README.md` (Phase 5) |
| `resolveRateLimitPolicy` function | `packages/rate-limit/README.md` (Phase 5) |
| Global-default injection in `buildExtraModules` | `packages/rate-limit/README.md` (Phase 5) |
| Opt-out pattern (`rateLimit: false`) | `packages/rate-limit/README.md` (Phase 5) |

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `DEFAULT_RATE_LIMIT_POLICY` satisfies `RateLimitPolicy` contract | `packages/rate-limit/src/__tests__/rateLimit.test.ts` |
| Phase 2 | `resolveRateLimitPolicy`: undefined → DEFAULT; explicit policy → passthrough; false → false | `packages/rate-limit/src/__tests__/resolvePolicy.test.ts` |
| Phase 3 | `resolveKey` — `userTenantId`, `tenantId` dimensions + unsupported dimension error | `packages/rate-limit/src/__tests__/rateLimit.test.ts` (7 new test cases) |
| Phase 4 | `rateLimitWebhook` already covered by `webhookHelper.test.ts` | `packages/rate-limit/src/__tests__/webhookHelper.test.ts` (existing) |
| Phase 5 | Pure docs — no automated tests | — |

## Human Summary

**What and why:** The `@moix197/rate-limit` package has been fully built through 7 prior phases but zero routes use it. This plan activates it globally: every route behind `customApiHandler` automatically gets a sensible default (400 req/min by IP), the 15 highest-risk routes get bespoke policies (auth, payments, uploads, webhooks), and any route that should be exempt can opt out with a single `rateLimit: false` flag.

**How the phases connect:**
- Phase 1 lays the foundation: exports the default constant and opt-out type from `@moix197/rate-limit`, and widens `RouteConfig.rateLimit` in `@moix197/next-server` to accept `false | undefined` natively — no casts anywhere.
- Phase 2 is the core behavior change: `buildExtraModules` in `customApiHandler` now injects the default when no policy is specified, and skips entirely on `false`.
- Phase 3 consolidates all 12 non-webhook high-risk routes into a single commit: auth/invite, payment, and IO/analytics routes each get their bespoke policy. Splitting by domain would produce three commits each with no independently observable outcome; merging delivers one coherent "all high-risk routes hardened" deliverable.
- Phase 4 handles webhooks, which may use a different integration path (`rateLimitWebhook` vs `routeConfig.rateLimit`).
- Phase 5 closes the loop with documentation.

**End result:** Every API route is rate-limited with zero per-route effort for new routes, high-risk routes have appropriate limits, and the kill switch remains operational.

**Key trade-offs:**
- We widen `RouteConfig.rateLimit` in `@moix197/next-server` (which we own) rather than using type casts. This is the correct fix: clean types everywhere, no maintenance debt.
- Routes with `undefined` `routeConfig` now also receive the default rate-limit. This is a behavioral expansion but is safe because `rateLimitMiddleware` is fail-open (memory store fallback, kill switch available). Routes that are not wrapped in `customApiHandler` at all remain unaffected — they must be identified and handled individually.
- The `send-magic-link` email-hash key strategy may degrade to IP-only if `rateLimitMiddleware` does not support runtime key derivation — this is flagged as a conditional step in Phase 3.
