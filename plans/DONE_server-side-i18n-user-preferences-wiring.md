# Plan: Server-Side i18n User-Preference Wiring Fix

**Created:** 2026-05-30
**Branch:** `feature/server-side-i18n` (existing — do NOT create a new worktree)
**Status:** DONE — Phase 1 backend wiring (`setRequestLocale` + `customApiHandler` integration) shipped in commit `73cd9e9`. Phase 2 HIL (5-scenario ES walkthrough, incl. the EN-browser/ES-preference mismatch) and Phase 3 Final Verification confirmed by orchestrator 2026-05-30. Tests: `customApiHandler.test.ts` 5/5, `als.test.ts` 9/9 (setRequestLocale + throw-survival + concurrent-ALS isolation), `@moix197/i18n` 1187, `@moix197/next-server` 128 — all green. No config/meta-schema files touched; `apiHandler` in `packages/next-server` untouched (CLAUDE.md invariant preserved). Unblocked `server-side-i18n.md` Phase 6 (now also DONE).

## Context

> **Worktrees:** This plan file lives in the mainline worktree (`C:/proyectos/web_template`, branch `develop`). All implementation work targets the **feature worktree** (`C:/proyectos/web_template--feature--server-side-i18n`, branch `feature/server-side-i18n`). Phase 0 verifies the feature worktree is present before any code is written.

Phase 5 of `plans/server-side-i18n.md` shipped `refreshLocaleFromUserPreferences` (tested, exported from `@moix197/next-server`) but never wired it into any production code path. During Phase 6 HIL verification a defect surfaced: an ES user whose browser sends `Accept-Language: en` sees English toasts and English error messages even with `locale=es` stored in `userPreferences`.

Root cause: `apiHandler` wraps its entire try/catch in `runWithLocale(acceptLanguageLocale, ...)`. There is no call site that upgrades the ALS store to the user's stored locale before the handler body executes.

A first fix attempt used a **nested** `runWithLocale(userLocale, () => handler(req))` inside `withCtxArity`. This worked for success responses but broke error responses: when the route throws a `UserFacingError`, control unwinds out of the nested scope before `apiHandler`'s catch reads `getRequestLocale()`. The catch then reads the outer store (Accept-Language) and translates the error in the wrong language.

**Approved solution:** add `setRequestLocale(locale: string): void` to `packages/i18n/src/server/als.ts`. It mutates the current ALS store in place (`store.locale = locale`). `customApiHandler.ts` calls `setRequestLocale(userLocale)` after `refreshLocaleFromUserPreferences` returns non-null inside `withCtxArity`. Because the mutation targets `apiHandler`'s outer ALS store (not a nested one), the catch block also reads the user locale — both success and error paths are fixed with one mutation.

**CLAUDE.md invariant preserved:** `apiHandler` in `packages/next-server` is **not modified** in this plan. The locale override is injected entirely at the app boundary (`apps/base-app/src/lib/customApiHandler.ts`).

This plan unblocks `plans/server-side-i18n.md` Phase 6. After this plan ships, that Phase 6 can be re-executed and should pass cleanly.

## Risk: low

The change is additive (new export, new test file, one call site in `customApiHandler.ts`). No existing exports or function signatures are modified. The fix is best-effort: if `refreshLocaleFromUserPreferences` returns null or throws, the handler falls through to the Accept-Language locale with no observable regression.

## Dependencies & Risks

