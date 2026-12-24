// Scheduled Job Helpers
// Business logic for global recurring jobs

import { getMailConfig } from "../config";
import { sendCustomEmail } from "../mailer";
import { processInBatchesWithProgress } from "@moix197/helpers";
import { logger } from "@moix197/observability/server";
import { resolveTenantLanguage } from "@moix197/i18n/server";
import { translateString } from "@moix197/i18n";
import { escapeHtml } from "@moix197/helpers/src/escapeHtml";

/**
 * Dependencies for scheduled jobs
 */
export interface ScheduledJobDependencies {
    getDataFromDb: <TDoc>(query: ScheduledJobQuery) => Promise<TDoc[] | null>;
    models: Record<string, unknown>;
    systemTenantId: string;
}

/** System-wide sweep query issued by the digest jobs. */
export interface ScheduledJobQuery {
    category: string;
    models: Record<string, unknown>;
    tenantId: null;
    unbounded: boolean;
    generalFilters: Record<string, unknown>;
    populate: Array<{ path: string }>;
}

/** Populated tenant fields the digests read. */
interface DigestTenant {
    slug?: string;
    language?: string | null;
}

/** Populated `userTenants` document used as the digest recipient. */
interface DigestUser {
    _id?: { toString(): string };
    display?: { name?: string; email?: string };
}

interface DigestNotification {
    recipientId?: DigestUser;
    tenantId?: DigestTenant;
    type?: string;
    title?: string;
    message?: string;
    relatedItem?: { category?: string; itemId?: unknown };
}

interface DigestTask {
    _id?: unknown;
    title?: string;
    priority?: string;
    status?: string;
    dueAt?: string | number | Date;
    tenantId?: DigestTenant;
    assignees?: Array<{ subjectId?: DigestUser }>;
}

/** A digest group always holds at least the row that created it. */
type NonEmptyArray<T> = [T, ...T[]];

/** Optional job options (`data` of the scheduled job); numbers may arrive as strings. */
type DigestJobData = Record<string, unknown>;

function numberOr(value: unknown, fallback: number): number {
    return Number(value) || fallback;
}

// ---------------------------------------------------------------------------
// Pure content builders — exported for unit-testing without DB or mailer calls
// ---------------------------------------------------------------------------

/**
 * Returns the {en, es} translatable content strings for the notification digest
 * email. Plural forms are resolved at build-time from `count`.
 *
 * NOTE: The tenantId populate at the query site uses `{ path: "tenantId" }` with
 * no `select` projection, so `tenantId.language` is always available on the
 * populated document. If a future change adds a `select` projection to that
 * populate call, this assumption breaks and locale will silently fall back to "en".
 */
export function buildNotificationDigestContent(userName: string, count: number) {
    const plural = count > 1;
    return {
        subject: {
            en: `You have ${count} unread notification${plural ? "s" : ""}`,
            es: `Tienes ${count} ${plural ? "notificaciones" : "notificación"} sin leer`,
        },
        greeting: {
            en: `Hi ${userName}, you have ${count} unread notification${plural ? "s" : ""}`,
            es: `Hola ${userName}, tienes ${count} ${plural ? "notificaciones" : "notificación"} sin leer`,
        },
        digestTitle: {
            en: "📬 Your Daily Digest",
            es: "📬 Tu Resumen Diario",
        },
        viewLabel: {
            en: "View",
            es: "Ver",
        },
        viewAllLabel: {
            en: "View All Notifications",
            es: "Ver Todas las Notificaciones",
        },
        moreLabel: (remaining: number): { en: string; es: string } => ({
            en: `+ ${remaining} more notification${remaining > 1 ? "s" : ""}`,
            es: `+ ${remaining} ${remaining > 1 ? "notificaciones" : "notificación"} más`,
        }),
        footerNote: {
            en: "You're receiving this because you have unread notifications. To manage notification preferences, visit your account settings.",
            es: "Recibes esto porque tienes notificaciones sin leer. Para gestionar tus preferencias, visita la configuración de tu cuenta.",
        },
    };
}

