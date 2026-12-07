"use client";

import { useContext, useEffect, useState } from "react";
import { DrawerBasic } from "@moix197/base-ui";
import { SolidButton } from "@moix197/base-ui";
import { GeneralTab } from "@moix197/dashboard";
import { DashboardDataContext } from "@moix197/dashboard";
import type { UpdateCbOptions, UpdateCbFn } from "@moix197/dashboard";
import { uiStrings, useLocale } from "@moix197/i18n";
import type { DataRecord } from "@moix197/helpers";
import type { FormUpdateValues } from "../types";
import { sectionFormFields } from "../utils";

interface FormDrawerProps {
    triggerBtnText?: string;
    item?: DataRecord | null;
    category?: string;
    cb?: UpdateCbFn;
    updateValues?: FormUpdateValues;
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
    const [drawerItem, setDrawerItem] = useState<DataRecord | null>(null);
    const { config } = useContext(DashboardDataContext);
    // An unset name looked up the literal "undefined" key before; String() keeps that.
    const configKey = String(updateValues?.name);
    const isEmbeddedArrayItem = !config[configKey];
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
    const formValues = config[configKey]
        ? operationType === "create"
            ? config[configKey]?.forms?.create?.values
            : config[configKey]?.forms?.update?.values
        : sectionFormFields(updateValues?.values);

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
                    activationToggle={Boolean(updateValues?.hasSepareteActivationToggle)}
                    activationList={updateValues?.activationList ?? []}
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
