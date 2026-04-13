# Config Auto-Registration via Build-Time Codegen

## Problem

Every new config category requires **manual registration in 4 files**:

1. `apps/base-app/src/data/config/configs.ts` — import + `basicConfigs` + `dashboardConfig.<industry>`
2. `apps/base-app/src/data/models/models.ts` — import + `basicModels` entry
3. `apps/base-app/src/DashboardContext.tsx` — import + `configMetadata` + `_allImportedConfigs`
4. `apps/base-app/src/data/roles/registry.ts` — permissions per role per industry

This is error-prone (forgetting `DashboardContext.tsx` is the most common mistake — category silently doesn't render), tedious, and violates DRY. The information needed to populate all 4 files already exists in the config file itself — it just isn't declared there.

## Goal

**Create a config file → run one command → all 4 registration files are auto-generated.**

Zero manual editing of registration files. The codegen script validates everything at build time. CI catches drift.

## Approach: Build-Time Codegen

Chosen over runtime auto-discovery because:
- `DashboardContext.tsx` is a client component — can't use `fs`/glob at runtime
- Configs import React icons — dynamic `import()` breaks tree-shaking
- Next.js App Router has no stable "before first request" hook
- RBAC defaults that auto-apply silently are a security risk in a multi-tenant system
- Generated files are inspectable, diffable, and debuggable

See full trade-off analysis in the backend architect evaluation (conversation on 2026-04-10).

## Current State (snapshot)

| File | Lines | What it contains |
|---|---|---|
| `configs.ts` | 164 | 43 imports, `basicConfigs` (flat map), `dashboardConfig` (nested by industry: common/weddings/system/gyms), `getConfigByCategory()`, `homePageConfigs` |
| `models.ts` | 88 | 41 imports, `basicModels` (flat map) |
| `DashboardContext.tsx` | 579 | 28 config imports, `configMetadata` (icon/customActions extraction), `_allImportedConfigs` array, `navParentDef` auto-discovery loop, config fetch/enrichment pipeline |
| `registry.ts` | 490 | Type definitions, `industryRoleRegistry` (3 industries: system/weddings/gyms, 8+ roles with permissions, fieldPermissions, globalVisibility, inheritance) |

---

## Design Decisions

### 1. Embed `meta` in each config file

Add a top-level `meta` key to the `CategoryConfig` contract:

```typescript
// Example: addons.ts
export default {
  meta: {
    industries: ["common"],           // which dashboardConfig bucket(s)
    model: "addons",                  // collection name; omit if same as category name
    modelImport: "./Addon.model",     // path to model file (relative to models dir)
    rbac: {
      system: {
        owner: "*",                   // shorthand for "addons:*"
      },
      weddings: {
        owner: "*",
        admin: "*",
        projectDirector: ["read"],
        projectLead: ["read"],
      },
    },
  },
  data: { ... },
  forms: { ... },
  // ... rest unchanged
};
```

**Key rules:**
- `meta.industries` is required. No default — missing = generator fails loudly.
- `meta.rbac` is required. No silent defaults that grant access.
- `meta.model` defaults to `data.name` if omitted (most common case).
- `meta.modelImport` is only needed when the config introduces a new model.
- `meta.dashboardAlias` (optional) — for cases like `projects: videography_projects` in `dashboardConfig.weddings`.

### 2. Split generated vs hand-authored code

Each of the 4 registration files gets split into:
- A **generated file** (auto-generated, never hand-edit)
- The **original file** imports from the generated file and keeps all hand-authored logic

| Original file | Generated file | What's generated |
|---|---|---|
| `configs.ts` | `configs.generated.ts` | Imports, `basicConfigs`, `dashboardConfig` |
| `models.ts` | `models.generated.ts` | Imports, `basicModels` |
| `DashboardContext.tsx` | `generated-config-imports.ts` | Imports, `configMetadata`, `_allImportedConfigs` |
| `registry.ts` | `registry.generated.ts` | Base `industryRoleRegistry` (from `meta.rbac`) |

### 3. RBAC: generated base + manual overrides

`registry.generated.ts` produces the base permissions from `meta.rbac`. The hand-authored `registry.ts` imports it and merges manual overrides (fieldPermissions, globalVisibility, inheritance, scope-based access patterns):

```typescript
// registry.ts (hand-authored)
import { generatedRegistry } from "./registry.generated";
import { deepMerge } from "@moix197/helpers";

const overrides = {
  weddings: {
    owner: {
      globalVisibility: ["projects", "tasks"],
      fieldPermissions: {
        incomingEmails: { update: ["mailboxStatus"] },
        aiEmailDrafts: { update: ["editedReply", "status"] },
      },
    },
    videographer: {
      fieldPermissions: { /* ... complex scope-based access ... */ },
    },
  },
};

export const industryRoleRegistry = deepMerge(generatedRegistry, overrides);
```

This keeps simple cases (most categories) automated while preserving the complex hand-authored permissions (videographer fieldPermissions, scope-based comment access, etc.).

### 4. HomeConfig stays separate

`homePageConfigs` (`home_weddings.ts`, `home_gyms.ts`, `home_system.ts`) are a different shape (`HomeConfig`, not `CategoryConfig`). They stay manually registered — there are only 3 and they rarely change.

---

## Implementation Plan

### Phase 1: Add `meta` to the CategoryConfig contract

**Files to change:**
- `apps/base-app/src/types/configs.ts` — add `meta` type definition
- `apps/mcp-server/src/data/configMetaSchema.ts` — add `meta` to the meta-schema
- MCP `get_config_api` — document the `meta` key

**`meta` type:**
```typescript
type ConfigMeta = {
  industries: string[];                           // required
  model?: string;                                 // defaults to data.name
  modelImport?: string;                           // path to model file
  dashboardAlias?: string;                        // alias key in dashboardConfig
  rbac: Record<string, Record<string, string | string[]>>; // required
};
```

**Acceptance:** `get_config_api()` returns `meta` in the core tier as required.

---

### Phase 2: Migrate all 41 existing configs to include `meta`

This is mechanical. For each config:

1. Look up which industry buckets it appears in (`dashboardConfig` in `configs.ts`)
2. Look up its model key and import path (`basicModels` in `models.ts`)
3. Look up its RBAC permissions per role per industry (`registry.ts`)
4. Add the `meta` block to the config file

**Migration script approach:**
- Write a one-time `tsx` script that reads `configs.ts`, `models.ts`, and `registry.ts`
- Cross-references each category to extract industry, model, and base RBAC
- Outputs the `meta` block for each config (or patches the files directly)

**Ordering:** Migrate in batches by industry:
1. Common configs (19 categories) — largest batch, simplest RBAC
2. Weddings configs (7 categories) — most complex RBAC (8 roles)
3. System configs (1 category: books)
4. Gyms configs (1 category: transactions — already in common, just has extra gym roles)

**Acceptance:** All 41 configs have a `meta` block. `validate_config` still passes for all.

---

### Phase 3: Build the codegen script

**Location:** `packages/codegen/src/generate-registrations.ts`

**New package:** `@moix197/codegen` (internal, not published)

**What the script does:**

1. **Scan** — glob `apps/base-app/src/data/config/*.ts`, dynamic-import each (via `tsx` — needed because configs import React icons)
2. **Validate** — for each config:
   - `meta` exists and has `industries` + `rbac`
   - Every industry in `meta.industries` is a known industry
   - Every role in `meta.rbac` exists in the canonical role list
   - If `meta.modelImport` is set, the file exists
3. **Generate 4 files:**

#### `configs.generated.ts`
```typescript
// AUTO-GENERATED — do not edit. Run `pnpm generate` to regenerate.
import books from "./books";
import plans from "./plans";
// ... 41 more

export const basicConfigs = { books, plans, ... };

export const dashboardConfig = {
  common: { users, payments, ... },
  weddings: { projects: videography_projects, ... },
  system: { books },
  gyms: { transactions },
};
```

#### `models.generated.ts`
```typescript
// AUTO-GENERATED — do not edit. Run `pnpm generate` to regenerate.
import BookModel from "./Books.model";
// ... deduplicated by meta.model

export const basicModels = { books: BookModel, ... };
```

#### `generated-config-imports.ts` (for DashboardContext)
```typescript
// AUTO-GENERATED — do not edit. Run `pnpm generate` to regenerate.
import addonsConfig from "@/data/config/addons";
// ... all configs

export const configMetadata: Record<string, any> = {
  addons: { icon: (addonsConfig.data as any)?.icon },
  tasks: {
    icon: (wedding_videography_tasks.data as any)?.icon,
    customActions: wedding_videography_tasks.itemsTable?.customActions,
  },
  // ...
};

export const allImportedConfigs = [addonsConfig, ...];
```

#### `registry.generated.ts`
```typescript
// AUTO-GENERATED — do not edit. Run `pnpm generate` to regenerate.
export const generatedRegistry = {
  system: {
    owner: { key: "owner", label: "owner", permissions: ["books:*", "plans:*", ...] },
    user: { key: "user", label: "user", permissions: ["plans:*", ...] },
  },
  weddings: { ... },
  gyms: { ... },
};
```

4. **Exit non-zero** on any validation failure (CI catches it)

**Acceptance:** Running `pnpm generate` produces 4 files that, when imported by the original files, produce identical runtime behavior.

---

### Phase 4: Rewire the 4 original files to import from generated

#### `configs.ts` → slim version
```typescript
// Hand-authored — business logic only
import { basicConfigs, dashboardConfig } from "./configs.generated";
import type { DashboardConfigs, HomeConfig } from "@/types/configs";

// Home configs stay manual (different shape, only 3 files)
import homeWeddings from "./home_weddings";
import homeGyms from "./home_gyms";
import homeSystem from "./home_system";

function getConfigByCategory(tenantIndustry: string): DashboardConfigs {
  return {
    ...dashboardConfig.common,
    ...(tenantIndustry ? dashboardConfig[tenantIndustry as keyof typeof dashboardConfig] : {}),
  } as DashboardConfigs;
}

const homePageConfigs = { weddings: homeWeddings, gyms: homeGyms, system: homeSystem };

export function getHomeConfig(industry: string): HomeConfig | null {
  return homePageConfigs[industry as keyof typeof homePageConfigs] || null;
}

export { basicConfigs, getConfigByCategory };
```

#### `models.ts` → one-liner
```typescript
export { basicModels } from "./models.generated";
```

#### `DashboardContext.tsx` → remove 60+ lines of imports/metadata
```typescript
// Replace lines 35-117 with:
import { configMetadata, allImportedConfigs } from "./generated-config-imports";

// navParentDef auto-discovery loop moves into the generated file
// (or stays here importing from allImportedConfigs — either works)

// Rest of file unchanged (fetchFilteredConfigs, cache, race conditions, etc.)
```

#### `registry.ts` → generated base + overrides
```typescript
import { generatedRegistry } from "./registry.generated";
import { deepMerge } from "@moix197/helpers";

// Type definitions stay here (Permission, RoleTemplate, etc.)
// ...

// Manual overrides for complex cases
const overrides = {
  weddings: {
    owner: {
      globalVisibility: ["projects", "tasks"],
      fieldPermissions: { /* ... */ },
    },
    powerAdmin: { inherits: ["owner"], globalVisibility: ["projects", "tasks"] },
    // ... videographer, editor fieldPermissions
  },
};

export const industryRoleRegistry = deepMerge(generatedRegistry, overrides);
```

**Acceptance:** App builds and behaves identically. All existing tests pass. `validate_config` passes for all 41 categories.

---

### Phase 5: Wire into build pipeline + CI

1. **`turbo.json`** — add `generate` task, `build` depends on it:
   ```json
   {
     "tasks": {
       "generate": {
         "outputs": [
           "apps/base-app/src/data/config/configs.generated.ts",
           "apps/base-app/src/data/models/models.generated.ts",
           "apps/base-app/src/generated-config-imports.ts",
           "apps/base-app/src/data/roles/registry.generated.ts"
         ]
       },
       "build": { "dependsOn": ["^build", "generate"] }
     }
   }
   ```

2. **`package.json`** (root) — add `"generate": "turbo generate"` script

3. **CI check** — after `generate`, run `git diff --exit-code` on generated files. If they differ from what's committed, fail the build with a clear message: "Generated files are out of date. Run `pnpm generate` and commit."

4. **Pre-commit hook** (optional, via Husky/lint-staged) — auto-run `generate` on commit if any `*.ts` in `apps/base-app/src/data/config/` changed.

**Acceptance:** CI pipeline catches a missing `pnpm generate` and fails with actionable message.

---

### Phase 6: Update tooling and docs

1. **`new-config-category` skill** — simplify steps. Remove "register in 4 files" steps. Replace with "add `meta` to config, run `pnpm generate`, run `validate_config`."

2. **`validate_config` MCP tool** — update to check `meta` presence and validity (industries exist, rbac roles exist). Optionally check that generated files are in sync.

3. **`CLAUDE.md`** — update registration touchpoints section. Add: "Never manually edit `*.generated.ts` files. Run `pnpm generate` after creating/modifying configs."

4. **Update `get_config_api`** meta-schema to include `meta` as a core-tier required key.

**Acceptance:** Creating a new config category requires editing exactly 1 file (the config itself) + running 1 command (`pnpm generate`). The `new-config-category` skill reflects this.

---

## Phase Summary

| Phase | What | Effort | Risk |
|---|---|---|---|
| 1 | Add `meta` type to contract + MCP | Small | Low |
| 2 | Migrate 41 configs (scriptable) | Medium (tedious) | Low |
| 3 | Build codegen script | Medium | Medium — must produce identical output |
| 4 | Rewire 4 files to import from generated | Medium | Medium — must not break runtime |
| 5 | CI + build pipeline integration | Small | Low |
| 6 | Update skill, MCP tools, CLAUDE.md | Small | Low |

**Total estimate:** ~3-5 days focused work. Phase 2 (migration) is the most tedious but lowest risk. Phase 3+4 are the core engineering work.

## Edge Cases & Gotchas

- **`dashboardAlias`**: Some configs are registered under a different key in `dashboardConfig` (e.g., `projects: videography_projects`, `tasks: wedding_videography_tasks`). The `meta.dashboardAlias` field handles this.
- **Multi-config single-model**: Multiple configs can share one model (e.g., `expenses` and `expensesModels` may share a collection). Only one `modelImport` entry per unique model — the generator deduplicates.
- **RBAC `fieldPermissions` and `globalVisibility`**: These are too complex and security-sensitive to auto-generate from config meta. They stay in the hand-authored overrides in `registry.ts`.
- **Role `inherits`**: Inheritance chains (e.g., `powerAdmin` inherits from `owner`) are hand-authored in overrides, not in config meta.
- **`configMetadata` special cases**: `tasks` has `customActions` extracted alongside `icon`. The generator must handle per-category metadata extraction rules, not just icons.
- **React icon imports in codegen**: The generator script must use `tsx` (not `ts-node` or `node`) because configs import React icon components.
- **`homePageConfigs`**: Separate shape (`HomeConfig`), stays manually registered. Only 3 files.
- **Generated files in git**: They will show up in diffs. This is intentional — they're auditable. Add a comment header (`// AUTO-GENERATED`) so reviewers know to skip them.

## Out of Scope

- **Runtime auto-discovery** — ruled out for reasons above.
- **HomeConfig generation** — only 3 files, different shape, not worth the complexity.
- **GlobalConfig** (`aiEmailConfig.ts`) — different shape, single file.
- **Auto-generating model files** (the `.model.ts` Mongoose schemas) — these require domain knowledge and are not derivable from config.
- **Auto-generating API routes** — routes are already auto-generated by the config system at runtime; this plan only addresses the registration ceremony.
