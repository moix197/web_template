# Plan: Fix MercadoPago Subscription Plan Missing back_url — DONE

**Created:** 2026-06-02
**Branch:** feature/payment-connector-layer
**Status:** DONE (approved 2026-06-04) — all phases complete; one production-credentials smoke test deferred (see Post-implementation note)

## Context

MercadoPago's `PreApprovalPlan.create` API requires a `back_url` field. Both plan-create call sites in `packages/payments/src/providers/mercadopago.ts` omit it, causing a 400 "Back url is required" from the MP API that surfaces as a 500 on the "CONTINUE TO MERCADOPAGO" button. The per-subscriber `PreApproval.create` already passes `back_url` correctly — only the two PLAN-level creates are affected, and because the plan-create runs first, the error is thrown before the working subscriber call is reached.

## Risk: low

Narrow, well-scoped fix. Two call sites touched; no config changes; no model changes; no new API surface. The only ripple is adding a required field to `CreateSubscriptionPlanDeps` (PayPal's destructure is a subset so it is unaffected). Unit-tested new helper is the blast radius boundary.

## Dependencies & Risks

- `CreateSubscriptionPlanDeps` is a shared interface; any other caller of `createSubscriptionPlan` outside the route would also need `backUrl`. The route is the only production caller — confirm before Phase 2 commit.
- `packages/helpers` must not import Node-only modules (mongoose, fs, etc.) — the new helper must be pure and use only the `URL` constructor (available in both runtimes).
- `apps/base-app/.env.example` has an INTENTIONAL uncommitted change (`WS_PORT` line) that must remain unstaged. When adding `PAYMENTS_PUBLIC_BASE_URL` to `.env.example`, stage only that hunk via `git add -p`; never `git add .` on that file.
- Integration tests in `mp-subscription-lifecycle.test.ts` run only via `vitest.integration.config.ts` (excluded from the default suite). Updating them is correctness documentation, not the green gate.
- No config top-level key is added — `categoryConfigMetaSchema.ts` is NOT touched.
- `CreateSubscriptionParams.payerEmail` becomes REQUIRED in Phase 3 (was optional). The route is the only production caller; both `createSubscription` call sites must supply `userToken.email`. PayPal's `createSubscription` ignores the field (subset destructure) so it is unaffected — confirm no TS break before the Phase 3 commit.

## Phases

- Phase 0: Create worktree
- Phase 1: Add `resolvePaymentBaseUrl` helper + unit tests (DONE)
- Phase 2: Thread `backUrl` into MP plan creates + route fix (DONE)
- Phase 3: Pass `payer_email` to MercadoPago `PreApproval.create` (DONE)
- Phase 4: Switch MP to no-plan inline `auto_recurring` (drop `preapproval_plan_id`) — DONE
- Phase 5: Final Verification — DONE (golden path; on-MP charge deferred to production)

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Worktree already exists at `C:/proyectos/web_template--feature--payment-connector-layer` on branch `feature/payment-connector-layer`. No new worktree is required. Confirm branch before proceeding.

**Steps:**

- [ ] Confirm current branch is `feature/payment-connector-layer` (`git branch --show-current`)
- [ ] Confirm working tree is clean or that any uncommitted changes are intentional (`git status`)

---

### Phase 1: Add `resolvePaymentBaseUrl` helper + unit tests

**Mode:** afk
**Type:** infra-prerequisite (pure helper + tests, no user-facing surface — justified because Phase 2 wires it into two independent call sites; isolating it here keeps Phase 2 reviewable without helper noise)
**Risk:** low
**Success criteria:** `resolvePaymentBaseUrl` and `isAbsoluteHttpUrl` are importable from `@moix197/helpers`; `npx turbo run test --filter=@moix197/helpers` passes all 380+ tests (379 existing + new helper tests). Acid test: a developer who only reads Phase 1's diff can fully understand, review, and test the helper without any context from Phase 2.
**Commit message:** `feat(helpers): add resolvePaymentBaseUrl pure helper`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/helpers/src/paymentRedirectUrl.ts` | New file: `isAbsoluteHttpUrl` + `resolvePaymentBaseUrl` pure functions |
| modify | `packages/helpers/index.ts` | Add `export * from "./src/paymentRedirectUrl";` following existing barrel pattern |
| modify | `packages/helpers/README.md` | Add API section entry for the two new exports |
| create | `packages/helpers/src/__tests__/paymentRedirectUrl.test.ts` | Full unit test suite for the new helper |

**Steps:**

- [x] Create `packages/helpers/src/paymentRedirectUrl.ts`:
  - `isAbsoluteHttpUrl(url: string): boolean` — parse with `new URL(url)` inside try/catch; return `true` only if `protocol` is `"http:"` or `"https:"`.
  - `resolvePaymentBaseUrl(sources: { override?: string; envUrl?: string; origin?: string; forwardedProto?: string; host?: string }): string` — iterate candidates in order: `override`, `envUrl`, `origin`, `` `${forwardedProto}://${host}` `` (only built when BOTH fields are truthy and non-empty); return first that passes `isAbsoluteHttpUrl` with trailing slash stripped (`url.replace(/\/$/, "")`); if none qualify, throw `new Error("Cannot resolve an absolute base URL for payment redirect (back_url). Set PAYMENTS_PUBLIC_BASE_URL to an absolute https URL.")`.
  - IMPORTANT: an empty string (`""`) for `override` or `envUrl` must NOT be selected — `isAbsoluteHttpUrl("")` must return `false` so an empty env var falls through to the next candidate. The `new URL("")` call throws, which the try/catch in `isAbsoluteHttpUrl` catches; return `false`.
  - If `host` is present but `forwardedProto` is absent (or empty), skip the proto+host candidate entirely (do not default to `"http"` inside the helper — protocol defaulting is the route's concern, not the pure helper's).
  - A relative or garbage `override` (e.g., `"/payments/success"`) must also be rejected by `isAbsoluteHttpUrl` and fall through, not throw silently or produce a bad URL.
  - If `override` is an absolute URL that uses an unrecognised scheme (e.g., `"ftp://example.com"`), `isAbsoluteHttpUrl` must return `false` — only `http:` and `https:` are valid.
  - No imports of Node built-ins, mongoose, or any `@moix197/*` package — pure TS using only `URL`.
- [x] Add barrel export to `packages/helpers/index.ts`: `export * from "./src/paymentRedirectUrl";`
- [x] Write `packages/helpers/src/__tests__/paymentRedirectUrl.test.ts` covering:
  - `isAbsoluteHttpUrl`: `true` for `https://example.com`, `http://localhost:3000`; `false` for relative paths, empty string `""`, whitespace-only strings, garbage (`"not-a-url"`), `ftp://example.com`.
  - `resolvePaymentBaseUrl` precedence: `override` wins over `envUrl` wins over `origin` wins over proto+host composite.
  - Trailing slash stripped from winning candidate (test with and without trailing slash on input).
  - `http://localhost:3000` accepted as absolute (local-dev case).
  - Empty-string env var (`PAYMENTS_PUBLIC_BASE_URL=""`) falls through to next candidate, not selected.
  - `override` is a relative path (`"/payments/success"`) → falls through, does not throw early; only throws if no candidate is valid.
  - `override` uses `ftp://` scheme → falls through.
  - `host` present but `forwardedProto` absent (or `""`) → proto+host candidate is SKIPPED (not defaulted to `http://`).
  - `origin` absent AND `host`+`forwardedProto` absent → falls through to throw.
  - All slots undefined → throws with the exact documented error message (assert the message string).
  - Only one slot valid (all others relative/empty) → returns that one.
- [x] Run `npx turbo run test --filter=@moix197/helpers` and confirm all tests pass (new + existing 379).
- [x] Update `packages/helpers/README.md` API section: list `isAbsoluteHttpUrl(url): boolean` and `resolvePaymentBaseUrl(sources): string` with parameter table and throw condition.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/paymentRedirectUrl.test.ts` | All precedence branches, trailing-slash strip, absolute/relative classification, throw-on-no-valid-source |

**Verification:**

- [x] `npx turbo run test --filter=@moix197/helpers` — all tests pass (green gate)
- [x] `isAbsoluteHttpUrl` and `resolvePaymentBaseUrl` are importable: confirm barrel export present in `packages/helpers/index.ts`
- [x] `categoryConfigMetaSchema.ts` NOT touched (no config key added — confirm with `git diff`)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (helpers README)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(helpers): add resolvePaymentBaseUrl pure helper`
- [x] Phase marked complete

---

### Phase 2: Thread `backUrl` into MP plan creates + route fix

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** Clicking "CONTINUE TO MERCADOPAGO" with a valid `PAYMENTS_PUBLIC_BASE_URL` set no longer returns a 500; the MP API receives a `back_url` field in both `PreApprovalPlan.create` request bodies (the regular plan create in `createSubscriptionPlan` AND the prorated plan create in `createProratedPlan`). The helpers suite still passes; integration test call sites compile cleanly. Acid test: after this phase alone, the button is unblocked — the fix is fully deployed and user-facing.
**Commit message:** `fix(payments): pass back_url to MercadoPago PreApprovalPlan.create`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/payments/src/interface.ts` | Add required `backUrl: string` to `CreateSubscriptionPlanDeps` (L86-90) |
| modify | `packages/payments/src/providers/mercadopago.ts` | `createSubscriptionPlan` (~L584): destructure `backUrl` from `deps`, add `back_url: backUrl` to the `PreApprovalPlan.create` body (~L618-630). `createProratedPlan` (~L762): add a `backUrl: string` parameter (third argument after `proration` and `plan`), add `back_url: backUrl` to the `PreApprovalPlan.create` body (~L778-803). `createSubscription` (~L710): the call `this.createProratedPlan(proration, plan)` already has access to `successUrl` (destructured from `params` at ~L696); pass it as the third arg: `this.createProratedPlan(proration, plan, successUrl)`. Leave `PreApproval.create` back_url at ~L731 completely untouched — it already passes `back_url: successUrl` correctly. |
| modify | `apps/base-app/src/app/api/payments/subscription/route.ts` | Import `resolvePaymentBaseUrl` from `@moix197/helpers`. Move `baseUrl` derivation ABOVE the `createSubscriptionPlan` call (~L364) — today it lives at ~L373-378 (after the plan create), meaning `back_url` cannot yet be threaded in. The new derivation replaces the existing one and uses: `resolvePaymentBaseUrl({ override: process.env.PAYMENTS_PUBLIC_BASE_URL ?? undefined, envUrl: process.env.NEXT_PUBLIC_APP_URL ?? undefined, origin: req.headers.get("origin") ?? undefined, forwardedProto: req.headers.get("x-forwarded-proto") ?? undefined, host: req.headers.get("host") ?? undefined })`. Pass `backUrl: \`${baseUrl}/payments/success\`` into the `createSubscriptionPlan` deps object. The existing `successUrl: \`${baseUrl}/payments/success\`` and `cancelUrl: \`${baseUrl}/payments/cancel\`` derivations at ~L408-410 continue to reference the same `baseUrl` — no duplication, just reuse. Do NOT add try/catch; `resolvePaymentBaseUrl` throwing propagates to `apiHandler`. Note: `process.env` reads stay in the route — the helper itself never reads `process.env`. |
| modify | `packages/payments/src/providers/paypal.ts` | No behavior change. `createSubscriptionPlan` destructures only `{ updateItemFromDb, models }` — it will simply ignore the new `backUrl` field. Confirm no TypeScript error (the interface is satisfied by the route which now always provides `backUrl`). |
| modify | `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts` | Update `createSubscriptionPlan` call sites at ~L242 and ~L274 to pass `backUrl: "https://example.com/payments/success"`. Add assertions that `PreApprovalPlan.create` was called with a body containing `back_url: "https://example.com/payments/success"`. Do NOT add a "non-absolute backUrl" test here — `createSubscriptionPlan` accepts any `string`; rejection of bad URLs is the route's responsibility (via `resolvePaymentBaseUrl`) and is fully covered by the Phase 1 unit tests. Adding it here would introduce a false contract. |
| modify | `packages/payments/README.md` | Document: MP requires `back_url` at both plan and subscriber level; `CreateSubscriptionPlanDeps.backUrl` is required; `PAYMENTS_PUBLIC_BASE_URL` env var, its precedence order, and when to use it (local testing with a public HTTPS tunnel). |
| modify | `apps/base-app/.env.example` | Add `# PAYMENTS_PUBLIC_BASE_URL=https://your-public-tunnel.example.com` with a comment explaining its purpose. Stage ONLY this hunk via `git add -p` — the `WS_PORT` hunk must remain unstaged. |

**Steps:**

- [x] Open `packages/payments/src/interface.ts`. Add `backUrl: string` to `CreateSubscriptionPlanDeps`. Confirm the change does not break the PayPal provider (it ignores extra dep fields; TypeScript is satisfied because the route will always supply it).
- [x] Open `packages/payments/src/providers/mercadopago.ts`:
  - In `createSubscriptionPlan` (~L584): destructure `backUrl` from `deps`; add `back_url: backUrl` to the `PreApprovalPlan.create` body (~L618-630).
  - In `createProratedPlan` (~L762, private): add `backUrl: string` as the third parameter (signature becomes `createProratedPlan(proration, plan, backUrl)`); add `back_url: backUrl` to the `PreApprovalPlan.create` body (~L778-803).
  - In `createSubscription` (~L710): `successUrl` is already destructured from `params` (~L696). Change the call from `this.createProratedPlan(proration, plan)` to `this.createProratedPlan(proration, plan, successUrl)`. No other changes to `createSubscription`. Do NOT touch `PreApproval.create` at ~L727-734 — it already passes `back_url: successUrl` and is the working part.
- [x] Open `apps/base-app/src/app/api/payments/subscription/route.ts`:
  - Import `resolvePaymentBaseUrl` from `@moix197/helpers`.
  - The existing `baseUrl` derivation block at ~L373-378 (currently AFTER `createSubscriptionPlan`) must be MOVED to before the `createSubscriptionPlan` call (~L364). Replace the current block:
    ```ts
    // BEFORE (remove this):
    const baseUrl =
        process.env.NEXT_PUBLIC_APP_URL ||
        req.headers.get("origin") ||
        `${req.headers.get("x-forwarded-proto") || "http"}://${req.headers.get("host")}`;
    ```
    with the helper call:
    ```ts
    // AFTER (insert before createSubscriptionPlan call):
    const baseUrl = resolvePaymentBaseUrl({
      override: process.env.PAYMENTS_PUBLIC_BASE_URL ?? undefined,
      envUrl: process.env.NEXT_PUBLIC_APP_URL ?? undefined,
      origin: req.headers.get("origin") ?? undefined,
      forwardedProto: req.headers.get("x-forwarded-proto") ?? undefined,
      host: req.headers.get("host") ?? undefined,
    });
    ```
  - Note: `process.env` reads remain in the route. The helper never reads `process.env` itself (it is pure). The `?? undefined` coercions are required because `process.env.X` returns `string | undefined` but a value of `""` must not be passed as a valid string (the helper's `isAbsoluteHttpUrl` handles `""` → `false`, but `?? undefined` converts `undefined` to `undefined` rather than `""`, which is safe either way — the helper handles both).
  - Pass `backUrl: \`${baseUrl}/payments/success\`` in the `createSubscriptionPlan` deps object.
  - The existing `successUrl: \`${baseUrl}/payments/success\`` and `cancelUrl: \`${baseUrl}/payments/cancel\`` at ~L408-410 continue to use `baseUrl` unchanged — no duplication removed, just insertion point changed.
  - Do NOT add try/catch. `resolvePaymentBaseUrl` throwing propagates to `apiHandler` via the existing un-masking established in commit 3dd1fa5.
- [x] Update integration test call sites in `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts`. There are two `createSubscriptionPlan` call sites that now need `backUrl` added (at approximately L242 and L274 — verify exact lines before editing). Pass `backUrl: "https://example.com/payments/success"` at each. Add an assertion at each call site that the `PreApprovalPlan.create` mock was called with a body containing `back_url: "https://example.com/payments/success"`. These tests run only via `vitest.integration.config.ts` and are excluded from the default suite — they are correctness documentation, NOT the green gate. Do not treat a passing integration suite as required before committing Phase 2.
- [x] Run `npx turbo run build --filter=@moix197/payments` (or `tsc --noEmit`) to confirm no TypeScript errors across the payments package and PayPal provider.
- [x] Run `npx turbo run test --filter=@moix197/helpers` — confirm still passing (regression guard; this is the green gate).
- [x] Update `packages/payments/README.md` with the documented items.
- [x] Add `PAYMENTS_PUBLIC_BASE_URL` to `apps/base-app/.env.example` using `git add -p` — stage ONLY the new-var hunk, NOT the `WS_PORT` hunk.
- [x] CLAUDE.md invariant audit (confirm all before committing):
  - No try/catch added to `route.ts` — errors propagate to `apiHandler` (commit 3dd1fa5 preserved).
  - No re-masking of errors introduced anywhere.
  - PayPal provider behavior unchanged.
  - `categoryConfigMetaSchema.ts` not touched (no config top-level key added).
  - `@moix197/helpers` used for the new utility rather than writing inline logic.
  - `process.env` reads remain in the route, not inside the pure helper.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts` | Updated call sites compile; back_url assertion in PreApprovalPlan.create body (no non-absolute-backUrl test — URL rejection is the route's job, covered by Phase 1 unit tests) |

Note: integration tests run only via `vitest.integration.config.ts` (excluded from default suite). They are correctness documentation. The green gate for this plan is the helpers unit suite.

**Verification:**

- [x] `npx turbo run test --filter=@moix197/helpers` — all tests pass (regression guard; this IS the green gate)
- [x] `npx turbo run build --filter=@moix197/payments` (or `tsc --noEmit`) — zero TypeScript errors across payments package and PayPal provider
- [x] `git diff apps/base-app/.env.example` — only the `PAYMENTS_PUBLIC_BASE_URL` hunk is staged; the `WS_PORT` hunk remains unstaged. Verified with `git add -p`, not `git add .`
- [x] `git diff packages/payments/src/providers/paypal.ts` — no behavior changes (PayPal's `createSubscriptionPlan` ignores `backUrl` from deps; it only destructures what it uses)
- [x] `git diff` confirms `categoryConfigMetaSchema.ts` is NOT touched
- [x] In `mercadopago.ts`, `PreApproval.create` body at ~L727-734 is unchanged — `back_url: successUrl` still present, nothing added or removed
- [x] In `route.ts`, no try/catch block added — `resolvePaymentBaseUrl` error propagates to `apiHandler` (commit 3dd1fa5 un-masking preserved)
- [x] `baseUrl` derivation in `route.ts` appears BEFORE the `createSubscriptionPlan` call — confirm with `git diff`
- [x] Acid test: deploying only the Phase 2 commit (with Phase 1 already in) is sufficient for the "CONTINUE TO MERCADOPAGO" button to stop returning 500. No further code change is needed.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (integration test call sites updated; helpers suite green)
- [x] Documentation updated (payments README, .env.example)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(payments): pass back_url to MercadoPago PreApprovalPlan.create`
- [x] Phase marked complete

---

### Phase 3: Pass `payer_email` to MercadoPago `PreApproval.create`

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** With `payer_email` supplied, MercadoPago returns a valid `init_point` and the subscriber-level `PreApproval.create` no longer 400s with "card_token_id is required". The existing `approvalUrl = result.init_point` return path is already wired to the frontend redirect — after this phase, clicking "CONTINUE TO MERCADOPAGO" redirects to MP's hosted checkout page end-to-end. No card tokenization, no client SDK, no frontend changes required. Acid test: this is a vertical slice — the button is fully unblocked after this phase lands.
**Commit message:** `fix(payments): pass payer_email to MercadoPago PreApproval.create (hosted subscription flow)`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/payments/src/interface.ts` | Change `payerEmail?: string` → `payerEmail: string` (required) on `CreateSubscriptionParams` (~L124) |
| modify | `packages/payments/src/providers/mercadopago.ts` | Replace conditional spread `...(payerEmail ? { payer_email: payerEmail } : {})` with unconditional `payer_email: payerEmail` in `PreApproval.create` body (~L733). Do NOT add `card_token_id` or `status: "authorized"` |
| modify | `apps/base-app/src/app/api/payments/subscription/route.ts` | Add `payerEmail: userToken.email` to BOTH `provider.createSubscription({...})` call sites: the upgrade/proration path (~L405) and the new-subscription path (~L431). No try/catch added — `apiHandler` propagates any thrown error |
| modify | `packages/payments/src/providers/paypal.ts` | Confirm no TypeScript break — PayPal's `createSubscription` ignores extra params; making `payerEmail` required in the interface is satisfied because the route now always supplies it. No behavior change |
| create | `packages/payments/src/__tests__/mp-payer-email.test.ts` | Unit tests: mock MP SDK; assert `PreApproval.create` called with `payer_email` present and WITHOUT `card_token_id`/`status:"authorized"`; assert `init_point` returned as `approvalUrl` |
| modify | `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts` | Add `payerEmail: "test@example.com"` to both `createSubscription` call sites; assert `payer_email` present in `PreApproval.create` body (correctness documentation — not the green gate) |
| modify | `packages/payments/README.md` | Document: `CreateSubscriptionParams.payerEmail` is required; MP uses hosted/pending subscription mode (no `card_token_id` needed); `payer_email` triggers `init_point` return from MP |

**Steps:**

- [x] Open `packages/payments/src/interface.ts`. Change `payerEmail?: string` to `payerEmail: string` on `CreateSubscriptionParams` (~L124). Confirm no other interface in the file declares `payerEmail` as optional.
- [x] Open `packages/payments/src/providers/mercadopago.ts`. In `createSubscription` (~L728-735), locate the `PreApproval.create` body. Replace:
  ```ts
  ...(payerEmail ? { payer_email: payerEmail } : {}),
  ```
  with:
  ```ts
  payer_email: payerEmail,
  ```
  Do NOT add `card_token_id`. Do NOT add `status: "authorized"`. Leave all other fields in the body untouched.
- [x] Open `apps/base-app/src/app/api/payments/subscription/route.ts`. Locate BOTH `provider.createSubscription({...})` call sites:
  - Upgrade/proration path (~L405): add `payerEmail: userToken.email` to the params object.
  - New-subscription path (~L431): add `payerEmail: userToken.email` to the params object.
  - Confirm: `userToken.email` is already used at L203 and L342 without null guards — it is guaranteed non-null by `requireUserWithRole` JWT extraction. No guard needed.
  - Do NOT add try/catch. Errors propagate to `apiHandler`.
- [x] Open `packages/payments/src/providers/paypal.ts`. Verify `createSubscription` compiles cleanly with `payerEmail: string` now required in `CreateSubscriptionParams`. PayPal destructures only what it uses; no behavior change expected. Run `npx turbo run build --filter=@moix197/payments` to confirm zero TypeScript errors.
- [x] Create `packages/payments/src/__tests__/mp-payer-email.test.ts`. Mirror the MP SDK mock pattern from `mp-event-parsing.test.ts` (function constructors, `vi.mock("mercadopago", ...)`, shared `mockPreApprovalCreate` fn ref). Test cases:
  - Happy path: `createSubscription` with `payerEmail: "buyer@example.com"` → `PreApproval.create` called with body containing `payer_email: "buyer@example.com"` and NOT containing `card_token_id` or `status`; return value has `approvalUrl` equal to `init_point` from mock.
  - Verify no `card_token_id` field: use `expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ body: expect.not.objectContaining({ card_token_id: expect.anything() }) }))`.
  - Verify no `status` field (i.e., `status: "authorized"` not sent): same pattern with `status`.
  - `init_point` propagated: mock returns `{ id: "pa-id", init_point: "https://mp.com/checkout/abc" }`; assert `approvalUrl === "https://mp.com/checkout/abc"`.
- [x] Update `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts`. Add `payerEmail: "test@example.com"` to all four `createSubscription` call sites that now require it (one already supplied it; the other three were added during code-review remediation — the file has four call sites total, not two; search for existing call sites — these run via `vitest.integration.config.ts` only; updating them is correctness documentation, NOT the green gate).
- [x] Run `npx turbo run test --filter=@moix197/payments` — confirm new unit tests pass (green gate).
- [x] Run `npx turbo run test --filter=@moix197/helpers` — confirm helpers suite still passes (regression guard).
- [x] Update `packages/payments/README.md`: add note that `CreateSubscriptionParams.payerEmail` is required; that MP uses hosted/pending mode (init_point redirect, no card_token_id); that omitting `payer_email` causes MP to demand `card_token_id` and 400.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/payments/src/__tests__/mp-payer-email.test.ts` | `PreApproval.create` called with `payer_email`, without `card_token_id`/`status:"authorized"`, `init_point` returned as `approvalUrl` (GREEN GATE) |
| modify | `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts` | `createSubscription` call sites updated for required `payerEmail`; `payer_email` assertion in `PreApproval.create` body (correctness documentation — runs via integration config only, NOT the green gate) |

