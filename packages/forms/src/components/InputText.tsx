import { useState } from "react";
import type {
    AutoSaveCallback,
    CalculatedValueGetter,
    FieldValidatorFn,
    FormSetter,
} from "../types";
import { uiStrings, useLocale } from "@moix197/i18n";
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
import { isRecord, readProperty } from "@moix197/helpers";

interface InputTextProps {
    /** The field value, or the parent record when `isChild` (the child reads `childName`). */
    value: unknown;
    name: string;
    setValue: FormSetter;
    label?: string | null;
    placeholder?: string;
    /** Rule name; `text`, `number`, `email`, ... (see `validationFuncs`). */
    validation?: string;
    type?: string;
    isChild?: boolean;
    childName?: string;
    multiValue?: unknown[] | null;
    setMultiValue?: FormSetter | null;
    isMultiValue?: boolean;
    multiValueValidation?: string;
    disable?: boolean;
    toolTipData?: string;
    operationType?: string;
    cb?: AutoSaveCallback;
    calculatedFieldDependencies?: string[];
    hasReceivedData?: boolean;
    getCalculatedFieldValue?: CalculatedValueGetter;
}

/** What `<Input value>` is given: the field (or child) value as text/number. */
function toInputValue(value: unknown): string | number {
    return typeof value === "number" ? value : String(value ?? "");
}

function copyRecord(value: unknown): Record<string, unknown> {
    const copy: unknown = JSON.parse(JSON.stringify(value));
    if (!isRecord(copy)) throw new TypeError("Expected a record value");
    return copy;
}

function getValidator(
    validators: Record<string, FieldValidatorFn>,
    rule: string | undefined,
): FieldValidatorFn {
    const validator = rule === undefined ? undefined : validators[rule];
    if (!validator) throw new TypeError(`No validator for rule "${rule}"`);
    return validator;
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

    const validationFuncs: Record<string, FieldValidatorFn> = {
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
        newValue: string,
        validationValue = validation,
        isBlurEvent = false,
    ) {
        // Skip email validation on typing, only validate on blur
        if (validationValue === "email" && !isBlurEvent) {
            return false;
        }

        const hasError = getValidator(validationFuncs, validationValue)(newValue, true);

        if (hasError.err) {
            handleError(hasError);
        }
        return hasError.err;
    }

    async function handleError(errorValue: { message?: string }) {
        if (validationError) return;
        setValidationError(errorValue.message ?? null);
        setValidationError(null);
    }

    function selectVal(isChild: boolean) {
        return !isChild ? value : readProperty(value, childName);
    }

    const clearBtn = (
        <div
            onClick={() => {
                let newVal: unknown = "";

                if (isChild) {
                    newVal = value;
                    if (isRecord(newVal)) newVal[childName] = "";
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
            <FormLabel>{label}</FormLabel>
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
                        placeholder={placeholder}
                        value={toInputValue(
                            !isChild ? value : readProperty(value, childName),
                        )}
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
                                        const newVal = copyRecord(value);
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
                            let newVal: unknown = "";
                            newVal = e.target.value;

                            if (isChild) {
                                const childCopy = copyRecord(value); // Deep copy
                                childCopy[childName] = e.target.value;
                                newVal = childCopy;
                            }

                            if (isMultiValue) {
                                const error = getValidator(
                                    validationFuncs,
                                    multiValueValidation,
                                )(e.target.value).err;

                                if (!error) {
                                    if (!Array.isArray(multiValue)) {
                                        throw new TypeError(
                                            "multiValue must be an array",
                                        );
                                    }
                                    const itemExists = multiValue.findIndex(
                                        (item: unknown) => item === e.target.value,
                                    );
                                    if (itemExists !== -1) {
                                        handleError({
                                            message:
                                                uiStrings.auth.alreadyAdmin[locale],
                                        });
                                        return;
                                    }

                                    let valAry = multiValue;
                                    valAry.push(newVal);
                                    if (!setMultiValue) {
                                        throw new TypeError(
                                            "setMultiValue is required when isMultiValue is set",
                                        );
                                    }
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
