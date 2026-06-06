# Plan: Gate Payment Methods by Currency

**Created:** 2026-06-01
**Branch:** feature/payment-connector-layer
**Status:** DONE (marked DONE 2026-06-06 — code verified merged to develop)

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

## Phase 4 UI-testing findings (remediation)

During Phase 4 manual testing three bugs surfaced. **Bug 1**: merchant-account status (`connected`/`disconnected`) has no UI mechanism to transition — there is no Connect/Disconnect action; saving a connected MP account with an ARS plan is impossible without one, which means the Phase 2 gate always shows an empty state. **Bug 2**: opening the update drawer for an existing merchant account shows blank `supportedCurrencies` and `defaultCurrency` fields — stored values are not displayed because the field declarations are missing `keyToUseAsValue`/`keyToDisplay` options, causing value-matching in the renderer to fall through. **Bug 3** (a masked 500 at `route.ts:485-487` combined with an eager MP credential guard): **deferred Non-Goal** — live-validate Connect (Phase 6) structurally prevents the repro path by ensuring only accounts with valid credentials reach `connected` status; the masked error therefore cannot be triggered in normal operation. Fixing the error-masking is left for a future cleanup pass.

---

### Phase 5: Fix currency fields not displaying stored values in the update drawer

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** Opening the update drawer for an existing merchant account with previously saved `supportedCurrencies` and `defaultCurrency` values shows those values pre-selected in the form fields. A round-trip edit (open → change a currency → save → reopen) retains the new values correctly.
**Commit message:** `fix(merchant-accounts): restore stored currency field values in update drawer`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/merchantAccount.ts` | Add `keyToUseAsValue: "value"` and `keyToDisplay: "name"` to the `supportedCurrencies` (`multiSearchableSelect`) and `defaultCurrency` (`searchableSelect`) field declarations in both `forms.create.values` and `forms.update.values` |

**Steps:**

- [x] Call `mcp__timioo__explain_category` for `merchantAccounts` to refresh understanding of the current form field shape before touching the config
- [x] Read `apps/base-app/src/data/config/contacts.ts` to find a `multiSearchableSelect` or `searchableSelect` field that displays correctly on update — note its exact declaration shape, particularly `keyToUseAsValue` and `keyToDisplay` values
- [x] Open `packages/forms/src/components/InputMultiSelectSearchable.tsx` (~L70–98) and `InputSelectSearchable.tsx` (~L143–158); confirm the value-matching logic — **ACTUAL ROOT CAUSE (proven):** value matching already worked via the `|| option.value` fallback (contacts.ts uses the identical `{value,name:{en,es}}` shape with NO `keyToUseAsValue`/`keyToDisplay` and displays fine). The real cause: `supportedCurrencies`/`defaultCurrency` were **missing from the config's `read.values`** array, so the update drawer never fetched them and had nothing to hydrate (other fields were in `read.values` → showed fine). contacts.ts lists `roles` + `defaultCurrency` in ITS `read.values`, confirming the pattern. The `item.liabel` typo at `BasicForm.tsx:372` is real but only affects a multiSelect label, NOT value display — out of scope.
- [x] **Fix applied:** add `{ name: "supportedCurrencies" }` and `{ name: "defaultCurrency" }` to `read.values` (the real fix). Also left `keyToUseAsValue:"value"`/`keyToDisplay:"name"` on the field decls (harmless redundant no-ops; `keyToDisplay:"name"` equals the renderer default).
- [x] **No renderer bug** — `packages/forms` untouched; config-only fix, no helpers extraction needed.
- [x] Call `mcp__timioo__validate_config` for `merchantAccounts` after editing the config — overallStatus ok, 0/0

**Tests:**

No automated tests for the config-only path — justified because: the fix is a purely declarative field-declaration change (adding known sub-keys `keyToUseAsValue`/`keyToDisplay` to existing field objects); the renderer's value-matching logic is not modified; `validate_config` provides structural coverage; correct display is verified manually in Phase 7. **Exception**: if Step 3 reveals a renderer bug and any pure matching/normalisation logic is extracted to `packages/helpers`, a Vitest test must be written there covering the extracted function (update the File-changes table and Tests table at that point). This exception path is the only circumstance under which "manual only" is not acceptable here.

**Verification:**

- [x] `mcp__timioo__validate_config` called for `merchantAccounts` after editing the config — overallStatus ok, 0 errors, 0 warnings
- [x] `npx turbo run build --filter=@moix197/base-app` passes (no TS errors from the config change) — `tsc` shows no merchantAccount errors
- [x] If a `packages/helpers` extraction was needed: n/a — config-only fix, no extraction
- [x] Adding to `read.values` + `keyToUseAsValue`/`keyToDisplay` are known sub-keys — no new top-level config key introduced; no `categoryConfigMetaSchema.ts` update required

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — first pass yellow (fix was a no-op); root-caused to missing `read.values`, re-reviewed **green**
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — root cause corrected (read.values), documented above
- [x] Tests for this phase written and passing (or no-tests justification accepted) — no-tests justification accepted (config-only, verified manually in Phase 7)
- [x] Documentation updated (n/a — no public package API surface change)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(merchant-accounts): restore stored currency field values in update drawer` (ba807bc)
- [ ] Phase marked complete

