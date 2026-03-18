import { FaInbox } from "@react-icons/all-files/fa/FaInbox";

const incomingEmails = {
    data: {
        name: "incomingEmails",
        singularName: "Email",
        pluralName: "Inbox",
        icon: FaInbox,
    },
    itemsTable: {
        values: [
            { key: "from", value: "from.email" },
            { key: "subject", value: "subject" },
            {
                key: "mailboxStatus",
                value: "mailboxStatus",
                className: "sm:justify-center",
            },
            {
                key: "receivedAt",
                value: "receivedAt",
                className: "sm:justify-center",
            },
        ],
    },
    forms: {
        read: {
            values: [
                { name: "from" },
                { name: "subject" },
                { name: "bodyText" },
                { name: "mailboxStatus" },
                { name: "ingestionStatus" },
                { name: "receivedAt" },
            ],
        },
    },
};

export default incomingEmails;
