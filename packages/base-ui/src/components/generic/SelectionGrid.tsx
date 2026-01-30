"use client";

import { useState } from "react";
import { postCall } from "../../utils/helpers";
import { useNotificationActions } from "@moix197/notifications";
import { SolidButton } from "../buttons/GeneralButtons";
import { PayPalButton } from "../payments/PayPalButton";
import { GenericModal } from "../modals/GenericModal";
import { ExpiryAlert } from "../alerts/ExpiryAlert";
import { ScheduledItemAlert } from "../alerts/ScheduledItemAlert";
import { PendingPaymentAlert } from "../alerts/PendingPaymentAlert";
import { getByPath } from "@moix197/helpers";

export interface SelectionGridProps {
    // Data (generic)
    items: any[];
    currentItemId?: string;
    currentItem?: any; // Current item object (needed to detect downgrades)
    activeTenant?: any; // Required for PayPalButton integration

    // Subscription data from parent (prevents duplicate queries)
    activeSubscription?: any;
    scheduledSubscription?: any;
    pendingSubscriptions?: any[];

    // Display configuration
    displayConfig: {
        titleField: string;
        subtitleField?: string;
        priceField?: string;
        currencyField?: string;
        featuresField?: string | string[];
        badgeField?: string;
        imageField?: string;
    };

    // Action configuration
    actionConfig: {
        endpoint: string;
        actionLabel: string;
        currentLabel?: string;
        downgradeLabel?: string; // Optional label for downgrade action
        payload: (item: any, extra?: any) => any;
        requiresExtraSelection?: {
            dataKey: string;
            label: string;
            displayField: string;
            iconField?: string;
        };
        usePayPalButton?: boolean; // Use PayPalButton component instead of direct API call
        paypalButtonMode?: "one-time" | "subscription"; // PayPal button mode
        onSuccess?: (result: any) => void;
    };

    // Styling
    showCurrentBadge?: boolean;

    // Extra data (for requiresExtraSelection)
    extraData?: any[];
}

