import { GiWhiteBook } from "@react-icons/all-files/gi/GiWhiteBook";
import { defineCategoryConfig } from "@moix197/helpers";

const books = defineCategoryConfig({
    data: {
        name: "books",
        singularName: { en: "Book", es: "Libro" },
        pluralName: { en: "Books", es: "Libros" },
        menuPosition: 1,
        icon: GiWhiteBook,
    },
    /*access: {
        system: {
            create: ["owner"],
            read: ["owner"],
            update: ["owner"],
            delete: ["owner", "admin"],
        },
        tenant: {
            create: ["owner"],
            read: ["owner"],
            update: ["owner"],
            delete: ["owner", "admin"],
        },
    },*/
    itemsTable: {
        //values: ["name", "isActive"],
        values: [
            { key: "name", label: { en: "Name", es: "Nombre" }, value: "name" },
            { key: "client", label: { en: "Client", es: "Cliente" }, value: "contactDisplay" },
            { key: "Status", label: { en: "Status", es: "Estado" }, value: "status", type: "badge" },
            { key: "Asignee", label: { en: "Assignee", es: "Asignado" }, value: "ownerDisplay", className: "!col-span-3" },
            {
                key: "Live",
                label: { en: "Live", es: "En Vivo" },
                type: "isActive",
                value: "isActive",
                className: "sm:justify-center sm:!col-span-1",
            },
        ],
        indexValueName: "",
    },
    beforeNew: [
        {
            type: "addValue",
            userValues: {
                createdBy: "userTenant._id",
                createdByDisplay: "account",
                owner: "userTenant._id",
                ownerDisplay: "account",
            },
            staticValues: {
                visibility: "private",
                status: "preparation",
            },
            fromDbValues: [
                {
                    name: "plans",
                    dynamicData: [
                        {
                            key: "_id",
                            value: "plan",
                        },
                    ],
                    valuesToUse: [
                        {
                            key: "priceCents",
                            value: "price",
                        },
                        {
                            key: "currency",
                            value: "currency",
                        },
                        {
                            key: "billingInterval",
                            value: "interval",
                        },
                    ],
                },
            ],
        },
    ],
    forms: {
        read: {
            values: [
                { name: "name" },
                { name: "ownerDisplay" },
                { name: "owner" },
                { name: "status" },
                { name: "pages" },
                { name: "userTenants" },
                { name: "plan" },
                { name: "participants" },
                { name: "isActive" },
                { name: "contact" },
                { name: "contactDisplay" },
            ],
        },
        defaultValues: {
            isActive: false,
        },
        create: {
            values: [
                {
                    name: "name",
                    label: { en: "Book Name", es: "Nombre del Libro" },
                    placeholder: { en: "Enter the book name here", es: "Ingresa el nombre del libro aquí" },
                    type: "text",
                    validation: "letters",
                },
                {
                    name: "plan",
                    label: { en: "Plan", es: "Plan" },
                    type: "searchableSelect",
                    validation: "text",
                    options: "plans",
                },
                {
                    name: "customers",
                    label: { en: "Customer", es: "Cliente" },
                    type: "searchableSelect",
                    validation: "text",
                    options: "plans",
                },
            ],
        },
        update: {
            //hasSepareteActivationToggle: true,
            related: [
                /*{
						name: "payments",
						relatedValue: "parent_id",
						passedValue: "_id",
					},*/
            ],
            arrayList: [
                {
                    name: "pages",
                    sectionTitle: { en: "Pages", es: "Páginas" },
                    sectionTitleSingular: { en: "Page", es: "Página" },
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [
                            {
                                key: "Page #",
                                label: { en: "Page #", es: "Página #" },
                                type: "indexValueName",
                                value: "",
                                className: "sm:justify-center !col-span-1",
                            },
                            {
                                key: "title",
                                label: { en: "Title", es: "Título" },
                                value: "title",
                                className: "!col-span-3",
                            },
                            {
                                key: "type",
                                label: { en: "Type", es: "Tipo" },
                                value: "type",
                                className: "sm:justify-center",
                            },
                            {
                                key: "quickMenu",
                                type: "quickMenu",
                                className: "sm:justify-center",
                            },
                        ],
                    },
                    /*newItem: {
							title: "My Title",
							type: "page",
							content: "New Page content",
						},*/
                    values: [
                        {
                            name: "title",
                            label: { en: "Page Title", es: "Título de la Página" },
                            placeholder: { en: "Add a title here", es: "Agrega un título aquí" },
                            type: "text",
                            validation: "textAllowEmptyString",
                        },
                        {
                            name: "type",
                            label: { en: "Page Type", es: "Tipo de Página" },
                            defaultValue: "page",
                            type: "select",
                            validation: "text",
                            options: [
                                { value: "page", name: { en: "Page", es: "Página" } },
                                { value: "front", name: { en: "Front Cover", es: "Portada" } },
                                {
                                    value: "frontInner",
                                    name: { en: "Front Inner Cover", es: "Contraportada Interior" },
                                },
                                { value: "back", name: { en: "Back Cover", es: "Contraportada" } },
                            ],
                        },
                        {
                            name: "content",
                            label: { en: "Page Content", es: "Contenido de la Página" },
                            type: "texteditor",
                            validation: "title",
                            imageCategory: "books",
                            useItemIdAsImageParent: true,
                        },
                    ],
                },
                {
                    name: "participants",
                    sectionTitle: { en: "Collaborators", es: "Colaboradores" },
                    sectionTitleSingular: { en: "Collaborator", es: "Colaborador" },
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [
                            {
                                key: "user",
                                label: { en: "User", es: "Usuario" },
                                value: "displayName",
                                className: "!col-span-3",
                            },
                            {
                                key: "role",
                                label: { en: "Role", es: "Rol" },
                                value: "role",
                                className: "justify-center !col-span-1",
                            },
                            {
                                key: "quickMenu",
                                type: "quickMenu",
                                className: "sm:justify-center",
                            },
                        ],
                    },
                    values: [
                        {
                            name: "subjectId",
                            label: { en: "User", es: "Usuario" },
                            type: "searchableSelect",
                            validation: "text",
                            keyToUseAsValue: "_id",
                            keyToDisplay: "displayName",
                            setExtraValueFromOptions: [
                                {
                                    key: "displayName",
                                    value: "displayName",
                                },
                            ],
                            options: "userTenants",
                        },
                        {
                            name: "displayName",
                            type: "setFromExistingField",
                            setFrom: "subjectId",
                            validation: "text",
                        },
                        {
                            name: "role",
                            label: { en: "Collaborator Role", es: "Rol del Colaborador" },
                            defaultValue: "viewer",
                            type: "select",
                            validation: "text",
                            options: [
                                { value: "viewer", name: { en: "Viewer", es: "Espectador" } },
                                { value: "lead", name: { en: "Lead Editor", es: "Editor Principal" } },
                                { value: "editor", name: { en: "Editor", es: "Editor" } },
                            ],
                        },
                    ],
                },
            ],
            values: [
                {
                    name: "isActive",
                    statusLabels: ["active", "inactive"],
                    type: "updateToggle",
                    validation: "boolean",
                },
                {
                    name: "contact",
                    label: { en: "Customer", es: "Cliente" },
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
                {
                    name: "owner",
                    label: { en: "Assignee Status", es: "Estado del Asignado" },
                    type: "searchableSelect",
                    validation: "text",
                    keyToUseAsValue: "_id",
                    keyToDisplay: "displayName",
                    setExtraValueFromOptions: [
                        {
                            key: "ownerDisplay",
                            value: "displayName",
                        },
                    ],
                    options: "userTenants",
                },
                {
                    name: "ownerDisplay",
                    type: "setFromExistingField",
                    setFrom: "owner",
                    validation: "text",
                },
                {
                    name: "name",
                    label: { en: "Book Name", es: "Nombre del Libro" },
                    placeholder: { en: "Enter the book name here", es: "Ingresa el nombre del libro aquí" },
                    type: "text",
                    validation: "letters",
                },
                {
                    name: "status",
                    label: { en: "Book Status", es: "Estado del Libro" },
                    type: "searchableSelect",
                    validation: "text",
                    options: [
                        { value: "on hold", name: { en: "On Hold", es: "En Espera" } },
                        { value: "paused", name: { en: "Paused", es: "Pausado" } },
                        { value: "preparation", name: { en: "Preparation", es: "Preparación" } },
                        { value: "review", name: { en: "Review", es: "Revisión" } },
                        {
                            value: "wating for client assets",
                            name: { en: "Waiting For Client Assets", es: "Esperando Recursos del Cliente" },
                        },
                        { value: "ready to build", name: { en: "Ready to Build", es: "Listo para Construir" } },
                        { value: "building", name: { en: "Building", es: "Construyendo" } },
                        { value: "qa", name: { en: "QA", es: "QA" } },
                        { value: "client review", name: { en: "Client Review", es: "Revisión del Cliente" } },
                        {
                            value: "done",
                            name: { en: "Done", es: "Completado" },
                        },
                    ],
                },
                {
                    name: "plan",
                    label: { en: "Plan", es: "Plan" },
                    type: "select",
                    validation: "text",
                    keyToUseAsValue: "_id",
                    keyToDisplay: "code",
                    options: "plans",
                },
            ],
        },
    },
});

export default books;
