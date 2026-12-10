# Plan: Generated models for simple industry categories

**Created:** 2026-12-09
**Branch:** `feat/generated-models`
**Status:** completed (2026-12-10)
**Depends on:** hard: `industry-registry`; soft: none (independent of `industry-features`)

## Context

**Depends on `industry-registry` (`plans/pending/industry-registry.md`) being merged into `develop`.** Start this plan only after that.

`industry-registry` derives configs, nav, the tenants select, the Tenant enum and roles from one registry entry. Every category still needs two hand edits: a hand-written `data/models/<Cat>.model.ts`, and a line in `data/models/models.ts`.

**Goal:** an entry lists simple categories in `generatedModels`, and their Mongoose models are generated from each config's field definitions. The generator:

- always scopes by tenant;
- is proven against real Mongo;
- is exercised through the normal create and read services.

Hand-written models stay supported, and no existing model is converted.

This is plan 5b of `poc-factory`:

- It builds on `industry-registry` (5a) and uses its contract:
  - `IndustryDefinition` in `apps/base-app/src/industries/_core/defineIndustry.ts`, extended only with an **optional** field;
  - the registration file `apps/base-app/src/industries/registry.ts`;
  - the import-graph guard in `industryRegistry.test.ts`.
- It is a base for `poc-scaffold`, which writes entries with `generatedModels`.
- It is independent of `industry-features`.

### Decisions (final)

1. **Generated models are opt-in** (`generatedModels: [...]` on the entry). They are never inferred from a missing model, because a typo in `data.model` would then silently create a collection.
2. **The generator lives in `@moix197/db`.** That package owns mongoose and `getNextSeqId`, and the counter model is injected. Only `data/models/models.ts` (server) imports the generator; the registry never does.
3. **`generatedModels` and `generatedModelSpecs` are introduced here** (Phase 2), as an additive optional field per the `industry-registry` contract. No existing entry is edited.

## Risk: high

Generated models add a new way to create tenant-scoped collections, which is the main tenant-safety risk. The generator and its wiring are separate opus-tagged phases. The generator is proven against real Mongo; the wiring is proven through the normal create and read services.

## Dependencies & Risks

- **Requires `industry-registry` merged.** It needs `_core/defineIndustry.ts`, `industries/registry.ts`, the standard role preset (the fixture uses `roles: "standard"`) and the import-graph guard.
- **Byte-identical in every phase.** None of these may appear in any phase diff:
  - `apps/base-app/src/__tests__/fixtures/preConversionConfigs.json`
  - `apps/base-app/src/__tests__/typedConfigsShape.test.ts`
  - `apps/base-app/src/__tests__/__snapshots__/rbacReadMatrix.test.ts.snap`
  - `apps/base-app/src/__tests__/rbacReadMatrix.test.ts`
- **`basicModels` typing.** Spreading generated models must keep the precise types of hand-written keys. The typecheck gate checks this.
- **Client bundle.** The registry is imported by client components. The generator (mongoose) must never be reachable from it; the `industry-registry` import-graph guard already forbids `@moix197/db` and `mongoose`.
- **Out of scope / later:**
  - Converting existing models.
  - Generated-model support for `fieldList`/`arrayList`, files, rich text, nested paths and unique fields (`FieldDef` has no uniqueness declaration today).
  - Feature gating and the scaffold command.
  - Package-boundary work.
- **CLAUDE.md invariants:**
  - Tenant safety (`tenantId` plus a compound index on every generated model); db helpers only.
  - No explicit `any`; no new npm dependency.
  - README updated with each change.
- **Testing.** There is no e2e suite. Proofs are vitest:
  - unit tests;
  - lifecycle and fetcher tests with DI fakes;
  - the `@moix197/db` mongodb-memory-server integration config, run outside `npm test` via `npm run test:integration -w @moix197/db`.
- **Gate for every phase:** `npx turbo run typecheck --continue --force`, `npm test` and `npm run lint`.
  - Phase 2 also runs `npm run build` and the Vercel build: `VERCEL=1 QUEUE_DRIVER=inline NEXT_PUBLIC_REALTIME_DRIVER=none STORAGE_ENVIROMENT=supabase npx turbo run build --filter=web_template --force`.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

**Steps:**

- [x] Confirm `industry-registry` is merged into `develop` (`git log develop --oneline | grep "industry registry"`)
- [x] Run `git worktree add ../web_template-wt/generated-models -b feat/generated-models develop`
- [x] Verify the worktree is active and on the correct branch (`git worktree list`)

---

### Phase 1: Tenant-scoped model generator in `@moix197/db`

