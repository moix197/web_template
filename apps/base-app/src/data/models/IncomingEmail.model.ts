import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";
import { MailboxStatusValues, EmailIngestionStatusValues, AiDraftStatusValues } from "@moix197/helpers";

const IncomingEmailSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        integrationId: {
            type: Types.ObjectId,
            ref: "EmailIntegration",
            required: true,
        },
        integrationEmail: { type: String, default: null },
        provider: {
            type: String,
            enum: ["gmail"],
            required: true,
        },
        messageId: { type: String, required: true },
        threadId: { type: String, default: null },
        from: {
            email: { type: String, default: null },
            name: { type: String, default: null },
        },
        to: [
            {
                email: { type: String },
                name: { type: String },
            },
        ],
        subject: { type: String, default: null },
        bodyText: { type: String, default: null },
        bodyHtml: { type: String, default: null },
        snippet: { type: String, default: null },
        receivedAt: { type: Date, default: null },
        mailboxStatus: {
            type: String,
            enum: MailboxStatusValues,
            default: "unread",
        },
        ingestionStatus: {
            type: String,
            enum: EmailIngestionStatusValues,
            default: "pending",
        },
        ingestionError: { type: String, default: undefined },
        aiDraftStatus: {
            type: String,
            enum: AiDraftStatusValues,
            default: null,
        },
        mailboxFolder: {
            type: String,
            enum: ["inbox", "discarded"],
            default: "inbox",
        },
        historyId: { type: String, default: null },
        rawMetadata: {
            labelIds: [{ type: String }],
            rawHeaders: {
                From: { type: String },
                To: { type: String },
                Subject: { type: String },
                "Message-ID": { type: String },
                Date: { type: String },
            },
            contentTypes: [{ type: String }],
            listUnsubscribe: { type: String },
            listId: { type: String },
        },
    },
    { timestamps: true, minimize: false }
);

IncomingEmailSchema.index({ tenantId: 1, messageId: 1 }, { unique: true });
IncomingEmailSchema.index({ tenantId: 1, mailboxStatus: 1, receivedAt: -1 });
IncomingEmailSchema.index({ tenantId: 1, ingestionStatus: 1 });
IncomingEmailSchema.index({ tenantId: 1, aiDraftStatus: 1 });
IncomingEmailSchema.index({ tenantId: 1, mailboxFolder: 1, receivedAt: -1 });
IncomingEmailSchema.index({ tenantId: 1, integrationId: 1, receivedAt: -1 });
IncomingEmailSchema.index({ tenantId: 1, mailboxFolder: 1, aiDraftStatus: 1, receivedAt: -1 });

const IncomingEmailModel: Model<InferSchemaType<typeof IncomingEmailSchema>> =
    models.IncomingEmail || model("IncomingEmail", IncomingEmailSchema);

export default IncomingEmailModel;
