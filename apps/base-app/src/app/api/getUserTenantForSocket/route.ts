import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError, getRequestContext } from "@moix197/next-server";

async function getUserTenantRoute(): Promise<any> {
    const { userToken, userTenant, searchParams } = getRequestContext();
    const tenantId = searchParams.get("tenantId");
    // Membership of a deleted tenant (populate yields null): refuse, or the
    // realtime server's session re-check would disconnect it in a loop.
    if (!userTenant?.tenantId?._id) {
        throw new UserFacingError({ key: "errors.tenantNotFound", statusCode: 404 });
    }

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
                if (!t) throw new UserFacingError({ key: "errors.tenantIdRequired", statusCode: 400 });
                return t;
            },
        },
    },
);
