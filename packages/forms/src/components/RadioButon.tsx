import { Label, RadioGroup, RadioGroupItem } from "@moix197/base-ui";
import InputText from "./InputText";
import { useEffect } from "react";

interface RadioButtonProps {
    value: any;
    setValue: (value: any) => void;
    label: string;
    name: string;
    options: any[];
    children?: any[];
    disabled?: boolean;
    toolTipData?: string;
    operationType?: string;
    setters?: any;
    state?: any;
    hasReceivedData: boolean;
    existingValues?: any;
    cb?: any;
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
                            {options.map((item: any, index: number) => {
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
                                (item: any) =>
                                    item?.launchValue == value &&
                                    item?.values.map((childItem: any) => {
                                        return (
                                            <div
                                                key={`${childItem.name}_child_val`}
                                                className="mb-6 mt-4 last:mb-0"
                                            >
                                                <InputText
                                                    value={
                                                        state[
                                                            childItem.parentName
                                                        ]
                                                    }
                                                    setValue={
                                                        setters[
                                                            childItem.parentName
                                                        ]
                                                    }
                                                    name={childItem.parentName}
                                                    label={childItem.label}
                                                    placeholder={
                                                        childItem.placeholder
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
