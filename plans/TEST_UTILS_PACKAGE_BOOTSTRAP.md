# @moix197/test-utils Package Bootstrap - Implementation Tracker

## Overview

Create a shared `@moix197/test-utils` package to house reusable testing infrastructure — DB harness, fixture factories, DI mock builders, PayPal fixture loader, and status transition helpers. This is the foundation that TEST_PAYMENT_WEBHOOK_FIXTURES.md and TEST_PAYMENT_INTEGRATION.md both depend on.

**Why a package:** Per CLAUDE.md, shared packages are the primary abstraction layer of the platform. Test infrastructure is no exception — the moment two packages duplicate a fixture or harness helper, the code belongs here.

---

## IMPORTANT: Dependency Direction Rules

- `@moix197/test-utils` must **never** be imported from production code. Add it as a `devDependency` in every consumer package.
- The package must **not** import from `apps/base-app/`. Dependency direction is: apps consume packages, packages do not consume apps.
- Model types live in `apps/base-app/src/data/models/`, so fixture factories define their own local interfaces that mirror the model shape. Import runtime enum values from `@moix197/helpers` (`statusTypes.ts`) so status strings never drift from the real enums.
- If a test needs the full Mongoose document type, cast at the call site using the app's model type — don't pull the type into `test-utils`.

---

## IMPORTANT: What Belongs Here vs In Each Package

**Belongs in `@moix197/test-utils`:**

- Anything reusable across 2+ packages or across unit and integration tests
- DB harness setup/teardown
- Fixture factories for core entities (tenant, userTenant, user, plan, invoice, transaction, subscription)
- Scenario builders that compose factories (e.g. `seedActiveTenantWithOwner`)
- DI mock builders for `@moix197/db` functions
- PayPal fixture loader + recorded payload files
- Status transition assertion helpers
- Shared test constants (stable test IDs, timestamps)

**Stays in each package's `__tests__/`:**

- The tests themselves
- Package-specific fixtures used in exactly one place
- Package-specific mocks that don't generalize

**Rule of thumb:** don't front-load the abstraction. Leave things local until a second test copies them, then promote.

---

## IMPORTANT: Export Strategy

Export via subpaths, not a single barrel:

- `@moix197/test-utils/db` — harness helpers
- `@moix197/test-utils/fixtures` — factories + scenario builders
- `@moix197/test-utils/mocks` — DI mock builders
- `@moix197/test-utils/paypal` — fixture loader + recorded payloads
- `@moix197/test-utils/status` — transition map helpers

This keeps imports self-documenting and prevents accidental pulls of test-only code into bundles.

---

## Phase 1: Package Scaffolding

**Status:** NOT STARTED

**Tasks:**

- [ ] Create `packages/test-utils/` with `package.json`, `tsconfig.json`, `src/index.ts`
- [ ] Set `"private": true` and add to the workspace
- [ ] Configure subpath exports in `package.json` (`./db`, `./fixtures`, `./mocks`, `./paypal`, `./status`)
- [ ] Add `mongodb-memory-server` as a regular dependency (consumers get it transitively)
- [ ] Add `vitest`, `mongoose`, `@moix197/helpers` as dependencies
- [ ] Match existing package conventions (check `@moix197/helpers` for reference structure)

**Verification:**

- [ ] `pnpm install` succeeds
- [ ] Package is resolvable via `@moix197/test-utils` from another package
- [ ] Subpath imports work from a scratch consumer

---

## Phase 2: DB Harness

**Status:** NOT STARTED

**Tasks:**

- [ ] `src/db/setupTestDb.ts` — exports `setupTestDb()` that boots `MongoMemoryServer`, connects mongoose, returns a handle
- [ ] `src/db/teardownTestDb.ts` — exports `teardownTestDb(handle)` that disconnects mongoose and stops the server
- [ ] `src/db/clearCollections.ts` — exports `clearCollections()` helper for between-test cleanup
- [ ] Handle Windows Defender first-run slowness gracefully (document in README, not code)
- [ ] Smoke test that boots the harness, writes a doc, reads it back, tears down

**Verification:**

- [ ] Harness works on Windows without Docker or a local Mongo install
- [ ] Startup time is acceptable after first-run binary download (~1s)
- [ ] Teardown leaks zero processes

---

## Phase 3: Fixture Factories

**Status:** NOT STARTED

**Target entities for this phase (minimum viable set):**

- [ ] `makeTenant(overrides?)` — returns a valid tenant with `status: "active"`, industry, slug
- [ ] `makeUserTenant(overrides?)` — requires `tenantId`, returns a valid membership
- [ ] `makeUser(overrides?)` — returns a valid system user
- [ ] `makePlan(overrides?)` — returns a valid plan scoped to a tenant
- [ ] `makeInvoice(overrides?)` — returns a valid invoice with `status: "pending"`
- [ ] `makeTransaction(overrides?)` — returns a valid transaction
- [ ] `makeSubscription(overrides?)` — returns a valid subscription

