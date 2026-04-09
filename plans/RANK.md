# Plans ROI Ranking

> Last updated: 2026-04-08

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
| **DONE_UPDATE_NEXT_REACT** | **All phases done** — Phase 1 (Next 16 upgrade), Phase 2a (server externals), Phase 2b (Turbopack flip + webpack block removal). next-auth v5 prereq already completed. |
| roadmap.md | Strategic doc (not actionable) |

## Partially Done

| Plan | Status | Remaining |
|------|--------|-----------|
| GENERAL_STATUS_UPDATE.md | Phases 1–4, 6–8 done | **Phase 5** (Payment models: Invoice, Transaction, Payments → PaymentStatus) — HIGH RISK, requires full payment flow testing. **Phase 9** (Cleanup: remove Books.isActive duplicate, final verification) |
| MCP_PLAN.md | v1 shipped (core tools working) | v1.5+ improvements (live MongoDB, additional synthesis tools) |
| LINT_CLEANUP_NEXT16.md | Phase 1 ignores block + scaffolding committed | 332 real source-file lint problems (295 errors, 37 warnings) surfaced by `eslint-config-next@16`'s stricter defaults. Non-blocking for build — fails `npm run lint` only. |

---

## Tier 0 — URGENT (Security)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 0 | **Broader dependency audit sweep** (new — `SECURITY_PATCHES.md` TBD) | Security | ~2-4h | High | `npm audit` reports **58 vulnerabilities** (2 critical, 41 high) across webpack (SSRF), AWS SDK, node-tar, and others. Most have `fix available`. Run `npm audit fix`, verify build + tests, commit. Next.js CVEs from the original list are now handled by the completed Next 16 upgrade — this sweep covers everything else. |

## Tier 1 — Highest ROI (Low effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 1 | **TEST_UTILS_PACKAGE_BOOTSTRAP** | Internal (testing infra) | ~1-2 days | High (unblocks Phase 5) | Creates `@moix197/test-utils` package (DB harness, fixture factories, DI mocks, PayPal fixture loader, status transition helpers). Hard dependency for TEST_PAYMENT_WEBHOOK_FIXTURES and TEST_PAYMENT_INTEGRATION, which in turn gate the safe execution of GENERAL_STATUS_UPDATE Phase 5. |
| 2 | **TEST_PAYMENT_WEBHOOK_FIXTURES** | Internal (testing infra) | ~1 day | High (freezes payment behavior) | Fixture-driven unit tests for every PayPal webhook event. **Must be written BEFORE Phase 5** of GENERAL_STATUS_UPDATE — they freeze current behavior so the payment status rename becomes a verifiable refactor. Depends on TEST_UTILS phases 1, 5, 6. |
| 3 | **TEST_PAYMENT_INTEGRATION** | Internal (testing infra) | ~1-2 days | Medium-High | Real-DB integration tests for payment flows using `mongodb-memory-server`. Catches lifecycle hook fires, compound index correctness, tenant isolation leaks, cross-model side effects. Depends on TEST_UTILS phases 1–4 and TEST_PAYMENT_WEBHOOK_FIXTURES. |
| 4 | **GENERAL_STATUS_UPDATE (Phase 5 + 9)** | Internal | ~4-6h | Medium-High | Payment models still use non-standard status enums. Phase 5 requires extreme caution — PayPal webhooks, checkout/capture routes all check status strings. Phase 9 is trivial cleanup. With the testing chain above in place, Phase 5 becomes a verifiable refactor rather than a blind rename. |

## Tier 2 — Good ROI (Medium effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 5 | **BULK_IMPORT** | User-facing | ~6-8h | High | Power users creating 10+ items one-by-one is painful. Config-driven `allowCreateInBulk` flag — works across all categories once built. JSON + CSV support. Common SaaS expectation. |
| 6 | **DASHBOARD_CONTEXT_REFACTOR** | Internal | ~3-5 days | High | 732-line monolith with known concurrent request bug (single `isLoading` boolean). Per-category status state machine, bulk fetch API, thin provider composition. Fixes real bugs, enables per-category loading states, makes the most-used hook testable. Now safer with completed testing infra. |
| 7 | **LINT_CLEANUP_NEXT16** | Internal (DX) | ~1-2 days | Medium | 332 lint problems exposed by `eslint-config-next@16`'s stricter TS defaults. None block the build, but `npm run lint` is currently red. Clean up in phases (C and beyond) to remove the `TODO(lint-cleanup)` marker and restore a green lint baseline. |

