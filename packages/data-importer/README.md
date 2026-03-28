# @moix197/data-importer

Config-driven bulk data import orchestrator. Converts raw JSON records into fully-validated DB entities by sequencing calls through the existing `/api/create` and `/api/update` routes — no direct DB access, no bypass of lifecycle hooks or auth.

**Internal tool.** Only system owners can call `/api/import`.

---

## Package Structure

| Export | Use | Contents |
|--------|-----|----------|
| `@moix197/data-importer` | Client + Server | Types only (`ImportConfig`, `ImportRecord`, etc.) |
| `@moix197/data-importer/server` | Server only | `executeImport` + all types |

Never import `server` in a client component.

---

## Architecture

```
POST /api/import
        │
        ▼
  requireUserWithRole (system owner only)
        │
        ▼
  executeImport(records, config, ctx)
        │
        ├─ for each record:
        │      ├─ Step 1: contact   findOrCreate by email       → stores contactId
        │      ├─ Step 2: plan      findOrCreate by title        → stores planId
        │      ├─ Step 3: addon     findOrCreate by title (cond) → stores addonId
        │      ├─ Step 4: project   create, inject contactId     → stores projectId
        │      │              afterNew hook auto-creates Wedding
        │      ├─ Step 5: wedding   findAndUpdate by scopeId     → stores weddingId
        │      ├─ Step 6: applied_plan  create (if planId stored)
        │      ├─ Step 7: applied_addon create (if addonId stored)
        │      └─ Step 8: tasks     createMany, inject projectId
        │
        ▼
  ImportResult { totalRecords, successCount, errorCount, results[] }
```

**Key properties:**
- No direct DB access — all writes go through `/api/create` and `/api/update`, which run lifecycle hooks, validation, notifications, and realtime broadcasts
- Each industry defines its own `ImportConfig` file — zero package code changes for new industries
- Auth and validation are handled by the existing routes
- Architecture is queue-ready: swap `await executeImport(...)` for `QueueManager.addJob(...)` when async processing is needed

---

## Input JSON Format

The API accepts an array of `ImportRecord` objects. Each property maps to a step in the `ImportConfig`.

```json
[
  {
    "contact": {
      "email": "john@example.com",
      "name": "John Smith",
      "displayName": "John Smith"
    },
    "plan": { "title": "Gold Package" },
    "addon": { "title": "Drone footage" },
    "project": {
      "title": "Smith Wedding",
      "stage": "planing",
      "agreedTotal": 3500
    },
    "wedding": {
      "city": "Austin",
      "timezone": "America/Chicago",
      "couple": { "partnerA": "John Smith", "partnerB": "Jane Doe" },
      "segments": [
        {
          "kind": "ceremony",
          "startAt": "2025-06-15T14:00:00",
          "endAt": "2025-06-15T18:00:00",
          "location": { "name": "St. Mary's" }
        }
      ]
    },
    "tasks": [
      { "title": "Film ceremony",   "kind": "shoot", "priority": "high" },
      { "title": "Edit highlights", "kind": "edit",  "dueAt": "2025-07-15" }
    ]
  }
]
```

### Field Reference

| Top-level key | Used by step | Notes |
|---|---|---|
| `contact` | `contact` step | Must include `email` for `findOrCreate` deduplication |
| `plan` | `plan` step | Must include `title` for deduplication |
| `addon` | `addon` step | Optional — step is skipped if `addonId` not stored |
| `project` | `project` step | `contactId` and `industry` are injected automatically |
| `wedding` | `wedding` step | Applied to the auto-created Wedding via `findAndUpdate` |
| `tasks` | `tasks` step | Array — one task created per element; `scopeId` injected |

---

## Examples

### Example 1 — Standalone contacts import (with CSV column mapping)

Use `configKey: "contacts"` to import contacts independently. The `fieldMapping` handles common CSV header variations so you can drop an export directly without pre-processing.

**Request:**
```json
POST /api/import
{
  "configKey": "contacts",
  "activeTenant": { "_id": "<tenantId>" },
  "records": [
    {
      "Full Name": "Alice Martin",
      "Email Address": "alice@example.com" 
    },
    {
      "Full Name": "Bob Torres",
      "Email Address": "bob@example.com"
    },
    {
      "displayName": "Carol Lee",
      "email": "carol@example.com",
      "kind": "organization"
    }
  ]
}
```

