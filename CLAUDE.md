# CLAUDE.md - Project Context for Claude Code


## Important notes and rules 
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

## 6. MCP Server — Mandatory Usage — When to Use Each Tool

MCP tools are the primary source of truth for architecture understanding. 
File reading is a fallback for when MCP tools return insufficient detail.

**Required before any task:**
- Analysis or refactor task → `explain_category` on all affected categories first
- Any utility function → `search_helpers` before writing anything  
- Any auth/permissions work → `get_rbac` before writing anything
- Any config question → `get_config` before opening any file

The timioo MCP server (v1) is built and available. Use `mcp://guide` as the authoritative reference if unsure which tool to use.

| When you need to... | Use this |
|---|---|
| Understand what a config category does (hooks, RBAC, schema, access mirroring) | `explain_category { category }` |
| Find where a symbol, helper, or model is defined | `find_owner { symbol }` |
| Check RBAC permissions before writing auth logic | `get_rbac { industry }` |
| Look up field names or indexes on a Mongo model | `get_schema { model }` |
| Find which configs use a specific field or option | `search_configs { query, scope }` |
| Compare how two industries differ | `diff_industry_configs { industryA, industryB }` |
| Check if a helper already exists before writing one | `search_helpers { query }` |
| Get props for a UI component | `get_component_api { component }` |
| List all available packages | `list_packages` |
| Review the CategoryConfig contract before writing/editing a config | `get_config_api { key?, tier? }` |
| Validate a config category (shape, sub-keys, registrations) | `validate_config { category }` |

**Mandatory call rules:**
- Before writing any new feature touching RBAC or permissions, call `explain_category` for all affected categories
- Before writing any utility function, call `search_helpers` to check if it already exists in `@moix197/helpers`
- Before reading a config file directly, try `get_config` first — it returns the sanitized summary faster
- Before writing any new config or editing an existing one's top-level shape, call `get_config_api` to review the contract
- After editing any config file or registration touchpoint, call `validate_config` to verify correctness
- Use `mcp://guide` as the authoritative reference if unsure which tool to use

shadcn MCP is available now: use `mcp__shadcn__search_items_in_registries` before building any new UI component from scratch.

---

## 7. Common Patterns

**Follow these canonical patterns when implementing new routes or hooks.**

**requireUserWithRole** — canonical create route example:
```typescript
const { userToken, userTenant } = await requireUserWithRole({
    req,
    allowedSystemRoles: ["owner", "user"],
    requiredPermissions: [`${category}:create`],
    models: basicModels,
    action: "create",
    category: "userTenants",        // <- always "userTenants"
    data: { tenantId: activeTenantId },
    secret: process.env.NEXTAUTH_SECRET!,
    populate: { path: "tenantId" }, // <- required for userTenant.tenantId.industry
});
```

**system.X vs X:**
- `system.plans` = global, not filtered by tenant (platform tiers, payment processors)
- `plans` = tenant-scoped (the tenant's own plans/processors)
- Use `useDashboardData("system.plans", setPlans, false)` for global; omit `system.` for tenant-scoped

**addValue hook** — canonical lifecycle hook:
```typescript
beforeNew: [{
    type: "addValue",
    staticValues: { status: "pending" },
    userValues: { createdBy: "userTenant._id", tenantId: "userTenant.tenantId._id" },
    fromDbValues: [{
        name: "projects",
        dynamicData: [{ key: "_id", value: "projectId" }],
        valuesToUse: [{ key: "title", value: "projectTitle" }],
    }],
}]
```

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

**Always invoke the `git-wt` skill (`.claude/skills/git-wt/SKILL.md`) for any worktree work** — creating, switching, merging, resolving conflicts, or cleaning up. The skill is the source of truth for the canonical commands and pitfalls.

Quick rules (the skill has the full version):
- **Starting a new feature/branch**: ask the user if they want to create a worktree via `git-wt create <branch> --from <ref> --local`. Both `--from` and `--local`/`--remote` are required.
- **Merging back**: always use `git-wt merge <branch> --into <target>` with the target passed explicitly. **Do NOT pass `--remove` and do NOT delete the branch** unless the user explicitly asks to clean up.
- **Removing a worktree**: only when the user explicitly asks. Use `git-wt remove <branch>` (keeps the branch by default).
- **Conflicts**: resolve inside the worktree directory, commit, re-run the same `git-wt merge` command. Never `git checkout` the target branch manually.
- Never create, merge, or remove worktrees silently — always confirm first.
