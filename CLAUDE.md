# CLAUDE.md - Project Context for Claude Code


## Important notes and rules 
- **When reporting information to me, be extremely concise and sacrifice grammar for sake of concision.**
- **Always orchestrate — the main context is the orchestrator only, never the worker.** ALL work (research, searching, reading files, writing/editing code, running tests, debugging, planning research, etc.) MUST be delegated to subagents (`Agent` tool). The orchestrator decomposes the task, dispatches subagents, collects their results, and decides next steps — it does not search, read, or edit files itself. Spawn multiple subagents in parallel for independent units of work. This keeps the main context lean and the work coordinated. (MCP tool calls per the rules below are still made directly; the subagent rule applies to file/code work.)
- **Routes and Pages should remain thin**. Business logic lives in configs, hooks, shared packages, or services.
- **Shared packages are the primary abstraction layer of the platform** Prefer shared packages before implementing new logic inside apps/ and avoid duplicating logic already implemented in packages/..
- **Every mongo model change has side effects** never add fields to Mongo models without updating the corresponding config and validation.
- **Reuse Hooks** Prefer existing hooks over local state logic when a hook already exists.
- Inspect an existing implementation of a similar category or route before introducing a new pattern
- When unsure, prefer consistency with the existing codebase over introducing new patterns or abstractions.
- **Small focused functions** — functions should do one thing. 
  If a function exceeds ~30 lines, it's doing too much. Break it into 
  smaller named functions that describe what they do.
- **Separation of concerns** — don't mix data fetching, transformation, 
  validation, and side effects in the same function. Each step should be 
  independently readable and ideally reusable.
- **Name functions after what they do, not how they do it** — 
  `getActiveTenantConfig()` not `processData()`. If you can't name it 
  clearly, the function is probably doing too much.
- Use the timioo MCP server to gather context:
   - `explain_category` for any category you will touch
   - `get_rbac` before any auth or permissions work
   - `search_configs` before searching files for where something is configured
   - `find_owner` before searching files for where a symbol lives
   - `get_schema` before reading any model file directly
- **Never read config, model, RBAC, or route files directly until MCP tools 
have been called first and returned insufficient information.**
- Skipping MCP tools to read files directly is always wrong, even for 
analysis or planning tasks.
- **Always invoke the `new-config-category` skill when creating a new config category.** Do not create config files, models, or registration edits by hand.
- **Always call `get_config_api` before writing any new config or touching an existing one's top-level shape.** This is the authoritative contract — the TypeScript type is intentionally loose and is not the source of truth.
- **Always call `validate_config` after editing a config file or any of its registration touchpoints** (`configs.ts`, `models.ts`, `DashboardContext.tsx`, `registry.ts`). Resolve errors before considering the task complete.
- always use git-wt when starting to work in a new feature.

## 1. Architecture Overview

Config-driven Next.js monorepo (Turborepo). Configs in `apps/base-app/src/data/config/` auto-generate DB models, API endpoints, UI forms, validation, and CRUD. Multi-tenant: all data scoped by `tenantId`; user membership within a tenant creates a `userTenant` record. Hierarchy: System Tenant → Industry Tenants (weddings, gyms, etc.) → Tenant Data. Industry determines configs, roles, and permissions. Multiple configs can share one DB collection (multi-config single-model). Automation runs through lifecycle hooks (`beforeNew`, `afterNew`, `beforeUpdate`, `afterUpdate`) — not in routes.

---

## 2. Monorepo Package Routing

| Concern | Package | Notes |
|---|---|---|
| Auth (JWT, OAuth, requireUserWithRole) | `@moix197/auth` | |
| Dashboard UI, useDashboardData hook | `@moix197/dashboard` | |
| Database CRUD (addItemToDb, etc.) | `@moix197/db` | |
| Form validation | `@moix197/validation` | |
| Universal utilities (getByPath, slugify, etc.) | `@moix197/helpers` | Safe in frontend AND backend |
| Backend-only utilities | `@moix197/server-helpers` | **Never import in client components** — imports mongoose/db/mailer |
| Payment integrations (PayPal) | `@moix197/payments` | |
| Base UI components (SolidButton, etc.) | `@moix197/base-ui` | Use first; if missing, use shadcn |
| Additional UI components | shadcn (`mcp__shadcn__*` tools) | Use when `@moix197/base-ui` doesn't have the component |
| Notifications (useNotificationActions) | `@moix197/notifications` | |
| Email sending | `@moix197/mailer` | |
| WebSocket real-time | `@moix197/realtime-server` | Socket.io-based; runs as separate process |
| Background jobs / scheduled tasks | `@moix197/queue` | BullMQ + Redis |

