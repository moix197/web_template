"use client";

import { useContext, useEffect, useState } from "react";
import { DrawerBasic } from "@moix197/base-ui";
import { SolidButton } from "@moix197/base-ui";
import { GeneralTab } from "@moix197/dashboard";
import { DashboardDataContext } from "@moix197/dashboard";
import type { UpdateCbOptions, UpdateCbFn } from "@moix197/dashboard";
import { uiStrings, useLocale } from "@moix197/i18n";

interface FormDrawerProps {
    triggerBtnText?: string;
    item?: any;
    category?: string;
    cb?: UpdateCbFn;
    updateValues?: any;
    resetValues?: () => void;
    title?: string;
    operationType?: "create" | "update";
    activeTenantId?: string;
}

function FormDrawer({
    triggerBtnText,
    item,
    category,
    cb,
    updateValues,
    resetValues,
    title = "",
    operationType = "update",
    activeTenantId = "",
}: FormDrawerProps) {
    const [openDrawer, setOpenDrawer] = useState(false);
    const [drawerItem, setDrawerItem] = useState<any>(null);
    const { config } = useContext(DashboardDataContext);
    const isEmbeddedArrayItem = !config[updateValues?.name];
    const { locale } = useLocale();

    useEffect(() => {
        if (!item || triggerBtnText) return;

        // Store stable copy when drawer first opens
        if (!openDrawer) {
            setDrawerItem(item);
        }

        setOpenDrawer(true);
    }, [item, triggerBtnText, openDrawer]);

    // Determine which form values to use based on operationType
    const formValues = config[updateValues?.name]
        ? operationType === "create"
            ? config[updateValues?.name]?.forms?.create?.values
            : config[updateValues?.name]?.forms?.update?.values
        : updateValues?.values;

    return (
        <>
            {triggerBtnText && (
                <SolidButton onClick={() => setOpenDrawer(true)}>
                    {triggerBtnText}
                </SolidButton>
            )}
            <DrawerBasic
                className="min-w-[100%] sm:min-w-[600px] b border-l border-third pt-0 px-4"
                openDrawer={openDrawer}
                setOpenDrawer={() => {
                    setOpenDrawer(false);
                    resetValues && resetValues();
                }}
                title={title}
            >
                <GeneralTab
                    btnText={operationType === "create" ? (uiStrings.create[locale] ?? uiStrings.create.en) : (uiStrings.save[locale] ?? uiStrings.save.en)}
                    formValues={formValues}
                    fieldList={
                        operationType === "update" && !isEmbeddedArrayItem
                            ? (category ? config[category]?.forms?.update?.fieldList : [])
                            : []
                    }
                    category={category}
                    activeTenantId={activeTenantId}
                    activationToggle={updateValues?.hasSepareteActivationToggle}
                    activationList={updateValues?.activationList}
                    existingValues={drawerItem}
                    operationType={operationType}
                    isCollapsible={false}
                    updateCb={async (options: UpdateCbOptions) => {
                        if (cb) {
                            return await cb(options);
                        }
                    }}
                ></GeneralTab>
            </DrawerBasic>
        </>
    );
}

export default FormDrawer;
