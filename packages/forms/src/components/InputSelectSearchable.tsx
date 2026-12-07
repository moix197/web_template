import FormLabel from "./FormLabel";
import { useEffect, useState, useRef } from "react";
import { useDashboardData } from "@moix197/dashboard";
import { uiStrings, useLocale } from "@moix197/i18n";
import {
    LoadingCont,
    SolidButton,
    SaveStatusIndicator,
    useAutoSave,
    Combobox,
} from "@moix197/base-ui";
import type { ComboboxOption } from "@moix197/base-ui";
import { HiCheck } from "react-icons/hi2";
import {
    getNestedValue,
    readProperty,
    setNestedValue,
    filterOptionsByAllowedTransitions,
} from "@moix197/helpers";
import type {
    ConfigKeyValuePath,
    DataRecord,
    FieldOptionsFilter,
    StatusTransitionMap,
} from "@moix197/helpers";
import type {
    AutoSaveCallback,
    CalculatedValueGetter,
    FormSetter,
    FormSetters,
    FormsConfigMap,
    OptionItem,
    OptionRow,
    SelectOptions,
} from "../types";
import { callFormSetter, valueIncludes } from "../utils";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import FormModal from "./FormModal";

/** A combobox entry that keeps the option it was built from. */
interface SearchableOption extends ComboboxOption {
    _original: OptionItem;
}

interface InputSelectSearchableProps {
    value: string | undefined;
    setValue: FormSetter;
    name: string;
    label?: string;
    placeholder?: string;
    children?: React.ReactNode;
    disable?: boolean;
    multiValue?: unknown[] | null;
    setMultiValue?: FormSetter;
    isMultiValue?: boolean;
    toolTipData?: string;
    options?: SelectOptions;
    keyToUseAsValue?: string;
    keyToDisplay?: string;
    operationType?: string;
    optionsFilter?: FieldOptionsFilter;
    setExtraValueFromOptions?: readonly ConfigKeyValuePath[];
    setters?: FormSetters;
    cb?: AutoSaveCallback;
    // Inline creation props
    allowAddNew?: boolean;
    config?: FormsConfigMap;
    activeTenant?: object | null;
    calculatedFieldDependencies?: string[];
    getCalculatedFieldValue?: CalculatedValueGetter;
    allowedTransitions?: StatusTransitionMap;
}

