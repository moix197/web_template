"use client";

import { useContext } from "react";
import { GeneralTab } from "@moix197/dashboard";
import { DashboardDataContext } from "@moix197/dashboard";
import type { UpdateCbOptions, UpdateCbFn } from "@moix197/dashboard";
import { uiStrings, useLocale } from "@moix197/i18n";
import type { DataRecord } from "@moix197/helpers";
import type { FormUpdateValues } from "../types";
import { sectionFormFields } from "../utils";

interface FormInlineProps {
    item?: DataRecord | null;
    category?: string;
    cb?: UpdateCbFn;
    updateValues?: FormUpdateValues;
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
    // An unset name looked up the literal "undefined" key before; String() keeps that.
    const configKey = String(updateValues?.name);
    const formValues = config[configKey]
        ? operationType === "create"
            ? config[configKey]?.forms?.create?.values
            : config[configKey]?.forms?.update?.values
        : sectionFormFields(updateValues?.values);

    return (
        <div className="w-full">
            <GeneralTab
                btnText={operationType === "create" ? (uiStrings.create[locale] ?? uiStrings.create.en) : (uiStrings.save[locale] ?? uiStrings.save.en)}
                formValues={formValues}
                activationToggle={Boolean(updateValues?.hasSepareteActivationToggle)}
                activationList={updateValues?.activationList ?? []}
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
