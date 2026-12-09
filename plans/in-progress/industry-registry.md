# Plan: Industry registry (one entry per industry, derived consumers)

**Created:** 2026-12-09
**Branch:** `feat/industry-registry`
**Status:** in-progress (started 2026-12-09)
**Depends on:** hard: none (independent of `app-secret`, `first-boot-setup`, `env-check`, `local-run`); soft: none

## Context

Today, adding an industry means editing about eight places by hand:

- `data/config/configs.ts`: `dashboardConfig` and `homePageConfigs`.
- `DashboardContext.tsx`:
  - 31 config imports, `configMetadata` and `_allImportedConfigs`.
  - The per-industry nav lists (L~468-532).
  - The hardcoded `weddings`/`gyms`/`system` keys in `emptyConfig` and `loadingConfig`.
- `data/config/tenants.ts`: the industry select (L~188-196).
- `data/models/Tenants.model.ts`: the type (L10) and the enum (L55), which already disagree.
- `data/roles/registry.ts`.
- `data/models/models.ts`.
- One hand-written `<Cat>.model.ts` for every category.

**Goal:** adding an industry takes one registry entry plus its config files. The registry entry is one entry file, plus one import and one array element in the registration list. Everything listed above, except models, is derived from the registry: the config map, home configs, nav, the tenants select, the Tenant enum and roles.

Models stay hand-written in this PRD. Generating Mongoose models for simple categories is the follow-up PRD **`generated-models`** (`plans/pending/generated-models.md`), which builds on this one. That follow-up removes the last two hand edits: `data/models/models.ts` and `<Cat>.model.ts`.

This is the registry plan of `poc-factory` (5a; `generated-models` is 5b):

- It is **independent of** `app-secret`, `first-boot-setup`, `env-check` and `local-run`.
- It is the base for **`generated-models`** (5b), which adds the optional `generatedModels` entry field and the model generator.
- It is the base for **`industry-features`**, which adds the optional `features` field and its behaviour, and for **`poc-workspaces`**, which adds the optional `branding` field, visibility enforcement and the deployment-subset env var.
- It is the base for **`poc-scaffold`**, which generates `apps/base-app/src/industries/<key>/`.

This plan does none of their work. It fixes the contract they build on (see "Contract for later PRDs").

### Decisions (final)

1. **Roles live outside the entry.** An entry declares `roles: "custom" | "standard"`.
   - The registry has to be client-safe. `configs.ts` is already in the client bundle, because `app/dashboard/[tenantSlug]/page.tsx` (`"use client"`) imports it. The role registry is server-only by design (`getFilteredConfigs/route.ts`).
   - `"custom"` means a hand-written role set in `data/roles/registry.ts`. Weddings, gyms and system keep their exact role objects.
   - `"standard"` means the fixed least-privilege preset below, generated server-side from the entry's own category keys.
2. **Entry fields defined now:**
   - `key`, `label`, `roles` and `categories`.
   - `visibility`: required, `"public" | "internal"`. It is needed now because the tenants select already excludes `system`.
   - Optional: `navCategories?` and `home?`.
   - Later PRDs add fields as optional fields with defaults, and existing entries are never edited for them (see the contract):
     - `generatedModels?` (`generated-models`);
     - `features` (`industry-features`) and `branding` (`poc-workspaces`).
3. **Common categories stay in `configs.ts`.** `common` is the platform layer, not an industry. Keeping it there also avoids an import cycle, because `tenants.ts` (a common config) imports the registry.
4. **Intended visible change, pinned in a test.** Nav icons are read from each category's own `data.icon` for the active industry.
   - `applied_plans`, `applied_expenses`, `applied_addons` and `applied_deliverables` will show the icon their config already declares. Today they show none.
   - `relationships` also gains an icon, but it is not in any nav list.
   - Every key in today's `configMetadata` keeps an identical icon, `navParentDef` and `customActions`.

### Standard role preset (for sign-off)

The preset is `buildStandardRoles(ownCategoryKeys)`.

- "Own" means the keys of the entry's `categories`.
- "Common" means everything in `dashboardConfig.common`.
- C/R/U/D stands for create/read/update/delete. ✗ means no grant.

| Role (rank) | Own categories | `tenants` (workspace) | `userTenants` (members & roles) | `invites` | `userPreferences` | All other common categories (contacts, expenses, payments, plans, subscriptions, emailIntegrations, aiEmailDrafts, fileSystem, …) |
|---|---|---|---|---|---|---|
| `owner` (100) | C R U D | C R U D (`*`) | C R U D | C R U D | C R U D | C R U D (`"*"`, as gyms owner) |
| `member` (50) | C R U ✗ | R | R | ✗ | C R U D (own prefs) | ✗ |
| `viewer` (10) | R | R | ✗ | ✗ | C R U D (own prefs) | ✗ |

