# Plan: POC workspaces: deployment subset, hidden industries, branding

**Created:** 2026-12-09
**Branch:** `feat/poc-workspaces` (worktree `H:/proyectos/web_template-wt/poc-workspaces`, base `develop`)
**Status:** in-progress (started 2026-12-10)
**Depends on:** hard: `industry-features` (and `industry-registry` through it); soft: `env-check` (feature env rules), `app-secret` (derived-key warning)

## Context

Plan 6b of the poc-factory series (`plans/.research/poc-factory/brief.md`).
With per-industry features in place (`industry-features`), this PRD adds what
the owner needs to run client POCs on one shared host, and later to graduate a
client to its own deployment:
- one optional env var limits a deployment to a subset of industries;
- feature-conditional env rules and the derived-key warning come with it;
- hidden industries only the system owner can create workspaces for, after
  which the client is invited;
- each industry's app name, logo and colour in the dashboard.

### Dependencies

| PRD | Status needed | What we rely on |
|---|---|---|
| `industry-features` | merged into `develop` | `lib/industryFeatures.ts` (`ROUTE_FEATURES`, `getIndustryFeatures`, `billingMode`, `listActiveIndustries`, gate); `industries/featureKeys.ts`; `lib/workspaceWritable.ts`; `getConfigByCategory` feature filter |
| `industry-registry` | merged | FINAL contract: `defineIndustry.ts` (optional fields + `resolve<Field>`), the required `visibility` field with union `public \| internal` ("hidden" below means `internal`; this PRD adds no visibility field), `industryRegistry.{list,byKey,keys,categoriesByIndustry,homeByIndustry}`, `LEGACY_INDUSTRY_KEYS`. The Tenant enum and roles always use the FULL key list. Nothing reachable from the registry imports server code (guard test). |
| `env-check` | soft: merged (Phase 1) | `apps/base-app/src/config/env/` (`schema.ts`: `defineEnvRule`, `envRules`, `EnvContext`, `EnvIssue`; `report.ts`: `runEnvCheck`). If absent, C01 still ships `ENABLED_INDUSTRIES` parsing and the disabled-industry behaviour, and the env-rule registration is recorded as a follow-up in the commit body. |
| `app-secret` | soft: merged (Phase 2) | `warnIfDerivedEncryptionKeyInUse(featureNames?, env?, log?)` and `reportAppSecretStatus` in `packages/helpers/src/server/appSecrets.ts` (deep import `@moix197/helpers/src/server/appSecrets`), and `npm run secrets:print`. If absent, the warning wiring is recorded as a follow-up. |

### Key decisions

1. **`ENABLED_INDUSTRIES`** is comma-separated and optional. Unset or empty
   means all. `system` is always allowed. An unknown key fails startup.
   - It filters **views only**: the config map, nav, the select options, the
     feature resolution, and job predicates.
   - The Tenant enum and roles keep the full key list, so a disabled industry's
     tenant still validates on save.
   - The parser lives in a client-safe `industries/enabledIndustries.ts`. On
     the client `process.env.ENABLED_INDUSTRIES` is undefined, so the server
     always re-validates.
2. **Tenants of a disabled industry.** Sign-in works. `getFilteredConfigs`
   answers 403 `errors.industryNotAvailable`, and the existing
   `WorkspaceLoadErrorAlert` shows it, so no new UI is needed. Gated writes are
   refused by `assertWorkspaceWritable`, and feature routes by the fail-closed
   lookup. The user can still switch to another workspace.
3. **Env rules.** Each rule applies only when a feature is enabled for an
   enabled industry.
   - `files` on Vercel without Supabase vars is an **error**, matching brief
     done-criterion (b).
   - `gmail`, `aiEmail` and `realtime` rules only **warn**, so existing
     deployments (features default on, often unconfigured) boot unchanged.
   - Derived-key warning: `warnIfDerivedEncryptionKeyInUse` (app-secret) is called
     with the enabled features among `billing`, `payments` and `gmail`; the one
     derived `PAYMENT_ENCRYPTION_*` pair also encrypts email integrations.
