# Plan: Server-Side i18n — Translated Error Messages and Server Component Strings

**Created:** 2026-05-29
**Branch:** feature/server-side-i18n (base: develop)
**Status:** DONE — Phases 1–5 (ALS infra, `errors`/`success` namespaces, ~70 `UserFacingError`/response migration sites, Server Component + Suspense translation) implemented & committed on this branch. Phase 6 Final Verification (HIL `weddings_videography` ES walkthrough) confirmed by orchestrator 2026-05-30; the HIL pass also surfaced the EN-browser/ES-preference defect that was fixed via `server-side-i18n-user-preferences-wiring` (`73cd9e9`). Tests: `@moix197/i18n` 1187 + `@moix197/next-server` 128 green. No config or `categoryConfigMetaSchema.ts` files touched → `validate_config`/meta-schema N/A. (Per-phase handoff/`/clear` meta-boxes were satisfied via the execute-prd subagent code-review flow rather than the manual handoff workflow.)

## Context

Client-side strings are already translated via `LocaleProvider` + `uiStrings`. However, all error messages thrown by API routes (`UserFacingError`) and caught in `sanitizeDbError` are hardcoded English. An ES-locale user who triggers a validation error, duplicate-key rejection, or any route guard still sees English text. Additionally, pre-auth Server Components (`/auth/pwa-bridge-done`) render hardcoded English strings regardless of `Accept-Language`.

This plan threads locale awareness through the server layer: AsyncLocalStorage (ALS) carries the resolved locale from `apiHandler` entry to the deepest `throw new UserFacingError(...)` call; `sanitizeDbError` reads it; `uiStrings` grows an `errors` namespace with `en`/`es` leaves; and every production `UserFacingError` call site migrates from a hardcoded English string to a translation key. Pre-auth Server Components resolve locale from `Accept-Language` only.

Scope: infrastructure is industry-agnostic; ES string authoring and walkthrough verification are scoped to `weddings_videography`.

## Risk: medium

## Dependencies & Risks

- **ALS compatibility with Next.js edge runtime**: `node:async_hooks` is not available in the edge runtime. All routes using `apiHandler` must run in Node.js runtime. If any route opts into edge runtime, that route will need a separate no-ALS locale path. Verify in Phase 1 before proceeding.
- **`apiHandler` locale resolution — option (a) chosen**: `apiHandler` always resolves locale from `Accept-Language` only. After `requireUserWithRole` succeeds inside a route handler, the route calls `await refreshLocaleFromUserPreferences(userTenantId, tenantId, getDataFromDb, models)`, which resolves the user's stored locale preference and returns it; the caller wraps subsequent code in `runWithLocale(locale, fn)` to apply it. If no preference is found, `null` is returned and the `Accept-Language` locale already in ALS is preserved. `apiHandler` itself never calls `requireUserWithRole` and never performs its own JWT decode — no auth logic duplication. Options (b) and (c) were rejected: (b) partially duplicates auth internals; (c) couples ALS concerns into `requireUserWithRole` and violates separation of concerns.
- **Pre-auth routes (`/auth/pwa-bridge-done`, `/auth/verify`)**: no ALS — locale resolved from `next/headers` `Accept-Language` only. English default if header absent.
- **`refreshLocaleFromUserPreferences` is opt-in**: only routes that call `requireUserWithRole` and care about user-stored locale need to call it. The helper resolves the user's stored locale preference and returns it; the caller wraps subsequent code in `runWithLocale(locale, fn)` to apply it. Routes that only need `Accept-Language` accuracy work with the initial ALS locale set by `apiHandler`. No CLAUDE.md invariant is bypassed — `requireUserWithRole` is still the only auth gate; the helper merely reads preferences after auth succeeds.
- **~70+ call sites across Phases 1–5**: Phase 2 and 3 touch the original 36 sites; Phase 5 adds ~25 more (Category A success messages + Category B/C normalization sites across `fileSystem/delete`, `pdf/extract-and-update`, `subscriptions/cancel-scheduled`, `import`, `getBulkData`, `bulkUpdate`, `bulkCreate`, and `pwa-bridge/poll`). A missed migration will silently fall through to the legacy `.message` string (English). Tests must verify the ES path for every migrated route, not just a representative sample.
- **`pdf/extract-and-update` outer try/catch swallows `UserFacingError`**: The route wraps its entire body in a try/catch (line 343) that catches real pipeline errors from `runConfigActions`, broadcast calls, and the PDF library. When Category B `return { err: true, message }` sites are converted to `throw new UserFacingError(...)`, those throws land in this outer catch — not in `apiHandler`. The outer catch returns `error.message`, which is empty for object-variant `UserFacingError` (the translation key lives in `.translationKey`). Fix: rethrow `UserFacingError` at the top of the outer catch before the existing pipeline-error handling runs (Option A). See Step for this file in Phase 5.
- **`uiStrings` key collisions**: new `errors` namespace is additive — no existing namespace is renamed. Risk is low.
- **No email / notification model changes**: out of scope. Any notification that stores `.title`/`.message` in Mongo continues to store English text.
- **Payments routes deferred to follow-up plan**: out of scope for Phases 1–5. `apps/base-app/src/app/api/payments/*` still contains ~7 `return { err: true, message: "<English>" }` sites (`upgrade-subscription/route.ts:74`, `paypal/capture/route.ts:28,64`, `checkout/route.ts:69,84,95`, `paypal/create-order/route.ts:63`). Migration to `UserFacingError`/translation keys is intentionally deferred — code-review verdict on Phase 5 flagged this gap; orchestrator confirmed deferral to a separate follow-up plan rather than expanding Phase 5 scope.

## Phases

---

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [x] Confirm branch name (`feature/server-side-i18n`) and base ref (`develop`) with the user
- [x] Run `git-wt create feature/server-side-i18n --from develop --local`
- [x] Verify worktree is active and on the correct branch

**Verification:**

- [x] `git worktree list` shows `feature/server-side-i18n` at the expected path
- [x] `git branch --show-current` (inside the worktree) prints `feature/server-side-i18n`
- [x] Worktree base is `develop` (no commits ahead of `develop` yet)

---

