"use client";

import { useContext } from "react";
import { GeneralTab } from "@moix197/dashboard";
import { DashboardDataContext } from "@moix197/dashboard";

interface FormInlineProps {
    item?: any;
    category?: string;
    cb?: (newItem: any) => Promise<void>;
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
                btnText={operationType === "create" ? "Create" : "Save"}
                formValues={formValues}
                activationToggle={updateValues?.hasSepareteActivationToggle}
                activationList={updateValues?.activationList}
                existingValues={item}
                operationType={operationType}
                updateCb={async (newItem: any) => {
                    if (cb) {
                        const result = await cb(newItem);
                        resetValues?.();
                        return result;
                    }
                }}
            />
        </div>
    );
}

export default FormInline;
