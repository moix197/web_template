"use client";

import { useContext, useState, useMemo, useEffect } from "react";
import { SelectionGrid } from "./SelectionGrid";
import type { SelectionGridProps } from "./SelectionGrid";
import type {
    CheckoutSessionRecord,
    GridItem,
    MerchantAccountRecord,
    PlanItem,
    SelectionActionResult,
    SelectionExtra,
    SubscriptionRecord,
} from "./types/selectionGridTypes";
import { LoadingCont } from "../loaders/LoadingCont";
import {
    useDashboardData,
    DashboardDataContext,
    useCategoryStatus,
} from "@moix197/dashboard";
import type { BulkFetchRequest } from "@moix197/dashboard";
import type { RelatedComponentProps, ResolvedConfigTexts } from "@moix197/helpers";
import {
    getByPath,
    groupPlansByCurrency,
    resolveDefaultPlanCurrency,
    getEligibleMerchantAccounts,
} from "@moix197/helpers";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../ui/tabs";
import { SectionBorder } from "../borders/SectionBorder";
import { Alert, AlertDescription } from "../ui/alert";
import { PayPalScriptProvider } from "@paypal/react-paypal-js";
import { uiStrings, useLocale } from "@moix197/i18n";
import { useAwaitActivation } from "./utils/useAwaitActivation";

/**
 * `componentProps` of a SelectionGrid related section as the wrapper reads them.
 * Texts are already locale-resolved strings (`resolveConfigLocales`). The grid
 * needs `displayConfig`, `actionConfig`, `optionsCategory` and
 * `extraDataCategory`; a section missing one is misconfigured (the grid then
 * renders with the gaps, as before).
 */
export interface SelectionGridComponentProps
    extends Omit<ResolvedConfigTexts<RelatedComponentProps>, "displayConfig"> {
    readonly displayConfig?: SelectionGridProps["displayConfig"];
    readonly buildPayload?: SelectionGridProps["actionConfig"]["payload"];
}

interface SelectionGridRelatedWrapperProps {
    /** The related rows (subscriptions); untyped rows are read as `SubscriptionRecord`s. */
    relatedItemData: readonly SubscriptionRecord[];
    relatedItem: { readonly componentProps?: SelectionGridComponentProps };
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
    const { locale } = useLocale();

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
        useState<MerchantAccountRecord[] | null>(null);
    const [options, setOptions] = useState<PlanItem[] | null>(null);
    const [extraData, setExtraData] = useState<SelectionExtra[] | null>(null);
    const [checkoutSessions, setCheckoutSessions] = useState<
        CheckoutSessionRecord[] | null
    >(null);

    // Filter subscriptions by status from relatedItemData
    const activeSubscription = useMemo(() => {
        return relatedItemData?.find((sub) => sub.status === "active") || null;
    }, [relatedItemData]);

    const awaitActivation = useAwaitActivation(
        activeSubscription && `${activeSubscription._id}:${activeSubscription.planId}`,
        () => reloadData?.(),
    );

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
                (session) =>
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
    // An unset category is a no-op either way (the hook skips a falsy one).
    useDashboardData(componentProps.optionsCategory ?? "", setOptions, false, null);

