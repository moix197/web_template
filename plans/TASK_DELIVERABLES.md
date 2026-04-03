# Plan: Workflow Simplification — Plan-Driven Auto-Generation

## Context

Users coming from Excel find the current workflow overwhelming: they must manually create projects, tasks, and deliverables as separate steps. There's cognitive overload from two separate "Create Task" flows — one on shooting sessions (filming) and one on deliverables (editing). Shooting sessions are currently embedded as `segments[]` inside the Wedding document, making them hard to query, assign, or filter independently.

**Goal:** Create Project → everything auto-appears (shoot sessions, deliverables, all tasks). Users just fill in details as they go.

**Key architectural changes:**
1. Shooting sessions become a standalone `shoot_sessions` collection (extracting from `weddings.segments[]`). Named generically for reuse across videography and photography. A shoot session is a **calendar container** (label, date, kind, status); all time/location/contact data lives in `stops[]`.
2. Plan selection is optional during project creation. If selected, everything auto-generates immediately. If not, user can apply a plan later from the project detail page.

**What plans define (only 2 arrays):**
- `includedSessions` — shoot sessions with kinds and counts (1x full wedding day, 1x rehearsal)
- `includedDeliverables` — what the client gets (Highlight Film, Documentary, etc.)

**Tasks are never defined in the plan.** They are a side effect:
- Each shoot session auto-creates a **filming task**
- Each deliverable auto-creates an **edit task**
- Any other tasks (audio, backup, etc.) are created manually from the project as needed

**New project creation flow:**
```
CREATE PROJECT (form: title, client, plan [optional], stage, priority)
  │
  ├─> Wedding auto-created (existing behavior)
  ├─> Membership auto-created (existing behavior)
  │
  └─> IF plan selected:
        Applied Plan auto-created
          ├─> N shoot_sessions created (empty shells with kind/label)
          │     └─> Each auto-creates a linked filming task
          └─> N applied_deliverables created
                └─> Each auto-creates a linked edit task

User lands on project detail with everything populated.
Fills in shoot session stops (dates, locations) → filming tasks auto-mirror.
```

**If no plan selected at creation:**
```
User lands on project detail (just wedding + membership).
Can apply a plan later from the "Applied Plans" section → same auto-generation triggers.
Can also create shoot sessions, deliverables, or tasks manually anytime.
```

**Relationship diagram:**
```
Plan (TEMPLATE — defines what gets created)
    ├── includedSessions:     [{kind:"full", label:"Wedding Day", count:1}]
    └── includedDeliverables: [{name:"Highlight Film"}, {name:"Documentary"}]


Project (OWNS everything)
    │
    ├──> Wedding (couple info, city)
    │
    ├──> Applied Plan (pricing snapshot — just records which plan was applied)
    │
    ├──> Shoot Sessions (belong to project, auto-created FROM plan template)
    │        ├── "Wedding Day" (kind: full, status: pending)
    │        │     ├── stops[]: getting ready @ hotel, ceremony @ church, reception @ venue
    │        │     └──> linked Filming Task (auto-created, mirrors dates)
    │        └── "Rehearsal Dinner" (kind: rehearsal, status: pending)
    │              ├── stops[]: rehearsal @ church
    │              └──> linked Filming Task
    │
    ├──> Applied Deliverables (belong to project, auto-created FROM plan template)
    │        ├── "Highlight Film" (status: draft, versions: [v1])
    │        │     └──> linked Edit Task (auto-created)
    │        └── "Documentary" (status: draft, versions: [v1])
    │              └──> linked Edit Task (auto-created)
    │
    └──> Tasks (belong to project)
             ├── "Wedding Day - filming"    ← auto from shoot session
             ├── "Rehearsal - filming"      ← auto from shoot session
             ├── "Highlight Film"           ← auto from deliverable
             ├── "Documentary"              ← auto from deliverable
             └── "Audio mix"               ← manually created
```

---

## Phase 1: Add `includedSessions` and `includedDeliverables` to Plans ✅ DONE

### 1A. Model: `Plans.model.ts`

Add after `features` array (~line 76):

```typescript
includedSessions: [
    {
        label: { type: String },                       // "Wedding Day", "Rehearsal Dinner"
        kind: { type: String, required: true },        // "full", "rehearsal", "prep", "photoshoot", "other"
        count: { type: Number, default: 1 },           // how many of this kind
    },
],
includedDeliverables: [
    {
        deliverableId: { type: Types.ObjectId, ref: "Deliverable" },
        name: { type: String },
    },
],
```

> **System vs tenant plans:** System plans use name-only entries (no `deliverableId` FK). Sessions are always name-based, so they work for both.

**File:** `apps/base-app/src/data/models/Plans.model.ts`

### 1B. Config: `plans.ts`

Add both arrays to `forms.read.values`:
```typescript
{ name: "includedSessions" },
{ name: "includedDeliverables" },
```

> **Important:** Both must be in `forms.read.values` — the `newItemsFromArray` hook re-fetches the plan via the config's read contract. If missing, the arrays will be empty and nothing auto-creates.

Add `includedDeliverables` arrayList (same pattern as `features`):
```typescript
{
    name: "includedDeliverables",
    sectionTitle: "Included Deliverables",
    sectionTitleSingular: "Deliverable",
    useDrawerToUpdate: true,
    itemsTable: {
        values: [
            { key: "Name", value: "name" },
            { key: "menu", value: "quickMenu" },
        ],
    },
    values: [
        {
            name: "deliverableId",
            label: "Select Deliverable",
            type: "searchableSelect",
            validation: "text",
            keyToUseAsValue: "_id",
            keyToDisplay: "name",
            options: "deliverables",
            optionsFilter: { key: "status", value: "active" },
        },
        {
            name: "name",
            label: "Display Name (override)",
            type: "text",
            validation: "textAllowEmptyString",
        },
    ],
},
```

Add `includedSessions` arrayList:
```typescript
{
    name: "includedSessions",
    sectionTitle: "Shoot Sessions",
    sectionTitleSingular: "Shoot Session",
    useDrawerToUpdate: true,
    itemsTable: {
        values: [
            { key: "Label", value: "label" },
            { key: "Kind", value: "kind" },
            { key: "Count", value: "count" },
            { key: "menu", value: "quickMenu" },
        ],
    },
    values: [
        { name: "label", label: "Day Label", type: "text", validation: "textAllowEmptyString",
          helperText: "e.g. 'Wedding Day', 'Rehearsal Dinner'" },
        {
            name: "kind",
            label: "Day Kind",
            type: "select",
            validation: "text",
            options: ["full", "rehearsal", "prep", "photoshoot", "other"],
        },
        { name: "count", label: "How many", type: "number", validation: "number" },
    ],
},
```

**File:** `apps/base-app/src/data/config/plans.ts`

### 1C. Tests

Minimal — no custom code to unit test here, just model + config additions. Verification is manual: create/update a plan with the new arrays, confirm both `includedSessions` and `includedDeliverables` persist and render in the UI.

---

## Phase 2: Create `shoot_sessions` as Standalone Collection ✅ DONE

Extract shooting sessions from `weddings.segments[]` into their own category. Named `shoot_sessions` for reuse across videography and photography industries.

### 2A. Model: `ShootSession.model.ts` (NEW FILE)

A shoot session is a **calendar container** — it holds the label, date, kind, and status. ALL time/location/contact data lives in `stops[]`. Even a simple single-location day has one stop. This keeps the data model consistent — there's never ambiguity about "where's the real data."

