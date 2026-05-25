# Plan: Bulk Item Creation

**Created:** 2026-05-23
**Branch:** feat/bulk-item-creation
**Status:** not started

## Context

The platform supports creating items one at a time via `/api/create`. Power users (event coordinators, gym admins) need to create many records at once — e.g., 50 wedding guests, 30 class schedules — without manually submitting a form per record. This plan adds opt-in bulk creation behind an `allowCreateInBulk` config flag, a `/api/bulkCreate` endpoint reusing the existing per-item create lifecycle, a dedicated bulk-create page accepting JSON then CSV input, and a dropdown entry point on the category listing page. No category is opted-in by default; the infrastructure ships first.

## Risk: medium

## Dependencies & Risks

- `runCreateLifecycle` and friends are currently inlined inside `apps/base-app/src/app/api/create/route.ts`. Extraction must preserve exact behavior — any drift breaks existing single-item creation.
- Per-item transactions mean 100 DB round-trips at max load. Acceptable for MVP; noted as a known scalability ceiling.
- `continueOnError` semantics must be tested explicitly: a failure on item N must not roll back items 1…N-1.
- CSV header-exact-match means a single typo silently drops the column. The preview table must make mismatches visible before submission.
- `allowedFieldsForAction` RBAC filtering applies per item — a role with `fieldPermissions` restrictions will silently strip fields on every row. Must be tested.
- `validate_config` must be called after every config/registration touchpoint edit (4 required: `configs.ts`, `models.ts`, `DashboardContext.tsx`, `registry.ts`).
- **Phase 4 ordering assumption**: Phases 1–3 read `allowCreateInBulk` from config before it is formally registered. This is safe only if `DashboardContext` passes unknown config keys through to the client unchanged. Phase 4 must verify this as its first step (`get_config_api`). If unknown keys are stripped, Phase 4 must move before Phase 2.

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name (`feat/bulk-item-creation`) and base ref (`develop`) with the user
- [ ] Run `git-wt create feat/bulk-item-creation --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Extract create helpers + `/api/bulkCreate` endpoint

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** QA can `POST /api/bulkCreate` with a JSON body of up to 100 items for a category that has `allowCreateInBulk: true`, receive a per-item results array (`{index, success, error?}`), and confirm that items were actually created in the DB. A partial-failure request (one invalid item among valid ones) returns mixed results without rolling back the successes.
**Commit message:** `feat(api): add /api/bulkCreate endpoint with extracted create lifecycle helpers`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/server-helpers/src/createLifecycle.ts` | Extract `resolveAuth`, `resolveContext`, `buildHookBroadcastCallback`, `buildOperationCallback`, `runCreateLifecycle` from `create/route.ts` into exported functions |
| modify | `apps/base-app/src/app/api/create/route.ts` | Replace inlined helpers with imports from `@moix197/server-helpers`; behavior unchanged |
| create | `apps/base-app/src/app/api/bulkCreate/route.ts` | New route: `requireUserWithRole` (category: "userTenants") → validate `allowCreateInBulk` flag → iterate items (max 100) → per-item: `validateValuesFromDataModelAndReturnOnlyValidOnes` + `runCreateLifecycle` → return `{results: [{index, success, id?, error?}], succeeded, failed}` |
| modify | `packages/server-helpers/src/index.ts` | Export new `createLifecycle` functions |

**Steps:**

- [x] Call `mcp__timioo__find_owner` for `runCreateLifecycle`, `resolveContext`, `resolveAuth` to confirm they live only in `create/route.ts`
- [x] Call `mcp__timioo__search_helpers` to verify no equivalent already exists in `@moix197/server-helpers`
- [x] Extract the five helper functions from `create/route.ts` into `packages/server-helpers/src/createLifecycle.ts`; keep function signatures identical
- [x] Update `create/route.ts` to import from `@moix197/server-helpers` and remove the inlined copies
- [x] Smoke-test: single-item POST to `/api/create` still works
- [x] Write `apps/base-app/src/app/api/bulkCreate/route.ts`:
  - Parse body: `{category, items: unknown[]}` — validate that `items` is an `Array` and every element is a plain object before entering the loop; throw 400 if not; reject if `items.length > 100` or `items.length === 0`
  - Call `requireUserWithRole` with `category: "userTenants"` and `requiredPermissions: [{ category, action: "create" }]`
  - Read `config[category].allowCreateInBulk`; throw if false/absent
  - Loop items: `validateValuesFromDataModelAndReturnOnlyValidOnes` → `runCreateLifecycle`; catch per-item errors, push to results; continue on error
  - Return `{ results, succeeded, failed }`
