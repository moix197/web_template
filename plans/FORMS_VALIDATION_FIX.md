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

### Step 1: Add `validateBoolean` in `formTyping.ts`
```typescript
export function validateBoolean(value: any) {
    if (value === true || value === false) return { err: false };
    if (value === "true" || value === "false") return { err: false };
    return { err: true, message: "Value must be true or false" };
}
```

### Step 2: Add `createSelectValidator` in `formTyping.ts`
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
**Security notes**:
- Rejecting non-strings prevents type coercion attacks: `String(["USD"])` → `"USD"`, objects with `toString()`, etc.
- `Set.has()` avoids prototype pollution risk vs `Array.includes()`.
- Generic error message avoids option value enumeration.

### Step 3: Fix `boolean` entry in `validationsPerField` (`formSubmission.ts`)
Change from:
```typescript
boolean: [validateEmptyString],
```
To:
```typescript
boolean: [validateBoolean],
```
Note: remove `validateEmptyString` since `validateBoolean` already rejects empty strings (typeof "" !== "boolean").

### Step 4: Handle `select` dynamically in `validate()` (`formSubmission.ts`)
**Critical design change**: Check `validationMeta.type === "select"` (not `validationType === "select"`) so ALL existing select fields with static options are auto-protected without requiring config migration.

Change `const` to `let` for `validationFunctions` and add the dynamic check **before** the static `validationsPerField` lookup:
```typescript
let validationFunctions: Function[];

if (validationMeta.type === "select" && Array.isArray(validationMeta.options)) {
    // Static options — validate against whitelist
    const selectValidator = createSelectValidator(validationMeta.options);
    validationFunctions = [validateEmptyString, selectValidator];
} else if (validationMeta.type === "select" && !Array.isArray(validationMeta.options)) {
    // String options (DB references like "contacts") — skip select validation, fall through to text
    validationFunctions = validationsPerField[validationType] || [];
} else {
    validationFunctions = validationsPerField[validationType] || [];
}
```
This closes the vulnerability for all select fields with static options in **one deployment** — no incremental config migration needed.

### Step 5: Remove broken `validateEndDate` (`formSubmission.ts`)
Delete the `validateEndDate` function. Replace the `end` entry — **also drop `validateDateIsCompleted`** (it expects 8-char strings but `InputDate` sends Date objects; enabling it would cause false failures for all end dates):
```typescript
end: [validateEmptyString, validateDate, validateDateIsAfterToday],
```

### Step 6: Update `FieldDef` type in `validations.ts`
```typescript
type FieldDef = {
    name: string;
    validation: string;
    required?: boolean;
    type?: string;
    options?: Array<{ value: string; name: string }> | string;
};
```

### Step 7: Thread `options`/`type` through validation map in `validations.ts`
**Must update BOTH code paths:**

**A) Top-level fields** (~line 313-324):
```typescript
acc[f.name] = {
    validation: f.validation,
    required: f.required !== false,
    options: f.options,
    type: f.type,
};
```

**B) Array section fields** (~line 238-248) — same change:
```typescript
acc[f.name] = {
    validation: f.validation,
    required: f.required !== false,
    options: f.options,
    type: f.type,
};
```
> **Review finding**: Missing path B was identified as a critical gap — select fields inside `arrayList`/`fieldList` sections would silently bypass validation without this.

### Step 8: Thread `options`/`type` in `BasicForm.tsx`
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

### Step 9: Config migration (NOT in this PR)
No config changes needed for the fix to take effect — checking `type === "select"` auto-protects all fields that already have `type: "select"` and `options: [...]` in their configs (~30 config files, ~50+ select fields). A follow-up can optionally migrate `validation: "text"` → `validation: "select"` for clarity.

### Scope note: `searchableSelect` with string `options` (DB references)
When `options` is a string like `"contacts"`, the valid values come from the database. Validating those requires a DB query, which is a separate concern handled by the existing `objectId` validation type. This plan only covers static options arrays. The Step 4 code explicitly falls through to text validation for string options.

---

## Review Findings Summary

Three specialized reviews were conducted: backend architecture, security audit, and codebase exploration. The findings below have been incorporated into the steps above.

### Critical (incorporated into plan)

| # | Finding | Source | Resolution |
|---|---------|--------|------------|
| 1 | **BasicForm.tsx bypass** — frontend builds its own validation map without `options`/`type`, so select validation never fires in forms | Backend Architect | Added Step 8 |
| 2 | **arrayList/fieldList bypass** — array section validation map (~line 241 in `validations.ts`) has a separate code path that also omits `options`/`type` | Backend Architect | Added to Step 7B |
| 3 | **Type coercion via `String(value)`** — `String(["USD"])` → `"USD"`, objects with `toString()` bypass whitelist | Security Auditor | Rewrote Step 2 with strict type check + `Set` |
| 4 | **Check `type` not `validationType`** — checking `validationMeta.type === "select"` auto-protects all existing select fields without config migration | Security Auditor | Rewrote Step 4 |
| 5 | **`const` re-assignment** — plan's original pseudo-code reassigned a `const`, which would fail at compile time | Backend Architect | Fixed in Step 4 (uses `let`) |
| 6 | **`validateDateIsCompleted` format mismatch** — expects 8-char strings but `InputDate` sends Date objects; removing `validateEndDate` would activate it and cause false failures | Backend Architect | Dropped from `end` chain in Step 5 |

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
| 11 | **MultiSelect fields** — `type: "multiSearchableSelect"` exists in configs, may need separate handling | Explorer | Out of scope — these use string options (DB refs) and `objectId` validation. |
| 12 | **Redundant XSS on whitelisted fields** — `validateAmpleText` not needed when checking against whitelist | Security Auditor | Correctly omitted from select chain. Whitelist is strictly stronger than XSS blocklist. |
| 13 | **Server-side enforcement confirmed** — `create/route.ts:138`, `update/route.ts:131`, `bulkUpdate/route.ts:69` all call validation before DB writes | Security Auditor | Positive finding — no bypass path. |
| 14 | **Race conditions** — configs are static JS modules loaded at build time, immutable at runtime | Security Auditor | No risk in this architecture. |
| 15 | **Error message enumeration** — generic "Invalid option selected" does not reveal valid options | Security Auditor | Correct as designed. |

---

## Verification
1. Run existing tests: `npx vitest run --filter validation`
2. Add test cases in `packages/validation/src/__tests__/`:
   - **Boolean**: `true`, `false`, `"true"`, `"false"` pass; `"yes"`, `0`, `1`, `""`, `null`, `undefined` fail
   - **Select (valid)**: value in options passes
   - **Select (invalid)**: value not in options fails with generic message
   - **Select (type attacks)**: `["USD"]`, `{toString:()=>"USD"}`, `null`, `undefined`, `0` all rejected as non-strings
   - **Select (string options)**: field with `options: "contacts"` falls through to text validation (not treated as select)
   - **Select (optional empty)**: optional select with empty value passes (short-circuit before validators)
   - **Select (case sensitivity)**: `"usd"` rejected when only `"USD"` is allowed (strict match)
   - **End date**: verify it no longer always fails
3. Manual: submit form with select field, try invalid value via API — should be rejected
4. Verify BasicForm frontend validation rejects invalid select values
