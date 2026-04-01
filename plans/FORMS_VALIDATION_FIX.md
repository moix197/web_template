# Validation Package Fixes

## Context
The `@moix197/validation` package has three issues:
1. **HIGH** — Select fields use `validation: "text"` which only checks for XSS chars, never verifying the submitted value is in the allowed `options` array. An attacker could submit any string and bypass intended constraints.
2. **LOW** — Boolean validation (line 62, `formSubmission.ts`) only runs `validateEmptyString`, never checks if the value is actually a boolean.
3. **LOW** — `validateEndDate` (line 346, `formSubmission.ts`) always returns `{ err: true }` — dead/broken code.

## Files to Modify
- `packages/validation/src/utils/formTyping.ts` — add `validateBoolean` and `createSelectValidator` functions
- `packages/validation/src/utils/formSubmission.ts` — fix `boolean` type, handle `select` dynamically, remove broken `validateEndDate`
- `packages/validation/src/utils/validations.ts` — update `FieldDef` type, thread `options`/`type` through validation map (**both** top-level AND array section paths)
- `apps/base-app/src/components/forms/BasicForm.tsx` — thread `options`/`type` into frontend validation map

## Plan

### Phase 1: Add `validateBoolean` in `formTyping.ts` ✅ DONE
```typescript
export function validateBoolean(value: any) {
    if (value === true || value === false) return { err: false };
    if (value === "true" || value === "false") return { err: false };
    return { err: true, message: "Value must be true or false" };
}
```

**Verify Phase 1:**
- Add unit tests in `packages/validation/src/__tests__/validateBoolean.test.ts`:
  - `true`, `false`, `"true"`, `"false"` → `{ err: false }`
  - `"yes"`, `"on"`, `0`, `1`, `""`, `null`, `undefined`, `{}` → `{ err: true }`
- Run: `npx vitest run packages/validation/src/__tests__/validateBoolean.test.ts`
- All tests must pass before proceeding.

---

### Phase 2: Add `createSelectValidator` and `createMultiSelectValidator` in `formTyping.ts` ✅ DONE

**2A) `createSelectValidator`** — for `select` and `searchableSelect` (single value)
Use **strict type checking** — no `String(value)` coercion. Use `Set` for O(1) lookup:
```typescript
export function createSelectValidator(options: Array<{ value: string; name: string }>) {
    const allowedValues = new Set(options.map(o => o.value));
    return function validateSelectOption(value: any) {
        if (typeof value !== "string") {
            return { err: true, message: "Invalid option selected" };
        }
        if (!allowedValues.has(value)) {
            return { err: true, message: "Invalid option selected" };
        }
        return { err: false };
    };
}
```

**2B) `createMultiSelectValidator`** — for `multiSearchableSelect` (array of values)
Same strict type checking, but validates each element in the submitted array:
```typescript
export function createMultiSelectValidator(options: Array<{ value: string; name: string }>) {
    const allowedValues = new Set(options.map(o => o.value));
    return function validateMultiSelectOptions(value: any) {
        if (!Array.isArray(value)) {
            return { err: true, message: "Invalid options selected" };
        }
        for (const item of value) {
            if (typeof item !== "string") {
                return { err: true, message: "Invalid options selected" };
            }
            if (!allowedValues.has(item)) {
                return { err: true, message: "Invalid options selected" };
            }
        }
        return { err: false };
    };
}
```

**Security notes** (apply to both validators):
- Rejecting non-strings prevents type coercion attacks: `String(["USD"])` → `"USD"`, objects with `toString()`, etc.
- `Set.has()` avoids prototype pollution risk vs `Array.includes()`.
- Generic error message avoids option value enumeration.
- `createMultiSelectValidator` rejects non-array input entirely — prevents single-string bypass of multi-value constraints.

**Verify Phase 2:**
- Add unit tests in `packages/validation/src/__tests__/createSelectValidator.test.ts`:
  - **createSelectValidator**:
    - Valid option string → `{ err: false }`
    - Invalid option string → `{ err: true, message: "Invalid option selected" }`
    - Type coercion attacks: `["USD"]`, `{ toString: () => "USD" }`, `null`, `undefined`, `0` → all `{ err: true }` (non-string rejection)
    - Case sensitivity: `"usd"` rejected when only `"USD"` is in options
    - Empty options array: any string value → `{ err: true }`
  - **createMultiSelectValidator**:
    - Valid array of option strings → `{ err: false }`
    - Array with one invalid string → `{ err: true }`
    - Non-array input (string, object, null) → `{ err: true }`
    - Array with non-string element (`[123]`, `[null]`) → `{ err: true }`
    - Empty array → `{ err: false }` (no invalid items)
    - Type coercion attacks: `[["USD"]]`, `[{ toString: () => "USD" }]` → `{ err: true }`