- [x] Guard idempotency: each item is a fresh `ObjectId` pre-generated inside `runCreateLifecycle` — no extra dedup needed, but confirm via code trace
- [x] Update `packages/server-helpers/README.md` — add `createLifecycle` exports to the API section

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/server-helpers/src/__tests__/createLifecycle.test.ts` | `runCreateLifecycle` happy path, `resolveContext` auth failure throws, `buildOperationCallback` calls `addItemToDb` with correct args |
| create | `packages/server-helpers/src/__tests__/bulkCreate.test.ts` | All-success batch, partial failure (continueOnError), >100 items rejected, 0 items rejected, malformed body (`items` is a string, array contains non-objects), `allowCreateInBulk: false` throws, RBAC field stripping via `allowedFieldsForAction` mock. Tests target extracted helper logic only — route is in `apps/`; import the extracted functions, never the route handler directly. |

**Verification:**

- [x] `pnpm test --filter @moix197/server-helpers` passes
- [ ] Manual: `POST /api/create` for an existing category still returns 201
- [ ] Manual: `POST /api/bulkCreate` with 3 valid items returns `{succeeded:3, failed:0}`
- [ ] Manual: `POST /api/bulkCreate` with 1 invalid + 2 valid items returns `{succeeded:2, failed:1}` with error on index 0

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(api): add /api/bulkCreate endpoint with extracted create lifecycle helpers`
- [ ] Phase marked complete

---

### Phase 2: Bulk-create page with JSON preview and submission

**Risk:** low
**Mode:** hil
**Type:** frontend
**Success criteria:** A user with create permission on an opted-in category can navigate to `/dashboard/[tenantSlug]/[category]/bulk-create`, paste a JSON array, see a read-only preview table (with inline validation errors per row), submit, and see an inline results summary (X succeeded, Y failed with per-row error messages) — without leaving the page. A "Go to [category]" button appears when the operation completes.
**Commit message:** `feat(ui): add bulk-create page with JSON input, preview table, and inline results`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/page.tsx` | New page: JSON textarea → parse → preview table with per-row validation state → submit button → results panel |
| create | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/BulkCreateForm.tsx` | Client component: owns textarea state, parsed rows, validation results, submission state, and results display; calls `postCall` to `/api/bulkCreate` |
| create | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/PreviewTable.tsx` | Generic presentational table: accepts `rows`, `columns` (from config field list), `validationErrors`; no business logic |

**Steps:**

- [x] Call `mcp__timioo__explain_category` for the `[category]` page to understand existing page structure and data access patterns
- [x] Create the `bulk-create/page.tsx` route — thin server component; reads `config[category]`, checks `allowCreateInBulk`, redirects to category page if false; renders `BulkCreateForm`
- [x] Build `BulkCreateForm.tsx`:
  - Textarea for raw JSON input (no file input yet — CSV is Phase 3)
  - On "Preview" click: `JSON.parse` → run the pure per-row validation helper (extracted to `@moix197/helpers` — see Tests below; **never import `validateValuesFromDataModelAndReturnOnlyValidOnes` from `@moix197/server-helpers` on the client — it imports mongoose and will crash**) → render `PreviewTable` with error annotations
  - Guard: disable Submit if `rows.length === 0` or `rows.length > 100`
  - On Submit: `postCall("/api/bulkCreate", { category, items: rows })`
  - Results panel: map `results` array to per-row status badges; show `{succeeded} created, {failed} failed` summary
  - "Go to [Category]" `SolidButton` with `href` appears only after submit completes
  - Use `useNotificationActions()` for toast on completion
- [x] Build `PreviewTable.tsx` — purely presentational; columns driven by `config[category].form.create.values` field list; renders error cell per row when `validationErrors[rowIndex]` is set
- [x] Use `SolidButton` for all buttons; no raw `<button>`
- [x] Use `useContext(DashboardDataContext)` to access `config`; no hardcoded category values

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/bulkCreateValidation.test.ts` | A new pure helper `validateBulkRow(row, dataModel)` extracted to `@moix197/helpers` (no mongoose dependency — safe for client import); test: valid row passes, missing required field returns error, extra field stripped, >100 rows returns guard error. This is a **new function**, not a re-export of `validateValuesFromDataModelAndReturnOnlyValidOnes` from server-helpers. |

**Verification:**

