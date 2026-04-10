# CategoryConfig Meta-Schema & MCP Validation Tools

## Problem

Creating a new config category in `apps/base-app/src/data/config/*.ts` is error-prone:

1. **Registration is scattered across 5 files** and developers consistently forget one — most commonly `apps/base-app/src/DashboardContext.tsx`, which causes the category to silently fail to render in navigation.
2. **There is no documented "config API"**. The `CategoryConfig` TypeScript type at `apps/base-app/src/types/configs.ts` has a `[key: string]: any` catch-all, so it's useless as a contract. Developers read existing configs to guess the shape.
3. **The MCP server has 7 config-related tools but none return the meta-schema** — i.e., "what are the valid top-level keys, which are required, what do they do, which configs already use each."
4. **The existing `new-config-category` skill** documents the 8-step workflow but is not enforced and has no automated verification — devs don't invoke it, and if they do, they still check registrations by hand.

## Goals

1. Build a data-driven meta-schema for `CategoryConfig` grounded in the empirical survey of all 44 config files (not a hand-curated guess).
2. Expose it via a new MCP tool (`get_config_api`) so devs can discover the contract without reading source files.
3. Build a validator (`validate_config`) that catches the exact failure mode — "category created but not registered in all touchpoint files" — with exact-line fix suggestions.
4. Enforce usage of the skill and the new MCP tools in `CLAUDE.md` so future work doesn't regress.

**Out of scope for this plan**: `HomeConfig` (the 3 `home_*.ts` files) and `GlobalConfig` (`aiEmailConfig.ts`). They have distinct shapes and low pain. Revisit after v1 proves out.

## Empirical Ground Truth (from survey of 44 configs)

- **41 files are CategoryConfig shape** (have `data`). 3 are HomeConfig, 1 is GlobalConfig.
- **Only 3 keys are ~universally required**: `data.name` (41/41), `data.singularName` (40/41), `data.pluralName` (40/41).
- **Top-level key frequencies** (CategoryConfig only):
  - `data` 100% · `forms` 90% · `itemsTable` 78% · `beforeNew` 49%
  - `afterNew` 41% · `afterDelete` 24% · `postCreationBehavior` 15% · `preventNewItemFromCategoryPage` 15%
  - `access` 10% · `views` 12% · `visibility` 7% · `accessMirroring` 7% · `commandPaletteConfig` 7%
  - `beforeUpdate` 7% · `afterUpdate` 7% · `filters` 5% · `defaultFilters` 5%
  - Rare (1 config each): `statusColors`, `createAction`, `endpoints`, `skipRoleCheckForCreate`, `requireMembershipToUpdate`, `scopeField`
- **Hook type enumerations observed in practice**:
  - `beforeNew`: `addValue`, `preventDuplicateCreate`, `validateItemsLimit`, `ensureSingleDefault`
  - `afterNew`: `newItem`, `newItemsFromArray`, `updateItem`, `deleteItem`, `sendNotification`, `sendEmail`, `scheduleJob`, `broadcastRefetch`, `addValue`
- **Range**: smallest config has 2 top-level keys (`expensesModels`), largest has 14 (`wedding_videography_tasks`).
- **Legitimate minimal exceptions**: `expensesModels` (2 keys), `fileSystem` (2 keys) — must not be flagged as errors.

## Design Decisions

### 1. Layered (tiered) schema, not flat

Instead of "everything optional except 3 fields," keys are grouped into tiers so validation produces meaningful signal:

| Tier | Keys | Rule |
|---|---|---|
| **core** | `data.name`, `data.singularName`, `data.pluralName` | Missing → error |
| **presentation** | `forms`, `itemsTable` | Missing both → warning (90%/78% adoption; `expensesModels`/`fileSystem` are exceptions) |
| **lifecycle** | `beforeNew`, `afterNew`, `beforeUpdate`, `afterUpdate`, `afterDelete` | No presence rule; hook `type` values validated against enum when present |
| **ui-extensions** | `views`, `filters`, `commandPaletteConfig`, `postCreationBehavior`, `preventNewItemFromCategoryPage`, `statusColors`, `defaultFilters` | Optional, documented |
| **access-control** | `access`, `visibility`, `accessMirroring`, `requireMembershipToUpdate`, `skipRoleCheckForCreate` | Optional, documented |
| **rare** | `endpoints`, `createAction`, `scopeField` | Documented with "used-by" pointer to the 1–2 example configs |

### 2. Meta-schema is the new source of truth