**What happens per record:**
1. `fieldMapping` renames `"Full Name"` → `displayName`, `"Email Address"` → `email`, `"Phone"` → `phones`
2. `defaultValues` sets `kind: "person"` and `status: "active"` — **but not for Carol**, whose `kind` is already `"organization"` (no `overwrite: true`)
3. `findOrCreate` on `email` — re-running the same import never creates duplicates

**Response (all new):**
```json
{
  "totalRecords": 3,
  "successCount": 3,
  "errorCount": 0,
  "results": [
    { "recordIndex": 0, "success": true, "stepsCompleted": 1, "steps": [
        { "step": "contact", "action": "findOrCreate", "success": true, "createdId": "...", "found": false }
    ]},
    { "recordIndex": 1, "success": true, "stepsCompleted": 1, "steps": [
        { "step": "contact", "action": "findOrCreate", "success": true, "createdId": "...", "found": false }
    ]},
    { "recordIndex": 2, "success": true, "stepsCompleted": 1, "steps": [
        { "step": "contact", "action": "findOrCreate", "success": true, "createdId": "...", "found": false }
    ]}
  ]
}
```

Re-run the same request → all three steps report `"found": true`, zero duplicates.

**Default value behaviour:**
- Alice & Bob get `kind: "person"` (field was absent → default applied)
- Carol keeps `kind: "organization"` (field was present → default skipped)
- Empty string `""` is treated as absent — a record with `"kind": ""` would also receive the default

---

### Example 2 — Standalone plans import (with field mapping + defaults)

Seed reference plans before importing projects. Deduplicates on `code` so re-runs are safe.

**Request:**
```json
POST /api/import
{
  "configKey": "plans",
  "activeTenant": { "_id": "<tenantId>" },
  "records": [
    { "Plan Name": "Gold Package",   "Plan Code": "GOLD",   "Price": 2500, "Total Price": 2500 },
    { "Plan Name": "Silver Package", "Plan Code": "SILVER", "Price": 1800, "Total Price": 1800 },
    { "name": "Bronze Package",      "code": "BRONZE",      "price": 1200, "totalPrice": 1200, "currency": "eur" }
  ]
}
```

**What happens:**
1. `fieldMapping` translates `"Plan Name"` → `name`, `"Plan Code"` → `code`, `"Price"` → `price`, `"Total Price"` → `totalPrice`
2. `defaultValues` injects `status: "active"`, `currency: "usd"`, `discount: 0` — Bronze keeps `currency: "eur"` because its `currency` field is already set
3. `findOrCreate` on `code` — idempotent across re-runs

---

### Example 3 — Full project import (wedding videography)

This is the multi-step config that wires together a contact, plan, optional addon, project, wedding detail, applied plan/addon, and tasks in a single pass. The config is auto-selected by the tenant's `industry` field — no `configKey` needed.

**Request:**
```json
POST /api/import
{
  "activeTenant": { "_id": "<tenantId>" },
  "continueOnError": true,
  "records": [
    {
      "contact": {
        "email": "john@example.com",
        "displayName": "John Smith"
      },
      "plan": { "code": "GOLD" },
      "addon": { "title": "Drone footage" },
      "project": {
        "title": "Smith Wedding",
        "stage": "planning",
        "agreedTotal": 3500
      },
      "wedding": {
        "city": "Austin",
        "timezone": "America/Chicago",
        "couple": { "partnerA": "John Smith", "partnerB": "Jane Doe" },
        "segments": [
          {
            "kind": "ceremony",
            "startAt": "2025-06-15T14:00:00",
            "endAt":   "2025-06-15T18:00:00",
            "location": { "name": "St. Mary's" }
          }
        ]
      },
      "tasks": [
        { "title": "Film ceremony",   "kind": "shoot", "priority": "high" },
        { "title": "Edit highlights", "kind": "edit",  "dueAt": "2025-07-15" }
      ]
    },
    {
      "contact": {
        "email": "jane@example.com",
        "displayName": "Jane Doe"
      },
      "project": {
        "title": "Doe Wedding",
        "stage": "inquiry",
        "agreedTotal": 2000
      },
      "wedding": {
        "city": "Dallas",
        "timezone": "America/Chicago",
        "couple": { "partnerA": "Jane Doe", "partnerB": "Mark Doe" }
      },
      "tasks": []
    }
  ]
}
```