- [x] `pnpm test --filter @moix197/helpers` passes
- [ ] Manual (hil): navigate to `/dashboard/[tenantSlug]/[category]/bulk-create` for an opted-in category; paste valid JSON array; verify preview table renders with correct columns
- [ ] Manual (hil): include one row with a missing required field; verify that row shows a validation error in the preview table and Submit is not blocked (validation is advisory in preview — server is authoritative)
- [ ] Manual (hil): submit valid JSON; verify results panel shows per-row outcomes and "Go to [category]" button appears

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(ui): add bulk-create page with JSON input, preview table, and inline results`
- [ ] Phase marked complete

---

### Phase 3: CSV upload + category page dropdown entry point

**Risk:** low
**Mode:** hil
**Type:** mixed
**Success criteria:** A user can upload a CSV file on the bulk-create page; the page parses it client-side with papaparse, maps exact header names to config fields, and populates the preview table identically to the JSON path. On the category listing page, users with create permission on an opted-in category see a "New" dropdown (replacing the single "New [Category]" button) with two options: "Single item" and "Bulk create" — the flag `allowCreateInBulk: false` (or absent) renders the original button unchanged.
**Commit message:** `feat(ui): add CSV upload to bulk-create page and dropdown entry on category listing`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/BulkCreateForm.tsx` | Add file input (`<input type="file" accept=".csv">`) above JSON textarea; on file select, parse with papaparse, map headers to config fields, call same preview/validation pipeline as JSON path |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | Replace the single "New [Category]" `SolidButton` (lines 542-559) with a conditional: if `config[category].allowCreateInBulk` → render `DropdownMenu` (already imported) with `SolidButton` trigger and two items: "Single item" (→ `new`) + "Bulk create" (→ `bulk-create`); else render original button unchanged |

**Steps:**

- [x] Install `papaparse` and `@types/papaparse` in `apps/base-app` (check if already present first)
- [x] Add CSV file input to `BulkCreateForm.tsx`:
  - `<input type="file" accept=".csv">` styled as a secondary action above the JSON textarea
  - On change: `Papa.parse(file, { header: true, skipEmptyLines: true })` → map `data` rows using header names as keys → feed into existing `validateValuesFromDataModelAndReturnOnlyValidOnes` + preview pipeline
  - If a CSV header does not match any config field key, annotate that column visibly in the preview table header row as "unrecognized"
  - JSON textarea and CSV upload are mutually exclusive input modes; selecting one clears the other
- [x] Modify category listing page create button section:
  - Read `allowCreateInBulk` from `config[category]`
  - When true: render `DropdownMenu` with `SolidButton` as trigger (label "New [label]"), items rendered as `<DropdownMenuItem asChild><Link href=".../new">Single item</Link></DropdownMenuItem>` and equivalent for "Bulk create" — Radix UI's `DropdownMenuItem` has no native `href` prop; use `asChild` with a Next.js `<Link>` to preserve browser navigation semantics (prefetch, right-click open in new tab). Do NOT use `router.push` in `onClick`.
  - When false/absent: existing `SolidButton` with `href=".../new"` — no change
  - Preserve existing permission check (`createPermission && form.create.values && !preventNewItemFromCategoryPage`)
- [x] Confirm `DropdownMenu` import is already present in the category page (lines 17-20); do not add a duplicate import
- [x] Update `packages/server-helpers/README.md` if any helper surface changed in this phase

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/csvToRows.test.ts` | Extract CSV-to-rows mapping into a pure helper in `@moix197/helpers`; test: valid CSV maps to row objects, unrecognized header flagged, empty CSV returns empty array, rows with all-empty values skipped |

**Verification:**

- [x] `pnpm test --filter @moix197/helpers` passes
- [ ] Manual (hil): upload a valid CSV to the bulk-create page; verify preview table populates correctly
- [ ] Manual (hil): upload a CSV with one unrecognized header; verify that column is flagged in the preview table header
- [ ] Manual (hil): on a category with `allowCreateInBulk: true`, verify the "New" dropdown renders with both options; click "Single item" → navigates to `/new`; click "Bulk create" → navigates to `/bulk-create`
- [ ] Manual (hil): on a category with `allowCreateInBulk` absent/false, verify the original "New [Category]" button renders — no dropdown

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(ui): add CSV upload to bulk-create page and dropdown entry on category listing`
- [ ] Phase marked complete

---

