import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { requireUserWithRole } from "@moix197/web_auth";
import { basicModels } from "@/data/models/models";
import { getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";

async function disconnectIntegration(req: Request): Promise<any> {
    const { searchParams } = new URL(req.url);
    const tenantIdFromUrl = searchParams.get("tenantId");

    const { userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: ["emailIntegrations:delete"],
        models: basicModels,
        action: "delete",
        category: "userTenants",
        data: { ...(tenantIdFromUrl ? { tenantId: tenantIdFromUrl } : {}) },
        secret: process.env.NEXTAUTH_SECRET!,
        populate: { path: "tenantId" },
    });

    const tenantId = userTenant.tenantId._id.toString();
    const url = new URL(req.url);
    const id = url.pathname.split("/").pop()!;

    // Verify ownership
    const integrations = await getDataFromDb({
        category: "emailIntegrations",
        data: { _id: id, tenantId },
        models: basicModels,
    });

    if (!integrations || integrations.length === 0) {
        throw new Error("Integration not found");
    }

    await updateItemFromDb({
        category: "emailIntegrations",
        id,
        data: {
            status: "disconnected",
            disconnectReason: "manual",
        },
        models: basicModels,
    });

    await secureBroadcast({ event: "category:itemUpdated", category: "emailIntegrations", itemId: id, tenantId }).catch(() => {});

    return { message: "Email integration disconnected" };
}

export const DELETE = apiHandler({ DELETE: disconnectIntegration });
