/**
 * Reads, while the server renders a dashboard page, what the browser would
 * otherwise request right after loading it (server-only).
 *
 * Access rules are not repeated here: every answer comes from the real route
 * handler, called with this request's own headers (cookie, locale, client
 * address), so it passes the same session check, membership check, field
 * filtering and rate limit as the request it replaces. Nothing is kept
 * between requests. Only successful answers are used; for anything else
 * (denied, failed, slow) the browser makes its request as usual and handles
 * the outcome.
 */
import { randomUUID } from "node:crypto";
import { GET as getData } from "@/app/api/getData/route";
import { GET as getFilteredConfigs } from "@/app/api/getFilteredConfigs/route";
import { GET as getSystemData } from "@/app/api/global/data/route";
import { getHomeConfig } from "@/data/config/configs";
import { auth } from "@/lib/appAuth";
import { isGlobalRoute } from "@/lib/dashboardRoutes";
import type {
    AvailableTenant,
    DashboardPageSeed,
    FilteredConfigsValue,
    WorkspaceSeed,
} from "@/lib/dashboardSeed";
import { DEFAULT_LIST_STATE, buildListBulkRequests, buildListFilters } from "@/lib/listPageRequests";
import { ensureSystemBootstrap } from "@/lib/systemBootstrap";
import type { ClientSession } from "@moix197/auth";
import { REQUEST_PATH_HEADER } from "@moix197/auth/src/requestPath";
import type { DashboardItem, SeededList } from "@moix197/dashboard";
import { interpolateFilters } from "@moix197/dashboard/src/components/widgets/widgetInterpolation";
import { readProperty } from "@moix197/helpers/src/propertyAccess";

/** Without session, tenants, configs and membership by then, the browser loads the page's data itself. */
export const ESSENTIALS_DEADLINE_MS = 3000;

/** How long a page that could already be shown waits for its remaining lists. */
export const LISTS_GRACE_MS = 400;

/** The handlers read only the path and query of their URL. */
const INTERNAL_ORIGIN = "http://localhost";

type RouteHandler = (req: Request) => Promise<Response>;
type ListRequest = Omit<SeededList, "rows">;

export interface DashboardPath {
    slug?: string;
    category?: string;
    isHome: boolean;
    /** The list page itself, with the state it has when its URL has no params. */
    isPlainList: boolean;
}

/** Asks the API on behalf of one page request. */
class PageReader {
    private readonly headers: Headers;
    private readonly deadline = Date.now() + ESSENTIALS_DEADLINE_MS;

    constructor(requestHeaders: Headers) {
        this.headers = new Headers(requestHeaders);
        this.headers.delete("content-length");
    }

    /** `read`, or `null` once the page has waited `ESSENTIALS_DEADLINE_MS` in all. */
    essential<T>(read: Promise<T>): Promise<T | null> {
        return within(read, Math.max(0, this.deadline - Date.now()));
    }

    /** The JSON answer, or `null` when the request did not succeed. Never rejects. */
    async get(handler: RouteHandler, path: string, params: Record<string, string>): Promise<unknown> {
        try {
            const url = new URL(path, INTERNAL_ORIGIN);
            url.search = new URLSearchParams(params).toString();
            const response = await handler(new Request(url, { headers: this.headers }));
            const body: unknown = response.ok ? await response.json() : null;
            return readProperty(body, "err") ? null : body;
        } catch (error) {
            console.error("[preload] read failed:", path, readProperty(error, "message"));
            return null;
        }
    }

    /** The same request the dashboard's data hooks make for this list. */
    async list({ category, filters }: ListRequest, tenantId: string): Promise<SeededList | null> {
        const params: Record<string, string> = { category, activeTenantId: tenantId };
        if (filters && Object.keys(filters).length > 0) params.filters = JSON.stringify(filters);
        const body = category.startsWith("system.")
            ? await this.get(getSystemData, "/api/global/data", { category: category.slice("system.".length) })
            : await this.get(getData, "/api/getData", params);
        const rows = readRows(body);
        return rows && { category, filters, rows };
    }
}

function readRows(body: unknown): DashboardItem[] | null {
    const rows = readProperty(readProperty(body, "result"), "value");
    return Array.isArray(rows) ? rows : null;
}

/** `promise`, or `null` once `ms` have passed. */
async function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(resolve, ms, null);
    });
    try {
        return await Promise.race([promise, timeout]);
    } finally {
        clearTimeout(timer);
    }
}

export function parseDashboardPath(requestPath: string): DashboardPath {
    const [pathname = "", search = ""] = requestPath.split("?");
    // ["", "dashboard", slug, category, item, ...]
    const [, , slug, category, ...rest] = pathname.split("/").map(decodeSegment);
    return {
        slug: slug || undefined,
        category: category || undefined,
        isHome: !!slug && !category,
        isPlainList: !!category && rest.length === 0 && !search,
    };
}

function decodeSegment(segment: string): string {
    try {
        return decodeURIComponent(segment);
    } catch {
        return "";
    }
}

