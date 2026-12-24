# timioo MCP Server

Config-aware MCP server for the timioo platform. Provides tools and resources that expose config categories, RBAC, models, packages, and search — so Claude Code can understand the codebase without reading raw files.

## Setup

```bash
cd apps/mcp-server
npm install
npm run dev     # starts the server via tsx
npm run compile # builds to dist/
```

### Transport environment

| Variable | Default | Description |
|---|---|---|
| `MCP_TRANSPORT` | `stdio` | `stdio` or `http` |
| `MCP_HOST` | `127.0.0.1` | Bind address for the HTTP transport (empty = default) |
| `MCP_PORT` | `5050` | Port for the HTTP transport |

The HTTP transport has no authentication. Binding to a non-loopback `MCP_HOST` (e.g. `0.0.0.0`) exposes it to the network at the operator's own risk.

Docker (`docker compose -f docker-compose.mcp.yml up --build`): the image holds the repo source and runs it with `tsx`, because the server imports the base-app configs and parses the models and packages at runtime; rebuild it after a config change. The container sets `MCP_HOST=0.0.0.0` (loopback inside the container is unreachable through a published port) and publishes the port on the host loopback only (`127.0.0.1:5050:5050`). Since the transport is unauthenticated, never publish it on a public interface or put it behind a proxy without auth.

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
3. **Registrations** — checks that the category is registered in `configs.ts`, `rbacRegistry`, `industryRegistry`, and `basicModels`; reports errors with exact fix suggestions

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
| `find_owner` | Find where a symbol is defined |

### Package Tools (`packageTools.ts`)

| Tool | Description |
|---|---|
| `list_packages` | List all monorepo packages |
| `search_helpers` | Search helper packages for existing utilities |
| `get_component_api` | Get props/API for a UI component |

### Cache

| Tool | Description |
|---|---|
| `cache_bust` | Clear all cached data (configs, RBAC, model schemas); defined in `schemaTools.ts` |

## Resources

| URI | Description |
|---|---|
| `config://categories` | All config category names |
| `config://category/{name}` | Summary of one category config |
| `config://category/{name}/raw` | Raw config of one category |
| `config://lifecycle/{name}` | Lifecycle hooks of one category |
| `rbac://registry` | RBAC registry |
| `rbac://industry/{industry}` | RBAC for one industry |
| `schema://models` | Model names |
| `schema://model/{name}` | Schema of one model |
| `packages://registry` | Monorepo package registry |
| `packages://helpers` | `@moix197/helpers` exports |
| `packages://base-ui/components` | `@moix197/base-ui` component list |
| `packages://base-ui/component/{name}` | One base-ui component |
| `packages://dashboard/hooks` | `@moix197/dashboard` hooks |
| `tenant://rules` | Tenant hierarchy, `useDashboardData` pattern and industry config rules |
| `env://documentation` | Environment variable documentation |

## Testing

```bash
npx vitest run
```

Tests live in `src/__tests__/`. Current test suites:
- `sanitize.test.ts` — sanitization utility (pure functions)
- `explainCategory.test.ts` — explain_category output shape with DI mocks
- `configMetaSchema.test.ts` — meta-schema integrity, get_config_api output shape, validate_config check logic
- `packageRegistry.test.ts` — guards the package registry snapshot (see below)
- `envResources.test.ts` — guards the env-var documentation snapshot (see below)
- `metaSchemaGuard.test.ts` — guards the config meta-schema snapshot (see below)

## Keeping snapshot data fresh

Most MCP data is loaded **live** at runtime — configs (dynamic import), RBAC, and AST-derived models are read fresh on each request, so they stay accurate automatically as the codebase changes. No maintenance needed.

Three files are exceptions: they are **hand-maintained snapshots** that the server cannot derive live, so they can silently **drift** out of sync with the source of truth. Each is protected by a guard test that fails on drift. Run all guards with:

```bash
npx turbo run test --filter=@moix197/mcp-server
```

### `src/loaders/packageRegistry.ts`

- **Holds** — the typed list of monorepo packages (`name` / `category` / `description` / `barrelPath`) surfaced by `list_packages` and `search_helpers`.
- **Drifts when** — a package is added, removed, or renamed, or a barrel (`index.ts`) path changes.
- **Guard** — `src/__tests__/packageRegistry.test.ts`: asserts every entry's barrel resolves on disk, every `packages/<dir>` with a root `index.ts` is either registered or in the `EXCLUDE` allowlist (`[rate-limit, test-utils]`), `EXCLUDE` entries resolve and don't overlap registered ones, and each entry's `name` matches the on-disk `package.json` name.

### `src/resources/envResources.ts`

- **Holds** — the env-var documentation exposed via the `env://documentation` MCP resource.
- **Drifts when** — `apps/base-app/.env.example` gains or loses an active (non-comment) var.
- **Guard** — `src/__tests__/envResources.test.ts`: bidirectional check — every active var in `.env.example` is documented or listed in `ENV_DOC_INTENTIONAL_OMISSIONS` (`[PAYMENTS_PUBLIC_BASE_URL, MONGO_URI]`), and no documented var is stale (absent from `.env.example`).

### `src/data/categoryConfigMetaSchema.ts`

- **Holds** — the survey of the config meta-schema contract (`totalCategoryConfigs`, per-key tier/type/usage counts, `exampleConfigs`, `surveyDate`) surfaced by `get_config_api` and `validate_config`.
- **Drifts when** — configs are added/removed or a top-level key is introduced/dropped.
- **Guard** — `src/__tests__/metaSchemaGuard.test.ts`: asserts `totalCategoryConfigs` (currently 33, core's own; an app's categories are not counted) equals the count from the loader's enumeration (`basicConfigs ∪ dashboardConfig` in `configs.ts`, parsed via AST), and that the documented top-level keys equal the union of real top-level keys (with a scoped `KNOWN_TOP_LEVEL_ZERO_USE` allowlist for `afterUpdate`).

These guards fail CI and local runs on drift. **The fix is to update the snapshot** to match the source of truth — for a new package, register it in `packageRegistry.ts` or add it to the documented `EXCLUDE` allowlist. Never weaken or skip the test to make it pass.
