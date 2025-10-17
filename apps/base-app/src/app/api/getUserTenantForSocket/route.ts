import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { requireUserWithRole } from "@moix197/web_auth";
import { getToken } from "next-auth/jwt";

async function getUserTenantRoute(req: Request): Promise<any> {
    const token = await getToken({ req: req as any });
    const { searchParams } = new URL(req.url);
    const tenantId = searchParams.get("tenantId");

    if (!tenantId) {
        return {
            err: true,
            message: "Missing tenantId",
        };
    }

    // Authenticate user via cookies and verify they have access to this tenant
    // requireUserWithRole will validate the session using NextAuth
    console.log("tenantId", tenantId);
    const { userToken, userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user", "viewer"],
        allowedTenantRoles: ["owner", "videographer"], // Verify tenant membership
        category: "userTenants",
        data: { tenantId },
        models: basicModels,
        populate: {
            path: "tenantId",
        },
    });

    // Return user and tenant info for websocket room assignment
    return {
        result: {
            userTenantId: userTenant._id.toString(),
            userId: userToken.id,
            tenantId: tenantId,
        },
    };
}

export const GET = apiHandler({ GET: getUserTenantRoute });
