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

## Phase 5: Auto-Create Everything When Plan Is Applied ✅ DONE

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

Phase 5 is split into five sub-phases. Each is independently testable and verifiable before moving to the next.

---

### Phase 5.1: Atomic Transaction Threading ✅ DONE

Thread a single MongoDB `ClientSession` from the route entry point through all recursive `runConfigActions` calls. All inserts, updates, and reads within the chain use the same session. One commit after everything succeeds, one abort on any failure. This makes the entire hook chain truly atomic — no partial state, no recovery tracking needed.

> **Why now:** The current mechanism creates a new MongoDB session per recursive `transactionCb` call. Each level commits independently. If shoot_sessions are created (level 1 commits) but a filming task fails (level 2), we get orphaned records. Making this atomic before building `newItemsFromArray` means the new hook type inherits full atomicity automatically.
>
> **Bonus fixes:** This also resolves two pre-existing bugs:
> - Broadcasts fire inside `runConfigActions` before the transaction commits — subscribers who re-fetch immediately see nothing. Fixed by deferring broadcasts to side-effects.
> - Recursive `runConfigActions` calls discard their return value (line 1351), silently dropping `scheduleJob` and `broadcastRefetch` side-effects from depth > 1. Fixed by capturing and bubbling the return.

#### 5.1A. `packages/db/utils/crud.ts` — Accept external session

`insertMultipleDocumentsWithTransaction` gains an optional `externalSession` parameter. An `ownsSession` flag controls lifecycle:

```typescript
async function insertMultipleDocumentsWithTransaction(
    operations: any[],
    externalSession?: ClientSession
): Promise<TransactionResult> {
    const ownsSession = !externalSession;
    const { client } = (await connectToDatabase()) as any;
    const session = externalSession ?? client.startSession();

    try {
        if (ownsSession) {
            session.startTransaction({
                readConcern: { level: "snapshot" },
                writeConcern: { w: "majority" },
            });
        }

        // ... existing operation execution (unchanged, already uses session) ...

        if (ownsSession) {
            await session.commitTransaction();
            session.endSession();
        }
        return { err: false, results };
    } catch (error) {
        if (ownsSession) {
            await session.abortTransaction();
            session.endSession();
        }
        return { err: true, error: error as Error };
    }
}
```

When `externalSession` is provided, the function executes operations but never commits, aborts, or ends the session. Existing callers pass nothing → `ownsSession = true` → identical to today.

Also add `session` to `findSingleDocument` for read-your-writes consistency (a `fromDbValues` lookup at depth 2 can see documents inserted at depth 1):
```typescript
async function findSingleDocument(model, filter, populate?, session?) {
    let query = model.findOne(filter);
    if (populate) query = query.populate(populate);
    if (session) query = query.session(session);
    return query.lean();
}
```

Also add `session` to `insertDocument` — this is the final write point for `addItemToDb`. Mongoose's `.save({ session })` is how you enlist a single-document save in a transaction:
```typescript
async function insertDocument(model, values, errorMessage?, session?) {
    await connectToDatabase();
    const newDocument = new model(values);
    const result = await newDocument.save({ session });
    ...
}
```

#### 5.1B. `packages/db/server/crud.ts` — Pass session through

Add optional `session` parameter to `addItemsWithTransaction`, `updateItemFromDb`, `checkIfItemExistsOnDb`, and `addItemToDb`. Each passes it to the underlying function. `updateDocument` already accepts `session` — just connecting the wire. `addItemToDb` needs it because `buildOperationCallback` in the routes calls it for non-update ops.

#### 5.1C. `packages/server-helpers/addValuesFromConfig.ts` — Thread session

Add `session?: ClientSession` to the `runConfigActions` options interface. 8 touch-points:

1. **Insert batch** (~line 1277): `transactionCb(insertOps)` → `transactionCb(insertOps, session)`
2. **Update ops** (~line 1401): `cb({..., isUpdate: true})` → `cb({..., isUpdate: true, session})`
3. **Recursive `afterNew` calls** (~line 1351): add `session` to recursive options + capture return value to bubble side-effects:
   ```typescript
   const recursiveResult = await runConfigActions({
       ..., session, executionDepth: depth + 1,
   });
   sideEffects.push(...(recursiveResult.sideEffects || []));
   ```