**Rules:**

- Each factory returns a plain object matching the model shape (locally typed)
- Status values come from `@moix197/helpers` imports, never hardcoded strings
- Every factory includes `tenantId` by default (CLAUDE.md invariant)
- Factories accept a `Partial<T>` override argument and deep-merge it
- Each factory has a smoke test asserting the default output passes `validateValuesFromDataModelAndReturnOnlyValidOnes` (if feasible without importing from the app — otherwise just shape-check)

**Verification:**

- [ ] Every factory produces a non-throwing, tenant-scoped default object
- [ ] Overrides correctly replace default values
- [ ] No factory hardcodes a status string — all come from `@moix197/helpers`

---

## Phase 4: Scenario Builders

**Status:** NOT STARTED

**Tasks:**

- [ ] `seedActiveTenantWithOwner()` — creates a tenant + userTenant with owner role, returns both IDs
- [ ] `seedTenantWithActivePlan()` — creates tenant + plan + active subscription
- [ ] `seedTenantWithPendingInvoice()` — creates tenant + pending invoice ready for capture
- [ ] Each builder takes an optional DB handle; if none provided, returns the raw objects without writing

**Rules:**

- Scenario builders compose factories — never reimplement factory logic
- Builders are the primary entry point for integration tests; factories are the primary entry point for unit tests

**Verification:**

- [ ] Each scenario builder produces state that passes through real lifecycle hooks without errors

---

## Phase 5: DI Mock Builders

**Status:** NOT STARTED

**Tasks:**

- [ ] `makeDbMocks()` — returns typed `vi.fn()` wrappers for `getDataFromDb`, `addItemToDb`, `updateItemFromDb`, `deleteItemFromDb`
- [ ] Each mock should accept an optional default return value
- [ ] Include a `resetDbMocks(mocks)` helper for `beforeEach`

**Verification:**

- [ ] Existing packages/payments tests can be migrated to use `makeDbMocks()` without behavior change

---

## Phase 6: PayPal Fixture Loader

**Status:** NOT STARTED

**Tasks:**

- [ ] Create `src/paypal/fixtures/` directory (payloads themselves captured in TEST_PAYMENT_WEBHOOK_FIXTURES.md Phase 1)
- [ ] `loadPaypalFixture(name: string)` — reads a JSON file from the fixtures directory and returns the parsed payload
- [ ] `listPaypalFixtures()` — returns an array of available fixture names (useful for "test every fixture" loops)
- [ ] Document the expected fixture shape in the README

**Verification:**

- [ ] Loader throws a clear error when a fixture name doesn't exist
- [ ] Loader returns a typed payload (use `unknown` + a narrowing helper rather than lying about the type)

---

## Phase 7: Status Transition Helpers

**Status:** NOT STARTED

**Tasks:**

- [ ] `src/status/transitionMaps.ts` — explicit transition maps for `LifecycleStatus`, `PaymentStatus`, `RequestStatus`, `MembershipStatus`, `ConnectionStatus`
- [ ] `canTransition(from, to, type)` — pure function returning boolean
- [ ] `expectTransition(from, to).toBeAllowed()` / `.toBeRejected()` — Vitest assertion helpers
- [ ] Unit tests for each transition map

**Note:** These maps may later be consumed by production code (e.g. a wrapper around `updateItemFromDb` that validates transitions). For now they are test-only. If promoted to production, move them to `@moix197/helpers`.

**Verification:**

- [ ] Every status enum from `statusTypes.ts` has a complete transition map
- [ ] Illegal transitions are caught by `canTransition`

---

## Phase 8: README

**Status:** NOT STARTED

**Tasks:**

- [ ] Write `packages/test-utils/README.md` covering:
  - Purpose and scope
  - When to add things here vs keep them local
  - Dependency direction rules
  - Export subpaths and what each contains
  - Quickstart: "how to write a unit test using test-utils"
  - Quickstart: "how to write an integration test using test-utils"
  - Contribution rule: promote to test-utils only on the second duplication

**Verification:**

- [ ] Another developer could onboard to the testing stack from the README alone

---

## Phase 9: Consumer Migration (Optional, Low Priority)

**Status:** NOT STARTED

**Tasks:**

- [ ] Migrate one existing test file in `packages/payments/` to use `makeDbMocks()` as a proof of concept
- [ ] Document any friction points in the README

**Verification:**

- [ ] Migrated test passes with identical behavior
- [ ] Migration reduced code duplication

---

## Done When

- [ ] All phases 1-8 complete
- [ ] Package is importable via subpaths from another package
- [ ] TEST_PAYMENT_WEBHOOK_FIXTURES.md and TEST_PAYMENT_INTEGRATION.md can proceed without further scaffolding
- [ ] README documents the contribution pattern
