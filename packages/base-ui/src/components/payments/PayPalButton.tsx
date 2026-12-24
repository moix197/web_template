"use client";

import React, { useState } from "react";
import {
    PayPalButtons,
    PayPalButtonsComponentProps,
    usePayPalScriptReducer,
} from "@paypal/react-paypal-js";
import { SolidButton } from "../buttons/GeneralButtons";
import { readProperty, readPropertyStrict } from "@moix197/helpers";
import type { DataRecord } from "@moix197/helpers";
import { uiStrings, useLocale } from "@moix197/i18n";
import { thrownMessage } from "../../utils/thrownMessage";

const texts = uiStrings.planPicker;

/** The API's `message` for an error response, else `fallback`. */
function failureMessage(body: unknown, fallback: string): string {
    return String(readProperty(body, "message") || fallback);
}

export interface PayPalButtonProps {
    planId: string | undefined;
    merchantAccountId: string;
    activeTenant: DataRecord | null | undefined; // REQUIRED (null until the tenant loads): Active tenant for security/isolation
    mode?: "one-time" | "subscription"; // Payment mode (default: "one-time")
    contactId?: string; // Optional: B2B flow (one-time only)
    parentModel?: string; // Optional: defaults to Plan (one-time only)
    parentId?: string; // Optional: defaults to planId (one-time only)
    onSuccess: (orderId: string) => void;
    onError: (error: unknown) => void;
    onCancel?: () => void;
    className?: string;
}

/**
 * Internal component that renders PayPal buttons with loading state
 * Must be wrapped by PayPalScriptProvider to use usePayPalScriptReducer
 */
function PayPalButtonsWrapper({
    mode,
    createOrder,
    createSubscription,
    handleApprove,
    handleError,
    handleCancel,
}: {
    mode: "one-time" | "subscription";
    createOrder: PayPalButtonsComponentProps["createOrder"];
    createSubscription: PayPalButtonsComponentProps["createSubscription"];
    handleApprove: PayPalButtonsComponentProps["onApprove"];
    handleError: PayPalButtonsComponentProps["onError"];
    handleCancel: PayPalButtonsComponentProps["onCancel"];
}) {
    const [{ isPending, isRejected, isResolved }] =
        usePayPalScriptReducer();
    const { locale } = useLocale();

    if (isPending) {
        return (
            // Shows only a turning circle, so its name is for screen readers.
            <SolidButton disabled isLoading={true} aria-label={texts.loadingPayPal[locale]}>
                {texts.loadingPayPal[locale]}
            </SolidButton>
        );
    }

    if (isRejected) {
        return (
            <SolidButton disabled className="!bg-red-600">
                {texts.payPalNotLoaded[locale]}
            </SolidButton>
        );
    }

    if (isResolved) {
        return (
            <PayPalButtons
                {...(mode === "subscription"
                    ? { createSubscription }
                    : { createOrder })}
                onApprove={handleApprove}
                onError={handleError}
                onCancel={handleCancel}
                style={{
                    layout: "vertical",
                    color: "blue",
                }}
            />
        );
    }

    return null;
}

/**
 * PayPal Smart Button Component using official React library
 *
 * IMPORTANT: This component must be wrapped by PayPalScriptProvider at a higher level
 * (e.g., page level) with the appropriate clientId.
 *
 * Uses @paypal/react-paypal-js for proper React integration
 */
