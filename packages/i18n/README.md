# @moix197/i18n

Internationalization package for the platform. Provides translatable string resolution, locale persistence, validation message dictionaries, a bilingual UI-string dictionary (`uiStrings`), and an `interpolate` template helper.

## Overview

The `translateString()` helper resolves `TranslatableString` values (plain strings or locale-keyed objects) to a plain string for the active locale. Plain strings pass through unchanged, ensuring full backward compatibility with existing configs.

Locale preference is stored per-user in localStorage following the same key pattern as `lastTenantSlug` in `@moix197/helpers`.

---

## API / Available Methods & Components

### Types

#### `TranslatableString`

```ts
type TranslatableString = string | Record<string, string>;
```

A value that is either a plain English string (backward-compatible) or a locale-keyed object like `{ en: "Name", es: "Nombre" }`.

#### `LocaleValue`

```ts
type LocaleValue = { en: string; es: string };
```

A bilingual locale entry used throughout `uiStrings`.

### Functions

#### `translateString(value, locale)`

```ts
function translateString(value: TranslatableString | null | undefined, locale: string): string;
```

Resolves a translatable value to a plain string.

| Input | Result |
|---|---|
| `null` / `undefined` | `""` |
| Plain string | Returned as-is |
| Locale object | `value[locale]` -> `value["en"]` -> `""` |

**Examples:**

```ts
translateString("Name", "es");                          // "Name"
translateString({ en: "Name", es: "Nombre" }, "es");    // "Nombre"
translateString({ en: "Name", es: "Nombre" }, "fr");    // "Name" (en fallback)
translateString(null, "en");                            // ""
```

#### `interpolate(template, vars)`

```ts
function interpolate(template: string, vars: Record<string, string | number>): string;
```

Replaces `{{token}}` placeholders in a template string with values from `vars`.

- If a token has no matching key in `vars`, the literal `{{token}}` is left intact.
- Numeric values are coerced to strings.
- If `vars` is empty the template is returned unchanged.

**Examples:**

```ts
import { interpolate, uiStrings, useLocale } from "@moix197/i18n";

const { locale } = useLocale();

// Simple token replacement
interpolate("Hello, {{name}}!", { name: "Ana" });
// → "Hello, Ana!"

// Numeric token
interpolate("{{count}} records validated", { count: 42 });
// → "42 records validated"

// Used with uiStrings interpolation keys:
interpolate(uiStrings.errors.tooManyEvents[locale], { max: 50, received: 73 });
// (en) → "Too many events — max 50, received 73"

// Missing var — left intact
interpolate("Missing {{token}} here", {});
// → "Missing {{token}} here"
```

> **Removed:** the `getLocaleFromStorage`, `saveLocaleToStorage`, and `detectLocale`
> localStorage helpers (and the underlying `storage.ts` module) were removed. The
> dashboard locale is now driven entirely by the DB-backed user preference via
> `DashboardLocaleBridge` and `resolveLocaleFromPreference`. `LocaleProvider` no
> longer accepts a `userId` prop — mount it as `<LocaleProvider>`. Optional
> `initialLocale` (default `"en"`): the saved locale, when the server already read it,
> so the first render is in the right language.

#### `resolveLocaleFromPreference(raw)`

```ts
function resolveLocaleFromPreference(raw: string | null | undefined): Locale;
```

Resolves a raw locale string from user preferences (e.g. `preferences.locale`) into a valid `Locale`. Used by `DashboardLocaleBridge` to normalise the DB-stored preference before calling `setLocale`.

| Input | Output |
|---|---|
| `""` | `"en"` (empty = no preference; use default) |
| `null` | `"en"` |
| `undefined` | `"en"` |
| `"en"` | `"en"` |
| `"es"` | `"es"` |
| Unknown/garbage string | `"en"` (safe fallback) |

**Examples:**