## Tier 3 — Moderate ROI (High effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 8 | **OBSERVABILITY_PLAN** | Internal (ops) | ~2-3 days (Phase 1) | High | Zero structured logging or request tracing today. Phase 1 alone (logger + requestId + circuit breaker + health check) delivers 80% of the value. Essential before launch. |
| 9 | **LIMITS_IMPLEMENTATION_PLAN** | User-facing | ~3 weeks | Critical (monetization) | No usage limits = no plan differentiation = no upgrade incentive. New `@moix197/limits` package, PlanLimits + LimitOverrides models, enforcement middleware. Essential for SaaS revenue. Very complex. |

## Tier 4 — Lower ROI (Very high effort or niche impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 10 | **AUDIT_LOG_IMPLEMENTATION_PLAN** | User-facing | ~2 weeks | Medium | GDPR audit trail, user activity feed, retention policies. 8 phases. Important for compliance/enterprise clients but only critical with regulated clients. |
| 11 | **MCP_PLAN (remaining)** | Internal (DX) | ~3-5 days | Medium | v1 shipped. Remaining: additional synthesis tools, live MongoDB (read-only), caching improvements. Improves Claude Code effectiveness. |
| 12 | **CALENDAR_INT** | User-facing | ~3+ weeks | Medium | Very complex: provider-agnostic calendar layer, 6-state approval machine, OAuth scope extension, BullMQ worker, idempotent Google Calendar API calls, cleanup job. Depends on AI email pipeline maturity. |

---

## Recommended Sprint Order

**Sprint 0 — Security (TODAY, ~half a day)**
0. `npm audit fix` sweep for the remaining 58 vulns (webpack SSRF, AWS SDK, node-tar, etc.)

**Sprint 1 — Test infra → payment status refactor (~1 week)**
1. TEST_UTILS_PACKAGE_BOOTSTRAP — scaffolds `@moix197/test-utils`
2. TEST_PAYMENT_WEBHOOK_FIXTURES — freezes current webhook behavior (must precede Phase 5)
3. TEST_PAYMENT_INTEGRATION — real-DB coverage for payment flows
4. GENERAL_STATUS_UPDATE (Phase 5+9) — payment status rename, now verifiable

**Sprint 2 — User-facing + refactor (~1-2 weeks)**
5. BULK_IMPORT — high user value, config-driven
6. DASHBOARD_CONTEXT_REFACTOR — fix known bugs, unlock perf
7. LINT_CLEANUP_NEXT16 — restore a green lint baseline

**Sprint 3 — Growth + ops (~3-4 weeks)**
8. OBSERVABILITY_PLAN Phase 1 — structured logging + tracing (pre-launch)
9. LIMITS_IMPLEMENTATION_PLAN — monetization enabler

**Backlog**
10-12. Audit logs, MCP enhancements, Calendar integration

---

## Changes in this update (2026-04-08)

- **UPDATE_NEXT_REACT completed** — all phases done (Phase 1 safe upgrade, Phase 2a server externals, Phase 2b Turbopack flip + webpack block removal). Renamed to `DONE_UPDATE_NEXT_REACT.md` and moved from Tier 1 to Already Done.
- **Tier 0 Next.js CVE item removed** — the Next 16 upgrade supersedes the 15.5.7 → 15.5.14 patch bump; those CVEs are now resolved. The broader `npm audit fix` sweep (Tier 0b → Tier 0) remains.
- **Test infrastructure plans added to ranking** — TEST_UTILS_PACKAGE_BOOTSTRAP, TEST_PAYMENT_WEBHOOK_FIXTURES, TEST_PAYMENT_INTEGRATION now occupy Tier 1 slots 1–3. These form a strict dependency chain that must precede GENERAL_STATUS_UPDATE Phase 5 (payment status rename). Sprint 1 reordered to reflect this chain.
- **LINT_CLEANUP_NEXT16 added** — new plan surfaced by the Next 16 upgrade (332 lint problems from stricter `eslint-config-next@16` defaults). Added to Partially Done (Phase 1 ignores block shipped) and Tier 2 (DX cleanup).
- **Sprint 1 refocused** — previously "close out in-flight work (UPDATE_NEXT_REACT + Phase 5)". With UPDATE_NEXT_REACT done, Sprint 1 is now the test-infra → Phase 5 chain, giving payments work the verification harness it needs.