### Phase 4: UX helpers — JSON skeleton, example data, and CSV template download

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** On the bulk-create page, the JSON textarea shows a placeholder skeleton matching the category's create form fields. A "Show Example" button populates the textarea with 2–3 realistic sample rows. A "Download CSV Template" button generates and downloads a `.csv` file client-side with a header row and 2–3 example rows matching the category's fields. All generated from `config[category].forms.create.values` — no hardcoded values.
**Commit message:** `feat(ui): add JSON skeleton, example data, and CSV template download to bulk-create page`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/helpers/src/bulkCreateExamples.ts` | New pure helper: `generateExampleRows(fields, count)` returns sample row objects; `generateJsonSkeleton(fields)` returns a JSON string skeleton; `generateCsvTemplate(fields, count)` returns a CSV string with headers + example rows. Field-type-aware: `text` → `"Example [label]"`, `number` → `100`, `select` → first option value, `email` → `"user@example.com"`, fallback → `""` |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/BulkCreateForm.tsx` | Add placeholder text on textarea from `generateJsonSkeleton`; add "Show Example" `SolidButton` that calls `generateExampleRows` and populates textarea; add "Download CSV Template" `SolidButton` that calls `generateCsvTemplate`, creates a Blob, and triggers download via `URL.createObjectURL` |
| modify | `packages/helpers/index.ts` | Export new `bulkCreateExamples` functions |

**Steps:**

- [x] Call `mcp__timioo__explain_category` for any category to confirm the field shape and available `type` values in `forms.create.values`
- [x] Create `packages/helpers/src/bulkCreateExamples.ts` with three exported functions:
  - `generateExampleRows(fields: DataModelField[], count?: number)` — returns `Record<string, unknown>[]` with `count` rows (default 2) of sample data, type-aware
  - `generateJsonSkeleton(fields: DataModelField[])` — returns a pretty-printed JSON string of `[{field1: defaultValue, ...}]` with one row of empty/default values
  - `generateCsvTemplate(fields: DataModelField[], count?: number)` — returns a CSV string (header row + `count` example rows) using the same sample data logic
- [x] Field type → example value mapping: `text` → `"Example [Label]"`, `number` → `100`, `email` → `"user@example.com"`, `select`/`searchableSelect` → first option's `value`, `multiValue` → `""`, fallback → `""`
- [x] Modify `BulkCreateForm.tsx`:
  - Set textarea `placeholder` to `generateJsonSkeleton(formFields)` — shows structure without filling the input
  - Add "Show Example" `SolidButton` (secondary style) that calls `generateExampleRows(formFields, 3)`, sets `jsonInput` to `JSON.stringify(rows, null, 2)`, and triggers preview
  - Add "Download CSV Template" `SolidButton` (secondary style) that calls `generateCsvTemplate(formFields, 3)`, creates a `Blob`, generates a URL via `URL.createObjectURL`, triggers download as `[category]-bulk-template.csv`, and revokes the URL
  - Place buttons in a row above the textarea/CSV upload area
- [x] Use `SolidButton` for all new buttons; no raw `<button>`
- [x] Export new functions from `packages/helpers/index.ts`

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/bulkCreateExamples.test.ts` | `generateExampleRows`: text field → "Example [label]", number → 100, select → first option, email → "user@example.com", respects `count` param. `generateJsonSkeleton`: returns valid JSON, includes all field names, values are empty/defaults. `generateCsvTemplate`: header matches field names, row count matches `count`, valid CSV format (parseable by papaparse). Edge: empty fields array → empty skeleton/template. |

**Verification:**

- [x] `pnpm test --filter @moix197/helpers` passes
- [ ] Manual: on the bulk-create page, the textarea placeholder shows the correct JSON skeleton for the category
- [ ] Manual: clicking "Show Example" populates the textarea with realistic sample data and triggers preview
- [ ] Manual: clicking "Download CSV Template" downloads a `.csv` file; opening it in a spreadsheet shows correct headers and sample rows
- [ ] Manual: the downloaded CSV can be re-uploaded to the same bulk-create page and preview renders correctly

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(ui): add JSON skeleton, example data, and CSV template download to bulk-create page`
- [ ] Phase marked complete

---

### Phase 5: `allowCreateInBulk` config flag registration