```ts
resolveLocaleFromPreference("");          // "en"
resolveLocaleFromPreference(null);        // "en"
resolveLocaleFromPreference(undefined);   // "en"
resolveLocaleFromPreference("es");        // "es"
resolveLocaleFromPreference("fr");        // "en" (unsupported → default)
```

#### `resolveConfigLocales(configs, locale)`

```ts
function resolveConfigLocales(configs: Record<string, unknown>, locale: string): Record<string, unknown>;
```

Deep-walks an entire configs object and resolves every locale object (e.g. `{ en: "Name", es: "Nombre" }`) to a plain string for the given locale. Plain string values pass through unchanged, so calling this on configs that contain no locale objects is a safe no-op.

Used internally by `DashboardContext` to resolve all config-derived strings before any component sees the data.

**Example:**

```ts
const resolved = resolveConfigLocales({
    projects: {
        data: { label: { en: "Projects", es: "Proyectos" }, icon: FaBox },
        fields: [{ label: { en: "Name", es: "Nombre" } }],
    },
}, "es");
// Result: { projects: { data: { label: "Proyectos", icon: FaBox }, fields: [{ label: "Nombre" }] } }
```

#### `isLocaleObject(value)`

```ts
function isLocaleObject(value: unknown): boolean;
```

Returns `true` when `value` is a locale-keyed translation object. Detection heuristic requires: non-null plain object, every key matches `/^[a-z]{2,3}$/`, every value is a string, at least one key exists, and at least one key is a known supported locale (`"en"` or `"es"`).

**Examples:**

```ts
isLocaleObject({ en: "Name", es: "Nombre" }); // true
isLocaleObject({ en: "Name" });                // true (single known locale)
isLocaleObject({ iv: "abc", ct: "def" });      // false (no known locale key)
isLocaleObject({ name: "X", value: 1 });       // false (non-string value)
isLocaleObject({});                            // false (empty)
```

#### `SUPPORTED_LOCALES`

```ts
const SUPPORTED_LOCALES: readonly string[]; // ["en", "es"] plus registered ones
```

List of locale codes the platform actively supports. Used by `isLocaleObject` to anchor detection. In the app, import it from `@/config/languages`, which registers the product's languages first.

#### `registerLanguages(languages)`

```ts
registerLanguages({
    fr: { name: "Français", texts: { "common.save": "Enregistrer" } }, // adds a language
    en: { texts: { "common.cancel": "Never mind" } },                  // replaces a core text
});
```

Adds languages to `SUPPORTED_LOCALES` and `uiStrings`, keyed by the path in `uiStrings`. A text an added language leaves out shows in English. Throws for a path that does not exist, a new language without a `name` or a code that is not 2-3 lowercase letters. The browser, pages and API routes each hold their own copy, so the app calls it once per copy in `apps/base-app/src/config/languages.ts`. Texts written inside email code exist in English and Spanish only; other languages get the English one.

### Components

#### `PreAuthLocaleProvider`

```tsx
function PreAuthLocaleProvider(props: { initialLocale: Locale; children: React.ReactNode }): JSX.Element;
```

Client provider for pre-auth pages (`/login`, `/auth/verify`) that have no `LocaleProvider` above them. Seeds `LocaleContext` with a server-resolved `initialLocale` so `useLocale()` consumers render in the visitor's browser language on first paint instead of falling through to the `"en"` default.

It is intentionally thin — it only wraps `LocaleContext.Provider` with local `useState` and, like `LocaleProvider`, keeps `<html lang>` on the language in use. The authed dashboard continues to use the richer `LocaleProvider` (DB-backed preference via `DashboardLocaleBridge`); do not use `PreAuthLocaleProvider` there.

Mount it in a per-route Server Component layout, fed by `resolveInitialLocale` (see the server-side API section below for the full layout example):

```tsx
<PreAuthLocaleProvider initialLocale={initialLocale}>{children}</PreAuthLocaleProvider>
```