    // Use useDashboardData for extra data with filters
    useDashboardData(
        componentProps.extraDataCategory ?? "",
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

    // The price field name for plans — confirmed from plans config.
    const priceField: string =
        componentProps.displayConfig?.priceField ?? "price";

    // Memoize grouping so tab switches (pure activeCurrency state changes)
    // never recompute and never trigger a refetch.
    const currencyGroups = useMemo(
        () => groupPlansByCurrency(options ?? [], priceField),
        [options, priceField],
    );

    // Pre-select USD when available; otherwise first present currency.
    // Initialized once from currencyGroups on first non-null options load.
    const [activeCurrency, setActiveCurrency] = useState<string>(() =>
        resolveDefaultPlanCurrency(Object.keys(currencyGroups)),
    );

    // Sync activeCurrency when options first arrive (currencyGroups goes from
    // {} to a populated map). Only updates when activeCurrency is still the
    // empty-string sentinel (i.e. options hadn't loaded at mount time).
    const currencyKeys = Object.keys(currencyGroups);
    useEffect(() => {
        if (activeCurrency === "" && currencyKeys.length > 0) {
            setActiveCurrency(resolveDefaultPlanCurrency(currencyKeys));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currencyKeys.join(",")]);

    // Derive eligible accounts for the active currency tab.
    // activeCurrency is safe to use here: plans are grouped by currency tab and
    // each TabsContent only renders plans for that tab, so a user cannot select
    // a plan from a different currency while activeCurrency shows another value.
    const eligibleAccounts = useMemo(
        () => getEligibleMerchantAccounts(systemMerchantAccounts ?? [], activeCurrency),
        [systemMerchantAccounts, activeCurrency],
    );

    // Derive PayPal client ID from the eligible connected PayPal account only.
    const eligiblePaypalAccount = eligibleAccounts.find(
        (a) => a.provider?.toLowerCase() === "paypal" && a.credentials?.pp_client_id,
    );
    const paypalClientId: string | undefined = eligiblePaypalAccount?.credentials?.pp_client_id;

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
    const defaultPayloadBuilder = (
        item: GridItem | null,
        extra?: SelectionExtra | null,
    ) => {
        // `item` is null only before a plan is picked; the grid sets it before it pays.
        if (!item) {
            throw new TypeError("Cannot read properties of null (reading '_id')");
        }
        return {
            [componentProps.itemIdField || "itemId"]: item._id,
            ...(extra
                ? { [componentProps.extraIdField || "extraId"]: extra._id }
                : {}),
            activeTenant: { _id: activeTenantId },
        };
    };

    // Shared SelectionGrid props — reused in both the currency-tab and
    // single-currency render paths to avoid duplication.
    const sharedGridProps = {
        currentItemId,
        currentItem: activeSubscription,
        activeTenant: { _id: activeTenantId },
        activeSubscription,
        scheduledSubscription,
        pendingSubscriptions,
        displayConfig: componentProps.displayConfig || {},
        actionConfig: {
            ...componentProps.actionConfig,
            payload: componentProps.buildPayload || defaultPayloadBuilder,
            onSuccess: ({ awaitsActivation }: SelectionActionResult) => {
                reloadData?.();
                if (awaitsActivation) awaitActivation();
            },
        },
        extraData: extraData || [],
        eligibleAccounts,
        activeCurrency,
    };

    // Gate: render currency tab bar only when the config opts in via
    // `currencyField` AND at least 2 distinct currencies are present.
    const showCurrencyTabs =
        Boolean(componentProps.displayConfig?.currencyField) &&
        currencyKeys.length >= 2;

    // Polished currency switcher — shared between both render branches so the
    // PayPal and non-PayPal paths are visually identical. Factored out here to
    // keep both return statements below the 30-line guideline. Called, not used
    // as a component: as one it would be new, and mounted again, at every render.
    function renderCurrencyTabs() {
        return (
            <Tabs value={activeCurrency} onValueChange={setActiveCurrency}>
                <div className="flex flex-col items-center gap-1 mb-6">
                    <span className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
                        {uiStrings.planPicker.currency[locale]}
                    </span>
                    <TabsList className="h-auto bg-muted/60 border border-border p-1 gap-1 rounded-full">
                        {currencyKeys.map((currency) => (
                            <TabsTrigger
                                key={currency}
                                value={currency}
                                className="cursor-pointer px-5 py-2 text-sm font-semibold tracking-wide rounded-full border border-transparent text-muted-foreground hover:bg-button-hover hover:text-button-hover-text data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:border-primary data-[state=active]:shadow-sm transition-colors"
                            >
                                {currency}
                            </TabsTrigger>
                        ))}
                    </TabsList>
                </div>
                {currencyKeys.map((currency) => (
                    <TabsContent key={currency} value={currency}>
                        <SelectionGrid
                            items={currencyGroups[currency] ?? []}
                            {...sharedGridProps}
                        />
                    </TabsContent>
                ))}
            </Tabs>
        );
    }

    if (paypalClientId) {
        return (
            <SectionBorder className="w-full">
                <PayPalScriptProvider
                    options={{
                        clientId: paypalClientId,
                        currency: activeCurrency || "USD",
                        vault: true,
                        components: "buttons",
                        intent: "subscription",
                    }}
                >
                    {showCurrencyTabs ? (
                        renderCurrencyTabs()
                    ) : (
                        <SelectionGrid
                            items={options ?? []}
                            {...sharedGridProps}
                        />
                    )}
                </PayPalScriptProvider>
            </SectionBorder>
        );
    }

    return (
        <SectionBorder className="w-full">
            {showCurrencyTabs ? (
                renderCurrencyTabs()
            ) : (
                <SelectionGrid items={options ?? []} {...sharedGridProps} />
            )}
        </SectionBorder>
    );
}
