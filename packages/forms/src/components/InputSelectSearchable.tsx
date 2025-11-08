import { Dropdown, DropdownItem, TextInput } from "flowbite-react";
import FormLabel from "./FormLabel";
import { useEffect, useState, useRef } from "react";
import { useDashboardData } from "@moix197/dashboard";
import {
    LoadingCont,
    SolidButton,
    SaveStatusIndicator,
    useAutoSave,
} from "@moix197/base-ui";
import { HiChevronDown, HiCheck } from "react-icons/hi2";
import { getNestedValue, setNestedValue } from "@moix197/helpers";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import FormModal from "./FormModal";

//prettier-ignore
const theme = {
    "arrowIcon": "ml-2 h-4 w-4",
    "content": "!translate-0 !py-0 focus:outline-none",
    "floating": {
        "animation": "transition-opacity",
        "arrow": {
            "base": "absolute z-10 h-2 w-2 rotate-45 ",
            "style": {
                "dark": "bg-primary",
                "light": "bg-primary",
                "auto": "bg-primary",
            },
            "placement": "-4px",
        },
        "base": "bg-primary z-10 !min-w-min w-full  w-fit divide-y divide-gray-100 rounded shadow focus:outline-none",
        "content": "py-1 text-sm text-secondary dark:text-gray-200",
        "divider": "my-1 h-px bg-gray-100 dark:bg-gray-600",
        "header": "block px-4 py-2 text-sm text-secondary dark:text-gray-200",
        "hidden": "invisible opacity-0",
        "item": {
            "container": "py-1",
            "base": "flex items-center justify-start py-2 px-4 text-sm text-secondary cursor-pointer w-full hover:bg-gray-100 focus:bg-gray-100 dark:text-gray-200 dark:hover:bg-primary focus:outline-none dark:focus:bg-gray-600",
            "icon": "mr-2 h-4 w-4",
        },
        "style": {
            "dark": "border border-gray-200  bg-primary text-secondary dark:bg-primary",
            "light": "border border-gray-200 bg-primary text-secondary",
        },
        "target": "w-fit",
    },
    "inlineWrapper": "flex items-center",
};

const triggerTheme = {
    base: "flex cursor-pointer items-center justify-between rounded-lg border border-gray-500 bg-primary px-4 py-2.5 text-center text-sm font-medium text-secondary focus:outline-none focus:ring-4 focus:ring-cyan-300 dark:border-gray-600 dark:bg-fourth dark:text-secondary dark:focus:ring-cyan-800",
    inline: "flex items-center justify-center py-2 px-4 text-sm font-medium text-secondary focus:outline-none bg-primary rounded-lg border border-gray-200 hover:bg-primary hover:text-cyan-700 focus:z-10 focus:ring-4 focus:ring-gray-200 dark:focus:ring-gray-700 dark:bg-primary dark:text-secondary dark:border-gray-600 dark:hover:text-secondary dark:hover:bg-primary",
};

interface InputSelectSearchableProps {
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
    options?: any[];
    keyToUseAsValue?: string;
    keyToDisplay?: string;
    operationType?: string;
    optionsFilter?: string;
    setExtraValueFromOptions?: any;
    setters?: any;
    cb?: any;
    // Inline creation props
    allowAddNew?: boolean;
    config?: any;
    activeTenant?: any;
    calculatedFieldDependencies?: string[];
    getCalculatedFieldValue?: (fieldName: string) => any;
}