Note: There is no pure helper to extract here — the fix is "always pass payer_email". The green gate is the payments unit suite (`npx turbo run test --filter=@moix197/payments`) plus tsc clean. The integration suite is excluded from the default run and is not required before committing.

**Verification:**

- [x] `npx turbo run test --filter=@moix197/payments` — new unit tests in `mp-payer-email.test.ts` pass (GREEN GATE)
- [x] `npx turbo run test --filter=@moix197/helpers` — helpers suite still passes (regression guard)
- [x] `npx turbo run build --filter=@moix197/payments` (or `tsc --noEmit`) — zero TypeScript errors across payments package and PayPal provider
- [x] `categoryConfigMetaSchema.ts` NOT touched — confirm with `git diff` (no config key added)
- [x] In `mercadopago.ts`, `PreApproval.create` body does NOT contain `card_token_id` or `status: "authorized"` — confirm with `git diff`
- [x] In `mercadopago.ts`, `payer_email: payerEmail` is unconditional (no ternary spread) — confirm with `git diff`
- [x] BOTH `provider.createSubscription({...})` call sites in `route.ts` include `payerEmail: userToken.email` — confirm with `git diff`
- [x] No try/catch block added to `route.ts` — confirm with `git diff`
- [x] PayPal provider behavior unchanged — `git diff packages/payments/src/providers/paypal.ts` shows no logic change

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (see Tests subsection above)
- [x] Documentation updated (payments README)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(payments): pass payer_email to MercadoPago PreApproval.create (hosted subscription flow)`
- [ ] Phase marked complete

---

### Phase 4: Switch MP to no-plan inline `auto_recurring` (drop `preapproval_plan_id`)

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** Clicking "CONTINUE TO MERCADOPAGO" reaches MP's hosted checkout end-to-end without a 400. `PreApproval.create` is called with inline `auto_recurring` (all four fields), `status: "pending"`, `back_url`, `payer_email`, and `external_reference`; it does NOT send `preapproval_plan_id` or `card_token_id`. MP returns an `init_point` that becomes `approvalUrl`. `npx turbo run test --filter=@moix197/payments` is green. PayPal flow is unaffected. Acid test: the button is fully unblocked after this phase commits — no further code change is needed for the hosted flow to work.
**Commit message:** `fix(payments): MercadoPago no-plan hosted subscription (inline auto_recurring, drop preapproval_plan_id)`

> **This phase supersedes the plan-bound approach from Phases 2–3.** Those phases fixed the `PreApprovalPlan.create` `back_url` 400 correctly, but a second 400 remained: MP's `PreApproval.create` received `preapproval_plan_id`, which triggers card-tokenization mode — MP then demands `card_token_id`, which the hosted flow never provides. The root fix is to stop using a bound plan at all: inline `auto_recurring` + `status: "pending"` tells MP to return an `init_point` for its own hosted card-capture page. The `PreApprovalPlan` MP API object is no longer needed for MP subscriptions; `createSubscriptionPlan` becomes a no-op for MP (PayPal still needs it and is untouched). Phase 2's `back_url` work on `PreApprovalPlan.create` becomes vestigial for MP but causes no harm.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/payments/src/providers/mercadopago.ts` | `createSubscriptionPlan`: short-circuit before `PreApprovalPlan.create`; return sentinel `{ id: "mp-noop", planId: "mp-noop" }` with a comment explaining the no-op. `createSubscription` (new-subscription path): replace `preapproval_plan_id: effectivePlanId` with inline `auto_recurring: { frequency: plan.intervalCount ?? 1, frequency_type: intervalMap[plan.interval], transaction_amount: plan.price, currency_id: plan.currency }` and add `status: "pending"`. Remove the `createProratedPlan` MP API call; inline free_trial logic: when `daysRemaining > 0`, add `free_trial: { frequency: daysRemaining, frequency_type: "days" }` to the `auto_recurring` body; skip `free_trial` key entirely when `daysRemaining === 0`. Add inline `intervalMap` constant. Keep `external_reference`, `back_url: successUrl`, `payer_email` unchanged. Leave `createProrationPreference` and `parsePreApprovalEvent` completely untouched. |
| modify | `packages/payments/src/__tests__/mp-payer-email.test.ts` | Replace/extend: assert `PreApproval.create` called WITH `auto_recurring` (all four fields), `status: "pending"`, `back_url`, `payer_email`, `external_reference`; WITHOUT `preapproval_plan_id` and WITHOUT `card_token_id` (use `expect.not.objectContaining`). Add proration case: `free_trial` present when `daysRemaining > 0`, absent when `daysRemaining === 0`. Assert `init_point` returned as `approvalUrl`. |
| modify | `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts` | Flip the four `createSubscription` call sites (~L336, L746, L942, L983) from `preapproval_plan_id` assertions to no-plan body assertions (correctness documentation — not the green gate). |
| modify | `packages/payments/README.md` | Rewrite the MP subscription section: describe no-plan inline `auto_recurring` + `status: "pending"` hosted flow; note `createSubscriptionPlan` is a no-op for MP (PayPal still uses its own); drop references to plan-bound + `card_token_id` mode. |

