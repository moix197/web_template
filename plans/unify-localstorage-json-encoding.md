# Plan: Unify localStorage JSON Encoding

**Created:** 2026-06-02
**Branch:** fix/unify-localstorage-json-encoding
**Status:** not started

## Context

Dashboard console floods with repeated errors like:
- `Failed to get localStorage key "tenant_<id>_category_view_projects": SyntaxError: Unexpected token 'a', "all" is not valid JSON`
- `Failed to get localStorage key "tenant_<id>_category_dateFilter_projects": SyntaxError: Unexpected end of JSON input`

Root cause: dual serialization convention for the same keys. `setLocalStorage` (in `@moix197/helpers`) always `JSON.stringify`s values. But `useUrlState`'s `setUrlParams` writer stores primitives RAW via `safeLocalStorageSet` (plain `String(value)`) while only objects get `JSON.stringify`. When `getLocalStorage` later reads those raw primitives and tries `JSON.parse("all")`, it fails and calls `console.error`.

Direction: unify on JSON for all writes. No migration of existing values — fail-safe reader returns default silently on any parse error (no `console.error`). URL query string stays raw (`view=all`) — the URL-building path already receives the unwrapped value after parse, so output is byte-identical.

## Risk: low

Scoped to localStorage read/write helpers and a hook's serialization branch. URL output and database behavior unchanged.

## Dependencies & Risks

**Risk #1 — `int` branch in `buildUrlParamsFromStorage`:** `parseInt("42", 10)` on a JSON-encoded int still returns `42` correctly, because `JSON.stringify(42) === "42"`. No change needed. Decision: leave `int` branch untouched.

**Risk #2 — tight inner try/catch in `buildUrlParamsFromStorage`:** The outer `try/catch` (lines 37–59) already wraps all three branches (`record`, `int`, `string`/`enum`). The `string`/`enum` branch sits inside this try — so `JSON.parse(raw)` for the unwrap will fall to the catch if `raw` is a legacy raw value (e.g. `"all"` parses as invalid JSON... wait: `JSON.parse('"all"')` succeeds; `JSON.parse('all')` throws). Decision: add an inner try/catch scoped to the `JSON.parse(raw)` unwrap so the outer catch remains a record-specific fallback. Spell out in Phase 2 steps.

**Risk #3 — `layout.tsx` unchanged:** `layout.tsx`'s `buildCategoryHref` calls `getLocalStorage<string>(key, "all")`. After Phase 2, stored value is `'"all"'` (JSON-encoded); `getLocalStorage` parses it back to `"all"` automatically. Decision: no change needed to `layout.tsx`.

**Risk #4 — `""` clear-sentinel in `useUrlState`:** READ THE SOURCE. In `useUrlState.ts` lines 362–367 the serializer is:
```ts
const serialized =
    typeof value === "object" && value !== null
        ? JSON.stringify(value)
        : value !== null && value !== undefined
          ? String(value)
          : "";
```
The `""` sentinel is only emitted when `value` is `null` or `undefined`. `JSON.stringify(null)` returns `"null"` (not `""`), so a naïve collapse to `JSON.stringify(value)` would break the sentinel. Additionally, `buildUrlParamsFromStorage` line 33: `if (raw === null || raw === "") continue;` — this skip guard must keep working. Decision: preserve the `value === null || value === undefined → ""` branch explicitly BEFORE the JSON branch. The correct replacement is:
```ts
const serialized =
    value === null || value === undefined
        ? ""                        // clear-sentinel: stored as "" → reader skips (absent)
        : JSON.stringify(value);    // all real values: string, enum, int, record
```
This means: a cleared key stores `""` (same as before), reader's `raw === ""` guard still fires, the key is treated as absent. A string value like `"all"` becomes `'"all"'` in storage; `int` `5` becomes `"5"`; objects stay JSON-encoded. No sentinel is affected.

