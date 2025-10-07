import { Label, Textarea, HelperText } from "flowbite-react";
import { useState } from "react";
import FormLabel from "./FormLabel";
import { LoadingCont } from "@moix197/base-ui";
import { setNestedValue } from "@moix197/helpers";
import { validateAmpleText } from "@moix197/validation";

//prettier-ignore
const theme = {
	"base": "block w-full rounded-lg border text-sm disabled:cursor-text disabled:opacity-100 disabled:text-gray-400",
	"colors": {
	  "custom": "border-gray-500 !bg-primary text-secondary focus:border-cyan-500 focus:ring-cyan-500 dark:border-gray-600 dark:bg-gray-700 dark:text-secondary dark:placeholder-gray-400 dark:focus:border-cyan-500 dark:focus:ring-cyan-500",
	  "gray": "border-gray-300 bg-gray-50 text-gray-900 focus:border-cyan-500 focus:ring-cyan-500 dark:border-gray-600 dark:bg-gray-700 dark:text-secondary dark:placeholder-gray-400 dark:focus:border-cyan-500 dark:focus:ring-cyan-500",
	  "info": "border-cyan-500 bg-cyan-50 text-cyan-900 placeholder-cyan-700 focus:border-cyan-500 focus:ring-cyan-500 dark:border-cyan-400 dark:bg-cyan-100 dark:focus:border-cyan-500 dark:focus:ring-cyan-500",
	  "failure": "border-red-500 bg-red-50 text-red-900 placeholder-red-700 focus:border-red-500 focus:ring-red-500 dark:border-red-400 dark:bg-red-100 dark:focus:border-red-500 dark:focus:ring-red-500",
	  "warning": "border-yellow-500 bg-yellow-50 text-yellow-900 placeholder-yellow-700 focus:border-yellow-500 focus:ring-yellow-500 dark:border-yellow-400 dark:bg-yellow-100 dark:focus:border-yellow-500 dark:focus:ring-yellow-500",
	  "success": "border-green-500 bg-green-50 text-green-900 placeholder-green-700 focus:border-green-500 focus:ring-green-500 dark:border-green-400 dark:bg-green-100 dark:focus:border-green-500 dark:focus:ring-green-500"
	},
	"withShadow": {
	  "on": "shadow-sm dark:shadow-sm-light",
	  "off": ""
	}
  }

interface InputTextAreaProps {
    value: string;
    name: string;
    setValue: (value: string) => void;
    label?: string;
    placeholder?: string;
    operationType?: string;
    cb?: any;
    validation?: any;
    disable?: boolean;
}

function InputTextArea({
    value,
    name,
    setValue,
    label,
    operationType,
    cb,
    placeholder,
    validation,
    disable = false,
}: InputTextAreaProps) {
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);
    const [latestValue, setLatestValue] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);

    function validate(newValue: any, validationValue = validation) {
        if (!validationValue) return false;

        let hasError = validateAmpleText(newValue);

        if (hasError.err) {
            setSuccess(false);
            handleError(hasError);
        }
        return hasError.err;
    }

    async function updateOnMouseLeave() {
        // Only proceed if we have an update operation and the value has actually changed
        if (operationType !== "update" || latestValue === value) return;

        setIsLoading(true);
        const tempObj = {};

        // Use setNestedValue to support both flat and nested field names
        // For example: "event.location.name" becomes { event: { location: { name: "value" } } }
        setNestedValue(tempObj, name, value);

        const response = await cb(tempObj);
        setIsLoading(false);
        if (!response.err) {
            setLatestValue(value);
        }
    }

    async function handleError(errorValue: any) {
        if (error) return;
        setError(errorValue.message);
        setTimeout(() => setError(null), 3000);
    }

    return (
        <div>
            <FormLabel>{label}</FormLabel>
            <div className="flex flex-col relative">
                <div
                    className={`input input-bordered flex items-center gap-2 grow ${
                        error ? "!border-red-400" : ""
                    } ${success && "!border-third"}`}
                >
                    <LoadingCont
                        isLoading={isLoading}
                        className="absolute top-[2px] left-[2px] w-[calc(100%-4px)] h-[calc(100%-4px)] z-10 flex justify-center items-center bg-primary"
                    ></LoadingCont>
                    <Textarea
                        theme={theme}
                        color={error ? "failure" : "custom"}
                        className="w-full"
                        disabled={disable}
                        onBlur={(e) => {
                            updateOnMouseLeave();
                            setError("");
                        }}
                        onChange={(e) => {
                            let hasError = validate(e.target.value);
                            if (hasError) return;
                            setValue(e.target.value);
                        }}
                        value={value}
                        placeholder={placeholder}
                    ></Textarea>
                </div>
                {error && (
                    <div className="absolute top-[calc(100%-5px)] left-1/2 -translate-x-1/2 w-full bg-red-900 p-2 z-40 rounded-b-lg pointer-events-none">
                        <HelperText className="text-xs uppercase !color-black">
                            {error}
                        </HelperText>
                    </div>
                )}
            </div>
        </div>
    );
}

export default InputTextArea;