4. **Single-op fallback path** (~line 1461): pass `session` to `cb()` calls
5. **`getCb` calls** (used for `fromDbValues` lookups, `preventDuplicateCreate` queries, and `newItemsFromArray` `sourceFromDb` fetches): pass `session` so reads see uncommitted inserts from earlier in the same transaction (read-your-writes consistency) and use the transaction's snapshot isolation
6. **`atomicVersionCreate`** (~line 1129): calls `model.findOneAndUpdate(...)` directly — must pass `{ session }` as an option. This is a raw DB write that currently commits independently and would escape the transaction.
7. **`ensureSingleDefault`** (~line 1205): calls `model.updateMany(...)` directly — must pass `{ session }`. Without this, clearing the previous default commits even if the main insert fails and the transaction aborts.
8. **`validateItemsLimit`** (~line 963): calls `model.countDocuments(...)` without session — must chain `.session(session)` for snapshot-isolated reads within the transaction.

**Broadcast deferral:** Convert all `await broadcastCb(...)` calls inside `runConfigActions` to `sideEffects.push({ type: "broadcast", ... })`. There are **4 call sites** that must be converted:
- ~line 1313: broadcasts for inserted items (transactionCb path)
- ~line 1420: broadcasts for updated items (transactionCb path)
- ~line 1469: broadcasts for inserted items (single-op fallback path)
- ~line 1506: broadcasts for updated items (single-op fallback path)

Add a `"broadcast"` case to `executeSideEffects` that calls the `broadcastCb` from context. Broadcasts fire after the transaction commits.

#### 5.1D. Route files — Create session at entry point

**`apps/base-app/src/app/api/create/route.ts`:**
```typescript
const { client } = await connectToDatabase();
const session = client.startSession();

try {
    session.startTransaction({
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
    });

    const beforeNewResult = await runConfigActions({ ..., session });
    const operationCallback = buildOperationCallback(session);

    const afterNewResult = await runConfigActions({
        ...,
        cb: operationCallback,
        transactionCb: (operations, sess) =>
            addItemsWithTransaction({ operations, models: basicModels, session: sess }),
        session,
    });

    await session.commitTransaction();

    // Side-effects and broadcasts execute AFTER commit
    await executeSideEffects([...beforeNewSideEffects, ...afterNewSideEffects], ...);

    return insertedItem;
} catch (error) {
    await session.abortTransaction();
    throw error;
} finally {
    session.endSession();
}
```

`buildOperationCallback` gains a `session` closure:
```typescript
function buildOperationCallback(session?: ClientSession) {
    return async (args: any) => {
        if (args.isUpdate) {
            return await updateItemFromDb({ ..., session: args.session ?? session });
        }
        return await addItemToDb({ ...args, session: args.session ?? session });
    };
}
```

Apply the same pattern to **`update/route.ts`** and **`delete/route.ts`**.

**Files:**
- `packages/db/utils/crud.ts` — `insertMultipleDocumentsWithTransaction` accepts optional `externalSession`, `findSingleDocument` accepts optional `session`, `insertDocument` accepts optional `session` (passes to `.save({ session })`)
- `packages/db/server/crud.ts` — `addItemsWithTransaction`, `updateItemFromDb`, `checkIfItemExistsOnDb`, `addItemToDb` gain optional `session`
- `packages/server-helpers/addValuesFromConfig.ts` — `runConfigActions` gains `session`, threads to all callbacks/recursive calls, bubbles side-effects, defers broadcasts
- `apps/base-app/src/app/api/create/route.ts` — session lifecycle (try/commit/catch/abort/finally), `buildOperationCallback` forwards session
- `apps/base-app/src/app/api/update/route.ts` — same session pattern
- `apps/base-app/src/app/api/delete/route.ts` — same session pattern

#### Phase 5.1 Tests

**File:** `packages/server-helpers/src/__tests__/atomicTransactions.test.ts` (NEW)

1. **Session passed to `insertMultipleDocumentsWithTransaction`:** External session provided → no new session created, no commit/abort called by the function
2. **Session NOT passed (backward compat):** No session → function creates own session, commits on success, aborts on failure (existing behavior)
3. **Session threaded through recursive `runConfigActions`:** Mock `transactionCb`, verify it receives the same session at depth 0, 1, and 2
4. **Updates use session:** Mock `cb`, verify `session` is present in the args when `isUpdate: true`
5. **Reads use session:** Mock `getCb`, verify `session` is passed for `fromDbValues` lookups
6. **All-or-nothing on failure:** Simulate failure at depth 2 → assert session `abortTransaction` called, no documents persisted at any depth
7. **Side-effects bubble from recursive calls:** Recursive `runConfigActions` returns side-effects → parent merges them → route receives all side-effects from all depths
8. **Broadcasts deferred to after commit:** No `broadcastCb` called during `runConfigActions` execution → all broadcast side-effects collected and executed after `session.commitTransaction()`