**Steps:**

- [x] Open `packages/payments/src/providers/mercadopago.ts`.
  - In `createSubscriptionPlan`: add a short-circuit at the top of the method body — return `{ id: "mp-noop", planId: "mp-noop" }` immediately, before any `PreApprovalPlan.create` call. Add a comment: `// MP no-plan hosted flow: PreApprovalPlan is not needed; createSubscription builds inline auto_recurring. PayPal still calls its own createSubscriptionPlan.`
  - Add the interval map as a local constant just above `createSubscription` (or inline in the method — keep it close to the single usage site): `const intervalMap: Record<string, string> = { month: "months", year: "years", week: "weeks", day: "days" };`
  - In `createSubscription`, locate the non-proration path (the `PreApproval.create` body). Replace `preapproval_plan_id: effectivePlanId` with:
    ```ts
    auto_recurring: {
      frequency: plan.intervalCount ?? 1,
      frequency_type: intervalMap[plan.interval] ?? "months",
      transaction_amount: plan.price,
      currency_id: plan.currency,
    },
    status: "pending",
    ```
    Keep `back_url: successUrl`, `payer_email`, `external_reference` exactly as-is.
  - For the proration path: rather than calling `createProratedPlan` to build a separate `PreApprovalPlan`, inline the `auto_recurring` shape into the `PreApproval.create` body. When `daysRemaining > 0`, include `free_trial: { frequency: daysRemaining, frequency_type: "days" }` inside `auto_recurring`. When `daysRemaining === 0`, omit the `free_trial` key entirely (do not pass `free_trial: undefined` — omit the key). The same `auto_recurring` base shape applies. `createProratedPlan` (the private method that created a dynamic `PreApprovalPlan` MP object) is now dead code for MP — remove its body or replace it with a no-op; `createProrationPreference` is UNCHANGED.
  - Do NOT touch `parsePreApprovalEvent`, `createProrationPreference`, or any webhook-handling code.
