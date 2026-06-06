# Plans ROI Ranking

> Last updated: 2026-06-06
> **Post-launch context:** platform went live week of 2026-05-04. Tiers are now ordered as a recommended execution sequence — **NOW → NEXT → LATER → BLOCKED/DEFERRED** — favoring quick high-value wins first, then the high-leverage DX/monetization chain (wcar → lint → limits), then deferred features. Production ops stack (observability, rate-limiting), i18n rollout, the payment-connector layer (multi-currency gating, per-currency plans, MP back_url fix), and the localStorage/userPreferences persistence work are all fully shipped. The remaining queue is a few quick fixes plus the infrastructure-hardening + monetization chain.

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
| DONE_pwa-login-flow | Pre-auth PWA login flow shipped. |
| DONE_CONFIG_META_SCHEMA_MCP | All 7 deliverables done — `categoryConfigMetaSchema.ts` + `get_config_api` + `validate_config` MCP tools, tests (`configMetaSchema.test.ts`), `new-config-category` skill, CLAUDE.md enforcement rules, MCP server README. Unblocks WRITING_CONFIG_AUTO_REGISTRATION. |
| **DONE_DASHBOARD_CONTEXT_REFACTOR** + **DONE_refactor-dashboard-data-context-provider** | **All 9 phases done** — old brainstorm superseded by the executed 9-phase plan (Phases 1–9 merged via commit `8de105a`, 2026-04-19). Decomposed 732-line monolith into focused testable hooks; `useCategoryStatus` shipped; `bulkFetch` API live; `prefetchItemBundle` helper; per-category status state machine; race-condition + dedup fixes; full test infrastructure. Both plan files marked DONE_. |
| **DONE_migrate-dashboard-consumers-to-new-apis** | **All phases done (2026-04-24)** — 36 consumer files migrated to `useCategoryStatus`/`bulkFetch`. Spin-offs included. |
| **DONE_add-prefetch-item-bundle-helper** | **Complete (2026-04-24)** — `prefetchItemBundle` helper collapses hover-prefetch into one bulkFetch POST; QuickMenuWithIcons + MainWithTabs migrated. Item-identity-aware cache index added. |
| **DONE_fix-usebulkfetch-inflight-dedup** | **Complete (2026-04-24)** — stabilized `bulkFetch` inflight dedup + callback identity; first-mount `useScopeManager` wipe skipped. |
| **DONE_upcoming-quick-filter** | **All 7 phases done (2026-04-30)** — config-driven `_dateFilter=upcoming\|past` toggle with index-covered queries; per-tenant+category localStorage persistence; icon-driven SolidButton dropdown UX; `buildDateWindowFilter` helper; opt-in for `weddings` + `videography_projects`. Phase 7 follow-ups closed. |
| **DONE_API_MIDDLEWARE_FRAMEWORK** | **All 11 phases (0–10) done (2026-05-21)** — new `@moix197/next-server` package carved out of `@moix197/next-ui` (backend handler primitives + middleware framework); `customApiHandler` extended with optional chain; `authMiddleware` opt-in module; all migrate-able API routes migrated to `routeConfig.auth`; 8 routes corrected to `category: "userTenants"`; Phase 9 aligned OBSERVABILITY / RATE_LIMIT / LIMITS / AUDIT_LOG to `RouteConfig`-based integration. Unblocks all four. |
| **DONE_dashboard-url-state-hook** | **All phases done (2026-05-21)** — new `useUrlState` hook in `@moix197/dashboard` owning the six dashboard URL params; `DataFilter` local-state mirror removed; React 18 Strict Mode idempotency proven. Closes the pagination plan's Phase 7.5. |
| **DONE_add-dashboard-table-pagination** | **All phases done (2026-05-22)** — Phases 0–7 + reviewer pass; Phase 7.5 via `useUrlState`; Phase 8 manual sweep accepted as no-op closeout. Opt-in via `itemsTable.pageSize`. |
| **DONE_fix-accept-invite-skeleton** | **All phases done (2026-05-22)** — `shouldShowDashboardSkeleton` helper + dashboard layout swap; invite-acceptance + global dashboard routes render correctly. Commit `0cc9a38`. |
| **DONE_fix-document-references-cleanup** | **Phases 1–3 done (2026-05-22)** — `detachDocumentReference` + `attachDocumentReference` helpers; `documentRef` back-reference for O(1) delete cleanup. Both bugs fixed. |
| **DONE_observability-foundation** | **All phases done (2026-05-23)** — `@moix197/observability` package (structured logger w/ ALS, sanitizers, circuit breaker, `trackDuration`, `JobStatusValues`, `/api/health` enhancement). |
| **DONE_observability-completion** | **All 6 phases done (2026-05-23)** — console-log migration, queue dashboard, queueJobHistory + userActivity models, client `trackEvent` + analytics route, hook-timing instrumentation. |
| **DONE_rate-limit-package** | **All 9 phases done (2026-05-23)** — `@moix197/rate-limit` package (Redis-backed `RateLimitPolicy` union). Wires in via `routeConfig.rateLimit`. |
| **DONE_global-rate-limit-defaults** | **All phases done (2026-05-23)** — `DEFAULT_RATE_LIMIT_POLICY`, `routeConfig.rateLimit: false` opt-out, tailored policies on 10 routes. |
| **DONE_system-owner-admin-routes** | **All phases done (2026-05-23)** — system-owner pages under system tenant slug, conditional sidebar nav, `NEXT_PUBLIC_SYSTEM_TENANT_SLUG`. |
| **DONE_bulk-item-creation** | **All phases done (2026-05-25)** — config-driven `allowCreateInBulk`, `/api/bulkCreate` reusing per-item lifecycle, bulk-create page (JSON + CSV). |
| **DONE_add-datasource-config** | **Done (2026-05-23)** — `dataSource` config field; `useDataFetcher` reads `dataSource.getAll` / `dataSource.getOne` to override default routes. |
| **DONE_add-user-preferences** | **Done (2026-05-25)** — `userPreferences` config category (theme, locale, layout states, active filter preset). Lazy creation on first write, hidden from nav. |
| **DONE_sync-mcp-meta-schema** | **Done (2026-05-25)** — synced `categoryConfigMetaSchema.ts` (`allowCreateInBulk`, `dataSource`); planning skills mandate MCP meta-schema updates on config shape change. |
| **DONE_migrate-system-admin-to-config-driven** | **Done (2026-05-23)** — migrated `queueJobHistory` + `userActivity` to config-driven UI via `dataSource.getAll`. |
| **DONE_config-driven-optimistic-updates** | **All 7 phases done (2026-05-26)** — config-driven `optimisticUpdate` key + `useOptimisticUpdate` hook (debounce, version-counter discard, `_isPending`, rollback-on-error). `filterPresets` + `userPreferences` opted in. |
| **DONE_fix-optimistic-update-render-loop** | **All 3 phases done (2026-05-26)** — fixed "Maximum update depth exceeded" render loop from unstable React identities in the optimistic-updates branch. |
| **DONE_add-i18n-support-v2** | **Done** — `@moix197/i18n` package, locale toggle, `t()` helper with fallback. i18n rollout fully shipped. |
| **DONE_server-side-i18n** | **Done** — server-side i18n rendering layer. |
| **DONE_server-side-i18n-user-preferences-wiring** | **Done** — server-side i18n reads locale from `userPreferences`. |
| **DONE_client-side-locale-from-user-preferences** | **Done** — client-side locale hydrated from `userPreferences`. (Stale unprefixed twin removed.) |
| **DONE_i18n-translation-rollout** | **Done** — translation strings rolled out across configs/UI. |
| **DONE_i18n-phase-9-5-cleanup** | **Done** — i18n Phase 9.5 cleanup. |
| **DONE_preauth-browser-locale** | **Done** — pre-auth `/login` + `/auth/verify` honor `Accept-Language`. |
| **DONE_fix-system-category-status-key** | **Done** — fixed `system.*` category status key. |
| **DONE_fix-table-options-display-resolver** | **Done** — fixed itemsTable options display resolver. |
| **DONE_payment-connector-layer** | **Done (2026-06-06)** — provider-agnostic payment connector layer; verified merged to develop. |
| **DONE_gate-payment-methods-by-currency** | **Done (2026-06-06)** — payment methods gated by currency; verified merged to develop. |
| **DONE_subscription-plans-per-currency** | **Done** — per-currency subscription plans. (Stale unprefixed twin removed.) |
| **DONE_fix-mp-subscription-back-url** | **Done (approved 2026-06-04)** — MercadoPago subscription `back_url` fix; one production-credentials smoke test deferred. |
| **DONE_unify-localstorage-json-encoding** | **Done** — unified localStorage JSON encoding across persistence call sites. |
| **DONE_persist-category-boxes-to-userprefs** | **Done (2026-06-06)** — Phases 0–7; category-page SectionBorder box state persisted to `userPreferences` DB (config-driven-form design). Spun off `validate-nested-config-fields` follow-up. |
| **DONE_fix-userpreferences-create-on-load** | **Done bar HIL sign-off (2026-06-06)** — Phases 1–3 code merged to develop; only Phase 4 manual HIL smoke-test sign-off pending (~15 min). See NOW tier. |
| roadmap.md | Strategic/backlog doc — **PDF Data Extraction roadmap** (pattern-matching extraction + tenant templates). PDF half already shipped; no phase tracking, not a clean executable. Non-actionable backlog. |