/**
 * Returns the {en, es} translatable content strings for the tasks digest email.
 * Plural forms are resolved at build-time from `count`.
 *
 * NOTE: The tenantId populate at the query site uses `{ path: "tenantId" }` with
 * no `select` projection, so `tenantId.language` is always available on the
 * populated document. If a future change adds a `select` projection to that
 * populate call, this assumption breaks and locale will silently fall back to "en".
 */
export function buildTasksDigestContent(userName: string, count: number) {
    const plural = count > 1;
    return {
        subject: {
            en: `You have ${count} upcoming task${plural ? "s" : ""}`,
            es: `Tienes ${count} tarea${plural ? "s" : ""} próxima${plural ? "s" : ""}`,
        },
        greeting: {
            en: `Hi ${userName}, you have ${count} task${plural ? "s" : ""} that need${count === 1 ? "s" : ""} your attention`,
            es: `Hola ${userName}, tienes ${count} tarea${plural ? "s" : ""} que ${count === 1 ? "requiere" : "requieren"} tu atención`,
        },
        digestTitle: {
            en: "📋 Your Upcoming Tasks",
            es: "📋 Tus Tareas Próximas",
        },
        dueLabel: {
            en: "Due:",
            es: "Vence:",
        },
        priorityLabel: {
            en: "Priority:",
            es: "Prioridad:",
        },
        statusLabel: {
            en: "Status:",
            es: "Estado:",
        },
        viewTaskLabel: {
            en: "View Task",
            es: "Ver Tarea",
        },
        viewAllLabel: {
            en: "View All Tasks",
            es: "Ver Todas las Tareas",
        },
        moreLabel: (remaining: number): { en: string; es: string } => ({
            en: `+ ${remaining} more task${remaining > 1 ? "s" : ""}`,
            es: `+ ${remaining} tarea${remaining > 1 ? "s" : ""} más`,
        }),
        footerNote: {
            en: "You're receiving this because you have tasks due soon or assigned to you. To manage email preferences, visit your account settings.",
            es: "Recibes esto porque tienes tareas próximas o asignadas a ti. Para gestionar tus preferencias, visita la configuración de tu cuenta.",
        },
    };
}

/**
 * Send daily notification digest to users with unread notifications
 *
 * Process:
 * 1. Query notifications table for unread notifications
 * 2. Group by recipientId (user)
 * 3. For each user with unread notifications:
 *    - Fetch user details
 *    - Generate email digest HTML
 *    - Send email
 *
 * @param deps - Database and model dependencies
 * @param jobData - Optional job configuration (minNotifications threshold)
 * @returns Result with count of emails sent
 */
