import type { NotificationDigestStore } from "@moix197/helpers/src/types/notificationDigest";

export interface DigestItem {
    title: string;
    message: string;
    /** Notification type (`info`, `success`, `warning`, `error`): colours the item. */
    type?: string;
    url: string;
}

export interface DigestWorkspace {
    name: string;
    url: string;
    items: DigestItem[];
}

/** One person's summary: everything in it is theirs, from workspaces they can open. */
export interface NotificationDigest {
    to: string;
    userName: string;
    locale: string;
    /** Unread notifications in total; `workspaces` may hold only the newest of them. */
    count: number;
    /** Where "open" leads. */
    url: string;
    /** Where the person can turn the summary on and off, signed in. */
    settingsUrl: string;
    /** Work without signing in: `page` asks first, `oneClick` takes the POST of mail programs (RFC 8058). */
    unsubscribe: { page: string; oneClick: string };
    workspaces: DigestWorkspace[];
}

export interface LoadDigestsParams {
    /** The people to look at, each with the moment their summary starts. */
    since: ReadonlyMap<string, Date>;
    cutoff: Date;
    /** People with fewer unread notifications are left out. */
    minNotifications: number;
}

/** What the app provides: who exists, what they may see, and the bookkeeping. */
export interface NotificationDigestDeps {
    /** The setting that switches the summary off, read at every run. */
    isEnabled(): boolean;
    /** Why the summary can't be sent as configured, or undefined when it can. */
    findSetupProblem(): string | undefined;
    store: NotificationDigestStore;
    /** User ids in ascending order, after `afterUserId`; an empty list ends the run. */
    listUserIds(afterUserId: string | undefined, limit: number): Promise<string[]>;
    /** Only the people who have something to read and may still receive it. */
    loadDigests(params: LoadDigestsParams): Promise<Map<string, NotificationDigest>>;
    /** Stop starting new sends after this long; a later run goes on from there. */
    maxRunMs?: number;
    now?: () => Date;
    sleep?: (ms: number) => Promise<void>;
}

export interface DigestJobResult {
    success: boolean;
    emailsSent: number;
    emailsFailed: number;
    duration: number;
    message: string;
}
