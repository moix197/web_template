// The platform system tenant id: SYSTEM_TENANT_ID when set (non-blank), else the
// id the system bootstrap resolved from the database. Every DB filter or
// membership lookup pinned to the system tenant goes through this: an unresolved
// or malformed value must fail the request, never collapse `{ tenantId: undefined }`
// into a filter that matches every tenant.
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import { getSystemTenantId } from "@moix197/db/utils/systemIds";

export function requireSystemTenantId(): string {
    const id = getSystemTenantId();
    if (!isObjectIdString(id)) {
        throw new Error(
            "Server misconfiguration: system tenant id unresolved (SYSTEM_TENANT_ID unset and bootstrap has not completed).",
        );
    }
    return id;
}