**Step sequence per record:**

| Step | Action | Condition | Notes |
|---|---|---|---|
| `contact` | `findOrCreate` on `email` | always | Stores `contactId` |
| `plan` | `findOrCreate` on `code` | only if `planId` not yet stored | Skipped for record 2 (no `plan` key) |
| `addon` | `findOrCreate` on `title` | only if `addonId` not yet stored | Skipped for record 2 (no `addon` key) |
| `project` | `create` | always | Injects `contactId` + `industry`; afterNew hook auto-creates Wedding |
| `wedding` | `findAndUpdate` | always | Finds Wedding by `scopeId = projectId`; merges wedding detail |
| `applied_plan` | `create` | only if `planId` stored | Skipped for record 2 |
| `applied_addon` | `create` | only if `addonId` stored | Skipped for record 2 |
| `tasks` | `createMany` | always | Each task gets `scopeId` + `scope` injected |

**Response:**
```json
{
  "totalRecords": 2,
  "successCount": 2,
  "errorCount": 0,
  "results": [
    {
      "recordIndex": 0,
      "success": true,
      "stepsCompleted": 8,
      "orphanedIds": [],
      "steps": [
        { "step": "contact",      "action": "findOrCreate",  "success": true, "createdId": "aaa", "found": false },
        { "step": "plan",         "action": "findOrCreate",  "success": true, "createdId": "bbb", "found": true  },
        { "step": "addon",        "action": "findOrCreate",  "success": true, "createdId": "ccc", "found": false },
        { "step": "project",      "action": "create",        "success": true, "createdId": "ddd" },
        { "step": "wedding",      "action": "findAndUpdate", "success": true, "createdId": "eee" },
        { "step": "applied_plan", "action": "create",        "success": true, "createdId": "fff" },
        { "step": "applied_addon","action": "create",        "success": true, "createdId": "ggg" },
        { "step": "tasks",        "action": "createMany",    "success": true, "itemCount": 2 }
      ]
    },
    {
      "recordIndex": 1,
      "success": true,
      "stepsCompleted": 5,
      "orphanedIds": [],
      "steps": [
        { "step": "contact", "action": "findOrCreate",  "success": true, "createdId": "hhh", "found": false },
        { "step": "project", "action": "create",        "success": true, "createdId": "iii" },
        { "step": "wedding", "action": "findAndUpdate", "success": true, "createdId": "jjj" },
        { "step": "tasks",   "action": "createMany",    "success": true, "itemCount": 0 }
      ]
    }
  ]
}
```

Steps for `plan`, `addon`, `applied_plan`, and `applied_addon` are absent from record 2's results because their conditions evaluated to false and they were skipped entirely.

---

## ImportConfig Reference

Located at `apps/base-app/src/data/importConfigs/`.

```typescript
import type { ImportConfig } from "@moix197/data-importer";

export const myConfig: ImportConfig = {
  industry: "my_industry",  // auto-selected by tenant's industry field
  key: "my_key",            // OR use an explicit key with configKey in the request
  steps: [
    {
      name: "contact",           // Human label shown in results
      category: "contacts",      // API category (maps to /api/create?category=contacts)
      action: "findOrCreate",    // See Action Types below
      dataPath: "contact",       // Key in ImportRecord to use as input data
      matchField: "email",       // Field to check for existing records
      storeAs: "contactId",      // Store _id here for use by later steps
    },
  ],
};
```

### Action Types

| Action | Description |
|---|---|
| `create` | Always POST `/api/create` — creates a new record unconditionally |
| `findOrCreate` | GET to check if a record with `matchField` value exists; POST to create only if not found |
| `findAndUpdate` | Find an existing record by `findFilter`, then POST `/api/update` with the step data |
| `createMany` | POST `/api/create` for each element in an array; `dataPath` must be `"array:path"` |

### Step Fields

