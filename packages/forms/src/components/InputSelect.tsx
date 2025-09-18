import { Select } from "flowbite-react";
import FormLabel from "./FormLabel";
import { useEffect, useState } from "react";
import { useDashboardData } from "@moix197/dashboard";
import { LoadingCont } from "@moix197/base-ui";

//prettier-ignore
const theme = {
	"base": "flex cursor-pointer",
	"addon": "inline-flex items-center rounded-l-md border border-r-0 border-gray-300 bg-gray-200 px-3 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-600 dark:text-gray-400",
	"field": {
	  "select": {
		"colors": {
		  "custom": "border-gray-500 !bg-primary text-secondary focus:border-cyan-500 focus:ring-cyan-500 dark:border-gray-600 dark:bg-gray-700 dark:text-secondary dark:placeholder-gray-400 dark:focus:border-cyan-500 dark:focus:ring-cyan-500",
		  "gray": "border-gray-300 bg-gray-50 text-gray-900 focus:border-cyan-500 focus:ring-cyan-500 dark:border-gray-600 dark:bg-gray-700 dark:text-secondary dark:placeholder-gray-400 dark:focus:border-cyan-500 dark:focus:ring-cyan-500",
		  "info": "border-cyan-500 bg-cyan-50 text-cyan-900 placeholder-cyan-700 focus:border-cyan-500 focus:ring-cyan-500 dark:border-cyan-400 dark:bg-cyan-100 dark:focus:border-cyan-500 dark:focus:ring-cyan-500",
		  "failure": "border-red-500 bg-red-50 text-red-900 placeholder-red-700 focus:border-red-500 focus:ring-red-500 dark:border-red-400 dark:bg-red-100 dark:focus:border-red-500 dark:focus:ring-red-500",
		  "warning": "border-yellow-500 bg-yellow-50 text-yellow-900 placeholder-yellow-700 focus:border-yellow-500 focus:ring-yellow-500 dark:border-yellow-400 dark:bg-yellow-100 dark:focus:border-yellow-500 dark:focus:ring-yellow-500",
		  "success": "border-green-500 bg-green-50 text-green-900 placeholder-green-700 focus:border-green-500 focus:ring-green-500 dark:border-green-400 dark:bg-green-100 dark:focus:border-green-500 dark:focus:ring-green-500"
		},
		
	  }
	}
  }

interface InputSelectProps {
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
    setExtraValueFromOptions?: any;
    setters?: any;
    cb?: any;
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
}: InputSelectProps) {
    const [optionsToUse, setOptionsToUse] = useState<any[]>([]);
    const [latestValue, setLatestValue] = useState(value);
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => {
        if (Object.prototype.toString.call(options) === "[object Array]") {
            setOptionsToUse(options);
        }
    }, []);

    async function update(newValue, labelValue) {
        if (latestValue == newValue || operationType !== "update") return;
        setIsLoading(true);
        const tempObj = {};
        tempObj[name] = newValue;

        if (setExtraValueFromOptions) {
            for (const item of setExtraValueFromOptions) {
                tempObj[item?.key] = labelValue;
            }
        }

        const response = await cb(tempObj);
        setIsLoading(false);
        if (!response.err) {
            setLatestValue(newValue);
        }
    }

    function setValueForExtraOptions(value) {
        //we can expand this by adding data attributes with diffent values but we have no time now, so just using the label value at this point.
        for (const item of setExtraValueFromOptions) {
            setters[item?.key](value);
        }
    }

    //TODO PASS THE OPTIONS FROM THE MAIN APP PARENT DONE TO USE
    //DOING THIS BECAUSE IS QUICK AND THERE'S OTHER STUFF TO
    //PRIORITIZE NOW
    useDashboardData(options, setOptionsToUse);

    return (
        <div className="mb-1">
            {label && (
                <div>
                    <FormLabel>{label}</FormLabel>
                </div>
            )}
            <div className="flex relative ">
                <LoadingCont
                    isLoading={isLoading}
                    className="absolute top-[2px] left-[2px] w-[calc(100%-4px)] h-[calc(100%-4px)] z-10 flex justify-center items-center bg-primary"
                ></LoadingCont>
                <Select
                    className="w-full text-secondary uppercase "
                    theme={theme}
                    value={value}
                    color="custom"
                    onChange={(e) => {
                        if (isMultiValue) {
                            const itemExists = multiValue.findIndex(
                                (item: any) => item === e.target.value
                            );
                            if (itemExists !== -1) {
                                //handleError({ message: "That address is already an admin" });
                                return;
                            }

                            let valAry = multiValue;
                            valAry.push(e.target.value);
                            setMultiValue && setMultiValue(valAry);
                            return;
                        }

                        if (operationType !== "update") {
                            setValueForExtraOptions(
                                e.target.selectedOptions[0].innerHTML
                            );
                        }
                        setValue(e.target.value);
                        update(
                            e.target.value,
                            e.target.selectedOptions[0].innerHTML
                        );
                    }}
                    disabled={disable}
                >
                    <option
                        value="default"
                        className="!bg-gray-900"
                        disabled
                    ></option>

                    {optionsToUse &&
                        optionsToUse.map((item, index) => {
                            return (
                                <option
                                    onClick={() => alert("oka")}
                                    value={
                                        item[keyToUseAsValue]
                                            ? item[keyToUseAsValue]
                                            : item.value
                                    }
                                    className="!bg-gray-900 uppercase"
                                    key={`${item._id}_${index}`}
                                >
                                    {item[keyToDisplay]}
                                </option>
                            );
                        })}
                </Select>
            </div>
        </div>
    );
}

export default InputSelect;
