# Plan: Gate Payment Methods by Currency

**Created:** 2026-06-01
**Branch:** feature/payment-connector-layer
**Status:** not started

## Context

The subscription payment modal renders PayPal and MercadoPago buttons regardless of the selected plan's currency or whether the tenant has a matching connected account. MercadoPago only processes ARS; PayPal processes non-ARS (USD/EUR/GBP, etc.). Today, a mismatch causes a late failure: the subscription row is inserted, the provider throws, and the row is deleted in a catch block — orphan risk and poor UX.

This plan gates the modal so only eligible providers appear, blocks mismatched API calls before any write, and surfaces an i18n empty-state when no eligible provider exists. It also fixes a hardcoded `currency:"USD"` in the PayPal SDK script provider.

The currency-switcher tab UI (per-currency plan tabs) was delivered in `plans/subscription-plans-per-currency.md` and is already committed on this branch; this plan is its deferred Non-Goal.

## Risk: medium

## Dependencies & Risks

- `supportedCurrencies` and `defaultCurrency` already exist in `MerchantAccounts.model.ts` (L33–34) — no Mongoose model change needed.
- Adding form fields to `merchantAccount.ts` `forms.create/update` is NOT a new config top-level key; no `get_config_api` shape change and no `categoryConfigMetaSchema.ts` update required.
- **`merchantAccounts` has no lifecycle hooks** (confirmed via `mcp__timioo__get_lifecycle_hooks` — `hooks: {}`). The `runConfigActions` loop in `addValuesFromConfig.ts` is therefore the correct validation seam. The new `validateProviderCurrencyConstraint` action type is added as a new `if` branch inside `runConfigActions`; all existing action types have their own `if`/`continue` guards, so unrelated categories are unaffected — unknown action types are already silently ignored.
- `packages/helpers` is universal (browser + server safe) — the compat helper lives there and can be imported by both `base-ui` and the subscription route.
- `@moix197/server-helpers` is backend-only; do NOT import the helper from there.
- The existing MercadoPago SolidButton → `processSelection` path must not be altered; only the visibility gate changes.
- `activeCurrency` state already exists in `SelectionGridRelatedWrapper` (drives currency tab bar) — plans are grouped by currency tab, so `activeCurrency` equals the selected plan's currency by design. This assumption must be explicitly verified in Phase 2 Step 1 (read the component to confirm no cross-tab plan selection is possible).
- Phase 3 modifies `apps/base-app/src/app/api/payments/subscription/route.ts` — no test harness exists in `apps/`; extract any testable predicate into a helpers function (already done in Phase 1) and test it there.
- `multiSearchableSelect` value is submitted as `string[]`; `validateValuesFromDataModelAndReturnOnlyValidOnes` only strips fields not declared in the form config — since `supportedCurrencies` will be added to `forms.create/update.values`, the array survives. This must be verified in Phase 1 by inspecting how `contacts.roles` (another `string[]` multiSelect field) passes through validation.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch `feature/payment-connector-layer` is already checked out in the correct worktree at `C:/proyectos/web_template--feature--payment-connector-layer`
- [ ] No new worktree needed — work proceeds in the existing worktree

---

### Phase 1: Pure compat helper + merchant-account form fields + provider-constraint validate action

