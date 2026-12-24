/**
 * What the daily summary email (`sendDailyNotificationDigest`, `@moix197/mailer`)
 * needs from the app: who may get one, and the unread notifications of the
 * workspaces they can still open. Everything is read fresh for each batch of
 * people, so a ban or a removed membership counts from the next batch on.
 */
import type { Types } from "mongoose";
import { setAuthConfig } from "@moix197/auth/config";
import { expandPermissions, hasAny } from "@moix197/auth/src/server/helpers";
import { getUnsubscribeLinkKey } from "@moix197/helpers/src/server/appSecrets";
import { createNotificationDigestStore, getDataFromDb, joinDocuments } from "@moix197/db/server";
import { isObjectIdString } from "@moix197/helpers";
import type { MembershipStatus } from "@moix197/helpers";
import { isLocale } from "@moix197/i18n/supportedLocales";
import { resolveTenantLanguage } from "@moix197/i18n/server";
import { getMailConfig } from "@moix197/mailer/config";
import type { DigestItem, LoadDigestsParams, NotificationDigest, NotificationDigestDeps } from "@moix197/mailer/server";
import { isInlineQueueDriver } from "@moix197/queue/server";
import "@/config/languages";
import { setupMailer } from "@/config/setupMailer";
import { getConfigByCategory } from "@/data/config/configs";
import { basicModels } from "@/data/models/models";
import Notification from "@/data/models/Notification.model";
import NotificationDigestRecipient from "@/data/models/NotificationDigestRecipient.model";
import NotificationDigestRun from "@/data/models/NotificationDigestRun.model";
import { industryRoleRegistry } from "@/data/roles/registry";
import { isIndustryDisabled } from "@/lib/industryFeatures";
import { buildUnsubscribeLinks } from "@/lib/dailySummaryUnsubscribe";
import { getSiteUrl } from "@/lib/siteUrl";

/** The system roles the dashboard opens for (`/dashboard` refuses the others, `banned` included). */
const DASHBOARD_ROLES = ["owner", "user"];
/** Unset means yes (`lib/dailySummaryChoice.ts`). */
const MAY_GET_SUMMARY = { role: { $in: DASHBOARD_ROLES }, dailySummaryEmail: { $ne: false } };
const ACTIVE: MembershipStatus = "active";
/** Listed per summary; the rest is only counted. */
const MAX_ITEMS = 10;
/** Leaves the serverless tick (60 s at most) time for its other jobs and the sends under way. */
const INLINE_MAX_RUN_MS = 25_000;

interface UserRow {
    _id: Types.ObjectId;
    name?: string;
    account?: string;
    lastSelectedTenantId?: Types.ObjectId;
}
interface MembershipRow {
    _id: Types.ObjectId;
    userId: Types.ObjectId;
    tenantId: Types.ObjectId;
    role: string;
}
interface TenantRow {
    _id: Types.ObjectId;
    name: string;
    slug: string;
    industry: string;
    language?: string;
}
interface PreferencesRow {
    userTenantId: Types.ObjectId;
    preferences?: { locale?: unknown };
}
interface NotificationRow {
    title: string;
    message: string;
    type?: string;
    createdAt: Date;
    relatedItem?: { category?: string; itemId?: Types.ObjectId };
}
interface UnreadRow {
    _id: Types.ObjectId;
    count: number;
    newest: NotificationRow[];
}

/** A workspace the person can open and read notifications in. */
interface Workspace {
    membershipId: Types.ObjectId;
    tenant: TenantRow;
    permissions: Set<string>;
    locale?: string;
}

const groupBy = <T>(rows: readonly T[], key: (row: T) => unknown): Map<string, T[]> => {
    const groups = new Map<string, T[]>();
    for (const row of rows) {
        const id = String(key(row));
        groups.set(id, [...(groups.get(id) ?? []), row]);
    }
    return groups;
};

function toWorkspace(membership: MembershipRow, tenant?: TenantRow, stored?: PreferencesRow["preferences"]): Workspace | undefined {
    if (!tenant || isIndustryDisabled(tenant.industry)) return undefined;
    const permissions = expandPermissions(tenant.industry, membership.role);
    if (!hasAny(permissions, ["notifications:read"])) return undefined;
    const locale = typeof stored?.locale === "string" && isLocale(stored.locale) ? stored.locale : undefined;
    return { membershipId: membership._id, tenant, permissions, locale };
}

