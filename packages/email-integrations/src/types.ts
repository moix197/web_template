// ============================================================================
// Email Ingest Job Data — domain type owned by email-integrations package
// ============================================================================

export interface EmailIngestJobData {
    type: "EMAIL_INGEST";
    integrationId: string;
    historyId: string;
}

// ============================================================================
// Gmail Watch Renewal Job Data
// ============================================================================

export interface GmailWatchRenewalJobData {
    jobType: "gmail-watch-renewal";
    tenantId: string;
}