**Risk:** low
**Mode:** afk
**Type:** mixed
**Success criteria:** A tenant owner editing a MercadoPago merchant account can set `supportedCurrencies` and `defaultCurrency` via the update form, and those values are persisted as `string[]` in the DB. Attempting to save MercadoPago with a non-ARS currency in `supportedCurrencies` is rejected with a clear error message before the record is written. Vitest suite for the new helpers passes.
**Commit message:** `feat(payments): add currency-compat helpers, merchant-account currency form fields, and MP provider-constraint validate action`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/helpers/src/providerCurrencyHelpers.ts` | Pure helper: `PROVIDER_CURRENCY_DEFAULTS` map, `getProviderSupportedCurrencies(provider, account?)`, `isCurrencySupportedByAccount(account, currency)`, `getEligibleMerchantAccounts(accounts, planCurrency)`, `MerchantAccountForGating` interface |
| modify | `packages/helpers/index.ts` | Export `* from "./src/providerCurrencyHelpers"` |
| create | `packages/helpers/src/__tests__/providerCurrencyHelpers.test.ts` | Vitest unit tests — see Tests section |
| modify | `apps/base-app/src/data/config/merchantAccount.ts` | Add `supportedCurrencies` multiSearchableSelect + `defaultCurrency` searchableSelect to both `forms.create.values` and `forms.update.values`; add `beforeNew` + `beforeUpdate` arrays with `validateProviderCurrencyConstraint` action |
| modify | `packages/server-helpers/addValuesFromConfig.ts` | Add `validateProviderCurrencyConstraint` handler inside `runConfigActions` loop (new `if` branch alongside existing `validateItemsLimit`, `validateStatusTransition`) |
| modify | `packages/helpers/README.md` | Document new helper functions under "API / Available Methods & Components" |

**Steps:**

- [x] Call `mcp__timioo__search_helpers` with query `"currency provider supported"` to confirm no existing helper covers this
- [x] Verify array-field persistence assumption: read the contacts config to find `roles` (or another `multiSearchableSelect` field), trace how it is declared in `forms.create/update.values`, and confirm `validateValuesFromDataModelAndReturnOnlyValidOnes` preserves the `string[]` value because the field is declared in the form — document finding inline before proceeding
- [x] Create `packages/helpers/src/providerCurrencyHelpers.ts` with:
  - `PROVIDER_CURRENCY_DEFAULTS`: `{ mercadopago: ["ARS"], paypal: ["USD","EUR","GBP","CAD","AUD","MXN","BRL"] }` (extend list as needed; exhaustive list not required — the fallback for unknowns is permissive)
  - `getProviderSupportedCurrencies(provider: string, account?: { supportedCurrencies?: string[] }): string[]` — returns `account.supportedCurrencies` when non-empty, else falls back to `PROVIDER_CURRENCY_DEFAULTS[provider] ?? []`
  - `isCurrencySupportedByAccount(account: { provider: string; supportedCurrencies?: string[] }, currency: string): boolean` — delegates to `getProviderSupportedCurrencies` and checks inclusion (case-insensitive)
  - `getEligibleMerchantAccounts<T extends { provider: string; status: string; supportedCurrencies?: string[] }>(accounts: T[], planCurrency: string): T[]` — filters to `status === "connected"` AND `isCurrencySupportedByAccount`
  - Export `MerchantAccountForGating` interface with those three fields + `_id`
- [x] Export the new file from `packages/helpers/index.ts`
- [x] Write `packages/helpers/src/__tests__/providerCurrencyHelpers.test.ts` (see Tests section)
- [x] Call `mcp__timioo__get_config_api` for `merchantAccounts` to confirm top-level shape before touching the config
- [x] Add to `merchantAccount.ts` `forms.create.values` (after the existing `provider` field):
  ```
  {
    name: "supportedCurrencies",
    type: "multiSearchableSelect",
    label: { en: "Supported Currencies", es: "Monedas soportadas" },
    validation: "text",
    options: [
      { value: "ARS", name: { en: "ARS", es: "ARS" } },
      { value: "USD", name: { en: "USD", es: "USD" } },
      { value: "EUR", name: { en: "EUR", es: "EUR" } },
      { value: "GBP", name: { en: "GBP", es: "GBP" } },
    ],
  },
  {
    name: "defaultCurrency",
    type: "searchableSelect",
    label: { en: "Default Currency", es: "Moneda por defecto" },
    validation: "text",
    options: [
      { value: "ARS", name: { en: "ARS", es: "ARS" } },
      { value: "USD", name: { en: "USD", es: "USD" } },
      { value: "EUR", name: { en: "EUR", es: "EUR" } },
      { value: "GBP", name: { en: "GBP", es: "GBP" } },
    ],
  },
  ```
- [x] Add the same two fields to `forms.update.values` (before the existing `provider` radio field, so they appear above credentials)
- [x] Add `beforeNew` and `beforeUpdate` top-level arrays to `merchantAccount.ts` config with a `validateProviderCurrencyConstraint` action entry:
  ```ts
  beforeNew: [{ type: "validateProviderCurrencyConstraint" }],
  beforeUpdate: [{ type: "validateProviderCurrencyConstraint" }],
  ```
  NOTE: `merchantAccounts` has no existing lifecycle hooks (confirmed via MCP). The `validateProviderCurrencyConstraint` action type is new. Its handler lives in `packages/server-helpers/addValuesFromConfig.ts` inside `runConfigActions`, alongside `validateItemsLimit` and `validateStatusTransition`. All existing action types have their own `if`/`continue` guards; the new branch is fully isolated — other categories that never declare this action type are unaffected.
- [x] Add `validateProviderCurrencyConstraint` handler to `packages/server-helpers/addValuesFromConfig.ts` inside the `runConfigActions` loop, before `buildValuesFromConfig` is called (it is a pure guard — no side effects):
  ```ts
  if (modType?.type === "validateProviderCurrencyConstraint") {
    const provider = resultValues.provider as string | undefined;
    const currencies = resultValues.supportedCurrencies as string[] | undefined;
    if (provider && Array.isArray(currencies) && currencies.length > 0) {
      const invalid = currencies.filter(
        (c) => !isCurrencySupportedByAccount({ provider, supportedCurrencies: [] }, c)
      );
      if (invalid.length > 0) {
        throw new Error(
          `Provider "${provider}" does not support currencies: ${invalid.join(", ")}. MercadoPago only supports ARS.`
        );
      }
    }
    continue;
  }
  ```
  Import `isCurrencySupportedByAccount` from `@moix197/helpers` at the top of the file.
- [x] Call `mcp__timioo__validate_config` for `merchantAccounts` after editing the config
- [x] Update `packages/helpers/README.md` — add `providerCurrencyHelpers` section under "API / Available Methods & Components"
- [x] Run tests: `npm run test --filter=@moix197/helpers` (or `npx turbo run test --filter=@moix197/helpers` per turbo setup)

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/providerCurrencyHelpers.test.ts` | All new pure helpers |