export async function sendDailyNotificationDigest(
    deps: ScheduledJobDependencies,
    jobData?: DigestJobData
): Promise<{ success: boolean; emailsSent: number; emailsFailed: number; duration: number; message: string }> {
    const { getDataFromDb, models } = deps;
    const minNotifications = numberOr(jobData?.minNotifications, 1);

    try {
        logger.info("[ScheduledJobs] Starting daily notification digest job...");

        // Step 1: Get all unread notifications
        // NOTE: { path: "tenantId" } has no `select` projection — full tenant doc is
        // fetched, so tenantId.language is always present for locale resolution.
        const unreadNotifications = await getDataFromDb<DigestNotification>({
            category: "notifications",
            models,
            tenantId: null, // System-wide query (across all tenants)
            unbounded: true, // cron sweep: must see every row, not DB_MAX_QUERY_LIMIT
            generalFilters: {
                read: false,
            },
            populate: [
                { path: "recipientId" }, // Populate user details
                { path: "tenantId" }, // Populate tenant for link generation
            ],
        });

        if (!unreadNotifications || unreadNotifications.length === 0) {
            logger.info("[ScheduledJobs] No unread notifications found, skipping digest");
            return {
                success: true,
                emailsSent: 0,
                emailsFailed: 0,
                duration: 0,
                message: "No unread notifications",
            };
        }

        logger.info("[ScheduledJobs] Found unread notifications", { count: unreadNotifications.length });

        // Step 2: Group notifications by user (recipientId)
        const notificationsByUser = new Map<string, NonEmptyArray<DigestNotification>>();

        for (const notification of unreadNotifications) {
            const userId = notification.recipientId?._id?.toString();
            if (!userId) continue; // Skip if recipient not found

            const userNotifications = notificationsByUser.get(userId);
            if (userNotifications) userNotifications.push(notification);
            else notificationsByUser.set(userId, [notification]);
        }

        logger.info("[ScheduledJobs] Grouped notifications by user", { userCount: notificationsByUser.size });

        // Step 3: Prepare users for batch processing
        const usersToEmail: Array<{
            userId: string;
            user: DigestUser;
            email: string;
            notifications: NonEmptyArray<DigestNotification>;
        }> = [];

        for (const [userId, notifications] of notificationsByUser.entries()) {
            // Skip if below threshold
            if (notifications.length < minNotifications) {
                logger.debug("[ScheduledJobs] User below notification threshold, skipping", {
                    notificationCount: notifications.length,
                    threshold: minNotifications,
                });
                continue;
            }

            const user = notifications[0].recipientId; // UserTenant already populated

            const email = user?.display?.email;
            if (!user || !email) {
                logger.warn("[ScheduledJobs] User has no email in display field, skipping");
                continue;
            }

            usersToEmail.push({ userId, user, email, notifications });
        }

        logger.info("[ScheduledJobs] Preparing to send digest emails", { emailCount: usersToEmail.length });

        // Step 4: Send emails in parallel batches (50 at a time)
        const { results, summary } = await processInBatchesWithProgress(
            usersToEmail,
            async (userInfo) => {
                const { user, email, notifications } = userInfo;

                // Resolve locale from the already-populated tenant doc — no extra DB fetch.
                // resolveTenantLanguage falls back to "en" if tenant.language is missing.
                const tenant = notifications[0].tenantId;
                const locale = resolveTenantLanguage(tenant);

                const userName = user.display?.name || user.display?.email?.split("@")[0];
                const content = buildNotificationDigestContent(escapeHtml(userName), notifications.length);

                // Generate digest email HTML
                const emailHtml = generateNotificationDigestEmail(user, notifications, locale);

                // Send email — subject resolved to plain string before the mailer call
                const result = await sendCustomEmail({
                    to: email,
                    subject: translateString(content.subject, locale),
                    html: emailHtml,
                });

                logger.info("[ScheduledJobs] Sent digest email", {
                    to: "[REDACTED]",
                    notificationCount: notifications.length,
                });

                return result;
            },
            {
                batchSize: 50, // Process 50 emails concurrently
                onProgress: (current, total) => {
                    if (current % 50 === 0 || current === total) {
                        logger.debug("[ScheduledJobs] Digest progress", {
                            current,
                            total,
                            percent: Math.round((current / total) * 100),
                        });
                    }
                },
            }
        );

        logger.info("[ScheduledJobs] Notification digest job completed", {
            durationMs: summary.duration,
            total: summary.total,
            successful: summary.successful,
            failed: summary.failed,
        });

        return {
            success: true,
            emailsSent: summary.successful,
            emailsFailed: summary.failed,
            duration: summary.duration,
            message: `Sent ${summary.successful} digest emails (${summary.failed} failed)`,
        };
    } catch (error) {
        logger.error("[ScheduledJobs] Notification digest job failed", { error: String(error) });
        throw error;
    }
}

/**
 * Send daily tasks digest to users with unassigned or upcoming tasks
 *
 * Process:
 * 1. Query tasks where user is assignee or team member
 * 2. Group by user
 * 3. Send digest email for tasks due soon or unassigned
 *
 * @param deps - Database and model dependencies
 * @param jobData - Optional job configuration (daysAhead threshold)
 * @returns Result with count of emails sent
 */