| Field | Type | Required | Description |
|---|---|---|---|
| `name` | `string` | Yes | Human-readable label (appears in results) |
| `category` | `string` | Yes | API category (e.g. `"contacts"`, `"projects"`) |
| `action` | `StepAction` | Yes | One of the four action types above |
| `dataPath` | `string \| null \| "$" \| "array:path"` | Yes | Path in ImportRecord; `null` = no input (inject-only); `"$"` = use the whole record as data; `"array:tasks"` = one item per element |
| `matchField` | `string` | For `findOrCreate` | Field used to find existing records — **must be present in record data or import fails** |
| `findFilter` | `Record<string, any>` | For `findAndUpdate` | Filter to locate record; use `$$storedKey` to reference stored IDs |
| `injectValues` | `InjectedValue[]` | No | Values to merge into step data before the API call |
| `storeAs` | `string` | No | Key under which to store the result `_id` for later steps |
| `condition` | `{ storedKey, exists }` | No | Skip this step unless a stored key is (or is not) present |
| `fieldMapping` | `FieldMapping[]` | No | Rename input fields before processing; unmapped fields are kept as-is |
| `defaultValues` | `DefaultValue[]` | No | Set field defaults after mapping; skipped when field already has a value (unless `overwrite: true`) |

### FieldMapping Fields

| Field | Description |
|---|---|
| `from` | Source key in the input data (e.g. `"Email Address"`) |
| `to` | Target field path (supports dot notation, e.g. `"address.city"`) |

### DefaultValue Fields

| Field | Description |
|---|---|
| `field` | Target field path (supports dot notation) |
| `value` | The value to set |
| `overwrite` | If `true`, set the value even when the field is already present. Default: `false`. Empty string `""` counts as absent — defaults apply over it even without `overwrite`. |

### InjectedValue Fields

| Field | Description |
|---|---|
| `field` | Target field path in the step data (supports dot notation: `"event.location"`) |
| `fromStored` | Key in `storedRefs` to read (e.g. `"projectId"`) |
| `value` | Static literal value (e.g. `"projects"` for a `scope` field) |

Use `fromStored` **or** `value` — not both.

### Condition

```typescript
condition: { storedKey: "addonId", exists: true }
// → run this step ONLY IF addonId was stored by a previous step

condition: { storedKey: "addonId", exists: false }
// → run this step ONLY IF addonId was NOT stored
```

### findFilter — $$storedKey syntax

```typescript
findFilter: { scopeId: "$$projectId" }
// → resolves to { scopeId: "<value stored under projectId>" }
// → throws a hard error if projectId was never stored (missing storeAs on earlier step)
```

---

## API Request / Response

### Request

```
POST /api/import
Authorization: Bearer <token>
Content-Type: application/json

{
  "records": [ ...ImportRecord[] ],
  "activeTenant": { "_id": "<tenantId>" },
  "continueOnError": false,
  "dryRun": false,
  "configKey": "contacts"
}
```

| Field | Default | Description |
|---|---|---|
| `records` | — | Array of import records |
| `activeTenant._id` | — | Tenant ID — required |
| `continueOnError` | `false` | If `true`, failed records don't stop the import |
| `dryRun` | `false` | If `true`, all steps are simulated with no DB writes |
| `configKey` | — | Explicit config key (e.g. `"contacts"`, `"plans"`, `"addons"`). Omit to auto-select by tenant industry. |

### Response

```json
{
  "totalRecords": 2,
  "successCount": 1,
  "errorCount": 1,
  "results": [
    {
      "recordIndex": 0,
      "success": true,
      "stepsCompleted": 8,
      "orphanedIds": [],
      "steps": [
        { "step": "contact",      "action": "findOrCreate", "success": true, "createdId": "...", "found": false },
        { "step": "plan",         "action": "findOrCreate", "success": true, "createdId": "...", "found": true },
        { "step": "project",      "action": "create",       "success": true, "createdId": "..." },
        { "step": "wedding",      "action": "findAndUpdate","success": true, "createdId": "..." },
        { "step": "applied_plan", "action": "create",       "success": true, "createdId": "..." },
        { "step": "tasks",        "action": "createMany",   "success": true, "itemCount": 2 }
      ]
    },
    {
      "recordIndex": 1,
      "success": false,
      "error": "HTTP 500 from /api/create",
      "stepsCompleted": 2,
      "orphanedIds": ["<contactId>", "<planId>"],
      "steps": [...]
    }
  ]
}
```

**`stepsCompleted`** — How many steps ran successfully before failure. On success, equals total steps executed.

**`orphanedIds`** — IDs of entities that were **newly created** (not found via `findOrCreate`) before the failure. On success, always `[]`. Use this list to reconcile or delete partial data after a failed import.

