import { useEffect, useState, useMemo } from "react";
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
import dynamic from "next/dynamic";
import { useNotifications } from "@moix197/notifications";
import { SolidButton } from "@moix197/base-ui";
import React from "react";
import { SimpleToggle } from "./SimpleToggle";

const TextEditor = dynamic(
    () => import("@moix197/text-editor").then((mod) => mod.TextEditor),
    { ssr: false, loading: () => <div>Loading...</div> }
);

const ModalFileExplorer = dynamic(
    () =>
        import("@moix197/file_explorer/client").then(
            (mod) => mod.ModalFileExplorer
        ),
    { ssr: false }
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
}: BasicFormProps) {
    //TODO NOT SETTING LOADING STATE AFTER HITTING SAVE BUTTON EITHER UPDATING OR CREATING NEW ITEM
    const [isLoading, setIsLoading] = useState(false);
    const [validationValues, setValidationValues] = useState({});
    const [formFields, setFormFields] = useState(formValues || []);
    const { showNotification } = useNotifications();

    // Move setters into useMemo
    const setters = useMemo(() => {
        const settersObj: any = {};
        formFields.forEach((item) => {
            settersObj[item.name] = (value: any) =>
                setState((prevState: any) => ({
                    ...prevState,
                    [item.name]: value,
                }));
        });
        return settersObj;
    }, [formFields]);

    const [state, setState] = useState(() => {
        const initialState: any = {};
        formFields.forEach((item) => {
            initialState[item?.name] = item.defaultValue
                ? item.defaultValue
                : "";
        });
        return initialState;
    });

    useEffect(() => {
        setFormFields(formValues || []);
    }, [formValues]);

    useEffect(() => {
        let newTempObj: any = { ...validationValues };
        formFields.forEach((item) => {
            if (item.defaultValue) {
                setters[item.name](item.defaultValue);
            }
            newTempObj[item.name] = item.validation;
        });
        setValidationValues(newTempObj);
    }, [formFields, setters]);

    useEffect(() => {
        for (let key in existingValues) {
            if (setters[key]) {
                setters[key](existingValues[key]);
            }
        }
    }, [existingValues]);

    async function submitForm() {
        if (isLoading) return;
        setIsLoading(true);
        console.log("validationValues", validationValues);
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
            const newValue =
                existingValues[key] ??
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
                        return (
                            <SingleInputParent key={item.name}>
                                <InputText
                                    value={state[item.name]}
                                    name={item.name}
                                    setValue={setters[item.name]}
                                    label={item.label}
                                    placeholder={item.placeholder}
                                    validation={item.validation}
                                    type={item.type}
                                    disable={disabled}
                                    operationType={operationType}
                                    cb={cb}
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
                                    value={state[item.name]}
                                    setValue={setters[item.name]}
                                    name={item.name}
                                    label={item.label}
                                    placeholder={item.placeholder}
                                    disable={disabled}
                                    cb={cb}
                                    operationType={operationType}
                                    dateView={item?.dateView}
                                    minDate={item?.minDate}
                                    maxDate={item?.maxDate}
                                    autoHide={item?.autoHide}
                                    weekStart={item?.weekStart}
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
                        return (
                            <SingleInputParent
                                className="!w-full"
                                key={item.name}
                            >
                                <InputTextArea
                                    value={state[item.name]}
                                    setValue={setters[item.name]}
                                    label={item.label}
                                    placeholder={item.placeholder}
                                    cb={cb}
                                    operationType={operationType}
                                ></InputTextArea>
                            </SingleInputParent>
                        );
                    } else if (item.type == "texteditor") {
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
                                    operationType={operationType}
                                ></TextEditor>
                            </SingleInputParent>
                        );
                    } else if (item.type == "image") {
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
