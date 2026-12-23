/** Dashboard paths without a workspace; everything else under `/dashboard/<slug>` has one. */
const GLOBAL_ROUTE_PREFIXES = [
    "/dashboard/workspaces", // Create new workspace
    "/dashboard/acceptinvite", // Accept invite
    "/dashboard/settings", // User settings (future)
    "/dashboard/profile", // User profile (future)
];

export function isGlobalRoute(pathname: string | null): boolean {
    if (!pathname) return false;
    return GLOBAL_ROUTE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}