export async function sendDailyTasksDigest(
    deps: ScheduledJobDependencies,
    jobData?: DigestJobData
): Promise<{ success: boolean; emailsSent: number; emailsFailed: number; duration: number; message: string }> {
    const { getDataFromDb, models } = deps;
    const daysAhead = numberOr(jobData?.daysAhead, 7); // Tasks due within next 7 days

    if (!Object.hasOwn(models, "tasks")) {
        logger.info("[ScheduledJobs] This app has no tasks category, skipping digest");
        return { success: true, emailsSent: 0, emailsFailed: 0, duration: 0, message: "No tasks category" };
    }

    try {
        logger.info("[ScheduledJobs] Starting daily tasks digest job...");

        // Calculate date range (tasks due within next X days)
        const now = new Date();
        const futureDate = new Date();
        futureDate.setDate(now.getDate() + daysAhead);

        // Step 1: Get upcoming tasks
        // NOTE: { path: "tenantId" } has no `select` projection — full tenant doc is
        // fetched, so tenantId.language is always present for locale resolution.
        const upcomingTasks = await getDataFromDb<DigestTask>({
            category: "tasks",
            models,
            tenantId: null, // System-wide query
            unbounded: true, // cron sweep: must see every row, not DB_MAX_QUERY_LIMIT
            generalFilters: {
                $or: [
                    {
                        // Tasks due soon
                        dueAt: {
                            $gte: now,
                            $lte: futureDate,
                        },
                        status: { $ne: "completed" },
                    },
                    {
                        // Unassigned urgent tasks
                        status: "pending",
                        priority: "high",
                        assignees: { $size: 0 },
                    },
                ],
            },
            populate: [
                { path: "assignees.subjectId" }, // Populate assignees
                { path: "tenantId" }, // Populate tenant for links
            ],
        });

        if (!upcomingTasks || upcomingTasks.length === 0) {
            logger.info("[ScheduledJobs] No upcoming tasks found, skipping digest");
            return {
                success: true,
                emailsSent: 0,
                emailsFailed: 0,
                duration: 0,
                message: "No upcoming tasks",
            };
        }

        logger.info("[ScheduledJobs] Found upcoming tasks", { count: upcomingTasks.length });

        // Step 2: Group tasks by assignee
        const tasksByUser = new Map<string, NonEmptyArray<DigestTask>>();

        for (const task of upcomingTasks) {
            // Add task for each assignee
            if (task.assignees && task.assignees.length > 0) {
                for (const assignee of task.assignees) {
                    const userId = assignee.subjectId?._id?.toString();
                    if (!userId) continue;

                    const userTasks = tasksByUser.get(userId);
                    if (userTasks) userTasks.push(task);
                    else tasksByUser.set(userId, [task]);
                }
            }
        }

        logger.info("[ScheduledJobs] Grouped tasks by user", { userCount: tasksByUser.size });

        // Step 3: Prepare users for batch processing
        const usersToEmail: Array<{ userId: string; user: DigestUser; email: string; tasks: NonEmptyArray<DigestTask> }> = [];

        for (const [userId, tasks] of tasksByUser.entries()) {
            const user = tasks[0].assignees?.find(
                (a) => a.subjectId?._id?.toString() === userId
            )?.subjectId;

            const email = user?.display?.email;
            if (!user || !email) {
                logger.warn("[ScheduledJobs] User has no email in display field, skipping");
                continue;
            }

            usersToEmail.push({ userId, user, email, tasks });
        }

        logger.info("[ScheduledJobs] Preparing to send task digest emails", { emailCount: usersToEmail.length });

        // Step 4: Send emails in parallel batches
        const { results, summary } = await processInBatchesWithProgress(
            usersToEmail,
            async (userInfo) => {
                const { user, email, tasks } = userInfo;

                // Resolve locale from the already-populated tenant doc — no extra DB fetch.
                // resolveTenantLanguage falls back to "en" if tenant.language is missing.
                const tenant = tasks[0].tenantId;
                const locale = resolveTenantLanguage(tenant);

                const userName = user.display?.name || user.display?.email?.split("@")[0];
                const content = buildTasksDigestContent(escapeHtml(userName), tasks.length);

                // Generate digest email HTML
                const emailHtml = generateTasksDigestEmail(user, tasks, locale);

                // Send email — subject resolved to plain string before the mailer call
                const result = await sendCustomEmail({
                    to: email,
                    subject: translateString(content.subject, locale),
                    html: emailHtml,
                });

                logger.info("[ScheduledJobs] Sent tasks digest email", {
                    to: "[REDACTED]",
                    taskCount: tasks.length,
                });

                return result;
            },
            {
                batchSize: 50,
                onProgress: (current, total) => {
                    if (current % 50 === 0 || current === total) {
                        logger.debug("[ScheduledJobs] Tasks digest progress", {
                            current,
                            total,
                            percent: Math.round((current / total) * 100),
                        });
                    }
                },
            }
        );

        logger.info("[ScheduledJobs] Tasks digest job completed", {
            durationMs: summary.duration,
            total: summary.total,
            successful: summary.successful,
            failed: summary.failed,
        });

        return {
            success: true,
            emailsSent: summary.successful,
            emailsFailed: summary.failed,
            duration: summary.duration,
            message: `Sent ${summary.successful} task digest emails (${summary.failed} failed)`,
        };
    } catch (error) {
        logger.error("[ScheduledJobs] Tasks digest job failed", { error: String(error) });
        throw error;
    }
}

