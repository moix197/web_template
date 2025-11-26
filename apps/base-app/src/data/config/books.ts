import { GiWhiteBook } from "@react-icons/all-files/gi/GiWhiteBook";

const books = {
    data: {
        name: "books",
        singularName: "book",
        pluralName: "books",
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
            { key: "name", value: "name" },
            { key: "client", value: "contactDisplay" },
            { key: "Status", value: "status", type: "badge" },
            { key: "Asignee", value: "ownerDisplay", className: "!col-span-3" },
            {
                key: "Live",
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
                    label: "Book Name",
                    placeholder: "Enter the book name here",
                    type: "text",
                    validation: "letters",
                },
                {
                    name: "plan",
                    label: "Plan",
                    type: "searchableSelect",
                    validation: "text",
                    options: "plans",
                },
                {
                    name: "customers",
                    label: "Customer",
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
                    sectionTitle: "Pages",
                    sectionTitleSingular: "Page",
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [
                            {
                                key: "Page #",
                                type: "indexValueName",
                                value: "",
                                className: "sm:justify-center !col-span-1",
                            },
                            {
                                key: "title",
                                value: "title",
                                className: "!col-span-3",
                            },
                            {
                                key: "type",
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
                            label: "Page Title",
                            placeholder: "Add a title here",
                            type: "text",
                            validation: "textAllowEmptyString",
                        },
                        {
                            name: "type",
                            label: "Page type",
                            defaultValue: "page",
                            type: "select",
                            validation: "text",
                            options: [
                                { value: "page", name: "Page" },
                                { value: "front", name: "Front Cover" },
                                {
                                    value: "frontInner",
                                    name: "Front Inner Cover",
                                },
                                { value: "back", name: "Back Cover" },
                            ],
                        },
                        {
                            name: "content",
                            label: "Page Content",
                            type: "texteditor",
                            validation: "title",
                            imageCategory: "books",
                            useItemIdAsImageParent: true,
                        },
                    ],
                },
                {
                    name: "participants",
                    sectionTitle: "Collaborators",
                    sectionTitleSingular: "Collaborator",
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [
                            {
                                key: "user",
                                value: "displayName",
                                className: "!col-span-3",
                            },
                            {
                                key: "role",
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
                            label: "user",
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
                            label: "collaborator role",
                            defaultValue: "viewer",
                            type: "select",
                            validation: "text",
                            options: [
                                { value: "viewer", name: "viewer" },
                                { value: "lead", name: "Lead Editor" },
                                { value: "editor", name: "editor" },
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
                {
                    name: "owner",
                    label: "Asignee status",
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
                    label: "Book Name",
                    placeholder: "Enter the book name here",
                    type: "text",
                    validation: "letters",
                },
                {
                    name: "status",
                    label: "Book status",
                    type: "searchableSelect",
                    validation: "text",
                    options: [
                        { value: "on hold", name: "On Hold" },
                        { value: "paused", name: "Paused" },
                        { value: "preparation", name: "Preparation" },
                        { value: "review", name: "Review" },
                        {
                            value: "wating for client assets",
                            name: "Wating For Client Assets",
                        },
                        { value: "ready to build", name: "ready to build" },
                        { value: "building", name: "building" },
                        { value: "qa", name: "qa" },
                        { value: "client review", name: "client review" },
                        {
                            value: "done",
                            name: "done",
                        },
                    ],
                },
                {
                    name: "plan",
                    label: "Plan",
                    type: "select",
                    validation: "text",
                    keyToUseAsValue: "_id",
                    keyToDisplay: "code",
                    options: "plans",
                },
            ],
        },
    },
};

export default books;
