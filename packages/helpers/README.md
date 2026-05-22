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

---

### `filterParser.ts` — `parseFiltersAndSort`

Parses the JSON `filters` query parameter sent by dashboard list pages and returns a MongoDB `filterQuery` + `sortObject` ready to hand to a model query. Recognized reserved tokens are stripped from the resulting query so they never reach the DB as raw field filters.

#### Signature

```ts
export interface UpcomingConfig {
    dateField: string;
    excludeStatuses?: string[];
}

export interface ParsedFiltersAndSort {
    filterQuery: Record<string, any>;
    sortObject: Record<string, 1 | -1>;
    limit?: number;
    skip?: number;
}

export function parseFiltersAndSort(
    filtersParam: string | undefined | null,
    upcomingConfig?: UpcomingConfig
): ParsedFiltersAndSort;
```

#### Reserved tokens

| Token | Purpose | Always stripped from `filterQuery`? |
|---|---|---|
| `_sort` | Sort field name | yes |
| `_order` | `"asc"` (default) / `"desc"` | yes |
| `_fieldTypes` | Per-key type metadata (`"date"`, `"number"`, ...) used to switch the per-field comparison | yes |
| `_dateFilter` | `"upcoming"` / `"past"` window selector — opt-in via `upcomingConfig` | yes |
| `_limit` | URL-driven page size — surfaced as `limit` on the return value | yes |
| `_offset` | URL-driven page offset — surfaced as `skip` on the return value | yes |

Any other unknown `_`-prefixed key is treated as a regular field filter.

#### `_limit` / `_offset` behavior (pagination)

URL-driven pagination rides the same reserved-token rails as `_sort` / `_dateFilter`. The parser extracts both values, sanitizes them, and forwards them as typed return-value fields so downstream callers (`/api/getData` → `getDataFromDb` → `findDocuments`) can append `.skip(...)` / `.limit(...)` to the Mongoose query chain. Neither key ever reaches Mongo as a raw field filter.

| Input | `result.limit` | `result.skip` | Notes |
|---|---|---|---|
| Token absent | `undefined` | `undefined` | Default — un-paginated query |
| `_limit: 25` (number or `"25"`) | `25` | unchanged | `parseInt(_, 10)` accepts either form |
| `_offset: 0` | unchanged | `0` | **Valid** first-page marker — distinct from `undefined` |
| `_limit: 0` | `undefined` | unchanged | Page size of zero is meaningless — coerced away |
| `_limit: -5` / `_offset: -1` | `undefined` | `undefined` | Negative values coerced away |
| `_limit: "abc"` | `undefined` | unchanged | `NaN` coerced away |
| `_limit: 25.7` | `25` | unchanged | `parseInt` truncates the fractional part |

**Asymmetry between `_limit` and `_offset`:** `_limit` requires `> 0` (a page of zero items is meaningless); `_offset` accepts `>= 0` (`0` is a legitimate first-page marker that callers need to distinguish from "no offset specified"). The DB layer's `> 0` no-op guard treats `skip: 0` as a no-op anyway, so the asymmetry has no observable effect on the Mongoose chain — but it preserves the page-position signal for UI components that derive `currentOffset` from the parsed value.

#### `_dateFilter` behavior

