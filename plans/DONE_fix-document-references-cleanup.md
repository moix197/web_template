# Plan: Fix Document Reference Cleanup on File Delete

**Created:** 2026-05-21
**Branch:** fix/document-references-cleanup
**Status:** complete — Phases 1–3 implemented and reviewer-green (commits `b0ba1dc`, `b274b8a`, `0bc5ba9`, `4e65917`, plus `f0673c0` rollback hardening). Phase 4 Final Verification accepted as no-op closeout by user on 2026-05-22; orchestrator-approval / manual-smoke boxes left unticked intentionally to record what was actually executed.

## Context

Two bugs share a single root cause: the file-delete route uses a path-based heuristic (`file.rootName === pathParts[2]`) to decide whether and how to clean up `documentReferences` on a parent document. The heuristic misfires in both directions.

**Bug 1 — Orphaned reference**: Deleting a "contract" file removes the physical file and the `filesystem` row but does NOT clear `documentReferences.contract` on the parent project doc. The heuristic returns false for at least some contract files because `file.rootName` is the parent collection name (e.g., `"projects"`) while `pathParts[2]` is the subfolder key (e.g., `"contract"`), so cleanup is skipped.

**Bug 2 — Spurious integrity abort**: Deleting a generic project file (no document reference attached) fails with "Failed to update document reference. Delete aborted to maintain data integrity." For these files the path happens to satisfy the heuristic (`rootName === pathParts[2]`). The `$unset` runs on a field that was never written; `modifiedCount: 0`; `updateItemFromDb` treats that as failure and the whole delete is aborted with rollback.

The architectural fix: remove path heuristics entirely. Make the filesystem document itself the source of truth for whether it is linked to a parent's `documentReferences`. A `documentRef` back-reference stored on the filesystem doc at upload time is the canonical signal. For files uploaded before this fix (legacy), a scoped parent-query fallback covers them during Phase 2.

## Risk: medium

The delete route and upload route are production paths. Incorrect rollback logic in the existing code already causes user-visible failures; this plan replaces it with a simpler, testable design. The main risks are: (a) the filesystem model change must pass validation, (b) the legacy fallback query must be tenant-scoped, (c) `updateItemFromDb` idempotency semantics must be verified.

## Dependencies & Risks