#### Phase 5.1 Verification

```bash
npx vitest run packages/server-helpers/src/__tests__/atomicTransactions.test.ts
```

All 8 tests pass. Manual verification:
- Create a project with existing hook chain (wedding + membership) → works identically to before
- Existing tests pass: `npx vitest run packages/server-helpers/`

---

### Phase 5.2: `newItemsFromArray` Hook Type (Pure Backend) ✅ DONE

**No config or model changes.** This sub-phase implements the new hook type in isolation, testable entirely with unit tests. **Depends on Phase 5.1** — the new hook type inherits full atomicity from the session threading.

**File:** `packages/server-helpers/addValuesFromConfig.ts`

This is the largest net-new backend implementation in the plan. It is a new hook type in `runConfigActions`, not just a config primitive.

**Implementation scope:**
1. **`sourceFromDb` resolution** — fetch the source document (plan) from DB using `dynamicData`, then extract the `arrayField` array. This is similar to `fromDbValues` in `addValue` hooks but returns an array instead of a single document.
2. **Array iteration + `repeatByField`** — for each array entry, create 1 document. If `repeatByField` is specified (e.g., `count`), create N documents per entry where N = `entry[repeatByField]`.
3. **Value mapping** — merge `staticValues` + `insertedItemValues` (from parent doc) + `arrayEntryValues` (from each array entry) + `modifiedValues` (rule-based computed values like `appliedAt`) into each new document.
4. **User context forwarding** — must pass `user`/`userTenant` into every sub-hook for tenant isolation.
5. **`triggerAfterHooks` support** — after each item is created, trigger its `afterNew` hooks (which create linked tasks, relationships, etc.).

**Full-tree atomic:** Thanks to Phase 5.1, the entire recursive chain — `newItemsFromArray` creating shoot_sessions, their `afterNew` creating filming tasks, etc. — runs within a single MongoDB session. If any item fails at any depth, the entire chain aborts and nothing persists.

**Where it lives in `runConfigActions`:** Add as a new case in the operation-type switch, after `newItem`. The handler:
1. Resolves `sourceFromDb` → fetches plan, extracts array
2. Iterates array entries (respecting `repeatByField`)
3. For each entry: builds values object by merging `staticValues` + resolved `insertedItemValues` + resolved `arrayEntryValues` + computed `modifiedValues`
4. Pushes all entries as `dbOperations` of type `"insert"` with their `originalConfig` (for `triggerAfterHooks`)
5. The existing transaction execution path handles the rest: batch insert → broadcast → recursive `afterNew` calls

**`modifiedValues` support:** The `newItemsFromArray` hook must support `modifiedValues` (same as `addValue` hooks). This is needed for computed values like `appliedAt` (using rule `"now"`). The existing `ruleFunctions` map already has `now: () => new Date()` (line 99). Apply `modifiedValues` after merging static/inserted/array values, before pushing to `dbOperations`.

#### Phase 5.2 Tests

**File:** `packages/server-helpers/src/__tests__/newItemsFromArray.test.ts` (NEW)

1. **Basic array iteration:** Source array with 2 entries → `addItemToDb` called 2x with correct merged values (`staticValues` + `insertedItemValues` + `arrayEntryValues`)
2. **`repeatByField`:** Entry with `count: 3` → `addItemToDb` called 3x for that entry, each with identical values
3. **`modifiedValues` applied:** Hook with `modifiedValues: [{ name: "appliedAt", rule: "now" }]` → each created item has a `Date` in `appliedAt`
4. **`triggerAfterHooks`:** After each item created, `runConfigActions` called recursively with the created item's result values and `depth + 1`
5. **Empty array:** Source array is `[]` → no items created, no errors, no calls to `addItemToDb`
6. **`sourceFromDb` resolution:** Mock `getDataFromDb` returning a plan with `includedSessions: [{kind:"full", label:"Wedding Day", count:1}]`, assert correct array extracted and iterated
7. **User context forwarding:** Assert `userTenant` object passed through to every sub-hook call for tenant isolation
8. **Error in sub-item:** One `addItemToDb` call throws → entire chain aborts, no documents persisted at any depth (full atomic via Phase 5.1)

