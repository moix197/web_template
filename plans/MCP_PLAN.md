# MCP Server Plan — Revised (Architecture Review Applied, Round 2)

## Context

Add a custom MCP server to the monorepo that exposes internal project knowledge — Mongo schemas, RBAC structure, SaaS config engine, industry configs, tenant rules, environment variable documentation, and curated internal package APIs — making it available to Claude Code locally.

**Goal:** Claude reliably understands codebase rules, package APIs, and infrastructure patterns without requiring full application runtime execution. Live DB access is secondary.

**Constraints:**
- Own app: `apps/mcp-server/` with own Docker image `Dockerfile.mcp`
- NOT deployed to VPS — do not touch `deploy-staging.yml` or `deploy-production.yml`
- Excluded from turbo build pipeline: no `build` script (primary) + `--filter='!mcp-server'` in CI (explicit guard)
- LOCAL-ONLY primary use case; Docker is secondary
- No mutating operations ever. All tools strictly read-only
- Live MongoDB access deferred to v1.5+; if added, must be read-only connection

---

## Code Reuse Strategy

The MCP server is not a reimplementation of Timioo's logic. It is a read-only introspection layer over the existing system.

Whenever possible, the MCP should reuse Timioo's existing source-of-truth modules rather than duplicating logic. However, the MCP must remain lightweight and side-effect free, so reuse must follow strict rules.

**Reuse Principle:** Reuse facts, but build new presentation and synthesis.

Existing Timioo modules provide authoritative facts about the system: config registries, RBAC registry, model definitions, helper utilities, package metadata, queue definitions. The MCP layer then converts those facts into structured tool responses, summaries, ranked search results, synthesized explanations, and trust-labeled outputs.

**Dynamic over enumerated** — MCP tools must never hardcode lists of 
config properties, hook names, field names, or permission keys. 
Always derive them from the source data structure at runtime. 
Hardcoded enumerations create maintenance debt and will silently 
omit new additions.

### Safe Reuse (Preferred)

The MCP should reuse existing code when it is pure (no side effects), read-only, stable, and a single source of truth.

| Module | Why reuse |
|--------|-----------|
| `basicConfigs` / `getConfigByCategory` | Canonical config registry |
| `industryRoleRegistry` | RBAC source of truth |
| `packages/*/package.json` | Authoritative package metadata |
| `@moix197/helpers` | Pure utility functions |
| Queue constants (`QUEUE_NAMES`, `CRON_PATTERNS`) | Architecture constants |

Reusing these avoids divergence between the application and the MCP knowledge layer.

### Reuse via Adapter (Recommended When Needed)

Sometimes a module is correct but not MCP-ready. In those cases the MCP should wrap the module rather than duplicate it.

| Module | MCP Adapter Purpose |
|--------|---------------------|
| Config registry | Sanitize non-serializable values |
| Helpers | Expose only documented functions |
| RBAC registry | Normalize permissions structure |
| Model parsing | Transform AST output into MCP schema response |

Adapters also add trust labels, structured error responses, and caching.

### Do NOT Reuse Directly

The MCP must never import modules that require the application runtime. Avoid modules that:

- Perform database queries
- Depend on Next.js runtime or request/session objects
- Depend on React rendering
- Trigger side effects
- Require environment bootstrapping

If information is needed from such modules, extract the static data source instead. For example: don't import `apps/base-app/src/lib/auth.ts` to get session logic — it depends on NextAuth request context. Instead, read `industryRoleRegistry` directly.

### MCP-Specific Responsibilities

The MCP codebase owns concerns that do not exist in the main application: tool registration, resource URIs, trust labels, structured error responses, caching, AST parsing, synthesis tools (`explain_category`, `find_owner`, etc.), and output shaping for LLM consumption. These stay MCP-specific.

### Architecture Rule

> The MCP should never become a second application runtime. It should remain: **thin + read-only + deterministic.**
>
> If you find yourself adding a runtime dependency to make a tool work, stop and find the static data source instead.

---

## Phased Rollout

### v1 (Ship First) — Core Static Knowledge

**Goal: server starts fast, tools are reliable, outputs are accurate, no transport weirdness.**

- Config resources + tools (summary view by default, raw on request)
- AST-parsed schema resources + tools
- RBAC resources + tools
- `explain_category` tool (highest-value synthesis tool)
- `search_configs` tool (returns ranked snippets, not full objects)
- `find_owner` tool (symbol/category/model ownership lookup)

> **First success criteria:** fast startup, reliable outputs, no parser flakiness. Get this right before adding more parsing layers.

### v1.1 (After v1 Proves Stable) — Extended Knowledge

- `packages://registry` — all packages with curated descriptions
- Curated package APIs: `@moix197/helpers`, `@moix197/base-ui`, `@moix197/dashboard` (shallow extraction + hand-curated notes)
- `env://documentation` resource (hardcoded, curated)
- `tenant://rules` resource

> **Why deferred:** package extraction is another parsing layer. v1 stability should be proven first.

### v1.5 (Deeper Introspection) — Architecture + Live Data

Priority order:
1. **Queue introspection first** — closer to "architecture knowledge" than runtime data; safer and more stable than DB; higher code-writing ROI
2. **Deeper package APIs** — auth, db, validation, payments flow explanations
3. **Live read-only DB** — `query_tasks`, env-gated behind `MCP_MONGO_ENABLED=true` (last because it adds external I/O risk)

---

## CI/CD Exclusion — Two Real Guards + Optional Scaffolding

**Three-layer approach, with honest descriptions of what each layer actually does:**

### Layer 1 (Primary): No `build` script in `apps/mcp-server/package.json`

The `mcp-server` package uses `compile` (not `build`) as its script name. Turborepo's root `tasks.build` pipeline only runs packages that declare a `build` script — so without one, `turbo run build` from the repo root simply skips this app. **This is the primary protection.** It works by default, requires no config, and is the most reliable guard.

### Layer 2 (Explicit CI Guard): `--filter='!mcp-server'` in CI

In `ci.yml`, the build job explicitly excludes mcp-server via the CLI filter:

```yaml
# Turbo build — excludes mcp-server explicitly
- run: turbo run build --filter='!mcp-server'
```

This is the meaningful explicit guard. It documents intent clearly, survives accidental script renames, and is the correct Turborepo mechanism for task-level exclusion (root-level `excludes` is not a supported config field — `--filter` on the CLI is the documented way).

### Layer 3 (Optional Scaffolding): Package-level `turbo.json`

Optionally, add `apps/mcp-server/turbo.json`:

```json
{
  "extends": ["//"],
  "tasks": {}
}
```

This is valid per the documented Turborepo package configuration pattern (`extends: ["//"]`). However, an empty `tasks` object does **not** actively exclude the package from any pipeline — it is not a special exclusion feature. Its value is as optional scaffolding: a placeholder for future package-specific task overrides if needed. Do not describe it as a protection mechanism.

> **Summary:** The real guards are Layer 1 (no `build` script) and Layer 2 (`--filter='!mcp-server'` in CI). The package-level `turbo.json` is fine to keep but should not be described as an exclusion mechanism.

### Layer 4: Deploy workflows
`deploy-staging.yml` and `deploy-production.yml` only reference `Dockerfile` and `Dockerfile.realtime` by name. `Dockerfile.mcp` is never referenced. This is already the case — keep it that way.

---

## `apps/mcp-server/package.json`

Script named `compile` (belt-and-suspenders, not sole protection).

**Dependencies:** `@modelcontextprotocol/sdk`, `dotenv`, `zod`, `ts-morph`

**Dev Dependencies:** `tsx`, `typescript`, `@types/node`

**Note:** `mongoose` is a v1.5 dependency only. Do not add until `query_tasks` is implemented.

---

## Directory Structure

