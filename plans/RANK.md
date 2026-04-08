# Plans ROI Ranking

> Last updated: 2026-04-07

## Already Done / Not Actionable

| Plan | Status |
|------|--------|
| DECOUPLING_QUEUE_PACKAGE_PLAN | All 6 sessions done |
| SANITIZE_ERRORS.md | Finished (ea98f9b) |
| STATUS_ERRORS.md | All 3 phases done (UserFacingError + statusCode + resolveErrorStatus) |
| FORMS_VALIDATION_FIX.md | All 5 phases done (select/boolean/date validation fixed) |
| TASK_DELIVERABLES.md | Complete (plan-driven auto-generation for shoot sessions + deliverables) |
| table_update.md | Phase 1 (scannability) + Phase 2 (StackedList) done |
| FIELDLIST_HOOKS.md | `runFieldListHooks` shipped in server-helpers + wired into create/update/generateWorkspaceInvite routes; `applied_deliverables` `beforeUpdate` hooks active |
| EMAIL_NOTIFICATIONS.md | Phases 1–4 + 6 done (`buildNotifications` helper, active recipient filter, dedup keys, `incomingEmails.afterNew`, AI draft-ready notification, README updates). Phase 5 was verification-only. |
| NEXT_AUTH_UPDATE.md | All phases done (1 install, 2 decoupling layer, 3 v5 rewrite, 3.5 socket cookie names, 4 client components, 5 cleanup). Verification checklist fully ticked. |
| roadmap.md | Strategic doc (not actionable) |

## Partially Done

| Plan | Status | Remaining |
|------|--------|-----------|
| AI_CONTEXTS.md | Phases 1–5 done (model+config, related section, prompt sandboxing, pipeline integration, README) | **Phase 6** (afterDelete orphan cleanup on email integration delete), **Phase 7** (character counter on textarea via `maxLength`), **Phase 8** (README updates for 6–7) |
| GENERAL_STATUS_UPDATE.md | Phases 1–4, 6–8 done | **Phase 5** (Payment models: Invoice, Transaction, Payments → PaymentStatus) — HIGH RISK, requires full payment flow testing. **Phase 9** (Cleanup: remove Books.isActive duplicate, final verification) |
| MCP_PLAN.md | v1 shipped (core tools working) | v1.5+ improvements (live MongoDB, additional synthesis tools) |
| implementing_testing_plan.md | Infra exists, validation tests written | Helpers + payments packages still untested |

---

## Tier 1 — Highest ROI (Low effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 1 | **AI_CONTEXTS (Phases 6–8)** | User-facing | ~2-3h | Medium-High | Core feature already shipped. Remaining work is small but valuable: cascade cleanup prevents orphan AI contexts when integrations are deleted, character counter improves UX on the 600-char textarea, README updates close the documentation loop. |
| 2 | **GENERAL_STATUS_UPDATE (Phase 5 + 9)** | Internal | ~4-6h | Medium-High | Payment models still use non-standard status enums. Phase 5 requires extreme caution — PayPal webhooks, checkout/capture routes all check status strings. Phase 9 is trivial cleanup. Completing this finishes a long-running standardization effort. |

## Tier 2 — Good ROI (Medium effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 3 | **implementing_testing_plan** | Internal | ~1-2 days | High (long-term) | Validation tests exist now, but helpers (getByPath, encryption, visibility queries) and payments (subscription lifecycle, PayPal capture) remain untested. Safety net before dashboard refactor. |
| 4 | **BULK_IMPORT** | User-facing | ~6-8h | High | Power users creating 10+ items one-by-one is painful. Config-driven `allowCreateInBulk` flag — works across all categories once built. JSON + CSV support. Common SaaS expectation. |
| 5 | **DASHBOARD_CONTEXT_REFACTOR** | Internal | ~3-5 days | High | 732-line monolith with known concurrent request bug (single `isLoading` boolean). Per-category status state machine, bulk fetch API, thin provider composition. Fixes real bugs, enables per-category loading states, makes the most-used hook testable. |
| 6 | **UPDATE_NEXT_REACT** | Internal | ~1-2 days | Medium-High | **Now unblocked** — NEXT_AUTH_UPDATE is done. ~400% faster dev startup (Turbopack). Webpack config migration, ESLint changes, middleware → proxy rename. |

## Tier 3 — Moderate ROI (High effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 7 | **OBSERVABILITY_PLAN** | Internal (ops) | ~2-3 days (Phase 1) | High | Zero structured logging or request tracing today. Phase 1 alone (logger + requestId + circuit breaker + health check) delivers 80% of the value. Essential before launch. |
| 8 | **LIMITS_IMPLEMENTATION_PLAN** | User-facing | ~3 weeks | Critical (monetization) | No usage limits = no plan differentiation = no upgrade incentive. New `@moix197/limits` package, PlanLimits + LimitOverrides models, enforcement middleware. Essential for SaaS revenue. Very complex. |

## Tier 4 — Lower ROI (Very high effort or niche impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 9 | **AUDIT_LOG_IMPLEMENTATION_PLAN** | User-facing | ~2 weeks | Medium | GDPR audit trail, user activity feed, retention policies. 8 phases. Important for compliance/enterprise clients but only critical with regulated clients. |
| 10 | **MCP_PLAN (remaining)** | Internal (DX) | ~3-5 days | Medium | v1 shipped. Remaining: additional synthesis tools, live MongoDB (read-only), caching improvements. Improves Claude Code effectiveness. |
| 11 | **CALENDAR_INT** | User-facing | ~3+ weeks | Medium | Very complex: provider-agnostic calendar layer, 6-state approval machine, OAuth scope extension, BullMQ worker, idempotent Google Calendar API calls, cleanup job. Depends on AI email pipeline maturity. |

---

## Recommended Sprint Order

**Sprint 1 — Close out in-flight work (~1 week)**
1. AI_CONTEXTS Phases 6–8 — small, finishes a shipped feature
2. GENERAL_STATUS_UPDATE (Phase 5+9) — complete status standardization (careful with payments)
3. implementing_testing_plan — safety net before bigger refactors

**Sprint 2 — User-facing + modernization (~1-2 weeks)**
4. BULK_IMPORT — high user value, config-driven
5. UPDATE_NEXT_REACT — now unblocked, big DX win
6. DASHBOARD_CONTEXT_REFACTOR — fix known bugs, unlock perf

**Sprint 3 — Growth + ops (~3-4 weeks)**
7. OBSERVABILITY_PLAN Phase 1 — structured logging + tracing (pre-launch)
8. LIMITS_IMPLEMENTATION_PLAN — monetization enabler

**Backlog**
9-11. Audit logs, MCP enhancements, Calendar integration