When `upcomingConfig` is provided AND the incoming filters carry `_dateFilter` equal to `"upcoming"` or `"past"`, `parseFiltersAndSort` delegates to [`buildDateWindowFilter`](#builddatewindowfilterts--date-window-filter-builder):

| Input | Resulting clause | Default sort injection |
|---|---|---|
| `_dateFilter: "upcoming"` + `dateField: "eventDate"` | `{ eventDate: { $gte: now } }` `$and`-merged into `filterQuery` | `{ eventDate: 1 }` (only if user has no `_sort`) |
| `_dateFilter: "past"` + `dateField: "eventDate"` | `{ eventDate: { $lt: now } }` `$and`-merged into `filterQuery` | `{ eventDate: -1 }` (only if user has no `_sort`) |
| `_dateFilter: "upcoming"` + `excludeStatuses: ["cancelled", "completed"]` | Adds `status: { $nin: [...] }` to the same clause object | unchanged |
| `_dateFilter: "all"` / arbitrary string | Token stripped; no clause; no sort change | n/a |
| `_dateFilter` present, `upcomingConfig` omitted | Token stripped; no clause (silent — category not opted in) | n/a |
| `_dateFilter` present, `upcomingConfig.dateField` empty | Token stripped; no clause; **`console.warn`** (misconfigured opt-in) | n/a |

The clause is merged via `$and` concatenation, **not** `Object.assign` / key-spread. This preserves any user-supplied filter on the same `dateField` (e.g. a date-range token via `_fieldTypes: "date"`) — the user's clause stays at the top level of `filterQuery` and the helper's clause is appended to `$and`.

`now` is computed inside `parseFiltersAndSort` at call time via `new Date()`. Tests must pin the clock with `vi.useFakeTimers()` / `vi.setSystemTime(...)` to be deterministic.

#### Sort precedence

If the user supplied a `_sort` (and optionally `_order`) in the incoming filters, that sort wins. The `_dateFilter`-injected default sort is applied **only** when the user did not pin a sort. Both behaviors coexist with the date-window clause — the user's sort does not suppress the filter, only the default sort.

#### Example

```ts
import { parseFiltersAndSort } from "@moix197/helpers";

const filtersParam = JSON.stringify({
    _dateFilter: "upcoming",
    title: "wedding",
});

const { filterQuery, sortObject } = parseFiltersAndSort(filtersParam, {
    dateField: "eventDate",
    excludeStatuses: ["cancelled", "completed"],
});
// filterQuery:
// {
//   title: { $regex: "wedding", $options: "i" },
//   $and: [{
//     eventDate: { $gte: <now> },
//     status: { $nin: ["cancelled", "completed"] },
//   }],
// }
// sortObject: { eventDate: 1 }
```

---

### `filterParser.ts` — `resolveUpcomingConfig`

Validates and forwards a category config's `filters.upcoming` opt-in. Use it on every route that consumes `parseFiltersAndSort`'s `upcomingConfig` parameter so the validation + warn behavior stays consistent across `/api/getData`, `/api/getAssignedItems`, and any future list endpoint.

#### Signature

```ts
export function resolveUpcomingConfig(
    cfgForCat: any,
    category: string,
): UpcomingConfig | undefined;
```

#### Behavior

| Input | Returns | Warns? |
|---|---|---|
| `cfgForCat` undefined / no `filters` / no `filters.upcoming` (not opted in) | `undefined` | no |
| `filters.upcoming.dateField` is missing, empty string, or non-string (malformed opt-in) | `undefined` | **yes** — `console.warn` includes the category name |
| `filters.upcoming` valid (`dateField` is a non-empty string) | the original config object (reference equality) | no |

The warn-on-malformed branch surfaces a misconfigured category on every request so the failure mode cannot hide. `parseFiltersAndSort`'s internal date-filter handler also no-ops on the same condition; this helper makes the failure visible at the route layer without producing a 500.

#### Canonical usage

```ts
import { parseFiltersAndSort, resolveUpcomingConfig } from "@moix197/helpers";

const { filterQuery, sortObject } = parseFiltersAndSort(
    filtersParam,
    resolveUpcomingConfig(cfgForCat, category),
);
```

---

### `pagination.ts` — Pagination

Pure pagination math used by URL-driven Prev/Next controls. Both functions are universal (safe in frontend and backend) and have zero React/DOM/Mongo dependencies.

#### `parsePageOffset(raw)`

Coerces the `_offset` URL param to a safe non-negative integer for use as the current page position.

```ts
export function parsePageOffset(raw: string | null): number;
```

| Input | Returns |
|---|---|
| `null` (param absent) | `0` |
| `"0"` | `0` |
| `"25"` | `25` |
| `"25.7"` | `25` (parseInt truncates) |
| `"-5"` | `0` (negative coerced) |
| `"abc"` / `""` | `0` (NaN / empty coerced) |

#### `previousOffset(currentOffset, pageSize)`

Returns the offset for the previous page, clamped at zero. Powers both the Prev button and the empty-response snap-back effect.

```ts
export function previousOffset(currentOffset: number, pageSize: number): number;
```

| Inputs | Returns |
|---|---|
| `(0, 25)` | `0` (already at start) |
| `(25, 25)` | `0` |
| `(50, 25)` | `25` |
| `(10, 25)` | `0` (clamp on underflow) |
| `(30, 25)` | `5` (non-multiple position) |

#### `shouldShowPagerControls(pageSize, currentOffset, displayDataLength)`

Decides whether the Prev/Next pager controls should be visible. Pure boolean of the three inputs — extracted from the dashboard category page so the hide-rule is unit-testable.

```ts
export function shouldShowPagerControls(
    pageSize: number | undefined,
    currentOffset: number,
    displayDataLength: number | null,
): boolean;
```

| Inputs | Returns | Why |
|---|---|---|
| `(undefined, *, *)` | `false` | Non-paginated category — no controls |
| `(0, *, *)` | `false` | `0` is falsy, treated as not configured |
| `(25, 0, 10)` | `false` | Single-page case — entire collection fits |
| `(25, 0, 25)` | `true` | Full first page, might be more |
| `(25, 0, 30)` | `true` | Defensive `>=` branch (over-full) |
| `(25, 0, null)` | `false` | Initial mid-fetch — avoid pre-data flash |
| `(25, 50, 7)` | `true` | Final short page — Prev must reach back |
| `(25, 50, 25)` | `true` | Full mid-collection page |
| `(25, 50, 0)` | `true` | Out-of-range URL — controls visible while snap-back fires |

The `displayDataLength: null` branch represents the mid-fetch state where `displayData` is `null`. On page 0 it resolves to "not full" (controls hidden); past page 0 the offset alone keeps controls visible. The `>=` (rather than `===`) is defensive — Mongo's `.limit(pageSize)` cannot return more rows than asked today, but `>=` keeps controls visible if a future change ever does.

#### Canonical usage

```ts
import {
    parsePageOffset,
    previousOffset,
    shouldShowPagerControls,
} from "@moix197/helpers";

const currentOffset = parsePageOffset(searchParams.get("_offset"));
const pageSize = categoryConfig?.itemsTable?.pageSize;

// Prev button click handler
const prevHandler = () => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("_offset", String(previousOffset(currentOffset, pageSize)));
    router.replace(`?${params.toString()}`);
};

// Render gate
const showPagerControls = shouldShowPagerControls(
    pageSize,
    currentOffset,
    Array.isArray(displayData) ? displayData.length : null,
);
```

---

### `dashboardLoadingState.ts` — `shouldShowDashboardSkeleton`

Pure boolean gate for the dashboard layout's `ContentAreaSkeleton`. Extracted so the truth-table is unit-testable and the accept-invite "skeleton forever" regression is locked down.

Returns `true` while config is `"idle"` or `"loading"`; or when an active tenant is present AND the userTenants fetch phase is `"idle"`, `"loading"`, or `"invalidated"`. Returns `false` on global dashboard routes (no active tenant) — the userTenants fetch never dispatches there by design, so gating on it would mask the page forever.

```ts
export function shouldShowDashboardSkeleton(input: {
    configStatus: "idle" | "loading" | "success" | "error" | undefined;
    userTenantsPhase:
        | "idle"
        | "loading"
        | "success"
        | "error"
        | "invalidated"
        | undefined;
    hasActiveTenant: boolean;
}): boolean;
```