Exact strings:

```
owner  = ["*"]
member = [...own.flatMap(c => [`${c}:create`, `${c}:read`, `${c}:update`]), "tenants:read", "userTenants:read", "userPreferences:*"]
viewer = [...own.map(c => `${c}:read`), "tenants:read", "userPreferences:*"]
```

- **Who manages what:** only `owner` manages members, roles, invites and the workspace. Nobody else holds a `tenants:*`, `userTenants:*` or `invites:*` grant.
- **`fieldPermissions`:** none. The preset defines no field whitelists, so field access follows category grants and each config's own `access` lists. "fieldPermissions beats wildcard" cannot surprise here.
- **`globalVisibility`:** none. Members and viewers see items through the normal visibility rules.
- **Guards (`membershipGuard`):**
  - `owner` is the unique top rank, so it is the top owner.
  - Every role has a numeric rank.
  - `member` and `viewer` hold no `userTenants` write grant, so they can never act in the rank or last-owner checks.
  - The last-owner lock applies unchanged.

## Risk: medium

The plan refactors paths that every dashboard request reads: the config map, nav, roles and the Tenant model. Snapshots that must not change pin behaviour preservation. The standard role preset is the RBAC-sensitive part, so it has its own sign-off table and an opus-tagged phase.

## Dependencies & Risks

- **Byte-identical in every phase.** None of these files may appear in any phase diff (`git diff --stat develop -- <file>` must be empty):
  - `apps/base-app/src/__tests__/fixtures/preConversionConfigs.json`. It pins the `tenants` config, including the industry options `[weddings, gyms]` and `defaultValue: "weddings"`.
  - `apps/base-app/src/__tests__/typedConfigsShape.test.ts`.
  - `apps/base-app/src/__tests__/__snapshots__/rbacReadMatrix.test.ts.snap`.
  - `apps/base-app/src/__tests__/rbacReadMatrix.test.ts`.
  - The existing cases of `roleRegistry.test.ts`. Phase 2 only **appends** a `describe` block.
- **MCP coupling.**
  - `apps/mcp-server/src/__tests__/metaSchemaGuard.test.ts` AST-parses `const basicConfigs = {…}` and `const dashboardConfig = {…}` in `configs.ts`. Both must stay object literals that keep every existing identifier entry and `./<module>` import. Derived parts are added only as **spread** elements, which the guard ignores.
  - `apps/mcp-server/src/resources/rbacResources.ts` `require`s `data/roles/registry`, so the export name `industryRoleRegistry` stays.
- **Import direction.** The import-graph guard (Phase 1) enforces it.
  - Allowed: `industries/registry.ts` → entries → industry config and home files.
  - Allowed: `tenants.ts`, `roles/registry.ts` and `Tenants.model.ts` → registry.
  - Allowed (in `generated-models`): `models.ts` → registry.
  - Forbidden: anything reachable from the registry → `configs.ts`, `tenants.ts`, roles, models, `mongoose`, `@moix197/db` (any entry), `@moix197/server-helpers`.
- **Out of scope / later:**
  - Generated models and the `generatedModels` entry field (`generated-models`).
  - Feature gating (`industry-features`); branding behaviour, visibility enforcement on tenant create, and the deployment-subset env var (`poc-workspaces`).
  - The scaffold command and demo seed (`poc-scaffold`).
  - Converting existing models, and moving existing industry configs out of `data/config/`.
  - Package-boundary work, and the client/server config split.
- **CLAUDE.md invariants in every phase:**
  - Tenant safety; db helpers only.
  - No explicit `any`; no new npm dependency.
  - README updated with each change; agents do not edit `.env*.example`.
  - There is no e2e suite. Proofs are vitest: unit tests and route tests with DI fakes.
- **Gate for every phase:** `npx turbo run typecheck --continue --force`, `npm test` and `npm run lint`.
  - Phases 1 and 3 also run `npm run build` and the Vercel build: `VERCEL=1 QUEUE_DRIVER=inline NEXT_PUBLIC_REALTIME_DRIVER=none STORAGE_ENVIROMENT=supabase npx turbo run build --filter=web_template --force`.

## Contract for later PRDs

`generated-models`, `industry-features`, `poc-workspaces` and `poc-scaffold` rely on exactly this:

1. **Type.**
   - `IndustryDefinition` and `defineIndustry()` live in `apps/base-app/src/industries/_core/defineIndustry.ts`.
   - `defineIndustry` rejects unknown keys at compile time (`RejectExtraKeys`, as in `defineCategoryConfig`).
   - A new field is added by declaring it **optional** on `IndustryDefinition`, and resolving its default in a `resolve<Field>(entry)` helper next to the type. Existing entries are never edited.
   - `visibility` is a string union that may be widened (e.g. `"hidden"`), never narrowed.
