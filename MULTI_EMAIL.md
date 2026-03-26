# Plan: Enable Multiple Email Integrations Per Tenant

## Context

Currently, each tenant can only connect one Gmail account. This is artificially limited by a single guard in the connect route — the underlying architecture (models, webhook handler, ingest worker, watch renewal) already supports multiple integrations per tenant. Users filter by account using the existing category filter system on the "Account" column.

This plan is designed with AI decoupling in mind: decisions here avoid tightening the coupling between email and AI.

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
- **Category filters** — existing filter UI on category pages already supports filtering by any visible column

## Architectural Approach: Denormalized Account Field + Existing Filters

Add `integrationEmail` as a denormalized string field on IncomingEmail, snapshotted from the integration at ingest time. Add it as a column in the config. Users filter by account using the existing category filter UI — no new platform concepts, no populate, no route changes, no nav changes.

**Sidebar (unchanged):**
```
Emails
  ├── Inbox        (all emails, filter by "Account" column)
  ├── Discarded
  └── Settings
```

**Why denormalize is safe here:**
- The integration email is set at connect time and essentially never changes
- If someone reconnects with a different email, it creates a new integration doc (different `{ tenantId, provider, email }` unique key) — old emails correctly keep the old address
- Not running live yet, so no backfill needed

---

## Session 1 — Backend: Unlock Multi-Integration + Model Changes ✅ DONE

**Goal:** Remove the single-integration limit, add `integrationEmail` field, fix indexes. After this session, a tenant can connect multiple Gmail accounts.

### Changes

**1.1 Remove the single-integration guard**
- **File:** `apps/base-app/src/app/api/email/connect/gmail/route.ts` (lines 30-37)
- Delete the block that checks for existing connected integrations and throws `"A Gmail account is already connected. Disconnect it first."`
- The callback route already handles same-email reconnect via upsert. The unique index `{ tenantId, provider, email }` prevents true duplicates.

**1.2 Add `integrationEmail` field to IncomingEmail model**
- **File:** `apps/base-app/src/data/models/IncomingEmail.model.ts`
- Add field:
  ```typescript
  integrationEmail: { type: String, default: null },
  ```

**1.3 Snapshot `integrationEmail` at ingest time**
- **File:** `packages/email-integrations/src/workers/emailIngestWorker.ts` (line 146-156)
- Add `integrationEmail: integration.email` to the `addItemToDb` data object:
  ```typescript
  const inserted = await addItemToDb({
      category: "incomingEmails",
      data: {
          tenantId,
          integrationId,
          integrationEmail: integration.email,  // NEW: snapshot
          provider: "gmail",
          ingestionStatus: "ingested",
          ...normalized,
      },
      models,
  });
  ```
- `integration.email` is already available — the integration object is loaded at line 40 and used at line 83.

**1.4 Add missing index on `{ tenantId, integrationId }`**
- **File:** `apps/base-app/src/data/models/IncomingEmail.model.ts`
- Add compound index:
  ```typescript
  { tenantId: 1, integrationId: 1, receivedAt: -1 }
  ```
- **Why:** Per-integration filtering queries `{ tenantId, integrationId }`. Without this index, these queries perform full collection scans.

**1.5 Fix pre-existing broken index (missing `tenantId`)**
- **File:** `apps/base-app/src/data/models/IncomingEmail.model.ts`
- Replace the existing index:
  ```typescript
  // Before:
  { mailboxFolder: 1, aiDraftStatus: 1, receivedAt: -1 }

  // After:
  { tenantId: 1, mailboxFolder: 1, aiDraftStatus: 1, receivedAt: -1 }
  ```
- **Why:** The current index lacks `tenantId`, violating the multi-tenant isolation invariant.

### Verify
1. Connect Gmail account A -> doc created with `status: "connected"`
2. Connect Gmail account B -> second doc created, **no error**
3. Pub/Sub push for account A -> `incomingEmails` doc created with `integrationEmail: "accountA@gmail.com"`
4. Pub/Sub push for account B -> `incomingEmails` doc created with `integrationEmail: "accountB@gmail.com"`
5. Disconnect account A -> only A affected, B continues working
6. Reconnect account A -> existing doc upserted (no duplicate)
7. All existing tests pass

---

## Session 2 — Frontend: "Account" Column in Configs ✅ DONE

**Goal:** Add the "Account" column to inbox and discarded configs so users can see and filter by which account each email came from.

### Changes

**2.1 Add "Account" column to `incomingEmails` config**
- **File:** `apps/base-app/src/data/config/incomingEmails.ts`
- Add to `itemsTable.values`:
  ```typescript
  { key: "account", value: "integrationEmail" }
  ```
- Add to `forms.read.values`:
  ```typescript
  { name: "integrationEmail", label: "Account", type: "text", validation: "textAllowEmptyString" }
  ```