function InputSelectSearchable({
    value,
    setValue,
    name,
    label = "",
    placeholder = "Select an option...",
    children = null,
    disable = false,
    multiValue = null,
    setMultiValue,
    isMultiValue = false,
    toolTipData = "",
    operationType,
    options = [],
    cb,
    optionsFilter,
    keyToUseAsValue = "_id",
    setExtraValueFromOptions = [],
    setters,
    keyToDisplay = "name",
    allowAddNew = false,
    config,
    activeTenant,
    calculatedFieldDependencies,
    getCalculatedFieldValue,
}: InputSelectSearchableProps) {
    const [optionsToUse, setOptionsToUse] = useState<any[]>([]);
    const [filteredOptions, setFilteredOptions] = useState<any[]>([]);
    const [searchText, setSearchText] = useState("");
    const [selectedOption, setSelectedOption] = useState<any>(null);
    const [showCreateModal, setShowCreateModal] = useState(false);

    // Store label value in ref for customDataBuilder
    const labelValueRef = useRef<any>(null);

    // Auto-save hook with custom data builder for label extraction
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

            // Set extra values from labelValueRef
            if (setExtraValueFromOptions && labelValueRef.current) {
                for (const item of setExtraValueFromOptions) {
                    tempObj[item?.key] = labelValueRef.current;
                }
            }

            // Add calculated fields
            Object.entries(calculatedFields).forEach(([key, val]) => {
                setNestedValue(tempObj, key, val);
            });

            return tempObj;
        },
    });

    // Get category metadata for inline creation
    const categoryName = typeof options === "string" ? options : "";
    const categoryConfig = config?.[categoryName];
    const singularName = categoryConfig?.data?.singularName || "Item";

    useEffect(() => {
        if (Object.prototype.toString.call(options) === "[object Array]") {
            setOptionsToUse(options);
            setFilteredOptions(options);
        }
    }, [options]);

    useEffect(() => {
        // Filter options based on search text
        if (!optionsToUse) return;
        const filtered = optionsToUse.filter((option) => {
            const filter = optionsFilter as any;
            if (
                filter &&
                typeof filter === "object" &&
                filter?.key &&
                !option[filter?.key].includes(filter?.value)
            ) {
                return null;
            }

            return getNestedValue(option, keyToDisplay)
                ?.toString()
                .toLowerCase()
                .includes(searchText.toLowerCase());
        });
        setFilteredOptions(filtered);
    }, [searchText, optionsToUse, keyToDisplay]);

    useEffect(() => {
        // Find and set the selected option when value changes
        if (!optionsToUse) return;
        const selected = optionsToUse.find(
            (option) =>
                option[keyToUseAsValue] === value || option.value === value
        );
        setSelectedOption(selected);
    }, [value, optionsToUse, keyToUseAsValue]);

    function setValueForExtraOptions(value) {
        if (!value) return;
        for (const item of setExtraValueFromOptions) {
            setters[item?.key](value);
        }
    }

    function handleOptionSelect(option) {
        const optionValue = option[keyToUseAsValue] || option.value;
        const optionLabel = getNestedValue(option, keyToDisplay);

        // Store label value in ref for customDataBuilder
        labelValueRef.current = optionLabel;

        if (isMultiValue) {
            const itemExists = multiValue.findIndex(
                (item: any) => item === optionValue
            );
            if (itemExists !== -1) {
                return;
            }

            let valAry = multiValue;
            valAry.push(optionValue);
            setMultiValue && setMultiValue(valAry);
            return;
        }

        if (operationType !== "update") {
            setValueForExtraOptions(optionLabel);
        }
        setValue(optionValue);
        setSelectedOption(option);
        setSearchText(""); // Clear search after selection

        // Trigger auto-save
        triggerSave();
    }

    function handleSearchInputChange(event) {
        event.stopPropagation();
        setSearchText(event.target.value);
    }

    function handleItemCreated(newItem: any) {
        // Auto-select newly created item
        const newItemId = newItem[keyToUseAsValue];
        setValue(newItemId);
        setSelectedOption(newItem);
        setSearchText("");

        // useDashboardData will auto-refresh options via websockets
    }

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
            <div className="flex relative">
                <LoadingCont
                    isLoading={isLoading}
                    className="absolute top-[2px] left-[2px] w-[calc(100%-4px)] h-[calc(100%-4px)] z-10 flex justify-center items-center bg-primary dark:bg-fourth"
                />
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
                <div className="w-full">
                    <Dropdown
                        theme={theme}
                        dismissOnClick={true}
                        className="!transform-none !top-[calc(100%+1px)]"
                        renderTrigger={() => (
                            <div
                                className={`${triggerTheme.base} w-full  ${
                                    disable
                                        ? "opacity-50 cursor-not-allowed"
                                        : ""
                                }`}
                            >
                                <span className="truncate text-left flex-1 uppercase">
                                    {selectedOption
                                        ? getNestedValue(
                                              selectedOption,
                                              keyToDisplay
                                          )
                                        : placeholder}
                                </span>
                                <HiChevronDown className="h-4 w-4 ml-2 flex-shrink-0 text-gray-400 " />
                            </div>
                        )}
                        placement="bottom"
                    >
                        <div className="p-2 border-b border-gray-200 dark:border-gray-600">
                            <TextInput
                                type="text"
                                placeholder="Search options..."
                                value={searchText}
                                onChange={handleSearchInputChange}
                                onKeyDown={(e) => e.stopPropagation()}
                                className="w-full"
                                sizing="sm"
                            />
                        </div>
                        <div className="max-h-60 overflow-y-auto border-b border-gray-200 dark:border-gray-600">
                            {filteredOptions.length > 0 ? (
                                filteredOptions.map((option, index) => {
                                    const optionValue =
                                        option[keyToUseAsValue] || option.value;
                                    const isSelected = optionValue === value;

                                    return (
                                        <DropdownItem
                                            key={`${
                                                option._id || index
                                            }_${index}`}
                                            onClick={() =>
                                                handleOptionSelect(option)
                                            }
                                            className="relative hover:!text-primary dark:hover:!text-secondary hover:!bg-gray-600"
                                        >
                                            <div className="flex items-center justify-between w-full">
                                                <span className="uppercase">
                                                    {getNestedValue(
                                                        option,
                                                        keyToDisplay
                                                    )}
                                                </span>
                                                {isSelected && (
                                                    <HiCheck className="h-4 w-4 text-cyan-600" />
                                                )}
                                            </div>
                                        </DropdownItem>
                                    );
                                })
                            ) : (
                                <DropdownItem className="text-gray-500 italic">
                                    No options found
                                </DropdownItem>
                            )}
                        </div>
                        {allowAddNew && categoryConfig && (
                            <div className="border-t border-gray-200 dark:border-gray-600">
                                <SolidButton
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setShowCreateModal(true);
                                    }}
                                    className="w-full flex bg-transparent items-center justify-start gap-2 px-4 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-400 dark:hover:bg-gray-500 transition-colors normal-case rounded-none"
                                    aria-label={`Create new ${singularName}`}
                                >
                                    <FaPlus className="h-3.5 w-3.5 text-gray-500 dark:text-gray-400" />
                                    <span>Create New {singularName}</span>
                                </SolidButton>
                            </div>
                        )}
                    </Dropdown>
                </div>
            </div>

            {/* Modal rendered outside dropdown to prevent conflicts */}
            {allowAddNew && categoryConfig && (
                <FormModal
                    show={showCreateModal}
                    onClose={() => setShowCreateModal(false)}
                    hideHeader={true}
                    itemValues={categoryConfig.forms?.new}
                    category={categoryName}
                    itemName={singularName}
                    sectionTitle={`Create New ${singularName}`}
                    activeTenant={activeTenant}
                    autoCreate={true}
                    onItemCreated={handleItemCreated}
                    size="2xl"
                />
            )}
        </div>
    );
}

export default InputSelectSearchable;
