# @moix197/test-utils

Domain-agnostic testing infrastructure shared across every package in the
monorepo. The DB harness, cross-cutting fixture factories, DI mock builders,
and generic IO/scenario primitives that every consumer needs but no single
consumer should own.

This package is **devDependency-only**. It must never be imported from
production code, and it must never import from `apps/`.

---

## The Agnosticism Test (contribution rule)

Before adding anything here, ask:

> **"Would this still make sense if the payments package did not exist?"**

Apply the same question to every other domain (ai-email, email-integrations,
queue, server-helpers). **If the item only makes sense for one domain, it
does not belong here** — it belongs in that domain's own
`packages/<pkg>/testing.ts` subpath export.

Concretely, anything named `makeInvoice`, `makeTransaction`, `makePlan`,
`makeDraft`, `makeEmail`, `loadPaypalFixture`, or any other domain entity
**must be rejected at review time**. There is a grep check enforcing this:

```bash
grep -ri "invoice\|transaction\|subscription\|paypal\|stripe\|draft\|email\|oauth\|calendar" packages/test-utils/src/
```

Expected result: zero hits.

**Rule of thumb:** Don't front-load the abstraction. Leave new helpers local
to a single test file until a *second* test copies them, then promote — and
only if the promoted item still passes the agnosticism test above.

---

## What belongs here vs. in each package

**Belongs in `@moix197/test-utils`:**

- DB harness setup/teardown/clear
- `verifyCompoundIndex` (platform invariant: every model needs `tenantId`
  compound indexes)
- Cross-cutting factories: `makeTenant`, `makeUserTenant` only
- Generic scenario primitives: `seedTwoIsolatedTenants`, higher-order
  `seedInTwoTenants(makeFn)`
- DI mock builders for CRUD functions (domain-agnostic, no `@moix197/db` import)
- Mock call-inspection helpers (`getLastCallArg`, `expectCalledWith`)
- `expectIdempotent` — generic, applies to any replay/retry pattern
- Generic IO primitive: `loadJsonFixture(dir, name)`

**Stays in each package's `testing.ts` subpath or `__tests__/`:**

- Domain factories (invoice, transaction, draft, job, calendar event, etc.)
- Domain scenario builders (`seedTenantWithActivePlan`, etc.)
- Provider-specific fixture loaders (PayPal, Stripe, Google Calendar, …)
- Package-specific mocks that don't generalize
- The tests themselves

---

## Dependency direction rules

- `@moix197/test-utils` is added to other packages as a `devDependency`. It
  must never appear in `dependencies`. The grep check above is the backstop.
- The package must **never** import from `apps/base-app/`. Apps consume
  packages — packages do not consume apps.
- Model types live in `apps/base-app/src/data/models/`, so the cross-cutting
  factories (`makeTenant`, `makeUserTenant`) define their own **minimal**
  local interfaces — IDs + `tenantId` + status only. Do NOT mirror every
  field of the real Mongoose model; that is how types drift.
- Status values come from `@moix197/helpers` (`statusTypes.ts`) so test
  fixtures never diverge from production enums.
- If a test needs the full Mongoose document type, **cast at the call site**
  using the app's model type — don't pull the type into `test-utils`.

### Drift risk warning

The local `TestTenant` / `TestUserTenant` interfaces are intentionally
minimal. If a test needs a field they don't expose (e.g. `industry.config`,
`features`, `subscription`), cast at the call site:

```ts
import type { Tenant } from "@/data/models/Tenant"; // from apps/base-app
const t = makeTenant() as unknown as Tenant;
```

Do not grow these interfaces to chase the real models. That defeats the
purpose of the minimal-interface guardrail.

---

## Export subpaths

Imports go through subpaths, not a single barrel:

| Subpath                          | What it contains                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------- |
| `@moix197/test-utils/db`         | `setupTestDb`, `teardownTestDb`, `clearCollections`, `verifyCompoundIndex`                  |
| `@moix197/test-utils/fixtures`   | `makeTenant`, `makeUserTenant`, `makePlan`, `makeInvoice`, `makeTransaction`, `makeSubscription`, `seedTwoIsolatedTenants`, `seedInTwoTenants`, `deepMerge`   |
| `@moix197/test-utils/mocks`      | `makeDbMocks`, `resetDbMocks`, `getLastCallArg`, `expectCalledWith`, `expectIdempotent`     |
| `@moix197/test-utils/io`         | `loadJsonFixture`                                                                           |