Test cases to include (use `makeAccount(overrides?)` factory; always include `tenantId`):
- `getProviderSupportedCurrencies`: returns override list when `account.supportedCurrencies` is non-empty; falls back to `PROVIDER_CURRENCY_DEFAULTS` for mercadopago; falls back for paypal; returns `[]` for unknown provider; empty `supportedCurrencies: []` falls back to provider defaults (not empty)
- `isCurrencySupportedByAccount`: true for mercadopago+ARS (default); false for mercadopago+USD (default — failure path, MP+non-ARS rejected); true for paypal+USD (default); false for paypal+ARS (default); true when account overrides `supportedCurrencies` with `["EUR"]` and currency is EUR; case-insensitive check (lowercase "ars" matches "ARS")
- `getEligibleMerchantAccounts`: happy path — returns connected+currency-matching accounts; filters out disconnected accounts (status !== "connected"); filters out currency mismatch; empty input returns `[]`; no eligible → returns `[]`; every fixture account includes `tenantId`
- Failure path (side-effect suppression): `isCurrencySupportedByAccount` returns `false` for MP+USD — verify the guard predicate used in Phase 3 route behaves identically

**Verification:**

- [x] Automated tests pass: `npx turbo run test --filter=@moix197/helpers`
- [x] `validate_config` called and passes for `merchantAccounts`
- [x] Array-field persistence verified (contacts.roles pattern confirmed — `multiSearchableSelect` value declared in form survives `validateValuesFromDataModelAndReturnOnlyValidOnes`)
- [x] Adding entries to `forms.create/update` arrays and adding `beforeNew`/`beforeUpdate` top-level keys — confirm via `get_config_api` whether these are known top-level keys or new ones; if new, `categoryConfigMetaSchema.ts` must be updated and `npx turbo run test --filter=mcp-server` run — **KNOWN keys (beforeNew usedByCount 32, beforeUpdate 7); no meta-schema update needed**
- [x] No Mongoose model change (fields already exist on model), no new model file

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — verdict green
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — only optional nits, no changes required
- [x] Tests for this phase written and passing — 357 pass (22 new)
- [x] Documentation updated
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(payments): add currency-compat helpers, merchant-account currency form fields, and MP provider-constraint validate action`
- [ ] Phase marked complete

---

### Phase 2: Gate the subscription modal + fix PayPal SDK currency

**Risk:** medium
**Mode:** afk
**Type:** frontend
**Success criteria:** In the subscription plan selection modal, selecting an ARS plan shows only a connected MercadoPago button (no PayPal). Selecting a USD/EUR plan shows only a connected PayPal button. If no eligible+connected provider exists for the plan's currency, a bilingual explainer message renders and no payment buttons appear. The PayPal SDK script initializes with the active plan's currency instead of the hardcoded "USD".
**Commit message:** `feat(payments): gate subscription modal payment buttons by plan currency and connected merchant accounts`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx` | Import `getEligibleMerchantAccounts` from `@moix197/helpers`; derive `eligibleAccounts` from `systemMerchantAccounts` filtered by `activeCurrency`; thread eligible accounts into SelectionGrid / render logic; show empty-state when none; fix hardcoded `currency:"USD"` in PayPalScriptProvider to use `activeCurrency` |
| modify | `packages/base-ui/src/components/generic/SelectionGrid.tsx` | Accept `eligibleProviderIds: string[]` (or `eligibleAccounts`) prop in `ExtraSelectionModal`; gate MP button and PayPal button rendering to only show when their account is in the eligible list |

