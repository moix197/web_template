# Plan: fix(create): resolve tenantId throw on fresh-tenant self-creation

**Created:** 2026-06-11
**Branch:** feat/tenant-language-timezone
**Status:** done

## Context

POST /api/create `{category:'tenants', activeTenant:null, data:{name,industry,language,timezone}}` throws `Error: Could not resolve tenantId from any source` on fresh installations with no active tenant. The bug lives in `createLifecycle.ts:194` where `webhookTenantId = resolveTenantId(...)` runs unconditionally — even for self-creating categories (tenants, users, userTenants) that by definition have no active tenant yet.

Root cause: the question "can this category be created without an active tenant?" is duplicated as three drifting ad-hoc checks. One site was missed (the webhook broadcast path). The fix collapses all three to a single config-driven predicate, `canCreateWithoutActiveTenant`, sourced from a new boolean key `requiresActiveTenant` on the config schema.

## Risk: medium

## Dependencies & Risks

- `requiresActiveTenant` is a new config top-level key → `categoryConfigMetaSchema.ts` must be updated and meta-schema tests must stay green.
- `assertTenantActive` in route.ts may have other call sites — must grep `assertTenantActive` in `apps/base-app/src/app/api/create/route.ts` and the broader codebase before deciding migration strategy; prefer lower blast-radius option.
- `resolveTenantId` throw contract must stay intact for genuinely tenant-scoped categories — the existing "throws when tenantId cannot be resolved" test case must continue to pass unchanged.
- `webhookTenantId = ""` (empty string) must be confirmed safe downstream in `buildHookBroadcastCallback` / `broadcastItemEvent` before this fix ships.
- This fix must land as a single cherry-pickable commit, independent of the branch's tenant-language-timezone feature commits.

## Phases

---

