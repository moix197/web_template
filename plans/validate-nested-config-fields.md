# Plan: Fix validation engine to handle top-level dot-path config fields

**Created:** 2026-06-06
**Branch:** fix--userpreferences-create-on-load
**Status:** not started

## Context

`validateValuesFromDataModelAndReturnOnlyValidOnes` silently drops any config field whose `name` contains a dot (e.g. `"preferences.theme"`, `"location.name"`, `"couple.partnerA"`). The bug lives at ~line 320 of `packages/validation/src/utils/validations.ts`: the filter uses `f.name in providedTop`, but `pickAllowed` stores dot-path keys nested (so only the top-level segment — `"preferences"` — exists in `providedTop`). The fix replaces that single check with a `getNestedValue`-based presence test. A blast-radius audit of all 41 configs confirms **zero configs today declare a top-level dot-path select field**, so the fix is pure future-proofing with no production behavioral change.

## Risk: low

## Dependencies & Risks

- `getNestedValue` imported from `@moix197/helpers` — already used in the same file; no new dependency.
- The array-item validation branch (lines 226-302) is a separate code path and is **not touched**; regression tests prove it stays green.
- The `preferences` (type `"hidden"`, validation `"object"`) field in `userPreferences` must survive unchanged: it is not a select type, so the fix filter never fires for it. An explicit guard test covers this.
- No config top-level key is added or removed → **no `categoryConfigMetaSchema.ts` change and no `npx turbo run test --filter=mcp-server` run required**. This is intentional and documented here so the executor does not add a spurious step.
- Only `packages/validation/src/utils/validations.ts` changes in production code — blast radius is a single expression on one line.
- **Behavior delta — flat field with explicit `undefined` value:** The old `in` operator returns `true` for `{ k: undefined }` (key present, value undefined); `getNestedValue` for a flat path uses `obj?.[path]` and returns `undefined`, so `!== undefined` is `false` — the field would be excluded. This is an intentional, acceptable divergence: no real config field sends `undefined` as its value (configs use omission, `null`, or `""` for absence). A dedicated test case (Case 7) documents this and confirms the behavior. The `isActive` toggle guard (line 334) still uses `in` — that is a separate code path and is not changed.
- **`pickAllowed` at line 346 is safe:** After the fix, `Object.keys(validationMap)` may contain dot-path strings (e.g. `"preferences.theme"`). `pickAllowed` already resolves dot-paths via `getNestedValue`/`setNestedValue` internally, so no change is needed there. An existing test for a passing dot-path non-select field (Case 6) implicitly exercises this path.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name and base ref with the user
- [ ] Run `git-wt create fix--userpreferences-create-on-load --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Engine fix + full test matrix + README update

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** Running `npx turbo run test --filter=validation` passes all tests including: (a) a top-level dot-path select with a valid value is returned; (b) a top-level dot-path select with an invalid value is rejected; (c) flat selects still validate correctly; (d) `preferences` object field with `{boxes:{…}}` passes unchanged; (e) array-item subfield selects (regression) still pass/reject correctly; (f) top-level dot-path non-select field still accepted unchanged; (g) flat field explicitly set to `undefined` is excluded (documented acceptable divergence from `in` semantics).
**Commit message:** `fix(validation): validate top-level dot-path config fields via getNestedValue presence check`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/validation/src/utils/validations.ts` | Line ~320: replace `f.name in providedTop` with `getNestedValue(providedTop, f.name) !== undefined` |
| modify | `packages/validation/src/__tests__/formSubmission.test.ts` | Extend existing `validateValuesFromDataModelAndReturnOnlyValidOnes` describe block with 7 new cases (see Steps). This file already imports and tests this function — new cases are appended, not isolated. |
| modify | `packages/validation/README.md` | API note that top-level dot-path field names (e.g. `"preferences.theme"`) are now validated server-side |

**Steps:**

- [ ] Open `packages/validation/src/utils/validations.ts` at ~line 320; locate the `.filter(f => f.name in providedTop)` expression inside `validateValuesFromDataModelAndReturnOnlyValidOnes`
- [ ] Replace `f.name in providedTop` with `getNestedValue(providedTop, f.name) !== undefined`; confirm `getNestedValue` is already imported from `@moix197/helpers` (it is used earlier in the same file)
- [ ] Do NOT touch `topProvidedCount` (~line 203), the `isActive` guard (line ~334), or any other `in providedTop` usage — scope is strictly the line ~320 filter
- [ ] **Verify `pickAllowed` safety (no code change needed):** After the fix, `Object.keys(validationMap)` may contain dot-path keys. Confirm that `pickAllowed` (called at line ~346) resolves dot-paths via `getNestedValue`/`setNestedValue` internally — it does; no change required. Case 6 below implicitly exercises this path.
- [ ] Extend `packages/validation/src/__tests__/formSubmission.test.ts`: add a `makeSelectConfig(overrides?)` fixture factory inside the existing `validateValuesFromDataModelAndReturnOnlyValidOnes` describe block. Each fixture must include `tenantId` and `userTenantId`; use status values from `packages/helpers/src/types/statusTypes.ts` where applicable. Implement the seven cases below:
  - **Case 1** — Top-level dot-path SELECT, value IN whitelist → field returned, no error (proves fix works)
  - **Case 2** — Top-level dot-path SELECT, value NOT in whitelist (junk string) → validation error thrown/returned (proves gap is closed)
  - **Case 3** — Flat (non-dot) select, valid value → accepted; junk value → rejected (regression: flat path unchanged)
  - **Case 4** — `preferences` field (type `"hidden"`, validation `"object"`) with `{preferences:{boxes:{arbitraryKey:true}}}` → passes; `boxes.*` survives and is NOT stripped by the presence filter (userPreferences whole-object guard)
  - **Case 5** — Array-item subfield select (e.g. `stops[].kind`) valid → passes; junk → throws (regression: array-item branch unchanged)
  - **Case 6** — Top-level dot-path NON-select field (e.g. `"couple.partnerA"` type `"text"`) → accepted unchanged; confirms `pickAllowed` handles dot-path keys from `validationMap` correctly
  - **Case 7** — Flat field explicitly set to `undefined` in the provided payload → field excluded from validation (documents the intentional behavior delta from `in`: `getNestedValue` returns `undefined`, `!== undefined` is false; acceptable because no real config field submits `undefined` as a value)
