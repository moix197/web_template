# Plans ROI Ranking

> Last updated: 2026-04-18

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
| **DONE_TEST_UTILS_PACKAGE_BOOTSTRAP** | **All phases done** — `@moix197/test-utils` package shipped (DB harness, fixture factories, DI mocks, status transition helpers). Unblocked webhook-fixtures + integration tests. |
| **DONE_TEST_PAYMENT_WEBHOOK_FIXTURES** | **All phases done** — fixture-driven unit tests for every PayPal webhook event; handler refactored for testability; behavior frozen before payment status rename. |
| **DONE_PRE_LAUNCH_INDEX_MIGRATION** | **All 4 phases done** — Interest compound-index reorder (tenantId-first), Invites TTL fix, Notification dedup contract documented, index regression tests. Landed before PAYMENTS_CONSOLIDATION as planned. |
| **DONE_GENERAL_STATUS_UPDATE** | **All 9 phases done** — Phase 5 landed via PAYMENTS_CONSOLIDATION Phase 5; Phase 9 closed as no-op (Books.isActive left in place since the model is unused). Status-standardization initiative fully closed. |
| **DONE_PAYMENTS_CONSOLIDATION** | **All 6 phases done** — webhook event idempotency + CheckoutSession indexes, subscription activation race fix + unhandled lifecycle events, P1 invert lookup, refund flow, payment status standardization, test refresh + manual sandbox E2E (all 5 run-book steps passed on 2026-04-16). |
| **DONE_PWA_INSTALLABLE_APP** | **All 5 phases done** — viewport + iOS tags, icon set, web app manifest (`display: standalone`), install-prompt banner with iOS Share hint (`usePwaInstallPrompt` + `PwaInstallBanner`), Lighthouse audit + README. Install dismissal scoped per userTenant. Completed 2026-04-17. |
| **DONE_CONFIG_META_SCHEMA_MCP** | **All 7 deliverables done** — `categoryConfigMetaSchema.ts` + `get_config_api` + `validate_config` MCP tools, tests (`configMetaSchema.test.ts`), `new-config-category` skill, CLAUDE.md enforcement rules, MCP server README. Unblocks WRITING_CONFIG_AUTO_REGISTRATION. |
| roadmap.md | Strategic doc (not actionable) |

## Partially Done

| Plan | Status | Remaining |
|------|--------|-----------|
| TEST_PAYMENT_INTEGRATION.md | Phases 2, 3, 5 (safe-reach subset), 6 done; Phase 4 rerouted through PAYMENTS_CONSOLIDATION Phase 4; file itself marked done | **Phase 1** harness scaffolding technically "NOT STARTED" header but integration harness exists via webhook-fixtures work; **Phase 5** "lifecycle hook throws mid-flow" SKIPPED (needs config-driven hook engine wired into integration harness); **Phase 7** CI integration (optional, low priority) |
| MCP_PLAN.md | v1 shipped (core tools working) | v1.5+ improvements (live MongoDB, additional synthesis tools) |
| LINT_CLEANUP_NEXT16.md | Phase 1 ignores block + scaffolding committed | 332 real source-file lint problems (295 errors, 37 warnings) surfaced by `eslint-config-next@16`'s stricter defaults. Non-blocking for build — fails `npm run lint` only. |

---

## Tier 1 — Highest ROI (Low effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 1 | **WRITING_CONFIG_AUTO_REGISTRATION** | Internal (DX) | ~3-5 days | High | Build-time codegen for the 4 config registration files (`configs.ts`, `models.ts`, `DashboardContext.tsx`, `registry.ts`). Eliminates the "forgot DashboardContext" silent-failure class of bugs entirely. **Unblocked** now that CONFIG_META_SCHEMA_MCP is done. **NOTE**: conflicts with in-flight DASHBOARD_CONTEXT_REFACTOR — sequence after it lands. |

