import { useEffect, useState } from "react";
import InputText from "./InputText";
import { IoCloseCircle } from "@react-icons/all-files/io5/IoCloseCircle";
import InputSelect from "./InputSelect";
import FormLabel from "./FormLabel";
import type { FormSetter, ResolvedFieldDefOfType } from "../types";

type MultiValueFieldProps = ResolvedFieldDefOfType<"multiValue">;

interface InputMultiValueProps {
    /** The entered values (an array once the form holds data; empty text before). */
    value: unknown;
    setValue: FormSetter;
    label?: string;
    placeholder?: string;
    validation?: string;
    options?: MultiValueFieldProps["options"];
    getOptions?: string;
    multiValueValidation?: string;
}

function InputMultiValue({
    value,
    setValue,
    label,
    placeholder,
    validation,
    options = [],
    getOptions = "",
    multiValueValidation,
}: InputMultiValueProps) {
    const values: unknown[] = Array.isArray(value) ? value : [];
    const [inpuTextValue, setInputTextValue] = useState("");
    const [optionsData, setOptionsData] = useState<unknown>(null);

    useEffect(() => {
        fetchOptionsData();
    }, []);

    const fetchOptionsData = async () => {
        const res = await fetch(`/api/getData?category=${getOptions}`);
        const apiData: unknown = await res.json();
        setOptionsData(apiData);
    };

    function removeFromValues(address: unknown) {
        const indexToRemove = values.findIndex((item) => item === address);

        if (indexToRemove !== -1) {
            const clonedAry = [...values];
            clonedAry.splice(indexToRemove, 1);
            setValue(clonedAry);
        }
    }

    return (
        <div>
            {label && <FormLabel>{label}</FormLabel>}
            {values.length > 0 && (
                <div className="flex gap-2 flex-wrap mb-2">
                    {values.map((item) => {
                        return (
                            <div
                                key={`${String(item)}_admin_wallet`}
                                className=" uppercase tracking-wide bg-gray-600 rounded-xl px-2 transition-transform duration-100 hover:bg-primary hover:scale-95"
                                onClick={() => {
                                    removeFromValues(item);
                                }}
                            >
                                <div className="p-2 bg-fourth rounded-full flex items-center cursor-pointer hover:opacity-50">
                                    <span className="!text-xs tracking-wider text-fourth ">
                                        {String(item)}
                                    </span>
                                    <IoCloseCircle className="w-6 h-6 text-red-400"></IoCloseCircle>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            <InputText
                name=""
                value={inpuTextValue}
                setValue={setInputTextValue}
                placeholder={placeholder}
                validation={validation}
                multiValueValidation={multiValueValidation}
                multiValue={Array.isArray(value) ? value : null}
                setMultiValue={setValue}
                isMultiValue={true}
            ></InputText>
            {/*options && typeof options == "string" ? (
				<InputText
					value={inpuTextValue}
					setValue={setInputTextValue}
					placeholder={placeholder}
					validation={validation}
					multiValue={value}
					setMultiValue={setValue}
					isMultiValue={true}
				></InputText>
			) : (
				<InputSelect
					value={inpuTextValue}
					setValue={setInputTextValue}
					placeholder={placeholder}
					multiValue={value}
					setMultiValue={setValue}
					isMultiValue={true}
					options={options}
					keyToUseAsValue="name"
				></InputSelect>
			)*/}
        </div>
    );
}

export default InputMultiValue;
