import { useState } from "react";
import {
    validateNumbers,
    validatePlainTextNumber,
    validatePlainText,
    validateDate,
    validatePrice,
    validateName,
    validateAmpleText,
    validateEmail,
    validateApiCredential,
} from "@moix197/validation";
import { Input } from "@moix197/base-ui";
import FormLabel from "./FormLabel";
import {
    LoadingCont,
    SaveStatusIndicator,
    useAutoSave,
} from "@moix197/base-ui";
import { setNestedValue } from "@moix197/helpers";
import { useLocale, translateString, validationMessages } from "@moix197/i18n";

interface InputTextProps {
    value: any;
    name: string;
    setValue: any;
    label?: string | null;
    placeholder?: string;
    validation?: any;
    type?: string;
    isChild?: boolean;
    childName?: string;
    multiValue?: any;
    setMultiValue?: any;
    isMultiValue?: boolean;
    multiValueValidation?: any;
    disable?: boolean;
    toolTipData?: string;
    operationType?: string;
    cb?: any;
    calculatedFieldDependencies?: string[];
    hasReceivedData?: boolean;
    getCalculatedFieldValue?: (fieldName: string) => any;
}

function InputText({
    value,
    name,
    setValue,
    label = null,
    placeholder,
    validation,
    type = "text",
    isChild = false,
    childName = "",
    multiValue = null,
    setMultiValue = null,
    isMultiValue = false,
    multiValueValidation,
    operationType,
    disable = false,
    cb,
    toolTipData = "",
    hasReceivedData = false,
    calculatedFieldDependencies,
    getCalculatedFieldValue,
}: InputTextProps) {
    const { locale } = useLocale();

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

    let validationFuncs: any = {
        //wallet: validateWalletAddress,
        //multiWallet: validateMultiWalletAddress,
        text: validatePlainText,
        number: validateNumbers,
        alphanumeric: validatePlainTextNumber,
        date: validateDate,
        price: validatePrice,
        name: validateName,
        textAllowEmptyString: validateAmpleText,
        email: validateEmail,
        apiCredential: validateApiCredential,
    };

    function validate(
        newValue: any,
        validationValue = validation,
        isBlurEvent = false,
    ) {
        // Skip email validation on typing, only validate on blur
        if (validationValue === "email" && !isBlurEvent) {
            return false;
        }

        let hasError = validationFuncs[validationValue](newValue, true);

        if (hasError.err) {
            handleError(hasError);
        }
        return hasError.err;
    }

    async function handleError(errorValue: any) {
        if (validationError) return;
        setValidationError(errorValue.message);
        setValidationError(null);
    }

    function selectVal(isChild: boolean) {
        return !isChild ? value : value[childName];
    }

    const clearBtn = (
        <div
            onClick={() => {
                let newVal: any = "";

                if (isChild) {
                    newVal = value;
                    newVal[childName] = "";
                }
                setValue(newVal);
            }}
            className={`uppercase flex justify-center items-center text-[10px] hover:opacity-50 w-6 h-6 cursor-pointer text-red-400 ${
                selectVal(isChild) == "" && "hidden"
            }`}
        >
            clear
        </div>
    );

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
                    <Input
                        className="w-full border-1 border-third-darker focus:border-third focus-visible:ring-0 focus-visible:ring-offset-0 text-secondary"
                        placeholder={translateString(placeholder, locale)}
                        value={
                            !isChild ? (value ?? "") : (value[childName] ?? "")
                        }
                        disabled={disable}
                        onBlur={(e) => {
                            // Validate emails on blur
                            if (validation === "email") {
                                validate(e.target.value, validation, true);
                            }

                            // Convert number fields to actual numbers on blur
                            if (type === "number" && e.target.value !== "") {
                                const numValue = parseFloat(e.target.value);
                                if (!isNaN(numValue)) {
                                    if (isChild) {
                                        const newVal = JSON.parse(
                                            JSON.stringify(value),
                                        );
                                        newVal[childName] = numValue;
                                        setValue(newVal);
                                    } else {
                                        setValue(numValue);
                                    }
                                }
                            }

                            triggerSave();
                            // Only clear validation error if it's not an email validation or if email is valid
                            if (
                                validation !== "email" ||
                                !validateEmail(e.target.value).err
                            ) {
                                setValidationError("");
                            }
                        }}
                        onChange={(e) => {
                            let hasError = validate(e.target.value);
                            if (hasError) return;
                            let newVal: any = "";
                            newVal = e.target.value;

                            if (isChild) {
                                newVal = JSON.parse(JSON.stringify(value)); // Deep copy
                                newVal[childName] = e.target.value;
                            }

                            if (isMultiValue) {
                                const error = validationFuncs[
                                    multiValueValidation
                                ](e.target.value).err;

                                if (!error) {
                                    const itemExists = multiValue.findIndex(
                                        (item: any) => item === e.target.value,
                                    );
                                    if (itemExists !== -1) {
                                        handleError({
                                            message:
                                                validationMessages["duplicateAdmin"][locale] ??
                                                validationMessages["duplicateAdmin"]["en"],
                                        });
                                        return;
                                    }

                                    let valAry = multiValue;
                                    valAry.push(newVal);
                                    setMultiValue(valAry);
                                    setValue("");
                                    return;
                                }
                            }

                            // Keep value as string during typing (don't convert to number yet)
                            // This allows users to type trailing zeros and dots naturally
                            // Conversion to number happens on blur
                            setValue(newVal);

                            // Mark as modified on user interaction (industry standard pattern)
                            markModified();
                        }}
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

export default InputText;