**Other risks:**
- `buildUrlParamsFromStorage` already handles `string`/`enum` kinds by emitting `raw` directly. After Phase 2, `raw` will be JSON-encoded (`"all"` with quotes); the function must JSON-parse it first before setting the URL param — otherwise `view=%22all%22` appears in the URL.
- `layout.tsx`'s `buildCategoryHref` calls `getLocalStorage<string>(key, "all")` for `dateFilter`. After Phase 2, stored value is `"\"all\""` (JSON); `getLocalStorage` parses it back to `"all"` automatically — no change needed in layout.tsx.
- The preset keys (`_defaultPreset`, `_preset_*`) are stored as objects and already go through `JSON.stringify` via `setLocalStorage` — they are unaffected.
- Existing localStorage values in browsers are legacy-encoded (raw). Phase 1 makes the reader fail-safe so legacy values silently fall back to defaults rather than logging errors. Phase 2 then re-encodes on next write. No explicit migration step.
- No config top-level key added or removed → `categoryConfigMetaSchema.ts` does NOT need updating.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name and base ref with the user
- [ ] Run `git-wt create fix/unify-localstorage-json-encoding --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Fail-safe reader — silence console errors

**Risk:** low
**Mode:** afk
**Type:** typescript
**Success criteria:** Navigate the dashboard with stale/raw-primitive localStorage values present → zero `console.error` lines in the browser console. Category sidebar links still resolve; dateFilter and view defaults still apply correctly when no saved value exists.
**Commit message:** `fix(helpers): silence getLocalStorage parse errors — return default on failure`

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/utils.ts` | Drop `console.error` in `getLocalStorage` catch block; replace with `// debug: console.debug(...)` comment at most |
| modify | `packages/base-dashboard/src/__tests__/buildUrlParamsFromStorage.test.ts` | Confirm existing malformed-JSON record test already silences (it uses a bare `catch {}`) — add assertion comment |
| create | `packages/helpers/src/__tests__/getLocalStorage.test.ts` | Unit tests covering all failure and default-fallback cases (see Tests) |

**Steps:**

- [ ] Open `packages/helpers/src/utils.ts` lines 277–289 (`getLocalStorage`). In the `catch` block, remove the `console.error(...)` call. Replace with an inline comment: `// parse failure — return default silently (raw/legacy value)`.
- [ ] Optionally add a `console.debug` call behind a flag or leave a no-op comment; do NOT emit `console.error` or `console.warn`.
- [ ] Confirm `buildUrlParamsFromStorage.ts` lines 57–59 already use a bare `catch {}` (no log) for the `record` parse path — no change needed there.
- [ ] Create `packages/helpers/src/__tests__/getLocalStorage.test.ts` with the test cases listed below.
- [ ] Update `packages/helpers/README.md` — document that `getLocalStorage` returns `defaultValue` silently on parse failure (no thrown error, no console output).

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/getLocalStorage.test.ts` | All parse paths for `getLocalStorage` |

Test cases required in `getLocalStorage.test.ts`:
- Valid JSON string (`'"all"'`) → returns `"all"`.
- Valid JSON number (`'42'`) → returns `42`.
- Valid JSON object (`'{"a":1}'`) → returns `{ a: 1 }`.
- Raw non-JSON primitive (`'all'`) → returns `defaultValue` (`"all"`), does NOT throw, `console.error` spy is NOT called.
- Empty string (`''`) — `localStorage.getItem` returns `""`; `JSON.parse("")` throws `SyntaxError: Unexpected end of JSON input`; after fix, catch block returns `defaultValue` silently; assert `console.error` spy NOT called. (This is the sentinel value stored by the writer for cleared keys — must always round-trip to "absent", never error.)
- `null` from `localStorage.getItem` (key absent) → returns `defaultValue`.
- No `defaultValue` provided, key absent → returns `null`.
- `window` undefined (SSR guard) → returns `defaultValue`.

Each test that exercises the catch path must use `vi.spyOn(console, 'error')` and assert it was NOT called.

**Verification:**

- [ ] `npx turbo run test --filter=helpers` passes with new test file.
- [ ] No config top-level key changed — `categoryConfigMetaSchema.ts` update NOT needed.
- [ ] Manual: open browser dashboard with stale localStorage (`localStorage.setItem('tenant_x_category_view_projects', 'all')` — raw), navigate sidebar → zero `console.error` in DevTools console; view falls back to default correctly.

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator has verified and approved this phase
- [ ] Changes committed: `fix(helpers): silence getLocalStorage parse errors — return default on failure`
- [ ] Phase marked complete

---

### Phase 2: JSON-encode writers + URL-boundary unwrap

**Risk:** low
**Mode:** afk
**Type:** typescript
**Success criteria:** Set a view (`"all"`), dateFilter (`"thisMonth"`), and sort (`"createdAt"`) in the dashboard, then reload → values persist correctly. Inspect localStorage → values are JSON-encoded (e.g., `"all"` stored as `'"all"'`). Inspect the URL after navigation → still `view=all` (no `%22`; no double-encoding).
**Commit message:** `fix(dashboard): JSON-encode all localStorage writes; unwrap at URL boundary`

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/hooks/useUrlState.ts` | In `setUrlParams` localStorage write-back block (~358–368): replace `String(value)` branch with `JSON.stringify(value)` for all kinds (objects already JSON-stringified — unify both branches to always use `JSON.stringify`) |
| modify | `packages/base-dashboard/src/hooks/buildUrlParamsFromStorage.ts` | `string`/`enum` branch (~53–55): change from `params.set(urlKey, raw)` to `params.set(urlKey, JSON.parse(raw))` — unwrap the JSON-encoded primitive before setting on URLSearchParams. Wrap in existing try/catch to handle legacy raw values gracefully (parse fails → fall through to set raw, or skip; keep silent). |
| modify | `packages/base-dashboard/src/__tests__/buildUrlParamsFromStorage.test.ts` | Add JSON round-trip tests and raw-URL-output assertions (see Tests) |