**2.2 Add "Account" column to `discardedEmails` config**
- **File:** `apps/base-app/src/data/config/discardedEmails.ts`
- Same column addition to `itemsTable.values` and `forms.read.values`.

### Verify
1. Navigate to "Inbox" -> "Account" column visible showing source email address
2. Use the existing category filter on "Account" -> filters to emails from that account only
3. Navigate to "Discarded" -> "Account" column also visible

---

## Session 3 — Documentation ✅ DONE

**Goal:** Update relevant READMEs.

### Changes

**3.1 Update `packages/email-integrations/README.md`**
- Document multi-integration support (single-integration guard removal)
- Document `integrationEmail` denormalization pattern
- Document index additions on IncomingEmail
- Document edge cases (reconnect behavior, disconnect, webhook after disconnect)

### Verify
1. README exists and is updated
2. Code examples match actual implementation

---

## Files Modified (Summary)

| Session | File | Change |
|---|---|---|
| 1 | `apps/base-app/src/app/api/email/connect/gmail/route.ts` | Remove single-integration guard (delete ~7 lines) |
| 1 | `apps/base-app/src/data/models/IncomingEmail.model.ts` | Add `integrationEmail` field, add index `{ tenantId, integrationId, receivedAt }`, fix index missing `tenantId` |
| 1 | `packages/email-integrations/src/workers/emailIngestWorker.ts` | Snapshot `integration.email` into `integrationEmail` field |
| 2 | `apps/base-app/src/data/config/incomingEmails.ts` | Add "Account" column (`integrationEmail`) to table + read form |
| 2 | `apps/base-app/src/data/config/discardedEmails.ts` | Add "Account" column |
| 3 | `packages/email-integrations/README.md` | Document multi-integration support |

## What Does NOT Need to Change

- EmailIntegration model / config / RBAC
- Webhook handler (`handler.ts`)
- Watch renewal (`renewExpiringWatches.ts`)
- AI pipeline
- OAuth callback route (`callback/gmail/route.ts`)
- Dashboard layout (`layout.tsx`)
- DashboardContext
- SideNav component
- Category page (`[category]/page.tsx`)
- `getData` route
- `navOrder` on any config
- No new platform concepts

---

## AI Decoupling Compatibility

This plan is designed to avoid tightening the coupling between email and AI.

### LLM Layer Decoupling — Already Complete
The LLM provider layer has been decoupled via DECOUPLING_AI.md (steps 1-4). `@moix197/ai` is now a generic AI service package, and `@moix197/ai-email` consumes it as an adapter layer. This decoupling touched only the ai-email pipeline internals and created the new ai package — **no overlap with MULTI_EMAIL.md files**.

### Remaining Domain-Model Coupling Points (Pre-existing, Not Introduced by This Plan)
- `aiDraftStatus` on IncomingEmail — makes the email model responsible for tracking AI state
- `integrationId` on AiEmailDraft — hard reference to EmailIntegration
- `afterNew` hook on `incomingEmails` config — schedules `AI_CLASSIFY` job with `integrationId`

### Constraints for This Plan
1. **`integrationEmail` is email-domain, not AI-domain** — it's a property of the email source, not AI processing. It stays on IncomingEmail regardless of AI decoupling.
2. **No new consumers of `AiEmailDraft.integrationId`** — each new consumer increases the cost of the future decoupling.

### Remaining Domain-Level Decoupling Will Need To
- Remove `aiDraftStatus` from IncomingEmail model (AI layer owns all AI state)
- Replace `integrationId` on AiEmailDraft with a polymorphic `sourceType` + `sourceId` pattern
- Update the `incomingEmails` static config to remove `aiDraftStatus` from `itemsTable` and forms

These are **not part of this plan** but are documented here to prevent this plan from making the future work harder.

---

## Edge Cases and Known Behaviors

| Scenario | Behavior | Notes |
|---|---|---|
| Same email CC'd to two connected accounts | Two separate IncomingEmail records created | Gmail assigns different `messageId` per recipient — no uniqueness violation |
| OAuth reconnect with different email | New integration created, old stays disconnected | Historical emails keep old `integrationEmail` (correct — they came from that address) |
| Gmail push after disconnect | Webhook handler finds no `{ email, status: "connected" }` match, discards silently | Google continues pushing until watch expires — harmless no-ops |
| Ingest worker in flight when integration is deleted | IncomingEmail created with orphaned `integrationId` | Low probability; record still appears in unified Inbox with correct `integrationEmail` |
| Zero connected integrations | Inbox is empty, no "Account" values to filter by | Normal empty state |
| 10+ connected integrations | All accounts' emails in one inbox, filterable by "Account" column | Existing filter UI handles this naturally |
