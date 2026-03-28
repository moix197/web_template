# Plan: Bulk Item Creation

## Context

The platform currently has a system-owner-only import system (`/dashboard/[tenantSlug]/import` + `/api/import` + `@moix197/data-importer`) that supports multi-step orchestration (findOrCreate, field mapping, step sequencing). This is powerful but overkill for regular tenant users who just want to create multiple items of the same category at once.

**Goal**: Add a config-driven `allowCreateInBulk: true` flag that enables any category to support bulk creation. When enabled, the "Create new" button becomes a dropdown with "Create single" / "Create in bulk" options. The bulk-create page accepts JSON or CSV, previews with validation, then processes items through the standard create lifecycle.

---

## API Approach Decision

### Option A: New `/api/bulkCreate` endpoint (loop over `runCreateLifecycle`)
- **Effort**: ~1.5h. New route file, but most logic is copy-paste from `/api/create` with a loop wrapper.
- **Complexity**: Low-medium. The route calls `resolveAuth` once, then loops calling `resolveContext` + `runCreateLifecycle` per item. Aggregates results.
- **Pros**: Single HTTP request, server-side aggregation, can enforce item limits, `continueOnError` support, cleaner error reporting.
- **Cons**: New file to maintain. If `create/route.ts` changes, `bulkCreate/route.ts` may need updating too (though both share the same helper functions from imports).

### Option B: Client-side loop to existing `/api/create`
- **Effort**: ~30min. No backend changes. The bulk-create page sends N sequential/parallel POST requests.
- **Complexity**: Low. Zero backend work.
- **Pros**: 100% reuse, zero new backend code, any future changes to `/api/create` automatically apply.
- **Cons**: Chatty (N HTTP requests), no atomicity, harder to aggregate errors, no server-side item limit, slower for large batches, potential rate-limit or timeout issues with 50+ items.

**Recommendation**: Option A. The extra ~1h of effort pays off in UX quality and reliability. Option B becomes problematic at scale and provides a worse user experience.

---

## Implementation Phases

### Phase 1: Config Flag
**File**: `apps/base-app/src/data/config/plans.ts`
- Add `allowCreateInBulk: true` at the top level of the plans config (same level as `data`, `forms`, etc.)
- No type changes needed since configs already use `[key: string]: any`

### Phase 2: Create Button Dropdown
**File**: `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` (lines 538-566)

Replace the current `SolidButton` block with a conditional:
- When `config[category]?.allowCreateInBulk` is true AND user has create permission → render a dropdown using `DropdownMenu`/`DropdownMenuTrigger`/`DropdownMenuContent`/`DropdownMenuItem` from `@moix197/base-ui` with `SolidButton` as the trigger
  - Item 1: "Create single [singularName]" → navigates to `.../[category]/new`
  - Item 2: "Create in bulk" → navigates to `.../[category]/bulk-create`
- Otherwise → render existing `SolidButton` as-is

**Reuse**: `DropdownMenu` primitives from `packages/base-ui/src/components/ui/dropdown-menu.tsx`. The existing `DropdownButton` component uses `onClick` handlers only — since we need `href` navigation, compose the dropdown primitives directly with Link/router.push inside `DropdownMenuItem`.

### Phase 3: Install papaparse
- Run `npm install papaparse` and `npm install -D @types/papaparse` in the `apps/base-app` workspace
- Used client-side only to parse CSV into JSON arrays before submission

### Phase 4: Bulk Create Page
**New file**: `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/page.tsx`

A `"use client"` page with:

1. **Guard**: Check `config[category]?.allowCreateInBulk` and `config[category]?.perm[category]?.create`. Redirect if not allowed.

2. **Input section**:
   - `Textarea` for pasting JSON (reuse pattern from `apps/base-app/src/app/dashboard/[tenantSlug]/import/page.tsx`)
   - File input accepting `.json` and `.csv` files
   - CSV parsed client-side via `papaparse` into JSON array (header row → field names)

