/**
 * SelectionGrid Item State Types
 *
 * Discriminated union pattern for representing all possible states of
 * an item in the SelectionGrid. This consolidates all boolean logic
 * into a single, type-safe state representation.
 */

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
    text: string;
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

    // Display values extracted from item
    title: string;
    subtitle: string | null;
    price: number | null;
    currency: string;
    badge: string | null;
    features: string[];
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
    activeSubscription?: any;
    scheduledSubscription?: any;
    pendingSubscriptions?: any[];
    resolvedCurrentItem?: any;
    priceField?: string;
}

/**
 * Action configuration for button behavior
 */
export interface ActionConfigForState {
    actionLabel: string;
    currentLabel?: string;
    downgradeLabel?: string;
}

/**
 * Display configuration for extracting item values
 */
export interface DisplayConfigForState {
    titleField: string;
    subtitleField?: string;
    priceField?: string;
    currencyField?: string;
    featuresField?: string | string[];
    badgeField?: string;
}