```typescript
interface ShootSessionStop {
    _id?: Types.ObjectId;
    kind: string;           // "getting_ready" | "ceremony" | "reception" | "party" | "photoshoot" | "prep" | "other"
    startAt?: Date;
    endAt?: Date;
    hours?: number;         // duration of this stop
    location?: {
        name?: string;
        address?: string;
        geo?: { lat: number; lng: number };
        room?: string;
    };
    contacts?: Array<{
        contactId?: Types.ObjectId;
        role?: string;
        display?: { name?: string; email?: string; phone?: string };
        notes?: string;
    }>;
    notes?: string;
}

interface ShootSessionDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    seqId: number;

    // Parent reference
    scope: string;              // "projects"
    scopeId: Types.ObjectId;    // project._id

    // Container fields — this is all the shoot session "owns"
    label?: string;             // "Wedding Day", "Rehearsal Dinner"
    kind: string;               // "full" | "rehearsal" | "prep" | "photoshoot" | "other"
    status: string;             // "pending" | "scheduled" | "completed" | "cancelled"
    date?: Date;                // calendar date (no time — just for sorting/grouping)
    notes?: string;

    // Computed from stops (auto-calculated, never set manually)
    startAt?: Date;             // earliest stop.startAt
    endAt?: Date;               // latest stop.endAt
    totalHours?: number;        // sum of all stop.hours

    // The day's timeline — ALL time/location/contact data lives here
    stops: ShootSessionStop[];

    createdAt: Date;
    updatedAt: Date;
}
```

> **No `linkedTaskId` on ShootSession.** The relationship is stored on the Task side via `meta.shootSessionId`. Storing it from both ends creates a sync obligation with no cleanup hook for task deletion. To find the linked task for a session, query `{ tenantId, "meta.shootSessionId": sessionId }` — efficient with the index defined below.

> **Mental model:**
> - Shoot session = a day on the calendar where filming happens
> - Stops = the timeline within that day
> - Simple rehearsal dinner → 1 shoot session, 1 stop
> - Full wedding day → 1 shoot session, 3 stops (getting ready, ceremony, reception)
> - Same structure, no special cases

**Pre-validate hook** (auto-calculate from stops):
```typescript
ShootSessionSchema.pre('validate', function () {
    if (this.stops?.length) {
        const withStart = this.stops.filter(s => s.startAt);
        const withEnd = this.stops.filter(s => s.endAt);
        if (withStart.length) this.startAt = new Date(Math.min(...withStart.map(s => s.startAt.getTime())));
        if (withEnd.length) this.endAt = new Date(Math.max(...withEnd.map(s => s.endAt.getTime())));
        this.totalHours = this.stops.reduce((sum, s) => sum + (s.hours || 0), 0);
    }
});
```

**Indexes:**
```typescript
ShootSessionSchema.index({ tenantId: 1, scopeId: 1 });
ShootSessionSchema.index({ tenantId: 1, date: 1 });
ShootSessionSchema.index({ tenantId: 1, seqId: 1 });
```

> **Required Task index:** Also add `{ tenantId: 1, "meta.shootSessionId": 1 }` to the Task model. The `afterUpdate` mirror hook queries by `meta.shootSessionId` on every stop update — without this index the query is a collection scan.

**Mongoose post-save hook** for recalculating project `eventDate`:
When any shoot session's `date` or `startAt` changes, query all shoot_sessions for the same project, find the earliest date, and update the project's `eventDate`. This replaces the current logic in `Weddings.model.ts` lines 272-332.

**File:** `apps/base-app/src/data/models/ShootSession.model.ts` (NEW)

### 2B. Config: `shoot_sessions.ts` (NEW FILE)

**beforeNew:**
```typescript
beforeNew: [
    {
        type: "addValue",
        userValues: {
            tenantId: "userTenant.tenantId._id",
        },
        staticValues: {
            status: "pending",
        },
    },
],
```

**afterNew — auto-create linked filming task:**
```typescript
afterNew: [
    {
        type: "newItem",
        category: "wedding_videography_tasks",
        triggerAfterHooks: true,
        staticValues: {
            scope: "projects",
            kind: "filming",
            status: "todo",
            priority: "normal",
            visibility: "private",
        },
        insertedItemValues: {
            scopeId: "scopeId",
            "meta.shootSessionId": "_id",
            "event.startAt": "startAt",     // auto-calculated from stops (may be empty initially)
            "event.endAt": "endAt",
        },
        userValues: {
            tenantId: "userTenant.tenantId._id",
        },
        // Title uses label if set, falls back to kind
        // e.g. "Wedding Day - shoot session" or "full - shoot session"
        modifiedValues: [
            {
                name: "title",
                rule: "appendText",
                valueToUse: "label",
                fallbackValueToUse: "kind",
                params: { appendValue: " - shoot session" },
            },
        ],
    },
    // Create relationship shoot_session → project
    {
        type: "newItem",
        category: "relationships",
        staticValues: {
            rel: "child_of",
            "from.kind": "shoot_sessions",
        },
        insertedItemValues: {
            "from.id": "_id",
            "to.id": "scopeId",
            "to.kind": "scope",
        },
        userValues: {
            tenantId: "userTenant.tenantId",
        },
    },
],
```

> **No backlink needed.** The Task stores `meta.shootSessionId`, which is the single source of truth for this relationship. To find the linked task, query `{ tenantId, "meta.shootSessionId": sessionId }`. No `linkedTaskId` field on ShootSession, no sync obligation, no dangling references.

**afterUpdate — mirror computed times to linked task:**
```typescript
afterUpdate: [
    {
        type: "updateItem",
        category: "wedding_videography_tasks",
        triggerFields: ["startAt", "endAt", "stops", "kind", "status", "date"],
        filter: { "meta.shootSessionId": "_id" },
        insertedItemValues: {
            "event.startAt": "startAt",  // computed from stops
            "event.endAt": "endAt",      // computed from stops
            dueAt: "date",               // calendar date as task due date
        },
    },
],
```

> When shoot session stops are updated, `startAt`/`endAt` are recalculated by the pre-validate hook, then the afterUpdate hook mirrors the computed values to the linked task. The task gets the day's overall time range — it doesn't need individual stop details (those live on the shoot session).

**Forms:**

The update form has two levels:
1. **Top-level fields:** label, kind, date, notes, status
2. **`stops` as embedded arrayList:** Each stop has kind, startAt, endAt, location (name, address, room), contacts, notes — shown as a timeline table sorted by startAt

The `itemsTable` on the category/related page shows: label (or kind), date, totalHours, status, number of stops.

**File:** `apps/base-app/src/data/config/shoot_sessions.ts` (NEW)

### 2C. Registration

- `apps/base-app/src/data/models/models.ts` — register `ShootSession` in `basicModels`
- `apps/base-app/src/data/config/configs.ts` — register `shoot_sessions` in `basicConfigs` and `dashboardConfig.weddings`
- `apps/base-app/src/data/config/videography_projects.ts` — add `shoot_sessions` as a `related` section (replacing/alongside segments display)

### 2D. Wedding model cleanup

Since the system isn't running yet, we can remove `segments[]` from the Wedding model immediately. The auto-calculated fields (`eventDate`, `coverageHours`, `primaryLocation`) move to the Mongoose post-save hook on `ShootSession` (2A above).

