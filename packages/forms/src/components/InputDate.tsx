import { useState, useEffect } from "react";
import { Datepicker } from "flowbite-react";
import FormLabel from "./FormLabel";
import {
    LoadingCont,
    SaveStatusIndicator,
    useAutoSave,
} from "@moix197/base-ui";
import { setNestedValue } from "@moix197/helpers";
import InputTime from "./InputTime";

interface InputDateProps {
    value: any;
    setValue: (value: any) => void;
    name: string;
    label?: string;
    placeholder?: string;
    disable?: boolean;
    operationType?: string;
    cb?: any;
    dateView?: "full" | "month" | "year" | "month-year";
    minDate?: Date;
    maxDate?: Date;
    autoHide?: boolean;
    weekStart?: number;
    calculatedFieldDependencies?: string[];
    getCalculatedFieldValue?: (fieldName: string) => any;
    includeTime?: boolean; // NEW: Show time input next to date
}

function InputDate({
    value,
    setValue,
    name,
    label = "",
    placeholder = "Select date...",
    disable = false,
    operationType,
    cb,
    minDate,
    maxDate,
    autoHide = true,
    weekStart = 1, // Monday as default
    calculatedFieldDependencies,
    getCalculatedFieldValue,
    includeTime = false,
}: InputDateProps) {
    const [selectedDate, setSelectedDate] = useState<Date | null>();

    // Auto-save hook with date formatting
    const { isLoading, error, success, hasChanges, triggerSave } = useAutoSave({
        name,
        value,
        operationType,
        cb,
        calculatedFieldDependencies,
        getCalculatedFieldValue,
        extractValueFn: (dateValue: Date | null) => {
            if (!dateValue) return null;
            if (includeTime) {
                // Full datetime with time
                return dateValue.toISOString();
            } else {
                // Date only (YYYY-MM-DD)
                return dateValue.toISOString().split("T")[0];
            }
        },
    });

    useEffect(() => {
        // Convert value to Date if it's a string
        if (value) {
            let dateValue: Date;

            if (typeof value === "string") {
                // If it's an ISO string (YYYY-MM-DD), parse it as UTC at noon to avoid timezone shifts
                if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
                    const [year, month, day] = value.split("-").map(Number);
                    dateValue = new Date(
                        Date.UTC(year, month - 1, day, 12, 0, 0)
                    );
                } else {
                    // For full datetime strings, parse normally but ensure it represents the correct date
                    dateValue = new Date(value);
                }
            } else {
                dateValue = value;
            }

            setSelectedDate(dateValue);
        } else {
            setSelectedDate(null);
        }
    }, [value]);

    function handleDateChange(date: Date | null) {
        setSelectedDate(date);

        if (!date) {
            setValue(null);
            triggerSave(null);
            return;
        }

        let finalDate: Date;

        if (includeTime && value) {
            // Preserve the time from the existing value
            const existingDate =
                value instanceof Date ? value : new Date(value);
            finalDate = new Date(
                date.getFullYear(),
                date.getMonth(),
                date.getDate(),
                existingDate.getHours(),
                existingDate.getMinutes(),
                existingDate.getSeconds(),
                existingDate.getMilliseconds()
            );
        } else {
            // Convert to UTC date at noon to avoid timezone issues
            // Using noon (12:00) ensures that timezone conversions don't shift the date
            finalDate = new Date(
                Date.UTC(
                    date.getFullYear(),
                    date.getMonth(),
                    date.getDate(),
                    12,
                    0,
                    0
                )
            );
        }

        setValue(finalDate);
        triggerSave(finalDate);
    }

    return (
        (selectedDate || operationType !== "update") && (
            <div className="mb-1">
                {label && (
                    <div>
                        <FormLabel>{label}</FormLabel>
                    </div>
                )}
                <div className="flex gap-2">
                    <div className="flex relative flex-1">
                        <LoadingCont
                            isLoading={isLoading}
                            className="absolute top-[2px] left-[2px] w-[calc(100%-4px)] h-[calc(100%-4px)] z-10 flex justify-center items-center bg-primary"
                        />
                        {/* Save status indicator (saved/error states) */}
                        {!isLoading && (
                            <SaveStatusIndicator
                                status={
                                    error ? "error" : success ? "saved" : "idle"
                                }
                                error={error || undefined}
                            />
                        )}
                        <div className="w-full">
                            <Datepicker
                                value={selectedDate}
                                onChange={handleDateChange}
                                placeholder={placeholder}
                                disabled={disable}
                                autoHide={autoHide}
                                minDate={minDate}
                                maxDate={maxDate}
                                showClearButton={!disable}
                                showTodayButton={!disable}
                                weekStart={0}
                                theme={
                                    //prettier-ignore
                                    {
                                "root": {
                                    "base": "relative",
                                    "input": {
                                        "base": "block w-full rounded-lg border border-gray-500 px-4 py-2.5 text-sm text-secondary focus:border-cyan-500 focus:ring-cyan-500 border-gray-600 bg-primary text-secondary placeholder-gray-400 focus:border-cyan-500 focus:ring-cyan-500 uppercase p-0 ",
                                        "field": {
                                            "input": {
                                                "base": "block w-full border-0 bg-primary dark:!bg-fourth p-0 text-sm text-secondary  placeholder-gray-400 focus:outline-none uppercase disabled:cursor-text",
                                            },
                                        },
                                    },
                                },
                                "popup": {
                                    "root": {
                                        "base": "absolute top-10 z-50 block pt-2",
                                        "inline": "relative top-0 z-auto",
                                        "inner": "inline-block rounded-lg bg-primary p-4 shadow-lg border border-gray-600",
                                    },
                                    "header": {
                                        "base": "",
                                        "title": "px-2 py-3 text-center font-semibold text-secondary",
                                        "selectors": {
                                            "base": "mb-2 flex justify-between",
                                            "button": {
                                                "base": "rounded-lg bg-gray-700 px-3 py-1.5 text-sm font-semibold text-secondary hover:bg-gray-600 focus:outline-none focus:ring-2 focus:ring-gray-500",
                                                "prev": "",
                                                "next": "",
                                                "view": "",
                                            },
                                        },
                                    },
                                    "view": {
                                        "base": "p-1 ",
                                    },
                                    "footer": {
                                        "base": "mt-2 flex space-x-2",
                                        "button": {
                                            "base": "w-full rounded-lg px-3 py-2 text-center text-sm font-medium focus:ring-4 focus:ring-cyan-300",
                                            "today": "bg-cyan-700 text-secondary hover:bg-cyan-800",
                                            "clear": "border border-gray-600 bg-gray-700 text-secondary hover:bg-gray-600",
                                        },
                                    },
                                },
                                "views": {
                                    "days": {
                                        "header": {
                                            "base": "mb-1 grid grid-cols-7",
                                            "title": "h-6 text-center text-sm font-medium leading-6 text-gray-400",
                                        },
                                        "items": {
                                            "base": "grid w-64 grid-cols-7",
                                            "item": {
                                                "base": "block flex-1 cursor-pointer rounded-lg border-0 text-center text-sm font-semibold leading-9 text-secondary hover:bg-gray-600 p-1.5 disabled:cursor-text",
                                                "selected":
                                                    "bg-cyan-700 text-secondary hover:bg-cyan-600",
                                                "disabled":
                                                    "text-gray-500 cursor-text",
                                            },
                                        },
                                    },
                                    "months": {
                                        "items": {
                                            "base": "grid w-64 grid-cols-4",
                                            "item": {
                                                "base": "block flex-1 cursor-pointer rounded-lg border-0 text-center text-sm font-semibold leading-9 text-secondary hover:bg-gray-600 p-1.5 disabled:cursor-text",
                                                "selected":
                                                    "bg-cyan-700 text-secondary hover:bg-cyan-600",
                                                "disabled":
                                                    "text-gray-500 cursor-text",
                                            },
                                        },
                                    },
                                    "years": {
                                        "items": {
                                            "base": "grid w-64 grid-cols-4",
                                            "item": {
                                                "base": "block flex-1 cursor-pointer rounded-lg border-0 text-center text-sm font-semibold leading-9 text-secondary hover:bg-gray-600 p-1.5 disabled:cursor-text",
                                                "selected":
                                                    "bg-cyan-700 text-secondary hover:bg-cyan-600",
                                                "disabled":
                                                    "text-gray-500 cursor-text",
                                            },
                                        },
                                    },
                                    "decades": {
                                        "items": {
                                            "base": "grid w-64 grid-cols-4",
                                            "item": {
                                                "base": "block flex-1 cursor-pointer rounded-lg border-0 text-center text-sm font-semibold leading-9 text-secondary hover:bg-gray-600 p-1.5 selected:bg-cyan-700 text-secondary hover:bg-cyan-600 disabled:text-gray-500 cursor-text",
                                            },
                                        },
                                    },
                                },
                            }
                                }
                            />
                        </div>
                    </div>
                    {includeTime && (
                        <div className="w-48">
                            <InputTime
                                value={value}
                                setValue={setValue}
                                name={name}
                                disable={disable}
                                operationType={operationType}
                                cb={cb}
                            />
                        </div>
                    )}
                </div>
            </div>
        )
    );
}

export default InputDate;