---

## 3. Naming Conventions

`user` / `userId` = system-level user from `users` collection (auth identity).
`userTenant` / `userTenantId` = tenant-scoped membership from `userTenants`. Use `userTenantId` for ALL tenant-scoped data, filtering, and permissions. Using `userId` when you mean `userTenantId` causes data scoping and security bugs.

---

## 4. Invariants — Never Break These

- **Auth**: Always use `requireUserWithRole` with all required params
- **Data fetching**: Always `useDashboardData` — never raw `fetch()` for dashboard data
- **Database**: Always `addItemToDb` / `updateItemFromDb` / `getDataFromDb` — never raw Mongoose
- **Notifications**: Always `useNotificationActions()` — never `useNotifications()` or `alert()`
- **Buttons**: Always use SolidButton for all buttons. Do not use raw <button> unless implementing the SolidButton component itself. 
- **Validation**: Always call `validateValuesFromDataModelAndReturnOnlyValidOnes` before writing to DB
- **DRY/reuse**: Check `@moix197/helpers` (universal) and `@moix197/server-helpers` (backend) before writing any utility
- **`category` in `requireUserWithRole`**: Always `"userTenants"` — never the actual data category
- **Generic UI components**: Accept callbacks only — no business logic, redirects, or DOM manipulation
- **Config-driven**: Prefer config-driven, reusable components; never hardcode values that belong in config
- **Backend errors**: In API routes, just `throw new Error("message")` — `apiHandler` from `@moix197/next-ui` catches all thrown errors and returns `{ err: true, message }`. No manual try/catch or error response needed.
- **Idempotency**: Write routes must guard against duplicate execution — check for an existing record before insert
- **Indexes**: Every new model needs a compound index on `tenantId` + primary query field. Never query without `tenantId` in the filter.
- **Status values**: Only use status strings from `packages/helpers/src/types/statusTypes.ts`. Prefer multi-state status machines over single boolean flags.

---

## 5. Change Strategy

When implementing a feature:

0. **For any non-trivial task, invoke the `write-prd` skill first** (`.claude/skills/write-prd/SKILL.md`). Research with agents, design with the right specialist, decide mid-flow whether to output the plan as sequential phases or as a kanban DAG of issues, and produce the plan before writing any code. (`/plan` still works as an alias during the migration window.)
1. Prefer extending configs over adding custom logic
2. Reuse existing helpers before creating new ones
3. Reuse existing UI components before creating new ones
4. Follow patterns already used in similar categories
5. Make minimal changes rather than large refactors
6. Preserve existing behavior unless explicitly asked to change it
7. **Update the related README** — after executing a plan, update the relevant README (`packages/<pkg>/README.md` for package changes, or the root `README.md` for general changes) with documentation covering general functionality and an **API / Available Methods & Components** section listing the public interface (exported functions, hooks, components, etc.)
8. **Update MCP meta-schema** — if any phase adds or removes a config top-level key, update `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` (add/remove the key, set correct tier/type/counts/examples) and run `npx turbo run test --filter=mcp-server` to verify. This keeps `validate_config` and `get_config_api` accurate.

## 6. MCP Server — Mandatory Usage

MCP tools are the source of truth for architecture understanding; file reading is a fallback when MCP returns insufficient detail. **See `mcp://guide` for the full tool selection table.**

**Mandatory calls (skipping these to read files directly is always wrong):**
- Before any analysis/refactor → `explain_category` for every affected category
- Before any auth/permissions work → `get_rbac`
- Before writing any utility → `search_helpers` (check `@moix197/helpers` first)
- Before opening any config file → `get_config`
- Before writing/editing a config's top-level shape → `get_config_api`
- After editing a config or registration touchpoint → `validate_config`
- After adding/removing a config top-level key → update `categoryConfigMetaSchema.ts` + run meta-schema tests
- Before building a new UI component from scratch → `mcp__shadcn__search_items_in_registries`

---

## 7. Common Patterns

Canonical code examples live in MCP, not here. Before writing a new route, lifecycle hook, or `requireUserWithRole` call, fetch the pattern via `explain_category` or `get_lifecycle_hooks` — they return the up-to-date canonical form.

**system.X vs X:** `system.plans` is global (not tenant-scoped); `plans` is tenant-scoped. Use `useDashboardData("system.plans", setPlans, false)` for global; omit `system.` prefix for tenant-scoped.

---

## 8. Known Gotchas

