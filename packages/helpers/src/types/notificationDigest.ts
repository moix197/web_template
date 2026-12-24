/** The contract between the daily summary's bookkeeping (`@moix197/db`) and its sender (`@moix197/mailer`). */

export interface NotificationDigestRunState {
    /** Notifications up to here belong to this period, however late a run is. */
    cutoff: Date;
    /** Up to where the last finished run looked; undefined on the very first one. */
    previousCutoff?: Date;
    /** Everyone up to this user id has been handled. */
    cursor?: string;
    scannedAt?: Date;
    completedAt?: Date;
}

/**
 * Bookkeeping of the daily notification summary, shared by every app instance.
 * `period` is a sortable day (`2026-12-24`). Exactly one caller wins `claim`
 * for a person and period, and only a summary that surely did not go out
 * (`failed`) can be claimed again.
 */
export interface NotificationDigestStore {
    openRun(period: string): Promise<NotificationDigestRunState>;
    advanceRun(period: string, userId: string): Promise<void>;
    finishScan(period: string): Promise<void>;
    completeRun(period: string): Promise<void>;
    /** Where each person's last summary ended. */
    readCovered(userIds: readonly string[]): Promise<Map<string, Date>>;
    claim(userId: string, period: string, since: Date): Promise<boolean>;
    claimRetry(userId: string, period: string): Promise<boolean>;
    markSent(userId: string, period: string, coveredUntil: Date): Promise<void>;
    markSkipped(userId: string, period: string): Promise<void>;
    /** `countAttempt: false` when the server never judged this message. */
    markFailed(userId: string, period: string, options: { countAttempt: boolean }): Promise<void>;
    listFailed(period: string, afterUserId: string | undefined, limit: number): Promise<string[]>;
    /** A summary of the period can still go out: one to retry, or one another run is sending. */
    hasOpen(period: string): Promise<boolean>;
}
