# Plan: Enable Multiple Email Integrations Per Tenant (Separate Inboxes)

## Context

Currently, each tenant can only connect one Gmail account. This is artificially limited by a single guard in the connect route — the underlying architecture (models, webhook handler, ingest worker, watch renewal) already supports multiple integrations per tenant. Each connected email should appear as its own inbox under the "Emails" nav section.

This plan is designed with AI decoupling in mind: a future phase will extract AI functionality from the email domain to make it reusable for other input sources. Decisions here avoid tightening the coupling between email and AI.

## What Already Works for Multi-Integration (No Changes Needed)

- **Model unique index** `{ tenantId, provider, email }` — allows multiple emails per tenant
- **Webhook handler** — resolves by `{ email, status: "connected" }`
- **Ingest worker** — loads by `{ _id: integrationId }`
- **Watch renewal** — processes ALL connected integrations
- **IncomingEmails model** — already has `integrationId` field
- **AI pipeline** — already scoped by `integrationId`
- **OAuth callback** — already handles reconnect via upsert
- **emailIntegrations config** — already shows all integrations in a list
- **`defaultFilters`** — the `getData` route already supports MongoDB operators (e.g., `{ $ne: "discarded" }`) via `$and` enforcement, confirmed by the existing `incomingEmails` config

## Architectural Approach: Dynamic Config Injection

Instead of hardcoding nav items in the layout (which couples it to the email domain), we generate per-integration config objects at the `DashboardContext` level — reusing the `incomingEmails` config shape with `defaultFilters: { integrationId: id }`. This follows the same pattern as `discardedEmails` (multi-config single-model), just generated at runtime.

### Platform Changes Required

Dynamic configs introduce a config name (`emailAccount_{id}`) that has no RBAC entry. This breaks both layers:
- **Frontend**: `filterCategoryConfig` uses the config key to look up permissions — unknown names get `hideFromNav: true`
- **Backend**: `getData` checks `${category}:read` — unknown names are denied by `requireUserWithRole`

**Solution**: Add a `permissionCategory` field to configs. When present, both `filterCategoryConfig` and `getData` use it instead of the config key for permission checks. Dynamic configs set `permissionCategory: "incomingEmails"` so they inherit the correct RBAC rules and `fieldPermissions`.

Additionally, populate is not yet config-driven. To display the source email address without denormalizing a field, we add config-level `populate` support to `getData` (small change — `getDataFromDb` already accepts `populate`).

**Result sidebar:**
```
Emails
  ├── Inbox              (all emails, static config)
  ├── john@company.com   (generated config, filtered by integrationId)
  ├── support@company.com(generated config, filtered by integrationId)
  ├── Discarded          (static config, filtered by mailboxFolder)
  └── Settings
```

---

## Session 1 — Platform: `permissionCategory` + Config-Level Populate

**Goal:** Add two small platform capabilities that dynamic configs depend on. These are generic features — not email-specific — that benefit any future multi-config single-model pattern.

### Changes

**1.1 Add `permissionCategory` support to `filterCategoryConfig`**
- **File:** `packages/web_auth/src/server/configFilter.ts`
- At line 143, where `getCategoryPermissions` is called with `categoryName`:
  ```typescript
  // Before:
  const categoryPerms = getCategoryPermissions(userPermissions, categoryName);

  // After:
  const permCategory = categoryConfig?.data?.permissionCategory || categoryName;
  const categoryPerms = getCategoryPermissions(userPermissions, permCategory);
  ```
- Apply the same override wherever `categoryName` is used for permission resolution in this function:
  - `getScopeAwarePermission` calls (lines 154-157) — pass `permCategory` instead of `categoryName`
  - `getFieldWhitelist` calls (lines 187-208) — pass `permCategory` instead of `categoryName`
- This ensures dynamic configs with `permissionCategory: "incomingEmails"` inherit all RBAC rules including `fieldPermissions` (owner can only update `mailboxStatus`)

**1.2 Add `permissionCategory` support to `getData` route**
- **File:** `apps/base-app/src/app/api/getData/route.ts`
- In `resolveAuth` (line 38), use `permissionCategory` when building `requiredPermissions`:
  ```typescript
  // Before:
  requiredPermissions: SKIPPED_CATEGORIES.includes(category)
      ? []
      : [`${category}:read`],

  // After:
  const cfgForCat = getConfigByCategory(/* need industry */)[category];
  const permCategory = cfgForCat?.data?.permissionCategory || category;
  requiredPermissions: SKIPPED_CATEGORIES.includes(permCategory)
      ? []
      : [`${permCategory}:read`],
  ```