- Remove `segments` array and `Segment` interface from `Weddings.model.ts`
- Remove segment-related `pre('validate')` hooks (lines 272-332)
- Remove `segmentTaskSync` custom action from `weddings.ts` config
- Keep `SegmentKind` type — re-export from `ShootSession.model.ts`
- Drop the `{ tenantId, "segments.startAt" }` index from Wedding model — it's replaced by `{ tenantId, date }` on ShootSession

**File:** `apps/base-app/src/data/models/Weddings.model.ts`
**File:** `apps/base-app/src/data/config/weddings.ts`

### 2E. Tests

**File:** `packages/server-helpers/src/__tests__/shootSessionHooks.test.ts` (NEW)

**Extract pure helper for testability:** Move the `pre('validate')` computation logic into a standalone pure function `computeShootSessionAggregates(stops)` that the Mongoose hook calls. Same behavior, just directly unit-testable without needing a Mongoose document instance.

**Test cases:**
1. **`computeShootSessionAggregates` — empty stops:** Input `[]` → returns `{ startAt: undefined, endAt: undefined, totalHours: 0 }`
2. **`computeShootSessionAggregates` — single stop with all fields:** Returns that stop's `startAt`, `endAt`, and `hours`
3. **`computeShootSessionAggregates` — multiple stops:** Returns earliest `startAt`, latest `endAt`, sum of `hours`
4. **`computeShootSessionAggregates` — stops missing `startAt`/`endAt`:** Skips nulls, still computes from available data
5. **`afterNew` hook creates filming task:** Mock `addItemToDb`, run `runConfigActions` with shoot_sessions `afterNew` config, assert task created with correct `meta.shootSessionId`, title (label + " - shoot session"), `scope: "projects"`, `kind: "filming"`
6. **`afterUpdate` hook mirrors times to task:** Mock `updateItemFromDb`, trigger with changed `startAt`/`endAt`, assert task updated with correct `event.startAt`, `event.endAt`, `dueAt`
7. **Post-save `eventDate` recalculation:** Mock query for all project shoot_sessions → assert project `eventDate` set to earliest `date` across all sessions

---

## Phase 3: Add `assignedTo` to Applied Deliverables + Auto-Create Edit Tasks ✅ DONE

### 3A. Model: `AppliedDeliverable.model.ts`

Add:
```typescript
assignedTo: { type: Schema.Types.ObjectId, ref: "UserTenant" },
assignedToDisplay: { name: String, email: String },
```

Add index: `{ tenantId: 1, assignedTo: 1 }`

### 3B. Config: `applied_deliverables.ts`

Add `assignedTo` searchable select to update form (scoped to project memberships).

Add `beforeUpdate` hook to snapshot display info:
```typescript
{
    type: "addValue",
    triggerFields: ["assignedTo"],
    fromDbValues: [{
        name: "userTenants",
        dynamicData: [
            { key: "_id", value: "assignedTo" },
            { key: "tenantId", value: "tenantId" },  // tenant isolation guard
        ],
        valuesToUse: [
            { key: "assignedToDisplay.name", value: "display.name" },
            { key: "assignedToDisplay.email", value: "display.email" },
        ],
    }],
},
```

### 3C. Auto-create linked edit task on deliverable creation

Add to `applied_deliverables.ts` `afterNew` (alongside the existing relationship hook):
```typescript
{
    type: "newItem",
    category: "wedding_videography_tasks",
    triggerAfterHooks: true,
    staticValues: {
        scope: "projects",
        kind: "edit",
        status: "todo",
        priority: "normal",
        visibility: "private",
    },
    insertedItemValues: {
        scopeId: "scopeId",
        "meta.deliverableId": "_id",
        title: "deliverableName",  // e.g. "Highlight Film"
    },
    userValues: {
        tenantId: "userTenant.tenantId._id",
    },
},
```

> This mirrors how shoot sessions auto-create filming tasks. Every deliverable gets a linked edit task. The task's `meta.deliverableId` links back to the deliverable for cross-referencing.

**Files:**
- `apps/base-app/src/data/models/AppliedDeliverable.model.ts`
- `apps/base-app/src/data/config/applied_deliverables.ts`

### 3D. Tests

**File:** `packages/server-helpers/src/__tests__/appliedDeliverableHooks.test.ts` (NEW)

**Test cases:**
1. **`afterNew` creates edit task:** Mock `addItemToDb`, run config actions with applied_deliverables `afterNew`, assert task created with `meta.deliverableId` matching the deliverable `_id`, title from `deliverableName`, `kind: "edit"`, `scope: "projects"`
2. **`beforeUpdate` snapshots `assignedToDisplay`:** Mock `getDataFromDb` returning a userTenant with `display.name` and `display.email`, trigger with `assignedTo` changed, assert `assignedToDisplay.name` and `assignedToDisplay.email` populated
3. **Cross-tenant guard:** Assert the `fromDbValues` lookup for `assignedTo` includes `tenantId` in the `dynamicData` filter — prevents assigning users from other tenants

---

## Phase 4: Deliverable Versioning ✅ DONE

### 4A. Model changes on `AppliedDeliverable.model.ts`

Add `currentVersion: Number` (default 1) and `versions: [subdocument]` array with fields: version, content, sentAt, sentBy, sentByDisplay, assignedTo, assignedToDisplay, status (enum: draft/in_progress/sent/revision/approved), feedback, taskId, createdAt.

> **Status alignment:** Use `"revision"` (not `"revision_requested"`) to match `DeliverableStatusValues` in `statusTypes.ts`. Verify it exists there; add if missing.

> **Document growth:** Acceptable at current scale (3-5 revisions typical). Safeguard: reject beyond 20 versions.

### 4B. Auto-create v1 on creation

`beforeNew` staticValues: `currentVersion: 1`. The v1 version entry is created via `afterNew` hook pushing `{ version: 1, status: "draft" }` — avoids the `new Date()` module-load-time bug by relying on schema `default: Date.now`.

### 4C. Atomic version creation on status → "revision"

**Two-layer approach:**

**Layer 1 — Route-level status transition guard (in `beforeUpdate` config hook):**
The status transition `sent → revision` must be validated before the document reaches `save`. This is where user-visible error messages belong. Reject `draft → revision` (nothing was sent yet) at this layer. Use a `beforeUpdate` hook with `triggerFields: ["status"]` that checks the current DB value is `"sent"` before allowing the transition to `"revision"`.

**Layer 2 — Atomic version creation (aggregation pipeline update):**
Use an aggregation pipeline update to atomically increment `currentVersion` and push the new version entry in a single operation. This avoids the read-modify-write race condition that would occur with a `pre('save')` + `findOneAndUpdate` combo.

```typescript
// Called from a custom action or afterUpdate hook — NOT in pre('save')
await AppliedDeliverable.findOneAndUpdate(
    { _id: docId, status: "revision" },
    [
        { $set: { currentVersion: { $add: ["$currentVersion", 1] } } },
        {
            $set: {
                versions: {
                    $concatArrays: [
                        "$versions",
                        [{
                            version: { $add: ["$currentVersion", 1] },
                            status: "draft",
                            createdAt: "$$NOW",
                        }],
                    ],
                },
            },
        },
    ],
);
```