The TypeScript `CategoryConfig` type is too loose. The meta-schema file (a static TS object in the MCP server) becomes the authoritative contract. For each key it records:

```ts
{
  name: "commandPaletteConfig",
  type: "object",
  tier: "ui-extensions",
  required: false,
  description: "...",
  usedByCount: 3,
  exampleConfigs: ["weddings", "videography_projects", "wedding_videography_tasks"],
  subKeys?: { ... }
}
```

The "used-by" pointer is the killer feature — devs jump to a real example instead of guessing.

### 3. Registration touchpoints (5 files)

Every new CategoryConfig must be registered in:

| # | File | What to add | Required |
|---|---|---|---|
| 1 | `apps/base-app/src/data/config/configs.ts` | Import + `basicConfigs` entry + `dashboardConfig.<industry>` entry | Always |
| 2 | `apps/base-app/src/data/models/models.ts` | Import + `basicModels` entry | Only if new Mongo model |
| 3 | `apps/base-app/src/DashboardContext.tsx` | Import + `_allImportedConfigs` + `configMetadata` entry | Always |
| 4 | `apps/base-app/src/data/roles/registry.ts` | `category:*` or explicit action perms on every role per relevant industry | Always |
| 5 | `apps/base-app/src/data/config/configs.ts` `homePageConfigs` | N/A for CategoryConfig | Never (HomeConfig only) |

`validate_config` greps each of these for the category name and reports what's missing with the exact line to add.

### 4. Unknown keys → warning

If a config has a top-level key not in the meta-schema, `validate_config` reports a `warning` with text like *"unknown key `customThing` — if this is intentional, add it to `categoryConfigMetaSchema.ts`."* This catches typos and forces the meta-schema to stay current as new patterns emerge.

### 5. Explicitly out of scope

- Tightening the `CategoryConfig` TypeScript type — would cascade edits across 40+ files for marginal gain once the validator exists.
- `HomeConfig` and `GlobalConfig` — separate shapes, low pain, revisit later.
- Auto-applying registration fixes — v1 reports, doesn't edit.
- Validating `data.model` references against the Mongoose model registry — future enhancement.

## Deliverables

### D1 — Meta-schema data file

**Path**: `apps/mcp-server/src/data/categoryConfigMetaSchema.ts`

Static TypeScript object encoding:
- 6 tiers (core, presentation, lifecycle, ui-extensions, access-control, rare)
- Every top-level key observed in the 41 CategoryConfig files with: type, tier, required, description, `usedByCount`, `exampleConfigs[]`
- Sub-key shapes for `data`, `forms`, `itemsTable` (each with frequency + description)
- Hook type enumerations for `beforeNew`, `afterNew`, `beforeUpdate`, `afterUpdate`, `afterDelete`
- Registration touchpoint definitions (file path, pattern to grep, fix-suggestion template)

This file is referenced by both `get_config_api` and `validate_config`. No runtime dependencies outside the MCP server.

### D2 — `get_config_api` MCP tool

**Path**: `apps/mcp-server/src/tools/configTools.ts` (new registration in `registerConfigTools`)

**Signature**:
```ts
get_config_api({ key?: string, tier?: string })
```

**Behavior**:
- No args → full meta-schema summary (all tiers, all keys, with counts but not full sub-key detail)
- `key` → detail for one top-level key (full sub-keys, hook enums if applicable, examples)
- `tier` → all keys in that tier

Output wrapped with `withTrustLabel(..., "curated", "high")` since it's hand-curated, not dynamically imported.

### D3 — `validate_config` MCP tool

**Path**: `apps/mcp-server/src/tools/configTools.ts`

**Signature**:
```ts
validate_config({ category: string })
```

**Three checks**:

1. **Shape check** — load the config via existing `getConfigs()`. Verify `data.name`/`singularName`/`pluralName` present (error if missing). Warn if both `forms` and `itemsTable` are absent. Report unknown top-level keys as warnings.

2. **Sub-key check** — walk the config against the meta-schema:
   - Validate `data.*` sub-keys against the enumeration
   - For each lifecycle hook array, validate each hook's `type` against the corresponding enum (`addValue`, `newItem`, etc.)
   - Report unknown hook types as warnings

3. **Registration scan** — for each of the 4 in-scope touchpoint files, grep for the category name. For each miss, produce a diagnostic like:

   ```
   error: category "newThing" not registered in DashboardContext.tsx
   fix: add `import newThingConfig from "@/data/config/newThing";` at line ~62,
        add `newThing: { icon: (newThingConfig.data as any)?.icon },` to configMetadata,
        add `newThingConfig,` to _allImportedConfigs
   ```