- Note: this requires resolving the config before auth. If the config lookup needs `industry` (which comes from auth), use the category param for initial auth and validate `permissionCategory` post-auth. Alternatively, since `getConfigByCategory` can be called without industry for static configs, and dynamic configs will be passed from the frontend with their `permissionCategory` field, the frontend can send `permissionCategory` as a request parameter.
- **Simplest approach**: Add `permissionCategory` as an optional query parameter that the frontend sends alongside `category`. The `getData` route uses it for permission checks but still uses `category` for config lookup and data fetching. This avoids needing to resolve configs before auth.

**1.3 Add config-level `populate` support to `getData`**
- **File:** `apps/base-app/src/app/api/getData/route.ts`
- In `fetchDefault` (line 292), pass populate from the config:
  ```typescript
  // Before:
  return getDataFromDb({
      category,
      data: finalFilter,
      models: basicModels,
      select,
      modelKey: cfgForCat?.data?.model,
      ...
  });

  // After:
  return getDataFromDb({
      category,
      data: finalFilter,
      models: basicModels,
      select,
      modelKey: cfgForCat?.data?.model,
      populate: cfgForCat?.populate,       // NEW: config-driven populate
      ...
  });
  ```
- `getDataFromDb` already accepts `populate` (see `packages/db/server/crud.ts` line 23), so no changes needed downstream.

