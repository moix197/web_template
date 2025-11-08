import { Select } from "flowbite-react";
import FormLabel from "./FormLabel";
import { useEffect, useState, useRef } from "react";
import { useDashboardData } from "@moix197/dashboard";
import {
    LoadingCont,
    SaveStatusIndicator,
    useAutoSave,
} from "@moix197/base-ui";
import { getNestedValue, setNestedValue } from "@moix197/helpers";

//prettier-ignore
const theme = {
	"base": "flex cursor-pointer",
	"addon": "inline-flex items-center rounded-l-md border border-r-0 border-gray-300 bg-primary dark:bg-fourth px-3 text-sm text-gray-900 dark:border-gray-600 dark:text-gray-400",
	"field": {
	  "select": {
		"colors": {
		  "custom": "border-gray-500 bg-primary dark:!bg-fourth text-secondary focus:border-cyan-500 focus:ring-cyan-500 dark:border-gray-600  dark:text-secondary dark:placeholder-gray-400 dark:focus:border-cyan-500 dark:focus:ring-cyan-500",
		  "gray": "border-gray-300 bg-gray-50 text-gray-900 focus:border-cyan-500 focus:ring-cyan-500 dark:border-gray-600 dark:bg-gray-700 dark:text-secondary dark:placeholder-gray-400 dark:focus:border-cyan-500 dark:focus:ring-cyan-500",
		  "info": "border-cyan-500 bg-cyan-50 text-cyan-900 placeholder-cyan-700 focus:border-cyan-500 focus:ring-cyan-500 dark:border-cyan-400 dark:bg-cyan-100 dark:focus:border-cyan-500 dark:focus:ring-cyan-500",
		  "failure": "border-red-500 bg-red-50 text-red-900 placeholder-red-700 focus:border-red-500 focus:ring-red-500 dark:border-red-400 dark:bg-red-100 dark:focus:border-red-500 dark:focus:ring-red-500",
		  "warning": "border-yellow-500 bg-yellow-50 text-yellow-900 placeholder-yellow-700 focus:border-yellow-500 focus:ring-yellow-500 dark:border-yellow-400 dark:bg-yellow-100 dark:focus:border-yellow-500 dark:focus:ring-yellow-500",
		  "success": "border-green-500 bg-green-50 text-green-900 placeholder-green-700 focus:border-green-500 focus:ring-green-500 dark:border-green-400 dark:bg-green-100 dark:focus:border-green-500 dark:focus:ring-green-500"
		},
		
	  }
	}
  }

