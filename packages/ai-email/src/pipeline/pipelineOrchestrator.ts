import { QueueManager } from "@moix197/queue/server";
import { createLlmClient, resolveMaxInputChars, validateResponse } from "@moix197/ai/server";
import { getAiEmailConfig } from "../config";
import { classifyIntent } from "./intentClassifier";
import { buildContext } from "./contextBuilder";
import { limitContextData, resolveContextRules } from "./contextRules";
import { generateDraft } from "./draftGenerator";
import type { DraftGeneratorParams } from "./draftGenerator";
import { preClassify } from "./preClassifier";
import { findUnverifiedContactDetails } from "./contactDetailsCheck";
import { stripUntrustedMarkerLines } from "./markerEchoCheck";
import { consumeTenantLlmBudget, LLM_BUDGET_EXHAUSTED_MESSAGE } from "../llmBudget";
import {
    enqueueAiClassify,
    enqueueAiBuildContext,
    enqueueAiGenerateDraft,
    enqueueAiValidate,
    enqueueAiSendReply,
    releaseAiPipelineTenantSlot,
} from "../queueAdapter";
import {
    sendGmailReply,
    needsRefresh,
    refreshAccessToken,
    isSingleEmailAddress,
    INVALID_REPLY_RECIPIENT_MESSAGE,
} from "@moix197/email-integrations/server";
import { getErrorField, isDuplicateKeyError } from "@moix197/email-integrations";
import type {
    AddItemToDbFn,
    EmailIntegration,
    GetDataFromDbFn,
    IncomingEmail,
    ModelRegistry,
    UpdateItemFromDbFn,
} from "@moix197/email-integrations";
import type { AiPipelineJobData } from "../types";
import {
    AiDraftStatusValues,
    isAiDraftIntermediate,
    isAiDraftPastClassification,
    isAiDraftPastContextBuild,
    isAiDraftPastGeneration,
    isAiDraftPastValidation,
    idToString,
    isObjectIdString,
} from "@moix197/helpers";
import type { AiDraftStatus, AiIntent } from "@moix197/helpers";
import type {
    AiContext,
    AiEmailConfig,
    AiEmailDraft,
    AiEmailPipelineConfig,
    AuditLogEntry,
    ContextData,
    FindOneAndUpdateInDbFn,
} from "../types";
import { fromEmailField, senderAddressOf } from "./emailFields";
import { clampMaxBodyChars, resolveEmailBodyText, truncateBodyText } from "./emailBody";
import {
    capPromptField,
    fitClassifyBodyToInputBudget,
    fitDraftParamsToInputBudget,
    MAX_PROMPT_FROM_CHARS,
    MAX_PROMPT_SUBJECT_CHARS,
} from "./promptBudget";

export interface OrchestratorDeps {
    getDataFromDb: GetDataFromDbFn;
    addItemToDb: AddItemToDbFn;
    updateItemFromDb: UpdateItemFromDbFn;
    findOneAndUpdateInDb: FindOneAndUpdateInDbFn;
    models: ModelRegistry;
    pipelineConfig: AiEmailPipelineConfig;
}

/** Tenant fields the pipeline reads. */
type TenantFields = { industry?: string; name?: string; businessName?: string };

// ─── Shared helpers ───────────────────────────────────────────────────────────

function makeAuditEntry(status: AiDraftStatus, message?: string): AuditLogEntry {
    return { status, timestamp: new Date(), message };
}

/** Pipeline writes are pinned to the job's tenant (set server-side from the stored doc). */
type TenantWriteDeps = Pick<OrchestratorDeps, "updateItemFromDb" | "models"> & { tenantId: string | undefined };

/** Accepts the ObjectId or hex string a job payload / stored doc carries; throws on anything else. */
function requireTenantId(tenantId: unknown): string {
    const id = idToString(tenantId);
    if (!isObjectIdString(id)) {
        throw new Error("[ai-email] pipeline write without a valid tenantId");
    }
    return id;
}

async function updateDraftStatusAndLog(
    draftId: string,
    status: AiDraftStatus,
    fields: Record<string, unknown>,
    auditMessage: string,
    deps: TenantWriteDeps,
): Promise<void> {
    await deps.updateItemFromDb({
        id: draftId,
        category: "aiEmailDrafts",
        filterValues: { tenantId: requireTenantId(deps.tenantId) },
        data: {},
        customUpdateField: {
            $set: { status, ...fields },
            $push: { auditLog: { $each: [makeAuditEntry(status, auditMessage)], $slice: -50 } },
        },
        models: deps.models,
    });
}

async function syncEmailAiStatus(
    incomingEmailId: string,
    status: AiDraftStatus,
    deps: TenantWriteDeps,
): Promise<void> {
    await deps.updateItemFromDb({
        id: incomingEmailId,
        category: "incomingEmails",
        filterValues: { tenantId: requireTenantId(deps.tenantId) },
        data: { aiDraftStatus: status },
        models: deps.models,
    });
}

async function loadDraft(
    params: { draftId?: string; incomingEmailId: string; tenantId: string },
    deps: Pick<OrchestratorDeps, "getDataFromDb" | "models">,
): Promise<AiEmailDraft | null | undefined> {
    const filter = params.draftId
        ? { _id: params.draftId, tenantId: params.tenantId }
        : { tenantId: params.tenantId, incomingEmailId: params.incomingEmailId };

    const result = await deps.getDataFromDb<AiEmailDraft>({
        category: "aiEmailDrafts",
        data: filter,
        models: deps.models,
    });
    return Array.isArray(result) ? result[0] : result;
}

