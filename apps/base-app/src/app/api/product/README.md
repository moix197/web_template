# Your own API routes

This folder belongs to the app. The template never edits it. See "Product folder" in the root `README.md`.

`visits/count/` is a working example. A route needs two things:

1. Every method goes through `customApiHandler`, with sign-in, workspace and permission:

    ```ts
    import { customApiHandler } from "@/lib/customApiHandler";
    import { readWorkspaceItems } from "@/lib/workspaceItems";

    async function countVisits() {
        const visits = await readWorkspaceItems("visits");
        return { count: visits.length };
    }

    export const GET = customApiHandler(
        { GET: countVisits },
        {
            auth: {
                action: "read",
                requiredPermissions: ["visits:read"], // or permissionsFrom: "query.category" / "body.category"
                tenantIdFrom: (ctx) => ctx.searchParams.get("activeTenantId") ?? undefined,
            },
        },
    );
    ```

    A default rate limit applies; `rateLimit` can set another one, not switch it off or only watch it.

2. An entry in `routes` in `packages/product/settings.ts`, by folder: `"visits/count": "none"`, or the feature it needs (`"files"`). Without it the route answers 404.

`readWorkspaceItems` returns at most `DB_MAX_QUERY_LIMIT` items (5000 by default), so this count stops there.

`readWorkspaceItems` and `updateWorkspaceItem` apply the caller's role, field limits and workspace, like core's own pages do. Both return only fields the caller may read; after an update that can be the `_id` alone. Reading the database directly skips those checks.

`src/__tests__/productRoutes.test.ts` fails when a route forgets the wrapper, the workspace, the permission or its entry. It also refuses pages, icons and other files Next.js serves, and `(group)`, `@slot`, `_private` and `[[...x]]` folders. Public routes (no sign-in) are not possible here.
