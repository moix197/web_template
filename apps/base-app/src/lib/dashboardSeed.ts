import type { ClientSession } from "@moix197/auth";
import type { SeededList } from "@moix197/dashboard";
import type { ClientCategoryConfig } from "@moix197/helpers";
import type { ResolvedBranding } from "@/industries/_core/branding";

/**
 * A `tenants` row from `/api/getData` (server JSON, not validated here): the
 * fields the dashboard reads.
 */
export type AvailableTenant = {
    _id: string;
    slug: string;
    name?: string;
    status?: string;
    industry?: string;
};

/** `value` of the `/api/getFilteredConfigs` response (server JSON): role-filtered configs by category. */
export type FilteredConfigsValue = {
    industry?: string;
    branding?: ResolvedBranding;
    configs?: Readonly<Record<string, ClientCategoryConfig>>;
};

/** The open workspace, ready to render. */
export interface WorkspaceSeed {
    tenantId: string;
    slug: string;
    configs: FilteredConfigsValue;
    lists: SeededList[];
    /** The page itself can be rendered on the server, not only the dashboard around it. */
    rendersPage: boolean;
}

/**
 * What the server read for one page load of one signed-in user
 * (`lib/dashboardPreload.ts`). Anything missing is fetched by the browser.
 */
export interface DashboardPageSeed {
    /** Unique per page load: the browser uses a seed once. */
    id: string;
    session: ClientSession;
    userId: string;
    tenants?: AvailableTenant[];
    workspace?: WorkspaceSeed;
}
