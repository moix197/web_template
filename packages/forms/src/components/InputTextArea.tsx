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
    calculatedFieldDependencies?: string[];
    getCalculatedFieldValue?: (fieldName: string) => any;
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
    calculatedFieldDependencies,
    getCalculatedFieldValue,
}: InputTextAreaProps) {
    // Validation error state (separate from save errors)
    const [validationError, setValidationError] = useState<string | null>(null);

    // Auto-save hook for save logic
    const {
        isLoading,
        error: saveError,
        success,
        hasChanges,
        triggerSave,
    } = useAutoSave({
        name,
        value,
        operationType,
        cb,
        calculatedFieldDependencies,
        getCalculatedFieldValue,
    });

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
            <FormLabel>{label}</FormLabel>
            <div className="flex flex-col relative">
                <div
                    className={`input input-bordered flex items-center gap-2 grow ${
                        error ? "!border-red-400" : ""
                    } ${success && "!border-third"}`}
                >
                    <LoadingCont
                        isLoading={isLoading}
                        className="absolute top-[2px] left-[2px] w-[calc(100%-4px)] h-[calc(100%-4px)] z-10 flex justify-center items-center bg-primary"
                    ></LoadingCont>
                    {/* Save status indicator (modified/saved/error states) */}
                    {!isLoading && (
                        <SaveStatusIndicator
                            status={
                                saveError
                                    ? "error"
                                    : success
                                    ? "saved"
                                    : hasChanges
                                    ? "modified"
                                    : "idle"
                            }
                            error={saveError || undefined}
                        />
                    )}
                    <Textarea
                        className="w-full border-1 border-gray-hover focus:border-third focus-visible:ring-0 focus-visible:ring-offset-0 min-h-[150px]"
                        disabled={disable}
                        onBlur={(e) => {
                            triggerSave();
                            setValidationError("");
                        }}
                        onChange={(e) => {
                            let hasError = validate(e.target.value);
                            if (hasError) return;
                            setValue(e.target.value);
                        }}
                        value={value}
                        placeholder={placeholder}
                    />
                </div>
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
