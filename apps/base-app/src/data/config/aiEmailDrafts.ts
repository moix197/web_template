import { FaRobot } from "@react-icons/all-files/fa/FaRobot";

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
                    name: "intent", label: "Intent", type: "select", validation: "text",
                    options: [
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
                        { value: "unknown", name: "Unknown" },
                    ],
                },
                { name: "intentConfidence", label: "Intent Confidence", type: "number", validation: "number" },
                { name: "detectedLanguage", label: "Detected Language", type: "text", validation: "textAllowEmptyString" },
                { name: "draftReply", label: "Draft Reply", type: "textarea", validation: "textAllowEmptyString" },
                { name: "summary", label: "Summary", type: "textarea", validation: "textAllowEmptyString" },
                { name: "suggestedActions", label: "Suggested Actions", type: "textarea", validation: "textAllowEmptyString" },
                { name: "confidenceScore", label: "Confidence Score", type: "number", validation: "number" },
                { name: "policyViolations", label: "Policy Violations", type: "textarea", validation: "textAllowEmptyString" },
                {
                    name: "status", label: "Status", type: "select", validation: "text",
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
                {
                    name: "intent", label: "Intent", type: "select", validation: "text",
                    options: [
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
                        { value: "unknown", name: "Unknown" },
                    ],
                },
                { name: "intentConfidence", label: "Intent Confidence", type: "number", validation: "number" },
                { name: "detectedLanguage", label: "Detected Language", type: "text", validation: "textAllowEmptyString" },
                { name: "draftReply", label: "Draft Reply", type: "textarea", validation: "textAllowEmptyString" },
                { name: "summary", label: "Summary", type: "textarea", validation: "textAllowEmptyString" },
                { name: "suggestedActions", label: "Suggested Actions", type: "textarea", validation: "textAllowEmptyString" },
                { name: "confidenceScore", label: "Confidence Score", type: "number", validation: "number" },
                { name: "policyViolations", label: "Policy Violations", type: "textarea", validation: "textAllowEmptyString" },
                {
                    name: "status", label: "Status", type: "select", validation: "text",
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
        // Admin-only detail view — includes contextSnapshot
        readFull: {
            values: [
                {
                    name: "intent", label: "Intent", type: "select", validation: "text",
                    options: [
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
                        { value: "unknown", name: "Unknown" },
                    ],
                },
                { name: "intentConfidence", label: "Intent Confidence", type: "number", validation: "number" },
                { name: "detectedLanguage", label: "Detected Language", type: "text", validation: "textAllowEmptyString" },
                {
                    name: "status", label: "Status", type: "select", validation: "text",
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
                { name: "contextSnapshot", label: "Context Snapshot", type: "text", validation: "textAllowEmptyString" },
                { name: "errorMessage", label: "Error Message", type: "text", validation: "textAllowEmptyString" },
                { name: "retryCount", label: "Retry Count", type: "number", validation: "number" },
                { name: "llmProvider", label: "LLM Provider", type: "text", validation: "textAllowEmptyString" },
                { name: "llmModel", label: "LLM Model", type: "text", validation: "textAllowEmptyString" },
                { name: "llmTokensUsed", label: "LLM Tokens Used", type: "number", validation: "number" },
            ],
        },
    },
};

export default aiEmailDrafts;