2. **Registration.**
   - There is one registration list file: `apps/base-app/src/industries/registry.ts`.
   - Each industry is exactly one import between `// @industry-imports:start` and `// @industry-imports:end`, and one element of `industryList` between `// @industry-list:start` and `// @industry-list:end`.
   - Entries live anywhere under `apps/base-app/src/industries/<key>/`. The convention is `industry.ts`, next to that industry's configs, home, seed and custom code.
3. **Derived API.**
   - `industryRegistry` exposes `list`, `byKey`, `keys`, `categoriesByIndustry` and `homeByIndustry`.
   - `generatedModelSpecs` is **not** part of this PRD. `generated-models` adds it together with the optional `generatedModels` entry field. It follows rule 1: it is additive, and no entry is edited.
   - The file also exports `LEGACY_INDUSTRY_KEYS`, `IndustryKey` and `LegacyIndustryKey`.
   - The Tenant enum and roles always use the **full** `industryRegistry.keys`.
   - A deployment subset may only filter consumer views (config map, nav, select), never the enum or role registry. Otherwise stored tenants would fail validation.
4. **Client safety.**
   - Everything statically reachable from `industries/registry.ts` must pass the import-graph guard in `industryRegistry.test.ts`.
   - That means no roles, models, mongoose, `@moix197/db`, server-helpers, `configs.ts` or `tenants.ts`.
   - Server-only industry code (seed, custom routes) must not be imported by the entry.
5. **Categories.**
   - Category keys are global. A new entry's key must not collide with a common key or with another industry's key.
   - `generated-models` adds: generated categories need `data.name === key`, and a collection name that no model uses.
   - A violation throws at module load (startup) and in tests, with a message naming the key and both owners.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

**Steps:**

- [ ] Run `git worktree add ../web_template-wt/industry-registry -b feat/industry-registry develop`
- [ ] Verify the worktree is active and on the correct branch (`git worktree list`)

---

### Phase 1: Registry exists; the config map and home configs derive from it

**Risk:** medium
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:**

- Weddings, gyms and system are declared once as registry entries in the one registration list.
- `getConfigByCategory(industry)` and `getHomeConfig(industry)` are built from the registry. Every API route and the dashboard home page use them. They return exactly what they return today, including for legacy and unknown values.
- A malformed entry or a colliding category key fails at module load with a clear message.
- A weddings user's dashboard and RBAC are unchanged.

**Commit message:** `feat(industries): add typed industry registry and derive config map from it`

