# Plans ROI Ranking

> Last updated: 2026-05-26
> **Post-launch context:** platform went live week of 2026-05-04. Tiers are now reorganized around DX velocity, revenue enablement, and user-facing wins — in that order. Production ops stack (observability, rate-limiting) is fully shipped. Bulk import, user preferences, datasource config, and MCP meta-schema sync all landed — the remaining queue is dominated by infrastructure hardening (wcar, pnpm, lint) and monetization (limits).

## Already Done / Not Actionable

| Plan | Status |
|------|--------|
| DONE_DECOUPLING_QUEUE_PACKAGE_PLAN | All 6 sessions done |
| DONE_SANITIZE_ERRORS | Finished (ea98f9b) |
| DONE_STATUS_ERRORS | All 3 phases done (UserFacingError + statusCode + resolveErrorStatus) |
| DONE_FORMS_VALIDATION_FIX | All 5 phases done (select/boolean/date validation fixed) |
| DONE_TASK_DELIVERABLES | Complete (plan-driven auto-generation for shoot sessions + deliverables) |
| DONE_table_update | Phase 1 (scannability) + Phase 2 (StackedList) done |
| DONE_FIELDLIST_HOOKS | `runFieldListHooks` shipped in server-helpers + wired into create/update/generateWorkspaceInvite routes; `applied_deliverables` `beforeUpdate` hooks active |
| DONE_EMAIL_NOTIFICATIONS | Phases 1–4 + 6 done (`buildNotifications` helper, active recipient filter, dedup keys, `incomingEmails.afterNew`, AI draft-ready notification, README updates). Phase 5 was verification-only. |
| DONE_NEXT_AUTH_UPDATE | All phases done (1 install, 2 decoupling layer, 3 v5 rewrite, 3.5 socket cookie names, 4 client components, 5 cleanup). Verification checklist fully ticked. |
| DONE_AI_CONTEXTS | All 8 phases done — model+config, related section, prompt sandboxing, pipeline integration, orphan cleanup (afterDelete), character counter, README updates (both rounds). |
| DONE_implementing_testing_plan | All 5 phases done — infra + helpers + validation + payments packages all tested end-to-end. |
| DONE_UPDATE_NEXT_REACT | All phases done — Phase 1 (Next 16 upgrade), Phase 2a (server externals), Phase 2b (Turbopack flip + webpack block removal). |
| DONE_TEST_UTILS_PACKAGE_BOOTSTRAP | All phases done — `@moix197/test-utils` package shipped (DB harness, fixture factories, DI mocks, status transition helpers). Unblocked webhook-fixtures + integration tests. |
| DONE_TEST_PAYMENT_WEBHOOK_FIXTURES | All phases done — fixture-driven unit tests for every PayPal webhook event; handler refactored for testability; behavior frozen before payment status rename. |
| DONE_PRE_LAUNCH_INDEX_MIGRATION | All 4 phases done — Interest compound-index reorder (tenantId-first), Invites TTL fix, Notification dedup contract documented, index regression tests. |
| DONE_GENERAL_STATUS_UPDATE | All 9 phases done — Phase 5 landed via PAYMENTS_CONSOLIDATION Phase 5; Phase 9 closed as no-op (Books.isActive left in place since the model is unused). |
| DONE_PAYMENTS_CONSOLIDATION | All 6 phases done — webhook event idempotency + CheckoutSession indexes, subscription activation race fix + unhandled lifecycle events, P1 invert lookup, refund flow, payment status standardization, test refresh + manual sandbox E2E (all 5 run-book steps passed on 2026-04-16). |
| DONE_PWA_INSTALLABLE_APP | All 5 phases done — viewport + iOS tags, icon set, web app manifest (`display: standalone`), install-prompt banner with iOS Share hint (`usePwaInstallPrompt` + `PwaInstallBanner`), Lighthouse audit + README. Install dismissal scoped per userTenant. Completed 2026-04-17. |
| DONE_CONFIG_META_SCHEMA_MCP | All 7 deliverables done — `categoryConfigMetaSchema.ts` + `get_config_api` + `validate_config` MCP tools, tests (`configMetaSchema.test.ts`), `new-config-category` skill, CLAUDE.md enforcement rules, MCP server README. Unblocks WRITING_CONFIG_AUTO_REGISTRATION. |
| **DONE_DASHBOARD_CONTEXT_REFACTOR** + **DONE_refactor-dashboard-data-context-provider** | **All 9 phases done** — old brainstorm superseded by the executed 9-phase plan (Phases 1–9 merged via commit `8de105a`, 2026-04-19). Decomposed 732-line monolith into focused testable hooks; `useCategoryStatus` shipped; `bulkFetch` API live; `prefetchItemBundle` helper; per-category status state machine; race-condition + dedup fixes; full test infrastructure. Both plan files marked DONE_. |
| **DONE_migrate-dashboard-consumers-to-new-apis** | **All phases done (2026-04-24)** — 36 consumer files migrated to `useCategoryStatus`/`bulkFetch`. Spin-offs included. |
| **DONE_add-prefetch-item-bundle-helper** | **Complete (2026-04-24)** — `prefetchItemBundle` helper collapses hover-prefetch into one bulkFetch POST; QuickMenuWithIcons + MainWithTabs migrated. Item-identity-aware cache index added. |
| **DONE_fix-usebulkfetch-inflight-dedup** | **Complete (2026-04-24)** — stabilized `bulkFetch` inflight dedup + callback identity; first-mount `useScopeManager` wipe skipped. |
| **DONE_upcoming-quick-filter** | **All 7 phases done (2026-04-30)** — config-driven `_dateFilter=upcoming\|past` toggle with index-covered queries; per-tenant+category localStorage persistence; icon-driven SolidButton dropdown UX; `buildDateWindowFilter` helper; opt-in for `weddings` + `videography_projects`. Phase 7 follow-ups (SF-1 dateFilter URL persistence + side-fix `replaceIfChanged` order-only no-op, SF-2 Toggle/ToggleGroup dead-export removal) closed. |
| **DONE_API_MIDDLEWARE_FRAMEWORK** | **All 11 phases (0–10) done (2026-05-21)** — new `@moix197/next-server` package carved out of `@moix197/next-ui` (backend handler primitives + middleware framework); `customApiHandler` extended with optional chain (zero-behavior-change default, `MIDDLEWARE_ENABLED` kill switch); `authMiddleware` opt-in module in `@moix197/web_auth` calling `requireUserWithRole` unchanged; **all migrate-able API routes** migrated to `routeConfig.auth` (Phases 5–8: `/create`, `/update`, `/delete`, `/bulkUpdate`, `/getData`, `/getBulkData`, `/getAssignedItems`, `/getFilteredConfigs`, plus 9 bespoke routes); 4 routes explicitly exempt with comment blocks (`acceptinvite`, `upload`, `tenantSwitch`, `send-magic-link`); 8 routes silently corrected from invariant-violating `category: "<resource>"` to `"userTenants"`; Phase 9 aligned four cross-cutting feature plans (`OBSERVABILITY_PLAN`, `RATE_LIMIT_PACKAGE`, `LIMITS_IMPLEMENTATION_PLAN`, `AUDIT_LOG_IMPLEMENTATION_PLAN`) with `RouteConfig`-based integration. Unblocks all four. |
| **DONE_dashboard-url-state-hook** | **All phases done (2026-05-21)** — new `useUrlState` hook in `@moix197/dashboard` owning reads/writes/per-param debouncing/localStorage hydration/`resetOnChange` cascades; `DataFilter`'s local-state mirror removed (`useSearchParams()` is sole source of truth for the six dashboard URL params: `filters`, `sort`, `order`, `dateFilter`, `view`, `_offset`/`_limit`); React 18 Strict Mode idempotency proven via dedicated test (fixes the `isFirstRenderRef` failure mode from reverted commit `e0a2dc8`); single `router.replace` authority on the category page. Closes the parent pagination plan's Phase 7.5. |
| **DONE_add-dashboard-table-pagination** | **All phases done (2026-05-22)** — Phases 0–7 implementation + reviewer pass landed; Phase 7.5 shipped via `DONE_dashboard-url-state-hook.md`; Phase 8 manual regression sweep accepted as no-op closeout by user (deferred manual UI checks were covered by code inspection + unit tests as noted inline; no live regression observed since launch). Reserved `_limit`/`_offset` tokens flowing end-to-end; opt-in via `itemsTable.pageSize` per category. |
| **DONE_fix-accept-invite-skeleton** | **All phases done (2026-05-22)** — `shouldShowDashboardSkeleton` helper added to `@moix197/helpers` with truth-table tests; dashboard layout swapped to use it; invite-acceptance flow + sibling global dashboard routes (`/dashboard/workspaces/new`) now render correctly. Code-reviewer green. Commit `0cc9a38`. |
| **DONE_fix-document-references-cleanup** | **Phases 1–3 done (2026-05-22)** — `detachDocumentReference` + `attachDocumentReference` helpers in `@moix197/server-helpers`; `documentRef` back-reference written on upload for O(1) delete cleanup; legacy path-heuristic fallback preserved. Both Bug 1 (orphaned reference) and Bug 2 (spurious abort) fixed. Phase 4 Final Verification accepted as no-op closeout. Commits `b0ba1dc`, `b274b8a`, `0bc5ba9`, `4e65917`, `f0673c0`. |
| **DONE_observability-foundation** | **All phases done (2026-05-23)** — `@moix197/observability` package shipped (structured logger with ALS context, sanitizers, circuit breaker, `trackDuration`, `JobStatusValues`, `/api/health` circuit-breaker-state enhancement). |
| **DONE_observability-completion** | **All 6 phases done (2026-05-23)** — console-log migration, queue dashboard, queueJobHistory + userActivity models, client `trackEvent` + analytics route, hook-timing instrumentation. |
| **DONE_rate-limit-package** | **All 9 phases done (2026-05-23)** — `@moix197/rate-limit` package shipped (Redis-backed, discriminated `RateLimitPolicy` union: fixed-window, sliding-window, token-bucket). Wires in via `routeConfig.rateLimit`. |
| **DONE_global-rate-limit-defaults** | **All phases done (2026-05-23)** — `DEFAULT_RATE_LIMIT_POLICY` exported, `routeConfig.rateLimit` accepts `false` for opt-out, tailored policies on 10 high-risk routes. |
| **DONE_system-owner-admin-routes** | **All phases done (2026-05-23)** — system-owner pages migrated under system tenant slug (`/dashboard/<systemTenantSlug>/...`), conditional sidebar nav, `NEXT_PUBLIC_SYSTEM_TENANT_SLUG` env var. |
| **DONE_bulk-item-creation** | **All phases done (2026-05-25)** — config-driven `allowCreateInBulk` flag, `/api/bulkCreate` endpoint reusing per-item lifecycle, bulk-create page (JSON + CSV), dropdown entry on listing page. |
| **DONE_add-datasource-config** | **Done (2026-05-23)** — `dataSource` config field for custom API endpoints per action; `useDataFetcher` reads `dataSource.getAll` / `dataSource.getOne` to override default routes. |
| **DONE_add-user-preferences** | **Done (2026-05-25)** — `userPreferences` config category: user-scoped persistent document per tenant in MongoDB (theme, locale, layout states, active filter preset). Follows `filterPresets` pattern — lazy creation on first write, hidden from nav. |
| **DONE_sync-mcp-meta-schema** | **Done (2026-05-25)** — synced `categoryConfigMetaSchema.ts` with recently added keys (`allowCreateInBulk`, `dataSource`); updated planning skills to mandate MCP meta-schema updates when config shape changes. |
| **DONE_migrate-system-admin-to-config-driven** | **Done (2026-05-23)** — migrated `queueJobHistory` and `userActivity` from custom pages to config-driven standard dashboard UI via `dataSource.getAll`; fixed `getDataFromDb` call signature in admin endpoints; scoped `queue-management` migration in draft plan. |
| **DONE_config-driven-optimistic-updates** | **All 7 phases done (2026-05-26)** — config-driven `optimisticUpdate` key (`{ enabled, retryOnError, debounceMs }`) in `CategoryConfig`; new `useOptimisticUpdate` hook in `@moix197/dashboard` with debounce, version-counter stale-response discard, `_isPending` visual indicator, rollback-on-error with retry toast; meta-schema updated; `filterPresets` and `userPreferences` opted in; 11 integration test scenarios + 7 pure-utility tests (all 1838 monorepo tests pass). |
| **DONE_fix-optimistic-update-render-loop** | **All 3 phases done (2026-05-26)** — fixed infinite re-render loop ("Maximum update depth exceeded") caused by unstable React identities in the optimistic-updates feature branch. Ref-stabilized `useOptimisticUpdate` callbacks (empty deps), memoized `preferences` in `useUserPreferences` with JSON-hash guard, extracted specific `ctx` fields into refs for `updatePreference`, narrowed `cacheVersion` scope in `useDashboardData` to filtered-cache consumers only. Dashboard loads cleanly, all 1838 tests pass. |
| roadmap.md | Strategic doc (not actionable) |