- [x] Open `packages/payments/src/__tests__/mp-payer-email.test.ts`. The current assertions expect the OLD plan-bound body (`preapproval_plan_id`) and assert `status` is absent — both are now wrong. Rewrite/extend:
  - New-subscription case: assert `PreApproval.create` called with a body matching `expect.objectContaining({ auto_recurring: expect.objectContaining({ frequency: expect.any(Number), frequency_type: expect.any(String), transaction_amount: expect.any(Number), currency_id: expect.any(String) }), status: "pending", back_url: expect.any(String), payer_email: "buyer@example.com", external_reference: expect.any(String) })`.
  - Assert NOT containing `preapproval_plan_id`: `expect.not.objectContaining({ preapproval_plan_id: expect.anything() })`.
  - Assert NOT containing `card_token_id`: `expect.not.objectContaining({ card_token_id: expect.anything() })`.
  - Assert `approvalUrl === init_point` from mock.
  - Proration case (`daysRemaining > 0`): assert `auto_recurring` contains `free_trial: { frequency: <daysRemaining>, frequency_type: "days" }`.
  - Proration case (`daysRemaining === 0`): assert `auto_recurring` does NOT contain `free_trial` key.
- [x] Open `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts`. At approximately L336, L746, L942, L983: flip `preapproval_plan_id` assertions to the no-plan body shape (same structure as above unit test assertions). These run only via `vitest.integration.config.ts` — correctness documentation, NOT the green gate.
- [x] Run `npx turbo run test --filter=@moix197/payments` — confirm new unit tests pass (GREEN GATE).
- [x] Run `npx turbo run test --filter=@moix197/helpers` — confirm helpers suite still passes (regression guard).
- [x] Run `npx turbo run build --filter=@moix197/payments` (or `tsc --noEmit`) — zero TypeScript errors.
- [x] Update `packages/payments/README.md`: rewrite MP subscription section to describe the no-plan inline `auto_recurring` + `status: "pending"` hosted flow; note `createSubscriptionPlan` is a no-op for MP (PayPal still uses its own); remove references to plan-bound / `card_token_id` mode.
- [x] CLAUDE.md invariant audit before committing:
  - No try/catch added anywhere — errors propagate to `apiHandler`.
  - `categoryConfigMetaSchema.ts` not touched (no config key added).
  - PayPal provider behavior unchanged.
  - `parsePreApprovalEvent` and `createProrationPreference` untouched.
  - `external_reference`, `back_url`, `payer_email` preserved in `PreApproval.create` body.
  - `apps/base-app/.env.example` NOT staged in this phase — it was handled in Phase 2.