## Partially Done

| Plan | Status | Remaining |
|------|--------|-----------|
| TEST_PAYMENT_INTEGRATION.md | Phases 2, 3, 6 done; Phase 4 rerouted through PAYMENTS_CONSOLIDATION | **Suite currently RED** on 2 stale assertions (PAYMENT.FAILED / PAYMENT.EXPIRED now route → `"processed"`, not `"ignored"`) — fix these first (NOW tier). **Phase 5** "lifecycle hook throws mid-flow" SKIPPED (needs config-driven hook engine in harness); **Phase 7** CI integration (LATER tier). |
| MCP_PLAN.md | v1 shipped (core tools working) | v1.5+ improvements (live read-only MongoDB, additional synthesis/introspection tools). No dependents — lull-time DX (LATER tier). |
| LINT_CLEANUP_NEXT16.md | Phase 1 ignores block + scaffolding committed | Baseline **regressed to ~2652 repo-wide problems** (worse than the previously recorded 332). Non-blocking for build — fails `npm run lint` only. Phases independently mergeable. Best after wcar to avoid double-editing app files (NEXT tier). |
| validate-nested-config-fields.md | not started | Tiny fully-spec'd validation-engine fix (`validations.ts:320`) + 7 tests; low risk. Spun off from `persist-category-boxes-to-userprefs` (NOW tier). |