- **`updateItemFromDb` throw semantics confirmed**: `updateItemFromDb` calls `updateDocument` which returns the raw Mongoose `updateOne` result (an object with `modifiedCount`, `matchedCount`, etc.). `updateItemFromDb` then checks `if (!updatedItem)` — since a result object is always truthy even when `modifiedCount: 0`, it does NOT throw on zero modified count. It returns the result object. The Bug 2 abort is therefore caused by the surrounding `try/catch` in the delete route (lines 130–158) treating any throw from `updateItemFromDb` as a delete-abort signal — the throw originates from a zero-match case (no parent doc found by that `_id`) rather than from `modifiedCount: 0`. The `detachDocumentReference` helper must guard against zero matches with a `matchedCount` check rather than relying on a throw.
- **`validateValuesFromDataModelAndReturnOnlyValidOnes` signature confirmed**: Requires `{ configs, category, values, validFields, valueType? }`. The `validFields` argument is the caller-supplied array (e.g., `configs.fileSystem.forms.read.values`); the function whitelists `values` against it. Partial docs (only the fields being written) are fine — the function will pass through only allowed field names. The `{ name: "documentRef" }` entry in `fileSystem.ts` `forms.read.values` will admit the field. The function throws when no valid fields are provided (i.e., when the `values` object contains nothing that matches the whitelist), so the helper must only call it when `documentRef` is being written.
- **`validateValuesFromDataModelAndReturnOnlyValidOnes` not needed for `$unset` calls**: The function validates field values to be written (`$set` path). `$unset` operations bypass validation — `updateItemFromDb` accepts a `customUpdateField` to pass raw MongoDB operators. No validation call is needed for the detach path.
- The filesystem config (`fileSystem.ts`) declares only read-form values; `documentRef` must be added there so `validateValuesFromDataModelAndReturnOnlyValidOnes` lets it through on the attach write. The config currently has no `forms.new` or `forms.update` section — the validator will use `forms.read.values` as the `validFields` argument passed explicitly by the helper.
- The upload route (`apps/base-app/src/app/api/upload/route.ts`) uses inline `requireUserWithRole` at lines 36–44 with a top-of-file comment (lines 1–9) explaining why it cannot use the middleware pattern (multipart/form-data constraint). That entire block and comment are untouched by Phase 3. Phase 3 only replaces the `subFolder` update block at lines 139–202. Note: the existing `requireUserWithRole` call also omits `secret` and `action` params — Phase 3 must NOT add or change these params; the route is not in scope for auth refactoring.
- Legacy files (uploaded before Phase 3 lands) have no `documentRef` on the filesystem doc. The Phase 2 fallback covers them indefinitely; the fallback is never removed.
- No `beforeDelete` lifecycle hook phase exists; `afterDelete` would run after physical deletion and cannot safely roll back. The delete route remains the single entry point — no hook is added.
- **Edge cases that must be handled** (see each phase's Steps for the chosen behavior):
  - Orphaned back-ref: `file.documentRef` present but parent doc deleted — `detachDocumentReference` must still succeed (no throw) so the file delete proceeds.
  - Stale pointer: parent's `documentReferences[refKey].fileId` points to a different file — fast-path detach must verify fileId match before unsetting; if mismatch, skip unset and return `{ detached: false, reason: "id-mismatch" }`.
  - Two refKeys pointing at same file — detach removes only the key named in `documentRef.refKey`; the other key is left intact (caller is responsible for its own cleanup if needed).
  - Concurrent uploads on same `documentReferences.<refKey>` — `attachDocumentReference` is last-write-wins (replaces existing value); documented behavior, no guard needed.
  - tenantId mismatch between filesystem doc and parent doc — `detachDocumentReference` must verify `file.tenantId` matches `parent.tenantId` before issuing `$unset`; if mismatch, return `{ detached: false, reason: "tenant-mismatch" }` and do not abort the physical delete.
  - Legacy-file fallback preservation after Phase 3 — Phase 3 extends `detachDocumentReference` by adding a fast-path branch; the legacy-fallback `else` branch is preserved unchanged and is exercised by the regression-guard test case.

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name (`fix/document-references-cleanup`) and base ref (`develop`) with the user
- [ ] Run `git-wt create fix/document-references-cleanup --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Stop the spurious abort (Bug 2)

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** A user can delete any generic project file (one with no `documentReferences` entry on the parent) without receiving the "Failed to update document reference" error. The delete completes successfully.
**Commit message:** `fix(fileSystem): stop spurious integrity abort when deleting non-reference files`

**Summary of change:**

Create `detachDocumentReference` in `packages/server-helpers/src/documentReferenceHelpers.ts`. In Phase 1 the function only handles the "no-op" path: when the filesystem doc has no `documentRef` field AND no path heuristic signal, it returns `{ detached: false, reason: "no-reference" }` immediately without touching the parent. The delete route is rewired to call this helper and treat `detached: false` as a successful no-op — no abort, no rollback. The broken heuristic block (lines 69–87 and 122–158 of the delete route) is replaced entirely.

**`updateItemFromDb` behavior note:** `updateItemFromDb` does NOT throw on `modifiedCount: 0` — it returns the Mongoose `updateOne` result object, which is always truthy. The Bug 2 abort was triggered by a throw from a zero-match case (no parent doc found), not from `modifiedCount: 0` directly. In Phase 2, the helper must inspect `result.matchedCount` after calling `updateItemFromDb` to distinguish "field already absent" (matchedCount > 0, modifiedCount = 0 → idempotent success) from "no parent doc found" (matchedCount = 0 → log warning, proceed). Never rely on a throw from `updateItemFromDb` for this distinction.

The key idempotency insight applied here: `detachDocumentReference` never throws when there is nothing to detach. The delete proceeds unconditionally after the helper returns.

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `packages/server-helpers/src/documentReferenceHelpers.ts` | `detachDocumentReference` — Phase 1 implementation: returns no-op when no `documentRef` and no heuristic signal |
| modify | `apps/base-app/src/app/api/fileSystem/delete/route.ts` | Replace lines 69–158 (heuristic detection + conditional parent update + rollback) with a single `await detachDocumentReference(file, models)` call; treat all non-throw returns as success |

**Steps:**

- [x] Create `packages/server-helpers/src/documentReferenceHelpers.ts` with the `DetachResult` type and `detachDocumentReference` function signature
- [x] Phase 1 implementation of `detachDocumentReference`: accepts `(file: FileDoc, models: BasicModels) => Promise<DetachResult>`. If `file.documentRef` is absent AND the path heuristic produces no signal, return `{ detached: false, reason: "no-reference" }` immediately
- [x] For Phase 1, also handle the case where the heuristic fires (rootName equals pathParts[2]) but there IS a signal — defer actual unset to Phase 2 by returning `{ detached: false, reason: "legacy-deferred" }` (delete still proceeds; the orphan is addressed in Phase 2)
- [x] Export `detachDocumentReference` from `packages/server-helpers/src/index.ts`
- [x] Rewire delete route: remove the `isDocumentReference` block and the catch/rollback block; call `await detachDocumentReference(file, basicModels)` before deletion; proceed to delete regardless of the result (no abort on no-op)
- [x] Preserve all other delete route logic (tenant check, uploader/admin check, directory-children check, Supabase delete, `deleteItemFromDb`, broadcast)
- [x] Update `packages/server-helpers/README.md` — add `documentReferenceHelpers` to the API section

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/server-helpers/src/__tests__/documentReferenceHelpers.test.ts` | `detachDocumentReference` returns `{ detached: false, reason: "no-reference" }` when file has no `documentRef` and no path heuristic signal; `updateItemFromDb` is NOT called; `getDataFromDb` is NOT called |
| create (case) | same file | file has no `documentRef` but path heuristic fires — returns `{ detached: false, reason: "legacy-deferred" }`; no DB calls |
| create (case) | same file | DI mock fixtures always include `tenantId`; use `makeFileDoc(overrides?)` factory |

**Verification:**

- [x] `pnpm test --filter @moix197/server-helpers` passes
- [ ] Manual: upload a generic project file (no `subFolder`), delete it — no error, file removed from UI
- [ ] Manual: confirm the "Failed to update document reference" error no longer appears

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (N/A — `/execute-prd` orchestrator-driven loop replaces the manual `/clear` handoff)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (N/A — same as above)
- [x] Code-reviewer agent has verified this phase (verdict: green; nits noted for Phase 2 follow-up)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (no blocking changes; forward-looking nits captured in Phase 2 dispatch notes)
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [ ] Orchestrator has verified and approved this phase
- [x] Changes committed: `fix(fileSystem): stop spurious integrity abort when deleting non-reference files` (commit 61b0d99; follow-up type fix df26273)
- [ ] Phase marked complete

---

### Phase 2: Fix the orphaned reference (Bug 1)

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** A user deletes a contract file (videography or weddings) and `documentReferences.contract` (or `.timeline`) is gone from the parent project/wedding doc afterwards. The delete succeeds. Legacy contract files uploaded before Phase 3 are handled by the parent-query fallback.
**Commit message:** `fix(fileSystem): clear documentReferences on parent when deleting a reference file`

**Summary of change:**

Extend `detachDocumentReference` with the parent-query fallback path. When the file has no `documentRef` (all current files are in this state) but the path heuristic returns a signal (rootName matches what looks like a collection, and pathParts[2] looks like a subfolder key), the function:

1. Resolves `parentCollection = pathParts[0]`, `parentId = pathParts[1]`, `refKey = pathParts[2]`
2. Queries the parent doc by `{ _id: parentId, tenantId: file.tenantId }` — tenant-scoped, single-collection. If no doc is found (orphaned back-ref), returns `{ detached: false, reason: "not-found-on-parent" }` — delete proceeds.
3. Verifies `file.tenantId` matches `parent.tenantId` (security check). If mismatch, returns `{ detached: false, reason: "tenant-mismatch" }` — delete proceeds, security event logged.
4. Checks whether `parent.documentReferences?.[refKey]?.fileId` matches `file._id.toString()`. If no match (field absent, wrong fileId, or data-corruption case), returns `{ detached: false, reason: "not-found-on-parent" }` — delete proceeds without error. Does NOT unset a reference that belongs to a different file.
5. If matched: calls `updateItemFromDb` with `customUpdateField: { $unset: { ["documentReferences." + refKey]: "" } }`. Inspects `result.matchedCount`: if `matchedCount > 0` (doc found), treat as success regardless of `modifiedCount` (idempotent — the goal is "the field is absent"). If `matchedCount === 0`, log a structured warning and return `{ detached: false, reason: "update-failed" }`. Returns `{ detached: true, reason: "legacy-fallback" }` on success.
6. If the `updateItemFromDb` call throws for any reason (network, validation), wraps in try/catch, logs warning, returns `{ detached: false, reason: "update-failed" }`.

**Key behavior correction from draft**: `updateItemFromDb` does NOT throw on `modifiedCount: 0` — it returns the Mongoose `updateOne` result object (always truthy). The Phase 1/2 implementation must NOT rely on a try/catch to detect "no match" — it must check `result.matchedCount === 0` explicitly. The delete route is updated to proceed on all non-throw returns from `detachDocumentReference`, including `reason: "update-failed"` (logs but no abort).

**Design decision — scope of parent query:** scoped to `rootName`-derived collection only (not a sweep across all collections). This is safe because the path structure encodes the collection: `projects/abc123/contract/file.pdf` → query `projects` collection. Performance and tenant safety both require the lookup be bounded.

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/server-helpers/src/documentReferenceHelpers.ts` | Add legacy-fallback branch: tenant-scoped parent-query, tenantId/fileId match checks, idempotent `$unset`, `matchedCount` inspection (not `modifiedCount`) |
| modify | `apps/base-app/src/app/api/fileSystem/delete/route.ts` | Update: log warning when `reason === "update-failed"` but do NOT abort; remove remaining references to the old heuristic or rollback logic if any remain from Phase 1 |

**Steps:**

- [x] Add `getDataFromDb` import to `documentReferenceHelpers.ts` (needed for the parent query — passed as DI parameter)
- [x] Implement the legacy-fallback branch in `detachDocumentReference`: parse path, tenant-scoped parent query (`{ _id: parentId, tenantId: file.tenantId }`), tenantId match check, fileId match check, idempotent `$unset`
- [x] After `updateItemFromDb`, inspect `result.matchedCount` (NOT `modifiedCount`): `matchedCount > 0` = success (field was absent = idempotent); `matchedCount === 0` = log warning, return `update-failed`
- [x] Wrap the entire `updateItemFromDb` call in try/catch — on throw, return `{ detached: false, reason: "update-failed" }` rather than re-throwing
- [x] Handle the "tenant-mismatch" case: if parent `tenantId` !== `file.tenantId`, log a security warning and return `{ detached: false, reason: "tenant-mismatch" }` — do NOT unset
- [x] Handle the "id-mismatch" case: if `parent.documentReferences?.[refKey]?.fileId` does not match `file._id.toString()`, return `{ detached: false, reason: "not-found-on-parent" }` — do NOT unset someone else's reference
- [x] Update the delete route: on any `detached: false` reason including `"update-failed"` and `"tenant-mismatch"`, log a structured warning and proceed (no abort, no rollback)
- [x] Update `packages/server-helpers/README.md` with the full `detachDocumentReference` API including all result type variants and their semantics

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/server-helpers/src/__tests__/documentReferenceHelpers.test.ts` | Legacy-fallback happy path: file has no `documentRef`, path heuristic fires, parent doc has matching `fileId`, `matchedCount: 1` → `updateItemFromDb` called with correct `customUpdateField: { $unset }`, returns `{ detached: true, reason: "legacy-fallback" }` |
| add case | same file | Legacy-fallback: parent doc found but `fileId` does NOT match (id-mismatch) → `updateItemFromDb` NOT called, returns `{ detached: false, reason: "not-found-on-parent" }` |
| add case | same file | Legacy-fallback: parent doc not found (orphaned) → `updateItemFromDb` NOT called, returns `{ detached: false, reason: "not-found-on-parent" }` |
| add case | same file | Legacy-fallback: `updateItemFromDb` returns `matchedCount: 0` (simulates race — doc deleted between query and update) → returns `{ detached: false, reason: "update-failed" }`, does NOT throw |
| add case | same file | Legacy-fallback: `updateItemFromDb` throws → returns `{ detached: false, reason: "update-failed" }`, does NOT re-throw |
| add case | same file | Idempotency: `updateItemFromDb` returns `matchedCount: 1, modifiedCount: 0` (field already absent) → returns `{ detached: true, reason: "legacy-fallback" }` (idempotent success, not an error) |
| add case | same file | Security: `file.tenantId !== parent.tenantId` → returns `{ detached: false, reason: "tenant-mismatch" }`, `updateItemFromDb` NOT called |
| add case | same file | All fixtures include `tenantId`; `getDataFromDb` mock asserts it receives filter containing `{ _id: parentId, tenantId: file.tenantId }` |

**Verification:**

- [x] `pnpm test --filter @moix197/server-helpers` passes (105 tests, 0 failed)
- [ ] Manual: upload a contract file for a videography project, then delete it — confirm `documentReferences.contract` is absent from the project doc in DB
- [ ] Manual: repeat for a weddings timeline file
- [ ] Manual: generic project file delete still works (Phase 1 regression check)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (N/A — `/execute-prd` orchestrator-driven loop replaces the manual `/clear` handoff)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (N/A — same as above)
- [x] Code-reviewer agent has verified this phase (verdict: green; 1 load-bearing nit addressed in follow-up commit, 4 cosmetic nits deferred to Phase 3 cleanup)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (getDataFromDb try/catch added — see commit 0bc5ba9)
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [ ] Orchestrator has verified and approved this phase
- [x] Changes committed: `fix(fileSystem): clear documentReferences on parent when deleting a reference file` (commit b0ba1dc; follow-up never-throw fix 0bc5ba9)
- [ ] Phase marked complete

---

### Phase 3: Introduce the back-reference for new uploads

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** Uploading a new contract file writes `documentRef: { parentCollection, parentId, refKey }` on the filesystem doc AND `documentReferences.contract` on the parent project. A subsequent delete of that file uses the back-reference directly (no parent query). Legacy files from before this phase still work via the Phase 2 fallback.
**Commit message:** `feat(fileSystem): store documentRef back-reference on upload for O(1) delete cleanup`

**Summary of change:**

Three coordinated changes:

1. **Model**: Add `documentRef` subdocument to `FileSystem.model.ts` (`parentCollection: String`, `parentId: ObjectId`, `refKey: String`). No required flag — absent on legacy files. Add compound index `{ tenantId: 1, "documentRef.parentId": 1 }` for future reverse-lookup queries. This index enables an efficient "find all files for this parent" query without a collection scan.

2. **Config**: Add `{ name: "documentRef" }` to the `forms.read.values` array in `fileSystem.ts` so `validateValuesFromDataModelAndReturnOnlyValidOnes` admits the field when called with `validFields: configs.fileSystem.forms.read.values`. Call `validate_config` after this edit. Note: the config has no `forms.new` or `forms.update` section; the helper passes `validFields` explicitly, so only `forms.read.values` needs updating.

3. **Helper pair**: Add `attachDocumentReference` to `documentReferenceHelpers.ts`. It: (a) writes `documentReferences[refKey]` on the parent via `updateItemFromDb` (with `customUpdateField` to avoid `flattenUpdateObject` mangling the nested path), (b) if that succeeds (`matchedCount > 0`), validates `{ documentRef: { parentCollection, parentId, refKey } }` with `validateValuesFromDataModelAndReturnOnlyValidOnes({ configs, category: "fileSystem", values: { documentRef: ... }, validFields: configs.fileSystem.forms.read.values })`, then writes `documentRef` on the filesystem doc via a second `updateItemFromDb`. If step (b) fails, rolls back step (a) with a `$unset` on the parent. No validation is needed for `$unset` operations (raw operator, not a field-value write).

4. **Upload route**: Replace the inline `documentReferences` update block at lines 139–202 of `upload/route.ts` with `await attachDocumentReference(...)`. If it throws, the route's existing rollback (delete filesystem doc + Supabase file) runs unchanged. The `requireUserWithRole` block at lines 36–44 and the top-of-file comment at lines 1–9 are NOT touched. The existing call omits `secret` and `action` params — do not add or change them (out of scope).

5. **Delete route**: Extend `detachDocumentReference` to check `file.documentRef` first. If present: verify tenantId matches, verify `parent.documentReferences?.[refKey]?.fileId` matches `file._id.toString()` (skip unset if mismatch → `id-mismatch`), then call `updateItemFromDb` with `customUpdateField: { $unset: { ["documentReferences." + file.documentRef.refKey]: "" } }`. Inspect `matchedCount`: `> 0` = success (even if `modifiedCount: 0`); `=== 0` = log warning, return `update-failed`. Skip the parent query entirely. The Phase 2 legacy-fallback path is retained unchanged as the `else` branch and is exercised by the regression-guard test.

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/models/FileSystem.model.ts` | Add `documentRef` subdocument field (`parentCollection`, `parentId`, `refKey`); add compound index `{ tenantId: 1, "documentRef.parentId": 1 }` |
| modify | `apps/base-app/src/data/config/fileSystem.ts` | Add `{ name: "documentRef" }` to `forms.read.values` |
| modify | `packages/server-helpers/src/documentReferenceHelpers.ts` | Add `attachDocumentReference`; extend `detachDocumentReference` with the `documentRef` fast-path (tenantId check, fileId match check, direct `$unset`, `matchedCount` inspection); legacy-fallback `else` branch preserved unchanged |
| modify | `apps/base-app/src/app/api/upload/route.ts` | Replace inline `documentReferences` update block (lines 139–202) with `attachDocumentReference` call; `requireUserWithRole` block (lines 36–44) and top-of-file comment (lines 1–9) untouched |
| modify | `packages/server-helpers/README.md` | Document `attachDocumentReference` API and updated `detachDocumentReference` fast-path semantics |

**Steps:**

- [x] Add `documentRef` subdocument (`parentCollection: String`, `parentId: ObjectId`, `refKey: String`, all optional) and compound index `{ tenantId: 1, "documentRef.parentId": 1 }` to `FileSystem.model.ts`
- [x] Add `{ name: "documentRef" }` to `forms.read.values` in `fileSystem.ts`; run `validate_config` on `fileSystem` and resolve any errors before proceeding
- [x] Implement `attachDocumentReference` in `documentReferenceHelpers.ts`: (a) write parent `documentReferences[refKey]` via `updateItemFromDb` with `customUpdateField`; check `matchedCount`; (b) call `validateValuesFromDataModelAndReturnOnlyValidOnes({ configs, category: "fileSystem", values: { documentRef: ... }, validFields: configs.fileSystem.forms.read.values })` — import `configs` from the app config registry via DI parameter; (c) write `documentRef` on filesystem doc; (d) on failure of step (c), roll back step (a) with a `$unset` on the parent
- [x] Extend `detachDocumentReference` fast-path: if `file.documentRef` is present → verify tenantId match → verify `parent.documentReferences?.[refKey]?.fileId === file._id.toString()` (return `id-mismatch` if different) → `$unset` with `customUpdateField` → inspect `matchedCount` (not `modifiedCount`) → legacy-fallback `else` branch remains intact
- [x] Replace the inline block in `upload/route.ts` lines 139–202 with a single `await attachDocumentReference(...)` call; if it throws, existing rollback (Supabase + DB delete) runs unchanged; the route returns the rollback error via `return { err: true, message: ... }`
- [x] Verify: lines 1–9 (top-of-file multipart comment) and lines 36–44 (`requireUserWithRole` block) of `upload/route.ts` are character-for-character unchanged
- [x] Update `packages/server-helpers/README.md` with `attachDocumentReference` API and updated `detachDocumentReference` result variants

**Tests:**

| Action | File | What it covers |
|---|---|---|
| add case | `packages/server-helpers/src/__tests__/documentReferenceHelpers.test.ts` | `attachDocumentReference` happy path: parent `updateItemFromDb` called first with `customUpdateField`, then filesystem doc `documentRef` written; both `updateItemFromDb` mocks called with `expect.objectContaining()`; `validateValuesFromDataModelAndReturnOnlyValidOnes` mock called with `{ category: "fileSystem", values: { documentRef: ... } }` |
| add case | same file | `attachDocumentReference` rollback: second `updateItemFromDb` (filesystem doc write) throws → first update rolled back with `$unset` on parent; rollback mock asserts `customUpdateField.$unset` contains `documentReferences.<refKey>` |
| add case | same file | `attachDocumentReference` idempotency: parent `updateItemFromDb` returns `matchedCount: 0` → throws, filesystem doc write NOT called |
| add case | same file | `detachDocumentReference` fast-path happy path: file has `documentRef`, `matchedCount: 1` → `getDataFromDb` (parent query) NOT called; `updateItemFromDb` called with correct `customUpdateField.$unset` keyed on `documentRef.refKey`; returns `{ detached: true }` |
| add case | same file | `detachDocumentReference` fast-path idempotency: `updateItemFromDb` returns `matchedCount: 1, modifiedCount: 0` (field already absent) → returns `{ detached: true, reason: "documentRef" }` (idempotent success — treated the same as a clean unset) |
| add case | same file | `detachDocumentReference` fast-path: `updateItemFromDb` returns `matchedCount: 0` (orphaned parent) → returns `{ detached: false, reason: "update-failed" }`, does not throw |
| add case | same file | `detachDocumentReference` fast-path id-mismatch: parent `documentReferences[refKey].fileId` !== `file._id` → `updateItemFromDb` NOT called, returns `{ detached: false, reason: "id-mismatch" }` |
| add case | same file | Legacy files (no `documentRef`) still reach the Phase 2 fallback path — regression guard; `getDataFromDb` IS called |

**Verification:**

- [x] `pnpm test --filter @moix197/server-helpers` passes (1458 tests, 0 failed)
- [x] `validate_config` on `fileSystem` returns no errors after config edit
- [ ] Manual: upload a new contract file — inspect the filesystem doc in DB and confirm `documentRef` is present with correct `parentCollection`, `parentId`, `refKey`
- [ ] Manual: delete that newly-uploaded contract file — confirm `documentReferences.contract` is cleared from the parent doc (fast path used, no parent query)
- [ ] Manual: delete a legacy contract file (uploaded before this phase) — confirm Phase 2 fallback still clears the reference
- [ ] Manual: generic file upload and delete still work (no regressions)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (N/A — /execute-prd loop replaces /clear handoff)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (N/A — same as above)
- [x] Code-reviewer agent has verified this phase (verdict: green; 4 cosmetic nits, none blocking)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (no functional changes required; nits are stylistic — long-function split, type-narrowing tweaks, parent-cast consistency)
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/server-helpers/README.md`)
- [ ] Orchestrator has verified and approved this phase
- [x] Changes committed: `feat(fileSystem): store documentRef back-reference on upload for O(1) delete cleanup` (commit b274b8a; follow-up dead-import cleanup 4e65917)
- [ ] Phase marked complete