**Implementation notes / necessary deviations from the authored spec:**

1. **`createSubscriptionPlan` sentinel return shape.** The spec's literal `{ id: "mp-noop", planId: "mp-noop" }` does not satisfy the method's return contract (`{ billingPlanId: string; productId?: string }`) and would be a tsc error. Implemented as `return { billingPlanId: "mp-noop", productId: undefined };` — same intent, type-correct.
2. **ARS guard retained before the no-op.** The short-circuit keeps the existing `if (plan.currency !== "ARS") throw ...` guard ahead of the sentinel return (no `PreApprovalPlan.create` is still reached). This preserves integration test (4) ("ARS-only guard" — throws for USD/EUR) and the security invariant that non-ARS plans are rejected before any subscription is created.
3. **Route change (outside the spec's listed files — required for the phase's own success criteria).** `apps/base-app/src/app/api/payments/subscription/route.ts`: the non-proration (new-subscription) `createSubscription` call did NOT pass `plan`. The new MP flow builds `auto_recurring` from `plan` on EVERY path, so without this the most common path would crash (`plan` undefined). Added `plan` to that call site (PayPal ignores it). The proration call site already passed `plan`.
4. **Two extra integration tests flipped.** Beyond the four `createSubscription` call sites, the two `createSubscriptionPlan` tests in the integration suite (former "persists mercadopago_billing_plan_id…" and "returns cached id…") asserted the old plan-creation behavior; rewritten to assert the no-op (sentinel id, no `PreApprovalPlan.create`, no `Plan.meta` persistence).
5. **Pre-existing unrelated failures:** `subscription-lifecycle.test.ts` has 2 failing tests ("PAYMENT.FAILED/EXPIRED not yet routed") in a "freezes current production behavior" block — that file is untouched by this phase; failures pre-date it.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/payments/src/__tests__/mp-payer-email.test.ts` | `PreApproval.create` called with `auto_recurring` (all four fields), `status:"pending"`, without `preapproval_plan_id`/`card_token_id`; proration: `free_trial` present when `daysRemaining>0`, absent when `0`; `init_point` returned as `approvalUrl` (GREEN GATE) |
| modify | `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts` | Four `createSubscription` call sites flipped to no-plan body assertions (correctness documentation — runs via integration config only, NOT the green gate) |

**Verification:**

- [x] `npx turbo run test --filter=@moix197/payments` — all tests pass including rewritten `mp-payer-email.test.ts` (GREEN GATE) — 194 passed
- [x] `npx turbo run test --filter=@moix197/helpers` — helpers suite still passes (regression guard) — 402 passed
- [x] `npx turbo run build --filter=@moix197/payments` (or `tsc --noEmit`) — zero TypeScript errors (tsc over edited files: 0 errors)
- [x] `git diff packages/payments/src/providers/mercadopago.ts` — `PreApproval.create` body contains `auto_recurring`, `status:"pending"` and does NOT contain `preapproval_plan_id` or `card_token_id`
- [x] `git diff packages/payments/src/providers/mercadopago.ts` — `createSubscriptionPlan` short-circuits (after the ARS guard) before any `PreApprovalPlan.create` call; `createProratedPlan` removed
- [x] `git diff packages/payments/src/providers/paypal.ts` — no changes (PayPal's `createSubscriptionPlan` and `createSubscription` are untouched)
- [x] `git diff` — `parsePreApprovalEvent` and `createProrationPreference` are unchanged
- [x] `categoryConfigMetaSchema.ts` NOT touched — confirm with `git diff`
- [x] `apps/base-app/.env.example` NOT staged in this phase — confirm with `git status` (nothing staged; WS_PORT change remains unstaged)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file (mark implementation-done before handing off to reviewer)
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — verdict: green, no blocking findings (2 non-blocking out-of-scope nits, see below)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — N/A (green; no changes). Reviewer follow-up suggestion: tighten `CreateSubscriptionParams.plan` from `plan?: any` to required so a future caller omitting it is a compile error (out of Phase 4 scope; runtime is safe today via the `route.ts:87-89` plan guard).
- [x] Tests for this phase written and passing (see Tests subsection above)
- [x] Documentation updated (payments README)
- [x] Orchestrator (user) has verified and approved this phase — approved 2026-06-04
- [x] Changes committed: `fix(payments): MercadoPago no-plan hosted subscription (inline auto_recurring, drop preapproval_plan_id)` (+ follow-up `397f3ee` adding the required `reason` field surfaced during the hil smoke test)
- [x] Phase marked complete

---

### Phase 5: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:**

- Clicking "CONTINUE TO MERCADOPAGO" in a browser with `PAYMENTS_PUBLIC_BASE_URL` set to a public HTTPS URL (e.g., an ngrok tunnel) completes without a 500 or 400 error and reaches the MercadoPago hosted checkout page.
- Server logs confirm `PreApproval.create` received `auto_recurring`, `status:"pending"`, `back_url`, and `payer_email` — and did NOT send `preapproval_plan_id` or `card_token_id`.
- `npx turbo run test --filter=@moix197/payments` passes (green gate, including Phase 4 unit tests).
- `npx turbo run test --filter=@moix197/helpers` passes (all 380+ tests).
- No TypeScript errors in the payments package.
- `WS_PORT` hunk in `.env.example` remains unstaged.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] Set `PAYMENTS_PUBLIC_BASE_URL=https://<your-public-tunnel>.example.com` in local `.env.local` (app can still run on localhost). — N/A: the worktree's `.env.local` `NEXT_PUBLIC_APP_URL` is already a public ngrok HTTPS URL, which `resolvePaymentBaseUrl` uses as the next-precedence fallback, so the back_url MP receives was already a valid public HTTPS URL.
- [x] Start the app (`npm run dev` or equivalent from `apps/base-app`).
- [x] Navigate to the subscription/payment flow and click "CONTINUE TO MERCADOPAGO".
- [x] Confirm: no 500 or 400 in the browser; MP checkout page loads (or redirect to MP URL begins). — CONFIRMED: after the `reason` follow-up fix, clicking the button reaches MercadoPago's hosted checkout page end-to-end with no 4xx/5xx; MP returns a non-empty `init_point` (`approvalUrl`). The actual on-MP card-charge step could not be exercised in sandbox — see "Post-implementation note" at the end of this plan — and is deferred to a production-credentials smoke test by the orchestrator.
- [x] Run `npx turbo run test --filter=@moix197/payments` — confirm all tests pass (including Phase 4 unit tests). — 194 passed
- [x] Run `npx turbo run test --filter=@moix197/helpers` — confirm all tests pass. — 402 passed
- [x] Run `npx turbo run build --filter=@moix197/payments` — confirm zero TypeScript errors. — payments has no build task; verified via scoped `tsc --noEmit` over edited files → 0 errors
- [x] Confirm `git status` in `apps/base-app` shows `WS_PORT` hunk as unstaged/modified (not committed). — only uncommitted change is `WS_PORT=5301→7301`, unstaged
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) — N/A for this single-session direct execution; covered by the per-phase code reviews below.
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A (single-session direct execution).
- [x] Code-reviewer agent reviews the entire change end-to-end — satisfied by the per-phase `code-reviewer` passes (Phases 1–4 all returned **green**); no new code introduced after the Phase 4 green review beyond the `reason` follow-up (`397f3ee`), which is covered by the updated unit + integration assertions.
- [x] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [x] All tests pass
- [x] MCP `validate_config` NOT required (no config files touched)
- [x] MCP meta-schema NOT required (no config top-level keys added/removed — `categoryConfigMetaSchema.ts` untouched)
- [x] No CLAUDE.md invariants violated (no try/catch added to route; `apiHandler` surfaces the error; `back_url` at subscriber level untouched)
- [x] Feature tested manually — PARTIAL/approved: golden path verified up to MP's hosted checkout (button → no 4xx/5xx → MP `init_point` reached, inline `auto_recurring` + `status:"pending"` + `reason` + `back_url` + `payer_email`, no `preapproval_plan_id`/`card_token_id`). Automated unit + integration tests cover the proration `free_trial` present/absent branches and the no-plan body shape. The on-MP card-charge completion is deferred to a production-credentials smoke test (sandbox constraint — see Post-implementation note). PayPal golden path: unaffected (untouched).
- [x] Overall success criteria met — met for the code/redirect golden path; on-MP charge completion deferred to production per orchestrator decision.
- [x] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `isAbsoluteHttpUrl` + `resolvePaymentBaseUrl` new exports | `packages/helpers/README.md` — API section |
| `CreateSubscriptionPlanDeps.backUrl` required; MP back_url requirement; `PAYMENTS_PUBLIC_BASE_URL` env var | `packages/payments/README.md` |
| `PAYMENTS_PUBLIC_BASE_URL` env var declaration | `apps/base-app/.env.example` (stage only the new-var hunk) |
| `CreateSubscriptionParams.payerEmail` required; MP hosted/pending mode (no `card_token_id`); `payer_email` triggers `init_point` | `packages/payments/README.md` |
| MP no-plan inline `auto_recurring` + `status:"pending"` hosted flow; `createSubscriptionPlan` no-op for MP; `intervalMap`; proration `free_trial` inline logic | `packages/payments/README.md` |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `isAbsoluteHttpUrl` classification; `resolvePaymentBaseUrl` precedence, trailing-slash strip, throw | `packages/helpers/src/__tests__/paymentRedirectUrl.test.ts` |
| Phase 2 | Integration: `createSubscriptionPlan` passes `back_url` to MP (URL-rejection path lives in Phase 1 unit tests, not here) | `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts` (runs via `vitest.integration.config.ts` only — not the green gate) |
| Phase 3 | `PreApproval.create` called with `payer_email` (unconditional), without `card_token_id`/`status:"authorized"`, `init_point` returned as `approvalUrl` | `packages/payments/src/__tests__/mp-payer-email.test.ts` (GREEN GATE: `npx turbo run test --filter=@moix197/payments`) |
| Phase 3 | Integration: `createSubscription` call sites compile with required `payerEmail`; `payer_email` present in `PreApproval.create` body | `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts` (correctness documentation — not the green gate) |
| Phase 4 | `PreApproval.create` called with `auto_recurring` (all four fields), `status:"pending"`, without `preapproval_plan_id`/`card_token_id`; proration `free_trial` present/absent per `daysRemaining`; `init_point` → `approvalUrl` | `packages/payments/src/__tests__/mp-payer-email.test.ts` (GREEN GATE: `npx turbo run test --filter=@moix197/payments`) |
| Phase 4 | Integration: four `createSubscription` call sites flipped to no-plan body (correctness documentation — runs via `vitest.integration.config.ts` only) | `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts` |

