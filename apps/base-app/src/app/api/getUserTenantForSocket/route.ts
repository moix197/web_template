import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import {
    REALTIME_SYSTEM_ROLES,
    REALTIME_TENANT_ROLES,
    isRealtimeSessionAdmissible,
    realtimeAdmissionFromAuth,
} from "@moix197/web_auth/src/server/realtimeSessions";

interface SocketUserTenantResponse {
    result: { userTenantId: string; userId: string; tenantId: string | null };
}

async function getUserTenantRoute(): Promise<SocketUserTenantResponse> {
    const { userToken, userTenant, searchParams } = getRequestContext();
    const tenantId = searchParams.get("tenantId");
    // Membership of a deleted tenant (populate yields null): refuse, or the
    // realtime server's session re-check would disconnect it in a loop.
    if (!userTenant?.tenantId?._id) {
        throw new UserFacingError({ key: "errors.tenantNotFound", statusCode: 404 });
    }
    // The same rule the session re-check applies, so the two cannot drift.
    // (A missing token is never admissible; the explicit check narrows it.)
    if (
        !userToken ||
        !isRealtimeSessionAdmissible(realtimeAdmissionFromAuth({ userToken, userTenant }))
    ) {
        throw new UserFacingError({ key: "errors.forbidden", statusCode: 403 });
    }

    return {
        result: {
            userTenantId: userTenant._id.toString(),
            userId: userToken.id,
            tenantId: tenantId,
        },
    };
}

export const GET = apiHandler(
    { GET: getUserTenantRoute },
    {
        auth: {
            action: "read",
            systemRoles: [...REALTIME_SYSTEM_ROLES],
            tenantRoles: [...REALTIME_TENANT_ROLES],
            tenantIdFrom: (ctx) => {
                const t = ctx.searchParams.get("tenantId");
                if (!t) throw new UserFacingError({ key: "errors.tenantIdRequired", statusCode: 400 });
                return t;
            },
        },
    },
);