> **Why not `pre('save')` middleware?** A `pre('save')` that reads `this.currentVersion` and then calls `findOneAndUpdate` with `$inc` is a classic read-modify-write race condition. Two concurrent revision requests would both read the same `currentVersion`, both compute the same next version, and create duplicate entries. The aggregation pipeline update above is fully atomic — MongoDB resolves `$currentVersion` server-side.

> **Why route-level guard?** The status transition guard must live in the config `beforeUpdate` hook (not in Mongoose middleware) so the error message surfaces to the user before the document is ever saved. Middleware is too late for a meaningful user-facing error.

### 4D. Version UI in config

Add `versions` as embedded `fieldList` with: version number, status badge, assigned, sent date, feedback. Custom action "Create Revision Task" using `customActionNewItem` type (not `newItem` — required for `transform: "appendText"`).

### 4E. Category page filtering

`filterableFields: ["status", "assignedTo"]`, `groupBy: "status"`. Uses top-level `status` field (mirrors current version status) — no multikey index needed.

**Files:**
- `apps/base-app/src/data/models/AppliedDeliverable.model.ts`
- `apps/base-app/src/data/config/applied_deliverables.ts`
- `packages/helpers/src/types/statusTypes.ts` (verify/add `"revision"`)

### 4F. Tests

**File:** `packages/server-helpers/src/__tests__/deliverableVersioning.test.ts` (NEW)

**Test cases:**
1. **Status transition `sent → revision` allowed:** Mock current DB status as `"sent"`, trigger `beforeUpdate` with `status: "revision"` → passes without error
2. **Status transition `draft → revision` rejected:** Mock current DB status as `"draft"`, trigger `beforeUpdate` with `status: "revision"` → throws error ("nothing was sent yet")
3. **Status transition `approved → revision` rejected:** Mock current DB status as `"approved"`, trigger with `status: "revision"` → throws error
4. **`beforeNew` sets `currentVersion: 1`:** Run `beforeNew` config actions, assert `currentVersion` in result values is `1`
5. **`afterNew` pushes v1 entry:** Run `afterNew` config actions, assert version entry pushed with `{ version: 1, status: "draft" }`
6. **Atomic version creation pipeline shape:** Verify the aggregation pipeline update produces correct `$set` operations — `currentVersion` uses `$add`, `versions` uses `$concatArrays`. (Test pipeline shape, not concurrency — MongoDB atomicity is trusted by design.)
7. **Version cap at 20:** Mock document with `currentVersion: 20`, attempt revision → rejected with error

---

## Phase 5: Auto-Create Everything When Plan Is Applied

The core automation. Plan application triggers all auto-creation. This can happen two ways:
1. **During project creation** — if user selects a plan in the create form
2. **After project creation** — user applies a plan from the project detail page (existing flow)

Both paths create an `applied_plan`, which triggers the same `afterNew` hooks.

> ### Key architectural constraint: `beforeNew` does NOT run for hook-created items
>
> When `runConfigActions` creates an item via `newItem` or `newItemsFromArray`, the target category's `beforeNew` hooks are **never executed** — only `afterNew` is triggered recursively via `triggerAfterHooks`. This is the established pattern across the codebase (e.g., shoot_sessions `newItem` manually sets `tenantId`, `status`, etc. instead of relying on `shoot_sessions.beforeNew`).
>
> **Consequence for Phase 5:** Every `newItemsFromArray` hook config must **inline all required field values** that the target category's `beforeNew` would normally set. This includes:
> - `tenantId` (from `insertedItemValues`)
> - `status` (from `staticValues`)
> - Display snapshots like `projectTitle` (from `insertedItemValues`)
> - Computed dates like `appliedAt` (from `modifiedValues`)
>
> **Sync obligation:** If `shoot_sessions.beforeNew` or `applied_deliverables.beforeNew` are ever extended with new required field logic, the `newItemsFromArray` hook configs in `applied_plans.ts` must be updated in parallel. Add a comment in the config noting this.

Phase 5 is split into four sub-phases. Each is independently testable and verifiable before moving to the next.

---

### Phase 5.1: `newItemsFromArray` Hook Type (Pure Backend)

**No config or model changes.** This sub-phase implements the new hook type in isolation, testable entirely with unit tests.

**File:** `packages/server-helpers/addValuesFromConfig.ts`

This is the largest net-new backend implementation in the plan. It is a new hook type in `runConfigActions`, not just a config primitive.

**Implementation scope:**
1. **`sourceFromDb` resolution** — fetch the source document (plan) from DB using `dynamicData`, then extract the `arrayField` array. This is similar to `fromDbValues` in `addValue` hooks but returns an array instead of a single document.
2. **Array iteration + `repeatByField`** — for each array entry, create 1 document. If `repeatByField` is specified (e.g., `count`), create N documents per entry where N = `entry[repeatByField]`.
3. **Value mapping** — merge `staticValues` + `insertedItemValues` (from parent doc) + `arrayEntryValues` (from each array entry) + `modifiedValues` (rule-based computed values like `appliedAt`) into each new document.
4. **User context forwarding** — must pass `user`/`userTenant` into every sub-hook for tenant isolation.
5. **`triggerAfterHooks` support** — after each item is created, trigger its `afterNew` hooks (which create linked tasks, relationships, etc.).

**Transaction behavior — per-level atomic, NOT full-tree atomic:**

> **Important:** The current `runConfigActions` implementation commits each recursive level in an independent transaction. Each `triggerAfterHooks` call starts a new transaction after the parent level has already committed. This means:
> ```
> applied_plan inserted (transaction A commits)
>   → shoot_sessions inserted (transaction B commits)
>     → filming tasks inserted (transaction C commits)
>   → applied_deliverables inserted (transaction D commits)
>     → edit tasks inserted (transaction E commits)
> ```
> If transaction D commits but E fails, you get a deliverable with no linked edit task. The error propagates upward but does NOT roll back already-committed parent transactions.

**Design decision: accept eventual consistency.**
- The `newItemsFromArray` hook creates all sessions (or all deliverables) atomically within ONE transaction at its level. This is the meaningful guarantee.
- If a downstream `triggerAfterHooks` fails (e.g., a task fails to create), the session/deliverable exists but the linked task does not. This is a recoverable state — the user can create the missing task manually from the UI, or trigger a "re-apply plan" action.
- The `generationStatus` field on `applied_plan` (added in Phase 5.2) tracks whether all child items were created successfully.

**Where it lives in `runConfigActions`:** Add as a new case in the operation-type switch, after `newItem`. The handler:
1. Resolves `sourceFromDb` → fetches plan, extracts array
2. Iterates array entries (respecting `repeatByField`)
3. For each entry: builds values object by merging `staticValues` + resolved `insertedItemValues` + resolved `arrayEntryValues` + computed `modifiedValues`
4. Pushes all entries as `dbOperations` of type `"insert"` with their `originalConfig` (for `triggerAfterHooks`)
5. The existing transaction execution path handles the rest: batch insert → broadcast → recursive `afterNew` calls

**`modifiedValues` support:** The `newItemsFromArray` hook must support `modifiedValues` (same as `addValue` hooks). This is needed for computed values like `appliedAt` (using rule `"now"`). The existing `ruleFunctions` map already has `now: () => new Date()` (line 99). Apply `modifiedValues` after merging static/inserted/array values, before pushing to `dbOperations`.

#### Phase 5.1 Tests

**File:** `packages/server-helpers/src/__tests__/newItemsFromArray.test.ts` (NEW)