interface InputSelectProps {
    value: any;
    setValue: (value: any) => void;
    name: string;
    label?: string;
    placeholder?: string;
    children?: React.ReactNode;
    disable?: boolean;
    multiValue?: any;
    setMultiValue?: (value: any) => void;
    isMultiValue?: boolean;
    toolTipData?: string;
    options?: any[] | string;
    keyToUseAsValue?: string;
    keyToDisplay?: string;
    operationType?: string;
    setExtraValueFromOptions?: any;
    setters?: any;
    cb?: any;
    calculatedFieldDependencies?: string[];
    getCalculatedFieldValue?: (fieldName: string) => any;
}
function InputSelect({
    value,
    setValue,
    name,
    label = "",
    placeholder,
    children = null,
    disable = false,
    multiValue = null,
    setMultiValue,
    isMultiValue = false,
    toolTipData = "",
    operationType,
    options = [],
    cb,
    keyToUseAsValue = "_id",
    setExtraValueFromOptions = [],
    setters,
    keyToDisplay = "name",
    calculatedFieldDependencies,
    getCalculatedFieldValue,
}: InputSelectProps) {
    const [optionsToUse, setOptionsToUse] = useState<any[]>([]);

    // Store selected option in ref for customDataBuilder
    const selectedOptionRef = useRef<any>(null);

    // Auto-save hook with custom data builder for multi-field extraction
    const { isLoading, error, success, hasChanges, triggerSave } = useAutoSave({
        name,
        value,
        operationType,
        cb,
        calculatedFieldDependencies,
        getCalculatedFieldValue,
        customDataBuilder: (newValue, calculatedFields) => {
            const tempObj = {};
            tempObj[name] = newValue;

            // Extract extra values from the selected option
            if (setExtraValueFromOptions && selectedOptionRef.current) {
                for (const item of setExtraValueFromOptions) {
                    const valueToSet = item?.value
                        ? getNestedValue(selectedOptionRef.current, item.value)
                        : selectedOptionRef.current.innerHTML;

                    if (item?.key.includes(".")) {
                        setNestedValue(tempObj, item.key, valueToSet);
                    } else {
                        tempObj[item?.key] = valueToSet;
                    }
                }
            }

            // Add calculated fields
            Object.entries(calculatedFields).forEach(([key, val]) => {
                setNestedValue(tempObj, key, val);
            });

            return tempObj;
        },
    });

    useEffect(() => {
        if (Array.isArray(options)) {
            setOptionsToUse(options);
        }
    }, [options]);

    function setValueForExtraOptions(selectedOption) {
        for (const item of setExtraValueFromOptions) {
            // Extract value from selected option using nested path if specified
            const valueToSet = item?.value
                ? getNestedValue(selectedOption, item.value)
                : selectedOption.innerHTML; // fallback to label for backward compatibility

            // Use nested setter if available, otherwise use direct setter
            if (item?.key.includes(".")) {
                // For nested paths, we need to handle setter differently
                // This assumes setters can handle nested updates or we create a temporary object
                const tempObj = {};
                setNestedValue(tempObj, item.key, valueToSet);
                // If the form framework expects nested updates, this might need adjustment
                if (setters[item?.key]) {
                    setters[item?.key](valueToSet);
                }
            } else {
                setters[item?.key](valueToSet);
            }
        }
    }

    //TODO PASS THE OPTIONS FROM THE MAIN APP PARENT DONE TO USE
    //DOING THIS BECAUSE IS QUICK AND THERE'S OTHER STUFF TO
    //PRIORITIZE NOW
    useDashboardData(
        typeof options === "string" ? options : "",
        setOptionsToUse
    );

    return (
        <div className="mb-1">
            {label && (
                <div>
                    <FormLabel>{label}</FormLabel>
                </div>
            )}
            <div className="flex relative ">
                <LoadingCont
                    isLoading={isLoading}
                    className="absolute top-[2px] left-[2px] w-[calc(100%-4px)] h-[calc(100%-4px)] z-10 flex justify-center items-center bg-primary dark:bg-fourth"
                ></LoadingCont>
                {/* Save status indicator (modified/saved/error states) */}
                {!isLoading && (
                    <SaveStatusIndicator
                        status={
                            error
                                ? "error"
                                : success
                                  ? "saved"
                                  : hasChanges
                                    ? "modified"
                                    : "idle"
                        }
                        error={error || undefined}
                    />
                )}
                <Select
                    className="w-full text-secondary uppercase "
                    theme={theme}
                    value={value}
                    color="custom"
                    onChange={(e) => {
                        if (isMultiValue) {
                            const itemExists = multiValue.findIndex(
                                (item: any) => item === e.target.value
                            );
                            if (itemExists !== -1) {
                                //handleError({ message: "That address is already an admin" });
                                return;
                            }

                            let valAry = multiValue;
                            valAry.push(e.target.value);
                            setMultiValue && setMultiValue(valAry);
                            return;
                        }

                        if (operationType !== "update") {
                            // Find the selected option object from optionsToUse
                            const selectedOption = optionsToUse.find(
                                (option) =>
                                    (option[keyToUseAsValue] ||
                                        option.value) === e.target.value
                            );
                            setValueForExtraOptions(
                                selectedOption || {
                                    innerHTML:
                                        e.target.selectedOptions[0].innerHTML,
                                }
                            );
                        }
                        setValue(e.target.value);

                        // Find the selected option object and store in ref
                        const selectedOption = optionsToUse.find(
                            (option) =>
                                (option[keyToUseAsValue] || option.value) ===
                                e.target.value
                        );

                        selectedOptionRef.current =
                            selectedOption || {
                                innerHTML:
                                    e.target.selectedOptions[0].innerHTML,
                            };

                        // Trigger auto-save
                        triggerSave();
                    }}
                    disabled={disable}
                >
                    <option
                        value="default"
                        className="!bg-primary"
                        disabled
                    ></option>

                    {optionsToUse &&
                        optionsToUse.map((item, index) => {
                            return (
                                <option
                                    value={
                                        item[keyToUseAsValue]
                                            ? item[keyToUseAsValue]
                                            : item.value
                                    }
                                    className="!bg-primary uppercase"
                                    key={`${item._id}_${index}`}
                                >
                                    {item[keyToDisplay]}
                                </option>
                            );
                        })}
                </Select>
            </div>
        </div>
    );
}

export default InputSelect;
