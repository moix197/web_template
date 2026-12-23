import { Label, RadioGroup, RadioGroupItem } from "@moix197/base-ui";
import InputText from "./InputText";
import { readProperty, writeOnlyFlagsKey, type DataRecord } from "@moix197/helpers";
import { uiStrings, useLocale } from "@moix197/i18n";
import { getFormSetter } from "../utils";
import type {
    AutoSaveCallback,
    FormExistingValues,
    ChildInputFieldDef,
    FormSetter,
    FormSetters,
    ResolvedFieldDefOfType,
} from "../types";

type RadioFieldProps = ResolvedFieldDefOfType<"radio">;

interface RadioChildGroup {
    readonly launchValue: string;
    readonly values: readonly ChildInputFieldDef[];
}

interface RadioButtonProps {
    value: string | undefined;
    setValue: FormSetter;
    label: string | undefined;
    name: string;
    options: RadioFieldProps["options"];
    children?: readonly RadioChildGroup[];
    disabled?: boolean;
    toolTipData?: string;
    operationType?: string;
    setters: FormSetters;
    state: DataRecord;
    hasReceivedData: boolean;
    existingValues?: FormExistingValues;
    cb?: AutoSaveCallback;
}

/** Reads the display name and stored value of one radio option (bare strings carry neither). */
function readRadioOption(option: RadioFieldProps["options"][number]): {
    name: string | undefined;
    value: string;
} {
    if (typeof option === "string") return { name: undefined, value: "" };
    return { name: option.name, value: String(option.value) };
}

/** A write-only sub-value the server holds but never sends (see `writeOnlyFlagsKey`). */
function isStored(row: FormExistingValues | undefined, parentKey: string, name: string): boolean {
    return readProperty(readProperty(row, writeOnlyFlagsKey(parentKey)), name) === true;
}

function RadioButton({
    value,
    setValue,
    label,
    name,
    options,
    children = [],
    disabled = false,
    operationType,
    setters,
    state,
    existingValues,
    hasReceivedData = false,
    toolTipData = "",
    cb,
}: RadioButtonProps) {
    const { locale } = useLocale();
    return (
        <div>
            <div className="text-secondary">
                <div className="label uppercase">
                    <span className="label-text text-secondary">{label}</span>
                </div>
                <div className="flex">
                    <div className=" grow justify-center  p-2 rounded-lg mb-4">
                        <RadioGroup
                            value={value}
                            onValueChange={(newValue) => setValue(newValue)}
                            disabled={disabled}
                            className="flex row gap-6 px-4 py-2"
                        >
                            {options.map((option, index) => {
                                const item = readRadioOption(option);
                                return (
                                    <div
                                        key={`${item.name}_radio_option_${index}`}
                                        className="flex items-center gap-3"
                                    >
                                        <RadioGroupItem
                                            value={item.value}
                                            id={`input_radio_${item.name}_${index}`}
                                        />
                                        <Label
                                            htmlFor={`input_radio_${item.name}_${index}`}
                                            className={`text-secondary uppercase ${
                                                value !== item.value &&
                                                disabled &&
                                                "opacity-50"
                                            }`}
                                        >
                                            {item.name}
                                        </Label>
                                    </div>
                                );
                            })}
                        </RadioGroup>
                        {children?.length > 0 &&
                            children?.map(
                                (item) =>
                                    item?.launchValue == value &&
                                    item?.values.map((childItem) => {
                                        // parentName is optional in the shared type; an unset one was the "undefined" key.
                                        const parentKey = String(
                                            childItem.parentName,
                                        );
                                        return (
                                            <div
                                                key={`${childItem.name}_child_val`}
                                                className="mb-6 mt-4 last:mb-0"
                                            >
                                                <InputText
                                                    value={state[parentKey]}
                                                    setValue={getFormSetter(setters, parentKey)}
                                                    name={parentKey}
                                                    label={childItem.label}
                                                    placeholder={
                                                        isStored(existingValues, parentKey, childItem.name)
                                                            ? uiStrings.forms.savedTypeToReplace[locale]
                                                            : childItem.placeholder
                                                    }
                                                    validation={
                                                        childItem.validation
                                                    }
                                                    type={childItem.type}
                                                    childName={childItem.name}
                                                    operationType={
                                                        operationType
                                                    }
                                                    isChild={true}
                                                    hasReceivedData={
                                                        hasReceivedData
                                                    }
                                                    cb={cb}
                                                    //disable={disabled}
                                                ></InputText>
                                            </div>
                                        );
                                    }),
                            )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default RadioButton;