```
apps/mcp-server/src/
├── index.ts                  # Entry: loads .env, selects stdio or HTTP transport
├── server.ts                 # McpServer instance, registers all resources + tools
├── transports/
│   ├── stdio.ts              # Primary: Claude Code local use via .mcp.json
│   └── http.ts               # Secondary: Docker (+ /health endpoint)
├── loaders/
│   ├── configLoader.ts       # tsx dynamic import; stubs @react-icons/all-files/* before import
│   ├── modelParser.ts        # AST-based parsing via ts-morph (NO Mongoose execution)
│   ├── packageLoader.ts      # [v1.1] Shallow curated extraction from helpers/base-ui/dashboard
│   └── mongoClient.ts        # [v1.5] Lazy read-only connection gated on MCP_MONGO_URI + MCP_MONGO_ENABLED
├── cache/
│   └── cacheManager.ts       # In-memory cache: config registry, parsed models by path+mtime, package APIs by package+mtime
├── resources/
│   ├── configResources.ts    # config:// URI handlers (summary + /raw variants)
│   ├── schemaResources.ts    # mongo:// URI handlers
│   ├── rbacResources.ts      # rbac:// URI handlers
│   ├── tenantResources.ts    # [v1.1] tenant:// URI handler
│   ├── envResources.ts       # [v1.1] env:// URI handler (curated, no actual values)
│   ├── packageResources.ts   # [v1.1] packages:// URI handlers (curated: helpers, base-ui, dashboard)
│   └── queueResources.ts     # [v1.5] queue:// URI handlers
├── tools/
│   ├── configTools.ts        # list_configs, get_config, get_lifecycle_hooks, list_industries, get_industry_config
│   ├── schemaTools.ts        # list_models, get_schema
│   ├── rbacTools.ts          # get_rbac
│   ├── explainTools.ts       # explain_category (high-value synthesis tool)
│   ├── searchTools.ts        # search_configs (ranked snippets), find_owner
│   ├── packageTools.ts       # [v1.1] list_packages, search_helpers, get_component_api
│   └── dbTools.ts            # [v1.5] query_tasks (env-gated)
└── utils/
    ├── sanitize.ts           # Strips functions/symbols/non-serializable values
    └── trustLabel.ts         # Attaches sourceType/confidence metadata to all tool outputs
└── __tests__/
    ├── sanitize.test.ts          # Pure function: functions/symbols/nested/circular
    ├── configLoader.smoke.test.ts # Smoke: output shape, no React components, trust label present
    └── explainCategory.test.ts   # Output shape: dataQuality complete vs partial
```

---

## Caching Rules (Explicit)

All expensive operations cached in memory. No re-parsing on every tool call.

| Resource | Cache Key | Invalidation |
|----------|-----------|--------------|
| Config registry | `"configs"` (singleton) | Cached after first load, never re-loaded in same process |
| Parsed models | `filePath + mtime` | Re-parsed only if file mtime changes |
| Package API extraction | `packageName + mtime` | Re-parsed only if source mtime changes |
| RBAC registry | `"rbac"` (singleton) | Cached after first load |
| `find_owner` reverse symbol→owner index | `"symbol-index"` (singleton) | Built during the same lazy-load pass as config + model caches; never re-scanned at query time |

**Why this matters:** stdio startup must be fast (Claude Code handshake). Config/model loading happens lazily on first tool call, then cached.

**Cache invalidation in long-running sessions:** Configs and RBAC are cached for the lifetime of the process. If you modify a config or role file while the MCP server is running (e.g., an all-day dev session), Claude will silently serve stale data. The `cache_bust` tool (see v1 tools) resets all singletons and logs "reloaded at X", making stale-cache problems visible and fixable without restarting the server.

---

## Trust Labels — Every Tool Output

**Every tool and resource response includes a trust metadata envelope.** This helps debug weird Claude behavior by making the data provenance explicit.

```typescript
// Standard trust label shape
{
  "sourceType": "ast-parsed" | "dynamic-import" | "static-curated" | "live-db",
  "generatedAt": "2026-03-07T12:00:00.000Z",  // ISO timestamp
  "confidence": "high" | "medium" | "low"
}
```

**Source type meanings:**
- `static-curated` — hardcoded by a human; high confidence (env docs, package registry descriptions)
- `ast-parsed` — extracted from source files via ts-morph; high confidence for signatures, medium for inferred relationships
- `dynamic-import` — config loaded via tsx at runtime; medium confidence (depends on React stubs working)
- `live-db` — read directly from MongoDB; high confidence for data, but external I/O

**Example output with trust label:**
```json
{
  "category": "tasks",
  "model": "tasks",
  "lifecycleHooks": { "beforeNew": ["..."] },
  "_meta": {
    "sourceType": "dynamic-import",
    "generatedAt": "2026-03-07T12:00:00.000Z",
    "confidence": "medium"
  }
}
```

**In `explain_category`:** facts section gets `"confidence": "high"` (direct data); inferences section gets `"confidence": "medium"` (derived).

---

## Import Strategy

### Configs (`configLoader.ts`)
Use `tsx` dynamic import with module stub to intercept `@react-icons/all-files/*` before config files load.

Stub pattern: register a custom resolver that maps `@react-icons/all-files/*` → a no-op stub (`() => null`) before any dynamic import.

For Docker: use `esbuild` to pre-bundle configs with `@react-icons/all-files/*` marked external, resolving to stubs at runtime.

**Start here. Build nothing else first.**

The configLoader POC is the first thing to write — before `server.ts`, before any tool or resource file. Everything downstream (`explain_category`, `search_configs`, `get_config`, the summary view, the symbol index) depends on configs loading cleanly. If the tsx stub approach fails, the esbuild fallback changes the entire loader architecture. Two hours of POC work can save two days of rework.

The tsx + module stub approach is the highest-risk piece of v1. Whether tsx's module resolution can be intercepted at the process level to affect dynamic imports is non-obvious and must be verified in isolation before the rest of the loader is built.

**Proof-of-concept acceptance criteria:**
1. Create a minimal `poc/configLoader.poc.ts` (not part of the final server)
2. Import one known config file that uses `@react-icons/all-files/*` via tsx dynamic import with the stub registered
3. Confirm the config object loads without a "Cannot find module" error
4. Confirm the icon field in the output is the stub value (not a real React component)

**If the POC fails:** Fall back to the esbuild pre-bundling approach for both local/stdio and Docker modes (not only Docker as currently specified). Do not proceed to build the full loader until one approach is confirmed working.

### Models (`modelParser.ts`) — AST via ts-morph
Use `ts-morph` to parse `.model.ts` files **without executing any Mongoose code**.

**What to extract per model file:**
- All exported `interface` definitions (name + fields + field types + optional flag)
- All exported `type` aliases (e.g., `TaskStatus`, `TaskPriority` enums)
- All `Schema.index(...)` calls — extracted as text for index documentation
- `ref` / `refPath` values for relationship mapping
- `required: true` fields
- Pre-save hooks (presence noted, not content)

**Key constraint:** `ts-morph` only reads and type-checks. Never executes. Mongoose model registration is never called.

```typescript
import { Project, SyntaxKind } from "ts-morph";

function parseModelFile(filePath: string) {
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  const sourceFile = project.addSourceFileAtPath(filePath);
  const interfaces = sourceFile.getInterfaces().map(i => ({
    name: i.getName(),
    properties: i.getProperties().map(p => ({
      name: p.getName(),
      type: p.getTypeNode()?.getText() ?? "unknown",
      optional: p.hasQuestionToken(),
    }))
  }));
  const typeAliases = sourceFile.getTypeAliases().map(t => ({
    name: t.getName(),
    type: t.getTypeNode()?.getText() ?? "unknown",
  }));
  const indexCalls = sourceFile
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .filter(c => c.getExpression().getText().endsWith(".index"))
    .map(c => c.getText());
  return { interfaces, typeAliases, indexCalls };
}
```

### Packages (`packageLoader.ts`) — Shallow + Curated [v1.1]

**Curated-first, shallow approach.** No deep automatic extraction.

**What to expose per package:**
- Package name, path, purpose (hand-written)
- Top-level export names (from `index.ts`)
- Hand-curated notes for key exports (not auto-generated)
- AST-extracted signatures only for highest-value packages: helpers, base-ui, dashboard

**Quality bar:** Better to expose 10 exports with accurate descriptions than 100 exports with noisy or wrong descriptions. Descriptions are where the work is — don't auto-generate them.

---

## Resources (URIs)

### Config Resources