export function SelectionGrid({
    items,
    currentItemId,
    currentItem,
    activeTenant,
    activeSubscription,
    scheduledSubscription,
    pendingSubscriptions,
    displayConfig,
    actionConfig,
    showCurrentBadge = true,
    extraData,
}: SelectionGridProps) {
    const { showNotification } = useNotificationActions();
    const [isLoading, setIsLoading] = useState(false);
    const [processing, setProcessing] = useState(false);
    const [selectedItem, setSelectedItem] = useState<any>(null);
    const [selectedExtra, setSelectedExtra] = useState<any>(null);
    const [showExtraModal, setShowExtraModal] = useState(false);

    // Use provided currentItem or find it from items
    const resolvedCurrentItem =
        currentItem || items?.find((i) => i._id === currentItemId);

    // Helper to detect if selecting this item is a downgrade
    function isDowngrade(item: any): boolean {
        if (!resolvedCurrentItem || !displayConfig.priceField) return false;
        const currentPrice = getByPath(
            resolvedCurrentItem,
            displayConfig.priceField,
        );
        const selectedPrice = getByPath(item, displayConfig.priceField);
        return selectedPrice < currentPrice;
    }

    // Find pending subscription for a specific plan ID
    function getPendingSubscriptionByPlanId(planId: string): any | null {
        if (!pendingSubscriptions || !Array.isArray(pendingSubscriptions)) {
            return null;
        }
        return pendingSubscriptions.find((sub: any) => {
            const subPlanId = sub.planId?._id || sub.planId;
            return (
                subPlanId &&
                (subPlanId === planId ||
                    subPlanId.toString() === planId.toString())
            );
        });
    }

    // Find approval URL for scheduled subscription
    function getScheduledSubscriptionApprovalUrl(): string | null {
        return scheduledSubscription?.approvalUrl || null;
    }

    // Handle opening pending payment (now accepts subscription with approvalUrl)
    function handleCompletePendingPayment(approvalUrl: string | null) {
        if (!approvalUrl) {
            showNotification({
                err: true,
                message: "Payment session has expired. Please try again.",
            });
            return;
        }

        // Open approval URL in new tab (direct user action, won't be blocked)
        window.open(approvalUrl, "_blank");

        showNotification({
            err: false,
            message: "Opening PayPal payment window...",
        });
    }

    async function handleSelect(item: any) {
        // If already current, do nothing
        if (item._id === currentItemId) {
            return;
        }

        // DEFENSIVE VALIDATION: Block upgrade if scheduled subscription exists
        const isUpgradeAction =
            resolvedCurrentItem &&
            displayConfig.priceField &&
            getByPath(item, displayConfig.priceField) >
                getByPath(resolvedCurrentItem, displayConfig.priceField);

        if (
            isUpgradeAction &&
            scheduledSubscription &&
            scheduledSubscription.planId?._id !== item._id &&
            scheduledSubscription.planId?.toString() !== item._id.toString()
        ) {
            showNotification({
                err: true,
                message: `You have a scheduled subscription change to ${
                    scheduledSubscription.planName || "another plan"
                }. Please cancel it before upgrading your plan.`,
            });
            return;
        }

        // DEFENSIVE VALIDATION: Block downgrade if pending subscriptions exist
        const isDowngradeAction = isDowngrade(item);
        if (
            isDowngradeAction &&
            pendingSubscriptions &&
            pendingSubscriptions.length > 0
        ) {
            showNotification({
                err: true,
                message:
                    "You have a pending payment. Please wait for it to complete or cancel it before scheduling a downgrade.",
            });
            return;
        }

        // CANCEL SCHEDULED CHANGE: If clicking on the scheduled plan itself
        const scheduledPlanId =
            scheduledSubscription?.planId?._id || scheduledSubscription?.planId;
        const isScheduledPlan =
            scheduledPlanId &&
            (scheduledPlanId === item._id ||
                scheduledPlanId.toString() === item._id.toString());

        if (isScheduledPlan && scheduledSubscription?._id) {
            try {
                setProcessing(true);

                // Cancel the scheduled subscription via dedicated endpoint
                const result = await postCall(
                    `/api/subscriptions/cancel-scheduled`,
                    {
                        subscriptionId: scheduledSubscription._id.toString(),
                        activeTenant: { _id: activeTenant?._id },
                    },
                );

                showNotification(result);

                if (!result.err && actionConfig.onSuccess) {
                    actionConfig.onSuccess(result);
                }

                setProcessing(false);
            } catch (error: any) {
                showNotification({ err: true, message: error.message });
                setProcessing(false);
            }
            return;
        }

        // Check for pending subscription for this plan
        const pendingSubscription = getPendingSubscriptionByPlanId(item._id);
        if (pendingSubscription?.approvalUrl) {
            // Has pending payment - open approval URL directly
            handleCompletePendingPayment(pendingSubscription.approvalUrl);
            return;
        }

        // DOWNGRADE FLOW: Direct API call with confirmation (no PayPal button)
        if (isDowngrade(item)) {
            // For downgrades, we don't need PayPal - just call the API directly
            // The backend will cancel the PayPal subscription and schedule the new plan
            if (actionConfig.requiresExtraSelection && extraData) {
                // Auto-select first merchant account for downgrades (no payment needed)
                if (extraData.length > 0) {
                    await processSelection(item, extraData[0]);
                } else {
                    showNotification({
                        err: true,
                        message: `No ${actionConfig.requiresExtraSelection.label} available`,
                    });
                }
            } else {
                await processSelection(item, null);
            }
            return;
        }

        // UPGRADE/NEW SUBSCRIPTION FLOW: Show PayPal button or direct call
        // If requires extra selection (e.g., payment provider)
        if (actionConfig.requiresExtraSelection && extraData) {
            if (!extraData || extraData.length === 0) {
                showNotification({
                    err: true,
                    message: `No ${actionConfig.requiresExtraSelection.label} available`,
                });
                return;
            }

            // When using PayPalButton, ALWAYS show modal (even with 1 merchant account)
            // because the PayPal button needs to be rendered for the user to click
            if (actionConfig.usePayPalButton) {
                setSelectedItem(item);
                setShowExtraModal(true);
            } else if (extraData.length === 1) {
                // Auto-select if only one option (old behavior for non-PayPal flows)
                await processSelection(item, extraData[0]);
            } else {
                // Show selection modal
                setSelectedItem(item);
                setShowExtraModal(true);
            }
        } else {
            // No extra selection needed
            await processSelection(item, null);
        }
    }

    async function processSelection(item: any, extraValue: any) {
        try {
            setProcessing(true);
            setShowExtraModal(false);

            // Build payload using provided function
            const payload = actionConfig.payload(item, extraValue);

            // Call endpoint using existing helper
            const result = await postCall(actionConfig.endpoint, payload);

            // Show notification using existing system
            showNotification(result);

            if (result.err) {
                setProcessing(false);
                return;
            }

            // Handle success - let callback handle redirects/navigation
            if (actionConfig.onSuccess) {
                actionConfig.onSuccess(result);
            }

            setProcessing(false);
        } catch (error: any) {
            showNotification({ err: true, message: error.message });
            setProcessing(false);
        }
    }

    return (
        <div className="w-full block md:flex gap-4">
            {/* Current Item Badge */}
            <div className="w-full flex basis-2/5 grow-0 empty:hidden min-w-0 flex-col md:order-1">
                {/*showCurrentBadge && resolvedCurrentItem && (
                    <div className="mb-4 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg border border-blue-200 dark:border-blue-800">
                        <div className="flex items-center justify-between">
                            <div>
                                <span className="text-sm text-blue-600 dark:text-blue-400 font-medium">
                                    {actionConfig.currentLabel ||
                                        "Currently Selected"}
                                </span>
                                <h3 className="text-lg font-semibold mt-1">
                                    {getByPath(
                                        resolvedCurrentItem,
                                        displayConfig.titleField
                                    )}
                                </h3>
                                {displayConfig.priceField && (
                                    <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                                        {getByPath(
                                            resolvedCurrentItem,
                                            displayConfig.currencyField ||
                                                "currency"
                                        ) || "$"}
                                        {getByPath(
                                            resolvedCurrentItem,
                                            displayConfig.priceField
                                        )}
                                        {resolvedCurrentItem.interval &&
                                            ` / ${resolvedCurrentItem.interval.replace(
                                                "per_",
                                                ""
                                            )}`}
                                    </p>
                                )}
                            </div>
                        </div>
                    </div>
                )*/}

                {/* Expiry Alert - Shows when current item has cancelAt */}
                <ExpiryAlert
                    item={resolvedCurrentItem}
                    itemNameField={displayConfig.titleField}
                    labels={{ prefix: "Your", suffix: "will expire on" }}
                    className="mb-4"
                />

                <PendingPaymentAlert
                    pendingSubscriptions={pendingSubscriptions}
                    className="mb-6 md:mb-0"
                />

                {/* Scheduled Item Alert - Shows upcoming scheduled item */}
                <ScheduledItemAlert
                    item={scheduledSubscription}
                    itemNameField={"planName"}
                    priceField={displayConfig.priceField}
                    checkoutSession={
                        getScheduledSubscriptionApprovalUrl()
                            ? {
                                  approvalUrl:
                                      getScheduledSubscriptionApprovalUrl(),
                              }
                            : null
                    }
                    onCompletePayment={(session: any) =>
                        handleCompletePendingPayment(session?.approvalUrl)
                    }
                    labels={{
                        title: "Scheduled Subscription Change",
                        suffix: "will activate on",
                    }}
                    className="mb-4"
                />

                {/* Pending Payment Alert - Shows when payments are processing */}
            </div>

            {/* Items Grid */}
            <div
                className={`w-full flex basis-3/5 grow min-w-0 gap-4 flex-wrap`}
            >
                {items.map((item) => {
                    const isCurrent = item._id === currentItemId;

                    // Check if this plan is scheduled to activate
                    const scheduledPlanId =
                        scheduledSubscription?.planId?._id ||
                        scheduledSubscription?.planId;
                    const isScheduled =
                        !isCurrent &&
                        scheduledPlanId &&
                        (scheduledPlanId === item._id ||
                            scheduledPlanId.toString() === item._id.toString());

                    const title = getByPath(item, displayConfig.titleField);
                    const subtitle = displayConfig.subtitleField
                        ? getByPath(item, displayConfig.subtitleField)
                        : null;
                    const price = displayConfig.priceField
                        ? getByPath(item, displayConfig.priceField)
                        : null;
                    const currency = displayConfig.currencyField
                        ? getByPath(item, displayConfig.currencyField)
                        : "$";
                    const badge = displayConfig.badgeField
                        ? getByPath(item, displayConfig.badgeField)
                        : null;

                    // Features can be array or single field
                    let features: string[] = [];
                    if (displayConfig.featuresField) {
                        if (typeof displayConfig.featuresField === "string") {
                            const value = getByPath(
                                item,
                                displayConfig.featuresField,
                            );
                            features = Array.isArray(value) ? value : [];
                        } else {
                            features = displayConfig.featuresField
                                .map((field) => getByPath(item, field))
                                .filter(Boolean);
                        }
                    }

                    return (
                        <div
                            key={item._id}
                            className={`flex-1 self-start relative p-8 rounded-xl border transition-all shadow-sm hover:shadow-md
                                ${
                                    isCurrent
                                        ? "border-blue-500 bg-blue-50 dark:bg-blue-900/20"
                                        : isScheduled
                                          ? "border-yellow-500 bg-yellow-50 dark:bg-yellow-900/20"
                                          : "border-gray-200 dark:border-gray-700 hover:border-blue-300 dark:hover:border-blue-700"
                                }
                                ${
                                    badge === "Popular"
                                        ? "ring-2 ring-blue-500 scale-105"
                                        : ""
                                }
                            `}
                        >
                            {/* Badge */}
                            {badge && (
                                <div className="absolute -top-3 left-1/2 transform -translate-x-1/2">
                                    <span
                                        className={`px-3 py-1 text-xs font-semibold rounded-full ${
                                            badge === "Popular"
                                                ? "bg-blue-600 text-secondary"
                                                : "bg-yellow-100 text-yellow-800"
                                        }`}
                                    >
                                        {badge}
                                    </span>
                                </div>
                            )}

                            {/* Current Badge */}
                            {isCurrent && (
                                <div className="absolute -top-3 left-1/2 -translate-x-1/2 ">
                                    <span className="px-2 py-1 text-xs bg-blue-500 text-secondary tracking-wider rounded-full uppercase font-bold ">
                                        Current
                                    </span>
                                </div>
                            )}

                            {/* Scheduled Badge */}
                            {isScheduled && (
                                <div className="absolute -top-3 left-1/2 -translate-x-1/2 ">
                                    <span className="px-2 py-1 text-xs bg-yellow-500 text-secondary tracking-wider rounded-full uppercase font-bold ">
                                        Scheduled
                                    </span>
                                </div>
                            )}

                            {/* Title */}
                            <h3
                                className={`text-lg font-bold text-gray-900 dark:text-secondary`}
                            >
                                {title}
                            </h3>

                            {/* Subtitle */}
                            {subtitle && (
                                <p className="text-sm text-gray-600 dark:text-gray-400 mt-2">
                                    {subtitle}
                                </p>
                            )}

                            {/* Price */}
                            {price !== null && (
                                <div className="mt-3 mb-4">
                                    <div className="flex items-baseline">
                                        <span className="text-4xl font-extrabold text-gray-900 dark:text-secondary">
                                            {price === 0
                                                ? "Free"
                                                : `${currency}${price}`}
                                        </span>
                                        {item.interval && price > 0 && (
                                            <span className="ml-2 text-gray-500 dark:text-gray-400 text-sm font-medium">
                                                /
                                                {item.interval.replace(
                                                    "per_",
                                                    "",
                                                )}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* Features */}
                            {features.length > 0 && (
                                <ul className="mt-4 mb-6 space-y-2.5">
                                    {features
                                        .slice(0, 4)
                                        .map((feature, index) => (
                                            <li
                                                key={index}
                                                className="flex items-start text-sm text-gray-700 dark:text-gray-300"
                                            >
                                                <svg
                                                    className="h-4 w-4 text-blue-500 mr-2 mt-0.5 flex-shrink-0"
                                                    fill="currentColor"
                                                    viewBox="0 0 20 20"
                                                >
                                                    <path
                                                        fillRule="evenodd"
                                                        d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                                                        clipRule="evenodd"
                                                    />
                                                </svg>
                                                <span className="leading-tight">
                                                    {feature}
                                                </span>
                                            </li>
                                        ))}
                                    {features.length > 4 && (
                                        <li className="text-xs text-gray-500 pl-6">
                                            + {features.length - 4} more
                                            features
                                        </li>
                                    )}
                                </ul>
                            )}

                            {/* Action Button */}
                            <div className="mt-6">
                                {(() => {
                                    const pendingSubscription =
                                        getPendingSubscriptionByPlanId(
                                            item._id,
                                        );
                                    const hasPendingPayment =
                                        !!pendingSubscription?.approvalUrl;
                                    const isDowngradeAction = isDowngrade(item);

                                    // CONFLICT DETECTION: Block upgrades/downgrades when conflicts exist
                                    const isUpgradeBlocked =
                                        !isDowngradeAction &&
                                        !isCurrent &&
                                        !isScheduled &&
                                        scheduledSubscription &&
                                        !hasPendingPayment;
                                    const isDowngradeBlocked =
                                        isDowngradeAction &&
                                        pendingSubscriptions &&
                                        pendingSubscriptions.length > 0;

                                    // Check if there's a scheduled change that will be cancelled
                                    const hasScheduledChange =
                                        scheduledSubscription &&
                                        !isScheduled &&
                                        !isDowngradeAction;

                                    // Confirmation data for cancelling scheduled change
                                    const cancelScheduledConfirmation = {
                                        titleText: `Cancel scheduled change to ${title}?`,
                                        bodyText: `This will cancel your scheduled change to ${title}. Your current plan will continue without any changes.`,
                                        confirmText: "Cancel Scheduled Change",
                                        actionColor: "!bg-red-600",
                                    };

                                    // Confirmation data for downgrade
                                    const downgradeConfirmation = {
                                        titleText: `Downgrade to ${title}?`,
                                        bodyText: `Your current plan will remain active until the end of the billing period, then you'll be switched to ${title}.`,
                                        confirmText: "Confirm Downgrade",
                                        actionColor: "!bg-blue-600",
                                    };

                                    // Confirmation data for upgrade with scheduled change
                                    const scheduledChangeConfirmation = {
                                        titleText: `Change to ${title}?`,
                                        bodyText: `You currently have a scheduled change to ${
                                            scheduledSubscription?.planName ||
                                            "another plan"
                                        }. Proceeding will cancel that scheduled change and immediately upgrade to ${title}.`,
                                        confirmText: "Proceed with Upgrade",
                                        actionColor: "!bg-blue-600",
                                    };

                                    return (
                                        <SolidButton
                                            onClick={async () => {
                                                setIsLoading(true);
                                                await handleSelect(item);
                                                setIsLoading(false);
                                            }}
                                            disabled={
                                                isCurrent ||
                                                processing ||
                                                isUpgradeBlocked ||
                                                isDowngradeBlocked
                                            }
                                            isLoading={
                                                isLoading ||
                                                (processing &&
                                                    selectedItem?._id ===
                                                        item._id)
                                            }
                                            className={`w-full py-2.5 text-sm font-semibold ${
                                                hasPendingPayment
                                                    ? "!bg-orange-600 hover:!bg-orange-700"
                                                    : badge === "Popular"
                                                      ? "!bg-blue-600 hover:!bg-blue-700"
                                                      : ""
                                            }`}
                                            checkConfirmation={
                                                isScheduled ||
                                                isDowngradeAction ||
                                                hasScheduledChange
                                            }
                                            confirmationData={
                                                isScheduled
                                                    ? cancelScheduledConfirmation
                                                    : isDowngradeAction
                                                      ? downgradeConfirmation
                                                      : hasScheduledChange
                                                        ? scheduledChangeConfirmation
                                                        : undefined
                                            }
                                        >
                                            {isCurrent
                                                ? actionConfig.currentLabel ||
                                                  "Current"
                                                : isUpgradeBlocked
                                                  ? "Cancel Scheduled Change First"
                                                  : isDowngradeBlocked
                                                    ? "Complete Pending Payment First"
                                                    : isScheduled
                                                      ? "Cancel Scheduled Change"
                                                      : hasPendingPayment
                                                        ? "Complete Payment"
                                                        : isDowngradeAction
                                                          ? actionConfig.downgradeLabel ||
                                                            "Downgrade"
                                                          : actionConfig.actionLabel}
                                        </SolidButton>
                                    );
                                })()}
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Extra Selection Modal (e.g., Payment Provider) */}
            {showExtraModal && (
                <GenericModal
                    isOpen={
                        showExtraModal &&
                        !!actionConfig.requiresExtraSelection &&
                        !!extraData
                    }
                    onClose={() => {
                        setShowExtraModal(false);
                        setSelectedItem(null);
                    }}
                    title={actionConfig.requiresExtraSelection?.label}
                    size="md"
                >
                    {actionConfig.usePayPalButton ? (
                        // Render PayPal Button(s) for each merchant account
                        <div className="space-y-4">
                            {extraData?.map((extra) => {
                                const providerName = getByPath(
                                    extra,
                                    actionConfig.requiresExtraSelection!
                                        .displayField,
                                );

                                // Only show PayPal buttons for PayPal providers
                                if (
                                    extra.provider?.toLowerCase() !== "paypal"
                                ) {
                                    return (
                                        <div
                                            key={extra._id}
                                            className="text-center text-gray-500"
                                        >
                                            {providerName} is not supported yet
                                        </div>
                                    );
                                }

                                // Validate PayPal credentials exist
                                if (!extra.credentials?.pp_client_id) {
                                    return (
                                        <div
                                            key={extra._id}
                                            className="text-center text-red-500"
                                        >
                                            PayPal client ID is missing. Please
                                            configure your merchant account.
                                        </div>
                                    );
                                }

                                return (
                                    <div key={extra._id} className="space-y-2">
                                        <div className="text-sm text-gray-600 dark:text-gray-400 mb-2">
                                            Pay with {providerName}
                                        </div>
                                        <PayPalButton
                                            planId={selectedItem?._id}
                                            merchantAccountId={extra._id}
                                            activeTenant={activeTenant}
                                            mode={
                                                actionConfig.paypalButtonMode ||
                                                "one-time"
                                            }
                                            onSuccess={(id) => {
                                                showNotification({
                                                    err: false,
                                                    message:
                                                        actionConfig.paypalButtonMode ===
                                                        "subscription"
                                                            ? "Subscription approved! Please wait for activation."
                                                            : "Payment successful!",
                                                });
                                                setShowExtraModal(false);
                                                setSelectedItem(null);
                                                if (actionConfig.onSuccess) {
                                                    actionConfig.onSuccess({
                                                        data: { id },
                                                    });
                                                }
                                            }}
                                            onError={(error) => {
                                                showNotification({
                                                    err: true,
                                                    message:
                                                        error.message ||
                                                        "Payment failed",
                                                });
                                            }}
                                            onCancel={() => {
                                                showNotification({
                                                    err: false,
                                                    message:
                                                        "Payment cancelled",
                                                });
                                            }}
                                        />
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        // Original behavior: show provider selection buttons
                        <div className="space-y-3">
                            {extraData?.map((extra) => (
                                <button
                                    key={extra._id}
                                    onClick={() => {
                                        setSelectedExtra(extra);
                                        processSelection(selectedItem, extra);
                                    }}
                                    className="w-full p-4 border-2 border-gray-200 dark:border-gray-700 rounded-lg hover:border-blue-500 transition-colors flex items-center justify-between"
                                >
                                    <span className="font-medium">
                                        {getByPath(
                                            extra,
                                            actionConfig?.requiresExtraSelection
                                                .displayField,
                                        )}
                                    </span>
                                    <svg
                                        className="h-5 w-5 text-gray-400"
                                        fill="none"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth="2"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                    >
                                        <path d="M9 5l7 7-7 7"></path>
                                    </svg>
                                </button>
                            ))}
                        </div>
                    )}
                </GenericModal>
            )}
        </div>
    );
}