---

## NOW — quick high-value wins (do these first)

Small, low-risk, high-clarity items. Knock them out before the longer chain so the test suite masks no regressions and the easy closeouts are off the board.

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 1 | **TEST_PAYMENT_INTEGRATION** (red-suite fix only) | Internal (testing) | ~1-2h | High | Suite is RED on 2 stale assertions — PAYMENT.FAILED / PAYMENT.EXPIRED now route → `"processed"` not `"ignored"`. Fix the assertions first so the suite stops masking real regressions. Distinct from the Phase 5/7 loose ends (LATER). |
| 2 | **DONE_fix-userpreferences-create-on-load** (Phase 4 sign-off only) | User-facing | ~15min | Medium | Code already merged (Phases 1–3). Only the manual HIL smoke-test sign-off remains; flip to fully done after. |
| 3 | **validate-nested-config-fields** | Internal (validation) | tiny | Medium | Fully-spec'd validation-engine fix (`validations.ts:320`) + 7 tests. Low risk; lets nested/dot-path top-level config fields validate correctly. |

## NEXT — the high-leverage chain (wcar → lint → limits)

Sequence matters: land **wcar** before limits/audit so their new config categories ride codegen; do **lint** after wcar to avoid double-editing the same app files; then the longest feature, **limits**.

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 4 | **WRITING_CONFIG_AUTO_REGISTRATION** | Internal (DX) | ~3-5 days | High | Build-time codegen for the 4 registration files (`configs.ts`, `models.ts`, `DashboardContext.tsx`, `registry.ts`). Eliminates the "forgot DashboardContext" silent-failure bug class. Both prereqs done. **Must land BEFORE limits/audit** so PlanLimits/LimitOverrides ride codegen. Serial on `develop` (high blast radius). |
| 5 | **LINT_CLEANUP_NEXT16** | Internal (DX) | ~7-12h+ | Medium | Restore green lint. Baseline regressed to ~2652 repo-wide problems (worse than previously recorded). None block the build. Best AFTER wcar to avoid double-editing the same `apps/base-app/src/` files; phases independently mergeable. |
| 6 | **limits-and-usage-tracking** | User-facing | ~3 weeks | Critical (monetization) | No usage limits = no plan differentiation = no upgrade incentive. New `@moix197/limits` package, PlanLimits + LimitOverrides models, enforcement via `routeConfig.usageLimit`. The single longest feature in the queue; sequence AFTER wcar so the two new configs go through codegen. |