- **Config dynamic import fails** — configs import React icons (`FaBoxes`, etc.), so scripts loading configs must use `tsx`, not `ts-node` or bare `node`.
- **`system.X` is global** — not filtered by tenant. `system.plans` returns all plans across all tenants.
- **`category: "userTenants"` in requireUserWithRole** — always this string regardless of the route's actual category.
- **`populate: { path: "tenantId" }` is required** — without it `userTenant.tenantId.industry` is undefined and config lookups silently fail.
- **`@moix197/server-helpers` is backend-only** — it imports mongoose, `@moix197/db`, and `@moix197/mailer`. Never import in a client component or any file that runs in the browser.
- **DRY lookup order** — before writing anything new: `@moix197/helpers` → `@moix197/server-helpers` (backend) → `@moix197/base-ui` → shadcn → write new code.
- **Status type reference** — valid status enums live in `packages/helpers/src/types/statusTypes.ts`. Never invent status strings. Use the provided helper functions (`isTerminalStatus()`, `isActiveStatus()`, etc.) instead of hardcoded string comparisons.
- Config categories may share the same Mongo collection; do not assume one model per config.
- **`fieldPermissions` overrides wildcard grants** — in the roles registry, a role may have `category:*` (full access) but if `fieldPermissions` also specifies fields for that category+action (e.g., `aiEmailDrafts: { update: ['editReply'] }`), the field whitelist wins. Only the listed fields can be updated; all others are silently stripped by `allowedFieldsForAction`. When a `customAction` with `updateField` silently fails, check `fieldPermissions` in the registry — the target field may not be whitelisted for the user's role.

---

## Testing

- **Runner**: Vitest. Test files live in `packages/<pkg>/src/__tests__/[feature].test.ts`. Tests currently exist only in `packages/`, not in `apps/`.
- **Unit tests with DI mocks** — DB functions (`getDataFromDb`, `addItemToDb`, `updateItemFromDb`) are injected as dependencies and replaced with `vi.fn()` in tests. Do not call real DB or mongoose in unit tests.
- **Always include `tenantId` in fixtures** — test data without `tenantId` represents a query that cannot exist in production and will give false confidence.
- **Use status values from `statusTypes.ts`** — never invent status strings in fixtures. Use only values defined there (`"paid"`, `"pending"`, `"void"`, `"failed"`, etc.).
- **Use fixture factories for complex objects** — define a `makeX(overrides?)` factory that returns a valid default object merged with overrides. Avoid duplicating fixture literals across test cases.
- **Test error paths and side-effect suppression** — for every happy path, test at least one failure path. Assert that side-effect mocks (e.g., `addItemToDb`) were NOT called when the function throws.
- **Test idempotency explicitly** — any write operation with an idempotency guard must have a test case reflecting it (e.g., "does not create duplicate when X already exists").
- **Use `expect.objectContaining()`** for mock call assertions — avoid brittle full-object matching that breaks on unrelated field additions.
- **Use `vi.useFakeTimers()` / `vi.useRealTimers()`** in `beforeEach`/`afterEach` for any logic that depends on `Date.now()` or time-based calculations.

- **MCP server**: `apps/mcp-server/src/__tests__/`. Focus on `sanitize.ts` (pure), `configLoader` smoke (stub integrity), and `explain_category` output shape (`dataQuality` field). Do not test resource URI handlers or tool registration.

**Future direction (not yet implemented):**

- **Integration tests** — as the codebase grows, prefer integration tests over DI mocks for config/hook execution paths. These should hit a real test DB (`MONGODB_URI_TEST` env var) rather than mocking the DB layer. Target location when implemented: `tests/integration/` at repo root with its own Vitest config. Until then, continue the DI mock pattern.
- **E2E tests (Playwright): deferred** — the config-driven architecture means integration tests against a real MongoDB cover the meaningful contract surface (CRUD generation, lifecycle hooks, tenant isolation, webhook processing) without browser overhead. E2E would not add proportionate value at current scale and introduces significant flakiness risk in multi-tenant seed/teardown cycles. Revisit if the system adds complex browser-side auth flows (OAuth2 PKCE, SSO) that cannot be exercised at the HTTP layer. If added, scope to `tests/e2e/` using Playwright, targeting only auth flows and critical payment confirmation paths — never generated CRUD screens.

---

## 9. git-wt (Worktree Manager)

For any worktree work (create, switch, merge, resolve conflicts, remove), invoke the `git-wt` skill — it has the canonical commands and pitfalls. Always confirm with the user before creating, merging, or removing a worktree.
