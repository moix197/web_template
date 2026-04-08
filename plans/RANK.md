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
| DONE_AI_CONTEXTS | **All 8 phases done** — model+config, related section, prompt sandboxing, pipeline integration, orphan cleanup (afterDelete), character counter, README updates (both rounds). |
| DONE_implementing_testing_plan | **All 5 phases done** (as of 2026-04-08) — infra + helpers + validation + payments packages all tested end-to-end. |
| roadmap.md | Strategic doc (not actionable) |

## Partially Done

| Plan | Status | Remaining |
|------|--------|-----------|
| GENERAL_STATUS_UPDATE.md | Phases 1–4, 6–8 done | **Phase 5** (Payment models: Invoice, Transaction, Payments → PaymentStatus) — HIGH RISK, requires full payment flow testing. **Phase 9** (Cleanup: remove Books.isActive duplicate, final verification) |
| MCP_PLAN.md | v1 shipped (core tools working) | v1.5+ improvements (live MongoDB, additional synthesis tools) |

---

## Tier 0 — URGENT (Security)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 0 | **Next.js + next-auth patch bump** (new — `SECURITY_PATCHES.md` TBD) | Security | ~30 min | **Critical** | Next.js 15.5.7 has 6 active CVEs: Server Actions source code exposure, RSC DoS, Image Optimizer DoS, HTTP request smuggling in rewrites, `next/image` cache exhaustion, HTTP request deserialization DoS. next-auth 5.0.0-beta.29 has an email misdelivery vuln (fixed in beta.30). Patch-level bump (15.5.7 → 15.5.14, next-auth beta.29 → beta.30) — **same major, no breaking changes**, smoke test only. Do this BEFORE anything else. |
| 0b | **Broader dependency audit sweep** (new — `SECURITY_PATCHES.md` TBD) | Security | ~2-4h | High | `npm audit` reports **58 vulnerabilities** (2 critical, 41 high) across webpack (SSRF), AWS SDK, node-tar, and others. Most have `fix available`. Run `npm audit fix`, verify build + tests, commit. Separate scope from patch bump because some may require review. |

## Tier 1 — Highest ROI (Low effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 1 | **UPDATE_NEXT_REACT (full Next 16 migration)** | Internal | ~1-2 days | Medium-High | **No longer carries security burden** (Tier 0 patch bump handles CVEs). Remaining value is DX: ~400% faster dev startup (Turbopack), Turbopack filesystem caching, React Compiler support. Risks: webpack config migration, middleware → proxy rename, next-auth v5 peer dep on Next 16. Unblocked now that NEXT_AUTH_UPDATE is done. |
| 2 | **GENERAL_STATUS_UPDATE (Phase 5 + 9)** | Internal | ~4-6h | Medium-High | Payment models still use non-standard status enums. Phase 5 requires extreme caution — PayPal webhooks, checkout/capture routes all check status strings. Phase 9 is trivial cleanup. Completing this finishes a long-running standardization effort. With testing infra now complete, Phase 5 is much safer to tackle. |

## Tier 2 — Good ROI (Medium effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 3 | **BULK_IMPORT** | User-facing | ~6-8h | High | Power users creating 10+ items one-by-one is painful. Config-driven `allowCreateInBulk` flag — works across all categories once built. JSON + CSV support. Common SaaS expectation. |
| 4 | **DASHBOARD_CONTEXT_REFACTOR** | Internal | ~3-5 days | High | 732-line monolith with known concurrent request bug (single `isLoading` boolean). Per-category status state machine, bulk fetch API, thin provider composition. Fixes real bugs, enables per-category loading states, makes the most-used hook testable. Now safer with completed testing infra. |

