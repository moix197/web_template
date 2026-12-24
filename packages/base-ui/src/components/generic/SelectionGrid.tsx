"use client";

import { useState } from "react";
import { postCall } from "../../utils/helpers";
import {
    useNotificationActions,
    notificationFromResponse,
} from "@moix197/notifications";
import { SolidButton } from "../buttons/GeneralButtons";
import { PayPalButton } from "../payments/PayPalButton";
import { GenericModal } from "../modals/GenericModal";
import { ExpiryAlert } from "../alerts/ExpiryAlert";
import { ScheduledItemAlert } from "../alerts/ScheduledItemAlert";
import { PendingPaymentAlert } from "../alerts/PendingPaymentAlert";
import { toRenderableNode } from "../../utils/pathValue";
import { getByPath, isRecord, MP_PENDING_APPROVAL_KEY, type MpPendingApprovalEntry } from "@moix197/helpers";
import { computeItemState, getPayablePendingSubscriptions } from "./utils/computeItemState";
import type {
    CurrentGridItem,
    GridItem,
    SelectionActionResult,
    SelectionExtra,
    SelectionGridItemUIState,
    SubscriptionRecord,
} from "./types/selectionGridTypes";
import type { DataRecord, IdLike } from "@moix197/helpers";
import { thrownMessage } from "../../utils/thrownMessage";
import { interpolate, uiStrings, useLocale, type Locale } from "@moix197/i18n";

const texts = uiStrings.planPicker;

/** Narrows a raw API response body to the fields `onSuccess` and the redirects read. */
function toActionResult(body: unknown): SelectionActionResult {
    if (!isRecord(body)) {
        throw new TypeError("Unexpected response from the server");
    }
    const { err, message, data } = body;
    return {
        err: typeof err === "boolean" ? err : undefined,
        message: typeof message === "string" ? message : undefined,
        data: isRecord(data) ? data : undefined,
    };
}

export interface SelectionGridProps {
    // Data (generic)
    items: GridItem[];
    /** Raw `currentItemField` path value; matched by `===` against `items[]._id`. */
    currentItemId?: unknown;
    currentItem?: CurrentGridItem;
    activeTenant?: DataRecord;

    // Subscription data from parent (prevents duplicate queries)
    activeSubscription?: SubscriptionRecord;
    scheduledSubscription?: SubscriptionRecord | null;
    pendingSubscriptions?: SubscriptionRecord[];

    // Display configuration
    displayConfig: {
        /** Unset in a misconfigured section (titles then read as empty). */
        titleField?: string;
        subtitleField?: string;
        priceField?: string;
        currencyField?: string;
        featuresField?: string | readonly string[];
        badgeField?: string;
        imageField?: string;
    };

    // Action configuration
    actionConfig: {
        /** Required unless `usePayPalButton`; unset, the post goes to `"undefined"`. */
        endpoint?: string;
        actionLabel?: string;
        currentLabel?: string;
        downgradeLabel?: string;
        payload: (item: GridItem | null, extra?: SelectionExtra | null) => DataRecord | string;
        requiresExtraSelection?: {
            dataKey?: string;
            label: string;
            displayField: string;
            iconField?: string;
        };
        usePayPalButton?: boolean;
        paypalButtonMode?: "one-time" | "subscription";
        onSuccess?: (result: SelectionActionResult) => void;
    };

    // Styling
    showCurrentBadge?: boolean;

    // Extra data (for requiresExtraSelection)
    extraData?: SelectionExtra[];

