import { readPropertyStrict } from "../propertyAccess";

// =============================================
// LIFECYCLE STATUS
// For entities that can be enabled/disabled
// Models: Contact, ExpenseTemplate, Tenant, Addon
// =============================================
export const LifecycleStatusValues = ["active", "inactive", "paused"] as const;
export type LifecycleStatus = (typeof LifecycleStatusValues)[number];

/**
 * Tenant status changes allowed through the generic update routes (tenants
 * `beforeUpdate` `validateStatusTransition` hook). `paused` is the billing
 * freeze written by the subscription lifecycle (`updateTenantStatusFromPlan`);
 * entering or leaving it by hand would bypass billing, so only billing jobs
 * and the audited operator action (`reactivateTenant`, @moix197/payments)
 * change it. Self-transitions: the form re-submits the current status.
 */
export const TENANT_USER_TRANSITIONS: Readonly<Record<LifecycleStatus, readonly LifecycleStatus[]>> = {
    active: ["active", "inactive"],
    inactive: ["inactive", "active"],
    paused: ["paused"],
};

// =============================================
// PAYMENT STATUS (Consolidated)
// For all payment-related documents
// Models: Invoice, Transaction, Payments
// Note: unpaid = not paid yet (no attempt), pending = payment in progress
// =============================================
export const PaymentStatusValues = [
    "pending",
    "paid",
    "unpaid",
    "failed",
    "void",
    "refunded",
] as const;
export type PaymentStatus = (typeof PaymentStatusValues)[number];

/**
 * Invoice status changes a tenant user may make by hand through the generic
 * update routes (enforced by the invoices `beforeUpdate`
 * `validateStatusTransition` hook, which also only matches tenant-issued
 * one-time customer invoices, never platform/subscription invoices).
 * Provider-derived moves are absent: users never set `failed`, never move
 * `paid` back (so never paid -> pending), and `paid` is reachable only from
 * `pending`/`unpaid` (an offline payment). `paid -> refunded` records an
 * offline refund (bookkeeping only, no provider call); `refunded` is final.
 * Every move here must also be allowed by the provider-driven
 * `INVOICE_STATUS_TRANSITIONS` (@moix197/payments). Self-transitions are
 * listed because the form re-submits the current status on every save.
 */
export const INVOICE_USER_TRANSITIONS: Readonly<Record<PaymentStatus, readonly PaymentStatus[]>> = {
    pending: ["pending", "unpaid", "paid", "void"],
    unpaid: ["unpaid", "pending", "paid", "void"],
    failed: ["failed", "void"],
    void: ["void"],
    paid: ["paid", "refunded"],
    refunded: ["refunded"],
};

// =============================================
// SUBSCRIPTION STATUS
// Models: Subscription (keep in sync with its `status` enum)
// =============================================
export const SubscriptionStatusValues = [
    "active",
    "pending",
    "payment_session_pending",
    "pending_activation",
    "paused",
    "suspended",
    "cancelled",
    "scheduled",
    "expired",
] as const;
export type SubscriptionStatus = (typeof SubscriptionStatusValues)[number];

// =============================================
// REQUEST STATUS (Consolidated Approval + Invite)
// For invites, interests, any approval/request workflow
// Models: Invite, Interest
// Note: accepted = approved/used, declined = rejected by recipient/approver
// =============================================
export const RequestStatusValues = [
    "pending",
    "accepted",
    "declined",
    "withdrawn",
    "expired",
    "revoked",
] as const;
export type RequestStatus = (typeof RequestStatusValues)[number];

/**
 * Interest (application) status changes allowed through the generic update
 * routes (interests `beforeUpdate` `validateStatusTransition` hook): an
 * owner answers a pending application once. Every other status is terminal
 * and there is no self-transition, so re-sending `accepted` cannot re-run
 * the acceptance hooks, notifications and emails.
 */
export const INTEREST_USER_TRANSITIONS: Readonly<Partial<Record<RequestStatus, readonly RequestStatus[]>>> = {
    pending: ["accepted", "declined"],
};

// =============================================
// MEMBERSHIP STATUS
// For user memberships
// Models: UserTenant
// =============================================
export const MembershipStatusValues = [
    "invited",
    "active",
    "paused",
    "banned",
] as const;
export type MembershipStatus = (typeof MembershipStatusValues)[number];