**Risk:** high
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:** given a simple category config, `@moix197/db` produces a Mongoose model that:

- always scopes by tenant;
- creates and reads documents per tenant in real Mongo, with a per-tenant `seqId`;
- cannot be built without `tenantId` and its compound index;
- rejects unsupported configs with an error naming the category, the field and the supported types.

**Commit message:** `feat(db): add tenant-scoped model generator for simple category configs`

This is a package slice that can be verified on its own: real-Mongo create and read through `@moix197/db` CRUD.

This phase is the generator only, with no app wiring, so its one review can focus on tenant safety.

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/db/utils/generatedModel.ts` | `buildGeneratedCategorySchema(category, config)` and `buildGeneratedModels({ specs, existingModels, counterModel })`, following the v1 rules below. Built from small functions of about 30 lines max: `collectFormFields`, `assertGeneratable`, `mapFieldToSchemaType`, `buildGeneratedCategorySchema`, `getOrCreateModel`, `buildGeneratedModels`. |
| modify | `packages/db/index.ts` | Export both functions and the `GeneratedModelSpec` type, in the "safe for Mongoose models" tier next to `getNextSeqId` (no driver import) |
| create | `packages/db/src/__tests__/generatedModel.test.ts` | Offline schema tests with no DB: Invariant rows 1–4 |
| create | `packages/db/src/__tests__/integration/generatedModel.integration.test.ts` | Real Mongo via `@moix197/test-utils/db`, with two inline configs. Covers `syncIndexes`, `verifyCompoundIndex(model, ["tenantId","seqId"])`, create and read through `insertDocument`/`findDocuments`, and Invariant row 5. |
| modify | `packages/db/README.md` | New section "Generated category models": the API, supported types, always-added fields, the collection rule, errors, caching and the server-only rule |

**v1 generator rules (fixed):**

1. **Fields.** The fields are the union by `name` of `forms.create.values` and `forms.update.values`. Supported types:

   | Field type | Mongoose type |
   |---|---|
   | `text`, `textarea`, `select` (all option values are strings, or no options) | `String` |
   | `number` | `Number` |
   | `checkbox` | `Boolean` |
   | `date` | `Date` |
   | `searchableSelect` with `validation: "objectId"` | `Schema.Types.ObjectId` |

   - Generated fields get no schema-level `required` and no `enum`. Validation owns both, as with hand-written models.
   - No unique fields: `FieldDef` has no uniqueness declaration today ("later").
2. **Always added.** The signature has no option to remove any of these.
   - `tenantId: { type: ObjectId, required: true, ref: "Tenant", immutable: true }`. It is indexed as the prefix of both compound indexes.
   - `seqId: { type: Number, required: true }`, filled in `pre("validate")` via `getNextSeqId({ tenantId, category, counterModel })`. This matches `Interest` and `Addon`.
   - `timestamps: true`.
   - Indexes: `{ tenantId: 1, seqId: 1 }` (unique; seqId is the primary query field) and `{ tenantId: 1, createdAt: -1 }`.
3. **Strict schema.** The mongoose default `strict: true` is set explicitly, the same as hand-written models (none override it). Unknown paths are stripped on save and never stored.
4. **Collection and model name.**
   - The collection is exactly the category key: set explicitly, with no pluralization.
   - The model name is `GeneratedCategory_<key>`.
   - `buildGeneratedModels` throws if a spec key equals any `existingModels` key, or its collection equals any existing model's `collection.collectionName`. Several configs share a collection today (e.g. `discardedEmails` → `incomingEmails`).
   - It also throws if two specs share a collection.
   - Result: a generated model never attaches to an existing collection.
5. **Refused configs** (no tenant scoping, or not simple). These throw `Error('Generated model "<category>": <reason>. Supported field types: text, textarea, number, checkbox, date, select, searchableSelect(objectId). Write a hand-written model instead.')`:
   - `requiresActiveTenant === false` (it would allow writes without a tenant);
   - `skipRoleCheckForCreate`;
   - `data.scope` of `related` or `userOnly`;
   - any other field `type`, a `searchableSelect` without `objectId`, or a select with non-string option values;
   - dotted names, and the reserved names `_id`, `__v`, `tenantId`, `seqId`, `createdAt`, `updatedAt`;
   - conflicting types across create and update;
   - any `fieldList` or `arrayList` section;
   - `forms.read.values` naming a field that is neither declared nor a system field.
6. **Caching.** `getOrCreateModel` returns `mongoose.models[name]` when present, else `mongoose.model(name, schema, collection)`.
   - This is the same pattern as the hand-written `models.X ||` guard, so Next dev hot-reload and warm serverless instances never raise `OverwriteModelError`.
   - As with hand-written models, a schema change takes effect on the next process start.
7. **Indexes on existing databases.** Index creation follows the app's current mongoose default (`autoIndex`, no explicit `syncIndexes`), exactly like hand-written models. Generated categories are always new, empty collections, so building indexes is instant. Large-collection index builds are not a concern.
8. **Server-only.** The generator imports `mongoose`.
   - Only `data/models/models.ts` (Phase 2) may import it.
   - The `industry-registry` import-graph guard keeps `@moix197/db` out of everything reachable from the registry, and so out of the client bundle.

**Steps:**

- [x] Write `generatedModel.test.ts` (Invariant rows 1–4) and implement `generatedModel.ts`.
- [x] Write the integration test with inline configs (`@moix197/db` cannot import the app).
- [x] Update `packages/db/README.md`.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/db/src/__tests__/generatedModel.test.ts` | Mapping, rejections, always-present `tenantId` and indexes, strict schema, collection collisions, caching |
| create | integration (vitest, real Mongo) | `packages/db/src/__tests__/integration/generatedModel.integration.test.ts` | Create and read two categories per tenant, per-tenant `seqId`, missing `tenantId` rejected, compound index materialized |
| run | regression | `packages/db/src/__tests__/` (unit dir), `packages/db/src/__tests__/integration/modelIndexes.integration.test.ts` | Existing db behaviour |