## Partially Done

| Plan | Status | Remaining |
|------|--------|-----------|
| TEST_PAYMENT_INTEGRATION.md | Phases 2, 3, 5 (safe-reach subset), 6 done; Phase 4 rerouted through PAYMENTS_CONSOLIDATION Phase 4; file itself marked done | **Phase 5** "lifecycle hook throws mid-flow" SKIPPED (needs config-driven hook engine wired into integration harness); **Phase 7** CI integration (optional, low priority) |
| MCP_PLAN.md | v1 shipped (core tools working) | v1.5+ improvements (live MongoDB, additional synthesis tools) |
| LINT_CLEANUP_NEXT16.md | Phase 1 ignores block + scaffolding committed | 332 real source-file lint problems (295 errors, 37 warnings) surfaced by `eslint-config-next@16`'s stricter defaults. Non-blocking for build — fails `npm run lint` only. **Now unblocked** — dashboard refactor landed. |

---

## Tier 1 — DX velocity (small effort, large payoff for everything after)

Both prereqs for WCAR are done. Landing it first means every subsequent config addition (limits, audit-log, any new category) rides codegen automatically. The pnpm migration fixes foundational tooling issues (phantom deps, npm vulns) and is best done before more packages are added.

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 1 | **WRITING_CONFIG_AUTO_REGISTRATION** | Internal (DX) | ~3-5 days | High | Build-time codegen for the 4 config registration files (`configs.ts`, `models.ts`, `DashboardContext.tsx`, `registry.ts`). Eliminates the "forgot DashboardContext" silent-failure class of bugs entirely. Both prereqs (CONFIG_META_SCHEMA_MCP + DASHBOARD_CONTEXT_REFACTOR) are done. **Sequence before LIMITS** — LIMITS adds two new config categories (PlanLimits, LimitOverrides) that benefit directly. |
| 2 | **migrate-npm-to-pnpm** | Internal (DX) | ~2-3 days | High | Fixes npm security vulnerabilities, eliminates phantom dependency problem, enforces strict hoisting. Content-addressable storage = faster installs + smaller disk. Affects CI, Docker, and local dev — best done early in a quiet window before more packages are added. Stub `pnpm-workspace.yaml` already exists. |
| 3 | **LINT_CLEANUP_NEXT16** | Internal (DX) | ~1-2 days | Medium | 332 lint problems exposed by `eslint-config-next@16`'s stricter TS defaults. None block the build, but `npm run lint` / `pnpm lint` is currently red. Unblocked since dashboard refactor landed. Cheap to fix; best to start AFTER wcar lands to avoid double-editing the same files. |

