"use client";
import {
    DashboardDataContext,
    useDashboardData,
} from "@moix197/base-dashboard";
import { MainWithTabs, toAutoSaveResult } from "@moix197/dashboard";
import type {
    DashboardItem,
    DashboardRelatedSection,
    RelatedDataByCategory,
    UpdateCbOptions,
} from "@moix197/dashboard";
import { getByPath } from "@moix197/helpers";
import { postCall, TitleXl } from "@moix197/base-ui";
import {
    notificationFromResponse,
    useNotificationActions,
} from "@moix197/notifications";
import { useTenantData } from "@moix197/workspaces";
import { useParams } from "next/navigation";
import { useContext, useEffect, useState, useCallback, useMemo } from "react";
import { PayPalScriptProvider } from "@paypal/react-paypal-js";
import { useLastRows } from "@moix197/dashboard/src/hooks/useLastRows";
import { uiStrings, useLocale } from "@moix197/i18n";

function OptionsPage() {
    const { tenantSlug } = useParams() as { tenantSlug: string };
    const { locale } = useLocale();
    const [existingValues, setExistingValues] = useState<DashboardItem | null>({});
    const [mainRelatedData, setMainRelatedData] = useState<RelatedDataByCategory>({});
    const [regularTabData, setRegularTabData] = useState<RelatedDataByCategory>({});
    const [isFetchingMainRelated, setIsFetchingMainRelated] = useState(false);
    const [isFetchingRegularTab, setIsFetchingRegularTab] = useState(false);
    const [activeTab, setActiveTab] = useState("general");
    const { showNotification } = useNotificationActions();
    const { config, getAllItems, cacheVersion } =
        useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();
    const orLastRows = useLastRows();
    const [systemMerchantAccounts, setSystemMerchantAccounts] =
        useState<readonly DashboardItem[] | null>(null);

    useDashboardData("tenants", setExistingValues, { slug: tenantSlug });

    // Fetch system merchant accounts for PayPal integration
    useDashboardData(
        "system.merchantAccounts",
        setSystemMerchantAccounts,
        false,
        null,
    );

    // Get PayPal client ID from first connected merchant account
    const paypalClientId = getByPath(
        systemMerchantAccounts,
        "0.credentials.pp_client_id",
    );

    // Get related items configuration
    const relatedItems = useMemo(
        () => config["tenants"]?.forms?.update?.related || [],
        [config],
    );

    const showAtMainItems = useMemo(
        () =>
            relatedItems.filter(
                (item) => item.showAtMain || item.showAtMainTop,
            ),
        [relatedItems],
    );

    const regularTabItems = useMemo(
        () =>
            relatedItems.filter(
                (item) => !item.showAtMain && !item.showAtMainTop,
            ),
        [relatedItems],
    );

    const shouldLoadMainRelated =
        !!existingValues?._id &&
        showAtMainItems.length > 0 &&
        activeTab === "general";
    const isLoadingMainRelated = shouldLoadMainRelated && isFetchingMainRelated;

    // Load data for showAtMain/showAtMainTop items
    useEffect(() => {
        if (!shouldLoadMainRelated) {
            return;
        }

        // Latest-wins: an overlapping older fetch must not overwrite newer
        // data or clear the loading flag early.
        let cancelled = false;

        const loadMainRelatedData = async () => {
            setIsFetchingMainRelated(true);
            const result: RelatedDataByCategory = {};

            await Promise.all(
                showAtMainItems.map(async (item) => {
                    // An unset relatedValue keys "undefined", as before.
                    const filter = {
                        [String(item.relatedValue)]: existingValues?._id,
                        ...(item.relatedDataFilters || {}),
                    };
                    const data = (await getAllItems(item.name, filter))?.data;
                    result[item.name] = orLastRows(item.name, String(existingValues?._id), data);
                }),
            );

            if (cancelled) return;
            setMainRelatedData(result);
            setIsFetchingMainRelated(false);
        };

        loadMainRelatedData();
        return () => {
            cancelled = true;
        };
    }, [
        existingValues?._id,
        shouldLoadMainRelated,
        getAllItems,
        showAtMainItems,
        cacheVersion,
        orLastRows,
    ]);

    const activeTabItem = useMemo(
        () =>
            !existingValues?._id ||
            activeTab === "general" ||
            regularTabItems.length === 0
                ? undefined
                : regularTabItems.find((item) => item.name === activeTab),
        [existingValues?._id, activeTab, regularTabItems],
    );
    const isLoadingRegularTab = !!activeTabItem && isFetchingRegularTab;

    // Load data for regular tabs (only for active tab)
    useEffect(() => {
        if (!activeTabItem) {
            return;
        }

        let cancelled = false;

        const loadTabData = async () => {
            setIsFetchingRegularTab(true);
            const filter = {
                [String(activeTabItem.relatedValue)]: existingValues?._id,
                ...(activeTabItem.relatedDataFilters || {}),
            };
            const data = (await getAllItems(activeTabItem.name, filter))?.data;
            if (cancelled) return;

            const rows = orLastRows(activeTabItem.name, String(existingValues?._id), data);
            setRegularTabData((prev) => ({
                ...prev,
                [activeTabItem.name]: rows,
            }));
            setIsFetchingRegularTab(false);
        };

        loadTabData();
        return () => {
            cancelled = true;
        };
    }, [
        existingValues?._id,
        activeTabItem,
        getAllItems,
        cacheVersion,
        orLastRows,
    ]);

    const update = useCallback(
        async ({ data, category: cat, itemId: item_id }: UpdateCbOptions) => {
            const postItem = {
                data,
                category: cat,
                activeTenant: activeTenant || null,
                id: item_id || existingValues?._id,
            };
            const result = await postCall("/api/update", postItem);
            showNotification(notificationFromResponse(result));
            return toAutoSaveResult(result);
        },
        [activeTenant, existingValues?._id, showNotification],
    );

    const getRelatedItemsAndOrderByPosition = useCallback((
        relatedItems: readonly DashboardRelatedSection[],
    ) => {
        const tempObj: Record<
            "showAtMainTop" | "showAtMain" | "regular",
            DashboardRelatedSection[]
        > = { showAtMainTop: [], showAtMain: [], regular: [] };

        relatedItems.forEach((item) => {
            tempObj[
                item?.showAtMainTop
                    ? "showAtMainTop"
                    : item?.showAtMain
                      ? "showAtMain"
                      : "regular"
            ].push(item);
        });

        return tempObj;
    }, []);

    const relatedItemsAry = useMemo(
        () =>
            relatedItems.length > 0
                ? getRelatedItemsAndOrderByPosition(relatedItems)
                : [],
        [relatedItems, getRelatedItemsAndOrderByPosition],
    );

    const content = (
        <div>
            {existingValues?._id && (
                <main className="flex-1  py-6 p-0 md:p-6 flex flex-wrap">
                    <div className="w-full text-center mb-8">
                        <TitleXl as="h1">{uiStrings.nav.manageYourWorkspace[locale]}</TitleXl>
                    </div>
                    <MainWithTabs
                        existingValues={existingValues}
                        category={"tenants"}
                        parentCategory=""
                        itemId={existingValues?._id}
                        tenantSlug={tenantSlug}
                        updateCb={update}
                        config={config}
                        activeTenant={activeTenant}
                        // "" before the tenant loads, as the tenant container passes it.
                        activeTenantId={activeTenant?._id ?? ""}
                        relatedItemsAry={relatedItemsAry}
                        arrayListItems={
                            config["tenants"]?.forms?.update?.arrayList
                        }
                        mainRelatedData={mainRelatedData}
                        regularTabData={regularTabData}
                        activeTab={activeTab}
                        isLoadingMainRelated={isLoadingMainRelated}
                        isLoadingRegularTab={isLoadingRegularTab}
                        useUrlNavigation={false}
                        onTabChange={setActiveTab}
                    ></MainWithTabs>
                </main>
            )}
        </div>
    );

    // Wrap with PayPalScriptProvider if clientId is available
    if (paypalClientId) {
        return (
            <PayPalScriptProvider
                options={{
                    clientId: String(paypalClientId),
                    currency: "USD",
                    vault: true,
                    components: "buttons",
                    intent: "subscription",
                }}
            >
                {content}
            </PayPalScriptProvider>
        );
    }

    // Return content without provider if no PayPal merchant account
    return content;
}

export default OptionsPage;
