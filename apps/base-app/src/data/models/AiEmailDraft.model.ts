import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";
import { AiDraftStatusValues, AiIntentValues } from "@moix197/helpers";

const AiEmailDraftSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        incomingEmailId: {
            type: Types.ObjectId,
            ref: "IncomingEmail",
            required: true,
        },
        integrationId: {
            type: Types.ObjectId,
            ref: "EmailIntegration",
            required: true,
        },
        threadId: { type: String, default: null },
        intent: {
            type: String,
            enum: AiIntentValues,
            default: null,
        },
        intentConfidence: { type: Number, default: null },
        detectedLanguage: { type: String, default: null },
        contextSnapshot: { type: Schema.Types.Mixed, default: null },
        snapshotGeneratedAt: { type: Date, default: null },
        draftReply: { type: String, default: null },
        summary: { type: String, default: null },
        confidenceScore: { type: Number, default: null },
        suggestedActions: [{ type: String }],
        status: {
            type: String,
            enum: AiDraftStatusValues,
            default: "pending",
        },
        policyViolations: [{ type: String }],
        auditLog: [
            {
                timestamp: { type: Date },
                step: { type: String },
                status: { type: String },
                message: { type: String },
            },
        ],
        llmProvider: { type: String, default: null },
        llmModel: { type: String, default: null },
        llmTokensUsed: { type: Number, default: null },
        llmClassificationTokens: { type: Number, default: 0 },
        llmDraftTokens: { type: Number, default: 0 },
        approvedBy: { type: Types.ObjectId, ref: "UserTenant", default: null },
        approvedAt: { type: Date, default: null },
        sentAt: { type: Date, default: null },
        sentMessageId: { type: String, default: null },
        // Set once by the AI_SEND_REPLY atomic claim; cleared only on regenerate.
        sendClaimedAt: { type: Date, default: null },
        editedReply: { type: String, default: null },
        preClassified: { type: Boolean, default: false },
        preClassifyRule: { type: String, default: null },
        errorMessage: { type: String, default: null },
        retryCount: { type: Number, default: 0 },
        // Pipeline status `retryCount` counts stalled-recovery retries for.
        retryStage: { type: String, default: null },
        // Stalled-recovery retries across all stages (capped); reset on regenerate.
        totalRetryCount: { type: Number, default: 0 },
    },
    { timestamps: true, minimize: false }
);

AiEmailDraftSchema.index({ tenantId: 1, incomingEmailId: 1 }, { unique: true });
AiEmailDraftSchema.index({ tenantId: 1, status: 1, createdAt: -1 });
AiEmailDraftSchema.index({ tenantId: 1, intent: 1 });
AiEmailDraftSchema.index({ tenantId: 1, createdAt: -1 });

const AiEmailDraftModel: Model<InferSchemaType<typeof AiEmailDraftSchema>> =
    models.AiEmailDraft || model("AiEmailDraft", AiEmailDraftSchema);

export default AiEmailDraftModel;
