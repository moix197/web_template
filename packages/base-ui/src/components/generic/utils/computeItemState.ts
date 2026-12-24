import type { ReactNode } from "react";
import { getByPath } from "@moix197/helpers";
import { interpolate, uiStrings, type Locale } from "@moix197/i18n";
import { isPaidPeriodSwitch } from "@moix197/helpers/src/billingPeriod";
import { toRenderableNode } from "../../../utils/pathValue";
import type { IdLike } from "@moix197/helpers";
import type {
    SelectionGridItemStateType,
    SelectionGridItemUIState,
    ItemStateContext,
    ActionConfigForState,
    DisplayConfigForState,
    CardStyles,
    ButtonState,
    BadgeType,
    CurrentGridItem,
    GridItem,
    PlanRef,
    SubscriptionRecord,
} from "../types/selectionGridTypes";

/**
 * Determines if selecting an item would be a downgrade (lower price)
 */
/** Id of a subscription's plan reference (the populated plan's `_id`, else the reference itself). */
function planRefId(ref: PlanRef | undefined): IdLike | undefined {
    if (typeof ref === "string") return ref;
    return ref?._id || ref;
}

function isDowngrade(
    item: GridItem,
    resolvedCurrentItem: CurrentGridItem | undefined,
    priceField?: string
): boolean {
    if (!resolvedCurrentItem || !priceField) return false;
    const currentPrice = getByPath(resolvedCurrentItem, priceField);
    const selectedPrice = getByPath(item, priceField);
    return isLessThan(selectedPrice, currentPrice);
}

/**
 * `a < b` compared numerically (prices may arrive as strings, where `"9" < "10"`
 * would be false alphabetically). A non-numeric value never compares as lower.
 */
function isLessThan(a: unknown, b: unknown): boolean {
    return Number(a) < Number(b);
}

/**
 * Finds a pending subscription for a specific plan ID
 */
function getPendingSubscriptionByPlanId(
    planId: string,
    pendingSubscriptions?: SubscriptionRecord[]
): SubscriptionRecord | null | undefined {
    if (!pendingSubscriptions || !Array.isArray(pendingSubscriptions)) {
        return null;
    }
    return pendingSubscriptions.find((sub) => {
        const subPlanId = planRefId(sub.planId);
        return (
            subPlanId &&
            (subPlanId === planId ||
                subPlanId.toString() === planId.toString())
        );
    });
}

/** Open checkouts that can still be paid: not those the server refuses because they change the billing period. */
export function getPayablePendingSubscriptions(
    activeSubscription: SubscriptionRecord | null | undefined,
    pendingSubscriptions: SubscriptionRecord[] | undefined
): SubscriptionRecord[] {
    return (pendingSubscriptions ?? []).filter((sub) => !isPaidPeriodSwitch(activeSubscription, sub));
}

/**
 * Determines the core state type for an item
 */
function determineItemState(
    item: GridItem,
    context: ItemStateContext
): SelectionGridItemStateType {
    const {
        activeSubscription,
        scheduledSubscription,
        pendingSubscriptions,
        resolvedCurrentItem,
        priceField,
    } = context;

    // Check if this is the current item
    const isCurrent = item?._id === activeSubscription?.planId;
    if (isCurrent) {
        return { type: "current" };
    }

    // Check if this is scheduled
    const scheduledPlanId = planRefId(scheduledSubscription?.planId);
    const isScheduled =
        scheduledPlanId &&
        (scheduledPlanId === item._id ||
            scheduledPlanId.toString() === item._id.toString());
    if (isScheduled) {
        return { type: "scheduled" };
    }

    // The server refuses monthly <-> yearly, also for a checkout still open
    if (isPaidPeriodSwitch(activeSubscription, item)) {
        return { type: "period_switch_blocked" };
    }

    // Check for pending payment
    const pendingSubscription = getPendingSubscriptionByPlanId(
        item._id,
        pendingSubscriptions
    );
    if (pendingSubscription?.approvalUrl) {
        return {
            type: "pending_payment",
            approvalUrl: pendingSubscription.approvalUrl,
        };
    }

    // Check if this is a downgrade
    const isDowngradeAction = isDowngrade(item, resolvedCurrentItem, priceField);

    // Check if upgrade is blocked (has scheduled change)
    const isUpgradeBlocked =
        !isDowngradeAction &&
        scheduledSubscription &&
        !pendingSubscription?.approvalUrl;
    if (isUpgradeBlocked) {
        return { type: "upgrade_blocked" };
    }

    // Check if downgrade is blocked (has pending payments)
    const isDowngradeBlocked =
        isDowngradeAction &&
        getPayablePendingSubscriptions(activeSubscription, pendingSubscriptions).length > 0;
    if (isDowngradeBlocked) {
        return { type: "downgrade_blocked" };
    }

    // Check if this is a downgrade action
    if (isDowngradeAction) {
        return { type: "downgrade" };
    }

    // Default: available for selection
    return { type: "available" };
}

