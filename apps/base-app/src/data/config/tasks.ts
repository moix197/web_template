const tasks = {
    data: {
        name: "projects",
        singularName: "Project",
        pluralName: "Projects",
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
        create: {
            values: [
                {
                    name: "",
                    label: "",
                    placeholder: "",
                    type: "",
                    validation: "",
                },
            ],
        },
    },
};

export default tasks;
