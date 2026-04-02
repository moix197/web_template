# FieldList `beforeUpdate` Hook Support

## Context

The `applied_deliverables` version history list (fieldList drawer) shows `version` and `status` correctly, but `assignedToDisplay.name` ("Assigned") and `sentAt` ("Sent") are blank. Root cause: when a fieldList item is updated, `changedFields` is `["versions"]` — not `["assignedTo"]` or `["status"]`. The parent-level `beforeUpdate` hooks never fire for item-level field changes, so display snapshots and computed fields never get populated on subdocuments.

This is a gap in the platform: `beforeUpdate` hooks don't work with fieldList/arrayList items. The fix must be generic and reusable — not specific to deliverables.

## Approach

Extend the existing hook infrastructure so fieldList/arrayList sections can declare `beforeUpdate` hooks (same config shape, same `runConfigActions` engine). Add a shared `runFieldListHooks` function in `server-helpers` that any route can call.

---

## Phase 1: Add `runFieldListHooks` to `server-helpers`

**File:** `packages/server-helpers/addValuesFromConfig.ts`

Add and export `runFieldListHooks` alongside `runConfigActions`. It wraps `runConfigActions` — no changes to the hook engine itself. Named generically so it works for any hook type (`beforeUpdate`, `beforeNew`, etc.).

```ts
async function runFieldListHooks(options: {
    values: Record<string, any>;       // validated values (pre-dot-notation)
    cfgForCat: any;                     // category config
    formName: string;                   // "update" | "create" — which form's fieldList/arrayList to check
    hookName: string;                   // "beforeUpdate" | "beforeNew" — which hook array to run
    tenantId: string;                   // for fromDbValues lookups
    getCb: (args: any) => Promise<any>; // checkIfItemExistsOnDb
    models: any;                        // basicModels
}): Promise<void>
```

Logic (mutates `values` in-place via `Object.assign`):
1. Collects sections from both `cfgForCat.forms[formName].fieldList` and `cfgForCat.forms[formName].arrayList`
2. Skips sections without `section[hookName]` or where `values[section.name]` is not a non-empty array
3. For each item in the array:
   - Skips items with no field changes (only `_id`)
   - Injects `tenantId` into item values (needed for `fromDbValues` lookups)
   - Calls `runConfigActions` with:
     - `config`: `section[hookName]`
     - `values`: the item's fields
     - `changedFields`: `Object.keys(item).filter(k => k !== "_id")`
     - `getCb` and `models`: passed through
   - **Merges back via `Object.assign(items[i], omit(result.resultValues, ["tenantId"]))`** — must mutate the existing object reference, not rebind

Export alongside existing functions.

**Constraint:** Any field added by a hook must exist in the subdocument's Mongoose schema or Mongoose strict mode will silently drop it. This is by design (hooks enrich, the model defines structure).

---

## Phase 2: Apply `runFieldListHooks` to all routes that process hooks

Import `runFieldListHooks` from `@moix197/helpers/server` in each route (verify re-export chain: `packages/server-helpers/index.ts` → `@moix197/helpers/server`).

### 2A. Update route

**File:** `apps/base-app/src/app/api/update/route.ts`

Split the validation/conversion chain in `resolveContext` (lines 131-140). Run fieldList hooks BEFORE dot-notation conversion:

```ts
const validated = validateValuesFromDataModelAndReturnOnlyValidOnes({...});
await runFieldListHooks({
    values: validated,
    cfgForCat,
    formName: "update",
    hookName: "beforeUpdate",
    tenantId: userTenant?.tenantId?._id,
    getCb: checkIfItemExistsOnDb as any,
    models: basicModels,
});
const validatedValues = convertArraysToDotNotation(validated, cfgForCat);
```

### 2B. Create route

**File:** `apps/base-app/src/app/api/create/route.ts`

After validation (line 138) and before `beforeNew` hooks (line 223). If a create form ever defines fieldList items with `beforeNew` hooks, they'll be processed:

```ts
const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({...});
await runFieldListHooks({
    values: validatedValues,
    cfgForCat,
    formName: "create",
    hookName: "beforeNew",
    tenantId: tenantId?.tenantId || userTenant?.tenantId?._id,
    getCb: checkIfItemExistsOnDb as any,
    models: basicModels,
});
```

No config changes needed now — no create forms currently have fieldList `beforeNew` hooks. But the infrastructure is ready.

### 2C. Delete route

**File:** `apps/base-app/src/app/api/delete/route.ts`

Delete route doesn't process field values or validate user input — it just deletes by `_id` and runs `afterDelete` hooks. FieldList hooks don't apply here. **No change needed.**

### 2D. generateWorkspaceInvite route

**File:** `apps/base-app/src/app/api/generateWorkspaceInvite/route.ts`

After validation (line 58) and before `beforeNew` hooks (line 65):

```ts
const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({...});
await runFieldListHooks({
    values: validatedValues,
    cfgForCat: categoryConfig,
    formName: "create",
    hookName: "beforeNew",
    tenantId: userTenant?.tenantId?._id,
    getCb: checkIfItemExistsOnDb as any,
    models: basicModels,
});
```

No config changes needed now — invite form has no fieldList. But consistent with other routes.

### 2E. PDF extract-and-update route

**File:** `apps/base-app/src/app/api/pdf/extract-and-update/route.ts`

