# @moix197/helpers

Shared, mostly-pure utility helpers for the config-driven platform. This package is safe to import from both server and client code — backend-only utilities live in `@moix197/server-helpers` instead.

## Config types

Runtime-free types for category configs (`apps/base-app/src/data/config`). All are exported from the package root (`import type { CategoryConfig } from "@moix197/helpers"`).

| File (`src/types/config/`) | Exports |
|---|---|
| `categoryConfigTypes.ts` | `CategoryConfig`, `CategoryDataDef`, `CategoryAccessDef`, `CategoryFormsDef`, `CreateFormDef`, `UpdateFormDef`, `ReadFormDef`, `FormFieldsDef`, `CategoryDataScope`; registry: `CategoryConfigMap`, `IndustryConfigRegistry`, client (role-filtered) configs: `ClientCategoryConfig` (adds `perm?: ScopedCategoryPermissions`, `data.hasNoPermissions?`), `ClientCategoryConfigMap`, `ScopedCrudFlags`; `ResolveIndustryConfigs`, `GetCategoryConfig`; literals: `ConfigFieldName<C>`; exactness: `ExtraKeyPaths`, `RejectExtraKeys` |
| `configFieldTypes.ts` | `FieldDef` (union on `type`, one `XxxFieldDef` per member), `FieldType`, `FieldDefOfType<T>`, `isFieldOfType`, `ValidationRuleName` / `VALIDATION_RULE_NAMES`, `FieldAccess`, `FieldOption(s)`, `FieldListSection`, `ReadFieldDef`, `ValidatedFieldDef` / `ValidatedFieldOption` (what `@moix197/validation` accepts) |
| `configHookTypes.ts` | `HookAction` (union on `type`, one `XxxAction` per engine action), `HookActionType`, `HookActionOfType<T>`, `LifecycleHookAction` (all but `deleteItem`), `assertNeverHookAction`, `HookCondition`, `HookValueBuilders`, `ModifiedValue`, `FromDbValue`, `HookRecipients`, `HookEmail`, `HookNotification` |
| `configUiTypes.ts` | `ItemsTableConfig` / `ItemsTableColumn` (`EmptyItemsTableColumn`: the `{}` column quirk), `CustomActionDef` (union on `type`), `CustomActionHookDef`, `RelatedSectionDef`, `VisibilityConfigDef`, `AccessMirroringConfigDef`, `PdfExtractionDef`, `CommandPaletteConfigDef`, ... |
| `configCommonTypes.ts` | `ResolvedConfigTexts<T>` (a config after `resolveConfigLocales`: every `{ en, es }` is a string), `ConfigText`, `LocalizedText`, `ConfigIcon`, `ConfigLiteral(Map)`, `ConfigPathMap`, `RoleAllowLists`, `StatusTransitionMap`, `ConfigColor`, `LegacyConfigQuirk` |

Runtime helpers: `configHelpers/defineCategoryConfig.ts` (`defineCategoryConfig`) and `configHelpers/readFormFields.ts` (`isRecord`, `readCreateFormFields` for registries received as `unknown`; `createFormValues(config.forms?.create)` for a typed config: the create fields, `undefined` without a create form or on the `forms.create: []` quirk).

Every config under `apps/base-app/src/data/config` is declared with `defineCategoryConfig`; `typedConfigsShape.test.ts` proves each conversion kept the runtime object (snapshot taken before conversion). The app registry (`getConfigByCategory`) returns a `CategoryConfigMap`. The config types are type aliases (not interfaces) so they stay assignable to consumers' indexed slice types.

### Declaring a config

```ts
const invoices = defineCategoryConfig({
    data: { name: "invoices", singularName: "Invoice", pluralName: "Invoices" },
    forms: { create: { values: [{ name: "amount", type: "number", validation: "amount" }] } },
});
```

`defineCategoryConfig` returns its argument unchanged. The literal is checked against `CategoryConfig` at every depth: an unknown or misplaced key fails with the offending paths (`unknownConfigKeys: ".itemsTable.values[4].clasName"`). Literals are kept (`ConfigFieldName<typeof invoices>` is `"amount"`), and arrays become readonly.

### Typing functions that receive config parts

- A whole config: `config: CategoryConfig` (or `CategoryConfig | undefined` from a `CategoryConfigMap` lookup). Generic `<C extends CategoryConfig>` only when the result depends on the literals (`ConfigFieldName<C>`).
- A field: `field: FieldDef`; one kind: `FieldDefOfType<"select">`. Validation-only consumers take `ValidatedFieldDef` (`validation` optional: a radio has none and validation reports it as missing rules).
- A hook list: `readonly HookAction[]` (`readonly LifecycleHookAction[]` outside afterDelete). Always accept `readonly` arrays: config literals are readonly.
- Narrow with `switch (action.type)` / `switch (field.type)`. End hook switches with `default: return assertNeverHookAction(action)` so a new member is a compile error. `isFieldOfType(field, "date")` narrows a single field.

### Rules

- No `any` (enforced repo-wide by `@typescript-eslint/no-explicit-any` in `npm run lint`), no `as unknown as`, no `@ts-ignore` / `@ts-expect-error` in configs or their consumers.
- Do not redeclare a config shape locally (`FieldDef`, `isRecord`, `readCreateFormFields` copies): import these. Packages that cannot take a value dependency use `import type`.
- `unknown` only at trust boundaries (request bodies, DB rows, registries passed opaquely such as `deps.configs`); parse once there with `isRecord` / `readCreateFormFields`, then pass typed values inward.
- A live config that is wrong is not loosened: its property is typed `LegacyConfigQuirk<WrongShape, "what the engine really does">` at that one key, until the config is fixed on purpose (then delete the quirk).

## API / Available Methods & Components

### `server/appSecrets.ts` — internal secrets from `APP_SECRET` (server-only)

Import by deep path only: `@moix197/helpers/src/server/appSecrets`. It is **not** re-exported from `index.ts`, `server.ts` or any barrel, and must never be imported from a `"use client"` file (`src/__tests__/appSecrets.test.ts` fails otherwise). Every getter returns `undefined` when `window` exists, reads `process.env` (or the `env` argument) at call time, and never logs a value.

Rule: an explicitly set env var always wins and is returned verbatim (empty or whitespace-only counts as unset). Only when it is unset is the secret derived from `APP_SECRET`: HKDF-SHA256, ikm = `APP_SECRET.trim()`, salt `"app-secret-v1"`, info = label, 32 bytes, lowercase hex (64 chars). `APP_SECRET` must have ≥32 chars and ≥8 distinct characters after trim; a set-but-rejected value counts as unset and logs one error per process (`[secrets] APP_SECRET is set but rejected ...`). Never change `APP_SECRET` on a live deployment: every derived secret rotates.

| Function | Env checked first | Label |
|---|---|---|
| `getSessionSecret(env?)` | `AUTH_SECRET`, then `NEXTAUTH_SECRET` | `auth-session` |
| `getInternalSecret("WS_SECRET", env?)` | `WS_SECRET` | `ws` |
| `getInternalSecret("CRON_SECRET", env?)` | `CRON_SECRET`; never derived when `VERCEL` is set | `cron` |
| `getInternalSecret("HEALTH_SECRET", env?)` | `HEALTH_SECRET` | `health` |
| `getInternalSecret("EMAIL_INTEGRATION_STATE_SECRET", env?)` | `EMAIL_INTEGRATION_STATE_SECRET` | `email-integration-state` |
| `getPaymentEncryptionKeys(env?)` → `{ key, salt } \| undefined` | `PAYMENT_ENCRYPTION_KEY` + `_SALT` as a pair: both set → verbatim; both unset → derived; one set → `undefined` | `payment-encryption-key` / `-salt` |
| `getUnsubscribeLinkKey(env?)` | none: always derived, from `APP_SECRET` or, without a usable one, from the session secret | `unsubscribe-link` |

