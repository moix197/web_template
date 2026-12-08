// The platform system tenant id from SYSTEM_TENANT_ID. Every DB filter or
// membership lookup pinned to the system tenant goes through this: an unset or
// malformed value must fail the request, never collapse `{ tenantId: undefined }`
// into a filter that matches every tenant.
import { isObjectIdString } from "@moix197/helpers/src/objectId";

export function requireSystemTenantId(): string {
    const id = process.env.SYSTEM_TENANT_ID;
    if (!isObjectIdString(id)) throw new Error("Server misconfiguration: SYSTEM_TENANT_ID.");
    return id;
}
