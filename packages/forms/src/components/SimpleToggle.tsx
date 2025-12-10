import { useEffect, useState } from "react";
import { delay, LoadingCont, Switch } from "@moix197/base-ui";
import { TrueFalseWithIcons } from "@moix197/base-ui";

interface SimpleToggleProps {
    label?: string[];
    value?: boolean;
    name?: string;
    keyToToggle?: string;
    valueToUpdate?: any;
    cb?: (newItem: any, other?: any) => Promise<any>;
}

function SimpleToggle({
    label = ["active", "inactive"],
    value = false,
    name = "",
    keyToToggle,
    valueToUpdate,
    cb,
}: SimpleToggleProps) {
    const [status, setStatus] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    useEffect(() => {
        setStatus(value);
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

    async function executeCb(val: any) {
        if (!keyToToggle) {
            return cb && (await cb(name, val));
        } else {
            let newValue: any = {};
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
                    <div className="mr-4 uppercase font-bold">
                        <div>{name}</div>
                    </div>
                ) : (
                    <div className="uppercase font-bold">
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
                    checked={status}
                    disabled={isLoading}
                    onCheckedChange={(checked) => {
                        fireToggleAction(checked);
                    }}
                />
            </div>
        </div>
    );
}

export { SimpleToggle };