1. **Basic array iteration:** Source array with 2 entries → `addItemToDb` called 2x with correct merged values (`staticValues` + `insertedItemValues` + `arrayEntryValues`)
2. **`repeatByField`:** Entry with `count: 3` → `addItemToDb` called 3x for that entry, each with identical values
3. **`modifiedValues` applied:** Hook with `modifiedValues: [{ name: "appliedAt", rule: "now" }]` → each created item has a `Date` in `appliedAt`
4. **`triggerAfterHooks`:** After each item created, `runConfigActions` called recursively with the created item's result values and `depth + 1`
5. **Empty array:** Source array is `[]` → no items created, no errors, no calls to `addItemToDb`
6. **`sourceFromDb` resolution:** Mock `getDataFromDb` returning a plan with `includedSessions: [{kind:"full", label:"Wedding Day", count:1}]`, assert correct array extracted and iterated
7. **User context forwarding:** Assert `userTenant` object passed through to every sub-hook call for tenant isolation
8. **Error in sub-item:** One `addItemToDb` call throws → error propagates, previously created items in batch are NOT rolled back (per-level atomic behavior)

#### Phase 5.1 Verification

```bash
npx vitest run packages/server-helpers/src/__tests__/newItemsFromArray.test.ts
```

All 8 tests pass. No UI or config to verify — this is purely backend logic.

---

### Phase 5.2: Model + Guard + Project Title Propagation

Model changes, idempotency guard, and project title propagation. All use existing hook types — no dependency on Phase 5.1.

#### 5.2A. `preventDuplicateCreate` guard

Add to `applied_plans.ts` `beforeNew`:
```typescript
{
    type: "preventDuplicateCreate",
    category: "applied_plans",
    matchFields: {
        tenantId: "tenantId",
        scopeId: "scopeId",
        planId: "planId",
        status: "active",
    },
    errorMessage: "This plan is already applied to this project.",
},
```

> The `category` field is required — the handler (line 991 of `addValuesFromConfig.ts`) reads `modType.category` to know which collection to query.

#### 5.2B. `generationStatus` field on `AppliedPlan` model

```typescript
generationStatus: {
    type: String,
    enum: ["pending", "complete", "partial_failure"],
    default: "pending",
},
```

**How it gets updated:**
- Set to `"pending"` on creation (model default).
- Set to `"complete"` by a **terminal `updateItem` hook** at the end of `applied_plans.afterNew` (wired in Phase 5.3). This hook only executes if all preceding hooks succeed — any error in prior hooks aborts the remaining hooks and propagates upward.
- Set to `"partial_failure"` by the **create route's error handler** (wired in Phase 5.4).

#### 5.2C. Propagate project title for downstream task titles

When `newItemsFromArray` creates shoot_sessions and applied_deliverables, those items' `afterNew` hooks build task titles using `{projectTitle}` (e.g., `"Smith Wedding - Wedding Day - shoot session"`). Since `beforeNew` doesn't run for hook-created items, `projectTitle` must flow from the applied_plan's own `resultValues`.

**Two paths to cover:**

**Path A — Direct from UI:** `applied_plans.beforeNew` runs. Update its `fromDbValues` for `projects` to fetch the title:
```typescript
{
    name: "projects",
    dynamicData: [{ key: "_id", value: "scopeId" }],
    skipNotFound: false,
    valuesToUse: [
        { key: "projectTitle", value: "title" },
    ],
},
```

**Path B — From project creation:** `applied_plans.beforeNew` does NOT run. The `videography_projects.afterNew` hook must pass the title through (wired in Phase 5.4):
```typescript
// In videography_projects.ts afterNew, the applied_plans newItem hook:
insertedItemValues: {
    scopeId: "_id",
    planId: "planId",
    projectTitle: "title",
},
```

Also add `projectTitle` to `applied_plans` `forms.read.values` so it's available in `resultValues` for downstream hooks.

**Files:**
- `apps/base-app/src/data/config/applied_plans.ts` — `preventDuplicateCreate` in `beforeNew`, project title fetch in `fromDbValues`, `projectTitle` in `forms.read.values`
- `apps/base-app/src/data/models/AppliedPlan.model.ts` — add `generationStatus` field + `projectTitle` field (String, optional)

#### Phase 5.2 Tests

**File:** `packages/server-helpers/src/__tests__/newItemsFromArray.test.ts` (append to existing)

9. **`condition` check — present:** Hook with `condition: { path: "planId", exists: true }`, input has `planId` → hook fires
10. **`condition` check — absent:** Same hook, input has no `planId` → hook skipped, no items created
11. **Duplicate blocked:** Mock `getDataFromDb` returning an existing active applied_plan for same `scopeId` + `planId` → assert error thrown with `"This plan is already applied to this project."`
12. **Category field required:** Assert that the `preventDuplicateCreate` hook config includes `category: "applied_plans"` — mock `getCb` and verify it receives the correct category

#### Phase 5.2 Verification

```bash
npx vitest run packages/server-helpers/src/__tests__/newItemsFromArray.test.ts
```

All 12 tests pass. Manual verification:
- Create an applied_plan from the project detail page → `generationStatus` defaults to `"pending"`, `projectTitle` is populated from the project
- Attempt to apply the same plan again → "This plan is already applied to this project." error

---

### Phase 5.3: Wire Up the `afterNew` Hook Chain

This is where the automation comes alive. Wire the two `newItemsFromArray` hooks + the terminal `generationStatus` update into `applied_plans.afterNew`. **Depends on Phase 5.1 + 5.2.**

#### Hook config in `applied_plans.ts` afterNew

```typescript
afterNew: [
    // Existing: relationship applied_plan → project (keep as-is)

    // STEP 1: Create shoot_sessions from plan.includedSessions
    // Each shoot_session's afterNew auto-creates a linked filming task
    // NOTE: shoot_sessions.beforeNew does NOT run — all required values are inlined here.
    //       If shoot_sessions.beforeNew is extended, update this hook in parallel.
    {
        type: "newItemsFromArray",
        category: "shoot_sessions",
        modelKey: "shoot_sessions",
        sourceFromDb: {
            name: "plans",
            dynamicData: [{ key: "_id", value: "planId" }],
            arrayField: "includedSessions",
        },
        triggerAfterHooks: true,
        repeatByField: "count",
        staticValues: {
            scope: "projects",
            status: "pending",
        },
        insertedItemValues: {
            scopeId: "scopeId",
            tenantId: "tenantId",
            projectTitle: "projectTitle",   // for downstream task title: "{projectTitle} - {label} - shoot session"
        },
        arrayEntryValues: {
            kind: "kind",
            label: "label",
        },
    },

    // STEP 2: Create applied_deliverables from plan.includedDeliverables
    // Each deliverable's afterNew auto-creates a linked edit task
    // NOTE: applied_deliverables.beforeNew does NOT run — all required values are inlined here.
    //       If applied_deliverables.beforeNew is extended, update this hook in parallel.
    {
        type: "newItemsFromArray",
        category: "applied_deliverables",
        modelKey: "applied_deliverables",
        sourceFromDb: {
            name: "plans",
            dynamicData: [{ key: "_id", value: "planId" }],
            arrayField: "includedDeliverables",
        },
        triggerAfterHooks: true,
        staticValues: {
            status: "draft",
            scope: "projects",
            currentVersion: 1,
        },
        insertedItemValues: {
            scopeId: "scopeId",
            tenantId: "tenantId",
            projectTitle: "projectTitle",   // for downstream task title: "{projectTitle} - {deliverableName}"
            appliedBy: "appliedBy",
            "appliedByDisplay.name": "appliedByDisplay.name",
            "appliedByDisplay.email": "appliedByDisplay.email",
        },
        arrayEntryValues: {
            deliverableId: "deliverableId",
            deliverableName: "name",
        },
        modifiedValues: [
            { name: "appliedAt", rule: "now" },
        ],
    },

    // STEP 3: Mark generation as complete (only runs if all above succeeded)
    {
        type: "updateItem",
        category: "applied_plans",
        filter: { _id: "_id" },
        staticValues: { generationStatus: "complete" },
    },
],
```