function InputSelectSearchable({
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
    allowedTransitions,
}: InputSelectSearchableProps) {
    const [optionsToUse, setOptionsToUse] = useState<readonly OptionItem[]>([]);
    const [filteredOptions, setFilteredOptions] = useState<readonly OptionItem[]>([]);
    const [selectedOption, setSelectedOption] = useState<OptionItem | null | undefined>(null);
    const [showCreateModal, setShowCreateModal] = useState(false);
    const { locale } = useLocale();
    const resolvedPlaceholder = placeholder ?? (uiStrings.selectAnOption[locale] ?? uiStrings.selectAnOption.en);

    // Store label value in ref for customDataBuilder
    const labelValueRef = useRef<unknown>(null);

    // Auto-save hook with custom data builder for label extraction
    const { saveState, triggerSave, markModified } = useAutoSave({
        name,
        value,
        operationType,
        cb,
        calculatedFieldDependencies,
        getCalculatedFieldValue,
        customDataBuilder: (newValue, calculatedFields) => {
            const tempObj: DataRecord = {};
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
    const singularName = String(categoryConfig?.data?.singularName || uiStrings.common.item[locale]);

    useEffect(() => {
        if (Array.isArray(options)) {
            const filtered = filterOptionsByAllowedTransitions(options, allowedTransitions, value);
            setOptionsToUse(filtered);
            setFilteredOptions(filtered);
        }
    }, [options, allowedTransitions, value]);

    useEffect(() => {
        // Filter options based on optionsFilter prop only
        if (!optionsToUse) return;
        const filtered = optionsToUse.filter((option) => {
            const filter = optionsFilter;
            if (
                filter &&
                typeof filter === "object" &&
                filter?.key &&
                !valueIncludes(readProperty(option, filter.key), filter.value)
            ) {
                return false;
            }
            return true;
        });
        setFilteredOptions(filtered);
    }, [optionsToUse, optionsFilter]);

    // Transform options to Combobox format
    const comboboxOptions: SearchableOption[] = filteredOptions.map((option) => ({
        value: String(readProperty(option, keyToUseAsValue) || readProperty(option, "value")),
        label: String(getNestedValue(option, keyToDisplay) || ""),
        _original: option, // Store original for extra value extraction
    }));

    useEffect(() => {
        // Find and set the selected option when value changes
        if (!optionsToUse) return;
        const selected = optionsToUse.find(
            (option) =>
                readProperty(option, keyToUseAsValue) === value ||
                readProperty(option, "value") === value,
        );
        setSelectedOption(selected);
    }, [value, optionsToUse, keyToUseAsValue]);

    function setValueForExtraOptions(value: unknown) {
        if (!value) return;
        for (const item of setExtraValueFromOptions) {
            callFormSetter(setters, item?.key, value);
        }
    }

    function handleOptionSelect(selectedValue: string) {
        // Find original option from stored reference
        const option = comboboxOptions.find(
            (opt) => opt.value === selectedValue,
        )?._original;
        if (!option) return;

        const optionLabel = getNestedValue(option, keyToDisplay);

        // Store label value in ref for customDataBuilder
        labelValueRef.current = optionLabel;

        if (isMultiValue) {
            if (!Array.isArray(multiValue)) {
                throw new TypeError("multiValue must be an array");
            }
            const itemExists = multiValue.findIndex(
                (item: unknown) => item === selectedValue,
            );
            if (itemExists !== -1) {
                return;
            }

            const valAry = multiValue;
            valAry.push(selectedValue);
            setMultiValue && setMultiValue(valAry);
            return;
        }

        if (operationType !== "update") {
            setValueForExtraOptions(optionLabel);
        }
        setValue(selectedValue);
        setSelectedOption(option);

        // Mark as modified on user interaction
        markModified();

        // Trigger auto-save
        triggerSave(selectedValue);
    }

    function handleItemCreated(newItem: OptionRow) {
        // Auto-select newly created item
        const newItemId = newItem[keyToUseAsValue];
        setValue(newItemId);
        setSelectedOption(newItem);

        // useDashboardData will auto-refresh options via websockets
    }

    useDashboardData(
        typeof options === "string" ? options : "",
        setOptionsToUse,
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
                    isLoading={saveState.status === "saving"}
                    className="absolute top-[2px] left-[2px] w-[calc(100%-4px)] h-[calc(100%-4px)] z-10 flex justify-center items-center bg-primary dark:bg-fourth"
                />
                {/* Save status indicator (modified/saved/error states) */}
                {saveState.status !== "saving" && (
                    <SaveStatusIndicator saveState={saveState} />
                )}
                <div className="w-full">
                    <Combobox
                        value={value}
                        onValueChange={handleOptionSelect}
                        options={comboboxOptions}
                        placeholder={resolvedPlaceholder}
                        searchPlaceholder={uiStrings.searchOptions[locale] ?? uiStrings.searchOptions.en}
                        emptyMessage={uiStrings.noOptionsFound[locale] ?? uiStrings.noOptionsFound.en}
                        disabled={disable}
                        className="w-full text-secondary uppercase w-full"
                        renderOption={(option, isSelected) => (
                            <div className="flex items-center justify-between w-full">
                                <span className="uppercase">
                                    {option.label}
                                </span>
                                {isSelected && (
                                    <HiCheck className="h-4 w-4 text-cyan-600" />
                                )}
                            </div>
                        )}
                        footer={
                            allowAddNew &&
                            categoryConfig && (
                                <div className="border-t border-third-darker dark:border-gray-hover">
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
                            )
                        }
                    />
                </div>
            </div>

            {/* Modal rendered outside dropdown to prevent conflicts */}
            {allowAddNew && categoryConfig && (
                <FormModal
                    show={showCreateModal}
                    onClose={() => setShowCreateModal(false)}
                    hideHeader={true}
                    itemValues={categoryConfig.forms?.create?.values}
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