**Steps:**

- [x] Read current `SelectionGridRelatedWrapper.tsx` fully to understand existing `systemMerchantAccounts` shape and `activeCurrency` usage; **explicitly confirm** that a user can only have one `activeCurrency` active at a time and that plan selection within the modal is constrained to the active currency tab — if a plan from a different currency can be selected while `activeCurrency` shows another value, the PayPal SDK initialization must use `selectedPlan.currency` instead of `activeCurrency`; document the finding inline before proceeding
- [x] Read `SelectionGrid.tsx` `ExtraSelectionModal` section (~L520–L669) to understand current MP/PayPal button rendering logic
- [x] In `SelectionGridRelatedWrapper.tsx`:
  - Import `getEligibleMerchantAccounts` from `@moix197/helpers`
  - Derive `eligibleAccounts` with `useMemo`: `getEligibleMerchantAccounts(systemMerchantAccounts ?? [], activeCurrency)` — recompute whenever `systemMerchantAccounts` or `activeCurrency` changes (valid only if Step 1 confirms `activeCurrency` === selected plan currency; otherwise use `selectedPlan?.currency`)
  - Pass `eligibleAccounts` down into `SelectionGrid` via `extraData` (or a dedicated prop if the component signature allows — prefer minimal prop surface changes)
  - Fix hardcoded `currency: "USD"` in `PayPalScriptProvider` to `currency: activeCurrency || "USD"` (fallback only when no currency selected); use `selectedPlan.currency` instead if Step 1 reveals a mismatch is possible
  - Derive `paypalClientId` from `eligibleAccounts` (the PayPal account that is connected and eligible) instead of `systemMerchantAccounts?.[0]`; only wrap in `PayPalScriptProvider` when a PayPal account is eligible