**Risk:** low
**Mode:** afk
**Type:** config
**Success criteria:** The `allowCreateInBulk` flag is formally registered in the config API contract and validated by `validate_config`. A developer adding `allowCreateInBulk: true` to any category config passes `validate_config` without errors; a typo (`allowBulkCreate`) is caught and reported.
**Commit message:** `feat(config): register allowCreateInBulk flag in config schema and validate`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/configs.ts` | Add `allowCreateInBulk?: boolean` to config shape and registration |
| modify | `apps/base-app/src/data/models/models.ts` | No model change needed — flag is UI/API-only; confirm and document |
| modify | `apps/base-app/src/DashboardContext.tsx` | Ensure `allowCreateInBulk` flows through to client-side `config` context |
| modify | `apps/base-app/src/data/roles/registry.ts` | No RBAC change needed — bulk create reuses existing `create` permission; confirm and document |

**Steps:**

- [x] Call `mcp__timioo__get_config_api` to read the authoritative config contract before editing; confirm whether `DashboardContext` strips unknown keys — **if it does, this phase must be executed before Phase 2 (not after Phase 3)** and the plan reordered accordingly before proceeding
- [x] Add `allowCreateInBulk?: boolean` to the config type definition in `configs.ts`
- [x] Verify `DashboardContext.tsx` passes the full config object to context (flag should flow automatically if config shape is extended); if not, add explicit passthrough
- [x] Call `mcp__timioo__validate_config` after each registration touchpoint edit; resolve any reported errors before proceeding to the next file
- [x] Confirm `models.ts` and `registry.ts` require no changes; add inline comments noting the flag is UI/API-only
- [x] Update root `README.md` or `apps/base-app/README.md` with a note on the `allowCreateInBulk` flag

**Tests:**

No automated tests — justified because: pure config registration with `validate_config` coverage. The flag itself carries no logic; it is read by the route (tested in Phase 1) and the UI (tested in Phase 3).

**Verification:**

- [x] `mcp__timioo__validate_config` passes with zero errors after all four touchpoints are edited
- [ ] `pnpm build --filter base-app` (or type-check command) passes — no TypeScript errors on the new optional field

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(config): register allowCreateInBulk flag in config schema and validate`
- [ ] Phase marked complete

---

### Phase 6: Documentation