**Proof:**

- red-green: `npx vitest run packages/db/src/__tests__/generatedModel.test.ts` fails before (module missing) and passes after.
- check: `npm run test:integration -w @moix197/db -- generatedModel`. The new integration file passes.
  - The first run may download the Mongo binary, so the hook timeout is 60s.
  - This runs outside `npm test`, so Final Verification runs it again.

**Invariant:** a generated schema always carries tenant scoping, maps the v1 types exactly, and never reuses a collection.

1. **Type mapping:**

   | Field | Schema type |
   |---|---|
   | `text` | `String` |
   | `number` | `Number` |
   | `checkbox` | `Boolean` |
   | `date` | `Date` |
   | `select{options:[{value:"a"}]}` | `String` |
   | `searchableSelect` + `objectId` | `ObjectId` |

2. **Rejections:**

   | Config | Result |
   |---|---|
   | `{type:"file"}` | throws; the message contains `"file"` and `"Supported field types"` |
   | `{name:"tenantId"}` | throws `/reserved/` |
   | `{name:"a.b"}` | throws |
   | `requiresActiveTenant:false` | throws `/tenant/` |
   | `data.scope:"userOnly"` | throws |

3. **Tenant scoping:**
   - `schema.indexes()` contains `[{tenantId:1,seqId:1},{unique:true}]` and `[{tenantId:1,createdAt:-1}]`.
   - `schema.path("tenantId").isRequired === true`.
   - `new M({ name: "x" }).validateSync()` has an error at `tenantId`.
   - `new M({ name: "x", tenantId: A, extra: 1 }).get("extra") === undefined` (strict schema).
4. **Collisions and caching:**

   | Case | Result |
   |---|---|
   | Spec key `interests` with existing `{ interests: Interest }` | throws |
   | Spec `notes` when an existing model's collection is `notes` | throws |
   | `buildGeneratedModels` called twice with the same specs | returns the identical model instance; no throw |

5. **Real Mongo:**
   - Tenant A inserts twice and gets `seqId` `1` then `2`. Tenant B inserts once and gets `seqId` `1`.
   - `findDocuments` filtered on tenant A returns 2 documents.
   - An insert without `tenantId` rejects, and the collection count is unchanged.

**Verification:**