3. **Preview table** (shown after parsing):
   - Table showing each row with parsed values
   - Column headers from `config[category].forms.create.values`
   - Validation status per row (valid/invalid with reasons) — client-side check against form field types/required
   - Summary: "X of Y items valid"
   - "Submit" button only enabled when at least 1 valid item exists

4. **Submission**:
   - **Option A**: `postCall("/api/bulkCreate", { category, items, activeTenant, continueOnError: true })`
   - **Option B**: Loop `postCall("/api/create", { category, data: item, activeTenant })` for each item, collecting results
   - Show aggregated results: total, successful, failed with per-item error details
   - Use `useNotificationActions` for success/error toasts

**Key imports**: `SolidButton`, `CategoryPageHeader`, `Textarea`, `Label`, `Card` from `@moix197/base-ui`; `postCall` from `@moix197/base-ui/src/utils/helpers`; `useNotificationActions` from `@moix197/notifications`; `useTenantData` from `@moix197/workspaces`; `useDashboardContext` from `@moix197/dashboard`

### Phase 5: Bulk Create API Route (Option A only)
**New file**: `apps/base-app/src/app/api/bulkCreate/route.ts`

Follow the exact pattern of `apps/base-app/src/app/api/create/route.ts`:

```
POST /api/bulkCreate
Body: { category, items: Record<string, unknown>[], activeTenant, continueOnError? }
Response: { message, value: { total, successful, failed, results: [{index, success, item?, error?}] } }
```

1. **Auth**: `resolveAuth` once (same as create route — `requireUserWithRole` with `category: "userTenants"`, `requiredPermissions: [category:create]`)
2. **Config guard**: Check `cfgForCat.allowCreateInBulk === true`, throw if not
3. **Item limit**: Max 100 items per request
4. **Per-item loop**:
   - `resolveContext` (field filtering + validation via `validateValuesFromDataModelAndReturnOnlyValidOnes`)
   - `runCreateLifecycle` (beforeNew hooks → pre-generate ObjectId → afterNew hooks with transaction → side effects)
   - `runAccessMirroringHook` + `broadcastItemEvent`
   - On error: if `continueOnError`, record error and continue; otherwise throw
5. **Return**: Aggregated results

The helper functions (`resolveAuth`, `resolveContext`, `buildHookBroadcastCallback`, `buildOperationCallback`, `runCreateLifecycle`) are currently defined inside `create/route.ts`. To reuse them:
- Extract them into a shared module: `apps/base-app/src/app/api/create/helpers.ts`
- Both `create/route.ts` and `bulkCreate/route.ts` import from there

---

## Critical Files

| File | Action |
|------|--------|
| `apps/base-app/src/data/config/plans.ts` | Add `allowCreateInBulk: true` |
| `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | Modify create button (lines 538-566) |
| `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/page.tsx` | **New** — bulk create page |
| `apps/base-app/src/app/api/create/route.ts` | Extract helpers to shared module |
| `apps/base-app/src/app/api/create/helpers.ts` | **New** — shared create lifecycle helpers |
| `apps/base-app/src/app/api/bulkCreate/route.ts` | **New** — bulk create endpoint (Option A) |
| `packages/base-ui/src/components/ui/dropdown-menu.tsx` | Read-only reference |
| `apps/base-app/src/app/dashboard/[tenantSlug]/import/page.tsx` | Read-only reference for UI patterns |

---

## Verification

1. **Config**: Add `allowCreateInBulk: true` to plans → verify the category page shows dropdown instead of single button
2. **Navigation**: Click "Create single" → goes to `/[category]/new`. Click "Create in bulk" → goes to `/[category]/bulk-create`
3. **JSON input**: Paste a JSON array of plan objects → preview table shows parsed data with validation
4. **CSV input**: Upload a CSV with plan headers → parsed correctly, preview shows data
5. **Submission**: Submit valid items → all created successfully, notification shown
6. **Error handling**: Include invalid items → they show as errors in results, valid items still created (continueOnError)
7. **Permissions**: User without create permission → no dropdown shown, bulk-create page redirects
8. **Category without flag**: Category without `allowCreateInBulk` → normal single create button, bulk-create page redirects
