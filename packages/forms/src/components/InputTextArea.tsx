import { useState } from "react";
import FormLabel from "./FormLabel";
import {
    LoadingCont,
    SaveStatusIndicator,
    useAutoSave,
    Textarea,
} from "@moix197/base-ui";
import { setNestedValue } from "@moix197/helpers";
import { validateAmpleText } from "@moix197/validation";
import { useLocale, translateString } from "@moix197/i18n";

interface InputTextAreaProps {
    value: string;
    name: string;
    setValue: (value: string) => void;
    label?: string;
    placeholder?: string;
    operationType?: string;
    cb?: any;
    validation?: any;
    disable?: boolean;
    hasReceivedData?: boolean;
    calculatedFieldDependencies?: string[];
    getCalculatedFieldValue?: (fieldName: string) => any;
    maxLength?: number;
}

function InputTextArea({
    value,
    name,
    setValue,
    label,
    operationType,
    cb,
    placeholder,
    validation,
    disable = false,
    hasReceivedData = false,
    calculatedFieldDependencies,
    getCalculatedFieldValue,
    maxLength,
}: InputTextAreaProps) {
    const { locale } = useLocale();
    const currentLength = value?.length || 0;
    const counterColor = maxLength
        ? currentLength >= maxLength
            ? "text-red-500"
            : currentLength >= maxLength * 0.8
            ? "text-orange-400"
            : "text-gray-400"
        : "";
    // Validation error state (separate from save errors)
    const [validationError, setValidationError] = useState<string | null>(null);

    // Auto-save hook for save logic
    const { saveState, triggerSave, markModified } = useAutoSave({
        name,
        value,
        operationType,
        hasReceivedData,
        cb,
        calculatedFieldDependencies,
        getCalculatedFieldValue,
    });

    // Extract error message from saveState if in error status
    const saveError = saveState.status === "error" ? saveState.message : null;

    // Merge validation and save errors
    const error = validationError || saveError;

    function validate(newValue: any, validationValue = validation) {
        if (!validationValue) return false;

        let hasError = validateAmpleText(newValue);

        if (hasError.err) {
            handleError(hasError);
        }
        return hasError.err;
    }

    async function handleError(errorValue: any) {
        if (validationError) return;
        setValidationError(errorValue.message);
        setTimeout(() => setValidationError(null), 3000);
    }

    return (
        <div>
            <FormLabel>{translateString(label, locale)}</FormLabel>
            <div className="flex flex-col relative">
                <div
                    className={`input input-bordered flex items-center gap-2 grow ${
                        error ? "!border-red-400" : ""
                    } ${saveState.status === "saved" && "!border-third"}`}
                >
                    <LoadingCont
                        isLoading={saveState.status === "saving"}
                        className="absolute top-[2px] left-[2px] w-[calc(100%-4px)] h-[calc(100%-4px)] z-10 flex justify-center items-center bg-primary dark:bg-fourth"
                    ></LoadingCont>
                    {/* Save status indicator (modified/saved/error states) */}
                    {saveState.status !== "saving" && (
                        <SaveStatusIndicator saveState={saveState} />
                    )}
                    <Textarea
                        className="w-full border-1 border-third-darker focus:border-third focus-visible:ring-0 focus-visible:ring-offset-0 text-secondary"
                        collapsible
                        disabled={disable}
                        onBlur={(e) => {
                            triggerSave();
                            setValidationError("");
                        }}
                        onChange={(e) => {
                            let hasError = validate(e.target.value);
                            if (hasError) return;
                            setValue(e.target.value);
                            // Mark as modified on user interaction
                            markModified();
                        }}
                        value={value}
                        placeholder={translateString(placeholder, locale)}
                        maxLength={maxLength}
                    />
                </div>
                {maxLength && (
                    <span
                        className={`text-xs text-right block mt-1 ${counterColor}`}
                    >
                        {currentLength} / {maxLength}
                    </span>
                )}
                {error && (
                    <div className="absolute top-[calc(100%-5px)] left-1/2 -translate-x-1/2 w-full bg-red-900 p-2 z-40 rounded-b-lg pointer-events-none">
                        <p className="text-xs uppercase text-black">{error}</p>
                    </div>
                )}
            </div>
        </div>
    );
}

export default InputTextArea;
