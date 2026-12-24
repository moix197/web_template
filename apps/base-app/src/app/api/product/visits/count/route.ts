import { customApiHandler } from "@/lib/customApiHandler";
import { readWorkspaceItems } from "@/lib/workspaceItems";

/** How many visits the caller may see in their workspace. */
async function countVisits() {
    const visits = await readWorkspaceItems("visits");
    return { count: visits.length };
}

export const GET = customApiHandler(
    { GET: countVisits },
    {
        auth: {
            action: "read",
            requiredPermissions: ["visits:read"],
            tenantIdFrom: (ctx) => ctx.searchParams.get("activeTenantId") ?? undefined,
        },
    },
);