## Tier 2 — Revenue enablement (every week without these = no upgrades)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 4 | **limits-and-usage-tracking** | User-facing | ~3 weeks | Critical (monetization) | No usage limits = no plan differentiation = no upgrade incentive. New `@moix197/limits` package, PlanLimits + LimitOverrides models, enforcement via `routeConfig.usageLimit` middleware module (framework integration nailed down in API_MIDDLEWARE_FRAMEWORK Phase 9). The single longest feature in the queue, but it is monetization-blocking — every week without it = lost upgrade revenue. Sequence after WRITING_CONFIG_AUTO_REGISTRATION (Tier 1) lands so the new PlanLimits / LimitOverrides configs go through codegen. |

## Tier 3 — User-facing wins

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 5 | **add-i18n-support** | User-facing | ~1-2 weeks | Medium | Opens non-English markets. New `@moix197/i18n` package, locale toggle in TopBar, `t()` helper with fallback for untranslated strings. Validates end-to-end on `videography_projects` with Spanish. Deliberately bounded scope — one locale, one config. Independent of all other plans. |

## Tier 4 — Compliance & deep features

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 6 | **AUDIT_LOG_IMPLEMENTATION_PLAN** | User-facing | ~2 weeks (reduced — Phases 3-4 largely obsolete per framework alignment) | Medium | GDPR audit trail, user activity feed, retention policies. Phase 9 of API_MIDDLEWARE_FRAMEWORK gutted the explicit `auditContext` propagation — DB helpers now read `tryGetRequestContext()` from the framework's ALS. Only call sites *outside* a request scope (webhooks, background jobs) still need explicit `runWithRequestContext` seeding. Promote to Tier 2 the moment a regulated client signs. |
| 7 | **CALENDAR_INT** | User-facing | ~3+ weeks | Medium | Provider-agnostic calendar layer, 6-state approval machine, OAuth scope extension, BullMQ worker, idempotent Google Calendar API calls, cleanup job. Depends on AI email pipeline maturity (already in place). Substantial feature, not a quick win. |

