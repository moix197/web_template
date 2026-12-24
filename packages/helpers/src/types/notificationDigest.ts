/** The contract between the daily summary's bookkeeping (`@moix197/db`) and its sender (`@moix197/mailer`). */

/** A period goes through everyone by id: from `startAfter` to the end (lap 0), then from the start up to it (lap 1). */
export interface DigestPosition {
    lap: 0 | 1;
    userId: string;
}

export interface NotificationDigestRunState {
    /** Notifications up to here belong to this period, however late a run is. */
    cutoff: Date;
    /** The cutoff of the oldest run still on record: this one's own on the very first run. */
    firstCutoff: Date;
    /** Where this period began: after the last person the previous one reached, if it was cut short. */
    startAfter?: string;
    /** Everyone up to here has been handled. */
    position?: DigestPosition;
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
    advanceRun(period: string, position: DigestPosition): Promise<void>;
    finishScan(period: string): Promise<void>;
    completeRun(period: string): Promise<void>;
    /** Where each person's last summary ended. */
    readCovered(userIds: readonly string[]): Promise<Map<string, Date>>;
    /** `since`: where the summary starts. False too when an earlier period's one is on its way or reaches past it. */
    claim(userId: string, period: string, since: Date): Promise<boolean>;
    /** Again within `period`, for a `failed` one; a refused one only after a while. */
    claimRetry(userId: string, period: string): Promise<boolean>;
    markSent(userId: string, period: string, coveredUntil: Date): Promise<void>;
    markSkipped(userId: string, period: string): Promise<void>;
    /** `countAttempt: false` when the server never judged this message. */
    markFailed(userId: string, period: string, options: { countAttempt: boolean }): Promise<void>;
    listFailed(period: string, afterUserId: string | undefined, limit: number): Promise<string[]>;
    /** A summary of the period can still go out: one to retry, now or later, or one another run is sending. */
    hasOpen(period: string): Promise<boolean>;
}
