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
}

function FormInline({
    item,
    category,
    cb,
    updateValues,
    resetValues,
    show = false,
}: FormInlineProps) {
    const { config } = useContext(DashboardDataContext);

    if (!show) return null;

    return (
        <div className="w-full p-4 bg-gray-800/50 rounded-lg border border-gray-700 mt-4">
            <GeneralTab
                btnText="Save"
                formValues={
                    config[updateValues?.name]
                        ? config[updateValues?.name]?.forms?.update?.values
                        : updateValues?.values
                }
                activationToggle={updateValues?.hasSepareteActivationToggle}
                activationList={updateValues?.activationList}
                existingValues={item}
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