> **Known limitation:** the `<html lang>` attribute remains static `"en"`. The root `layout.tsx` is ISR-cached (`revalidate = 14400`) and cannot call `headers()`, so it cannot sync `lang` to the resolved locale. This is a deferred follow-up; the visible page text is correctly localized regardless.

### Dictionaries

#### `validationMessages`

```ts
const validationMessages: Record<string, Record<string, string>>;
```

Static dictionary of locale-aware validation messages, keyed by message identifier then locale code. Covers hardcoded validation strings extracted from form components.

**Available keys:**

| Key | en | es |
|---|---|---|
| `duplicateAdmin` | That address is already an admin | Esa direccion ya es un administrador |

#### `uiStrings`

```ts
const uiStrings: UiStrings;
```

Static dictionary for hardcoded UI chrome strings — strings that appear in components and are not config-driven. Structured as nested namespaces where every leaf is a `LocaleValue` (`{ en: string; es: string }`). All 28 original flat keys are preserved as top-level aliases so existing consumers do not break.

**Usage pattern (component):**

```tsx
import { uiStrings, useLocale } from "@moix197/i18n";

function MyComponent() {
    const { locale } = useLocale();
    return (
        <button>{uiStrings.common.save[locale]}</button>
    );
}
```

**Legacy flat-alias usage (still works):**

```tsx
// Both of these resolve to the same { en: "Save", es: "Guardar" } object:
uiStrings.save[locale]
uiStrings.common.save[locale]
```

---

### Namespaces