- Run: `npx vitest run packages/validation/src/__tests__/createSelectValidator.test.ts`
- All tests must pass before proceeding.

---

### Phase 3: Fix `boolean` entry and add dynamic `select` handling in `formSubmission.ts` ✅ DONE

**3A) Fix `boolean` entry in `validationsPerField`**
Change from:
```typescript
boolean: [validateEmptyString],
```
To:
```typescript
boolean: [validateBoolean],
```
Note: remove `validateEmptyString` since `validateBoolean` already rejects empty strings (typeof "" !== "boolean").

**3B) Handle select-like types dynamically in `validate()`**
**Critical design change**: Check `validationMeta.type` against all select-like types (`"select"`, `"searchableSelect"`, `"multiSearchableSelect"`) so ALL existing fields with static options are auto-protected without requiring config migration.

Define a helper set for readability, then change `const` to `let` for `validationFunctions` and add the dynamic check **before** the static `validationsPerField` lookup:
```typescript
const SINGLE_SELECT_TYPES = new Set(["select", "searchableSelect"]);
const MULTI_SELECT_TYPES = new Set(["multiSearchableSelect"]);

let validationFunctions: Function[];
const fieldType = validationMeta.type;
const hasStaticOptions = Array.isArray(validationMeta.options);

if (SINGLE_SELECT_TYPES.has(fieldType) && hasStaticOptions) {
    // Static options (single value) — validate against whitelist
    const selectValidator = createSelectValidator(validationMeta.options);
    validationFunctions = [validateEmptyString, selectValidator];
} else if (MULTI_SELECT_TYPES.has(fieldType) && hasStaticOptions) {
    // Static options (multi value) — validate each element against whitelist
    const multiSelectValidator = createMultiSelectValidator(validationMeta.options);
    validationFunctions = [multiSelectValidator];
} else if ((SINGLE_SELECT_TYPES.has(fieldType) || MULTI_SELECT_TYPES.has(fieldType)) && !hasStaticOptions) {
    // String options (DB references like "contacts") — skip select validation, fall through to text
    validationFunctions = validationsPerField[validationType] || [];
} else {
    validationFunctions = validationsPerField[validationType] || [];
}
```
**Notes**:
- `multiSearchableSelect` skips `validateEmptyString` because its validator already handles the empty array case and the value is never a string.
- This closes the vulnerability for all select-like fields with static options in **one deployment** — no incremental config migration needed.
- **Covered field types in configs**: `select` (50+ fields), `searchableSelect` (contacts currency, contact type, etc.), `multiSearchableSelect` (contact tags, etc.).

**3C) Remove broken `validateEndDate`**
Delete the `validateEndDate` function. Replace the `end` entry — **also drop `validateDateIsCompleted`** (it expects 8-char strings but `InputDate` sends Date objects; enabling it would cause false failures for all end dates):
```typescript
end: [validateEmptyString, validateDate, validateDateIsAfterToday],
```

**Verify Phase 3:**
- Add integration-style unit tests in `packages/validation/src/__tests__/formSubmission.test.ts` that call the `validate()` function directly:
  - **Boolean path**: call `validate()` with a boolean field → `true`/`false` pass, `"yes"`/`0` fail
  - **Select with static options**: call `validate()` with `type: "select"`, `options: [{value:"USD",name:"USD"}]` → `"USD"` passes, `"FAKE"` fails
  - **searchableSelect with static options**: call `validate()` with `type: "searchableSelect"`, `options: [{value:"person",name:"person"}]` → `"person"` passes, `"invalid"` fails
  - **multiSearchableSelect with static options**: call `validate()` with `type: "multiSearchableSelect"`, `options: [{value:"lead",name:"lead"},{value:"customer",name:"customer"}]` → `["lead"]` passes, `["invalid"]` fails, `"lead"` (non-array) fails
  - **Select-like with string options (DB ref)**: call `validate()` with `type: "searchableSelect"`, `options: "contacts"` → falls through to text validation (no select rejection)
  - **Optional select empty**: optional field with empty string → passes (short-circuits before validators)
  - **End date**: call `validate()` with an `end` field → valid future date passes, no longer always fails