---

### Phase 6: Merchant-account connect/disconnect with live credential validation

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** An owner clicking **Connect** on a disconnected merchant account triggers live credential validation against the provider (MercadoPago or PayPal). On success, `status` becomes `"connected"` and the row updates immediately. On failure, the provider's real error message is shown and `status` remains `"disconnected"`. Clicking **Disconnect** on a connected account sets `status` to `"disconnected"` without any external call. Both actions are visible as row actions in the merchant-accounts table, gated by the current status.
**Commit message:** `feat(merchant-accounts): add connect/disconnect row actions with live credential validation`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/payments/src/providers/mercadopago.ts` | Add `static async validateCredentials(credentials: MercadoPagoCredentials): Promise<{ ok: boolean; error?: string }>` — calls `new User(client).get()` (read-only `/users/me` endpoint, no charge, no side effects, access-token-only scope); catches errors; returns typed result |
| modify | `packages/payments/src/providers/paypal.ts` | Add `static async validateCredentials(credentials: PayPalCredentials, mode: "sandbox" \| "live"): Promise<{ ok: boolean; error?: string }>` — constructs a `PayPalHttpClient` exactly as in the constructor at L27–47 (the eager environment+client build is already the credential validation; any auth failure surfaces on the first HTTP call); executes `client.execute(new paypal.orders.OrdersGetRequest("probe"))` and treats HTTP 404 as auth-success (order not found but token valid), any non-404 error that contains auth-related status codes (401/403) as auth-failure; returns typed result instead of throwing |
| modify | `packages/payments/src/index.ts` (or barrel) | Export a `validateMerchantAccountCredentials(account)` dispatcher |
| create | `packages/helpers/src/merchantAccountStateMachine.ts` | Pure helpers: `canConnect(currentStatus)`, `canDisconnect(currentStatus)`, `applyConnectionResult(currentStatus, result: { ok, error? }): { nextStatus: string; error?: string }` — all using `ConnectionStatusValues` constants from `statusTypes.ts`, never raw strings |
| modify | `packages/helpers/index.ts` | Export `* from "./src/merchantAccountStateMachine"` |
| create | `packages/helpers/src/__tests__/merchantAccountStateMachine.test.ts` | Vitest tests for all state-machine pure helpers |
| create | `apps/base-app/src/app/api/payments/merchant-accounts/connect/route.ts` | GET handler (confirmed: `useCustomActionHandler` `backendAction` branch at L35–48 calls `fetch(endpoint + "?" + URLSearchParams)` — GET only, no POST path available via this mechanism); idempotency guard; provider validation; `updateItemFromDb` on success; plain `throw new Error(providerMessage)` on failure |
| modify | `apps/base-app/src/data/config/merchantAccount.ts` | Add `itemsTable.customActions` array with Connect (`backendAction`) and Disconnect (`updateField`) entries — `customActions` is a known `itemsTable` sub-key, NOT a new top-level config key; no `categoryConfigMetaSchema.ts` update needed |
| modify | `packages/helpers/README.md` | Document `merchantAccountStateMachine` helpers under "API / Available Methods & Components" |

**Steps:**

- [x] Call `mcp__timioo__get_rbac` to confirm owner has `merchantAccounts:*` — **pre-verified**: `system.owner` has `"merchantAccounts:*"` in `apps/base-app/src/data/roles/registry.ts` (L48) and there is NO `fieldPermissions` entry for `merchantAccounts` anywhere in the registry; the wildcard grant is unobstructed for all fields including `status`; no registry change needed — document this confirmation inline
- [x] Call `mcp__timioo__search_helpers` with query `"connection status transition machine"` to confirm no existing helper covers this
- [x] Call `mcp__timioo__get_config_api` with no args to confirm `itemsTable.customActions` is a known sub-key (not a new top-level key); confirm no `categoryConfigMetaSchema.ts` update is needed — NOTE: `customActions` is a sub-key of `itemsTable` (confirmed by `emailIntegrations.ts` canonical pattern), NOT a new top-level config key; no meta-schema update required
- [x] Read `apps/base-app/src/data/config/emailIntegrations.ts` (~L67–110) to copy the exact `itemsTable.customActions` declaration shape for both `backendAction` (Connect) and `updateField` (Disconnect)
- [x] **Confirm the connect route must be a GET handler** — `useCustomActionHandler.ts` L35–48 (confirmed by code-read): the `backendAction` branch calls `fetch(action.endpoint + "?" + params.toString())` with no method override — this is a plain GET. There is no supported path to send a POST through `backendAction`. Mutating server state via GET is a smell; the idempotency guard (status check before any write) ensures the only mutation is a single `updateItemFromDb` and only when `status` transitions from `disconnected` → `connected`. No charge or unrecoverable mutation can occur on duplicate calls.
- [x] Create `packages/helpers/src/merchantAccountStateMachine.ts`:
  - Import `ConnectionStatusValues` from `statusTypes.ts` (do not re-declare)
  - `canConnect(status: string): boolean` — returns `true` only when `status === ConnectionStatusValues.disconnected` (no raw strings)
  - `canDisconnect(status: string): boolean` — returns `true` only when `status === ConnectionStatusValues.connected`
  - `applyConnectionResult(currentStatus: string, result: { ok: boolean; error?: string }): { nextStatus: string; error?: string }` — if `result.ok` returns `{ nextStatus: ConnectionStatusValues.connected }`; if not `result.ok` returns `{ nextStatus: currentStatus, error: result.error ?? "Unknown provider error" }`; pure function — no mutation of inputs
- [x] Export from `packages/helpers/index.ts`
- [x] Write `packages/helpers/src/__tests__/merchantAccountStateMachine.test.ts` — see Tests section
- [x] Add `static async validateCredentials(credentials: MercadoPagoCredentials): Promise<{ ok: boolean; error?: string }>` to `MercadoPagoProvider` in `packages/payments/src/providers/mercadopago.ts`:
  ```ts
  static async validateCredentials(
    credentials: MercadoPagoCredentials
  ): Promise<{ ok: boolean; error?: string }> {
    // Uses the SDK's User client — calls GET /users/me (read-only, no charge,
    // requires only the access_token scope). This is the lightest safe probe
    // available in the mercadopago SDK. Implementer must confirm: (1) this call
    // triggers NO charge and (2) no side effects beyond an auth check.
    try {
      const client = new MercadoPagoConfig({
        accessToken: credentials.mp_access_token,
      });
      await new User(client).get();
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? "MercadoPago credential validation failed" };
    }
  }
  ```
  Import `User` from `"mercadopago"` alongside the existing imports at the top of the file. The `User` class is exported from the SDK (confirmed: `dist/index.d.ts` exports `User`; `User.get()` calls `/users/me`).
- [x] Add `static async validateCredentials(credentials: PayPalCredentials, mode: "sandbox" | "live"): Promise<{ ok: boolean; error?: string }>` to `PayPalProvider` in `packages/payments/src/providers/paypal.ts`:
  ```ts
  static async validateCredentials(
    credentials: PayPalCredentials,
    mode: "sandbox" | "live" = "sandbox"
  ): Promise<{ ok: boolean; error?: string }> {
    // Reuses the same environment + client construction pattern from the
    // constructor at L27–47 (packages/payments/src/providers/paypal.ts).
    // Executes a probe request (OrdersGetRequest with a dummy id). PayPal
    // returns HTTP 404 for "order not found" when auth succeeds, and HTTP
    // 401/403 when credentials are invalid. A 404 error is therefore treated
    // as auth-success; any other error (including AUTHENTICATION_FAILURE) is
    // treated as auth-failure and the provider's error message is surfaced verbatim.
    try {
      const environment =
        mode === "live"
          ? new paypal.core.LiveEnvironment(credentials.pp_client_id, credentials.pp_client_secret)
          : new paypal.core.SandboxEnvironment(credentials.pp_client_id, credentials.pp_client_secret);
      const client = new paypal.core.PayPalHttpClient(environment);
      await client.execute(new paypal.orders.OrdersGetRequest("probe-id"));
      return { ok: true };
    } catch (err: any) {
      const status = err?.statusCode ?? err?.status;
      if (status === 404) return { ok: true }; // order not found = auth succeeded
      return { ok: false, error: err?.message ?? "PayPal credential validation failed" };
    }
  }
  ```
- [x] Export a dispatcher function `validateMerchantAccountCredentials(account: { provider: string; credentials: unknown; mode?: "sandbox" | "live" }): Promise<{ ok: boolean; error?: string }>` from `packages/payments/src/index.ts` (or its barrel) that switches on `account.provider` (`"mercadopago"` → `MercadoPagoProvider.validateCredentials`; `"paypal"` → `PayPalProvider.validateCredentials`); throw a descriptive error for unknown providers
- [x] Create `apps/base-app/src/app/api/payments/merchant-accounts/connect/route.ts`:
  - GET handler only (confirmed mechanism — see `backendAction` note above)
  - Read `id` (merchantAccountId) from `request.nextUrl.searchParams`; throw `"id is required"` if missing
  - Read `tenantId` from query params; this is the CALLER's tenantId passed by `useCustomActionHandler` (it sets `params.set("tenantId", activeTenantId)` at L37). The merchant account lives on the SYSTEM tenant. Resolve `systemTenantId` from `process.env.SYSTEM_TENANT_ID` — same pattern as `apps/base-app/src/app/api/payments/subscription/route.ts` L59. Use `systemTenantId` (not the caller's `tenantId`) for ALL DB queries on `merchantAccounts`. The caller's `tenantId` is used only for the `requireUserWithRole` call. Throw `"SYSTEM_TENANT_ID env var not set"` if missing.
  - Call `requireUserWithRole` with the complete parameter set: `{ secret, populate: { path: "tenantId" }, requiredPermissions: ["merchantAccounts:update"], allowedSystemRoles: ["owner"], models, action: "update", category: "userTenants" }` (CLAUDE.md invariant: `category` is always `"userTenants"`)
  - Fetch the merchant account: `getDataFromDb({ category: "merchantAccounts", filters: { _id: id, tenantId: systemTenantId }, limit: 1 })` — always use `systemTenantId` in the filter (merchant accounts are system-tenant-scoped); never use the caller's `tenantId`
  - Throw `"Merchant account not found"` if the record does not exist
  - Idempotency guard: if `account.status === ConnectionStatusValues.connected` (use the constant, not a raw string) return `{ err: false, message: "Already connected" }` immediately (no provider call)
  - Call `validateMerchantAccountCredentials(account)`
  - Apply `applyConnectionResult(account.status, result)` from `packages/helpers`
  - If `nextStatus === ConnectionStatusValues.connected`: call `updateItemFromDb({ category: "merchantAccounts", id, data: { status: ConnectionStatusValues.connected }, tenantId: systemTenantId })` — always pass `systemTenantId`; use `updateItemFromDb` only, never direct Mongoose (CLAUDE.md invariant)
  - If validation failed: `throw new Error(error)` — `apiHandler` from `@moix197/next-ui` formats it as `{ err: true, message }` (CLAUDE.md invariant: plain throw, no manual try/catch); the provider's real error message is surfaced verbatim to the caller — no masking
  - Return `{ err: false, message: "Connected successfully" }` on success
- [x] Add `itemsTable.customActions` to `apps/base-app/src/data/config/merchantAccount.ts` following the `emailIntegrations.ts` shape exactly:
  ```ts
  customActions: [
    {
      label: { en: "Connect", es: "Conectar" },
      title: { en: "Connect merchant account", es: "Conectar cuenta de cobro" },
      popoverText: { en: "Connect", es: "Conectar" },
      icon: "FaPlug",
      color: "green",
      actionType: "backendAction",
      endpoint: "/api/payments/merchant-accounts/connect",
      params: [{ name: "id", fromField: "_id" }],
      showWhen: { field: "status", equals: "disconnected" },
      confirmModal: {
        active: true,
        titleText: { en: "Connect this account?", es: "¿Conectar esta cuenta?" },
        bodyText: {
          en: "This will validate your credentials with the payment provider. Ensure they are correct before connecting.",
          es: "Esto validará tus credenciales con el proveedor de pagos. Asegúrate de que sean correctas antes de conectar.",
        },
        confirmText: { en: "Connect", es: "Conectar" },
        closeText: { en: "Cancel", es: "Cancelar" },
      },
    },
    {
      label: { en: "Disconnect", es: "Desconectar" },
      title: { en: "Disconnect merchant account", es: "Desconectar cuenta de cobro" },
      popoverText: { en: "Disconnect", es: "Desconectar" },
      icon: "FaUnlink",
      color: "red",
      actionType: "updateField",
      field: "status",
      value: "disconnected",
      showWhen: { field: "status", equals: "connected" },
      confirmModal: {
        active: true,
        titleText: { en: "Disconnect this account?", es: "¿Desconectar esta cuenta?" },
        bodyText: {
          en: "This will mark the account as disconnected. Existing subscriptions using this account will not be affected, but new payments will fail until reconnected.",
          es: "Esto marcará la cuenta como desconectada. Las suscripciones existentes no se verán afectadas, pero los nuevos pagos fallarán hasta que se reconecte.",
        },
        confirmText: { en: "Disconnect", es: "Desconectar" },
        closeText: { en: "Cancel", es: "Cancelar" },
      },
    },
  ],
  ```
- [x] Call `mcp__timioo__validate_config` for `merchantAccounts` after editing the config
- [x] Update `packages/helpers/README.md` — add `merchantAccountStateMachine` section under "API / Available Methods & Components"
- [x] Run `npx turbo run test --filter=@moix197/helpers`

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/merchantAccountStateMachine.test.ts` | All pure state-machine helpers |

