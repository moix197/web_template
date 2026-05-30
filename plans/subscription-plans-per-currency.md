# Plan: Separate Subscription Plans Per Currency

**Created:** 2026-05-30
**Branch:** feature/payment-connector-layer
**Worktree:** C:/proyectos/web_template--feature--payment-connector-layer
**Status:** not started

## Context

The tenant Subscriptions screen renders a `SelectionGrid` via `SelectionGridRelatedWrapper` showing all `system.plans` regardless of currency (USD / EUR / ARS) side-by-side. This is confusing for multi-currency plan catalogues. The fix is a client-side currency switcher (tabs / segmented control) derived from whichever currencies are actually present in the fetched plans. The free plan (price === 0) always appears in every tab. No server-side change, schema change, or persistence is needed — the existing `useDashboardData` fetch is kept verbatim; grouping and filtering happen purely in the component and in tested helpers.

## Risk: low

Pure client-side UI addition. No model, schema, API, or caching change. The switcher is backward-compatible: it only renders when `displayConfig.currencyField` is present (already set in the tenants config) and when ≥ 2 distinct currencies are found in the fetched plans.

## Dependencies & Risks

- `displayConfig.currencyField` already configured in `apps/base-app/src/data/config/tenants.ts` (~line 273–303) — no config edit needed. If this field is ever removed the switcher silently disappears, which is acceptable.
- The exact field name for plan price (`price` vs `amount`) must be confirmed by reading the plan config/model during implementation before writing helpers.
- `packages/base-ui` `Tabs` primitive already exists (`packages/base-ui/src/components/ui/tabs.tsx` + `tabs-compat.tsx`) — do NOT introduce a shadcn dependency.
- `SolidButton` invariant: if any button is used it must be `SolidButton`; prefer `Tabs` for the switcher (avoids the issue entirely).
- System-plan cache keys drop filters — verified reason why the filter must be client-side only. Do not attempt server-side `optionsFilters`.

## Non-Goals (explicitly out of scope)

- Fixing the PayPal SDK hardcoded `currency:"USD"` in `SelectionGridRelatedWrapper.tsx` (~line 247).
- Any early plan↔merchant currency-compatibility gate in `subscription/route.ts`.
- Fixing the `plans.ts` create-form `defaultValue:"usd"` lowercase bug.
- Any payment-flow, env, `merchantAccounts`, or persisted tenant-currency changes.
- `categoryConfigMetaSchema.ts` changes (no new config top-level key is added).

---

## Phases

### Preconditions (not a phase — no commit)

The worktree `C:/proyectos/web_template--feature--payment-connector-layer` already exists on branch `feature/payment-connector-layer`. Confirm it is active before starting Phase 1 (`git worktree list`). All file paths below are rooted in this worktree.

---

### Phase 1: Currency helpers + switcher wired end-to-end

**Risk:** low
**Mode:** afk
**Type:** frontend
**review-focus:** backward-compat gate (currencyField absent → unchanged render path); useMemo present on grouping; no business logic in SelectionGridRelatedWrapper beyond delegating to helpers; free-plan appears in every tab
**Success criteria:** QA opens the Subscriptions screen in a tenant with multi-currency plans — a currency tab bar (USD / EUR / ARS) is visible, USD is pre-selected (or first present if no USD), switching tabs is instant and shows only that currency's plans plus the free plan. When only one currency exists no tab bar renders and all plans appear as before. Helper unit tests all pass.
**Commit message:** `feat(subscriptions): client-side currency switcher for plans grid`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `C:/proyectos/web_template--feature--payment-connector-layer/packages/helpers/src/planCurrencyHelpers.ts` | `groupPlansByCurrency(plans, priceField)` and `resolveDefaultPlanCurrency(currencies)` pure helpers |
| modify | `C:/proyectos/web_template--feature--payment-connector-layer/packages/helpers/src/index.ts` | Export the two new helpers |
| create | `C:/proyectos/web_template--feature--payment-connector-layer/packages/helpers/src/__tests__/planCurrencyHelpers.test.ts` | Vitest unit tests for both helpers |
| modify | `C:/proyectos/web_template--feature--payment-connector-layer/packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx` | Add currency switcher UI (Tabs) + client-side filter above SelectionGrid; gate on `displayConfig.currencyField` present |
| modify | `C:/proyectos/web_template--feature--payment-connector-layer/packages/helpers/README.md` | Document `groupPlansByCurrency` and `resolveDefaultPlanCurrency` in the API section |
| modify | `C:/proyectos/web_template--feature--payment-connector-layer/packages/base-ui/README.md` | Note that `SelectionGridRelatedWrapper` now renders a currency tab bar when `displayConfig.currencyField` is set and ≥ 2 currencies are present |

**Steps:**

