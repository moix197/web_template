import type { Types } from "mongoose";
import { getDataFromDb } from "@moix197/db/server";
import type { MembershipStatus } from "@moix197/helpers";
import { basicModels } from "@/data/models/models";
import { isIndustryAvailable } from "@/lib/industryFeatures";

const ACTIVE: MembershipStatus = "active";

/** The person's settings screen, in the workspace they used last or else any they can open; `/dashboard` without one. */
export async function findSettingsPath(userId: string | undefined): Promise<string> {
    if (!userId) return "/dashboard";
    const [memberships, [user]] = await Promise.all([
        getDataFromDb<{ tenantId: Types.ObjectId }>({
            category: "userTenants",
            data: { userId, status: ACTIVE },
            select: "tenantId",
            models: basicModels,
        }),
        getDataFromDb<{ lastSelectedTenantId?: Types.ObjectId }>({
            category: "users",
            data: { _id: userId },
            select: "lastSelectedTenantId",
            limit: 1,
            models: basicModels,
        }),
    ]);
    const tenants = await getDataFromDb<{ _id: Types.ObjectId; slug: string; industry?: string }>({
        category: "tenants",
        data: { _id: { $in: memberships.map(({ tenantId }) => tenantId) } },
        select: "slug industry",
        models: basicModels,
    });
    const open = tenants.filter(({ industry }) => isIndustryAvailable(industry));
    const tenant = open.find(({ _id }) => String(_id) === String(user?.lastSelectedTenantId)) ?? open[0];
    return tenant ? `/dashboard/${encodeURIComponent(tenant.slug)}/settings/preferences` : "/dashboard";
}
