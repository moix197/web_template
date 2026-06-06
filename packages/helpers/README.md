# @moix197/helpers

Shared, mostly-pure utility helpers for the config-driven platform. This package is safe to import from both server and client code — backend-only utilities live in `@moix197/server-helpers` instead.

## API / Available Methods & Components

### `resolveFieldDisplayValue.ts` — `resolveFieldDisplayValue`

Pure, **frontend-safe** resolver that turns a raw stored field value into its human-readable label using the field's config-defined `options`. Imports nothing from the backend (no mongoose, `@moix197/db`, `@moix197/mailer`, or `@moix197/server-helpers`), so it is safe to call from client components such as table renderers.

#### Signature

```ts
export function resolveFieldDisplayValue(
  fieldPath: string,
  rawValue: any,
  config: any,
  category: string
): any;
```

#### Polymorphic-`options` contract

A config form field's `options` is **polymorphic** at runtime:

- usually an **array** of `{ value, name }` options, where `name` is either a plain string or an i18n map (e.g. `{ en, es }`);
- but sometimes a **string category-reference** (e.g. `options: "roles"`) telling the form to populate the select dynamically from another category.

#### Array-only guarantee

The resolver only attempts a label lookup when `Array.isArray(field.options)` is true. For any non-array `options` — string-ref, `null`, or `undefined` — it returns the raw value untouched and **never throws**. This is what makes it safe to render columns whose field uses a string-ref `options`.

#### Behavior

| Condition | Returns |
|---|---|
| `rawValue == null`, or missing `config`/`category` | `rawValue` |
| Field or its form-fields not found in config | `rawValue` |
| `options` not an array (string-ref / null / undefined) | `rawValue` |
| Array `options`, no matching `value` (strict `===`) | `rawValue` |
| Match found, `name` is a string | `name` |
| Match found, `name` is an i18n object | `name.en ?? Object.values(name)[0] ?? rawValue` |
| Match found, `name` missing / empty `{}` | `rawValue` |

Matching is **strict `===` with no coercion**: `rawValue: 1` (number) does not match `value: "1"` (string). Falls back to `forms.update.values` when `forms.create` is absent.

#### Example

```ts
import { resolveFieldDisplayValue } from "@moix197/helpers";

// Array options → label
resolveFieldDisplayValue("status", "active", config, "members"); // "Active"

// String-ref options (e.g. options: "roles") → raw value, no throw
resolveFieldDisplayValue("role", "admin", config, "invites"); // "admin"
```

---

### `pwa/isPwaStandaloneMode.ts` — PWA Standalone Mode Detection

Pure utility that detects whether the app is running as an installed PWA in standalone mode (added to home screen on iOS or Android). Safe for SSR — returns `false` on the server.

#### Signature

```ts
export function isPwaStandaloneMode(): boolean;
```

#### Behavior

| Context | Return value |
|---|---|
| Server (SSR/SSG) — `window` is `undefined` | `false` |
| Browser, normal tab | `false` |
| Browser, PWA standalone (home screen) | `true` |

Uses `window.matchMedia("(display-mode: standalone)").matches`. Supported on iOS Safari and Android Chrome for installed PWAs.

#### Example

```ts
import { isPwaStandaloneMode } from "@moix197/helpers";

if (isPwaStandaloneMode()) {
  // Use polling-based OAuth instead of direct NextAuth redirect
}
```

---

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

### Bulk Create Helpers

Pure, client-safe utilities for the bulk-create feature. None of these import backend-only packages.

#### `bulkCreateValidation.ts` — `validateBulkRow`

Validates and strips a single bulk-create row against a flat `dataModel` field list.

```ts
export function validateBulkRow(
    row: Record<string, unknown>,
    dataModel: DataModelField[],
    rowIndex?: number,
): BulkRowValidationResult;
```

| `DataModelField` properties used | Effect |
|---|---|
| `name` | Defines allowed keys — extra keys are silently stripped |
| `label` | Used in error messages (falls back to `name`) |
| `required` | Missing or empty value produces an error |
| `validation: "email"` | Present non-empty value must match a basic email regex |

Guard: when `rowIndex >= 100` the function short-circuits with an `_row` error and an empty `strippedRow`.

Returns `BulkRowValidationResult`:
```ts
{ isValid: boolean; errors: Record<string, string>; strippedRow: Record<string, unknown> }
```

#### `csvToRows.ts` — `csvToRows`

Maps PapaParse `{ header: true }` output to bulk-create rows with unrecognized-header detection.

```ts
export function csvToRows(
    data: Record<string, string>[],
    meta: { fields?: string[] },
    knownFieldKeys: Set<string>,
): CsvToRowsResult;
```

- `data` — `ParseResult<Record<string, string>>["data"]` from PapaParse
- `meta` — `ParseResult["meta"]` (supplies `fields` for header inspection)
- `knownFieldKeys` — set of valid field names from the category config

Returns `CsvToRowsResult`:
```ts
{ rows: CsvRow[]; unrecognizedHeaders: string[] }
```

Empty rows (all values whitespace or missing) are filtered out.

#### `bulkCreateExamples.ts` — Example Data Generators

Three functions that produce example/template data from a category's field definitions. All skip fields with `type === "calculated"`. Values cycle across rows so each row differs.

**`generateExampleRows(fields, count?)`**

```ts
export function generateExampleRows(
    fields: DataModelField[],
    count?: number,   // default: 2
): Record<string, unknown>[];
```

Returns `count` rows of example data. Type-aware: `text` fields get `"Example Label N"`, `number` fields get `100 + N`, `email` fields get `userN@example.com`, select fields cycle through `options`, multi-select fields pick two options per row.