> **No `includedTasks` step.** Tasks are a side effect, not a plan input:
> - Shoot sessions → filming tasks (via `shoot_sessions.afterNew`)
> - Deliverables → edit tasks (via `applied_deliverables.afterNew`)
> - Other tasks (audio, backup, etc.) → created manually from project as needed

> **Primary data strategy:** Always re-fetch plan from DB via `sourceFromDb`. Mongoose strict mode strips undeclared fields from `resultValues`.

> **Hook chaining depth:** Plan afterNew → creates shoot_session → shoot_session afterNew → creates task → task afterNew → creates relationships. The depth guard in `runConfigActions` is `depth > 3` (4 levels: 0, 1, 2, 3). This chain uses at most 3 levels (0: applied_plan, 1: shoot_session, 2: task/relationship). Within limits.

> **Per-level atomicity:** Each level commits independently. If shoot_sessions are created (level 1 commits) but a filming task fails (level 2), the shoot_sessions exist without tasks. The `generationStatus` field on the applied_plan tracks this state — it stays `"pending"` (the terminal `updateItem` to `"complete"` never ran).

> **`projectTitle` flow:** The title is fetched by `applied_plans.beforeNew` (direct-from-UI path) or passed via `insertedItemValues` from `videography_projects.afterNew` (project-creation path, wired in Phase 5.4). Either way, it's available in `resultValues` when the `newItemsFromArray` hooks run, and forwarded to child items via `insertedItemValues: { projectTitle: "projectTitle" }`. The child items' `afterNew` hooks then use it for task title interpolation.

> **`appliedAt` on deliverables:** Set via `modifiedValues: [{ name: "appliedAt", rule: "now" }]` using the existing `ruleFunctions.now` (line 99 of `addValuesFromConfig.ts`). This produces a fresh `new Date()` at execution time, avoiding the module-load-time bug that `staticValues: { appliedAt: new Date() }` would cause.

> **`_id` correctness in recursive `afterNew`:** When `triggerAfterHooks` fires for each auto-created deliverable, `result.data` (the inserted document) is passed as `values` to the recursive `runConfigActions` call. The `_id` in that data is the MongoDB `_id` of the inserted deliverable — not the parent applied_plan's `_id`. The `updateItem` hook in `applied_deliverables.afterNew` that pushes `{ version: 1, status: "draft" }` uses `filter: { _id: "_id" }`, which resolves to `resultValues._id` — the correct deliverable `_id`.

**Files:**
- `apps/base-app/src/data/config/applied_plans.ts` — two `newItemsFromArray` hooks + `generationStatus` terminal update in `afterNew`

#### Phase 5.3 Tests

**File:** `packages/server-helpers/src/__tests__/newItemsFromArray.test.ts` (append to existing)

13. **Full chain — plan with sessions + deliverables:** applied_plan `afterNew` with plan containing 2 sessions (1x full count:1, 1x rehearsal count:1) + 2 deliverables → assert:
    - 2 `addItemToDb` calls for shoot_sessions (with `status: "pending"`, `tenantId`, `scopeId`, `kind`, `label`, `projectTitle`)
    - 2 `addItemToDb` calls for filming tasks (triggered by shoot_sessions `afterNew`, with `title` containing `projectTitle`)
    - 2 `addItemToDb` calls for applied_deliverables (with `status: "draft"`, `currentVersion: 1`, `appliedAt` as Date, `tenantId`, `scopeId`, `deliverableName`, `projectTitle`)
    - 2 `addItemToDb` calls for edit tasks (triggered by applied_deliverables `afterNew`, with `title` containing `projectTitle` and `deliverableName`)
    - 1 `updateItemFromDb` call for `generationStatus: "complete"` on the applied_plan
    - Total: 8 inserts + 1 update + relationship inserts

14. **`_id` correctness in recursive context:** Auto-create a deliverable via `newItemsFromArray` → its `afterNew` runs `updateItem` with `filter: { _id: "_id" }` → assert the filter resolves to the **deliverable's** `_id`, not the applied_plan's `_id`

15. **`projectTitle` flows through to task titles:** Create shoot_session via `newItemsFromArray` with `projectTitle: "Smith Wedding"` → shoot_session `afterNew` creates filming task → assert task `title` is `"Smith Wedding - Wedding Day - shoot session"` (not `" - Wedding Day - shoot session"`)

16. **`appliedAt` set on auto-created deliverables:** Create deliverable via `newItemsFromArray` → assert `appliedAt` is a Date instance (not undefined)

17. **Versions push on auto-created deliverables:** Create deliverable via `newItemsFromArray` → its `afterNew` pushes `{ version: 1, status: "draft" }` to `versions` array → assert `updateItem` called with correct `$push` and correct deliverable `_id`

18. **`generationStatus` stays pending on partial failure:** Simulate deliverable `afterNew` throwing mid-chain → assert `generationStatus` terminal `updateItem` to `"complete"` was NOT called (error aborted remaining hooks)

19. **System plan (no `deliverableId`):** Plan entry with `{ name: "Highlight Film" }` (no `deliverableId`) → deliverable created with `deliverableName: "Highlight Film"` and `deliverableId: undefined` → no error (field is optional on model)

#### Phase 5.3 Verification

```bash
npx vitest run packages/server-helpers/src/__tests__/newItemsFromArray.test.ts
```

All 19 tests pass. Manual verification:
- Apply a plan (with 2 sessions + 2 deliverables) from the project detail page
- Verify: 2 shoot sessions + 2 filming tasks + 2 deliverables + 2 edit tasks auto-created
- Verify task titles contain the project title (e.g., "Smith Wedding - Wedding Day - shoot session")
- Verify edit task titles contain the deliverable name (e.g., "Smith Wedding - Highlight Film")
- Verify `appliedAt` is set on auto-created deliverables (visible in UI)
- Verify each deliverable has `versions: [{ version: 1, status: "draft" }]`
- Verify `generationStatus` is `"complete"` on the applied_plan
- Idempotency: apply the same plan again → "This plan is already applied to this project." error
- System plan (name-only entries, no `deliverableId`) → everything created correctly

---

### Phase 5.4: Project Creation Path + Route Error Handler

Add the optional plan selector to the project create form and the route-level partial failure handler. **Depends on Phase 5.3** (the `afterNew` chain must be wired for the project-creation path to trigger it).

#### 5.4A. Add optional plan selector to project create form

In `videography_projects.ts`, add to `forms.create.values`:
```typescript
{
    name: "planId",
    label: "Plan (optional)",
    type: "searchableSelect",
    validation: "textAllowEmptyString",
    keyToUseAsValue: "_id",
    keyToDisplay: "name",
    options: "plans",
    optionsFilter: { key: "status", value: "active" },
    required: false,
},
```

