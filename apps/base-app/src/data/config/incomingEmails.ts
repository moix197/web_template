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
      {
        key: "aiDraftStatus",
        value: "aiDraftStatus",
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
        { name: "from.email", label: "From (Email)", type: "text", validation: "textAllowEmptyString" },
        { name: "from.name", label: "From (Name)", type: "text", validation: "textAllowEmptyString" },
        { name: "subject", label: "Subject", type: "text", validation: "textAllowEmptyString" },
        { name: "bodyText", label: "Body", type: "textarea", validation: "textAllowEmptyString" },
        {
          name: "mailboxStatus", label: "Mailbox Status", type: "select", validation: "text",
          options: [
            { value: "unread", name: "Unread" },
            { value: "read", name: "Read" },
            { value: "archived", name: "Archived" },
          ],
        },
        {
          name: "ingestionStatus", label: "Ingestion Status", type: "select", validation: "text",
          options: [
            { value: "pending", name: "Pending" },
            { value: "processing", name: "Processing" },
            { value: "ingested", name: "Ingested" },
            { value: "error", name: "Error" },
          ],
        },
        { name: "receivedAt", label: "Received At", type: "date", validation: "textAllowEmptyString" },
        {
          name: "aiDraftStatus", label: "AI Draft Status", type: "select", validation: "text",
          options: [
            { value: "pending", name: "Pending" },
            { value: "classifying", name: "Classifying" },
            { value: "classified", name: "Classified" },
            { value: "building_context", name: "Building Context" },
            { value: "generating", name: "Generating" },
            { value: "validating", name: "Validating" },
            { value: "ready", name: "Ready" },
            { value: "failed", name: "Failed" },
            { value: "skipped", name: "Skipped" },
          ],
        },
      ],
    },
    update: {
      values: [
        { name: "from.email", label: "From (Email)", type: "text", validation: "textAllowEmptyString" },
        { name: "from.name", label: "From (Name)", type: "text", validation: "textAllowEmptyString" },
        { name: "subject", label: "Subject", type: "text", validation: "textAllowEmptyString" },
        { name: "bodyText", label: "Body", type: "textarea", validation: "textAllowEmptyString" },
        {
          name: "mailboxStatus", label: "Mailbox Status", type: "select", validation: "text",
          options: [
            { value: "unread", name: "Unread" },
            { value: "read", name: "Read" },
            { value: "archived", name: "Archived" },
          ],
        },
        {
          name: "ingestionStatus", label: "Ingestion Status", type: "select", validation: "text",
          options: [
            { value: "pending", name: "Pending" },
            { value: "processing", name: "Processing" },
            { value: "ingested", name: "Ingested" },
            { value: "error", name: "Error" },
          ],
        },
        { name: "receivedAt", label: "Received At", type: "date", validation: "textAllowEmptyString" },
        {
          name: "aiDraftStatus", label: "AI Draft Status", type: "select", validation: "text",
          options: [
            { value: "pending", name: "Pending" },
            { value: "classifying", name: "Classifying" },
            { value: "classified", name: "Classified" },
            { value: "building_context", name: "Building Context" },
            { value: "generating", name: "Generating" },
            { value: "validating", name: "Validating" },
            { value: "ready", name: "Ready" },
            { value: "failed", name: "Failed" },
            { value: "skipped", name: "Skipped" },
          ],
        },
      ],
      related: [
        {
          name: "aiEmailDrafts",
          sectionTitle: "AI Draft",
          relatedValue: "incomingEmailId",
          passedValue: "_id",
        },
      ],
    },
  },
  afterNew: [
    {
      type: "scheduleJob",
      queueName: "AI_PIPELINE",
      jobName: "AI_CLASSIFY",
      jobId: "ai_classify_{_id}",
      data: {
        staticValues: {
          type: "AI_CLASSIFY",
        },
        insertedItemValues: {
          incomingEmailId: "_id",
          tenantId: "tenantId",
          integrationId: "integrationId",
        },
      },
    },
  ],
};

export default incomingEmails;
