import { readProperty } from "./propertyAccess";

/**
 * The system role on a verified session token (`token.role`, the current
 * `users.role`). Route contexts carry the token as `unknown`; the role is a
 * String in the users schema, so anything else reads as "no role".
 */
export function readSessionRole(userToken: unknown): string | null | undefined {
    const role = readProperty(userToken, "role");
    if (typeof role === "string" || role === null || role === undefined) return role;
    return undefined;
}