/**
 * Extracts display values from an item based on display config
 */
function extractDisplayValues(
    item: GridItem,
    displayConfig: DisplayConfigForState
): {
    title: ReactNode;
    subtitle: ReactNode;
    price: unknown;
    currency: unknown;
    badge: ReactNode;
    features: ReactNode[];
    interval: string | null;
} {
    const title = toRenderableNode(getByPath(item, displayConfig.titleField)) || "";
    const subtitle = displayConfig.subtitleField
        ? toRenderableNode(getByPath(item, displayConfig.subtitleField))
        : null;
    const price = displayConfig.priceField
        ? (getByPath(item, displayConfig.priceField) ?? null)
        : null;
    const currency = displayConfig.currencyField
        ? (getByPath(item, displayConfig.currencyField) ?? "")
        : "$";
    const badge = displayConfig.badgeField
        ? toRenderableNode(getByPath(item, displayConfig.badgeField))
        : null;
    const interval = item.interval || null;

    // Features can be array or single field
    let features: ReactNode[] = [];
    if (displayConfig.featuresField) {
        if (typeof displayConfig.featuresField === "string") {
            const value = getByPath(item, displayConfig.featuresField);
            features = Array.isArray(value) ? value.map(toRenderableNode) : [];
        } else {
            features = displayConfig.featuresField
                .map((field) => toRenderableNode(getByPath(item, field)))
                .filter(Boolean);
        }
    }

    return { title, subtitle, price, currency, badge, features, interval };
}

/**
 * Computes card styling based on state
 */
function getCardStyles(
    state: SelectionGridItemStateType,
    badge: ReactNode
): CardStyles {
    const baseStyles: CardStyles = {
        border: "border-gray-200 dark:border-gray-700",
        background: "",
        hover: "hover:border-blue-300 dark:hover:border-blue-700",
        ring: badge === "Popular" ? "ring-2 ring-blue-500 scale-105" : "",
    };

    switch (state.type) {
        case "current":
            return {
                ...baseStyles,
                border: "border-blue-500",
                background: "bg-blue-50 dark:bg-blue-900/20",
                hover: "",
            };
        case "scheduled":
            return {
                ...baseStyles,
                border: "border-yellow-500",
                background: "bg-yellow-50 dark:bg-yellow-900/20",
                hover: "",
            };
        default:
            return baseStyles;
    }
}

/**
 * Determines badge type for display
 */
function getBadgeType(
    state: SelectionGridItemStateType,
    badge: ReactNode
): BadgeType {
    if (state.type === "current") return "current";
    if (state.type === "scheduled") return "scheduled";
    if (badge === "Popular") return "popular";
    return "none";
}

/**
 * Computes button state based on item state
 */