**`generateJsonSkeleton(fields)`**

```ts
export function generateJsonSkeleton(fields: DataModelField[]): string;
```

Returns a JSON-with-comments string for use as a textarea placeholder. Shows the expected structure with available values for select/multi-select fields. Not valid JSON — intended as a human-readable hint.

**`generateCsvTemplate(fields, count?)`**

```ts
export function generateCsvTemplate(
    fields: DataModelField[],
    count?: number,   // default: 2
): string;
```

Returns a CSV string with a header row plus `count` example data rows. Cell values are RFC 4180 escaped. Multi-value fields are joined with `|`.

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

---

### `utils.ts` — `getLocalStorage` / `setLocalStorage`

Safe localStorage accessors. All writes are JSON-encoded (`setLocalStorage` always `JSON.stringify`s the value). `getLocalStorage` `JSON.parse`s on read.

#### Signature

```ts
export function getLocalStorage<T = any>(key: string, defaultValue?: T): T | null;
export function setLocalStorage(key: string, value: any): boolean;
```

#### `getLocalStorage` behavior

| Context | Return value |
|---|---|
| Server (SSR) — `window` is `undefined` | `defaultValue ?? null` |
| Key absent (`getItem` returns `null`) | `defaultValue ?? null` |
| Stored value is valid JSON | parsed value |
| Stored value fails to parse (raw/legacy primitive, empty string) | `defaultValue ?? null` |

**Parse failures are silent** — on any `JSON.parse` error, `getLocalStorage` returns `defaultValue` (or `null`) without throwing and **without emitting any `console.error` / `console.warn`**. This makes the reader fail-safe against legacy raw-primitive values (e.g. `'all'` stored without quotes) and the `''` clear-sentinel, so stale localStorage never floods the console with `SyntaxError`.

#### Example

```ts
import { getLocalStorage } from "@moix197/helpers";

// Valid JSON round-trips:
getLocalStorage<string>("view", "all"); // stored '"list"' → "list"

// Legacy raw value falls back silently (no console error):
getLocalStorage<string>("view", "all"); // stored 'all' (no quotes) → "all"
```

### `userPreferencesBoxes.ts` — Box State Helpers

Sparse open/closed persistence for dashboard `SectionBorder` boxes. Only
closed boxes are stored (`false`); an open box is represented by the **absence**
of its key. `true` is never written.

#### `BoxPatch` type

```ts
type BoxPatch =
    | { path: string; value: false; unset?: never } // close: store false at boxes.<id>
    | { path: string; unset: true; value?: never };  // reopen: remove boxes.<id>
```

#### `PreferencePatch` type

A superset of `BoxPatch` that accepts an arbitrary scalar `value` at any
dot-notation `path` (not just `boxes.<id>` closed-state). Used for scalar
preferences such as `theme` and `locale`:

```ts
type PreferencePatch =
    | { path: string; value: unknown; unset?: never } // set: store value at path
    | { path: string; unset: true; value?: never };   // remove the key
```

`BoxPatch` remains the narrow box-only type; `PreferencePatch` is the type
`updatePreference` accepts (a box patch is a valid `PreferencePatch`). It is
RETAINED: produced by `buildPreferencePatchFromFormData` from the config-driven
preferences form `cb`, and consumed by `useUserPreferences().updatePreference`.

#### `getBoxState(preferences, boxId)`

Returns the persisted state for a box. Absent key → `true` (open); stored
`false` → `false` (closed).

#### `buildBoxPatch(sectionId, closed)`

Builds the sparse `BoxPatch` for a box toggle:

- `closed === true` → `{ path: "boxes.<sectionId>", value: false }` (store closed)
- `closed === false` → `{ path: "boxes.<sectionId>", unset: true }` (reopen = remove key)

```ts
import { buildBoxPatch, getBoxState, type BoxPatch } from "@moix197/helpers";

buildBoxPatch("statsPanel", true);  // { path: "boxes.statsPanel", value: false }
buildBoxPatch("statsPanel", false); // { path: "boxes.statsPanel", unset: true }

getBoxState({ ...prefs, boxes: {} }, "statsPanel");            // true  (open)
getBoxState({ ...prefs, boxes: { statsPanel: false } }, "x");  // true  (sibling absent)
```

#### `buildPreferencePatchFromFormData(formData)`

Adapts a `BasicForm` per-field partial (update mode) into a sparse
`PreferencePatch` relative to the inner `preferences` object. The config form's
`cb` invokes this once per changed field. Handles both the FLAT dot-path shape
emitted by `InputSelect` (`{ "preferences.theme": "dark" }`) and the NESTED
shape from text/date inputs (`{ preferences: { theme: "dark" } }`), flattening
either to its leaf, stripping the leading `preferences.`, so the result is
relative to the stored preferences object. Returns `null` when no
`preferences.<leaf>` value is present (the caller then skips the write):

```ts
import { buildPreferencePatchFromFormData } from "@moix197/helpers";

buildPreferencePatchFromFormData({ "preferences.theme": "dark" }); // { path: "theme", value: "dark" }
buildPreferencePatchFromFormData({ preferences: { locale: "es" } }); // { path: "locale", value: "es" }
buildPreferencePatchFromFormData({});                              // null
```

> The previous `buildScalarPatch(path, value)` helper was removed in Phase 4 of
> the category-boxes plan — the bespoke settings panel that called it directly
> is deleted; the config form routes scalar writes through
> `buildPreferencePatchFromFormData` instead.
