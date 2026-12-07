// Client-safe exports from @moix197/email-integrations
// Types and pure helpers only - no server-side dependencies
export { getErrorField, isDuplicateKeyError } from "./src/helpers/errorFields";
export type { EmailIntegrationsConfig, OAuthTokens, TokenRefreshResult } from "./src/config";
export type {
    EmailIngestJobData,
    GmailWatchRenewalJobData,
    EmailIngestQueueJobData,
    DocumentId,
    EmailIntegration,
    IncomingEmail,
    ModelRegistry,
    DbReadQuery,
    GetDataFromDbFn,
    DbUpdateArgs,
    UpdateItemFromDbFn,
    DbInsertArgs,
    AddItemToDbFn,
    SendEmailsArgs,
    SendEmailsFn,
} from "./src/types";