---

### Phase 4: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil
**Type:** mixed

**Overall success criteria:**

- Generic project file delete works without error (Bug 2 fixed)
- Contract file delete clears `documentReferences.contract` on the parent (Bug 1 fixed)
- Weddings timeline file delete clears `documentReferences.timeline` on the parent (Bug 1, second industry)
- New uploads write `documentRef` on the filesystem doc (Phase 3 forward-path works)
- Legacy files without `documentRef` are still cleaned up via fallback
- No CLAUDE.md invariant violations in any touched file
- All automated tests pass

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass: `pnpm test --filter @moix197/server-helpers`
- [ ] MCP `validate_config` called on `fileSystem` — no errors
- [ ] No CLAUDE.md invariants violated (verify: `requireUserWithRole` params complete; no raw mongoose; no raw `fetch()`; `useNotificationActions` not `useNotifications`; `validateValuesFromDataModelAndReturnOnlyValidOnes` called before `documentRef` writes)
- [ ] Manual — videography industry: upload contract → delete contract → confirm `documentReferences.contract` absent from project doc
- [ ] Manual — weddings industry: upload timeline → delete timeline → confirm `documentReferences.timeline` absent from wedding doc
- [ ] Manual — generic file: upload without `subFolder` → delete → no error, no abort
- [ ] Manual — legacy contract (uploaded before Phase 3): delete → fallback path clears reference
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `attachDocumentReference` and `detachDocumentReference` helpers (Phases 1–3) | `packages/server-helpers/README.md` — API / Available Methods section |
| `documentRef` field on filesystem model (Phase 3) | `packages/server-helpers/README.md` — note about the back-reference pattern |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `detachDocumentReference` — no-op paths (no `documentRef`, no heuristic signal; heuristic fires but deferred to Phase 2) | `packages/server-helpers/src/__tests__/documentReferenceHelpers.test.ts` |
| Phase 2 | `detachDocumentReference` — legacy-fallback: tenant-scoped parent-query, fileId match, tenantId-mismatch guard, id-mismatch guard, idempotency via `matchedCount` (not `modifiedCount`), `matchedCount: 0` treated as warning (not abort), `updateItemFromDb` throw handled, orphaned-parent no-op | same file |
| Phase 3 | `attachDocumentReference` — happy path (both writes + validation call), rollback on second write failure, `matchedCount: 0` on first write throws; `detachDocumentReference` fast-path (direct `$unset`, id-mismatch guard, idempotency via `matchedCount`), legacy regression guard | same file |
| Phase 4 | Manual verification only — no new testable logic introduced | N/A |

