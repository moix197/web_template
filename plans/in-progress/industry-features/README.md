# Plan: Industry features and billing-off workspaces

**Created:** 2026-12-09
**Branch:** `feat/industry-features` (worktree `H:/proyectos/web_template-wt/industry-features`, base `develop`)
**Status:** in-progress (started 2026-12-09)
**Depends on:** hard: `industry-registry`; soft: `env-check` (no code dependency; the feature env rules live in `poc-workspaces`), `first-boot-setup` (shares `tenants.ts` and `customApiHandler.ts`; rebase)

## Context

Plan 6a of the poc-factory series (`plans/.research/poc-factory/brief.md`). The
`industry-registry` PRD makes one typed entry per industry the single source.
This PRD gives each industry a `features` set and enforces it per request from
the workspace's industry:
- routes are gated, and feature categories disappear from configs and nav;
- billing-off workspaces are always active;
- background jobs skip tenants without the feature.

Sibling PRD `poc-workspaces` (visibility, operator-created workspaces,
`ENABLED_INDUSTRIES`, env rules, branding) builds on this one and merges after
it.

### Dependencies

`industry-registry` must be merged into `develop`. **FINAL contract** relied on:
- `IndustryDefinition` and `defineIndustry()` live in
  `apps/base-app/src/industries/_core/defineIndustry.ts`. New fields are
  optional, each with a `resolve<Field>(entry)` default, and existing entries
  (`apps/base-app/src/industries/<key>/industry.ts`) are never edited.
- `industryRegistry` (`apps/base-app/src/industries/registry.ts`) exposes
  `list`, `byKey`, `keys`, `categoriesByIndustry`, `homeByIndustry`, plus
  `LEGACY_INDUSTRY_KEYS`.
- Nothing reachable from the registry may import roles, models, mongoose,
  `@moix197/db`, server-helpers, `configs.ts` or `tenants.ts` (guard test),
  because client components import it. All server-side feature logic therefore
  lives in `apps/base-app/src/lib/`. Only the pure field type, its resolver and
  the feature → category table live under `industries/_core/`.
- Legacy and unknown industries (`lovebooks`, `custom`, anything else) get
  common configs only and no roles.
- The standard role preset gives owners `"*"`, so feature gating is a separate
  check and never relies on permissions.

This PRD has no code dependency on `env-check` or `app-secret`. Env rules and the
derived-key warning are in `poc-workspaces`.

Soft interaction with `first-boot-setup`: its Phase 2b rewires the `subscriptions`
`afterNew` action in `data/config/tenants.ts` (system ids resolved by rules) and
its Phase 1 edits `customApiHandler.ts` (a different function from the one
C01 here edits). C01/C02 add their `condition` and `featureGateMiddleware` on
top of whichever version is on `develop`; rebase if both are in flight.

### Key decisions

1. **Features.** `billing`, `payments`, `aiEmail`, `gmail`, `files`, `realtime`.
   - `resolveFeatures(entry)`: an omitted `features` means all on, so every
     current industry behaves as today, pinned by tests.
   - Legacy and unknown industries have **no** features (fail closed).
   - The `system` industry has a feature exactly when some non-legacy,
     non-system industry has it.
2. **`billing` and `payments` are separate flags.** Verified in code; the split
   is cheap because the data already partitions by owner tenant.
   - **`billing` = platform billing.** Platform subscriptions, checkout
     sessions and invoices all live in the **system tenant**: see
     `payments/subscription/route.ts:194` (`requireSystemTenantId`),
     `subscriptionLifecycle.ts` filters `tenantId: systemTenantId`
     (l.169/250/337), and `getUnpaidActiveQuery(systemTenantId)`. The flag covers:
     - routes `payments/subscription`, `subscriptions/*`, `admin/billing/*`, and
       `payments/merchant-accounts/connect` (system owner connecting system-tenant
       accounts; route header l.7-9);
     - the trial `afterNew` in `tenants.ts` and the read-only gate;
     - all subscription lifecycle jobs;
     - category `subscriptions` and the plan picker (`tenants` related
       `subscriptions`, which reads `system.plans`).
   - **`payments` = the workspace's own customer payments.** Rows carry the
     **workspace** `tenantId`: `payments/checkout/route.ts` reads `plans` and
     `merchantAccounts` with `tenantId: <caller tenant>` (l.~116, ~145), and so
     does `payments/capture`. The flag covers:
     - routes `payments/checkout` and `payments/capture`;
     - categories `plans`, `merchantAccounts`, `payments`, `transactions`,
       `invoices`, `checkoutSessions` in workspace scope (platform rows of these
       collections live in the system tenant, outside any workspace scope);
     - `tenants` related `merchantAccounts`.

     It has no jobs.
   - **`webhooks/[provider]` serves both.** It resolves the verifying merchant
     account from the URL (`resolveWebhookMerchantAccount`, l.~88).
     `account.tenantId === SYSTEM_TENANT_ID` means platform billing; any other
     tenant means that tenant's customer payments.
     - The gate applies only the deployment layer: the route is open when the
       deployment has `billing` **or** `payments`.
     - Per-tenant enforcement is structural: a workspace without `payments`
       cannot create a merchant account or check out (category and routes are
       gated), so no tenant-owned account can exist for it.
