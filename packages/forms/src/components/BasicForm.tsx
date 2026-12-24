import {
  useEffect,
  useState,
  useMemo,
  useRef,
  useCallback,
  type ComponentProps,
} from "react";
import { TitleXl } from "@moix197/base-ui";
import InputText from "./InputText";
import RadioButton from "./RadioButon";
import Toggle from "./Toggle";
import { isValueEmpty, validateFormAndLaunchActions } from "@moix197/validation";
import InputMultiValue from "./InputMultiValue";
import InputSelect from "./InputSelect";
import InputSelectSearchable from "./InputSelectSearchable";
import InputMultiSelectSearchable from "./InputMultiSelectSearchable";
import InputDate from "./InputDate";
import InputTextArea from "./InputTextArea";
import { readPathDisplayText, readPathFile } from "../formValues";
import SingleInputParent from "./SingleInputParent";
import FormLabel from "./FormLabel";

import dynamic from "next/dynamic";
import { useNotificationActions } from "@moix197/notifications";
import { SolidButton } from "@moix197/base-ui";
import React from "react";
import { SimpleToggle } from "./SimpleToggle";
import {
  setNestedValue,
  getNestedValue,
  readProperty,
  isRecord,
  type DataRecord,
} from "@moix197/helpers";
import { interpolate, uiStrings, useLocale } from "@moix197/i18n";
import type { ValidationRules } from "@moix197/validation";
import type {
  AutoSaveCallback,
  FormExistingValues,
  FormSetters,
  FormsConfigMap,
  ResolvedFieldDef,
} from "../types";
import { CalculatedNumberInput } from "@moix197/base-ui";
import { DocumentFileInput } from "./DocumentFileInput";
import { isReadOnlyChoice, ReadOnlyChoice } from "./ReadOnlyChoice";
import { callFormSetter, getFormSetter } from "../utils";
import type { ExtractionResult } from "@moix197/base-ui";

const ModalFileExplorer = dynamic(
  () =>
    import("@moix197/file_explorer/client").then(
      (mod) => mod.ModalFileExplorer,
    ),
  { ssr: false },
);

interface BasicFormProps {
  formValues: readonly ResolvedFieldDef[] | undefined;
  title?: string;
  btnText?: string;
  existingValues?: FormExistingValues;
  resetFormOnSubmit?: boolean;
  cb?: AutoSaveCallback;
  disabled?: boolean;
  importantText?: string;
  operationType: string;
  config?: FormsConfigMap;
  activeTenant?: object | null;
}

/** `Object.keys(value)`, with the direct call's TypeError on `null`. */
function keysOrThrow(value: object | null): string[] {
  if (value === null) {
    throw new TypeError("Cannot convert undefined or null to object");
  }
  return Object.keys(value);
}

/** A state value read as a list; anything that is not an array reads as empty. */
function readStateList(state: DataRecord, name: string): string[] {
  const value = readProperty(state, name);
  return Array.isArray(value) ? value : [];
}

/** A state value read as text; anything that is not a string reads as unset. */
function readStateText(state: DataRecord, name: string): string | undefined {
  const value = readProperty(state, name);
  return typeof value === "string" ? value : undefined;
}

/** `readStateText` for a dotted path ("event.location.name"). */
function readPathText(source: unknown, path: string): string | undefined {
  const value = getNestedValue(source, path);
  return typeof value === "string" ? value : undefined;
}

/** A dotted-path state value read as a number; anything else reads as unset. */
function readPathNumber(source: DataRecord, path: string): number | undefined {
  const value = getNestedValue(source, path);
  return typeof value === "number" ? value : undefined;
}

/** Rules of the fields a save would leave empty. Automatic fields are the server's to check. */
function readEmptiedRules(
  fields: readonly ResolvedFieldDef[],
  rules: ValidationRules,
  data: DataRecord,
): ValidationRules {
  const emptied: ValidationRules = {};
  for (const { name, type, validation } of fields) {
    const rule = rules[name];
    const value = getNestedValue(data, name);
    if (!rule || !validation || type === "hidden" || type === "calculated") continue;
    if (value !== undefined && isValueEmpty(value)) emptied[name] = rule;
  }
  return emptied;
}