- [x] The unit test passes, and the integration command passes.
- [x] The gate passes.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(db): add tenant-scoped model generator for simple category configs`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 1; review rounds: 2); the reviewer checks tenant safety
- [x] Review-driven changes reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 2: Registry `generatedModels` wired into `basicModels`; fixture industry proves CRUD through the services

**Risk:** high
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:**

- A registry entry that lists categories in `generatedModels` gets working models in `basicModels`, with no hand-written file.
- A test-only fixture industry with two generated categories (`patients` and `visits`, not shipped) can create items through the normal create lifecycle and read them through the normal read fetcher. Both are pinned to the caller's tenant.
- Validation behaves the same as for hand-written models.
- `basicModels` is unchanged for the shipped registry.

**Commit message:** `feat(industries): wire generated category models from the registry into basicModels`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/industries/_core/defineIndustry.ts` | Adds the **optional** `generatedModels?: readonly string[]` to `IndustryDefinition`. This is additive per the `industry-registry` contract: no existing entry is edited.<br>`buildIndustryRegistry` now also returns `generatedModelSpecs: { industry, category, config }[]`.<br>It throws `Error("Industry registry: <reason>")` when a `generatedModels` item is not a key of its entry's `categories`, or when a generated category's config has `data.name !== key` or a `data.model` other than `key`. |
| modify | `apps/base-app/src/data/models/models.ts` | The literal becomes `handWrittenModels` (unchanged). `basicModels = { ...handWrittenModels, ...buildGeneratedModels({ specs: industryRegistry.generatedModelSpecs, existingModels: handWrittenModels, counterModel: Counter }) }`. Hand-written key types are preserved. |
| create | `apps/base-app/src/__tests__/generatedIndustryModels.test.ts` | Defines the fixture industry `fixture_clinic` inline; it is not shipped. It has `visibility: "internal"`, `roles: "standard"` and `generatedModels: ["patients","visits"]`. Categories:<br>• `patients`: text `name`, date `birthDate`, select `status`<br>• `visits`: searchableSelect+objectId `patientId`, date `visitAt`, number `fee`, checkbox `paid`, textarea `notes`<br>Covers the scenario and Invariant below. |
| modify | `README.md` | Registry section: `generatedModels`, the v1 limits, and when to hand-write a model (links to `packages/db/README.md`) |

**Steps:**

- [x] Add the `generatedModels` field, `generatedModelSpecs` and the two builder rejections to `_core/defineIndustry.ts`.
- [x] Wire `models.ts`.
- [x] Write `generatedIndustryModels.test.ts`, following the `weddingTaskParentReference.test.ts` pattern:
  - Use the real `resolveContext` and `runCreateLifecycle`, with `@moix197/db/server` faked so the operations are captured.
  - Read with `getData` `fetchDefault`, as in `getData-fetchers.test.ts`.
  - Deps: `getConfigByCategory`, built from `buildIndustryRegistry([...industryList, fixtureClinic])` plus the common configs, and `basicModels = buildGeneratedModels(...)`.
  - No app file other than `_core/defineIndustry.ts` and `models.ts` is edited.
- [x] Update `README.md`.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | integration (vitest, DI fakes) | `apps/base-app/src/__tests__/generatedIndustryModels.test.ts` | See the scenario below |
| run | regression | `apps/base-app/src/__tests__/weddingTaskParentReference.test.ts`, `scopedItemWrites.test.ts`, `pwaLoginSessionModel.test.ts`, `subscriptionModelFields.test.ts`, `industryRegistry.test.ts` | Hand-written models and the registry are unaffected |

Scenario covered by `generatedIndustryModels.test.ts`:

1. The registry with the fixture builds.
2. `generatedModelSpecs` contains `patients` and `visits`.
3. `buildGeneratedModels` over the **real** registry returns `{}`.
   - Builder rejections: `generatedModels: ["nope"]` (not a category key) throws `/not a category/`, and a generated category with `data.name` ≠ key throws.
4. A `member` of the fixture tenant creates a `patients` item. The captured insert has the caller's `tenantId` and passes `validateSync()` on the generated model.
5. A `viewer` create is rejected, and no write mock is called.
6. A `patients` read via `fetchDefault` calls `getDataFromDb` with a filter whose `tenantId` is the caller's.
7. Failure path: a fixture variant with a `file` field throws the v1 error at registry wiring, and no model is registered.

**Proof:**

- red-green: `npx vitest run apps/base-app/src/__tests__/generatedIndustryModels.test.ts` fails before (no wiring or fixture) and passes after.
- green-green: `npx vitest run apps/base-app/src/__tests__/weddingTaskParentReference.test.ts apps/base-app/src/__tests__/scopedItemWrites.test.ts` passes.

**Invariant:** the validation path is identical for generated and hand-written models. `validateValuesFromDataModelAndReturnOnlyValidOnes` reads only the config, never the model.

| Input | Expected |
|---|---|
| `patients` create payload `{ name:"Ana", birthDate:"2024-01-02", status:"active", evil:"x", tenantId:"<other>" }` | Returns exactly `{ name:"Ana", birthDate: Date(2024-01-02), status:"active" }`. `evil` and `tenantId` are dropped because they are not form fields. |
| That output plus the server `tenantId`, checked against the generated model | `validateSync()` is `undefined` |
| The same payload through an identical config whose `basicModels` entry is a hand-written stand-in model | The same validated output (deep-equal) |
| `visits` payload `{ patientId:"not-an-id" }` | Throws a validation error before any write mock is called |