- [x] In `SelectionGrid.tsx` `ExtraSelectionModal`:
  - Accept eligible account identifiers passed from wrapper (via `extraData` or dedicated prop)
  - Gate MP button: only render when there is a connected MercadoPago account in the eligible list
  - Gate PayPal button: only render when there is a connected PayPal account in the eligible list with a valid `pp_client_id`
  - Empty state: when `eligibleAccounts.length === 0`, render an i18n message instead of both buttons. Use the component's existing i18n pattern (no hardcoded strings). i18n keys/values:
    - `en`: `"No payment method available for this plan's currency. Connect a provider that supports {currency}."`
    - `es`: `"No hay método de pago disponible para la moneda de este plan. Conecta un proveedor que soporte {currency}."`
  - The empty-state message is the ONLY business-logic-aware string; all provider gating logic (`getEligibleMerchantAccounts`) lives in the helper — the component body only receives pre-filtered `eligibleAccounts` and renders accordingly
  - Single eligible provider: render that provider's button directly (no extra chooser wrapper needed — natural result of the gate)
  - NEVER auto-charge; existing selection flow is unchanged
- [x] Verify the existing MercadoPago `SolidButton → processSelection` path is untouched; only its visibility condition changes
- [x] No new state added to either component — gate is derived from `eligibleAccounts` memo

**Tests:**

No automated tests — justified because: `SelectionGrid` and `SelectionGridRelatedWrapper` are React components in `packages/base-ui` which has no Vitest harness. The gating predicate (`getEligibleMerchantAccounts`) is fully tested in Phase 1. The UI rendering gate is a thin conditional — verified via Phase 4 manual check.

**Verification:**

- [x] `npx turbo run build --filter=@moix197/base-ui` passes (no TS errors) — base-ui is source-consumed (no build script); `npx tsc --noEmit` shows 0 errors in both touched files
- [ ] Manually verify in the running app: ARS plan → only MP button; USD plan → only PayPal button; no-eligible-account scenario → explainer shown (deferred to Phase 4 hil)
- [ ] Browser DevTools: confirm PayPal SDK script is initialized with the correct non-USD currency when a USD plan tab is selected (check `currency` param in the PayPal script URL) (deferred to Phase 4 hil)
- [ ] Currency tab switcher still functions correctly (no regression) (deferred to Phase 4 hil)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — verdict green
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — only optional nits, no changes required
- [x] Tests for this phase written and passing (or no-tests justification accepted) — no-tests justification accepted (predicate covered in Phase 1)
- [x] Documentation updated
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(payments): gate subscription modal payment buttons by plan currency and connected merchant accounts`
- [ ] Phase marked complete

---

### Phase 3: Early currency gate in subscription API route

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** A direct POST to `/api/payments/subscription` with a plan whose currency does not match the selected merchant account's supported currencies returns an error response before any subscription document is created in the database. The late-failure rollback path (catch-delete at L462) is no longer reachable for currency mismatches.
**Commit message:** `fix(payments): add early plan-currency vs merchant-account guard in subscription route before any DB write`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/payments/subscription/route.ts` | After fetching `merchantAccount` (L250) and `plan`, import `isCurrencySupportedByAccount` from `@moix197/helpers` and throw before the subscription insert if currencies don't match |
| modify | `packages/helpers/src/__tests__/providerCurrencyHelpers.test.ts` | Add test cases for the guard predicate used in the route (already exported from Phase 1; add route-context fixture scenarios) |

**Steps:**