export function PayPalButton({
    planId,
    merchantAccountId,
    activeTenant,
    mode = "one-time",
    contactId,
    parentModel,
    parentId,
    onSuccess,
    onError,
    onCancel,
    className = "",
}: PayPalButtonProps) {
    const { locale } = useLocale();
    const [error, setError] = useState<string | null>(null);

    // createOrder handler for PayPal (one-time payments)
    const createOrder: PayPalButtonsComponentProps["createOrder"] =
        async () => {
            setError(null);
            try {
                if (mode === "subscription") {
                    // For subscriptions, we need to create subscription and get approval URL
                    // This will be handled by createSubscription instead
                    throw new Error(
                        "Use createSubscription for subscription mode",
                    );
                }

                const response = await fetch(
                    "/api/payments/checkout",
                    {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            planId,
                            merchantAccountId,
                            activeTenant,
                            contactId,
                            parentModel,
                            parentId,
                        }),
                    },
                );

                const data: unknown = await response.json();
                // Strict read: a null body throws here, as before.
                const failed = readPropertyStrict(data, "err");
                const orderId = readProperty(readProperty(data, "data"), "orderId");

                if (failed || typeof orderId !== "string" || !orderId) {
                    throw new Error(failureMessage(data, texts.orderFailed[locale]));
                }

                return orderId;
            } catch (err) {
                const errorMsg = thrownMessage(err) || texts.unexpected[locale];
                setError(errorMsg);
                onError(err);
                throw err;
            }
        };

    // createSubscription handler for PayPal (subscription payments)
    const createSubscription: PayPalButtonsComponentProps["createSubscription"] =
        async () => {
            setError(null);
            try {
                const response = await fetch(
                    "/api/payments/subscription",
                    {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            newPlanId: planId,
                            merchantAccountId,
                            activeTenant,
                        }),
                    },
                );

                const data: unknown = await response.json();

                // Strict read: a null body throws here, as before.
                const failed = readPropertyStrict(data, "err");
                // PayPal only knows its own id, not the one of our record.
                const subscriptionId = readProperty(
                    readProperty(data, "data"),
                    "paypalSubscriptionId",
                );

                if (failed || typeof subscriptionId !== "string" || !subscriptionId) {
                    const errorMessage = failureMessage(
                        data,
                        texts.subscriptionFailed[locale],
                    );
                    throw new Error(errorMessage);
                }

                // Return the subscription ID - PayPal SDK will handle approval URL
                return subscriptionId;
            } catch (err) {
                const errorMsg = thrownMessage(err) || texts.unexpected[locale];
                setError(errorMsg);
                onError(err);
                throw err;
            }
        };

    // onApprove handler (handles both one-time and subscription approvals)
    const handleApprove: PayPalButtonsComponentProps["onApprove"] = async (
        data,
        actions,
    ) => {
        setError(null);
        try {
            if (mode === "subscription") {
                // For subscriptions, approval happens via webhook
                // No capture needed - just notify success
                onSuccess(data.subscriptionID || "");
            } else {
                // For one-time payments, capture the payment
                const response = await fetch("/api/payments/capture", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        orderId: data.orderID,
                        activeTenant: activeTenant,
                    }),
                });

                const result: unknown = await response.json();

                // Strict read: a null body throws here, as before.
                if (
                    readPropertyStrict(result, "err") ||
                    !readProperty(result, "data")
                ) {
                    // Declined: PayPal lets the buyer choose another way to pay for this order.
                    if (readProperty(readProperty(result, "data"), "retry") === "same_order") {
                        setError(failureMessage(result, texts.captureFailed[locale]));
                        return actions.restart();
                    }
                    throw new Error(
                        failureMessage(result, texts.captureFailed[locale]),
                    );
                }

                // Success - call the onSuccess callback
                onSuccess(data.orderID);
            }
        } catch (err) {
            const errorMsg =
                thrownMessage(err) ||
                (mode === "subscription"
                    ? texts.subscriptionFailed[locale]
                    : texts.captureFailed[locale]);
            setError(errorMsg);
            onError(err);
        }
    };

    // onError handler
    const handleError: PayPalButtonsComponentProps["onError"] = (err) => {
        const errorMessage =
            typeof err === "object" && err !== null && "message" in err
                ? String(err.message)
                : texts.paymentFailed[locale];
        setError(errorMessage);
        onError(err);
    };

    // onCancel handler
    const handleCancel: PayPalButtonsComponentProps["onCancel"] = () => {
        if (onCancel) {
            onCancel();
        }
    };

    // The buttons stay: after a failure the buyer can try again.
    return (
        <div className={className}>
            {error && (
                <p role="alert" className="mb-2 text-sm text-red-600 dark:text-red-400">
                    {error}
                </p>
            )}
            <PayPalButtonsWrapper
                mode={mode}
                createOrder={createOrder}
                createSubscription={createSubscription}
                handleApprove={handleApprove}
                handleError={handleError}
                handleCancel={handleCancel}
            />
        </div>
    );
}
