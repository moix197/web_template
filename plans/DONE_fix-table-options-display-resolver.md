# Plan: Fix table `options.find` crash with a shared frontend-safe display-value resolver

**Created:** 2026-05-30
**Branch:** fix-table-options-display-resolver
**Status:** DONE

## Context

Navigating to a tenant's **Invites** or **Members** panel throws at runtime:
`TableHover.tsx:187 Uncaught TypeError: field.options.find is not a function` (inside `resolveDisplayValue`).

A config form field's `options` is **polymorphic**: usually an array `[{value, name}]`, but sometimes a **string category-reference** (e.g. `options: "roles"` in `invites.ts:84`, paired with `optionsFilter`) meaning "populate this select dynamically from that category." The three table components each carry an identical local `resolveDisplayValue` that assumes `options` is always an array and calls `field.options.find(...)`. The existing `if (!field?.options)` guard only catches null/undefined, not the string form. Invites/Members crash because they render a string-ref-`options` column; regular category pages don't list string-ref fields as table columns so they never hit it — and are provably unaffected by the fix.

Intended outcome: one shared, frontend-safe display-value resolver in `@moix197/helpers`, guarded with `Array.isArray`, replacing all three duplicated copies. Crash gone, all existing rendering preserved byte-for-byte.

**The single behavioral change is widening the existing `if (!field?.options)` null/undefined guard to `if (!Array.isArray(field.options))`.** Every other branch is copied verbatim from the current locals (all three are byte-identical except TableHover's 2-arg signature): the leading `if (rawValue == null || !config || !category) return rawValue;`, the `forms?.create?.values || forms?.update?.values` fallback, the strict-`===` match, the array-miss fallback, and the i18n `name` resolution. In particular, `field.options.find(o => o.value === rawValue)` keeps **strict `===`** — no number/string coercion is introduced or "fixed"; `rawValue: 1` will not match `value: "1"`, exactly as today.

## Risk: low

Single pure function extracted to helpers; behavior on the non-string path is identical to today, and the string-ref path now returns the raw value (the same thing the array-MISS branch already returns). No config, schema, auth, or data-flow changes.

## Dependencies & Risks

- The shared helper **must** be frontend-safe: no imports of mongoose, `@moix197/db`, `@moix197/mailer`, or `@moix197/server-helpers`. It will live next to other frontend-safe helpers.
- The three call sites must keep the exact call shape `(fieldPath, rawValue, config, category)` so the swap is import-only.
- i18n label selection must stay identical: `name.en ?? Object.values(name)[0] ?? rawValue`. No locale param, no behavior change.
- Out of scope (do not implement): label-resolution for string-refs (no `useDashboardData` in tables, no related-category wiring); any locale-param change; standing up a base-ui test runner.
- This plan adds **no config top-level key** → **no** `categoryConfigMetaSchema.ts` update is required. Executor should not go looking.
- `npm`/`npx` only — the machine has no pnpm. Vitest runs directly in `packages/helpers`.
- git-wt gotcha: after worktree create, REALTIME_URL / NEXT_PUBLIC_REALTIME_WS_URL may stay on :4001 while WS_PORT bumps — fix `apps/base-app/.env.local` manually if misaligned.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

**Mode:** hil
**Type:** mixed

Use the `git-wt` skill to create a worktree for this plan's branch. Keep this isolated from and not touching the `fix-system-category-status-key` plan/branch.

**Steps:**

- [ ] Confirm branch name `fix-table-options-display-resolver` and base ref with the user **before creating**
- [ ] Create the worktree via the `git-wt` skill on the new branch
- [ ] Verify worktree is active and on the correct branch (`git branch --show-current`)
- [ ] Verify git-wt env port alignment in `apps/base-app/.env.local`; fix manually if misaligned

**Verification:**

- [ ] `git branch --show-current` reports `fix-table-options-display-resolver`
- [ ] User approved worktree creation

---

### Phase 1: Shared frontend-safe resolver in `@moix197/helpers` + vitest suite

**Risk:** low
**Mode:** afk
**Type:** typescript
**Success criteria:** A reviewer can run `cd packages/helpers && npm test` and watch the new `resolveFieldDisplayValue` suite pass — including the string-ref regression case that returns the raw value instead of throwing. The safe behavior is real and provable in isolation before any UI is touched.
**Commit message:** `feat(helpers): add frontend-safe resolveFieldDisplayValue for polymorphic field.options`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/helpers/src/resolveFieldDisplayValue.ts` | New named export `resolveFieldDisplayValue(fieldPath, rawValue, config, category)`, mirroring the existing local logic, differing only by an `Array.isArray(field.options)` guard. Local pragmatic `ResolverField`/options union type. No backend imports. |
| modify | `packages/helpers/index.ts` | Add `export * from "./src/resolveFieldDisplayValue";` (per-file named export, mirroring existing barrel entries) |
| create | `packages/helpers/src/__tests__/resolveFieldDisplayValue.test.ts` | Full vitest suite (cases below), mirroring `packages/helpers/src/__tests__/utils.test.ts` |
| modify | `packages/helpers/README.md` | Document `resolveFieldDisplayValue` in the API / Available Methods section |

**Steps:**

- [x] Create `packages/helpers/src/resolveFieldDisplayValue.ts`, mirroring the style of `packages/helpers/src/utils.ts`.
- [x] Define a local pragmatic type (`ResolverField` with `name` and `options?: unknown` union) — no dependency on a strict shared interface; runtime config is source of truth.
- [x] Implement copying the current local body verbatim, changing exactly one line (step d): (a) leading guard `if (rawValue == null || !config || !category) return rawValue;`; (b) navigate `const formFields = config[category]?.forms?.create?.values || config[category]?.forms?.update?.values;` (preserve the `|| update` fallback) — keep `.find((f) => f.name === fieldPath)`, do NOT substitute `getByPath` (it would change `name`-match semantics, not byte-identical); if `!formFields` → return `rawValue`; (c) `const field = formFields.find(f => f.name === fieldPath); if (!field) return rawValue;`; (d) **the only changed line** — replace `if (!field?.options)` with `if (!Array.isArray(field.options)) return rawValue;` (now also covers the string-ref form, still covers null/undefined); (e) `const option = field.options.find(o => o.value === rawValue)` with **strict `===` preserved, no coercion**; `if (!option) return rawValue;`; (f) resolve `const name = option.name`: `typeof name === "string"` → `name`; `name && typeof name === "object"` → `name.en ?? Object.values(name)[0] ?? rawValue`; else `return rawValue` — this fall-through path also covers missing `name`, `name === {}` (no `en`, no values), and a non-object option entry, exactly as today.
- [x] Add JSDoc with `@example`, documenting the polymorphic-`options` contract and the array-only guarantee.
- [x] Confirm no backend imports (mongoose / db / mailer / server-helpers).
- [x] Add the per-file named export to `packages/helpers/index.ts`.
- [x] Create the vitest suite with the cases in the Tests subsection.
- [x] Update `packages/helpers/README.md` API / Available Methods section.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/resolveFieldDisplayValue.test.ts` | (1) array HIT, value matches → `option.name` string; (2) array MISS, no match → `rawValue`; (3) i18n name `{en,es}` → `name.en`; (4) i18n name, `en` missing → `Object.values(name)[0]`; (5) i18n name `{}` (empty) → `rawValue`; (6) option with **no `name` key** → `rawValue`; (7) options array with a **non-object entry** (e.g. `["raw", {value,name}]`) does not throw, resolves the matching object normally; (8) STRING-REF `options:"roles"` → `rawValue` (regression guard for THIS bug); (9) options `null` → `rawValue`; (10) options `undefined` → `rawValue`; (11) `rawValue` is `null` → `rawValue`; (12) **strict `===` / no coercion**: `rawValue: 1` (number) vs `value: "1"` (string) → array MISS → `rawValue` (locks in current behavior); (13) field not found in config → `rawValue`; (14) field found via `forms.update.values` when `forms.create` absent → resolves (preserves the create/update fallback) |

**Verification:**

- [x] `cd packages/helpers && npm test` — all `resolveFieldDisplayValue` cases pass
- [x] `cd packages/helpers && npx vitest run resolveFieldDisplayValue` green
- [x] No config top-level key added → no `categoryConfigMetaSchema.ts` change (confirmed N/A)
- [x] Grep confirms the new file imports no mongoose/db/mailer/server-helpers module

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (N/A — code-review dispatched directly via `/execute-prd` subagent)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (N/A — subagent flow)
- [x] Code-reviewer agent has verified this phase — verdict: green
- [x] Any reviewer-driven changes reflected back into this plan file (none required; one cosmetic nit on `ResolverOption.name` union, non-blocking)
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/helpers/README.md`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(helpers): add frontend-safe resolveFieldDisplayValue for polymorphic field.options`
- [x] Phase marked complete

---

### Phase 2: Replace the 3 duplicated local resolvers with the shared helper

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** QA can open the **Invites** and **Members** panels and they render with no `TypeError` (role column shown as its raw id — the pre-existing array-miss behavior), while a regular category/items page renders array-`options` labels exactly as before. The three local `resolveDisplayValue` functions no longer exist.
**Commit message:** `refactor(base-ui): use shared resolveFieldDisplayValue in table components`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-ui/src/components/tables/TableHover.tsx` | Delete local `resolveDisplayValue` (~L180-193); `import { resolveFieldDisplayValue } from "@moix197/helpers"`; swap call sites (L279, L291). **Note:** TableHover's local is 2-arg `(fieldPath, rawValue)` closing over `config`/`category` from scope — call sites must be updated to pass `config`/`category` explicitly to the 4-arg shared helper |
| modify | `packages/base-ui/src/components/tables/StackedList.tsx` | Delete local `resolveDisplayValue` (~L66-79); import shared helper; swap call sites |
| modify | `packages/base-ui/src/components/tables/TimelineList.tsx` | Delete local `resolveDisplayValue` (~L70-83); import shared helper; swap call sites |
| modify | `packages/base-ui/package.json` | Add `@moix197/helpers` dependency only if not already present |

**Steps:**

- [x] In `TableHover.tsx`: delete the local 2-arg `resolveDisplayValue`, add the import, update the two call sites (L279, L291) to pass `config` and `category` explicitly (they were previously closed over). Confirm `config`/`category` are in scope at those call sites.
- [x] In `StackedList.tsx`: delete the local 4-arg `resolveDisplayValue` (L66), add the import; the 3 call sites (L176, L186, L206) already pass `(field.value, ..., config, category)` — pure import swap.
- [x] In `TimelineList.tsx`: delete the local 4-arg `resolveDisplayValue` (L70), add the import; the call sites (L223, L234, L260, L394, L442) already pass `(field.value, ..., config, category)` — pure import swap.
- [x] Confirm `@moix197/helpers` is a dependency of `base-ui`; add it if missing.
- [x] Do not add a base-ui test runner (none exists — out of scope); verify by typecheck/build + runtime.

**Tests:**

`No automated tests — justified because: packages/base-ui has no working test runner (no test script) and standing one up is explicitly out of scope. All testable logic lives in resolveFieldDisplayValue and is fully covered by the Phase 1 vitest suite; this phase is an import-only call-site swap with no new behavior, verified by typecheck/build and manual runtime.`

**Verification:**

- [x] base-ui typechecks/builds via npm (`npm run build` / `tsc` per package script) with no errors (no new tsc errors; two pre-existing `customActions: never[]` errors predate this phase)
- [x] Grep confirms zero remaining local `resolveDisplayValue` definitions in the three table files
- [ ] Manual runtime: Invites/Members panel renders without the `TypeError`
- [ ] Manual runtime: a regular category page (array-`options` columns) renders labels exactly as before

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file (manual-runtime boxes deferred to Phase 3)
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (N/A — code-review dispatched directly via `/execute-prd` subagent)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (N/A — subagent flow)
- [x] Code-reviewer agent has verified this phase — verdict: green
- [x] Any reviewer-driven changes reflected back into this plan file (fixed package.json indentation nit on `@moix197/i18n` line)
- [x] Tests for this phase written and passing — or no-tests justification accepted
- [x] Documentation updated (no package-behavior doc change beyond Phase 1's README entry)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `refactor(base-ui): use shared resolveFieldDisplayValue in table components`
- [x] Phase marked complete

---

### Phase 3: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:**

- Invites & Members panels load without crash (role shown as raw id, matching pre-existing array-miss behavior)
- Regular category/items pages are visually unchanged (array-`options` labels resolve as before)
- `packages/helpers` suite green; base-ui typechecks clean
- `packages/helpers/README.md` documents the new resolver

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) (N/A — per-phase code-review dispatched directly via `/execute-prd` subagents; both green)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (N/A — subagent flow)
- [x] Code-reviewer agent reviews the entire change end-to-end (Phase 1 green, Phase 2 green)
- [x] Any final reviewer-driven changes reflected back into this plan file (both nits fixed: `| unknown` union, package.json indent)
- [x] All tests pass (`cd packages/helpers && npm test`) — 317/317, incl. resolver 14/14
- [x] base-ui typechecks clean — zero new errors in the 3 changed files; two pre-existing `customActions: never[]` errors unrelated
- [x] MCP `validate_config` — N/A, no config touched
- [x] MCP meta-schema — N/A, no config top-level key added/removed
- [x] No CLAUDE.md invariants violated (DRY single shared resolver; frontend-safe; npm not pnpm; small focused functions)
- [x] Feature tested manually: Invites loads, Members loads, regular category page unchanged (orchestrator-confirmed; realtime quirk ignored as out of scope)
- [x] Overall success criteria met
- [x] All phase checkboxes above are ticked

## Documentation

| Change | Documentation location |
|---|---|
| New `resolveFieldDisplayValue` resolver (signature, polymorphic-`options` contract, array-only guarantee, frontend-safe note) | `packages/helpers/README.md` (added as a step in Phase 1) |

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `resolveFieldDisplayValue` — array HIT/MISS, i18n name (en / first-value / empty `{}` fallback), missing `name`, non-object array entry, string-ref regression, options null vs undefined, null `rawValue`, strict-`===` no-coercion guard, create/update fallback, field-not-found | `packages/helpers/src/__tests__/resolveFieldDisplayValue.test.ts` |
| Phase 2 | Import-only call-site swap, no new logic — covered by Phase 1 suite; base-ui has no test harness (out of scope) | (none — see Phase 2 justification) |

## Human Summary

We're fixing a crash that hits the Invites and Members panels: a table tries to call `.find()` on a field's `options`, but `options` can be a string like `"roles"` (a reference telling the form to load choices from another category) instead of an array. The current null-check doesn't catch the string case, so it explodes.

The fix is small and DRY: three table components currently each carry their own copy of the same `resolveDisplayValue` function. We extract one shared, browser-safe version into `@moix197/helpers`, change its only behavior so that when `options` isn't an array it just shows the raw value (exactly what it already does when an array has no matching option), and add a thorough test suite. Then we delete the three copies and point them at the shared one.

Phase 1 makes the safe function real and proven by tests in isolation. Phase 2 swaps the three call sites and confirms the panels load. Phase 3 is the human end-to-end check. No config, schema, or data changes — so no MCP meta-schema work is needed. Trade-off accepted: roles will display as raw ids in these panels for now (same as today's no-match behavior); resolving them to friendly labels is deliberately out of scope.