    // Payment provider gating — pre-filtered by the wrapper via getEligibleMerchantAccounts
    eligibleAccounts?: { _id?: IdLike }[];
    activeCurrency?: string;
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
    eligibleAccounts,
    activeCurrency,
}: SelectionGridProps) {
    const { showNotification } = useNotificationActions();
    const { locale } = useLocale();
    const [isLoading, setIsLoading] = useState(false);
    const [processing, setProcessing] = useState(false);
    const [selectedItem, setSelectedItem] = useState<GridItem | null>(null);
    const [showExtraModal, setShowExtraModal] = useState(false);

    // Use provided currentItem or find it from items
    const resolvedCurrentItem =
        currentItem || items?.find((i) => i._id === currentItemId);

    // Find approval URL for scheduled subscription
    function getScheduledSubscriptionApprovalUrl(): string | null {
        return scheduledSubscription?.approvalUrl || null;
    }

    // Handle opening pending payment
    function handleCompletePendingPayment(approvalUrl: string | null | undefined) {
        if (!approvalUrl) {
            showNotification({
                err: true,
                message: texts.sessionExpired[locale],
            });
            return;
        }
        window.open(approvalUrl, "_blank");
        showNotification({
            err: false,
            message: texts.openingPayPal[locale],
        });
    }

    const payablePendingSubscriptions = getPayablePendingSubscriptions(activeSubscription, pendingSubscriptions);

    async function handleSelect(
        item: GridItem,
        itemState: SelectionGridItemUIState
    ) {
        // If current or not available, do nothing (the button is disabled)
        if (itemState.state.type === "current" || itemState.state.type === "period_switch_blocked") {
            return;
        }

        // If upgrade blocked, show notification
        if (itemState.state.type === "upgrade_blocked") {
            showNotification({
                err: true,
                message: interpolate(texts.blockedByScheduled[locale], {
                    plan: scheduledSubscription?.planName || texts.anotherPlan[locale],
                }),
            });
            return;
        }

        // If downgrade blocked, show notification
        if (itemState.state.type === "downgrade_blocked") {
            showNotification({
                err: true,
                message: texts.blockedByPending[locale],
            });
            return;
        }

        // If scheduled, cancel the scheduled subscription
        if (itemState.state.type === "scheduled" && scheduledSubscription?._id) {
            try {
                setProcessing(true);
                const result = await postCall(
                    `/api/subscriptions/cancel-scheduled`,
                    {
                        subscriptionId: scheduledSubscription._id.toString(),
                        activeTenant: { _id: activeTenant?._id },
                    }
                );
                const actionResult = toActionResult(result);
                const notice = notificationFromResponse(result);
                showNotification(notice);
                if (!notice.err && actionConfig.onSuccess) {
                    actionConfig.onSuccess(actionResult);
                }
                setProcessing(false);
            } catch (error) {
                showNotification({ err: true, message: thrownMessage(error) });
                setProcessing(false);
            }
            return;
        }

        // If pending payment, open approval URL
        if (itemState.state.type === "pending_payment") {
            handleCompletePendingPayment(itemState.state.approvalUrl);
            return;
        }

        // Downgrade flow: Direct API call (no PayPal button)
        if (itemState.state.type === "downgrade") {
            if (actionConfig.requiresExtraSelection && extraData) {
                if (extraData.length > 0) {
                    await processSelection(item, extraData[0] ?? null);
                } else {
                    showNotification({
                        err: true,
                        message: interpolate(texts.noneAvailable[locale], { label: actionConfig.requiresExtraSelection.label }),
                    });
                }
            } else {
                await processSelection(item, null);
            }
            return;
        }

        // Upgrade/new subscription flow
        if (actionConfig.requiresExtraSelection && extraData) {
            if (!extraData || extraData.length === 0) {
                showNotification({
                    err: true,
                    message: interpolate(texts.noneAvailable[locale], { label: actionConfig.requiresExtraSelection.label }),
                });
                return;
            }

            // When using PayPalButton, always show modal
            if (actionConfig.usePayPalButton) {
                setSelectedItem(item);
                setShowExtraModal(true);
            } else if (extraData.length === 1) {
                await processSelection(item, extraData[0] ?? null);
            } else {
                setSelectedItem(item);
                setShowExtraModal(true);
            }
        } else {
            await processSelection(item, null);
        }
    }

    async function processSelection(item: GridItem | null, extraValue: SelectionExtra | null) {
        try {
            setProcessing(true);
            setShowExtraModal(false);

            const payload = actionConfig.payload(item, extraValue);
            // `String` keeps fetch's own coercion of an unset endpoint.
            const body = await postCall(String(actionConfig.endpoint), payload);
            const result = toActionResult(body);

            const notice = notificationFromResponse(body);
            showNotification(notice);

            if (notice.err) {
                setProcessing(false);
                return;
            }

            // Two-redirect sequencing for MercadoPago prorated upgrades (Option B).
            // When the backend returns prorationChargeUrl, the customer must pay the
            // prorated difference first, then approve the recurring PreApproval.
            // We persist approvalUrl + timestamp in sessionStorage so the success
            // return page can resume to it after the proration Preference checkout
            // completes. The timestamp lets the consumer detect stale entries.
            // NOTE: The full round-trip needs MP sandbox validation in Phase 8.
            const prorationChargeUrl = result.data?.prorationChargeUrl;
            const approvalUrl = result.data?.approvalUrl;
            if (prorationChargeUrl) {
                if (approvalUrl) {
                    const entry: MpPendingApprovalEntry = {
                        url: String(approvalUrl),
                        ts: Date.now(),
                    };
                    sessionStorage.setItem(
                        MP_PENDING_APPROVAL_KEY,
                        JSON.stringify(entry)
                    );
                }
                window.location.href = String(prorationChargeUrl);
                // Do not call setProcessing(false) — page is navigating away.
                return;
            }

            // Non-prorated flow: if an approvalUrl is returned (MP new subscription
            // or PayPal fallback), redirect to it directly.
            if (approvalUrl) {
                window.location.href = String(approvalUrl);
                return;
            }

            if (actionConfig.onSuccess) {
                actionConfig.onSuccess(result);
            }

            setProcessing(false);
        } catch (error) {
            showNotification({ err: true, message: thrownMessage(error) });
            setProcessing(false);
        }
    }

    // Build context for computing item state
    const stateContext = {
        activeSubscription,
        scheduledSubscription,
        pendingSubscriptions,
        resolvedCurrentItem,
        priceField: displayConfig.priceField,
    };

    return (
        <div className="w-full block md:flex gap-4">
            {/* Alerts Section */}
            <div className="w-full flex basis-2/5 grow-0 empty:hidden min-w-0 flex-col md:order-1">
                <ExpiryAlert
                    item={resolvedCurrentItem}
                    // A subscription names its plan in a field of its own.
                    itemNameField={resolvedCurrentItem?.planName ? "planName" : displayConfig.titleField}
                    className="mb-4"
                />

                <PendingPaymentAlert
                    pendingSubscriptions={payablePendingSubscriptions}
                    className="mb-6 md:mb-0"
                />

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
                    onCompletePayment={(session) =>
                        handleCompletePendingPayment(session?.approvalUrl)
                    }
                    labels={{
                        title: texts.scheduledTitle[locale],
                    }}
                    className="mb-4"
                />
            </div>

            {/* Items Grid */}
            <div className="w-full flex basis-3/5 grow min-w-0 gap-4 flex-wrap">
                {items.map((item) => {
                    // Compute all state for this item in one call
                    const itemState = computeItemState(
                        item,
                        displayConfig,
                        actionConfig,
                        stateContext,
                        locale
                    );

                    return (
                        <SelectionGridItemCard
                            key={item._id}
                            item={item}
                            itemState={itemState}
                            isLoading={isLoading}
                            processing={processing}
                            selectedItemId={selectedItem?._id}
                            onSelect={async () => {
                                setIsLoading(true);
                                await handleSelect(item, itemState);
                                setIsLoading(false);
                            }}
                        />
                    );
                })}
            </div>

            {/* Extra Selection Modal */}
            {showExtraModal && (
                <ExtraSelectionModal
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
                    extraData={extraData}
                    actionConfig={actionConfig}
                    selectedItem={selectedItem}
                    activeTenant={activeTenant}
                    processSelection={processSelection}
                    showNotification={showNotification}
                    eligibleAccounts={eligibleAccounts}
                    activeCurrency={activeCurrency}
                />
            )}
        </div>
    );
}

