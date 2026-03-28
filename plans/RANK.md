# Plans ROI Ranking

> Last updated: 2026-03-28

## Already Done / Not Actionable

| Plan | Status |
|------|--------|
| DECOUPLING_QUEUE_PACKAGE_PLAN | Sessions 1-6 done, only docs cleanup left |
| table_update.md | Phases 1-5 done |
| SANITIZE_ERRORS.md | Finished (ea98f9b) |
| GENERAL_STATUS_UPDATE.md | Status tracking doc |
| roadmap.md | Strategic doc |

---

## Tier 1 — Highest ROI (Low effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 1 | **FORMS_VALIDATION_FIX** | Internal (security) | ~2-3h | Critical | Select field bypass is a **security vulnerability**. Boolean and date validation also broken. Tiny scope, massive risk reduction. |
| 2 | **STATUS_ERRORS** | Internal | ~2-3h | High | Builds on completed SANITIZE_ERRORS. Add statusCode to UserFacingError + update ~8 routes. Proper HTTP codes improve debugging and API consumer experience. |
| 3 | **EMAIL_NOTIFICATIONS** | User-facing | ~4-6h | High | Users have no way to know when emails arrive or AI drafts finish without manually checking. Leverages existing notification infra. |
| 4 | **BULK_IMPORT** | User-facing | ~6-8h | High | Power users creating 10+ items one-by-one is painful. Config-driven = works across all categories once built. Common SaaS expectation. |

## Tier 2 — Good ROI (Medium effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 5 | **implementing_testing_plan** | Internal | ~1-2 days | High (long-term) | No tests = every change is risky. Testing helpers, validation, and payments provides a safety net for everything else. |
| 6 | **DASHBOARD_CONTEXT_REFACTOR** | Internal | ~3-5 days | High | 732-line monolith with known concurrent request bug. Fixes real bugs, enables per-category loading states, makes the most-used hook testable. |
| 7 | **NEXT_AUTH_UPDATE** | Internal | ~2-3 days | High (blocking) | **Blocks** Next.js 16 migration. next-auth v4 is EOL. Decoupling layer makes future auth changes trivial. |

## Tier 3 — Moderate ROI (High effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 8 | **OBSERVABILITY_PLAN** | Internal (ops) | ~2-3 days (Phase 1) | High | No structured logging or request tracing today. Phase 1 alone (logger + requestId) delivers 80% of the value. |
| 9 | **LIMITS_IMPLEMENTATION_PLAN** | User-facing | ~3 weeks | Critical (monetization) | No usage limits = no plan differentiation = no upgrade incentive. Essential for SaaS revenue. Very complex. |
| 10 | **UPDATE_NEXT_REACT** | Internal | ~1-2 days | Medium | 400% faster dev startup. Blocked by NEXT_AUTH_UPDATE (#7). |

## Tier 4 — Lower ROI (Very high effort or niche impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 11 | **AUDIT_LOG_IMPLEMENTATION_PLAN** | User-facing | ~2 weeks | Medium | Important for GDPR/compliance but only critical with enterprise/regulated clients. |
| 12 | **MCP_PLAN** | Internal (DX) | ~1 week | Medium | Improves Claude Code effectiveness. Partially already realized. |
| 13 | **CALENDAR_INT** | User-facing | ~3+ weeks | Medium | Very complex (OAuth, 6-state machine, BullMQ). Depends on AI email pipeline maturity. |

---

## Recommended Sprint Order

**Sprint 1 — Quick wins (~1 week)**
1. FORMS_VALIDATION_FIX — close security hole
2. STATUS_ERRORS — incremental improvement on completed work
3. EMAIL_NOTIFICATIONS — high user impact

**Sprint 2 — Foundation (~1-2 weeks)**
4. implementing_testing_plan — safety net before bigger refactors
5. DASHBOARD_CONTEXT_REFACTOR — fix known bugs, unlock perf

**Sprint 3 — Infrastructure (~1-2 weeks)**
6. NEXT_AUTH_UPDATE — unblock Next.js 16
7. UPDATE_NEXT_REACT — modernize stack

**Sprint 4 — Features (~2-3 weeks)**
8. BULK_IMPORT — high user value
9. OBSERVABILITY_PLAN Phase 1 — structured logging + tracing
10. LIMITS_IMPLEMENTATION_PLAN — monetization enabler

**Backlog**
11-13. Audit logs, MCP enhancements, Calendar integration