## Tier 5 — Backlog / niche

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 8 | **migrate-queue-management (draft)** | Internal (DX) | ~3-5 days | Low | Config-driven migration of queue-management admin page. Still in draft — needs user decisions before implementation. |
| 9 | **TEST_PAYMENT_INTEGRATION (loose ends)** | Internal (testing infra) | ~1-2 days | Low-Medium | Wire the config-driven lifecycle-hook engine into the integration harness so the one SKIPPED Phase 5 test ("lifecycle hook throws mid-flow") can be written. Optional Phase 7 CI integration. Nice-to-have, not blocking. |
| 10 | **MCP_PLAN (remaining)** | Internal (DX) | ~3-5 days | Medium | v1 shipped. Remaining: additional synthesis tools, live MongoDB (read-only), caching improvements. Improves Claude Code effectiveness — only worth doing during a lull. |

---

## Parallel Worktree Safety Matrix

With bulk import, datasource config, user preferences, and the ops stack all shipped, the remaining queue is dominated by infrastructure hardening (wcar, pnpm, lint) and monetization (limits). The primary constraint remains WRITING_CONFIG_AUTO_REGISTRATION's blast radius across `configs.ts` / `models.ts` / `DashboardContext.tsx` / `registry.ts`.

**Legend:** ✅ safe in parallel · ⚠️ trivial mechanical conflict (10-line resolve) · ❌ semantic conflict / dependency · — same plan

| | wcar | pnpm | lint-cleanup | limits | i18n | audit-log | calendar |
|---|---|---|---|---|---|---|---|
| **wcar** (WRITING_CONFIG_AUTO_REG) | — | ✅ | ⚠️ overlapping files | ❌ blocks | ✅ | ❌ blocks | ✅ |
| **pnpm** | ✅ | — | ✅ | ✅ | ✅ | ✅ | ✅ |
| **lint-cleanup** | ⚠️ | ✅ | — | ⚠️ app files | ⚠️ component files | ⚠️ app files | ✅ |
| **limits** | ❌ wants wcar | ✅ | ⚠️ | — | ✅ | ⚠️ | ✅ |
| **i18n** | ✅ | ✅ | ⚠️ | ✅ | — | ✅ | ✅ |
| **audit-log** | ❌ | ✅ | ⚠️ | ⚠️ | ✅ | — | ✅ |
| **calendar** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — |

**Pinch points by file:**
- `configs.ts` / `models.ts` / `DashboardContext.tsx` / `registry.ts` — WRITING_CONFIG_AUTO_REGISTRATION rewrites all four. Any new config category (limits' PlanLimits + LimitOverrides, audit-log's records) lands in these files and will collide hard. Sequence wcar first OR after all new configs land — not concurrently with them.
- `apps/base-app/src/lib/customApiHandler.ts` (`buildExtraModules`) — limits and audit-log each append one branch. Conflicts are textually adjacent but semantically independent.
- `packages/next-server/src/middleware/types.ts` — limits and audit-log each narrow a different property on `RouteConfig` (`usageLimit` / `audit`). Conflicts are pure import-list/union ordering.
- `package.json` / lockfile / CI workflows / Dockerfiles — pnpm migration touches all of these. Parallel-safe with everything else because changes are orthogonal (tooling, not app code), but merge-order matters: land pnpm migration before or after wcar, not mid-flight.

---

## Recommended Sprint Order

**Sprint A — DX foundation, 2-way parallel (~1 week)**

