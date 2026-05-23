# Scoping: Migrate queue-management to Config-Driven Dashboard UI

**Created:** 2026-05-23
**Status:** draft — requires user decisions before implementation planning

## Current Implementation

queue-management is a fully custom admin page with:

- **Custom page:** `apps/base-app/src/app/dashboard/[tenantSlug]/queue-management/page.tsx`
- **Custom hook:** `apps/base-app/src/hooks/useQueuePolling.ts` — 5s interval, visibility-aware (pauses on hidden tab, resumes with immediate fetch on restore)
- **Custom components:**
  - `QueueDashboard.tsx` — pure presentation: health badge, active job counter, per-queue drain buttons, jobs table with per-job retry/remove buttons, state color coding
  - `QueueConfirmDialog.tsx` — generic confirmation modal (shadcn Dialog + SolidButton)
- **API endpoints:**
  - `GET /api/admin/queue` — returns live Redis state: `{ queues: SanitizedJobSummary[], activeCount: number, available: boolean, queueNames: string[] }`
  - `POST /api/admin/queue/[action]` — destructive actions: `drain`, `retry`, `remove`. Body: `{ queueName, jobId?, confirm: true }`
- **Hard-coded nav entry** in `layout.tsx` (lines 270–283): conditional on system tenant + owner role

## Challenges

### 1. Non-flat API response shape

The GET endpoint returns a nested object (`{ queues, activeCount, available, queueNames }`), not a flat array. The standard `useDataFetcher` expects `{ result: { value: [...] } }` — a flat list. `dataSource.getAll` cannot consume this response without transformation.

### 2. Destructive write actions

The page has three write operations (drain, retry, remove) that don't map to standard CRUD (create/update/delete). These are queue-specific actions routed through `POST /api/admin/queue/[action]`. The standard dashboard has no concept of custom action buttons with confirmation dialogs.

### 3. Live Redis polling

`useQueuePolling` polls every 5 seconds with visibility awareness. The standard `useDashboardData` is a one-shot fetch with no polling primitive. The data is live Redis state, not persisted MongoDB documents.

### 4. No config file exists

There is no `queue-management.ts` config. The category would need to be scaffolded from scratch via the `new-config-category` skill, but there's no underlying MongoDB model — the data comes from Redis.

### 5. Custom UI components

`QueueDashboard.tsx` renders a complex layout that doesn't map to the standard table:
- Health badge (Healthy / Degraded / Redis unavailable)
- Active job counter card
- Per-queue action buttons (drain) — disabled when Redis is down
- Jobs table with state color coding and per-row action buttons (retry for failed jobs, remove for any)

The standard `itemsTable` renders flat tabular data with column definitions. The queue dashboard is a composite view with status cards + action buttons + a table.

## Migration Options

### Option A: Extend `dataSource` with `responseTransformer`

Add a `dataSource.responseTransformer` config field that maps a non-flat API response to the `{ result: { value: [...] } }` shape expected by `useDataFetcher`.

**Pros:**
- Stays fully config-driven — no custom page needed for the table portion
- Reusable for future categories with non-standard API responses
- Nav, auth, and routing come for free from the config system

**Cons:**
- Only solves the response shape problem — does not address polling, action buttons, health badge, or active counter
- Would still need a custom component for the non-table parts (health badge, active counter, drain buttons)
- Adds complexity to the `dataSource` contract for a single use case

**Verdict:** Insufficient on its own. The table is only one part of the page.

### Option B: Config category with custom `itemsTable` renderer

Create a config category with `dataSource.getAll` but inject `QueueDashboard.tsx` as a custom renderer via a config field (e.g., `customCategoryPage` or `itemsTable.component`).

**Pros:**
- Reuses nav/auth/routing machinery from the config system
- Keeps the custom rendering intact — no loss of health badge, action buttons, etc.
- `navParent: "system-admin"` replaces the hard-coded nav entry
- Clear pattern for future categories that need fully custom rendering but standard nav/auth

**Cons:**
- Requires adding a `customCategoryPage` (or similar) config field to the platform — new infrastructure
- The custom component still owns data fetching (polling) and actions — only nav/routing moves to config
- The config category would have no `forms`, no standard `itemsTable`, no model — it's a shell

**Verdict:** Best balance. Moves nav and routing to config-driven while preserving the custom UI. The new config field is small and reusable.

### Option C: Leave entirely custom

Keep the current custom page, hook, and components as-is. Accept the duplication of the hard-coded nav entry.

**Pros:**
- Zero risk — nothing changes
- No new infrastructure needed

**Cons:**
- Hard-coded nav entry remains in `layout.tsx`
- Pattern inconsistency: two sibling categories are config-driven, one isn't
- If the "System admin" parent stub is ever migrated to config, queue-management blocks it

**Verdict:** Acceptable short-term. The duplication cost is low (one nav entry). Revisit when/if the parent stub migration happens.

## Open Decisions (Require User Input)

### 1. Which option to pursue?

- **Option B (recommended):** adds a `customCategoryPage` config field and creates a minimal config category that delegates rendering to `QueueDashboard.tsx`. Nav/auth/routing become config-driven; the custom UI stays.
- **Option C:** defer entirely. Low cost, low risk.
- **Option A:** only viable if combined with significant additional work on polling and action buttons.

### 2. If Option B: what should the config field be called?

Candidates: `customCategoryPage`, `customRenderer`, `pageComponent`. This field would accept a React component reference and render it instead of the standard table/form UI.

### 3. Polling strategy

If migrating, should `useQueuePolling` remain a standalone hook owned by the custom component, or should polling be added as a `dataSource` capability (e.g., `dataSource.pollInterval: 5000`)? The latter is more general but adds complexity to `useDataFetcher`.

**Recommendation:** Keep polling in the custom component. Adding a polling primitive to `dataSource` is a larger platform change that should be driven by multiple use cases, not just this one.

### 4. Action button surface

The drain/retry/remove actions are queue-specific and don't map to standard CRUD. If migrating, these stay inside the custom component. No config-level action mapping needed.

### 5. Confirmation dialog

`QueueConfirmDialog.tsx` is already a generic component using SolidButton + shadcn Dialog. It can stay as-is regardless of migration option. No mapping to a standard pattern needed.

## Recommendation

**Short-term (this plan):** Option C — leave as-is. The cost of the hard-coded nav entry is one block in `layout.tsx`. The custom page is well-structured (thin page, custom hook, pure presentation component) and doesn't create maintenance burden.

**Medium-term (future plan):** Option B — when there's a second category that needs custom rendering, introduce the `customCategoryPage` config field and migrate queue-management at the same time. This avoids building infrastructure for a single use case.
