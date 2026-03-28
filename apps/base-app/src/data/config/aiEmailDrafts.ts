import { FaRobot } from "@react-icons/all-files/fa/FaRobot";

const intentOptions = [
  { value: "inquiry", name: "Inquiry" },
  { value: "booking_request", name: "Booking Request" },
  { value: "cancellation", name: "Cancellation" },
  { value: "complaint", name: "Complaint" },
  { value: "payment_question", name: "Payment Question" },
  { value: "rescheduling", name: "Rescheduling" },
  { value: "feedback", name: "Feedback" },
  { value: "follow_up", name: "Follow Up" },
  { value: "vendor_outreach", name: "Vendor Outreach" },
  { value: "spam", name: "Spam" },
  { value: "calendar_invite", name: "Calendar Invite" },
  { value: "newsletter", name: "Newsletter" },
  { value: "unrelated", name: "Unrelated" },
  { value: "unknown", name: "Unknown" },
];

const statusOptions = [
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
];

const aiEmailDrafts = {
  data: {
    name: "aiEmailDrafts",
    singularName: "AI Draft",
    pluralName: "AI Drafts",
    icon: FaRobot,
    hideFromNav: true,
  },
  itemsTable: {
    values: [
      { key: "intent", value: "intent" },
      {
        key: "intentConfidence",
        value: "intentConfidence",
        className: "sm:justify-center",
      },
      {
        key: "detectedLanguage",
        value: "detectedLanguage",
        className: "sm:justify-center",
      },
      {
        key: "summary",
        value: "summary",
      },
      {
        key: "confidenceScore",
        value: "confidenceScore",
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
        {
          name: "intent",
          label: "Intent",
          type: "select",
          validation: "text",
          options: intentOptions,
        },
        {
          name: "intentConfidence",
          label: "Intent Confidence",
          type: "number",
          validation: "number",
        },
        {
          name: "detectedLanguage",
          label: "Detected Language",
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "draftReply",
          label: "Draft Reply",
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "summary",
          label: "Summary",
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "suggestedActions",
          label: "Suggested Actions",
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "confidenceScore",
          label: "Confidence Score",
          type: "number",
          validation: "number",
        },
        {
          name: "policyViolations",
          label: "Policy Violations",
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "editedReply",
          label: "Edited Reply",
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "status",
          label: "Status",
          type: "select",
          validation: "text",
          options: statusOptions,
        },
      ],
    },
    update: {
      values: [
        {
          name: "intent",
          label: "Intent",
          type: "select",
          validation: "text",
          options: intentOptions,
        },
        {
          name: "intentConfidence",
          label: "Intent Confidence",
          type: "number",
          validation: "number",
        },
        {
          name: "detectedLanguage",
          label: "Detected Language",
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "draftReply",
          label: "Draft Reply",
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "summary",
          label: "Summary",
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "suggestedActions",
          label: "Suggested Actions",
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "confidenceScore",
          label: "Confidence Score",
          type: "number",
          validation: "number",
        },
        {
          name: "policyViolations",
          label: "Policy Violations",
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "editedReply",
          label: "Edited Reply",
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "status",
          label: "Status",
          type: "select",
          validation: "text",
          options: statusOptions,
        },
        // status is intentionally excluded — changed only via action buttons
      ],
      related: [
        {
          name: "incomingEmails",
          sectionTitle: "Original Email",
          relatedValue: "_id",
          passedValue: "incomingEmailId",
        },
      ],
      beforeUpdate: [
        // On approve: set approvedBy + approvedAt
        {
          type: "addValue",
          triggerFields: ["status"],
          condition: { path: "status", equals: "approved" },
          userValues: { approvedBy: "userTenant._id" },
          modifiedValues: [{ name: "approvedAt", rule: "now" }],
        },
        // On regenerate: clear draft fields
        {
          type: "addValue",
          triggerFields: ["status"],
          condition: { path: "status", equals: "regenerating" },
          staticValues: {
            draftReply: null,
            summary: null,
            confidenceScore: null,
            suggestedActions: null,
            policyViolations: null,
            editedReply: null,
            approvedBy: null,
            approvedAt: null,
            errorMessage: null,
          },
        },
      ],
      afterUpdate: [
        // On sending: enqueue AI_SEND_REPLY
        {
          type: "scheduleJob",
          triggerFields: ["status"],
          condition: { path: "status", equals: "sending" },
          queueName: "ai_pipeline",
          jobName: "AI_SEND_REPLY",
          data: {
            staticValues: {
              type: "AI_SEND_REPLY",
            },
            insertedItemValues: {
              draftId: "_id",
              tenantId: "tenantId",
              incomingEmailId: "incomingEmailId",
              integrationId: "integrationId",
            },
          },
        },
        // On regenerating: enqueue AI_GENERATE_DRAFT directly (context snapshot already exists on the draft)
        {
          type: "scheduleJob",
          triggerFields: ["status"],
          condition: { path: "status", equals: "regenerating" },
          queueName: "ai_pipeline",
          jobName: "AI_GENERATE_DRAFT",
          data: {
            staticValues: {
              type: "AI_GENERATE_DRAFT",
            },
            insertedItemValues: {
              incomingEmailId: "incomingEmailId",
              tenantId: "tenantId",
              integrationId: "integrationId",
              draftId: "_id",
            },
          },
        },
        // On any status change: sync incomingEmail.aiDraftStatus
        {
          type: "updateItem",
          triggerFields: ["status"],
          category: "incomingEmails",
          filter: { _id: "incomingEmailId" },
          insertedItemValues: { aiDraftStatus: "status" },
        },
        // On any status change: broadcast refetch for aiEmailDrafts
        {
          type: "broadcastRefetch",
          triggerFields: ["status"],
          category: "aiEmailDrafts",
        },
        // On any status change: broadcast refetch for incomingEmails
        {
          type: "broadcastRefetch",
          triggerFields: ["status"],
          category: "incomingEmails",
        },
      ],
    },
    // Admin-only detail view — includes contextSnapshot
    readFull: {
      values: [
        {
          name: "intent",
          label: "Intent",
          type: "select",
          validation: "text",
          options: intentOptions,
        },
        {
          name: "intentConfidence",
          label: "Intent Confidence",
          type: "number",
          validation: "number",
        },
        {
          name: "detectedLanguage",
          label: "Detected Language",
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "status",
          label: "Status",
          type: "select",
          validation: "text",
          options: statusOptions,
        },
        {
          name: "contextSnapshot",
          label: "Context Snapshot",
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "errorMessage",
          label: "Error Message",
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "retryCount",
          label: "Retry Count",
          type: "number",
          validation: "number",
        },
        {
          name: "preClassified",
          label: "Pre-Classified",
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "preClassifyRule",
          label: "Pre-Classify Rule",
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "llmProvider",
          label: "LLM Provider",
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "llmModel",
          label: "LLM Model",
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "llmTokensUsed",
          label: "LLM Tokens Used",
          type: "number",
          validation: "number",
        },
        {
          name: "llmClassificationTokens",
          label: "Classification Tokens",
          type: "number",
          validation: "number",
        },
        {
          name: "llmDraftTokens",
          label: "Draft Tokens",
          type: "number",
          validation: "number",
        },
      ],
    },
  },
};

export default aiEmailDrafts;
