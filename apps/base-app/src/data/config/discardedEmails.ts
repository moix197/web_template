import { FaTrashAlt } from "@react-icons/all-files/fa/FaTrashAlt";

const discardedEmails = {
  data: {
    name: "incomingEmails",
    model: "incomingEmails",
    configName: "discardedEmails",
    singularName: "Discarded Email",
    pluralName: "Discarded",
    icon: FaTrashAlt,
    navParent: "emails",
    navOrder: 2,
  },
  defaultFilters: { mailboxFolder: "discarded" },
  itemsTable: {
    values: [
      { key: "from", value: "from.email" },
      { key: "subject", value: "subject" },
      { key: "account", value: "integrationEmail" },
      {
        key: "aiDraftStatus",
        value: "aiDraftStatus",
        className: "sm:justify-center",
      },
      {
        key: "receivedAt",
        value: "receivedAt",
        className: "sm:justify-center",
      },
      {
        key: "actions",
        value: "actions",
        type: "quickMenu",
        className: "sm:justify-center",
      },
    ],
  },
  forms: {
    read: {
      values: [
        {
          name: "from.email",
          label: "From (Email)",
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "from.name",
          label: "From (Name)",
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "subject",
          label: "Subject",
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "bodyText",
          label: "Body",
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "integrationEmail",
          label: "Account",
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "mailboxFolder",
          label: "Mailbox",
          type: "select",
          validation: "text",
          options: [
            { value: "inbox", name: "Inbox" },
            { value: "discarded", name: "Discarded" },
          ],
        },
        {
          name: "aiDraftStatus",
          label: "AI Draft Status",
          type: "select",
          validation: "text",
          options: [
            { value: "pending", name: "Pending" },
            { value: "classifying", name: "Classifying" },
            { value: "classified", name: "Classified" },
            { value: "building_context", name: "Building Context" },
            { value: "generating", name: "Generating" },
            { value: "validating", name: "Validating" },
            { value: "ready", name: "Ready" },
            { value: "approved", name: "Approved" },
            { value: "sending", name: "Sending" },
            { value: "sent", name: "Sent" },
            { value: "rejected", name: "Rejected" },
            { value: "regenerating", name: "Regenerating" },
            { value: "failed", name: "Failed" },
            { value: "skipped", name: "Skipped" },
          ],
        },
        {
          name: "receivedAt",
          label: "Received At",
          type: "date",
          validation: "textAllowEmptyString",
        },
      ],
    },
  },
};

export default discardedEmails;