### Phase 1: Config flag + predicate + three-site migration + tests (vertical slice)

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** A fresh POST /api/create with `{category:'tenants', activeTenant:null}` no longer throws. All three drift sites replaced by the predicate. All automated tests green. meta-schema test green.
**Commit message:** `fix(create): resolve tenantId throw on fresh-tenant self-creation`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/helpers/src/configHelpers/canCreateWithoutActiveTenant.ts` | New universal predicate: `export const canCreateWithoutActiveTenant = (cfg?: { requiresActiveTenant?: boolean } \| null): boolean => cfg?.requiresActiveTenant === false` |
| modify | `packages/helpers/src/index.ts` | Export `canCreateWithoutActiveTenant` from package root |
| modify | `packages/helpers/README.md` | Document new helper under API/Available Methods section |
| modify | `apps/base-app/src/data/config/tenants.ts` | Add `requiresActiveTenant: false` |
| modify | `apps/base-app/src/data/config/users.ts` | Add `requiresActiveTenant: false` |
| modify | `apps/base-app/src/data/config/userTenants.ts` | Add `requiresActiveTenant: false` |
| modify | `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` | Add `requiresActiveTenant` to access-control tier: type boolean, required false, usedByCount 3, exampleConfigs ["tenants","users","userTenants"] |
| modify | `packages/server-helpers/src/createLifecycle.ts` | Line 151: replace inline `category !== "tenants" && category !== "usertenants"` check with `!canCreateWithoutActiveTenant(cfg)`. Line 194: wrap as `webhookTenantId = canCreateWithoutActiveTenant(cfg) ? "" : resolveTenantId(...)` |
| modify | `apps/base-app/src/app/api/create/route.ts` | Replace `SKIPPED_CATEGORIES` / `assertTenantActive` skip with predicate. See decision note in Steps below. |

**Steps:**

- [x] Call MCP `get_config_api` for the `tenants` config to confirm the access-control tier shape and valid top-level key additions before touching any config file.
- [x] Call MCP `get_rbac` to confirm no permission side-effects of introducing `requiresActiveTenant`.
- [x] Grep **`assertTenantActive`** across the full codebase to enumerate all call sites:
  - Command: `grep -r "assertTenantActive" apps/base-app/src`
  - **Option A — only 1 call site (route.ts):** resolve `getConfigByCategory(body.category)` inline before the guard and pass the resolved cfg to the predicate; remove or conditionalize the `assertTenantActive` call for self-creating categories. `assertTenantActive`'s own implementation is NOT changed.
  - **Option B — multiple call sites:** keep `assertTenantActive`'s existing signature and implementation unchanged. In route.ts only, load config inline before the existing guard call, evaluate `canCreateWithoutActiveTenant(cfg)`, and skip the guard for self-creating categories. Other call sites are untouched.
  - Either option must preserve `assertTenantActive`'s full throw behavior for all tenant-scoped routes — do not soften or remove any existing guard logic.
  - Record the chosen option and call-site count in a comment adjacent to the route.ts change.
- [x] **Verify `webhookTenantId = ""` is safe downstream:** grep `buildHookBroadcastCallback` and `broadcastItemEvent` in `packages/server-helpers/src/` for how tenantId is consumed. Confirm that an empty-string tenantId causes no crash (e.g., the broadcast is skipped or the socket room name resolves to a harmless empty-room string). Record finding inline. If empty string would crash downstream, use `null` or a sentinel value instead and update the plan accordingly.
- [x] Create `packages/helpers/src/configHelpers/canCreateWithoutActiveTenant.ts` with the predicate. The function signature must be fully typed: `(cfg?: { requiresActiveTenant?: boolean } | null): boolean`. The implementation `cfg?.requiresActiveTenant === false` is correct for ALL input shapes: `undefined cfg` → false (needs tenant), `null cfg` → false (needs tenant), `cfg` without the key → false (needs tenant, absent = default), `requiresActiveTenant: true` → false (needs tenant), `requiresActiveTenant: false` → **true** (can create without tenant), `requiresActiveTenant: null` → false (needs tenant, `null !== false`). Zero imports from `@moix197/db`, `@moix197/server-helpers`, `mongoose`, or any backend-only package.
- [x] Export `canCreateWithoutActiveTenant` from `packages/helpers/src/index.ts`.
- [x] Add `requiresActiveTenant: false` to configs: tenants, users, userTenants.
- [x] Call MCP `validate_config` on each of the three edited configs and resolve any errors before proceeding.
- [x] Update `apps/mcp-server/src/data/categoryConfigMetaSchema.ts`: add `requiresActiveTenant` entry in the access-control tier array with exact shape `{ key: "requiresActiveTenant", type: "boolean", required: false, tier: "access-control", usedByCount: 3, exampleConfigs: ["tenants","users","userTenants"], description: "When false, the category can be created without a pre-existing active tenant (bootstrap categories only). Absent or true = tenant-scoped (default)." }`.
- [x] Migrate `createLifecycle.ts:151` — import `canCreateWithoutActiveTenant` from `@moix197/helpers`; replace inline string comparison with `!canCreateWithoutActiveTenant(cfg)`.
- [x] Migrate `createLifecycle.ts:194` — wrap resolveTenantId: `webhookTenantId = canCreateWithoutActiveTenant(cfg) ? "" : resolveTenantId(req, userTenant, body)` (match exact parameter names in the current signature). Do NOT alter `resolveTenantId` itself.
- [x] Migrate `route.ts` — apply the chosen Option A or B from the grep step above.
- [x] Write unit tests (see Tests table below). Every fixture object must include a `tenantId` field. Use `expect.objectContaining()` for all mock-call assertions. Use fixture factory functions (`makeCfg`, `makeCtx`, etc.) for any object used in more than one test case — do not duplicate fixture literals across tests.
- [x] Run `npx turbo run test --filter=helpers` and confirm green.
- [x] Run `npx turbo run test --filter=server-helpers` and confirm green.
- [x] Run `npx turbo run test --filter=mcp-server` and confirm meta-schema test green.
- [x] Update `packages/helpers/README.md` — add `canCreateWithoutActiveTenant(cfg)` under API/Available Methods with a one-line description and the full list of input shapes and their return values.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/canCreateWithoutActiveTenant.test.ts` | All 6 input shapes explicitly: `undefined` cfg → false; `null` cfg → false; cfg without `requiresActiveTenant` key → false; `requiresActiveTenant: true` → false; `requiresActiveTenant: false` → **true**; `requiresActiveTenant: null` → false |
| modify | `packages/server-helpers/src/__tests__/createLifecycle.test.ts` | (1) **New case:** "resolveContext succeeds for fresh tenant (activeTenant=null, category=tenants) — no throw, webhookTenantId === ''" using DI-mock pattern (`vi.mock("@moix197/db/server")`), fixture factories `makeDeps`/`makeCfgForCat`/`makeUserTenant` (create factory if not already present), tenantId present in all fixture objects, `expect.objectContaining()` for mock-call assertions. (2) **Existing case preserved unchanged:** "throws when tenantId cannot be resolved for a tenant-scoped category" — this case must still pass and must still assert that the throw fires when `resolveTenantId` cannot resolve and the category is NOT self-creating. (3) **New regression case:** "resolveContext for tenant-scoped category WITH active tenant still calls resolveTenantId" — assert that `resolveTenantId` (or the spy on it) IS called exactly once, confirming the non-self-creating path is unchanged. |

**Verification:**