3. **One gate in `customApiHandler`, two layers.**
   - **Deployment layer:** a route mapped to a feature returns 404 when no
     enabled industry has the feature. This covers unauthenticated webhooks and
     OAuth callbacks.
   - **Workspace layer:** when auth resolved a membership, the request gets 403
     `errors.featureNotEnabled` if the workspace's industry lacks the feature.
   - **Upload exception:** `/api/upload` authenticates in-handler (multipart), so
     it calls `assertIndustryFeature` itself.
   - **Route-inventory test:** every `app/api/**/route.ts` must appear in
     `ROUTE_FEATURES` as a feature, a feature list (mixed routes), or an explicit
     `"none"`. A new route folder without an entry fails the test.
4. **Billing off means always active.**
   - The workspace is created `active` with no trial subscription.
   - The single billing status writer (`updateTenantStatusFromPlan`) and
     `expireTrials` no-op for it.
   - Operator actions that would comp or cancel a platform subscription for it
     are refused.
   - Read-only goes through a typed app-level
     `assertWorkspaceWritable(userTenant, category, skipCategories)`, used by
     every gated route. An inventory test forbids raw `assertTenantActive` in
     routes.
   - **Fail closed:** an unresolvable tenant still throws. The pause exemption
     applies only to a **known** industry that turns billing **off**; legacy and
     unknown industries stay subject to the freeze exactly as today
     (`billingMode`: `on | off | unknown`).
5. **Industry is locked after creation.** It is already absent from the tenants
   update form. `immutable: true` on the Tenant model backs that up, so nobody
   can switch into a billing-off industry to escape payment.
6. **Background jobs keep registering per deployment.** Each job checks its
   tenant through an injected `(tenantId) => Promise<boolean>`: one indexed read
   per job, no process-lifetime cache, the same under `bullmq` and `inline`.

## Scope

In scope:
- feature flags and the route/config gate;
- the billing-off lifecycle: creation, read-only, status writers, operator
  actions, jobs;
- the industry lock;
- Gmail and AI job skips.

Out of scope / later:
- In `poc-workspaces`: visibility, operator-created workspaces,
  `ENABLED_INDUSTRIES`, env rules, the derived-key warning, branding.
- Migrating existing subscriptions when an industry later turns billing off.
- Revoking existing Gmail watches.
- Per-tenant checks inside the shared webhook beyond the structural rule.

## How to execute

Two options — pick one:

**Option A — `/execute-prd industry-features` (subagent-dispatched, recommended).**
Run `/execute-prd industry-features` from the main checkout. It runs autonomously:
creates the worktree, reads BOARD.md, computes the Ready set, dispatches up to
N specialist subagents in parallel (default `--concurrency 3`) for `mode: afk`
cards, runs the review gate on each (fix every finding until green with zero
blocking findings and zero nits), and starts the next batch on its own. At the
end it runs Final Verification and stops for merge approval.
Stops early at `mode: hil` cards or a card that can't be made clean. See
[`.claude/skills/execute-prd/SKILL.md`](../../../.claude/skills/execute-prd/SKILL.md).

**Option B — manual parallel sessions.**
The orchestrator opens N Claude Code sessions in the plan worktree
(`cd H:/proyectos/web_template-wt/industry-features`), one per card to run in
parallel. Each session reads [BOARD.md](BOARD.md), picks one Ready card, and
follows the session-pickup protocol in `.claude/skills/plan-issues/SKILL.md`.
After each card commits, the orchestrator reviews the diff via the
`code-reviewer` agent; the same zero-findings gate applies.

Either way: repeat until BOARD.md shows all cards Done. Final Verification
covers the whole change end-to-end; merging always waits for explicit approval.

**Gate for every card:** `npx turbo run typecheck --continue --force`,
`npm test`, `npm run lint`. C01 also runs `npm run build` and the Vercel build
(`VERCEL=1 QUEUE_DRIVER=inline NEXT_PUBLIC_REALTIME_DRIVER=none STORAGE_ENVIROMENT=supabase npx turbo run build --filter=web_template --force`).
There is no e2e suite: vitest route and unit tests (DI mocks, `makeX`
factories, a failure path for each happy path).

**Hot files:**
- `customApiHandler.ts`: C01 only.
- `tenants.ts` and `upload/route.ts`: C01, then C02.
- `setupWorkers.ts`: C03 only.

C02 and C03 can run in parallel; their `touches` do not overlap.

## Documentation

| Change | Documentation location |
| --- | --- |
| Features, route map, config filter, upload exception, billing vs payments | `README.md` (new "Industry features" section), `apps/base-app/README.md` |
| `in` hook condition | `packages/helpers/README.md` |
| `assertWorkspaceWritable`, billing-off rules | `README.md` "Industry features" |
| `isBillingEnabledForIndustry` deps | `packages/payments/README.md` |
| Per-tenant job predicate | `packages/email-integrations/README.md`, `packages/ai-email/README.md` |

Documentation is added as a step within each relevant card, not as a separate
card.

## Knowledge Base Impact

_None — no knowledge-base impact._ The repo has no `.ai/` knowledge base
(CLAUDE.md: the `timioo` MCP server is the architecture source).