Also: `deriveAppSecret(appSecret, label)` (pure HKDF), `isUsableAppSecret(raw)`, and `describeSecretSources(env?)` → `[{ name, source: "explicit" | "derived" | "missing", value? }]` (`value` only for derived entries; the session secret is listed as `AUTH_SECRET`). Twin: `packages/realtime-server/src/appSecret.ts` copies the derivation; both are pinned by the same known-answer test values.

Startup report (never logs values):

- `warnIfDerivedEncryptionKeyInUse(featureNames?, env?, log = console.warn): boolean` — warns when the payment encryption pair is derived from `APP_SECRET` (stored credentials then depend on it: "pin with `npm run secrets:print`; never change APP_SECRET"). `featureNames`: `undefined` → warn whenever derived; `[]` → no warning; non-empty → the warning names the features. Returns whether it warned.
- `reportAppSecretStatus(env?, log = console, opts?: { derivedKeyWarning?: boolean })` — called once from `apps/base-app/src/instrumentation.ts` outside `next build`: logs the rejected-`APP_SECRET` error (and marks it logged, so getters do not repeat it), otherwise the generic derived-key warning. `derivedKeyWarning: false` skips only that warning (default `true`, the previous behaviour). Boot sequence: the app first calls its feature-aware `warnIfDerivedKeyUsedByEnabledFeatures(process.env)`, then passes `{ derivedKeyWarning: !warned }`, so a derived pair logs exactly one warning.
- A rejected `APP_SECRET` never counts as a derived pair, so `warnIfDerivedEncryptionKeyInUse` neither warns nor logs the rejection for it (the startup report owns that error).

### `hookCondition.ts` — `isHookConditionMet` / `isHookValueEmpty`

`isHookConditionMet(condition: HookCondition, values: unknown, fallback?: unknown): boolean` evaluates a hook action's `condition`: `condition.path` is read from `values`, then (only when absent there) from `fallback` (the user context). `equals` compares with `===`; `exists: true` needs a non-empty value, `exists: false` an empty one (`isHookValueEmpty`: undefined, null, `""`, `[]`). `in: [...]` needs the value to `===` one entry (an empty list is never met), e.g. `{ path: "industry", in: ["workshop", "kiosk"] }`. Pure; shared by the hook engine (`runConfigActions`) and the mailer's `handleEmailHook` so both gate an action the same way.

### `safeRelativePath.ts` — `isSafeRelativePath` / `toSafeRelativePath`

Guards client-supplied redirect targets (`callbackUrl`, ...) against open redirects. Frontend-safe.

- `isSafeRelativePath(url: unknown): url is string` — `true` only for a string that starts with exactly one `/` and contains no backslash or control character. Rejects `//host`, `/\host`, dot segments that resolve to `//host` (`/.//host`), absolute URLs and schemes (`javascript:`, `data:`), non-strings.
- `toSafeRelativePath(url: unknown, fallback: string): string` — `url` when safe, else `fallback` (e.g. `"/dashboard"`).

### `normalizeEmail.ts` — `normalizeEmail`

- `normalizeEmail(email: string): string` — trim + lowercase. The one canonical form for email entry points (send-magic-link, verify-otp, NextAuth magic-link authorize, rate-limit keys). Aliases (`a+x@`, Gmail dots) stay distinct.

### `formHeaderActions.ts` — `shouldRenderFormHeaderActions`

Pure predicate that returns `true` when a config category declares a non-empty `forms.update.headerActions` array AND the record has an `_id` (i.e., it exists in the DB). Used by `GeneralTab` to decide whether to build the `headerContent` slot for `PersistentSection`/`SectionBorder`.

#### Signature

```ts
export function shouldRenderFormHeaderActions(
    config: any,  // category-level config: config[category]
    record: any,  // existingValues object
): boolean;
```

#### Behavior

| Condition | Returns |
|---|---|
| `config.forms.update.headerActions` is non-empty array AND `record._id` truthy | `true` |
| `config` is null/undefined | `false` |
| `config.forms.update.headerActions` is absent | `false` |
| `config.forms.update.headerActions` is `[]` | `false` |
| `record` is null/undefined | `false` |
| `record._id` is falsy/absent | `false` |

Note: `config` here is the **category-level** config object (`config[category]`), not the full config map.

---

### `configHelpers/canCreateWithoutActiveTenant.ts` — `canCreateWithoutActiveTenant`

Returns `true` when a config category explicitly opts out of requiring an active tenant (bootstrap categories: `tenants`, `users`, `userTenants`). Safe to import in both server and client code — no backend-only dependencies.

#### Signature

```ts
export const canCreateWithoutActiveTenant = (
  cfg?: { requiresActiveTenant?: boolean } | null,
): boolean;
```

#### Behavior

| Input | Returns | Meaning |
|---|---|---|
| `undefined` | `false` | Needs tenant (safe default) |
| `null` | `false` | Needs tenant (safe default) |
| cfg without `requiresActiveTenant` key | `false` | Needs tenant (absent = default) |
| `{ requiresActiveTenant: true }` | `false` | Needs tenant |
| `{ requiresActiveTenant: null }` | `false` | Needs tenant (`null !== false`) |
| `{ requiresActiveTenant: false }` | `true` | Bootstrap category — can create without active tenant |

Only the explicit `false` value returns `true`. This strictness is intentional: absent or misconfigured values are treated as the safe default (tenant-scoped).

```ts
import { canCreateWithoutActiveTenant } from "@moix197/helpers";

canCreateWithoutActiveTenant(undefined);                          // false
canCreateWithoutActiveTenant(null);                               // false
canCreateWithoutActiveTenant({});                                 // false
canCreateWithoutActiveTenant({ requiresActiveTenant: true });     // false
canCreateWithoutActiveTenant({ requiresActiveTenant: null });     // false
canCreateWithoutActiveTenant({ requiresActiveTenant: false });    // true
```

---

### `dateHelpers.ts` — `resolveTenantTimezone`