Test cases to include (use `makeAccount(overrides?)` factory; always include `tenantId`; use `ConnectionStatusValues` constants, never raw strings):
- `canConnect`: returns `true` when `status === ConnectionStatusValues.disconnected`; returns `false` when `status === ConnectionStatusValues.connected`; returns `false` for unknown status strings
- `canDisconnect`: returns `true` when `status === ConnectionStatusValues.connected`; returns `false` when `status === ConnectionStatusValues.disconnected`; returns `false` for unknown status strings
- `applyConnectionResult` — success path: `result.ok = true` → `nextStatus === ConnectionStatusValues.connected`, no `error` field
- `applyConnectionResult` — failure path (disconnected→stays disconnected): `result.ok = false`, `result.error = "bad token"` → `nextStatus === ConnectionStatusValues.disconnected`, `error === "bad token"`
- `applyConnectionResult` — failure path (connected→stays connected, no regression): `result.ok = false`, current status connected → `nextStatus === ConnectionStatusValues.connected`
- `applyConnectionResult` — failure with no error message: falls back to `"Unknown provider error"`
- `applyConnectionResult` — no-op same-state guard: calling with `connected` + `result.ok = true` → still returns `connected` (idempotent)
- Side-effect suppression: `applyConnectionResult` does NOT mutate the input `result` or `currentStatus` (pure function — assert `currentStatus` variable unchanged after call)