**Steps:**

- [ ] Open `packages/base-dashboard/src/hooks/useUrlState.ts`, find the localStorage write-back block (lines ~358–368 in `setUrlParams`). Currently:
  ```ts
  const serialized =
      typeof value === "object" && value !== null
          ? JSON.stringify(value)
          : value !== null && value !== undefined
            ? String(value)
            : "";
  ```
  Change to (sentinel branch FIRST — must not use `JSON.stringify(null)` which produces `"null"`, not `""`):
  ```ts
  const serialized =
      value === null || value === undefined
          ? ""                       // clear-sentinel: "" stored → reader's raw==="" guard skips it (key treated as absent)
          : JSON.stringify(value);   // all real values: string → '"all"', int → '5', record → '{...}'
  ```
  This is the only safe form: `JSON.stringify(null)` would produce `"null"` which breaks the `buildUrlParamsFromStorage` skip guard (`raw === ""`). The explicit null/undefined check preserves the sentinel as a true empty string. All non-null values (string, enum, int, record) are now uniformly JSON-encoded.

- [ ] Open `packages/base-dashboard/src/hooks/buildUrlParamsFromStorage.ts`. The outer `try/catch` block (lines 37–59) already wraps all three branches. The `string`/`enum` else branch (lines 53–55) is already inside that try. Find it:
  ```ts
  } else {
      // "string" | "enum" — emit raw value
      params.set(urlKey, raw);
  }
  ```
  Change to (inner try/catch scoped to the unwrap — keeps the outer catch as a record-specific fallback):
  ```ts
  } else {
      // "string" | "enum" — stored as JSON; unwrap before setting URL param so value is raw ("all", not '"all"').
      // Inner try handles legacy raw values (e.g. 'all' → JSON.parse throws → fall back to raw).
      try {
          params.set(urlKey, JSON.parse(raw));
      } catch {
          params.set(urlKey, raw);
      }
  }
  ```

