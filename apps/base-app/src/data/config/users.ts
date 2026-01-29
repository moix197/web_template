import { FaUsers } from "@react-icons/all-files/fa/FaUsers";

const users = {
    data: {
        name: "users",
        singularName: "user",
        pluralName: "users",
        icon: FaUsers,
        hideFromNav: true,
    },
    access: {
        system: {
            create: ["owner"],
            read: ["owner"],
            update: ["owner"],
            delete: ["owner"],
        },
        tenant: {
            create: ["owner"],
            read: ["owner"],
            update: ["owner"],
            delete: ["owner"],
        },
    },
    itemsTable: {
        values: ["account", "role"],
        indexValueName: "",
    },
    forms: {
        defaultValues: {
            isActive: false,
        },
        create: {
            values: [],
        },
        update: {
            values: [
                {
                    name: "name",
                    label: "User Name",
                    placeholder: "Enter the user name here",
                    type: "text",
                    validation: "text",
                },
                {
                    name: "role",
                    label: "User Role",
                    placeholder: "Enter the user role here",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "banned", name: "banned" },
                        { value: "owner", name: "owner" },
                        { value: "user", name: "user" },
                    ],
                },
            ],
        },
    },
};

export default users;