#### 5.4B. Conditional `afterNew` hook on project creation

In `videography_projects.ts` `afterNew`, add a **conditional** hook that creates an `applied_plan` if `planId` is present:
```typescript
{
    type: "newItem",
    category: "applied_plans",
    condition: { path: "planId", exists: true },
    triggerAfterHooks: true,  // triggers applied_plans afterNew → auto-creates everything
    staticValues: {
        scope: "projects",
        status: "active",
    },
    insertedItemValues: {
        scopeId: "_id",      // the just-created project's _id
        planId: "planId",
        projectTitle: "title",   // pass project title for downstream task titles
    },
    userValues: {
        tenantId: "userTenant.tenantId._id",
        appliedBy: "userTenant._id",
        "appliedByDisplay.name": "userTenant.display.name",
        "appliedByDisplay.email": "userTenant.display.email",
    },
},
```

> **Conditional hook:** The `condition: { path: "planId", exists: true }` check is already implemented in `addValuesFromConfig.ts` (lines 576–597). No new code needed.

> **Hook chain:** Project afterNew → creates applied_plan (with `triggerAfterHooks`) → applied_plan afterNew runs → creates shoot_sessions + deliverables → each creates its linked task.

> **`beforeNew` does NOT run for the applied_plan in this path.** When `videography_projects.afterNew` creates an applied_plan via `newItem`, the data goes through `addItemToDb` directly. The `newItem` hook config must include all values that `applied_plans.beforeNew` would set (status, appliedBy, etc.), which it does via `staticValues` and `userValues` above. The pricing snapshot (`basePrice`, `planName`, etc.) that `applied_plans.beforeNew` fetches from the `plans` collection via `fromDbValues` is **not replicated** in this hook — it only applies when the user creates an applied_plan directly from the UI. For the project-creation path, pricing is not needed at insert time since the user can configure it later from the applied_plan detail page.

#### 5.4C. Route-level partial failure handler

In `apps/base-app/src/app/api/create/route.ts`, after the `afterNew` hooks throw, catch the error and update the applied_plan's `generationStatus`:

```typescript
// Targeted catch — only for applied_plans category.
// If afterNew throws, the applied_plan was already inserted (committed).
// Mark it as partial_failure so the user can see and retry.
if (category === "applied_plans" && insertedItemId) {
    await updateItemFromDb({
        category: "applied_plans",
        data: { generationStatus: "partial_failure" },
        filter: { _id: insertedItemId },
        models,
    });
}
```

> **Why route-level?** The hook processor doesn't know the concept of a "parent" document that should be marked on failure. The route knows the category and has the inserted `_id`, making it the natural place for this targeted recovery logic.

**Files:**
- `apps/base-app/src/data/config/videography_projects.ts` — `planId` in create form + conditional `newItem` hook in `afterNew`
- `apps/base-app/src/app/api/create/route.ts` — partial failure handler for `generationStatus`

#### Phase 5.4 Tests

**File:** `packages/server-helpers/src/__tests__/newItemsFromArray.test.ts` (append to existing)

20. **Partial failure sets `generationStatus`:** Mock `afterNew` hooks throwing after applied_plan is inserted → assert the route updates the applied_plan's `generationStatus` to `"partial_failure"` before returning the error

#### Phase 5.4 Verification

```bash
npx vitest run packages/server-helpers/src/__tests__/newItemsFromArray.test.ts
```

All 20 tests pass. Manual verification:
- Create a new project **without** selecting a plan → project created normally (just wedding + membership), no applied_plan created
- Create a new project **with** a plan selected → everything auto-generated on the project detail page (shoot sessions, deliverables, tasks)
- Verify project title flows into all task titles
- Create a manual task (audio mix) from project detail → works alongside auto-created tasks

---

## Phase 6: Cross-Linking UI

### 6A. Show linked deliverables in task detail

In `wedding_videography_tasks.ts`, add `applied_deliverables` as a `related` section matching on `meta.deliverableId`.

### 6B. Show linked shoot session in task detail

Filming tasks already have `meta.shootSessionId`. Add a related section or display block showing the shoot session's kind, date, stops.

### 6C. Show shoot_sessions on project detail

In `videography_projects.ts`, add `shoot_sessions` as a `related` section (replaces the old segments fieldList from the weddings config).

**Files:**
- `apps/base-app/src/data/config/wedding_videography_tasks.ts`
- `apps/base-app/src/data/config/videography_projects.ts`

### 6D. Tests

Config-only changes (adding `related` sections). No custom code to unit test. Verification is manual:
- Navigate to task detail → linked deliverable and linked shoot session visible
- Navigate to project detail → shoot sessions list visible (replaces old segments display)

---

## Phase 7: Documentation

### 7A. Root README — Config & Architecture Documentation

**File:** `README.md` (project root — NEW)

Document:
- **`shoot_sessions` category:** Purpose (standalone calendar containers extracted from `weddings.segments[]`), relationship to projects, `stops[]` data model, auto-filming-task creation behavior
- **`applied_deliverables` updates:** `assignedTo` field with display snapshot, versioning workflow (`draft → sent → revision → approved`), auto-edit-task creation via `afterNew`
- **`plans` updates:** `includedSessions` and `includedDeliverables` arrays, how plan templates define what gets auto-generated
- **`applied_plans` updates:** `newItemsFromArray` hook chain, `generationStatus` field for recovery tracking, `preventDuplicateCreate` idempotency guard
- **Full auto-generation flow diagram:**
  ```
  Project (optional plan) → Applied Plan → Shoot Sessions + Deliverables → Tasks
  ```
- **`videography_projects` updates:** Optional plan selector in create form, conditional `afterNew` hook

### 7B. `packages/server-helpers/README.md` — Hook Type Documentation

**File:** `packages/server-helpers/README.md` (NEW)

Document:
- **General functionality** of the `@moix197/server-helpers` package
- **API / Available Methods & Components:** All exported hook types in `addValuesFromConfig.ts`:
  - `addValue` — set static, user, or DB-fetched values on a document
  - `newItem` — create a single related item in another category
  - `updateItem` — update a related item matching a filter
  - `scheduleJob` — enqueue a background job via BullMQ
  - `newItemsFromArray` **(NEW)** — iterate an array from a source document, create one item per entry (or N per entry via `repeatByField`). Config shape: `sourceFromDb`, `arrayEntryValues`, `repeatByField`, `triggerAfterHooks`. Per-level atomic behavior (each recursive level commits independently). Error handling: partial failures tracked via parent's `generationStatus`
  - `preventDuplicateCreate` **(NEW)** — idempotency guard that checks for existing records before insert. Config shape: `matchFields`, `errorMessage`
  - `condition` check **(NEW, if added)** — `{ path, exists }` syntax to conditionally skip a hook when a field is absent

---

## Implementation Order