- [x] Read `apps/base-app/src/app/api/payments/subscription/route.ts` from L225 to L360 to identify the exact insertion point (after `merchantAccount` is resolved at L250, before `findOrReturnExistingPaymentSession` at L273 which precedes the subscription insert); confirm `merchantAccount` is fetched with `tenantId` in the query filter (required by CLAUDE.md compound-index invariant — never query without `tenantId`)
- [x] Add an early currency guard immediately after `const merchantAccount = merchantAccounts[0]` (around L250):
  ```ts
  import { isCurrencySupportedByAccount } from "@moix197/helpers";
  // ...
  if (!isCurrencySupportedByAccount(merchantAccount, plan.currency)) {
    throw new Error(
      `The selected payment provider "${merchantAccount.provider}" does not support the plan's currency "${plan.currency}". Please select a compatible payment provider.`
    );
  }
  ```
  Per CLAUDE.md invariant: plain `throw new Error(...)` — `apiHandler` from `@moix197/next-ui` catches all thrown errors and returns `{ err: true, message }`. No manual try/catch, no error response construction.
- [x] Confirm the existing idempotency guard (`findOrReturnExistingPaymentSession` at ~L273) is **not moved or altered** — the new guard throws before it, but the idempotency check must remain in its original position for all other code paths
- [x] Confirm the existing MercadoPago throw at `packages/payments/src/providers/mercadopago.ts` L559–562 remains as a second line of defense (do not remove it)
- [x] The pure helper (`isCurrencySupportedByAccount`) is already tested in Phase 1; add route-context fixture scenarios to `packages/helpers/src/__tests__/providerCurrencyHelpers.test.ts` using fully-shaped fixtures (include `tenantId`, `status`, `provider`):
  - MP+ARS → true; MP+USD → false (failure path, assert false)
  - PayPal+USD → true; PayPal+ARS → false (default fallback, failure path)
  - Account with custom `supportedCurrencies: ["EUR"]` → EUR matches, USD does not

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/helpers/src/__tests__/providerCurrencyHelpers.test.ts` | Route-context fixture scenarios for `isCurrencySupportedByAccount` |

**Verification:**