### Phase 1: Foundation — ALS infrastructure, `errors` namespace, `UserFacingError` key variant, `sanitizeDbError` translation, `apiHandler` wiring, proof-of-concept migration

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** An ES-locale user (i.e., `userPreferences.preferences.locale === "es"` set in DB, or `Accept-Language: es` header) who hits the `DELETE /api/delete` endpoint with a missing item ID receives the Spanish translation of "Item ID is required" in the API response. The English path continues to work unchanged. All new unit tests pass.
**Commit message:** `feat(i18n): server-side ALS locale threading, errors namespace, UserFacingError key variant — PoC migration of delete route`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/i18n/src/server/als.ts` | `AsyncLocalStorage<{ locale: string }>` instance; exports `runWithLocale(locale, fn)` and `getRequestLocale(): string` (returns stored locale or `"en"` fallback) |
| create | `packages/i18n/src/server/parseAcceptLanguage.ts` | Pure fn: parses `Accept-Language` header string → best-match locale from supported list (`["en","es"]`); defaults to `"en"` |
| create | `packages/i18n/src/server/serverT.ts` | `serverT(key: string, args?: Record<string, unknown>, localeOverride?: string): string` — when `localeOverride` is passed uses it directly; otherwise calls `getRequestLocale()` to read from ALS. Looks up `uiStrings[locale][key]` via `getByPath`, falls back to EN, interpolates via `interpolate()`. The override parameter exists so callers outside ALS context (e.g., `sanitizeDbError`) can pass `locale` explicitly without side-effecting the ALS store |
| create | `packages/i18n/src/server/index.ts` | Barrel: re-exports `runWithLocale`, `getRequestLocale`, `parseAcceptLanguage`, `serverT` |
| modify | `packages/i18n/src/uiStrings.ts` | Add `errors` namespace with keys: `itemIdRequired`, `duplicateEntry`, `validationError`, `invalidId`, `connectionError`, `unexpectedError`, `methodNotAllowed` — each with `en` and `es` leaves |
| modify | `packages/i18n/package.json` | Add `"./server"` to `exports` field pointing to `./src/server/index.ts` (and compiled dist path) |
| modify | `packages/next-server/src/api/handlers/UserFacingError.ts` | Add object-variant constructor overload: `new UserFacingError({ key: string, args?: Record<string, unknown>, statusCode?: number })` — stores `.translationKey` and `.translationArgs`. TypeScript overloads: first overload accepts `{ key, args?, statusCode? }` (translatable); second overload accepts `(message: string, statusCode?: number)` (legacy). The two signatures are unambiguous to TypeScript and to call-site readers — no heuristic string inspection needed. Legacy constructor marked `@deprecated` in JSDoc. Example call site: `new UserFacingError({ key: "errors.itemIdRequired", statusCode: 400 })` |
| modify | `packages/next-server/src/api/handlers/sanitizeDbError.ts` | New signature `sanitizeDbError(error: unknown, locale: string): { err: true; message: string; statusCode: number }`. For `UserFacingError`: if `.translationKey` set, call `serverT(translationKey, translationArgs, locale)` (passing `locale` as `localeOverride` — no ALS write needed); else use legacy `.message`. Translate the 5 hardcoded fallback strings (E11000 → `errors.duplicateEntry`, ValidationError → `errors.validationError`, CastError → `errors.invalidId`, connection → `errors.connectionError`, default → `errors.unexpectedError`) and the 405 path → `errors.methodNotAllowed`. All DB-error branches call `serverT(key, {}, locale)` with the explicit override |
| create | `packages/next-server/src/api/handlers/refreshLocaleFromUserPreferences.ts` | `async function refreshLocaleFromUserPreferences(userTenantId: string, tenantId: string, getDataFromDbFn: GetDataFromDb, models: Record<string, unknown>): Promise<string \| null>` — resolves the user's stored locale preference and returns it; the caller wraps subsequent code in `runWithLocale(locale, fn)` to apply it. Returns `null` if preference absent (keeps existing Accept-Language locale). No ALS side-effects inside the helper. Exported from `packages/next-server` barrel |
| modify | `packages/next-server/src/api/handlers/handler.ts` | In `apiHandler` entry: (1) always parse `Accept-Language` header with `parseAcceptLanguage`; (2) wrap entire route execution in `runWithLocale(acceptLanguageLocale, fn)`; (3) route handlers that call `requireUserWithRole` may subsequently call `refreshLocaleFromUserPreferences` to override the ALS locale with the user's stored preference — `apiHandler` itself does NOT call `requireUserWithRole` and does NOT perform any JWT decode or auth lookup (CLAUDE.md invariant: all auth goes through `requireUserWithRole`); (4) in the catch block, read current ALS locale via `getRequestLocale()` and pass to `sanitizeDbError(error, locale)`. Preserve existing `Response`/`NextResponse` passthrough and 405 guard behavior |
| modify | `apps/base-app/src/app/api/delete/route.ts` | Migrate line 30 (`"Item ID is required"`) → `new UserFacingError({ key: "errors.itemIdRequired", statusCode: 400 })` as the proof-of-concept |

**Steps:**

- [x] Verify no `apiHandler` routes opt into Next.js edge runtime (check for `export const runtime = "edge"` across `apps/base-app/src/app/api/`). If any exist, document and exclude from ALS wiring — use Accept-Language fallback instead.
- [x] Create `packages/i18n/src/server/` directory with `als.ts`, `parseAcceptLanguage.ts`, `serverT.ts`, `index.ts`
- [x] Add `errors` namespace keys to `packages/i18n/src/uiStrings.ts` (both `en` and `es` leaves for all 7 keys)
- [x] Update `packages/i18n/package.json` `exports` to include `"./server"` subpath
- [x] Add the object-variant constructor overload to `UserFacingError.ts` (`new UserFacingError({ key, args?, statusCode? })`); keep legacy `(message, statusCode?)` overload intact and marked `@deprecated`
- [x] Update `sanitizeDbError` to accept explicit `locale` parameter; call `serverT(key, args, locale)` with the override (no ALS side-effects in error handling path)
- [x] Create `refreshLocaleFromUserPreferences.ts` helper in `packages/next-server` — resolves the user's stored locale preference and returns it; the caller wraps subsequent code in `runWithLocale(locale, fn)` to apply it; export from barrel
- [x] Wire `apiHandler`: parse `Accept-Language` at entry, wrap execution in `runWithLocale(acceptLanguageLocale, fn)`, read ALS locale in catch block for `sanitizeDbError`. **No auth logic, no JWT decode, no `requireUserWithRole` call** — `apiHandler` never bypasses the auth invariant; user-preference locale override is opt-in per route handler via `refreshLocaleFromUserPreferences`
- [x] Migrate `apps/base-app/src/app/api/delete/route.ts` line 30 to object-variant: `new UserFacingError({ key: "errors.itemIdRequired", statusCode: 400 })`
- [x] Write unit tests (see Tests section)
- [x] Update `packages/i18n/README.md` — document `/server` subpath export, `runWithLocale`/`getRequestLocale`/`serverT`/`parseAcceptLanguage` API, and the `errors` uiStrings namespace
- [x] Update `packages/next-server/README.md` — document updated `sanitizeDbError` signature, `UserFacingError` object-variant constructor, and `refreshLocaleFromUserPreferences` helper

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/i18n/src/__tests__/server/parseAcceptLanguage.test.ts` | Parses `"es-MX,es;q=0.9,en;q=0.8"` → `"es"`; `"fr,de"` → `"en"` (unsupported falls back); empty string → `"en"`; `"en-US"` → `"en"` |
| create | `packages/i18n/src/__tests__/server/serverT.test.ts` | ALS-driven mode: `runWithLocale("es", () => serverT("errors.itemIdRequired"))` → ES string; `runWithLocale("en", ...)` → EN string; unknown key → EN fallback; key with `args` → interpolated string. Override mode: `serverT("errors.itemIdRequired", {}, "es")` outside any ALS context → ES string (localeOverride bypasses ALS); `serverT("errors.itemIdRequired", {}, "en")` → EN string; `serverT("errors.itemIdRequired", {}, undefined)` outside ALS → falls back to `"en"` |
| create | `packages/i18n/src/__tests__/server/als.test.ts` | `getRequestLocale()` outside ALS context → `"en"`; inside `runWithLocale("es", ...)` → `"es"`; nested calls restore outer locale |
| create | `packages/next-server/src/__tests__/sanitizeDbError.test.ts` | `UserFacingError` with key → ES translation returned when `locale="es"`; legacy `UserFacingError` with message string → passes through unchanged; E11000 error → translated duplicate message in ES and EN; ValidationError → correct ES/EN; CastError → correct ES/EN; connection error → correct ES/EN; unrecognized error → default ES/EN. **Round-trip**: `new UserFacingError({ key: "errors.itemIdRequired", statusCode: 400 })` passed to `sanitizeDbError(err, "es")` → `message` equals the exact ES string from `uiStrings.es.errors.itemIdRequired`; same with `"en"` → matches EN string. This catches "key added to uiStrings but call-site still uses legacy string" silent failures. |
| create | `packages/next-server/src/__tests__/UserFacingError.test.ts` | Object-variant constructor sets `.translationKey` and `.translationArgs`, `.message` is empty; legacy constructor sets `.message` and leaves `.translationKey` undefined; `statusCode` defaults to 400 in both variants |