## LATER — deferred features & lull-time work

Substantial or demand-pulled work; none are quick wins and none are pulling now.

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 7 | **AUDIT_LOG_IMPLEMENTATION_PLAN** | User-facing | ~2 weeks | Medium | GDPR audit trail, user activity feed, retention policies. Framework alignment gutted explicit `auditContext` propagation (DB helpers read `tryGetRequestContext()`). Demand-triggered; shares `crud.ts` / `RouteConfig` with limits → sequence AFTER limits, not concurrent. Promote the moment a regulated client signs. |
| 8 | **CALENDAR_INT** | User-facing | ~3+ weeks | Medium | Provider-agnostic calendar layer, 6-state approval machine, OAuth scope extension, BullMQ worker, idempotent Google Calendar calls, cleanup job. Substantial 7-phase feature; not a quick win, not demand-pulled now. |
| 9 | **MCP_PLAN** (v1.5+) | Internal (DX) | ~3-5 days | Medium | Core shipped. Remaining: live read-only MongoDB + additional synthesis/introspection tools. Lull-time DX — no dependents. |
| 10 | **TEST_PAYMENT_INTEGRATION** (Phase 5 + Phase 7) | Internal (testing infra) | ~1-2 days | Low-Medium | Wire the config-driven lifecycle-hook engine into the integration harness so the SKIPPED Phase 5 test ("lifecycle hook throws mid-flow") can be written; optional Phase 7 CI integration. Needs harness work; distinct from the NOW red-suite fix. |

## BLOCKED / DEFERRED — not cleanly executable

| # | Plan | Type | Status | Why parked |
|---|------|------|--------|-----------|
| 11 | **migrate-queue-management.draft** | Internal (DX) | DRAFT | Its own recommendation is **Option C (defer)** — needs user decisions before implementation planning. Cost of leaving it = one nav entry. |
| 12 | **roadmap.md** | Strategic/backlog | Non-actionable | PDF Data Extraction roadmap (PDF half already shipped); no phase tracking, not a clean executable. Backlog reference only. |

## Dropped / Abandoned

| Plan | Status |
|------|--------|
| migrate-npm-to-pnpm | **DROPPED** — user uses npm, not pnpm; pnpm is not installed. No longer in the active ranking. |
| onboarding-tutorial-system | **ABANDONED** — `Status: ABANDONED — do not execute`; branch deleted. |

---

## Parallel Worktree Safety Matrix

With i18n, the payment-connector layer, the ops stack, and the userPreferences persistence work all shipped, the remaining actionable queue is the wcar → lint → limits chain plus a handful of quick fixes and deferred features. The primary constraint remains WRITING_CONFIG_AUTO_REGISTRATION's blast radius across `configs.ts` / `models.ts` / `DashboardContext.tsx` / `registry.ts`.

**Legend:** ✅ safe in parallel · ⚠️ trivial mechanical conflict (10-line resolve) · ❌ semantic conflict / dependency · — same plan

| | wcar | lint-cleanup | limits | audit-log | calendar | quick-fixes |
|---|---|---|---|---|---|---|
| **wcar** (WRITING_CONFIG_AUTO_REG) | — | ⚠️ overlapping files | ❌ blocks | ❌ blocks | ✅ | ✅ |
| **lint-cleanup** | ⚠️ | — | ⚠️ app files | ⚠️ app files | ✅ | ⚠️ |
| **limits** | ❌ wants wcar | ⚠️ | — | ⚠️ shares crud.ts/RouteConfig | ✅ | ✅ |
| **audit-log** | ❌ | ⚠️ | ⚠️ | — | ✅ | ✅ |
| **calendar** | ✅ | ✅ | ✅ | ✅ | — | ✅ |
| **quick-fixes** (test-suite / validate-nested / userprefs sign-off) | ✅ | ⚠️ | ✅ | ✅ | ✅ | — |

**Pinch points by file:**
- `configs.ts` / `models.ts` / `DashboardContext.tsx` / `registry.ts` — WRITING_CONFIG_AUTO_REGISTRATION rewrites all four. Any new config category (limits' PlanLimits + LimitOverrides, audit-log's records) lands in these files and will collide hard. Sequence wcar first OR after all new configs land — not concurrently.
- `apps/base-app/src/lib/customApiHandler.ts` (`buildExtraModules`) — limits and audit-log each append one branch. Textually adjacent, semantically independent.
- `packages/next-server/src/middleware/types.ts` — limits and audit-log each narrow a different `RouteConfig` property (`usageLimit` / `audit`). Pure import-list/union ordering.
- `crud.ts` / `RouteConfig` — limits and audit-log share these; run serially (audit after limits), not concurrently.

