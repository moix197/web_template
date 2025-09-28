"use client";
import { BasicForm } from "@moix197/forms";
import { useParams } from "next/navigation";
import React, { useContext } from "react";
import { postCall, SectionBorder } from "@moix197/base-ui";
import { useNotifications } from "@moix197/notifications";
import { DashboardDataContext } from "@moix197/dashboard";
import { useTenantData } from "@moix197/workspaces";

function Dashboard() {
    const { category } = useParams() as {
        category: string;
    };
    const { showNotification } = useNotifications();
    const { config, attachItemToFrontData } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();

    async function createNew(formItem: object) {
        const postItem = {
            category,
            activeTenant: activeTenant || null,
            data: formItem,
        };
        const result = await postCall("/api/create", postItem);
        showNotification(result);

        if (!result.err) {
            /*attachItemToFrontData(
                category,
                result.value._id,
                formItem,
                result.err
            );*/
        }

        return result;
    }

    return (
        <div>
            {config[category]?.forms && (
                <SectionBorder>
                    <BasicForm
                        operationType="create"
                        formValues={config[category]?.forms["new"]}
                        title={`Create New ${config[category]?.data?.singularName}`}
                        btnText={"Create"}
                        cb={async (item: any) => {
                            return await createNew(item);
                        }}
                        resetFormOnSubmit={true}
                    ></BasicForm>
                </SectionBorder>
            )}
        </div>
    );
}

export default Dashboard;
