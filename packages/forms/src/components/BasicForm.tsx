import { useEffect, useState, useMemo, useRef, useCallback } from "react";
import { TitleXl } from "@moix197/base-ui";
import InputText from "./InputText";
import RadioButton from "./RadioButon";
import Toggle from "./Toggle";
import { validateFormAndLaunchActions } from "@moix197/validation";
import InputMultiValue from "./InputMultiValue";
import InputSelect from "./InputSelect";
import InputSelectSearchable from "./InputSelectSearchable";
import InputMultiSelectSearchable from "./InputMultiSelectSearchable";
import InputDate from "./InputDate";
import InputTextArea from "./InputTextArea";
import SingleInputParent from "./SingleInputParent";
import FormLabel from "./FormLabel";
import LoadingInputSkeleton from "./LoadingInputSkeleton";
import dynamic from "next/dynamic";
import { useNotificationActions } from "@moix197/notifications";
import { SolidButton } from "@moix197/base-ui";
import React from "react";
import { SimpleToggle } from "./SimpleToggle";
import { setNestedValue, getNestedValue } from "@moix197/helpers";
import { CalculatedNumberInput } from "@moix197/base-ui";
import { DocumentFileInput } from "./DocumentFileInput";
import type { ExtractionResult } from "@moix197/base-ui";

const ModalFileExplorer = dynamic(
    () =>
        import("@moix197/file_explorer/client").then(
            (mod) => mod.ModalFileExplorer,
        ),
    { ssr: false },
);

interface BasicFormProps {
    formValues: any[];
    title?: string;
    btnText?: string;
    existingValues?: any;
    resetFormOnSubmit?: boolean;
    cb?: any;
    disabled?: boolean;
    importantText?: string;
    operationType: string;
    config?: any;
    activeTenant?: any;
}