#### Phase 5.2 Verification

```bash
npx vitest run packages/server-helpers/src/__tests__/newItemsFromArray.test.ts
```

All 8 tests pass. No UI or config to verify — this is purely backend logic.

---

### Phase 5.3: Model + First-Plan Guard + Project Title Propagation ✅ DONE

Model changes, first-plan guard, and project title propagation. All use existing hook types — no new code in `addValuesFromConfig.ts`, pure config. No dependency on Phase 5.1.

#### 5.3A. First-plan guard in `afterNew`

**Business rule:** Tasks, shoot sessions, and deliverables are scaffolding — created once when the first plan is applied, then they live independently. Multiple plans per project are allowed, but only the first one triggers cascading creation. Changing, cancelling, or deleting a plan does NOT affect the scaffolding. There is no "reset" mechanism.

Add an `addValue` hook at **index 0** of `applied_plans.ts` `afterNew` (before the existing relationship hook):

```typescript
// GUARD: Must remain at index 0. Checks if any plan (any status) was ever
// applied to this project. committedReadCb won't see the just-created plan
// (uncommitted), so this only finds previously committed plans.
// If found → _guard_existingPlanId is set → newItemsFromArray hooks are skipped.
// If not found → first plan ever → cascading creation proceeds.
{
    type: "addValue",
    fromDbValues: [
        {
            name: "applied_plans",
            dynamicData: [{ key: "scopeId", value: "scopeId" }],
            skipNotFound: true,
            valuesToUse: [
                { key: "_guard_existingPlanId", value: "_id" },
            ],
        },
    ],
},
```

> **Why this works:** `afterNew` runs after the applied_plan is already inserted but before the transaction commits. The `fromDbValues` lookup uses `committedReadCb` (plain `getCb` without session), which only sees committed data — NOT the just-created plan. So it answers "has any plan ever been committed to this project before?"

> **No status filter:** The query has no `data: { status: "active" }` filter. ANY prior plan (active, cancelled, etc.) blocks re-creation. Scaffolding is created once and lives independently.

> **Multiple plans still allowed:** This guard lives in `afterNew`, not `beforeNew`. The plan itself is already inserted by the time the guard runs. It only controls whether the `newItemsFromArray` hooks (Phase 5.4) fire. Every plan gets created and linked via its relationship — the guard only skips cascading creation.

> **`_guard_existingPlanId` never reaches the DB:** It lives only in `resultValues` for conditional branching during `afterNew` execution. The applied_plan document was already inserted before `afterNew` runs.

The `newItemsFromArray` hooks (wired in Phase 5.4) will use:
```typescript
condition: { path: "_guard_existingPlanId", exists: false },
```

#### 5.3B. Propagate project title for downstream task titles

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

**Path B — From project creation:** `applied_plans.beforeNew` does NOT run. The `videography_projects.afterNew` hook must pass the title through (wired in Phase 5.5):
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
- `apps/base-app/src/data/config/applied_plans.ts` — first-plan guard in `afterNew`, project title fetch in `fromDbValues`, `projectTitle` in `forms.read.values`
- `apps/base-app/src/data/models/AppliedPlan.model.ts` — add `projectTitle` field (String, optional)

#### Phase 5.3 Tests

**File:** `packages/server-helpers/src/__tests__/newItemsFromArray.test.ts` (append to existing)

9. **`condition` check — present:** Hook with `condition: { path: "planId", exists: true }`, input has `planId` → hook fires
10. **`condition` check — absent:** Same hook, input has no `planId` → hook skipped, no items created
11. **First-plan guard — skips when existing plan found:** Config with `addValue` guard at index 0 + `newItemsFromArray` with `condition: { path: "_guard_existingPlanId", exists: false }`. Mock `getCb` returns an existing plan for the `applied_plans` lookup → assert `newItemsFromArray` is skipped (transactionCb not called for sessions)
12. **First-plan guard — fires when no existing plan:** Same config, mock `getCb` returns null for `applied_plans` lookup → assert `newItemsFromArray` fires, sessions created

#### Phase 5.3 Verification

```bash
npx vitest run packages/server-helpers/src/__tests__/newItemsFromArray.test.ts
```

All 12 tests pass. Manual verification:
- Apply first plan to a project → `projectTitle` populated, sessions/deliverables/tasks auto-created
- Apply second plan → plan created + relationship linked, but no new sessions/deliverables/tasks
- Cancel first plan, apply third → still no new scaffolding creation (cancelled plan still blocks)
- Create project with plan selected → everything auto-created (first plan path)