4. **Visibility.** Hidden industries and `system` are absent from the public
   select options. The existing select-option enforcement then rejects them
   server-side on `/api/create` for everyone.
   - The system owner uses `GET/POST /api/admin/workspaces`. Auth is
     `requireUserWithRole` via `requireBillingOperator`: system owner in the
     system tenant, with `category: "userTenants"` and populate. The industry is
     validated against the registry (known, non-legacy, non-system, enabled).
   - It reuses the `/api/create` tenant lifecycle: `beforeNew` slug,
     `afterNew` owner membership, the billing condition.
   - It is idempotent on retry: an existing slug owned by the caller in the
     same industry returns the existing workspace (`created:false`); anything
     else returns 409.
   - The operator stays an owner member, which is accepted. The client is
     invited through the existing invite flow.
5. **Branding.**
   - `branding?: { appName, logo, primaryColor }` with `resolveBranding(entry)`.
   - Validated: a hex colour, and a site-relative logo path.
   - Served by the membership-gated `getFilteredConfigs` and applied
     client-side: `SideNav` title and logo, `document.title`, the brand CSS
     variable.
   - **The PWA manifest stays global.** It is fetched per origin with no
     workspace, so a shared host cannot brand installs per workspace, and a
     dedicated client deployment can edit `app/manifest.ts`.

## Scope

In scope:
- `ENABLED_INDUSTRIES` and the disabled-industry behaviour;
- feature env rules and the derived-key warning;
- visibility and operator-created workspaces;
- branding in the dashboard shell and tab title.

Out of scope / later:
- custom domains, a per-workspace manifest, branded emails, landing pages;
- ownership transfer after the client accepts;
- unregistering jobs or code for disabled industries;
- an operator list of hidden workspaces.

## How to execute

Two options — pick one:

**Option A — `/execute-prd poc-workspaces` (subagent-dispatched, recommended).**
Run `/execute-prd poc-workspaces` from the main checkout. It runs autonomously:
creates the worktree, reads BOARD.md, computes the Ready set, dispatches up to
N specialist subagents in parallel (default `--concurrency 3`) for `mode: afk`
cards, runs the review gate on each (fix every finding until green with zero
blocking findings and zero nits), and starts the next batch on its own. At the
end it runs Final Verification and stops for merge approval.
Stops early at `mode: hil` cards or a card that can't be made clean. See
[`.claude/skills/execute-prd/SKILL.md`](../../../.claude/skills/execute-prd/SKILL.md).

**Option B — manual parallel sessions.**
The orchestrator opens N Claude Code sessions in the plan worktree
(`cd H:/proyectos/web_template-wt/poc-workspaces`), one per card to run in
parallel. Each session reads [BOARD.md](BOARD.md), picks one Ready card, and
follows the session-pickup protocol in `.claude/skills/plan-issues/SKILL.md`.
After each card commits, the orchestrator reviews the diff via the
`code-reviewer` agent; the same zero-findings gate applies.

Either way: repeat until BOARD.md shows all cards Done. Final Verification
covers the whole change end-to-end; merging always waits for explicit approval.

**Gate for every card:** `npx turbo run typecheck --continue --force`, `npm test`,
`npm run lint`. C02 and C03 also run `npm run build` and the Vercel build
(`VERCEL=1 QUEUE_DRIVER=inline NEXT_PUBLIC_REALTIME_DRIVER=none STORAGE_ENVIROMENT=supabase npx turbo run build --filter=web_template --force`).

**Hot files:**
- `tenants.ts`: C02 only.
- `lib/industryFeatures.ts`, `uiStrings.ts`: C01, then C02.
- `getFilteredConfigs/route.ts`: C01 and C03 share it, and the `touches`
  overlap rule serializes them.
- `customApiHandler.ts`: no card touches it.

**Owner action** (agents cannot edit `.env*.example`): add an optional
`ENABLED_INDUSTRIES=` line.

## Documentation

| Change | Documentation location |
| --- | --- |
| `ENABLED_INDUSTRIES`, disabled-industry behaviour, env rules, derived-key warning | `README.md` "Industry features" + "Serverless deployment" |
| Visibility, operator-created workspaces | `README.md` "Industry features" |
| Branding | `README.md` "Industry features" |

Documentation is added as a step within each relevant card, not as a separate
card.

## Knowledge Base Impact

_None — no knowledge-base impact._ The repo has no `.ai/` knowledge base
(CLAUDE.md: the `timioo` MCP server is the architecture source).
