import { useState, useEffect } from "react";
import InputSelectSearchable from "./InputSelectSearchable";
import { HiXMark } from "react-icons/hi2";
import {
    validateNumbers,
    validatePlainTextNumber,
    validatePlainText,
    validateDate,
    validatePrice,
    validateName,
    validateAmpleText,
    validateEmail,
} from "@moix197/validation";

interface InputMultiSelectSearchableProps {
    value: any[]; // Array of selected values
    setValue: (value: any[]) => void;
    name: string;
    label?: string;
    placeholder?: string;
    children?: React.ReactNode;
    disable?: boolean;
    toolTipData?: string;
    options?: any[];
    keyToUseAsValue?: string;
    keyToDisplay?: string;
    operationType?: string;
    setExtraValueFromOptions?: any;
    setters?: any;
    cb?: any;
    validation?: string;
    allowedTransitions?: Record<string, string[]>;
}

function InputMultiSelectSearchable({
    value = [],
    setValue,
    name,
    label = "",
    placeholder = "Select options...",
    children = null,
    disable = false,
    toolTipData = "",
    operationType,
    options = [],
    cb,
    keyToUseAsValue = "_id",
    setExtraValueFromOptions = [],
    setters,
    keyToDisplay = "name",
    validation,
    allowedTransitions,
}: InputMultiSelectSearchableProps) {
    const [selectedOptions, setSelectedOptions] = useState<any[]>([]);
    const [validationErrors, setValidationErrors] = useState<string[]>([]);

    // Reuse existing validation functions
    const validationFuncs: any = {
        text: validatePlainText,
        number: validateNumbers,
        alphanumeric: validatePlainTextNumber,
        date: validateDate,
        price: validatePrice,
        name: validateName,
        textAllowEmptyString: validateAmpleText,
        email: validateEmail,
    };

    // Update selected options and validate
    const updateSelectedOptions = (currentValues: any[]) => {
        if (!options || !Array.isArray(options)) return;

        const selected = options.filter((option) =>
            currentValues.includes(option[keyToUseAsValue] || option.value)
        );
        setSelectedOptions(selected);

        // Validate each selected value if validation is specified
        if (validation && validationFuncs[validation]) {
            const errors: string[] = [];
            selected.forEach((option, index) => {
                const displayValue = option[keyToDisplay];
                const validationResult =
                    validationFuncs[validation](displayValue);
                if (validationResult.err) {
                    errors[index] =
                        validationResult.message ||
                        `Invalid ${validation} format`;
                }
            });
            setValidationErrors(errors);
        }
    };

    // Update selected options when value or options change
    useEffect(() => {
        updateSelectedOptions(value);
    }, [value, options]);

    // Enhanced setValue that handles multi-select logic
    const handleMultiSetValue = (newSingleValue: any) => {
        if (!newSingleValue || newSingleValue === "default" || !value) return;

        // Check if already selected
        const isAlreadySelected = value.includes(newSingleValue);

        if (isAlreadySelected) {
            // Remove from selection
            const newValue = value.filter((val) => val !== newSingleValue);

            // Prevent empty array in update mode
            if (operationType === "update" && newValue.length === 0) {
                return; // Don't allow removing the last item
            }

            setValue(newValue);
            updateSelectedOptions(newValue);
            // Call update for database sync if needed
            if (operationType === "update" && cb) {
                updateDatabase(newValue);
            }
        } else {
            // Add to selection
            const newValue = [...value, newSingleValue];
            setValue(newValue);
            updateSelectedOptions(newValue);
            // Call update for database sync if needed
            if (operationType === "update" && cb) {
                updateDatabase(newValue);
            }
        }
    };

    // Database update function for multi-select arrays
    const updateDatabase = async (newValue: any[]) => {
        const tempObj: Record<string, any> = {};
        tempObj[name] = newValue;

        if (setExtraValueFromOptions) {
            for (const item of setExtraValueFromOptions) {
                // For multi-select, we need to handle the labelValue differently
                const labelValues = newValue.map(val => {
                    const opt = options.find(o => (o[keyToUseAsValue] || o.value) === val);
                    return opt ? opt[keyToDisplay] : val;
                });
                tempObj[item?.key] = labelValues;
            }
        }

        await cb(tempObj);
    };

    // Remove selected option
    const removeSelectedOption = (optionValue: any) => {
        const newValue = value.filter((val) => val !== optionValue);

        // Prevent empty array in update mode
        if (operationType === "update" && newValue.length === 0) {
            return; // Don't allow removing the last item
        }

        setValue(newValue);
        updateSelectedOptions(newValue);
        // Call update for database sync if needed
        if (operationType === "update" && cb) {
            updateDatabase(newValue);
        }
    };

    // Custom display for the trigger
    const displayText =
        selectedOptions.length > 0
            ? `${selectedOptions.length} selected`
            : placeholder;

    return (
        <div className="mb-1">
            {/* Reuse InputSelectSearchable with custom value handling */}
            <InputSelectSearchable
                value={value[value.length - 1] || "default"} // Show last selected or default
                setValue={handleMultiSetValue}
                name={name}
                label={label}
                placeholder={displayText}
                options={options}
                disable={disable}
                cb={undefined} // Prevent the underlying component from making update calls
                keyToUseAsValue={keyToUseAsValue}
                keyToDisplay={keyToDisplay}
                operationType="create" // Always use create mode to prevent duplicate updates
                setExtraValueFromOptions={setExtraValueFromOptions}
                setters={setters}
                allowedTransitions={allowedTransitions}
            />
            {/* Selected Options Display */}
            {selectedOptions.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-2">
                    {selectedOptions.map((option, index) => {
                        const optionValue =
                            option[keyToUseAsValue] || option.value;
                        const hasError = validationErrors[index];

                        return (
                            <div
                                key={optionValue}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium ${
                                    hasError
                                        ? "bg-red-100 text-red-800 border border-red-300"
                                        : "bg-blue-100 text-blue-800 border border-blue-300"
                                }`}
                                title={hasError}
                            >
                                <span className="uppercase">
                                    {option[keyToDisplay]}
                                </span>
                                <button
                                    type="button"
                                    onClick={() =>
                                        removeSelectedOption(optionValue)
                                    }
                                    className="ml-1 hover:bg-red-200 rounded-full p-0.5"
                                    disabled={disable}
                                >
                                    <HiXMark className="h-3 w-3" />
                                </button>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Validation Errors Display */}
            {validationErrors.length > 0 &&
                validationErrors.some((error) => error) && (
                    <div className="mt-2 text-xs text-red-400">
                        {validationErrors
                            .filter((error) => error)
                            .map((error, index) => (
                                <div key={index}>{error}</div>
                            ))}
                    </div>
                )}
        </div>
    );
}

export default InputMultiSelectSearchable;