| URI | Content | Safety |
|-----|---------|--------|
| `config://categories` | All registered category names from `basicConfigs` | Safe |
| `config://category/{name}` | **Curated summary view** — key fields only (name, model, forms summary, hook count, visibility options) | Safe |
| `config://category/{name}/raw` | Full sanitized config JSON | Safe |
| `config://lifecycle/{name}` | `beforeNew`, `afterNew`, `afterUpdate`, `beforeUpdate` hooks | Safe |
| `config://industry/{industry}/resolved` | Final merged config map (common + industry overrides applied) | Safe |
| `config://industry/{industry}/sources` | Per-category provenance: which keys came from `common` vs industry | Safe |

> **Why two config views:** Full config objects are large and often include UI-oriented structure that does not help Claude reason. The summary view provides high-signal data; the raw view is available when full detail is needed.

### Schema Resources

| URI | Content | Safety |
|-----|---------|--------|
| `mongo://schemas` | All parsed model names | Safe |
| `mongo://schemas/{model}` | Interfaces, field types, enums, indexes, refs — from AST | Safe |

### RBAC Resources

| URI | Content | Safety |
|-----|---------|--------|
| `rbac://registry` | Full `industryRoleRegistry` | Safe |
| `rbac://industry/{industry}` | Roles + permissions + fieldPermissions for one industry | Safe |

### Meta Resources (v1)

| URI | Content | Safety |
|-----|---------|--------|
| `mcp://guide` | Decision guide: when to use each tool vs. reading files directly. Lists all tools with one-line purpose descriptions and example trigger phrases. Hand-curated, updated as tools are added. | Safe |

> **Why this exists:** Claude Code benefits from an in-server signal for when to reach for the MCP vs. reading files directly. This resource is the authoritative "when to call what" reference. It is a static hand-curated document in `resources/metaResources.ts`, never auto-generated.

### Infrastructure Resources [v1.1]

| URI | Content | Safety |
|-----|---------|--------|
| `tenant://rules` | Tenant hierarchy, industry keys, `dashboardConfig` structure | Safe |
| `env://documentation` | Curated env var docs grouped by concern (no actual values) | Safe |

### Package API Resources [v1.1 — Shallow + Curated]

| URI | Content | Safety |
|-----|---------|--------|
| `packages://registry` | All monorepo packages: name, path, curated description, top-level exports | Safe |
| `packages://helpers` | Curated `@moix197/helpers` exports: signatures + hand-written one-line descriptions | Safe |
| `packages://base-ui/components` | Curated list: SolidButton, SelectionGrid, DrawerBasic, GenericModal, DataFilter, PayPalButton, CommandPalette | Safe |
| `packages://base-ui/component/{name}` | Full prop interface for a specific curated component | Safe |
| `packages://dashboard/hooks` | `useDashboardData`, `useWidgetData`, `useRelatedItemsData` — signatures + param descriptions | Safe |

### Queue Resources [v1.5 — First Priority in v1.5]

| URI | Content | Safety |
|-----|---------|--------|
| `queue://overview` | Queue names, cron patterns, env vars (`ENABLE_QUEUE_WORKERS`, etc.) | Safe |
| `queue://job-types` | All job type interfaces with field descriptions | Safe |
| `queue://workers` | Active workers, their queue, concurrency, lifecycle functions called | Safe |
| `queue://scheduled-jobs` | Contents of `scheduledJobs.ts` — enabled jobs, cron patterns, `jobType` strings | Safe |

### Industry Config — Resolved vs. Sources Split

`config://industry/{industry}/resolved` returns what `getConfigByCategory(industry)` returns.

`config://industry/{industry}/sources` returns per-category provenance:
```json
{
  "tasks": { "source": "common", "overriddenBy": null },
  "weddings": { "source": "industry", "overriddenBy": "weddings" },
  "projects": { "source": "industry", "note": "industry key maps to videography_projects config" }
}
```

---

## Tools

### v1 Tools

| Tool | Args | Purpose | Safety |
|------|------|---------|--------|
| `list_configs` | `{ industry? }` | List config category names | Safe |
| `get_config` | `{ category, raw?: boolean }` | Summary or full sanitized config for one category | Safe |
| `get_lifecycle_hooks` | `{ category }` | All lifecycle hooks for a category | Safe |
| `list_models` | none | All parsed model names | Safe |
| `get_schema` | `{ model }` | AST-parsed schema: interfaces, field types, indexes, enums, refs | Safe |
| `get_rbac` | `{ industry? }` | RBAC structure; scoped to one industry if provided | Safe |
| `get_industry_config` | `{ industry }` | Resolved config map for an industry | Safe |
| `list_industries` | none | Industry keys with config category counts | Safe |
| `search_configs` | `{ query, scope?: "category\|field\|label\|all", industry?, limit?: number (default 10, max 25) }` | Returns ranked snippets — category + path + match preview + score | Safe |
| `explain_category` | `{ category, industry? }` | Synthesized: model, hooks, RBAC, access mirroring, related configs | Safe |
| `find_owner` | `{ symbol?, package?, category?, model? }` | Find which package/config/model owns a given symbol or category | Safe |
| `cache_bust` | none | Reset all in-memory singletons (config registry, model cache, RBAC, symbol index). Logs "reloaded at <timestamp>". Use when config/role files are modified during a live session. | Safe |

### v1.1 Tools

| Tool | Args | Purpose | Safety |
|------|------|---------|--------|
| `list_packages` | none | All monorepo packages: name, npm scope, path, curated description | Safe |
| `search_helpers` | `{ query }` | Search `@moix197/helpers` function names and descriptions by keyword | Safe |
| `get_component_api` | `{ component }` | Full prop interface + usage pattern for a specific curated UI component | Safe |
| `diff_industry_configs` | `{ industryA, industryB, category? }` | Compare resolved configs between two industries. Returns per-category diff: keys only in A, only in B, and keys present in both with differing values. Scoped to one category if provided. | Safe |

### `diff_industry_configs` Tool [v1.1]

Answers the common question: "How does weddings differ from videography?"

Operates on already-cached resolved configs from `get_industry_config`. No additional loading cost.

**Output format:**
```json
{
  "industryA": "weddings",
  "industryB": "videography",
  "category": null,
  "diff": {
    "tasks": {
      "onlyInA": ["weddingSpecificField"],
      "onlyInB": [],
      "differing": [
        { "path": "beforeNew[0].staticValues.industry", "a": "wedding_planning", "b": "wedding_videography" }
      ]
    }
  },
  "_meta": { "sourceType": "dynamic-import", "confidence": "medium" }
}
```

> **Why v1.1 and not v1:** Depends on `get_industry_config` being stable first. The diff operation itself is trivial once resolved configs are cached.

### v1.5 Tools (Deferred)

| Tool | Args | Purpose | Safety |
|------|------|---------|--------|
| `get_queue_info` | `{ queue? }` | Queue name + job types + how to add a job + example code | Safe |
| `query_tasks` | `{ tenantId, status?, scopeId?, limit? }` | Live read-only MongoDB query | Sensitive (env-gated) |

---

## `search_configs` Tool — Ranked Snippets, Not Full Objects

**Never return full config blobs from search.** Return ranked snippets so Claude gets signal, not noise.

**Signature:**
```typescript
search_configs({ query: string, scope?: "category" | "field" | "label" | "all", industry?: string, limit?: number })
```

**`limit` param:** Maximum number of snippets to return. Default: `10`. Maximum: `25`. Enforced server-side. Broad queries (e.g., `scope: "all"`) can match hundreds of fields; the limit prevents context window saturation. Claude should prefer narrower `scope` values before increasing `limit`.

**Output format — ranked snippets:**
```json
[
  {
    "category": "tasks",
    "path": "visibility.options",
    "match": "public",
    "score": 0.95,
    "_meta": { "sourceType": "dynamic-import", "confidence": "medium" }
  },
  {
    "category": "weddings",
    "path": "forms.create[3].name",
    "match": "visibility",
    "score": 0.82,
    "_meta": { "sourceType": "dynamic-import", "confidence": "medium" }
  }
]
```

**Scope options:**
- `"category"` — match against category names only
- `"field"` — match against field names inside `forms.create` / `forms.update`
- `"label"` — match against field labels/titles inside config form definitions
- `"all"` — all three above (default), results grouped by match type

