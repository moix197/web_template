"use client";

import { useState, useMemo } from "react";
import { SelectionGrid } from "./SelectionGrid";
import { LoadingCont } from "../loaders/LoadingCont";
import { useDashboardData } from "@moix197/dashboard";
import { getByPath } from "@moix197/helpers";
import { SectionBorder } from "../borders/SectionBorder";

interface SelectionGridRelatedWrapperProps {
    existingValues: any[];
    relatedItemData: any[];
    category: string;
    relatedItem: any;
    activeTenantId: string;
    parentId: string;
    reloadData?: () => void;
}

export function SelectionGridRelatedWrapper({
    existingValues = [],
    relatedItemData,
    category,
    relatedItem,
    activeTenantId,
    parentId,
    reloadData,
}: SelectionGridRelatedWrapperProps) {
    const componentProps = relatedItem.componentProps || {};

    // State for options and extra data
    const [options, setOptions] = useState<any>(null);
    const [extraData, setExtraData] = useState<any>(null);
    const [checkoutSessions, setCheckoutSessions] = useState<any>(null);

    // Filter subscriptions by status from relatedItemData
    const activeSubscription = useMemo(() => {
        return relatedItemData?.find((sub) => sub.status === "active") || null;
    }, [relatedItemData]);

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
                    sub.status === "payment_session_pending"
            ) || [];

        // If no checkout sessions yet, return pending subscriptions without enrichment
        if (!checkoutSessions || !Array.isArray(checkoutSessions)) {
            return pending;
        }

        // Enrich each pending subscription with its checkout session's approval URL
        return pending.map((sub) => {
            const matchingSession = checkoutSessions.find(
                (session: any) =>
                    session.targetId?.toString() === sub._id?.toString()
            );

            return {
                ...sub,
                approvalUrl: matchingSession?.approvalUrl || null,
            };
        });
    }, [relatedItemData, checkoutSessions]);

    // Use useDashboardData instead of fetch for options
    // Supports both "system.plans" and "plans" patterns
    useDashboardData(componentProps.optionsCategory, setOptions, false);

    // Use useDashboardData for extra data with filters
    useDashboardData(
        componentProps.extraDataCategory,
        setExtraData,
        false,
        null,
        componentProps.extraDataFilters || null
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

    // Show loading while data is being fetched
    if (!componentProps.optionsCategory || options === null) {
        return <LoadingCont isLoading={true} />;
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

    return (
        <SectionBorder className="w-full">
            <SelectionGrid
                items={options}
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
                gridCols={componentProps.gridCols || 3}
                extraData={extraData || []}
            />
        </SectionBorder>
    );
}