---

### Phase 5.4: Wire Up the `afterNew` Hook Chain ✅ DONE

This is where the automation comes alive. Wire the two `newItemsFromArray` hooks into `applied_plans.afterNew`. **Depends on Phase 5.1 + 5.2 + 5.3.**

#### Hook config in `applied_plans.ts` afterNew

```typescript
afterNew: [
    // GUARD: Must remain at index 0. See Phase 5.3A for full explanation.
    // Checks if any plan was ever applied to this project (any status).
    // committedReadCb won't see the just-created plan (uncommitted).
    {
        type: "addValue",
        fromDbValues: [
            {
                name: "applied_plans",
                dynamicData: [{ key: "scopeId", value: "scopeId" }],
                skipNotFound: true,
                valuesToUse: [
                    { key: "_guard_existingPlanId", value: "_id" },
                ],
            },
        ],
    },

    // Existing: relationship applied_plan → project (keep as-is, no condition — always runs)

    // STEP 1: Create shoot_sessions from plan.includedSessions
    // Only fires for the first plan ever applied (guard condition).
    // Each shoot_session's afterNew auto-creates a linked filming task
    // NOTE: shoot_sessions.beforeNew does NOT run — all required values are inlined here.
    //       If shoot_sessions.beforeNew is extended, update this hook in parallel.
    {
        type: "newItemsFromArray",
        condition: { path: "_guard_existingPlanId", exists: false },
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
    // Only fires for the first plan ever applied (guard condition).
    // Each deliverable's afterNew auto-creates a linked edit task
    // NOTE: applied_deliverables.beforeNew does NOT run — all required values are inlined here.
    //       If applied_deliverables.beforeNew is extended, update this hook in parallel.
    {
        type: "newItemsFromArray",
        condition: { path: "_guard_existingPlanId", exists: false },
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
],
```

> **No `includedTasks` step.** Tasks are a side effect, not a plan input:
> - Shoot sessions → filming tasks (via `shoot_sessions.afterNew`)
> - Deliverables → edit tasks (via `applied_deliverables.afterNew`)
> - Other tasks (audio, backup, etc.) → created manually from project as needed

> **Primary data strategy:** Always re-fetch plan from DB via `sourceFromDb`. Mongoose strict mode strips undeclared fields from `resultValues`.

> **Hook chaining depth:** Plan afterNew → creates shoot_session → shoot_session afterNew → creates task → task afterNew → creates relationships. The depth guard in `runConfigActions` is `depth > 3` (4 levels: 0, 1, 2, 3). This chain uses at most 3 levels (0: applied_plan, 1: shoot_session, 2: task/relationship). Within limits.

> **Full-tree atomicity:** Thanks to Phase 5.1, the entire recursive chain runs within a single MongoDB session. If any item fails at any depth, the entire chain aborts and nothing persists. No partial state is possible, so no recovery tracking is needed.

> **`projectTitle` flow:** The title is fetched by `applied_plans.beforeNew` (direct-from-UI path) or passed via `insertedItemValues` from `videography_projects.afterNew` (project-creation path, wired in Phase 5.5). Either way, it's available in `resultValues` when the `newItemsFromArray` hooks run, and forwarded to child items via `insertedItemValues: { projectTitle: "projectTitle" }`. The child items' `afterNew` hooks then use it for task title interpolation.

> **`appliedAt` on deliverables:** Set via `modifiedValues: [{ name: "appliedAt", rule: "now" }]` using the existing `ruleFunctions.now` (line 99 of `addValuesFromConfig.ts`). This produces a fresh `new Date()` at execution time, avoiding the module-load-time bug that `staticValues: { appliedAt: new Date() }` would cause.

> **`_id` correctness in recursive `afterNew`:** When `triggerAfterHooks` fires for each auto-created deliverable, `result.data` (the inserted document) is passed as `values` to the recursive `runConfigActions` call. The `_id` in that data is the MongoDB `_id` of the inserted deliverable — not the parent applied_plan's `_id`. The `updateItem` hook in `applied_deliverables.afterNew` that pushes `{ version: 1, status: "draft" }` uses `filter: { _id: "_id" }`, which resolves to `resultValues._id` — the correct deliverable `_id`.