### Verify
1. Add `permissionCategory: "incomingEmails"` to `discardedEmails` config temporarily — confirm it still works (permissions resolve correctly via `incomingEmails:read`)
2. Remove the temporary change (discardedEmails has its own RBAC entry, doesn't need this)
3. Add `populate: { path: "integrationId", select: "email" }` to `incomingEmails` config temporarily — confirm `integrationId` resolves to `{ _id, email }` in API responses
4. All existing tests pass

---

## Session 2 — Backend: Unlock Multi-Integration + Model Fixes

**Goal:** Remove the single-integration limit, fix missing/broken indexes, and write a backfill script. After this session, a tenant can connect multiple Gmail accounts.

### Changes

**2.1 Remove the single-integration guard**
- **File:** `apps/base-app/src/app/api/email/connect/gmail/route.ts` (lines 30-37)
- Delete the block that checks for existing connected integrations and throws `"A Gmail account is already connected. Disconnect it first."`
- The callback route already handles same-email reconnect via upsert. The unique index `{ tenantId, provider, email }` prevents true duplicates.

**2.2 Add missing index on `{ tenantId, integrationId }`**
- **File:** `apps/base-app/src/data/models/IncomingEmail.model.ts`
- Add compound index:
  ```typescript
  { tenantId: 1, integrationId: 1, receivedAt: -1 }
  ```
- **Why:** Every per-integration inbox query filters by `{ tenantId, integrationId }`. Without this index, these queries perform full collection scans. The architecture invariant states: "every new model needs a compound index on tenantId + primary query field." `integrationId` is now a primary query field for dynamic inbox views.

**2.3 Fix pre-existing broken index (missing `tenantId`)**
- **File:** `apps/base-app/src/data/models/IncomingEmail.model.ts`
- Replace the existing index:
  ```typescript
  // Before:
  { mailboxFolder: 1, aiDraftStatus: 1, receivedAt: -1 }

  // After:
  { tenantId: 1, mailboxFolder: 1, aiDraftStatus: 1, receivedAt: -1 }
  ```
- **Why:** The current index lacks `tenantId`, violating the multi-tenant isolation invariant. A query using this index could surface documents from other tenants if the query optimizer selects it. This is a data leak risk.

**2.4 Add config-level populate to `incomingEmails` config**
- **File:** `apps/base-app/src/data/config/incomingEmails.ts`
- Add at the config root level:
  ```typescript
  populate: { path: "integrationId", select: "email" },
  ```
- This resolves `integrationId` to `{ _id, email }` in API responses, enabling the "Account" column in Session 4 without denormalizing a field onto the model.

### Why NOT Denormalize `integrationEmail`

The original plan added `integrationEmail: String` to IncomingEmail. This is dropped for three reasons:

1. **Drift risk**: If an EmailIntegration's email changes (reconnect with different alias, correction), all historical IncomingEmail records carry stale values with no automatic update mechanism.
2. **AI decoupling**: Adding email-specific fields to IncomingEmail increases coupling. When AI is decoupled, the model needs to become more generic, not more email-specific.
3. **Unnecessary**: The data is already available via `integrationId` → `EmailIntegration.email`. With config-level populate (Session 1.3), this join happens automatically with no new fields.

### Verify
1. Connect Gmail account A -> doc created with `status: "connected"`
2. Connect Gmail account B -> second doc created, **no error**
3. Pub/Sub push for account A -> `incomingEmails` doc created (no `integrationEmail` field needed)
4. Pub/Sub push for account B -> `incomingEmails` doc created
5. Disconnect account A -> only A affected, B continues working
6. Reconnect account A -> existing doc upserted (no duplicate)
7. `vitest run packages/email-integrations` — all existing tests pass
8. Query `db.incomingemails.find({ tenantId, integrationId }).explain()` — confirms index usage

---

## Session 3 — Frontend: Dynamic Config Injection (Per-Integration Inboxes)

**Goal:** Each connected email account appears as its own inbox in the sidebar, generated via config injection at the context level. No layout or nav changes needed.

### Changes

**3.1 Generate per-integration configs in DashboardContext**
- **File:** `apps/base-app/src/DashboardContext.tsx`
- At the point where configs are assembled (after tenant resolution, before passing to `DashboardDataContainer`):
  1. Fetch connected `emailIntegrations` for the active tenant (add a `useDashboardData` call)
  2. Filter to only `status: "connected"` integrations (prevents stale nav items for disconnected accounts)
  3. For each connected integration, generate a config object:
     ```typescript
     function generateIntegrationInboxConfig(integration: any, index: number) {
         // Email-only columns (exclude AI columns for decoupling readiness)
         const emailOnlyColumns = incomingEmailsConfig.itemsTable.values.filter(
             (col: any) => !["aiDraftStatus"].includes(col.value)
         );

         return {
             data: {
                 name: "incomingEmails",                          // same DB collection
                 model: "incomingEmails",                         // same model
                 configName: `emailAccount_${integration._id}`,   // unique config identity
                 permissionCategory: "incomingEmails",             // RBAC resolution
                 singularName: "Email",
                 pluralName: integration.email,                    // nav label = email address
                 icon: FaInbox,
                 navParent: "emails",
                 navOrder: 100 + (index + 1),                     // 101, 102, 103... (integer spacing)
             },
             defaultFilters: {
                 integrationId: integration._id,
                 mailboxFolder: { $ne: "discarded" },
             },
             populate: incomingEmailsConfig.populate,              // inherit populate config
             itemsTable: {
                 values: emailOnlyColumns,                         // email columns only
             },
             forms: incomingEmailsConfig.forms,                    // reuse from static config
         };
     }
     ```
  4. Merge generated configs into the config object alongside static configs
  5. The existing nav builder loop in `layout.tsx` picks them up automatically

**3.2 Update `incomingEmails` static config `navOrder`**
- **File:** `apps/base-app/src/data/config/incomingEmails.ts`
- Change `navOrder: 1` to `navOrder: 50` (below dynamic inboxes at 101+)
- This puts the unified "Inbox" at the top, dynamic per-account inboxes below it, and "Discarded" at the bottom

**3.3 Update `discardedEmails` static config `navOrder`**
- **File:** `apps/base-app/src/data/config/discardedEmails.ts`
- Change `navOrder: 2` to `navOrder: 999` (always last in the emails group)

**3.4 Register generated config metadata**
- **File:** `apps/base-app/src/DashboardContext.tsx`
- Add entries to `configMetadata` for each generated config (for icons) at the same point where configs are generated.

### Design Decisions

**Why integer `navOrder` spacing?**
The original plan used `1 + (index+1) * 0.1` (producing 1.1, 1.2...). This collides with other nav items at 10 integrations (2.0) and is subject to floating-point precision issues. Integer spacing with a clear range (101-199 for dynamic, 50 for unified inbox, 999 for discarded) eliminates both problems.

**Why filter `aiDraftStatus` from dynamic inbox columns?**
When AI is decoupled from email, `aiDraftStatus` will be removed from IncomingEmail. If dynamic configs reference it as a table column, they all break. By excluding AI columns now, the future AI decoupling is a config-level change on the static `incomingEmails` config only — not a change to the dynamic config generator.

**Why `permissionCategory: "incomingEmails"`?**
Dynamic config names (`emailAccount_xyz`) have no RBAC entries. Without `permissionCategory`, `filterCategoryConfig` would return `hideFromNav: true` (no permissions found) and `getData` would deny access (`emailAccount_xyz:read` doesn't exist). Setting `permissionCategory` makes both layers check against `incomingEmails` permissions, inheriting the correct RBAC rules including `fieldPermissions` (owner can only update `mailboxStatus`).

### Config Refresh on Connect/Disconnect

`useDashboardData` provides real-time updates via `secureBroadcast`. When a user connects or disconnects an account, the integration list updates and the generated configs rebuild automatically. The config generator filters by `status: "connected"`, so disconnected integrations are automatically removed from the nav.

**Edge case — WebSocket dropped:** If the WebSocket connection drops, the client won't receive disconnect events. The stale nav item will show an empty inbox (the query returns zero results because the integration filter matches nothing). This is acceptable behavior — when the user refreshes or WebSocket reconnects, the nav corrects itself. No polling fallback needed.

### Verify
1. With 2 connected accounts, sidebar shows: Emails > Inbox, accountA@gmail.com, accountB@gmail.com, Discarded
2. Click "accountA@gmail.com" -> shows only that account's emails (filtered by `integrationId`)
3. Click "Inbox" -> shows all emails from all integrations
4. Click "Discarded" -> still works (no regression)
5. Disconnect account A -> nav item disappears automatically (via `secureBroadcast`)
6. Reconnect account A -> nav item reappears
7. Admin role user -> can see per-integration inboxes (read access) but cannot update fields beyond what `fieldPermissions` allows
8. Per-integration inbox does NOT show `aiDraftStatus` column
9. Zero connected integrations -> "Emails" parent shows only Inbox (empty) + Discarded

---

## Session 4 — Unified Inbox: "Account" Column via Populate

**Goal:** Add the source account column to the unified "Inbox" view so users can see which integration each email came from. Uses populate (from Session 1.3) — no new model fields.

### Changes

**4.1 Add "Account" column to `incomingEmails` config `itemsTable`**
- **File:** `apps/base-app/src/data/config/incomingEmails.ts`
- Add to `itemsTable.values` (before `aiDraftStatus`):
  ```typescript
  { key: "account", value: "integrationId.email" }
  ```

**4.2 Add "Account" to read form**
- **File:** `apps/base-app/src/data/config/incomingEmails.ts`
- Add to `forms.read.values`:
  ```typescript
  { name: "integrationId.email", label: "Account", type: "text", validation: "textAllowEmptyString" }
  ```

### Verify
1. Navigate to unified "Inbox" -> "account" column visible showing source email address
2. Each row displays the correct email address from the populated `integrationId`
3. Per-integration inboxes do NOT show this column (they filter it out since it's always the same value — or the column can remain, showing the same email for all rows, which is harmless)

---

## Files Modified (Summary)

| Session | File | Change |
|---|---|---|
| 1 | `packages/web_auth/src/server/configFilter.ts` | Add `permissionCategory` support (use for permission lookups instead of config key) |
| 1 | `apps/base-app/src/app/api/getData/route.ts` | Add `permissionCategory` support + config-level `populate` passthrough |
| 2 | `apps/base-app/src/app/api/email/connect/gmail/route.ts` | Remove single-integration guard (delete ~7 lines) |
| 2 | `apps/base-app/src/data/models/IncomingEmail.model.ts` | Add index `{ tenantId, integrationId, receivedAt }`, fix index missing `tenantId` |
| 2 | `apps/base-app/src/data/config/incomingEmails.ts` | Add `populate: { path: "integrationId", select: "email" }` |
| 3 | `apps/base-app/src/DashboardContext.tsx` | Fetch integrations, generate per-integration configs with `permissionCategory`, merge into config object |
| 3 | `apps/base-app/src/data/config/incomingEmails.ts` | Update `navOrder` to 50 |
| 3 | `apps/base-app/src/data/config/discardedEmails.ts` | Update `navOrder` to 999 |
| 4 | `apps/base-app/src/data/config/incomingEmails.ts` | Add "account" column (`integrationId.email`) to table + read form |
| 5 | `packages/web_auth/README.md` | Document `permissionCategory` config property |
| 5 | `packages/db/README.md` | Document config-level `populate` support |
| 5 | `packages/email-integrations/README.md` | Document multi-integration support, dynamic config injection, indexes |
| 5 | Root `README.md` or architecture docs | Document "Dynamic Config Injection" as a reusable pattern |

## What Does NOT Need to Change

- EmailIntegration model / config / RBAC
- Webhook handler (`handler.ts`)
- Watch renewal (`renewExpiringWatches.ts`)
- AI pipeline
- OAuth callback route (`callback/gmail/route.ts`)
- Dashboard layout (`layout.tsx`)
- SideNav component
- Category page (`[category]/page.tsx`)
- `discardedEmails` config (except `navOrder`)
- IncomingEmail model schema (no new fields — only indexes)

---

## AI Decoupling Compatibility

This plan is designed to avoid tightening the coupling between email and AI. The following constraints apply:

### Current Coupling Points (Pre-existing, Not Introduced by This Plan)
- `aiDraftStatus` on IncomingEmail — makes the email model responsible for tracking AI state
- `integrationId` on AiEmailDraft — hard reference to EmailIntegration
- `afterNew` hook on `incomingEmails` config — schedules `AI_CLASSIFY` job with `integrationId`

### Constraints for This Plan
1. **No new AI-coupled fields on IncomingEmail** — `integrationEmail` denormalization was dropped partly for this reason
2. **Dynamic configs exclude AI columns** — `aiDraftStatus` is filtered out of per-integration inbox `itemsTable`. When AI is decoupled and `aiDraftStatus` is removed from IncomingEmail, the dynamic config generator requires zero changes
3. **No new consumers of `AiEmailDraft.integrationId`** — each new consumer increases the cost of the future decoupling

### Future AI Decoupling Will Need To
- Remove `aiDraftStatus` from IncomingEmail model (AI layer owns all AI state)
- Replace `integrationId` on AiEmailDraft with a polymorphic `sourceType` + `sourceId` pattern
- Update the `incomingEmails` static config to remove `aiDraftStatus` from `itemsTable` and forms
- The AI state currently shown in the email inbox would instead be fetched by joining AiEmailDraft via `incomingEmailId` at query time

These are **not part of this plan** but are documented here to prevent this plan from making the future work harder.

---

## Session 5 — Documentation

**Goal:** Update all relevant READMEs to document the new capabilities introduced across Sessions 1-4.

### Changes

**5.1 Update `packages/web_auth/README.md`**
- Document the new `permissionCategory` config property
- Explain when to use it (dynamic configs, multi-config single-model patterns where configs should inherit permissions from a base category)
- Add example showing dynamic config with `permissionCategory: "incomingEmails"`

**5.2 Update `packages/db/README.md`**
- Document config-level `populate` support in `getData`
- Explain that configs can now define `populate` at the root level and it's passed through to `getDataFromDb`
- Add example showing `populate: { path: "integrationId", select: "email" }`

**5.3 Update `packages/email-integrations/README.md`**
- Document multi-integration support (the single-integration guard removal)
- Document the dynamic config injection pattern for per-integration inboxes
- Document the index additions on IncomingEmail (`{ tenantId, integrationId, receivedAt }`)
- Document edge cases (reconnect behavior, disconnect mid-session, webhook after disconnect)

**5.4 Update root `README.md` or architecture docs (if applicable)**
- Add a section on "Dynamic Config Injection" as a pattern — it's now a reusable approach for any runtime-generated multi-config single-model use case
- Reference the `permissionCategory` field as part of the pattern

### Verify
1. All mentioned README files exist and are updated
2. Code examples in documentation match the actual implementation
3. No stale references to `integrationEmail` denormalization pattern

---

## Edge Cases and Known Behaviors

| Scenario | Behavior | Notes |
|---|---|---|
| Same email CC'd to two connected accounts | Two separate IncomingEmail records created | Gmail assigns different `messageId` per recipient — no uniqueness violation |
| Integration deleted mid-session (WebSocket up) | Nav item disappears via `secureBroadcast` | Config generator re-runs, omits disconnected integration |
| Integration deleted mid-session (WebSocket down) | Nav item shows empty inbox | Corrects on page refresh or WebSocket reconnect |
| OAuth reconnect with different email | New integration created, old stays disconnected | Historical emails remain under old `integrationId`, invisible in new inbox (correct behavior) |
| Gmail push after disconnect | Webhook handler finds no `{ email, status: "connected" }` match, discards silently | Google continues pushing until watch expires — these are harmless no-ops |
| Ingest worker in flight when integration is deleted | IncomingEmail created with orphaned `integrationId` | Low probability; orphaned records still appear in unified Inbox (filtered by `tenantId`, not `integrationId`). Per-integration inbox for deleted integration won't exist in nav. |
| Zero connected integrations | "Emails" parent shows only "Inbox" (empty) + "Discarded" | No dynamic inboxes generated. Consider adding a "connect an account" prompt in a future UX pass. |
| 10+ connected integrations | `navOrder` 101-110+, no collisions | Integer spacing eliminates the float overflow problem from the original plan |