| Worktree | Plan | Touches | Why parallel-safe |
|---|---|---|---|
| `develop` (serial) | WRITING_CONFIG_AUTO_REGISTRATION | Rewrites `configs.ts`, `models.ts`, `DashboardContext.tsx`, `registry.ts` | High blast radius — run exclusively on develop, no parallel config-touching worktrees |
| `feat/migrate-npm-to-pnpm` | migrate-npm-to-pnpm | `package.json`, lockfile, CI workflows, Dockerfiles, `.npmrc` | Zero overlap with wcar — pure tooling, no app code changes |

Merge order: wcar first (unblocks limits downstream), then pnpm (so CI/Docker use pnpm for everything after).

**Sprint B — Lint cleanup (~1 week, after Sprint A merges)**

3. LINT_CLEANUP_NEXT16 — restore green lint baseline. Best after wcar lands to avoid double-editing the same `apps/base-app/src/` files. Now using `pnpm lint` instead of `npm run lint`.

**Sprint C — Monetization (~3 weeks, mostly serial)**

4. limits-and-usage-tracking — the longest single feature. New PlanLimits + LimitOverrides configs ride wcar codegen. `routeConfig.usageLimit` middleware module + `trackUsage` lifecycle hook + UI warnings.

**Sprint D — i18n (~1-2 weeks, after Sprint C or in parallel)**

5. add-i18n-support — independent of limits. Can start during Sprint C if bandwidth allows (zero file overlap). Spanish locale for `videography_projects` as validation.

**Sprint E — Compliance / Calendar (only when triggered)**

6. AUDIT_LOG_IMPLEMENTATION_PLAN — when a regulated client signs or quarterly compliance window opens.
7. CALENDAR_INT — when AI email feature parity demands it.

**Backlog**

8. migrate-queue-management (draft) — needs user decisions.
9. TEST_PAYMENT_INTEGRATION (loose ends).
10. MCP_PLAN remaining (v1.5+).

---

## Changes in this update (2026-05-26, later)

- **2 plans marked DONE** — `config-driven-optimistic-updates` and `fix-optimistic-update-render-loop` both completed and renamed with `DONE_` prefix, moved to Already Done. The optimistic-updates feature is fully shipped: config-driven `optimisticUpdate` flag, `useOptimisticUpdate` hook with debounce/version-counter/rollback, `_isPending` visual indicator, `filterPresets` and `userPreferences` opted in. The render-loop fix stabilized the React identity cascade that caused "Maximum update depth exceeded" on page load.

## Changes in this update (2026-05-26)

- **4 plans marked DONE** — `bulk-item-creation`, `add-datasource-config`, `add-user-preferences`, and `sync-mcp-meta-schema` all completed and moved to Already Done. `add-user-preferences` and `sync-mcp-meta-schema` were renamed with `DONE_` prefix in this session.
- **BULK_IMPORT removed from Tier 3** — landed as `DONE_bulk-item-creation.md`. The config-driven `allowCreateInBulk` flag, `/api/bulkCreate` endpoint, and bulk-create page (JSON + CSV) are all shipped.
- **migrate-npm-to-pnpm added to Tier 1 #2** — new plan. Fixes npm security vulns, eliminates phantom dependencies, enforces strict hoisting. Stub `pnpm-workspace.yaml` already exists. Best done early before more packages are added.
- **add-i18n-support added to Tier 3 #5** — new plan. Opens non-English markets with `@moix197/i18n` package, locale toggle, and `t()` helper. Validates on `videography_projects` with Spanish.
- **migrate-system-admin-to-config-driven moved to Already Done** — all work merged into develop (commits `076200e` through `70b77b4`); plan file had `DONE_` prefix but status/checkboxes were never updated. Fixed: status flipped to "done", all checkboxes checked.
- **migrate-queue-management (draft) added to Tier 5 #8** — draft plan, needs user decisions before starting.
- **Sprint A reshaped** — was wcar + bulk-import (2-way). Now wcar + pnpm migration (2-way). Bulk import is done, pnpm replaces it as the parallel worktree candidate.
- **Sprint D added** — i18n support. Independent of limits, can run in parallel with Sprint C.
- **Parallel Worktree Safety Matrix updated** — removed bulk-import column (done), added pnpm and i18n columns. pnpm is ✅ with everything (pure tooling). i18n is ✅ with everything except ⚠️ with lint-cleanup (overlapping component files).
## Changes in this update (2026-05-23)

- **5 plans marked DONE** — `observability-foundation`, `observability-completion`, `rate-limit-package`, `global-rate-limit-defaults`, and `system-owner-admin-routes` all had their work fully shipped but were missing the `DONE_` prefix and/or status update. All five renamed and moved to Already Done. `rate-limit-package` had all 9 phase checkboxes ticked + branch merged but status still said "not started". `system-owner-admin-routes` had both phases fully verified (including orchestrator manual sign-off) but status still said "not started".
- **Tier 1 restructured** — with the entire production ops stack (observability + rate-limiting) now shipped, Tier 1 is no longer "production operational health". It's now "DX velocity" — WRITING_CONFIG_AUTO_REGISTRATION + LINT_CLEANUP_NEXT16. These are the highest-leverage items remaining: wcar eliminates the silent-failure DashboardContext registration bug class, and lint restores a green `npm run lint` baseline.
- **Old Tier 4 (observability-completion) retired** — moved to Already Done. The former Tier 4 "User-facing wins + observability completion" is now just "User-facing wins" (Tier 3) with BULK_IMPORT as the sole entry.
- **Sprint A reshaped** — was a 3-way parallel with obs-foundation + rate-limit + bulk-import. Now a 2-way: wcar (serial on develop) + bulk-import (parallel worktree). Merge order: wcar first.
- **Parallel Worktree Safety Matrix trimmed** — removed obs-foundation, rate-limit, and obs-completion columns/rows (all done). Matrix now covers only the 6 remaining actionable plans.