// =============================================
// CONNECTION STATUS
// For external integrations
// Models: MerchantAccounts
// =============================================
export const ConnectionStatusValues = ["connected", "disconnected"] as const;
export type ConnectionStatus = (typeof ConnectionStatusValues)[number];

// =============================================
// DELIVERABLE STATUS
// For applied deliverable delivery workflow
// Models: AppliedDeliverable
// draft → in_progress → sent → approved (or revision → in_progress)
// =============================================
export const DeliverableStatusValues = [
    "draft",
    "in_progress",
    "sent",
    "approved",
    "revision",
] as const;
export type DeliverableStatus = (typeof DeliverableStatusValues)[number];

// =============================================
// UNIVERSAL HELPER FUNCTIONS
// These work across all status types
// =============================================

/**
 * Check if status represents an "active" state (works across types)
 * @example isActiveStatus("active") // true
 * @example isActiveStatus("paid") // true
 * @example isActiveStatus("pending") // false
 */
export function isActiveStatus(status: string): boolean {
    return ["active", "connected", "paid", "accepted", "approved"].includes(status);
}

/**
 * Check if status represents a "pending" state awaiting action
 * @example isPendingStatus("pending") // true
 * @example isPendingStatus("invited") // true
 * @example isPendingStatus("active") // false
 */
export function isPendingStatus(status: string): boolean {
    return ["pending", "invited", "unpaid"].includes(status);
}

/**
 * Check if status represents an "inactive" state (but not terminal)
 * @example isInactiveStatus("inactive") // true
 * @example isInactiveStatus("paused") // true
 * @example isInactiveStatus("banned") // false (terminal)
 */
export function isInactiveStatus(status: string): boolean {
    return ["inactive", "paused", "disconnected"].includes(status);
}

/**
 * Check if status represents a "terminal" state (no further transitions expected)
 * @example isTerminalStatus("expired") // true
 * @example isTerminalStatus("banned") // true
 * @example isTerminalStatus("pending") // false
 */
export function isTerminalStatus(status: string): boolean {
    return [
        "expired",
        "void",
        "declined",
        "withdrawn",
        "revoked",
        "banned",
        "failed",
        "refunded",
    ].includes(status);
}

/**
 * Check if status allows modifications to the entity
 * @example isEditableStatus("active") // true
 * @example isEditableStatus("void") // false
 */
export function isEditableStatus(status: string): boolean {
    return !["void", "expired", "banned", "refunded"].includes(status);
}

// =============================================
// LIFECYCLE STATUS HELPERS
// =============================================

/** Check if lifecycle status is active */
export const isLifecycleActive = (s: LifecycleStatus): boolean => s === "active";

/** Check if lifecycle status is operational (active or paused, not inactive) */
export const isLifecycleOperational = (s: LifecycleStatus): boolean =>
    s !== "inactive";

// =============================================
// PAYMENT STATUS HELPERS
// =============================================

/** Check if payment was successful */
export const isPaymentSuccessful = (s: PaymentStatus): boolean => s === "paid";

/** Check if payment is awaiting (pending or unpaid) */
export const isPaymentAwaiting = (s: PaymentStatus): boolean =>
    s === "pending" || s === "unpaid";

/** Check if payment reached a final state */
export const isPaymentFinal = (s: PaymentStatus): boolean =>
    ["paid", "failed", "void", "refunded"].includes(s);

// =============================================
// REQUEST STATUS HELPERS
// =============================================

/** Check if request is pending */
export const isRequestPending = (s: RequestStatus): boolean => s === "pending";

/** Check if request was accepted/approved */
export const isRequestPositive = (s: RequestStatus): boolean => s === "accepted";

/** Check if request was rejected/withdrawn/revoked */
export const isRequestNegative = (s: RequestStatus): boolean =>
    ["declined", "withdrawn", "revoked", "expired"].includes(s);

// =============================================
// MEMBERSHIP STATUS HELPERS
// =============================================

/** Check if member has active access */
export const isMemberActive = (s: MembershipStatus): boolean => s === "active";

