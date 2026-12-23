import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next-auth/jwt", () => ({
    getToken: vi.fn(),
}));

import { getToken } from "next-auth/jwt";
import { requireUserWithRole, type RequireUserResult } from "../server/guard";
import {
    REALTIME_SYSTEM_ROLES,
    findInvalidRealtimeSessions,
    isRealtimeSessionAdmissible,
    realtimeAdmissionFromAuth,
    realtimeTenantRoles,
    type GetDataFromDb,
} from "../server/realtimeSessions";
import { setAuthConfig } from "@moix197/auth/config";
import type { AuthenticatedUserTenant } from "../types";
import { TEST_TENANT_ID as TENANT, TEST_USER_ID as USER, makeItemLookup, makeMembership, makeUser } from "./lookupMocks";

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry: {
        weddings: {
            owner: { key: "owner", permissions: ["*"] },
            videographer: { key: "videographer", permissions: ["tasks:read"] },
            guest: { key: "guest", permissions: [] },
        },
    },
    secret: "",
});

const USER_TENANT = "64b7f0c2a1b2c3d4e5f60730";

interface Fixture {
    userExists: boolean;
    systemRole: string | undefined;
    tenantRole: string | undefined;
    status: "active" | "paused" | "invited";
    tenantExists: boolean;
}

function makeFixtures(): Fixture[] {
    const out: Fixture[] = [];
    for (const userExists of [true, false])
        for (const systemRole of ["owner", "user", "viewer", "Owner", "banned", "guest", undefined])
            for (const tenantRole of ["owner", "videographer", "guest", "client", undefined])
                for (const status of ["active", "paused", "invited"] as const)
                    for (const tenantExists of [true, false])
                        out.push({ userExists, systemRole, tenantRole, status, tenantExists });
    return out;
}

/** The handshake's guard (`requireUserWithRole` with the shared role lists), DB answered from `f`. */
function runHandshakeGuard(f: Fixture): Promise<RequireUserResult> {
    const membership = { ...makeMembership({ _id: USER_TENANT, role: f.tenantRole ?? "", status: f.status }) };
    const populated = f.tenantExists ? membership : ({ ...membership, tenantId: null } as unknown as AuthenticatedUserTenant);
    if (f.tenantRole === undefined) delete (populated as Partial<AuthenticatedUserTenant>).role;
    const checkIfItemExistsOnDb = makeItemLookup(async ({ category }) => {
        if (category === "users") return f.userExists ? makeUser({ role: f.systemRole }) : null;
        // The real helper queries with status "active" and throws when nothing matches.
        if (f.status !== "active") throw new Error("The item doesn't exists, please contact a system admin");
        return populated;
    });
    return requireUserWithRole({
        req: new Request("http://localhost/api/getUserTenantForSocket"),
        allowedSystemRoles: [...REALTIME_SYSTEM_ROLES],
        allowedTenantRoles: realtimeTenantRoles(),
        action: "read",
        category: "userTenants",
        configsForCategory: {},
        models: {},
        secret: "test",
        populate: { path: "tenantId" },
        data: { tenantId: TENANT },
        checkIfItemExistsOnDb,
    });
}

/** What `/api/getUserTenantForSocket` admits: its guard, then the shared rule. */
async function handshakeAdmits(f: Fixture): Promise<boolean> {
    try {
        return isRealtimeSessionAdmissible(realtimeAdmissionFromAuth(await runHandshakeGuard(f)));
    } catch {
        return false;
    }
}

async function guardAdmits(f: Fixture): Promise<boolean> {
    return runHandshakeGuard(f).then(() => true, () => false);
}

/** What the periodic re-check keeps, DB answered from `f`. */
async function recheckKeeps(f: Fixture): Promise<boolean> {
    const getDataFromDb = vi.fn<GetDataFromDb>(async ({ category }) => {
        if (category === "users") return f.userExists ? [{ _id: USER, role: f.systemRole }] : [];
        if (category === "tenants") return f.tenantExists ? [{ _id: TENANT }] : [];
        if (f.status !== "active") return []; // queried with status "active"
        return [{ _id: USER_TENANT, userId: USER, tenantId: TENANT, role: f.tenantRole, status: f.status }];
    });
    const invalid = await findInvalidRealtimeSessions(
        [{ userId: USER, userTenantId: USER_TENANT, tenantId: TENANT }],
        { models: {}, getDataFromDb },
    );
    return invalid.length === 0;
}

beforeEach(() => {
    vi.mocked(getToken).mockResolvedValue({ id: USER, role: "owner", account: "member@example.com" });
});

describe("realtime admission parity (handshake vs session re-check)", () => {
    const fixtures = makeFixtures();

    it("admits exactly the same sessions", async () => {
        const mismatches: Fixture[] = [];
        let admitted = 0;
        for (const f of fixtures) {
            const [handshake, recheck] = await Promise.all([handshakeAdmits(f), recheckKeeps(f)]);
            if (handshake !== recheck) mismatches.push(f);
            if (handshake) admitted++;
        }
        expect(mismatches).toEqual([]);
        // 4 admitted system roles (incl. case variant) x 2 tenant roles.
        expect(admitted).toBe(8);
    });

    it("the handshake guard alone agrees with the re-check whenever the tenant exists", async () => {
        const mismatches: Fixture[] = [];
        for (const f of fixtures.filter((x) => x.tenantExists)) {
            if ((await guardAdmits(f)) !== (await recheckKeeps(f))) mismatches.push(f);
        }
        expect(mismatches).toEqual([]);
    });
});