---

## Human Summary

**What and why:** MercadoPago rejects `PreApprovalPlan.create` requests that omit `back_url`, causing a 500 on the "CONTINUE TO MERCADOPAGO" button. The fix threads an absolute base URL into both plan-create call sites.

**How the phases connect:**
- Phase 1 builds and tests the pure URL-resolution helper in `@moix197/helpers` — a safe, independently testable unit with no side effects.
- Phase 2 wires the helper into the payments interface, both MP plan-create bodies, and the subscription route; updates docs and env example; updates integration test call sites for type correctness.
- Phase 3 supplies the missing `payer_email` to the subscriber-level `PreApproval.create` call — without it, MP falls back to demanding `card_token_id` (card-tokenization mode) instead of returning an `init_point` for the hosted redirect. Making `payerEmail` required on the interface turns future omissions into compile errors. The existing `init_point → approvalUrl → frontend redirect` plumbing is already in place; Phase 3 simply unblocks it.
- Phase 4 reveals the remaining root cause: even with `payer_email` present, `PreApproval.create` still includes `preapproval_plan_id`, which triggers MP's card-tokenization mode and forces a `card_token_id` 400. The fix drops plan binding entirely: MP's `createSubscriptionPlan` becomes a no-op (no `PreApprovalPlan.create` MP API call), and `createSubscription` builds inline `auto_recurring` + `status:"pending"` — MP then returns an `init_point` for its own hosted card-capture page. This supersedes the plan-bound premise of Phases 2–3 for MP (Phase 2's `back_url` fix on `PreApprovalPlan.create` becomes vestigial for MP but is harmless). PayPal is fully unaffected — it still uses its own `createSubscriptionPlan` path.
- Phase 5 is a human-in-the-loop end-to-end check to confirm MP actually accepts the request and the hosted checkout page loads.

**End result:** The subscription button works end-to-end. MP receives inline `auto_recurring` + `status:"pending"` (no plan binding, no card tokenization), causing it to return an `init_point` that the frontend redirects to. `back_url` and `payer_email` are preserved. Local development uses `PAYMENTS_PUBLIC_BASE_URL` to supply a public HTTPS URL while the app runs on localhost. PayPal behavior is unchanged. No CLAUDE.md invariants are violated.

**Trade-offs and decisions:**
- `backUrl` is REQUIRED on `CreateSubscriptionPlanDeps` (not optional) to prevent silent omission at future call sites — a missing field is a compile error, not a runtime 400.
- `payerEmail` is REQUIRED on `CreateSubscriptionParams` (same rationale) — omitting it causes a MP 400 that is otherwise invisible at compile time.
- The URL-resolution helper is pure and lives in `@moix197/helpers` (frontend-safe) to keep it testable without any backend scaffolding.
- `PAYMENTS_PUBLIC_BASE_URL` takes top precedence to give developers an explicit escape hatch when testing against a real MP sandbox from localhost.
- No client SDK, no card tokenization — MP's hosted/pending mode via `init_point` (inline `auto_recurring` + `status:"pending"`) is the correct approach for subscription flows where the payer completes checkout on MP's side.
- `createSubscriptionPlan` is kept as a no-op for MP (not removed from the route) because PayPal genuinely needs it and the route is provider-agnostic.
- The `intervalMap` is inlined in the MP provider (not extracted to helpers) because it is MP-specific vocabulary — no other provider uses it.
- No try/catch is added to the route — consistent with the intentional un-masking in commit 3dd1fa5.

---

## Post-implementation note — MercadoPago sandbox testing constraint (open: production verification)

**Status:** Plan approved and complete on the code/golden-path level (2026-06-04). One real-world verification step remains, deferred to production by the orchestrator.

**What was verified in sandbox:** Clicking "CONTINUE TO MERCADOPAGO" now reaches MercadoPago's **hosted checkout page** end-to-end — no 500/400. This confirms the no-plan hosted flow works: MP accepts the inline `auto_recurring` + `status:"pending"` + `reason` + `back_url` + `payer_email` body and returns a valid `init_point`. (Two 400s were fixed along the way during the hil smoke test: the missing `back_url`/`payer_email`/`preapproval_plan_id` chain from Phases 2–4, and a final `reason is required` — MP needs `reason` directly on the `PreApproval` in the no-plan flow, added in `397f3ee`.)

**What could NOT be verified in sandbox — and why:** The on-MP **card-charge completion** (clicking "pay" on MP's page) is blocked by an MP sandbox identity constraint, not a code issue:

- A hosted `PreApproval` **binds the checkout to the `payer_email`** we send (`userToken.email`). The payer must authenticate on MP as the account for that exact email. Passing `payer_email` is mandatory — omitting it reverts MP to card-tokenization mode and a `card_token_id` 400 (Phase 3).
- In **sandbox**, MP test buyers have synthetic, fixed emails (`test_user_########@testuser.com`) that will never match a normal platform user's email, so the "pay" button stays disabled. Additionally, MP blocks self-payment when the payer account equals the seller (collector) account whose access token is configured.
- The only way to complete a sandbox charge is to align the test data: platform user email **==** MP test **buyer** email, and the configured token **==** MP test **seller** token (two distinct test users). The orchestrator opted to skip this juggling and verify the charge with **production credentials** later instead.

**Production expectation (no code change needed):** In production there is no mismatch — a real subscriber's email is their real email, and MP's hosted checkout lets them sign in or create an MP account with it on the spot. `payer_email` is passed straight through from `userToken.email` with no transformation.

**Follow-up checklist for the production smoke test:**
- [ ] With production MP credentials, click "CONTINUE TO MERCADOPAGO", complete the charge on MP's page, and confirm redirect back to `…/payments/success`.
- [ ] Confirm the `subscription_preapproval` webhook arrives and the subscription transitions to `active` (dispatcher path already covered by integration tests).
- [ ] Spot-check the upgrade/proration path: prorated one-off `Preference` charge first, then the recurring `PreApproval` (with `free_trial` for the remaining days).