**Files:**
- `apps/base-app/src/data/config/applied_plans.ts` — first-plan guard (addValue at index 0) + two `newItemsFromArray` hooks with `condition` in `afterNew`

#### Phase 5.4 Tests

**File:** `packages/server-helpers/src/__tests__/newItemsFromArray.test.ts` (append to existing)

13. **Full chain — plan with sessions + deliverables:** applied_plan `afterNew` with plan containing 2 sessions (1x full count:1, 1x rehearsal count:1) + 2 deliverables → assert:
    - 2 `addItemToDb` calls for shoot_sessions (with `status: "pending"`, `tenantId`, `scopeId`, `kind`, `label`, `projectTitle`)
    - 2 `addItemToDb` calls for filming tasks (triggered by shoot_sessions `afterNew`, with `title` containing `projectTitle`)
    - 2 `addItemToDb` calls for applied_deliverables (with `status: "draft"`, `currentVersion: 1`, `appliedAt` as Date, `tenantId`, `scopeId`, `deliverableName`, `projectTitle`)
    - 2 `addItemToDb` calls for edit tasks (triggered by applied_deliverables `afterNew`, with `title` containing `projectTitle` and `deliverableName`)
    - Total: 8 inserts + relationship inserts

14. **`_id` correctness in recursive context:** Auto-create a deliverable via `newItemsFromArray` → its `afterNew` runs `updateItem` with `filter: { _id: "_id" }` → assert the filter resolves to the **deliverable's** `_id`, not the applied_plan's `_id`

15. **`projectTitle` flows through to task titles:** Create shoot_session via `newItemsFromArray` with `projectTitle: "Smith Wedding"` → shoot_session `afterNew` creates filming task → assert task `title` is `"Smith Wedding - Wedding Day - shoot session"` (not `" - Wedding Day - shoot session"`)

16. **`appliedAt` set on auto-created deliverables:** Create deliverable via `newItemsFromArray` → assert `appliedAt` is a Date instance (not undefined)

17. **Versions push on auto-created deliverables:** Create deliverable via `newItemsFromArray` → its `afterNew` pushes `{ version: 1, status: "draft" }` to `versions` array → assert `updateItem` called with correct `$push` and correct deliverable `_id`

18. **All-or-nothing on failure:** Simulate deliverable `afterNew` throwing mid-chain → assert session `abortTransaction` called, no documents persisted at any depth (full atomic via Phase 5.1)

19. **System plan (no `deliverableId`):** Plan entry with `{ name: "Highlight Film" }` (no `deliverableId`) → deliverable created with `deliverableName: "Highlight Film"` and `deliverableId: undefined` → no error (field is optional on model)

#### Phase 5.4 Verification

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
- Second plan: apply another plan → plan created + relationship linked, but NO new sessions/deliverables/tasks (guard skips cascading creation)
- System plan (name-only entries, no `deliverableId`) → everything created correctly

---

### Phase 5.5: Project Creation Path ⏸️ DEFERRED

> **Deferred:** AppliedPlan model requires `totalPrice`, `basePrice`, and `planName` (all `required: true`). The `newItem` hook type cannot fetch these from the plans collection (no `fromDbValues` support). Properly fixing this requires either making model fields optional, adding `fromDbValues` to `newItem`, or an `addValue` pre-fetch step. For now, users add plans after project creation via the applied_plans related section on the project detail page.

Add the optional plan selector to the project create form. **Depends on Phase 5.4** (the `afterNew` chain must be wired for the project-creation path to trigger it).

> **Hard blocker: Phase 5.1D must be in place.** The all-or-nothing rollback described below (project + applied_plan + sessions + deliverables + tasks) only works if the `create/route.ts` already wraps the entire lifecycle in a single session (5.1D). Without it, the project's own insert commits via a separate internal session before the applied_plan chain fires — a failure mid-chain would leave an orphaned project.

#### 5.5A. Add optional plan selector to project create form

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

#### 5.5B. Conditional `afterNew` hook on project creation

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

> **Hook chain:** Project afterNew → creates applied_plan (with `triggerAfterHooks`) → applied_plan afterNew runs → creates shoot_sessions + deliverables → each creates its linked task. The entire chain is fully atomic via Phase 5.1 — if any item fails at any depth, the entire chain (including the project itself) aborts and nothing persists.