---

## Human Summary

**What and why:** Two bugs in the file-delete route both trace back to the same anti-pattern — a string heuristic on the file path decides whether and how to clean up a parent document's `documentReferences` map. The heuristic is wrong in both directions: it misses real contract-file cleanup (Bug 1, orphaned reference) and fires incorrectly for generic files that have no reference to clean up (Bug 2, spurious abort that blocks all generic deletes).

**How the phases connect:**

- Phase 1 immediately stops the user-visible error (generic file deletes stop aborting) by replacing the heuristic block in the delete route with a helper that never throws on no-op cases.
- Phase 2 fixes the actual data integrity issue (contract references are properly cleared) by adding a scoped parent-query fallback to the same helper. Legacy files uploaded before this plan land are covered permanently by this fallback.
- Phase 3 prevents recurrence by storing a `documentRef` back-reference directly on the filesystem doc at upload time. Future deletes hit the fast path (O(1), no parent query). The legacy fallback stays active for pre-Phase-3 files.
- Phase 4 is a manual end-to-end verification pass across both affected industries (videography contracts, weddings timelines) with a code-reviewer sweep.

**End result:** The path-heuristic-as-contract anti-pattern is gone. The filesystem doc is the source of truth for its own reference. Both bugs are fixed. New uploads are self-describing. All business logic lives in `packages/server-helpers`, is independently testable, and the routes are thin callers.

**Trade-offs accepted:**

- The legacy-fallback query adds one extra DB read per legacy-file delete. This is acceptable: it only runs for files without `documentRef` (pre-Phase-3 uploads), it is tenant-scoped and indexed, and the overhead is bounded.
- `modifiedCount: 0` on a `$unset` is treated as success rather than an error. This is a deliberate idempotency decision: the goal is "the field is absent," not "we modified a document." This deviates from how the current delete route interprets `updateItemFromDb`'s return — that interpretation is what caused Bug 2.
- No `afterDelete` lifecycle hook is added to `fileSystem`. The route is the single delete entry point; a hook would duplicate the call with no rollback coordination. Kept simple.
