/**
 * SelectionGrid Item State Types
 *
 * Discriminated union pattern for representing all possible states of
 * an item in the SelectionGrid. This consolidates all boolean logic
 * into a single, type-safe state representation.
 */

import type { ReactNode } from "react";
import type { DataRecord, IdLike, PlanRecord } from "@moix197/helpers";

/** Reference to a plan on a subscription: an id, or a populated plan carrying `_id`. */
export type PlanRef = string | { readonly _id?: IdLike; toString(): string };

/** The item the user currently holds (a plan, or the subscription that carries its fields). */
export interface CurrentGridItem extends DataRecord {
    cancelAt?: Date | string;
}

/** An item (plan) the grid shows. */
export interface GridItem extends CurrentGridItem {
    _id: string;
    interval?: string | null;
}

/** A subscription of the active tenant (active, scheduled or pending). */
export interface SubscriptionRecord extends DataRecord {
    _id?: IdLike;
    planId?: PlanRef;
    planName?: string;
    price?: number | string;
    interval?: string | null;
    intervalCount?: number;
    approvalUrl?: string | null;
    status?: string;
    scheduledActivationDate?: Date | string;
}

/** A plan as the wrapper groups it by currency (`groupPlansByCurrency`). */
export type PlanItem = GridItem & PlanRecord;

/** The extra choice an item needs (a merchant account / payment provider). */
export interface SelectionExtra extends DataRecord {
    _id: string;
    provider?: string;
    credentials?: { pp_client_id?: string };
}

/** A connected payment provider account (the shape `getEligibleMerchantAccounts` filters). */
export interface MerchantAccountRecord extends SelectionExtra {
    provider: string;
    status: string;
    supportedCurrencies?: string[];
}

/** A pending checkout session; links a pending subscription to its approval URL. */
export interface CheckoutSessionRecord extends DataRecord {
    targetId?: IdLike;
    approvalUrl?: string;
}

/** Result handed to `actionConfig.onSuccess`: an API response, or `{ data: { id } }` after PayPal. */
export interface SelectionActionResult {
    err?: boolean;
    message?: string;
    data?: DataRecord;
    /** Approved at PayPal, which activates it a moment later with a message of its own. */
    awaitsActivation?: boolean;
}

/**
 * The core state type for a SelectionGrid item.
 * Only one state can be active at a time.
 */
export type SelectionGridItemStateType =
    | { type: "current" }
    | { type: "scheduled" }
    | { type: "pending_payment"; approvalUrl: string }
    | { type: "downgrade" }
    | { type: "upgrade_blocked" }
    | { type: "downgrade_blocked" }
    | { type: "period_switch_blocked" }
    | { type: "available" };

/**
 * Badge display state
 */
export type BadgeType = "current" | "scheduled" | "popular" | "none";

/**
 * Card styling configuration computed from state
 */
export interface CardStyles {
    border: string;
    background: string;
    hover: string;
    ring: string;
}

/**
 * Button state configuration computed from state
 */
export interface ButtonState {
    text: string | undefined;
    disabled: boolean;
    className: string;
    requiresConfirmation: boolean;
    confirmationData?: {
        titleText: string;
        bodyText: string;
        confirmText: string;
        actionColor: string;
    };
}

/**
 * Complete computed UI state for a single SelectionGrid item.
 * This object contains everything needed to render the item card.
 */
export interface SelectionGridItemUIState {
    // Core state (discriminated union)
    state: SelectionGridItemStateType;

    // Display values extracted from item (config-driven paths: rendered
    // values are narrowed to ReactNode, price/currency stay raw)
    title: ReactNode;
    subtitle: ReactNode;
    price: unknown;
    currency: unknown;
    badge: ReactNode;
    features: ReactNode[];
    interval: string | null;

    // Computed styling
    cardStyles: CardStyles;
    badgeType: BadgeType;

    // Button state
    button: ButtonState;

    // Raw flags for edge cases (if needed)
    flags: {
        isCurrent: boolean;
        isScheduled: boolean;
        hasPendingPayment: boolean;
        isDowngrade: boolean;
        hasScheduledChange: boolean;
    };
}

/**
 * Context passed to computeItemState for determining state
 */
export interface ItemStateContext {
    activeSubscription?: SubscriptionRecord;
    scheduledSubscription?: SubscriptionRecord | null;
    pendingSubscriptions?: SubscriptionRecord[];
    resolvedCurrentItem?: CurrentGridItem;
    priceField?: string;
}

/**
 * Action configuration for button behavior
 */
export interface ActionConfigForState {
    actionLabel?: string;
    currentLabel?: string;
    downgradeLabel?: string;
}

/**
 * Display configuration for extracting item values
 */
export interface DisplayConfigForState {
    titleField?: string;
    subtitleField?: string;
    priceField?: string;
    currencyField?: string;
    featuresField?: string | readonly string[];
    badgeField?: string;
}