> **`beforeNew` does NOT run for the applied_plan in this path.** When `videography_projects.afterNew` creates an applied_plan via `newItem`, the data goes through `addItemToDb` directly. The `newItem` hook config must include all values that `applied_plans.beforeNew` would set (status, appliedBy, etc.), which it does via `staticValues` and `userValues` above. The pricing snapshot (`basePrice`, `planName`, etc.) that `applied_plans.beforeNew` fetches from the `plans` collection via `fromDbValues` is **not replicated** in this hook — it only applies when the user creates an applied_plan directly from the UI. For the project-creation path, pricing is not needed at insert time since the user can configure it later from the applied_plan detail page.

**Files:**
- `apps/base-app/src/data/config/videography_projects.ts` — `planId` in create form + conditional `newItem` hook in `afterNew`

#### Phase 5.5 Tests

**File:** `packages/server-helpers/src/__tests__/newItemsFromArray.test.ts` (append to existing)

20. **All-or-nothing on project creation with plan:** Mock a hook failure during the applied_plan's `afterNew` chain → assert session `abortTransaction` called, no project, no applied_plan, no sessions, no deliverables, no tasks persisted — everything rolls back

#### Phase 5.5 Verification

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
- **`applied_plans` updates:** `newItemsFromArray` hook chain, `preventDuplicateCreate` idempotency guard, fully atomic hook chain via session threading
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
  - `newItemsFromArray` **(NEW)** — iterate an array from a source document, create one item per entry (or N per entry via `repeatByField`). Config shape: `sourceFromDb`, `arrayEntryValues`, `repeatByField`, `triggerAfterHooks`. Full-tree atomic behavior via session threading (Phase 5.1) — if any item fails at any depth, the entire chain aborts
  - `preventDuplicateCreate` **(NEW)** — idempotency guard that checks for existing records before insert. Config shape: `matchFields`, `errorMessage`
  - `condition` check **(EXISTING)** — `{ path, exists }` and `{ path, equals }` syntax to conditionally skip a hook when a field is absent or doesn't match
  - **Atomic transaction threading** **(NEW)** — `runConfigActions` accepts optional `session` parameter. When provided, all inserts, updates, and reads use the same MongoDB session. Routes create the session, start a transaction, and commit/abort at the boundary. Broadcasts deferred to side-effects (fire after commit). Recursive calls bubble side-effects to the parent.

---

## Implementation Order

1. **Phase 1** (standalone) — Add two arrays to Plans model + config + 1C tests
2. **Phase 2** (standalone) — Create `shoot_sessions` collection, model, config, hooks + clean up Wedding model + 2E tests
3. **Phase 3** (standalone) — Add `assignedTo` to Applied Deliverables + auto-create edit tasks + 3D tests
4. **Phase 4** (depends on Phase 3) — Deliverable versioning + 4F tests
5. **Phase 5.1** (standalone) — Atomic transaction threading: session through all recursive `runConfigActions` + tests 1–8
6. **Phase 5.2** (depends on 5.1) — `newItemsFromArray` hook type in `addValuesFromConfig.ts` + unit tests 1–8
7. **Phase 5.3** (standalone) — Model changes (`projectTitle`) + `preventDuplicateCreate` guard + project title in `beforeNew` + tests 9–12
8. **Phase 5.4** (depends on 1 + 2 + 3 + 5.1 + 5.2 + 5.3) — Wire `newItemsFromArray` hooks in `applied_plans.afterNew` + integration tests 13–19
9. **Phase 5.5** (depends on 5.4) — Plan selector on project create form + conditional `afterNew` hook + test 20
10. **Phase 6** (depends on 2 + 3 + 5.4) — Cross-linking UI + 6D manual verification
11. **Phase 7** (depends on all) — Documentation (root README + packages/server-helpers/README.md)

