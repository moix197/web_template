import { Label, Radio } from "flowbite-react";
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
                        <div className="flex row gap-6 px-4 py-2">
                            {options.map((item: any, index: number) => {
                                return (
                                    <div
                                        key={`${item.name}_radio_option_${index}`}
                                        className="flex items-center"
                                    >
                                        <Radio
                                            color="blue"
                                            id={`input_radio_${item.name}`}
                                            name={name}
                                            value={item.name}
                                            checked={value === item.value}
                                            onChange={() => {
                                                //value.value = item.value;
                                                //value.value = item.value;
                                                setValue(value);
                                            }}
                                            disabled={disabled}
                                            className={`${
                                                !disabled && "cursor:pointer"
                                            } `}
                                        />
                                        <Label
                                            className={`text-secondary ml-2 uppercase ${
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
                        </div>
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
                                                    cb={cb}
                                                    //disable={disabled}
                                                ></InputText>
                                            </div>
                                        );
                                    })
                            )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default RadioButton;
