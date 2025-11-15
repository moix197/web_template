import { useState, useEffect } from "react";
import FormLabel from "./FormLabel";
import {
    LoadingCont,
    SaveStatusIndicator,
    useAutoSave,
} from "@moix197/base-ui";

interface InputTimeProps {
    value: Date | null; // Full datetime value
    setValue: (value: Date | null) => void;
    name: string;
    label?: string;
    placeholder?: string;
    disable?: boolean;
    operationType?: string;
    cb?: any;
    timeFormat?: "12" | "24"; // For future enhancement
    step?: number; // Seconds for time increment (default: 300 = 5 min)
}

function InputTime({
    value,
    setValue,
    name,
    label,
    placeholder = "Select time...",
    disable = false,
    operationType,
    cb,
    timeFormat = "24",
    step = 300, // 5-minute increments
}: InputTimeProps) {
    const [timeValue, setTimeValue] = useState<string>("");

    // Auto-save hook
    const { isLoading, error, success, hasChanges, triggerSave } = useAutoSave({
        name,
        value,
        operationType,
        cb,
        extractValueFn: (dateTimeValue: Date | null) => {
            return dateTimeValue ? dateTimeValue.toISOString() : null;
        },
    });

    // Calculate status for conditional styling
    const status = error
        ? "error"
        : success
        ? "saved"
        : hasChanges
        ? "modified"
        : "idle";

    // Only apply pr-10 when status indicator is visible (not idle)
    const shouldShowStatusIndicator = status !== "idle";

    // Extract time from datetime value
    useEffect(() => {
        if (value) {
            const dateObj = value instanceof Date ? value : new Date(value);
            const hours = dateObj.getHours().toString().padStart(2, "0");
            const minutes = dateObj.getMinutes().toString().padStart(2, "0");
            setTimeValue(`${hours}:${minutes}`);
        } else {
            setTimeValue("");
        }
    }, [value]);

    function handleTimeChange(e: React.ChangeEvent<HTMLInputElement>) {
        const newTimeValue = e.target.value; // "HH:mm" format
        setTimeValue(newTimeValue);

        if (!newTimeValue) {
            setValue(null);
            return;
        }

        const [hours, minutes] = newTimeValue.split(":").map(Number);
        const existingDate = value ? new Date(value) : new Date();

        const newDateTime = new Date(
            existingDate.getFullYear(),
            existingDate.getMonth(),
            existingDate.getDate(),
            hours,
            minutes,
            0,
            0
        );

        setValue(newDateTime);
    }

    return (
        <div className="mb-1">
            {label && (
                <div>
                    <FormLabel>{label}</FormLabel>
                </div>
            )}
            <div className="flex flex-col relative">
                <div
                    className={`input input-bordered flex items-center gap-2 grow ${
                        error ? "!border-red-400" : ""
                    } ${success && "!border-third"}`}
                >
                    {/* Loading overlay */}
                    <LoadingCont
                        isLoading={isLoading}
                        className="absolute top-[2px] left-[2px] w-[calc(100%-4px)] h-[calc(100%-4px)] z-10 flex justify-center items-center bg-primary dark:bg-fourth"
                    />

                    {/* Save status indicator */}
                    {!isLoading && (
                        <SaveStatusIndicator
                            status={status}
                            error={error || undefined}
                        />
                    )}

                    {/* Time input - conditionally apply pr-10 */}
                    <input
                        type="time"
                        value={timeValue}
                        onChange={handleTimeChange}
                        onBlur={() => triggerSave()}
                        disabled={disable || isLoading}
                        step={step.toString()}
                        placeholder={placeholder}
                        className={`block w-full rounded-lg border-1 border-gray-600 px-4 py-2.5 text-sm text-secondary focus:ring-cyan-500 bg-primary dark:bg-fourth placeholder-gray-400 disabled:cursor-not-allowed disabled:opacity-50 uppercase outline-none ${
                            shouldShowStatusIndicator ? "pr-10" : ""
                        }`}
                    />
                </div>
            </div>
        </div>
    );
}

export default InputTime;
