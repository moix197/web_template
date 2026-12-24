import { slugify } from "@moix197/helpers";
import { UserFacingError } from "@moix197/next-server";
import { RESERVED_WORKSPACE_SLUGS } from "./dashboardRoutes";

/**
 * Refuses a workspace whose address, made from its name (tenants `beforeNew`),
 * is one of the app's own pages. The address never changes after creation, and
 * the name cannot be edited; a form that edits either must call this too.
 */
export function assertWorkspaceNameAllowed(category: string, { name }: Readonly<Record<string, unknown>>): void {
    if (category !== "tenants" || typeof name !== "string") return;
    if (RESERVED_WORKSPACE_SLUGS.includes(slugify(name))) {
        throw new UserFacingError({ key: "errors.workspaceNameReserved", statusCode: 400 });
    }
}