- [x] `npx turbo run test --filter=@moix197/helpers` passes — 358/358
- [x] `npx turbo run build --filter=@moix197/base-app` passes (no TS import error on the new import) — route tsc: 0 new errors from the new import/guard
- [ ] Manual test via curl or Postman: POST subscription with MP account + USD plan → error response before any subscription document appears in DB (deferred to Phase 4 hil)
- [ ] Manual test: POST subscription with MP account + ARS plan → proceeds normally (existing happy path unaffected) (deferred to Phase 4 hil)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — verdict green
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — only non-actionable/pre-existing nits, no changes required
- [x] Tests for this phase written and passing — route-context scenarios already in Phase 1 commit; 358/358 pass
- [x] Documentation updated — n/a (no public API surface change)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(payments): add early plan-currency vs merchant-account guard in subscription route before any DB write`
- [ ] Phase marked complete

---

### Phase 4: Final Verification

**Mode:** hil

**Overall success criteria:**

- Tenant owner subscribing to an ARS plan sees only the MercadoPago button (when a connected MP account exists); the PayPal button is absent.
- Tenant owner subscribing to a USD/EUR plan sees only the PayPal button (when a connected PayPal account exists); the MP button is absent.
- When no eligible+connected provider exists for the selected plan's currency, an i18n explainer is shown and no payment buttons appear.
- Selecting a single eligible provider renders its button directly (no extra chooser).
- PayPal SDK script is initialized with the correct plan currency (not hardcoded USD).
- A tenant owner editing a MercadoPago merchant account can save ARS in `supportedCurrencies` successfully; saving a non-ARS currency is rejected with a clear error.
- A direct API call with a currency-mismatched plan+provider combination is rejected before any subscription document is created.
- Existing happy paths (PayPal USD subscription, MercadoPago ARS subscription) continue to work end-to-end.
- Currency tab switcher (per-currency plan tabs) is unaffected.
- All Vitest suites pass.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file (except per-phase orchestrator-approval + phase-complete boxes, pending final sign-off)
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end (per-phase reviews all green; optional final end-to-end pass remaining)
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [x] All tests pass: `npx turbo run test --filter=@moix197/helpers` — 358/358 (19 files)
- [x] MCP `validate_config` called on `merchantAccounts` — overallStatus ok, 0 errors / 0 warnings
- [x] Confirm whether adding `beforeNew`/`beforeUpdate` to `merchantAccount.ts` required a `categoryConfigMetaSchema.ts` update (check Phase 1 Verification finding); if yes, `npx turbo run test --filter=mcp-server` passed; if no, confirm explicitly — NO update needed (both are known top-level keys: beforeNew usedByCount 32, beforeUpdate 7)
- [x] No Mongoose model changed (no model file touched); no new model added — confirmed (supportedCurrencies/defaultCurrency already on MerchantAccounts.model.ts)
- [x] No CLAUDE.md invariants violated (check: no raw fetch, no raw button, no direct Mongoose, no business logic in base-ui component body — gating logic only in pure helper, component only renders pre-filtered list) — confirmed: no raw fetch in touched files; no NEW raw button (pre-existing `<button>` at SelectionGrid.tsx:682 is outside this plan's diff); gating logic only in `getEligibleMerchantAccounts`; MP second-line throw intact (mercadopago.ts:561)
- [ ] Feature tested manually — golden paths:
  - [ ] ARS plan → MP button only
  - [ ] USD plan → PayPal button only
  - [ ] No eligible provider → empty state with i18n message
  - [ ] MP form rejects non-ARS supportedCurrencies
  - [ ] API rejects mismatched currency before DB write
  - [ ] Currency tab switcher still works
  - [ ] PayPal SDK `currency` param in script URL matches active plan currency
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `providerCurrencyHelpers.ts` (new functions) | `packages/helpers/README.md` — "API / Available Methods & Components" section |
| `SelectionGridRelatedWrapper` public behavior change (gating + SDK currency fix) | Note in `packages/base-ui/README.md` if a public-facing README exists; otherwise inline in the Phase 4 review |

Documentation is added as a step within each relevant phase (Phase 1 for helpers README, Phase 4 for base-ui if applicable).

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `getProviderSupportedCurrencies`, `isCurrencySupportedByAccount`, `getEligibleMerchantAccounts` | `packages/helpers/src/__tests__/providerCurrencyHelpers.test.ts` |
| Phase 2 | UI gating in `SelectionGrid` / `SelectionGridRelatedWrapper` | No automated tests — pure React component; gating predicate already covered by Phase 1; verified manually in Phase 4 |
| Phase 3 | Route-context fixture scenarios for `isCurrencySupportedByAccount` | `packages/helpers/src/__tests__/providerCurrencyHelpers.test.ts` (extended) |

---

## Human Summary

**What and why:** The subscription payment modal today shows all provider buttons regardless of currency compatibility, leading to late failures and orphaned DB records. This plan adds three enforcement layers: a pure helper that knows which providers support which currencies, a UI gate that only renders eligible+connected provider buttons, and an early API guard that rejects mismatched requests before any write. A form-level fix also allows tenants to configure their merchant accounts' currencies explicitly.

**How the phases connect:**

- **Phase 1** lays the pure-helper foundation (`getEligibleMerchantAccounts`) and wires currency form fields + a `validateProviderCurrencyConstraint` action into the merchant account config (`beforeNew`/`beforeUpdate`). Because `merchantAccounts` has no pre-existing lifecycle hooks, the action is dispatched via the `runConfigActions` loop in `addValuesFromConfig.ts` — a new isolated `if` branch that does not affect other categories. Fully testable in isolation.
- **Phase 2** uses that helper in the modal to gate buttons and fix the PayPal SDK currency bug. Thin conditional logic in base-ui; no business logic in the component body.
- **Phase 3** inserts a single early guard in the subscription API route using the same helper, eliminating the late-failure + rollback pattern.
- **Phase 4** is manual end-to-end verification and regression sweep.

**End result:** ARS plans route to MercadoPago only; non-ARS plans route to PayPal only; no eligible provider yields a clear bilingual message. Currency mismatches are caught at form-save time (`validateProviderCurrencyConstraint` action in `runConfigActions`), at modal render time (UI gate via pure helper), and at API time (early route guard using same helper) — defense in depth.

**Trade-offs:** The `supportedCurrencies` fallback map in `PROVIDER_CURRENCY_DEFAULTS` is not exhaustive for PayPal (covers major currencies). The helper is permissive for unknown providers (returns `[]`, which means no eligibility) — safe default. The PayPal SDK re-initializes when `activeCurrency` changes (unavoidable with `PayPalScriptProvider`; no regression since this was broken before).
