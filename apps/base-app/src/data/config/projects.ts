import { FaCamera } from "@react-icons/all-files/fa/FaCamera";
//import { FaLayerGroup } from "@react-icons/all-files/fa/FaLayerGroup";

const projects = {
    data: {
        name: "projects",
        singularName: "Project",
        pluralName: "Projects",
        icon: FaCamera,
        //icon: FaLayerGroup,
    },
    itemsTable: {
        values: [
            { key: "title", value: "title" },
            { key: "clientDisplay.name", value: "clientDisplay.name" },
            { key: "stage", value: "stage" },
            { key: "status", value: "status" },
        ],
    },
    forms: {
        read: {
            values: [
                { name: "title" },
                { name: "clientDisplay" },
                { name: "stage" },
                { name: "status" },
            ],
        },
        new: [
            {
                name: "title",
                label: "Title",
                placeholder: "Enter your title here",
                type: "text",
                validation: "text",
            },
            {
                name: "contact",
                label: "customer",
                type: "searchableSelect",
                validation: "text",
                keyToUseAsValue: "_id",
                keyToDisplay: "email",
                optionsFilter: {
                    key: "roles",
                    value: "customer",
                },
                setExtraValueFromOptions: [
                    {
                        key: "contactDisplay",
                        value: "email",
                    },
                ],
                options: "contacts",
            },
            {
                name: "contactDisplay",
                type: "setFromExistingField",
                setFrom: "contact",
                validation: "text",
            },
        ],
    },
};

export default projects;
