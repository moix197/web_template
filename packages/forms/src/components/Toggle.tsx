"use client";

import { Switch } from "@moix197/base-ui";
import InputText from "./InputText";
import { uiStrings, useLocale } from "@moix197/i18n";
import type { DataRecord } from "@moix197/helpers";
import type { ChildInputFieldDef, FormSetter } from "../types";

interface ToggleValue extends DataRecord {
    value?: boolean;
}

interface ToggleChildren {
    launchValue: unknown;
    values: readonly ChildInputFieldDef[];
}

interface ToggleProps {
    value: ToggleValue;
    setValue: FormSetter;
    label: string;
    children?: ToggleChildren | null;
    disable?: boolean;
    toolTipData?: string;
}
function Toggle({
    value,
    setValue,
    label,
    children = null,
    disable = false,
    toolTipData = "",
}: ToggleProps) {
    const { locale } = useLocale();
    return (
        <div>
            <div className="label uppercase">
                <span className="label-text text-secondary">{label}</span>
            </div>
            <div className="flex">
                <div className="grow justify-center border border-gray-700 p-2 rounded-lg mb-6">
                    <div className="form-control">
                        <label className="cursor-pointer label">
                            <span className="label-text">
                                {value?.value ? (
                                    <span className="text-third">{uiStrings.status.active[locale]}</span>
                                ) : (
                                    <span className="text-red-400">
                                        {uiStrings.status.deactivated[locale]}
                                    </span>
                                )}
                            </span>
                            <Switch
                                checked={value?.value}
                                disabled={disable}
                                onCheckedChange={(checked) => {
                                    value.value = checked;
                                    setValue(value);
                                }}
                            />
                        </label>
                    </div>
                    {children?.launchValue == value?.value &&
                        children?.values.map((childItem) => {
                            return (
                                <InputText
                                    key={`${childItem.name}_child_val`}
                                    name={childItem.name}
                                    value={value}
                                    setValue={setValue}
                                    label={childItem.label}
                                    placeholder={childItem.placeholder}
                                    validation={childItem.validation}
                                    type={childItem.type}
                                    childName={childItem.name}
                                    isChild={true}
                                    toolTipData={childItem.toolTipData}
                                ></InputText>
                            );
                        })}
                </div>
            </div>
        </div>
    );
}

export default Toggle;