- Run: `npx vitest run packages/validation/src/__tests__/formSubmission.test.ts`
- All tests must pass before proceeding.

---

### Phase 4: Update types and thread `options`/`type` through `validations.ts` ✅ DONE

**4A) Update `FieldDef` type**
```typescript
type FieldDef = {
    name: string;
    validation: string;
    required?: boolean;
    type?: string;
    options?: Array<{ value: string; name: string }> | string;
};
```

**4B) Thread through top-level fields** (~line 313-324):
```typescript
acc[f.name] = {
    validation: f.validation,
    required: f.required !== false,
    options: f.options,
    type: f.type,
};
```

**4C) Thread through array section fields** (~line 238-248) — same change:
```typescript
acc[f.name] = {
    validation: f.validation,
    required: f.required !== false,
    options: f.options,
    type: f.type,
};
```
> **Review finding**: Missing path C was identified as a critical gap — select fields inside `arrayList`/`fieldList` sections would silently bypass validation without this.

**Verify Phase 4:**
- TypeScript compilation: `npx tsc --noEmit -p packages/validation/tsconfig.json` — must pass with no errors
- Add unit tests in `packages/validation/src/__tests__/validations.test.ts` that call the validation map builder and assert:
  - A top-level select field's map entry includes `options` and `type`
  - An array-section select field's map entry includes `options` and `type`
  - Non-select fields are unaffected (no `options`/`type` unless they have them)
- Run: `npx vitest run packages/validation/src/__tests__/validations.test.ts`
- All tests must pass before proceeding.

---

### Phase 5: Thread `options`/`type` in `BasicForm.tsx` ✅ DONE
In the frontend validation map construction (~line 153):
```typescript
newTempObj[item.name] = {
    validation: item.validation,
    required: item.required !== false,
    options: item.options,
    type: item.type,
};
```
> **Review finding**: Without this, ALL frontend form submissions bypass select validation entirely. The frontend builds its own `validationValues` map independently — server-side fixes alone are insufficient.

**Verify Phase 5:**
- TypeScript compilation: `npx tsc --noEmit -p apps/base-app/tsconfig.json` — must pass
- Manual verification: open a form with a select field in the browser, submit with a valid option → succeeds, tamper the value in devtools to an invalid option → frontend shows validation error
- Full test suite: `npx vitest run --filter validation` — all existing + new tests pass

---

### Phase 6: Config migration (NOT in this PR)
No config changes needed for the fix to take effect — checking `type` against `select`, `searchableSelect`, and `multiSearchableSelect` auto-protects all fields that already have static `options: [...]` in their configs. A follow-up can optionally migrate `validation: "text"` → `validation: "select"` for clarity.

### Scope note: select-like fields with string `options` (DB references)
When `options` is a string like `"contacts"` or `"plans"`, the valid values come from the database. Validating those requires a DB query, which is a separate concern handled by the existing `objectId` validation type. This plan only covers **static options arrays**. The Phase 3B code explicitly falls through to text validation for string options, regardless of whether the field type is `select`, `searchableSelect`, or `multiSearchableSelect`.

### Covered select-like field types
| Type | Value format | Validator | Example configs |
|------|-------------|-----------|-----------------|
| `select` | single string | `createSelectValidator` | deliverables status, checkout session fields |
| `searchableSelect` | single string | `createSelectValidator` | contacts currency (USD/ARS), contact type (person/org) |
| `multiSearchableSelect` | array of strings | `createMultiSelectValidator` | contact tags (lead/customer/vendor) |

---

## Review Findings Summary

Three specialized reviews were conducted: backend architecture, security audit, and codebase exploration. The findings below have been incorporated into the steps above.

### Critical (incorporated into plan)

| # | Finding | Source | Resolution |
|---|---------|--------|------------|
| 1 | **BasicForm.tsx bypass** — frontend builds its own validation map without `options`/`type`, so select validation never fires in forms | Backend Architect | Added Phase 5 |
| 2 | **arrayList/fieldList bypass** — array section validation map (~line 241 in `validations.ts`) has a separate code path that also omits `options`/`type` | Backend Architect | Added to Phase 4C |
| 3 | **Type coercion via `String(value)`** — `String(["USD"])` → `"USD"`, objects with `toString()` bypass whitelist | Security Auditor | Rewrote Phase 2 with strict type check + `Set` |
| 4 | **Check `type` not `validationType`** — checking `validationMeta.type === "select"` auto-protects all existing select fields without config migration | Security Auditor | Rewrote Phase 3B |
| 5 | **`const` re-assignment** — plan's original pseudo-code reassigned a `const`, which would fail at compile time | Backend Architect | Fixed in Phase 3B (uses `let`) |
| 6 | **`validateDateIsCompleted` format mismatch** — expects 8-char strings but `InputDate` sends Date objects; removing `validateEndDate` would activate it and cause false failures | Backend Architect | Dropped from `end` chain in Phase 3C |