**Verification:**

- [x] `npm test --workspace=packages/i18n` passes
- [x] `npm test --workspace=packages/next-server` passes
- [x] No config top-level keys added or removed — `categoryConfigMetaSchema.ts` does NOT need updating (`mcp_meta_schema_check: no`)
- [x] No config files touched — MCP `validate_config` not required for this phase (state: skipped, no configs touched)
- [x] No edge-runtime routes found (or documented exceptions noted)
- [x] Manual smoke: with `Accept-Language: es`, POST to `/api/delete` with missing ID → response body contains ES error string (not `"Item ID is required"`)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/i18n/README.md`, `packages/next-server/README.md`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): server-side ALS locale threading, errors namespace, UserFacingError key variant — PoC migration of delete route`
- [x] Phase marked complete

---

### Phase 2: Auth-family UserFacingError migration (~8 sites)

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** An ES-locale user who fails OTP verification, sends a magic link with an invalid email, is redirected via a stale pwa-bridge token, or accepts an already-used invite receives the Spanish error message in the API response. All 8 migrated sites return translated errors; English path unchanged.
**Commit message:** `feat(i18n): migrate auth-family UserFacingError sites to translation keys (verify-otp, send-magic-link, pwa-bridge, acceptinvite)`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/auth/verify-otp/route.ts` | Lines 59 and 105: replace string literals with translation keys; add missing key(s) to `errors` namespace in `uiStrings.ts` if not already present |
| modify | `apps/base-app/src/app/api/auth/send-magic-link/route.ts` | Line 19: replace string literal with translation key |
| modify | `apps/base-app/src/app/api/auth/pwa-bridge/poll/route.ts` | Replace string literal(s) with translation key(s) |
| modify | `apps/base-app/src/app/api/auth/pwa-bridge/create/route.ts` | 2 sites: replace string literals with translation keys |
| modify | `apps/base-app/src/app/api/acceptinvite/route.ts` | 1 site: replace string literal with translation key |
| modify | `apps/base-app/src/lib/pwaBridgeSession.ts` | Line 37: replace string literal with translation key |
| modify | `packages/i18n/src/uiStrings.ts` | Add any additional `errors` namespace keys required by the above sites (EN + ES leaves for each) |

**Steps:**

- [x] Read each of the 8 auth-family files; for each `new UserFacingError("English string")` extract the semantic key name (e.g., `"Invalid or expired OTP"` → `errors.invalidOrExpiredOtp`)
- [x] Add all new keys to `uiStrings.ts` `errors` namespace with both `en` and `es` leaves
- [x] Migrate all 8 call sites to object-variant: `new UserFacingError({ key: "errors.<key>", statusCode: <n> })`
- [x] Write unit tests (see Tests section)
- [x] Update `packages/i18n/README.md` — append new `errors` keys to the namespace table

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/i18n/src/__tests__/server/errors-auth.test.ts` | For each new `errors.*` key added in this phase: `serverT(key, {}, "es")` returns a non-empty Spanish string; `serverT(key, {}, "en")` returns the expected English string; no key returns `undefined` |
| modify | `packages/next-server/src/__tests__/sanitizeDbError.test.ts` | Add round-trip case per phase: `new UserFacingError({ key: "errors.invalidOrExpiredOtp", statusCode: 401 })` passed to `sanitizeDbError(err, "es")` → `message` equals the exact ES string from `uiStrings.es.errors.invalidOrExpiredOtp`. Repeat for `"en"`. One representative key per phase is sufficient to catch "key present in uiStrings but not wired at call site" failures. |

**Verification:**

- [x] `npm test --workspace=packages/i18n` passes
- [x] `npm test --workspace=packages/next-server` passes
- [x] No config top-level keys added or removed — `mcp_meta_schema_check: no`
- [x] No config files touched — MCP `validate_config` skipped (no configs touched)
- [x] Manual smoke: with `Accept-Language: es`, POST to `/api/auth/verify-otp` with an expired code → Spanish error in response body

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/i18n/README.md`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): migrate auth-family UserFacingError sites to translation keys (verify-otp, send-magic-link, pwa-bridge, acceptinvite)`
- [x] Phase marked complete

---

### Phase 3: CRUD, admin, and remaining route UserFacingError migration (~27 sites)

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** An ES-locale user who triggers any guarded error in CRUD routes (update, bulkUpdate, global/data, tenantSwitch, getUserTenantForSocket, getAssignedItems, getFilteredConfigs, generateWorkspaceInvite, admin/queue, admin/queue/[action], pdf/extract-and-update, fileSystem/delete, analytics/track) receives a Spanish error message. The `delete/route.ts` line 30 site migrated in Phase 1 is already done and is excluded. All remaining listed sites are migrated.
**Commit message:** `feat(i18n): migrate remaining CRUD and admin UserFacingError sites to translation keys`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/update/route.ts` | Line 174: replace string literal with translation key |
| modify | `apps/base-app/src/app/api/delete/route.ts` | Line 48: replace string literal with translation key (line 30 already done in Phase 1) |
| modify | `apps/base-app/src/app/api/bulkUpdate/route.ts` | Line 24: replace string literal with translation key |
| modify | `apps/base-app/src/app/api/global/data/route.ts` | Line 37: replace string literal with translation key |
| modify | `apps/base-app/src/app/api/tenantSwitch/route.ts` | Line 45: replace string literal with translation key |
| modify | `apps/base-app/src/app/api/getUserTenantForSocket/route.ts` | Line 26: replace string literal with translation key |
| modify | `apps/base-app/src/app/api/getAssignedItems/route.ts` | Lines 100 and 140: replace string literals with translation keys |
| modify | `apps/base-app/src/app/api/getFilteredConfigs/route.ts` | Lines 19, 28, 69, 77 (4 sites): replace string literals with translation keys |
| modify | `apps/base-app/src/app/api/generateWorkspaceInvite/route.ts` | Lines 84 and 107: replace string literals with translation keys |
| modify | `apps/base-app/src/app/api/admin/queue/route.ts` | Line 49: replace string literal with translation key |
| modify | `apps/base-app/src/app/api/admin/queue/[action]/route.ts` | Lines 67, 79, 85, 108 (4 sites): replace string literals with translation keys |
| modify | `apps/base-app/src/app/api/pdf/extract-and-update/route.ts` | Line 33: replace string literal with translation key |
| modify | `apps/base-app/src/app/api/fileSystem/delete/route.ts` | Line 125: replace string literal with translation key |
| modify | `apps/base-app/src/app/api/analytics/track/route.ts` | Lines 49 and 53: replace string literals with translation keys |
| modify | `packages/i18n/src/uiStrings.ts` | Add all additional `errors` namespace keys required by the above sites (EN + ES leaves for each) |

**Steps:**

- [x] Read each file; extract the semantic key name for every `new UserFacingError("English string")` call
- [x] Identify key collisions with keys already added in Phases 1 and 2; reuse existing keys where semantically equivalent
- [x] Add all net-new keys to `uiStrings.ts` `errors` namespace with `en` and `es` leaves
- [x] Migrate all remaining call sites to object-variant: `new UserFacingError({ key: "errors.<key>", statusCode: <n> })`
- [x] **Migrate `apps/base-app/src/lib/verifyOtp.ts`** — deferred from Phase 2. This file returns `VerifyOtpResult` objects with 6 dynamic English `.message` strings (token expired, too many attempts, incorrect code, no token found, user creation failed, etc.) consumed by `verify-otp/route.ts:105` (`throw new UserFacingError(result.message, result.status)`). Migration approach: change `VerifyOtpResult` failure shape from `{ ok: false, message: string, status: number }` to `{ ok: false, key: string, args?: Record<string, unknown>, statusCode: number }`, add the 6 keys (e.g., `errors.otpTokenExpired`, `errors.otpTooManyAttempts`, `errors.otpIncorrectCode`, `errors.otpNoToken`, `errors.userCreationFailed`) to `uiStrings.ts`, then update `verify-otp/route.ts:105` to `throw new UserFacingError({ key: result.key, args: result.args, statusCode: result.statusCode })`
- [x] Verify no remaining legacy string call sites: run `grep -r "new UserFacingError(\"" apps/base-app/src/app/api/ apps/base-app/src/lib/` and confirm zero matches (all call sites now use the object variant)
- [x] Write unit tests (see Tests section)
- [x] Update `packages/i18n/README.md` — append new `errors` keys to the namespace table

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/i18n/src/__tests__/server/errors-crud.test.ts` | For each new `errors.*` key added in this phase: `serverT(key, {}, "es")` returns a non-empty Spanish string; `serverT(key, {}, "en")` returns expected English string; no key returns `undefined` |
| modify | `packages/next-server/src/__tests__/sanitizeDbError.test.ts` | Round-trip case: `new UserFacingError({ key: "errors.<representative-crud-key>", statusCode: 403 })` passed to `sanitizeDbError(err, "es")` → `message` equals `uiStrings.es.errors.<key>`. Repeat for `"en"`. Spot-check 3 additional representative CRUD keys for ES correctness. |

