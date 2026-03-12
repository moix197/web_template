# Plan: Route Refactoring — Reduced, Risk-Stratified

## Context

The 6 core CRUD routes are monolithic (107–443 lines) with identical boilerplate blocks. This plan has two complementary layers:

1. **Phase 1** — Extract 3 mechanical helpers into `packages/server-helpers` (shared, tested, pure)
2. **Phase 2** — Apply those helpers AND extract file-local named helpers per route so the main handler becomes a thin ~15-line orchestrator

**Why file-local helpers are safe to extract aggressively:** they don't carry the shared-helper risks (stack trace obscuring across files, cross-file coupling). If `resolveContext` fails, the trace is still inside the same file. This is different from the deferred "resolveFilteredFields" concern, which was about a shared package helper.

---

## Naming Consistency Reference

Every file-local helper uses the **same name** in every route that has it. If a route has auth, it gets `resolveAuth`. If it has config+validation setup, it gets `resolveContext`. No per-route name variations for shared concepts.

| Helper | create | update | delete | bulkUpdate | getData | getAssignedItems |
|---|---|---|---|---|---|---|
| `resolveAuth` | ✅ | ✅ | ✅ | ✅ | ✅ * | ✅ * |
| `resolveContext` | ✅ | ✅ | — | ✅ | ✅ | ✅ |
| `buildHookBroadcastCallback` | ✅ | ✅ | ✅ | — | — | — |
| `runXLifecycle` | `runCreateLifecycle` | `runUpdateLifecycle` | `runDeleteLifecycle` | `runBulkUpdateLifecycle` | — | — |
| `buildOperationCallback` | ✅ | — | — | — | — | — |
| `buildUpdateOperationCallback` | — | ✅ | — | — | — | — |
| `buildParentHookOperationCallback` | — | ✅ | — | — | — | — |
| `assertMembershipPermission` | — | ✅ | — | — | — | — |
| `SKIPPED_CATEGORIES` | ✅ | ✅ | ✅ | — | — | — |

\* `getData` and `getAssignedItems`: `resolveAuth` uses the **actual data category** (not `"userTenants"`) — the wrapper name is the same, the implementation differs. Note this difference inside the function with a comment.

`runXLifecycle` is the one intentional naming variation — the verb suffix reflects the route's action and is necessary to avoid confusion when reading the file.

---

## File-Local Helper Pattern (applied in Phase 2)

Each route's main handler becomes a thin orchestrator:

```typescript
async function create(req: Request): Promise<CreateResponse> {
  const body = (await req.json()) as CreateRequestBody;
  const { userToken, userTenant } = await resolveAuth(req, body);
  assertTenantActive(userTenant, body.category, SKIPPED_CATEGORIES);
  const { activeTenantConfigs, cfgForCat, validatedValues, tenantId, webhookTenantId } =
    resolveContext(body, userToken, userTenant);
  const broadcastCallback = buildHookBroadcastCallback(activeTenantConfigs, webhookTenantId);
  const insertedItem = await runCreateLifecycle({
    body, userToken, userTenant, cfgForCat, activeTenantConfigs,
    validatedValues, tenantId, broadcastCallback,
  });
  await runAccessMirroringHook("create", insertedItem, body.category, cfgForCat,
    basicModels, undefined, undefined, activeTenantConfigs)
    .catch(err => console.error(`Access mirroring failed for ${body.category}:`, err));
  await broadcastItemEvent({
    event: "category:itemCreated", category: body.category,
    itemId: insertedItem._id?.toString() || "",
    tenantId: webhookTenantId, cfgForCat, item: insertedItem,
  });
  return { message: `New ${body.category} item created successfully`, value: insertedItem };
}
```