1. **Phase 1** (standalone) — Add two arrays to Plans model + config + 1C tests
2. **Phase 2** (standalone) — Create `shoot_sessions` collection, model, config, hooks + clean up Wedding model + 2E tests
3. **Phase 3** (standalone) — Add `assignedTo` to Applied Deliverables + auto-create edit tasks + 3D tests
4. **Phase 4** (depends on Phase 3) — Deliverable versioning + 4F tests
5. **Phase 5.1** (standalone) — `newItemsFromArray` hook type in `addValuesFromConfig.ts` + unit tests 1–8
6. **Phase 5.2** (standalone) — Model changes (`generationStatus`, `projectTitle`) + `preventDuplicateCreate` guard + project title in `beforeNew` + tests 9–12
7. **Phase 5.3** (depends on 1 + 2 + 3 + 5.1 + 5.2) — Wire `newItemsFromArray` hooks in `applied_plans.afterNew` + integration tests 13–19
8. **Phase 5.4** (depends on 5.3) — Plan selector on project create form + route-level partial failure handler + test 20
9. **Phase 6** (depends on 2 + 3 + 5.3) — Cross-linking UI + 6D manual verification
10. **Phase 7** (depends on all) — Documentation (root README + packages/server-helpers/README.md)

Phases 1, 2, 3, 5.1, and 5.2 can all be done in parallel.

---

## Critical Files

| File | Changes |
|------|---------|
| `apps/base-app/src/data/models/Plans.model.ts` | Add `includedSessions`, `includedDeliverables` |
| `apps/base-app/src/data/config/plans.ts` | Add two arrayList UIs + ensure both in `forms.read.values` |
| `apps/base-app/src/data/models/ShootSession.model.ts` | **NEW** — standalone shoot_sessions model with stops[] (no `linkedTaskId`) |
| `apps/base-app/src/data/config/shoot_sessions.ts` | **NEW** — config with afterNew (create filming task), afterUpdate (mirror to task) |
| `apps/base-app/src/data/models/Weddings.model.ts` | Remove `segments[]`, segment-related pre-validate hooks |
| `apps/base-app/src/data/config/weddings.ts` | Remove `segmentTaskSync` custom action, segments fieldList |
| `apps/base-app/src/data/models/models.ts` | Register `ShootSession` |
| `apps/base-app/src/data/config/configs.ts` | Register `shoot_sessions` in basicConfigs + dashboardConfig |
| `apps/base-app/src/data/models/AppliedDeliverable.model.ts` | Add `assignedTo`, `versions`, `currentVersion` (no Mongoose middleware — versioning via aggregation pipeline update) |
| `apps/base-app/src/data/config/applied_deliverables.ts` | Add assignedTo, afterNew edit task creation, versions UI, revision hooks, filtering |
| `apps/base-app/src/data/models/AppliedPlan.model.ts` | Add `generationStatus` field + `projectTitle` snapshot field |
| `apps/base-app/src/data/config/applied_plans.ts` | Two `newItemsFromArray` hooks + `preventDuplicateCreate` (with `category`) + `generationStatus` terminal update + `projectTitle` fetch in `beforeNew` |
| `apps/base-app/src/app/api/create/route.ts` | Partial failure handler: set `generationStatus: "partial_failure"` when `afterNew` throws for `applied_plans` |
| `packages/server-helpers/addValuesFromConfig.ts` | `newItemsFromArray` hook type (per-level atomic, with `modifiedValues` support) |
| `packages/helpers/src/types/statusTypes.ts` | Verify/add `"revision"` status |
| `apps/base-app/src/data/models/Task.model.ts` (or equivalent) | Add index `{ tenantId: 1, "meta.shootSessionId": 1 }` and `{ tenantId: 1, "meta.deliverableId": 1 }` |
| `apps/base-app/src/data/config/wedding_videography_tasks.ts` | Add deliverable + shoot_session related sections |
| `apps/base-app/src/data/config/videography_projects.ts` | Add optional `planId` to create form + conditional afterNew hook + shoot_sessions related section |
| `packages/server-helpers/src/__tests__/shootSessionHooks.test.ts` | **NEW** — shoot session hook + computed fields tests |
| `packages/server-helpers/src/__tests__/appliedDeliverableHooks.test.ts` | **NEW** — deliverable hook tests (afterNew, assignedTo snapshot, cross-tenant guard) |
| `packages/server-helpers/src/__tests__/deliverableVersioning.test.ts` | **NEW** — versioning logic tests (status transitions, pipeline shape, version cap) |
| `packages/server-helpers/src/__tests__/newItemsFromArray.test.ts` | **NEW** — core auto-generation hook tests (array iteration, repeatByField, full chain) |
| `README.md` (root) | **NEW** — config & architecture docs for new categories and auto-generation flow |
| `packages/server-helpers/README.md` | **NEW** — package API docs including all hook types and newItemsFromArray |

---

## Programmatic Verification

Run all new tests before manual verification:
```bash
npx vitest run packages/server-helpers/src/__tests__/shootSessionHooks.test.ts
npx vitest run packages/server-helpers/src/__tests__/appliedDeliverableHooks.test.ts
npx vitest run packages/server-helpers/src/__tests__/deliverableVersioning.test.ts
npx vitest run packages/server-helpers/src/__tests__/newItemsFromArray.test.ts
```

All tests should pass before proceeding to manual verification.

---

## Verification

1. **Phase 1:** Create/update a plan → add sessions and deliverables → verify both arrays persist
2. **Phase 2:**
   - Create a shoot session manually → verify linked filming task auto-created with correct title
   - Update shoot session stops (dates/locations) → verify task's event block mirrors computed startAt/endAt
   - Verify project's eventDate recalculates from shoot sessions
3. **Phase 3:**
   - Create a deliverable → verify linked edit task auto-created with deliverable name as title
   - Assign team member to deliverable → verify display snapshot. Verify cross-tenant assignment fails.
4. **Phase 4:**
   - Create deliverable → verify v1 auto-created with correct timestamp
   - Status `sent → revision` → verify v2 atomic, currentVersion incremented
   - Race test: two concurrent revision requests → only one version created
   - Invalid transition test: `draft → revision` → rejected
5. **Phase 5 (core automation):**
   - Apply plan with: 2 sessions (1x full, 1x rehearsal) + 2 deliverables (Highlight Film, Documentary)
   - Verify: 2 shoot sessions created + 2 filming tasks (auto from sessions) + 2 deliverables + 2 edit tasks (auto from deliverables) = **8 items total** (+ relationships)
   - Verify filming task titles contain project title (e.g., "Smith Wedding - Wedding Day - shoot session", NOT " - Wedding Day - shoot session")
   - Verify edit task titles contain project title (e.g., "Smith Wedding - Highlight Film", NOT " - Highlight Film")
   - Verify `appliedAt` is set on auto-created deliverables (not empty in UI)
   - Verify `generationStatus` is `"complete"` on the applied_plan after successful generation
   - Idempotency: double-submit → "already applied" error
   - Partial failure: simulate mid-batch task creation failure → `generationStatus` set to `"partial_failure"`, sessions/deliverables still exist (per-level atomic), missing tasks can be recovered via "Re-apply plan" action
   - System plan: name-only entries (no `deliverableId`) → everything created correctly, deliverable name from plan used
   - Create a manual task (audio mix) from project detail → verify it works alongside auto-created tasks
   - Verify versions push: each auto-created deliverable has `versions: [{ version: 1, status: "draft" }]`
6. **Phase 5-pre (plan at creation):** Create project with Gold Plan selected → verify everything auto-generated on project detail page. Verify project title flows into all task titles.
7. **Phase 6:** Task detail shows linked deliverable. Task detail shows linked shoot session. Project shows shoot sessions list.
8. **End-to-end:** Create project with Gold Plan → 2 shoot sessions + 2 deliverables + 4 tasks auto-appear → fill in session stops → filming tasks update → assign editors → send deliverable v1 → revision → v2 auto-created → send v2 → approved
