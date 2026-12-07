import FormLabel from "./FormLabel";
import { useEffect, useState, useRef } from "react";
import { useDashboardData } from "@moix197/dashboard";
import { uiStrings, useLocale } from "@moix197/i18n";
import {
  LoadingCont,
  SaveStatusIndicator,
  useAutoSave,
  ShadcnSelect,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@moix197/base-ui";
import {
  getNestedValue,
  readProperty,
  setNestedValue,
  filterOptionsByAllowedTransitions,
} from "@moix197/helpers";
import type {
  ConfigKeyValuePath,
  DataRecord,
  StatusTransitionMap,
} from "@moix197/helpers";
import type {
  AutoSaveCallback,
  CalculatedValueGetter,
  FormSetter,
  FormSetters,
  OptionItem,
  SelectOptions,
} from "../types";
import { callFormSetter, toDisplayText } from "../utils";

interface InputSelectProps {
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
  setExtraValueFromOptions?: readonly ConfigKeyValuePath[];
  setters?: FormSetters;
  cb?: AutoSaveCallback;
  calculatedFieldDependencies?: string[];
  getCalculatedFieldValue?: CalculatedValueGetter;
  allowedTransitions?: StatusTransitionMap;
  hasReceivedData?: boolean;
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
  allowedTransitions,
  hasReceivedData,
}: InputSelectProps) {
  const [optionsToUse, setOptionsToUse] = useState<readonly OptionItem[]>([]);
  // Store selected option in ref for customDataBuilder
  const selectedOptionRef = useRef<OptionItem | null>(null);
  const { locale } = useLocale();

  // Auto-save hook with custom data builder for multi-field extraction
  const { saveState, triggerSave, markModified } = useAutoSave({
    name,
    value,
    operationType,
    cb,
    calculatedFieldDependencies,
    getCalculatedFieldValue,
    hasReceivedData,
    customDataBuilder: (newValue, calculatedFields) => {
      const tempObj: DataRecord = {};
      tempObj[name] = newValue;

      // Extract extra values from the selected option
      if (setExtraValueFromOptions && selectedOptionRef.current) {
        for (const item of setExtraValueFromOptions) {
          const valueToSet = item?.value
            ? getNestedValue(selectedOptionRef.current, item.value)
            : readProperty(selectedOptionRef.current, "innerHTML");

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
      setOptionsToUse(
        filterOptionsByAllowedTransitions(options, allowedTransitions, value),
      );
    }
  }, [options, allowedTransitions, value]);

  function setValueForExtraOptions(selectedOption: OptionItem) {
    for (const item of setExtraValueFromOptions) {
      // Extract value from selected option using nested path if specified
      const valueToSet = item?.value
        ? getNestedValue(selectedOption, item.value)
        : readProperty(selectedOption, "innerHTML"); // fallback to label for backward compatibility

      // Use nested setter if available, otherwise use direct setter
      if (item?.key.includes(".")) {
        // For nested paths, we need to handle setter differently
        // This assumes setters can handle nested updates or we create a temporary object
        const tempObj = {};
        setNestedValue(tempObj, item.key, valueToSet);
        // If the form framework expects nested updates, this might need adjustment
        if (setters?.[item?.key]) {
          callFormSetter(setters, item?.key, valueToSet);
        }
      } else {
        callFormSetter(setters, item?.key, valueToSet);
      }
    }
  }

  //TODO PASS THE OPTIONS FROM THE MAIN APP PARENT DONE TO USE
  //DOING THIS BECAUSE IS QUICK AND THERE'S OTHER STUFF TO
  //PRIORITIZE NOW
  useDashboardData(typeof options === "string" ? options : "", setOptionsToUse);

  return (
    <div className="mb-1">
      {label && (
        <div>
          <FormLabel>{label}</FormLabel>
        </div>
      )}
      <div className="flex relative ">
        <LoadingCont
          isLoading={saveState.status === "saving"}
          className="absolute top-[2px] left-[2px] w-[calc(100%-4px)] h-[calc(100%-4px)] z-10 flex justify-center items-center bg-primary dark:bg-fourth"
        ></LoadingCont>
        {/* Save status indicator (modified/saved/error states) */}
        {saveState.status !== "saving" && (
          <SaveStatusIndicator saveState={saveState} />
        )}
        <ShadcnSelect
          value={value}
          onValueChange={(selectedValue) => {
            if (isMultiValue) {
              if (!Array.isArray(multiValue)) {
                throw new TypeError("multiValue must be an array");
              }
              const itemExists = multiValue.findIndex(
                (item: unknown) => item === selectedValue,
              );
              if (itemExists !== -1) {
                //handleError({ message: "That address is already an admin" });
                return;
              }

              const valAry = multiValue;
              valAry.push(selectedValue);
              setMultiValue && setMultiValue(valAry);
              return;
            }

            // Find the selected option object from optionsToUse
            const selectedOption = optionsToUse.find(
              (option) =>
                String(
                  readProperty(option, keyToUseAsValue) ||
                    readProperty(option, "value"),
                ) === selectedValue,
            );

            if (operationType !== "update" && selectedOption) {
              setValueForExtraOptions(selectedOption);
            }

            setValue(selectedValue);

            // Mark as modified on user interaction
            markModified();

            // Store in ref for customDataBuilder (use option object or create fallback)
            selectedOptionRef.current = selectedOption || {
              [keyToDisplay]: selectedValue,
            };

            // Trigger auto-save
            triggerSave(selectedValue);
          }}
          disabled={disable}
        >
          <SelectTrigger className="w-full text-secondary uppercase border-1 border-third-darker ">
            <SelectValue placeholder={uiStrings.selectAnOption[locale] ?? uiStrings.selectAnOption.en} />
          </SelectTrigger>
          <SelectContent>
            {optionsToUse &&
              optionsToUse.map((item, index) => {
                return (
                  <SelectItem
                    value={String(
                      readProperty(item, keyToUseAsValue)
                        ? readProperty(item, keyToUseAsValue)
                        : readProperty(item, "value"),
                    )}
                    key={`${readProperty(item, "_id")}_${index}`}
                    className="uppercase"
                  >
                    {toDisplayText(readProperty(item, keyToDisplay))}
                  </SelectItem>
                );
              })}
          </SelectContent>
        </ShadcnSelect>
      </div>
    </div>
  );
}

export default InputSelect;
