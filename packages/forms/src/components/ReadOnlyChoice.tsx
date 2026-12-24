import { useState } from "react";
import { getNestedValue, readProperty } from "@moix197/helpers";
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import { useDashboardData } from "@moix197/dashboard";
import { uiStrings, useLocale } from "@moix197/i18n";
import InputText from "./InputText";
import type { FormExistingValues, FormsConfigMap, OptionItem, SelectOptions } from "../types";

/** A choice as the server sends it to somebody who may only read it: a text field that kept its `options`. */
interface ReadOnlyChoiceField {
    readonly name: string;
    readonly label?: string;
    readonly options: SelectOptions;
    readonly keyToUseAsValue?: string;
    readonly keyToDisplay?: string;
}

interface ReadOnlyChoiceProps {
    field: unknown;
    /** The record of the form. The name kept with it (`customerDisplay.name` for `customer`) comes first. */
    record: FormExistingValues;
    config?: FormsConfigMap;
}

export function isReadOnlyChoice(field: unknown): field is ReadOnlyChoiceField {
    const options = readProperty(field, "options");
    return readProperty(field, "readOnly") === true && (typeof options === "string" || Array.isArray(options));
}

function findName(rows: readonly OptionItem[], value: unknown, { keyToUseAsValue = "_id", keyToDisplay = "name" }: ReadOnlyChoiceField): unknown {
    const chosen = rows.find((row) => readProperty(row, keyToUseAsValue) === value || readProperty(row, "value") === value);
    return getNestedValue(chosen, keyToDisplay) ?? readProperty(chosen, "name");
}

/** What was chosen, by its name. Never the id of a record this person may not see. */
export function ReadOnlyChoice({ field, record, config }: ReadOnlyChoiceProps) {
    const { locale } = useLocale();
    const [rows, setRows] = useState<readonly OptionItem[] | null>(null);
    if (!isReadOnlyChoice(field)) throw new TypeError("Expected a read-only choice");

    const { name, options } = field;
    const value = getNestedValue(record, name);
    const keptName = getNestedValue(record, `${name}Display.name`);
    const category = typeof options === "string" ? options : "";
    const values: readonly unknown[] = Array.isArray(value) ? value : [value];
    // Asking for a list this person may not read would only be refused
    const needsList = values.some(isObjectIdString) && !keptName && config?.[category]?.perm?.[category]?.read === true;
    useDashboardData(needsList ? category : "", setRows);

    function readText(chosen: unknown): unknown {
        if (chosen === undefined || chosen === null || chosen === "") return "";
        const known = findName(typeof options === "string" ? (rows ?? []) : options, chosen, field as ReadOnlyChoiceField);
        if (known) return known;
        if (!isObjectIdString(chosen)) return chosen;
        return needsList && rows === null ? "" : uiStrings.forms.notVisibleToYou[locale];
    }
    // Several of a multiple choice that are not visible say so once.
    const listTexts = () => (Array.isArray(value) ? [...new Set(values.map(readText))].filter(Boolean).join(", ") : readText(value));

    return <InputText name={name} label={field.label} value={(values[0] && keptName) || listTexts()} setValue={() => undefined} disable />;
}