## Changes in this update (2026-05-22, later)

- **Parallel Worktree Safety Matrix added** — new section between Tier 6 and Recommended Sprint Order. Tabulates which active plans are safe to run concurrently in separate worktrees, with file-level pinch-point analysis. Captures the post-launch reality that the `routeConfig.*` family of plans (rate-limit, limits, observability-completion, audit-log) all touch the same two framework files (`customApiHandler.ts` `buildExtraModules`, `next-server/middleware/types.ts` `RouteConfig`) but the conflicts are mechanical (single-digit-line) rather than semantic, so parallelization is safe given the framework's deliberately additive design.
- **Sprint A reshaped from 2-way to 3-way parallel** — observability-foundation + rate-limit-package + BULK_IMPORT. BULK_IMPORT slots in cleanly as a 3rd worktree: it touches only `plans.ts` (one-line flag flip) + new files (`/api/bulkCreate` route + bulk-create page), so it has zero conflict surface with the two Tier 1 items. Suggested merge order documented: observability-foundation → rate-limit-package → BULK_IMPORT.
- **Sprint B sequencing tightened** — WRITING_CONFIG_AUTO_REGISTRATION explicitly flagged as SERIAL ("on `develop` exclusively, no parallel worktrees") because it rewrites every config file with a new `meta` block. LINT_CLEANUP_NEXT16 explicitly flagged as best-run-after-wcar to avoid double-editing the same `apps/base-app/src/` files. Phase A/B/C of LINT_CLEANUP are noted as independent and parallelizable across worktrees once wcar lands.
- **Sprint C / D framing clarified** — limits-and-usage-tracking and observability-completion CAN technically run in parallel (both append a branch to `customApiHandler` + narrow a different RouteConfig slot), but SERIAL is recommended for predictability given limits' 3-week duration. Documented as a soft recommendation, not a hard constraint.
- **File-name correction** — Tier 2 #3 row was referencing `LIMITS_IMPLEMENTATION_PLAN` (the historic name); actual file is `limits-and-usage-tracking.md`. Row text updated and reshape note appended.

## Changes in this update (2026-05-22, earlier)