- [x] `npx turbo run test --filter=helpers` passes
- [x] `npx turbo run test --filter=server-helpers` passes
- [x] `npx turbo run test --filter=mcp-server` passes (meta-schema test)
- [x] MCP `validate_config` called on tenants, users, userTenants configs — no errors
- [x] `resolveTenantId` throw contract verified still intact by existing test case (case 2 above)
- [x] New regression case (case 3 above) confirms `resolveTenantId` is still called for tenant-scoped categories
- [x] `canCreateWithoutActiveTenant` has no imports from `@moix197/db`, `@moix197/server-helpers`, `mongoose`, or any backend-only package
- [x] `webhookTenantId = ""` downstream safety confirmed via grep of `buildHookBroadcastCallback` / `broadcastItemEvent` — finding recorded in plan (or source updated to use safe sentinel if empty string is unsafe)
- [x] `assertTenantActive` behavior for tenant-scoped routes confirmed unchanged — no softening of existing guard logic

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn — N/A: review run in-session via code-reviewer subagent (execute-prd remediation loop)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A: in-session subagent review
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — added `requiresActiveTenant?: boolean` to `CategoryConfig` (`apps/base-app/src/types/configs.ts`) to resolve route.ts TS2559
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(create): resolve tenantId throw on fresh-tenant self-creation`
- [x] Phase marked complete

---

### Phase 2: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil
**Type:** test

**Overall success criteria:**

- Fresh POST /api/create `{category:'tenants', activeTenant:null, data:{name,industry,language,timezone}}` succeeds end-to-end with no throw.
- All automated tests green across helpers, server-helpers, mcp-server.
- The fix commit is standalone and cherry-pickable to develop.
- No CLAUDE.md invariants violated.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) — N/A: review run in-session via code-reviewer subagent
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A: in-session subagent review
- [x] Code-reviewer agent reviews the entire change end-to-end
- [x] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [x] All tests pass: `npx turbo run test --filter=helpers`, `--filter=server-helpers`, `--filter=mcp-server` — helpers 462, server-helpers 148, mcp-server 29
- [x] MCP `validate_config` called on tenants, users, userTenants — all clean (users: only pre-existing RBAC-registry gap, unrelated)
- [x] MCP meta-schema reflects `requiresActiveTenant` in access-control tier with correct `usedByCount: 3` and `exampleConfigs: ["tenants","users","userTenants"]`
- [x] No CLAUDE.md invariants violated (DRY, no raw Mongoose, helper in @moix197/helpers, README updated, `tenantId` in all test fixtures, `expect.objectContaining()` for mock assertions)
- [x] Feature tested manually: create a fresh tenant with no active tenant via the UI/API — no throw, tenant created successfully
- [x] Regression verified: create a record for a tenant-scoped category WITH active tenant — still works, `resolveTenantId` still called, no change in behavior
- [x] `webhookTenantId = ""` downstream safety confirmed: realtime broadcast does not crash when tenantId is empty string
- [x] Overall success criteria met
- [x] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
| --- | --- |
| `canCreateWithoutActiveTenant` helper | `packages/helpers/README.md` — API/Available Methods section (include all 6 input shapes and return values) |

## Tests

| Phase | Logic under test | Test file |
| --- | --- | --- |
| Phase 1 | `canCreateWithoutActiveTenant` — all 6 input shapes | `packages/helpers/src/__tests__/canCreateWithoutActiveTenant.test.ts` |
| Phase 1 | `resolveContext` no-throw for fresh-tenant self-creating category; throw preserved for tenant-scoped; `resolveTenantId` still called for tenant-scoped | `packages/server-helpers/src/__tests__/createLifecycle.test.ts` |
| Phase 1 | meta-schema integrity after new key | `apps/mcp-server/src/__tests__/` (run via `--filter=mcp-server`) |

## Human Summary

**What:** A single config-driven fix that eliminates the `Could not resolve tenantId` throw when creating the first tenant on a fresh installation.

**Why it broke:** Three places in the codebase independently checked "is this a self-creating category?" with slightly different string lists that had already drifted (wrong casing, missing entries). The webhook broadcast path at `createLifecycle.ts:194` had no such guard at all, so `resolveTenantId` always ran and always threw when there was no active tenant.

**How it's fixed:** Introduce one authoritative boolean config key `requiresActiveTenant: false` on the three bootstrap configs (tenants, users, userTenants). A single pure predicate `canCreateWithoutActiveTenant(cfg)` in `@moix197/helpers` reads this flag. The predicate is backward-safe for every cfg shape: undefined, null, missing key, `true`, `null`, and `false` — only the explicit `false` returns true (can create without tenant). All three drift sites are migrated to this predicate. The throw at line 194 is guarded: `webhookTenantId` is set to `""` for self-creating categories (confirmed safe downstream before shipping). `assertTenantActive` is NOT weakened for tenant-scoped routes.

**End result:** One cherry-pickable commit. Fresh-tenant creation works. Existing tenant-scoped creation is unchanged — `resolveTenantId` is still called and the throw still fires for any tenant-scoped category without an active tenant. The fix is self-documenting via config.