## Tier 2 — Good ROI (Medium effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 5 | **BULK_IMPORT** | User-facing | ~6-8h | High | Power users creating 10+ items one-by-one is painful. Config-driven `allowCreateInBulk` flag — works across all categories once built. JSON + CSV support. Common SaaS expectation. |
| 6 | **DASHBOARD_CONTEXT_REFACTOR** | Internal | ~3-5 days | High | **In progress.** 732-line monolith with known concurrent request bug (single `isLoading` boolean). Per-category status state machine, bulk fetch API, thin provider composition. Fixes real bugs, enables per-category loading states, makes the most-used hook testable. |
| 7 | **LINT_CLEANUP_NEXT16** | Internal (DX) | ~1-2 days | Medium | 332 lint problems exposed by `eslint-config-next@16`'s stricter TS defaults. None block the build, but `npm run lint` is currently red. Clean up in phases to remove the `TODO(lint-cleanup)` marker and restore a green lint baseline. **NOTE**: likely touches `DashboardContext.tsx` — sequence after the refactor lands. |

## Tier 3 — Moderate ROI (High effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 8 | **OBSERVABILITY_PLAN** | Internal (ops) | ~2-3 days (Phase 1) | High | Zero structured logging or request tracing today. Phase 1 alone (logger + requestId + circuit breaker + health check) delivers 80% of the value. Essential before launch. |
| 9 | **LIMITS_IMPLEMENTATION_PLAN** | User-facing | ~3 weeks | Critical (monetization) | No usage limits = no plan differentiation = no upgrade incentive. New `@moix197/limits` package, PlanLimits + LimitOverrides models, enforcement middleware. Essential for SaaS revenue. Very complex. |

## Tier 4 — Lower ROI (Very high effort or niche impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 10 | **TEST_PAYMENT_INTEGRATION (loose ends)** | Internal (testing infra) | ~1-2 days | Low-Medium | Wire the config-driven lifecycle-hook engine into the integration harness so the one SKIPPED Phase 5 test ("lifecycle hook throws mid-flow") can be written. Optional Phase 7 CI integration. Nice-to-have, not blocking. |
| 11 | **AUDIT_LOG_IMPLEMENTATION_PLAN** | User-facing | ~2 weeks | Medium | GDPR audit trail, user activity feed, retention policies. 8 phases. Important for compliance/enterprise clients but only critical with regulated clients. |
| 12 | **MCP_PLAN (remaining)** | Internal (DX) | ~3-5 days | Medium | v1 shipped. Remaining: additional synthesis tools, live MongoDB (read-only), caching improvements. Improves Claude Code effectiveness. |
| 13 | **CALENDAR_INT** | User-facing | ~3+ weeks | Medium | Very complex: provider-agnostic calendar layer, 6-state approval machine, OAuth scope extension, BullMQ worker, idempotent Google Calendar API calls, cleanup job. Depends on AI email pipeline maturity. |

---

## Recommended Sprint Order

**Sprint 1 — In flight (~1-2 weeks)**
1. DASHBOARD_CONTEXT_REFACTOR — fix known bugs, unlock perf (currently executing)
2. In parallel (non-conflicting): BULK_IMPORT or OBSERVABILITY_PLAN Phase 1

**Sprint 2 — Config system hardening + lint (~1 week)**
3. WRITING_CONFIG_AUTO_REGISTRATION — eliminate manual registration of 4 files per new config (sequence after Sprint 1; touches the same `DashboardContext.tsx` that was just rewritten)
4. LINT_CLEANUP_NEXT16 — restore a green lint baseline (same reason — wait for refactor to land)

**Sprint 3 — Growth + ops (~3-4 weeks)**
5. OBSERVABILITY_PLAN Phase 1 — structured logging + tracing (pre-launch) — can start earlier if not already picked up in Sprint 1
6. LIMITS_IMPLEMENTATION_PLAN — monetization enabler

**Backlog**
7-10. Integration test loose ends, audit logs, MCP enhancements, Calendar integration

---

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