- [ ] Use `expect.objectContaining()` for all mock-call assertions; assert that DB side-effect mocks (e.g. `addItemToDb`) are NOT called when validation throws
- [ ] Update `packages/validation/README.md`: add a note under the `validateValuesFromDataModelAndReturnOnlyValidOnes` API section stating that field `name` values containing dots (e.g. `"preferences.theme"`) are fully resolved via `getNestedValue` for both the presence check and downstream validation, making top-level dot-path fields first-class citizens; also note the Case 7 divergence (explicit `undefined` values are treated as absent)

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/validation/src/__tests__/formSubmission.test.ts` | All 7 enumerated cases: dot-path select valid/invalid, flat select regression, preferences whole-object guard, array-item regression, dot-path non-select regression, flat-field-undefined delta |

**Verification:**

- [ ] `npx turbo run test --filter=validation` passes with all 7 new cases green
- [ ] No change to `categoryConfigMetaSchema.ts` (no config top-level key added/removed — confirmed in Dependencies section)
- [ ] `mcp-server` meta-schema tests NOT run (not applicable per blast-radius audit)
- [ ] Manually confirm the one changed expression in `validations.ts` is the only production code diff (`git diff packages/validation/src/utils/validations.ts`)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (README.md)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `fix(validation): validate top-level dot-path config fields via getNestedValue presence check`
- [ ] Phase marked complete

---

### Phase 2: Final Verification

**Mode:** hil

**Overall success criteria:**

- `npx turbo run test --filter=validation` green with all 7 test matrix cases passing
- Single-line production code change confirmed (`getNestedValue(providedTop, f.name) !== undefined` at ~line 320 of `validations.ts`)
- Array-item validation path regression tests green (no code change to that branch)
- `preferences` object/boxes guard test green
- `packages/validation/README.md` documents dot-path field behavior
- Blast-radius audit conclusion (zero affected configs today) documented and confirmed accurate
- No `categoryConfigMetaSchema.ts` change present in the diff

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass: `npx turbo run test --filter=validation`
- [ ] MCP `validate_config` NOT required (no config file touched)
- [ ] MCP meta-schema step NOT required (no config top-level key added/removed)
- [ ] No CLAUDE.md invariants violated
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `getNestedValue`-based presence check for dot-path field validation | `packages/validation/README.md` — API section for `validateValuesFromDataModelAndReturnOnlyValidOnes` |

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | Top-level dot-path select validated via `getNestedValue` presence check (fix + 7 cases) | `packages/validation/src/__tests__/formSubmission.test.ts` (extended) |
| Phase 2 | Final verification — all Phase 1 tests pass end-to-end | (no new test file; re-runs Phase 1 suite) |

## Human Summary

**What and why:** The validation engine drops any config field whose `name` contains a dot (e.g. `"preferences.theme"`). The fix is a single-expression change at `validations.ts:320` — replace an `in` operator with a `getNestedValue`-based check, matching how `pickAllowed` already reads dot-path keys. No config changes, no schema changes.

**Blast radius today:** Zero. All 41 configs were audited — none declare a top-level dot-path select field. The fix is forward-proofing only.

**How phases connect:** Phase 1 is the complete deliverable (one file changed, full test matrix, README). Phase 2 is the human sign-off loop.

**Key decisions made during planning:** (1) Only line ~320 changes — `topProvidedCount`, the `isActive` guard, and sibling `in providedTop` checks are explicitly left alone. (2) No config changes in scope. (3) Array-item branch gets regression tests only, no code change. (4) `categoryConfigMetaSchema.ts` is explicitly NOT touched. (5) Tests extend the existing `formSubmission.test.ts` (which already covers `validateValuesFromDataModelAndReturnOnlyValidOnes`) rather than creating a new file — 7 cases, not 6, to cover the flat-undefined behavior delta. (6) The `pickAllowed` call at line ~346 is confirmed safe with dot-path keys in `validationMap` — no code change needed, Case 6 implicitly exercises it.