This route bypasses validation entirely and runs `afterPdfExtraction` hooks with extracted data. No fieldList involvement. **No change needed.**

### 2F. Email ingest worker

**File:** `packages/email-integrations/src/workers/emailIngestWorker.ts`

Background worker that inserts raw email data and runs `afterNewHooks`. No validation, no fieldList. **No change needed.**

---

## Phase 3: Add `beforeUpdate` hooks to applied_deliverables config

**File:** `apps/base-app/src/data/config/applied_deliverables.ts`

Add `beforeUpdate` to `fieldList[0]` (versions section, ~line 305):

```ts
beforeUpdate: [
    // Populate assignedToDisplay when assignedTo is set
    {
        type: "addValue",
        triggerFields: ["assignedTo"],
        condition: { path: "assignedTo", exists: true },
        fromDbValues: [{
            name: "contacts",
            skipNotFound: true,
            dynamicData: [
                { key: "_id", value: "assignedTo" },
                { key: "tenantId", value: "tenantId" },
            ],
            valuesToUse: [
                { key: "assignedToDisplay.name", value: "displayName" },
                { key: "assignedToDisplay.email", value: "email" },
            ],
        }],
    },
    // Clear assignedToDisplay when assignedTo is cleared
    {
        type: "addValue",
        triggerFields: ["assignedTo"],
        condition: { path: "assignedTo", exists: false },
        staticValues: {
            "assignedToDisplay.name": null,
            "assignedToDisplay.email": null,
        },
    },
    // Set sentAt when status becomes "sent"
    {
        type: "addValue",
        triggerFields: ["status"],
        condition: { path: "status", equals: "sent" },
        modifiedValues: [{ name: "sentAt", rule: "now" }],
    },
],
```

Key decisions:
- `condition: { path: "assignedTo", exists: true }` guards against empty/null `assignedTo` triggering a lookup that returns stale data
- Second hook clears `assignedToDisplay` when `assignedTo` is emptied — prevents stale display data
- `skipNotFound: true` on `fromDbValues` so a deleted contact doesn't crash the update
- `modifiedValues` with `now` rule (not `staticValues: { sentAt: new Date() }`) avoids module-load-time bug
- `sentAt` will be overwritten if status cycles back to "sent" — accepted trade-off (reflects most recent send)

---

## Known invariants and constraints

1. **Hook-injected fields bypass RBAC `fieldPermissions`** — by design, since they are server-computed. Anyone adding fieldList hooks to categories with `fieldPermissions` must understand that hook-enriched values are not subject to field-level RBAC filtering.

2. **`changedFields` naming collision safe for now** — parent-level `afterUpdate` hooks (like `atomicVersionCreate` with `triggerFields: ["status"]`) won't fire for fieldList updates because `changedFields` is `["versions"]`, not `["status"]`. This is an implicit guard, not an explicit one — document and don't break.

3. **`tenantId` type** — `userTenant?.tenantId?._id` must be a plain ObjectId/string, not a populated object. The parent-level `beforeUpdate` hook uses the same pattern (line 295 of update route) so this is consistent, but verify during implementation.

4. **Positional index (`versions.0.field`)** — `convertArraysToDotNotation` uses array index, not `$elemMatch` or `arrayFilters`. This is the existing pattern for all fieldList/arrayList updates in the codebase. It works because the client sends the correct index from its current document state. Pre-existing concern, not introduced by this change.

---

## Phase 4: Remove debug console.logs

**File:** `packages/server-helpers/addValuesFromConfig.ts` (~lines 687-689)

Remove stale debug statements in the `updateItem` branch:
```ts
console.log("//////////////////////////////////");
console.log("updateData", updateData);
console.log("//////////////////////////////////");
```

These will pollute production logs as fieldList hooks start firing through this path.

---

## Files to modify

| File | Change |
|---|---|
| `packages/server-helpers/addValuesFromConfig.ts` | Add + export `runFieldListHooks`, remove debug console.logs |
| `apps/base-app/src/app/api/update/route.ts` | Import + call `runFieldListHooks` before dot-notation conversion |
| `apps/base-app/src/app/api/create/route.ts` | Import + call `runFieldListHooks` after validation, before `beforeNew` hooks |
| `apps/base-app/src/app/api/generateWorkspaceInvite/route.ts` | Import + call `runFieldListHooks` after validation, before `beforeNew` hooks |
| `apps/base-app/src/data/config/applied_deliverables.ts` | Add `beforeUpdate` to versions fieldList |

---

## Verification

1. Update a version's `assignedTo` via the drawer -> `assignedToDisplay.name` appears in the version list
2. Clear a version's `assignedTo` -> `assignedToDisplay` is also cleared (no stale data)
3. Change a version's `status` to "sent" -> `sentAt` date appears in the version list
4. Change status to something other than "sent" -> `sentAt` is NOT set
5. Update only `content` on a version -> no errors, no unexpected values
6. Update the parent-level `assignedTo` -> still works (regression check)
7. Update a version when the assigned contact has been deleted -> no crash, `skipNotFound` works
8. Categories without fieldList `beforeUpdate` -> no change in behavior
9. Updating a version's status does NOT trigger parent-level `atomicVersionCreate` hook
10. Two version items in the same update payload -> both enriched independently