Phases 1, 2, 3, 5.1, and 5.3 can all be done in parallel.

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
| `apps/base-app/src/data/models/AppliedPlan.model.ts` | Add `projectTitle` snapshot field |
| `apps/base-app/src/data/config/applied_plans.ts` | Two `newItemsFromArray` hooks + `preventDuplicateCreate` (with `category`) + `projectTitle` fetch in `beforeNew` |
| `packages/db/utils/crud.ts` | `insertMultipleDocumentsWithTransaction` accepts optional `externalSession`, `findSingleDocument` accepts optional `session`, `insertDocument` accepts optional `session` |
| `packages/db/server/crud.ts` | `addItemsWithTransaction`, `updateItemFromDb`, `checkIfItemExistsOnDb`, `addItemToDb` gain optional `session` parameter |
| `packages/server-helpers/addValuesFromConfig.ts` | `newItemsFromArray` hook type + `session` threading (8 touch-points incl. `atomicVersionCreate`, `ensureSingleDefault`, `validateItemsLimit`) + side-effect bubbling + broadcast deferral (4 call sites) |
| `apps/base-app/src/app/api/create/route.ts` | Session lifecycle (try/commit/catch/abort/finally), `buildOperationCallback` forwards session |
| `apps/base-app/src/app/api/update/route.ts` | Same session pattern as create route |
| `apps/base-app/src/app/api/delete/route.ts` | Same session pattern as create route |
| `packages/helpers/src/types/statusTypes.ts` | Verify/add `"revision"` status |
| `apps/base-app/src/data/models/Task.model.ts` (or equivalent) | Add index `{ tenantId: 1, "meta.shootSessionId": 1 }` and `{ tenantId: 1, "meta.deliverableId": 1 }` |
| `apps/base-app/src/data/config/wedding_videography_tasks.ts` | Add deliverable + shoot_session related sections |
| `apps/base-app/src/data/config/videography_projects.ts` | Add optional `planId` to create form + conditional afterNew hook + shoot_sessions related section |
| `packages/server-helpers/src/__tests__/shootSessionHooks.test.ts` | **NEW** — shoot session hook + computed fields tests |
| `packages/server-helpers/src/__tests__/appliedDeliverableHooks.test.ts` | **NEW** — deliverable hook tests (afterNew, assignedTo snapshot, cross-tenant guard) |
| `packages/server-helpers/src/__tests__/deliverableVersioning.test.ts` | **NEW** — versioning logic tests (status transitions, pipeline shape, version cap) |
| `packages/server-helpers/src/__tests__/atomicTransactions.test.ts` | **NEW** — session threading tests (8 tests: external session, backward compat, recursive threading, all-or-nothing, side-effect bubbling, broadcast deferral) |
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
npx vitest run packages/server-helpers/src/__tests__/atomicTransactions.test.ts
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
5. **Phase 5.1 (atomic transactions):** Unit tests 1–8 pass — session threaded through recursive `runConfigActions`, broadcasts deferred, side-effects bubbled, all-or-nothing on failure. Existing hook chains (wedding + membership) work identically.
6. **Phase 5.2 (hook type):** Unit tests 1–8 pass — `newItemsFromArray` correctly iterates arrays, applies `repeatByField`, runs `modifiedValues`, forwards user context, and handles errors.
7. **Phase 5.3 (model + guards):**
   - Create an applied_plan from project detail → `projectTitle` is populated
   - Attempt to apply the same plan again → "already applied" error
   - Tests 9–12 pass
8. **Phase 5.4 (hook chain wiring):**
   - Apply plan with: 2 sessions (1x full, 1x rehearsal) + 2 deliverables (Highlight Film, Documentary)
   - Verify: 2 shoot sessions + 2 filming tasks + 2 deliverables + 2 edit tasks = **8 items total** (+ relationships)
   - Verify filming task titles contain project title (e.g., "Smith Wedding - Wedding Day - shoot session", NOT " - Wedding Day - shoot session")
   - Verify edit task titles contain project title (e.g., "Smith Wedding - Highlight Film", NOT " - Highlight Film")
   - Verify `appliedAt` is set on auto-created deliverables (not empty in UI)
   - Verify versions push: each auto-created deliverable has `versions: [{ version: 1, status: "draft" }]`
   - Idempotency: double-submit → "already applied" error
   - System plan: name-only entries (no `deliverableId`) → everything created correctly
   - Failure at any depth → entire chain rolls back, nothing persisted
   - Tests 13–19 pass
9. **Phase 5.5 (project creation path):**
   - Create project **without** plan → normal creation (wedding + membership only)
   - Create project **with** plan selected → everything auto-generated on project detail page
   - Verify project title flows into all task titles
   - Create a manual task (audio mix) from project detail → works alongside auto-created tasks
   - Failure during plan auto-generation → entire project creation rolls back (all-or-nothing)
   - Test 20 passes
10. **Phase 6:** Task detail shows linked deliverable. Task detail shows linked shoot session. Project shows shoot sessions list.
11. **End-to-end:** Create project with Gold Plan → 2 shoot sessions + 2 deliverables + 4 tasks auto-appear → fill in session stops → filming tasks update → assign editors → send deliverable v1 → revision → v2 auto-created → send v2 → approved