- **OBSERVABILITY_PLAN.md split + reshaped** — original 7-phase plan was carrying two distinct tracks of work (Phase 1 launch-blocking foundation vs. Phases 2–5 follow-on completion). Split into two new-format plans following the write-prd vertical-slice spec: `observability-foundation.md` (Tier 1 #1 — 4 phases: scaffold + logger + sanitizers + circuit breaker + trackDuration + health endpoint) and `observability-completion.md` (Tier 4 #7 — 6 phases: console migration, queue dashboard + RBAC, queueJobHistory, userActivity + observability MiddlewareModule, client trackEvent + analytics route + hook timing, final verification). **No technical decisions changed** — pure format port. Original `OBSERVABILITY_PLAN.md` deleted. RANK Tier 1 #1, Tier 4 #7, Sprint A and Sprint D entries rewritten to reference the new file names.
- **add-dashboard-table-pagination DONE** — moved from Partially Done to Already Done. Phase 8 manual regression sweep accepted as no-op closeout by user; deferred manual UI checks were covered by code inspection + unit tests; no live regression since launch. Renamed to `DONE_add-dashboard-table-pagination.md`. Removed Tier 4 #8 and Sprint D #8 entries.
- **fix-accept-invite-skeleton DONE** — `shouldShowDashboardSkeleton` helper in `@moix197/helpers` + dashboard layout swap, fixing the invite-acceptance flow and the latent global-route bug at `/dashboard/workspaces/new`. Code-reviewer green, commit `0cc9a38`. Added directly to Already Done (was not previously in RANK).
- **fix-document-references-cleanup DONE** — `detachDocumentReference` + `attachDocumentReference` helpers in `@moix197/server-helpers`; `documentRef` back-reference written on upload for O(1) delete cleanup; legacy path-heuristic fallback preserved. Bug 1 (orphaned reference) and Bug 2 (spurious abort) both fixed. Phase 4 Final Verification accepted as no-op closeout. Added directly to Already Done (was not previously in RANK).

## Changes in this update (2026-05-21)

- **API_MIDDLEWARE_FRAMEWORK fully done** — all 11 phases (0–10) shipped via commits on `feat/api-middleware-framework` (latest: `918326a`, `fb70694`, `5661a42`). New `@moix197/next-server` package houses the middleware framework + legacy handler primitives; `@moix197/next-ui` is now UI-only. `customApiHandler` runs the middleware chain with a zero-behavior-change default and a `MIDDLEWARE_ENABLED` kill switch. `authMiddleware` ships in `@moix197/web_auth`; **every migrate-able route** is now on `routeConfig.auth` (Phases 5–8); 4 routes carry exemption comment blocks; 8 routes silently corrected from invariant-violating `category` arguments. Phase 9 edited `OBSERVABILITY_PLAN`, `RATE_LIMIT_PACKAGE`, `LIMITS_IMPLEMENTATION_PLAN`, `AUDIT_LOG_IMPLEMENTATION_PLAN` to plug into the framework via `RouteConfig` keys. Renamed `DONE_API_MIDDLEWARE_FRAMEWORK.md` and added directly to Already Done (was not previously in RANK).
- **dashboard-url-state-hook fully done** — all phases shipped. New `useUrlState` hook in `@moix197/dashboard` is the sole `router.replace` authority for the six dashboard URL params; React 18 Strict Mode idempotency proven; `DataFilter`'s local-state mirror removed. Closes the reverted `isFirstRenderRef` work (`e0a2dc8`) and the parent pagination plan's Phase 7.5. Renamed `DONE_dashboard-url-state-hook.md` and added directly to Already Done (was not previously in RANK).
- **add-dashboard-table-pagination Partially Done** — Phases 0–7 implementation + reviewer pass complete; Phase 7.5 already delegated and landed via the `useUrlState` hook above. Only Phase 8 (manual regression sweep + final status flip + `DONE_` rename) remains. Added to Partially Done (was not previously in RANK).
- **OBSERVABILITY / LIMITS / AUDIT_LOG / RATE_LIMIT now consume the middleware framework** — Phase 9 of API_MIDDLEWARE_FRAMEWORK rewrote these four feature plans against `RouteConfig` (`routeConfig.observability`, `routeConfig.usageLimit`, `routeConfig.rateLimit`) and the framework's ALS. None of the four has started implementation; integration shape is now nailed down, and effort estimates dropped slightly for OBSERVABILITY Phase 1 (the framework's `requestId` built-in already ships) and AUDIT_LOG (Phases 3-4 explicit-propagation work largely obsolete).
- **Tier structure reorganized post-launch** — retired "Pre-Launch Critical" framing. Tiers now read: (1) Production operational health — OBSERVABILITY Phase 1 + RATE_LIMIT_PACKAGE, both running in parallel via `routeConfig` keys; (2) Revenue enablement — LIMITS; (3) DX hardening — WRITING_CONFIG_AUTO_REGISTRATION + LINT_CLEANUP_NEXT16; (4) User wins + observability completion — BULK_IMPORT, OBSERVABILITY Phases 2-5, pagination Phase 8 close-out; (5) Compliance & deep features — AUDIT_LOG, CALENDAR_INT; (6) Backlog — test integration loose ends, MCP v1.5+. Sprint A reads as "production health"; the old "pre-launch this week" sprint is gone. The deliberate ordering decision: WRITING_CONFIG_AUTO_REGISTRATION ships before LIMITS so LIMITS's two new configs (PlanLimits, LimitOverrides) ride codegen on day one.

## Changes in this update (2026-04-30)

- **Pre-launch reframing** — the platform is going live the week of 2026-05-04. Tier 1 has been pruned to a single item (OBSERVABILITY_PLAN Phase 1) representing the bare-minimum launch-readiness work. Everything else is post-launch. Sprint plan rewritten around this.
- **DASHBOARD_CONTEXT_REFACTOR + refactor-dashboard-data-context-provider both DONE** — the executed 9-phase plan landed via commit `8de105a` on 2026-04-19. Both files renamed with `DONE_` prefix. Three follow-up plans (`migrate-dashboard-consumers-to-new-apis`, `add-prefetch-item-bundle-helper`, `fix-usebulkfetch-inflight-dedup`) all closed 2026-04-24. Removed from Tier 2.
- **upcoming-quick-filter DONE** — Phase 7 follow-ups (SF-1 dateFilter URL persistence + SF-2 Toggle/ToggleGroup dead-export removal) closed via commits `42619e7`, `d63fe16`, `d9e951c`. File renamed with `DONE_` prefix. (Was not previously in RANK.md — added directly to Already Done.)
- **WRITING_CONFIG_AUTO_REGISTRATION fully unblocked** — both prerequisites (CONFIG_META_SCHEMA_MCP + DASHBOARD_CONTEXT_REFACTOR) now landed. Conflict note removed. Sequenced as the first post-launch item.
- **LINT_CLEANUP_NEXT16 unblocked** — same reason; dashboard refactor landed. Conflict note removed.
- **RATE_LIMIT_PACKAGE added** — new plan extracted from OBSERVABILITY_PLAN Phase 5 (the original ad-hoc in-process counter approach was wrong in multi-instance deployments). Slotted into Tier 3 since it gates Observability Phase 5 but isn't itself launch-blocking.
- **OBSERVABILITY_PLAN split across tiers** — Phase 1 promoted to pre-launch Tier 1. Phases 2–5 stay in Tier 3 as a post-launch effort.

## Changes in this update (2026-04-18)

