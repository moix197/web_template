import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError, getRequestContext } from "@moix197/next-server";

async function getUserTenantRoute(): Promise<any> {
    const { userToken, userTenant, searchParams } = getRequestContext();
    const tenantId = searchParams.get("tenantId");

    return {
        result: {
            userTenantId: userTenant._id.toString(),
            userId: (userToken as any).id,
            tenantId: tenantId,
        },
    };
}

export const GET = apiHandler(
    { GET: getUserTenantRoute },
    {
        auth: {
            action: "read",
            systemRoles: ["owner", "user", "viewer"],
            tenantRoles: ["owner", "videographer"],
            tenantIdFrom: (ctx) => {
                const t = ctx.searchParams.get("tenantId");
                if (!t) throw new UserFacingError("Missing tenantId");
                return t;
            },
        },
    },
);
