import { FaInbox } from "@react-icons/all-files/fa/FaInbox";
import { FaEnvelope } from "@react-icons/all-files/fa/FaEnvelope";
import { FaCog } from "@react-icons/all-files/fa/FaCog";

const incomingEmails = {
  data: {
    name: "incomingEmails",
    singularName: "Email",
    pluralName: "Inbox",
    icon: FaInbox,
    navParent: "emails",
    navOrder: 1,
    navParentDef: {
      key: "emails",
      label: "Emails",
      icon: FaEnvelope,
      navOrder: 10,
      actions: [{ icon: FaCog, href: "emailIntegrations" }],
    },
  },
  defaultFilters: { mailboxFolder: { $ne: "discarded" } },
  itemsTable: {
    values: [
      { key: "account", value: "integrationEmail" },
      { key: "from", value: "from.email" },
      { key: "subject", value: "subject" },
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
          name: "mailboxStatus",
          label: "Mailbox Status",
          type: "select",
          validation: "text",
          options: [
            { value: "unread", name: "Unread" },
            { value: "read", name: "Read" },
            { value: "archived", name: "Archived" },
          ],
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
          name: "ingestionStatus",
          label: "Ingestion Status",
          type: "select",
          validation: "text",
          options: [
            { value: "pending", name: "Pending" },
            { value: "processing", name: "Processing" },
            { value: "ingested", name: "Ingested" },
            { value: "error", name: "Error" },
          ],
        },
        {
          name: "receivedAt",
          label: "Received At",
          type: "date",
          validation: "textAllowEmptyString",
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
      ],
    },
    update: {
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
          name: "mailboxStatus",
          label: "Mailbox Status",
          type: "select",
          validation: "text",
          options: [
            { value: "unread", name: "Unread" },
            { value: "read", name: "Read" },
            { value: "archived", name: "Archived" },
          ],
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
          name: "ingestionStatus",
          label: "Ingestion Status",
          type: "select",
          validation: "text",
          options: [
            { value: "pending", name: "Pending" },
            { value: "processing", name: "Processing" },
            { value: "ingested", name: "Ingested" },
            { value: "error", name: "Error" },
          ],
        },
        {
          name: "receivedAt",
          label: "Received At",
          type: "date",
          validation: "textAllowEmptyString",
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
      ],
      related: [
        {
          name: "aiEmailDrafts",
          showAtMain: true,
          showAsArrayList: true,
          useDrawerToUpdate: true,
          relatedValue: "incomingEmailId",
          passedValue: "_id",
          sectionTitle: "AI Drafts",
          sectionTItleSingular: "AI Draft",
          allowAddNew: false,
          itemsTable: {
            values: [
              { key: "intent", value: "intent" },
              { key: "status", value: "status" },
              { key: "score", value: "confidenceScore" },
              { key: "Actions", value: "actions", type: "quickMenu" },
            ],
          },
          customActions: [
            {
              label: "Approve draft",
              title: "Approve draft",
              popoverText: "Approve",
              icon: "FaCheck",
              color: "green",
              actionType: "updateField",
              field: "status",
              value: "approved",
              showWhen: { field: "status", in: ["ready", "rejected"] },
              confirmModal: {
                active: true,
                titleText: "Approve this draft?",
                bodyText:
                  "This will mark the draft as approved. You can still edit the reply before sending.",
                confirmText: "Approve",
                closeText: "Cancel",
              },
            },
            {
              label: "Send reply",
              title: "Send reply",
              popoverText: "Send",
              icon: "FaPaperPlane",
              color: "green",
              actionType: "updateField",
              field: "status",
              value: "sending",
              showWhen: { field: "status", equals: "approved" },
              confirmModal: {
                active: true,
                titleText: "Send this reply via Gmail?",
                bodyText:
                  "This will send the reply to the original sender. This action cannot be undone.",
                confirmText: "Send",
                closeText: "Cancel",
              },
            },
            {
              label: "Reject draft",
              title: "Reject draft",
              popoverText: "Reject",
              icon: "FaTimes",
              color: "red",
              actionType: "updateField",
              field: "status",
              value: "rejected",
              showWhen: { field: "status", in: ["ready", "approved"] },
              confirmModal: {
                active: true,
                titleText: "Reject this draft?",
                bodyText:
                  "This will mark the draft as rejected. No reply will be sent.",
                confirmText: "Reject",
                closeText: "Cancel",
              },
            },
            {
              label: "Regenerate draft",
              title: "Regenerate draft",
              popoverText: "Regenerate",
              icon: "FaRedo",
              color: "blue",
              actionType: "updateField",
              field: "status",
              value: "regenerating",
              showWhen: { field: "status", in: ["ready", "failed"] },
              confirmModal: {
                active: true,
                titleText: "Regenerate this draft?",
                bodyText:
                  "This will discard the current draft and re-run the AI pipeline to generate a new one.",
                confirmText: "Regenerate",
                closeText: "Cancel",
              },
            },
          ],
        },
      ],
    },
  },
  afterNew: [
    {
      type: "scheduleJob",
      queueName: "ai_pipeline",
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
    {
      type: "sendNotification",
      recipients: {
        type: "roles",
        roles: ["owner", "admin"],
      },
      notification: {
        title: "New Email Received",
        message: "New email from {from.email}: {subject}",
        type: "info",
        priority: "normal",
        linkTo: {
          category: "incomingEmails",
          itemId: "_id",
        },
      },
    },
  ],
};

export default incomingEmails;