**Verification:**

- [x] The new test passes.
- [x] The gate passes, plus `npm run build` and the Vercel build.
- [x] `npm run test:integration -w @moix197/db -- generatedModel` still passes.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(industries): wire generated category models from the registry into basicModels`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 1; review rounds: 2); the reviewer checks tenant safety. Review-driven: README notes duplicate generatedModels key across entries throws at load; validation path uses config only, never the model (validate() then validateSync() with seqId).
- [x] Review-driven changes reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 3: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** afk
**Model:** opus

**Overall success criteria:**

- A registry entry with `generatedModels` gets working, tenant-scoped models without a hand-written model file or a `models.ts` edit. The fixture industry in `generatedIndustryModels.test.ts` creates and reads through the normal services.
- Generated models always carry `tenantId` (required, immutable) and the `{tenantId, seqId}` unique index. They never attach to an existing collection, and they validate exactly like hand-written models.
- Existing industries and `basicModels` keys are unchanged, and the byte-identical files are untouched.
- The generator is not reachable from the registry, so it is not in the client bundle.

**Steps:**

- [x] Every preceding phase's Steps, Verification and Phase review checkboxes are ticked in the plan file
- [x] The gate (typecheck, `npm test`, lint), `npm run build` and the Vercel build pass
- [x] `npm run test:integration -w @moix197/db` passes (the full integration suite, including `generatedModel.integration.test.ts`)
- [x] `git diff --stat develop -- apps/base-app/src/__tests__/fixtures apps/base-app/src/__tests__/__snapshots__ apps/base-app/src/__tests__/typedConfigsShape.test.ts apps/base-app/src/__tests__/rbacReadMatrix.test.ts` is empty
- [x] `npx vitest run apps/base-app/src/__tests__/industryRegistry.test.ts` passes (the import-graph guard)
- [x] End-to-end code review (opus) is **green with zero blocking findings and zero nits**. (review rounds: 2; r1 nit: unticked plan boxes, fixed in 63e20343.) It covers:
  - cross-phase regressions;
  - the tenant-safety rules;
  - the CLAUDE.md invariants;
  - the additive-field contract.
- [x] Any changes made in response to the final review reflected back into this plan file
- [x] Overall success criteria met
- [x] `.ai/` knowledge base: none exists in this repo, so no KB impact
- [x] Orchestrator (user) explicitly approved the merge (user approved 2026-12-10; local develop, no push)

## Documentation

| Change | Documentation location |
|---|---|
| Generator API, v1 types, always-added fields, the collection rule, caching, server-only (Phase 1) | `packages/db/README.md` (API / Available Methods) |
| The `generatedModels` entry field, v1 limits, when to hand-write a model (Phase 2) | `README.md`, section "Industry registry (adding an industry)" |

## Knowledge Base Impact

_None. This repo has no `.ai/` knowledge base (CLAUDE.md)._

## Tests

| Phase | Kind | Behavior / scenario | Test file |
|---|---|---|---|
| Phase 1 | unit | Mapping, rejections, mandatory `tenantId` and indexes, strict schema, collisions, caching | `packages/db/src/__tests__/generatedModel.test.ts` |
| Phase 1 | integration (real Mongo) | Create and read per tenant; per-tenant `seqId`; index materialized | `packages/db/src/__tests__/integration/generatedModel.integration.test.ts` (`npm run test:integration -w @moix197/db -- generatedModel`) |
| Phase 2 | integration (DI fakes) | Fixture industry: create via the lifecycle, read via the fetcher, tenant pinned, validation parity, builder rejections | `apps/base-app/src/__tests__/generatedIndustryModels.test.ts` |
| Phase 2 | regression | Hand-written models and the registry unaffected | `weddingTaskParentReference.test.ts`, `scopedItemWrites.test.ts`, `industryRegistry.test.ts` |

## Human Summary

- **What and why.** After `industry-registry`, a new industry still needs a hand-written Mongoose model per category. This plan lets an entry say `generatedModels: ["patients", "visits"]`, and the models are generated from the configs.
- **How the phases work.**
  - Phase 1 builds the generator in `@moix197/db`. It always adds tenant scoping, a per-tenant sequence number and indexes, and it refuses anything that is not simple. It is proven against real in-memory Mongo.
  - Phase 2 wires it to the registry and proves it with a test-only two-category industry through the real create and read services.
- **End result.** A simple industry is one entry file, one registration line pair, and its config files. No model files.
- **Trade-offs.** The generator is deliberately narrow (7 field types, no unique fields). Anything richer keeps a hand-written model.