function getButtonState(
    state: SelectionGridItemStateType,
    title: ReactNode,
    actionConfig: ActionConfigForState,
    context: {
        scheduledSubscription?: SubscriptionRecord | null;
        hasScheduledChange: boolean;
    },
    locale: Locale
): ButtonState {
    const texts = uiStrings.planPicker;
    const names = {
        plan: title,
        scheduled:
            context.scheduledSubscription?.planName || texts.anotherPlan[locale],
    };

    switch (state.type) {
        case "current":
            return {
                text: actionConfig.currentLabel || texts.current[locale],
                disabled: true,
                className: "",
                requiresConfirmation: false,
            };

        case "scheduled":
            return {
                text: texts.cancelScheduled[locale],
                disabled: false,
                className: "",
                requiresConfirmation: true,
                confirmationData: {
                    titleText: interpolate(texts.cancelScheduledTitle[locale], names),
                    bodyText: interpolate(texts.cancelScheduledBody[locale], names),
                    confirmText: texts.cancelScheduled[locale],
                    actionColor: "!bg-red-600",
                },
            };

        case "pending_payment":
            return {
                text: texts.completePayment[locale],
                disabled: false,
                className: "!bg-orange-600 hover:!bg-orange-700",
                requiresConfirmation: false,
            };

        case "downgrade":
            return {
                text: actionConfig.downgradeLabel || texts.downgrade[locale],
                disabled: false,
                className: "",
                requiresConfirmation: true,
                confirmationData: {
                    titleText: interpolate(texts.downgradeTitle[locale], names),
                    bodyText: interpolate(texts.downgradeBody[locale], names),
                    confirmText: texts.confirmDowngrade[locale],
                    actionColor: "!bg-blue-600",
                },
            };

        case "upgrade_blocked":
            return {
                text: texts.cancelScheduledFirst[locale],
                disabled: true,
                className: "",
                requiresConfirmation: false,
            };

        case "downgrade_blocked":
            return {
                text: texts.completePendingFirst[locale],
                disabled: true,
                className: "",
                requiresConfirmation: false,
            };

        case "period_switch_blocked":
            return {
                text: texts.periodSwitchButton[locale],
                disabled: true,
                className: "",
                requiresConfirmation: false,
            };

        case "available":
            // If there's a scheduled change, upgrading will cancel it
            if (context.hasScheduledChange) {
                return {
                    text: actionConfig.actionLabel,
                    disabled: false,
                    className: "",
                    requiresConfirmation: true,
                    confirmationData: {
                        titleText: interpolate(texts.changeTitle[locale], names),
                        bodyText: interpolate(texts.changeBody[locale], names),
                        confirmText: texts.proceed[locale],
                        actionColor: "!bg-blue-600",
                    },
                };
            }
            return {
                text: actionConfig.actionLabel,
                disabled: false,
                className: "",
                requiresConfirmation: false,
            };
    }
}

/**
 * Main function: Computes all UI state for a SelectionGrid item.
 *
 * Call this once per item in the map loop, then render from the result.
 */
export function computeItemState(
    item: GridItem,
    displayConfig: DisplayConfigForState,
    actionConfig: ActionConfigForState,
    context: ItemStateContext,
    locale: Locale = "en"
): SelectionGridItemUIState {
    // 1. Determine the core state type
    const state = determineItemState(item, context);

    // 2. Extract display values
    const displayValues = extractDisplayValues(item, displayConfig);

    // 3. Compute card styles
    const cardStyles = getCardStyles(state, displayValues.badge);

    // 4. Determine badge type
    const badgeType = getBadgeType(state, displayValues.badge);

    // 5. Compute raw flags for edge cases
    const isCurrent = state.type === "current";
    const isScheduled = state.type === "scheduled";
    const hasPendingPayment = state.type === "pending_payment";
    const isDowngradeState = state.type === "downgrade";

    // Has scheduled change means there's a scheduled subscription but this item is not it
    const hasScheduledChange =
        !!context.scheduledSubscription &&
        state.type !== "scheduled" &&
        state.type !== "downgrade";

    // 6. Compute button state
    const button = getButtonState(state, displayValues.title, actionConfig, {
        scheduledSubscription: context.scheduledSubscription,
        hasScheduledChange,
    }, locale);

    return {
        state,
        ...displayValues,
        cardStyles,
        badgeType,
        button,
        flags: {
            isCurrent,
            isScheduled,
            hasPendingPayment,
            isDowngrade: isDowngradeState,
            hasScheduledChange,
        },
    };
}

// Re-export for convenience
export { getPendingSubscriptionByPlanId, isDowngrade, extractDisplayValues };