/**
 * Generate HTML email for notification digest
 *
 * @param user - User object with name and email
 * @param notifications - Array of unread notifications
 * @param locale - Resolved locale for this recipient's tenant
 * @returns HTML string
 */
function generateNotificationDigestEmail(
    user: DigestUser,
    notifications: DigestNotification[],
    locale: string
): string {
    const userName = user.display?.name || user.display?.email?.split("@")[0];
    const baseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000";
    const content = buildNotificationDigestContent(escapeHtml(userName), notifications.length);

    // Build notification list HTML
    const notificationListHtml = notifications
        .slice(0, 10) // Limit to 10 most recent
        .map((notif) => {
            const tenantSlug = notif.tenantId?.slug || "dashboard";
            const linkHtml = notif.relatedItem?.category
                ? `
                <a href="${baseUrl}/dashboard/${escapeHtml(tenantSlug)}/${escapeHtml(notif.relatedItem.category)}/${escapeHtml(notif.relatedItem.itemId)}"
                   style="color: ${getMailConfig().accentColor}; text-decoration: none; font-weight: 500;">
                    ${translateString(content.viewLabel, locale)} &rarr;
                </a>
            `
                : "";

            const typeColor: Record<string, string> = {
                success: "#10b981",
                error: "#ef4444",
                warning: "#f59e0b",
                info: "#3b82f6",
            };
            const selectedTypeColor = typeColor[notif.type ?? ""] || "#3b82f6";

            return `
                <div style="padding: 12px; border-left: 3px solid ${selectedTypeColor}; background: #f9fafb; margin-bottom: 8px;">
                    <div style="font-weight: 600; color: #111827; margin-bottom: 4px;">
                        ${escapeHtml(notif.title || "Notification")}
                    </div>
                    <div style="color: #6b7280; font-size: 14px; margin-bottom: 8px;">
                        ${escapeHtml(notif.message || "")}
                    </div>
                    ${linkHtml}
                </div>
            `;
        })
        .join("");

    const remainingCount = notifications.length - 10;
    const remainingHtml =
        remainingCount > 0
            ? `
        <div style="color: #6b7280; font-size: 14px; margin-top: 12px;">
            ${translateString(content.moreLabel(remainingCount), locale)}
        </div>
    `
            : "";

    return `
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; margin: 0; padding: 0; background-color: #f3f4f6;">
            <div style="max-width: 600px; margin: 0 auto; padding: 20px;">
                <div style="background: white; border-radius: 8px; padding: 32px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                    <h1 style="color: #111827; font-size: 24px; margin: 0 0 8px 0;">
                        ${translateString(content.digestTitle, locale)}
                    </h1>
                    <p style="color: #6b7280; margin: 0 0 24px 0;">
                        ${translateString(content.greeting, locale)}
                    </p>

                    ${notificationListHtml}
                    ${remainingHtml}

                    <div style="margin-top: 32px; padding-top: 24px; border-top: 1px solid #e5e7eb;">
                        <a href="${baseUrl}/dashboard"
                           style="display: inline-block; background: ${getMailConfig().accentColor}; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: 600;">
                            ${translateString(content.viewAllLabel, locale)}
                        </a>
                    </div>

                    <p style="color: #9ca3af; font-size: 12px; margin-top: 24px;">
                        ${translateString(content.footerNote, locale)}
                    </p>
                </div>
            </div>
        </body>
        </html>
    `;
}