---

## Recommended Sprint Order

**Sprint 0 — Quick wins (NOW, ~half a day total)**

| Plan | Touches | Why first |
|---|---|---|
| TEST_PAYMENT_INTEGRATION (red-suite fix) | 2 stale assertions in the payment integration test | Suite is RED — unmask regressions before any feature work |
| validate-nested-config-fields | `validations.ts:320` + 7 tests | Tiny, fully-spec'd, low risk |
| fix-userpreferences-create-on-load Phase 4 | manual HIL smoke test | 15-min closeout; code already merged |

**Sprint A — DX foundation (NEXT, ~1 week, serial on develop)**

| Plan | Touches | Notes |
|---|---|---|
| WRITING_CONFIG_AUTO_REGISTRATION | `configs.ts`, `models.ts`, `DashboardContext.tsx`, `registry.ts` | High blast radius — serial on `develop`, no parallel config-touching worktrees. Must land before limits. |

**Sprint B — Lint cleanup (~1-2 weeks, after wcar merges)**

- LINT_CLEANUP_NEXT16 — restore green lint baseline (~2652 problems). Best after wcar to avoid double-editing the same `apps/base-app/src/` files. Phases independently mergeable.

**Sprint C — Monetization (~3 weeks, mostly serial, after wcar)**

- limits-and-usage-tracking — the longest single feature. New PlanLimits + LimitOverrides configs ride wcar codegen. `routeConfig.usageLimit` middleware + `trackUsage` lifecycle hook + UI warnings.

**Sprint D — Compliance / Calendar (LATER, only when triggered)**

- AUDIT_LOG_IMPLEMENTATION_PLAN — when a regulated client signs or a compliance window opens. Sequence after limits (shared `crud.ts` / `RouteConfig`).
- CALENDAR_INT — when AI email feature parity demands it.

**Lull-time / Backlog**

- MCP_PLAN remaining (v1.5+).
- TEST_PAYMENT_INTEGRATION Phase 5 + Phase 7 loose ends.
- migrate-queue-management.draft (needs user decisions — Option C: defer).
- roadmap.md (PDF Data Extraction backlog reference).

---

## Changes 2026-06-06

- **6 plans marked DONE** — `fix-mp-subscription-back-url`, `unify-localstorage-json-encoding`, `persist-category-boxes-to-userprefs`, `gate-payment-methods-by-currency`, `payment-connector-layer`, and `fix-userpreferences-create-on-load` (done bar a 15-min Phase 4 HIL sign-off). All carry the `DONE_` prefix and refreshed status lines; moved to Already Done.
- **2 stale duplicates removed** — `client-side-locale-from-user-preferences.md` and `subscription-plans-per-currency.md` deleted (superseded by their `DONE_` twins).
- **Pending plans re-ranked quick-wins-first** — tier layout reorganized into **NOW → NEXT → LATER → BLOCKED/DEFERRED**. NOW: red-suite test fix + validate-nested-config-fields + userprefs Phase 4 sign-off. NEXT: wcar → lint → limits (in that dependency order). LATER: audit-log, calendar, MCP v1.5+, payment-test loose ends. BLOCKED/DEFERRED: migrate-queue-management (draft, Option C defer), roadmap.md (non-actionable PDF backlog).
- **i18n + payments refreshed as shipped** — the entire i18n rollout (`DONE_*i18n*`, server/client locale, preauth, translation rollout, Phase 9.5 cleanup) and the payment-connector layer (multi-currency gating, per-currency plans, MP back_url fix) are all DONE and listed in Already Done.
- **2 plans added to RANK** — `validate-nested-config-fields` (NOW) and `fix-userpreferences-create-on-load` (NOW, done bar HIL sign-off), neither previously tracked.
- **migrate-npm-to-pnpm dropped** — user uses npm; pnpm not installed. Removed from the active ranking into a Dropped/Abandoned note alongside `onboarding-tutorial-system` (ABANDONED).
- **LINT baseline corrected** — regressed to ~2652 repo-wide problems (was 332).
- **roadmap.md note corrected** — it is a PDF Data Extraction roadmap, not a Command Palette plan.
- **Recommended Sprint Order rewritten** — Sprint 0 quick wins → Sprint A wcar → Sprint B lint → Sprint C limits → Sprint D compliance/calendar → lull-time backlog.