/** Workspaces per user id; people without any are absent. */
async function loadWorkspaces(userIds: readonly string[]): Promise<Map<string, Workspace[]>> {
    const memberships = await getDataFromDb<MembershipRow>({
        category: "userTenants",
        data: { userId: { $in: [...userIds] }, status: ACTIVE },
        select: "userId tenantId role",
        models: basicModels,
        unbounded: true,
    });
    const [tenants, preferences] = await Promise.all([
        getDataFromDb<TenantRow>({
            category: "tenants",
            data: { _id: { $in: memberships.map((row) => row.tenantId) } },
            select: "name slug industry language",
            models: basicModels,
            unbounded: true,
        }),
        getDataFromDb<PreferencesRow>({
            category: "userPreferences",
            data: { userTenantId: { $in: memberships.map((row) => row._id) } },
            select: "userTenantId preferences.locale",
            models: basicModels,
            unbounded: true,
        }),
    ]);
    const tenantById = new Map(tenants.map((tenant) => [String(tenant._id), tenant]));
    const preferencesByMembership = new Map(preferences.map((row) => [String(row.userTenantId), row.preferences]));
    const byUser = groupBy(memberships, (row) => row.userId);
    return new Map(
        [...byUser].map(([userId, rows]) => [
            userId,
            rows.flatMap(
                (row) => toWorkspace(row, tenantById.get(String(row.tenantId)), preferencesByMembership.get(String(row._id))) ?? [],
            ),
        ]),
    );
}

/** Count and newest unread notifications per membership, within each person's own window. */
async function loadUnread(
    workspacesByUser: ReadonlyMap<string, Workspace[]>,
    { since, cutoff }: LoadDigestsParams,
): Promise<Map<string, UnreadRow>> {
    const windows = [...workspacesByUser].flatMap(([userId, workspaces]) =>
        workspaces.map(({ membershipId, tenant }) => ({
            recipientId: membershipId,
            tenantId: tenant._id,
            read: false,
            createdAt: { $gt: since.get(userId) ?? cutoff, $lte: cutoff },
        })),
    );
    if (windows.length === 0) return new Map();
    const fields = { title: "$title", message: "$message", type: "$type", createdAt: "$createdAt", relatedItem: "$relatedItem" };
    const rows = await joinDocuments<UnreadRow>(Notification.collection.name, [
        { $match: { $or: windows } },
        {
            $group: {
                _id: "$recipientId",
                count: { $sum: 1 },
                newest: { $topN: { n: MAX_ITEMS, sortBy: { createdAt: -1, _id: -1 }, output: fields } },
            },
        },
    ]);
    return new Map(rows.map((row) => [String(row._id), row]));
}

/** The item itself when the person may open it, else the workspace. */
function itemUrl({ tenant, permissions }: Workspace, workspaceUrl: string, related: NotificationRow["relatedItem"]): string {
    const { category, itemId } = related ?? {};
    if (!category || !itemId || !isObjectIdString(String(itemId))) return workspaceUrl;
    const config = getConfigByCategory(tenant.industry);
    if (!Object.hasOwn(config, category) || !hasAny(permissions, [`${category}:read`])) return workspaceUrl;
    return `${workspaceUrl}/${category}/${String(itemId)}`;
}

/** The person's own choice first, that of the workspace they used last before others; then the workspace's language. */
function resolveLocale(workspaces: readonly Workspace[]): string {
    return workspaces.find(({ locale }) => locale)?.locale ?? resolveTenantLanguage(workspaces[0]?.tenant);
}

function lastUsedFirst(workspaces: readonly Workspace[], user: UserRow): Workspace[] {
    const isLast = ({ tenant }: Workspace) => String(tenant._id) === String(user.lastSelectedTenantId);
    return [...workspaces].sort((a, b) => Number(isLast(b)) - Number(isLast(a)));
}