There is no `./paypal` and no `./status` subpath. Provider-specific loaders
and status-transition helpers stay in their owning packages.

---

## Quickstart: writing a unit test

The DI mock pattern lets a unit test exercise business logic without ever
touching Mongo or mongoose.

```ts
import { describe, it, expect, beforeEach } from "vitest";
import { makeDbMocks, resetDbMocks } from "@moix197/test-utils/mocks";
import { makeTenant, makeUserTenant } from "@moix197/test-utils/fixtures";
import { processSomething } from "../processSomething";

describe("processSomething", () => {
    const mocks = makeDbMocks();
    beforeEach(() => resetDbMocks(mocks));

    it("inserts a record scoped to the tenant", async () => {
        const tenant = makeTenant();
        const userTenant = makeUserTenant({ tenantId: tenant._id });

        mocks.getDataFromDb.mockResolvedValue(null); // not-found path

        await processSomething(
            { foo: "bar" },
            { db: mocks, userTenant },
        );

        expect(mocks.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ tenantId: tenant._id }),
            }),
        );
    });
});
```

For idempotency tests (webhook replay, queue retry, etc.):

```ts
import { expectIdempotent } from "@moix197/test-utils/mocks";

await expectIdempotent(
    (event) => handleWebhook(event, { db: mocks }),
    webhookEvent,
    { writeMocks: [mocks.addItemToDb] },
);
```

---

## Quickstart: writing an integration test

When you need to exercise real mongoose models, indexes, or aggregations,
boot the in-memory harness instead of mocking.

```ts
import { beforeAll, afterAll, afterEach, describe, it, expect } from "vitest";
import {
    setupTestDb,
    teardownTestDb,
    clearCollections,
    verifyCompoundIndex,
    type TestDbHandle,
} from "@moix197/test-utils/db";
import { seedTwoIsolatedTenants } from "@moix197/test-utils/fixtures";
import { TenantModel } from "@/data/models/Tenant"; // from apps/base-app

describe("Tenant model integration", () => {
    let db: TestDbHandle;

    beforeAll(async () => {
        db = await setupTestDb();
    });

    afterEach(async () => {
        await clearCollections();
    });

    afterAll(async () => {
        await teardownTestDb(db);
    });

    it("has the required tenantId compound index", async () => {
        await TenantModel.init();
        await verifyCompoundIndex(TenantModel, ["tenantId", "slug"]);
    });

    it("isolates queries between two tenants", async () => {
        const { tenantA, tenantB } = seedTwoIsolatedTenants();
        // ... insert + query, assert no cross-tenant leakage
    });
});
```

### IMPORTANT — Timer cleanup order

If a test uses `vi.useFakeTimers()`, it **MUST** call `vi.useRealTimers()`
**before** `teardownTestDb()`. `mongodb-memory-server` shutdown relies on
real timers internally; tearing down with fake timers still installed
causes the teardown to hang until the Vitest hook timeout fires and
leaks the Mongo child process.

Canonical pattern:

```ts
afterEach(() => {
    vi.useRealTimers(); // belt-and-suspenders
});

afterAll(async () => {
    vi.useRealTimers();
    await teardownTestDb(db);
});
```

---

## `mongodb-memory-server` notes

### Cold-start cost

The first time the harness runs on a machine, `mongodb-memory-server`
downloads the Mongo binary (~600 MB for Mongo 7.x) and Windows Defender
scans it. The first run can take 30–60s; subsequent runs are ~1s. The
package's `vitest.config.ts` sets a 60s `hookTimeout` for this reason —
do not reduce it without confirming the cache is warm.

### Pinned mongod version

`setupTestDb()` pins the mongod binary to **7.0.24**
(`MongoMemoryServer.create({ binary: { version: "7.0.24" } })`).
`mongodb-memory-server` 12 (needed for MongoDB driver 7) defaults to 8.x;
the pin keeps every suite on production's 7.0 server line
(`mongo:7.0` in `docker-compose.override.yml`) and reuses the cached binary.

### One download per run

`src/db/globalSetup.ts` fetches the binary before any vitest worker starts.
List it as `globalSetup` in every vitest config whose tests call
`setupTestDb()`: without a cached binary, parallel test files would each
download it and one fails renaming the archive (`ENOENT ... .downloading`).

### CI cache