| Namespace | Keys | Description |
|---|---|---|
| `common` | ~45 | Generic action labels (save, cancel, delete, loading, etc.). Phase 9.5 added filter/tab chrome (allItems, clear, clearAll, item, language, mine, newPrefix, past, previous, saving, search, switchToDark/LightMode, unknownUser, unsavedChanges, upcoming, user, etc.) |
| `forms` | 18 | Form labels, placeholders, and helper text |
| `confirmDialog` | ~10 | Confirmation modal defaults (areYouSure, yesImSure, deleteComment, deleteThisFile, deleteThisPreset, etc.) |
| `creation` | ~10 | Creation/bulk-create action labels (createNew, bulkCreate, plus Phase 9.5 aria-label keys for the bulk-create form/preview) |
| `nav` | ~28 | Sidebar, topbar, and dashboard page chrome. Phase 9.5 added workspace/invite modal text, member filter labels, timeline aria, theme/language tooltips, etc. |
| `notifications` | ~14 | Notification dropdown chrome + Phase 9.5 type-badge labels (`typeInfo`/`Success`/`Warning`/`Error`) + `deleteNotificationLabel` (interpolates `{{title}}`) |
| `status` | 4 | UI status filter label strings (not enum values) |
| `auth` | ~45 | Login / logout / magic-link strings. Phase 9.5 added the verify/pwa-bridge/OtpInput flow vocabulary (~25 keys, incl. `digitNOfM` with `{{n}}` and `{{m}}` tokens). Phase 4 added six pwa-bridge-done page + Suspense fallback keys: `pwaBridgeDoneErrorHeading`, `pwaBridgeDoneErrorSubtext`, `pwaBridgeDoneGmailHeading`, `pwaBridgeDoneSubtext`, `pwaBridgeDoneHeading`, `suspenseFallback`. PWA bridge pairing: `pwaBridgeSignInTitle`, `pwaBridgeSignInIntro`, `pwaBridgeContinueWithGoogle`, `pwaBridgeConfirmTitle`, `pwaBridgeConfirmSignInBody` / `pwaBridgeConfirmGmailBody` (`{{email}}`), `pwaBridgeCodeLabel`, `pwaBridgeConfirmButton`, `pwaBridgeInvalidCode`, `pwaBridgeUnavailable`, `pwaBridgeShowCode` (`{{code}}`), `pwaBridgeNeverShareCode`. |
| `preferences` | 7 | User preferences panel strings |
| `pwa` | 6 | PWA install banner strings |
| `workspace` | 6 | Workspace-level alert and error strings |
| `quickMenu` | ~7 | Inline row-action menu labels (Phase 9.5 added edit/view/action/openFull) |
| `files` | ~25 | File management component strings (loading/error/delete/upload/remove keys, incl. `deleteFileConfirm` and `fileUploadedSuccessfully` interpolations, plus the `FileUploadButton` toast keys: `uploadOnlyNFiles`, `uploadInvalidTypes`, `uploadFailedNamed`, `uploadNetworkError`, `uploadSuccessSingle`/`uploadSuccessMultiple`, `uploadFailedSingle`/`uploadFailedMultiple`) |
| `filters` *(new in Phase 9.5)* | ~17 | Filter panel chrome — `filters`, `filterResults`, `filterPresets`, save/edit/delete preset toasts, sort (`{{field}}` + `{{order}}` interpolation), active-count (`{{count}}`) |
| `comments` *(new in Phase 9.5)* | ~12 | Comment thread component strings — write/post/save/delete/edit, `justNow`, `commentCannotBeEmpty`, etc. |
| `errors` *(Phase 1: 7 keys; Phase 2: +7 = 14; Phase 3: +28 = 42; Phase 5: +23 = 65 total)* | 65 | Server-side API error messages. Phase 1: `itemIdRequired`, `duplicateEntry`, `validationError`, `invalidId`, `connectionError`, `unexpectedError`, `methodNotAllowed`. Phase 2 (auth-family): `serverConfigError`, `emailRequired`, `invalidEmailFormat`, `loginSessionIdRequired`, `providerRequired`, `invalidProvider`, `invitationExpired`. Phase 3 (CRUD/admin/verifyOtp): `notAssignedToItem`, `itemNotFound`, `bulkUpdateIdsRequired`, `invalidCategory`, `categoryNotFound`, `userNotActiveInWorkspace`, `tenantIdRequired`, `missingRequiredParams`, `memberNotFound`, `userTenantNotFound`, `invalidUserTenantData`, `tenantSlugRequired`, `tenantNotFound`, `alreadyWorkspaceMember`, `invitationSendFailed`, `invalidQueueName` (interpolates `{{validNames}}`), `invalidQueueAction` (interpolates `{{validActions}}`), `confirmationRequired`, `jobIdRequired` (interpolates `{{action}}`), `pdfMissingRequiredFields`, `fileStorageDeleteFailed`, `eventsArrayRequired`, `tooManyEvents` (interpolates `{{max}}`, `{{received}}`), `otpCodeRequired`, `otpNoToken`, `otpTokenExpired`, `otpTooManyAttempts`, `otpIncorrectCode` (interpolates `{{remaining}}`), `userCreationFailed`. Phase 5 (Category B/C normalization): `fileIdRequired`, `fileNotFound`, `fileTenantMismatch`, `fileDeleteNotOwner`, `folderNotEmpty` (fileSystem/delete); `pdfUpdatePermissionDenied`, `pdfExtractionNotConfigured`, `pdfFieldNotConfigured`, `pdfFileNotFound` (interpolates `{{fieldName}}`), `pdfInvalidMimeType`, `pdfDownloadFailed` (pdf/extract-and-update); `subscriptionNotFound`, `subscriptionCannotCancelStatus` (interpolates `{{status}}`), `subscriptionCancelWindowExpired` (interpolates `{{hours}}`) (subscriptions/cancel-scheduled); `pwaBridgeSessionExpired` (pwa-bridge/poll, gmail claim); `pwaBridgeInvalidRequest`, `crossSiteRequestRejected` (pwa-bridge/complete); `bulkRequestsMustBeArray`, `bulkRequestsRequired`, `bulkRequestsTooMany` (interpolates `{{max}}`), `activeTenantIdRequired`, `forbidden` (getBulkData); `modelNotFoundForCategory` (interpolates `{{category}}`) (bulkUpdate); `bulkCreateNotEnabled` (interpolates `{{category}}`) (bulkCreate). Used by `sanitizeDbError` and the `UserFacingError` key variant. |
| `success` *(Phase 5: 13 keys)* | 13 | Server-side API success response messages. Used by `serverT` in route handlers to return bilingual success toasts. Keys: `itemCreated` (interpolates `{{category}}`), `itemUpdated` (interpolates `{{category}}`), `itemsBulkUpdated` (interpolates `{{count}}`, `{{category}}`), `workspaceJoined` (interpolates `{{workspaceName}}`), `itemRenamed`, `folderCreated`, `fileDeleted`, `scheduledSubscriptionCanceled` (interpolates `{{planName}}`), `assignedItemsRetrieved` (interpolates `{{category}}`), `categoryDataRetrieved` (interpolates `{{category}}`), `configsFiltered`, `magicLinkSent`, `pdfExtractionComplete` (interpolates `{{count}}`). |