function buildDigest(user: UserRow, all: readonly Workspace[], unread: ReadonlyMap<string, UnreadRow>, siteUrl: string): NotificationDigest {
    const ordered = lastUsedFirst(all, user);
    const withUnread = ordered.flatMap((workspace) => {
        const row = unread.get(String(workspace.membershipId));
        return row ? [{ workspace, row, url: `${siteUrl}/dashboard/${workspace.tenant.slug}` }] : [];
    });
    const newest = withUnread
        .flatMap(({ row }) => row.newest)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, MAX_ITEMS);
    const listed = new Set(newest);
    const workspaces = withUnread.map(({ workspace, row, url }) => ({
        name: workspace.tenant.name,
        url,
        items: row.newest
            .filter((notification) => listed.has(notification))
            .map(({ title, message, type, relatedItem }): DigestItem => ({ title, message, type, url: itemUrl(workspace, url, relatedItem) })),
    }));
    const account = user.account ?? "";
    return {
        to: account,
        userName: user.name || account.split("@")[0] || "",
        locale: resolveLocale(ordered),
        count: withUnread.reduce((sum, { row }) => sum + row.count, 0),
        url: withUnread.length === 1 && withUnread[0] ? withUnread[0].url : `${siteUrl}/dashboard`,
        settingsUrl: `${siteUrl}/dashboard/settings`,
        unsubscribe: buildUnsubscribeLinks(siteUrl, String(user._id)),
        workspaces: workspaces.filter(({ items }) => items.length > 0),
    };
}

async function loadDigests(params: LoadDigestsParams): Promise<Map<string, NotificationDigest>> {
    const siteUrl = getSiteUrl();
    if (!siteUrl) throw new Error("the public address of the app is not configured");
    const users = await getDataFromDb<UserRow>({
        category: "users",
        data: { _id: { $in: [...params.since.keys()] }, ...MAY_GET_SUMMARY },
        select: "name account lastSelectedTenantId",
        models: basicModels,
        unbounded: true,
    });
    const reachable = users.filter(({ account }) => account?.includes("@"));
    if (reachable.length === 0) return new Map();
    const workspaces = await loadWorkspaces(reachable.map(({ _id }) => String(_id)));
    const unread = await loadUnread(workspaces, params);
    const digests = reachable.map((user): [string, NotificationDigest] => {
        const id = String(user._id);
        return [id, buildDigest(user, workspaces.get(id) ?? [], unread, siteUrl)];
    });
    return new Map(digests.filter(([, { count }]) => count >= params.minNotifications));
}

async function listUserIds(afterUserId: string | undefined, limit: number): Promise<string[]> {
    const users = await getDataFromDb<Pick<UserRow, "_id">>({
        category: "users",
        data: { ...MAY_GET_SUMMARY, ...(afterUserId ? { _id: { $gt: afterUserId } } : {}) },
        select: "_id",
        sort: { _id: 1 },
        limit,
        models: basicModels,
    });
    return users.map(({ _id }) => String(_id));
}

function findSetupProblem(): string | undefined {
    const { emailFrom, smtpUrl, awsAccessKeyId, awsSecretAccessKey, awsRegion } = getMailConfig();
    if (!smtpUrl && !(awsAccessKeyId && awsSecretAccessKey && awsRegion)) return "Email is not configured";
    if (!emailFrom) return "EMAIL_FROM is not set";
    if (!getSiteUrl()) return "The public address of the app is not set (NEXT_PUBLIC_APP_URL), so links would not work";
    if (!getUnsubscribeLinkKey()) return "No secret is set (APP_SECRET), so the unsubscribe link would not work";
    return undefined;
}

interface CreateDigestDepsParams {
    systemTenantId: string;
    /** The job's own switch, read at every run: a job queued before it was switched off sends nothing. */
    isEnabled: () => boolean;
}

export function createNotificationDigestDeps({ systemTenantId, isEnabled }: CreateDigestDepsParams): NotificationDigestDeps {
    // Workers start without a request, so nothing else has set these up yet
    setAuthConfig({ industryRoleRegistry });
    setupMailer();
    return {
        isEnabled,
        findSetupProblem,
        listUserIds,
        loadDigests,
        store: createNotificationDigestStore({
            tenantId: systemTenantId,
            runModel: NotificationDigestRun,
            recipientModel: NotificationDigestRecipient,
        }),
        maxRunMs: isInlineQueueDriver() ? INLINE_MAX_RUN_MS : undefined,
    };
}