async function loadEmail(
    incomingEmailId: string,
    tenantId: string,
    deps: Pick<OrchestratorDeps, "getDataFromDb" | "models">,
): Promise<IncomingEmail | null | undefined> {
    const result = await deps.getDataFromDb<IncomingEmail>({
        category: "incomingEmails",
        data: { _id: incomingEmailId, tenantId },
        models: deps.models,
    });
    return Array.isArray(result) ? result[0] : result;
}

async function loadTenant(
    tenantId: string,
    deps: Pick<OrchestratorDeps, "getDataFromDb" | "models">,
): Promise<TenantFields | null | undefined> {
    const result = await deps.getDataFromDb<TenantFields>({
        category: "tenants",
        data: { _id: tenantId },
        models: deps.models,
    });
    return Array.isArray(result) ? result[0] : result;
}

async function loadIntegration(
    integrationId: string,
    tenantId: string,
    deps: Pick<OrchestratorDeps, "getDataFromDb" | "models">,
): Promise<EmailIntegration | null | undefined> {
    const result = await deps.getDataFromDb<EmailIntegration>({
        category: "emailIntegrations",
        data: { _id: integrationId, tenantId },
        models: deps.models,
    });
    return Array.isArray(result) ? result[0] : result;
}

function formatPolicyViolation(v: { type: string; message: string }): string {
    return `${v.type}: ${v.message}`;
}

function isIntentIn(intents: AiIntent[], intent: AiIntent | null): boolean {
    return intent !== null && intents.includes(intent);
}

/**
 * Draft generation params exactly as the generation stage sends them: body
 * extracted once, capped at maxBodyChars and fitted with the context into
 * AI_LLM_MAX_INPUT_CHARS. Deterministic, so validation can recompute what the
 * model saw. Throws when the prompt cannot fit.
 */
function buildFittedDraftParams(
    email: IncomingEmail,
    draft: AiEmailDraft,
    contextSnapshot: ContextData,
    tenant: TenantFields | null | undefined,
    pipelineConfig: AiEmailPipelineConfig,
    config: AiEmailConfig,
): DraftGeneratorParams {
    const industry: string = tenant?.industry ?? "";
    // Only deduplicated MIME types are stored (no filenames / Content-Disposition), which
    // cannot tell attachments from inline images or signature parts: none are reported.
    const attachments: Array<{ filename?: string }> = [];
    const base: DraftGeneratorParams = {
        email: {
            subject: capPromptField(email.subject ?? "", MAX_PROMPT_SUBJECT_CHARS),
            from: capPromptField(senderAddressOf(email.from), MAX_PROMPT_FROM_CHARS),
            body: "",
            attachments,
        },
        contextData: limitContextData(contextSnapshot, resolveContextRules(pipelineConfig, industry)),
        tone: pipelineConfig.toneInstructions[industry] ?? "Respond professionally and helpfully.",
        businessName: tenant?.name ?? tenant?.businessName ?? "Our Business",
        language: draft.detectedLanguage ?? "en",
        userContext: contextSnapshot.aiContextContent ?? null,
    };
    return fitDraftParamsToInputBudget(base, resolveEmailBodyText(email), clampMaxBodyChars(config.maxBodyChars), resolveMaxInputChars());
}

/**
 * Text the draft may legitimately quote contact details from (sender-scoped):
 * the context and capped body the model actually saw, plus the headers.
 */
async function collectAllowedContactSources(
    draft: AiEmailDraft,
    email: IncomingEmail | null | undefined,
    deps: Pick<OrchestratorDeps, "getDataFromDb" | "models" | "pipelineConfig"> & { tenantId: string; config: AiEmailConfig },
): Promise<string[]> {
    const headers = [JSON.stringify(email?.from ?? ""), JSON.stringify(email?.to ?? ""), email?.subject ?? ""];
    if (email && draft.contextSnapshot) {
        const tenant = await loadTenant(deps.tenantId, deps);
        try {
            const seen = buildFittedDraftParams(email, draft, draft.contextSnapshot, tenant, deps.pipelineConfig, deps.config);
            return [JSON.stringify(seen.contextData), ...headers, seen.email.body];
        } catch {
            // The prompt could not be built (so generation failed too): fall back to the capped body.
        }
    }
    const cappedBody = truncateBodyText(resolveEmailBodyText(email), clampMaxBodyChars(deps.config.maxBodyChars));
    return [JSON.stringify(draft.contextSnapshot ?? {}), ...headers, cappedBody];
}

// ─── Classification ───────────────────────────────────────────────────────────