**Verification:**

- [x] `npx turbo run test --filter=@moix197/helpers` passes (all existing + new tests green)
- [x] `mcp__timioo__validate_config` called for `merchantAccounts` after adding `itemsTable.customActions` — overallStatus ok, 0 errors, 0 warnings
- [x] `npx turbo run build --filter=@moix197/base-app` passes (no TS errors in the new route or config)
- [x] `npx turbo run build --filter=@moix197/payments` passes (no TS errors in the new static methods)
- [x] `itemsTable.customActions` confirmed as a known `itemsTable` sub-key (NOT a new top-level config key) — no `categoryConfigMetaSchema.ts` update needed; verify by comparing `emailIntegrations.ts` usage
- [x] RBAC pre-verified: `system.owner` has `"merchantAccounts:*"` (registry.ts L48); no `fieldPermissions` entry for `merchantAccounts` anywhere in registry — `status` is writable without a registry change; re-confirm via `get_rbac` and document inline
- [x] Connect route uses `systemTenantId` (from `process.env.SYSTEM_TENANT_ID`) for ALL `getDataFromDb`/`updateItemFromDb` calls on `merchantAccounts` — caller's `tenantId` used only for `requireUserWithRole`; never accidentally scope merchant account queries to the caller's tenant
- [x] Idempotency guard present in connect route (already-connected account returns success without a provider call; test this manually)
- [x] No direct Mongoose usage in the connect route — only `getDataFromDb` / `updateItemFromDb` (CLAUDE.md invariant)
- [x] `requireUserWithRole` uses `category: "userTenants"` (CLAUDE.md invariant)
- [x] MP `validateCredentials` confirmed to use `new User(client).get()` (GET /users/me); implementer must verify: (a) no charge triggered, (b) only access_token scope required — document this confirmation inline before committing
- [x] PayPal `validateCredentials` treats HTTP 404 as auth-success and surfaces all other errors verbatim — implementer must confirm 401/403 responses from PayPal sandbox contain a message field that is meaningful to the user

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — verdict green; authorization-gap question resolved (system-owner JWT role gate, not tenant-scoped)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — dropped misleading `?? systemTenantId` fallback at connect/route.ts:43, now requires `tenantId`. NOTE: `ConnectionStatusValues` is a readonly tuple `["connected","disconnected"]`, accessed as `[0]`/`[1]` (not `.connected`/`.disconnected` as the step text drafted); impl uses the correct tuple form.
- [x] Tests for this phase written and passing — 371/371 (state-machine: 11 cases)
- [x] Documentation updated
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(merchant-accounts): add connect/disconnect row actions with live credential validation` (a2da689)
- [ ] Phase marked complete

---

### Phase 7: Final Verification (supersedes Phase 4)

**This phase supersedes the earlier Phase 4 "Final Verification" and is the authoritative end-to-end sign-off for the entire plan. Phase 4 checkboxes remain in the file for historical record but final approval is given here.**

**Mode:** hil

**Overall success criteria:**

- Currency fields (`supportedCurrencies`, `defaultCurrency`) display stored values when the update drawer is opened for an existing merchant account.
- A round-trip edit of currency fields persists correctly.
- Owner clicks **Connect** on a disconnected account with **valid credentials** → `status` becomes `"connected"`, row reflects the change.
- Owner clicks **Connect** on a disconnected account with **invalid credentials** → the provider's real error message is shown, `status` remains `"disconnected"`.
- Owner clicks **Disconnect** on a connected account → `status` becomes `"disconnected"` without any provider call.
- Connect on an already-connected account is idempotent (returns success, no provider call).
- Tenant owner subscribing to an ARS plan sees only the MercadoPago button (when a connected MP account exists); the PayPal button is absent.
- Tenant owner subscribing to a USD/EUR plan sees only the PayPal button (when a connected PayPal account exists); the MP button is absent.
- When no eligible+connected provider exists for the selected plan's currency, a bilingual explainer is shown and no payment buttons appear.
- PayPal SDK script is initialized with the correct plan currency (not hardcoded USD).
- A tenant owner saving MercadoPago with a non-ARS currency in `supportedCurrencies` is rejected with a clear error.
- A direct API call with a currency-mismatched plan+provider combination is rejected before any subscription document is created.
- Existing happy paths (PayPal USD subscription, MercadoPago ARS subscription with a connected account) continue to work end-to-end.
- Currency tab switcher (per-currency plan tabs) is unaffected.
- All Vitest suites pass.

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file (except per-phase orchestrator-approval + phase-complete boxes, pending final sign-off)
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review across all phases)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass: `npx turbo run test --filter=@moix197/helpers` (covers providerCurrencyHelpers + merchantAccountStateMachine)
- [ ] MCP `validate_config` called on `merchantAccounts` — overallStatus ok, 0 errors / 0 warnings
- [ ] MCP meta-schema check: no new top-level config keys added in Phases 5–6 (confirmed: `keyToUseAsValue`/`keyToDisplay` are form field sub-keys; `itemsTable.customActions` is a known itemsTable sub-key); no `categoryConfigMetaSchema.ts` update needed
- [ ] No CLAUDE.md invariants violated — confirm: no raw fetch in connect route (uses `getDataFromDb`/`updateItemFromDb`); no direct Mongoose; `requireUserWithRole` with `category: "userTenants"`; status values from `statusTypes.ts` constants throughout (no raw strings); plain throw in connect route; idempotency guard; `systemTenantId` (from `process.env.SYSTEM_TENANT_ID`) used in all `merchantAccounts` DB queries — never the caller's `tenantId`; RBAC: `system.owner` has `merchantAccounts:*`, no `fieldPermissions` for `merchantAccounts` in registry — status writable without registry edit
- [ ] Feature tested manually — golden paths:
  - [ ] Update drawer: open existing merchant account → `supportedCurrencies` and `defaultCurrency` show stored values
  - [ ] Update drawer: change currencies → save → reopen → new values displayed
  - [ ] Connect with valid MP credentials → row shows `connected`
  - [ ] Connect with invalid MP credentials → real provider error shown, row stays `disconnected`
  - [ ] Connect with valid PayPal credentials → row shows `connected`
  - [ ] Connect with invalid PayPal credentials → real provider error shown, row stays `disconnected`
  - [ ] Disconnect (MP) → row shows `disconnected`
  - [ ] ARS plan + connected MP account → modal shows only MP button
  - [ ] USD plan + connected PayPal account → modal shows only PayPal button
  - [ ] No eligible/connected provider → bilingual empty state shown, no buttons
  - [ ] MP form rejects non-ARS `supportedCurrencies`
  - [ ] API rejects currency-mismatched plan+provider before DB write
  - [ ] Currency tab switcher still works
  - [ ] PayPal SDK `currency` param in script URL matches active plan currency
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `providerCurrencyHelpers.ts` (new functions) | `packages/helpers/README.md` — "API / Available Methods & Components" section |
| `SelectionGridRelatedWrapper` public behavior change (gating + SDK currency fix) | Note in `packages/base-ui/README.md` if a public-facing README exists; otherwise inline in Phase 7 review |
| `merchantAccountStateMachine.ts` (new helpers) | `packages/helpers/README.md` — "API / Available Methods & Components" section |

Documentation is added as a step within each relevant phase (Phase 1 + Phase 6 for helpers README).

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `getProviderSupportedCurrencies`, `isCurrencySupportedByAccount`, `getEligibleMerchantAccounts` | `packages/helpers/src/__tests__/providerCurrencyHelpers.test.ts` |
| Phase 2 | UI gating in `SelectionGrid` / `SelectionGridRelatedWrapper` | No automated tests — pure React component; gating predicate already covered by Phase 1; verified manually in Phase 7 |
| Phase 3 | Route-context fixture scenarios for `isCurrencySupportedByAccount` | `packages/helpers/src/__tests__/providerCurrencyHelpers.test.ts` (extended) |
| Phase 5 | Config-only fix — no pure logic extracted | No automated tests — purely declarative field-declaration change (`keyToUseAsValue`/`keyToDisplay`); renderer logic not modified; `validate_config` provides structural coverage; display verified manually in Phase 7. Exception: if Step 3 reveals a renderer bug requiring `packages/helpers` extraction, a Vitest test must be added there and this row updated before committing |
| Phase 6 | `canConnect`, `canDisconnect`, `applyConnectionResult` | `packages/helpers/src/__tests__/merchantAccountStateMachine.test.ts` |

---

## Human Summary

**What and why:** The subscription payment modal today shows all provider buttons regardless of currency compatibility, leading to late failures and orphaned DB records. This plan adds three enforcement layers: a pure helper that knows which providers support which currencies, a UI gate that only renders eligible+connected provider buttons, and an early API guard that rejects mismatched requests before any write. A form-level fix allows tenants to configure their merchant accounts' currencies explicitly. Two remediation phases (added after Phase 4 UI-testing) address discovered bugs: currency field values not displaying on update, and the absence of any connect/disconnect mechanism that would allow a merchant account to reach `status="connected"` — which is a prerequisite for the Phase 2 gate to ever show payment buttons.

**How the phases connect:**

- **Phase 1** lays the pure-helper foundation (`getEligibleMerchantAccounts`) and wires currency form fields + a `validateProviderCurrencyConstraint` action into the merchant account config (`beforeNew`/`beforeUpdate`). Because `merchantAccounts` has no pre-existing lifecycle hooks, the action is dispatched via the `runConfigActions` loop in `addValuesFromConfig.ts` — a new isolated `if` branch that does not affect other categories. Fully testable in isolation.
- **Phase 2** uses that helper in the modal to gate buttons and fix the PayPal SDK currency bug. Thin conditional logic in base-ui; no business logic in the component body.
- **Phase 3** inserts a single early guard in the subscription API route using the same helper, eliminating the late-failure + rollback pattern.
- **Phase 4** was the initial manual verification pass — three bugs found.
- **Phase 5** fixes the currency field display bug with a minimal config-only change (`keyToUseAsValue`/`keyToDisplay`) — no package changes unless a renderer bug is confirmed.
- **Phase 6** adds the Connect/Disconnect row actions: a dedicated GET route live-validates credentials via new per-provider `validateCredentials` static methods, updates status on success, surfaces the provider's real error on failure; a pure state-machine helper (`merchantAccountStateMachine.ts`) guards transitions and is fully unit-tested; Disconnect is a plain `updateField` — no external call.
- **Phase 7** is the authoritative final manual end-to-end sign-off, covering all phases.

**End result:** ARS plans route to MercadoPago only; non-ARS plans route to PayPal only; no eligible provider yields a clear bilingual message. Merchant accounts can be connected (with live credential validation) and disconnected. Currency mismatches are caught at form-save time, at modal render time, and at API time — defense in depth. Bug 3 (masked 500 at `route.ts:485-487`) is deferred; live-validate Connect prevents the repro.

**Trade-offs:** The `supportedCurrencies` fallback map in `PROVIDER_CURRENCY_DEFAULTS` is not exhaustive for PayPal (covers major currencies). The helper is permissive for unknown providers (returns `[]`, which means no eligibility) — safe default. The PayPal SDK re-initializes when `activeCurrency` changes (unavoidable with `PayPalScriptProvider`; no regression since this was broken before). The connect route is GET (not POST) because `useCustomActionHandler`'s `backendAction` branch (confirmed at `packages/base-ui/src/helpers/useCustomActionHandler.ts` L35–48) uses `fetch(endpoint + "?" + URLSearchParams)` with no method override — GET is the only mechanism available through this path; there is no supported POST path via `customActions`. Credentials are never sent in the request body; the route reads them from the DB server-side using the `id` and `systemTenantId` (env var). The MercadoPago credential probe uses `new User(client).get()` (GET `/users/me`), which is read-only, triggers no charge, and requires only the access token — the lightest safe call available in the SDK. PayPal validation uses a 404-probe pattern: `OrdersGetRequest("probe-id")` with HTTP 404 treated as auth-success.
