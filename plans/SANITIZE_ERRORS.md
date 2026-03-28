# Plan: Sanitize DB Errors Before Frontend

## Context

Raw MongoDB/Mongoose errors (duplicate key with collection names, validation errors with field paths, cast errors, connection strings) bubble up from the DB layer, through `apiHandler`'s catch block, and are sent directly to the frontend as `{ err: true, message: err.message, error: err }`. Users see internal DB structure in toast notifications. This is both a **security leak** (exposes collection names, field paths, stack traces) and **bad UX**.

The current handler at `packages/next-ui/src/api/handlers/handler.ts` has a single catch block that passes `err.message` straight through and also serializes the full `Error` object (including stack traces) in the `error` field.

### Key insight from architecture review

The original "plain Error passthrough" strategy is risky: third-party libraries (PayPal SDK, axios, jsonwebtoken) throw plain `Error` instances whose messages can contain internal URLs, token fragments, or API keys. These would leak to the frontend. The fix: introduce a `UserFacingError` class so routes explicitly opt-in to showing their message.

---

## Phase 1: Create `UserFacingError` class and `sanitizeDbError` function + tests

**Files:**
- `packages/next-ui/src/api/handlers/UserFacingError.ts` — error subclass
- `packages/next-ui/src/api/handlers/sanitizeDbError.ts` — pure sanitizer function
- `packages/next-ui/src/__tests__/sanitizeDbError.test.ts` — unit tests
- `packages/next-ui/index.ts` — export `UserFacingError`

### UserFacingError

Simple error subclass that marks an error as safe to display:

```typescript
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserFacingError";
  }
}
```

### sanitizeDbError

Pure function `sanitizeDbError(error: unknown): string`:

| Error Type | Detection | User Message |
|---|---|---|
| `UserFacingError` | `error instanceof UserFacingError` | **Pass through `error.message` as-is** (explicitly marked safe) |
| Duplicate key (E11000) | `error.code === 11000` OR message matches `E11000` | `"A record with this value already exists"` (no field extraction — compound indexes make parsing brittle) |
| Mongoose ValidationError | `error.name === "ValidationError"` | `"Validation failed"` + cleaned field names with generic constraints only (`"field is required"`, `"field is invalid"`) — never forward raw validator messages |
| CastError | `error.name === "CastError"` | `"Invalid value provided"` |
| Connection/timeout | message matches `ECONNREFUSED` / `ETIMEDOUT` / `topology` | `"Service temporarily unavailable, please try again later"` |
| Everything else | Fallback | `"An error occurred, please try again later"` |

**Important:** Plain `throw new Error("msg")` no longer passes through. Only `UserFacingError` does. This closes the leak from third-party library errors.

### Test cases

**File:** `packages/next-ui/src/__tests__/sanitizeDbError.test.ts`

Pure function, no DB mocks needed:
1. `UserFacingError` → message passes through as-is
2. Plain `Error` → generic fallback (NOT passthrough)
3. Duplicate key error (code 11000) → generic duplicate message
4. Duplicate key via message text (wrapped Error) → same
5. `ValidationError` → cleaned field names only
6. `CastError` → generic message
7. Connection error → "service unavailable"
8. Unknown/nullish → fallback message

### Verification
- [x] `UserFacingError` and `sanitizeDbError` are exported from `packages/next-ui/index.ts`
- [x] All 8 test cases pass: `npx vitest run packages/next-ui/src/__tests__/sanitizeDbError.test.ts`
- [x] No other code imports these yet — existing behavior unchanged at this point

---

## Phase 2: Update `apiHandler` catch block

**File:** `packages/next-ui/src/api/handlers/handler.ts`

- Replace `err.message` with `sanitizeDbError(error)`
- **Remove the `error: err` field** from the JSON response (no frontend code reads it — confirmed by grep)
- Change `console.log` to `console.error` for proper log level (raw error still logged server-side)
- Remove `error: new Error(...)` from the 405 response too — just `{ err: true, message: "Method Not Allowed" }`

### Verification
- [x] Start the dev server, trigger an intentional error (e.g., create a duplicate item) → toast shows the sanitized message, not raw DB error
- [x] Check server terminal logs → raw error is still printed for debugging
- [x] Trigger a route with `throw new Error("some message")` → user sees generic fallback, **not** the message (confirms plain errors are no longer leaking)
- [x] Frontend `{ error }` field is no longer in the response (check network tab)

---

## Phase 3: Migrate existing `throw new Error()` in routes

Grep for `throw new Error` in route handlers (`apps/base-app/src/app/api/`). Any throw that is intentionally user-facing needs to become `throw new UserFacingError(...)`. This is a simple find-and-replace since all route-level throws are intentional user-facing messages per the project convention.

**Note:** Throws inside `packages/db/`, `packages/auth/`, or third-party code stay as plain `Error` — those will now correctly fall to the generic fallback instead of leaking.

### Verification
- [x] `grep -r "throw new Error" apps/base-app/src/app/api/` returns only intentionally non-user-facing throws (webhooks, server config errors, internal callbacks)
- [x] `grep -r "throw new UserFacingError" apps/base-app/src/app/api/` shows all 19 migrated throws
- [ ] Spot-check 2-3 routes manually: trigger their error paths and confirm the user sees the intended helpful message in the toast

---

## Phase 4: Delete dead `handleApiError`

**File:** `apps/base-app/src/utils/errorHandler.ts`

This function is unused (only referenced in its own file). Remove it to avoid confusion with the real error handling in `apiHandler`.

### Verification
- [x] `grep -r "handleApiError" apps/` returns zero results
- [ ] Dev server starts without errors

---

## Phase 5: Update README

Update `packages/next-ui/README.md` per project conventions.

### Verification
- [x] README documents `UserFacingError` usage with a code example
- [x] README documents the error sanitization behavior (three tiers: UserFacingError → known DB patterns → generic fallback)

---

## Files to Modify
- `packages/next-ui/src/api/handlers/handler.ts` — update catch block + 405 response
- `packages/next-ui/src/api/handlers/UserFacingError.ts` — **new**: error class
- `packages/next-ui/src/api/handlers/sanitizeDbError.ts` — **new**: sanitizer function
- `packages/next-ui/src/__tests__/sanitizeDbError.test.ts` — **new**: unit tests
- `packages/next-ui/index.ts` — export `UserFacingError`
- `apps/base-app/src/app/api/**/*.ts` — migrate `throw new Error` → `throw new UserFacingError` in route handlers
- `apps/base-app/src/utils/errorHandler.ts` — **delete** (dead code)
- `packages/next-ui/README.md` — document the change

## What Does NOT Change
- `packages/db/` (CRUD functions unchanged)
- Frontend (`postCall`, `getCall`, notification system)
- No new dependencies
- Throws inside packages/ stay as plain `Error` — they hit the generic fallback by design