function BasicForm({
    formValues,
    title = "",
    btnText = "",
    existingValues = {},
    resetFormOnSubmit,
    cb,
    disabled = false,
    importantText = "",
    operationType,
    config,
    activeTenant,
}: BasicFormProps) {
    const [isLoading, setIsLoading] = useState(false);
    const [validationValues, setValidationValues] = useState({});
    const [formFields, setFormFields] = useState(formValues || []);
    const { showNotification } = useNotificationActions();

    // Track if data has been loaded in update mode
    // In create mode, no data to wait for, so default to true
    const [hasReceivedData, setHasReceivedData] = useState(
        operationType === "create",
    );

    // Move setters into useMemo
    const setters = useMemo(() => {
        const settersObj: any = {};
        formFields.forEach((item) => {
            settersObj[item.name] = (value: any) =>
                setState((prevState: any) => {
                    const newState = { ...prevState };
                    // Use setNestedValue to handle both flat and nested field names
                    setNestedValue(newState, item.name, value);
                    return newState;
                });
        });
        return settersObj;
    }, [formFields]);

    // Build dependency mapping for calculated fields
    // Maps each field to the calculated fields that depend on it
    // Example: { "quantity": ["totalPrice"], "priceSnapshot": ["totalPrice"] }
    const calculatedFieldDependencies = useMemo(() => {
        const dependencyMap: Record<string, string[]> = {};

        formFields.forEach((field) => {
            if (field.type === "calculated" && field.calculationFields) {
                // For each calculated field, map its dependencies
                Object.entries(field.calculationFields).forEach(
                    ([paramName, fieldName]: [string, any]) => {
                        // fieldName is the dependency field
                        // field.name is the calculated field
                        if (!dependencyMap[fieldName]) {
                            dependencyMap[fieldName] = [];
                        }

                        if (!dependencyMap[fieldName].includes(field.name)) {
                            dependencyMap[fieldName].push(field.name);
                        }
                    },
                );
            }
        });

        return dependencyMap;
    }, [formFields]);

    const [state, setState] = useState(() => {
        const initialState: any = {};
        formFields.forEach((item) => {
            const defaultVal = item.defaultValue ? item.defaultValue : "";
            // Use setNestedValue to handle nested field names in initial state
            setNestedValue(initialState, item?.name, defaultVal);
        });
        return initialState;
    });

    // Use ref to track current state for useEffect
    const stateRef = useRef(state);

    // Track previous existingValues to detect transitions
    const prevExistingValuesRef = useRef(existingValues);

    // Update ref whenever state changes
    useEffect(() => {
        stateRef.current = state;
    }, [state]);

    // Callback to get calculated field values from current form state
    // Used by input components to include calculated values in onBlur updates
    const getCalculatedFieldValue = useCallback((fieldName: string) => {
        return getNestedValue(stateRef.current, fieldName);
    }, []);

    useEffect(() => {
        setFormFields(formValues || []);
    }, [formValues]);

    useEffect(() => {
        let newTempObj: any = { ...validationValues };
        formFields.forEach((item) => {
            if (item.defaultValue) {
                setters[item.name](item.defaultValue);
            }
            // Build validation map in new format with required flag
            newTempObj[item.name] = {
                validation: item.validation,
                required: item.required !== false, // Default to true if undefined
            };
        });
        setValidationValues(newTempObj);
    }, [formFields, setters]);

    useEffect(() => {
        // Mark data as received when existingValues has content in update mode
        if (operationType === "update" && !hasReceivedData) {
            const hasData = Object.keys(existingValues).length > 0;
            if (hasData) {
                setHasReceivedData(true);
            }
        }

        // Handle both flat and nested field names for existing values
        // Note: useAutoSave now uses markModified() for user interactions only,
        // so external updates (like websocket) sync silently without showing "modified"
        formFields.forEach((field) => {
            const key = field.name;
            if (setters[key]) {
                // Use getNestedValue to properly extract nested values like "event.location.name"
                const value = getNestedValue(existingValues, key);
                const currentValue = getNestedValue(stateRef.current, key);

                if (value !== undefined && value !== currentValue) {
                    setters[key](value);
                } else if (
                    // Only reset when transitioning FROM having values TO empty
                    prevExistingValuesRef.current &&
                    Object.keys(prevExistingValuesRef.current).length > 0 &&
                    (!existingValues ||
                        Object.keys(existingValues).length === 0) &&
                    currentValue !== ""
                ) {
                    // Only reset if current value is not already empty/default
                    const defaultVal = field.defaultValue
                        ? field.defaultValue
                        : "";
                    if (currentValue !== defaultVal) {
                        setters[key](defaultVal);
                    }
                }
            }
        });

        // Update ref after processing
        prevExistingValuesRef.current = existingValues;
    }, [existingValues, setters, formFields, operationType, hasReceivedData]);

    async function submitForm() {
        if (isLoading) return;
        setIsLoading(true);
        const errResult = await validateFormAndLaunchActions({
            state,
            validationValues,
            successCb: cb,
            errorCb: (errorObj) => showNotification(errorObj),
        });

        setIsLoading(false);
        if (!errResult?.err && resetFormOnSubmit) {
            console.log("err.Result", errResult);
            resetForm();
        }
    }

    function resetForm() {
        formFields.forEach((item) => {
            const key = item.name;
            // Use getNestedValue to get existing value for nested field names
            const newValue =
                getNestedValue(existingValues, key) ??
                (item.defaultValue ? item.defaultValue : "");

            if (setters[key]) {
                setters[key](newValue);
            }
        });
    }

    return (
        <div>
            {title && (
                <div className="mb-6 ">
                    <TitleXl>{title}</TitleXl>
                </div>
            )}
            {importantText && (
                <div className="text-red-400 uppercase tracking-wider text-xs flex justify-center">
                    <div className="w-12/12 md:w-6/12">
                        <div>{importantText}</div>
                    </div>
                </div>
            )}
            <div className="flex flex-wrap gap-4 items-center justify-center">
                {formFields.map((item) => {
                    if (item.type == "text" || item.type == "number") {
                        // In update mode, wait for data to load before rendering
                        {
                            /*
                            if (
                                operationType === "update" &&
                                !hasReceivedData
                            ) {
                                return (
                                    <LoadingInputSkeleton
                                        key={item.name}
                                        label={item.label}
                                        height="h-8"
                                    />
                                );
                            }*/
                        }

                        return (
                            <SingleInputParent key={item.name}>
                                <InputText
                                    value={getNestedValue(state, item.name)}
                                    name={item.name}
                                    setValue={setters[item.name]}
                                    label={item.label}
                                    placeholder={item.placeholder}
                                    validation={item.validation}
                                    type={item.type}
                                    disable={item.disabled}
                                    operationType={operationType}
                                    cb={cb}
                                    calculatedFieldDependencies={
                                        calculatedFieldDependencies[item.name]
                                    }
                                    getCalculatedFieldValue={
                                        getCalculatedFieldValue
                                    }
                                    hasReceivedData={hasReceivedData}
                                ></InputText>
                            </SingleInputParent>
                        );
                    } else if (item.type == "radio") {
                        return (
                            <SingleInputParent key={item.name}>
                                <RadioButton
                                    value={state[item.name]}
                                    setValue={setters[item.name]}
                                    label={item.label}
                                    name={item.name}
                                    options={item.options}
                                    children={item.children}
                                    disabled={item.disabled}
                                    operationType={operationType}
                                    setters={setters}
                                    state={state}
                                    existingValues={existingValues}
                                    hasReceivedData={hasReceivedData}
                                    cb={cb}
                                ></RadioButton>
                            </SingleInputParent>
                        );
                    } else if (item.type == "updateToggle") {
                        return (
                            <SingleInputParent
                                className="w-full border-b border-gray-700 pb-4 last:border-none last:pb-0"
                                key={item.name}
                            >
                                <SimpleToggle
                                    label={item.statusLabels}
                                    value={state[item.name]}
                                    cb={cb}
                                    keyToToggle={item.name}
                                ></SimpleToggle>
                            </SingleInputParent>
                        );
                    } else if (item.type == "select") {
                        return (
                            <SingleInputParent key={item.name}>
                                <InputSelect
                                    value={state[item.name]}
                                    setValue={setters[item.name]}
                                    name={item.name}
                                    label={item.label}
                                    placeholder={item.placeholder}
                                    options={item.options}
                                    disable={disabled}
                                    cb={cb}
                                    keyToUseAsValue={item?.keyToUseAsValue}
                                    keyToDisplay={item?.keyToDisplay}
                                    operationType={operationType}
                                    setExtraValueFromOptions={
                                        item?.setExtraValueFromOptions
                                    }
                                    setters={setters}
                                    calculatedFieldDependencies={
                                        calculatedFieldDependencies[item.name]
                                    }
                                    getCalculatedFieldValue={
                                        getCalculatedFieldValue
                                    }
                                ></InputSelect>
                            </SingleInputParent>
                        );
                    } else if (item.type == "searchableSelect") {
                        return (
                            <SingleInputParent key={item.name}>
                                <InputSelectSearchable
                                    value={state[item.name]}
                                    setValue={setters[item.name]}
                                    name={item.name}
                                    label={item.label}
                                    placeholder={item.placeholder}
                                    options={item.options}
                                    disable={disabled}
                                    cb={cb}
                                    keyToUseAsValue={item?.keyToUseAsValue}
                                    optionsFilter={item?.optionsFilter}
                                    keyToDisplay={item?.keyToDisplay}
                                    operationType={operationType}
                                    setExtraValueFromOptions={
                                        item?.setExtraValueFromOptions
                                    }
                                    setters={setters}
                                    allowAddNew={item?.allowAddNew}
                                    config={config}
                                    activeTenant={activeTenant}
                                    calculatedFieldDependencies={
                                        calculatedFieldDependencies[item.name]
                                    }
                                    getCalculatedFieldValue={
                                        getCalculatedFieldValue
                                    }
                                ></InputSelectSearchable>
                            </SingleInputParent>
                        );
                    } else if (item.type == "multiSearchableSelect") {
                        return (
                            <SingleInputParent
                                className="w-full"
                                key={item.name}
                            >
                                <InputMultiSelectSearchable
                                    value={state[item.name] || []}
                                    setValue={setters[item.name]}
                                    name={item.name}
                                    label={item.label}
                                    placeholder={item.placeholder}
                                    options={item.options}
                                    disable={disabled}
                                    cb={cb}
                                    keyToUseAsValue={item?.keyToUseAsValue}
                                    keyToDisplay={item?.keyToDisplay}
                                    operationType={operationType}
                                    setExtraValueFromOptions={
                                        item?.setExtraValueFromOptions
                                    }
                                    setters={setters}
                                    validation={item?.validation}
                                ></InputMultiSelectSearchable>
                            </SingleInputParent>
                        );
                    } else if (item.type == "date") {
                        return (
                            <SingleInputParent
                                className="w-full"
                                key={item.name}
                            >
                                <InputDate
                                    value={getNestedValue(state, item.name)}
                                    setValue={setters[item.name]}
                                    name={item.name}
                                    label={item.label}
                                    placeholder={item.placeholder}
                                    disable={item.disabled}
                                    cb={cb}
                                    operationType={operationType}
                                    dateView={item?.dateView}
                                    minDate={item?.minDate}
                                    maxDate={item?.maxDate}
                                    autoHide={item?.autoHide}
                                    weekStart={item?.weekStart}
                                    includeTime={item?.includeTime}
                                    calculatedFieldDependencies={
                                        calculatedFieldDependencies[item.name]
                                    }
                                    getCalculatedFieldValue={
                                        getCalculatedFieldValue
                                    }
                                ></InputDate>
                            </SingleInputParent>
                        );
                    } else if (item.type == "multiValue") {
                        return (
                            <SingleInputParent
                                className="w-full"
                                key={item.name}
                            >
                                <InputMultiValue
                                    value={state[item.name]}
                                    setValue={setters[item.name]}
                                    label={item.label}
                                    placeholder={item.placeholder}
                                    validation={item.validation}
                                    options={item.options}
                                    getOptions={item.getOptions}
                                    multiValueValidation={
                                        item.multiValueValidation
                                    }
                                ></InputMultiValue>
                            </SingleInputParent>
                        );
                    } else if (item.type == "textarea") {
                        // In update mode, wait for data to load before rendering
                        if (operationType === "update" && !hasReceivedData) {
                            return (
                                <LoadingInputSkeleton
                                    key={item.name}
                                    label={item.label}
                                    className="!w-full"
                                    height="h-24"
                                />
                            );
                        }

                        return (
                            <SingleInputParent
                                className="!w-full"
                                key={item.name}
                            >
                                <InputTextArea
                                    value={getNestedValue(state, item.name)}
                                    name={item.name}
                                    setValue={setters[item.name]}
                                    label={item.label}
                                    placeholder={item.placeholder}
                                    cb={cb}
                                    operationType={operationType}
                                    disable={item.disabled}
                                    calculatedFieldDependencies={
                                        calculatedFieldDependencies[item.name]
                                    }
                                    getCalculatedFieldValue={
                                        getCalculatedFieldValue
                                    }
                                ></InputTextArea>
                            </SingleInputParent>
                        );
                    } /*else if (item.type == "texteditor") {
                        return (
                            <SingleInputParent key={item.name}>
                                <FormLabel>{item.label}</FormLabel>
                                <TextEditor
                                    value={state[item.name]}
                                    setValue={setters[item.name]}
                                    imageCategory={item.imageCategory}
                                    useItemIdAsImageParent={
                                        item.useItemIdAsImageParent
                                    }
                                    cb={cb}
                                    name={item.name}
                                    operationType={
                                        operationType as "create" | "update"
                                    }
                                ></TextEditor>
                            </SingleInputParent>
                        );
                    } */ else if (item.type == "image") {
                        return (
                            <SingleInputParent key={item.name}>
                                <ModalFileExplorer
                                    value={state[item.name]}
                                    setValue={setters[item.name]}
                                    showImageSet
                                    imageCategory={item.imageCategory}
                                    isOpenModal={item.isOpenModal}
                                    useItemIdAsImageParent={
                                        item.useItemIdAsImageParent
                                    }
                                ></ModalFileExplorer>
                            </SingleInputParent>
                        );
                    } else if (item.type == "file") {
                        return (
                            <SingleInputParent key={item.name}>
                                <DocumentFileInput
                                    value={getNestedValue(state, item.name)}
                                    setValue={setters[item.name]}
                                    label={item.label}
                                    required={item.required}
                                    rootName={item.rootName}
                                    parentId={getNestedValue(
                                        existingValues,
                                        item.parentId,
                                    )}
                                    documentFolder={item.documentFolder}
                                    tenantId={getNestedValue(
                                        existingValues,
                                        item.tenantId,
                                    )}
                                    allowedTypes={item.allowedTypes}
                                    // PDF Extraction props
                                    category={item?.rootName}
                                    fieldConfig={item}
                                />
                            </SingleInputParent>
                        );
                    } else if (item.type == "calculated") {
                        // Extract field values using calculationFields mapping
                        // Example: { basePrice: "priceSnapshot", tax: "taxSnapshot" }
                        const fieldValues: any = {};
                        if (item.calculationFields) {
                            Object.entries(item.calculationFields).forEach(
                                ([paramName, fieldName]: [string, any]) => {
                                    // paramName: "basePrice", "tax", "discount", etc.
                                    // fieldName: actual field name in form state
                                    fieldValues[paramName] = getNestedValue(
                                        state,
                                        fieldName,
                                    );
                                },
                            );
                        }

                        return (
                            <SingleInputParent
                                className="w-full"
                                key={item.name}
                            >
                                <CalculatedNumberInput
                                    value={getNestedValue(state, item.name)}
                                    setValue={setters[item.name]}
                                    name={item.name}
                                    label={item.label}
                                    calculation={item.calculation}
                                    fieldValues={fieldValues}
                                    disabled={item.disabled ?? true}
                                />
                            </SingleInputParent>
                        );
                    } else if (item.type == "hidden") {
                        return (
                            <input
                                key={item.name}
                                type="hidden"
                                name={item.name}
                                value={getNestedValue(state, item.name) || ""}
                            />
                        );
                    }
                })}
            </div>
            {!disabled && operationType !== "update" && (
                <SolidButton
                    className="mt-6"
                    onClick={() => {
                        submitForm();
                    }}
                    isLoading={isLoading}
                >
                    {btnText}
                </SolidButton>
            )}
        </div>
    );
}

export { BasicForm };