**Output shape**:
```ts
{
  category: "newThing",
  shape: "category",
  checks: {
    shape: { status: "ok" | "warning" | "error", messages: [...] },
    subKeys: { status, messages },
    registrations: { status, messages }
  },
  summary: { errors: N, warnings: M }
}
```

### D4 — Tests

**Path**: `apps/mcp-server/src/__tests__/configTools.test.ts` (new file; existing file may be split)

Cases:
- Meta-schema integrity: every `exampleConfigs` entry actually exists in the config folder; every tier has ≥1 key; no duplicate key names across tiers.
- `get_config_api` output shape: returns correct structure with no args, with `key`, with `tier`.
- `validate_config` happy paths: `addons`, `weddings`, `fileSystem` (minimal-legit) all pass (fileSystem should get a `warning` for missing `itemsTable`, not an error).
- `validate_config` failure path: fixture config with missing `data.name` → error. Fixture with a nonsense hook type → warning. Fixture not registered in `DashboardContext.tsx` → error with fix suggestion.

Tests use the existing Vitest setup and DI pattern.

### D5 — Skill update

**Path**: `.claude/skills/new-config-category/SKILL.md`

Changes:
- **Step 1 becomes**: "Call `get_config_api` to review the contract." (Replaces the current "read the TypeScript type file" implicit guidance.)
- **Step 2 becomes**: "Call `get_config_api({ key: '<tier of interest>' })` and `explain_category` on a similar existing config for examples."
- **Final step becomes**: "Call `validate_config({ category: '<new-category>' })` and resolve any errors or warnings it reports." (Replaces the manual 4-file verification checklist.)
- Preserve the existing step-by-step structure; do not rewrite from scratch.

### D6 — `CLAUDE.md` enforcement rules

**Path**: `CLAUDE.md` (repo root)

Add to the "Important notes and rules" section:

- **Always invoke the `new-config-category` skill when creating a new config category.** Do not create config files, models, or registration edits by hand.
- **Always call `get_config_api` before writing any new config or touching an existing one's top-level shape.** This is the authoritative contract — the TypeScript type is intentionally loose and is not the source of truth.
- **Always call `validate_config` after editing a config file or any of its registration touchpoints** (`configs.ts`, `models.ts`, `DashboardContext.tsx`, `registry.ts`). Resolve errors before considering the task complete.

Add to section 6 ("MCP Server — Mandatory Usage") so the new tools appear in the "When you need to..." table alongside the existing ones.

### D7 — MCP server README update

**Path**: `apps/mcp-server/README.md`

Add entries for `get_config_api` and `validate_config` to the API / Available Tools section per the CLAUDE.md rule to update the relevant README after executing a plan.

## Implementation Order

1. **D1** — Meta-schema data file (everything depends on it)
2. **D2** — `get_config_api` (simple; proves the meta-schema file is usable)
3. **D3** — `validate_config` (core value)
4. **D4** — Tests (run alongside D2/D3 where possible; batch at the end if not)
5. **D5** — Skill update
6. **D6** — CLAUDE.md rules
7. **D7** — README

## Risks & Mitigations

- **Meta-schema drift**: if devs add a new top-level key to a config without updating the meta-schema, `validate_config` will flag it as a warning — which is the intended enforcement mechanism, not a bug.
- **False positives on minimal configs**: `expensesModels` and `fileSystem` are legit. Covered by test cases; the "presentation tier warning" is specifically a warning not an error.
- **Registration scan false negatives**: grep-based scan could miss unusual registration patterns. Mitigation: tests assert known-good configs (`addons`, `weddings`) pass the scan; if future registration refactors change patterns, tests will catch the drift.
- **TypeScript type divergence**: the loose `CategoryConfig` type and the meta-schema could drift apart. Accepted — the meta-schema is explicitly the source of truth going forward, and a future cleanup task can tighten the TS type once the meta-schema has been proven for a few months.

## Success Criteria

- `get_config_api` returns complete, accurate meta-schema for all 41 CategoryConfig files in the survey.
- `validate_config` on `addons`, `weddings`, `contacts` returns `ok` with zero errors.
- `validate_config` on `fileSystem` returns `warning` (missing `itemsTable`) with zero errors.
- `validate_config` on a category deliberately removed from `DashboardContext.tsx` returns an `error` naming the file and providing an exact-line fix.
- Running the `new-config-category` skill end-to-end on a fresh category leaves `validate_config` in a passing state.
- `CLAUDE.md` references the skill and both tools as mandatory.
