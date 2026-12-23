import { describe, it, expect } from "vitest";
import users from "../data/config/users";
import userTenants from "../data/config/userTenants";
import tenants from "../data/config/tenants";

// Regression: bans and membership changes must drop the user's live sockets
// (post-commit `disconnectRealtimeUser` hook -> realtime server POST /disconnect).
describe("realtime disconnect hooks", () => {
    // The system role is not editable through the generic routes, so only deletion has a hook.
    it("users: a deletion disconnects every socket of the user", () => {
        expect(users.afterDelete).toContainEqual(
            expect.objectContaining({ type: "disconnectRealtimeUser", by: "userId", field: "_id" }),
        );
    });

    it("userTenants: a role/status change or removal disconnects that membership's sockets", () => {
        expect(userTenants.forms.update.afterUpdate).toContainEqual(
            expect.objectContaining({
                type: "disconnectRealtimeUser",
                by: "userTenantId",
                field: "_id",
                triggerFields: ["role", "status"],
            }),
        );
        expect(userTenants.afterDelete).toContainEqual(
            expect.objectContaining({ type: "disconnectRealtimeUser", by: "userTenantId", field: "_id" }),
        );
    });

    it("tenants: a deletion disconnects every socket in the tenant room", () => {
        expect(tenants.afterDelete).toContainEqual(
            expect.objectContaining({ type: "disconnectRealtimeUser", by: "tenantId", field: "_id" }),
        );
    });
});
