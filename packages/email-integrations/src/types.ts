import type { HookDbModels } from "@moix197/server-helpers";
import type {
    AiDraftStatus,
    ConnectionStatus,
    EmailIngestionStatus,
    IntegrationSyncStatus,
    MailboxStatus,
} from "@moix197/helpers";
import type { OAuthTokens } from "./config";
import type { ParsedEmailAddress } from "./helpers/emailAddress";
import type { NormalizedEmail } from "./providers/gmail/messageNormalizer";

// ============================================================================
// Email Ingest Job Data — domain type owned by email-integrations package
// ============================================================================

export interface EmailIngestJobData {
    type: "EMAIL_INGEST";
    integrationId: string;
    historyId: string;
    /** Tenant the push resolved the integration in; pins the worker's lookup. */
    tenantId?: string;
}

// ============================================================================
// Gmail Watch Renewal Job Data (scheduled job payload)
// ============================================================================

export interface GmailWatchRenewalJobData {
    jobType: "gmail-watch-renewal";
    tenantId: string;
    jobName?: string;
    data?: Record<string, unknown>;
}

/** Every payload the email_ingest queue carries. */
export type EmailIngestQueueJobData = EmailIngestJobData | GmailWatchRenewalJobData;

/**
 * Whether a tenant has the `gmail` feature (its industry's features; injected
 * by the app). False: ingest and watch renewal skip the tenant without error
 * or retry. Rejects on a DB error, so the job retries.
 */
export type TenantFeatureCheck = (tenantId: string) => Promise<boolean>;

// ============================================================================
// Stored documents (shape of the base-app Mongoose models, read via lean())
// ============================================================================

/** A Mongo id: an ObjectId as read from the DB, or its string form. */
export type DocumentId = string | { toString(): string };

/** `emailIntegrations` document. */
export type EmailIntegration = {
    _id: DocumentId;
    tenantId: DocumentId;
    provider: "gmail";
    status: ConnectionStatus;
    disconnectReason?: "token_revoked" | "manual";
    email: string;
    /** Decrypted by the model's post-find hook. */
    credentials: OAuthTokens;
    historyId: string | null;
    watchExpiry: Date | null;
    scopes?: string[];
    syncStatus: IntegrationSyncStatus;
    createdAt?: Date;
    updatedAt?: Date;
};

/** `incomingEmails` document. */
export type IncomingEmail = {
    _id: DocumentId;
    tenantId: DocumentId;
    integrationId: DocumentId;
    integrationEmail: string | null;
    provider: "gmail";
    messageId: string;
    threadId: string | null;
    /** Stored as an object; readers also accept a bare address string. */
    from: ParsedEmailAddress | string;
    to: ParsedEmailAddress[];
    subject: string | null;
    bodyText: string | null;
    bodyHtml: string | null;
    snippet: string | null;
    receivedAt: Date | null;
    mailboxStatus: MailboxStatus;
    ingestionStatus: EmailIngestionStatus;
    ingestionError?: string;
    aiDraftStatus: AiDraftStatus | null;
    mailboxFolder: "inbox" | "discarded";
    historyId: string | null;
    rawMetadata: NormalizedEmail["rawMetadata"];
    createdAt?: Date;
    updatedAt?: Date;
};

// ============================================================================
// Injected DB / mailer functions (implemented by @moix197/db and @moix197/mailer)
// ============================================================================

/**
 * Model registry (`basicModels`): only forwarded to the injected db functions
 * and the hook engine. The same type as `@moix197/payments`' `ModelRegistry`:
 * `@moix197/db`'s structural `Models`, reached through the hook engine's
 * `HookDbModels` (this package depends on server-helpers, not on db).
 */
export type ModelRegistry = HookDbModels;

export interface DbReadQuery {
    category: string;
    data: Record<string, unknown>;
    models: ModelRegistry;
    limit?: number;
    sort?: Record<string, 1 | -1>;
    /** Opt out of the DB_MAX_QUERY_LIMIT cap (sweeps). */
    unbounded?: boolean;
}

/** `getDataFromDb`; `TDoc` is the stored document shape of `category`. */
export type GetDataFromDbFn = <TDoc>(query: DbReadQuery) => Promise<TDoc[] | null>;

export interface DbUpdateArgs {
    id: string;
    category: string;
    data: Record<string, unknown>;
    models: ModelRegistry;
    filterValues?: Record<string, unknown>;
    /** Raw update operators ($set/$push/$inc...) used instead of `data`. */
    customUpdateField?: Record<string, unknown>;
}

export type UpdateItemFromDbFn = (args: DbUpdateArgs) => Promise<unknown>;

export interface DbInsertArgs {
    category: string;
    data: Record<string, unknown>;
    models: ModelRegistry;
}

/** `addItemToDb`; resolves to the inserted document. */
export type AddItemToDbFn = <TDoc extends object>(args: DbInsertArgs) => Promise<TDoc>;

export interface SendEmailsArgs {
    recipients: string[];
    subject: string;
    body: string;
    strategy: "auto" | "sequential" | "batch" | "queue";
    models: ModelRegistry;
}

export type SendEmailsFn = (args: SendEmailsArgs) => Promise<unknown>;