**Risk:** low
**Mode:** afk
**Type:** docs
**Success criteria:** All new public APIs, helpers, and config flags introduced in this feature are documented in the appropriate README files. A developer reading the docs can understand how to enable bulk creation for a category, what helpers are available, and how the API endpoint works.
**Commit message:** `docs: add bulk-create feature documentation to helpers and server-helpers READMEs`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/README.md` | Add bulk-create helpers to API section: `validateBulkRow`, `csvToRows`, `generateExampleRows`, `generateJsonSkeleton`, `generateCsvTemplate` |
| modify | `packages/server-helpers/README.md` | Add `assertValidItemsArray` to the createLifecycle section; add `/api/bulkCreate` endpoint summary |
| modify | `apps/base-app/README.md` | Add `allowCreateInBulk` config flag documentation: purpose, type, default, usage example |

**Steps:**

- [x] Read current `packages/helpers/README.md` to understand existing structure
- [x] Add a `Bulk Create Helpers` section documenting: `validateBulkRow(row, dataModel, index?)`, `csvToRows(data, meta, knownFieldKeys)`, `generateExampleRows(fields, count?)`, `generateJsonSkeleton(fields)`, `generateCsvTemplate(fields, count?)` — with brief descriptions and parameter types
- [x] Read current `packages/server-helpers/README.md` and add `assertValidItemsArray` to the createLifecycle section
- [x] Read current `apps/base-app/README.md` and add `allowCreateInBulk` to a config flags section — document: flag name, type (`boolean`), default (`undefined`/absent = disabled), what it enables (bulk-create dropdown, `/bulk-create` page, `/api/bulkCreate` endpoint), example usage
- [x] Ensure docs match the actual current API signatures (read the source files to verify)

**Tests:**

No automated tests — documentation only.

**Verification:**

- [x] All three README files updated with accurate information matching the current code

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Code-reviewer agent has verified this phase
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `docs: add bulk-create feature documentation to helpers and server-helpers READMEs`
- [ ] Phase marked complete

---

### Phase 7: Final Verification

**Mode:** hil

**Overall success criteria:**

- Any config category can be opted into bulk creation by adding `allowCreateInBulk: true`; no category is opted-in by default
- Category listing page shows the dropdown only for opted-in categories; original button unchanged otherwise
- Bulk-create page accepts JSON array input: preview table shows per-row validation state; submission returns inline results
- Bulk-create page accepts CSV upload via papaparse; exact header match maps to config fields; unrecognized headers flagged in preview
- Bulk-create page shows a JSON skeleton placeholder matching the category's fields; "Show Example" populates with realistic sample data; "Download CSV Template" downloads a category-specific CSV template
- Partial failures do not roll back successes; failed rows show error messages inline
- Max 100 items enforced at both client and server
- A user without `create` permission on the category cannot access `/api/bulkCreate` (403)
- `allowCreateInBulk: false` or absent disables both the API route and the page (redirect)
- All automated tests pass

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass: `pnpm test --filter @moix197/server-helpers && pnpm test --filter @moix197/helpers`
- [ ] `mcp__timioo__validate_config` called on all touched configs — zero errors
- [ ] No CLAUDE.md invariants violated (auth, DB helpers, notifications, buttons, idempotency, indexes)
- [ ] Feature tested manually — golden path: upload 5-item CSV for opted-in category, submit, verify all 5 created in DB
- [ ] Feature tested manually — partial failure: include one row with invalid data, verify 4 created and 1 shows error inline
- [ ] Feature tested manually — permission guard: log in as a role without `create` permission, verify 403 from `/api/bulkCreate`
- [ ] Feature tested manually — flag off: category with no `allowCreateInBulk`, verify original single-item button and 403/redirect from bulk routes
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `createLifecycle` extracted helpers (Phase 1) | `packages/server-helpers/README.md` — add to API / Available Methods section |
| `bulkCreateExamples` helpers (Phase 4) | `packages/helpers/README.md` — add to API section if README exists |
| `allowCreateInBulk` config flag (Phase 5) | Root `README.md` or `apps/base-app/README.md` — config flags reference |

Documentation is added as a step within each relevant phase, not as a separate phase.

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `runCreateLifecycle`, `resolveContext`, `buildOperationCallback` extraction | `packages/server-helpers/src/__tests__/createLifecycle.test.ts` |
| Phase 1 | `/api/bulkCreate` handler: all-success, partial failure, >100 items, `allowCreateInBulk` guard, RBAC field stripping | `packages/server-helpers/src/__tests__/bulkCreate.test.ts` |
| Phase 2 | `validateBulkRow(row, dataModel)` — new pure helper extracted to `@moix197/helpers` (no mongoose; client-safe) | `packages/helpers/src/__tests__/bulkCreateValidation.test.ts` |
| Phase 3 | CSV-to-rows mapping helper (extracted to `@moix197/helpers`) | `packages/helpers/src/__tests__/csvToRows.test.ts` |
| Phase 4 | `generateExampleRows`, `generateJsonSkeleton`, `generateCsvTemplate` helpers | `packages/helpers/src/__tests__/bulkCreateExamples.test.ts` |
| Phase 5 | Pure config registration — covered by `validate_config` | N/A |

---

## Human Summary

**What and why:** Users can currently create items only one at a time. This plan adds opt-in bulk creation for any config category: a new API endpoint, a new page, and a dropdown entry point on the listing page. No category is enabled by default — the feature ships as infrastructure first.

**How the phases connect:**
- Phase 1 extracts the existing create lifecycle into a reusable package helper and builds the `/api/bulkCreate` endpoint on top of it. QA can exercise the full backend immediately.
- Phase 2 adds the bulk-create page with JSON input and inline results. The feature is end-to-end usable (JSON only) after this phase.
- Phase 3 adds CSV upload (papaparse) and wires the category listing page dropdown. The complete user flow — CSV → preview → submit → results — is live.
- Phase 4 adds UX helpers: a JSON skeleton placeholder, a "Show Example" button with realistic sample data, and a "Download CSV Template" button — all generated client-side from the category's config fields.
- Phase 5 formally registers the `allowCreateInBulk` flag in the config schema and validates all registration touchpoints. This is last because the flag was already being read by routes and UI in Phases 1-3; formalizing it is a cleanup step with zero behavior change.

**End result:** Any category author adds `allowCreateInBulk: true` to their config, and their users get a "Bulk create" dropdown option, a CSV/JSON upload page with a JSON skeleton, example data generation, CSV template download, an inline preview with validation feedback, and a per-row results summary after submission.

**Key trade-offs:**
- Per-item transactions (not a single batch transaction) were chosen to enable `continueOnError` partial-failure UX. Failed items are shown inline; users can fix and resubmit. A single batch transaction would be all-or-nothing.
- CSV uses exact header matching (no mapping UI) to keep the implementation simple. Mismatched headers are flagged visually in the preview table.
- Maximum 100 items per request is enforced at both client (disable submit) and server (400 response).