## Changes in this update (2026-05-26, later)

- **2 plans marked DONE** — `config-driven-optimistic-updates` and `fix-optimistic-update-render-loop` both completed and renamed with `DONE_` prefix. The optimistic-updates feature is fully shipped; the render-loop fix stabilized the React identity cascade that caused "Maximum update depth exceeded" on page load.

## Changes in this update (2026-05-26)

- **4 plans marked DONE** — `bulk-item-creation`, `add-datasource-config`, `add-user-preferences`, `sync-mcp-meta-schema` all completed and moved to Already Done.
- **BULK_IMPORT removed from Tier 3** — landed as `DONE_bulk-item-creation.md`.
- **add-i18n-support added** — later fully shipped (see 2026-06-06).
- **migrate-system-admin-to-config-driven moved to Already Done** — all work merged.
- **migrate-queue-management (draft) added** — draft plan, needs user decisions.

## Changes in this update (2026-05-23)

- **5 plans marked DONE** — `observability-foundation`, `observability-completion`, `rate-limit-package`, `global-rate-limit-defaults`, `system-owner-admin-routes` all shipped and renamed/moved to Already Done.
- **Tier 1 restructured** — with the production ops stack shipped, Tier 1 became "DX velocity" (wcar + lint).

## Changes in this update (2026-05-22, later)

- **Parallel Worktree Safety Matrix added** — tabulates which active plans are safe to run concurrently in separate worktrees, with file-level pinch-point analysis.
- **Sprint sequencing tightened** — WRITING_CONFIG_AUTO_REGISTRATION flagged SERIAL; LINT_CLEANUP best-run-after-wcar.

## Changes in this update (2026-05-22, earlier)

- **OBSERVABILITY_PLAN.md split + reshaped** into `observability-foundation.md` + `observability-completion.md` (pure format port).
- **add-dashboard-table-pagination DONE**, **fix-accept-invite-skeleton DONE**, **fix-document-references-cleanup DONE** — all moved to Already Done.

## Changes in this update (2026-05-21)

- **API_MIDDLEWARE_FRAMEWORK fully done** — all 11 phases shipped; new `@moix197/next-server` package; Phase 9 aligned OBSERVABILITY / RATE_LIMIT / LIMITS / AUDIT_LOG against `RouteConfig`.
- **dashboard-url-state-hook fully done** — `useUrlState` hook is sole `router.replace` authority for the six dashboard URL params.

## Changes in this update (2026-04-30)

- **Pre-launch reframing** — platform going live week of 2026-05-04.
- **DASHBOARD_CONTEXT_REFACTOR + 3 follow-ups DONE**; **upcoming-quick-filter DONE**.
- **WRITING_CONFIG_AUTO_REGISTRATION + LINT_CLEANUP_NEXT16 unblocked** — dashboard refactor landed.

## Changes in this update (2026-04-18)

- **CONFIG_META_SCHEMA_MCP fully done** — all 7 deliverables shipped.
- **WRITING_CONFIG_AUTO_REGISTRATION promoted** — prereq complete.

## Changes in this update (2026-04-17)

- **PWA_INSTALLABLE_APP fully done** — all 5 phases shipped.

## Changes in this update (2026-04-16)

- **TEST_UTILS_PACKAGE_BOOTSTRAP, TEST_PAYMENT_WEBHOOK_FIXTURES, PRE_LAUNCH_INDEX_MIGRATION done**; **PAYMENTS_CONSOLIDATION fully done**; **GENERAL_STATUS_UPDATE done**; **TEST_PAYMENT_INTEGRATION effectively shipped** (loose ends deferred).
- **Two new config-system plans added**: CONFIG_META_SCHEMA_MCP + WRITING_CONFIG_AUTO_REGISTRATION (dependency chain).

## Previous update (2026-04-09)

- **Tier 0 (npm audit sweep) removed** — completed on `fix/npm-audit-sweep`. 48 vulns → 6.

## Previous update (2026-04-08)

- **UPDATE_NEXT_REACT completed** — all phases done.
- **Test infrastructure plans added**; **LINT_CLEANUP_NEXT16 added**.