File-local helpers are declared below the main handler (or above, whichever is consistent with the file's style) and **never exported**.

---

## Approach Summary

| Abstraction | Risk | Decision |
|---|---|---|
| `resolveTenantId` | Low — pure, 4-line ternary ×5 | ✅ Phase 1 (shared package) |
| `buildUserContext` | Low — mechanical spread ×9 | ✅ Phase 1 (shared package) |
| `broadcastItemEvent` | Low — scopeField branch ×3 | ✅ Phase 1 (shared package) |
| `resolveAuth` per route | Low — file-local, wraps requireUserWithRole | ✅ Phase 2 (file-local) |
| `resolveContext` per route | Low — file-local, bundles configs+fields+validation | ✅ Phase 2 (file-local) |
| `buildHookBroadcastCallback` per route | Low — file-local, wraps broadcastCallback | ✅ Phase 2 (file-local) |
| `runXLifecycle` per route | Low — file-local, extracts lifecycle ops | ✅ Phase 2 (file-local) |
| `withAuth` HOF (shared) | High — obscures stack traces, DI overhead | ⏸ Deferred |
| `buildBroadcastCallback` (shared) | Medium — invariant implicit in generic name | ⏸ Deferred |

---

## Package Structure Note

`packages/server-helpers` currently has **no `src/` subdirectory** — existing files sit at the package root. New files for this refactor go into **`packages/server-helpers/src/`**.
- New source: `packages/server-helpers/src/routeHelpers.ts`
- New tests: `packages/server-helpers/src/__tests__/routeHelpers.test.ts`
- Export from index.ts as `export * from "./src/routeHelpers"`

---

## Phase 1 — Build 3 Shared Helpers + Export (no route changes) ✅ DONE

### `packages/server-helpers/src/routeHelpers.ts` — implemented
### `packages/server-helpers/src/__tests__/routeHelpers.test.ts` — implemented
### `packages/server-helpers/index.ts` — export added

#### `resolveTenantId`
Replaces: `body?.activeTenant?._id || userTenant?.tenantId?._id || userTenant?.tenantId?.toString?.() || fallback` (duplicated 5×).

#### `buildUserContext`
Replaces: `{ ...userToken, userTenant: { ...((userTenant && userTenant) || {}) } }` (duplicated 9×).

#### `broadcastItemEvent`
Replaces the ~15-line `scopeField` check-then-branch at end of `create`, `update`, `delete`.

> **Note on `update`:** the route fetches updatedDoc inline before broadcasting when scopeField is set. That fetch stays inline — `broadcastItemEvent` receives the already-fetched doc as `item`.

---

## Phase 1b — Unit Tests (Vitest) ✅ DONE

`packages/server-helpers/src/__tests__/routeHelpers.test.ts` — all tests implemented and passing.

---

## Phase 2 — Apply Helpers + File-Local Extraction (One Route at a Time) ✅ DONE

Start with `getData` — most-used — so regressions surface immediately.

---

### 2a: `getData/route.ts` ✅ DONE
Applied: `SKIPPED_CATEGORIES` module-level constant, `resolveAuth` (with actual-category comment), `resolveContext` (configs + fields + filter/sort). `buildUserContext` not applicable — no combined user context needed in a read route.

**File-local helpers to extract:**
```typescript
// IMPORTANT: uses actual data category (not "userTenants") — add comment inside function noting this
async function resolveAuth(req: Request, body: GetDataRequestBody)

function resolveContext(body: GetDataRequestBody, userTenant: any)
// → getConfigByCategory, field lookup, filter/sort resolution
```

**Verify:**
- Fetch items via dashboard UI for several categories
- Confirm filtering, sorting, and tenant-scoped data work correctly

---

### 2b: `getAssignedItems/route.ts` ✅ DONE
Apply shared helpers: `buildUserContext` where applicable.

**File-local helpers to extract:**
```typescript
// IMPORTANT: uses actual data category (not "userTenants") — add comment inside function noting this
async function resolveAuth(req: Request, body: GetAssignedItemsRequestBody)

function resolveContext(body: GetAssignedItemsRequestBody, userTenant: any)
// same shape as getData's resolveContext
```

**Verify:** Fetch assigned items in a category that uses assignment. Confirm scoping and permissions.

---

### 2c: `delete/route.ts` (221 lines → ~120 lines) ✅ DONE
Apply shared helpers: `resolveTenantId` + `broadcastItemEvent`

**File-local helpers to extract:**
```typescript
// Wraps requireUserWithRole — stays inline for assertTenantActive
async function resolveAuth(req: Request, body: DeleteRequestBody)

// Wraps broadcastCallback construction (~30 lines, currently lines 48-77)
// Pass tenantId as param instead of closing over outer scope
function buildHookBroadcastCallback(activeTenantConfigs: any, webhookTenantId: string)

// Extracts cascade delete + beforeDelete/afterDelete lifecycle ops
async function runDeleteLifecycle({ body, userToken, userTenant, cfgForCat,
  activeTenantConfigs, itemId, broadcastCallback })
```

Additional cleanup:
- Remove `console.log("filter", filter)` debug statement (line 151)
- `resolveTenantId` replaces lines 42-45 and 169-172

**Verify:** Delete an item → confirm removal, realtime broadcast, cascade deletes if any configured.

---

### 2d: `bulkUpdate/route.ts` (107 lines → ~60 lines) ✅ DONE
Apply shared helpers: `resolveTenantId` + `buildUserContext`

**File-local helpers to extract:**
```typescript
async function resolveAuth(req: Request, body: BulkUpdateRequestBody)

function resolveContext(body: BulkUpdateRequestBody, userToken: any, userTenant: any)
// → configs, allowedFieldsForAction, filteredFormFields, validateValuesFromDataModelAndReturnOnlyValidOnes

async function runBulkUpdateLifecycle({ body, userToken, userTenant, cfgForCat,
  activeTenantConfigs, validatedValues, tenantId })
```

**Verify:** Bulk-update items via UI for a category that supports it. Confirm API succeeds and changes persist.

---

### 2e: `create/route.ts` (292 lines → ~60 lines) ✅ DONE
Apply shared helpers: `resolveTenantId` + `buildUserContext` + `broadcastItemEvent`

**File-local helpers to extract:**
```typescript
const SKIPPED_CATEGORIES = ["tenants", "users", "userTenants"];

async function resolveAuth(req: Request, body: CreateRequestBody)
// Note: requiredPermissions uses empty array for "tenants" category — preserve this

function resolveContext(body: CreateRequestBody, userToken: any, userTenant: any)
// → activeTenantConfigs, cfgForCat, validatedValues, tenantId, webhookTenantId
// webhookTenantId uses: resolveTenantId(body.activeTenant, userTenant, tenantId?.tenantId)
// allowedFieldsForAction + filter + validateValuesFromDataModelAndReturnOnlyValidOnes stay here

function buildHookBroadcastCallback(activeTenantConfigs: any, webhookTenantId: string)
// Extracts the ~30-line broadcastCallback (lines 113-142)

function buildOperationCallback()
// Extracts the insert/update dispatch (~19 lines, lines 171-189)

async function runCreateLifecycle({ body, userToken, userTenant, cfgForCat,
  activeTenantConfigs, validatedValues, tenantId, broadcastCallback })
// Extracts beforeNew + afterNew + allSideEffects execution
// Defines getConfigByCategoryCb once and passes to both runConfigActions calls
```

Main handler shape: see File-Local Helper Pattern section above (~15 lines).

**Verify:**
- Create an item → confirm it persists in DB
- Confirm `beforeNew` / `afterNew` lifecycle hooks fire
- Confirm realtime broadcast received on frontend
- Confirm access mirroring runs

---

### 2f: `update/route.ts` (443 lines → 385 lines) ✅ DONE
Apply shared helpers: `resolveTenantId` + `buildUserContext` + `broadcastItemEvent`

**File-local helpers to extract:**
```typescript
const SKIPPED_CATEGORIES = ["tenants", "users", "userTenants"];

async function resolveAuth(req: Request, body: UpdateRequestBody)
// IMPORTANT: update intentionally omits `models` from requireUserWithRole — do NOT add it

async function resolveContext(body: UpdateRequestBody, userToken: any, userTenant: any)
// → activeTenantConfigs, cfgForCat, validatedValues, tenantId, webhookTenantId
// Also fetches currentItem + itemScope if needsItem (requireMembershipToUpdate or scope === "related")
// allowedFieldsForAction + field filter + validateValuesFromDataModelAndReturnOnlyValidOnes stay here

async function assertMembershipPermission(cfgForCat, userTenant, body, currentItem)
// Extracts the checkUpdatePermission block — returns early with error if denied

function buildHookBroadcastCallback(activeTenantConfigs: any, webhookTenantId: string)
// Extracts ~30-line broadcastCallback (lines 119-148)

function buildUpdateOperationCallback()
// Extracts first operationCallback (lines 194-209, ~16 lines)

function buildParentHookOperationCallback()
// Extracts second operationCallback (lines 310-351, ~42 lines) — different behavior (access mirroring)
// Must NOT be merged with buildUpdateOperationCallback

async function runUpdateLifecycle({ body, userToken, userTenant, cfgForCat,
  activeTenantConfigs, validatedValues, tenantId, webhookTenantId, broadcastCallback })
// Extracts beforeUpdate + afterUpdate + sideEffects + triggerParentHooks + access mirroring
```

Additional cleanup:
- `resolveTenantId` replaces lines 399-402; compute webhookTenantId once and thread through
- Remove `console.log` debug statements at lines 271-273, 341-343, 392-393
- `buildUserContext` replaces all 4+ occurrences of the spread pattern

**Verify:**
- Update an item → confirm patch persists
- Confirm `beforeUpdate` / `afterUpdate` hooks fire
- Confirm `triggerParentHooks` works if config uses it
- Confirm membership restriction still enforced

---

## Phase 3 — Deferred (revisit after Phase 2 is stable)

| Candidate | What it would do | Prerequisite |
|---|---|---|
| `withAuth` HOF | Wrap auth + config lookup in handler wrapper | Confirm stack traces aren't a blocker in practice |
| `buildBroadcastCallback` (shared) | Extract hook broadcast callback to shared package | Find a name that makes the `itemCreated`-always invariant obvious |

---

## Files Changed

| File | Phase | Change |
|---|---|---|
| `packages/server-helpers/src/routeHelpers.ts` | 1 ✅ | NEW — 3 shared helpers |
| `packages/server-helpers/src/__tests__/routeHelpers.test.ts` | 1b ✅ | NEW — unit tests |
| `packages/server-helpers/index.ts` | 1 ✅ | Add `export * from "./src/routeHelpers"` |
| `apps/base-app/src/app/api/getData/route.ts` | 2a ✅ | `SKIPPED_CATEGORIES` + `resolveAuth` + `resolveContext` (file-local) |
| `apps/base-app/src/app/api/getAssignedItems/route.ts` | 2b ✅ | `resolveAuth` + `resolveContext` (file-local) |
| `apps/base-app/src/app/api/delete/route.ts` | 2c ✅ | All 3 shared helpers + 3 file-local helpers |
| `apps/base-app/src/app/api/bulkUpdate/route.ts` | 2d ✅ | `resolveTenantId` + 3 file-local helpers |
| `apps/base-app/src/app/api/create/route.ts` | 2e ✅ | All 3 shared helpers + 5 file-local helpers |
| `apps/base-app/src/app/api/update/route.ts` | 2f ✅ | All 3 shared helpers + 7 file-local helpers |

**Not changed:** `packages/next-ui`, `customApiHandler`, any model/config file.

---

## Key Invariants to Preserve

- `requireUserWithRole` always `category: "userTenants"` for write routes — stays in `resolveAuth`, visible in file
- `requireUserWithRole` always includes `populate: { path: "tenantId" }` — stays in `resolveAuth`
- `update` intentionally omits `models` from `requireUserWithRole` — do NOT add it
- `assertTenantActive` stays in the main handler body — skip lists vary per route
- `getData` / `getAssignedItems`: `resolveAuth` IS extracted but uses actual data category (not `"userTenants"`) — add a comment inside the function making this explicit
- `broadcastItemEvent` (shared helper) is only for the final main-item broadcast at end of each route
- `buildHookBroadcastCallback` (file-local) is for hook side-effect broadcasts within lifecycle

---

## Testing Strategy

- **Runner**: Vitest
- **Shared helpers location**: `packages/server-helpers/src/__tests__/routeHelpers.test.ts`
- **Pattern**: `vi.fn()` for broadcaster mocks, `makeX(overrides?)` fixture factories, `expect.objectContaining()`
- **Coverage**: happy path + all fallback branches + error path per shared helper
- **Run before each route migration**: `pnpm vitest run packages/server-helpers`
- **No E2E**: manual verification steps above are sufficient; E2E deferred per CLAUDE.md policy
