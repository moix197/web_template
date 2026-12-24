import { useState, useEffect, useId } from "react";
import { DatePicker } from "@moix197/base-ui";
import FormLabel from "./FormLabel";
import {
    LoadingCont,
    SaveStatusIndicator,
    useAutoSave,
} from "@moix197/base-ui";
import InputTime from "./InputTime";
import { toDate, toIsoString } from "../utils";
import type {
    AutoSaveCallback,
    CalculatedValueGetter,
    FormSetter,
    ResolvedFieldDefOfType,
} from "../types";

type DateFieldProps = ResolvedFieldDefOfType<"date">;

interface InputDateProps {
    /** A Date or an ISO string once set; empty otherwise (filters hand any draft value). */
    value: unknown;
    setValue: FormSetter;
    name: string;
    label?: string;
    placeholder?: string;
    disable?: boolean;
    operationType?: string;
    cb?: AutoSaveCallback;
    dateView?: DateFieldProps["dateView"];
    minDate?: Date;
    maxDate?: Date;
    autoHide?: boolean;
    weekStart?: number;
    calculatedFieldDependencies?: string[];
    getCalculatedFieldValue?: CalculatedValueGetter;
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
    const id = useId();
    const labelId = label ? `${id}-label` : undefined;

    // Auto-save hook with date formatting
    const { saveState, triggerSave, markModified } = useAutoSave<unknown>({
        name,
        value,
        operationType,
        cb,
        calculatedFieldDependencies,
        getCalculatedFieldValue,
        extractValueFn: (dateValue) => {
            if (!dateValue) return null;
            if (includeTime) {
                // Full datetime with time
                return toIsoString(dateValue);
            } else {
                // Date only (YYYY-MM-DD)
                return toIsoString(dateValue).split("T")[0];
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
                    // The regex above guarantees three numeric parts.
                    const [year = NaN, month = NaN, day = NaN] = value
                        .split("-")
                        .map(Number);
                    dateValue = new Date(
                        Date.UTC(year, month - 1, day, 12, 0, 0),
                    );
                } else {
                    // For full datetime strings, parse normally but ensure it represents the correct date
                    dateValue = new Date(value);
                }
            } else {
                // Anything else that is set holds a Date; a non-date selects nothing.
                dateValue = toDate(value) ?? new Date(NaN);
            }

            setSelectedDate(dateValue);
        } else {
            setSelectedDate(null);
        }
    }, [value]);

    function handleDateChange(date: Date | null) {
        setSelectedDate(date);

        // Mark as modified on user interaction
        markModified();

        if (!date) {
            setValue(null);
            triggerSave(null);
            return;
        }

        let finalDate: Date;

        if (includeTime && value) {
            // Preserve the time from the existing value
            const existingDate = toDate(value) ?? new Date(NaN);
            finalDate = new Date(
                date.getFullYear(),
                date.getMonth(),
                date.getDate(),
                existingDate.getHours(),
                existingDate.getMinutes(),
                existingDate.getSeconds(),
                existingDate.getMilliseconds(),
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
                    0,
                ),
            );
        }

        setValue(finalDate);
        triggerSave(finalDate);
    }

    return (
        <div className="mb-1">
            {label && (
                <div>
                    <FormLabel id={labelId} htmlFor={id}>{label}</FormLabel>
                </div>
            )}
            <div className="flex gap-2">
                <div className="flex relative flex-1">
                    <LoadingCont
                        isLoading={saveState.status === "saving"}
                        className="absolute top-[2px] left-[2px] w-[calc(100%-4px)] h-[calc(100%-4px)] z-10 flex justify-center items-center bg-primary"
                    />
                    {/* Save status indicator (saved/error states) */}
                    {saveState.status !== "saving" && (
                        <SaveStatusIndicator saveState={saveState} />
                    )}
                    <div className="w-full">
                        <DatePicker
                            id={id}
                            labelledBy={labelId}
                            value={selectedDate}
                            onChange={handleDateChange}
                            placeholder={placeholder}
                            disabled={disable}
                            minDate={minDate}
                            maxDate={maxDate}
                            showClearButton={!disable}
                            showTodayButton={!disable}
                        />
                    </div>
                </div>
                {includeTime && (
                    <div className="w-48">
                        <InputTime
                            labelledBy={labelId}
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
    );
}

export default InputDate;
