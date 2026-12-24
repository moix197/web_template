# CLAUDE.md — Project Context for Claude Code

## Communication

- When reporting information to me, be extremely concise and sacrifice grammar for sake of concision.

## Tooling

- **Package manager is npm** (npm workspaces + Turborepo). Always use `npm` / `npx` (not pnpm or yarn).
- Build: `npm run build` (turbo). Dev: `npm run dev`. Tests: `npm test` (vitest run), `npm run test:watch`.
- Typecheck: `npm run typecheck` (turbo; each workspace's `tsc --noEmit`, all strict incl. `apps/base-app`). Lint: `npm run lint` (turbo: `eslint .` in every workspace; root flat `eslint.config.mjs`: Next rule sets for base-app only, `@typescript-eslint/no-explicit-any` as error everywhere incl. tests; Next 16 has no `next lint`). Node 22 (`.nvmrc`).
- **Deployment modes**: Docker (default; Redis + BullMQ + Socket.io) or Vercel serverless (README "Serverless deployment"). Flags: `QUEUE_DRIVER=bullmq|inline`, `NEXT_PUBLIC_REALTIME_DRIVER=socketio|none`, `VERCEL`, `STORAGE_ENVIROMENT=supabase` (required on Vercel), `REDIS_URL` (optional on Vercel; shares rate-limit counters across instances).

## Subagents

- **Always orchestrate: the main context is the orchestrator only, never the worker.** All file/code work (research, searching, reading files, writing/editing code, running tests, debugging, planning research) is delegated to subagents (`Agent` tool). The main context decomposes the task, dispatches subagents, collects results and decides next steps. MCP tool calls per the rules below are still made directly.
- **One subagent per discrete subtask**, scoped narrowly, returning only the conclusion or artifact needed. Run independent units in parallel.

## Project knowledge (web-template MCP)

There is no `.ai/` knowledge base. The `web-template` MCP server (`.mcp.json`, `apps/mcp-server`) is the source of truth for architecture. **Call MCP tools first; read config, model, RBAC or route files directly only after MCP returned insufficient detail.** Skipping MCP to read files directly is always wrong, even for analysis or planning.

| When you need to... | Use |
|---|---|
| Understand a config category (hooks, RBAC, schema, access mirroring) | `explain_category { category }`: required for every category you touch |
| Find where a symbol, helper or model is defined | `find_owner { symbol }` |
| RBAC / permissions (required before any auth work) | `get_rbac { industry }` |
| Model field names / indexes (before reading a model file) | `get_schema { model }` |
| Which configs use a field or option | `search_configs { query, scope }` |
| Compare industries | `diff_industry_configs { industryA, industryB }` |
| Check a helper exists before writing one | `search_helpers { query }` |
| Component props | `get_component_api { component }` |
| Read a config (sanitized summary; before opening a config file) | `get_config` |
| Write a new config or change a config's top-level shape | `get_config_api` first: the authoritative contract (the TS type is intentionally loose) |
| After editing a config or a registration touchpoint (`configs.ts`, `models.ts`, `apps/base-app/src/industries/registry.ts`, `apps/base-app/src/data/roles/registry.ts`) | `validate_config`; resolve errors before finishing |
| List packages | `list_packages` |

- **New POC industry**: use the `new-industry` skill; it scaffolds the folder, registers the entry, and runs tests. For a category in an existing industry, invoke MCP `get_config_api` before writing, then `validate_config` after.
- **Config top-level key added/removed**: update `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` (key, tier/type/counts/examples) and run `npx turbo run test --filter=@moix197/mcp-server`.
- `mcp://guide` is the authoritative reference if unsure which tool to use. Use shadcn MCP (`mcp__shadcn__search_items_in_registries`) before building a new UI component from scratch.
- Canonical code examples (routes, lifecycle hooks, auth config) live in MCP: fetch them via `explain_category` / `get_lifecycle_hooks` before writing a new one.

## Architecture

Config-driven Next.js 16 / React 19 monorepo (Turborepo, npm workspaces: `apps/base-app`, `apps/mcp-server`, `packages/*`). Configs in `apps/base-app/src/data/config/` generate DB models, API endpoints, UI forms, validation and CRUD. Multi-tenant: all data scoped by `tenantId`; a user's membership in a tenant is a `userTenant` record. Hierarchy: System Tenant → Industry Tenants (services, ...) → Tenant Data; industry determines configs, roles and permissions. Several configs may share one Mongo collection (do not assume one model per config). Automation runs through lifecycle hooks (`beforeNew`, `afterNew`, `beforeUpdate`, `afterUpdate`), not in routes.

- **Routes and pages stay thin.** Logic lives in configs, hooks, shared packages or services.
- **Shared packages are the primary abstraction layer.** Look in `packages/` before adding logic to `apps/`; don't duplicate it.
- **Every Mongo model change has side effects.** Never add a model field without updating its config and validation.
- **Product folder** (root README "Product folder"): `packages/product/`, `apps/base-app/src/app/(product)/`, `apps/base-app/src/app/api/product/` and `apps/base-app/public/product/` hold what is particular to one app: brand, colours, landing page, navigation, icons, and its industries, category changes, roles, models, jobs, migrations, plans, languages, headers, environment rules and API routes. Core imports only `@moix197/product`, `/server` (server code only), `/headers` and `/theme.css`; never hardcode the app name in core. An app's own industry goes in `packages/product/settings.ts`, not in the folder below. In an app, edit only these folders; in the template, never edit them after v1 (`npm run check:template`, `docs/template-updates.md`).
- **Industry folder convention:** POC industries live in `apps/base-app/src/industries/<key>/` with a structure: `industry.ts` (entry), `config/*.ts` (categories), `home.ts` (dashboard), `seed/demo.ts` (demo data), `custom/` (client code). Configs and entry may not import from `seed/` or `custom/`; custom code is not reachable from the entry/registry.
- No circular dependencies between packages; new code goes in the package that owns the concern.

### Package routing

| Concern | Package |
|---|---|
| Auth (JWT, OAuth, `requireUserWithRole`, `authMiddleware`) | `@moix197/auth` (`packages/web_auth`) |
| API route handler + middleware chain (`apiHandler`, `getRequestContext`, `UserFacingError`) | `@moix197/next-server`; app wrapper `apps/base-app/src/lib/customApiHandler.ts` |
| Dashboard UI, `useDashboardData` | `@moix197/dashboard` (`packages/base-dashboard`) |
| DB CRUD (`addItemToDb`, ...) | `@moix197/db` |
| Form validation | `@moix197/validation` |
| Forms | `@moix197/forms` |
| Universal utils (`getByPath`, `slugify`, ...), status types, shared config types (`types/config/*`), `defineCategoryConfig` | `@moix197/helpers`: safe in frontend and backend |
| Backend-only utils | `@moix197/server-helpers`: **never import in client components** (pulls mongoose/db/mailer) |
| Translations (`serverT`, `uiStrings`, `useLocale`) | `@moix197/i18n` |
| Logging, metrics, circuit breaker | `@moix197/observability` |
| Rate limiting (`routeConfig.rateLimit`, `rateLimit()`, `rateLimitWebhook`; durable counters in Mongo via `@moix197/db/server`) | `@moix197/rate-limit` (Redis via `@moix197/queue`, memory fallback) |
| Base UI components (`SolidButton`, ...) | `@moix197/base-ui`; fall back to shadcn |
| Notifications | `@moix197/notifications` |
| Email | `@moix197/mailer`, `@moix197/email-integrations`, `@moix197/ai-email` |
| Payments (PayPal, MercadoPago) | `@moix197/payments` |
| WebSocket real-time (Socket.io, separate process) | `@moix197/realtime-server` |
| Background jobs (BullMQ + Redis, or `inline` driver) | `@moix197/queue` |
| Recurring-run claims (`claimRecurringJobRun`) | `@moix197/db/server` |
| Test fixtures/helpers | `@moix197/test-utils` |

Others: `ai`, `book`, `file_explorer` (`packages/filex_explorer`), `next-ui`, `pdf_handler`, `text-editor`, `workspaces`. Payments helpers: `buildWebhookAuthority`, `assertWriteMatched`. DRY lookup order: `@moix197/helpers` → `@moix197/server-helpers` → `@moix197/base-ui` → shadcn → new code.

### Naming

`user`/`userId` = system-level identity (`users`). `userTenant`/`userTenantId` = tenant-scoped membership (`userTenants`). Use `userTenantId` for ALL tenant-scoped data, filtering and permissions; mixing them causes scoping and security bugs.

### Invariants — never break

- **Auth**: routes declare `routeConfig.auth` on `customApiHandler` (`action`, `systemRoles`, `requiredPermissions`/`permissionsFrom`, `tenantIdFrom`) and read `getRequestContext()`. The `permissionsFrom` shorthands (`body.category`/`query.category`) answer 400 without a category; a function resolver must not return `[]` for a missing one. Direct `requireUserWithRole` calls pass all required params. Its `category` is always `"userTenants"` (never the data category) and `populate: { path: "tenantId" }` is required (else `userTenant.tenantId.industry` is undefined and config lookups silently fail). Any route needing a membership must resolve a `tenantId` (`tenantIdFrom`); the guard rejects lookups without an ObjectId tenant and only accepts `active` memberships.
- **Data fetching**: `useDashboardData` for dashboard data, never raw `fetch()`. `system.X` = global (not tenant-filtered, e.g. `system.plans` returns all plans), `X` = tenant-scoped: `useDashboardData("system.plans", setPlans, false)`.
- **Database**: `addItemToDb` / `updateItemFromDb` / `getDataFromDb`, never raw Mongoose. Call `validateValuesFromDataModelAndReturnOnlyValidOnes` before writing.
- **Config declaration**: every category config is declared with `defineCategoryConfig` (`@moix197/helpers`; type-only, unknown keys are compile errors). Changing a config on purpose requires updating the frozen-shape test `apps/base-app/src/__tests__/typedConfigsShape.test.ts` and its fixture (`fixtures/preConversionConfigs.json`; an industry's own categories: the same pair in `__tests__/product/`).
- **Tenant safety**: never query without `tenantId`; every new model needs a compound index on `tenantId` + primary query field.
- **Tenant-safe queries**: server `tenantId` always wins. Use `scopeFilterToTenant` / `sanitizeEqualityFilter` (`@moix197/helpers`) and `buildTenantItemFilter` / `getMembershipTenantId` / `findTenantItem` / `buildCascadeDeleteFilter` (`@moix197/server-helpers`). Validate ids with `isObjectIdString`; never spread client filters or `data` into queries. Hook lookups filled from item values go through `buildLookupFilter` (never queries with empty values) and `buildTenantPinnedRead` (`@moix197/server-helpers`).
- **Unauthenticated reads**: `/api/global/data` and `system.*` bulk reads only serve categories with a public projection (`systemCategories.ts`; merchant accounts via `toPublicMerchantAccount`).
- **User HTML**: render only via `sanitizeRichTextHtml` / `sanitizeBookHtml` (`@moix197/helpers`); never raw `dangerouslySetInnerHTML` on user content.
- **Background work**: goes through `@moix197/queue` and must work in both drivers (`bullmq` and `inline`/Vercel): no process-lifetime assumptions, idempotent jobs. Register recurring jobs via `QueueManager.addRecurringJob` (see `apps/base-app/src/config/setupWorkers.ts`) so `/api/cron/tick` runs them; each occurrence is claimed once via `claimRecurringJobRun`.
- **Webhooks**: payment webhooks go through `/api/webhooks/[provider]`: verify the provider signature (MercadoPago `x-signature` with the system account's `mp_webhook_secret`, 72h replay window; PayPal via its verify API), then `dispatchWebhookEvent` checks tenant authority (`buildWebhookAuthority`: the verifying account comes from the URL `?account=<merchantAccount _id>`, no param = system account; never from the body) before the dedupe (`WebhookEvent`) and releases the claim on failure so retries reprocess. Plain writes of just-read documents in payments use `assertWriteMatched` (throws when 0 matched; never on compare-and-set). Invalid signature → 401. Gmail Pub/Sub and OAuth specifics: README "Webhook & integration deploy notes".
- **Rate limiting**: every `customApiHandler` route gets the default policy; unauthenticated endpoints that send email or write set a stricter `routeConfig.rateLimit` via `durableIpRateLimit(prefix, limit, { noIpLimit })` (`apps/base-app/src/lib/durableIpRateLimit.ts`; a unique per-route `prefix` is required) (and per-identity limits via `rateLimit()` with a hashed `key`, e.g. `apps/base-app/src/lib/magicLinkRateLimit.ts`).
- **Secrets**: `CRON_SECRET` / `HEALTH_SECRET` bearer endpoints compare in constant time (`timingSafeEqual`; see `apps/base-app/src/lib/healthAuth.ts`). Magic-link tokens are stored only as SHA-256 hashes (`packages/web_auth/src/server/magicLinkToken.ts`).
- **Infra models** (`RecurringJobRun`, `RateLimitBucket`): `tenantId = SYSTEM_TENANT_ID`, unique compound index starting with `tenantId`, TTL index where records expire.
- **Credential models**: `MerchantAccounts` / `EmailIntegration` encrypt credentials through the shared hooks in `apps/base-app/src/lib/mongooseCredentialHooks.ts`; don't add parallel encryption paths.
- **Email text from HTML**: `extractTextFromHtml` (`@moix197/helpers`) is for text sinks only (LLM prompts, search); never render its output as HTML.
- **Idempotency**: write routes check for an existing record before insert.
- **Backend errors**: in API routes just throw (`throw new UserFacingError({ key, statusCode })` for user-facing messages, translated via `@moix197/i18n`); the handler returns `{ err: true, message }`. No manual try/catch.
- **UI**: `SolidButton` for all buttons (no raw `<button>` except inside SolidButton itself); notifications via `useNotificationActions()`, never `useNotifications()` or `alert()`; generic components accept callbacks only (no business logic, redirects or DOM manipulation).
- **Config-driven**: prefer config-driven, reusable components; never hardcode values that belong in config.
- **Status values**: only strings from `packages/helpers/src/types/statusTypes.ts`; use its helpers (`isTerminalStatus()`, `isActiveStatus()`, ...) instead of string comparisons, and prefer multi-state machines over booleans.
- **`fieldPermissions` beats wildcard grants** in the roles registry: a role with `category:*` but a `fieldPermissions` whitelist for that category+action can only touch the listed fields (others are silently stripped by `allowedFieldsForAction`). If a `customAction` with `updateField` silently fails, check the whitelist.
- Scripts that load configs must run with `tsx` (configs import React icons; `ts-node`/bare `node` fail).

## Coding principles

- **Reuse hooks, helpers and components before writing new ones.** Inspect a similar existing implementation (category or route) first; prefer consistency over new patterns or abstractions.
- Prefer extending configs over custom logic. Smallest change that solves the problem; preserve existing behavior unless asked.
- Small focused functions (~30 lines max), one thing each. Separate fetching, transformation, validation and side effects.
- Name functions after what they do (`getActiveTenantConfig()`, not `processData()`).
- DRY once there are 2+ real uses; no speculative abstractions; no dead or commented-out code; comment only the non-obvious why.
- Dependency rules: `.claude/rules/dependencies.md`.
- **Non-trivial tasks**: invoke the `write-prd` skill first (`/plan` is an alias) and produce the plan before writing code.
- **Update the related README** after a change: `packages/<pkg>/README.md` (general functionality + **API / Available Methods & Components**) or the root `README.md`.

## Git and worktrees

- Do feature work on a branch in a separate git worktree (sibling folder, e.g. `web_template-wt/<slug>`), never directly on the main checkout. Use `git worktree add <path>` to create and `npm ci` to install. Confirm with me before creating, merging or removing a worktree. Don't touch other worktrees. Don't push unless asked.
- Plans live in `plans/` (see `write-prd` / `plan` skills); execute them with `execute-prd` in its own worktree.

## Testing

**Commands:**

- `npm test`: vitest, root `vitest.config.ts` with an explicit `test.projects` list (each dir uses its own `vitest.config.ts` if present, else defaults). **A new package with tests must be added to that list.** A package config that restricts `include` must list every test dir (e.g. `packages/db` needs `src/__tests__` and `utils/__tests__`). Integration configs (`vitest.integration.config.ts`, mongodb-memory-server) run via `npm run test:integration` inside the package. Single file: `npx vitest run <path>`.
- Typecheck: `npm run typecheck`. Build: `npm run build`.
- Browser tests: `npm run test:e2e` (Playwright, `apps/e2e`; builds the app first, `-- --no-build <file>` skips that). README "Browser tests" says how to write one. Core tests in `tests/core/`, an app's own in `tests/product/`.
- No single `check` gate exists yet; skills that mention `check` map to: typecheck + `npm test` + `npm run build`.

**Strategy:**

- Runner: Vitest. Files at `packages/<pkg>/src/__tests__/<feature>.test.ts` and `apps/base-app/src/__tests__/`; core tests use the example app (`__tests__/exampleApp/`: `workshop`, `repairs`, `technician`), never this app's industries or roles, whose tests go in `__tests__/product/`; MCP server at `apps/mcp-server/src/__tests__/` (test `sanitize.ts`, `configLoader` smoke, `explain_category` output shape; not URI handlers or tool registration).
- Unit tests use DI mocks: inject DB functions (`getDataFromDb`, `addItemToDb`, `updateItemFromDb`) as `vi.fn()`; never hit a real DB.
- Fixtures always include `tenantId`, use statuses from `statusTypes.ts`, and come from `makeX(overrides?)` factories.
- Test a failure path for each happy path (assert side-effect mocks NOT called on throw) and idempotency guards explicitly.
- Prefer `expect.objectContaining()`; use `vi.useFakeTimers()` / `vi.useRealTimers()` for time-dependent logic.
- Every bug fix gets a regression test that fails before and passes after.
- Browser tests cover few flows, those that hurt most when they break (sign-in, workspaces, roles, isolation, payments, the main record flow), not every generated CRUD screen. No fixed waits, no retries, find by role and label; never use a real account or database.