- [x] In the worktree, read `packages/helpers/src/priceCalculations.ts` to confirm currency symbols and naming conventions before writing new helpers alongside it
- [x] Read the plan config (likely `apps/base-app/src/data/config/plans.ts` or check via `mcp__timioo__get_config`) to confirm the exact price field name (`price` vs `amount`) used in plan documents
- [x] Implement `groupPlansByCurrency(plans: PlanRecord[], priceField: string): Record<string, PlanRecord[]>` in `packages/helpers/src/planCurrencyHelpers.ts`:
  - Normalizes each plan's currency to uppercase before grouping (guards against lowercase drift, e.g. `"usd"` → `"USD"`)
  - Derives unique currencies from normalized `plans.map(p => p.currency?.toUpperCase()).filter(Boolean)`
  - A plan is **free** when `p[priceField] === 0` (exact equality; the price field name must be confirmed from the plan config before coding — likely `price`, not `amount`)
  - For each currency tab, includes: plans whose normalized currency matches AND all free plans (regardless of their own currency field)
  - Plans with a `null`, `undefined`, or missing currency field are skipped when building the key list; if they are also free they still appear in every group
  - Returns a `Record<string, PlanRecord[]>` keyed by uppercase currency string; returns `{}` for empty input
- [x] Implement `resolveDefaultPlanCurrency(currencies: string[]): string` in the same file:
  - Returns `"USD"` if `currencies.includes("USD")`
  - Otherwise returns `currencies[0]` (first present)
  - Returns `""` for empty array (no switcher case)
- [x] Export both helpers from `packages/helpers/src/index.ts`
- [x] Write `packages/helpers/src/__tests__/planCurrencyHelpers.test.ts` covering:
  - `groupPlansByCurrency` — free plan (price === 0) appears in every currency group, including groups whose currency differs from the free plan's own `currency` field
  - `groupPlansByCurrency` — non-free plan only appears in its own currency group
  - `groupPlansByCurrency` — single currency returns one key
  - `groupPlansByCurrency` — empty plans array returns `{}`
  - `groupPlansByCurrency` — plans where currency field is `null` or `undefined` are skipped (no crash)
  - `groupPlansByCurrency` — all plans are free (price === 0): each appears in every currency group; only the currencies actually present in the plans become keys
  - `groupPlansByCurrency` — only one plan and it is free: returns a single-key object with that free plan in it
  - `groupPlansByCurrency` — currency values already uppercase but a stray lowercase `"usd"` is normalized to `"USD"` before grouping (guard against casing drift)
  - `groupPlansByCurrency` — duplicate currencies: two paid plans with the same currency land in one group, not two keys
  - `groupPlansByCurrency` — 2+ currencies with USD absent: both currencies become keys, no "USD" key injected
  - `resolveDefaultPlanCurrency` — USD present → returns `"USD"`
  - `resolveDefaultPlanCurrency` — USD absent → returns first element (deterministic)
  - `resolveDefaultPlanCurrency` — empty array → returns `""`
  - All fixtures include `tenantId`; use `makePlan(overrides?)` factory for all test records
- [x] Run `npm test --workspace=packages/helpers` (or equivalent) to confirm all new tests pass
- [x] In `SelectionGridRelatedWrapper.tsx`:
  - Import `groupPlansByCurrency`, `resolveDefaultPlanCurrency` from `@moix197/helpers`
  - Import `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` from `packages/base-ui` tabs primitive (confirm exact export names from `packages/base-ui/src/components/ui/tabs.tsx`)
  - Add `useState` for `activeCurrency` — initialize via `resolveDefaultPlanCurrency` on first render (derived from fetched `options`)
  - After `useDashboardData` call (line ~170, keep unchanged), compute `currencyGroups` with `useMemo(() => groupPlansByCurrency(options, priceField), [options, priceField])` — memoized so tab switches (pure `activeCurrency` state updates) never recompute the grouping, and no refetch occurs on tab switch
  - `priceField` sourced from `displayConfig` or a local constant matching the confirmed field name
  - Gate the whole switcher block on: `displayConfig?.currencyField` is truthy AND `Object.keys(currencyGroups).length >= 2`
  - **Backward compatibility:** when the gate is false (no `currencyField` set, or only one currency present), fall through to the existing `<SelectionGrid options={options} ... />` render path unchanged — all other `SelectionGridRelatedWrapper` consumers are unaffected because they do not set `displayConfig.currencyField`
  - Render `<Tabs value={activeCurrency} onValueChange={setActiveCurrency}>` with one `TabsTrigger` per currency and one `TabsContent` per currency containing `<SelectionGrid options={currencyGroups[currency]} ... />`
  - When switcher is NOT shown (single currency or `currencyField` absent), render the existing `<SelectionGrid options={options} ... />` unchanged — full backward compatibility