One concern, one review: the registry and its first consumer (`configs.ts`). No other consumer is touched.

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/industries/_core/defineIndustry.ts` | The `IndustryDefinition` type and the `defineIndustry<const T>()` identity function.<br>`buildIndustryRegistry(entries)` (pure) validates the entries and returns `{ list, byKey, keys, categoriesByIndustry, homeByIndustry }`.<br>`assertCategoryKeysUnique({ common, basicConfigs, registry })` checks key collisions. |
| create | `apps/base-app/src/industries/weddings/industry.ts` | `defineIndustry` with:<br>• `key: "weddings"`, `label: {en:"Weddings",es:"Bodas"}`, `visibility: "public"`, `roles: "custom"`<br>• `categories: { projects, tasks, weddings, interests, deliverables, applied_deliverables, shoot_sessions }`, in today's order<br>• `home: homeWeddings`<br>• `navCategories: ["projects","weddings","addons","applied_addons","tasks","interests","deliverables","applied_deliverables","shoot_sessions"]`, verbatim from DashboardContext<br>It imports the configs from `@/data/config/*`, which are not moved. |
| create | `apps/base-app/src/industries/gyms/industry.ts` | `key: "gyms"`, `label: {en:"Gyms",es:"Gimnasios"}`, `public`, `custom`, `categories: {}`, `home: homeGyms`, `navCategories: []` |
| create | `apps/base-app/src/industries/system/industry.ts` | `key: "system"`, `label: {en:"System",es:"Sistema"}`, `internal`, `custom`, `categories: { books }`, `home: homeSystem`, `navCategories: ["addons","invoices"]` |
| create | `apps/base-app/src/industries/registry.ts` | The one registration list:<br>• imports between the `// @industry-imports:start/end` markers<br>• `industryList = [weddings, gyms, system]` between the `// @industry-list:start/end` markers<br>• `industryRegistry = buildIndustryRegistry(industryList)`<br>• `LEGACY_INDUSTRY_KEYS = ["lovebooks","custom"] as const`<br>• the `IndustryKey` and `LegacyIndustryKey` types |
| modify | `apps/base-app/src/data/config/configs.ts` | • `dashboardConfig = { common: {…unchanged literal…}, ...industryRegistry.categoriesByIndustry }`<br>• `homePageConfigs = industryRegistry.homeByIndustry`<br>• the `basicConfigs` literal keeps every entry and adds `...extraIndustryConfigs` (rule below)<br>• `assertCategoryKeysUnique(...)` runs at module load<br>• the imports of industry config modules stay, so the MCP guard still sees them |
| create | `apps/base-app/src/__tests__/industryRegistry.test.ts` | Builder validation, the key-uniqueness table, derived-map pins (incl. legacy values) and the import-graph guard |
| modify | `README.md` | New section "Industry registry (adding an industry)" next to "### Configuration" (L~277): entry fields, the registration file and its markers, derived consumers and category-key rules |

**Steps:**

- [x] Write the `industryRegistry.test.ts` derived-map pins first, and run them against the unchanged `configs.ts`. They must pass before the refactor starts.
- [x] Make `buildIndustryRegistry` throw `Error("Industry registry: <reason>")` when:
  - a key is duplicated;
  - a key does not match `/^[a-z][a-z0-9_]*$/`, so `_core` can never be a key;
  - a key is `common`, or is in `LEGACY_INDUSTRY_KEYS`.
- [x] Implement the **category-key rules** in `assertCategoryKeysUnique`. The config map is global. Every message names the key and both owners.
  - (a) An industry category key may equal a common key **only** when its config object is already a `basicConfigs` value. That is today's intentional overlay: weddings `tasks` = `wedding_videography_tasks`. Otherwise it throws `Category key "<k>" of industry "<i>" collides with common category "<k>"`.
  - (b) Two industries may not declare the same key unless both point at the same config object. Otherwise it throws, naming both industries.
  - (c) An industry category key may not equal a `basicConfigs` key that holds a different config object. Otherwise it throws.
- [x] Add `extraIndustryConfigs` to `basicConfigs`. These are registry category configs whose key is not already a `basicConfigs` key **and** whose object is not already a `basicConfigs` value. The set is empty for today's industries.
- [x] Add the **import-graph guard**:
  - Use the TypeScript compiler API, which is already used by the mcp-server tests.
  - Start from `apps/base-app/src/industries/registry.ts` and follow every static `import` and `export … from` through relative and `@/` paths. Package specifiers are leaves.
  - Fail when a reached specifier matches any of: `@/data/roles`, `@/data/models`, `@/data/config/configs`, `@/data/config/tenants`, `mongoose`, `mongodb`, `@moix197/db`, `@moix197/db/server`, `@moix197/server-helpers`, `server-only`.
  - The guard covers entries wherever they live, including future `industries/<key>/` folders.
- [x] Update `README.md`.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `apps/base-app/src/__tests__/industryRegistry.test.ts` | Builder rejections, key-uniqueness (a)–(c), derived-map pins (Invariant) and the import-graph guard. The guard runs over the real registry, plus a negative case: a temporary fixture entry importing `@/data/models/models` is reported. |
| run | regression | `apps/base-app/src/__tests__/typedConfigsShape.test.ts`, `rbacReadMatrix.test.ts`, `getFilteredConfigsRoute.test.ts`, `configFormFields.test.ts`, `weddingTaskParentReference.test.ts` | Config map unchanged |
| run | regression | `apps/mcp-server/src/__tests__/metaSchemaGuard.test.ts`, `configMetaSchema.test.ts` | MCP AST parse of `configs.ts` |

**Proof:**

- red-green: `npx vitest run apps/base-app/src/__tests__/industryRegistry.test.ts`. The builder, uniqueness and guard cases fail before (module missing) and pass after. The derived-map pins pass both before and after.
- green-green: `npx vitest run apps/base-app/src/__tests__/typedConfigsShape.test.ts apps/base-app/src/__tests__/rbacReadMatrix.test.ts apps/mcp-server/src/__tests__/metaSchemaGuard.test.ts` passes with zero snapshot updates.

**Invariant:** the derived config map equals today's for every stored industry value.

| Case | Expected |
|---|---|
| `getConfigByCategory("weddings")` | Keys are the `dashboardConfig.common` keys in order, then `projects, weddings, interests, deliverables, applied_deliverables, shoot_sessions`. `.tasks === wedding_videography_tasks`. |
| `getConfigByCategory("gyms")` | Exactly the common keys |
| `getConfigByCategory("system")` | The common keys plus `books` |
| `getConfigByCategory` with `"lovebooks"`, `"custom"`, `"wedding"` or `undefined` | Exactly the common keys. This is the defined fallback; it never throws. |
| `getHomeConfig("gyms")` | `homeGyms` |
| `getHomeConfig("lovebooks")`, `getHomeConfig("custom")` | `null` |
| Test entry with `categories: { contacts: otherConfig }` | Throws `/collides with common category "contacts"/` |
| Two test entries that both declare `notes` with different objects | Throws, naming both industries |
| Weddings `tasks` overlay | Accepted |

**Verification:**

- [x] `npx vitest run apps/base-app/src/__tests__/industryRegistry.test.ts` passes.
- [x] The gate passes, plus `npm run build` and the Vercel build.
- [x] `git diff --stat develop -- apps/base-app/src/__tests__/fixtures apps/base-app/src/__tests__/__snapshots__` is empty.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(industries): add typed industry registry and derive config map from it`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 2; review rounds: 3)
- [x] Review-driven changes reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 2: Tenants select, Tenant enum (with legacy values) and roles derive from the registry

**Risk:** medium
**Mode:** afk
**Type:** security
**Model:** opus
**Success criteria:**

- The "new workspace" form offers exactly the public registry industries. Today that is `Weddings` and `Gyms`, with default `weddings`.
- Every value a stored tenant can hold today stays valid on save.
- Legacy and unknown industries resolve to defined, fail-closed behaviour.
- Roles for weddings, gyms and system are unchanged.
- An entry with `roles: "standard"` gets exactly the signed-off preset, with no edit to the roles file.

**Commit message:** `feat(industries): derive industry select, tenant enum and roles from the registry`

**Legacy research (develop @ dda48925):**

- **Enum today** (`Tenants.model.ts` L55): `weddings`, `gyms`, `system`, `lovebooks`, `custom`. Mongoose enforces it on create.
- **TS type today** (L10): `wedding | gym | lovebook | custom | system`. This is type-only and wrong: no runtime code writes the singular values, and the enum would reject them.
- **Writers:**
  - The form writes only `weddings` and `gyms` (the `tenants.ts` select options, enforced by validation).
  - `scripts/seed-system.ts` writes `system`.
  - `industry` is **not** in the tenants update form, so it is create-only.
  - Update paths use `runValidators: true` on `$set`, which validates only the paths being set.
- **Test fixtures** use `weddings`, `gyms`, `system`, and arbitrary strings (`test`, `default`, `base`, `photography`, `videography`, `wedding_videography`, `no_such_industry`). The arbitrary strings appear only with mocked registries and DB, never with the Tenant model, so they are unaffected.
- **Guarantee:** the new enum is `[...industryRegistry.keys, ...LEGACY_INDUSTRY_KEYS]` = `["weddings","gyms","system","lovebooks","custom"]`. That is the same set as today, so no stored document can newly fail validation on its next save.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/tenants.ts` | The industry `options` are the public entries in registry order (`{ value: key, name: label }`). `defaultValue` is the first public key. Built once at module level. |
| modify | `apps/base-app/src/data/models/Tenants.model.ts` | `Industry = IndustryKey \| LegacyIndustryKey`; `enum: [...industryRegistry.keys, ...LEGACY_INDUSTRY_KEYS]` |
| create | `apps/base-app/src/data/roles/standardRoles.ts` | `buildStandardRoles(ownCategoryKeys)`, matching the preset table exactly, and `buildIndustryRoleRegistry(registry, customRoles)` |
| modify | `apps/base-app/src/data/roles/registry.ts` | The existing literal becomes `customIndustryRoles` (byte-identical objects, same key order). `export const industryRoleRegistry = buildIndustryRoleRegistry(industryRegistry, customIndustryRoles)`. Types and the export name are unchanged. |
| create | `apps/base-app/src/__tests__/industryConsumers.test.ts` | Select options, the Tenant enum incl. legacy, the legacy resolution table, and role-registry build errors |
| modify | `apps/base-app/src/__tests__/roleRegistry.test.ts` | **Appends** `describe("standard role preset")`. Existing cases are untouched. |
| modify | `README.md` | Registry section: the `roles` values, the preset table, the legacy industry keys and their behaviour |

**Steps:**

- [x] `buildIndustryRoleRegistry` returns `{ ...customRoles, ...standardForEachStandardEntry }`, which keeps today's key order (system, weddings, gyms). It throws `Error("Role registry: <reason>")` when:
  - a `custom` entry has no hand-written set;
  - a hand-written set has no registry entry (legacy keys never have one);
  - a `standard` entry also has a hand-written set.
- [x] Implement the preset exactly as in the sign-off table (Context):
  - ranks 100, 50 and 10;
  - no `fieldPermissions` and no `globalVisibility`;
  - labels `"Owner"`, `"Member"` and `"Viewer"`.
- [x] Derive the tenants select, and the Tenant model enum and type.
- [x] Update `README.md`.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `apps/base-app/src/__tests__/industryConsumers.test.ts` | Invariant cases 1, 2 and 4, and the role-registry build errors |
| modify | unit | `apps/base-app/src/__tests__/roleRegistry.test.ts` | Invariant case 3. The preset also passes the existing "owner is top rank" rule. It also passes the membership guard (`packages/server-helpers/src/membershipGuard.ts` exports) with a standard registry configured through `setAuthConfig`: a member cannot assign roles, and the owner is the top owner. |
| run | regression | `typedConfigsShape.test.ts`, `rbacReadMatrix.test.ts`, `aiEmailDraftsFieldPermissions.test.ts`, `bulkReadPermissions.test.ts`, `parentScopedReads.test.ts`, `readGuardShapes.test.ts`, `cancelScheduledRoute.test.ts`, `tenantsStatusTransitions.test.ts`, `manageWorkspacePage.test.tsx` (`apps/base-app/src/__tests__/`) | Roles and tenants unchanged |
| run | regression | `packages/server-helpers/src/__tests__/membershipGuard.test.ts`, `apps/mcp-server/src/__tests__/` | The guards, and the MCP `require` of the registry |

**Proof:**

- red-green: `npx vitest run apps/base-app/src/__tests__/industryConsumers.test.ts apps/base-app/src/__tests__/roleRegistry.test.ts`. The new cases fail before and pass after. The old `roleRegistry` cases pass in both runs.
- green-green: `npx vitest run apps/base-app/src/__tests__/typedConfigsShape.test.ts apps/base-app/src/__tests__/rbacReadMatrix.test.ts` passes with zero snapshot updates. `preConversionConfigs.json` is unchanged.

**Invariant:** existing data stays valid, legacy values resolve fail-closed, and the preset is exactly the signed-off table.

1. **Select.** The options are `[{value:"weddings",name:{en:"Weddings",es:"Bodas"}}, {value:"gyms",name:{en:"Gyms",es:"Gimnasios"}}]`, and `defaultValue` is `"weddings"`. A `public` test entry `demo` is appended last. An `internal` test entry is not listed.
2. **Enum.** `Tenant.schema.path("industry").enumValues` is `["weddings","gyms","system","lovebooks","custom"]`. With `validateSync`:

   | `industry` | Result |
   |---|---|
   | `weddings` | no error |
   | `system` | no error |
   | `lovebooks` | no error |
   | `custom` | no error |
   | `wedding` | an `industry` error |
   | `demo` | an `industry` error |

3. **Preset.** `buildStandardRoles(["patients","visits"])` returns:

   | Role | Rank | Permissions |
   |---|---|---|
   | `owner` | 100 | `["*"]` |
   | `member` | 50 | `["patients:create","patients:read","patients:update","visits:create","visits:read","visits:update","tenants:read","userTenants:read","userPreferences:*"]` |
   | `viewer` | 10 | `["patients:read","visits:read","tenants:read","userPreferences:*"]` |

   No member or viewer permission matches `/^(tenants|userTenants|invites):(?!read$)/`. Apart from `userPreferences:*`, none matches `/:delete$|:\*$/` either.
4. **Legacy and unknown resolution.** Behaviour is defined, never undefined access:

   | Industry | Config map | Roles (`industryRoleRegistry[i]`) | `expandPermissions(i,"owner")` | `getRoleOptionsForIndustry(i)` | Home |
   |---|---|---|---|---|---|
   | `lovebooks` | common only | `undefined` | empty set (all access denied) | `[]` | `null` |
   | `custom` | common only | `undefined` | empty set | `[]` | `null` |
   | `no_such_industry` | common only | `undefined` | empty set | `[]` | `null` |

**Verification:**

- [x] The new tests pass, and the snapshot and fixture files are absent from `git diff --stat develop`.
- [x] The gate passes.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(industries): derive industry select, tenant enum and roles from the registry`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1); the reviewer checks the RBAC preset against the sign-off table
- [x] Review-driven changes reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 3: Dashboard nav buckets and config metadata derive from the registry

**Risk:** medium
**Mode:** afk
**Type:** frontend
**Model:** sonnet
**Success criteria:**

- A signed-in user of any registry industry sees their entry's nav categories: `navCategories`, or all its category keys when that is omitted.
- Weddings, gyms and system users see the same categories, order, nav groups and custom actions as today, plus the intended icons (Decision 4).
- Adding an industry needs no edit in `DashboardContext.tsx`.

**Commit message:** `refactor(dashboard): derive nav buckets and config metadata from the industry registry`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/industries/_core/dashboardNav.ts` | Pure and client-safe:<br>• `COMMON_NAV_CATEGORIES`, moved verbatim.<br>• `buildConfigMetadata(configs)` returns `{ icon, navParentDef, customActions? }` per category. `icon` comes from `config.data.icon`. `navParentDef` is keyed by `data.configName ?? data.name` as today (e.g. projects → `video_projects`). `customActions` is the local `itemsTable.customActions` only when an action holds a function value, which preserves today's `tasks` override.<br>• `buildConfigByTenant(enrichedConfigs, registry)` returns a `common` bucket filtered by `COMMON_NAV_CATEGORIES`, plus one bucket per registry key filtered by `navCategories ?? Object.keys(categories)`. It uses the same `.includes` filter over `Object.entries` as today.<br>• `emptyConfigByTenant(registry)` returns empty buckets per key. |
| modify | `apps/base-app/src/DashboardContext.tsx` | • Removes the 31 config imports, `iconOf`, `configMetadata`, `_allImportedConfigs`, and the hardcoded lists and keys.<br>• Uses `buildConfigMetadata(getConfigByCategory(response.value.industry))` and `buildConfigByTenant`.<br>• Adds `industry?: string` to `FilteredConfigsResponse.value`; the route already returns it.<br>• Keeps the `tenantsConfig` import for `emptyConfig`. |
| create | `apps/base-app/src/__tests__/dashboardNav.test.ts` | Characterization against the old map, the Invariant table, and the pinned icon gains |
| modify | `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` | In `registrationTouchpoints`, replace `dashboardContext` with `industryRegistry` (`apps/base-app/src/industries/registry.ts` plus the entry's `categories`). `rbacRegistry` becomes required only for `roles: "custom"`. |
| modify | `README.md` | Registry section: nav derivation, the `navCategories` default, and the icon source (intended change) |

**Steps:**

- [x] Before editing `DashboardContext.tsx`, write `dashboardNav.test.ts` with a **characterization case**. It rebuilds the old `configMetadata` from the same config imports (copied into the test). It asserts that the derived metadata for weddings matches every old key by reference: icon, `navParentDef` and `customActions`.
- [x] Implement `dashboardNav.ts` and rewire `DashboardContext.tsx`. `emptyConfig` and `loadingConfig` use `emptyConfigByTenant`.
- [x] Update the MCP touchpoints and `README.md`.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `apps/base-app/src/__tests__/dashboardNav.test.ts` | Invariant table, characterization, and the intended icon gains |
| run | regression | `apps/base-app/src/__tests__/dashboardContextResolution.test.tsx` | The provider still resolves tenants and configs |
| run | regression | `apps/mcp-server/src/__tests__/configMetaSchema.test.ts`, `metaSchemaGuard.test.ts` | The touchpoints reference existing files |
| run | unit | `apps/base-app/src/__tests__/industryRegistry.test.ts` | The import-graph guard now also covers `_core/dashboardNav.ts` |

**Proof:**

- red-green: `npx vitest run apps/base-app/src/__tests__/dashboardNav.test.ts` fails before (module missing) and passes after.
- green-green: `npx vitest run apps/base-app/src/__tests__/dashboardContextResolution.test.tsx apps/mcp-server/src/__tests__/configMetaSchema.test.ts` passes.

**Invariant:** nav and metadata match today, except for the pinned icon gains.

| Case | Expected |
|---|---|
| `weddings` bucket | `["tasks","addons","applied_addons","projects","weddings","interests","deliverables","applied_deliverables","shoot_sessions"]`. This is config order: common keys first, and `tasks` keeps its common slot. The characterization asserts that the old filter gives the same. |
| `gyms` bucket | `[]` |
| Test entry `demo` with `{a,b}` and no `navCategories` | `["a","b"]` |
| Weddings `tasks` | `icon === wedding_videography_tasks.data.icon` and `customActions === wedding_videography_tasks.itemsTable.customActions` |
| `emailIntegrations` | `customActions === undefined` |
| `contacts` | `navParentDef.key === "library"` |
| **Intended gains**: `applied_plans`, `applied_expenses`, `applied_addons`, `applied_deliverables` | `icon === <config>.data.icon`, and defined. The old map gave `undefined`. |

**Verification:**

- [x] The new and regression tests pass.
- [x] The gate passes, plus `npm run build` and the Vercel build. The client bundle must compile with no server-only module.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `refactor(dashboard): derive nav buckets and config metadata from the industry registry`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 1; review rounds: 2)
- [x] Review-driven changes reflected back into this plan file — review-driven: MCP `industryRegistry` touchpoint only confirms the registry file exists (`grepPattern: () => "industryList"`); verifying an entry's `categories` needs `configTools.ts` support (follow-up).
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 4: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** afk
**Model:** opus

**Overall success criteria:**

- Weddings, gyms and system behave as before. The snapshot and fixture files listed in Dependencies & Risks are untouched. The only visible change is the pinned icon gain (Decision 4).
- A new industry needs:
  - one entry file;
  - one import and one array element in `apps/base-app/src/industries/registry.ts`;
  - its config files;
  - its hand-written models, until `generated-models` lands.

  Everything else follows from those: its configs, home, nav, select option (if `public`), Tenant enum value and roles (`standard`). The test entries `demo` in `industryConsumers.test.ts` and `dashboardNav.test.ts` prove this.
- No role objects, models, mongoose or server-only modules are reachable from the registry (import-graph guard).
- The legacy values `lovebooks` and `custom` stay valid and resolve fail-closed.

**Steps:**

- [ ] Every preceding phase's Steps, Verification and Phase review checkboxes are ticked in the plan file
- [ ] The gate (typecheck, `npm test`, lint), `npm run build` and the Vercel build pass
- [ ] `git diff --stat develop -- apps/base-app/src/__tests__/fixtures apps/base-app/src/__tests__/__snapshots__ apps/base-app/src/__tests__/typedConfigsShape.test.ts apps/base-app/src/__tests__/rbacReadMatrix.test.ts` is empty
- [ ] End-to-end code review (opus) is **green with zero blocking findings and zero nits**. It covers:
  - cross-phase regressions;
  - the CLAUDE.md invariants;
  - the standard preset against the sign-off table;
  - the import direction and client-bundle rules;
  - the "Contract for later PRDs" as implemented.
- [ ] Any changes made in response to the final review reflected back into this plan file
- [ ] Overall success criteria met
- [ ] `.ai/` knowledge base: none exists in this repo, so no KB impact
- [ ] Orchestrator (user) explicitly approved the merge

## Documentation

| Change | Documentation location |
|---|---|
| Registry, entry fields, registration file and markers, category-key rules (Phase 1) | `README.md`, new section "Industry registry (adding an industry)" |
| `roles` custom/standard, the preset table, legacy industry behaviour (Phase 2) | `README.md`, same section |
| Nav derivation, the `navCategories` default, the icon source (Phase 3) | `README.md`, same section; MCP `registrationTouchpoints` in `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` |

## Knowledge Base Impact

_None. This repo has no `.ai/` knowledge base (CLAUDE.md). Phase 3 updates the architecture reference for agents (the MCP registration touchpoints)._

## Tests

| Phase | Kind | Behavior / scenario | Test file |
|---|---|---|---|
| Phase 1 | unit | Builder validation; key uniqueness; the derived map incl. legacy and unknown values; the import-graph guard | `apps/base-app/src/__tests__/industryRegistry.test.ts` |
| Phase 1 | regression | Configs and RBAC unchanged; MCP AST guard | `typedConfigsShape.test.ts`, `rbacReadMatrix.test.ts`, `apps/mcp-server/src/__tests__/metaSchemaGuard.test.ts` |
| Phase 2 | unit | Select options; Tenant enum incl. legacy; legacy resolution table; role-registry build errors | `apps/base-app/src/__tests__/industryConsumers.test.ts` |
| Phase 2 | unit | Standard preset table; rank and membership guards | `apps/base-app/src/__tests__/roleRegistry.test.ts` (appended) |
| Phase 2 | regression | Roles and tenants unchanged; membership guard | `rbacReadMatrix.test.ts`, `typedConfigsShape.test.ts`, `packages/server-helpers/src/__tests__/membershipGuard.test.ts` |
| Phase 3 | unit | Nav buckets and metadata match today; intended icon gains pinned; default nav | `apps/base-app/src/__tests__/dashboardNav.test.ts` |
| Phase 3 | regression | Dashboard provider; MCP touchpoints | `dashboardContextResolution.test.tsx`, `apps/mcp-server/src/__tests__/configMetaSchema.test.ts` |

## Human Summary

- **What and why.** Today a new industry means editing about eight files by hand, and some of them have already drifted (the Tenant model's type and enum disagree). This plan adds one typed industry registry with a single registration file, `apps/base-app/src/industries/registry.ts`. Configs, the home page, the nav, the "new workspace" select, the Tenant enum and roles are all derived from it. The follow-up PRD `generated-models` removes the need for hand-written models in simple categories. Together they prepare the POC scaffold command.
- **How the phases connect:**
  1. Create the registry and make the main config map read from it, proven identical to today.
  2. Move the workspace select, the Tenant enum and roles onto it. Old stored values (`lovebooks`, `custom`) stay valid; they get the common configs and no access. New simple industries get a standard least-privilege role set (owner, member, viewer).
  3. Make the dashboard nav read from it.
- **End result.** Adding an industry takes one entry file, one line in each of the two marked blocks of the registration file, and its config files. Models stay hand-written until `generated-models`.
- **Trade-offs:**
  - Roles stay out of the entry (only `"custom"` or `"standard"`), so they never reach the browser.
  - `generatedModels`, `features` and `branding` come in later plans as optional fields, without editing entries.
  - Four nav items gain the icon their config already declared.
  - Existing industry configs stay in `data/config/`; only their registry entries move to `src/industries/<key>/`.
