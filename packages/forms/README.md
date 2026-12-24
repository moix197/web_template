# @moix197/forms

React form components and hooks for the config-driven platform. Provides controlled form components, auto-save capabilities, and form field extraction utilities.

## API / Available Methods & Components

### Components

| Export | Purpose |
|---|---|
| `BasicForm` | Config-driven form: renders `formValues` (resolved field defs) with `existingValues`, submits through `cb` (`AutoSaveCallback`). The submit button (`btnText`, `resetFormOnSubmit`) shows unless `disabled` or `operationType` is `"update"`, where inputs auto-save through `cb`. An empty needed field is reported by its label ("Customer is required"), in the user's language, and nothing is sent; the same goes for a needed field emptied while editing. A `searchableSelect` with `allowAddNew` offers "Create New" only to a role that may create in the category its options come from (`config[category].perm`). A choice somebody may only read shows what was chosen: the name kept with the record (`customerDisplay.name` for `customer`), else the name from the list if they may read it, else "Not visible to you"; never an id. Optional `title`, `importantText`, `disabled`, `config`, `activeTenant`. |
| `InputText`, `InputDate`, `InputTime` | Field inputs used by `BasicForm`: `value`, `setValue`, `name`, `label`, `disable`, `operationType`, `cb` (auto-save on update). `InputText` adds `validation` (rule name from `@moix197/validation`; checked while typing, except that a field can always be emptied: the form reports a needed one), `type`, multi-value and child-field props; The label names its field for screen readers. `InputDate` adds `dateView`, `minDate`, `maxDate`, `includeTime` (renders `InputTime`); `InputTime` takes `step` (seconds, default 300). |
| `DocumentFileInput` | File field: upload / download / remove of a stored document (`value` = `{ fileId, name, url, mimeType, size, uploadedAt }`); needs `rootName`, `parentId`, `documentFolder`, `tenantId`; shows a PDF-extraction action when `fieldConfig.enablePdfExtraction` is set and the file exists. |
| `SimpleToggle` | On/off toggle (`label`, `value`, `name`, `keyToToggle`, `valueToUpdate`, `cb`, `disabled`); reports `{ [keyToToggle]: value }` or `(name, value)` to `cb` and keeps the previous state when the result has `err`. The label names the switch for screen readers. |
| `SimpleToggleList` | One `SimpleToggle` per item of category `categoryName` (loaded with `useDashboardData`); `existingValues` holds the selected `valueToUpdate` values, `cb` receives `{ [categoryName]: newValues }`. |
| `FormInline` | Inline `GeneralTab` form for a related section (`item`, `updateValues`, `operationType`, `show`, `cb`, `resetValues`); uses the category's own create/update form when `updateValues.name` is a config category, else the section's inline fields. |
| `RelatedListInput` | List of related rows with config-driven row actions and add/edit through `FormInline` / a drawer (`existingValues`, `category`, `relatedItem`, `updateCb`, `activeTenantId`, `config`, `parentId?`, `createNew?`, `renderMode?: "standalone" \| "embedded"`). |

### Auto-save status

| Export | Purpose |
|---|---|
| `AutoSaveStatusProvider` | Context provider tracking per-field save status (`saving`, `saved`, `error`). |
| `useAutoSaveActions()` | `{ trackSave, updateStatus, clearStatus, clearAllStatuses }`; never re-renders (use for triggering saves). |
| `useAutoSaveState()` | The current `AutoSaveField[]` (`{ id, fieldName, status, error?, timestamp }`); re-renders on change (status displays only). |
| `useAutoSaveStatus()` | `{ statuses, actions }` combining both; re-renders on every status change. Types: `AutoSaveStatus`, `AutoSaveField`. |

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
