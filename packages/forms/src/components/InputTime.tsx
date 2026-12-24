import { useState, useEffect, useId } from "react";
import FormLabel from "./FormLabel";
import type { AutoSaveCallback } from "../types";
import { toDate, toIsoString } from "../utils";
import {
    LoadingCont,
    SaveStatusIndicator,
    useAutoSave,
    Input,
} from "@moix197/base-ui";

interface InputTimeProps {
    value: unknown; // Full datetime value (Date, ISO string or empty)
    setValue: (value: Date | null) => void;
    name: string;
    label?: string;
    /** Id of a label elsewhere, when there is none here: the time next to a date. */
    labelledBy?: string;
    placeholder?: string;
    disable?: boolean;
    operationType?: string;
    cb?: AutoSaveCallback;
    timeFormat?: "12" | "24"; // For future enhancement
    step?: number; // Seconds for time increment (default: 300 = 5 min)
}

function InputTime({
    value,
    setValue,
    name,
    label,
    labelledBy,
    placeholder = "Select time...",
    disable = false,
    operationType,
    cb,
    timeFormat = "24",
    step = 300, // 5-minute increments
}: InputTimeProps) {
    const [timeValue, setTimeValue] = useState<string>("");
    const id = useId();

    // Auto-save hook
    const { saveState, triggerSave } = useAutoSave<unknown>({
        name,
        value,
        operationType,
        cb,
        extractValueFn: (dateTimeValue) => {
            return dateTimeValue ? toIsoString(dateTimeValue) : null;
        },
    });

    // Only apply pr-10 when status indicator is visible (not idle or saving)
    const shouldShowStatusIndicator =
        saveState.status !== "idle" && saveState.status !== "saving";

    // Extract time from datetime value
    useEffect(() => {
        if (value) {
            const dateObj = toDate(value) ?? new Date(NaN);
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
        const existingDate = value ? (toDate(value) ?? new Date(NaN)) : new Date();

        const newDateTime = new Date(
            existingDate.getFullYear(),
            existingDate.getMonth(),
            existingDate.getDate(),
            hours,
            minutes,
            0,
            0,
        );

        setValue(newDateTime);
    }

    return (
        <div className="mb-1">
            {label && (
                <div>
                    <FormLabel htmlFor={id}>{label}</FormLabel>
                </div>
            )}
            <div className="flex flex-col relative">
                <div
                    className={`input input-bordered flex items-center gap-2 grow ${
                        saveState.status === "error" ? "!border-red-400" : ""
                    } ${saveState.status === "saved" && "!border-third"}`}
                >
                    {/* Loading overlay */}
                    <LoadingCont
                        isLoading={saveState.status === "saving"}
                        className="absolute top-[2px] left-[2px] w-[calc(100%-4px)] h-[calc(100%-4px)] z-10 flex justify-center items-center bg-primary dark:bg-background"
                    />

                    {/* Save status indicator */}
                    {saveState.status !== "saving" && (
                        <SaveStatusIndicator saveState={saveState} />
                    )}

                    {/* Time input - conditionally apply pr-10 */}
                    <Input
                        id={id}
                        aria-labelledby={labelledBy}
                        type="time"
                        value={timeValue}
                        onChange={handleTimeChange}
                        onBlur={() => triggerSave()}
                        disabled={disable || saveState.status === "saving"}
                        step={step.toString()}
                        placeholder={placeholder}
                        className={`block w-full rounded-lg border-1 border-third-darker px-4 py-2.5 text-sm text-secondary focus:ring-cyan-500 bg-primary dark:bg-background placeholder-gray-400 disabled:cursor-not-allowed disabled:opacity-50 uppercase outline-none !text-secondary ${
                            shouldShowStatusIndicator ? "pr-10" : ""
                        }`}
                    />
                </div>
            </div>
        </div>
    );
}

export default InputTime;