**Note on `confirm` and `create` flat aliases:**

The flat aliases `uiStrings.confirm` and `uiStrings.create` remain as plain `LocaleValue` objects (`{ en: "Confirm", es: "Confirmar" }` and `{ en: "Create", es: "Crear" }`), unchanged for all legacy consumers. Their grouped sub-keys live under the renamed namespaces `uiStrings.confirmDialog.*` and `uiStrings.creation.*` respectively. The rename avoids the TypeScript collision that arises when a top-level property name is declared both as a `LocaleValue` (flat alias) and as a namespace object in the same type.

---

## Server-Side API (`@moix197/i18n/server`)

A separate subpath export for server-only utilities. These rely on `node:async_hooks` (`AsyncLocalStorage`) and must never be imported from client components or Edge runtime routes.

```ts
import { runWithLocale, getRequestLocale, parseAcceptLanguage, serverT } from "@moix197/i18n/server";
```

### `runWithLocale(locale, fn)`

```ts
function runWithLocale<T>(locale: string, fn: () => T): T;
```

Runs `fn` within an ALS context where `getRequestLocale()` returns `locale`. Used by `apiHandler` to seed the request locale from `Accept-Language`. Nested calls create child contexts; the outer locale is restored when the inner callback resolves.

### `getRequestLocale()`

```ts
function getRequestLocale(): string;
```

Returns the locale stored in the current ALS context, or `"en"` if called outside any `runWithLocale` scope (module-level code, tests without ALS setup, etc.).

### `setRequestLocale(locale)`

```ts
function setRequestLocale(locale: string): void;
```

Mutates the current ALS store's locale in place. When called inside a `runWithLocale` scope the new value is immediately visible to `getRequestLocale()` — including in the catch block of the outer `runWithLocale` wrapper used by `apiHandler`. This is the **throw-survival property**: because the store object itself is mutated (not replaced), error handlers that unwind out of a nested scope still see the updated locale.

- **Idempotent**: calling it multiple times in the same request is safe — it is a straight assignment; the last call wins.
- **No-op outside scope**: if called before any `runWithLocale` (no store exists), it does nothing and does not throw.
- **No locale validation**: consistent with `runWithLocale`, no check against `SUPPORTED_LOCALES` is performed.

```ts
// Inside a runWithLocale context:
runWithLocale("en", () => {
    setRequestLocale("es");
    getRequestLocale(); // → "es"
});
// Outside the scope, the default "en" fallback is restored
```

Use `setRequestLocale` when you need the locale upgrade to be visible to the surrounding `runWithLocale` scope's catch block (e.g. `apiHandler` error handling). If you only need the locale override for code inside a new callback, use a nested `runWithLocale` instead.

### `parseAcceptLanguage(header)`

```ts
function parseAcceptLanguage(header: string): string;
```

Parses an `Accept-Language` header value and returns the best-match supported locale (`"en"` or `"es"`). Handles region subtags (`"es-MX"` → `"es"`), q-values, and unsupported languages (falls back to `"en"`).