---

## Safety Guarantees

Four guards prevent silent data corruption:

| Guard | What it prevents |
|---|---|
| `res.ok` check before `.json()` in all fetch wrappers | HTTP 4xx/5xx responses are no longer silently treated as success — stops the cascade immediately |
| `orphanedIds` in failed `RecordResult` | Operator knows exactly which entities were already written and need manual cleanup |
| Hard error on missing `$$storedKey` in `findFilter` | A missing `storeAs` on an earlier step throws immediately with the key name, instead of querying with `"undefined"` as the filter value |
| Hard error on missing `matchField` value in `findOrCreate` | Missing dedup field throws immediately instead of silently creating a duplicate record |

---

## Error Handling

- Each step failure is captured in `StepResult.error`
- By default (`continueOnError: false`), the import halts at the first failed record
- With `continueOnError: true`, all records are attempted; failed ones appear with `success: false`, `stepsCompleted`, and `orphanedIds`
- HTTP errors from downstream routes surface as `"HTTP 5xx from /api/create"`
- Config errors (missing `$$key`, missing `matchField`) surface as descriptive step errors naming the exact step and field

---

## Dry Run

Set `dryRun: true` in the request body. All step conditions and sequencing logic runs normally, but no `fetch()` calls are made. Every step reports `success: true`. Use this to validate your JSON structure before committing data.

> **Known limitation:** Conditions that depend on stored IDs from previous steps may not evaluate correctly in dry run, since no IDs are actually stored. Use dry run for structural validation only.

---

## Adding a New Import Config

Two patterns — pick based on how the config will be selected:

**Pattern A — auto-selected by tenant industry** (multi-step, industry-specific flows):
1. Create `apps/base-app/src/data/importConfigs/<industryName>.ts`
2. Set `industry: "my_industry"` matching the tenant's industry string
3. Register it in `apps/base-app/src/app/api/import/route.ts`:
   ```typescript
   const importConfigs: Record<string, ImportConfig> = {
     wedding_videography: weddingVideographyImportConfig,
     my_new_industry:     myNewIndustryImportConfig,  // <- add here
   };
   ```

**Pattern B — explicitly selected by `configKey`** (standalone reference data, shared across industries):
1. Create `apps/base-app/src/data/importConfigs/<name>.ts`
2. Set `key: "my_key"` — callers pass `configKey: "my_key"` in the request body
3. Register it under that same key:
   ```typescript
   const importConfigs: Record<string, ImportConfig> = {
     contacts: contactsImportConfig,  // <- add here
   };
   ```

No changes to the `@moix197/data-importer` package are needed for either pattern.

---

## Roadmap

These are real issues that don't block the current internal use case. Address when moving to async queue or exposing to non-owner users.

| Issue | Current state | Planned fix |
|---|---|---|
| O(N×S) HTTP overhead | One auth-validated HTTP call per step | New bulk `/api/create-many` endpoint — validate once, skip per-call auth overhead |
| No record count limit | Operators control input manually | Add `maxRecordsPerBatch: 500` guard in the route |
| TOCTOU race in `findOrCreate` | Single operator, sequential — acceptable | Idempotency key header on `/api/create` |
| No import idempotency (retry = duplicates) | Manual retries accepted for now | Accept optional `importId`; store `ImportJob` record; skip if already run |
| `createMany` partial results unidentifiable | All-or-nothing `itemCount` per step | Replace `itemCount` with `succeeded[]` + `failed[]` per-item arrays |
| Dry run condition evaluation broken | Fine for structural validation | Simulate `storedRefs` with fake UUIDs during dry run |
| No static config validation | Configs are hand-authored by devs | `validateConfig()` pass before processing any records |
| No `ImportJob` audit trail | Results in API response only | Write `ImportJob` DB record at start, update on complete — also sets up BullMQ data model |
| `continueOnError: false` kills on row 0 failure | Acceptable for internal use | Add `quarantine` mode: bad records collected separately, good ones continue |
| Auth headers forwarded to `baseUrl` | Internal env, controlled config | Assert `baseUrl` starts with own origin |
| NoSQL injection via filter params | Config is dev-controlled | Verify `/api/read` rejects filter keys starting with `$` |
| All results held in memory | Small datasets, acceptable | Streaming results or progressive DB writes |