/** The lists the page itself shows; `null` when it isn't one the server can render. */
function pageLists(
    path: DashboardPath,
    configs: FilteredConfigsValue,
    membership: DashboardItem,
): ListRequest[] | null {
    if (path.isHome) {
        const widgets = getHomeConfig(configs.industry)?.dashboardWidgets[String(membership.role)] ?? [];
        const context = { userTenantId: membership._id, tenantSlug: path.slug };
        return widgets.map(({ props }) => ({
            category: props.category,
            filters: interpolateFilters(props.filters, context),
        }));
    }
    const { category } = path;
    if (!category || !path.isPlainList || !configs.configs || !Object.hasOwn(configs.configs, category)) return null;
    const config = configs.configs[category];
    // Such a category is read through its own endpoint, not the list route.
    if (config?.dataSource?.getAll) return null;
    return [
        { category, filters: buildListFilters(config, DEFAULT_LIST_STATE) },
        ...buildListBulkRequests(config, null),
    ];
}

/** Widgets often share a list: one read each. */
function uniqueLists(lists: ListRequest[]): ListRequest[] {
    return [...new Map(lists.map((list) => [`${list.category}|${JSON.stringify(list.filters ?? {})}`, list])).values()];
}

/** The workspace `path` opens. `tenant` must be one of the user's own (`readTenants`). */
async function readWorkspace(
    reader: PageReader,
    path: DashboardPath,
    tenant: AvailableTenant,
    userId: string,
): Promise<WorkspaceSeed | null> {
    const tenantId = tenant._id;
    // Needed around every page, whatever it shows.
    const shared = [
        { category: "userPreferences" },
        { category: "notifications" },
        { category: "system.plans" },
        { category: "system.merchantAccounts" },
    ].map((list) => reader.list(list, tenantId));

    const essentials = await reader.essential(
        Promise.all([
            reader.get(getFilteredConfigs, "/api/getFilteredConfigs", { tenantSlug: tenant.slug }),
            reader.list({ category: "userTenants", filters: { userId, tenantId } }, tenantId),
        ]),
    );
    // Unchecked: built by getFilteredConfigs in this process.
    const configs = readProperty(essentials?.[0], "value") as FilteredConfigsValue | undefined;
    const members = essentials?.[1];
    const membership = members?.rows[0];
    if (!configs || !members || !membership) return null;

    const ownLists = pageLists(path, configs, membership);
    const reads = [
        ...shared,
        ...uniqueLists(ownLists ?? []).map((list) => reader.list(list, tenantId)),
    ];
    const lists = await Promise.all(reads.map((read) => within(read, LISTS_GRACE_MS)));
    return {
        tenantId,
        slug: tenant.slug,
        configs,
        lists: [members, ...lists.filter((list) => list !== null)],
        rendersPage: ownLists !== null,
    };
}

async function readSession(): Promise<ClientSession | null> {
    try {
        await ensureSystemBootstrap();
        // Unchecked: Auth.js types `user` more loosely than the session callback writes it.
        return (await auth()) as ClientSession | null;
    } catch (error) {
        console.error("[preload] session not read:", readProperty(error, "message"));
        return null;
    }
}

/**
 * Everything the server could read for the page being opened, or `null`.
 * Only for a page opened in a browser tab: in-app navigation keeps its data
 * on the client, and a link prefetch must not cost a dashboard's worth of
 * queries.
 */
export async function preloadDashboard(requestHeaders: Headers): Promise<DashboardPageSeed | null> {
    const requestPath = requestHeaders.get(REQUEST_PATH_HEADER);
    if (requestHeaders.get("sec-fetch-dest") !== "document" || !requestPath) return null;
    const reader = new PageReader(requestHeaders);
    const session = await reader.essential(readSession());
    const userId = session?.user?.id;
    if (!session || !userId) return null;

    const seed: DashboardPageSeed = { id: randomUUID(), session, userId };
    if (isGlobalRoute(requestPath)) return seed;

    const body = await reader.essential(reader.get(getData, "/api/getData", { category: "tenants" }));
    // Unchecked: the rows the browser would get from the same route.
    const tenants = readRows(body) as AvailableTenant[] | null;
    if (!tenants) return seed;

    const path = parseDashboardPath(requestPath);
    // The URL only picks among the user's own workspaces; any other slug is left to the browser's redirect.
    const tenant = tenants.find(({ slug }) => slug === path.slug);
    const workspace = tenant ? await readWorkspace(reader, path, tenant, userId) : null;
    return { ...seed, tenants, ...(workspace && { workspace }) };
}

/**
 * Where `/dashboard` leads, when there is only one answer: the user's single
 * workspace. With several, the browser knows which one was open last.
 */
export function singleWorkspacePath(requestPath: string | null, seed: DashboardPageSeed | null): string | null {
    const [only, ...others] = seed?.tenants ?? [];
    if (requestPath !== "/dashboard" || !only || others.length > 0) return null;
    return `/dashboard/${encodeURIComponent(only.slug)}`;
}
