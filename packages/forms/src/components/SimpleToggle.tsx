import { useEffect, useId, useState } from "react";
import { delay, LoadingCont, Switch } from "@moix197/base-ui";
import { TrueFalseWithIcons } from "@moix197/base-ui";
import type { DataRecord } from "@moix197/helpers";

/** What a toggle callback reports back (`err` marks a failed save). */
type ToggleResult = { err?: boolean } | null | undefined | void;

/**
 * Called with `{ [keyToToggle]: value }`, or with `(name, value)` when no
 * `keyToToggle` is set. Method-style so callbacks typed for one call shape
 * stay assignable (same approach as `@moix197/validation` validators).
 */
type ToggleCallback = {
    bivarianceHack(
        newItem: DataRecord | string,
        other?: boolean,
    ): Promise<ToggleResult>;
}["bivarianceHack"];

interface SimpleToggleProps {
    label?: readonly string[];
    value?: unknown;
    name?: string;
    keyToToggle?: string;
    valueToUpdate?: unknown;
    cb?: ToggleCallback;
    /** Shows the state without letting the reader change it. */
    disabled?: boolean;
}

function SimpleToggle({
    label = ["active", "inactive"],
    value = false,
    name = "",
    keyToToggle,
    valueToUpdate,
    cb,
    disabled = false,
}: SimpleToggleProps) {
    const [status, setStatus] = useState(false);
    const textId = useId();
    const [isLoading, setIsLoading] = useState(false);
    useEffect(() => {
        setStatus(Boolean(value));
    }, [value]);

    async function fireToggleAction(givenValue: boolean) {
        setIsLoading(true);
        if (isLoading) return;
        let tempObj = {};
        const result = await executeCb(givenValue);
        if (!result?.err) {
            setStatus(givenValue);
        }
        setIsLoading(false);
    }

    async function executeCb(val: boolean) {
        if (!keyToToggle) {
            return cb && (await cb(name, val));
        } else {
            const newValue: DataRecord = {};
            newValue[keyToToggle] = val;
            return cb && (await cb(newValue));
        }
    }

    return (
        <div className="flex justify-between w-full">
            <div className="flex">
                <div className="mr-2">
                    <TrueFalseWithIcons value={status}></TrueFalseWithIcons>
                </div>
                {name ? (
                    <div id={textId} className="mr-4 uppercase font-bold">
                        <div>{name}</div>
                    </div>
                ) : (
                    <div id={textId} className="uppercase font-bold">
                        {status ? label[0] : label[1]}
                    </div>
                )}
            </div>
            <div className="flex">
                <div className="mr-2">
                    <LoadingCont
                        isLoading={isLoading}
                        size={"xs"}
                    ></LoadingCont>
                </div>
                <Switch
                    aria-labelledby={textId}
                    checked={status}
                    disabled={disabled || isLoading}
                    onCheckedChange={(checked) => {
                        fireToggleAction(checked);
                    }}
                />
            </div>
        </div>
    );
}

export { SimpleToggle };