The downloaded binary lives at `~/.cache/mongodb-binaries/` on Linux/macOS
and `%LOCALAPPDATA%/MongoDB-Memory-Server/` on Windows. CI must cache that
directory between runs or every job will redownload it. Example for GitHub
Actions:

```yaml
- uses: actions/cache@v4
  with:
      path: ~/.cache/mongodb-binaries
      key: ${{ runner.os }}-mongodb-binaries-7.x
```

---

## Enforcement

The devDependency-only rule, the no-domain-leakage rule, and the
no-imports-from-apps rule are all conventions enforced by code review.
There is no automated check beyond the agnosticism grep at the top of
this README. Reviewers: if you see one of these violated in a PR,
block the PR and ask for a relocation.

---

## API / Available Methods & Components

### `@moix197/test-utils/db`

| Export                | Kind     | Purpose                                                                                          |
| --------------------- | -------- | ------------------------------------------------------------------------------------------------ |
| `setupTestDb()`       | function | Boots `MongoMemoryServer`, connects mongoose, returns a `TestDbHandle`. `{ transactions: true }`: a one-member replica set. |
| `teardownTestDb(h)`   | function | Disconnects mongoose and stops the in-memory server. Must run with real timers installed.       |
| `clearCollections()`  | function | `deleteMany({})` across every collection. Keeps indexes intact.                                  |
| `verifyCompoundIndex` | function | Asserts a model has a compound index over the given ordered field list.                         |
| `TestDbHandle`        | type     | The handle returned by `setupTestDb`.                                                            |

### `@moix197/test-utils/fixtures`

| Export                    | Kind     | Purpose                                                                              |
| ------------------------- | -------- | ------------------------------------------------------------------------------------ |
| `makeTenant(overrides?)`  | function | Builds a valid `TestTenant` with `status: "active"`. Deep-merges overrides.          |
| `makeUserTenant(o?)`      | function | Builds a valid `TestUserTenant` with the owner role. Always populates `tenantId`.    |
| `makePlan(overrides?)`    | function | Builds a `TestPlan` with `status: "active"`, `tenantId` populated, monthly USD.      |
| `makeInvoice(o?)`         | function | Builds a `TestInvoice` with `status: "pending"` from `PaymentStatusValues`.          |
| `makeTransaction(o?)`     | function | Builds a `TestTransaction` with `status: "paid"` from `PaymentStatusValues`.         |
| `makeSubscription(o?)`    | function | Builds a `TestSubscription` with `status: "active"`, `parent_id` populated.          |
| `seedTwoIsolatedTenants`  | function | Returns `{ tenantA, tenantB, userTenantA, userTenantB }` for tenant-isolation tests. |
| `seedInTwoTenants(makeFn)`| function | Higher-order: produces one item per tenant in two isolated tenants.                  |
| `deepMerge(base, ov?)`    | function | Tiny recursive merge used by the factories. Plain objects merge; arrays replace.     |
| `TestTenant`              | type     | Minimal local interface for a tenant fixture.                                        |
| `TestUserTenant`          | type     | Minimal local interface for a tenant membership fixture.                             |
| `TestPlan`                | type     | Minimal plan fixture shape.                                                          |
| `TestInvoice`             | type     | Minimal invoice fixture shape (status typed as `PaymentStatus`).                     |
| `TestTransaction`         | type     | Minimal transaction fixture shape (status typed as `PaymentStatus`).                 |
| `TestSubscription`        | type     | Minimal subscription fixture shape.                                                  |
| `TestSubscriptionStatus`  | type     | Local status union mirroring `Subscription.model.ts` enum.                           |
| `TwoIsolatedTenants`      | type     | Return shape of `seedTwoIsolatedTenants`.                                            |
| `SeedInTwoTenantsResult`  | type     | Return shape of `seedInTwoTenants`.                                                  |
| `TenantScopedFactory<T>`  | type     | Constraint on factories accepted by `seedInTwoTenants`.                              |

### `@moix197/test-utils/mocks`