- **Feature worktree must exist**: all implementation targets `C:/proyectos/web_template--feature--server-side-i18n`. Phase 0 confirms this before any work begins.
- **`categoryConfigMetaSchema.ts` not affected**: no config top-level shape changes in this plan.
- **Payment routes out of scope**: `apps/base-app/src/app/api/payments/*` English literals are deferred to a separate follow-up per `plans/server-side-i18n.md` §Dependencies & Risks.
- **`refreshLocaleFromUserPreferences` confirmed barrel-exported**: `packages/next-server/index.ts:5` reads `export { refreshLocaleFromUserPreferences } from "./src/api/handlers/refreshLocaleFromUserPreferences"`. Import at call site: `import { refreshLocaleFromUserPreferences } from "@moix197/next-server"`. Test mocks must target this barrel path (`vi.mock("@moix197/next-server", ...)`), not the deep file path.
- **`refreshLocaleFromUserPreferences` confirmed signature**: `(userTenantId: string, tenantId: string, getDataFromDbFn: GetDataFromDb, models: Record<string, unknown>) => Promise<string | null>`. The `customApiHandler.ts` call site invokes it as `refreshLocaleFromUserPreferences(ctx.userTenantId, ctx.tenantId, getDataFromDb, basicModels)` — both `getDataFromDb` (line 18) and `basicModels` (line 22) are already imported in `customApiHandler.ts`. The helper returns the resolved locale string or `null` (it does NOT mutate ALS itself — that is `setRequestLocale`'s job).
- **`ctx` may be undefined**: when a route has no `routeConfig.auth` the `tryGetRequestContext()` call returns `undefined`. The locale refresh must guard: `if (ctx?.userTenantId && ctx?.tenantId)`. Without both IDs, skip the refresh and fall through to the Accept-Language locale.
- **Partial ctx (one ID missing)**: `ctx.userTenantId` present but `ctx.tenantId` absent (or vice versa) — the same guard above covers this; the refresh is skipped.
- **Unrecognised locale returned**: `refreshLocaleFromUserPreferences` may return a string not in `SUPPORTED_LOCALES` if DB data is corrupt. No validation is performed by this plan — consistent with `runWithLocale`, which also does not validate. `serverT` and `getRequestLocale` fall back to `"en"` gracefully when an unknown locale is stored.
- **AsyncLocalStorage concurrency isolation**: ALS stores are per-request by construction — each call to `runWithLocale` creates a new store context for that async chain. Mutating the store in request A cannot bleed into request B. This property is asserted by a dedicated test case in `als.test.ts` (see Phase 1 steps).
- **`setRequestLocale` idempotency**: calling it multiple times in the same request is safe — it is a straight assignment on the store object. A doc comment in `als.ts` will note this explicitly.
- **`withCtxArity` inject point**: the locale refresh runs inside the per-method lambda in `withCtxArity`, after `tryGetRequestContext()` returns a context with `userTenantId` and `tenantId`. It must run before invoking the user handler so the ALS store is already upgraded when the handler body executes.
- **No existing helper covers this**: `search_helpers` confirmed no equivalent in `@moix197/helpers` or `@moix197/server-helpers`; `setRequestLocale` is genuinely new.

---

## Phases

### Phase 0: Worktree confirmation

**Mode:** hil
**Type:** mixed
**Success criteria:** Confirmed that `C:/proyectos/web_template--feature--server-side-i18n` exists, is checked out on `feature/server-side-i18n`, and that working tree is clean (or has only expected uncommitted changes). No new worktree is created; this plan piggybacks on the existing one.

**Steps:**

- [x] Run `git worktree list` from the mainline (`C:/proyectos/web_template`) and verify `C:/proyectos/web_template--feature--server-side-i18n` appears in the output checked out on `feature/server-side-i18n`.
- [x] Run `git -C "C:/proyectos/web_template--feature--server-side-i18n" status` and confirm the tree is clean or has only expected uncommitted changes from Phase 1–5.
- [x] Confirm Phase 1–5 commits of `plans/server-side-i18n.md` are present: `git -C "C:/proyectos/web_template--feature--server-side-i18n" log --oneline | head -10`.

**Tests:**

No automated tests — justified because: worktree state check is pure environment verification; no code is changed in this phase.

**Verification:**

- [x] `git worktree list` output shows the feature worktree on the correct branch.
- [x] `git status` in the feature worktree exits cleanly (or shows only expected in-progress work).

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing — or no-tests justification accepted
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: *(no commit — Phase 0 is verification only)*
- [x] Phase marked complete

---

### Phase 1: Backend wiring — `setRequestLocale` + `customApiHandler` integration

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** After this phase commits, QA can trigger any authenticated action (e.g., create a record) with `Accept-Language: en` while `userPreferences.preferences.locale` is `"es"` and observe both the success toast and any `UserFacingError` error toast arrive in Spanish — without per-route changes. This is verified by the `customApiHandler.test.ts` integration tests that exercise both paths in isolation.
**Commit message:** `feat(i18n): wire user-preference locale into customApiHandler via setRequestLocale`

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/i18n/src/server/als.ts` | Add `setRequestLocale(locale: string): void` — mutates current ALS store in place; no-op outside any scope |
| modify | `packages/i18n/src/server/index.ts` | Export `setRequestLocale` from the server subpath |
| modify | `packages/i18n/src/__tests__/server/als.test.ts` | Add 5 new cases for `setRequestLocale` (see Steps) |
| modify | `apps/base-app/src/lib/customApiHandler.ts` | In `withCtxArity`, inject locale refresh + `setRequestLocale` call after `tryGetRequestContext()` and before user handler invocation |
| create | `apps/base-app/src/__tests__/customApiHandler.test.ts` | Integration tests: happy-path locale upgrade + `UserFacingError` error-path locale upgrade |
| modify | `packages/i18n/README.md` | Add `setRequestLocale` entry after `getRequestLocale` in Server-Side API section (~line 273) |
| modify | `packages/next-server/README.md` | Update "Locale threading (apiHandler)" section to describe `customApiHandler` user-preference override and throw-survival property |

**Steps:**

- [x] **`packages/i18n/src/server/als.ts`** — add `setRequestLocale`:
  ```ts
  /**
   * Mutates the current ALS store's locale in place.
   * When called inside a `runWithLocale` scope the mutation is immediately
   * visible to `getRequestLocale()` — including in the catch block of the
   * outer `runWithLocale` wrapper used by `apiHandler`. This is the
   * "throw-survival" property: because the store object itself is mutated
   * (not replaced), any code reading the store after the mutation — even
   * error handlers that unwind out of a nested scope — sees the updated
   * locale.
   *
   * Calling this function multiple times in the same request is safe —
   * it is a straight assignment; the last call wins.
   *
   * ALS stores are per-request by construction (`runWithLocale` creates a
   * new context per call chain). Mutating the store here cannot bleed into
   * a concurrent request running in a separate async chain.
   *
   * If called outside any `runWithLocale` scope (no store exists), this
   * is a no-op. No validation against SUPPORTED_LOCALES is performed —
   * consistent with `runWithLocale` which also does not validate.
   */
  export function setRequestLocale(locale: string): void {
      const store = localeAls.getStore();
      if (store) {
          store.locale = locale;
      }
  }
  ```

- [x] **`packages/i18n/src/server/index.ts`** — add `setRequestLocale` to the existing export line:
  ```ts
  export { runWithLocale, getRequestLocale, setRequestLocale } from "./als";
  ```

- [x] **`packages/i18n/src/__tests__/server/als.test.ts`** — add a new `describe` block (or extend the existing one) with these 5 cases:
  1. **mutates current scope** — `runWithLocale("en", () => { setRequestLocale("es"); expect(getRequestLocale()).toBe("es") })`
  2. **throw-survival property** — inside a `runWithLocale("en", ...)` callback: call `setRequestLocale("es")`, then `throw new Error("boom")` caught outside the callback; assert `getRequestLocale()` inside the catch returns `"es"`. This directly guards the defect being fixed.
  3. **no-op outside any scope** — `setRequestLocale("es"); expect(getRequestLocale()).toBe("en")` (default fallback, store is null)
  4. **nested scope creates its own store** — `runWithLocale("en", () => { runWithLocale("fr", () => { setRequestLocale("es") }); expect(getRequestLocale()).toBe("en") })`. Comment: mutation inside a nested `runWithLocale` only affects that child store; the outer store is unaffected because `localeAls.run()` creates a new store object.
  5. **concurrent-request isolation (ALS regression guard)** — run two `runWithLocale` chains concurrently (`Promise.all`): chain A sets locale `"es"`, chain B sets locale `"fr"`. Assert each chain reads back its own locale. This asserts the per-request isolation property that makes in-place mutation safe under concurrent load.

- [x] **`apps/base-app/src/lib/customApiHandler.ts`** — modify `withCtxArity` so the locale refresh runs before the user handler. The current body of the per-method lambda is:
  ```ts
  fn.length >= 2
      ? async (req: Request) => fn(req, tryGetRequestContext())
      : async (req: Request) => fn(req);
  ```
  Replace both lambda bodies with a shared async helper that:
  1. Gets `ctx = tryGetRequestContext()` (already available from import at line 5)
  2. Guards: `if (ctx?.userTenantId && ctx?.tenantId)` — both IDs must be present. If either is missing (unauthenticated route, or partial ctx), skip the refresh entirely and fall through to the Accept-Language locale.
  3. Calls `refreshLocaleFromUserPreferences(ctx.userTenantId, ctx.tenantId, getDataFromDb, basicModels)` inside a try/catch that swallows errors (best-effort: fall through to Accept-Language locale on null or throw). Both `getDataFromDb` and `basicModels` are already imported.
  4. If the result is a non-null string, calls `setRequestLocale(result)`
  5. Then calls `fn(req, ctx)` (arity-2) or `fn(req)` (arity-1) as before

  Required imports to add at the top of `customApiHandler.ts`:
  - `import { refreshLocaleFromUserPreferences } from "@moix197/next-server";`
  - `import { setRequestLocale } from "@moix197/i18n/server";`

- [x] **`apps/base-app/src/__tests__/customApiHandler.test.ts`** — create following the `vi.mock` pattern in `apps/base-app/src/__tests__/getData-fetchers.test.ts` (module-level `vi.mock` blocks, no shared mock-setup helper exists in this app). Required mocks and coverage:

  **Module mocks (at the top of the file, before any `describe`):**
  - `vi.mock("@moix197/db/server", () => ({ getDataFromDb: vi.fn(), ... }))` — override per test case
  - `vi.mock("@moix197/next-server", () => ({ tryGetRequestContext: vi.fn(() => ({ userTenantId: "ut1", tenantId: "t1" })), apiHandler: vi.fn((handlers) => async (req) => { /* call handlers[req.method](req) and return result, re-throw errors */ }), refreshLocaleFromUserPreferences: vi.fn(async () => "es"), basicModels: {} }))`
  - `vi.mock("@moix197/i18n/server", () => ({ setRequestLocale: vi.fn(), getRequestLocale: vi.fn(() => "en") }))`

  Note: `apiHandler` mock must be a pass-through that invokes the route handler and propagates throws — this is required so the error-path test exercises `setRequestLocale` before the throw.

  **Fake Request factory**: `new Request("http://localhost/api/test", { method: "GET" })` is sufficient.

  **Test cases:**
  - **Happy-path locale upgrade**: `refreshLocaleFromUserPreferences` returns `"es"`. Call `customApiHandler({ GET: async () => ({ ok: true }) })` with fake Request. Assert `setRequestLocale` was called with `expect.objectContaining`-style: `expect(setRequestLocale).toHaveBeenCalledWith("es")`.
  - **Error-path locale upgrade (throw-survival regression guard)**: `refreshLocaleFromUserPreferences` returns `"es"`; route handler throws a `UserFacingError`. Assert `setRequestLocale` was called with `"es"` — the mutation happened before the throw so the outer ALS catch block will read the user locale.
  - **Null-preference fall-through**: `refreshLocaleFromUserPreferences` returns `null`. Assert `setRequestLocale` was NOT called.
  - **Best-effort error swallow**: `refreshLocaleFromUserPreferences` throws. Assert `setRequestLocale` was NOT called and the `customApiHandler` call does not propagate the helper's throw (the route handler runs normally).
  - **No-ctx guard**: `tryGetRequestContext` returns `undefined`. Assert `refreshLocaleFromUserPreferences` was NOT called.

- [x] **`packages/i18n/README.md`** — insert a `### setRequestLocale(locale)` subsection directly after `### getRequestLocale()` (currently ends at line 272, before `### parseAcceptLanguage(header)` at line 274 — line numbers will shift after insert). Include: signature, one-line description, throw-survival note, idempotency note (safe to call multiple times; last call wins), and a code example showing `setRequestLocale("es")` inside a `runWithLocale("en", ...)` scope followed by `getRequestLocale()` returning `"es"`.

- [x] **`packages/next-server/README.md`** — extend the "Locale threading (apiHandler)" section (currently lines 129–139; `### Locale threading (apiHandler)` opens at line 129, section ends at line 139 before `### resolveErrorStatus(error)`):
  - Note that `customApiHandler` at `apps/base-app` now calls `refreshLocaleFromUserPreferences` automatically for every authed route (routes where `ctx?.userTenantId && ctx?.tenantId` are present). Per-route manual calls are no longer needed.
  - Explain the throw-survival property of `setRequestLocale` vs nested `runWithLocale`: a nested wrap creates a child store; mutations to it are invisible to the outer catch block. `setRequestLocale` mutates the outer store directly, so the catch block in `apiHandler` reads the user locale even when a `UserFacingError` unwinds through the nested scope.
  - Clarify that `apiHandler` itself remains unchanged; the override happens entirely at the app boundary (`customApiHandler.ts`) per CLAUDE.md invariant.
  - Note the existing description of `refreshLocaleFromUserPreferences` at lines ~118–127 (which says callers must manually wrap in `runWithLocale`) is now superseded for app-level routes — update or annotate it to reflect that `customApiHandler` handles this automatically.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/i18n/src/__tests__/server/als.test.ts` | `setRequestLocale` mutation, throw-survival, no-op outside scope, nested-scope isolation, concurrent-request ALS isolation |
| create | `apps/base-app/src/__tests__/customApiHandler.test.ts` | Happy-path locale upgrade, UserFacingError error-path locale (throw-survival regression guard), null-preference fall-through, best-effort error swallow, no-ctx guard |

**Verification:**

- [x] `npm test --workspace @moix197/i18n` (package name confirmed: `@moix197/i18n`) passes — run from `C:/proyectos/web_template--feature--server-side-i18n`
- [x] `npm test --workspace web_template` (base-app package name confirmed: `web_template`) passes the new `customApiHandler.test.ts` — run from `C:/proyectos/web_template--feature--server-side-i18n`
- [x] TypeScript compiles without errors: run `npx tsc --noEmit` in `packages/i18n` and `apps/base-app` (or repo-root `npm run typecheck` if the script exists)
- [x] `setRequestLocale` is not exported from any client-facing subpath of `@moix197/i18n` (confirm it is only in `src/server/index.ts`, not `src/index.ts`)
- [x] Manual smoke noted but covered by Phase 2

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): wire user-preference locale into customApiHandler via setRequestLocale`
- [x] Phase marked complete

---

### Phase 2: HIL verification — ES walkthrough

**Mode:** hil
**Type:** mixed
**Success criteria:** All five scenarios below produce the correct locale in both success toasts and error messages, confirmed by the orchestrator with screenshots or notes. This re-executes the original `plans/server-side-i18n.md` Phase 6 walkthrough after the wiring fix lands.

**Steps:**

**Setup:**
- [x] Ensure the feature branch app is running locally against a real DB.
- [x] Set a test user's `userPreferences.preferences.locale` to `"es"` directly in the DB (or via a preferences UI if available).

**Scenarios:**

- [x] **Scenario A — Mismatch (primary regression):** Browser `Accept-Language: en`, user preference `locale: es`. Trigger a success action (e.g., create a record). Confirm toast appears in **Spanish**.
- [x] **Scenario B — Error path (throw-survival):** Same setup as A. Trigger a validation failure (e.g., submit an empty required field). Confirm the error toast appears in **Spanish**.
- [x] **Scenario C — Both ES (sanity):** Browser `Accept-Language: es`, user preference `locale: es`. Trigger success and error. Confirm both appear in **Spanish** (regression-check — must not break).
- [x] **Scenario D — No stored preference (fall-through):** Remove or null-out `userPreferences.preferences.locale` for the test user. Set browser `Accept-Language: es`. Trigger a toast. Confirm it appears in **Spanish** (falls back to Accept-Language correctly).
- [x] **Scenario E — EN user (no regression):** Browser `Accept-Language: en`, no stored preference. Trigger a toast. Confirm it appears in **English**.

**Capture evidence:**
- [x] Screenshot or written note for each scenario documenting the locale of the response message.

**Verification:**

- [x] Scenario A passes (success toast in Spanish despite EN Accept-Language)
- [x] Scenario B passes (error toast in Spanish despite EN Accept-Language)
- [x] Scenario C passes (no regression for all-ES setup)
- [x] Scenario D passes (Accept-Language fallback works when no preference stored)
- [x] Scenario E passes (English users unaffected)
- [x] Evidence (screenshots or notes) captured

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing — no automated tests; HIL-only verification justified because Scenarios A–E require a live DB + browser environment with real cookies and headers. The regression-critical logic (throw-survival, null fall-through) is covered by `customApiHandler.test.ts` in Phase 1.
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: *(no commit — Phase 2 is verification only; Phase 1 commit is the deliverable)*
- [x] Phase marked complete

---

### Phase 3: Final Verification

**Mode:** hil

**Overall success criteria:**

- All five HIL scenarios in Phase 2 pass: an ES user with `Accept-Language: en` receives Spanish success toasts AND Spanish error messages.
- `customApiHandler.test.ts` passes with 5 cases (happy path, error path/throw-survival, null fall-through, best-effort error swallow, no-ctx guard).
- `als.test.ts` passes with 5 new `setRequestLocale` cases including throw-survival and concurrent-request ALS isolation.
- `plans/server-side-i18n.md` Phase 6 can now be re-executed and passes cleanly.
- No CLAUDE.md invariants violated: `apiHandler` in `packages/next-server` is untouched; all auth stays in route handlers.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent reviews the entire change end-to-end
- [x] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [x] All tests pass: `npm test --workspace @moix197/i18n` and `npm test --workspace web_template`
- [x] MCP `validate_config` called on any touched configs — N/A (no config files changed in this plan)
- [x] MCP meta-schema reflects any new/removed config top-level keys — N/A (no config top-level shape changes)
- [x] No CLAUDE.md invariants violated
- [x] Feature tested manually per Phase 2 (all 5 golden-path scenarios + edge cases)
- [x] Overall success criteria met
- [x] All phase checkboxes above are ticked
- [x] Mark `plans/server-side-i18n.md` Phase 6 as unblocked in that plan file

---

## Documentation

| Change | Documentation location |
|---|---|
| `setRequestLocale` export | `packages/i18n/README.md` — Server-Side API section, after `getRequestLocale` |
| `customApiHandler` locale wiring | `packages/next-server/README.md` — "Locale threading (apiHandler)" section |

Documentation is added as steps within Phase 1.

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `setRequestLocale` mutation, throw-survival, no-op outside scope, nested-scope isolation, concurrent-request ALS isolation | `packages/i18n/src/__tests__/server/als.test.ts` |
| Phase 1 | `customApiHandler` locale upgrade (happy path, error path/throw-survival, null fall-through, best-effort error swallow, no-ctx guard) | `apps/base-app/src/__tests__/customApiHandler.test.ts` |
| Phase 2 | HIL — live browser/DB scenarios A–E | Manual; regression-critical paths covered by Phase 1 tests |

---

## Human Summary

**What and why:** `refreshLocaleFromUserPreferences` was shipped without a call site. This plan adds the missing wire: a new `setRequestLocale` primitive that mutates the existing ALS store in place (avoiding the nested-scope throw-visibility bug), plus a call in `customApiHandler.ts` that applies it automatically for every authed request.

**How the phases connect:** Phase 0 confirms we're on the right branch. Phase 1 implements all code and tests in one commit. Phase 2 is a live walkthrough that confirms the fix works end-to-end in a real browser. Phase 3 is the final code-review gate before the branch is eligible for merge.

**End result:** Any authenticated user with a stored `locale` preference in `userPreferences` automatically receives both success and error messages server-rendered in that locale, regardless of what `Accept-Language` their browser sends. The fix is transparent to route handlers — no per-route changes required.

**Key trade-off accepted:** `setRequestLocale` mutates shared state rather than creating a new scope. This is safe because ALS stores are per-request (AsyncLocalStorage), so there is no cross-request contamination. The mutation-over-nesting design is explicitly required to make the error path work.
