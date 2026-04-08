# TESTING IMPLEMENTATION PLAN

## Status: ✅ COMPLETE (as of 2026-04-08)

All phases implemented. Vitest is installed, per-package configs exist, scripts wired up, and tests are written for helpers, validation, and payments packages. Several tests beyond the original scope were also added (see notes per phase).

The only item from the original plan not implemented is the root `vitest.config.ts` — turned out to be unnecessary since each package has its own config and `turbo run test` orchestrates them.

---

## Context
The codebase has **zero test infrastructure** - no test runner, no test files, no testing dependencies. However, Turborepo already defines a `test` pipeline in `turbo.json` (with `coverage/**` output), and CI has a test step (currently `continue-on-error: true`). The system is full of pure, testable functions across helpers, validation, and payments packages - ideal starting points that need no mocking.

**Goal:** Set up Vitest, write tests for the 3 most critical packages (helpers, validation, payments), and have `turbo run test` working end-to-end.

**Why Vitest over Jest:** Native ESM support (monorepo uses ES modules), Jest-compatible API, significantly faster, better TypeScript support, works perfectly with Turborepo.

---

## Phase 1: Infrastructure Setup ✅ DONE (except 1.2)

### 1.1 ✅ Install dependencies (root level)
```
npm install -D vitest @vitest/coverage-v8
```

### 1.2 ⏭️ SKIPPED — root `vitest.config.ts`
Not needed: each package has its own config, Turborepo orchestrates the runs.

### 1.3 ✅ Create per-package vitest configs
- `packages/helpers/vitest.config.ts`
- `packages/validation/vitest.config.ts`
- `packages/payments/vitest.config.ts`

### 1.4 ✅ Update package.json test scripts
- Root: `"test": "vitest run"`
- Each testable package: `"test": "vitest run"`

### 1.5 ✅ Verify turbo pipeline
- `turbo run test` discovers and runs all package tests

**Files to create:**
- `vitest.config.ts` (root)
- `packages/helpers/vitest.config.ts`
- `packages/validation/vitest.config.ts`
- `packages/payments/vitest.config.ts`

**Files to modify:**
- `package.json` (root) - add devDependencies + scripts
- `packages/helpers/package.json` - update test script
- `packages/validation/package.json` - update test script
- `packages/payments/package.json` - update test script

---

## Phase 2: Helpers Package Tests ✅ DONE (+ extras)

Bonus: `aiEmailTypes.test.ts` added beyond the original plan.

**Source:** `packages/helpers/src/utils.ts`

### 2.1 ✅ `packages/helpers/src/__tests__/utils.test.ts`

**`getByPath`** - Critical for config-driven field access:
- Simple paths: `"user.email"` → correct value
- Wildcard arrays: `"items.*.name"` → flattened array
- Missing/null paths → `undefined`
- Empty string path → `undefined`

**`setNestedValue`** - Data integrity:
- Creates intermediate objects: `({}, "a.b.c", 1)` → `{a:{b:{c:1}}}`
- Overwrites existing values
- Handles edge cases (null target)

**`flattenUpdateObject`** - MongoDB `$set` compatibility:
- Nested → dot notation: `{user:{email:"x"}}` → `{"user.email":"x"}`
- Preserves Dates and arrays as-is
- Empty/null objects

**`interpolateString`** - Template strings (hooks, emails, notifications):
- `"Hello {name}"` + `{name:"Alice"}` → `"Hello Alice"`
- Missing fields stay as `{missing}`
- Nested paths in templates

**`slugify`** - URL generation:
- `"Hello World"` → `"hello-world"`
- Special characters, multiple spaces, leading/trailing dashes

### 2.2 ✅ `packages/helpers/src/__tests__/encryption.test.ts`

**`encryptCredentials` / `decryptCredentials`** - Security critical:
- Round-trip: encrypt → decrypt → original
- Different tenantIds → different ciphertexts (tenant isolation)
- Different master keys can't cross-decrypt
- Corrupted data → graceful failure (`{}`)

**`generateInviteToken` / `hashToken` / `timingSafeEqual`**:
- Unique token generation
- Deterministic hashing
- Timing-safe comparison (equal/unequal/different lengths)

### 2.3 ✅ `packages/helpers/src/__tests__/visibilityQueries.test.ts`