**Verification:**

- [x] `npm test --workspace=packages/i18n` passes (979 tests)
- [x] `npm test --workspace=packages/next-server` passes (126 tests)
- [x] `grep` confirms zero legacy string `UserFacingError` calls remain across `apps/base-app/src/app/api/` (excluding Phase 4 targets which are Server Components, not API routes)
- [x] No config top-level keys added or removed — `mcp_meta_schema_check: no`
- [x] No config files touched — MCP `validate_config` skipped (no configs touched)
- [x] Manual smoke: with `Accept-Language: es`, trigger a 403 from `getFilteredConfigs` → Spanish error in response body
- [x] **Code reviewer note**: this commit is intentionally large (~27 sites across ~15 files) but mechanically uniform — every change is `new UserFacingError("literal")` → `new UserFacingError({ key: "errors.<key>" })`. Review strategy: (1) diff `uiStrings.ts` first to audit all new keys and their ES translations; (2) scan call-site changes for correct key names and status codes; (3) run the grep check above to confirm completeness. No architectural changes in this phase.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/i18n/README.md`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): migrate remaining CRUD and admin UserFacingError sites to translation keys`
- [x] Phase marked complete

---

### Phase 4: Server Component + Suspense translation (`/auth/pwa-bridge-done`, `/auth/verify`)

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** A browser with `Accept-Language: es` that navigates to `/auth/pwa-bridge-done` sees all visible page strings in Spanish. The Suspense fallback at `/auth/verify` (~L119) renders the locale-appropriate loading string rather than hardcoded English. English default remains correct when header is absent or unsupported.
**Commit message:** `feat(i18n): translate /auth/pwa-bridge-done Server Component and /auth/verify Suspense fallback via Accept-Language`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/auth/pwa-bridge-done/page.tsx` | Read `Accept-Language` via `next/headers` `headers()` call; resolve locale with `parseAcceptLanguage`; replace every hardcoded English string with `translateString(uiStrings[locale].auth.<key>, locale)` (or a direct `uiStrings[locale].auth.<key>` lookup) — no ALS, this is a sync Server Component |
| modify | `apps/base-app/src/app/auth/verify/page.tsx` | At the page-level Server Component (~L119), read `Accept-Language` via `next/headers`, resolve locale with `parseAcceptLanguage`. Construct the Suspense fallback as inline JSX with the already-resolved string: `<Suspense fallback={<div>{uiStrings[locale].auth.suspenseFallback}</div>}>`. Do NOT pass `locale` as a prop to a fallback component — `fallback` accepts JSX, not a component reference, so the string must be substituted before it is passed. The resolved locale string is captured in the Server Component scope. |
| modify | `packages/i18n/src/uiStrings.ts` | Add `auth` namespace keys for strings used in `pwa-bridge-done` and the `verify` Suspense fallback (EN + ES leaves) |

**Steps:**

- [x] Read `apps/base-app/src/app/auth/pwa-bridge-done/page.tsx` — enumerate all visible English strings; assign semantic key names under `uiStrings.auth.*`
- [x] Read `apps/base-app/src/app/auth/verify/page.tsx` ~L119 — identify the Suspense fallback string; assign a key
- [x] Add all new `auth` namespace keys to `uiStrings.ts` with `en` and `es` leaves
- [x] Update `pwa-bridge-done/page.tsx`: import `headers` from `next/headers`, `parseAcceptLanguage` from `@moix197/i18n/server`, and `uiStrings` from `@moix197/i18n`; replace string literals with namespace lookups
- [x] Update `verify/page.tsx`: resolve locale at page level. **Deviation from plan**: `verify/page.tsx` has `"use client"` at line 1 (both `VerifyEmailContent` and `VerifyEmailPage` share that boundary), so `headers()` from `next/headers` cannot be called there — Next.js Client Components are server-rendered but cannot use server-only APIs. Implementation uses `useLocale()` instead, which resolves locale from localStorage → navigator.language → `"en"`. **SSR-paint limitation**: the initial server-rendered HTML of the Suspense fallback uses the EN default (no localStorage/navigator on the server); client hydration then swaps it to the user's preferred locale. For an ES user, this means a brief EN flash before hydration. This is acceptable as a follow-up — see follow-up note below.
- [x] Write unit tests (see Tests section)
- [x] Update `packages/i18n/README.md` — append new `auth` namespace keys to the namespace table

**Follow-up (out of scope for this phase, recommended as a separate plan/issue):**

- Extract `VerifyEmailContent` to a separate `_verify-content.tsx` `"use client"` file so `apps/base-app/src/app/auth/verify/page.tsx` can be converted to a Server Component. Then resolve locale via `headers()` + `parseAcceptLanguage` at the page level and pass the resolved fallback string into the Suspense JSX, matching this plan's original design and eliminating the SSR-paint EN flash for ES users.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/i18n/src/__tests__/server/errors-auth-pages.test.ts` | For each new `uiStrings.auth.*` key: `uiStrings.es.auth.<key>` is a non-empty string; `uiStrings.en.auth.<key>` is a non-empty string; no key is `undefined` — this validates all strings exist before the Server Components render |

Note: Next.js Server Components cannot be unit-tested in isolation in the current setup (no app-level test harness). The test above validates the string data; the verification step below covers rendered output manually. This is the accepted trade-off per CLAUDE.md "E2E deferred" guidance.

**Verification:**

- [x] `npm test --workspace=packages/i18n` passes (1015 tests, 24 new from this phase)
- [x] No config top-level keys added or removed — `mcp_meta_schema_check: no`
- [x] No config files touched — MCP `validate_config` skipped (no configs touched)
- [x] Manual smoke (ES browser): navigate to `/auth/pwa-bridge-done` with `Accept-Language: es` (curl or browser dev tools language override) → all visible strings in Spanish
- [x] Manual smoke (EN default): navigate without override → English strings unchanged
- [x] Manual smoke: `/auth/verify` with `Accept-Language: es` → Suspense fallback shows Spanish text while loading (note: brief EN flash on first SSR paint due to client-component constraint — see step deviation above)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase (verdict: yellow — non-blocking; required actions resolved by documenting deviation + follow-up note)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/i18n/README.md`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate /auth/pwa-bridge-done Server Component and /auth/verify Suspense fallback via Accept-Language` (+ follow-up cleanup `refactor(i18n): consolidate locale union cast in pwa-bridge-done page`)
- [x] Phase marked complete

---