Resolves the IANA timezone for a tenant. Isomorphic — safe to use in both server and client contexts. Returns `"UTC"` for absent or invalid values (validated via [`isValidIanaTimezone`](#timezonests--isvalidianatimezone--tenant_timezones) — an `Intl.DateTimeFormat` probe, **not** `Intl.supportedValuesOf('timeZone')`, which omits `"UTC"` and `Etc/*` aliases).

#### Signature

```ts
export function resolveTenantTimezone(
  tenant: { timezone?: string } | null | undefined
): string;
```

#### Behavior

| Condition | Returns |
|---|---|
| `tenant.timezone` is a valid IANA zone (e.g. `"America/New_York"`, `"UTC"`, `"Etc/GMT+5"`) | the stored value |
| `tenant.timezone` absent / empty / non-string / `tenant` null/undefined | `"UTC"` |
| `tenant.timezone` not a valid IANA zone (e.g. `"Fake/Zone"`) | `"UTC"` |

```ts
import { resolveTenantTimezone } from "@moix197/helpers";

resolveTenantTimezone({ timezone: "Europe/Madrid" }); // "Europe/Madrid"
resolveTenantTimezone({});                            // "UTC"
resolveTenantTimezone({ timezone: "Fake/Zone" });     // "UTC"
```

> **Deferred:** cron/digest tenant-timezone anchoring (scheduled digest send times respecting the tenant's IANA timezone) is **out of scope** for the datetime-anchoring work and tracked in plan `anchor-cron-digest-tenant-timezone`. It requires changes to `@moix197/queue` job parameters and is not covered by the helpers below.

---

### `dateHelpers.ts` — `zonedWallClockToUtc`

Converts a "naively local" wall-clock `Date` into the absolute UTC instant at which that wall-clock time occurs in a given IANA timezone. Isomorphic, native `Intl` only (no tz library). Used on the **input path**: an `InputDate` with `includeTime` emits an ISO string whose UTC fields reflect the *browser's* local interpretation; this helper re-anchors those fields to the **tenant** timezone.

The algorithm is two-pass + round-trip verification, so DST spring-forward and fall-back transitions are handled correctly.

#### Signature

```ts
export function zonedWallClockToUtc(wallClock: Date, tz: string): Date;
```

#### Behavior

| Condition | Result |
|---|---|
| Standard offset (e.g. 2024-06-15 03:00 wall-clock, `America/New_York` EDT/UTC-4) | `2024-06-15T07:00:00.000Z` |
| Buenos Aires (UTC-3), 03:00 wall-clock | `2024-06-15T06:00:00.000Z` |
| **Spring-forward** skipped hour (02:30 on 2024-03-10, `America/New_York`) | post-gap instant `2024-03-10T07:30:00.000Z` (03:30 EST) |
| **Fall-back** ambiguous hour (01:30 on 2024-11-03, `America/New_York`) | **FIRST** occurrence `2024-11-03T05:30:00.000Z` (pre-transition EDT) — the second occurrence is unreachable |
| `tz === "UTC"` or invalid IANA zone | returns `wallClock` unchanged |

```ts
import { zonedWallClockToUtc } from "@moix197/helpers";

// User in a UTC-3 tenant types 3:00 AM:
const wall = new Date(Date.UTC(2024, 5, 15, 3, 0)); // UTC fields = wall-clock
zonedWallClockToUtc(wall, "America/Argentina/Buenos_Aires").toISOString();
// "2024-06-15T06:00:00.000Z"
```

> Fall-back ambiguity always resolves to the FIRST (pre-transition) occurrence; callers cannot select the second. Documented in the function's JSDoc.

---

### `dateHelpers.ts` — `formatInTenantTimezone`

Formats a UTC `Date` for display in a tenant's IANA timezone via `Intl.DateTimeFormat`. Isomorphic, native `Intl` only. Used on the **display path** so every viewer sees the event time in tenant-tz regardless of browser locale. When the time-of-day in `tz` is exactly midnight it renders date-only; otherwise it includes the time.

#### Signature

```ts
export function formatInTenantTimezone(
  utc: Date,
  tz: string,
  locale: string
): string;
```

#### Behavior

| Condition | Output format |
|---|---|
| Time-of-day in `tz` is `00:00` | date-only (`month: "short", day: "numeric", year: "numeric"`) — e.g. `"Jun 15, 2024"` |
| Time-of-day in `tz` is non-zero | datetime (adds `hour: "2-digit", minute: "2-digit"`) — e.g. `"Jun 15, 2024, 03:00 AM"` |
| `tz` invalid or `Intl` throws | falls back to `utc.toLocaleDateString()` |

```ts
import { formatInTenantTimezone } from "@moix197/helpers";

formatInTenantTimezone(new Date("2024-06-15T07:00:00Z"), "America/New_York", "en");
// "Jun 15, 2024, 03:00 AM"  (07:00Z = 03:00 EDT)

formatInTenantTimezone(new Date("2024-06-15T04:00:00Z"), "America/New_York", "en");
// "Jun 15, 2024"            (04:00Z = local midnight → date-only)
```

---

### `timezones.ts` — `isValidIanaTimezone` / `TENANT_TIMEZONES`

#### `isValidIanaTimezone(tz)`

Checks whether a string is a valid IANA timezone identifier using an `Intl.DateTimeFormat` construction probe with a module-level memo. Isomorphic — safe in both server and client contexts. This is the single shared timezone validator: the Mongoose tenant model validator and `resolveTenantTimezone` both delegate to it.

```ts
export function isValidIanaTimezone(tz: string): boolean;
```

| Input | Returns |
|---|---|
| `"UTC"`, `"Etc/GMT+5"`, `"America/Argentina/Buenos_Aires"` | `true` |
| `"Fake/Zone"` | `false` |
| `""` / non-string | `false` |

Why a probe and not `Intl.supportedValuesOf("timeZone")`: V8 returns canonical location zones only — the list does **not** contain `"UTC"` or `Etc/*` aliases — and `supportedValuesOf` is missing on pre-ES2023 runtimes.

#### `TENANT_TIMEZONES`

```ts
export const TENANT_TIMEZONES: readonly string[]; // as const tuple
```

Curated list of IANA timezones offered on tenant create/update forms — the single source of truth for every tenant-facing timezone list (config select options in `tenants.ts`, browser preselect on the workspace create page). Includes `America/Argentina/Buenos_Aires` (Spanish market is Argentina-only for now). The model validates against the FULL IANA database via `isValidIanaTimezone`, not this list, so stored zones outside the curated list never break.

```ts
import { isValidIanaTimezone, TENANT_TIMEZONES } from "@moix197/helpers";

isValidIanaTimezone("UTC");        // true
isValidIanaTimezone("Fake/Zone");  // false

const options = TENANT_TIMEZONES.map((tz) => ({ value: tz, name: { en: tz, es: tz } }));
```

---

### `detectBrowserLocale.ts` — `detectBrowserLocale` / `detectBrowserLanguage` / `detectBrowserTimezone`

#### `detectBrowserLocale()`

Returns the browser's preferred primary language subtag (e.g. `"en"` from `"en-US"`). Falls back to `"en"` when `navigator` is undefined (SSR) or `navigator.language` is empty.

```ts
export function detectBrowserLocale(): string;
```

#### `detectBrowserLanguage(navigatorLanguages, supportedLocales)`

Pure helper: returns the first language from `navigatorLanguages` that — after lowercase-normalizing and stripping the region subtag — appears in `supportedLocales`. Never reads `navigator` itself; callers pass `navigator.languages` (client) or a parsed Accept-Language list (server).

```ts
export function detectBrowserLanguage(
  navigatorLanguages: readonly string[] | null | undefined,
  supportedLocales: readonly string[],
): string;
```

| Input | Returns |
|---|---|
| `(["es-MX", "en"], ["en", "es"])` | `"es"` (first match wins) |
| `(["ES"], ["en", "es"])` | `"es"` (case-insensitive) |
| `(["fr", "de"], ["en", "es"])` | `"en"` (fallback) |
| `(null)` / `(undefined)` / `([])` | `"en"` (null-safe) |

#### `detectBrowserTimezone(supported)`

Detects the browser's current IANA timezone and returns it when it appears in `supported`; returns `"UTC"` otherwise. SSR-safe by construction — all `Intl` access is guarded inside (`typeof` checks + try-catch), so it never throws on the server or legacy runtimes.

```ts
export function detectBrowserTimezone(supported: readonly string[]): string;
```

| Context | Returns |
|---|---|
| Browser zone is in `supported` | the detected zone |
| Browser zone not in `supported` | `"UTC"` |
| `Intl` unavailable / `resolvedOptions` throws (SSR, legacy runtimes) | `"UTC"` |

```ts
import {
  detectBrowserLanguage,
  detectBrowserTimezone,
  TENANT_TIMEZONES,
} from "@moix197/helpers";
import { SUPPORTED_LOCALES } from "@moix197/i18n";

const defaults = {
  language: detectBrowserLanguage(globalThis.navigator?.languages, SUPPORTED_LOCALES),
  timezone: detectBrowserTimezone(TENANT_TIMEZONES),
};
```

---

### `resolveFieldDisplayValue.ts` — `resolveFieldDisplayValue`

Pure, **frontend-safe** resolver that turns a raw stored field value into its human-readable label using the field's config-defined `options`. Imports nothing from the backend (no mongoose, `@moix197/db`, `@moix197/mailer`, or `@moix197/server-helpers`), so it is safe to call from client components such as table renderers.

#### Signature

```ts
export function resolveFieldDisplayValue(
  fieldPath: string | undefined,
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

export interface FilterFieldAccess {
    readable: Iterable<string>; // allowedFieldsForAction(cfg, "read", ...)
    declared: Iterable<string>; // getDeclaredCategoryFields(cfg)
}

export function parseFiltersAndSort(
    filtersParam: string | undefined | null,
    upcomingConfig?: UpcomingConfig,
    fieldAccess?: FilterFieldAccess
): ParsedFiltersAndSort;

// Root names of every field in any of the category's forms (values / fieldList / arrayList)
// and of its data.privateFields.
export function getDeclaredCategoryFields(cfgForCat: unknown): Set<string>;
```

#### Field-level read access (`fieldAccess`)

Read routes (`/api/getData`, `/api/getAssignedItems`) pass the caller's read access so a restricted role can't filter or sort on fields it can't read (e.g. regex-probing a hidden value). Keys are matched by their root (`a.b` → `a`):

| Key | Filter | `_sort` |
|---|---|---|
| `_id`, `tenantId`, `createdAt`, `updatedAt` | as usual | allowed |
| In `readable` | as usual | allowed |
| Declared in the category's forms or in `data.privateFields`, but not readable | dropped | dropped |
| Not declared (reference keys: `scopeId`, `userId`, `memberId`, `assignees.subjectId`, ...) | exact equality / `$in` of primitives only (no regex, no ranges) | dropped |

Omitting `fieldAccess` keeps the old unrestricted behavior.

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
    title: "repair",
});

const { filterQuery, sortObject } = parseFiltersAndSort(filtersParam, {
    dateField: "eventDate",
    excludeStatuses: ["cancelled", "completed"],
});
// filterQuery:
// {
//   title: { $regex: "repair", $options: "i" },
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

### `batchProcessing.ts` — `processInBatches` / `chunkArray` / `MAX_BULK_UPDATE_IDS`

- `processInBatches(items, processor, batchSize = 50)`: runs `processor` over `items` in parallel batches.
- `chunkArray(array, chunkSize)`: splits an array into chunks.
- `MAX_BULK_UPDATE_IDS` (100): ids accepted per `/api/bulkUpdate` request. Shared by the route and clients that send larger sets in chunks (`@moix197/notifications` mark-all-read).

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

### `planCurrencyHelpers.ts` — Plan Currency Grouping

Pure, frontend-safe helpers for grouping a flat list of plan documents into per-currency buckets for the currency tab bar in `SelectionGridRelatedWrapper`. No backend dependencies.

#### `groupPlansByCurrency(plans, priceField)`

```ts
export function groupPlansByCurrency<T extends PlanRecord = PlanRecord>(
    plans: T[],
    priceField: string,
): Record<string, T[]>;
```

Groups plans by their normalized (uppercase) currency code. Free plans (`plan[priceField] === 0`) appear in every currency group so they remain visible on all tabs. Plans with `null`/`undefined` currency are excluded from the key list; if they are also free they still appear in every group.

| Input | Behavior |
|---|---|
| Empty `plans` array | Returns `{}` |
| Plan with `currency: "usd"` | Normalized to `"USD"` (casing guard) |
| Free plan (`price === 0`) | Included in every currency group |
| Plan with `null`/`undefined` currency | Skipped; produces no extra key |
| Single currency present | Returns one key |
| 2+ currencies | Returns one key per unique currency |

#### `resolveDefaultPlanCurrency(currencies)`

```ts
export function resolveDefaultPlanCurrency(currencies: string[]): string;
```

Resolves which currency tab to pre-select. Returns `"USD"` if present in the array; otherwise the first element; `""` for an empty array (no-tab case).

| Input | Returns |
|---|---|
| `["EUR", "USD", "ARS"]` | `"USD"` |
| `["EUR", "ARS"]` | `"EUR"` |
| `[]` | `""` |

#### Example

```ts
import { groupPlansByCurrency, resolveDefaultPlanCurrency } from "@moix197/helpers";

const groups = groupPlansByCurrency(plans, "price");
// groups: { USD: [...], EUR: [...] }

const defaultTab = resolveDefaultPlanCurrency(Object.keys(groups));
// "USD" (if present), else first key, else ""
```

---

### `billingPeriod.ts` — Billing Period Switch

`isPaidPeriodSwitch(current, target)`: true when going from the active paid subscription to `target` changes how often it is billed (monthly / yearly; `unlimited` is billed monthly, 12 months equal 1 year). Free to paid and paid to free are not switches. Used by the subscription route, `checkActivation` and the plan picker to refuse the switch.

---

### `providerCurrencyHelpers.ts` — Provider / Currency Compatibility

Pure, frontend-safe helpers that describe which payment providers support which currencies, and which connected merchant accounts are eligible for a given plan currency. No backend dependencies — safe in both `base-ui` and API routes. MercadoPago only processes ARS; PayPal processes the major non-ARS currencies. An account may override the provider default via its own `supportedCurrencies` array.

#### `PROVIDER_CURRENCY_DEFAULTS`

```ts
export const PROVIDER_CURRENCY_DEFAULTS: Record<string, string[]>;
// { mercadopago: ["ARS"], paypal: ["USD","EUR","GBP","CAD","AUD","MXN","BRL"] }
```

Fallback currency support per provider, used when an account does not declare its own `supportedCurrencies`. Not exhaustive for PayPal (covers major currencies). Unknown providers fall back to `[]` (no eligibility — safe default).

#### `MerchantAccountForGating`

```ts
export interface MerchantAccountForGating {
    _id: string;
    provider: string;
    status: string;
    supportedCurrencies?: string[];
}
```

#### `getProviderSupportedCurrencies(provider, account?)`

```ts
export function getProviderSupportedCurrencies(
    provider: string,
    account?: { supportedCurrencies?: string[] },
): string[];
```

Returns `account.supportedCurrencies` when it is a non-empty array (explicit tenant override); otherwise falls back to `PROVIDER_CURRENCY_DEFAULTS[provider]`, or `[]` for an unknown provider.

| Input | Returns |
|---|---|
| `("mercadopago")` | `["ARS"]` |
| `("paypal")` | `["USD","EUR","GBP","CAD","AUD","MXN","BRL"]` |
| `("stripe")` (unknown) | `[]` |
| `("mercadopago", { supportedCurrencies: ["EUR"] })` | `["EUR"]` |
| `("mercadopago", { supportedCurrencies: [] })` | `["ARS"]` (empty override ignored) |

#### `isCurrencySupportedByAccount(account, currency)`

```ts
export function isCurrencySupportedByAccount(
    account: { provider: string; supportedCurrencies?: string[] },
    currency: string,
): boolean;
```

Returns true when `currency` is supported by the account's provider (or its explicit `supportedCurrencies` override). Comparison is case-insensitive.

| Input | Returns |
|---|---|
| `({ provider: "mercadopago" }, "ARS")` | `true` |
| `({ provider: "mercadopago" }, "USD")` | `false` |
| `({ provider: "paypal" }, "USD")` | `true` |
| `({ provider: "paypal" }, "ARS")` | `false` |
| `({ provider: "mercadopago", supportedCurrencies: ["EUR"] }, "EUR")` | `true` |
| `({ provider: "mercadopago" }, "ars")` | `true` (case-insensitive) |

#### `getEligibleMerchantAccounts(accounts, planCurrency)`

```ts
export function getEligibleMerchantAccounts<
    T extends { provider: string; status: string; supportedCurrencies?: string[] },
>(accounts: T[], planCurrency: string): T[];
```

Filters merchant accounts to those that are both `status === "connected"` AND support the given plan currency. Generic over the account shape. Returns `[]` for empty input or when none are eligible.

#### Example

```ts
import {
    getEligibleMerchantAccounts,
    isCurrencySupportedByAccount,
} from "@moix197/helpers";

// UI gate: only render buttons for eligible+connected providers
const eligible = getEligibleMerchantAccounts(merchantAccounts, "ARS");

// Route guard: reject mismatched provider before any DB write
if (!isCurrencySupportedByAccount(merchantAccount, plan.currency)) {
    throw new Error("Provider does not support the plan's currency.");
}
```

---

### `merchantAccountStateMachine.ts` — Merchant Account Connection State Machine

Pure, **frontend-safe** helpers for merchant account connect/disconnect status transitions. All comparisons use `ConnectionStatusValues` constants from `statusTypes.ts` — never raw strings. No side effects, no mutation of inputs.

#### Exports

```ts
export function canConnect(currentStatus: string): boolean;
export function canDisconnect(currentStatus: string): boolean;
export function applyConnectionResult(
    currentStatus: string,
    result: { ok: boolean; error?: string }
): { nextStatus: string; error?: string };
```

#### Behavior

| Function | Input | Returns |
|---|---|---|
| `canConnect` | `"disconnected"` | `true` |
| `canConnect` | `"connected"` or unknown | `false` |
| `canDisconnect` | `"connected"` | `true` |
| `canDisconnect` | `"disconnected"` or unknown | `false` |
| `applyConnectionResult` | any status + `{ ok: true }` | `{ nextStatus: "connected" }` |
| `applyConnectionResult` | any status + `{ ok: false, error }` | `{ nextStatus: currentStatus, error }` |
| `applyConnectionResult` | any status + `{ ok: false }` (no error) | `{ nextStatus: currentStatus, error: "Unknown provider error" }` |

- **Idempotent**: calling with `connected` + `result.ok = true` returns `"connected"` (no regression).
- **Failure-safe**: validation failure never forcibly changes the current status — `nextStatus` stays at `currentStatus`.

#### Example

```ts
import { canConnect, canDisconnect, applyConnectionResult } from "@moix197/helpers";

// Gate connect button visibility
if (canConnect(account.status)) { /* show Connect button */ }

// Apply provider validation result
const { nextStatus, error } = applyConnectionResult(account.status, validationResult);
if (error) throw new Error(error);
// nextStatus is "connected" on success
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

---

### `paymentRedirectUrl.ts` — `isAbsoluteHttpUrl` / `resolvePaymentBaseUrl`

Pure, **frontend-safe** helpers for resolving the absolute base URL used to build payment redirect (`back_url`) targets. They import nothing from Node built-ins, mongoose, or any `@moix197/*` package — only the standard `URL` constructor — so they are safe in both browser and server contexts. The helpers never read `process.env`; the caller reads env vars/request headers and passes candidate strings in.

#### Signature

```ts
export function isAbsoluteHttpUrl(url: string): boolean;

export interface ResolvePaymentBaseUrlSources {
    override?: string;
    envUrl?: string;
    origin?: string;
    forwardedProto?: string;
    host?: string;
}

export function resolvePaymentBaseUrl(sources: ResolvePaymentBaseUrlSources): string;
```

#### `isAbsoluteHttpUrl` behavior

Returns `true` only when `url` parses via `new URL(url)` AND its protocol is `http:` or `https:`. Empty strings, whitespace-only strings, relative paths, garbage, and non-http(s) schemes (e.g. `ftp://example.com`) all return `false` (parse errors are caught internally).

#### `resolvePaymentBaseUrl` parameters

| Field | Purpose | Precedence |
|---|---|---|
| `override` | Explicit override (e.g. `PAYMENTS_PUBLIC_BASE_URL`) | 1 (highest) |
| `envUrl` | Configured app URL (e.g. `NEXT_PUBLIC_APP_URL`) | 2 |
| `origin` | Request `origin` header | 3 |
| `forwardedProto` + `host` | `` `${forwardedProto}://${host}` `` composite — only built when BOTH are truthy and non-empty | 4 (lowest) |

Returns the first candidate that passes `isAbsoluteHttpUrl`, with the trailing slash stripped. Candidates that fail (empty strings, relative paths, unrecognised schemes) fall through to the next. A bare `host` without `forwardedProto` (or vice versa) skips the composite entirely — protocol defaulting is the caller's concern.

**Throws** `Error("Cannot resolve an absolute base URL for payment redirect (back_url). Set PAYMENTS_PUBLIC_BASE_URL to an absolute https URL.")` when no candidate qualifies.

#### Example

```ts
import { resolvePaymentBaseUrl } from "@moix197/helpers";

const baseUrl = resolvePaymentBaseUrl({
    override: process.env.PAYMENTS_PUBLIC_BASE_URL ?? undefined,
    envUrl: process.env.NEXT_PUBLIC_APP_URL ?? undefined,
    origin: req.headers.get("origin") ?? undefined,
    forwardedProto: req.headers.get("x-forwarded-proto") ?? undefined,
    host: req.headers.get("host") ?? undefined,
});
// → "https://example.com" (trailing slash stripped)
```

---

### `escapeHtml.ts` / `interpolateHtml.ts` — HTML-safe interpolation

- `escapeHtml(value)` (barrel export): escapes `& < > " '`; `null`/`undefined` → `""`.
- `escapeHtmlUrl(url, fallback = "#")` (barrel export): escapes an href/src value; anything that is not `http(s):`, `mailto:` or a root-relative path (e.g. `javascript:`, `data:`, `//host`) becomes `fallback`.
- `interpolateHtml(template, data)` (import by path `@moix197/helpers/src/interpolateHtml`, pulls sanitize-html): like `interpolateString` but every `{path}` value is HTML-escaped. `{html:path}` is the explicit opt-in for trusted rich text: the value goes through `sanitizeRichTextHtml`. Unresolved placeholders stay as-is.

Use `interpolateHtml` for HTML (email bodies). Keep `interpolateString` for plain text (subjects, ids, job ids, category names): it does not escape, so values must never reach HTML through it.

### `sanitizeHtml.ts` — HTML sanitizers and text extraction (import by path `@moix197/helpers/src/sanitizeHtml`)

- `sanitizeRichTextHtml(html)` / `sanitizeBookHtml(html)`: allow-list sanitizers for user HTML before storing and before `dangerouslySetInnerHTML`.
- `extractTextFromHtml(html)`: plain text of an HTML document (tags and script/style contents dropped, block ends kept as line breaks, entities decoded, whitespace collapsed); non-strings → `""`. For text sinks only (LLM prompts, search), never for rendering as HTML. Used by `@moix197/ai-email` for HTML-only email bodies.
  - Safe on attacker-sized input: only the first `MAX_EXTRACT_HTML_CHARS` (300000) characters and `MAX_EXTRACT_HTML_TAGS` (10000) tags are read (the HTML parser's cost grows with nesting depth squared), and no regex scans the raw HTML, so cost is linear and output is at most 300000 chars.
  - Hidden content is dropped as a browser hides it, from the `hidden` attribute and inline `style` only. Whole subtrees: `display:none` (and `table-column`/`table-column-group`, whose content never renders), `opacity:0` (descendants cannot undo either), and `hidden` unless an inline `display` other than `none`/`revert` overrides it. Text only: text whose inherited `font-size` is 0 or `visibility` is `hidden|collapse`; a descendant's own non-zero absolute `font-size` (`14px`, `1rem`, `small`, ...), the size in a valid `font` shorthand (at most 4 style/variant/weight/stretch tokens before the size, each longhand once and only `normal` repeatable; optional single `/line-height` that is `normal` or a non-negative number/length/percentage; then a family list whose every comma-separated item (commas inside quotes do not split) is non-empty and either exactly one quoted string or one or more identifiers, never a lone `inherit`/`initial`/`unset`/`revert`/`revert-layer`/`default`; otherwise, e.g. `font:'x 14px y'`, `font:Arial 14px`, `font:14px`, `font:bold bold 14px a`, `font:14px/foo serif`, `font:14px 0`, `font:14px a,,b`, `font:14px "a" b`, `font:14px a,inherit`, the whole value is ignored, so it neither re-enables nor hides; a style/weight keyword among the families (`font:14px Arial bold`) blocks only re-enabling, a zero size there still hides; a value over 256 chars is not validated: a valid zero size before its families hides, anything else inherits, so a long legit family list under a `font-size:0` parent stays hidden (known gap); system fonts count as non-zero), `<font size=...>`, or `visibility:visible` shows its text again (MJML/hybrid layouts set `font-size:0` on cells and reset it on columns). Relative sizes (`em`, `%`, `larger`) of 0 stay 0.
  - Style parsing: the attribute is tokenized by `postcss` (`parse(style, { map: false })` as a root-level declaration list; strings, `url()`, brackets, comments handled as CSS does; nested rules/at-rules ignored). IE-hack declarations (`*display:inline`, `_height:1px`) are skipped one by one, as browsers ignore them. Only exact property names count (`display`, `visibility`, `opacity`, `font-size`, `font`; vendor-prefixed and custom properties ignored); `!important` only from postcss; values are lower-cased with CSS whitespace (space, tab, LF, CR, FF) collapsed, so NBSP makes a keyword invalid. The last valid declaration wins, `!important` beats later normal ones, invalid values are ignored (junk neither hides nor cancels an earlier hiding value).
  - Fail-closed rules: a style postcss rejects (unclosed string/comment/bracket, stray `}`), longer than `MAX_PARSED_STYLE_CHARS` (32768), or where postcss is more lenient than browsers (`:display:block`, `display !:block`) takes the fallback: hidden when it holds any backslash. If it contains `/*` anywhere (a comment opener inside a string or `url()` defeats naive comment stripping), it is hidden when its lower-cased text contains `none`, `hidden`, `collapse`, `opacity` or `font`, and ignored otherwise. Without `/*`: hidden when any naive piece (split on `;`, `{`, `}`; cut at the first `:`; trailing `!important` dropped) is exactly `display`/`visibility`/`opacity`/`font-size`/`font` with a value the normal rules resolve to hiding (any such piece hides, no last-wins); otherwise the style is ignored entirely (the element inherits its parent's state; non-hiding pieces re-enable nothing). So sloppy legit styles (`color:#000 font-size:14px`, `url('a.png)`, `color:{{color}}`) stay visible. A backslash in any property name, or in the value of a tracked property (`font`: outside quoted strings), hides the element: escapes are never decoded.
  - Functions: `display` with any function is ignored (an earlier `none` stays); `var()`/`env()`/`attr()` inherit the parent's state for `font-size`/`font`/`visibility`; math functions (`calc`/`clamp`/`min`/`max`) count as non-zero for `font-size`/`font` and are ignored for `visibility`; `opacity` with any function counts as visible. Exponent numbers (`1e1px`) are parsed. `display` accepts only keywords browsers support (single, legacy `inline-*`/`table-*`, `ruby-base`/`ruby-text`, valid multi-keyword combinations; not `run-in` or `ruby-*-container`).
  - Known gaps: `calc(0px)` / `calc(0)` are not evaluated (counted as non-zero); a style with an unclosed quote that browsers recover from at the newline (e.g. `font-family:O'Brien;\n color:#000;\n font-size:14px`) is rejected by postcss, so its `font-size:14px` does not re-enable text under a `font-size:0` parent (at top level it stays visible); a fallback piece's hiding value hides even where a browser would have discarded it inside a bad string; a rejected style that also contains a comment and a hint word (e.g. `color:#000 font-size:14px/* c */`) hides legit text; `font:14px normal Arial` and `font:oblique 10deg 14px a` are not handled like browsers; hiding through classes or `<style>` sheets (and `aria-hidden`, which is not visual) is not detected. The inherited state is a stack kept in sanitize-html's `onOpenTag`/`onCloseTag` hooks (one push/pop per tag), so cost stays linear.
  - Dependency: `postcss` (declared in this package for correct CSS tokenization in hidden-content detection; maintained; 3 transitive deps: nanoid, picocolors, source-map-js). It is already installed and already in client bundles through `sanitize-html`, which requires it, so it adds no bundle size.

```ts
interpolateHtml("<p>Hi {user.name}</p>", { user: { name: "<b>x</b>" } });
// → "<p>Hi &lt;b&gt;x&lt;/b&gt;</p>"
interpolateHtml("<div>{html:description}</div>", item); // sanitized rich text
```

---

### `aiEmailDraftHelpers.ts` — `AI_DRAFT_PIPELINE_STATUSES` + `resolveInlineDraftBranch`

#### `AI_DRAFT_PIPELINE_STATUSES`

An ordered list of AI email draft statuses that represent in-progress pipeline processing. While a draft holds any of these statuses it is NOT ready for human interaction — the UI renders a pending/generating indicator instead of the edit form. Typed as `readonly AiDraftStatus[]`.

```ts
export const AI_DRAFT_PIPELINE_STATUSES = [
    "pending",
    "classifying",
    "building_context",
    "generating",
    "validating",
    "regenerating",
] as const satisfies readonly AiDraftStatus[];
```

**Terminal / actionable statuses** (`ready`, `approved`, `rejected`, `failed`, `sent`, `skipped`) are intentionally excluded — those are the states where the draft form and action buttons render.

**Note:** `classified`, `sending`, and `sending_in_progress` are also excluded — they are intermediate pipeline steps but not in the indicator's scope (the form and action bar render for those states).

#### `AI_DRAFT_USER_TRANSITIONS`

`Partial<Record<AiDraftStatus, AiDraftStatus[]>>` of the status changes a user may make on an AI draft through `/api/update`. Used as `allowedTransitions` by the `aiEmailDrafts` `validateStatusTransition` hook. `sending` is only reachable from `approved`; pipeline-only statuses are absent; `sending` and `regenerating` have no self-transition.

#### `INVOICE_USER_TRANSITIONS`

`Record<PaymentStatus, PaymentStatus[]>` (in `src/types/statusTypes.ts`) of the invoice status changes a tenant user may make by hand through `/api/update` / `/api/bulkUpdate`: `pending ↔ unpaid`, `pending|unpaid → paid` (offline payment) or `void`, `failed → void`, plus self-transitions. Provider-derived moves are absent (never `→ failed|refunded`, never out of `paid`, never `void|failed → paid`). Used as `allowedTransitions` by the `invoices` `validateStatusTransition` hook (whose lookup only matches tenant-issued one-time customer invoices) and by the status select to filter options. Distinct from `INVOICE_STATUS_TRANSITIONS` in `@moix197/payments`, which governs provider-driven updates.

#### `INTEREST_USER_TRANSITIONS`

`Partial<Record<RequestStatus, RequestStatus[]>>` (in `src/types/statusTypes.ts`): an interest (application) is answered once, `pending → accepted | declined`. Every other status is terminal and there is no self-transition, so re-sending `accepted` cannot re-run the `onAcceptance` parent hooks, notifications and emails. Meant as the `allowedTransitions` of a `validateStatusTransition` hook.

#### `resolveInlineDraftBranch`

Pure branch-decision helper used by `RelatedItemWithList` to determine what to render in the inline embed. Returns a discriminated union:

```ts
type InlineDraftBranchResult =
    | { kind: "pending"; status: string | null }
    | { kind: "form"; showActions: boolean };

function resolveInlineDraftBranch(
    existingValues: { status?: string } | null | undefined,
    customActions: unknown[] | null | undefined,
): InlineDraftBranchResult;
```

- `existingValues` is nullish → `{ kind: "pending", status: null }`
- `existingValues.status` is in `AI_DRAFT_PIPELINE_STATUSES` → `{ kind: "pending", status: string }`
- otherwise → `{ kind: "form", showActions: customActions.length > 0 }`

### `visibilitySystem.ts` — Read visibility builders

Server-side builders for per-item read access (`getDataFromDb` applies them via `visibilityContext`). All fail closed when a lookup errors:

| Function | On a DB/lookup error |
|---|---|
| `buildMembershipBasedVisibilityQuery(context, category, models, visibilityConfig?)` | Rethrows (`getDataFromDb` turns it into a generic read error). It no longer falls back to a creator/owner/assignee filter, which ignored the visibility rules. |
| `buildRelatedItemVisibilityQuery(context, category, categoryConfig, models)` | Returns the match-nothing filter `{ _id: { $in: [] } }`. |
| `canUserAccessItemWithMembership(...)` | Returns `false`. |

`buildVisibilityRulesQuery` returns `{ visibility: { $in: [] } }` when no rule grants access; tenant owners (global visibility) get `{}`.

### `autoSaveState.ts` — `AutoSaveResult` type

Standard type for auto-save operation results:

```ts
type AutoSaveResult = AutoSaveResponse | undefined | void;

interface AutoSaveResponse {
    err: boolean;
    message?: string;
    data?: unknown;
}
```

Used by form auto-save callbacks (`@moix197/forms` `AutoSaveCallback` and `@moix197/dashboard` `UpdateCbFn`) to represent either a successful response (with optional message/data) or `undefined` when no response is returned.

---

### `getByPath` / `getByPathStrict` — path parameter change

Both functions now accept `undefined` as the path parameter (in addition to `string`). When path is `undefined`, both return `undefined`.

```ts
export function getByPath(
    obj: unknown,
    path: string | undefined,  // Previously: string only
): unknown;

export function getByPathStrict(
    obj: unknown,
    path: string | undefined,  // Previously: string only
): unknown;
```

No behavior change for defined paths — this change allows safer call sites that compute path dynamically.

---

### `resolveFieldDisplayValue.ts` — config flexibility

`resolveFieldDisplayValue` now accepts:

| Parameter | Change |
|---|---|
| `config` | Accepts `readonly` config objects (was loosely typed `any`) |
| `options` with `create: []` quirk | Now handles and throws the same `TypeError` the quirk caused in legacy code (throws for `forms.create: []` where the array's `.values` method is read as options) |

---

### Bulk-create helpers — `readonly` field list support

All bulk-create validation and example generators now accept `readonly` field lists:

| Function | Change |
|---|---|
| `validateBulkRow(row, dataModel)` | `dataModel: DataModelField[]` now accepts `readonly` arrays |
| `generateExampleRows(fields, count?)` | `fields: DataModelField[]` now accepts `readonly` arrays |
| `generateJsonSkeleton(fields)` | `fields: DataModelField[]` now accepts `readonly` arrays |
| `generateCsvTemplate(fields, count?)` | `fields: DataModelField[]` now accepts `readonly` arrays |

---

### `writeOnlyFields.ts` — stored secrets that never reach the browser

For an update-form field marked `writeOnly: true` (merchant account `credentials`). Its sub-fields are the form's radio children whose `parentName` is that field.

- `redactWriteOnlyFields(row, cfgForCat)` — the row with the field replaced by `{}` plus `<name>Set` flags (`credentialsSet: { mp_access_token: true }`). `/api/getData`, `/api/getBulkData`, `/api/getAssignedItems` and realtime payloads apply it; any new route that returns category rows must too.
- `splitWriteOnlyValues(values, cfgForCat)` — `{ values, typed }`: the update without the field, and only the known sub-values the user filled in as dotted paths. Blank, unknown and non-string entries are dropped, so an untouched form keeps the stored secrets and a secret is replaced by typing a new one, never cleared.
- `listWriteOnlyFields(cfgForCat)`, `writeOnlyFlagsKey(name)`.

### `realtimeDisconnect.ts` — `disconnectRealtimeUser`

```ts
type RealtimeDisconnectTarget = { userId: string } | { userTenantId: string } | { tenantId: string };
function disconnectRealtimeUser(target: RealtimeDisconnectTarget): Promise<boolean>;
```

Server-side. Asks the realtime server (`POST ${REALTIME_URL}/disconnect`, `x-ws-secret: WS_SECRET`, 3s timeout) to drop the live sockets of a user (all tenants: ban / deletion), of one membership, or of a whole tenant (deleted tenant: room `tenant:<id>`). Validates the id as an ObjectId first. Best effort: never throws, returns `true` only when the server accepted. Clean no-op (`false`) when `NEXT_PUBLIC_REALTIME_DRIVER=none` or `REALTIME_URL` / `WS_SECRET` are unset. Triggered by the `disconnectRealtimeUser` lifecycle hook (`@moix197/server-helpers`).

### `sessionInvalid.ts` — invalidated-session response contract

- `SESSION_INVALID_CODE = "session_invalid"`, `SESSION_INVALID_STATUS = 401`.
- `isSessionInvalidResponse(status, body)` — true only for a 401 whose body has `code: "session_invalid"` (what the server sends for a banned / deleted / expired session). A plain 403 permission denial never matches.

### Other exports (all from the package root)

`utils.ts` (safe in client code)
- `slugify(input)`: lowercase, strips accents/specials, spaces to `-`.
- `sanitizeFileName(fileName)`: strips accents and special chars, spaces to `_`, keeps the extension.
- `setNestedValue(obj, path, value)`: sets a dotted path, creating intermediate objects.
- `flattenUpdateObject(obj, prefix?)`: flattens nested plain objects to dot-notation keys (arrays, dates, class instances kept as values).
- `checkIfMongooseObjAndReturnIt(values)`: returns a Mongoose doc as-is (has `toObject`), shallow-clones plain objects.
- `isObject(value)`: true for plain objects only.
- `parseDate(str)` (`MM/DD/YYYY`, `DD-MM-YYYY`, `YYYY-MM-DD`, ...) / `parseNumber(str)` (handles currency symbols and commas): return `null` on failure.

`cryptoUtils.ts` (uses Node `crypto`: server code only; kept out of `utils.ts` so browser bundles don't get a crypto polyfill)
- `generateInviteToken()`: `{ token, tokenHash }` (32 random bytes hex + sha256). `hashToken(token)`: sha256 hex.
- `timingSafeEqual(a, b)`: constant-time string compare (false on length mismatch).
- `deriveEncryptionKey(masterKey, salt, tenantId?)`, `encryptCredentials(credentials, masterKey, salt, tenantId?)`, `decryptCredentials(encrypted, masterKey, salt, tenantId?)` (returns `{}` on failure), `isEncrypted(data)` (in `utils.ts`): AES-GCM credential encryption (`iv:tag:data` string form).

Filters and queries
- `scopeFilterToTenant(filter, tenantId)`: adds `tenantId` last; throws without a string tenant id.
- `isSafeFilterKey(key)`: false for `$`-operators and prototype keys. `escapeRegex(value)`. `MAX_REGEX_FILTER_LENGTH` (100). `sanitizeEqualityFilter(input, allowedKeys?)`: untrusted object/JSON to an equality-only filter (operator/prototype keys and non-primitive values dropped).
- `hasActiveFilters(filters)`: true when any non-empty filter value exists besides `_sort` / `_order`.
- `isObjectIdString(value)`: 24-char hex string check. `idToString(value)`: id string from string / ObjectId / populated doc.
- `buildDataScopeFilter(category, categoryConfig, userTenant, userToken, existingFilters)`: forces `userTenantId` on user-scoped categories (default `data.scope`); tenant-wide (`"all"`) categories and roles whose `globalVisibility` covers `category` keep the filters (never on `"userOnly"`); throws when `userTenant._id` is missing for a user-scoped category.
- `roleHasGlobalVisibilityForCategory(role, industry, category, systemRole?)`: role-registry check (inheritance and `"*"` supported) for seeing all items of that category. There is no "any category" variant: a role listing only `projects` must not see all `contacts`. `prepareVisibilityContext(category, categoryConfig, userTenant, userToken)` uses the same check. `category` is the config key, not `data.name`.
- `assertTenantActive(userTenant, category?, skipCategories?)`: throws when the tenant is `paused`, and fails closed (throws "Workspace status could not be verified") when there is no membership or its `tenantId` is not populated with a `status`; call after `requireUserWithRole` (with `populate: { path: "tenantId" }`) in mutating routes. Called by `/api/create`, `/api/update` (and `/api/bulkUpdate`), `/api/bulkCreate`, `/api/delete` (skips `tenants`/`users`/`userTenants`), `/api/upload`, `/api/pdf/extract-and-update` (same skipped categories as update) and `/api/fileSystem/createFolder` / `renameItem` / `delete`; never by `/api/payments/*`, so a paused owner can still pay.

Custom actions
- `shouldDisableAction(action, currentItem, relatedDataByCategory, userTenant)`: evaluates `disableCondition` entries (`matchFields` against related items).
- `convertCustomActionConfig(valuesToUseForNewItem, parentData, itemData)`: maps `valuesToUseForNewItem` to `{ insertedItemValues, staticValues }` for `buildValuesFromConfig`.

Browser state (client-side, SSR-safe)
- `getCachedConfigs(tenantSlug, userId)` / `setCachedConfigs(...)` / `clearCachedConfigs(tenantSlug, userId)` / `clearAllCachedConfigs()`: per tenant+user dashboard config cache in sessionStorage.
- `getUserLastTenantSlug(userId)` / `setUserLastTenantSlug(userId, slug)` / `clearUserLastTenantSlug(userId)` / `clearLegacyTenantSlugKey()`: per-user last visited tenant slug in localStorage (legacy global key migrated on read).
- `DEFAULT_PREFERENCES` (`theme: "system"`, `locale: ""`, `boxes: {}`, `activeFilterPresets: {}`).
- `MP_PENDING_APPROVAL_KEY` (`"mp_pending_approval_url"`) / `MP_PENDING_APPROVAL_TTL_MS` (15 min): storage key and TTL of the pending MercadoPago approval URL.
- `isTouchDevice()`: touch support check (choose `onTouchStart` vs `onMouseEnter` for prefetch).
- `NavigationProvider` (`prefetch` prop) / `useNavigationPrefetch()`: framework-agnostic route prefetch context; the hook returns a no-op without a provider.
- `prefetchDashboardData(getAllItems, { category?, itemId?, filters?, href? })`: prefetches through `DashboardDataContext.getAllItems` (category may be parsed from a `/dashboard/<slug>/<category>` href); resolves to the data or `undefined`.
- `prefetchRelatedItems(getAllItems, category, itemId, config)`: prefetches the `forms.update.related` entries flagged `showAtMain` / `showAtMainTop`.

Dates (`dateHelpers.ts`, `DateEntry[]` = `{ kind, utc, label?, tz?, meta? }`)
- `getDateByKind(dates, kind)`, `getDateValueByKind(dates, kind)` (as `Date`), `setDateByKind(dates, kind, utc, label?, tz?, meta?)` (insert or update), `removeDateByKind(dates, kind)`.
- `getLatestDate(dates)`, `getEarliestDate(dates)`, `getDatesByPattern(dates, regex)` (by `kind`), `sortDatesByTime(dates, order = "asc")` (copy).
- `calculateDaysBetween(start, end)`: days, rounded up.
- `checkDateNotification(targetDate, intervals, sentNotifications = [], bufferDays = 1)`: `{ shouldNotify, interval, daysRemaining, isExactMatch }` for the first unsent interval within `interval +- bufferDays`.

Batching
- `processInBatchesWithProgress(items, processor, { batchSize = 50, onProgress?, onBatchComplete? })`: `{ results, summary: { total, successful, failed, duration } }`.

Realtime
- `broadcastRealtimeEvent({ event, category, itemId?, item?, tenantId, patch?, targetUserTenantId?, targetUserTenantIds?, payload? })`: server-side `POST ${REALTIME_URL}/broadcast` (`x-ws-secret`). Events: `category:itemCreated|itemUpdated|itemDeleted|itemChanged`, `scope:refetch`. No-op when `REALTIME_URL` / `WS_SECRET` are unset.

Status helpers (`types/statusTypes.ts`, `types/aiEmailTypes.ts`)
- Universal (take any status string): `isActiveStatus`, `isPendingStatus`, `isInactiveStatus`, `isTerminalStatus`, `isEditableStatus`.
- Per type: `isLifecycleActive`, `isLifecycleOperational`, `isPaymentSuccessful`, `isPaymentAwaiting`, `isPaymentFinal`, `isRequestPending`, `isRequestPositive`, `isRequestNegative`, `isMemberActive`, `isMemberRestricted`, `isConnected`, `isMailboxRead`, `isEmailIngested`, `isEmailFailed`.
- AI drafts: `isAiDraftTerminal`, `isAiDraftIntermediate`, `isAiDraftActionable`, `isAiDraftPastClassification`, `isAiDraftPastContextBuild`, `isAiDraftPastGeneration`, `isAiDraftPastValidation`.
- Transitions: `isTransitionAllowed(allowedTransitions, currentStatus, newStatus)`; `filterOptionsByAllowedTransitions(options, allowedTransitions, currentValue)` (keeps the current value plus allowed targets); `TENANT_USER_TRANSITIONS` (`paused` cannot be entered or left by hand).
- Value lists and types: `LifecycleStatusValues`, `PaymentStatusValues`, `SubscriptionStatusValues`, `RequestStatusValues`, `MembershipStatusValues`, `ConnectionStatusValues`, `DeliverableStatusValues`, `MailboxStatusValues`, `EmailIngestionStatusValues`, `IntegrationSyncStatusValues`, `JobStatusValues`, `AiDraftStatusValues`, `AiIntentValues`.

## Shared types

- `types/dataTypes`: `IdLike` (string or ObjectId-like), `DataRecord`, `MongoFilter`.
- `types/modelTypes`: structural Mongoose slices (no mongoose import): `CategoryModel<TDoc>`, `MembershipModel`, `MembershipDocument`, `RelationshipDocument`, `ModelRegistry` (what `basicModels` satisfies).
- `types/authTypes`: session and membership shapes `SessionTokenClaims`, `VerifiedSessionUser<T>`, `PopulatedTenant`, `UserTenantRecord`, `AuthenticatedUserTenant` (type-only; re-exported by `@moix197/auth`, used by `@moix197/next-server`'s `RequestContext`).
- `types/authContext`: `UserTenantContext`, `SessionRoleContext` (slices of the auth types).
- `membershipOperations`: `MembershipSourceDocument`, `StoredMembershipSource` (same with optional `tenantId`), `isMembershipSourceDocument(doc)` (a stored row as a membership source: checks `_id` only, narrows to `StoredMembershipSource`), `hasMembershipTenant(doc)` (narrows to `MembershipSourceDocument`). `runAccessMirroringHook` returns without writing for a row with no `tenantId` (e.g. a `tenants` row). Access-mirroring hooks accept `oldDoc` as `MirrorableDocument | null | undefined`.
- `propertyAccess`: `readProperty`, `readPropertyStrict`, `callToString`, `asIndexable` (direct-access semantics on untyped values).
- `readSessionRole(userToken: unknown)`: system role from a verified session token.
- `getByPath` / `getNestedValue` and their aliases `getByPathStrict` / `getNestedValueStrict` all return `unknown`: narrow the result at the call site.
