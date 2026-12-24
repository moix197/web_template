import { useContext, useEffect, useState } from "react";
import { getCall, postCall } from "@moix197/base-ui";
import { SolidButton } from "@moix197/base-ui";
import FormDrawer from "@moix197/forms/src/components/FormDrawer";
import { DashboardDataContext } from "@moix197/dashboard/src/providers/DashboardDataContextProvider";
import { LoadingCont } from "@moix197/base-ui";
import {
    notificationFromResponse,
    useNotificationActions,
} from "@moix197/notifications";
import { readPropertyStrict } from "@moix197/helpers";
import { readListValue } from "../utils/apiResponse";
import type { DashboardItem } from "../types/dashboard.types";
import type { DashboardConfigMap, DashboardUpdateForm } from "../types/sections.types";

/** `response.result.value[0]`, read as before: a missing level throws. */
function readFirstRow(response: unknown): DashboardItem | undefined {
    const value = readPropertyStrict(
        readPropertyStrict(response, "result"),
        "value",
    );
    readPropertyStrict(value, "0");
    return readListValue(response)[0];
}

/**
 * `config[category].forms.update` for the drawer, read as before: a missing
 * category config (or its `forms`) throws.
 */
function readUpdateForm(
    config: DashboardConfigMap,
    category: string,
): DashboardUpdateForm | undefined {
    const categoryConfig = config[category];
    if (categoryConfig === undefined || categoryConfig === null) {
        throw new TypeError(`Cannot read properties of ${categoryConfig} (reading 'forms')`);
    }
    const forms = categoryConfig.forms;
    if (forms === undefined || forms === null) {
        throw new TypeError(`Cannot read properties of ${forms} (reading 'update')`);
    }
    return forms.update;
}

interface RelatedItemProps {
    item: Record<string, unknown>;
    category: string;
    btnText?: string;
}

function RelatedItem({ item, category, btnText = "" }: RelatedItemProps) {
    const { showNotification } = useNotificationActions();
    const [isLoading, setIsLoading] = useState(false);
    const [itemDbData, setItemDbData] = useState<DashboardItem>();
    const { config: contextConfig } = useContext(DashboardDataContext);
    const config: DashboardConfigMap = contextConfig;

    useEffect(() => {
        getItemValues();
    }, []);

    async function createRelatedItem() {
        const postItem = { data: item, category };
        const result = await postCall("/api/create", postItem);
        showNotification(notificationFromResponse(result));
    }

    async function getItemValues() {
        setIsLoading(true);
        const response: unknown = await getCall("/api/getData", {
            category,
            data: JSON.stringify(item),
        });
        setItemDbData(readFirstRow(response));
        setIsLoading(false);
    }

    async function update(formItem: object) {
        const postItem = {
            data: formItem,
            category,
            id: readPropertyStrict(itemDbData, "_id"),
        };
        const result = await postCall("/api/update", postItem);
        showNotification(notificationFromResponse(result));
    }

    return (
        <LoadingCont isLoading={isLoading} size="lg">
            {!itemDbData ? (
                <SolidButton
                    onClick={() => {
                        createRelatedItem();
                    }}
                >
                    {btnText ? btnText : "Create"}
                </SolidButton>
            ) : (
                <FormDrawer
                    triggerBtnText={"Manage"}
                    item={itemDbData}
                    cb={async (item) => {
                        await update(item);
                    }}
                    updateValues={readUpdateForm(config, category)}
                    title={category}
                ></FormDrawer>
            )}
        </LoadingCont>
    );
}

export { RelatedItem };
