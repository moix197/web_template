"use client";

import { useContext } from "react";
import { GeneralTab } from "@moix197/dashboard";
import { DashboardDataContext } from "@moix197/dashboard";
import type { UpdateCbOptions, UpdateCbFn } from "@moix197/dashboard";
import { uiStrings, useLocale } from "@moix197/i18n";

interface FormInlineProps {
    item?: any;
    category?: string;
    cb?: UpdateCbFn;
    updateValues?: any;
    resetValues?: () => void;
    show?: boolean;
    operationType?: "create" | "update";
}

function FormInline({
    item,
    category,
    cb,
    updateValues,
    resetValues,
    show = false,
    operationType = "update",
}: FormInlineProps) {
    const { config } = useContext(DashboardDataContext);
    const { locale } = useLocale();

    if (!show) return null;

    // Determine which form values to use based on operationType
    const formValues = config[updateValues?.name]
        ? operationType === "create"
            ? config[updateValues?.name]?.forms?.create?.values
            : config[updateValues?.name]?.forms?.update?.values
        : updateValues?.values;

    return (
        <div className="w-full">
            <GeneralTab
                btnText={operationType === "create" ? (uiStrings.create[locale] ?? uiStrings.create.en) : (uiStrings.save[locale] ?? uiStrings.save.en)}
                formValues={formValues}
                activationToggle={updateValues?.hasSepareteActivationToggle}
                activationList={updateValues?.activationList}
                existingValues={item}
                operationType={operationType}
                updateCb={async (options: UpdateCbOptions) => {
                    if (cb) {
                        const result = await cb(options);
                        resetValues?.();
                        return result;
                    }
                }}
            />
        </div>
    );
}

export default FormInline;