/**
 * Generate HTML email for tasks digest
 *
 * @param user - User object with name and email
 * @param tasks - Array of upcoming tasks
 * @param locale - Resolved locale for this recipient's tenant
 * @returns HTML string
 */
function generateTasksDigestEmail(user: DigestUser, tasks: DigestTask[], locale: string): string {
    const userName = user.display?.name || user.display?.email?.split("@")[0];
    const baseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000";
    const content = buildTasksDigestContent(escapeHtml(userName), tasks.length);

    // Sort tasks by due date (soonest first)
    const sortedTasks = tasks.sort((a, b) => {
        if (!a.dueAt) return 1;
        if (!b.dueAt) return -1;
        return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
    });

    // Build task list HTML
    const taskListHtml = sortedTasks
        .slice(0, 10) // Limit to 10 most urgent
        .map((task) => {
            const tenantSlug = task.tenantId?.slug || "dashboard";
            const dueDate = task.dueAt
                ? new Date(task.dueAt).toLocaleDateString()
                : "No due date";

            const priorityColors: Record<string, string> = {
                high: "#ef4444",
                medium: "#f59e0b",
                low: "#10b981",
            };
            const selectedPriorityColor = priorityColors[task.priority ?? ""] || "#3b82f6";

            const statusColors: Record<string, string> = {
                pending: "#f59e0b",
                "in-progress": "#3b82f6",
                completed: "#10b981",
            };
            const selectedStatusColor = statusColors[task.status ?? ""] || "#6b7280";

            return `
                <div style="padding: 12px; border-left: 3px solid ${selectedPriorityColor}; background: #f9fafb; margin-bottom: 8px;">
                    <div style="font-weight: 600; color: #111827; margin-bottom: 4px;">
                        ${escapeHtml(task.title || "Untitled Task")}
                    </div>
                    <div style="color: #6b7280; font-size: 14px; margin-bottom: 8px;">
                        ${translateString(content.dueLabel, locale)} ${dueDate} &bull; ${translateString(content.priorityLabel, locale)} ${escapeHtml(task.priority || "normal")} &bull; ${translateString(content.statusLabel, locale)} ${escapeHtml(task.status || "pending")}
                    </div>
                    <a href="${baseUrl}/dashboard/${escapeHtml(tenantSlug)}/tasks/${escapeHtml(task._id)}"
                       style="color: ${getMailConfig().accentColor}; text-decoration: none; font-weight: 500;">
                        ${translateString(content.viewTaskLabel, locale)} &rarr;
                    </a>
                </div>
            `;
        })
        .join("");

    const remainingCount = tasks.length - 10;
    const remainingHtml =
        remainingCount > 0
            ? `
        <div style="color: #6b7280; font-size: 14px; margin-top: 12px;">
            ${translateString(content.moreLabel(remainingCount), locale)}
        </div>
    `
            : "";

    return `
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; margin: 0; padding: 0; background-color: #f3f4f6;">
            <div style="max-width: 600px; margin: 0 auto; padding: 20px;">
                <div style="background: white; border-radius: 8px; padding: 32px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                    <h1 style="color: #111827; font-size: 24px; margin: 0 0 8px 0;">
                        ${translateString(content.digestTitle, locale)}
                    </h1>
                    <p style="color: #6b7280; margin: 0 0 24px 0;">
                        ${translateString(content.greeting, locale)}
                    </p>

                    ${taskListHtml}
                    ${remainingHtml}

                    <div style="margin-top: 32px; padding-top: 24px; border-top: 1px solid #e5e7eb;">
                        <a href="${baseUrl}/dashboard"
                           style="display: inline-block; background: ${getMailConfig().accentColor}; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: 600;">
                            ${translateString(content.viewAllLabel, locale)}
                        </a>
                    </div>

                    <p style="color: #9ca3af; font-size: 12px; margin-top: 24px;">
                        ${translateString(content.footerNote, locale)}
                    </p>
                </div>
            </div>
        </body>
        </html>
    `;
}