- [ ] `int` branch — no change. `parseInt("42", 10)` on `JSON.stringify(42)` (`=== "42"`) returns `42` correctly. Decision baked: leave untouched (see Risk #1).

- [ ] `record` branch — no change. `JSON.parse(raw)` on a JSON-encoded object still works exactly as before. No change needed.

- [ ] Extend `packages/base-dashboard/src/__tests__/buildUrlParamsFromStorage.test.ts` with JSON round-trip cases (see Tests).

- [ ] Update `packages/base-dashboard/README.md` — document the storage encoding contract: all values are JSON-encoded in localStorage; `buildUrlParamsFromStorage` unwraps to raw for URL params; the URL query string is always raw-primitive (`view=all`, not `view=%22all%22`).
- [ ] DRY check: no new parse utility introduced. `getLocalStorage` (in `@moix197/helpers`) remains the sole JSON-parse entry point for reads. The inner try/catch in the `string`/`enum` branch is a one-liner fallback, not a new utility. `categoryConfigMetaSchema.ts` NOT updated (no config top-level key change).

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/base-dashboard/src/__tests__/buildUrlParamsFromStorage.test.ts` | JSON round-trip + raw URL output for string/enum kinds |

Test cases to add in `buildUrlParamsFromStorage.test.ts`:
- **JSON-encoded string** — storage returns `'"all"'` (JSON) for a `string` spec → `params.get("view") === "all"` (raw, no `%22` or surrounding quotes in URL param value).
- **JSON-encoded enum** — storage returns `'"active"'` (JSON) for an `enum` spec → `params.get("status") === "active"`.
- **JSON-encoded int** — storage returns `'5'` (`JSON.stringify(5)`) for an `int` spec → `params.get("_offset") === "5"` (unchanged; `parseInt` handles both raw and JSON-int).
- **Legacy raw string fallback** — storage returns `'all'` (non-JSON, no surrounding quotes) for a `string` spec → `params.get("view") === "all"` (inner catch falls back to raw; no error thrown, no console output).
- **JSON-encoded record** — storage returns `'{"name":"foo"}'` → `params.get("name") === "foo"` (existing behavior, must still pass).
- **Round-trip invariant** — for `string` kind: `JSON.stringify("all")` produces `'"all"'`; `buildUrlParamsFromStorage` unwraps to `"all"`; `params.get("view") === "all"` byte-for-byte (not `'"all"'`).
- **Cleared-sentinel round-trip** — storage returns `""` (clear-sentinel from writer when value was null/undefined) → `buildUrlParamsFromStorage` skips the key entirely (`raw === ""` guard, line 33) → key is absent from URLSearchParams (`params.has("view") === false`). Assert NOT `params.get("view") === '""'` — the `""` sentinel must NEVER appear as a URL value.
- **Null / missing key** — `getStorageValue` returns `null` (key absent) → key absent from URLSearchParams.

**Verification:**

- [ ] `npx turbo run test --filter=base-dashboard` passes with all new cases.
- [ ] `npx turbo run test --filter=helpers` still passes (no regression).
- [ ] No config top-level key changed — `categoryConfigMetaSchema.ts` update NOT needed.
- [ ] Manual: clear localStorage for the tenant keys, navigate dashboard, set view to `"list"`, reload → `view=list` in URL (not `view=%22list%22`); inspect localStorage key → value is `'"list"'` (JSON-encoded with surrounding quotes).

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator has verified and approved this phase
- [ ] Changes committed: `fix(dashboard): JSON-encode all localStorage writes; unwrap at URL boundary`
- [ ] Phase marked complete

---

### Phase 3: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:**

- Zero localStorage-related `console.error` lines in the dashboard browser console under any navigation scenario (fresh session, stale legacy values, re-encoded values).
- URL query string for all category sidebar links is raw-primitive (`view=all`, `dateFilter=thisMonth`, `_sort=name`) — no JSON-escaped or percent-encoded quotes.
- Selecting a view/dateFilter/sort, reloading, and navigating to the same category → values persist correctly.
- All Vitest suites pass with no regressions: `npx turbo run test`.

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review reflected back into this plan file
- [ ] All tests pass: `npx turbo run test`
- [ ] MCP `validate_config` called on any touched configs (none expected for this plan)
- [ ] MCP meta-schema reflects any new/removed config top-level keys — none for this plan; `categoryConfigMetaSchema.ts` NOT updated
- [ ] No CLAUDE.md invariants violated
- [ ] Feature tested manually — golden paths:
  - [ ] Fresh browser (no localStorage) → navigate category → URL correct, no errors
  - [ ] Inject raw legacy values (`localStorage.setItem(key, 'all')`) → navigate → zero console errors, default applied
  - [ ] Set view + dateFilter via UI → reload → values restored, URL correct, no double-encoding
  - [ ] Inspect localStorage after UI interaction → all category keys are JSON-encoded (value wrapped in quotes)
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `getLocalStorage` silent-failure behavior | `packages/helpers/README.md` — update "getLocalStorage" entry to state: returns `defaultValue` silently on parse error; no `console.error` emitted |
| localStorage encoding contract + URL boundary unwrap | `packages/base-dashboard/README.md` — document that all values are JSON-encoded in localStorage; `buildUrlParamsFromStorage` unwraps primitives to raw before building URLSearchParams |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `getLocalStorage` — valid JSON (string/number/object), raw non-JSON (console.error spy NOT called), empty string (sentinel, spy NOT called), null (absent key), missing key no default, SSR guard | `packages/helpers/src/__tests__/getLocalStorage.test.ts` (create) |
| Phase 2 | `buildUrlParamsFromStorage` — JSON-encoded string/enum unwrap to raw URL value, legacy raw string fallback (no error), int unchanged, JSON-encoded record unchanged, round-trip invariant (`'"all"'` → URL `"all"`), cleared-sentinel (`""` → key absent not `'""'`), null key absent | `packages/base-dashboard/src/__tests__/buildUrlParamsFromStorage.test.ts` (modify) |

---

## Human Summary

**What and why:** The dashboard logs repeated `SyntaxError` console errors because `useUrlState` stores primitive localStorage values raw (`all`, `asc`) while `getLocalStorage` always tries to `JSON.parse` them. This is a dual-encoding bug.

**How the phases connect:**
- Phase 1 is a safe, standalone fix: make the reader fail-silently. This immediately eliminates all console noise without touching any writer. Ships independently.
- Phase 2 completes the unification: all writers now JSON-encode every value (not just objects), and the URL-building reader unwraps JSON back to raw before building URLSearchParams so the query string stays identical to today.
- Phase 3 is a manual + full-test verification pass by the orchestrator.

**End result:** localStorage is consistently JSON-encoded for all value types. The URL query string is byte-identical to before (`view=all`, never `view=%22all%22`). Legacy raw values in existing browsers silently fall back to defaults on first read; the next write re-encodes them correctly. Zero console errors.

**Key trade-off:** No migration of existing browser localStorage. Users with stale values get defaults on first load after Phase 1 deploys, then re-encode on first interaction. Accepted as explicitly decided.