- [x] Verify no `SolidButton` invariant is violated (Tabs component, not buttons)
- [x] Update `packages/helpers/README.md` — add `groupPlansByCurrency` and `resolveDefaultPlanCurrency` to the API / Available Methods section with signatures and brief descriptions
- [x] Update `packages/base-ui/README.md` — add a note under `SelectionGridRelatedWrapper` that a currency tab bar is rendered when `displayConfig.currencyField` is present and ≥ 2 currencies exist in the fetched options

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/planCurrencyHelpers.test.ts` | `groupPlansByCurrency`: free-in-every-group, non-free isolation, single-currency, empty-plans, null/undefined currency, all-free, only-free-plan, lowercase-normalization, duplicate currencies, 2+-currencies-no-USD; `resolveDefaultPlanCurrency`: USD present, USD absent, empty |

**Verification:**

- [x] Automated tests pass: `npm test --workspace=packages/helpers -- --reporter=verbose planCurrencyHelpers`
- [x] No config top-level key added → `categoryConfigMetaSchema.ts` NOT touched, mcp-server tests not required
- [x] `displayConfig.currencyField` already set in `apps/base-app/src/data/config/tenants.ts` — confirm no config edit was made
- [ ] Manual smoke: Subscriptions screen shows currency tabs when ≥ 2 currencies present; free plan visible in every tab; no tab bar when single currency
- [x] Backward compatibility: any other `SelectionGrid` use without `displayConfig.currencyField` renders exactly as before

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (README.md for helpers and base-ui)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(subscriptions): client-side currency switcher for plans grid`
- [ ] Phase marked complete

---

### Phase 2: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil
**review-focus:** end-to-end: tab switching instant (no refetch); free plan in every tab; no-tab-bar on single currency; all helper tests green

**Overall success criteria:**

- Tenant with USD + EUR plans: currency tab bar renders, USD pre-selected, switching to EUR shows EUR plans + free plan, switching back is instant with no network request
- Tenant with ARS + USD + EUR plans: all three tabs visible, USD default
- Tenant with USD-only plans: no tab bar, all plans shown as before (backward compatible)
- Tenant with no plans: no tab bar, no crash
- All helper unit tests pass
- No CLAUDE.md invariants violated (no raw fetch, no SolidButton bypass, no `any` types, no business logic leaked into the generic UI component beyond delegating to helpers)

**Steps:**

- [ ] Every preceding phase's Steps / Verification / Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass: `npm test --workspace=packages/helpers -- --reporter=verbose planCurrencyHelpers`
- [ ] `validate_config` NOT required (no config file edited)
- [ ] `categoryConfigMetaSchema.ts` NOT touched (no config top-level key added or removed)
- [ ] No CLAUDE.md invariants violated
- [ ] Feature tested manually (golden path + edge cases listed in success criteria above)
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `groupPlansByCurrency`, `resolveDefaultPlanCurrency` helpers | `packages/helpers/README.md` — API / Available Methods section |
| `SelectionGridRelatedWrapper` currency tab bar behavior | `packages/base-ui/README.md` — `SelectionGridRelatedWrapper` component entry |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `groupPlansByCurrency` — free-in-every-group, non-free isolation, single-currency, empty-plans, null/undefined currency, all-free, only-free-plan, lowercase-normalization ("usd"→"USD"), duplicate currencies, 2+-currencies-no-USD | `packages/helpers/src/__tests__/planCurrencyHelpers.test.ts` |
| Phase 1 | `resolveDefaultPlanCurrency` — USD present, USD absent (returns first), empty array (returns "") | `packages/helpers/src/__tests__/planCurrencyHelpers.test.ts` |
| Phase 2 | Final verification — manual only (no new testable logic added in this phase) | n/a |

---

## Human Summary

**What and why:** The Subscriptions screen shows all plans (USD, EUR, ARS) side-by-side, which is confusing. We add a client-side currency tab bar so tenants see only the plans relevant to their currency. The free plan always appears in every tab. This is purely a UI/display improvement — no database, schema, API, or cache changes.

**How the phases connect:**
- Preconditions: confirm the existing worktree is active (one command, no commit).
- Phase 1 is the entire feature in one vertical slice: confirm the price field name from the plan config, write two pure helpers in `packages/helpers` with full vitest coverage (including edge cases: empty plans, null currency, all-free, casing normalization, duplicate currencies), then wire them into `SelectionGridRelatedWrapper` using the existing `Tabs` primitive from `base-ui`. Grouping is memoized so tab switches are instant with no refetch. After this commit the feature is live and testable end-to-end.
- Phase 2 is the mandatory human-in-the-loop final verification and code-review pass.

**End result:** On the Subscriptions screen, a segmented tab control appears above the plan grid whenever two or more currencies are present in the fetched plans. USD is pre-selected by default. Tab switching is instant (no refetch). The free plan appears in every tab. When only one currency exists the UI is unchanged. All existing `SelectionGrid` usages without `displayConfig.currencyField` are unaffected.

**Key trade-offs:**
- Client-side only: avoids touching the dashboard cache layer (system.* keys drop filters). Means all plans are always fetched, which is acceptable given the small payload.
- `displayConfig.currencyField` as the gate: no other config change needed; other SelectionGrid instances are unaffected by default.
- Price field name must be confirmed at implementation time from the plan config — the plan uses `price` or `amount` (research suggests `price`; confirm before coding).