export async function runClassification(
    jobData: AiPipelineJobData,
    deps: OrchestratorDeps,
): Promise<void> {
    const { incomingEmailId, tenantId, integrationId } = jobData;
    const { getDataFromDb, addItemToDb, updateItemFromDb, models } = deps;
    const config = getAiEmailConfig();

    if (!config.enabled) {
        console.log("[PipelineOrchestrator] AI disabled, skipping classification");
        return;
    }

    // Create draft or recover existing (11000 = duplicate → already created)
    let draft: AiEmailDraft | null | undefined;
    try {
        draft = await addItemToDb<AiEmailDraft>({
            category: "aiEmailDrafts",
            data: { tenantId, incomingEmailId, integrationId, status: "pending", retryCount: 0 },
            models,
        });
    } catch (err) {
        if (isDuplicateKeyError(err)) {
            draft = await loadDraft({ incomingEmailId, tenantId }, { getDataFromDb, models });
            if (!draft) {
                throw new Error(`Draft not found after duplicate key for incomingEmailId ${incomingEmailId}`);
            }
        } else {
            throw err;
        }
    }

    const draftId = draft._id.toString();

    // Guard: skip if already past classification.
    // "regenerating" is intentionally excluded — it is a valid re-entry point.
    if (isAiDraftPastClassification(draft.status)) {
        console.log(`[PipelineOrchestrator] Draft ${draftId} already past classification (${draft.status}), skipping`);
        return;
    }

    // Check integration is still connected
    const integrations = await getDataFromDb<EmailIntegration>({
        category: "emailIntegrations",
        data: { _id: integrationId, status: "connected" },
        models,
    });
    if (!integrations?.length) {
        await updateDraftStatusAndLog(draftId, "skipped", { errorMessage: "Integration disconnected" }, "Integration disconnected", { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "skipped", { updateItemFromDb, models, tenantId });
        return;
    }

    const email = await loadEmail(incomingEmailId, tenantId, { getDataFromDb, models });
    if (!email) {
        await updateDraftStatusAndLog(draftId, "skipped", { errorMessage: "Incoming email not found" }, "Incoming email not found", { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "skipped", { updateItemFromDb, models, tenantId });
        return;
    }

    const preClassifyInput = {
        from: fromEmailField(email.from) ?? "",
        subject: email.subject ?? "",
        contentTypes: email.rawMetadata?.contentTypes ?? [],
        listUnsubscribe: email.rawMetadata?.listUnsubscribe,
        listId: email.rawMetadata?.listId,
    };
    const preClassifyResult = preClassify(preClassifyInput);

    if (preClassifyResult && deps.pipelineConfig.skipIntents.includes(preClassifyResult.intent)) {
        await updateDraftStatusAndLog(
            draftId,
            "skipped",
            {
                intent: preClassifyResult.intent,
                intentConfidence: preClassifyResult.confidence,
                preClassified: true,
                preClassifyRule: preClassifyResult.rule,
            },
            `Pre-classified as ${preClassifyResult.intent} by rule ${preClassifyResult.rule}`,
            { updateItemFromDb, models, tenantId },
        );
        await syncEmailAiStatus(incomingEmailId, "skipped", { updateItemFromDb, models, tenantId });
        await updateItemFromDb({ id: incomingEmailId, category: "incomingEmails", data: { mailboxFolder: "discarded" }, models, filterValues: { tenantId: requireTenantId(tenantId) } });
        console.log(`[PipelineOrchestrator] Draft ${draftId} pre-classified as ${preClassifyResult.intent} by rule ${preClassifyResult.rule} — LLM skipped`);
        return;
    }

    const hints: string[] = [];
    if ((email.rawMetadata?.contentTypes ?? []).includes("text/calendar")) hints.push("has_calendar_attachment");
    if (email.rawMetadata?.listUnsubscribe) hints.push("has_unsubscribe_header");
    if (email.rawMetadata?.listId) hints.push("from_mailing_list");
    if (/^no-?reply@|^notifications?@/i.test(fromEmailField(email.from) ?? "")) hints.push("from_noreply_address");

    // Body extracted once per job, capped for classification and fitted into AI_LLM_MAX_INPUT_CHARS.
    const promptHeaders = {
        from: capPromptField(fromEmailField(email.from) ?? "", MAX_PROMPT_FROM_CHARS),
        subject: capPromptField(email.subject ?? "", MAX_PROMPT_SUBJECT_CHARS),
    };
    const body = fitClassifyBodyToInputBudget(
        promptHeaders,
        hints,
        resolveEmailBodyText(email),
        clampMaxBodyChars(config.classifyMaxBodyChars),
        resolveMaxInputChars(),
    );

    if (!(await consumeTenantLlmBudget(tenantId))) {
        await updateDraftStatusAndLog(draftId, "skipped", { errorMessage: LLM_BUDGET_EXHAUSTED_MESSAGE }, "Skipped classification: tenant daily AI budget exhausted", { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "skipped", { updateItemFromDb, models, tenantId });
        return;
    }

    await updateDraftStatusAndLog(draftId, "classifying", {}, "Starting classification", { updateItemFromDb, models, tenantId });
    await syncEmailAiStatus(incomingEmailId, "classifying", { updateItemFromDb, models, tenantId });

    const llmClient = createLlmClient({ apiKey: config.apiKey, baseUrl: config.baseUrl });

    const result = await classifyIntent(
        { ...promptHeaders, body },
        llmClient,
        config.classificationModel,
        hints,
    );

    await updateDraftStatusAndLog(
        draftId,
        "classified",
        {
            intent: result.intent,
            intentConfidence: result.intentConfidence,
            detectedLanguage: result.detectedLanguage,
            llmProvider: "deepseek",
            llmModel: config.classificationModel,
            llmTokensUsed: result.tokensUsed,
            llmClassificationTokens: result.tokensUsed ?? 0,
        },
        `Classified as ${result.intent} (confidence: ${result.intentConfidence})`,
        { updateItemFromDb, models, tenantId },
    );
    await syncEmailAiStatus(incomingEmailId, "classified", { updateItemFromDb, models, tenantId });

    console.log(`[PipelineOrchestrator] Draft ${draftId} classified: intent=${result.intent}, lang=${result.detectedLanguage}`);

    // Enqueue context build — skip/auto-draft decision happens in runContextBuild
    await enqueueAiBuildContext({ incomingEmailId, tenantId, integrationId, draftId });
}

// ─── Context Build ────────────────────────────────────────────────────────────

export async function runContextBuild(
    jobData: AiPipelineJobData,
    deps: OrchestratorDeps,
): Promise<void> {
    const { incomingEmailId, tenantId, integrationId, draftId: jobDraftId } = jobData;
    const { getDataFromDb, updateItemFromDb, models, pipelineConfig } = deps;
    const config = getAiEmailConfig();

    if (!config.enabled) {
        console.log("[PipelineOrchestrator] AI disabled, skipping context build");
        return;
    }

    const draft = await loadDraft({ draftId: jobDraftId, incomingEmailId, tenantId }, { getDataFromDb, models });
    if (!draft) {
        console.error(`[PipelineOrchestrator] Draft not found for context build (incomingEmailId: ${incomingEmailId})`);
        return;
    }

    const draftId = draft._id.toString();

    // Guard: skip if already past context build
    if (isAiDraftPastContextBuild(draft.status)) {
        console.log(`[PipelineOrchestrator] Draft ${draftId} already past context build (${draft.status}), skipping`);
        return;
    }

    // Skip intents: classify-only, no draft
    if (isIntentIn(pipelineConfig.skipIntents, draft.intent)) {
        await updateDraftStatusAndLog(
            draftId,
            "skipped",
            { errorMessage: `Intent ${draft.intent} requires no draft` },
            `Skipped: intent ${draft.intent} is in skipIntents`,
            { updateItemFromDb, models, tenantId },
        );
        await syncEmailAiStatus(incomingEmailId, "skipped", { updateItemFromDb, models, tenantId });
        await updateItemFromDb({ id: incomingEmailId, category: "incomingEmails", data: { mailboxFolder: "discarded" }, models, filterValues: { tenantId: requireTenantId(tenantId) } });
        return;
    }

    const email = await loadEmail(incomingEmailId, tenantId, { getDataFromDb, models });
    if (!email) {
        await updateDraftStatusAndLog(draftId, "skipped", { errorMessage: "Incoming email not found" }, "Incoming email not found during context build", { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "skipped", { updateItemFromDb, models, tenantId });
        return;
    }

    const tenant = await loadTenant(tenantId, { getDataFromDb, models });
    const industry: string = tenant?.industry ?? "";

    await updateDraftStatusAndLog(draftId, "building_context", {}, "Starting context build", { updateItemFromDb, models, tenantId });
    await syncEmailAiStatus(incomingEmailId, "building_context", { updateItemFromDb, models, tenantId });

    const contextResult = await buildContext(
        {
            incomingEmailId,
            tenantId,
            integrationId,
            intent: draft.intent,
            industry,
            senderEmail: senderAddressOf(email.from),
            threadId: email.threadId,
        },
        {
            contextCategories: pipelineConfig.contextCategories,
            contextScopes: pipelineConfig.contextScopes,
            industryContextScopes: pipelineConfig.industryContextScopes,
            maxItemsPerCategory: config.maxItemsPerCategory,
            maxCharsPerItem: config.maxCharsPerItem,
        },
        { getDataFromDb, models },
    );

    if ("skipped" in contextResult) {
        await updateDraftStatusAndLog(draftId, "skipped", { errorMessage: contextResult.reason }, `Context build skipped: ${contextResult.reason}`, { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "skipped", { updateItemFromDb, models, tenantId });
        return;
    }

    // Load per-integration AI context
    let aiContextContent: string | null = null;
    try {
        const aiContextResult = await getDataFromDb<AiContext>({
            category: "aiContexts",
            data: { tenantId, scope: "emailIntegrations", scopeId: integrationId, status: "active" },
            models,
        });
        const aiContext = Array.isArray(aiContextResult) ? aiContextResult[0] : aiContextResult;
        aiContextContent = aiContext?.content ?? null;
    } catch (err) {
        console.warn(`[PipelineOrchestrator] Failed to load AI context for integration ${integrationId}: ${getErrorField(err, "message")}`);
    }

    const snapshotFields = {
        contextSnapshot: { ...contextResult, aiContextContent },
        snapshotGeneratedAt: contextResult.snapshotGeneratedAt,
    };

    // Non-auto-draft: save context snapshot, pause pipeline for human trigger (Stage 3)
    if (!isIntentIn(pipelineConfig.autoDraftIntents, draft.intent)) {
        await updateDraftStatusAndLog(
            draftId,
            "classified",
            snapshotFields,
            `Context built; intent ${draft.intent} is not auto-draft — pipeline paused`,
            { updateItemFromDb, models, tenantId },
        );
        await syncEmailAiStatus(incomingEmailId, "classified", { updateItemFromDb, models, tenantId });
        console.log(`[PipelineOrchestrator] Draft ${draftId} context built, pipeline paused (non-auto intent: ${draft.intent})`);
        return;
    }

    // Auto-draft: save snapshot and enqueue generation
    await updateDraftStatusAndLog(
        draftId,
        "building_context",
        snapshotFields,
        "Context built, enqueueing draft generation",
        { updateItemFromDb, models, tenantId },
    );
    await enqueueAiGenerateDraft({ incomingEmailId, tenantId, integrationId, draftId });

    console.log(`[PipelineOrchestrator] Draft ${draftId} context built, enqueued generation`);
}

// ─── Draft Generation ─────────────────────────────────────────────────────────

export async function runDraftGeneration(
    jobData: AiPipelineJobData,
    deps: OrchestratorDeps,
): Promise<void> {
    const { incomingEmailId, tenantId, integrationId, draftId: jobDraftId } = jobData;
    const { getDataFromDb, updateItemFromDb, models, pipelineConfig } = deps;
    const config = getAiEmailConfig();

    if (!config.enabled) {
        console.log("[PipelineOrchestrator] AI disabled, skipping draft generation");
        return;
    }

    const draft = await loadDraft({ draftId: jobDraftId, incomingEmailId, tenantId }, { getDataFromDb, models });
    if (!draft) {
        console.error(`[PipelineOrchestrator] Draft not found for draft generation (incomingEmailId: ${incomingEmailId})`);
        return;
    }

    const draftId = draft._id.toString();

    // Guard: skip if already past generation
    if (isAiDraftPastGeneration(draft.status)) {
        console.log(`[PipelineOrchestrator] Draft ${draftId} already past draft generation (${draft.status}), skipping`);
        return;
    }

    if (!draft.contextSnapshot) {
        await updateDraftStatusAndLog(draftId, "failed", { errorMessage: "Context snapshot missing — cannot generate draft" }, "Context snapshot missing", { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "failed", { updateItemFromDb, models, tenantId });
        return;
    }

    const email = await loadEmail(incomingEmailId, tenantId, { getDataFromDb, models });
    if (!email) {
        await updateDraftStatusAndLog(draftId, "failed", { errorMessage: "Incoming email not found" }, "Incoming email not found during draft generation", { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "failed", { updateItemFromDb, models, tenantId });
        return;
    }

    const tenant = await loadTenant(tenantId, { getDataFromDb, models });

    let draftParams: DraftGeneratorParams;
    try {
        draftParams = buildFittedDraftParams(email, draft, draft.contextSnapshot, tenant, pipelineConfig, config);
    } catch (err) {
        const message = getErrorField(err, "message") ?? "Draft prompt could not be built";
        await updateDraftStatusAndLog(draftId, "failed", { errorMessage: message }, `Draft generation not started: ${message}`, { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "failed", { updateItemFromDb, models, tenantId });
        return;
    }

    // "failed" (not "skipped") so the user can regenerate once the budget resets.
    if (!(await consumeTenantLlmBudget(tenantId))) {
        await updateDraftStatusAndLog(draftId, "failed", { errorMessage: LLM_BUDGET_EXHAUSTED_MESSAGE }, "Draft generation not started: tenant daily AI budget exhausted", { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "failed", { updateItemFromDb, models, tenantId });
        return;
    }

    try {
        const claimed = await deps.findOneAndUpdateInDb({
            category: "aiEmailDrafts",
            filter: { _id: draftId, tenantId, status: { $in: ["regenerating", "building_context"] } },
            update: { status: "generating" },
            models: deps.models,
        });
        if (!claimed) {
            console.log(`[PipelineOrchestrator] Draft ${draftId} already claimed by another job, skipping`);
            return;
        }
        await updateDraftStatusAndLog(draftId, "generating", {}, "Starting draft generation", { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "generating", { updateItemFromDb, models, tenantId });

        const llmClient = createLlmClient({ apiKey: config.apiKey, baseUrl: config.baseUrl });

        const draftResult = await generateDraft(draftParams, llmClient, config.draftModel);

        if (!draftResult.draftReply) {
            await updateDraftStatusAndLog(draftId, "failed", { errorMessage: "LLM returned empty draft" }, "Draft generation returned empty content", { updateItemFromDb, models, tenantId });
            await syncEmailAiStatus(incomingEmailId, "failed", { updateItemFromDb, models, tenantId });
            return;
        }

        await updateItemFromDb({
            id: draftId,
            category: "aiEmailDrafts",
            data: {},
            customUpdateField: {
                $set: {
                    status: "generating",
                    draftReply: draftResult.draftReply,
                    summary: draftResult.summary,
                    suggestedActions: draftResult.suggestedActions,
                    confidenceScore: draftResult.confidenceScore,
                    llmDraftTokens: draftResult.tokensUsed ?? 0,
                },
                $inc: { llmTokensUsed: draftResult.tokensUsed ?? 0 },
                $push: { auditLog: { $each: [makeAuditEntry("generating", `Draft generated (confidence: ${draftResult.confidenceScore})`)], $slice: -50 } },
            },
            models,
            filterValues: { tenantId },
        });
        await enqueueAiValidate({ incomingEmailId, tenantId, integrationId, draftId });

        console.log(`[PipelineOrchestrator] Draft ${draftId} generated, enqueued validation`);
    } catch (err) {
        const message = getErrorField(err, "message") ?? "Unknown error during draft generation";
        console.error(`[PipelineOrchestrator] Draft ${draftId} generation failed: ${message}`);
        await updateDraftStatusAndLog(draftId, "failed", { errorMessage: message }, `Draft generation failed: ${message}`, { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "failed", { updateItemFromDb, models, tenantId });
    }
}

// ─── Validation ───────────────────────────────────────────────────────────────

export async function runValidation(
    jobData: AiPipelineJobData,
    deps: OrchestratorDeps,
): Promise<void> {
    const { incomingEmailId, tenantId, draftId: jobDraftId } = jobData;
    const { getDataFromDb, updateItemFromDb, models } = deps;
    const config = getAiEmailConfig();

    if (!config.enabled) {
        console.log("[PipelineOrchestrator] AI disabled, skipping validation");
        return;
    }

    const draft = await loadDraft({ draftId: jobDraftId, incomingEmailId, tenantId }, { getDataFromDb, models });
    if (!draft) {
        console.error(`[PipelineOrchestrator] Draft not found for validation (incomingEmailId: ${incomingEmailId})`);
        return;
    }

    const draftId = draft._id.toString();

    // Guard: skip if already past validation
    if (isAiDraftPastValidation(draft.status)) {
        console.log(`[PipelineOrchestrator] Draft ${draftId} already past validation (${draft.status}), skipping`);
        return;
    }

    await updateDraftStatusAndLog(draftId, "validating", {}, "Starting validation", { updateItemFromDb, models, tenantId });
    await syncEmailAiStatus(incomingEmailId, "validating", { updateItemFromDb, models, tenantId });

    const email = await loadEmail(incomingEmailId, tenantId, { getDataFromDb, models });

    const allowedSources = await collectAllowedContactSources(draft, email, { getDataFromDb, models, pipelineConfig: deps.pipelineConfig, tenantId, config });
    const markerCheck = stripUntrustedMarkerLines(draft.draftReply ?? "");
    const draftReply = markerCheck.reply;
    const violations = validateResponse(
        {
            response: draftReply,
            summary: draft.summary ?? "",
            suggestedActions: draft.suggestedActions ?? [],
            confidence: draft.confidenceScore ?? 0,
            tokensUsed: draft.llmDraftTokens ?? 0,
        },
        { confidenceThreshold: config.confidenceThreshold },
    );
    if (markerCheck.violation) violations.push(markerCheck.violation);
    const leak = findUnverifiedContactDetails(draftReply, allowedSources);
    if (leak) violations.push(leak);

    const auditMsg = violations.length > 0
        ? `Validation complete with ${violations.length} violation(s)`
        : "Validation passed";

    await updateDraftStatusAndLog(
        draftId,
        "ready",
        // policyViolations is [String] in the model; objects fail the cast
        {
            policyViolations: violations.map(formatPolicyViolation),
            ...(markerCheck.violation ? { draftReply } : {}),
        },
        auditMsg,
        { updateItemFromDb, models, tenantId },
    );
    await syncEmailAiStatus(incomingEmailId, "ready", { updateItemFromDb, models, tenantId });

    console.log(`[PipelineOrchestrator] Draft ${draftId} ready (violations: ${violations.length})`);

    // Notify tenant owners/admins that the AI draft is ready for review.
    // Fire-and-forget: failures must not block the pipeline.
    // Idempotent via `deduplicationKey` — if stall recovery re-enters
    // runValidation, the unique index on (recipientId, deduplicationKey)
    // silently skips the duplicate.
    try {
        if (!email) {
            console.warn(
                `[PipelineOrchestrator] Draft ${draftId} ready but incoming email not found for notification`,
            );
        } else {
            const notificationJobPayload = {
                itemData: {
                    _id: incomingEmailId,
                    tenantId,
                    incomingEmailId,
                    draftId,
                    subject: email.subject || "(no subject)",
                    title: email.subject || "Email Draft",
                },
                hookConfig: {
                    recipients: { type: "roles", roles: ["owner", "admin"] },
                    notification: {
                        title: "AI Draft Ready",
                        message: "AI draft ready for: {subject}",
                        type: "info",
                        priority: "normal",
                        linkTo: { category: "incomingEmails", itemId: "incomingEmailId" },
                    },
                },
                userContext: {
                    // System-generated notification — no sender.
                    tenantId,
                },
                deduplicationKey: `aiDraft:ready:${draftId}`,
            };

            await QueueManager.addJob(
                "notifications",
                "SEND_NOTIFICATION",
                notificationJobPayload,
                { jobId: `ai_draft_ready_notify_${draftId}` },
            );
        }
    } catch (err) {
        console.error(
            `[PipelineOrchestrator] Failed to enqueue draft-ready notification for draft ${draftId}:`,
            getErrorField(err, "message") ?? err,
        );
    }
}

// ─── Send Reply ───────────────────────────────────────────────────────────────

export async function runSendReply(
    jobData: AiPipelineJobData,
    deps: OrchestratorDeps,
): Promise<void> {
    const { incomingEmailId, tenantId, integrationId, draftId: jobDraftId } = jobData;
    const { getDataFromDb, updateItemFromDb, models } = deps;

    const draft = await loadDraft({ draftId: jobDraftId, incomingEmailId, tenantId }, { getDataFromDb, models });
    if (!draft) {
        console.error(`[PipelineOrchestrator] Draft not found for send reply (incomingEmailId: ${incomingEmailId})`);
        return;
    }

    const draftId = draft._id.toString();

    // Atomic one-shot claim: transition to sending_in_progress to prevent duplicate sends.
    // sentMessageId: null ensures a completed send can never be re-claimed; sendClaimedAt: null
    // ensures a draft whose status was set back to "sending" by a stale concurrent update
    // cannot be claimed (and sent) a second time. Only regenerating clears sendClaimedAt.
    const claimed = await deps.findOneAndUpdateInDb({
        category: "aiEmailDrafts",
        filter: { _id: draftId, tenantId, status: "sending", sentMessageId: null, sendClaimedAt: null },
        update: { status: "sending_in_progress", sendClaimedAt: new Date() },
        models: deps.models,
    });
    if (!claimed) {
        console.log(`[PipelineOrchestrator] Draft ${draftId} already claimed or sent, skipping`);
        return;
    }

    const email = await loadEmail(incomingEmailId, tenantId, { getDataFromDb, models });
    if (!email) {
        await updateDraftStatusAndLog(draftId, "failed", { errorMessage: "Incoming email not found" }, "Incoming email not found during send", { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "failed", { updateItemFromDb, models, tenantId });
        return;
    }

    const integration = await loadIntegration(integrationId, tenantId, { getDataFromDb, models });
    if (!integration?.credentials) {
        await updateDraftStatusAndLog(draftId, "failed", { errorMessage: "Integration or OAuth credentials not found" }, "Integration or OAuth credentials not found", { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "failed", { updateItemFromDb, models, tenantId });
        return;
    }

    // Refresh token if expired (same pattern as emailIngestWorker)
    let credentials = integration.credentials;
    if (needsRefresh(credentials.tokenExpiry)) {
        const refreshResult = await refreshAccessToken(credentials.refreshToken);
        if (refreshResult.ok === false) {
            const errMsg = refreshResult.permanent
                ? "OAuth token permanently revoked"
                : `Token refresh failed: ${refreshResult.error}`;
            await updateDraftStatusAndLog(draftId, "failed", { errorMessage: errMsg }, errMsg, { updateItemFromDb, models, tenantId });
            await syncEmailAiStatus(incomingEmailId, "failed", { updateItemFromDb, models, tenantId });
            return;
        }
        credentials = refreshResult.tokens;
        await deps.updateItemFromDb({
            id: integrationId,
            category: "emailIntegrations",
            data: { credentials },
            models,
            filterValues: { tenantId },
        });
    }

    const replyBody = draft.editedReply || draft.draftReply;
    if (!replyBody) {
        await updateDraftStatusAndLog(draftId, "failed", { errorMessage: "No reply content to send" }, "No reply content found", { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "failed", { updateItemFromDb, models, tenantId });
        return;
    }

    const toAddress = senderAddressOf(email.from);
    if (!isSingleEmailAddress(toAddress)) {
        await updateDraftStatusAndLog(draftId, "failed", { errorMessage: INVALID_REPLY_RECIPIENT_MESSAGE }, INVALID_REPLY_RECIPIENT_MESSAGE, { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "failed", { updateItemFromDb, models, tenantId });
        return;
    }
    const messageId = email.messageId ?? "";

    let sentMessageId: string;
    try {
        const result = await sendGmailReply({
            tokens: credentials,
            to: toAddress,
            subject: email.subject ?? "",
            body: replyBody,
            inReplyTo: messageId,
            references: messageId,
            threadId: email.threadId ?? "",
        });
        sentMessageId = result.messageId;
    } catch (err) {
        const errMsg = getErrorField(err, "message") ?? String(err);
        console.error(`[PipelineOrchestrator] Draft ${draftId} send failed:`, errMsg);
        await updateDraftStatusAndLog(draftId, "failed", { errorMessage: errMsg }, `Send failed: ${errMsg}`, { updateItemFromDb, models, tenantId });
        await syncEmailAiStatus(incomingEmailId, "failed", { updateItemFromDb, models, tenantId });
        return;
    }

    // The customer has the email now: never fall back to "failed" (resendable via regenerate).
    await recordSentReply(draftId, sentMessageId, { ...deps, tenantId });
    await syncEmailAiStatus(incomingEmailId, "sent", { updateItemFromDb, models, tenantId });

    console.log(`[PipelineOrchestrator] Draft ${draftId} sent, gmailMessageId: ${sentMessageId}`);
}

/**
 * Persists the sent marker after a successful provider send. A non-null
 * sentMessageId makes the send claim un-reclaimable (also after regenerate),
 * so a job retry or a user resend cannot email the customer twice. If the
 * full write fails, a minimal write without the audit push is attempted; if
 * that fails too, the error is logged and rethrown (the draft keeps its
 * claim, so a retried job skips instead of re-sending).
 */
async function recordSentReply(
    draftId: string,
    sentMessageId: string,
    deps: Pick<OrchestratorDeps, "updateItemFromDb" | "findOneAndUpdateInDb" | "models"> & { tenantId: string | undefined },
): Promise<void> {
    const sentFields = { sentAt: new Date(), sentMessageId };
    try {
        await updateDraftStatusAndLog(draftId, "sent", sentFields, `Reply sent (gmailMessageId: ${sentMessageId})`, deps);
        return;
    } catch (err: unknown) {
        console.error(
            `[PipelineOrchestrator] Draft ${draftId} (tenant ${deps.tenantId}) was SENT (gmailMessageId: ${sentMessageId}) but recording it failed, retrying minimal write:`,
            err instanceof Error ? err.message : err,
        );
    }
    try {
        await deps.findOneAndUpdateInDb({
            category: "aiEmailDrafts",
            filter: { _id: draftId, tenantId: requireTenantId(deps.tenantId) },
            update: { status: "sent", ...sentFields },
            models: deps.models,
        });
    } catch (err: unknown) {
        console.error(
            `[PipelineOrchestrator] Draft ${draftId} (tenant ${deps.tenantId}) was SENT (gmailMessageId: ${sentMessageId}) but is still unrecorded; do NOT resend:`,
            err instanceof Error ? err.message : err,
        );
        throw err;
    }
}

// ─── Stalled Pipeline Recovery ────────────────────────────────────────────────

const STALLED_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_RETRY_COUNT = 8;
/** Stalled retries across all stages: the per-stage count resets on every stage change. */
export const MAX_TOTAL_RETRY_COUNT = 20;

const INTERMEDIATE_STATUSES = AiDraftStatusValues.filter(isAiDraftIntermediate);

/**
 * Stalled-sweep row. Its ids are forwarded unchanged into job payloads, so they
 * carry the payloads' JSON-plain string type (lean() yields ObjectIds here;
 * normalising them to strings is tracked separately).
 */
type StalledDraft = Omit<AiEmailDraft, "tenantId" | "incomingEmailId" | "integrationId">
    & Pick<AiPipelineJobData, "tenantId" | "incomingEmailId" | "integrationId">;

/** False only for an UpdateResult that matched nothing (mocks resolving undefined count as matched). */
function updateMatched(result: unknown): boolean {
    const matched = (result as { matchedCount?: unknown } | null | undefined)?.matchedCount;
    return typeof matched !== "number" || matched > 0;
}

function stalledFailureMessage(draft: StalledDraft, retryCount: number, totalRetries: number): string {
    if (draft.status === "sending_in_progress") {
        return "Send outcome unknown: check the Gmail Sent folder before regenerating this draft";
    }
    return retryCount > MAX_RETRY_COUNT
        ? `Exceeded max stalled retries (${retryCount})`
        : `Exceeded max total stalled retries across pipeline stages (${totalRetries})`;
}

async function markStalledDraftFailed(
    draft: StalledDraft,
    message: string,
    deps: Pick<OrchestratorDeps, "updateItemFromDb" | "models">,
): Promise<void> {
    // Compare-and-set on the stalled status: a draft that just moved on
    // (e.g. recorded as `sent`) must never be overwritten as failed.
    await deps.updateItemFromDb({
        id: draft._id.toString(),
        category: "aiEmailDrafts",
        data: {},
        customUpdateField: {
            $set: { status: "failed", errorMessage: message },
            $push: { auditLog: { $each: [makeAuditEntry("failed", `Stalled recovery: ${message}`)], $slice: -50 } },
        },
        models: deps.models,
        filterValues: { tenantId: draft.tenantId, status: draft.status },
    });
}

/**
 * Counts one stalled retry, conditional on the draft still being exactly as the
 * sweep read it (status, retry stage and count). False = it moved on (or a
 * concurrent sweep counted it): do not re-enqueue.
 */
async function claimStalledRetry(
    draft: StalledDraft,
    retryCount: number,
    deps: Pick<OrchestratorDeps, "updateItemFromDb" | "models">,
): Promise<boolean> {
    const { status } = draft;
    const result = await deps.updateItemFromDb({
        id: draft._id.toString(),
        category: "aiEmailDrafts",
        data: {},
        customUpdateField: {
            $set: { retryCount: retryCount + 1, retryStage: status },
            $inc: { totalRetryCount: 1 },
            $push: { auditLog: { $each: [makeAuditEntry(status, `Stalled recovery: re-enqueueing ${status}`)], $slice: -50 } },
        },
        models: deps.models,
        filterValues: {
            tenantId: draft.tenantId,
            status,
            retryStage: draft.retryStage ?? null,
            retryCount: draft.retryCount ?? null,
        },
    });
    return updateMatched(result);
}

export async function recoverStalledDrafts(deps: OrchestratorDeps): Promise<void> {
    const { getDataFromDb, models } = deps;

    const cutoff = new Date(Date.now() - STALLED_TIMEOUT_MS);

    // Cross-tenant query — intentionally omits tenantId (system-level recovery operation)
    const stalledDrafts = (await getDataFromDb<StalledDraft>({
        category: "aiEmailDrafts",
        data: {
            status: { $in: INTERMEDIATE_STATUSES },
            updatedAt: { $lt: cutoff },
        },
        models,
        unbounded: true, // recovery sweep: must see every row, not DB_MAX_QUERY_LIMIT
    })) ?? [];

    if (!stalledDrafts.length) {
        console.log("[PipelineOrchestrator] No stalled drafts found");
        return;
    }

    console.log(`[PipelineOrchestrator] Found ${stalledDrafts.length} stalled draft(s), recovering...`);

    for (const draft of stalledDrafts) {
        const draftId = draft._id.toString();
        const { tenantId, incomingEmailId, integrationId, status } = draft;
        // Retries are counted per pipeline stage: retries spent in an earlier
        // stage must not fail a later one (e.g. a send that stalls once). The
        // total across stages bounds a draft bouncing between stages.
        const retryCount = draft.retryStage === status ? (draft.retryCount ?? 0) : 0;
        const totalRetries = draft.totalRetryCount ?? 0;

        if (retryCount > MAX_RETRY_COUNT || totalRetries >= MAX_TOTAL_RETRY_COUNT) {
            const message = stalledFailureMessage(draft, retryCount, totalRetries);
            console.warn(`[PipelineOrchestrator] Draft ${draftId} marked failed: ${message}`);
            await markStalledDraftFailed(draft, message, deps);
            continue;
        }

        if (!(await claimStalledRetry(draft, retryCount, deps))) {
            console.log(`[PipelineOrchestrator] Draft ${draftId} changed since the stalled sweep read it (${status}), not re-enqueued`);
            continue;
        }

        // Release the fairness slot before re-enqueueing so the recovered job
        // can acquire it immediately instead of waiting for TTL expiry.
        try {
            await releaseAiPipelineTenantSlot(tenantId);
        } catch (err) {
            console.warn(`[PipelineOrchestrator] Failed to release fairness slot for tenant ${tenantId}:`, getErrorField(err, "message"));
        }

        if (status === "classifying") {
            await enqueueAiClassify({ incomingEmailId, tenantId, integrationId });
        } else if (status === "regenerating") {
            await enqueueAiGenerateDraft({ incomingEmailId, tenantId, integrationId, draftId });
        } else if (status === "building_context") {
            await enqueueAiBuildContext({ incomingEmailId, tenantId, integrationId, draftId });
        } else if (status === "generating") {
            await enqueueAiGenerateDraft({ incomingEmailId, tenantId, integrationId, draftId });
        } else if (status === "validating") {
            await enqueueAiValidate({ incomingEmailId, tenantId, integrationId, draftId });
        } else if (status === "sending") {
            await enqueueAiSendReply({ incomingEmailId, tenantId, integrationId, draftId });
        }

        console.log(`[PipelineOrchestrator] Re-enqueued ${status} step for draft ${draftId}`);
    }
}