**`buildVisibilityRulesQuery`** (pure query builder, no DB):
- Tenant owner → empty query `{}` (sees everything)
- Private visibility → `$or` with creator/owner/assignees
- Public visibility → simplified query

**`canUserAccessItem`**:
- Creator accessing private → true
- Non-creator, non-assignee private → false
- Tenant owner → always true

---

## Phase 3: Validation Package Tests ✅ DONE (+ extras)

Bonus: `createSelectValidator.test.ts` and `validateBoolean.test.ts` added beyond the original plan.

**Source:** `packages/validation/src/utils/formTyping.ts`, `formSubmission.ts`

### 3.1 ✅ `packages/validation/src/__tests__/validators.test.ts`

**`validateSafeObject`** - HIGHEST SECURITY PRIORITY:
- MongoDB `$` operators: `{$ne: 1}` → `{err: true}`
- Prototype pollution: `{__proto__: {}}` → `{err: true}`
- `constructor` key → `{err: true}`
- Valid nested objects → `{err: false}`
- Excessive depth/size → `{err: true}`

**`validateNumbers`**: valid numbers, invalid strings, empty
**`validateEmail`**: valid formats, missing @, missing domain
**`validateDate`**: Date objects, date strings, invalid strings
**`validateObjectId`**: valid 24-char hex, invalid length/chars

### 3.2 ✅ `packages/validation/src/__tests__/formSubmission.test.ts`

**`validateValuesFromDataModelAndReturnOnlyValidOnes`**:
- Valid data → returns validated subset
- Extra fields stripped (whitelist enforcement)
- Fields without rules → rejected (fail-closed)
- Nested dot-notation fields → validated correctly
- Optional fields (`required: false`) with empty → pass
- Date string → Date object conversion

---

## Phase 4: Payments Package Tests ✅ DONE (+ extras)

Bonus: `subscription.test.ts` and `webhook.test.ts` added beyond the original plan.

**Source:** `packages/payments/src/helpers/periods.ts`, `proration.ts`

### 4.1 ✅ `packages/payments/src/__tests__/periods.test.ts`

**`calculatePeriodEnd`**:
- Monthly: Jan 15 + 1 month → Feb 15
- Weekly: + 7 days
- Yearly: + 1 year
- Leap year edge case

**`calculateDaysBetween`**:
- Normal ranges, same day = 0, cross-month

### 4.2 ✅ `packages/payments/src/__tests__/proration.test.ts`

**`calculateProratedCharge`**:
- Upgrade: $10→$50, 25/30 days → ~$33.33
- Full period → full difference
- Zero days → $0
- Decimal precision → 2 decimal places

**`shouldProrate`**:
- Upgrade (new > old) → true
- Downgrade (new < old) → false
- Same price → false

---

## Phase 5: Verify End-to-End ✅ DONE

1. `npm install` from root
2. `turbo run test` - all tests pass across 3 packages
3. `turbo run test -- --coverage` - coverage report in `coverage/`
4. Each package runs independently: `cd packages/helpers && npm test`
5. CI picks up tests automatically (existing workflow step)

---

## Summary of Files

| Type | File | Package |
|------|------|---------|
| Config | `vitest.config.ts` (root) | root |
| Config | `packages/helpers/vitest.config.ts` | helpers |
| Config | `packages/validation/vitest.config.ts` | validation |
| Config | `packages/payments/vitest.config.ts` | payments |
| Test | `packages/helpers/src/__tests__/utils.test.ts` | helpers |
| Test | `packages/helpers/src/__tests__/encryption.test.ts` | helpers |
| Test | `packages/helpers/src/__tests__/visibilityQueries.test.ts` | helpers |
| Test | `packages/validation/src/__tests__/validators.test.ts` | validation |
| Test | `packages/validation/src/__tests__/formSubmission.test.ts` | validation |
| Test | `packages/payments/src/__tests__/periods.test.ts` | payments |
| Test | `packages/payments/src/__tests__/proration.test.ts` | payments |
| Modified | `package.json` (root) | root |
| Modified | `packages/helpers/package.json` | helpers |
| Modified | `packages/validation/package.json` | validation |
| Modified | `packages/payments/package.json` | payments |