| Input | Output |
|---|---|
| `"es-MX,es;q=0.9,en;q=0.8"` | `"es"` |
| `"fr,de"` | `"en"` |
| `""` | `"en"` |
| `"en-US"` | `"en"` |

### `resolveInitialLocale(header)`

```ts
function resolveInitialLocale(header: string | null | undefined): Locale;
```

Resolves the initial locale for a server-rendered pre-auth page from a request's `Accept-Language` header. Thin wrapper over `parseAcceptLanguage` that normalises the nullable input returned by `headers().get("accept-language")` (`string | null`) and casts the result to the `Locale` type. All matching logic lives in `parseAcceptLanguage`.

| Input | Output |
|---|---|
| `null` (absent header / bot) | `"en"` |
| `undefined` | `"en"` |
| `""` | `"en"` |
| `"es-MX,es;q=0.9"` | `"es"` |
| `"en-US"` | `"en"` |
| `"fr"` (unsupported) | `"en"` |

Pair it with `PreAuthLocaleProvider` in a per-route Server Component layout:

```tsx
import { headers } from "next/headers";
import { resolveInitialLocale } from "@moix197/i18n/server";
import { PreAuthLocaleProvider } from "@moix197/i18n";

export default async function LoginLayout({ children }: { children: React.ReactNode }) {
    const headersList = await headers();
    const initialLocale = resolveInitialLocale(headersList.get("accept-language"));
    return <PreAuthLocaleProvider initialLocale={initialLocale}>{children}</PreAuthLocaleProvider>;
}
```

### `serverT(key, args?, localeOverride?)`

```ts
function serverT(key: string, args?: Record<string, unknown>, localeOverride?: string): string;
```

Server-side translation function. Looks up `uiStrings.<key>` (dot-separated path), picks the locale leaf, falls back to EN, and interpolates `{{token}}` placeholders.

- **`localeOverride`** — when provided, bypasses the ALS store entirely. Used by `sanitizeDbError` to pass locale explicitly without side-effects.
- If the key is unknown, returns the key itself as a readable fallback.

```ts
// Inside a runWithLocale context:
runWithLocale("es", () => serverT("errors.itemIdRequired")); // → "Se requiere el ID del elemento"

// With explicit locale override (outside any ALS context):
serverT("errors.itemIdRequired", {}, "es"); // → "Se requiere el ID del elemento"
serverT("errors.itemIdRequired", {}, "en"); // → "Item ID is required"
```

### `resolveTenantLanguage(tenant)`

```ts
function resolveTenantLanguage(tenant: { language?: string | null } | null | undefined): Locale;
```

Resolves the language for **outbound emails and notifications** from the tenant record. Tenant language ALWAYS takes precedence. Do NOT call `resolveLocaleFromPreference()` for outbound — that helper is for UI rendering only. One exception: the daily summary email belongs to a person rather than a workspace, so it uses the language that person chose before this one.

Returns the stored `tenant.language` when it is a supported locale (`"en"` / `"es"`), else falls back to `"en"`.

| Input | Output |
|---|---|
| `{ language: "es" }` | `"es"` |
| `{ language: "en" }` | `"en"` |
| `{}` (no language field) | `"en"` |
| `{ language: "fr" }` (unsupported) | `"en"` |
| `null` / `undefined` | `"en"` |

```ts
import { resolveTenantLanguage, runWithLocale } from "@moix197/i18n/server";

runWithLocale(resolveTenantLanguage(tenant), () => sendDigestEmail(tenant));
```

### ALS compatibility note

`@moix197/i18n/server` uses `node:async_hooks` and is incompatible with the Next.js Edge runtime. All API routes that use `apiHandler` (and therefore ALS locale threading) must run in the Node.js runtime. Confirm no `export const runtime = "edge"` exists before importing this subpath.

---

### Flat-key migration guide

