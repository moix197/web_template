const tasks = {
    data: {
        name: "projects",
        singularName: { en: "Project", es: "Proyecto" },
        pluralName: { en: "Projects", es: "Proyectos" },
    },
    itemsTable: {
        values: [
            { key: "title", label: { en: "Title", es: "Título" }, value: "title" },
            { key: "clientDisplay.name", label: { en: "Client", es: "Cliente" }, value: "clientDisplay.name" },
            { key: "stage", label: { en: "Stage", es: "Etapa" }, value: "stage" },
            { key: "status", label: { en: "Status", es: "Estado" }, value: "status" },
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