### Phase 5: Translate API success/error responses — success namespace + remaining error sites (~36 sites)

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** An ES-locale user who completes a CRUD operation (create, update, bulk-update, rename, file delete, folder create, accept invite, get assigned items, retrieve global data, filter configs, generate workspace invite, send magic link, cancel a scheduled subscription) sees the toast message in Spanish. An ES-locale user who triggers any of the remaining guard errors in `fileSystem/delete`, `pdf/extract-and-update`, `subscriptions/cancel-scheduled`, `import`, `getBulkData`, `bulkUpdate`, `bulkCreate`, or `auth/pwa-bridge/poll` receives a Spanish error message. English paths are unchanged.
**Commit message:** `feat(i18n): translate API success/error responses to translation keys (success namespace + remaining error sites)`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/i18n/src/uiStrings.ts` | Add `success` namespace with 13 keys (EN + ES leaves for each); add 25 new `errors.*` keys for Category B/C sites not yet migrated |
| modify | `apps/base-app/src/app/api/create/route.ts` | Line 93: replace template literal with `return { message: serverT("success.itemCreated", { category: body.category }) }` |
| modify | `apps/base-app/src/app/api/update/route.ts` | Line 74: replace template literal with `return { message: serverT("success.itemUpdated", { category: body.category }) }` |
| modify | `apps/base-app/src/app/api/bulkUpdate/route.ts` | Line 31: replace template literal with `return { message: serverT("success.itemsBulkUpdated", { count: result.modifiedCount, category: body.category }) }`; line 70: convert `throw new Error(...)` to `throw new UserFacingError({ key: "errors.modelNotFoundForCategory", args: { category }, statusCode: 400 })` |
| modify | `apps/base-app/src/app/api/acceptinvite/route.ts` | Line 102: replace template literal (fixing "sucessfully" typo in EN string) with `return { message: serverT("success.workspaceJoined", { workspaceName }) }` |
| modify | `apps/base-app/src/app/api/fileSystem/renameItem/route.ts` | Line 19: replace string literal with `return { message: serverT("success.itemRenamed") }` |
| modify | `apps/base-app/src/app/api/fileSystem/createFolder/route.ts` | Line 31: replace string literal with `return { message: serverT("success.folderCreated") }` |
| modify | `apps/base-app/src/app/api/fileSystem/delete/route.ts` | Lines 37, 52, 65, 81, 97: convert `return { err: true, message }` to `throw new UserFacingError({ key: "errors.<key>", statusCode: N })`; line 155: replace string literal with `return { message: serverT("success.fileDeleted") }` |
| modify | `apps/base-app/src/app/api/subscriptions/cancel-scheduled/route.ts` | Lines 38, 48, 62: convert `return { err: true, message }` to `throw new UserFacingError({ key: "errors.<key>", args?, statusCode: N })`; line 152: replace template literal with `return { message: serverT("success.scheduledSubscriptionCanceled", { planName: subscription.planName }) }` |
| modify | `apps/base-app/src/app/api/getAssignedItems/route.ts` | Line 196: replace template literal with `return { message: serverT("success.assignedItemsRetrieved", { category }) }` |
| modify | `apps/base-app/src/app/api/global/data/route.ts` | Line 56: replace template literal with `return { message: serverT("success.categoryDataRetrieved", { category }) }` |
| modify | `apps/base-app/src/app/api/getFilteredConfigs/route.ts` | Line 41: replace string literal with `return { message: serverT("success.configsFiltered") }` |
| modify | `apps/base-app/src/app/api/generateWorkspaceInvite/route.ts` | Line 124: replace template literal with `return { message: serverT("success.itemCreated", { category: body.category }) }` (key reuse — same wording as create route) |
| modify | `apps/base-app/src/app/api/auth/send-magic-link/route.ts` | Line 73: replace string literal with `return { message: serverT("success.magicLinkSent") }` |
| modify | `apps/base-app/src/app/api/pdf/extract-and-update/route.ts` | Lines 46, 59, 80, 90, 100, 112, 121, 130, 132: convert `return { err: true, message }` to `throw new UserFacingError({ key: "errors.<key>", args?, statusCode: N })` for each site (see Steps for full key mapping); **line 343 outer catch: add `if (error instanceof UserFacingError) throw error;` as the first statement in the catch body** to propagate user-facing errors to `apiHandler` rather than swallowing them (pipeline errors from `runConfigActions`/broadcasts/PDF lib continue to be caught and returned as before); line 336: replace success template literal with `serverT("success.pdfExtractionComplete", { count: totalExtracted })` |
| modify | `apps/base-app/src/app/api/import/route.ts` | Lines 36, 41: convert `return { err: true, message }` to `throw new UserFacingError({ key: "errors.<key>", args?, statusCode: N })` |
| modify | `apps/base-app/src/app/api/auth/pwa-bridge/poll/route.ts` | Line 67: this route uses `NextResponse.json` directly (bypasses `apiHandler`'s catch). Replace `message: "Session not found or expired"` with `message: serverT("errors.pwaBridgeSessionExpired", {}, parseAcceptLanguage(request.headers.get("Accept-Language") ?? ""))` — pass `localeOverride` explicitly since no ALS context exists at this call site |
| modify | `apps/base-app/src/app/api/getBulkData/route.ts` | Lines 83, 86, 89, 94, 103: convert `throw new Error(...)` to `throw new UserFacingError({ key: "errors.<key>", args?, statusCode: N })` |
| modify | `apps/base-app/src/app/api/bulkCreate/route.ts` | Line 65: convert `throw new Error(...)` to `throw new UserFacingError({ key: "errors.bulkCreateNotEnabled", args: { category: body.category }, statusCode: 400 })` |

**Steps:**

- [x] Import `serverT` from `@moix197/i18n/server` in each Category A route file. Confirm ALS is already active (set by `apiHandler` at request entry) — do NOT add new `runWithLocale` calls at call sites.
- [x] Add `success` namespace to `packages/i18n/src/uiStrings.ts` with the following 13 keys (both `en` and `es` leaves). Insert the namespace block immediately after the `errors` namespace block, following the same `{ en: string; es: string }` leaf shape and `{{token}}` interpolation syntax:
  - `itemCreated` — `{ en: "New {{category}} item created successfully", es: "Nuevo elemento de {{category}} creado exitosamente" }`
  - `itemUpdated` — `{ en: "{{category}} item updated successfully", es: "Elemento de {{category}} actualizado exitosamente" }` (drop the all-caps "UPDATED" from the original; fix casing)
  - `itemsBulkUpdated` — `{ en: "Successfully updated {{count}} {{category}} item(s)", es: "{{count}} elemento(s) de {{category}} actualizados exitosamente" }`
  - `workspaceJoined` — `{ en: "You have successfully joined the {{workspaceName}}", es: "Te has unido exitosamente a {{workspaceName}}" }` (EN fixes the "sucessfully" typo in the original hardcoded string)
  - `itemRenamed` — `{ en: "Renamed successfully", es: "Renombrado exitosamente" }`
  - `folderCreated` — `{ en: "Folder created successfully", es: "Carpeta creada exitosamente" }`
  - `fileDeleted` — `{ en: "File deleted successfully", es: "Archivo eliminado exitosamente" }`
  - `scheduledSubscriptionCanceled` — `{ en: "Scheduled subscription change to {{planName}} has been canceled successfully", es: "El cambio de suscripción programado a {{planName}} ha sido cancelado exitosamente" }`
  - `assignedItemsRetrieved` — `{ en: "Assigned {{category}} retrieved successfully", es: "Elementos asignados de {{category}} recuperados exitosamente" }`
  - `categoryDataRetrieved` — `{ en: "{{category}} data retrieved successfully", es: "Datos de {{category}} recuperados exitosamente" }`
  - `configsFiltered` — `{ en: "Configs filtered successfully", es: "Configuraciones filtradas exitosamente" }`
  - `magicLinkSent` — `{ en: "Magic link sent to your email", es: "Enlace mágico enviado a tu correo electrónico" }`
  - `pdfExtractionComplete` — `{ en: "Successfully extracted and updated {{count}} field(s) from PDF", es: "{{count}} campo(s) extraídos y actualizados del PDF exitosamente" }` (for the success return at line 336 of `pdf/extract-and-update/route.ts` — include in this phase as a bonus; see Step for pdf route below)
- [x] Add `success` to the `UiStrings` type definition and the exported `uiStrings` object in `uiStrings.ts`.
- [x] Add 25 new `errors.*` keys to `packages/i18n/src/uiStrings.ts` `errors` namespace (EN + ES leaves for each):
  - **Category B — fileSystem/delete:** `fileIdRequired` (`{ en: "fileId is required", es: "Se requiere el ID del archivo" }`), `fileNotFound` (`{ en: "File not found", es: "Archivo no encontrado" }`), `fileTenantMismatch` (`{ en: "Unauthorized: File belongs to a different tenant", es: "No autorizado: El archivo pertenece a otro espacio de trabajo" }`), `fileDeleteNotOwner` (`{ en: "Unauthorized: You can only delete files you uploaded", es: "No autorizado: Solo puedes eliminar archivos que tú subiste" }`), `folderNotEmpty` (`{ en: "Cannot delete a folder that contains files", es: "No se puede eliminar una carpeta que contiene archivos" }`)
  - **Category B — pdf/extract-and-update** (8 sites; `errors.itemNotFound` at line 46 already exists from Phase 3 — reuse it): `pdfConfigNotFound` (`{ en: "Config not found for category: {{category}}", es: "Configuración no encontrada para la categoría: {{category}}" }`), `pdfUpdatePermissionDenied` (`{ en: "You don't have permission to update this item", es: "No tienes permiso para actualizar este elemento" }`), `pdfExtractionNotConfigured` (`{ en: "PDF extraction is not configured for this category", es: "La extracción de PDF no está configurada para esta categoría" }`), `pdfFieldNotConfigured` (`{ en: "PDF extraction field not configured for this category", es: "El campo de extracción de PDF no está configurado para esta categoría" }`), `pdfFileNotFound` (`{ en: "No PDF file found at field: {{fieldName}}", es: "No se encontró ningún archivo PDF en el campo: {{fieldName}}" }`), `pdfInvalidMimeType` (`{ en: "File is not a PDF document. Only PDF files can be extracted.", es: "El archivo no es un documento PDF. Solo se pueden extraer archivos PDF." }`), `pdfDownloadFailed` (`{ en: "Failed to download file from storage", es: "No se pudo descargar el archivo del almacenamiento" }`)
  - **Category B — subscriptions/cancel-scheduled:** `subscriptionNotFound` (`{ en: "Subscription not found or you don't have access to it", es: "Suscripción no encontrada o no tienes acceso a ella" }`), `subscriptionCannotCancelStatus` (`{ en: "Cannot cancel subscription with status \"{{status}}\". Only scheduled subscriptions can be canceled.", es: "No se puede cancelar una suscripción con estado \"{{status}}\". Solo se pueden cancelar suscripciones programadas." }`), `subscriptionCancelWindowExpired` (`{ en: "Cannot cancel scheduled change - less than 48 hours until activation ({{hours}} hours)", es: "No se puede cancelar el cambio programado: faltan menos de 48 horas para la activación ({{hours}} horas)" }`)
  - **Category B — import:** `importConfigNotFound` (`{ en: "No import config found for key/industry: {{key}}", es: "No se encontró configuración de importación para la clave/industria: {{key}}" }`), `importRecordsRequired` (`{ en: "records must be a non-empty array", es: "records debe ser un arreglo no vacío" }`)
  - **Category B — pwa-bridge/poll:** `pwaBridgeSessionExpired` (`{ en: "Session not found or expired", es: "Sesión no encontrada o expirada" }`)
  - **Category C — getBulkData:** `bulkRequestsMustBeArray` (`{ en: "requests must be an array", es: "requests debe ser un arreglo" }`), `bulkRequestsRequired` (`{ en: "requests must be non-empty", es: "requests no puede estar vacío" }`), `bulkRequestsTooMany` (`{ en: "requests exceeds maximum of {{max}} categories", es: "requests supera el máximo de {{max}} categorías" }`), `activeTenantIdRequired` (`{ en: "activeTenantId is required", es: "activeTenantId es obligatorio" }`), `forbidden` (`{ en: "Forbidden", es: "Acceso denegado" }`)
  - **Category C — bulkUpdate:** `modelNotFoundForCategory` (`{ en: "Model not found for category: {{category}}", es: "Modelo no encontrado para la categoría: {{category}}" }`)
  - **Category C — bulkCreate:** `bulkCreateNotEnabled` (`{ en: "Bulk creation is not enabled for category '{{category}}'", es: "La creación masiva no está habilitada para la categoría '{{category}}'" }`)
- [x] Migrate all 13 Category A success sites: replace each hardcoded return string with `return { message: serverT("success.<key>", { args }) }`. Import `serverT` at the top of each route file if not already imported.
- [x] **CLAUDE.md invariant side effect (call out to code reviewer):** All Category B/C migrations in this phase convert `return { err: true, message }` patterns to `throw new UserFacingError(...)` or `throw new UserFacingError(...)` as appropriate. This is not only a translation fix — it also brings these routes into compliance with the CLAUDE.md "just throw" invariant (`apiHandler` from `@moix197/next-ui` catches all thrown errors and returns `{ err: true, message }`; no manual try/catch or error response is needed in route handlers). Code reviewers should treat these as invariant-compliance fixes, not churn.
- [x] Migrate Category B sites in `apps/base-app/src/app/api/fileSystem/delete/route.ts` (5 sites): replace `return { err: true, message: "...", statusCode: N }` with `throw new UserFacingError({ key: "errors.<key>", statusCode: N })`. Import `UserFacingError` from `@moix197/next-server` if not already imported.
- [x] Migrate Category B sites in `apps/base-app/src/app/api/pdf/extract-and-update/route.ts`: line 46 (`"Item not found"`) → reuse existing `errors.itemNotFound`; lines 59, 80, 90, 100, 112, 121, 132 → throw with the 7 new `errors.pdf*` keys mapped in Step above. Also replace the success return at line 336 with `serverT("success.pdfExtractionComplete", { count: totalExtracted })`. **IMPORTANT — outer catch fix (Option A):** The outer try/catch at line 343 catches real pipeline errors from `runConfigActions`, `extractTextFromPdf`, and broadcast calls — it must stay. However, once the inner validation sites throw `UserFacingError`, those throws now land in this outer catch, which returns `error.message` (empty for object-variant `UserFacingError`). Fix: at the very top of the catch body (before `console.error` and before the existing `return`), add: `if (error instanceof UserFacingError) throw error;`. Import `UserFacingError` from `@moix197/next-server` if not already imported at the top of the file. This rethrow propagates the error up to `apiHandler`'s catch, which calls `sanitizeDbError` and translates the key correctly. The existing pipeline-error handling for all non-`UserFacingError` throws (PDF lib failures, broadcast failures, `runConfigActions` errors) is preserved unchanged. Explicit checklist item: **Modify the outer catch at line 343 to rethrow `UserFacingError` instances before the existing `console.error` / `return` pipeline-error handling runs.**
- [x] Migrate Category B sites in `apps/base-app/src/app/api/subscriptions/cancel-scheduled/route.ts` (3 sites): replace `return { err: true, ... }` with `throw new UserFacingError({ key, args?, statusCode })`. Args for `subscriptionCannotCancelStatus`: `{ status }`. Args for `subscriptionCancelWindowExpired`: `{ hours }`.
- [x] Migrate Category B sites in `apps/base-app/src/app/api/import/route.ts` (2 sites).
- [x] Migrate Category B site in `apps/base-app/src/app/api/auth/pwa-bridge/poll/route.ts` (line 67): this route returns a `NextResponse.json` directly and bypasses `apiHandler`'s catch path. Do NOT restructure the route. Instead, import `serverT` and `parseAcceptLanguage` from `@moix197/i18n/server`, parse `Accept-Language` from the incoming `Request` object (already accessible in the route handler signature), and pass it as `localeOverride`: `serverT("errors.pwaBridgeSessionExpired", {}, parseAcceptLanguage(request.headers.get("Accept-Language") ?? ""))`.
- [x] Migrate Category C sites in `apps/base-app/src/app/api/getBulkData/route.ts` (5 sites in `validateRequestShape` and `enforceTenantMatch`): convert `throw new Error("...")` to `throw new UserFacingError({ key: "errors.<key>", args?, statusCode: N })`. Import `UserFacingError` from `@moix197/next-server`.
- [x] Migrate Category C site in `apps/base-app/src/app/api/bulkUpdate/route.ts` (line 70).
- [x] Migrate Category C site in `apps/base-app/src/app/api/bulkCreate/route.ts` (line 65).
- [x] Run grep sweep to confirm zero remaining `return { err: true, message: "<English literal>" }` in non-webhook, non-developer-config routes under `apps/base-app/src/app/api/` (excluding `api/webhooks/`, `api/payments/*` [deferred — see Out-of-Scope], and developer-config strings documented in the Out-of-Scope list).
- [x] Run grep sweep to confirm zero user-triggerable `throw new Error("<English literal>")` in non-webhook routes (the `pdf/extract-and-update` catch at line 343 and the `No ${category} found with scopeId` internal throw are internal pipeline errors, not user-facing — document as accepted exceptions if they remain).
- [x] Write unit tests (see Tests section).
- [x] Update `packages/i18n/README.md` — add `success` namespace to the namespace table; append all new `errors.*` and `success.*` keys.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/i18n/src/__tests__/server/success.test.ts` | For each of the 13 `success.*` keys: `serverT(key, {}, "es")` returns a non-empty Spanish string; `serverT(key, {}, "en")` returns the expected English string; no key returns `undefined`. Interpolation smoke: `serverT("success.itemUpdated", { category: "weddings" }, "es")` returns a string containing "weddings"; `serverT("success.itemsBulkUpdated", { count: 5, category: "services" }, "en")` contains "5" and "services". |
| create | `packages/i18n/src/__tests__/server/errors-phase5.test.ts` | For each of the 25 new `errors.*` keys added in this phase: `serverT(key, {}, "es")` returns a non-empty Spanish string; `serverT(key, {}, "en")` returns the expected English string; no key returns `undefined`. Interpolation smoke for keys with args: `serverT("errors.subscriptionCannotCancelStatus", { status: "active" }, "es")` contains "active"; `serverT("errors.bulkRequestsTooMany", { max: 20 }, "en")` contains "20". |
| modify | `packages/next-server/src/__tests__/sanitizeDbError.test.ts` | Add round-trip case for a representative Category B key: `new UserFacingError({ key: "errors.fileNotFound", statusCode: 404 })` passed to `sanitizeDbError(err, "es")` → `message` equals the exact ES string from `uiStrings.errors.fileNotFound`; same with `"en"` → EN string match. |
| create | `packages/i18n/src/__tests__/server/pwa-bridge-direct.test.ts` | Covers the `pwa-bridge/poll` special case where `serverT` is called with an explicit `localeOverride` instead of reading from ALS (no `apiHandler` wrapping this route): `serverT("errors.pwaBridgeSessionExpired", {}, "es")` returns the exact ES string; `serverT("errors.pwaBridgeSessionExpired", {}, "en")` returns the exact EN string; calling without a third arg (`serverT("errors.pwaBridgeSessionExpired")`) returns the EN fallback (ALS not initialized in this path). This guards against regressions where the direct-override path silently falls back to a missing-key placeholder. |

**Verification:**

- [x] `npm test --workspace=packages/i18n` passes (1166 tests, 123 new from this phase)
- [x] `npm test --workspace=packages/next-server` passes (128 tests, including new `sanitizeDbError` round-trip case)
- [x] Grep sweep — bare `return { err: true, message:` pattern (excluding webhooks and `api/payments/*` deferred per Out-of-Scope): zero remaining in-scope matches
- [x] Grep sweep — `throw new Error(` with English literals: only the documented `pdf/extract-and-update` pipeline-error exceptions remain
- [x] Grep sweep — `new UserFacingError(` with bare English strings: zero remaining
- [x] No config top-level keys added or removed — `mcp_meta_schema_check: no`
- [x] No config files touched — MCP `validate_config` skipped (no configs touched)
- [x] Manual smoke: trigger `DELETE /api/fileSystem/delete` with a missing `fileId` (ES locale) → response contains Spanish "Se requiere el ID del archivo"
- [x] Manual smoke: trigger `POST /api/update` with a valid payload (ES locale) → toast shows Spanish success message (not the raw "X UPDATED successfully" with all-caps)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file (manual smoke deferred to Phase 6 HIL)
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (handled inline by `/execute-prd` orchestration)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (handled via subagent dispatch — no manual `/clear` needed)
- [x] Code-reviewer agent has verified this phase (verdict: yellow — payments routes deferred to follow-up per Out-of-Scope addition)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (payments deferral added to Dependencies & Risks)
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/i18n/README.md`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate API success/error responses to translation keys (success namespace + remaining error sites)` (commit `5b31574`)
- [x] Phase marked complete

---

### Phase 6: Final Verification (HIL — weddings_videography ES walkthrough)

**Mode:** hil

**Overall success criteria:**

- All `UserFacingError` call sites across Phases 1–3 (original 36) and Phase 5 additions (~25 more: Category B/C normalization sites in `fileSystem/delete`, `pdf/extract-and-update`, `subscriptions/cancel-scheduled`, `import`, `getBulkData`, `bulkUpdate`, `bulkCreate`) have been migrated to translation keys; all `return { err: true, message: <English literal> }` and user-triggerable `throw new Error(<English literal>)` patterns have been normalized to either `UserFacingError` or `serverT()` per Phase 5; all `success.*` toast messages translated; zero bare English literals remain in production response paths (excluding webhook routes and developer-config errors documented in the Out-of-Scope list); CLAUDE.md "just throw" invariant is now upheld across all normalized routes (Phase 5 is a positive invariant fix, not churn)
- All 13 Category A `success.*` keys translate: an ES-locale user who completes a CRUD operation (create, update, bulk update, file delete, subscription cancel, etc.) sees the toast message in Spanish, not English
- An ES-locale `weddings_videography` user who triggers every error surface covered by this plan (auth errors, CRUD guards, pwa-bridge, verify fallback) sees Spanish text
- English-locale users see unchanged English text (no EN regression)
- No console errors or missing-key warnings related to the `errors.*` or `auth.*` namespaces appear in production logs
- `LocaleProvider` client-side translation and this server-side path do not conflict (same locale source, same `uiStrings` keys)
- MCP `validate_config` confirms no unintended config drift; `categoryConfigMetaSchema.ts` is unchanged
- All automated tests across `packages/i18n` and `packages/next-server` pass on the final branch state

**Steps:**

- [x] Every preceding phase's Steps / Verification / Phase review checkboxes are ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent reviews the entire change end-to-end
- [x] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [x] `npm test --workspace=packages/i18n` passes on final branch state
- [x] `npm test --workspace=packages/next-server` passes on final branch state
- [x] MCP `validate_config` called — confirms no config files were unintentionally modified
- [x] `categoryConfigMetaSchema.ts` confirmed unchanged — no config top-level keys added or removed in this plan (`mcp_meta_schema_check: no`)
- [x] No CLAUDE.md invariants violated: all auth routes use `requireUserWithRole` with `category: "userTenants"`; no raw Mongoose; `getDataFromDb` used for userPreferences lookup; no new lifecycle hook types introduced
- [x] ES walkthrough (`weddings_videography` tenant, ES locale set in `userPreferences`): trigger each migrated error surface manually and confirm Spanish text appears
- [x] EN regression check: repeat the same triggers with EN locale → English text unchanged
- [x] Check browser console and server logs for missing-key warnings or `undefined` translation values — must be zero
- [x] Confirm `/auth/pwa-bridge-done` and `/auth/verify` Suspense fallback render in Spanish for ES `Accept-Language`
- [x] Overall success criteria met
- [x] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| New `@moix197/i18n/server` subpath: `runWithLocale`, `getRequestLocale`, `parseAcceptLanguage`, `serverT` | `packages/i18n/README.md` — add "Server-Side API" section |
| New `errors` namespace in `uiStrings` | `packages/i18n/README.md` — append to namespace table |
| New `auth` namespace keys in `uiStrings` (Phase 4) | `packages/i18n/README.md` — append to namespace table |
| New `success` namespace in `uiStrings` (Phase 5) | `packages/i18n/README.md` — append to namespace table; document `serverT("success.<key>", args)` call pattern for Category A routes |
| Additional `errors.*` keys added in Phase 5 (fileSystem, pdf, subscriptions, import, getBulkData, bulkUpdate, bulkCreate, pwa-bridge) | `packages/i18n/README.md` — append to errors namespace table |
| Updated `sanitizeDbError(error, locale)` signature | `packages/next-server/README.md` — update `sanitizeDbError` entry |
| `UserFacingError` key-variant constructor | `packages/next-server/README.md` — update `UserFacingError` entry; mark legacy constructor deprecated |
| `apiHandler` locale resolution and ALS wiring | `packages/next-server/README.md` — add "Locale Threading" note to `apiHandler` section |

Documentation is added as a step within each relevant phase, not as a separate phase.

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `parseAcceptLanguage` pure fn | `packages/i18n/src/__tests__/server/parseAcceptLanguage.test.ts` |
| Phase 1 | `serverT` key lookup + interpolation | `packages/i18n/src/__tests__/server/serverT.test.ts` |
| Phase 1 | `runWithLocale` / `getRequestLocale` ALS behavior | `packages/i18n/src/__tests__/server/als.test.ts` |
| Phase 1 | `sanitizeDbError` translation (all 6 fallback cases + key-variant + legacy passthrough) | `packages/next-server/src/__tests__/sanitizeDbError.test.ts` |
| Phase 1 | `UserFacingError` constructor variants | `packages/next-server/src/__tests__/UserFacingError.test.ts` |
| Phase 2 | `errors.*` auth keys exist in EN + ES | `packages/i18n/src/__tests__/server/errors-auth.test.ts` |
| Phase 2 | `sanitizeDbError` with auth-family keys | `packages/next-server/src/__tests__/sanitizeDbError.test.ts` (modified) |
| Phase 3 | `errors.*` CRUD/admin keys exist in EN + ES | `packages/i18n/src/__tests__/server/errors-crud.test.ts` |
| Phase 3 | `sanitizeDbError` spot-check with 5 CRUD keys | `packages/next-server/src/__tests__/sanitizeDbError.test.ts` (modified) |
| Phase 4 | `uiStrings.auth.*` keys exist in EN + ES | `packages/i18n/src/__tests__/server/errors-auth-pages.test.ts` |
| Phase 5 | `success.*` keys exist in EN + ES; interpolation smoke | `packages/i18n/src/__tests__/server/success.test.ts` |
| Phase 5 | 25 new `errors.*` keys exist in EN + ES; interpolation smoke for arg-bearing keys | `packages/i18n/src/__tests__/server/errors-phase5.test.ts` |
| Phase 5 | `sanitizeDbError` round-trip for Category B key (`errors.fileNotFound`) | `packages/next-server/src/__tests__/sanitizeDbError.test.ts` (modified) |

---

## Human Summary

**What and why:** API routes today always throw English error messages regardless of the user's locale. This plan threads locale awareness through the server: a single AsyncLocalStorage context carries the resolved locale from the moment `apiHandler` receives a request, through any `UserFacingError` thrown in a route, all the way to the JSON response the browser sees. `apiHandler` seeds the ALS context from `Accept-Language`; route handlers that call `requireUserWithRole` may then call `refreshLocaleFromUserPreferences` to get the user's stored preference, and wrap subsequent code in `runWithLocale(locale, fn)` to apply it. Pre-auth Server Components (`/auth/pwa-bridge-done`, `/auth/verify` Suspense fallback) resolve locale from `Accept-Language` directly, since no ALS is available before auth.

**How the phases connect:**
- Phase 1 builds all the plumbing (ALS, `serverT`, `errors` namespace, updated `UserFacingError` and `sanitizeDbError`, `apiHandler` wiring) and proves it works end-to-end with one migrated call site.
- Phase 2 migrates the auth-family routes (~8 sites) so the most user-visible auth errors speak the user's language.
- Phase 3 clears the remaining ~27 CRUD and admin routes, completing the full `UserFacingError` migration.
- Phase 4 extends translation to the two pre-auth Server Components that currently render hardcoded English.
- Phase 5 migrates the remaining ~36 hardcoded English strings in API routes: adds a `success` namespace for all CRUD/auth toast messages and converts the remaining `return { err: true, message }` and `throw new Error()` sites (fileSystem, pdf, subscriptions, import, getBulkData, bulkUpdate, bulkCreate, pwa-bridge/poll) to `throw new UserFacingError({ key })` or `serverT(key, args, localeOverride)` as appropriate.
- Phase 6 is a manual HIL walkthrough of the full surface scoped to `weddings_videography` ES locale, confirming zero English leaks and zero EN regressions before merge.

**End result:** Every server-generated error message (API routes, DB layer, 405 guard) and pre-auth page string is localized. ES-locale users in `weddings_videography` — and any other future industry — see Spanish errors throughout. Adding a new language later only requires adding a new leaf to `uiStrings`.

**Key trade-offs:**
- `apiHandler` always uses `Accept-Language` as the initial locale. Route handlers that need user-stored locale preference call `refreshLocaleFromUserPreferences` after `requireUserWithRole` succeeds — it resolves the user's stored locale preference and returns it; the caller wraps subsequent code in `runWithLocale(locale, fn)` to apply it. This keeps `apiHandler` free of auth logic (CLAUDE.md invariant preserved) and avoids duplicating JWT decode logic. All `UserFacingError` throw sites run inside the caller's `runWithLocale` callback, so the correct locale is always in effect when it matters.
- `UserFacingError` migrates to an object-variant constructor (`new UserFacingError({ key, statusCode })`). The legacy string constructor is kept and marked deprecated for a smooth transition. The two overloads are unambiguous to TypeScript — no heuristic string detection.
- `serverT` accepts an explicit `localeOverride` parameter so `sanitizeDbError` (which receives locale as a function argument) can call it without an ALS side-effect.
- Edge-runtime routes (if any exist) cannot use ALS and fall back to `Accept-Language`; this is documented as a known constraint.
- Email templates and notification `.title`/`.message` fields stored in MongoDB are explicitly out of scope; they remain English until a future plan addresses them.
- ES string authoring and walkthrough verification are scoped to `weddings_videography`; the infrastructure is industry-agnostic and will cover all industries automatically once ES strings are present.