**Why not full blobs:** If Claude asks "where is visibility configured?", returning 8 full config objects is noise. A ranked snippet with `category + path + value preview` is the right signal.

---

## `find_owner` Tool

Practical tool for big monorepos. Answers: "Where does X live?"

**Signature:**
```typescript
find_owner({ symbol?: string, package?: string, category?: string, model?: string })
```

**Examples:**
- `find_owner({ symbol: "useDashboardData" })` → `@moix197/dashboard`, path: `packages/base-dashboard/src/hooks/useDashboardData.ts`
- `find_owner({ category: "tasks" })` → config file path, model name, RBAC entries
- `find_owner({ model: "TaskStatus" })` → `apps/base-app/src/data/models/task.model.ts`, line reference
- `find_owner({ package: "payments" })` → `@moix197/payments`, exports summary

**Implementation:** Searches cached registries (configs, models, package APIs). Static lookup, no filesystem scan at query time.

**Index construction:** The reverse symbol→owner map is built during the same lazy-load pass that populates the config registry and parsed model cache (triggered on first tool call, then held in memory). It is never rebuilt during a session. This guarantees sub-millisecond lookup at query time regardless of codebase size.

---

## `explain_category` Tool — Specification

Highest-value tool. Synthesized document. Degrades gracefully when info is missing.

**Output structure — facts vs inferences, with trust labels:**
```json
{
  "category": "weddings",
  "industry": "weddings",
  "dataQuality": "complete",
  "facts": {
    "model": "weddings",
    "configSource": "industry-specific",
    "lifecycleHooks": {
      "beforeNew": ["addValue: sets scope, tenantId, fetches project title from DB"],
      "afterNew": ["newItem: creates relationships record linking project → wedding"],
      "afterUpdate": ["broadcastRefetch on visibility change", "updateItem: syncs eventDate to parent project"]
    },
    "rbacPermissions": {
      "owner": ["weddings:*"],
      "videographer": ["weddings:read (restricted fields)"]
    },
    "fieldPermissions": {
      "videographer": ["city", "couple", "timeline", "segments", "eventDate", "_id", "seqId"]
    },
    "schemaHighlights": {
      "tenantScoped": true,
      "keyFields": ["tenantId", "scopeId", "eventDate", "couple"],
      "indexes": ["tenantId + scopeId", "tenantId + eventDate"]
    },
    "_meta": { "sourceType": "ast-parsed", "confidence": "high" }
  },
  "inferences": {
    "visibilityOptions": ["private", "public", "client_only"],
    "accessMirroring": {
      "enabled": true,
      "targets": [{ "category": "projects", "via": "scopeId", "strategy": "direct" }]
    },
    "relatedConfigs": ["projects (via scopeId)", "memberships", "fileSystem", "tasks"],
    "_meta": { "sourceType": "dynamic-import", "confidence": "medium" }
  },
  "notes": []
}
```

**Graceful degradation:**
```json
{
  "category": "unknown-category",
  "dataQuality": "partial",
  "facts": { "model": null, "lifecycleHooks": {}, "rbacPermissions": {} },
  "inferences": {},
  "notes": [
    "No explicit model mapping found",
    "No RBAC entries found for this category",
    "No lifecycle hooks defined"
  ]
}
```

**`dataQuality` field:**
- `"complete"` — all three sources (config, schema, RBAC) resolved successfully
- `"partial"` — one or more sources failed or returned empty; `notes` array describes what is missing

Claude should treat `"dataQuality": "partial"` as a signal to not answer confidently from the response alone. The `notes` array provides specifics, but `dataQuality` provides an unambiguous top-level signal that does not require reading the full response to detect.

---

## Config Summary View — What to Include

`config://category/{name}` (summary, default) exposes only high-signal fields:

```json
{
  "name": "tasks",
  "model": "tasks",
  "singularName": "Task",
  "pluralName": "Tasks",
  "formFieldCount": { "create": 8, "update": 6 },
  "formFieldNames": ["title", "status", "priority", "assignees", "dueDate", "projectId", "description", "visibility"],
  "lifecycleHookCount": { "beforeNew": 1, "afterNew": 2, "afterUpdate": 3 },
  "visibilityConfig": { "default": "private", "options": ["private", "public"] },
  "accessMirroringEnabled": true,
  "_meta": { "sourceType": "dynamic-import", "confidence": "medium" }
}
```

`config://category/{name}/raw` (full) → full sanitized config JSON for when more detail is needed.

---

## Structured Error Responses

All tools return consistent structured errors. No crashes.

```typescript
{ "err": true, "code": "CATEGORY_NOT_FOUND", "message": "Unknown category: foo" }

// Error codes
"CATEGORY_NOT_FOUND"    // Unknown config category
"MODEL_NOT_FOUND"       // Unknown Mongoose model
"COMPONENT_NOT_FOUND"   // Unknown curated component
"INDUSTRY_NOT_FOUND"    // Unknown or malformed industry key
"DB_DISABLED"           // query_tasks called without MCP_MONGO_ENABLED=true
"PARSE_ERROR"           // AST parsing failed for a model file
```

---

## Tool Safety Classification

| Classification | Definition | Examples |
|---------------|-----------|----------|
| Safe read-only | Reads static files or in-memory data. Zero external I/O | All v1 + v1.1 tools |
| Sensitive read-only | External I/O (DB) but never mutates. Env-gated | `query_tasks` (v1.5 only) |
| Disabled | Mutating operations | Never implemented |

---

## `env://documentation` — Curated Structure [v1.1]

Hardcoded in `envResources.ts`. No runtime env scanning. No actual values exposed.

**Groups:** `auth` | `mongo` | `realtime` | `storage` | `billing` | `email` | `mcp`

Key entries:
- `auth`: NEXTAUTH_SECRET, NEXTAUTH_URL, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
- `mongo`: MONGODB_URI (required), MCP_MONGO_URI (optional, v1.5), MCP_MONGO_ENABLED (default: false)
- `realtime`: WS_PORT, WS_SECRET, NEXT_PUBLIC_API_URL
- `storage`: SUPABASE_URL, SUPABASE_SERVICE_KEY
- `billing`: PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET (note: encrypted in MerchantAccount, not raw env)
- `email`: EMAIL_FROM, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS
- `mcp`: MCP_TRANSPORT (default: stdio), MCP_PORT (default: 5050)
- Queue env (v1.5): ENABLE_QUEUE_WORKERS, QUEUE_SUBSCRIPTION_CRON

---

## Package APIs — What Gets Exposed [v1.1, Shallow + Curated]

### `packages://registry`

Descriptions hand-curated in `packageResources.ts`. Not auto-generated.

```json
[
  { "name": "@moix197/helpers",       "path": "packages/helpers",         "description": "Shared utilities: getByPath, slugify, interpolateString, encryption, date helpers", "topExports": ["getByPath", "setNestedValue", "interpolateString", "slugify", "flattenUpdateObject"] },
  { "name": "@moix197/base-ui",       "path": "packages/base-ui",         "description": "UI component library: SolidButton, SelectionGrid, PayPalButton, DrawerBasic, DataFilter", "topExports": ["SolidButton", "SelectionGrid", "DrawerBasic", "GenericModal", "PayPalButton"] },
  { "name": "@moix197/dashboard",     "path": "packages/base-dashboard",  "description": "Dashboard data hooks: useDashboardData, useWidgetData, useRelatedItemsData", "topExports": ["useDashboardData", "useWidgetData", "useRelatedItemsData"] },
  { "name": "@moix197/auth",          "path": "packages/auth",            "description": "Authentication: requireUserWithRole, session helpers", "topExports": ["requireUserWithRole"] },
  { "name": "@moix197/db",            "path": "packages/db",              "description": "Database CRUD: addItemToDb, updateItemFromDb, getDataFromDb", "topExports": ["addItemToDb", "updateItemFromDb", "getDataFromDb"] },
  { "name": "@moix197/validation",    "path": "packages/validation",      "description": "Form validation: validateValuesFromDataModelAndReturnOnlyValidOnes", "topExports": ["validateValuesFromDataModelAndReturnOnlyValidOnes"] },
  { "name": "@moix197/payments",      "path": "packages/payments",        "description": "Payment integrations: PayPal orders, subscriptions, webhook helpers", "topExports": ["createOneTimeOrder", "createSubscription", "verifyWebhookSignature"] },
  { "name": "@moix197/mailer",        "path": "packages/mailer",          "description": "Email sending: queueCustomEmail, sendWorkspaceInviteEmail", "topExports": ["queueCustomEmail", "sendWorkspaceInviteEmail"] },
  { "name": "@moix197/notifications", "path": "packages/notifications",   "description": "Notification system: useNotificationActions, useNotificationState", "topExports": ["useNotificationActions", "useNotificationState"] },
  { "name": "@moix197/queue",         "path": "packages/queue",           "description": "BullMQ queue infrastructure: QUEUE_NAMES, addJob, QueueManager", "topExports": ["addJob", "QueueManager", "QUEUE_NAMES", "CRON_PATTERNS"] }
]
```