/** A billing period as the card names it; one without a text of its own as it is stored. */
function intervalText(interval: string, locale: Locale): string {
    const name = interval.replace("per_", "");
    return name === "month" || name === "year" ? texts[name][locale] : name;
}

/**
 * Item Card Component - Renders a single item in the grid
 */
interface SelectionGridItemCardProps {
    item: GridItem;
    itemState: SelectionGridItemUIState;
    isLoading: boolean;
    processing: boolean;
    selectedItemId?: string;
    onSelect: () => void;
}

function SelectionGridItemCard({
    item,
    itemState,
    isLoading,
    processing,
    selectedItemId,
    onSelect,
}: SelectionGridItemCardProps) {
    const { cardStyles, badgeType, button, title, subtitle, price, currency, features, interval, badge } =
        itemState;

    const { locale } = useLocale();
    const isPeriodSwitchBlocked = itemState.state.type === "period_switch_blocked";

    // Build card className from computed styles
    const cardClassName = `flex-1 self-start relative p-8 rounded-xl border transition-all shadow-sm hover:shadow-md ${cardStyles.border} ${cardStyles.background} ${cardStyles.hover} ${cardStyles.ring}`;

    return (
        <div className={cardClassName}>
            {/* Badge (Popular, etc.) */}
            {badge && badgeType !== "current" && badgeType !== "scheduled" && (
                <div className="absolute -top-3 left-1/2 transform -translate-x-1/2">
                    <span
                        className={`px-3 py-1 text-xs font-semibold rounded-full ${
                            badge === "Popular"
                                ? "bg-blue-700 text-white"
                                : "bg-yellow-100 text-yellow-800"
                        }`}
                    >
                        {badge}
                    </span>
                </div>
            )}

            {/* Status Badge */}
            {badgeType === "current" && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                    <span className="px-2 py-1 text-xs bg-blue-700 text-white tracking-wider rounded-full uppercase font-bold">
                        {texts.current[locale]}
                    </span>
                </div>
            )}
            {badgeType === "scheduled" && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                    <span className="px-2 py-1 text-xs bg-yellow-500 text-gray-900 tracking-wider rounded-full uppercase font-bold">
                        {texts.scheduled[locale]}
                    </span>
                </div>
            )}

            {/* Title */}
            <h3 className="text-lg font-bold text-gray-900 dark:text-secondary">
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
                            {price === 0 ? texts.free[locale] : `${currency}${price}`}
                        </span>
                        {interval && Number(price) > 0 && (
                            <span className="ml-2 text-muted-foreground text-sm font-medium">
                                / {intervalText(interval, locale)}
                            </span>
                        )}
                    </div>
                </div>
            )}

            {/* Features */}
            {features.length > 0 && (
                <ul className="mt-4 mb-6 space-y-2.5">
                    {features.slice(0, 4).map((feature, index) => (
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
                            <span className="leading-tight">{feature}</span>
                        </li>
                    ))}
                    {features.length > 4 && (
                        <li className="text-xs text-muted-foreground pl-6">
                            {interpolate(texts.moreFeatures[locale], { count: features.length - 4 })}
                        </li>
                    )}
                </ul>
            )}

            {/* Action Button */}
            <div className="mt-6">
                <SolidButton
                    onClick={onSelect}
                    disabled={
                        button.disabled || processing || isLoading
                    }
                    isLoading={
                        isLoading || (processing && selectedItemId === item._id)
                    }
                    className={`w-full py-2.5 text-sm font-semibold ${button.className}`}
                    checkConfirmation={button.requiresConfirmation}
                    confirmationData={button.confirmationData}
                >
                    {button.text}
                </SolidButton>
                {isPeriodSwitchBlocked && (
                    <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">
                        {texts.periodSwitchNote[locale]}
                    </p>
                )}
            </div>
        </div>
    );
}

