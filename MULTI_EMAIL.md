# Plan: Enable Multiple Email Integrations Per Tenant (Separate Inboxes)

## Context

Currently, each tenant can only connect one Gmail account. This is artificially limited by a single guard in the connect route — the underlying architecture (models, webhook handler, ingest worker, watch renewal) already supports multiple integrations per tenant. Each connected email should appear as its own inbox under the "Emails" nav section.

## What Already Works for Multi-Integration (No Changes Needed)

- **Model unique index** `{ tenantId, provider, email }` — allows multiple emails per tenant
- **Webhook handler** — resolves by `{ email, status: "connected" }`
- **Ingest worker** — loads by `{ _id: integrationId }`
- **Watch renewal** — processes ALL connected integrations
- **IncomingEmails model** — already has `integrationId` field
- **AI pipeline** — already scoped by `integrationId`
- **OAuth callback** — already handles reconnect via upsert
- **emailIntegrations config** — already shows all integrations in a list

## Architectural Approach: Dynamic Config Injection

Instead of hardcoding nav items in the layout (which couples it to the email domain), we generate per-integration config objects at the `DashboardContext` level — reusing the `incomingEmails` config shape with `defaultFilters: { integrationId: id }`. This follows the same pattern as `discardedEmails` (multi-config single-model), just generated at runtime.

The layout, nav builder, `[category]` page, and data-fetching layer require **zero changes**.

**Result sidebar:**
```
Emails
  ├── Inbox              (all emails, static config)
  ├── john@company.com   (generated config, filtered by integrationId)
  ├── support@company.com(generated config, filtered by integrationId)
  ├── Discarded          (static config, filtered by mailboxFolder)
  └── ⚙ Settings
```

---

## Session 1 — Unlock Multi-Integration (Backend)

**Goal:** Remove the single-integration limit and prepare the data model. After this session, a tenant can connect multiple Gmail accounts and emails are tagged with their source account.

### Changes

**1.1 Remove the single-integration guard**
- **File:** `apps/base-app/src/app/api/email/connect/gmail/route.ts` (lines 30-37)
- Delete the block that checks for existing connected integrations and throws `"A Gmail account is already connected. Disconnect it first."`
- The callback route already handles same-email reconnect via upsert. The unique index `{ tenantId, provider, email }` prevents true duplicates.

**1.2 Add `integrationEmail` to IncomingEmail model**
- **File:** `apps/base-app/src/data/models/IncomingEmail.model.ts`
- Add field: `integrationEmail: { type: String, default: null }`
- This denormalizes `integration.email` onto each incoming email so we can display/filter by source account without a join.

**1.3 Populate `integrationEmail` during ingestion**
- **File:** `packages/email-integrations/src/workers/emailIngestWorker.ts` (~line 148)
- Add `integrationEmail: integration.email` to the data object passed to `addItemToDb`.

### Verify
1. Connect Gmail account A -> doc created with `status: "connected"`
2. Connect Gmail account B -> second doc created, **no error**
3. Pub/Sub push for account A -> `incomingEmails` doc created with `integrationEmail: "accountA@gmail.com"`
4. Pub/Sub push for account B -> `incomingEmails` doc created with `integrationEmail: "accountB@gmail.com"`
5. Disconnect account A -> only A affected, B continues working
6. Reconnect account A -> existing doc upserted (no duplicate)
7. `vitest run packages/email-integrations` — all existing tests pass

---

## Session 2 — Dynamic Config Injection (Frontend — Per-Integration Inboxes)

**Goal:** Each connected email account appears as its own inbox in the sidebar, generated via config injection at the context level. No layout or nav changes needed.

### Changes

**2.1 Generate per-integration configs in DashboardContext**
- **File:** `apps/base-app/src/DashboardContext.tsx`
- At the point where configs are assembled (after tenant resolution, before passing to `DashboardDataContainer`):
  1. Fetch connected `emailIntegrations` for the active tenant (add a `useDashboardData` call)
  2. For each connected integration, generate a config object:
     ```typescript
     function generateIntegrationInboxConfig(integration: any, index: number) {
         return {
             data: {
                 name: "incomingEmails",                          // same DB collection
                 model: "incomingEmails",                         // same model
                 configName: `emailAccount_${integration._id}`,   // unique config identity
                 singularName: "Email",
                 pluralName: integration.email,                    // nav label = email address
                 icon: FaInbox,
                 navParent: "emails",
                 navOrder: 1 + (index + 1) * 0.1,                // 1.1, 1.2 (between Inbox=1 and Discarded=2)
             },
             defaultFilters: {
                 integrationId: integration._id,
                 mailboxFolder: { $ne: "discarded" },
             },
             itemsTable: incomingEmailsConfig.itemsTable,         // reuse from static config
             forms: incomingEmailsConfig.forms,                   // reuse from static config
         };
     }
     ```
  3. Merge generated configs into the config object alongside static configs
  4. The existing nav builder loop in `layout.tsx` picks them up automatically

**2.2 Register generated config metadata**
- **File:** `apps/base-app/src/DashboardContext.tsx`
- Add entries to `configMetadata` for each generated config (for icons) at the same point where configs are generated.

**Config refresh on connect/disconnect:** `useDashboardData` provides real-time updates via `secureBroadcast`. When a user connects or disconnects an account, the integration list updates and the generated configs rebuild automatically.

### Verify
1. With 2 connected accounts, sidebar shows: Emails > Inbox, accountA@gmail.com, accountB@gmail.com, Discarded
2. Click "accountA@gmail.com" -> shows only that account's emails (filtered by `integrationId`)
3. Click "Inbox" -> shows all emails from all integrations
4. Click "Discarded" -> still works (no regression)
5. Disconnect account A -> nav item disappears automatically
6. Reconnect account A -> nav item reappears

---

## Session 3 — Unified Inbox Enhancement

**Goal:** Add the `integrationEmail` column to the unified "Inbox" view so users can see which account each email came from.

### Changes

**3.1 Add `integrationEmail` column to incomingEmails config**
- **File:** `apps/base-app/src/data/config/incomingEmails.ts`
- Add to `itemsTable.values`:
  ```typescript
  { key: "account", value: "integrationEmail" }
  ```
- Add to `forms.read.values`:
  ```typescript
  { name: "integrationEmail", label: "Account", type: "text", validation: "textAllowEmptyString" }
  ```

### Verify
1. Navigate to unified "Inbox" -> "account" column visible showing source email address
2. Each row displays the correct `integrationEmail` value
3. Filter by "account" column works (using existing DataFilter)

---

## Files Modified (Summary)

| Session | File | Change |
|---|---|---|
| 1 | `apps/base-app/src/app/api/email/connect/gmail/route.ts` | Remove single-integration guard (delete 7 lines) |
| 1 | `apps/base-app/src/data/models/IncomingEmail.model.ts` | Add `integrationEmail` field |
| 1 | `packages/email-integrations/src/workers/emailIngestWorker.ts` | Populate `integrationEmail` during ingestion |
| 2 | `apps/base-app/src/DashboardContext.tsx` | Fetch integrations, generate per-integration configs, merge into config object |
| 3 | `apps/base-app/src/data/config/incomingEmails.ts` | Add `integrationEmail` column to table + read form |

## What Does NOT Need to Change

- EmailIntegration model / config / RBAC
- Webhook handler (`handler.ts`)
- Watch renewal (`renewExpiringWatches.ts`)
- AI pipeline
- OAuth callback route (`callback/gmail/route.ts`)
- Dashboard layout (`layout.tsx`)
- SideNav component
- Category page (`[category]/page.tsx`)
- `discardedEmails` config
