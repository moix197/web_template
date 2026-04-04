# Plans ROI Ranking

> Last updated: 2026-04-04

## Already Done / Not Actionable

| Plan | Status |
|------|--------|
| DECOUPLING_QUEUE_PACKAGE_PLAN | All 6 sessions done |
| SANITIZE_ERRORS.md | Finished (ea98f9b) |
| STATUS_ERRORS.md | All 3 phases done (UserFacingError + statusCode + resolveErrorStatus) |
| FORMS_VALIDATION_FIX.md | All 5 phases done (select/boolean/date validation fixed) |
| TASK_DELIVERABLES.md | Complete (plan-driven auto-generation for shoot sessions + deliverables) |
| table_update.md | Phase 1 (scannability) + Phase 2 (StackedList) done |
| roadmap.md | Strategic doc (not actionable) |

## Partially Done

| Plan | Status | Remaining |
|------|--------|-----------|
| GENERAL_STATUS_UPDATE.md | Phases 1-4, 6-8 done | **Phase 5** (Payment models: Invoice, Transaction, Payments → PaymentStatus) — HIGH RISK, requires full payment flow testing. **Phase 9** (Cleanup: remove Books.isActive duplicate, final verification) |
| MCP_PLAN.md | v1 shipped (core tools working) | v1.5+ improvements (live MongoDB, additional synthesis tools) |
| implementing_testing_plan.md | Infra exists, validation tests written | Helpers + payments packages still untested |

---

## Tier 1 — Highest ROI (Low effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 1 | **FIELDLIST_HOOKS** | Internal (bug fix) | ~4-6h | High | Active bug: deliverable version list shows blank `assignedToDisplay` and `sentAt` because fieldList items bypass `beforeUpdate` hooks. Generic `runFieldListHooks` fix enables hooks on any fieldList/arrayList — not deliverable-specific. Directly affects user-visible data today. |
| 2 | **EMAIL_NOTIFICATIONS** | User-facing | ~4-6h | High | Users have no way to know when emails arrive or AI drafts finish without manually checking. Extracts reusable `buildNotifications` helper, fixes recipient active filter bug, adds deduplication key support. Leverages existing notification infra. |
| 3 | **AI_CONTEXTS** | User-facing | ~6-8h | High | Users can't customize AI tone per email integration. Uses proven scope/scopeId pattern, config-driven CRUD, sandboxed prompt injection with `[ACCOUNT OWNER CONTEXT]` markers. 5 clean phases. Enhances core AI email product. |
| 4 | **GENERAL_STATUS_UPDATE (Phase 5 + 9)** | Internal | ~4-6h | Medium-High | Payment models still use non-standard status enums. Phase 5 requires extreme caution — PayPal webhooks, checkout/capture routes all check status strings. Phase 9 is trivial cleanup. Completing this finishes a long-running standardization effort. |

## Tier 2 — Good ROI (Medium effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 5 | **implementing_testing_plan** | Internal | ~1-2 days | High (long-term) | Validation tests exist now, but helpers (getByPath, encryption, visibility queries) and payments (subscription lifecycle, PayPal capture) remain untested. Safety net before dashboard refactor and auth migration. |
| 6 | **BULK_IMPORT** | User-facing | ~6-8h | High | Power users creating 10+ items one-by-one is painful. Config-driven `allowCreateInBulk` flag — works across all categories once built. JSON + CSV support. Common SaaS expectation. |
| 7 | **DASHBOARD_CONTEXT_REFACTOR** | Internal | ~3-5 days | High | 732-line monolith with known concurrent request bug (single `isLoading` boolean). Per-category status state machine, bulk fetch API, thin provider composition. Fixes real bugs, enables per-category loading states, makes the most-used hook testable. |
| 8 | **NEXT_AUTH_UPDATE** | Internal | ~2-3 days | High (blocking) | **Blocks** Next.js 16 migration. next-auth v4 is EOL. Creates decoupling layer so no file outside `packages/web_auth/` ever imports `next-auth/*` directly. One-time session invalidation on deploy. |

## Tier 3 — Moderate ROI (High effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 9 | **OBSERVABILITY_PLAN** | Internal (ops) | ~2-3 days (Phase 1) | High | Zero structured logging or request tracing today. Phase 1 alone (logger + requestId + circuit breaker + health check) delivers 80% of the value. Essential before launch. |
| 10 | **LIMITS_IMPLEMENTATION_PLAN** | User-facing | ~3 weeks | Critical (monetization) | No usage limits = no plan differentiation = no upgrade incentive. New `@moix197/limits` package, PlanLimits + LimitOverrides models, enforcement middleware. Essential for SaaS revenue. Very complex. |
| 11 | **UPDATE_NEXT_REACT** | Internal | ~1-2 days | Medium | ~400% faster dev startup (Turbopack). Blocked by NEXT_AUTH_UPDATE (#8). Webpack config migration, ESLint changes, middleware → proxy rename. |

## Tier 4 — Lower ROI (Very high effort or niche impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 12 | **AUDIT_LOG_IMPLEMENTATION_PLAN** | User-facing | ~2 weeks | Medium | GDPR audit trail, user activity feed, retention policies. 8 phases. Important for compliance/enterprise clients but only critical with regulated clients. |
| 13 | **MCP_PLAN (remaining)** | Internal (DX) | ~3-5 days | Medium | v1 shipped. Remaining: additional synthesis tools, live MongoDB (read-only), caching improvements. Improves Claude Code effectiveness. |
| 14 | **CALENDAR_INT** | User-facing | ~3+ weeks | Medium | Very complex: provider-agnostic calendar layer, 6-state approval machine, OAuth scope extension, BullMQ worker, idempotent Google Calendar API calls, cleanup job. Depends on AI email pipeline maturity. |

---

## Recommended Sprint Order

**Sprint 1 — Quick wins + active bugs (~1 week)**
1. FIELDLIST_HOOKS — fix blank display fields in deliverable versions
2. EMAIL_NOTIFICATIONS — high user impact, reusable notification helper
3. AI_CONTEXTS — enhance core AI email product

**Sprint 2 — Foundation (~1-2 weeks)**
4. implementing_testing_plan — safety net before bigger refactors
5. GENERAL_STATUS_UPDATE (Phase 5+9) — complete status standardization (careful with payments)
6. BULK_IMPORT — high user value, config-driven

**Sprint 3 — Infrastructure (~1-2 weeks)**
7. DASHBOARD_CONTEXT_REFACTOR — fix known bugs, unlock perf
8. NEXT_AUTH_UPDATE — unblock Next.js 16
9. UPDATE_NEXT_REACT — modernize stack

**Sprint 4 — Growth (~3-4 weeks)**
10. OBSERVABILITY_PLAN Phase 1 — structured logging + tracing (pre-launch)
11. LIMITS_IMPLEMENTATION_PLAN — monetization enabler

**Backlog**
12-14. Audit logs, MCP enhancements, Calendar integration