### `@moix197/helpers` — All Functions (small surface, all high value)
- `getByPath(obj, path)` — nested access with `*` wildcard
- `setNestedValue(obj, path, value)` — set nested values
- `interpolateString(template, data)` — `{field}` placeholder replacement
- `flattenUpdateObject(obj, prefix?)` — flatten for MongoDB `$set`
- `slugify(input)` — URL-safe slugs
- `sanitizeFileName(fileName)` — safe file names
- `encryptCredentials` / `decryptCredentials` — credential encryption
- `parseDate(dateStr)` / `parseNumber(numStr)` — safe parsers
- `getDateByKind` / `setDateByKind` — date helpers
- `realtimeBroadcast` — trigger realtime events from backend
- `roleHasGlobalVisibilityForCategory` — RBAC visibility helper
- `generateInviteToken` / `hashToken` / `timingSafeEqual` — auth utilities
- `setLocalStorage` / `getLocalStorage` — type-safe localStorage

### `@moix197/base-ui` — Curated Components Only
- `SolidButton` — primary button; expose full `confirmationData` + `popoverPosition` props
- `SelectionGrid` — plan selection; expose full `displayConfig`, `actionConfig`, `requiresExtraSelection`
- `DrawerBasic`, `GenericModal` — overlay components
- `DataFilter`, `PresetManager` — filter system
- `CommandPalette` — keyboard navigation
- `PayPalButton` — payment integration props

### `@moix197/dashboard` — All 3 Hooks
- `useDashboardData(category, setData, individualItem?, individualFilter?, filters?)` — document dot notation (`system.plans`, `admin.users`)
- `useWidgetData` — widget data hook
- `useRelatedItemsData` — related items hook

---

## `sanitize.ts` — Simplified Stripping Rules

Strip non-serializable values. No smart heuristics.

**Rules:**
1. Strip `typeof value === 'function'` — replace with `"[Function: <name>]"`
2. Strip `typeof value === 'symbol'` — replace with `"[Symbol]"`
3. Strip anything that causes `JSON.stringify` to throw

**What NOT to do:**
- Do NOT use capitalized function names as React component detection (false positives)
- Do NOT rely on `$$typeof`
- Do NOT attempt generic "React component detection" logic

**Better approach:** During config loading, replace known icon imports (e.g., `FaRing` from `@react-icons/all-files/fa/FaRing`) with their string name before reaching sanitize.ts.

---

## Queue Package — What Gets Exposed [v1.5 — First Priority]

Queue introspection comes before live Mongo in v1.5 because queues are architecture knowledge (stable, safe, high code-writing ROI), not runtime data.

Five queues defined in `packages/queue/src/config.ts`. Three API patterns to document:
```typescript
// Pattern 1: addJob() — for subscription/lifecycle events
import { addJob } from "@moix197/queue/server";
await addJob("subscriptions", "cancel-expired", data, { attempts: 3 });

// Pattern 2: QueueManager.addRecurringJob() — for cron registration
await QueueManager.addRecurringJob(QUEUE_NAMES.SUBSCRIPTION, "cancel-expired", data, CRON_PATTERNS.EVERY_15_MINUTES);

// Pattern 3: queueCustomEmail() — always use for emails (has sync fallback)
import { queueCustomEmail } from "@moix197/mailer/src/queueAdapter";
await queueCustomEmail({ to, subject, html });
```

---

## `Dockerfile.mcp` (repo root)

Same 3-stage pattern as `Dockerfile.realtime`.

- **Stage 1 (deps):** Copy package files, `npm ci`
- **Stage 2 (builder):** Copy `apps/mcp-server/src/`. Also copy `apps/base-app/src/data/{config,models,roles}/` and `packages/{helpers,base-ui,base-dashboard}/src/`. Run `npm run compile`.
- **Stage 3 (runner):** Node 20 Alpine, non-root user. Copy `dist/`. Expose port 5050. `CMD ["node", "dist/index.js"]`.

---

## `docker-compose.mcp.yml` (repo root)

Standalone — no dependency on main compose stack.

```yaml
services:
  mcp-server:
    build:
      context: .
      dockerfile: Dockerfile.mcp
    ports:
      - "5050:5050"
    environment:
      MCP_TRANSPORT: http
      MCP_PORT: 5050
      NODE_ENV: production
      # Uncomment for v1.5:
      # MCP_MONGO_URI: mongodb://...
      # MCP_MONGO_ENABLED: "true"
```

---

## `.mcp.json` Update

```json
{
  "mcpServers": {
    "shadcn": {
      "command": "npx",
      "args": ["shadcn@latest", "mcp"]
    },
    "timioo": {
      "command": "npx",
      "args": ["tsx", "apps/mcp-server/src/index.ts"],
      "env": {
        "MCP_TRANSPORT": "stdio",
        "NODE_ENV": "development"
      }
    }
  }
}
```

Config data lazy-loads on first tool/resource call (not at boot) to keep stdio handshake fast.

---

## Key Reference Files

| File | Purpose |
|------|---------|
| `Dockerfile.realtime` | Pattern for `Dockerfile.mcp` |
| `turbo.json` | Root turbo config — no changes needed for exclusion |
| `apps/mcp-server/turbo.json` | Package-level turbo config (`extends: ["//"]`, empty tasks) — optional scaffolding for future overrides; not an exclusion mechanism |
| `.github/workflows/ci.yml` | Add `--filter='!mcp-server'` to turbo build command |
| `apps/base-app/src/data/config/configs.ts` | Config registry (`basicConfigs`, `dashboardConfig`, `getConfigByCategory`) |
| `apps/base-app/src/data/roles/registry.ts` | Full `industryRoleRegistry` |
| `apps/base-app/src/data/models/*.model.ts` | Source files for AST parser |
| `packages/realtime-server/src/index.ts` | Pattern for env loading + transport selection |
| `packages/helpers/src/` | Source for helper function extraction |
| `packages/base-ui/src/` | Source for curated component API extraction |
| `packages/base-dashboard/src/` | Source for dashboard hook extraction |
| `packages/*/package.json` | Scanned for `list_packages` / `packages://registry` |
| `packages/queue/src/config.ts` | Queue names + cron patterns (v1.5) |
| `packages/queue/src/types.ts` | Job type interfaces (v1.5) |
| `apps/base-app/src/config/scheduledJobs.ts` | Scheduled job registry (v1.5) |

---

## Verification

### Mechanical Checks

1. `npx tsx apps/mcp-server/src/index.ts` starts without errors (stdio mode)
2. `/mcp` in Claude Code shows `timioo` server with all v1 tools listed
3. `config://category/tasks` returns **summary view** (not full blob)
4. `config://category/tasks/raw` returns full sanitized config
5. `get_schema { model: "Task" }` returns AST-parsed schema with `_meta.sourceType: "ast-parsed"`
6. `search_configs { query: "visibility" }` returns ranked snippets with `category + path + match + score`
7. `npm run build` at monorepo root — turbo skips mcp-server (no `build` script defined; primary protection)
8. `turbo run build --filter='mcp-server'` — skipped (no `build` script defined)
9. `docker compose -f docker-compose.mcp.yml up` — healthy on port 5050
10. `curl http://localhost:5050/health` → `{ "ok": true }`
11. `query_tasks` without `MCP_MONGO_ENABLED=true` → `{ "err": true, "code": "DB_DISABLED" }`

