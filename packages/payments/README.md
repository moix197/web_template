# Payment Connector Layer

`@moix197/payments` — the provider-agnostic payment layer for the platform.

A single normalized contract (`PaymentProvider`) lets the rest of the platform drive one-time checkouts, subscription billing, and webhook processing **without knowing which provider is behind a given merchant account**. PayPal and MercadoPago are the two built-in providers; adding a third is a two-step operation with no other code changes (see [Adding a New Provider](#adding-a-new-provider)).

---

## Architecture Overview

The connector pattern has four moving parts:

1. **Normalized provider interface (`PaymentProvider`)** — every provider implements the same async method surface. Callers never branch on provider type. A provider that does not support a capability (e.g. MercadoPago one-time payments) **throws** from the corresponding method rather than silently no-op'ing.

2. **Provider registry (`providerRegistry`)** — a process-wide singleton mapping provider names (`"paypal"`, `"mercadopago"`) to factories. Routes resolve a provider by name at runtime; nothing is hardwired.

3. **Canonical webhook events (`CanonicalPaymentEvent`)** — each provider's `parseWebhookEvent` translates its native event vocabulary into one normalized event shape. No provider-specific DB logic leaks past parsing.

4. **Shared provider-agnostic dispatcher (`dispatchWebhookEvent`)** — consumes a `CanonicalPaymentEvent` and performs all DB-writing business logic (subscription state transitions, invoice/transaction creation, tenant status updates, event dedup). It contains no PayPal- or MercadoPago-specific knowledge.

### Client-safe vs server-only split

The package has two entrypoints. Importing the wrong one in the browser pulls payment SDKs (PayPal/MercadoPago) into the client bundle.

| Entry | Import | Contains |
|---|---|---|
| **Client-safe** | `@moix197/payments` (`index.ts`) | Compile-time types only (`PaymentProvider`, `CanonicalPaymentEvent`, the result types) plus the `ProviderRegistry` class and `providerRegistry` singleton (no server-only deps). |
| **Server-only** | `@moix197/payments/server` (`server.ts`) | Everything above **plus** the concrete providers (`PayPalProvider`, `MercadoPagoProvider`), the helpers (`initializePaymentProvider`, `dispatchWebhookEvent`, …), the subscription workers, and a **side-effect import of `src/providers/register.ts`** that registers the built-in provider factories against `providerRegistry` at import time. |

`register.ts` is deliberately a separate side-effect module (not part of `registry.ts`): `registry.ts` is re-exported from the client-safe `index.ts`, so registering providers there would drag server-only SDKs into client bundles.

---

## API / Available Methods & Components

### `PaymentProvider` interface

The contract every provider implements (`src/interface.ts`). All methods are async.

| Method | Signature | Purpose |
|---|---|---|
| `createOneTimePayment` | `(params: CreateCheckoutSessionParams) => Promise<CheckoutSessionResponse>` | Create a one-time checkout session and return its approval URL. |
| `capturePayment` | `(orderId: string) => Promise<CaptureResponse>` | Capture a previously authorized one-time payment. |
| `getPaymentDetails` | `(paymentId: string) => Promise<PaymentDetails>` | Fetch the current status of a one-time payment. |
| `createSubscriptionPlan` | `(plan: BillablePlan, deps: CreateSubscriptionPlanDeps) => Promise<{ billingPlanId: string | undefined; productId?: string }>` | Idempotently create or retrieve the provider-side billing plan for a `Plan`, caching its id in `Plan.meta`. |
| `createSubscription` | `(params: CreateSubscriptionParams) => Promise<{ subscriptionId: string; approvalUrl: string; prorationChargeUrl?: string }>` | Create a per-subscriber subscription and return its approval URL. `prorationChargeUrl` is populated only for MercadoPago prorated upgrades. |
| `getSubscriptionDetails` | `(providerSubscriptionId: string) => Promise<SubscriptionDetails>` | Fetch normalized details for a provider subscription. |
| `cancelSubscription` | `(providerSubscriptionId: string, reason?: string) => Promise<void>` | Cancel a provider subscription. |
| `verifyWebhookSignature` | `(headers: WebhookHeaders, body: unknown) => Promise<boolean>` | Verify inbound webhook authenticity. **MUST return `false` when the signing secret is absent** — never silently accept unsigned webhooks. |
| `parseWebhookEvent` | `(headers: WebhookHeaders, body: unknown, deps: ParseWebhookEventDeps) => Promise<CanonicalPaymentEvent>` | Translate a verified provider webhook into a `CanonicalPaymentEvent`. Throws on a failed provider API call so the route returns non-2xx and the provider retries. |

Supporting return types (all in `src/interface.ts`):

- **`CaptureResponse`** — `{ captureId: string; status: PaymentStatus; amount: number; currency: string }`.
- **`PaymentDetails`** — `{ paymentId: string; status: PaymentStatus; amount?: number; currency?: string }`.
- **`SubscriptionDetails`** — `{ providerSubscriptionId: string; status: string; billingPlanId?: string }` (`status` is the raw provider string).
- **`CreateSubscriptionParams`** — `{ billingPlanId; productId?; tenantId; subscriptionId; successUrl; cancelUrl; payerEmail: string; plan?; proration? }`. `subscriptionId` is OUR MongoDB `_id`; `proration` is present on upgrades. **`payerEmail` is required** — for MercadoPago, omitting it causes MP to fall back to card-tokenization mode and return a 400 "card_token_id is required"; supplying it enables hosted/pending subscription mode where MP returns an `init_point` URL for the payer to complete checkout on MP's side. PayPal accepts the field but ignores it (destructures only what it uses).
- **`CreateSubscriptionPlanDeps`** — `{ getDataFromDb; updateItemFromDb; models; backUrl?: string }`. `backUrl` is the absolute HTTPS URL the payment provider redirects to after the plan-level authorization step. Required for MercadoPago (`PreApprovalPlan.create` enforces it server-side); PayPal ignores the field (destructures only what it uses). Pass an absolute URL — the route derives it via `resolvePaymentBaseUrl` from `@moix197/helpers`. Set `PAYMENTS_PUBLIC_BASE_URL` (see below) when running locally against the MP sandbox.
- **`ParseWebhookEventDeps`** — `{ systemTenantId; models; getDataFromDb }`.
- **`ProviderFactory`** — `(deps: { merchantAccount: MerchantAccountDoc; tenantId: string }) => PaymentProvider`.
- **`BillablePlan`** — a `Plan` document (`_id`, `name`, `price`, optional `currency` / `interval` / `intervalCount` / `meta` / `desc`). PayPal sends `desc` as the catalog product and billing plan description (`paypalPlanDescriptions`, `src/helpers/paypalPlanDescriptions.ts`: truncated to 256 / 127 chars; generated text when `desc` is empty); **`WebhookHeaders`** — `Record<string, string | undefined>`.
- **Document and db-function types** (`src/documents.ts`, exported from both entry points) — `SubscriptionDoc`, `InvoiceDoc`, `TransactionDoc`, `PlanDoc`, `CheckoutSessionDoc`, `WebhookEventDoc`, `MerchantAccountDoc`, `TenantDoc`, `ContactDoc`, `AuditLogDoc` mirror the app's Mongoose schemas (fields this package reads); injected deps are typed `GetDataFromDb` (generic: `getDataFromDb<SubscriptionDoc>(...)`), `AddItemToDb`, `UpdateItemFromDb`, `DeleteItemFromDb`, `AddItemsWithTransaction`, `SecureBroadcast`. Guards `isRecord` / `readStringField` (server entry) narrow untrusted payloads.

### `CanonicalPaymentEvent` type

The normalized, provider-agnostic webhook event the dispatcher acts on. Its `type` field is one of:

```
"payment.completed" | "payment.failed" | "payment.refunded" | "payment.reversed"
| "subscription.activated" | "subscription.cancelled" | "subscription.expired"
| "subscription.suspended" | "subscription.payment_completed"
| "subscription.payment_failed" | "ignored"
```

Other fields: `tenantId` (required), `providerEventId` (`string | undefined`, used for the dedup unique index; undefined only for a PayPal body without a string `id`, which then fails the claim insert), `providerSubscriptionId?`, `invoiceId?`, `subscriptionId?` (OUR MongoDB `_id`), `amount?`, `currency?`, `captureId?`, `refundedTotal?` / `refundId?` (refunds: the provider's cumulative refunded total and this refund's own id), and `raw: unknown` (the untouched provider payload for auditing).

### `providerRegistry` / `ProviderRegistry`

`src/registry.ts` exports the `ProviderRegistry` class and a process-wide `providerRegistry` singleton.

| Method | Signature | Notes |
|---|---|---|
| `register` | `(name: string, factory: ProviderFactory) => void` | Re-registering a name overwrites the previous factory (intentional — lets tests register stubs). |
| `resolve` | `(name: string) => ProviderFactory` | Throws `Unknown payment provider: <name>` if not registered. |
| `list` | `() => string[]` | Names of all registered providers. |

### `initializePaymentProvider`

`src/helpers/provider.ts`:

```ts
initializePaymentProvider(params: {
  provider: string;
  merchantAccount: MerchantAccountDoc;   // from DB, credentials auto-decrypted
  tenantId: string;
}): PaymentProvider
```

Resolves the factory from `providerRegistry` and constructs a `PaymentProvider`. Throws if the provider name is not registered. Provider-specific credential validation lives inside each factory.

### `dispatchWebhookEvent`

`src/helpers/webhookDispatcher.ts` — the canonical entry-point for all provider webhook processing:

```ts
dispatchWebhookEvent(
  event: CanonicalPaymentEvent,
  deps: WebhookDispatchDeps,
  providerName?: string,   // default "unknown"; e.g. "paypal" / "mercadopago"
): Promise<WebhookDispatchResult>
```

It first checks **authority** (see "Webhook authority" below): an event that targets or names a tenant the verifying merchant account may not affect returns `{ status: "error" }` before any write. It then performs **event-level dedup**: inserting a `WebhookEvent` record keyed on `(tenantId, provider, providerEventId)`, where `providerEventId` is prefixed `acct:<merchantAccountId>:` for tenant-owned verifying accounts (system-account keys stay bare). On a duplicate-key error (Mongo code `11000`) the existing claim decides: `success` (or gone) → `{ status: "already_processed" }`; `processing` younger than `WEBHOOK_CLAIM_STALE_MS` (10 min) → throws (5xx, the provider retries later); `failed`, or `processing` older than that (a crashed/timed-out attempt) → taken over with a compare-and-set on `(resultStatus, processedAt)` and reprocessed. If processing throws, the claim is released (deleted via the optional `deleteItemFromDb` dep, else marked `failed`) and the error is re-thrown so the route answers 5xx and the provider's retry is reprocessed instead of being swallowed as a duplicate. The caller (the webhook route) is responsible for signature verification and parsing before calling this; the `[provider]` route answers 401 on an invalid signature and 404 for an unknown provider.

- **`WebhookDispatchDeps`** — `{ getDataFromDb; addItemToDb; updateItemFromDb; deleteItemFromDb?; secureBroadcast; mapPaymentStatus?; models; authority?; retryWindowMs?; sendEmails? }`. `sendEmails` (`@moix197/mailer/server`, the webhook route passes it) sends the lapse email when a suspension / refund / expiry pauses the tenant; without it only the email is skipped. `authority` (a `WebhookAuthority`) defaults to system-tenant-only; `retryWindowMs` defaults to `WEBHOOK_RETRY_WINDOW_MS` (6h). `mapPaymentStatus` maps a raw provider status string to a `PaymentStatus`; when omitted it defaults to treating unknown strings as `"pending"`.
- **`WebhookDispatchResult`** — `{ status: "processed" | "already_processed" | "ignored" | "error"; transactionId?; invoiceStatus?; message? }`.

---

## Canonical event types

What the dispatcher does with each `CanonicalPaymentEvent.type`:

| `type` | Dispatcher action |
|---|---|
| `subscription.activated` | Provider authorization. Ended rows → `ignored`. `checkActivation` (`activationGuard.ts`) decides who may activate (see "Subscription state transitions"); refused → `ignored`. A `suspended` row reactivates only when a verified payment covers the current period (`coversCurrentPeriod`), otherwise the authorization is only recorded (session `approved`). Upgrades with `meta.proratedAmount > 0` wait for the proration (either order). A new row whose charge already failed (`meta.lastPaymentFailure`) and has no verified payment only records the authorization; a later verified full payment activates it. Activation ends the tenant's other (older) active subs (`markSubscriptionSuperseded`), sets `active` as a compare-and-set on the status read (a concurrent change throws after restoring the superseded rows: the claim is released and the provider retries), removes `meta.unpaidLapse`, clears a mid-trial flag and syncs tenant status. |
| `subscription.cancelled` | Set `cancelAt` to the current period end — subscription **remains active until end of billing period**. |
| `subscription.expired` | Set subscription status to `expired` with `cancelAt = now` (compare-and-set on the status read). Only when the row was `active` or `suspended` (`grantedTenantAccess`) the write also sets `meta.pendingTenantSync` and the tenant is re-derived (`resolveTenantStatusForEndedSubscription`: read-only unless another active paid plan remains). A never-activated row, or a redelivery (row already `expired`), leaves the tenant alone. |
| `subscription.suspended` | Suspends an `active` row only (CAS on `active`) and only when money does not outweigh it: ignored when a verified payment covers the current period, when a running comp covers it (`meta.compedBy.until > now`), when the event's `occurredAt` predates the latest paid transaction on an invoice whose `periodEnd` is after `occurredAt` (delivered late; a late-recorded payment for an older period does not count), or for a proration failure (`chargeKind: "proration"`) once the proration is paid. The suspend write also sets `meta.pendingTenantSync` (reason `payment_failed`, `notBefore` = the `periodEnd` of the latest verified paid invoice of the subscription (`latestVerifiedPaidPeriodEnd`) + `SUBSCRIPTION_UNPAID_GRACE_DAYS`, or now when that passed or no verified payment exists): a due pause runs at once, a deferred one is applied by `cancel-expired`. A never-activated row (`pending` / `payment_session_pending` / `pending_activation`) stays where it is with `meta.lastPaymentFailure = { at, type, providerEventId }`; other statuses → `ignored`. Lookup by `providerSubscriptionId` OR our `subscriptionId` (MercadoPago payment events). |
| `subscription.payment_failed` | Same path as `subscription.suspended`. MercadoPago: only `rejected` / `cancelled` payments (a recurring `refunded` / `charged_back` is `payment.refunded` / `payment.reversed`; `pending` / `in_process` / `authorized` are unsettled → `ignored`; only `approved` records a payment). PayPal: `BILLING.SUBSCRIPTION.PAYMENT.FAILED`. |
| `subscription.payment_completed` | Move a `payment_session_pending` subscription to `pending_activation` (first payment), then create a recurring invoice + transaction. The invoice is `paid` only when the charge covers the subscription `price` (`chargeKind: "full"`, advances the billing period) or, once per subscription, the recorded `meta.proratedAmount` of an upgrade (`chargeKind: "proration"`: invoice period ends at the current `currentPeriodEnd`, the period is **not** advanced); otherwise it is created `pending`, the period is **not** advanced and the mismatch is logged. On an ended (`cancelled`/`expired`, e.g. superseded) subscription the charge is recorded with `meta.refundReview: true`, nothing is advanced or reactivated, and a `billing.payment.refund_review` audit record is written (once per transaction; never auto-refunded). A full paid charge on a `suspended` subscription (unpaid sweep lapse, failed charge / provider suspension, or refund) reactivates it when a verified payment covers its current period (`coversCurrentPeriod`): `status: "active"` with `meta.unpaidLapse` and `meta.pendingTenantSync` removed (CAS on `suspended`), and the tenant is unfrozen (`updateTenantStatusFromPlan`), unless another subscription of the tenant is active (`reactivateSuspendedIfCovered`). A paid **proration** charge (`chargeKind: "proration"`, accepted once per subscription, so a later full charge on a former upgrade never qualifies) on an upgrade not yet active (`meta.proratedAmount > 0`) whose provider authorization is already recorded (approved session) activates it (the later of the two events activates). The invoice carries `meta.saleId`: a redelivery after an attempt died between invoice and transaction reuses that invoice instead of inserting a second one. |
| `payment.completed` | Resolve the invoice from `event.paymentReference` (PayPal's signed `custom_id`, set by `parseWebhookEvent`), then record a **one-time payment** transaction via `processPaymentWebhook` (see "Invoice payment integrity"). |
| `payment.failed` | Same one-time-payment path, recording a failed/denied transaction. |
| `payment.refunded` | Look up the original transaction by `captureId`. **Partial refund** (PayPal also sends `*.REFUNDED` for partials): when the cumulative refunded amount (`event.refundedTotal`, PayPal `total_refunded_amount` / `seller_payable_breakdown.total_refunded_amount`, used alone when present; else the recorded partials of other refunds plus `event.amount`) is below the transaction amount, the refund is appended to the transaction's `meta.partialRefunds[]` (`{ providerEventId, refundId?, amount, refundedTotal }`) and `meta.refundedTotal` (highest cumulative so far) is set, as a compare-and-set on its status and the `meta.refundedTotal` read: of two concurrent partial refunds the stale one throws (claim released, the provider retries and then sees both, e.g. a full refund); transaction and invoice stay `paid`, nothing is suspended. Entries are keyed by `event.refundId` (PayPal's refund resource id; PayPal delivers one refund as both `PAYMENT.CAPTURE.REFUNDED` and `PAYMENT.REFUND.COMPLETED`), else by the event id: a refund already recorded is `already_processed`, never counted twice. Otherwise (or with no amounts in the event) it is a full refund: mark the transaction **and** its invoice `refunded`. Each step checks its own state: a retry after a failed invoice write finishes the invoice; transaction and invoice both refunded → `already_processed`. |
| `payment.reversed` | Mark the transaction `failed` (chargeback); the invoice is intentionally left untouched. |
| `ignored` | No-op — returns `{ status: "ignored" }`. (Unknown types also fall through to `ignored`.) |

Status writes are compare-and-set on the status read (transaction / invoice refund writes too). After a processed `payment.refunded` / `payment.reversed` of a platform subscription invoice, an `active` subscription whose current period is no longer covered by a verified payment (and has no running comp) is suspended (CAS on `active`, with `meta.pendingTenantSync` reason `refund`) and its tenant paused at once (no grace) unless another active paid plan remains; refunding an old charge while another covers the period changes nothing. A platform subscription already `suspended` (failed payment, possibly still inside its unpaid grace) loses the grace: its `meta.pendingTenantSync` becomes due now (reason `refund`, CAS on `suspended`) and the tenant is paused at once (`expireSuspensionGrace`). The step also runs on `already_processed` (idempotent), so a delivery that crashed before it is finished by the retry. PayPal subscription sale refunds / reversals (`PAYMENT.SALE.REFUNDED` / `PAYMENT.SALE.REVERSED` → `captureId = sale_id ?? id`) take the same path as capture refunds.

### Subscription state transitions (platform subscriptions)

Governing rule: **status follows verified money for the current period, not event arrival order.** "Covered" = `coversCurrentPeriod`: a verified paid SYSTEM invoice (`hasVerifiedPlatformPayment`) with `periodEnd > now`. Same for PayPal and MercadoPago. Spec test: `src/__tests__/statusFollowsMoney.test.ts` (every cell, both providers, out-of-order pairs, duplicates), asserting after each sequence: `active` ⇒ covered, or the period ended (`periodEnd <= now`) within the unpaid sweep grace (the sweep's job), or a new subscription authorized before any charge or failure; `suspended` with no other active ⇒ not covered. A running comp (`meta.compedBy.until > now`) counts as covered for failures and refunds.

| status / event | authorization (`subscription.activated`) | full payment (`payment_completed`, price) | proration payment (`payment_completed`, `meta.proratedAmount`) | failure / provider suspension | refund / reversal of a charge | tenant after the event |
|---|---|---|---|---|---|---|
| `payment_session_pending` / `pending_activation`, new | `active` (supersedes OLDER actives); refused if a NEWER active exists. **Refused and ended** when it would change the active paid plan between monthly and yearly (a checkout opened before that plan became active): `endRefusedPeriodSwitch` keeps the checkout session past its expiry (it holds the provider id), cancels the row, queues the provider cancellation (`cancel-superseded`) and writes a `billing.subscription.period_switch_refused` audit record so an operator refunds any payment; same for the `activate-paid` cron. After a failed charge (`meta.lastPaymentFailure`) and no verified payment: session `approved` only, unchanged | → `pending_activation` + paid invoice; `active` at once if a failed charge was followed by a recorded authorization, else by the `activate-paid` cron (same refusal rule) | insufficient → `pending_activation`, invoice `pending` | unchanged + `meta.lastPaymentFailure` | invoice / transaction refunded; status unchanged | `active` once the row activates (any path); until then unchanged (`paused` when no other plan is active) |
| same, upgrade (`proratedAmount > 0`) | session `approved`; `active` only if a verified payment exists, else unchanged | → `pending_activation` + paid invoice; activates on authorization or by the `activate-paid` cron | paid once; `active` if already authorized, else `pending_activation` | unchanged + `meta.lastPaymentFailure` | as above | `active` (the old plan stays active until superseded) |
| `active`, covered | `active` (idempotent) | renewal: period advances | recorded (proration once) | **ignored** (money or a running comp covers the period) | `suspended` only if no other payment covers the period and no comp runs; a partial refund never suspends | `active`; `paused` at once after a suspending refund |
| `active`, not covered | `active` (idempotent) | period advances, stays `active` | recorded, invoice `pending` | `suspended` (CAS); ignored if `occurredAt` predates the latest paid transaction for the failure's period or later; reverted to `active` (CAS on `suspended`) when a payment covering the period landed meanwhile and no other subscription of the tenant is active | as above | failure: `paused` once the latest verified paid period end + `SUBSCRIPTION_UNPAID_GRACE_DAYS` has passed (no verified payment: at once) (at once if already past; else by `cancel-expired`); never when reverted |
| `suspended`, no other active | authorization recorded, stays `suspended` unless covered → `active` | covered → `active` (CAS), tenant unpaused, `meta.unpaidLapse` removed | not paid (proration used / insufficient) → unchanged | unchanged | unchanged | `paused` (after the grace); `active` again on reactivation |
| `suspended`, tenant has another active | refused | recorded, stays `suspended` | unchanged | unchanged | unchanged | follows the other active plan |
| `cancelled` / `expired` | ignored | recorded + `billing.payment.refund_review` | same | ignored | recorded | `paused` unless another active paid plan |
| `paused` / `scheduled` | refused | invoice only | invoice only | ignored | recorded | unchanged |

`activate-paid` cron: `pending_activation` + verified payment + `checkActivation` → `active` (session approved). It needs no recorded authorization: a verified full charge comes from the provider subscription itself, so it proves the subscription is live (a MercadoPago proration Preference payment counts only with an approved session, see `hasVerifiedPlatformPayment`).

Supersede undo: an activation (webhook or cron) first ends the tenant's older actives (`markSubscriptionSuperseded`, `cancelAt = now`); if its own compare-and-set then misses, `restoreSupersededSubscriptions` sets them `active` again (CAS: `cancelled`, that `cancelAt`, same `supersededBy`; former `cancelAt` back, flag removed) unless the new row is active after all. The webhook then throws (retried); the cron counts the row as `failed` with an error. `cancel-superseded` never calls the provider for a flag younger than `PROVIDER_CANCEL_MIN_AGE_MS` (2 min), so an undone supersede never cancels a live provider subscription.

Tenant access (`src/helpers/endedSubscriptionTenant.ts`): a platform subscription that stops granting access makes the workspace read-only exactly like an expired trial. Only ending a row that was `active` or `suspended` counts (`grantedTenantAccess`): cancelling or expiring a `pending` / `scheduled` / `payment_session_pending` row never touches the tenant. The helper never pauses a tenant whose active subscription is a running trial (`expireTrials` owns it), and while the tenant has a due `scheduled` downgrade it leaves the tenant (and the marker) to `activate-scheduled`: the unique index lets the successor activate only after `cancel-expired` ended the old row, then a free plan keeps the tenant active and a paid plan goes through `requireCheckoutForScheduledPlan` (paused, one email). `resolveTenantStatusForEndedSubscription(sub, deps)` re-derives the tenant from its active SYSTEM subscription (at most one, unique index) through `updateTenantStatusFromPlan` (none or `SYSTEM_DEFAULT_PLAN_ID` → `paused`); tenant-owned customer subscriptions never touch it. Callers: webhook suspension (failed payment / provider suspension, after the matched CAS and the revert check), refund suspension, `subscription.expired`, `cancel-expired` (cancel at period end, comp expiry), operator `cancel-subscription` / `refund-invoice` with `endSubscription`; plus the unpaid sweep and the scheduled paid-plan lapse (`lapseTenantForNonPayment`). On the transition to `paused` it re-reads the active subscription (an activation that raced it is not undone) and otherwise emails the bill-to contact the existing lapse email (`sendPaymentRequiredEmail`, reason `unpaid_renewal`) once: the tenant write is a compare-and-set on the status read, so a replay or a concurrent run sends nothing. **Grace:** a failed-payment / provider suspension pauses the tenant only `SUBSCRIPTION_UNPAID_GRACE_DAYS` (default 3) after the `periodEnd` of the latest verified paid invoice of the subscription (`latestVerifiedPaidPeriodEnd`), not from the row's own `currentPeriodEnd` (a comp or an edit can move that without money); with no verified payment it pauses at once. Same tolerance the unpaid sweep gives a missing renewal; a refund, an expiry or a cancellation pause at once. **Resumable:** the write that ends the subscription also sets `meta.pendingTenantSync = { at, reason, notBefore }` (whole object); the sync removes it, and so does every write that makes the row active again (activation webhook, reactivation by a covering payment, `comp-subscription`, `mark-invoice-paid` lapse recovery); `cancel-expired` finishes due markers (`syncPendingTenantStatuses`: only `notBefore <= now` (with `$exists: true`, the partial filter), oldest first (`sort` on `notBefore`), at most `PENDING_TENANT_SYNC_BATCH` = 100 per run, read through the partial Subscription index `{ tenantId, "meta.pendingTenantSync.notBefore" }`; the rest wait for the next run), so a deferred pause, or a run that died between the two writes (either queue driver), completes on a later run. Every path that makes a subscription active unpauses the tenant (`updateTenantStatusFromPlan` with its plan): activation webhook, `activate-paid`, reactivation by a covering payment, operator `mark-invoice-paid` (manual renewal or reactivation), `comp-subscription`, free `activate-scheduled`. A paused owner can still check out and pay: `assertTenantActive` guards the mutating data and file routes (`/api/create`, `/api/update`, `/api/bulkCreate`, `/api/bulkUpdate`, `/api/delete`, `/api/upload`, `/api/pdf/extract-and-update`, `/api/fileSystem/createFolder` / `renameItem` / `delete`; fails closed on an unpopulated tenant), not `/api/payments/*`, reads, sign-in or operator billing actions.

Lifecycle jobs write status with a compare-and-set and run side effects (tenant sync, broadcasts, emails, counts) only when it matched; `expire-trials` also requires `meta.trial.isTrial: true` and `meta.trial.expiredAt: null`. Refused (a newer active exists, e.g. a later checkout or an operator comp): stays `pending_activation`, `meta.activationRefused = { at, reason }`, one `billing.subscription.paid_activation_refused` SYSTEM audit record + `ALERT` log for an operator to refund or cancel it.

Refunds/reversals find the owner from the **stored transaction**: `findTransactionsByProviderPaymentId({ provider, providerPaymentId: captureId })` (`src/helpers/transactionLookup.ts`, the one cross-tenant transaction read; index `{ provider, transactionId }`, not unique, so two matches are an `error` "Ambiguous transaction"). The owner must be a tenant the verifying account may affect. `paymentReference` is only a cross-check: when it parses as `<ObjectId>:<id>` and names another tenant, the event is rejected; anything else (e.g. a merchant-chosen PayPal refund `custom_id`, or none for a dashboard refund) is ignored. PayPal's capture id comes from the signed refund: `capture_id` (v1) or the `links` entry `rel: "up"` → `/v2/payments/captures/{id}` (v2 refund object).

**Result handling.** `processed` / `already_processed` / `ignored` mark the `WebhookEvent` claim `success`. An `error` result is never marked `success`: with `retryable: true` (invoice or transaction not found yet, e.g. a refund delivered before its capture was recorded) the claim is released and `RetryableWebhookError` is thrown, so the route answers 5xx and the provider retries — but only while the event is younger than the retry window (`event.occurredAt`: PayPal's signed `create_time`, MercadoPago's fetched `date_last_updated` / `last_modified`; default 6h, `PAYMENT_WEBHOOK_RETRY_WINDOW_HOURS`). Past it the miss is permanent: marked `failed`, logged at error, answered 200. A `failed` claim never short-circuits as a duplicate: a redelivery (e.g. a PayPal dashboard "Resend", which keeps the original `create_time`) takes the claim over (compare-and-set) and is processed again; if its target now exists it succeeds, and the window applies only while the target is still missing. Other errors are marked `failed` and acknowledged (200), so a later redelivery is reprocessed.

### Webhook authority (`src/helpers/webhookAuthority.ts`)

A valid signature only proves the event came from the provider **for the verifying merchant account**. References inside it (MercadoPago `external_reference`, PayPal `custom_id`) were chosen by whoever created the payment on that account, so they are claims, never authority.

- **`resolveWebhookMerchantAccount({ provider, accountParam, systemTenantId }, deps)`** — picks the verifying account from the URL only, never the body. MercadoPago: `?account=<merchantAccountId>` → `findConnectedMerchantAccountById` (any tenant, `status: "connected"`); no parameter → the SYSTEM tenant's account. PayPal (and any other provider): always the SYSTEM account (verification uses the global `PAYPAL_WEBHOOK_ID`, i.e. the platform REST app). Returns `{ account }` or `{ account: null, reason }` (`invalid_account_param` \| `account_not_found` \| `ambiguous_account`). There is no platform-wide live/sandbox switch: each merchant account carries its own `mode`, and `MerchantAccounts.model` allows one account per `(tenantId, provider)`. A tenant lookup is read with `limit: 2`; if more than one connected account matches (missing index / legacy duplicate, e.g. sandbox + live), it fails closed with an error log listing the account ids and modes: no verifying account (`ambiguous_account`), and for the PayPal same-app check the tenant is not affected.
- **`buildWebhookAuthority({ provider, merchantAccount }, deps)`** → `WebhookAuthority { provider; merchantAccountId; ownerTenantId; canAffectTenant(tenantId) }`. A tenant-owned account affects only its owner; only the SYSTEM account affects system-tenant records. PayPal: a tenant is also affected when its own connected PayPal account is on the same REST app (same `pp_client_id` and mode) — the only way a tenant's order produces an event signed for the platform webhook.
- **`systemOnlyWebhookAuthority(provider, systemTenantId)`**, **`scopeWebhookEventId(id, authority, systemTenantId)`**.

| Event | Tenants checked before any write | Target resolution |
|---|---|---|
| `subscription.*` (PayPal `BILLING.SUBSCRIPTION.*`, `PAYMENT.SALE.COMPLETED`; MP `subscription_preapproval` authorized/cancelled/paused, `subscription_authorized_payment` approved/rejected/cancelled, `payment` with a `:proration` reference) | `event.tenantId` (system) + `referenceTenantId` (MP `external_reference` prefix) | Subscription by provider subscription id → CheckoutSession, or by `subscriptionId` from the reference, always in the system tenant |
| `payment.completed` / `payment.failed` (PayPal `PAYMENT.CAPTURE.COMPLETED` / `DENIED`) | tenant of the signed `custom_id` | Invoice `<tenantId>:<invoiceId>` in that tenant |
| `payment.refunded` / `payment.reversed` (PayPal `PAYMENT.CAPTURE.REFUNDED`, `PAYMENT.REFUND.COMPLETED`, `PAYMENT.CAPTURE.REVERSED`, `PAYMENT.SALE.REFUNDED`, `PAYMENT.SALE.REVERSED`; MP `payment` and `subscription_authorized_payment` refunded / charged_back) | owner of the stored transaction (+ reference cross-check) | Transaction by provider + provider payment id across tenants |
| `ignored` | — | — |

A mismatch is logged at error (`merchantAccountId`, `accountOwnerTenantId`, `claimedTenantId`) and answered 200 with `status: "error"` (an authentic event that can never apply; a 4xx would only make the provider retry for days). Pre-dispatch mismatches write nothing; a refund mismatch found after the owner lookup marks the claim `failed`, never `success`.

---

## Invoice payment integrity

`src/helpers/invoiceStatus.ts` (pure) + `processPaymentWebhook` (`src/helpers/webhook.ts`), shared by the capture route and the webhook dispatcher:

- **`evaluatePaymentSufficiency({ paidAmount, paidCurrency, amountDue, dueCurrency })`** → `{ sufficient, reason? }` (`"currency_mismatch" | "amount_short" | "invalid_amount"`). Same currency (case-insensitive) and paid ≥ due after rounding both to the currency's minor unit (JPY/CLP… 0, KWD/BHD… 3, default 2). A `paid` capture that fails this check leaves the invoice `pending` and logs `[payments] Captured payment does not cover invoice` with both amounts.
- **`INVOICE_STATUS_TRANSITIONS`** — allowed invoice moves: `unpaid → pending|paid|failed|void`, `pending → unpaid|paid|failed|void|refunded`, `failed → paid|void`, `void → paid`, `paid → refunded`, `refunded →` (final). `paid` is sticky: later pending/failed events never regress it. Helpers: `isInvoiceTransitionAllowed(from, to)`, `resolveInvoiceStatus(current, proposed)` (proposed if allowed, else current), `invoiceStatusesAllowedToReach(to)` (the compare-and-set filter used when writing the status).
- **`isInvoiceChargeable(status)` / `assertInvoiceChargeable(invoice)`** — `paid` or any `isTerminalStatus()` status (`void`, `refunded`, `failed`) can't be charged. `findOrCreatePaymentInvoice` throws for such an existing invoice; the capture route refuses before calling the provider.
- `processPaymentWebhook` links the transaction with `$addToSet` and writes the status compare-and-set; a transaction insert that loses the `(tenantId, transactionId)` unique-index race reuses the existing row. Result includes `paymentSufficient`. The invoice's pending `CheckoutSession`s are set `approved` only for a `paid` capture that is also sufficient, as a tenant-scoped compare-and-set (`{ tenantId, status: "pending" }`); a short or mismatched capture leaves them `pending`.

- **Manual edits** — clients can never reach provider-driven statuses: the base-app `invoices` config guards `status` with a `beforeUpdate` `validateStatusTransition` hook using `INVOICE_USER_TRANSITIONS` (`@moix197/helpers`) and a lookup that only matches tenant-issued one-time customer invoices (`kind: "one_time"`, no `subscriptionId`, parent not `Subscription`/`Tenant`). Platform/subscription invoice statuses are not editable by hand (operators use the audited actions below), and `paid` never goes back to `pending`. On customer invoices a tenant may record an offline refund (`paid → refunded`, bookkeeping only, no provider call); `refunded` is final. Other billing records expose no entitlement fields to the generic update routes: `subscriptions` and `checkoutSessions` have no client-writable update fields, and `transactions` only `paymentMethod` (status / provider `transactionId` / amount are written by the capture and webhook paths only).

### Platform subscription activation (`activate-paid` job)

`activatePaidSubscriptions` (webhook fallback) activates a SYSTEM `pending_activation` subscription only when **`hasVerifiedPlatformPayment({ subscription, systemTenantId, getDataFromDb, models })`** (`src/helpers/platformPaymentVerification.ts`) is true:

- the invoice was **issued by the platform**: `tenantId = SYSTEM_TENANT_ID`, `status: "paid"`, linked to the subscription (`subscriptionId`, or `parentModel: "Subscription"` + `parent_id`) and billed to the subscription's tenant (`payerCustomerId = billingAccountCustomerId ?? parent_id`). Invoices in any other tenant are tenant-to-customer invoices and never count;
- it carries a **verified payment** (`isVerifiedPlatformTransaction`): a SYSTEM-tenant transaction linked both ways (`transaction.invoiceId` and `invoice.transactions`), `status: "paid"`, a non-empty `transactionId`, covering the invoice `amountDue`/`currency` and the subscription's expected charge (`price`, or `meta.proratedAmount`; `resolveRecurringChargeExpectation`, both via `evaluatePaymentSufficiency`), and of trusted origin:
  - a provider transaction: `provider` equals the invoice's `provider`;
  - **proration-only payments** (the charge covers `meta.proratedAmount`, not `price`) count only when the provider subscription is authorized: a PayPal sale (the proration is the first cycle of the approved PayPal subscription) or, for MercadoPago (a separate Checkout Pro payment), an `approved` SYSTEM checkout session for the subscription (set by the PreApproval `authorized` webhook). Manual payments never cover a proration. `isVerifiedPlatformTransaction(..., { allowProration })` defaults to full-price only;
  - a **manual** transaction (`provider: "manual"`, `isAuditedManualTransaction`): only one created by the audited mark-paid action. `meta.auditLogId` must name a SYSTEM `auditLogs` record with `action: "billing.invoice.mark_paid_manual"`, `targetModel: "Invoice"`, `targetId` = the invoice and `after.transactionId` = this transaction, and `transactionId` must be `manual:<auditLogId>`. Audit records have no CRUD config and no role grants them, and `transactions` has no client-creatable fields, so a hand-made transaction never qualifies.

SYSTEM transactions are only written by the webhook path verified against the SYSTEM merchant account or by the audited operator action, so a manually edited invoice `status` is never enough. The activation write is a compare-and-set on `{ tenantId: SYSTEM, status: "pending_activation" }`. An upgrade (`meta.proratedAmount`) keeps its stored `currentPeriodEnd` (the old plan's period end, where the first full charge lands) instead of starting a fresh period; the tenant's previous active subscription is ended through `markSubscriptionSuperseded`. After the write the tenant status is synced from the plan (`updateTenantStatusFromPlan`), like the activation webhook, so a tenant paused while its plan awaited payment is unfrozen. `hasVerifiedPlatformPayment({ ..., coveringAfter })` only counts invoices whose `periodEnd` is after that date (used by the unpaid sweep).

### Subscription bookkeeping fields

- `paypalCancelledAt` (legacy name, any provider): set when the provider subscription is cancelled: by `cancelProviderSubscription({ updateCancelAt: true })`, by the 48h pre-expiry job `cancelPayPalSubscriptionsBeforeExpiry` after each successful cancel (its query `getSubscriptionsPendingPayPalCancellationQuery` skips rows where it is set, so a cancelled subscription is not cancelled again every run), and by the operator `cancel-subscription` action.
- `assertWriteMatched(result, what)` (`@moix197/payments/server`): throws when an `updateItemFromDb` UpdateResult matched no document; the subscription route uses it to refuse reusing a scheduled row that was activated or cancelled in between.
- `lastBilledAt`: start of the last paid period (renewal webhook and manual mark-paid, `paidRenewalFields`). Unlike `currentPeriodStart` it is not moved by comps or operator activations.
- `meta.pendingProviderCancel` `{ since, supersededBy, reason, attempts, lastAttemptAt?, lastError? }`: an ended (superseded) subscription whose provider subscription is not confirmed cancelled yet; removed (`$unset`) by the `cancel-superseded` job, which also writes `meta.providerCancel = { at, code }`. No attempt before the flag is `PROVIDER_CANCEL_MIN_AGE_MS` (2 min) old; failed attempts back off per row (`providerCancelRetryDelayMs`: 15 min, doubling, max 24 h). `restoreSupersededSubscriptions(params, deps)` undoes a supersede whose activation missed its compare-and-set.
- `meta.awaitingCheckout` `{ reason: "scheduled_downgrade", since }`: a scheduled PAID plan that reached its date (`payment_session_pending`, no checkout session yet).
- `meta.unpaidLapse` `{ at, periodEnd, graceDays }`: suspended by the unpaid sweep (enforce mode); removed (`$unset`) on reactivation (webhook or operator mark-paid).
- `meta.pendingTenantSync` `{ at, reason: "payment_failed" | "refund" | "cancelled" | "expired", notBefore }`: the tenant still has to be re-derived after the subscription stopped granting access (see "Tenant access"); removed (`$unset`) by `resolveTenantStatusForEndedSubscription`, by the suspend revert and by operator mark-paid. `cancel-expired` processes the rows whose `notBefore <= now` (`getPendingTenantSyncQuery`).
- **Writing meta markers:** set a marker as a whole object at its parent path (`$set: { "meta.x": {...} }`) and clear it with `$unset`, never `null`: a later flattened write (`meta: { x: { a } }` → `$set meta.x.a`) fails in Mongo under a `null` value ("Cannot create field 'a' in element {x: null}"). `meta.compedBy` is still cleared to `null` by renewals, so the comp action sets it whole. Use `customUpdateField` (`updateItemFromDb`) or `rawUpdate` (`addItemsWithTransaction` update step).

### Operator billing actions (audited, SYSTEM owner only)

`src/helpers/billingAdminActions.ts` (+ `billingAdminCore.ts`, `billingAuditActions.ts`) lets the top system role correct platform billing by hand. Pure functions with injected deps (`BillingActionDeps`: `getDataFromDb`, `addItemsWithTransaction`, `generateId`, `initializePaymentProvider`, `updateItemFromDb`, `secureBroadcast`, `models`, `systemTenantId`, optional `now`, `sendEmails` and `isBillingEnabledForIndustry`). With the predicate, `comp-subscription`, `cancel-subscription`, `reactivate-tenant` and `refund-invoice` with `endSubscription: true` throw "Billing is not enabled for this workspace's industry." before any provider call or write when the target tenant's industry has billing off (other invoice actions, and a refund that does not end the subscription, are unchanged: billing-off tenants have no platform invoices).

- **Who:** `assertBillingOperator(operator, systemTenantId)` — `users.role` and the SYSTEM-tenant membership role must both be in `BILLING_OPERATOR_ROLES` (`["owner"]`, the top-ranked `system` role; the `system` registry has no `admin` role). Checked before any read.
- **Every action** requires a non-empty `reason` (≤ 1000 chars) and the target's `expectedStatus`, and applies as a **compare-and-set**: a target not in `expectedStatus` returns `{ applied: false, status: <current> }` and writes nothing (double submit = no-op); a concurrent change between read and write aborts the transaction. Targets are looked up pinned to `tenantId = SYSTEM_TENANT_ID` (tenants by `_id`); clients only send target ids (ObjectId strings).
- **Atomic audit:** the change, any inserted row and one `auditLogs` record per changed target go through a single `addItemsWithTransaction` call (`auditLogInsertOperation`, `@moix197/db/server`). Audit `before`/`after` hold only the changed billing fields.

| Action (`runBillingAdminAction(name, body, operator, deps)`) | Function | Body (besides `reason`) | Effect |
|---|---|---|---|
| `comp-subscription` | `compPlatformSubscription` | `subscriptionId`, `expectedStatus` (any subscription status), `periodEnd` (future ISO date) | `status: "active"`, `currentPeriodEnd = periodEnd` (`currentPeriodStart = now` when it was not active), `meta.compedBy = { userId, userTenantId, auditLogId, at, until }`. A new comp replaces the marker. **Comps end on their own:** the `cancel-expired` job also matches `status: "active"` + `meta.compedBy.until <= now` (`expiredCompClause`, `subscriptionQueries.ts`) and sets `cancelled`, the same end state as a `cancelAt` expiry (the tenant goes read-only unless another active paid plan remains); `cancelAt` is never set, so the 48h provider-cancellation job doesn't fire. A comp always removes `meta.pendingTenantSync`. On an ended row, or when `cancelAt` has already passed, it also `$unset`s `cancelAt` and `paypalCancelledAt` (the comp end replaces them, so `cancel-expired` doesn't cancel it again). On an `active` row with a future `cancelAt` (the user cancelled at period end) `cancelAt` moves to the comp `periodEnd`, so the provider subscription is still cancelled 48h before the comp ends. **Refused** ("The tenant has a scheduled plan change...") while the tenant has a `scheduled` platform subscription: cancel that row first, else the comped row would block its activation (one active per tenant). Trial comps move `meta.trial.endDate` to `periodEnd` and end through `expireTrials` (which also freezes the tenant). A real payment clears the marker (`paidRenewalFields`, paid activation). `meta.compedBy` is written whole (`rawUpdate`), so a marker a renewal left `null` doesn't break it. After the commit the billed tenant's status is re-derived from the plan (`updateTenantStatusFromPlan`: a paid plan unpauses a paused tenant; best-effort, logged on failure). |
| `mark-invoice-paid` | `markPlatformInvoicePaid` | `invoiceId`, `expectedStatus` (`unpaid`/`pending`/`failed`/`void`), `amount` (number > 0), `currency` (ISO-3), `externalReference` (≤ 200) | Inserts a `provider: "manual"` SYSTEM transaction (`transactionId: manual:<auditLogId>`, `meta: { manual, auditLogId, externalReference, recordedBy }`) and sets the invoice `paid` + links the transaction. The amount must cover the invoice (`evaluatePaymentSufficiency`). A `pending_activation` subscription is then activated by the `activate-paid` job. **Manual renewal:** if the invoice's subscription is `active`, its period advances by one interval from now with `paidRenewalFields` (the same builder as the provider renewal webhook: `lastBilledAt`, `currentPeriodStart/End`, comp marker cleared), in the same transaction, with its own audit record (period before/after); the invoice audit records `subscriptionPeriodAdvanced`. **Late payment of a lapse:** a `suspended` subscription (unpaid sweep, failed charge or refund) is advanced the same way, set `active` and its `meta.unpaidLapse` / `meta.pendingTenantSync` removed (CAS on `suspended`), only when the invoice is the renewal the suspension is about (`paysSuspendedRenewal`: a full charge, not `meta.chargeKind: "proration"`, whose `periodEnd` is on or after the subscription's `currentPeriodEnd`) and the tenant has no other active subscription; invoice audit `subscriptionReactivated: true`. Marking an older, period-less or proration invoice paid records the payment only: the row stays `suspended` and the tenant stays paused. After any committed renewal or reactivation the tenant status is re-derived (unpaused). Once per invoice: the invoice can reach `paid` only once. Other statuses are not advanced. |
| `void-invoice` | `voidPlatformInvoice` | `invoiceId`, `expectedStatus` (`unpaid`/`pending`/`failed`) | `status: "void"`. |
| `cancel-subscription` | `cancelPlatformSubscription` | `subscriptionId`, `expectedStatus` (not `cancelled`/`expired`) | **Provider first:** `cancelProviderSubscription` (provider checkout session, see `findProviderSubscriptionSession` → SYSTEM merchant account → `provider.cancelSubscription`). Failure → error, nothing written, no audit. No provider subscription (comped/manual) → skipped. "Already cancelled / not found" (error text, or the provider re-reports `cancelled`/`expired`) → success. Then `status: "cancelled"`, `cancelAt: now` (+ `paypalCancelledAt` when the provider was called) and, when the row was `active`/`suspended`, `meta.pendingTenantSync`; audit `after.providerCancel` = `cancelled` \| `already_ended` \| `skipped_no_provider_subscription`. After the commit the tenant goes read-only unless another active paid plan remains (`resolveTenantStatusForEndedSubscription`, best-effort; lapse email when `deps.sendEmails` is set); cancelling a row that never granted access leaves the tenant alone. Provider calls time out (PayPal 15 s, MercadoPago SDK 10 s). |
| `refund-invoice` | `refundPlatformInvoice` | `invoiceId`, `expectedStatus: "paid"`, optional `endSubscription: true` + `expectedSubscriptionStatus` | `status: "refunded"` (no provider call; the invoice no longer verifies a payment). With `endSubscription`, also cancels the linked subscription through the same provider-first path as `cancel-subscription` (provider failure = nothing written) and in the same transaction (two audit records), then pauses the tenant like `cancel-subscription`; a subscription not in `expectedSubscriptionStatus` aborts the whole action. |
| `reactivate-tenant` | `reactivateTenant` | `tenantId`, `expectedStatus` (`paused`/`inactive`) | Tenant `status: "active"`, only when its active platform subscription is on a paid plan (`hasActivePaidPlatformSubscription`); otherwise it throws ("no active paid subscription") and writes nothing: an unpaid tenant is unpaused by `comp-subscription` or `mark-invoice-paid`, never silently. |

Result: `BillingActionResult = { applied, action, targetId, status, auditLogIds }`. Audit `action` keys: `BILLING_AUDIT_ACTIONS`. Routes: `POST /api/admin/billing/actions/<action>` and `GET /api/admin/billing/audit-log` (root README, "Operator billing actions").

#### Operator reads (`src/helpers/billingAdminReads.ts`)

Read side of the operator page (`GET /api/admin/billing/tenants`, `GET /api/admin/billing/tenant-overview`). Same `assertBillingOperator` check before any read; deps `BillingReadDeps` (`getDataFromDb`, `models`, `systemTenantId`). Reads are not audited (the audit log records changes only, like the audit-log list route).

- `searchTenantsForOperator(params, operator, deps)` → `TenantSummary[]` (`_id, name, slug, status, industry, createdAt`). `q` 2–100 chars. `buildTenantSearchFilter`: name = escaped case-insensitive substring, slug = escaped prefix, id = exact (24 hex) or an `_id` range for a ≥ 4-hex prefix; RegExp objects, so a hex query is never cast to an id. Sorted by name, max `TENANT_SEARCH_MAX_RESULTS` (20).
- `getTenantBillingOverview(params, operator, deps)` → `{ tenant, subscriptions, invoices: { value, hasMore, limit, offset } }`. `tenantId` must be an ObjectId string, `_limit` 1–50 (default 20), `_offset` 0–5000; unknown tenant → error before any billing read. Scoping: subscriptions `{ tenantId: SYSTEM, parentModel: "Tenant", parent_id }` (max 50; the rows the actions can target), invoices `{ tenantId: SYSTEM, payerCustomerId }` newest first (platform invoices billed to the tenant, never its own customer invoices). Field whitelists: subscription plan/status/price/interval/period/`cancelAt`, `comp` (`meta.compedBy.at/until`), `trialEndsAt`, `provider` + `providerSubscriptionId` (newest approved SYSTEM checkout session, as `cancelProviderSubscription` uses; one `limit: 1` query per subscription on the page); invoice number/status/kind/amount/currency/period, linked `subscriptionId` (the link the refund action follows), `provider`, `paidAt` (first paid, or since refunded, SYSTEM transaction; one query per invoice, at most 10 rows each), `refundedAt` (the operator refund action's audit record; else, for a provider refund webhook, which writes no audit record, the refunded transaction's `updatedAt`; else the refunded invoice's `updatedAt`). Lookups are per key so one subscription / invoice with many rows can't starve the others.
- Query-parsing helpers `parseTenantSearchQuery(searchParams)` / `parseOverviewQuery(searchParams)` validate the route params; limits are exported as `TENANT_SEARCH_MIN_LENGTH`, `TENANT_SEARCH_MAX_RESULTS` and `OVERVIEW_INVOICES_MAX_LIMIT`. Result types: `TenantSummary`, `PlatformSubscriptionSummary`, `PlatformInvoiceSummary`, `TenantBillingOverview`.

### Other server exports (`@moix197/payments/server`)

Compact index of the remaining runtime exports (all take injected deps; none touch Mongoose directly).

**Billing admin**
- `BILLING_ADMIN_ACTIONS` / `isBillingAdminActionName(value)` — the action-name table and its type guard (`BillingAdminActionName`).
- `BILLING_AUDIT_ACTIONS` — audit `action` keys per operator action (`BillingAuditAction`).
- `MANUAL_PAYMENT_PROVIDER` (`"manual"`) / `manualTransactionRef(auditLogId)` — provider value and `transactionId` (`manual:<auditLogId>`) of manual-payment transactions.
- Types `BillingOperator`, `BillingActionDeps`, `BillingActionResult`, `BillingReadDeps`.

**Invoice status and payment verification**
- `evaluatePaymentSufficiency`, `INVOICE_STATUS_TRANSITIONS`, `isInvoiceTransitionAllowed`, `resolveInvoiceStatus`, `invoiceStatusesAllowedToReach`, `isInvoiceChargeable`, `assertInvoiceChargeable` (see "Invoice payment integrity"); result types `PaymentSufficiencyResult`, `PaymentSufficiencyReason`.
- `isVerifiedPlatformTransaction`, `isAuditedManualTransaction`, `hasVerifiedPlatformPayment` (see "Platform subscription activation").

**Checkout helpers**
- `findOrCreatePaymentContact({ tenantId, userTenant, userToken, contactId?, models })` — resolves the payer `Contact` (by `contactId`, else by `userTenantId`, else auto-created from the token).
- `findOrCreatePaymentInvoice(params)` — fetches the invoice by `invoiceId` (throws when it is settled) or creates one with a dynamic parent.
- `CHECKOUT_PARENT_CATEGORIES` (`{ Plan: "plans", Project: "projects" }`), `isCheckoutParentModel(value)`, `resolveCheckoutParent({ parentModel?, parentId?, planId })` — allowlisted invoice parents for one-time checkout; `parentModel` defaults to `Plan` (then `parentId` must equal `planId`); returns `{ parentModel, parentId, category }` or `null` when invalid. Types `CheckoutParent`, `CheckoutParentModel`.
- `findOrReturnExistingPaymentSession({ type: "subscription", filters, models }, deps)` — returns a still-valid pending subscription session (tenant-pinned) so a duplicate checkout is not created.
- `initializePaymentProvider` (see above); `InitializeProviderParams`.

**Webhook processing**
- `processPaymentWebhook`, `determineInvoiceStatus` (proposes an invoice status from a transaction status; pass it through `resolveInvoiceStatus`), `parsePaymentReference({ referenceString, provider })` (`"tenantId:invoiceId"` from `custom_id` / `external_reference`; `null` when malformed), `updateSubscriptionFromWebhook` (find subscription, update fields, optionally its checkout session), `createRecurringInvoiceAndTransaction` (invoice + transaction for a recurring charge).
- `processPaypalWebhookEvent(params, deps)` — deprecated shim that maps a verified PayPal event onto `dispatchWebhookEvent`. Types `PayPalWebhookEvent`, `PaypalWebhookHandlerParams`, `PaypalWebhookHandlerDeps`, `PaypalWebhookHandlerResponse`.
- `dispatchWebhookEvent`, `RetryableWebhookError`, `WEBHOOK_RETRY_WINDOW_MS` (6h), `WEBHOOK_CLAIM_STALE_MS` (10 min); authority: `resolveWebhookMerchantAccount`, `findConnectedMerchantAccountById`, `buildWebhookAuthority`, `systemOnlyWebhookAuthority`, `scopeWebhookEventId` (types `WebhookAuthority`, `WebhookMerchantAccount`, `WebhookAccountResolution`).
- `findTransactionsByProviderPaymentId` (type `StoredTransaction`), `assertWriteMatched`.
- `ensurePaymentIndexes(models)`, `getPaymentIndexStatus(models)` (type `PaymentIndexStatus`: `ready` / `pending` / `failed` with `failedAttempts`, `errorCode`), `PaymentIndexesUnavailableError`. See "Payment unique-index gate".

**Payment unique-index gate** (`src/helpers/paymentIndexGate.ts`). Transaction and WebhookEvent writes are idempotent only through their unique indexes: Transaction `{ tenantId, transactionId }` and WebhookEvent `{ tenantId, provider, providerEventId }`. Mongoose autoIndex builds these indexes in the background. Nothing waits for that build, and a failed build is silent. So the write paths call `ensurePaymentIndexes(models)` before writing: `processPaymentWebhook`, `createRecurringInvoiceAndTransaction`, and `dispatchWebhookEvent` (which calls it before its dedupe claim). That call runs `createIndexes()` once per model per process. Until the build succeeds, these writes throw `PaymentIndexesUnavailableError`: webhooks get a non-2xx, so the provider retries. In base-app, the capture, checkout and subscription routes call `requirePaymentIndexes()` (`apps/base-app/src/lib/requirePaymentIndexes.ts`) before any write or provider call, so they answer 503 and never charge a buyer whose payment could not be recorded. Routes that don't create transactions or webhook events are unaffected, and so are the system bootstrap and its migrations. A failure is logged as `[payments] Payment unique index build failed` and reported as `paymentIndexes` by `GET /api/health/detailed`. A failed build is retried on a later write after a backoff (1 s, doubling, capped at 60 s). Once the duplicates are removed, payments recover without a restart. Find the duplicates (mongosh):

```js
db.transactions.aggregate([{ $group: { _id: { tenantId: "$tenantId", transactionId: "$transactionId" }, ids: { $push: "$_id" }, n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }])
db.webhookevents.aggregate([{ $group: { _id: { tenantId: "$tenantId", provider: "$provider", providerEventId: "$providerEventId" }, ids: { $push: "$_id" }, n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }])
```

Keep one row per group. For transactions, keep the row the invoice's `transactions` array references. Then delete the others.
- `formatExternalReference(tenantId, invoiceId?, subscriptionId?)` → `"<tenantId>:<id>"`; `parseExternalReference(ref)` → `{ tenantId, referenceId }` or `null`; `generateWebhookUrl(provider, baseUrl?)` → `<base>/api/webhooks/<provider>` (base falls back to `WEBHOOK_BASE_URL`, then `http://localhost:3000`).

**Providers and credentials**
- `PayPalProvider`, `MercadoPagoProvider` — the built-in `PaymentProvider` classes (each also has a static `validateCredentials`).
- `PAYPAL_FETCH_TIMEOUT_MS` (15 s, outbound REST calls), `PAYPAL_WEBHOOK_MAX_AGE_MS` (72 h replay window), `hasPlausiblePayPalTransmission(headers, now?)` (local pre-check of the `paypal-*` transmission headers before the verify call).
- `MERCADOPAGO_SIGNATURE_MAX_AGE_MS` (72 h), `buildMercadoPagoEventId(resourceId, status, lastUpdated)` → `<id>:<status>:<lastUpdated>` dedup key, so each state change of a resource is a distinct event.
- `validateMerchantAccountCredentials({ provider, credentials, mode? })` → `{ ok, error? }`, dispatches to the provider's static `validateCredentials` (throws for an unknown provider); `validateMercadoPagoCredentials(credentials)` / `validatePayPalCredentials(credentials)` — format type guards; `isValidCurrency(code)` (ARS, BRL, CLP, MXN, COP, PEN, UYU, USD).
- `toPublicMerchantAccount(account)` — projection safe for unauthenticated clients (`_id`, `tenantId`, `provider`, `mode`, `status`, currencies, and only `credentials.pp_client_id`).

**Subscriptions and billing periods**
- `getOrCreateBillingPlan(params, deps)` — provider billing plan for a `Plan`, cached in `Plan.meta`; `mapIntervalToProvider(interval, provider)`.
- `cancelProviderSubscription` (see above); `cancelPayPalSubscription` is its deprecated alias.
- `findProviderSubscriptionSession(subscriptionId, systemTenantId, getDataFromDb, models)` — the SYSTEM recurring checkout session holding the provider subscription id (`providerSessionId`; the subscription row stores none), **any status**: the `approved` one, else the newest; one-time sessions ignored. Used by `cancelProviderSubscription`, so a subscription the `activate-paid` fallback activated (session still `pending`) is cancelled at the provider too. The fallback now also approves that session (CAS `pending → approved`) when it activates.
- `calculatePeriodEnd(interval, intervalCount?, startDate?)`, `paidRenewalFields(subscription, paidAt)` (new period of one interval from `paidAt` and cleared comp marker), `calculateDaysBetween(start, end)` (ceil), `calculateDaysInInterval(interval, intervalCount?)`.
- `calculateProratedCharge(params)` — `(newPrice - oldPrice) × (daysRemaining / totalDays)`; `shouldProrate(oldPlan, newPlan)` — true only for upgrades. Types `ProratedChargeParams`, `ProratedChargeResult`.
- `updateTenantStatusFromPlan({ planId, tenantId, models }, { getDataFromDb, updateItemFromDb, secureBroadcast, isBillingEnabledForIndustry? })` — sets the tenant `paused` for no plan or the default plan (`getSystemDefaultPlanId()`: `SYSTEM_DEFAULT_PLAN_ID` when set, else the id resolved by the first-boot bootstrap), else `active` (`tenantStatusForPlan(planId)`; `null`, no change, when no default plan is resolved); moves `active` <-> `paused` and freezes an `inactive` tenant (`inactive -> paused`, so going inactive before the plan ends cannot dodge the freeze) but never turns `inactive` into `active` (`updated: false`); the owner cannot leave `paused` by hand (`TENANT_USER_TRANSITIONS`); no-op when already correct; the write is a compare-and-set on the status read (`updated: false` when another writer changed it first); broadcasts on change. **Billing-off industries:** when the optional `isBillingEnabledForIndustry(tenant.industry)` returns false it logs and returns `{ updated: false, newStatus: null, previousStatus }` with no write and no broadcast. It is the single billing status writer, so the lifecycle jobs, webhooks given the predicate, `lapseTenantForNonPayment`, `resolveTenantStatusForEndedSubscription` and the operator actions all inherit the skip; absent, every tenant is billed (today's behaviour). The app passes `billingMode(industry) !== "off"` (legacy and unknown industries count as billing on).
- `SUBSCRIPTION_QUEUE` (`"subscriptions"`), `initializeSubscriptionWorkers({ models, systemTenantId, isBillingEnabledForIndustry? })` — registers the worker and schedules the recurring jobs (`cancel-expired`, `activate-scheduled`, `cancel-paypal`, `expire-trials`, `activate-paid`, `cleanup-duplicate-active`, `cancel-superseded`, `sweep-unpaid-active`; cron from `QUEUE_SUBSCRIPTION_CRON`, default every 15 min). `activate-scheduled` activates only FREE (`price <= 0`) scheduled plans; a PAID one moves to `payment_session_pending` + `meta.awaitingCheckout`, pauses the tenant and emails the bill-to contact (`lapseTenantForNonPayment`). `cleanup-duplicate-active` ends duplicates through `markSubscriptionSuperseded`. `cancel-expired` cancels due `cancelAt` rows and expired comps, pauses their tenant unless another active paid plan remains, and finishes due `meta.pendingTenantSync` markers. `isBillingEnabledForIndustry` is forwarded to every job (`LifecycleDependencies`): the tenant status writer skips billing-off tenants, and `expire-trials` skips a trial whose populated tenant (`parent_id.industry`) is billing-off (no warning or expired email, no cancel, not counted). The jobs still register once per deployment; the check is one predicate call per tenant, no process state (same under `bullmq` and `inline`).

**Subscription payment integrity** (`supersededSubscriptions.ts`, `unpaidActiveSweep.ts`, `paymentRequiredLapse.ts`, `systemAudit.ts`)
- `markSubscriptionSuperseded({ subscription, supersededBy, reason, systemTenantId, models, now? }, { updateItemFromDb, secureBroadcast })` — compare-and-set `active → cancelled` (`cancelAt: now`) plus `meta.pendingProviderCancel` (skipped when `paypalCancelledAt` is already set); false when the row was no longer active.
- `cancelSupersededProviderSubscriptions(deps)` — the `cancel-superseded` job: retries `cancelProviderSubscription` for every flagged row each run (codes `cancelled` / `already_ended` / `no_provider_subscription` clear the flag; `no_provider_subscription` also writes a `billing.subscription.provider_cancel_skipped` SYSTEM audit record; failures keep it, error log, `ALERT` from `PROVIDER_CANCEL_ALERT_ATTEMPTS` = 5). A row flagged less than `PROVIDER_CANCEL_MIN_AGE_MS` (2 min) ago is skipped (`result.skipped`). Backoff: a row whose last attempt failed is skipped (`result.skipped`) until `providerCancelRetryDelayMs(attempts)` has passed (`PROVIDER_CANCEL_BACKOFF_BASE_MINUTES` = 15, doubling, `PROVIDER_CANCEL_BACKOFF_MAX_MINUTES` = 1440); `isProviderCancelDue(sub, now)`. Optional `now` argument.
- `sweepUnpaidActiveSubscriptions(deps, now?)` — the `sweep-unpaid-active` job; `findUnpaidActiveSubscriptions({ systemTenantId, getDataFromDb, models, now?, graceDays? })` (read only; also used by `npm run subscriptions:find-unpaid-active -w web_template`), `getUnpaidActiveQuery`, `resolveUnpaidSweepMode()` (`SUBSCRIPTION_UNPAID_SWEEP`: only `enforce` writes, default `report`), `resolveUnpaidGraceDays()` (`SUBSCRIPTION_UNPAID_GRACE_DAYS`, default `DEFAULT_UNPAID_GRACE_DAYS` = 3). Candidates: SYSTEM `active`, `price > 0`, not comp / trial / `unlimited`, no due `cancelAt`, `currentPeriodEnd` before now − grace, and no verified paid platform invoice with `periodEnd` after that threshold. Enforce: CAS (`status: "active"` + the read `currentPeriodEnd`) to `suspended` + `meta.unpaidLapse`, tenant `paused`, email, audit `billing.subscription.unpaid_lapse`.
- `lapseTenantForNonPayment(subscription, reason, deps)` — tenant `paused` via `updateTenantStatusFromPlan({ planId: null })` + best-effort email (`sendPaymentRequiredEmail`: `buildPaymentRequiredContent`, en/es, reason `scheduled_downgrade` | `unpaid_renewal`).
- `resolveTenantStatusForEndedSubscription(subscription, deps, now?)` (`EndedSubscriptionDeps`: `getDataFromDb`, `updateItemFromDb`, `secureBroadcast`, `models`, `systemTenantId`, optional `sendEmails`) — see "Tenant access"; returns the `updateTenantStatusFromPlan` result, or null (no tenant write) for a non-platform subscription, a running trial, or a due scheduled downgrade. `grantedTenantAccess(previousStatus)` (`active` / `suspended`: only ending such a row re-derives the tenant). `syncPendingTenantStatuses(deps, now?, batchSize = PENDING_TENANT_SYNC_BATCH)` (run by `cancel-expired`; bounded batch of due markers), `getPendingTenantSyncQuery(systemTenantId, now)`, `pendingTenantSyncMarker(reason, notBefore, now?)`, `failedPaymentPauseDate(subscription, deps, now?, graceDays?)` (async: latest verified paid period end + grace, or now), `latestVerifiedPaidPeriodEnd(params)` (`platformPaymentVerification.ts`), `findActivePlatformSubscription(tenantId, deps)`, `hasActivePaidPlatformSubscription(tenantId, deps)`, `isPlatformSubscription(subscription, systemTenantId)`; types `PendingTenantSync`, `TenantSyncReason`. `expireAwaitingCheckoutSubscriptions({ systemTenantId, parentId, models }, deps)` — marks the tenant's `meta.awaitingCheckout` rows `expired` (the subscription route calls it before creating a new checkout).
- `writeSystemAuditLog(input, { addItemToDb, models })` — SYSTEM-actor audit record (`actorUserId = SYSTEM_TENANT_ID`, `actorRole: "system"`); keys in `SYSTEM_BILLING_AUDIT_ACTIONS` (`billing.payment.refund_review`, `billing.subscription.unpaid_lapse`, `billing.subscription.provider_cancel_skipped`, `billing.subscription.paid_activation_refused`). `activationGuard.ts`: `checkActivation`, `coversCurrentPeriod`, `findOtherActiveSubscriptions`, `isAwaitingActivation`, `AWAITING_ACTIVATION_STATUSES`. `isEndedSubscriptionStatus(status)`.
- `resolveRecurringChargeExpectation(subscription, amount, currency)` → `{ sufficient, amountDue, kind: "full" | "proration" }` (`RecurringChargeKind`).

**Registry and document helpers** (client-safe entry too)
- `ProviderRegistry`, `providerRegistry` (see above).
- `isRecord`, `readJsonProperty`, `toDate`, `readStringField` — small guards/readers for untrusted JSON and db rows (`src/documents.ts`).
- Types: document shapes (`SubscriptionDoc`, `InvoiceDoc`, `TransactionDoc`, `PlanDoc`, `CheckoutSessionDoc`, `WebhookEventDoc`, `MerchantAccountDoc`, `TenantDoc`, `ContactDoc`, `AuditLogDoc`), injected db function types (`GetDataFromDb`, `AddItemToDb`, `UpdateItemFromDb`, `DeleteItemFromDb`, `AddItemsWithTransaction`, `SecureBroadcast`), and provider payload types (`MercadoPagoCredentials`, `PayPalCredentials`, `CreateCheckoutSessionParams`, `CheckoutSessionResponse`, `SubscriptionJobData`, …) from `src/types.ts`.

**Test helpers** (`@moix197/payments/testing`, test files only): `loadPaypalFixture(name)` / `listPaypalFixtures()` (PayPal webhook JSON fixtures), factories `makePlan`, `makeInvoice`, `makeTransaction`, `makeSubscription` (accept overrides), `__resetPaymentCounters()` (reset `seqId` / code counters), scenario builders `seedTenantWithActivePlan` and `seedTenantWithPendingInvoice`.

---

## Generic routes

All routes live under `apps/base-app/src/app/api/`. The payment routes resolve the provider **from the merchant account / checkout session**, never hardwiring PayPal.

| Route | Method | Purpose | Auth model |
|---|---|---|---|
| `/api/payments/checkout` | POST | Create a one-time checkout session (`createOneTimePayment`). Only `status: "active"` plans with a one-time interval (`once`/`unit`/`hour`); the charged amount/currency are the invoice's `amountDue`/`currency`; settled invoices are rejected. The invoice target is validated by `resolveCheckoutParent` (`src/helpers/checkoutParent.ts`): `parentModel` must be in `CHECKOUT_PARENT_CATEGORIES` (`Plan` — default, and `parentId` must equal `planId` — or `Project`), `parentId` an ObjectId string, and a non-plan parent must exist in the caller's tenant (`{ _id, tenantId }`); anything else (e.g. a platform `Subscription`/`Tenant`) is rejected before any DB read or provider call. `findOrCreatePaymentInvoice` also refuses to create an invoice for a non-allowlisted parent and to charge an existing `recurring` / subscription-linked invoice. | `customApiHandler` auth — `checkoutSessions:create`, system roles `owner`/`user`. (`requireUserWithRole` category is always `"userTenants"`.) |
| `/api/payments/capture` | POST | Capture an authorized one-time payment (`capturePayment`) and record it via `processPaymentWebhook` (sufficiency gate, sticky `paid`, idempotent transaction). Settled invoices are rejected before the provider call. | `customApiHandler` auth — `checkoutSessions:read`. |
| `/api/payments/subscription` | POST | Create / upgrade / downgrade a platform subscription. Only SYSTEM-tenant plans with `ownerType: "system"` and `status: "active"`. Proration is computed once and passed to `createSubscription`; a switch of a paid plan between monthly and yearly (another `interval` / `intervalCount`, whichever way the price moves) is refused before any write with 409 `errors.planPeriodSwitchUnavailable` (`isPaidPeriodSwitch`, `@moix197/helpers`; free to paid and paid to free are not switches); downgrades are fully provider-agnostic (schedule a future subscription, no provider API call; at its date a free plan activates, a paid one requires checkout, see `activate-scheduled`). Before creating a new subscription it expires the tenant's scheduled plan still awaiting checkout (`expireAwaitingCheckoutSubscriptions`). Duplicate pending subscriptions are caught by `findOrReturnExistingPaymentSession({ type: "subscription", filters: { tenantId: SYSTEM, planId, parent_id } })`, whose subscription and checkout-session reads are both pinned to `filters.tenantId`. | `customApiHandler` auth — `subscriptions:update` in the workspace being paid for (`body.activeTenant._id`), system roles `owner`/`user`: an ordinary workspace owner pays here, also while the workspace is paused. SYSTEM-tenant scoped. |
| `/api/webhooks/[provider]` | POST | Provider-to-server webhook: resolve provider from the `[provider]` path segment → `resolveWebhookMerchantAccount` (MercadoPago `?account=<id>`, else the system account) → `verifyWebhookSignature` with that account → `parseWebhookEvent` → `dispatchWebhookEvent` with `buildWebhookAuthority(...)`. | **NO user auth.** `verifyWebhookSignature` is the sole gate — an unregistered provider (404), an unknown/invalid `?account` (404), a missing system account, or a failed signature check (401) all reject before any DB write. |

---

## PayPal

`src/providers/paypal.ts`.

- **Webhook pre-validation** — `hasPlausiblePayPalTransmission(headers, now?)` runs before the OAuth + `verify-webhook-signature` round trip: all five `paypal-*` transmission headers present, `paypal-cert-url` is `https://` on `paypal.com`/`*.paypal.com`, and `paypal-transmission-time` within `PAYPAL_WEBHOOK_MAX_AGE_MS` (72h, PayPal's retry window). Failing any check returns `false` (route answers 401) with no outbound call. `PAYPAL_WEBHOOK_ID` unset still returns `false`.
- **Timeouts** — every outbound REST `fetch` uses `AbortSignal.timeout(PAYPAL_FETCH_TIMEOUT_MS)` (15s). Calls through the PayPal SDK client (`orders` create/capture/get) use the SDK's own HTTP client.
- `PAYMENT.SALE.COMPLETED` sales use the v1 amount shape (`amount.total` / `amount.currency`); the parser reads it, falling back to `value` / `currency_code`.

---

## MercadoPago

`src/providers/mercadopago.ts`. **Scope in v1: PLATFORM subscription billing only** (SYSTEM-tenant, ARS).

- **One-time payments are unsupported.** `createOneTimePayment`, `capturePayment`, and `getPaymentDetails` all `throw new Error("MercadoPago: one-time payments not supported in v1")`.
- **ARS-only.** `createSubscriptionPlan` retains the ARS guard and throws `MercadoPago subscriptions require ARS currency` immediately for any non-ARS plan currency.
- **SDK (`mercadopago` 3.x, native `fetch`, no runtime deps).** Every client is built with `MERCADOPAGO_REQUEST_OPTIONS` (module-private): 10 s timeout, 2 retries on 500/502/503/504 only, the SDK 2 budget (SDK 3 defaults to 60 s, 3 retries and retries 429). Write retries reuse one SDK-generated `X-Idempotency-Key`. SDK 3 throws typed `MercadoPagoError` subclasses (`MPNotFoundError`, `MPAuthenticationError`, ...); the provider reads their `message`, so its thrown error texts are unchanged. The SDK's own `WebhookSignatureValidator` is not used: `verifyWebhookSignature` stays the only signature check.

### No-plan hosted subscription flow

MercadoPago subscriptions use the **no-plan hosted flow** — no bound `PreApprovalPlan` is created:

- **`createSubscriptionPlan` is a no-op for MP.** It enforces the ARS guard and returns a sentinel `{ billingPlanId: "mp-noop", productId: undefined }` **without** calling `PreApprovalPlan.create` and **without** persisting anything to `Plan.meta`. (PayPal still implements a real `createSubscriptionPlan`.)
- **`createSubscription` builds an inline `auto_recurring` block** (`frequency`, `frequency_type`, `transaction_amount`, `currency_id`) from the `plan`, plus `reason: plan.name` and `status: "pending"`. (MP requires `reason` directly on the `PreApproval` in the no-plan flow — it previously lived on the `PreApprovalPlan`.) It sends **no** `preapproval_plan_id` and **no** `card_token_id`. This tells MP to return its own hosted card-capture page via `init_point`, which becomes `approvalUrl`.
- The route therefore passes `plan` to `createSubscription` on **every** path — new subscription *and* upgrade — because MP needs the plan's interval/price/currency to build `auto_recurring`. PayPal ignores `plan` on the non-proration path.
- `plan.interval` maps to the MP `frequency_type` vocabulary: `month→months`, `year→years`, `week→weeks`, `day→days`.

### Webhook authenticity — HMAC-SHA256 `x-signature`

`verifyWebhookSignature` performs real HMAC-SHA256 verification using the `mp_webhook_secret` credential field:

1. **Missing-secret guard** — if `mp_webhook_secret` is absent or empty, return `false`. Unsigned webhooks are **never** silently accepted.
2. Parse `x-signature` (`ts=<epoch>,v1=<hex>`). Reject a `ts` (seconds or ms) more than `MERCADOPAGO_SIGNATURE_MAX_AGE_MS` (72h) from now — replay window; replays inside it are absorbed by the dispatcher dedup.
   The dedup key (`providerEventId`) is `buildMercadoPagoEventId(id, status, lastUpdated)` of the **fetched** resource (PreApproval `last_modified` / Payment `date_last_updated`), so each real state change (authorized → cancelled, approved → refunded) is processed while redeliveries of an already-processed state are not.
3. Build the manifest `id:<data.id lowercased>;request-id:<x-request-id>;ts:<ts>;`.
4. Compute HMAC-SHA256(manifest, secret) and compare to `v1` with `crypto.timingSafeEqual` (never `===`). Length mismatch or any missing field → `false`.

The secret is never logged or returned.

### Two-redirect prorated-upgrade flow (Option B)

On an upgrade (when `params.proration` is present with `daysRemaining > 0`), `createSubscription` returns **both** URLs:

1. A single `PreApproval` whose inline `auto_recurring` carries `free_trial: { frequency: daysRemaining, frequency_type: "days" }` at the **full** new plan price, so the first full recurring charge lands at the next period boundary → `approvalUrl`. **No dynamic `PreApprovalPlan` is created** (no-plan hosted flow).
2. A one-off Checkout Pro `Preference` for the prorated difference (external reference suffixed `:proration`) → `prorationChargeUrl`.

When `daysRemaining === 0`, the `free_trial` key is **omitted entirely** and no `Preference` is created. The frontend sequences the redirects: **`prorationChargeUrl` first** (immediate prorated charge), then **`approvalUrl`** (recurring authorisation). For all other scenarios — and for PayPal in every case (PayPal handles proration natively via a two-cycle TRIAL+REGULAR plan) — `prorationChargeUrl` is `undefined`.

**Activation needs the PreApproval.** Paying the proration `Preference` alone never activates the upgrade: it moves the subscription to `pending_activation` and records a `chargeKind: "proration"` invoice covering only the rest of the current period (no period advance). The upgrade becomes `active` once the PreApproval is `authorized` (webhook `subscription.activated`, which approves the checkout session) **and** the proration is paid, in either order (an `authorized` webhook before the payment only approves the session); the `activate-paid` fallback accepts a MercadoPago proration payment only with that approved session. The activated upgrade keeps the old period end, where MP's first full charge lands; if that charge never comes, the unpaid sweep picks it up.

### `back_url` requirement

MercadoPago enforces a `back_url` on `PreApproval.create` (subscriber level). `createSubscription` passes `back_url: successUrl`. Because MP no longer creates a `PreApprovalPlan` (the no-op `createSubscriptionPlan`), there is **no plan-level `back_url` for MP** — `CreateSubscriptionPlanDeps.backUrl` is consumed only by PayPal's `createSubscriptionPlan`. PayPal ignores fields it does not use, so supplying `backUrl` is safe for all providers.

### `PAYMENTS_PUBLIC_BASE_URL` environment variable

| Priority | Source | Used when |
|---|---|---|
| 1 (highest) | `PAYMENTS_PUBLIC_BASE_URL` | Always, if set and absolute |
| 2 | `NEXT_PUBLIC_APP_URL` | Fallback — your canonical app URL |
| 3 | `origin` request header | Fallback — set by browsers on cross-origin requests |
| 4 | `x-forwarded-proto` + `host` headers | Last resort — composed by proxies/load balancers |

If none of these candidates is an absolute HTTP/HTTPS URL, `resolvePaymentBaseUrl` (from `@moix197/helpers`) throws and the error surfaces through `apiHandler` as a `500` with an actionable message.

**When to set `PAYMENTS_PUBLIC_BASE_URL`:** MercadoPago's sandbox requires the `back_url` to be a publicly reachable HTTPS URL. When developing locally (`http://localhost:3000`), the MP API rejects the URL with a 400. Use a public HTTPS tunnel (e.g., ngrok, Cloudflare Tunnel) and set:

```env
PAYMENTS_PUBLIC_BASE_URL=https://your-public-tunnel.example.com
```

The app continues to run on localhost; only the redirect URL MP receives changes. In staging and production, `NEXT_PUBLIC_APP_URL` or the request headers supply a valid public URL, so `PAYMENTS_PUBLIC_BASE_URL` is not required.

---

## Adding a New Provider

Two steps, no other code changes:

1. **Implement the `PaymentProvider` interface.** Create a class in `src/providers/<name>.ts` that `implements PaymentProvider`. Methods your provider cannot support should `throw new Error("…not supported")` (mirror `MercadoPagoProvider`'s one-time-payment stubs). `verifyWebhookSignature` must return `false` when its signing secret is absent. `parseWebhookEvent` must map native events into `CanonicalPaymentEvent` — reuse the existing canonical `type` values so the shared dispatcher needs no changes.

2. **Register the factory.** Add a `providerRegistry.register("<name>", ({ merchantAccount, tenantId }) => new YourProvider(...))` call in `src/providers/register.ts` (the server-only side-effect module). Once registered, `initializePaymentProvider`, the generic payment routes, and `/api/webhooks/<name>` resolve it automatically.

No route, dispatcher, or registry changes are required beyond these two steps.

---

## Testing

- **Unit:** `npm run test --workspace=packages/payments` (Vitest, DI-mocked DB).
- **Integration:** `npm run test:integration --workspace=packages/payments` (real test DB).

Provider methods are unit-testable in isolation because DB access is dependency-injected (`CreateSubscriptionPlanDeps`, `ParseWebhookEventDeps`, `WebhookDispatchDeps`) rather than imported directly.
