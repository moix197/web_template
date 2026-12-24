/**
 * First parts of dashboard paths that are not a workspace (`/dashboard/<slug>`).
 * No workspace may have one as its address (`workspaceSlug.ts`). Every fixed
 * folder in `app/dashboard` must be here (dashboardRoutes.test.ts); adding one
 * later also needs a migration for workspaces that already have that address
 * (`migrations/moveReservedWorkspaceSlugs.ts`).
 */
export const RESERVED_WORKSPACE_SLUGS: readonly string[] = [
    "workspaces", // Create new workspace
    "acceptinvite", // Accept invite
    "settings", // The person's own settings
    "profile", // User profile (future)
];

export function isGlobalRoute(pathname: string | null): boolean {
    const [, root, first] = (pathname ?? "").split("/");
    return root === "dashboard" && first !== undefined && RESERVED_WORKSPACE_SLUGS.includes(first);
}