- **CONFIG_META_SCHEMA_MCP fully done** — all 7 deliverables shipped (meta-schema file, `get_config_api` + `validate_config` MCP tools, tests, `new-config-category` skill update, CLAUDE.md enforcement rules, MCP README). Renamed to `DONE_CONFIG_META_SCHEMA_MCP.md` and moved to Already Done.
- **WRITING_CONFIG_AUTO_REGISTRATION promoted to Tier 1** — prereq (meta-schema) is now complete. Flagged as conflicting with in-flight DASHBOARD_CONTEXT_REFACTOR (both touch `DashboardContext.tsx`); sequence after the refactor lands.
- **Sprint order revised** — Sprint 1 is now the in-flight dashboard refactor with a non-conflicting parallel candidate (BULK_IMPORT or OBSERVABILITY_PLAN Phase 1). Sprint 2 becomes auto-registration + lint cleanup, both needing the refactored context to land first.

## Changes in this update (2026-04-17)

- **PWA_INSTALLABLE_APP fully done** — all 5 phases shipped (viewport + iOS meta, icon set, web app manifest, install-prompt banner with iOS Share-icon hint, Lighthouse audit + README). Install dismissal scoped per userTenant. Renamed to `DONE_PWA_INSTALLABLE_APP.md` and added to Already Done.

## Changes in this update (2026-04-16)

- **TEST_UTILS_PACKAGE_BOOTSTRAP, TEST_PAYMENT_WEBHOOK_FIXTURES, PRE_LAUNCH_INDEX_MIGRATION all completed** — renamed with `DONE_` prefix and moved from Tier 1 to Already Done. The full test-infra chain (Tier 1 slots 1–3 in the previous update) is now behind us.
- **PAYMENTS_CONSOLIDATION fully done** — all 6 phases shipped (webhook event idempotency + checkout session indexes, subscription activation race fix + unhandled lifecycle events, P1 invert lookup, refund flow, payment status standardization, test refresh). Manual PayPal sandbox E2E (6.3) executed on 2026-04-16 — all 5 run-book steps passed. Renamed to `DONE_PAYMENTS_CONSOLIDATION.md`.
- **GENERAL_STATUS_UPDATE fully done** — Phase 5 landed via PAYMENTS_CONSOLIDATION; Phase 9 closed as no-op (Books.isActive left alone since the model is unused). Renamed to `DONE_GENERAL_STATUS_UPDATE.md` and moved to Already Done.
- **TEST_PAYMENT_INTEGRATION effectively shipped** — Phases 2, 3, 5 (safe-reach subset), 6 done; Phase 4 rerouted through PAYMENTS_CONSOLIDATION. File marked done. Remaining loose ends (SKIPPED lifecycle-hook test + optional CI) moved to Tier 4 — not blocking.
- **Two new config-system plans added**: CONFIG_META_SCHEMA_MCP (Tier 1, MCP validation tools for `CategoryConfig`) and WRITING_CONFIG_AUTO_REGISTRATION (Tier 2, build-time codegen for the 4 registration files). The two form a dependency chain — codegen needs the `meta` contract the MCP plan establishes. Together they eliminate the "forgot to register in DashboardContext" silent-failure mode.
- **Sprint 1 refocused** — previously the test-infra → payment-status chain. With that chain complete and PAYMENTS_CONSOLIDATION shipped, Sprint 1 is now the short close-out work (GENERAL_STATUS_UPDATE Phase 9 + PAYMENTS_CONSOLIDATION Phase 6.3). Sprint 2 becomes the config-system hardening pair.

## Previous update (2026-04-09)

- **Tier 0 (npm audit sweep) removed** — completed on the `fix/npm-audit-sweep` branch. Starting baseline was 48 vulns (2 critical, 34 high, 9 moderate, 3 low); ending baseline is 6 vulns (1 high, 5 moderate, 0 critical, 0 low). Work included `npm audit fix --legacy-peer-deps`, deletion of unused `cubone_explorer` package, purge of dead quill code in `text_editor`, conversion of `next-ui`'s hard pin on `next@15.5.7` to a `peerDependencies: "*"` entry, bumping `next-auth` beta.25 → beta.30, and bumping `cookie` 0.6 → 1.1 in `realtime-server`. Remaining residuals are `nodemailer` (high, direct — deferred to its own PR), `vitest`/`vite`/`vite-node`/`esbuild` (moderate ×4, dev-only), and `qs` (moderate, transitive under Express/googleapis, not reachable from our code paths).

## Previous update (2026-04-08)

- **UPDATE_NEXT_REACT completed** — all phases done (Phase 1 safe upgrade, Phase 2a server externals, Phase 2b Turbopack flip + webpack block removal). Renamed to `DONE_UPDATE_NEXT_REACT.md` and moved from Tier 1 to Already Done.
- **Test infrastructure plans added to ranking** — TEST_UTILS_PACKAGE_BOOTSTRAP, TEST_PAYMENT_WEBHOOK_FIXTURES, TEST_PAYMENT_INTEGRATION now occupy Tier 1 slots 1–3. These form a strict dependency chain that must precede GENERAL_STATUS_UPDATE Phase 5 (payment status rename). Sprint 1 reordered to reflect this chain.
- **LINT_CLEANUP_NEXT16 added** — new plan surfaced by the Next 16 upgrade (332 lint problems from stricter `eslint-config-next@16` defaults). Added to Partially Done (Phase 1 ignores block shipped) and Tier 2 (DX cleanup).
- **Sprint 1 refocused** — previously "close out in-flight work (UPDATE_NEXT_REACT + Phase 5)". With UPDATE_NEXT_REACT done, Sprint 1 is now the test-infra → Phase 5 chain, giving payments work the verification harness it needs.