/** Check if member is restricted (banned or paused) */
export const isMemberRestricted = (s: MembershipStatus): boolean =>
    s === "banned" || s === "paused";

// =============================================
// CONNECTION STATUS HELPERS
// =============================================

/** Check if connection is active */
export const isConnected = (s: ConnectionStatus): boolean => s === "connected";

// =============================================
// MAILBOX STATUS
// For email inbox items
// unread → read → archived (user actions, forward-only)
// =============================================
export const MailboxStatusValues = ["unread", "read", "archived"] as const;
export type MailboxStatus = (typeof MailboxStatusValues)[number];
// State machine: unread → read → archived (user actions, forward-only)

// =============================================
// EMAIL INGESTION STATUS
// For email ingestion pipeline
// pending → processing → ingested | error → pending (retry)
// =============================================
export const EmailIngestionStatusValues = ["pending", "processing", "ingested", "error"] as const;
export type EmailIngestionStatus = (typeof EmailIngestionStatusValues)[number];
// pending → processing → ingested | error → pending (retry)

// =============================================
// INTEGRATION SYNC STATUS
// For external integration sync state
// =============================================
export const IntegrationSyncStatusValues = ["ok", "needsResync", "syncError"] as const;
export type IntegrationSyncStatus = (typeof IntegrationSyncStatusValues)[number];

export const isMailboxRead = (s: MailboxStatus): boolean => s !== "unread";
export const isEmailIngested = (s: EmailIngestionStatus): boolean => s === "ingested";
export const isEmailFailed = (s: EmailIngestionStatus): boolean => s === "error";

// =============================================
// JOB STATUS
// For background job / queue task outcomes
// =============================================
export const JobStatusValues = ["completed", "failed", "throttled"] as const;
export type JobStatus = (typeof JobStatusValues)[number];

// =============================================
// ACTIVITY OUTCOME
// How a recorded write ended. Model: UserActivity
// refused = 4xx answer (permission, validation, not found, rate limit);
// failed = 5xx; partial = a bulk write where some items failed
// =============================================
export const ActivityOutcomeValues = ["success", "partial", "refused", "failed"] as const;
export type ActivityOutcome = (typeof ActivityOutcomeValues)[number];

/** Outcome of a request that was answered with HTTP `status`. */
export function activityOutcomeFromStatus(status: number): ActivityOutcome {
    if (status >= 500) return "failed";
    return status >= 400 ? "refused" : "success";
}

// =============================================
// MIGRATION RUN STATUS
// For the claimed-once database migration runner
// running → completed | failed → running (reclaimed); expired running lease → running
// =============================================
export const MigrationRunStatusValues = ["running", "completed", "failed"] as const;
export type MigrationRunStatus = (typeof MigrationRunStatusValues)[number];

/** Accepts a raw stored value (unknown rows read as not completed). */
export const isMigrationCompleted = (s: unknown): boolean => s === "completed";

// =============================================
// DIGEST STATUS
// For one person's daily notification summary
// pending → sent | failed → pending (retried) | skipped (nothing left to send)
// A `pending` one is never sent again: it may have gone out.
// =============================================
export const DigestStatusValues = ["pending", "sent", "failed", "skipped"] as const;
export type DigestStatus = (typeof DigestStatusValues)[number];

// =============================================
// STATUS TRANSITION HELPERS
// Shared by frontend (select filtering) and backend (validation)
// =============================================

export function isTransitionAllowed(
    allowedTransitions: Readonly<Partial<Record<string, readonly string[]>>>,
    currentStatus: string,
    newStatus: string,
): boolean {
    const allowed = allowedTransitions[currentStatus] ?? [];
    return allowed.includes(newStatus);
}

/** Options are `{ value, ... }` objects or bare values. */
export function filterOptionsByAllowedTransitions<TOption>(
    options: readonly TOption[],
    allowedTransitions: Readonly<Partial<Record<string, readonly string[]>>> | undefined,
    currentValue: string | undefined,
): readonly TOption[] {
    if (!allowedTransitions || !currentValue) return options;
    const allowed = allowedTransitions[currentValue] ?? [];
    return options.filter((opt) => {
        const val = readPropertyStrict(opt, "value") ?? opt;
        return val === currentValue || allowed.some((status) => status === val);
    });
}