After v1.1:

12. `list_packages` returns registry with `topExports` per package
13. `packages://helpers` returns curated helper signatures with trust labels
14. `get_component_api { component: "SolidButton" }` returns full prop interface

### Failure-Mode Tests (Structured Error Validation)

| Input | Expected error code |
|-------|---------------------|
| `get_config { category: "nonexistent" }` | `CATEGORY_NOT_FOUND` |
| `get_schema { model: "FakeModel" }` | `MODEL_NOT_FOUND` |
| `get_component_api { component: "UnknownWidget" }` | `COMPONENT_NOT_FOUND` |
| `get_industry_config { industry: "!!badkey" }` | `INDUSTRY_NOT_FOUND` |
| `query_tasks` with MCP_MONGO_ENABLED unset | `DB_DISABLED` |

## Automated Tests

**What to test and why:**

| File | Why | Key cases |
|------|-----|-----------|
| `sanitize.ts` | Pure fn, no deps; wrong = silent corruption of all outputs | functions → `[Function: name]`, symbols → `[Symbol]`, nested objects, circular refs don't throw |
| `configLoader.smoke.ts` | tsx+stub is highest-risk; stub failure = silently wrong data everywhere | one real config loads, no React component in output, trust label present, icon field is stub value |
| `explainCategory.ts` | Most-relied-on tool; malformed output = downstream failures | `dataQuality: "complete"` when all 3 sources resolve, `"partial"` when one missing, `notes` populated on partial |

**What NOT to test:**
- Resource URI handlers — thin wrappers over cache; testing = testing the cache twice
- `find_owner` lookup — if index builds correctly the lookup is trivial
- Tool registration — covered by mechanical check (server starts + `/mcp` lists tools)

**Test location:** `apps/mcp-server/src/__tests__/`

**Runner:** Vitest (same as rest of monorepo). Add to `apps/mcp-server/package.json`:
```json
"scripts": {
  "test": "vitest run"
},
"devDependencies": {
  "vitest": "..."
}
```

**configLoader smoke test pattern** (DI mock — never imports real configs at test time):
```typescript
// Mock the dynamic import result to return a known fixture
// Assert: no functions in output, no React components, _meta.sourceType present
```

**explainCategory test pattern** (inject stub loaders):
```typescript
// Complete: all three stubs (config, schema, RBAC) return data → dataQuality === "complete"
// Partial: schema stub returns null → dataQuality === "partial", notes array non-empty
```

---

## CLAUDE.md Integration — Required Deliverable

The MCP server is only useful if Claude reaches for it at the right moments. **Updating CLAUDE.md is a required step of v1 delivery**, not optional polish.

### What to add to CLAUDE.md

Add a new section titled `## MCP Server — When to Use Each Tool` with the following decision rules:

| When you need to... | Use this |
|---------------------|----------|
| Understand what a config category does (hooks, RBAC, schema, access mirroring) | `explain_category { category }` |
| Find where a symbol, helper, or model is defined | `find_owner { symbol }` |
| Check RBAC permissions before writing auth logic | `get_rbac { industry }` |
| Look up field names or indexes on a Mongo model | `get_schema { model }` |
| Find which configs use a specific field or option | `search_configs { query, scope }` |
| Compare how two industries differ | `diff_industry_configs { industryA, industryB }` — v1.1 |
| Check if a helper already exists before writing one | `search_helpers { query }` — v1.1 |
| Get props for a UI component | `get_component_api { component }` — v1.1 |

**Mandatory call rules to include in CLAUDE.md:**
- Before writing any new feature touching RBAC or permissions, call `explain_category` for all affected categories
- Before writing any utility function, call `search_helpers` to check if it already exists in `@moix197/helpers`
- Before reading a config file directly, try `get_config` first — it returns the sanitized summary faster
- Use `mcp://guide` as the authoritative reference if unsure which tool to use

> **Why this matters:** Without explicit instructions in CLAUDE.md, Claude will default to reading files directly, missing the synthesized context that `explain_category` provides, and potentially duplicating existing helpers.

---

### Claude-Facing Workflow Tests (Real Success Metrics)

**RBAC queries:**
- "What roles can update tasks in the weddings industry?" → lists owner/admin/projectDirector/projectLead
- "Can a videographer create tasks?" → no, tasks:read only
- "What fields can an editor read from tasks in weddings?" → exact fieldPermissions list

**Schema queries:**
- "What indexes does the Task model have?" → all compound indexes with fields
- "What are valid values for TaskStatus?" → `todo | ready | in_progress | qa | review | done | canceled | need`

**Config queries:**
- "Show me lifecycle hooks for the weddings config" → describes beforeNew/afterNew/afterUpdate
- "Where is visibility configured?" → search_configs returns ranked snippets, not full config dumps
- "Explain the weddings config" → facts/inferences/notes with trust labels

**Package and ownership queries (v1.1):**
- "What helpers exist for working with dates?" → returns `getDateByKind`, `setDateByKind`, `parseDate`
- "What props does SolidButton accept?" → full prop interface
- "Which package owns useDashboardData?" → `find_owner` returns `@moix197/dashboard`
- "Is there already a helper for slugifying strings?" → yes, `slugify(input: string): string`

**Architecture queries:**
- "What is the difference between `system.plans` and `plans`?" → explains system.X = global, X = tenant-scoped
- "What env vars are needed for development?" → returns auth + mongo + realtime required vars

---

## Execution Plan — Session Breakdown

Each session has a tightly scoped context paste and a single verifiable exit criterion. Do not proceed to the next session until the current exit criterion is met.

---

### Session 1 — POC Gate [DONE]

**Context to paste:** `Import Strategy` section only (Configs subsection + Proof-of-concept acceptance criteria).

**Instruction:**
> Build only `poc/configLoader.poc.ts`. Do not create any other files. Stop and report results against the 4 acceptance criteria defined in the Import Strategy section.

**Exit criteria (all 4 must pass):**
1. `poc/configLoader.poc.ts` exists and is runnable via `npx tsx`
2. One known config file that uses `@react-icons/all-files/*` loads via dynamic import with the stub registered
3. No "Cannot find module" error during import
4. Icon field in output is the stub value, not a real React component

**If POC fails:** Switch to esbuild pre-bundling for both local and Docker modes. Do not scaffold the server until one approach is confirmed working.

---

### Session 2 — Scaffolding [DONE]

**Context to paste:** `Directory Structure` section + `apps/mcp-server/package.json` section + `.mcp.json Update` section + `Dockerfile.mcp` and `docker-compose.mcp.yml` sections.

**Instruction:**
> Scaffold the full app directory structure and get the server starting cleanly in stdio mode. No business logic, no tools, no resources — only the server entry point, transport wiring, and health endpoint. Stop when the exit criterion is met.

**Exit criteria:**
- `npx tsx apps/mcp-server/src/index.ts` starts without errors in stdio mode

---

### Session 3 — Config + RBAC — [DONE]

**Context to paste:** `Configs (configLoader.ts)` subsection + `Caching Rules` section + `Config Resources` subsection + `RBAC Resources` subsection + `v1 Tools` section (config and RBAC tools only) + `sanitize.ts` section + `Trust Labels` section + Mechanical Checks 1–4.

**Instruction:**
> Implement the config and RBAC layers only. No schema parsing, no synthesis tools. Stop when all exit criteria pass.

**Exit criteria (Mechanical Checks 1–4):**
1. `npx tsx apps/mcp-server/src/index.ts` starts without errors (stdio mode)
2. `/mcp` in Claude Code shows `timioo` server with all v1 tools listed
3. `config://category/tasks` returns **summary view** (not full blob)
4. `config://category/tasks/raw` returns full sanitized config
5. `get_rbac { industry: "weddings" }` returns the correct role list (owner, admin, projectDirector, projectLead, videographer, editor) — RBAC layer sanity check

> **Note:** Check 5 is added here to verify the RBAC layer is functional, not deferred to Session 4's workflow tests.

---

### Session 4 — Schema + Synthesis - [DONE]