## Tier 3 — Moderate ROI (High effort, High impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 5 | **OBSERVABILITY_PLAN** | Internal (ops) | ~2-3 days (Phase 1) | High | Zero structured logging or request tracing today. Phase 1 alone (logger + requestId + circuit breaker + health check) delivers 80% of the value. Essential before launch. |
| 6 | **LIMITS_IMPLEMENTATION_PLAN** | User-facing | ~3 weeks | Critical (monetization) | No usage limits = no plan differentiation = no upgrade incentive. New `@moix197/limits` package, PlanLimits + LimitOverrides models, enforcement middleware. Essential for SaaS revenue. Very complex. |

## Tier 4 — Lower ROI (Very high effort or niche impact)

| # | Plan | Type | Effort | Impact | Why |
|---|------|------|--------|--------|-----|
| 7 | **AUDIT_LOG_IMPLEMENTATION_PLAN** | User-facing | ~2 weeks | Medium | GDPR audit trail, user activity feed, retention policies. 8 phases. Important for compliance/enterprise clients but only critical with regulated clients. |
| 8 | **MCP_PLAN (remaining)** | Internal (DX) | ~3-5 days | Medium | v1 shipped. Remaining: additional synthesis tools, live MongoDB (read-only), caching improvements. Improves Claude Code effectiveness. |
| 9 | **CALENDAR_INT** | User-facing | ~3+ weeks | Medium | Very complex: provider-agnostic calendar layer, 6-state approval machine, OAuth scope extension, BullMQ worker, idempotent Google Calendar API calls, cleanup job. Depends on AI email pipeline maturity. |

---

## Recommended Sprint Order

**Sprint 0 — Security (TODAY, ~half a day)**
0. Next.js + next-auth patch bump (15.5.7 → 15.5.14, next-auth beta.29 → beta.30)
0b. `npm audit fix` sweep for the remaining 58 vulns (webpack SSRF, AWS SDK, node-tar, etc.)

**Sprint 1 — Close out in-flight work (~1 week)**
1. UPDATE_NEXT_REACT — unblocked, big DX win, medium risk
2. GENERAL_STATUS_UPDATE (Phase 5+9) — complete status standardization (careful with payments; testing infra now in place)

**Sprint 2 — User-facing + refactor (~1-2 weeks)**
3. BULK_IMPORT — high user value, config-driven
4. DASHBOARD_CONTEXT_REFACTOR — fix known bugs, unlock perf

**Sprint 3 — Growth + ops (~3-4 weeks)**
5. OBSERVABILITY_PLAN Phase 1 — structured logging + tracing (pre-launch)
6. LIMITS_IMPLEMENTATION_PLAN — monetization enabler

**Backlog**
7-9. Audit logs, MCP enhancements, Calendar integration

---

## Changes in this update (2026-04-08)

- **AI_CONTEXTS completed** — all 8 phases done (confirmed in file), moved from "Partially Done" to "Done"; removed from Tier 1.
- **implementing_testing_plan completed** — marked `✅ COMPLETE (as of 2026-04-08)` in the plan itself; moved out of "Partially Done" and removed from Tier 2. This unblocks safer execution of GENERAL_STATUS_UPDATE Phase 5 and DASHBOARD_CONTEXT_REFACTOR.
- **Renamed completed plans** with `DONE_` prefix for easier filesystem filtering.
- **NEW Tier 0 (Security)** — `npm audit` revealed Next.js 15.5.7 has 6 active CVEs (Server Actions source exposure, RSC DoS, HTTP request smuggling in rewrites, `next/image` cache exhaustion, Image Optimizer DoS, HTTP request deserialization DoS) and next-auth beta.29 has an email misdelivery vuln. A patch-level bump to 15.5.14 + beta.30 fixes all of them in ~30 min with no breaking changes. A broader audit sweep covers 58 total vulnerabilities (2 critical, 41 high) across webpack/AWS SDK/node-tar. Both items added as Tier 0 and Sprint 0.
- **UPDATE_NEXT_REACT repositioned** — previously justified partly on "unblocked, big DX win". Now that Tier 0 handles the CVEs separately, the full Next 16 migration is purely a DX/perf play. Still Tier 1 but no longer urgent; moved to #1 in Sprint 1 above payments work.