Phase 1a introduces namespaces. The 28 existing flat keys continue to work unchanged (they are aliases pointing to the same object references in their namespaces). Migration to namespace paths is optional for new code and required for Phase 1b consumer migration.

| Old flat key | New namespace path |
|---|---|
| `uiStrings.save` | `uiStrings.common.save` |
| `uiStrings.cancel` | `uiStrings.common.cancel` |
| `uiStrings.delete` | `uiStrings.common.delete` |
| `uiStrings.confirm` | `uiStrings.confirmDialog.confirm` (or keep flat alias — same `LocaleValue`) |
| `uiStrings.edit` | `uiStrings.common.edit` |
| `uiStrings.view` | `uiStrings.common.view` |
| `uiStrings.back` | `uiStrings.common.back` |
| `uiStrings.next` | `uiStrings.common.next` |
| `uiStrings.remove` | `uiStrings.common.remove` |
| `uiStrings.create` | `uiStrings.creation.create` (or keep flat alias — same `LocaleValue`) |
| `uiStrings.selectAnOption` | `uiStrings.forms.selectAnOption` |
| `uiStrings.searchOptions` | `uiStrings.forms.searchOptions` |
| `uiStrings.noOptionsFound` | `uiStrings.forms.noOptionsFound` |
| `uiStrings.filterBy` | `uiStrings.forms.filterBy` |
| `uiStrings.createNew` | `uiStrings.creation.createNew` |
| `uiStrings.bulkCreate` | `uiStrings.creation.bulkCreate` |
| `uiStrings.singleItem` | `uiStrings.creation.singleItem` |
| `uiStrings.loading` | `uiStrings.common.loading` |
| `uiStrings.noResults` | `uiStrings.common.noResults` |
| `uiStrings.noResultsFor` | `uiStrings.common.noResultsFor` |
| `uiStrings.noRelatedItemsFound` | `uiStrings.common.noRelatedItemsFound` |
| `uiStrings.areYouSure` | `uiStrings.confirmDialog.areYouSure` |
| `uiStrings.areYouSureDelete` | `uiStrings.confirmDialog.areYouSureDelete` |
| `uiStrings.yesImSure` | `uiStrings.confirmDialog.yesImSure` |
| `uiStrings.noCancel` | `uiStrings.confirmDialog.noCancel` |
| `uiStrings.moreActions` | `uiStrings.quickMenu.moreActions` |
| `uiStrings.moveUp` | `uiStrings.quickMenu.moveUp` |
| `uiStrings.moveDown` | `uiStrings.quickMenu.moveDown` |

---

## How to translate a config

To make a config fully bilingual, replace every user-facing string property with a `{ en: "...", es: "..." }` object. The `resolveConfigLocales` deep-walker in `DashboardContext` automatically resolves these objects to plain strings for the active locale before any component sees the data — **no component changes are needed** for config-driven strings.

**Properties to translate in a config:**
- `data.singularName`, `data.pluralName`
- `navParentDef.label` (if present)
- Every `field.label`, `field.placeholder`, `field.description`
- Every option `name` in enum/select fields
- Every `customActions[i].label` (and `confirmModal` text fields)
- Every `quickMenu[i].label` (if present)
- All table column headers (`itemsTable.values[i].key`)
- Related section titles (`sectionTitle`, `sectionTitleSingular`)

**Do NOT translate:** field `name` keys, `configName`, API URLs, status values, icon references, or any non-user-facing string.

**Example:**

```ts
// Before
{
  name: "priority",
  label: "Priority",
  options: [
    { value: "low", name: "low" },
    { value: "high", name: "high" },
  ],
}

// After
{
  name: "priority",                         // field key — do NOT translate
  label: { en: "Priority", es: "Prioridad" },
  options: [
    { value: "low", name: { en: "Low", es: "Baja" } },   // value — do NOT translate
    { value: "high", name: { en: "High", es: "Alta" } },
  ],
}
```

After editing the config, run `mcp__web-template__validate_config` to confirm the shape is still valid.