/**
 * Extra Selection Modal Component
 */
interface ExtraSelectionModalProps {
    isOpen: boolean;
    onClose: () => void;
    title?: string;
    extraData?: SelectionExtra[];
    actionConfig: SelectionGridProps["actionConfig"];
    selectedItem: GridItem | null;
    activeTenant?: DataRecord;
    processSelection: (item: GridItem | null, extra: SelectionExtra | null) => Promise<void>;
    showNotification: ReturnType<typeof useNotificationActions>["showNotification"];
    eligibleAccounts?: { _id?: IdLike }[];
    activeCurrency?: string;
}

function ExtraSelectionModal({
    isOpen,
    onClose,
    title,
    extraData,
    actionConfig,
    selectedItem,
    activeTenant,
    processSelection,
    showNotification,
    eligibleAccounts,
    activeCurrency,
}: ExtraSelectionModalProps) {
    const { locale } = useLocale();

    // When eligibleAccounts is provided (payment-gated mode), filter extraData
    // to only the eligible providers. When not provided, render all (backward compat).
    const eligibleIds = eligibleAccounts
        ? new Set(eligibleAccounts.map((a) => a._id?.toString()))
        : null;

    const requiresExtraSelection = actionConfig.requiresExtraSelection;

    const gatewayData = eligibleIds
        ? (extraData ?? []).filter((extra) => eligibleIds.has(extra._id?.toString()))
        : extraData;

    return (
        <GenericModal isOpen={isOpen} onClose={onClose} title={title} size="md">
            {actionConfig.usePayPalButton ? (
                <div className="space-y-4">
                    {eligibleIds !== null && gatewayData?.length === 0 ? (
                        <div className="text-center text-muted-foreground py-4">
                            {interpolate(
                                texts.noPaymentMethodForCurrency[locale],
                                { currency: activeCurrency ?? "" },
                            )}
                        </div>
                    ) : (
                        gatewayData?.map((extra) => {
                            if (!requiresExtraSelection) {
                                throw new TypeError(
                                    "actionConfig.requiresExtraSelection is required with usePayPalButton"
                                );
                            }
                            const providerName = toRenderableNode(getByPath(
                                extra,
                                requiresExtraSelection.displayField
                            ));

                            // MercadoPago subscriptions redirect via processSelection
                            // (prorated upgrades use the two-redirect Option B sequencing).
                            if (extra.provider?.toLowerCase() === "mercadopago") {
                                return (
                                    <div key={extra._id} className="space-y-2">
                                        <div className="text-sm text-gray-600 dark:text-gray-400 mb-2">
                                            {interpolate(texts.payWith[locale], { provider: providerName })}
                                        </div>
                                        <SolidButton
                                            className="w-full"
                                            onClick={() =>
                                                processSelection(
                                                    selectedItem,
                                                    extra
                                                )
                                            }
                                        >
                                            {texts.continueToMercadoPago[locale]}
                                        </SolidButton>
                                    </div>
                                );
                            }

                            if (extra.provider?.toLowerCase() !== "paypal") {
                                return (
                                    <div
                                        key={extra._id}
                                        className="text-center text-muted-foreground"
                                    >
                                        {interpolate(texts.providerNotSupported[locale], { provider: providerName })}
                                    </div>
                                );
                            }

                            if (!extra.credentials?.pp_client_id) {
                                return (
                                    <div
                                        key={extra._id}
                                        className="text-center text-red-500"
                                    >
                                        {texts.clientIdMissing[locale]}
                                    </div>
                                );
                            }

                            return (
                                <div key={extra._id} className="space-y-2">
                                    <div className="text-sm text-gray-600 dark:text-gray-400 mb-2">
                                        {interpolate(texts.payWith[locale], { provider: providerName })}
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
                                                        ? texts.approved[locale]
                                                        : texts.paid[locale],
                                            });
                                            onClose();
                                            if (actionConfig.onSuccess) {
                                                actionConfig.onSuccess({
                                                    data: { id },
                                                    awaitsActivation:
                                                        actionConfig.paypalButtonMode === "subscription",
                                                });
                                            }
                                        }}
                                        onError={(error) => {
                                            showNotification({
                                                err: true,
                                                message:
                                                    thrownMessage(error) ||
                                                    texts.paymentFailed[locale],
                                            });
                                        }}
                                        onCancel={() => {
                                            showNotification({
                                                err: false,
                                                message: texts.paymentCancelled[locale],
                                            });
                                        }}
                                    />
                                </div>
                            );
                        })
                    )}
                </div>
            ) : (
                <div className="space-y-3">
                    {extraData?.map((extra) => (
                        <button
                            key={extra._id}
                            onClick={() => {
                                processSelection(selectedItem, extra);
                            }}
                            className="w-full p-4 border-2 border-gray-200 dark:border-gray-700 rounded-lg hover:border-blue-500 transition-colors flex items-center justify-between"
                        >
                            <span className="font-medium">
                                {toRenderableNode(getByPath(
                                    extra,
                                    actionConfig?.requiresExtraSelection
                                        ?.displayField || ""
                                ))}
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
    );
}