### Medium (noted for awareness)

| # | Finding | Source | Notes |
|---|---------|--------|-------|
| 7 | **Missing explicit guard for select without options** — if a field has `type: "select"` but no `options` array (config typo), it falls through to text validation silently | Backend Architect | Acceptable: falls through to `validationsPerField[validationType]` which is safe. Could add a console warning in future. |
| 8 | **Multi-config single-model migration risk** — configs sharing a DB collection may have different option sets for the same field | Backend Architect | Not a bug — each config validates independently. Document for whoever does the optional `validation: "select"` migration. |
| 9 | **Tenant isolation with null industry** — `getConfigByCategory(null)` returns a fallback config; if fallback has more permissive options, could be exploitable | Security Auditor | Pre-existing concern, not introduced by this plan. Worth verifying separately. |

### Low / Informational

| # | Finding | Source | Notes |
|---|---------|--------|-------|
| 10 | **Boolean edge cases** — HTML checkboxes may send `"on"`, `0`/`1` not handled | All three | Intentional: our Toggle/checkbox components send `true`/`false`. Document the decision. |
| 11 | **MultiSelect fields** — `type: "multiSearchableSelect"` exists in configs, may need separate handling | Explorer | **Now in scope** — added `createMultiSelectValidator` in Phase 2B, handled in Phase 3B. Covers static options (e.g., contact tags); DB ref options still fall through to text validation. |
| 12 | **Redundant XSS on whitelisted fields** — `validateAmpleText` not needed when checking against whitelist | Security Auditor | Correctly omitted from select chain. Whitelist is strictly stronger than XSS blocklist. |
| 13 | **Server-side enforcement confirmed** — `create/route.ts:138`, `update/route.ts:131`, `bulkUpdate/route.ts:69` all call validation before DB writes | Security Auditor | Positive finding — no bypass path. |
| 14 | **Race conditions** — configs are static JS modules loaded at build time, immutable at runtime | Security Auditor | No risk in this architecture. |
| 15 | **Error message enumeration** — generic "Invalid option selected" does not reveal valid options | Security Auditor | Correct as designed. |

---

## Final Verification Checklist

Each phase has its own verification criteria above. After all phases are complete, run this final checklist:

1. **Full test suite**: `npx vitest run --filter validation` — all existing + new tests pass
2. **TypeScript compilation**: `npx tsc --noEmit -p packages/validation/tsconfig.json` — no errors
3. **App compilation**: `npx tsc --noEmit -p apps/base-app/tsconfig.json` — no errors
4. **Manual API test (select)**: submit a form with a select field, then try an invalid value via direct API call → server rejects with `{ err: true, message: "Invalid option selected" }`
5. **Manual API test (searchableSelect)**: submit a contacts form with currency field, try invalid currency via API → rejected
6. **Manual API test (multiSearchableSelect)**: submit a contacts form with tags field, try invalid tag in array via API → rejected
7. **Manual frontend test**: open a form with a select field in the browser, tamper value in devtools → frontend shows validation error before submission
8. **Regression check**: submit a form with a boolean toggle → still works correctly
9. **Regression check**: submit a form with an end date → no longer always fails
10. **Regression check**: searchableSelect with DB ref options (e.g., applied_plans → plans) → still works (falls through to text validation)

### Test files created during this plan
| Phase | Test file | What it covers |
|-------|-----------|----------------|
| 1 | `packages/validation/src/__tests__/validateBoolean.test.ts` | `validateBoolean` pure function |
| 2 | `packages/validation/src/__tests__/createSelectValidator.test.ts` | `createSelectValidator` + `createMultiSelectValidator` pure functions + security cases |
| 3 | `packages/validation/src/__tests__/formSubmission.test.ts` | `validate()` integration: boolean, select, searchableSelect, multiSearchableSelect, end date paths |
| 4 | `packages/validation/src/__tests__/validations.test.ts` | Validation map builder: `options`/`type` threading |
