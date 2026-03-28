# Plan: Proper HTTP Status Codes in API Error Handling

## Context

After the error sanitization work (SANITIZE_ERRORS.md phases 1-5), all API errors return sanitized messages. However, `apiHandler` hardcodes HTTP `500` for every caught error — a validation failure, a not-found, and a server crash all return the same status code. This is incorrect for API consumers, debugging, and observability. The frontend (`getCall`/`postCall`) only reads the JSON body's `err` field and ignores HTTP status, so this change is safe and non-breaking.

### Handler architecture

- `packages/next-ui/src/api/handlers/handler.ts` exports `apiHandler` — the single catch block lives here
- `apps/base-app/src/lib/customApiHandler.ts` wraps `apiHandler` by calling `ensureConfigSetup()` (auth, mailer, file explorer) before delegating — **same catch block, same error handling**
- 28 of 29 routes use `customApiHandler`; only `tenantSwitch/route.ts` imports `apiHandler` directly — this should be standardized (see Phase 3)

---

## Phase 1: Extend `UserFacingError` with optional `statusCode`

**File:** `packages/next-ui/src/api/handlers/UserFacingError.ts`

Add a `statusCode` property defaulting to `400`:

```typescript
export class UserFacingError extends Error {
  statusCode: number;
  constructor(message: string, statusCode: number = 400) {
    super(message);
    this.name = "UserFacingError";
    this.statusCode = statusCode;
  }
}
```

Backward-compatible — all 19 existing `throw new UserFacingError("...")` calls still work and get 400.

### Verification
- [ ] Existing `sanitizeDbError` tests still pass (8 tests)

---

## Phase 2: Create `resolveErrorStatus` function + tests

**File (new):** `packages/next-ui/src/api/handlers/resolveErrorStatus.ts`

Pure function that maps error types to HTTP status codes:

| Error Type | Status Code |
|---|---|
| `UserFacingError` | `error.statusCode` (default 400) |
| Duplicate key (E11000) | 409 |
| `ValidationError` | 400 |
| `CastError` | 400 |
| Connection/timeout | 503 |
| Everything else | 500 |

**Test file (new):** `packages/next-ui/src/__tests__/resolveErrorStatus.test.ts`

9 test cases mirroring `sanitizeDbError.test.ts`:
1. `UserFacingError` default → 400
2. `UserFacingError` with explicit 404 → 404
3. E11000 via `code: 11000` → 409
4. E11000 via message string (`"E11000 duplicate key..."`) → 409
5. `ValidationError` → 400
6. `CastError` → 400
7. Connection errors → 503
8. Plain Error → 500
9. null/undefined → 500

**Note:** Both `sanitizeDbError` and `resolveErrorStatus` contain parallel detection logic. Add a cross-reference comment in each file pointing to the other so new error types are added to both.

### Verification
- [ ] All `resolveErrorStatus` tests pass

---

## Phase 3: Update `apiHandler` catch block + standardize handler imports

**File:** `packages/next-ui/src/api/handlers/handler.ts`

Two-line change — add import, replace hardcoded `500`:

```typescript
import { resolveErrorStatus } from "./resolveErrorStatus";

// catch block:
{ status: resolveErrorStatus(error) }
```

**File:** `apps/base-app/src/app/api/tenantSwitch/route.ts`

Migrate from direct `apiHandler` import to `customApiHandler` — the only route that doesn't use it. This ensures all routes go through the same setup + error handling path.

```typescript
// Before
import { apiHandler, UserFacingError } from "@moix197/next-ui";
// After
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-ui";
```

### Verification
- [ ] Dev server starts, trigger errors, check HTTP status codes in network tab
- [ ] `grep -r "apiHandler.*from.*@moix197/next-ui" apps/base-app/src/app/api/` returns zero results (all routes use `customApiHandler`)

---

## Phase 4: Add explicit status codes to ~8 non-400 throws

Only throws that need something other than the 400 default:

| File | Message | Code | Reason |
|---|---|---|---|
| `getFilteredConfigs/route.ts:31` | "Tenant not found" | 404 | Resource not found |
| `getAssignedItems/route.ts:145` | "Member not found in this tenant" | 404 | Resource not found |
| `delete/route.ts:48` | `${category} item not found` | 404 | Resource not found |
| `update/route.ts:174` | "You need to be assigned..." | 403 | Business-rule authorization (passed RBAC, fails assignment check) |
| `generateWorkspaceInvite/route.ts:85` | "Already a member" | 409 | Conflict with existing state |
| `generateWorkspaceInvite/route.ts:108` | "We couldn't send the invitation..." | 502 | Upstream mailer failure, not client's fault |
| `fileSystem/delete/route.ts:187` | "Failed to delete file from storage" | 502 | Upstream storage (Supabase) failure, not client's fault |
| `acceptinvite/route.ts:55` | "Invitation expired" | 410 | Resource gone (safe — route requires auth, no enumeration risk) |

Remaining ~11 throws are validation/bad-request and correctly default to 400.

### Verification
- [ ] Spot-check 2-3 routes: trigger error paths, confirm correct HTTP status in network tab

---

## Phase 5: Update README

**File:** `packages/next-ui/README.md`

Add status code usage to the `UserFacingError` documentation.

### Verification
- [ ] README shows status code example

---

## Files Summary

| File | Change |
|---|---|
| `packages/next-ui/src/api/handlers/UserFacingError.ts` | Add `statusCode` property |
| `packages/next-ui/src/api/handlers/resolveErrorStatus.ts` | **New** — status code resolver |
| `packages/next-ui/src/__tests__/resolveErrorStatus.test.ts` | **New** — tests |
| `packages/next-ui/src/api/handlers/handler.ts` | Use `resolveErrorStatus` in catch |
| `apps/base-app/src/app/api/tenantSwitch/route.ts` | Migrate to `customApiHandler` |
| 8 route files in `apps/base-app/src/app/api/` | Add explicit status codes |
| `packages/next-ui/README.md` | Document status code support |

## What Does NOT Change
- `sanitizeDbError.ts` and its 8 tests — untouched
- Frontend `getCall`/`postCall` — they only read JSON body
- The ~13 throws that are correctly 400 by default
- PDF route's `statusCode` in JSON body — separate concern
