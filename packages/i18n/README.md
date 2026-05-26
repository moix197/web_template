# @moix197/i18n

Internationalization package for the platform. Provides translatable string resolution, locale persistence, and validation message dictionaries.

## Overview

The `translateString()` helper resolves `TranslatableString` values (plain strings or locale-keyed objects) to a plain string for the active locale. Plain strings pass through unchanged, ensuring full backward compatibility with existing configs.

Locale preference is stored per-user in localStorage following the same key pattern as `lastTenantSlug` in `@moix197/helpers`.

## API / Available Methods & Components

### Types

#### `TranslatableString`

```ts
type TranslatableString = string | Record<string, string>;
```

A value that is either a plain English string (backward-compatible) or a locale-keyed object like `{ en: "Name", es: "Nombre" }`.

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

#### `getLocaleFromStorage(userId)`

```ts
function getLocaleFromStorage(userId: string): string | null;
```

Retrieves the stored locale preference for a user from localStorage. Returns `null` if none is stored.

#### `saveLocaleToStorage(userId, locale)`

```ts
function saveLocaleToStorage(userId: string, locale: string): boolean;
```

Persists the user's locale preference to localStorage. Returns `true` if successful.

#### `detectLocale(userId)`

```ts
function detectLocale(userId: string): string;
```

Detects the best locale using a three-step fallback chain:

1. localStorage (user's previously saved preference)
2. `navigator.language` (browser preference, stripped to base language code)
3. `"en"` (ultimate default)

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
const SUPPORTED_LOCALES: readonly string[]; // ["en", "es"]
```

List of locale codes the platform actively supports. Used by `isLocaleObject` to anchor detection.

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
