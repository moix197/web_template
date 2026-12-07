# @moix197/forms

React form components and hooks for the config-driven platform. Provides controlled form components, auto-save capabilities, and form field extraction utilities.

## API / Available Methods & Components

### Form Field Helpers

#### `requireCreateFields` and `sectionFormFields`

Pure helpers for extracting field lists from form configs:

| Function | Input | Output | Purpose |
|---|---|---|---|
| `requireCreateFields(values)` | `CreateFormValues \| undefined` | `readonly ResolvedFieldDef[] \| undefined` | Unwraps `forms.create.values` as a field list; throws `TypeError` for the legacy `create: []` quirk (which yields the array's `values` method) |
| `sectionFormFields(values)` | `SectionValues \| undefined` | `CreateFormValues \| undefined` | Reads a section's own `values` as form fields; entries that are not field definitions (stored rows, unnamed entries) are dropped, and a non-empty list with none left reads as `undefined` |

#### Related types

| Type | Purpose |
|---|---|
| `CreateFormValues` | The type `forms.create.values` resolves to: either a field list or the legacy quirk's array method |
| `SectionValues` | A section's `values`: its fields (if declared inline) or a related section's rows |
| `FormExistingValues` | The record (or list of rows, or `null`) a form is filled from |
| `LegacyEmptyCreateForm` | Type alias for the quirk: `readonly never[]` (invoices config uses `create: []`) |

#### `AutoSaveCallback` type change

`AutoSaveCallback` now resolves with `Promise<AutoSaveResult>` (was previously returning `Promise<unknown>`). `AutoSaveResult` is imported from `@moix197/helpers` and represents either a standard API response shape or `undefined`.
