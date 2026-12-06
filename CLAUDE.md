# CLAUDE.md — Project Context for Claude Code

## Communication

- When reporting information to me, be extremely concise and sacrifice grammar for sake of concision.

## Tooling

- **Package manager is npm** (npm workspaces + Turborepo). Always use `npm` / `npx` (not pnpm or yarn).
- Build: `npm run build` (turbo). Dev: `npm run dev`. Tests: `npm test` (vitest run), `npm run test:watch`.
- Typecheck: `npm run typecheck` (turbo; each workspace's `tsc --noEmit`, all strict incl. `apps/base-app`). Lint: `npm run lint` (runs base-app `next lint`). Node 22 (`.nvmrc`).
- **Deployment modes**: Docker (default; Redis + BullMQ + Socket.io) or Vercel serverless (README "Serverless deployment"). Flags: `QUEUE_DRIVER=bullmq|inline`, `NEXT_PUBLIC_REALTIME_DRIVER=socketio|none`, `VERCEL`, `STORAGE_ENVIROMENT=supabase` (required on Vercel).

## Subagents

- **Always delegate subtasks to subagents.** Research, codebase exploration, file searches, multi-step investigation and self-contained implementation run in a subagent (Task/Agent tool), not inline.
- **Main context coordinates, subagents do the legwork.** Synthesize results and decide in the main thread.
- **One subagent per discrete subtask**, scoped narrowly, returning only the conclusion or artifact needed.

## Project knowledge (timioo MCP)

There is no `.ai/` knowledge base. The `timioo` MCP server (`.mcp.json`, `apps/mcp-server`) is the source of truth for architecture. **Call MCP tools first; read files directly only when they return insufficient detail** (even for analysis or planning).

| When you need to... | Use |
|---|---|
| Understand a config category (hooks, RBAC, schema, access mirroring) | `explain_category { category }`: required for every category you touch |
| Find where a symbol, helper or model is defined | `find_owner { symbol }` |
| RBAC / permissions (required before any auth work) | `get_rbac { industry }` |
| Model field names / indexes | `get_schema { model }` |
| Which configs use a field or option | `search_configs { query, scope }` |
| Compare industries | `diff_industry_configs { industryA, industryB }` |
| Check a helper exists before writing one | `search_helpers { query }` |
| Component props | `get_component_api { component }` |
| Read a config (sanitized summary) | `get_config` |
| List packages | `list_packages` |

`mcp://guide` is the authoritative reference if unsure which tool to use. Use shadcn MCP (`mcp__shadcn__search_items_in_registries`) before building a new UI component from scratch.

## Architecture

Config-driven Next.js 15 / React 19 monorepo (Turborepo, npm workspaces: `apps/base-app`, `apps/mcp-server`, `packages/*`). Configs in `apps/base-app/src/data/config/` generate DB models, API endpoints, UI forms, validation and CRUD. Multi-tenant: all data scoped by `tenantId`. Hierarchy: System Tenant → Industry Tenants → Tenant Data; industry determines configs, roles and permissions. Several configs may share one Mongo collection (do not assume one model per config). Automation runs through lifecycle hooks (`beforeNew`, `afterNew`, `beforeUpdate`, `afterUpdate`), not in routes.

- **Routes and pages stay thin.** Logic lives in configs, hooks, shared packages or services.
- **Shared packages are the primary abstraction layer.** Look in `packages/` before adding logic to `apps/`; don't duplicate it.
- **Every Mongo model change has side effects.** Never add a model field without updating its config and validation.
- No circular dependencies between packages; new code goes in the package that owns the concern.

### Package routing

| Concern | Package |
|---|---|
| Auth (JWT, OAuth, `requireUserWithRole`) | `@moix197/auth` (`packages/web_auth`) |
| Dashboard UI, `useDashboardData` | `@moix197/dashboard` (`packages/base-dashboard`) |
| DB CRUD (`addItemToDb`, ...) | `@moix197/db` |
| Form validation | `@moix197/validation` |
| Forms | `@moix197/forms` |
| Universal utils (`getByPath`, `slugify`, ...), status types | `@moix197/helpers`: safe in frontend and backend |
| Backend-only utils | `@moix197/server-helpers`: **never import in client components** (pulls mongoose/db/mailer) |
| API handlers (`apiHandler`) | `@moix197/next-ui` |
| Base UI components (`SolidButton`, ...) | `@moix197/base-ui`; fall back to shadcn |
| Notifications | `@moix197/notifications` |
| Email | `@moix197/mailer`, `@moix197/email-integrations`, `@moix197/ai-email` |
| Payments (PayPal) | `@moix197/payments` |
| WebSocket real-time (Socket.io, separate process) | `@moix197/realtime-server` |
| Background jobs (BullMQ + Redis, or `inline` driver) | `@moix197/queue` |
| Rate limiting (`consumeRateLimit`), recurring-run claims (`claimRecurringJobRun`) | `@moix197/db/server` |

Others: `ai`, `book`, `cubone-explorer`, `data-importer`, `file_explorer`, `pdf_handler`, `scroll-animation`, `text-editor`, `workspaces`. DRY lookup order: `@moix197/helpers` → `@moix197/server-helpers` → `@moix197/base-ui` → shadcn → new code.

### Naming

`user`/`userId` = system-level identity (`users`). `userTenant`/`userTenantId` = tenant-scoped membership (`userTenants`). Use `userTenantId` for ALL tenant-scoped data, filtering and permissions; mixing them causes scoping and security bugs.

### Invariants — never break

- **Auth**: always `requireUserWithRole` with all required params; its `category` is always `"userTenants"` and `populate: { path: "tenantId" }` is required (else `userTenant.tenantId.industry` is undefined and config lookups silently fail).
- **Data fetching**: `useDashboardData` for dashboard data, never raw `fetch()`. `system.X` = global (not tenant-filtered), `X` = tenant-scoped.
- **Database**: `addItemToDb` / `updateItemFromDb` / `getDataFromDb`, never raw Mongoose. Call `validateValuesFromDataModelAndReturnOnlyValidOnes` before writing.
- **Tenant safety**: never query without `tenantId`; every new model needs a compound index on `tenantId` + primary query field.
- **Tenant-safe queries**: server `tenantId` always wins. Use `scopeFilterToTenant` (`@moix197/helpers`) and `buildTenantItemFilter` / `findTenantItem` / `buildCascadeDeleteFilter` (`@moix197/server-helpers`). Validate ids as ObjectId strings; never spread client filters or `data` into queries. Membership lookups require `tenantId` + active status.
- **User HTML**: render only via `sanitizeRichTextHtml` / `sanitizeBookHtml` (`@moix197/helpers`); never raw `dangerouslySetInnerHTML` on user content.
- **Background work**: goes through `@moix197/queue` and must work in both drivers (`bullmq` and `inline`/Vercel): no process-lifetime assumptions, idempotent jobs. Register recurring jobs via `QueueManager.addRecurringJob` (see `apps/base-app/src/config/setupWorkers.ts`) so `/api/cron/tick` runs them; each occurrence is claimed once via `claimRecurringJobRun`.
- **Webhooks**: verify the provider signature, then dedupe with `claimWebhookEvent` / `ProcessedWebhookEvent` (`@moix197/payments`); reject stale events. MercadoPago (`x-signature`, per-account `mp_webhook_secret`), PayPal, Gmail Pub/Sub specifics: README "Webhook & integration deploy notes".
- **Rate limiting**: unauthenticated endpoints that send email or write use `consumeRateLimit` (`@moix197/db/server`; app wrapper `apps/base-app/src/lib/rateLimit.ts`).
- **Secrets**: `CRON_SECRET` / `HEALTH_SECRET` bearer endpoints compare with `timingSafeEqual` (`@moix197/helpers`; see `apps/base-app/src/lib/healthAuth.ts`).
- **Infra models** (`RecurringJobRun`, `ProcessedWebhookEvent`, `RateLimitBucket`): `tenantId = SYSTEM_TENANT_ID`, unique compound index starting with `tenantId`, TTL index where records expire.
- **Idempotency**: write routes check for an existing record before insert.
- **Backend errors**: in API routes just `throw new Error("message")`; `apiHandler` returns `{ err: true, message }`. No manual try/catch.
- **UI**: `SolidButton` for all buttons (no raw `<button>`); notifications via `useNotificationActions()`, never `alert()`; generic components accept callbacks only.
- **Status values**: only strings from `packages/helpers/src/types/statusTypes.ts`; use its helpers (`isTerminalStatus()`, ...) and prefer multi-state machines over booleans.
- **`fieldPermissions` beats wildcard grants** in the roles registry: if a `customAction` update silently fails, check the field whitelist.
- Scripts that load configs must run with `tsx` (configs import React icons).

## Coding principles

- **Reuse hooks, helpers and components before writing new ones.** Inspect a similar existing implementation first; prefer consistency over new patterns or abstractions.
- Prefer extending configs over custom logic. Smallest change that solves the problem; preserve existing behavior unless asked.
- Small focused functions (~30 lines max), one thing each. Separate fetching, transformation, validation and side effects.
- Name functions after what they do (`getActiveTenantConfig()`, not `processData()`).
- DRY once there are 2+ real uses; no speculative abstractions; no dead or commented-out code; comment only the non-obvious why.
- Dependency rules: `.claude/rules/dependencies.md`.
- **Update the related README** after a change: `packages/<pkg>/README.md` (general functionality + **API / Available Methods & Components**) or the root `README.md`.

## Git and worktrees

- Do feature work on a branch in a separate git worktree (sibling folder, e.g. `web_template-wt/<slug>`), never directly on the main checkout. Don't touch other worktrees. Don't push unless asked.
- Plans live in `plans/` (see `write-prd` / `plan` skills); execute them with `execute-prd` in its own worktree.

## Testing

**Commands:**

- `npm test`: vitest, root `vitest.config.ts` with `test.projects: ["packages/*", "apps/*"]` (each dir uses its own `vitest.config.ts` if present, else defaults. A package config that restricts `include` must list every test dir (e.g. `packages/db` needs `src/__tests__` and `utils/__tests__`); ~47 files / 755 tests across helpers, validation, payments, queue, ai, ai-email, db, next-ui, email-integrations, server-helpers, base-ui, mcp-server). A new package with tests is picked up automatically. Single file: `npx vitest run <path>`.
- Typecheck: `npm run typecheck`. Build: `npm run build`.
- No e2e suite and no single `check` gate exist yet; skills that mention `check`/e2e map to: typecheck + `npm test` + `npm run build`.

**Strategy** (current state; e2e is deferred):

- Runner: Vitest. Files at `packages/<pkg>/src/__tests__/<feature>.test.ts`; MCP server at `apps/mcp-server/src/__tests__/` (test `sanitize.ts`, `configLoader` smoke, `explain_category` output shape; not URI handlers or tool registration).
- Unit tests use DI mocks: inject DB functions (`getDataFromDb`, `addItemToDb`, `updateItemFromDb`) as `vi.fn()`; never hit a real DB.
- Fixtures always include `tenantId`, use statuses from `statusTypes.ts`, and come from `makeX(overrides?)` factories.
- Test a failure path for each happy path (assert side-effect mocks NOT called on throw) and idempotency guards explicitly.
- Prefer `expect.objectContaining()`; use `vi.useFakeTimers()` / `vi.useRealTimers()` for time-dependent logic.
- Every bug fix gets a regression test that fails before and passes after.
- Future: integration tests against a real test DB (`MONGODB_URI_TEST`) in `tests/integration/`; Playwright e2e only for auth flows and payment confirmation if ever added.
