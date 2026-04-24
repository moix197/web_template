"use client";

import { useContext, useState, useMemo, useEffect } from "react";
import { SelectionGrid } from "./SelectionGrid";
import { LoadingCont } from "../loaders/LoadingCont";
import {
    useDashboardData,
    DashboardDataContext,
    useCategoryStatus,
} from "@moix197/dashboard";
import type { BulkFetchRequest } from "@moix197/dashboard";
import { getByPath } from "@moix197/helpers";
import { SectionBorder } from "../borders/SectionBorder";
import { Alert, AlertDescription } from "../ui/alert";
import { PayPalScriptProvider } from "@paypal/react-paypal-js";

interface SelectionGridRelatedWrapperProps {
    relatedItemData: any[];
    relatedItem: any;
    activeTenantId: string;
    reloadData?: () => void;
}

export function SelectionGridRelatedWrapper({
    relatedItemData,
    relatedItem,
    activeTenantId,
    reloadData,
}: SelectionGridRelatedWrapperProps) {
    const componentProps = relatedItem.componentProps || {};
    const { bulkFetch } = useContext(DashboardDataContext);

    // Dev-only contract warning. `optionsCategory` is required for this
    // component to be usable — without it the options fetch never dispatches,
    // so the loading branch below holds indefinitely. Wrapped in useEffect so
    // it fires once per mount / prop-change rather than on every render (which
    // would double-fire under React StrictMode and spam on parent re-renders).
    useEffect(() => {
        if (
            process.env.NODE_ENV !== "production" &&
            !componentProps.optionsCategory
        ) {
            console.warn(
                "SelectionGridRelatedWrapper: optionsCategory prop is required",
            );
        }
    }, [componentProps.optionsCategory]);

    // Observe the options fetch lifecycle. Filter shape mirrors the
    // `useDashboardData(componentProps.optionsCategory, setOptions)` call
    // below (no filters → null) so both sides read the same cache slot —
    // key equality is the critical invariant; a mismatch returns idle forever.
    // Empty-string fallback: when `optionsCategory` is unset, buildCacheKey
    // produces an ":<tenantId>:" key that no fetcher ever touches, so phase
    // stays `idle` and the loading branch holds. This is the intended failure
    // mode for the misconfigured-parent case — the dev warn above flags it.
    const optionsCategoryStatus = useCategoryStatus(
        componentProps.optionsCategory ?? "",
        null,
    );

    // `extraDataCategory` / `extraData` is NOT a blocking requirement — it is
    // passed to `SelectionGrid` as `extraData={extraData || []}` below, so the
    // render proceeds regardless of whether extraData has loaded or errored.
    // Intentionally not calling `useCategoryStatus` for extraDataCategory:
    // there is no render gate to drive from its phase.

    // State for options and extra data
    const [systemMerchantAccounts, setSystemMerchantAccounts] =
        useState<any>(null);
    const [options, setOptions] = useState<any>(null);
    const [extraData, setExtraData] = useState<any>(null);
    const [checkoutSessions, setCheckoutSessions] = useState<any>(null);

    // Filter subscriptions by status from relatedItemData
    const activeSubscription = useMemo(() => {
        return relatedItemData?.find((sub) => sub.status === "active") || null;
    }, [relatedItemData]);

    const paypalClientId =
        systemMerchantAccounts?.[0]?.credentials?.pp_client_id;

    // Pre-warm all four sibling fetches in a single POST. Individual
    // useDashboardData calls below read from the same cache slots and hit the
    // warm cache instead of firing their own GETs. Conditional categories
    // (optionsCategory / extraDataCategory) are only added when their props
    // are set so the bulk request doesn't include bogus categories.
    // extraDataFilters is serialized in the dep array to prevent re-running
    // the effect on every render when the parent passes a new object literal
    // with identical values — bulkFetch deduplicates via cache so no POST
    // loop would occur, but the serialization avoids the wasted effect runs.
    // Pre-warm is lost on tenant switch (stale reqId guard drops the result);
    // child hooks repopulate individually on the new tenant.
    const extraDataFiltersKey = JSON.stringify(
        componentProps.extraDataFilters ?? null,
    );
    useEffect(() => {
        const requests: BulkFetchRequest[] = [
            { category: "system.merchantAccounts" },
            {
                category: "checkoutSessions",
                filters: {
                    status: "pending",
                    targetModel: "Subscription",
                    billToId: activeTenantId,
                },
            },
        ];
        if (componentProps.optionsCategory) {
            requests.push({ category: componentProps.optionsCategory });
        }
        if (componentProps.extraDataCategory) {
            requests.push({
                category: componentProps.extraDataCategory,
                filters: componentProps.extraDataFilters ?? undefined,
            });
        }
        bulkFetch(requests);
        // extraDataFiltersKey stands in for componentProps.extraDataFilters
        // reference identity — see serialization note above.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        bulkFetch,
        activeTenantId,
        componentProps.optionsCategory,
        componentProps.extraDataCategory,
        extraDataFiltersKey,
    ]);

    useDashboardData(
        "system.merchantAccounts",
        setSystemMerchantAccounts,
        false,
        null,
    );

    const scheduledSubscription = useMemo(() => {
        return (
            relatedItemData?.find((sub) => sub.status === "scheduled") || null
        );
    }, [relatedItemData]);

    // Enrich pending subscriptions with approval URLs from checkout sessions
    const pendingSubscriptions = useMemo(() => {
        const pending =
            relatedItemData?.filter(
                (sub) =>
                    sub.status === "pending_activation" ||
                    sub.status === "payment_session_pending",
            ) || [];

        // Always map pending subscriptions to attach approval URLs
        // If checkoutSessions hasn't loaded yet, approvalUrl will be null
        // When checkoutSessions loads, this memo will recalculate and attach the URL
        return pending.map((sub) => {
            const matchingSession = checkoutSessions?.find?.(
                (session: any) =>
                    session.targetId?.toString() === sub._id?.toString(),
            );

            return {
                ...sub,
                approvalUrl: matchingSession?.approvalUrl || null,
            };
        });
    }, [relatedItemData, checkoutSessions]);

    // Use useDashboardData instead of fetch for options
    // Supports both "system.plans" and "plans" patterns
    useDashboardData(componentProps.optionsCategory, setOptions, false, null);

    // Use useDashboardData for extra data with filters
    useDashboardData(
        componentProps.extraDataCategory,
        setExtraData,
        false,
        null,
        componentProps.extraDataFilters || null,
    );

    // Fetch checkout sessions for pending subscriptions

    useDashboardData("checkoutSessions", setCheckoutSessions, false, null, {
        status: "pending",
        targetModel: "Subscription",
        billToId: activeTenantId,
    });

    // Generic current item ID extraction using getByPath helper
    const currentItemId = componentProps.currentItemField
        ? getByPath(relatedItemData?.[0], componentProps.currentItemField)
        : null;

    // Error branch — previously invisible. `options === null` alone could not
    // distinguish a network failure from a pending fetch, so fetch errors
    // surfaced as infinite spinners. The phase check exposes them.
    if (optionsCategoryStatus.phase === "error") {
        return (
            <SectionBorder className="w-full">
                <Alert variant="destructive">
                    <AlertDescription>
                        {optionsCategoryStatus.error}
                    </AlertDescription>
                </Alert>
            </SectionBorder>
        );
    }

    // Loading branch. `invalidated` means the cache was cleared and a re-fetch
    // is imminent — treat identically to `loading`. `idle` covers the unset
    // `optionsCategory` prop case and any moment before the fetch starts.
    // `!activeSubscription` is an independent prop-derived gate (unchanged
    // behavior from pre-migration). SelectionGrid below receives
    // `items={options ?? []}`, which covers the one-frame window on warm-cache
    // mounts where phase=success but `useDashboardData`'s subscription has
    // not yet synced `setOptions`.
    if (
        optionsCategoryStatus.phase === "loading" ||
        optionsCategoryStatus.phase === "idle" ||
        optionsCategoryStatus.phase === "invalidated" ||
        !activeSubscription
    ) {
        return (
            <SectionBorder className="w-full">
                <LoadingCont isLoading={true} />
            </SectionBorder>
        );
    }

    // Use custom payload builder if provided, otherwise use default
    const defaultPayloadBuilder = (item: any, extra: any) => {
        return {
            [componentProps.itemIdField || "itemId"]: item._id,
            ...(extra
                ? { [componentProps.extraIdField || "extraId"]: extra._id }
                : {}),
            activeTenant: { _id: activeTenantId },
        };
    };

    if (paypalClientId) {
        return (
            <SectionBorder className="w-full">
                <PayPalScriptProvider
                    options={{
                        clientId: paypalClientId,
                        currency: "USD",
                        vault: true,
                        components: "buttons",
                        intent: "subscription",
                    }}
                >
                    <SelectionGrid
                        items={options ?? []}
                        currentItemId={currentItemId}
                        currentItem={activeSubscription}
                        activeTenant={{ _id: activeTenantId }}
                        activeSubscription={activeSubscription}
                        scheduledSubscription={scheduledSubscription}
                        pendingSubscriptions={pendingSubscriptions}
                        displayConfig={componentProps.displayConfig || {}}
                        actionConfig={{
                            ...componentProps.actionConfig,
                            payload:
                                componentProps.buildPayload ||
                                defaultPayloadBuilder,
                            onSuccess: () => {
                                if (reloadData) {
                                    reloadData();
                                }
                            },
                        }}
                        extraData={extraData || []}
                    />
                </PayPalScriptProvider>
            </SectionBorder>
        );
    }

    return (
        <SectionBorder className="w-full">
            <SelectionGrid
                items={options ?? []}
                currentItemId={currentItemId}
                currentItem={activeSubscription}
                activeTenant={{ _id: activeTenantId }}
                activeSubscription={activeSubscription}
                scheduledSubscription={scheduledSubscription}
                pendingSubscriptions={pendingSubscriptions}
                displayConfig={componentProps.displayConfig || {}}
                actionConfig={{
                    ...componentProps.actionConfig,
                    payload:
                        componentProps.buildPayload || defaultPayloadBuilder,
                    onSuccess: () => {
                        if (reloadData) {
                            reloadData();
                        }
                    },
                }}
                extraData={extraData || []}
            />
        </SectionBorder>
    );
}