| Export                | Kind     | Purpose                                                                                                  |
| --------------------- | -------- | -------------------------------------------------------------------------------------------------------- |
| `makeDbMocks(d?)`     | function | Returns a `DbMocks` bundle with all four CRUD functions as `vi.fn()`. Uses a structural `CrudFn` type — no dependency on `@moix197/db`. |
| `resetDbMocks(m)`     | function | `mockReset()` every mock in the bundle. Use in `beforeEach`.                                             |
| `getLastCallArg(m,i?)`| function | Returns the i-th argument of the most recent call. Throws if the mock was never called.                  |
| `expectCalledWith`    | function | Thin `expect(mock).toHaveBeenCalledWith(...)` wrapper.                                                   |
| `expectIdempotent`    | function | Runs `fn(input)` N times and asserts watched write-mocks accumulate no extra calls after the first run.  |
| `DbMocks`             | type     | The bundle returned by `makeDbMocks`.                                                                    |
| `DbMock`              | type     | A `Mock<CrudFn>` for a single CRUD function.                                                             |
| `MakeDbMocksDefaults` | type     | Optional default resolved values for each mock.                                                          |
| `ExpectIdempotentOptions` | type | `{ writeMocks?: Mock[]; times?: number }`.                                                                |

### `@moix197/test-utils/io`

| Export                | Kind     | Purpose                                                                                       |
| --------------------- | -------- | --------------------------------------------------------------------------------------------- |
| `loadJsonFixture`     | function | Reads a JSON file from `dir/name(.json)` and returns the parsed payload as `unknown`.         |

---

## Migration PoC — `processNotificationJob.test.ts`

The canonical migration example lives at
`packages/server-helpers/src/__tests__/processNotificationJob.test.ts`. It
was intentionally picked from a non-payment consumer so the PoC proves the
package has no hidden payment assumptions. Nine existing tests were ported
with **zero behavior changes**; the diff is a pure substitution of
hand-rolled primitives for test-utils exports.

### What changed

| Before (hand-rolled)                                     | After (`@moix197/test-utils`)                       |
| -------------------------------------------------------- | --------------------------------------------------- |
| `const addItemToDb = vi.fn().mockResolvedValue({})`      | `makeDbMocks({ addItemToDb: {} }).addItemToDb`      |
| `new Types.ObjectId()` bare tenant id                    | `makeTenant()` → reuse `_id` via `new Types.ObjectId(tenant._id)` |
| `(config.addItemToDb as any).mock.calls[0][0]`           | `getLastCallArg<Shape>(config.addItemToDb)`         |
| Manual `vi.fn().mockReset()` per mock in `beforeEach`    | `resetDbMocks(bundle)` on the whole bundle          |

### Canonical pattern from the PoC

The interesting wrinkle is that the test needs **both** a default mock
(used by most cases) and a per-test override mock (for the
`mockRejectedValueOnce` case). Both come from `makeDbMocks`:

```ts
// default bundle, used by makeConfig()
const dbMocks = makeDbMocks({ addItemToDb: {} });

// per-test override — compose with mockRejectedValueOnce just like a
// hand-rolled vi.fn()
const overrideMocks = makeDbMocks();
overrideMocks.addItemToDb
    .mockRejectedValueOnce(new Error("DB write failed"))
    .mockResolvedValueOnce({} as never);

// resetDbMocks works on either bundle for cleanup
resetDbMocks(overrideMocks);
```

### Friction points discovered

1. **Partial-surface mocks.** `processNotificationJob` depends on
   `checkIfItemExistsOnDb`, which is **not** one of the four functions
   covered by `makeDbMocks`. It stayed hand-rolled. Per the agnosticism
   rule, the bundle was intentionally scoped to the four core CRUD
   functions in `@moix197/db/server` — do not extend it for a single
   consumer. The mixed pattern (bundle + hand-rolled extras) is the
   expected shape when a test needs functions outside the bundle.
2. **ObjectId vs string tenant ids.** `makeTenant()._id` is a plain string
   (the minimal local interface, by design), but the SUT passes tenant ids
   through `new Types.ObjectId(...)`. Tests must wrap the fixture id at the
   boundary: `const TENANT_ID = new Types.ObjectId(tenant._id)`. This is
   the canonical pattern — do NOT grow `TestTenant` to carry ObjectId.
3. **Typing the config container.** Consumers that put `addItemToDb`
   inside a larger config object should type that slot as
   `DbMocks["addItemToDb"]` so the test container stays aligned with the
   real `@moix197/db/server` signature without importing mongoose types
   directly.

### Outcome

- All 9 original tests pass unchanged (`npx vitest run
  packages/server-helpers/src/__tests__/processNotificationJob.test.ts`).
- Removed ~15 lines of ad-hoc `vi.fn()` + `mock.calls[0][0]` boilerplate.
- Any future regression in the real `addItemToDb` signature (from
  `@moix197/db/server`) is caught at the consumer's call site where
  the real function is passed to the handler under test.