**Context to paste:** `Models (modelParser.ts)` subsection + `Schema Resources` subsection + `search_configs Tool` section + `explain_category Tool` section + `find_owner Tool` section + `cache_bust` tool spec + Mechanical Checks 5–6 + all of `Claude-Facing Workflow Tests`.

**Instruction:**
> Implement schema parsing and all synthesis tools (`explain_category`, `search_configs`, `find_owner`, `cache_bust`). Stop when all exit criteria pass.

**Exit criteria:**
- Mechanical Check 5: `get_schema { model: "Task" }` returns AST-parsed schema with `_meta.sourceType: "ast-parsed"`
- Mechanical Check 6: `search_configs { query: "visibility" }` returns ranked snippets with `category + path + match + score`
- All Claude-facing workflow tests pass (RBAC queries, schema queries, config queries, ownership queries)
- `sanitize.test.ts` passes (all 4 cases: function replacement, symbol replacement, nested objects, circular refs)
- `explainCategory.test.ts` passes (complete + partial dataQuality cases)

**Do not move to Session 5 until every workflow test returns a correct answer.**

---

### Session 5 — CI + CLAUDE.md ✅ DONE

**Context to paste:** `CI/CD Exclusion` section + `CLAUDE.md Integration — Required Deliverable` section.

**Instruction:**
> Add the CI filter guard and write the CLAUDE.md section. These are required v1 deliverables — the MCP server is not considered shipped until both are done.

**Exit criteria:**
- `npm run build` at monorepo root — turbo skips `mcp-server` (no `build` script)
- `turbo run build --filter='mcp-server'` — skipped (no `build` script)
- `CLAUDE.md` contains the `## MCP Server — When to Use Each Tool` section with all decision rules and mandatory call rules defined in the plan

### Session 6 — v1.1: Package APIs + Infrastructure Docs

**Design Principle: AST-first, not catalog-first.** Extract package exports, function signatures, and component props dynamically from source files using ts-morph. No hand-curated catalogs that create maintenance burden. Only curate: package descriptions (24 stable one-liners), export group classifications, env://documentation, and tenant://rules.

**Instruction:**
> Implement the v1.1 package knowledge layer, infrastructure docs, and industry diff tool. Follow the AST-first approach with a strict 3-file split for the package loader. Follow the existing patterns in modelParser.ts (for AST), configResources.ts (for resources), and configTools.ts (for tools).

#### Architecture Decisions

1. **One shared ts-morph Project instance** — unlike modelParser.ts (per-parse), the packageLoader needs cross-file resolution for `export * from`. Create lazily on first use, reuse across calls. Configure with `paths` mapping `@moix197/*` to local `packages/*/index.ts` and `jsx: ReactJSX` for .tsx files.

2. **Composite mtime cache key** — cache extracted results against a key covering ALL visited source files (barrel + resolved re-export targets), not just the barrel. Barrel mtime doesn't change when a sub-module's exports change. Store in a dedicated `packageFileCache` map in cacheManager keyed by `packageShortName::compositeHash`, where `compositeHash` is derived from all visited file mtimes. Do NOT reuse the singleton cache or the single-file modelFileCache pattern.

3. **Shallow re-export resolution** — follow `export * from` and `export { X } from` one level deep. Do NOT use `resolveSourceFileDependencies()` (pulls in entire dependency trees, triggers circular imports in base-ui).

4. **Export group classification at registry level** — base-ui barrel has ~221 export lines including shadcn primitives. Classify exports into groups at the registry level (not the extractor):
   - `"first-party"`: PascalCase named exports from first-party source paths
   - `"shadcn-primitives"`: exports from `./src/components/ui/` paths — stub response pointing to shadcn MCP tools
   - `get_component_api` with no specific component returns first-party only + count message: `"221 total exports. Showing N first-party components. Shadcn primitives available via shadcn MCP tools."`
   - Cap individual signatures at ~10 parameters before truncating with `"...and N more. Use find_owner to see full source."`
   - Do NOT add arbitrary count limits like "top 50" — the grouping strategy is the size control.

5. **Type export handling** — check both `ExportDeclaration.isTypeOnly()` and individual `ExportSpecifier.isTypeOnly()` (both forms present in base-ui).

6. **Props extraction boundary** — extract props only from explicit `XxxProps` TypeScript interfaces. If props are inferred through `React.ComponentProps<typeof X>` chains, mark with `confidence: "low"` and return `"see source"`. Do NOT write a type-checker resolver for this in v1.1.

#### Complexity guards — hard rules

These rules prevent the package loader from growing beyond its intended scope:

- **No deep AST traversal** — barrel → exports → signatures → props → stop
- **No JSX analysis** — never parse component render trees
- **No dependency graph walking** — never follow imports beyond one level of re-exports
- **Extractor functions accept node references, never file paths** — file resolution happens in the orchestration layer, not the extraction layer. Any function in packageExtractor that takes a file path is a contract violation.
- **The loader extracts shape, not meaning** — it never evaluates, never follows dependency chains, never infers semantics from usage

#### 3-file split for package loader (mandatory structure)

The package loader MUST be split into three files with typed interface contracts as the boundary enforcement:

**`loaders/packageRegistry.ts`** — Static manifest only
- Package names, barrel paths, categories (`"universal" | "backend" | "ui" | "payments" | "infra"`), descriptions, export group definitions
- No AST. No fs calls beyond reading barrel path strings.
- Exports: `PackageEntry` interface, `PACKAGE_REGISTRY` array
- Interface:
  ```typescript
  interface PackageEntry {
      name: string;           // "@moix197/helpers"
      shortName: string;      // "helpers"
      barrelPath: string;     // absolute path to index.ts
      category: "universal" | "backend" | "ui" | "payments" | "infra";
      description: string;
      exportGroups?: ExportGroup[];  // only for packages needing classification (base-ui)
  }
  ```

**`loaders/packageExtractor.ts`** — ts-morph extraction only
- Owns the shared ts-morph Project instance (lazy init)
- Exactly three pure extraction functions that accept node references, not file paths:
  ```typescript
  extractExports(barrelPath: string, project: Project): RawExport[]
  extractFunctionSignature(exported: RawExport): FunctionSignature | null
  extractComponentProps(exported: RawExport): PropDefinition[] | null
  ```
- Handle missing source files gracefully (record in `unresolvableExports`)
- Handle packages with no barrel (cubone_explorer, filex_explorer, text_editor → `{ exports: [], note: "no barrel file" }`)
- Handle both `export function` and `export const = () =>` forms

**`loaders/packageLoader.ts`** — Public API + orchestration
- Coordinates registry + extractor + caching
- Owns composite mtime cache key computation
- No AST logic whatsoever
- Exports: `getPackageRegistry()`, `getPackageExports(packageDir)`, `getComponentProps(packageDir, componentName)`, `searchExports(packageDir, query)`

**Shared interfaces** (define before any extraction logic):
```typescript
interface RawExport { name: string; kind: "function" | "component" | "type" | "constant"; node: Node; sourceFile: string; }
interface FunctionSignature { name: string; params: ParamDef[]; returnType: string; }
interface PropDefinition { name: string; type: string; optional: boolean; }
interface ParamDef { name: string; type: string; optional: boolean; }
```

#### Step-by-step implementation

**Step 1a: `loaders/packageRegistry.ts`** ✅ DONE

- Define all shared interfaces: `PackageEntry`, `ExportGroup`, `RawExport`, `FunctionSignature`, `PropDefinition`, `ParamDef`
- Build `PACKAGE_REGISTRY` array with all 24 packages
- Define `exportGroups` for base-ui (first-party vs shadcn-primitives by path prefix)

**Step 1b: `loaders/packageExtractor.ts`** ✅ DONE

- Shared ts-morph Project instance (lazy, configured with `@moix197/*` path mappings, `jsx: ReactJSX`)
- `extractExports`: parse barrel, follow `export *` and `export { X } from` one level
- `extractFunctionSignature`: from RawExport node, extract params + return type
- `extractComponentProps`: find `XxxProps` interface, extract property names/types/optional. Mark `React.ComponentProps<typeof X>` as `confidence: "low"`, return `"see source"`