/** An `<input value>`: strings and numbers as-is, anything else stringified (as React does). */
function toInputValue(value: unknown): string | number {
  return typeof value === "string" || typeof value === "number"
    ? value
    : String(value);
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
  const [validationValues, setValidationValues] = useState<ValidationRules>({});
  const [formFields, setFormFields] = useState(formValues || []);
  const { showNotification } = useNotificationActions();
  const { locale } = useLocale();

  // Track if data has been loaded in update mode
  // In create mode, no data to wait for, so default to true
  const [hasReceivedData, setHasReceivedData] = useState(
    operationType === "create",
  );

  // Move setters into useMemo
  const setters = useMemo(() => {
    const settersObj: FormSetters = {};
    formFields.forEach((item) => {
      settersObj[item.name] = (value: unknown) =>
        setState((prevState) => {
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
          ([paramName, dependency]) => {
            // An unset optional mapping (currency, quantity) was the "undefined" key before.
            const fieldName = String(dependency);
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

  const [state, setState] = useState<DataRecord>(() => {
    const initialState: DataRecord = {};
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
    const newTempObj: ValidationRules = { ...validationValues };
    formFields.forEach((item) => {
      if (item.defaultValue) {
        const currentValue = getNestedValue(stateRef.current, item.name);
        if (currentValue === undefined || currentValue === "" || currentValue === null) {
          callFormSetter(setters, item.name, item.defaultValue);
        }
      }
      // Build validation map in new format with required flag
      newTempObj[item.name] = {
        // A radio has no rule; "undefined" is how it was reported before.
        validation: String(item.validation),
        required: item.required !== false, // Default to true if undefined
        options: "options" in item ? item.options : undefined,
        type: item.type,
        emptyMessage: item.label
          ? interpolate(uiStrings.forms.fieldRequired[locale], { field: item.label })
          : undefined,
      };
    });
    setValidationValues(newTempObj);
  }, [formFields, setters, locale]);

  useEffect(() => {
    // Mark data as received when existingValues has content in update mode
    if (operationType === "update" && !hasReceivedData) {
      const hasData = keysOrThrow(existingValues).length > 0;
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
          (!existingValues || Object.keys(existingValues).length === 0) &&
          currentValue !== ""
        ) {
          // Only reset if current value is not already empty/default
          const defaultVal = field.defaultValue ? field.defaultValue : "";
          if (currentValue !== defaultVal) {
            setters[key](defaultVal);
          }
        }
      }
    });

    // Update ref after processing
    prevExistingValuesRef.current = existingValues;
  }, [existingValues, setters, formFields, operationType, hasReceivedData]);

  function showValidationError(errorObj: { err: boolean; message: string }) {
    showNotification({ ...errorObj, title: uiStrings.forms.validationError[locale] });
  }

  /** Auto-save of an edited field: refuses an emptied needed field as a submit does. */
  const saveEdit: AutoSaveCallback | undefined = cb && ((data) =>
    validateFormAndLaunchActions({
      state: data,
      validationValues: readEmptiedRules(formFields, validationValues, data),
      successCb: cb,
      errorCb: showValidationError,
    }));
  const inputCb = operationType === "update" ? saveEdit : cb;

  async function submitForm() {
    if (isLoading) return;
    setIsLoading(true);
    const errResult = await validateFormAndLaunchActions({
      state,
      validationValues,
      successCb: cb,
      errorCb: showValidationError,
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
          if (isReadOnlyChoice(item)) {
            return (
              <SingleInputParent key={item.name}>
                <ReadOnlyChoice field={item} record={existingValues} config={config} />
              </SingleInputParent>
            );
          } else if (item.type == "text" || item.type == "number") {
            return (
              <SingleInputParent key={item.name}>
                <InputText
                  value={getNestedValue(state, item.name)}
                  name={item.name}
                  setValue={getFormSetter(setters, item.name)}
                  label={item.label}
                  placeholder={item.placeholder}
                  validation={item.validation}
                  type={item.type}
                  disable={item.disabled}
                  operationType={operationType}
                  cb={inputCb}
                  calculatedFieldDependencies={
                    calculatedFieldDependencies[item.name]
                  }
                  getCalculatedFieldValue={getCalculatedFieldValue}
                  hasReceivedData={hasReceivedData}
                ></InputText>
              </SingleInputParent>
            );
          } else if (item.type == "radio") {
            return (
              <SingleInputParent key={item.name}>
                <RadioButton
                  value={readPathDisplayText(state, item.name)}
                  setValue={getFormSetter(setters, item.name)}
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
                  cb={inputCb}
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
                  cb={inputCb}
                  keyToToggle={item.name}
                  disabled={disabled || item.disabled}
                ></SimpleToggle>
              </SingleInputParent>
            );
          } else if (item.type == "select") {
            return (
              <SingleInputParent key={item.name}>
                <InputSelect
                  value={readPathDisplayText(state, item.name)}
                  setValue={getFormSetter(setters, item.name)}
                  name={item.name}
                  label={item.label}
                  placeholder={item.placeholder}
                  options={item.options}
                  disable={disabled || item.disabled}
                  cb={inputCb}
                  keyToUseAsValue={item?.keyToUseAsValue}
                  keyToDisplay={item?.keyToDisplay}
                  operationType={operationType}
                  setExtraValueFromOptions={item?.setExtraValueFromOptions}
                  setters={setters}
                  calculatedFieldDependencies={
                    calculatedFieldDependencies[item.name]
                  }
                  getCalculatedFieldValue={getCalculatedFieldValue}
                  allowedTransitions={item?.allowedTransitions}
                  hasReceivedData={hasReceivedData}
                ></InputSelect>
              </SingleInputParent>
            );
          } else if (item.type == "searchableSelect") {
            return (
              <SingleInputParent key={item.name}>
                <InputSelectSearchable
                  value={readStateText(state, item.name)}
                  setValue={getFormSetter(setters, item.name)}
                  name={item.name}
                  label={item.label}
                  placeholder={item.placeholder}
                  options={item.options}
                  disable={disabled || item.disabled}
                  cb={inputCb}
                  keyToUseAsValue={item?.keyToUseAsValue}
                  optionsFilter={item?.optionsFilter}
                  keyToDisplay={item?.keyToDisplay}
                  operationType={operationType}
                  setExtraValueFromOptions={item?.setExtraValueFromOptions}
                  setters={setters}
                  allowAddNew={item?.allowAddNew}
                  config={config}
                  activeTenant={activeTenant}
                  calculatedFieldDependencies={
                    calculatedFieldDependencies[item.name]
                  }
                  getCalculatedFieldValue={getCalculatedFieldValue}
                  allowedTransitions={item?.allowedTransitions}
                ></InputSelectSearchable>
              </SingleInputParent>
            );
          } else if (item.type == "multiSearchableSelect") {
            return (
              <SingleInputParent className="w-full" key={item.name}>
                <InputMultiSelectSearchable
                  value={readStateList(state, item.name)}
                  setValue={getFormSetter(setters, item.name)}
                  name={item.name}
                  label={item.label}
                  placeholder={item.placeholder}
                  options={item.options}
                  disable={disabled || item.disabled}
                  cb={inputCb}
                  keyToUseAsValue={item?.keyToUseAsValue}
                  keyToDisplay={item?.keyToDisplay}
                  operationType={operationType}
                  setExtraValueFromOptions={item?.setExtraValueFromOptions}
                  setters={setters}
                  validation={item?.validation}
                  allowedTransitions={item?.allowedTransitions}
                ></InputMultiSelectSearchable>
              </SingleInputParent>
            );
          } else if (item.type == "date") {
            return (
              <SingleInputParent key={item.name}>
                <InputDate
                  value={getNestedValue(state, item.name)}
                  setValue={getFormSetter(setters, item.name)}
                  name={item.name}
                  label={item.label}
                  placeholder={item.placeholder}
                  disable={item.disabled}
                  cb={inputCb}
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
                  getCalculatedFieldValue={getCalculatedFieldValue}
                ></InputDate>
              </SingleInputParent>
            );
          } else if (item.type == "multiValue") {
            return (
              <SingleInputParent className="w-full" key={item.name}>
                <InputMultiValue
                  value={state[item.name]}
                  setValue={getFormSetter(setters, item.name)}
                  label={item.label}
                  placeholder={item.placeholder}
                  validation={item.validation}
                  options={item.options}
                  getOptions={item.getOptions}
                  multiValueValidation={item.multiValueValidation}
                ></InputMultiValue>
              </SingleInputParent>
            );
          } else if (item.type == "textarea") {
            return (
              <SingleInputParent className="!w-full" key={item.name}>
                <InputTextArea
                  value={readPathDisplayText(state, item.name)}
                  name={item.name}
                  setValue={getFormSetter(setters, item.name)}
                  label={item.label}
                  placeholder={item.placeholder}
                  cb={inputCb}
                  operationType={operationType}
                  disable={item.disabled}
                  calculatedFieldDependencies={
                    calculatedFieldDependencies[item.name]
                  }
                  getCalculatedFieldValue={getCalculatedFieldValue}
                  hasReceivedData={hasReceivedData}
                  maxLength={item.maxLength}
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
                                    cb={inputCb}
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
                  value={readStateText(state, item.name)}
                  setValue={getFormSetter(setters, item.name)}
                  showImageSet
                  imageCategory={item.imageCategory}
                  isOpenModal={item.isOpenModal}
                  useItemIdAsImageParent={item.useItemIdAsImageParent}
                ></ModalFileExplorer>
              </SingleInputParent>
            );
          } else if (item.type == "file") {
            return (
              <SingleInputParent key={item.name}>
                <DocumentFileInput
                  value={readPathFile(state, item.name)}
                  setValue={getFormSetter(setters, item.name)}
                  label={item.label}
                  required={item.required}
                  rootName={item.rootName}
                  parentId={readPathText(existingValues, item.parentId)}
                  documentFolder={item.documentFolder}
                  tenantId={readPathText(existingValues, item.tenantId)}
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
            const fieldValues: DataRecord = {};
            if (item.calculationFields) {
              Object.entries(item.calculationFields).forEach(
                ([paramName, fieldName]) => {
                  // paramName: "basePrice", "tax", "discount", etc.
                  // fieldName: actual field name in form state (an unset optional mapping read the "undefined" key)
                  fieldValues[paramName] = getNestedValue(state, String(fieldName));
                },
              );
            }

            return (
              <SingleInputParent className="w-full" key={item.name}>
                <CalculatedNumberInput
                  value={readPathNumber(state, item.name)}
                  setValue={getFormSetter(setters, item.name)}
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
                value={toInputValue(getNestedValue(state, item.name) || "")}
              />
            );
          }
          return null;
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
