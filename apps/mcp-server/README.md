# timioo MCP Server

Config-aware MCP server for the timioo platform. Provides tools and resources that expose config categories, RBAC, models, packages, and search — so Claude Code can understand the codebase without reading raw files.

## Setup

```bash
cd apps/mcp-server
npm install
npm run dev     # starts the server via tsx
npm run compile # builds to dist/
```

## Architecture

- **Tools** (`src/tools/`) — callable actions that return structured data
- **Resources** (`src/resources/`) — read-only data exposed as MCP resources
- **Loaders** (`src/loaders/`) — load and cache configs, models, packages from the base-app
- **Utils** (`src/utils/`) — sanitization, trust labels

All config data is loaded via dynamic import from `apps/base-app/src/data/config/configs.ts` with React icon stubs to avoid needing a React environment.

## API / Available Tools

### Config Tools (`configTools.ts`)

| Tool | Description |
|---|---|
| `list_configs` | List all config category names, optionally filtered by industry |
| `get_config` | Get summary or raw config for a specific category |
| `get_lifecycle_hooks` | Get lifecycle hooks for a category |
| `list_industries` | List all known industry keys |
| `get_industry_config` | Get resolved config map for an industry |
| `diff_industry_configs` | Structural diff between two industries for specific categories |
| `get_config_api` | Get the CategoryConfig meta-schema contract (the authoritative config API reference) |
| `validate_config` | Validate a config category: shape, sub-keys, hook types, and registration touchpoints |

#### `get_config_api`

Returns the meta-schema contract for CategoryConfig. Three modes:

- **No args** — full summary: all 6 tiers with key names/types/counts, hook phases, registration touchpoints
- **`key`** — detail for one top-level key: full sub-keys, hook type enums if applicable, example configs
- **`tier`** — all keys in a specific tier (`core`, `presentation`, `lifecycle`, `ui-extensions`, `access-control`, `rare`)

Source of truth: `src/data/categoryConfigMetaSchema.ts` (grounded in empirical survey of all 41 CategoryConfig files).

#### `validate_config`

Validates a config category against the meta-schema. Three checks:

1. **Shape** — verifies required fields (`data.name`, `singularName`, `pluralName`), warns if both `forms` and `itemsTable` absent, flags unknown top-level keys
2. **Sub-keys** — validates `data.*` fields and lifecycle hook `type` values against known enums
3. **Registrations** — checks that the category is registered in `configs.ts`, `DashboardContext.tsx`, and `registry.ts`; reports errors with exact fix suggestions

### Explain Tools (`explainTools.ts`)

| Tool | Description |
|---|---|
| `explain_category` | Full explanation of a config category: schema, hooks, RBAC, data quality |

### RBAC Tools (`rbacTools.ts`)

| Tool | Description |
|---|---|
| `get_rbac` | Get RBAC registry for an industry |

### Schema Tools (`schemaTools.ts`)

| Tool | Description |
|---|---|
| `get_schema` | Get Mongoose model schema (fields, indexes) |

### Search Tools (`searchTools.ts`)

| Tool | Description |
|---|---|
| `search_configs` | Search across all configs for a field, option, or pattern |
| `search_helpers` | Search helper packages for existing utilities |
| `find_owner` | Find where a symbol is defined |

### Package Tools (`packageTools.ts`)

| Tool | Description |
|---|---|
| `list_packages` | List all monorepo packages |
| `get_component_api` | Get props/API for a UI component |

## Testing

```bash
npx vitest run
```

Tests live in `src/__tests__/`. Current test suites:
- `sanitize.test.ts` — sanitization utility (pure functions)
- `explainCategory.test.ts` — explain_category output shape with DI mocks
- `configMetaSchema.test.ts` — meta-schema integrity, get_config_api output shape, validate_config check logic
