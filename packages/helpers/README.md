# @moix197/helpers

Shared, mostly-pure utility helpers for the config-driven platform. This package is safe to import from both server and client code — backend-only utilities live in `@moix197/server-helpers` instead.

## API / Available Methods & Components

### `buildDateWindowFilter.ts` — Date-Window Filter Builder

Pure helper that builds a MongoDB filter clause selecting records whose `dateField` falls in an "upcoming" or "past" window relative to a caller-supplied `now`. The caller owns `now` so the function stays deterministic under test.

#### Signature

```ts
export function buildDateWindowFilter(
    dateField: string,
    mode: "upcoming" | "past",
    now: Date,
    excludeStatuses?: string[]
): Record<string, unknown>;
```

#### Behavior

| Input | Output |
|---|---|
| `mode: "upcoming"` | `{ [dateField]: { $gte: now }, ...statusClause }` |
| `mode: "past"` | `{ [dateField]: { $lt: now }, ...statusClause }` |
| `excludeStatuses` empty / absent | No `status` clause added |
| `excludeStatuses` non-empty | Appends `status: { $nin: excludeStatuses }` |
| `dateField` empty, `null`, or `undefined` | **Throws** — guards against `{ undefined: ... }` leaking into a Mongo query |
| `dateField === "status"` | **Throws** — would silently clobber the status-exclusion clause |

Records where `dateField` is `null` or missing are excluded from `"upcoming"` results by MongoDB semantics (`$gte` / `$lt` do not match null/missing). This is intentional — such records are neither upcoming nor past.

#### Merge semantics for callers

Merge the returned clause into a parent filter using **`$and` concatenation**, not `Object.assign` / key-spread. A user may already have a filter on the same `dateField` (for example, a date-range token produced by `parseFiltersAndSort`'s `_fieldTypes: "date"` branch); a key-level merge would silently overwrite one clause with the other.

```ts
parentFilter.$and = [...(parentFilter.$and ?? []), clause];
```

#### Example

```ts
import { buildDateWindowFilter } from "@moix197/helpers";

const now = new Date();
const tenantId = "...";
const clause = buildDateWindowFilter(
    "eventDate",
    "upcoming",
    now,
    ["cancelled", "completed"]
);
// clause:
// {
//   eventDate: { $gte: now },
//   status: { $nin: ["cancelled", "completed"] },
// }

const query: Record<string, unknown> = { tenantId };
query.$and = [...(query.$and as unknown[] ?? []), clause];
await Model.find(query).sort({ eventDate: 1 });
```