**Step 1c: `loaders/packageLoader.ts`** ✅ DONE (also includes Step 6: cacheManager update)

- Public API orchestrating registry + extractor
- Composite mtime cache key: hash of all visited file mtimes per package
- Export group filtering logic

**Step 2: `resources/packageResources.ts`** (new — depends on Step 1) ✅ DONE

| URI | Returns | Trust |
|---|---|---|
| `packages://registry` | All packages: name, path, description, top exports | static-curated, high |
| `packages://helpers` | All helpers exports with AST signatures | ast-parsed, high |
| `packages://base-ui/components` | First-party component exports (shadcn excluded by default) | ast-parsed, high |
| `packages://base-ui/component/{name}` | Full prop interface for one component | ast-parsed, high |
| `packages://dashboard/hooks` | Hook exports with signatures | ast-parsed, high |

**Step 3: `resources/tenantResources.ts` + `resources/envResources.ts`** (new — independent of Step 1) ✅ DONE

- `tenant://rules`: hierarchy, industry keys (from RBAC registry dynamically), `system.X` vs `X`, `dashboardConfig` structure. Trust: static-curated, high.
- `env://documentation`: curated from `apps/base-app/.env.example`. Groups: Auth, Database, Storage, Email (SES), WebSocket, Payments, Redis/Queue, AI, Scheduled Jobs, System Bootstrap, GitHub, MCP. Each entry: `{ name, group, description, required, publiclyExposed }`. No actual values. Trust: static-curated, high.

**Step 4: `tools/packageTools.ts`** (new — depends on Step 1) ✅ DONE

- `list_packages` — no args. All packages from registry.
- `search_helpers` — `{ query: string }`. Normalized search (see below) on helpers export names. Returns top 15 results scored by match quality.
- `get_component_api` — `{ component: string }`. Prop interface. COMPONENT_NOT_FOUND on missing, shadcn note on primitives.

**search_helpers normalization** — apply to both query and export names before matching:
```typescript
function normalizeForSearch(s: string): string {
    return s
        .toLowerCase()
        .replace(/([a-z])([A-Z])/g, "$1 $2")  // camelCase split: getByPath → get by path
        .replace(/[_-]/g, " ")                  // underscores/hyphens to space
        .replace(/\s+/g, " ")                   // collapse whitespace
        .trim();
}
```
Scoring: +3 exact name match, +2 substring of normalized name, +1 appears in description. Return top 15 only. Do NOT add fuzzy/Levenshtein matching — defer until helpers exceed 200+ exports and normalized substring proves insufficient.

**Step 5: `diff_industry_configs` in `tools/configTools.ts`** (modify — independent) ✅ DONE

- Args: `{ industryA: z.string(), industryB: z.string(), categories: z.array(z.string()).min(1).max(10) }`. Categories is **required**, not optional — nobody needs a full diff of all categories across two industries.
- **Schema-aware structural diff**, NOT recursive generic diff. Configs have known structure — diff at each structural level explicitly:
  ```typescript
  interface ConfigDiff {
      fields:       { onlyInA: string[]; onlyInB: string[]; changed: Array<{ field: string; a: unknown; b: unknown }> }
      hooks:        { onlyInA: string[]; onlyInB: string[]; changed: string[] }  // phase-level only, no body decomposition
      permissions:  { onlyInA: string[]; onlyInB: string[] }
      topLevelKeys: { onlyInA: string[]; onlyInB: string[] }
  }
  ```
- This is O(n) in categories, not exponential in depth. For hook bodies, report `changed: true` only — user calls `explain_category` per industry for detail.
- Do NOT implement a recursive maxDepth diff. The structural approach is simpler and more maintainable.
- Trust: dynamic-import, medium.

**Step 6: `cache/cacheManager.ts`** (modify) ✅ DONE

- Add `"package-registry"` to `SingletonKey` union
- Add `packageFileCache: Map<string, CachedResult>` for composite mtime keys (keyed by `packageShortName::compositeHash`). This is separate from the singleton cache and the model file cache.

**Step 7: `server.ts`** (modify — depends on all above) ✅ DONE

Import + register: packageResources, tenantResources, envResources, packageTools. Bump version to 1.1.0.

**Step 8: CLAUDE.md** (modify — last) ✅ DONE

Remove "— v1.1" suffixes from diff_industry_configs, search_helpers, get_component_api. Add list_packages to tool table.

#### Dependency graph

```
Step 1a (packageRegistry)  ──> Step 1b (packageExtractor) ──> Step 1c (packageLoader)
                                                                  ├──> Step 2 (packageResources)
                                                                  └──> Step 4 (packageTools)
Step 3 (tenant + env)              ← independent
Step 5 (diff_industry_configs)     ← independent
Step 6 (cacheManager)              ← independent
Step 7 (server.ts)                 ← depends on all above
Step 8 (CLAUDE.md)                 ← last
```

#### Files touched

New (7): `loaders/packageRegistry.ts`, `loaders/packageExtractor.ts`, `loaders/packageLoader.ts`, `resources/packageResources.ts`, `resources/tenantResources.ts`, `resources/envResources.ts`, `tools/packageTools.ts`

Modified (4): `cache/cacheManager.ts`, `tools/configTools.ts`, `server.ts`, `CLAUDE.md`

No changes needed: trustLabel.ts, sanitize.ts, package.json (ts-morph already present)

#### Key reference files

- `apps/mcp-server/src/loaders/modelParser.ts` — AST pattern (adapt, don't copy — use shared Project, NOT per-parse instantiation)
- `apps/mcp-server/src/resources/configResources.ts` — resource registration pattern
- `apps/mcp-server/src/tools/configTools.ts` — tool registration + zod schema pattern
- `packages/helpers/index.ts` — barrel (16 re-exports)
- `packages/base-ui/index.ts` — barrel (~221 export lines, components + shadcn)
- `packages/base-dashboard/index.ts` — barrel (14 re-exports)
- `apps/base-app/.env.example` — env var source of truth

#### Exit criteria

1. `list_packages` → returns all 24 packages with descriptions
2. `search_helpers { query: "slug" }` → finds slugify with signature
3. `search_helpers { query: "get by path" }` → finds getByPath (normalization works)
4. `get_component_api { component: "SolidButton" }` → returns prop interface
5. `get_component_api { component: "Popover" }` → returns shadcn note (not COMPONENT_NOT_FOUND)
6. `packages://base-ui/components` resource → returns first-party only, with count message
7. `packages://helpers` resource → returns exports with AST signatures
8. `diff_industry_configs { industryA: "weddings", industryB: "gyms", categories: ["plans"] }` → returns structural diff (fields/hooks/permissions/topLevelKeys)
9. `diff_industry_configs` without `categories` → returns zod validation error (required field)
10. `env://documentation` resource → returns grouped env docs (no values)
11. `tenant://rules` resource → returns hierarchy with industry keys
12. Server starts without errors: `npx tsx apps/mcp-server/src/index.ts`

#### Risk mitigations baked into this session

| Risk | Mitigation | Guard |
|---|---|---|
| packageLoader complexity creep | 3-file split with typed interface contracts | Extractor never takes file paths, only node refs |
| base-ui response size | exportGroups classification at registry level | First-party default, shadcn opt-in via shadcn MCP |
| search_helpers weak results | normalizeForSearch (camelCase split, lowercase, strip separators) + scoring | Top 15 cap, no fuzzy matching in v1.1 |
| diff_industry_configs explosion | Structural diff (not recursive), categories required (1-10) | O(n) in categories, hook bodies report changed only |
| Cache key staleness | Dedicated packageFileCache with composite mtime hash | Separate from singleton and model caches |

### Session 7 — v1.5: Queue Introspection
**Context to paste:** Queue Package section + queue resources + v1.5 tools (queue only)
Exit criteria: get_queue_info returns correct queue structure

### Session 8 — v1.5: Live DB (deferred)
**Context to paste:** mongoClient section + query_tasks spec
Exit criteria: query_tasks works with MCP_MONGO_ENABLED=true, 
returns DB_DISABLED without it


MISSING:
MCP get_lifecycle_hooks missed afterDelete — worth flagging as a future MCP improvement. 
