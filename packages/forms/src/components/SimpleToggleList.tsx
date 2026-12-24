import { useEffect, useRef, useState } from "react";
import { SimpleToggle } from "@moix197/forms";
import { TitleLg } from "@moix197/base-ui";
import { SectionBorder } from "@moix197/base-ui";
import { useDashboardData } from "@moix197/dashboard";
import type { DataRecord } from "@moix197/helpers";

/** A category item offered as a toggle; `name` is its label. */
interface ToggleItem extends DataRecord {
    name?: string;
}

interface SimpleToggleListProps {
    title?: string;
    categoryName?: string;
    cb?: (newItem: DataRecord) => void;
    existingValues?: readonly unknown[];
    valueToUpdate?: string;
    className?: string;
}

function SimpleToggleList({
    title = "",
    categoryName = "",
    cb,
    existingValues = [],
    valueToUpdate = "",
    className,
}: SimpleToggleListProps) {
    const [availableValues, setAvailableValues] = useState<ToggleItem[]>([]);
    // A ref: a second switch can be waiting for the first one to be saved.
    const updatedValue = useRef<readonly unknown[]>([]);

    useDashboardData(categoryName, setAvailableValues, null, null);

    useEffect(() => {
        updatedValue.current = existingValues;
    }, [existingValues]);

    const handleToggleChange = async (item: ToggleItem, val: boolean | undefined) => {
        const newVal = val
            ? [...updatedValue.current, item[valueToUpdate]]
            : updatedValue.current.filter((i) => i !== item[valueToUpdate]);

        updatedValue.current = newVal;

        // Avoid triggering `cb` if it's causing unnecessary state changes
        if (cb) {
            const tempObj: DataRecord = {};
            tempObj[categoryName] = newVal;
            await cb(tempObj); // Make sure this does not trigger infinite loops
        }
    };

    return (
        <SectionBorder className={className}>
            <div className="flex w-full flex-col gap-6">
                {title && (
                    <div>
                        <TitleLg>{title}</TitleLg>
                    </div>
                )}
                {/* evaluated Phase 6 — intentional empty-state guard, no status
                    migration needed. `availableValues` initializes to `[]`
                    (never null) and an empty list is a valid terminal render —
                    show nothing. See Design Decision 6 of
                    plans/DONE_migrate-dashboard-consumers-to-new-apis.md. */}
                {availableValues?.length > 0 &&
                    availableValues.map((item, index) => {
                        return (
                            <div
                                key={`${categoryName}_${index}_toggle_cont`}
                                className="border-b border-gray-700"
                            >
                                <div className="mb-2">
                                    <SimpleToggle
                                        name={item.name}
                                        value={existingValues.includes(
                                            item[valueToUpdate]
                                        )}
                                        cb={(itemName, val) =>
                                            handleToggleChange(item, val)
                                        } // Call the helper function
                                    />
                                </div>
                            </div>
                        );
                    })}
            </div>
        </SectionBorder>
    );
}

export { SimpleToggleList };
