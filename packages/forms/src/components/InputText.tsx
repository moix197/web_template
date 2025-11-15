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
import { HelperText, TextInput } from "flowbite-react";
import FormLabel from "./FormLabel";
import {
    LoadingCont,
    SaveStatusIndicator,
    useAutoSave,
} from "@moix197/base-ui";
import { setNestedValue } from "@moix197/helpers";

//prettier-ignore
const theme = {
	"base": "flex",
	"addon": "!order-last inline-flex items-end px-0 rounded-l-none rounded-r-lg border border-l-0 border-r-1  border-gray-500 bg-primary dark:bg-fourth px-3 text-sm text-gray-900 dark:border-gray-600 dark:text-gray-400",
	"field": {
	  "base": "relative w-full order-1",
	  "icon": {
		"base": "pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3",
		"svg": "h-5 w-5 text-gray-500 dark:text-gray-400"
	  },
	  "rightIcon": {
		"base": "pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3",
		"svg": "h-5 w-5 text-gray-500 dark:text-gray-400"
	  },
	  "input": {
		"base": "block w-full border disabled:cursor-text disabled:opacity-100 disabled:text-gray-400",
		"sizes": {
		  "sm": "p-2 sm:text-xs",
		  "md": "p-2.5 text-sm",
		  "lg": "p-4 sm:text-base"
		},
		"colors": {
		  "custom": "border-gray-500 bg-primary dark:bg-fourth text-secondary focus:border-third focus:ring-third dark:border-gray-600  dark:text-secondary dark:placeholder-gray-400 dark:focus:border-cyan-500 dark:focus:ring-cyan-500",
		  "gray": "border-gray-300 bg-gray-50 text-gray-900 focus:border-cyan-500 focus:ring-cyan-500 dark:border-gray-600 dark:bg-gray-700 dark:text-secondary dark:placeholder-gray-400 dark:focus:border-cyan-500 dark:focus:ring-cyan-500",
		  "info": "border-cyan-500 bg-cyan-50 text-cyan-900 placeholder-cyan-700 focus:border-cyan-500 focus:ring-cyan-500 dark:border-cyan-400 dark:bg-cyan-100 dark:focus:border-cyan-500 dark:focus:ring-cyan-500",
		  "failure": "border-red-500 bg-red-50 text-red-900 placeholder-red-700 focus:border-red-500 focus:ring-red-500 dark:border-red-400 dark:bg-red-100 dark:focus:border-red-500 dark:focus:ring-red-500",
		  "warning": "border-yellow-500 bg-yellow-50 text-yellow-900 placeholder-yellow-700 focus:border-yellow-500 focus:ring-yellow-500 dark:border-yellow-400 dark:bg-yellow-100 dark:focus:border-yellow-500 dark:focus:ring-yellow-500",
		  "success": "border-green-500 bg-green-50 text-green-900 placeholder-green-700 focus:border-green-500 focus:ring-green-500 dark:border-green-400 dark:bg-green-100 dark:focus:border-green-500 dark:focus:ring-green-500"
		},
		"withRightIcon": {
		  "on": "pr-10",
		  "off": ""
		},
		"withIcon": {
		  "on": "pl-10",
		  "off": ""
		},
		"withAddon": {
		  "on": "!rounded-l-lg !border-r-0 rounded-r-none !order-last",
		  "off": "rounded-lg"
		},
		"withShadow": {
		  "on": "shadow-sm dark:shadow-sm-light",
		  "off": ""
		}
	  }
	}
  }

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
    calculatedFieldDependencies,
    getCalculatedFieldValue,
}: InputTextProps) {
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
        isBlurEvent = false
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
            <FormLabel>{label}</FormLabel>
            <div className="flex flex-col relative">
                <div
                    className={`input input-bordered flex items-center gap-2 grow ${
                        error ? "!border-red-400" : ""
                    } ${success && "!border-third"}`}
                >
                    <LoadingCont
                        isLoading={isLoading}
                        className="absolute top-[2px] left-[2px] w-[calc(100%-4px)] h-[calc(100%-4px)] z-10 flex justify-center items-center bg-primary dark:bg-fourth"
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
                    <TextInput
                        theme={theme}
                        color={error ? "failure" : "custom"}
                        className="w-full"
                        placeholder={placeholder}
                        value={!isChild ? (value ?? "") : (value[childName] ?? "")}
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
                                        const newVal = JSON.parse(JSON.stringify(value));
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
                            console.log("e", e);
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
                                        (item: any) => item === e.target.value
                                    );
                                    if (itemExists !== -1) {
                                        handleError({
                                            message:
                                                "That address is already an admin",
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
                        }}
                    ></TextInput>
                </div>
                {error && (
                    <div className="absolute top-[calc(100%-5px)] left-1/2 -translate-x-1/2 w-full bg-red-900 p-2 z-40 rounded-b-lg pointer-events-none">
                        <HelperText className="text-xs uppercase !color-black">
                            {error}
                        </HelperText>
                    </div>
                )}
            </div>
        </div>
    );
}

export default InputText;
