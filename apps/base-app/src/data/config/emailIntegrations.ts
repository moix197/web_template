import { FaEnvelope } from "@react-icons/all-files/fa/FaEnvelope";

const emailIntegrations = {
    data: {
        name: "emailIntegrations",
        singularName: "Email Integration",
        pluralName: "Email Integrations",
        icon: FaEnvelope,
    },
    itemsTable: {
        values: [
            { key: "email", value: "email" },
            {
                key: "provider",
                value: "provider",
                className: "sm:justify-center",
            },
            {
                key: "status",
                value: "status",
                className: "sm:justify-center",
            },
        ],
    },
    forms: {
        read: {
            values: [
                { name: "email" },
                { name: "provider" },
                { name: "status" },
                { name: "syncStatus" },
                { name: "watchExpiry" },
            ],
        },
    },
};

export default emailIntegrations;
